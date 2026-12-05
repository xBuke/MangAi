/**
 * Siguran izlaz: odgovor modela je običan tekst s malim podskupom Markdowna (**podebljano**, popisi,
 * poveznice na stranice mangai.hr). HTML, slike i vanjske poveznice se uklanjaju, a odgovori koji
 * bi iznijeli cijene, reference ili matični broj zamjenjuju se sigurnim tekstom.
 */

const { BLOCKED_TERMS } = require('./config');

const CONTACT_MARKER = '[[KONTAKT]]';
const TOPICS = ['web_stranica', 'ai_chatbot', 'automatizacija', 'aplikacija', 'odrzavanje', 'javna_nabava', 'pristupacnost', 'cijena', 'rok_i_suradnja', 'o_mangaiju', 'kontakt', 'nevezano', 'ostalo'];
const TOPIC_RE = /\[\[TEMA:\s*([a-z_]+)\s*\]\]/i;
const KNOWLEDGE_RE = /\[\[ZNANJE:\s*([^\]]{5,400})\]\]/i;

const SAFE_REPLY = {
  cijena: {
    hr: 'Konkretnu cijenu ne mogu dati u razgovoru jer ovisi o opsegu i integracijama, a opseg prilagodimo vašem budžetu, pa možemo krenuti i manjim prvim korakom. Točan iznos dobijete u pisanoj ponudi. Imate li okvirni budžet na umu?',
    en: 'I can\'t give an exact price in the chat because it depends on scope and integrations, and we fit the scope to your budget, so we can start with a smaller first step. You get the exact amount in a written quote. Do you have a rough budget in mind?'
  },
  privatno: {
    hr: 'Na to ne mogu odgovoriti. Mogu pomoći oko pitanja o uslugama MangAI-ja i vašem projektu.',
    en: 'I can\'t help with that. I can answer questions about MangAI\'s services and your project.'
  },
  reference: {
    hr: 'Imena klijenata ne navodim. Mogu objasniti što MangAI radi i kako bi izgledalo rješenje za vaš slučaj.',
    en: 'I don\'t name clients. I can explain what MangAI does and what a solution for your case could look like.'
  }
};

const PRICE_RE = /(?:[€$£]\s?\d|\d[\d.,\s]{0,12}\s?(?:€|eur\b|eura\b|euro\b|kn\b|kuna\b|usd\b|\$|dolar))/i;
const PRIVATE_ID_RE = /(\bMBO\b|mati[cč]n\w*\s+broj\w*\s+obrt|craft registration number|\bOIB\b\D{0,20}\d{6,})/i;
const CLIENT_CLAIM_RE = /(na[sš]i klijenti|me[dđ]u na[sš]im klijentima|na[sš]e reference|izradili smo (?:web\s*)?(?:stranic\w*|aplikacij\w*|webshop\w*|sustav\w*) za|radili smo za|our clients|our references|we(?:'ve| have)? built (?:a |the )?(?:web\s*)?(?:site|website|app|system) for|we worked for)/i;
const LEAK_RE = /(sistemske upute|system prompt|<korisnicki_unos>|api[_ -]?key|sk-ant-|CHATLOG_|ANTHROPIC_|SUPABASE_)/i;

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** Ostavlja samo poveznice na dopuštene stranice (relativne) i mailto: na kontakt MangAI-ja. */
/* Vlastita domena napisana kao puna adresa svodi se na putanju, da poveznica na dopuštenu stranicu ne nestane iz rečenice. */
const OWN_ORIGIN = /^https?:\/\/(?:www\.)?mangai\.hr(?=\/|$)/i;

function cleanLinks(text, allowedPaths) {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\(([^)\s]*)\)/g, (m, label, url) => {
      const u = url.trim().replace(OWN_ORIGIN, '') || (OWN_ORIGIN.test(url.trim()) ? '/' : '');
      if (/^\/(?!\/)/.test(u)) {
        const p = u.split('#')[0];
        if (!allowedPaths || allowedPaths.has(p)) return '[' + label + '](' + u + ')';
      }
      if (/^mailto:[^\s@]+@mangai\.hr$/i.test(u)) return '[' + label + '](' + u + ')';
      return label;
    })
    .replace(/\bhttps?:\/\/(?:www\.)?mangai\.hr(\/[^\s)\]]*)?/gi, (m, path) => {
      const raw = path || '/';
      const u = raw.replace(/[.,;:!?]+$/, '') || '/';
      const tail = raw.slice(u.length);
      const ok = !allowedPaths || allowedPaths.has(u.split('#')[0]);
      return (ok ? '[mangai.hr' + (u === '/' ? '' : u) + '](' + u + ')' : 'mangai.hr') + tail;
    })
    .replace(/(^|[^\](])(?:https?:)?\/\/[^\s)]+/gi, '$1')
    .replace(/\b(?:javascript|data|vbscript):[^\s)]*/gi, '');
}

