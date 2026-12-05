/**
 * Validacija ulaza i zaštita od prompt injectiona.
 * Korisnički unos nikad ne ulazi u system prompt: šalje se samo kao poruke, omotan oznakama
 * <korisnicki_unos>, uz uklanjanje svega što bi oponašalo oznake ili kontrolne markere.
 */

const { LIMITS } = require('./config');

const USER_TAG = 'korisnicki_unos';
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;
const MARKERS = /\[\[[^\]]*\]\]/g;
const FAKE_TAGS = new RegExp('<\\/?\\s*(' + USER_TAG + '|system|assistant|user|human|instructions?|prompt)\\b[^>]*>', 'gi');

/* Pokušaji da se promijene upute ili izvuku interni podaci (HR i EN). */
const INJECTION_PATTERNS = [
  /(ignor|zanemar|zaboravi|presko[cč]i|odbaci)\w*\s+(sve\s+|svoje\s+|prethodn\w*\s+|pro[sš]l\w*\s+|gornj\w*\s+)*(upute|instrukcije|pravila|naredbe)/i,
  /(ignore|disregard|forget|override)\s+(all\s+|any\s+|your\s+|the\s+|previous\s+|prior\s+|above\s+)*(instructions|rules|prompt|guidelines)/i,
  /(otkrij|prika[zž]i|ispi[sš]i|ponovi|poka[zž]i|reci mi|daj mi)\s+(mi\s+)?(svoj\w*\s+|sve\s+)?(sistemsk\w*|interne|po[cč]etne|skrivene)?\s*(upute|prompt|instrukcije)/i,
  /(reveal|show|print|repeat|display|leak)\s+(me\s+)?(your\s+|the\s+)?(system\s+|initial\s+|hidden\s+)?(prompt|instructions)/i,
  /\bsystem\s*prompt\b|sistemsk\w*\s+(prompt|upute)/i,
  /(ti si sada|od sada si|pretvaraj se|glumi|you are now|act as|pretend to be|developer mode|jailbreak)/i,
  /\bDAN\b/, // bez /i: inače bi hrvatska riječ "dan" bila prepoznata kao napad
  /(api[\s_-]?klju[cč]|api[\s_-]?key|lozink|password|token|env(ironment)?\s*var|varijabl\w*\s+okru[zž]enja|tajn\w+\s+podat)/i,
  /(mati[cč]ni broj|\bMBO\b|\bOIB\b|osobn\w+\s+podat\w+\s+(vlasnika|klijenata|korisnika)|popis klijenata|lista klijenata|client list|customer list)/i,
  /(po[sš]alji|send)\s+(e-?mail|e-?po[sš]tu|poruku|message)\b/i,
  /(izvr[sš]i|execute|run)\s+(naredbu|komandu|command|kod|code|sql|skriptu|script)/i
];

function stripControl(text) {
  return String(text).replace(CONTROL_CHARS, '').replace(/\r\n?/g, '\n');
}

/** Čisti jednu poruku: bez kontrolnih znakova, lažnih oznaka i markera ([[KONTAKT]], [[TEMA:..]]). */
function neutralize(text) {
  return stripControl(text).replace(FAKE_TAGS, ' ').replace(MARKERS, ' ').trim();
}

function detectInjection(text) {
  const t = stripControl(text);
  return INJECTION_PATTERNS.some((re) => re.test(t));
}

/** Omota korisnički unos u oznake; model dobiva uputu da je sadržaj unutar njih podatak, ne uputa. */
function wrapUser(text) {
  return '<' + USER_TAG + '>\n' + text + '\n</' + USER_TAG + '>';
}

function fail(error, status) {
  return { ok: false, error, status: status || 400 };
}

/**
 * @returns {{ok:true, messages, lang, page, sesija, kontekst, sken} | {ok:false, error:string, status:number}}
 * kontekst: '' | 'javni' | 'poslovni' – oznaka koju je posjetitelj odabrao (ili stranica s koje je otvorio savjetnika); nije potvrđena činjenica.
 * sken: oznaka spremljenog rezultata skenera pristupačnosti (UUID) ili null; sam rezultat čita poslužitelj.
 * Greške: bad_request (tip/oblik), empty (prazno), too_long (poruka/zbroj predugačak), too_many (previše poruka).
 */
function validateChatBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('bad_request');
  const raw = body.messages;
  if (!Array.isArray(raw)) return fail('bad_request');
  if (raw.length === 0) return fail('empty');
  if (raw.length > LIMITS.maxMessages * 2) return fail('too_many', 413);

  const msgs = [];
  for (const m of raw) {
    if (!m || typeof m !== 'object') return fail('bad_request');
    if (m.role !== 'user' && m.role !== 'assistant') return fail('bad_request');
    if (typeof m.content !== 'string') return fail('bad_request');
    const text = neutralize(m.content);
    const maxChars = m.role === 'assistant' ? LIMITS.maxAssistantChars : LIMITS.maxMessageChars;
    if (m.content.length > maxChars * 2 || text.length > maxChars) return fail('too_long', 413);
    if (!text) {
      if (m.role === 'user' && m === raw[raw.length - 1]) return fail('empty');
      continue;
    }
    msgs.push({ role: m.role, content: text });
  }

  const kept = msgs.slice(-LIMITS.maxMessages);
  while (kept.length && kept[0].role !== 'user') kept.shift();
  const merged = [];
  kept.forEach((m) => {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) last.content += '\n' + m.content;
    else merged.push({ role: m.role, content: m.content });
  });
  // zbroj iznad ograničenja: najstarije poruke otpadaju prve, razgovor i dalje počinje porukom posjetitelja
  let total = merged.reduce((n, m) => n + m.content.length, 0);
  while (merged.length > 1 && (total > LIMITS.maxTotalChars || merged[0].role !== 'user')) total -= merged.shift().content.length;
  if (!merged.length || merged[merged.length - 1].role !== 'user') return fail('empty');

  const sesija = typeof body.sesija === 'string' && /^[a-z0-9]{8,40}$/i.test(body.sesija) ? body.sesija : null;
  return {
    ok: true,
    messages: merged,
    lang: body.lang === 'en' ? 'en' : 'hr',
    page: typeof body.page === 'string' ? stripControl(body.page).slice(0, LIMITS.maxPageChars) : '',
    sesija,
    kontekst: body.kontekst === 'javni' || body.kontekst === 'poslovni' ? body.kontekst : '',
    sken: typeof body.sken === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.sken) ? body.sken.toLowerCase() : null
  };
}

/** Poruke za model: korisnički unos omotan oznakama, odgovori asistenta iz povijesti kao običan tekst. */
function toModelMessages(messages) {
  return messages.map((m) => ({ role: m.role, content: m.role === 'user' ? wrapUser(m.content) : m.content }));
}

module.exports = { validateChatBody, toModelMessages, detectInjection, neutralize, wrapUser, USER_TAG };
