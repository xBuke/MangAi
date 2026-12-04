/**
 * Analitika savjetnika: razvrstavanje razgovora u kategorije BEZ spremanja teksta posjetitelja.
 * Iz razgovora se izvode samo oznake iz zatvorenih popisa (industrija, problem, tehnologija, faza),
 * brojke (tokeni, trošak) i zastavice. Jedini slobodan tekst je redigirano pitanje bez odgovora
 * (retention.redactPII, najviše 300 znakova). Kontakt podaci se ovdje nikad ne primaju.
 *
 * Stvarni kontakt (vrsta 'kontakt_potvrden', korisnik je poslao obrazac) i procjena kvalitete
 * leada (polje ai_procjena_leada, automatska procjena pravilima) namjerno su zasebna polja i
 * nikad se ne spajaju u jednu metriku.
 */

const { redactPII } = require('./retention');

const PHASES = ['discovery', 'qualification', 'solution', 'value', 'conversion'];
const LEAD_LEVELS = ['nizak', 'srednji', 'kvalificiran'];
const MAX_QUESTION_CHARS = 300;

function fold(text) {
  return String(text || '').toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

const INDUSTRIES = [
  ['turizam_smjestaj', /\b(hotel|apartman|smjestaj|turist|hostel|kamp|accommodation|vacation rental)/],
  ['ugostiteljstvo', /\b(restoran|kafic|ugostit|konoba|restaurant|cafe)/],
  ['javni_sektor', /\b(opcin|gradsk|javn[aeio]|nabav|ustanov|municipal|public sector|zupanij)/],
  ['zdravstvo', /\b(ordinacij|zubar|klinik|ljecnik|poliklinik|health|dental|clinic)/],
  ['pravo_i_racunovodstvo', /\b(odvjetni|racunovod|knjigovod|law firm|accounting)/],
  ['nekretnine', /\b(nekretnin|agencija za nekretnine|real estate)/],
  ['trgovina', /\b(webshop|trgovin|prodavaonic|retail|e-?commerce)/],
  ['obrt_i_usluge', /\b(obrt|frizer|salon|servis|majstor|craft|barber)/],
  ['proizvodnja_i_logistika', /\b(proizvod|tvornic|logistik|distribuc|manufactur)/],
  ['obrazovanje', /\b(skol[aeiu]|obrazovanj|tecaj|education|school)/]
];

const PROBLEMS = [
  ['rucni_poslovi', /(rucn[oaie]|ponavljaj|administrativ|oduzima vrijeme|manual|repetitive|spreadsheet)/],
  ['korisnicka_podrska', /(korisnick[au] podrsk|ista pitanja|cesta pitanja|upiti gostiju|customer support|faq)/],
  ['rezervacije_i_termini', /(rezervacij|termin|narucivanj|booking|appointment)/],
  ['narudzbe_i_webshop', /(narudzb|webshop|online prodaj|orders?\b)/],
  ['ponude_i_fakturiranje', /(ponud[aeu]|fakturir|racun[ei]\b|invoice|quote)/],
  ['upiti_i_leadovi', /(upit[ai] kupaca|leadov|potencijalni klijenti|kontakt obrazac|lead generation|enquir)/],
  ['vidljivost_i_seo', /(seo\b|vidljivost|google|pretrazivac|visibility)/],
  ['nova_web_stranica', /(nova (web )?stranica|izrada (web )?stranic|redizajn|new website|redesign)/],
  ['pristupacnost', /(pristupacnost|wcag|accessibility)/],
  ['javna_nabava', /(javna nabava|jednostavna nabava|tender|procurement)/],
  ['izvjestavanje_i_podaci', /(izvjestaj|izvjesca|podaci|dashboard|analitik|reporting)/]
];

const TECHNOLOGIES = [
  ['crm', /\b(crm|hubspot|pipedrive|salesforce)/],
  ['erp', /\b(erp|sap\b|odoo|navision)/],
  ['pms_i_kanali_prodaje', /\b(pms|channel manager|booking\.com|airbnb|opera|ota)\b/],
  ['e_racuni_i_fiskalizacija', /(e-?racun|fiskaliz|fina\b)/],
  ['placanje', /(stripe|corvus|paypal|placanj|payment|wspay)/],
  ['poruke_i_chat', /(whatsapp|viber|messenger|sms)/],
  ['e_posta_i_kalendar', /(gmail|outlook|e-?posta|mailchimp|google calendar|kalendar|email)/],
  ['tablice_i_dokumenti', /(excel|google sheets|sheets|tablic|spreadsheet)/],
  ['cms_i_webshop_platforme', /(wordpress|woocommerce|shopify|wix|squarespace|joomla)/],
  ['api_i_webhook', /(\bapi\b|webhook|integracij|integrat)/],
  ['automatizacijski_alati', /(n8n|zapier|make\.com|automatiz)/],
  ['baze_podataka', /(baza podataka|database|sql|supabase|postgres|mysql)/],
  ['ai_modeli', /(chatgpt|openai|claude|gpt|llm|veliki jezicni model)/]
];

const SERVICE_TOPICS = ['web_stranica', 'ai_chatbot', 'automatizacija', 'aplikacija', 'odrzavanje', 'javna_nabava', 'pristupacnost'];
const VALUE_RE = /(koliko kosta|cijen|rok\b|rokov|isplati|roi\b|usted|ponud[au]|how much|price|quote|deadline|worth)/;
const UNSURE_RE = /(nemam (potvrden|podatak|informacij)|nije pronaden|ne mogu potvrditi|ne znam|nisam siguran|nema (toga )?u (mojim )?podacima|i (do not|don't) have (that |this )?(information|data)|i'?m not sure|i can'?t confirm)/;

function labels(table, text) {
  return table.filter(([, re]) => re.test(text)).map(([k]) => k);
}

/** Oznake iz zatvorenih popisa za tekst koji posjetitelj navodi (tekst se ne sprema). */
function classify(userText) {
  const t = fold(userText);
  const industry = labels(INDUSTRIES, t)[0] || 'nepoznato';
  return { industrija: industry, problemi: labels(PROBLEMS, t), tehnologije: labels(TECHNOLOGIES, t) };
}

function detectPhase({ userTurns, question, tema, contact, labelsFound, summary }) {
  const q = fold(question);
  if (summary || contact || tema === 'kontakt') return 'conversion';
  if (tema === 'cijena' || tema === 'rok_i_suradnja' || VALUE_RE.test(q)) return 'value';
  const known = labelsFound.problemi.length > 0 && (labelsFound.industrija !== 'nepoznato' || labelsFound.tehnologije.length > 0);
  if (userTurns >= 2 && known && SERVICE_TOPICS.indexOf(tema) !== -1) return 'solution';
  if (userTurns >= 2 && (labelsFound.industrija !== 'nepoznato' || labelsFound.tehnologije.length > 0 || labelsFound.problemi.length > 0)) return 'qualification';
  return 'discovery';
}

/** Automatska procjena kvalitete leada (pravila, ne potvrda). Nije isto što i poslan kontakt. */
function estimateLead({ userTurns, labelsFound, phase }) {
  let score = 0;
  if (labelsFound.industrija !== 'nepoznato') score += 1;
  if (labelsFound.problemi.length) score += 1;
  if (labelsFound.tehnologije.length) score += 1;
  if (userTurns >= 3) score += 1;
  if (phase === 'value' || phase === 'conversion') score += 1;
  return score >= 4 ? 'kvalificiran' : score >= 2 ? 'srednji' : 'nizak';
}

/** Razlog zbog kojeg odgovor nije potvrđen (ili null ako jest). */
function unansweredReason({ guard, error, reply, chunks, question, tema }) {
  if (error) return 'greska';
  if (guard) return 'pravila';
  if (reply && UNSURE_RE.test(fold(reply))) return 'model_nesiguran';
  if (!(chunks && chunks.length) && tema !== 'nevezano' && String(question || '').length >= 15) return 'nema_izvora';
  return null;
}

function usageFields(u, costUsd, tier) {
  return {
    ulaz_tokena: Math.max(0, Math.round((u && u.inputTokens) || 0)),
    izlaz_tokena: Math.max(0, Math.round((u && u.outputTokens) || 0)),
    trosak_usd: Math.max(0, Number(costUsd) || 0),
    razina_modela: tier || null
  };
}

/**
 * Red analitike za jedan upit. Ne prima ni ne vraća pun tekst razgovora.
 * @param {{sessionKey:string, lang:string, userMessages:string[], reply?:string, tema?:string, contact?:boolean,
 *   guard?:string|null, chunks?:object[], usage?:object, costUsd?:number, tier?:string, error?:boolean, summary?:boolean, refusal?:boolean}} i
 */
function buildQuestionEvent(i) {
  const userMessages = i.userMessages || [];
  const question = userMessages[userMessages.length - 1] || '';
  const found = classify(userMessages.join(' '));
  const tema = i.tema || 'ostalo';
  const phase = detectPhase({ userTurns: userMessages.length, question, tema, contact: !!i.contact, labelsFound: found, summary: !!i.summary });
  const reason = i.refusal ? null : unansweredReason({ guard: i.guard, error: i.error, reply: i.reply, chunks: i.chunks, question, tema });
  return Object.assign({
    vrsta: i.summary ? 'sazetak' : 'pitanje',
    sesija: i.sessionKey,
    jezik: i.lang === 'en' ? 'en' : 'hr',
    faza: phase,
    industrija: found.industrija,
    problemi: found.problemi,
    tehnologije: found.tehnologije,
    tema,
    neodgovoreno: !!reason,
    razlog_neodgovoreno: reason,
    pitanje_neodgovoreno: reason ? redactPII(question, MAX_QUESTION_CHARS) : null,
    ai_procjena_leada: estimateLead({ userTurns: userMessages.length, labelsFound: found, phase })
  }, usageFields(i.usage, i.costUsd, i.tier));
}

/** Red za potvrđen kontakt (korisnik je poslao obrazac). Bez ikakvih kontakt podataka i bez procjene leada. */
function buildContactEvent({ sessionKey, lang, source }) {
  return { vrsta: 'kontakt_potvrden', sesija: sessionKey, jezik: lang === 'en' ? 'en' : 'hr', izvor: source };
}

module.exports = { PHASES, LEAD_LEVELS, MAX_QUESTION_CHARS, classify, detectPhase, estimateLead, unansweredReason, buildQuestionEvent, buildContactEvent, fold };