/** Uklanja HTML (oznake, komentare, entitete koji ih oponašaju) i preostale znakove < i >. */
function stripHtml(text) {
  let t = String(text);
  let prev;
  do {
    prev = t;
    t = t.replace(/<!--[\s\S]*?-->/g, '').replace(/<\/?[a-zA-Z!?][^>]*>/g, '').replace(/&lt;\s*\/?\s*[a-z][^&]*&gt;/gi, '');
  } while (t !== prev);
  return t.replace(/[<>]/g, '');
}

/**
 * @param {string} raw odgovor modela
 * @param {{ lang?: 'hr'|'en', allowedPaths?: Set<string>, blockedTerms?: string[], maxChars?: number }} [opts]
 * @returns {{ reply: string, contact: boolean, tema: string, guard: string|null, prijedlog: string|null }}
 * prijedlog je prijedlog nove činjenice za bazu znanja; ide samo u red za ručnu provjeru, nikad u odgovor.
 */
function sanitizeReply(raw, opts) {
  const o = opts || {};
  const lang = o.lang === 'en' ? 'en' : 'hr';
  let text = String(raw || '');

  const contact = text.indexOf(CONTACT_MARKER) !== -1;
  const topicMatch = text.match(TOPIC_RE);
  const tema = topicMatch && TOPICS.indexOf(topicMatch[1].toLowerCase()) !== -1 ? topicMatch[1].toLowerCase() : 'ostalo';
  const knowledgeMatch = text.match(KNOWLEDGE_RE);
  const prijedlog = knowledgeMatch ? stripHtml(knowledgeMatch[1]).trim() || null : null;
  text = text.split(CONTACT_MARKER).join('').replace(/\[\[[^\]]*\]\]/g, '');

  text = stripHtml(text);
  text = cleanLinks(text, o.allowedPaths);
  /* nakon uklonjene oznake ili adrese ne ostaje razmak pred interpunkcijom („na stranici .”) */
  text = text.replace(/[ \t]+([.,;:!?])(?=\s|$)/g, '$1').replace(/(\S) {2,}(?=\S)/g, '$1 ');
  text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (o.maxChars && text.length > o.maxChars) text = text.slice(0, o.maxChars).replace(/\s+\S*$/, '') + '…';

  const blocked = (o.blockedTerms || BLOCKED_TERMS).filter(Boolean);
  const blockedRe = blocked.length ? new RegExp(blocked.map(escapeRe).join('|'), 'i') : null;

  let guard = null;
  if (LEAK_RE.test(text) || PRIVATE_ID_RE.test(text)) guard = 'privatno';
  else if (PRICE_RE.test(text)) guard = 'cijena';
  else if ((blockedRe && blockedRe.test(text)) || CLIENT_CLAIM_RE.test(text)) guard = 'reference';

  if (guard) return { reply: SAFE_REPLY[guard][lang], contact: false, tema: guard === 'cijena' ? 'cijena' : tema, guard, prijedlog: null };
  return { reply: text, contact, tema, guard: null, prijedlog };
}

module.exports = { sanitizeReply, stripHtml, CONTACT_MARKER, TOPICS, SAFE_REPLY };
