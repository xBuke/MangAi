/**
 * Politika čuvanja upita: redakcija osobnih podataka prije zapisa u log i rok čuvanja.
 * Rok (RETENTION.days) primjenjuje funkcija savjetnik_ocisti u bazi (scripts/sql/savjetnik_sigurnost.sql).
 */

const { RETENTION } = require('./config');

/* Tekst obavijesti korisniku. Samo konstanta; ne prikazuje se nigdje dok se ne odluči o objavi. */
const NOTICE_TEXT = {
  hr: 'Razgovaraš s AI savjetnikom, ne s čovjekom. Tvoja pitanja privremeno se čuvaju u anonimiziranom obliku (bez e-pošte, telefona i sličnih osobnih podataka) najviše {DANA} dana radi poboljšanja savjetnika i zaštite od zlouporabe. Nemoj upisivati osobne ni povjerljive podatke. Kontakt podaci šalju se MangAI-ju samo ako to izričito odobriš.',
  en: 'You are talking to an AI advisor, not a human. Your questions are stored temporarily in anonymised form (without email, phone and similar personal data) for at most {DANA} days to improve the advisor and prevent abuse. Please don\'t enter personal or confidential data. Contact details are sent to MangAI only if you explicitly agree.'
};

function noticeText(lang, days) {
  return NOTICE_TEXT[lang === 'en' ? 'en' : 'hr'].replace('{DANA}', String(days || RETENTION.days));
}

const PATTERNS = [
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[e-pošta]'],
  [/\bHR\d{2}[\s]?(?:\d[\s]?){17,19}\b/gi, '[iban]'],
  [/\b(?:\d[ -]?){13,19}\b/g, '[kartica]'],
  [/\b(?:MBO|OIB|JMBG)\D{0,15}\d{6,}/gi, '[identifikator]'],
  [/\b\d{11}\b/g, '[identifikator]'],
  [/(?:\+|00)?\d[\d\s\/().-]{6,}\d/g, '[broj]'],
  [/https?:\/\/\S*[?&](?:token|key|auth|sig)=\S*/gi, '[poveznica]'],
  [/\b(zovem se|moje ime je|ja sam|my name is|i am|i'm)\s+[A-ZČĆŠŽĐ][\p{L}'-]+(?:\s+[A-ZČĆŠŽĐ][\p{L}'-]+)?/gu, '$1 [ime]']
];

/** Uklanja osobne podatke iz teksta koji se zapisuje u log. */
function redactPII(text, maxChars) {
  let t = String(text || '');
  PATTERNS.forEach(([re, rep]) => { t = t.replace(re, rep); });
  const limit = maxChars || RETENTION.maxLoggedChars;
  return t.length > limit ? t.slice(0, limit) + '…' : t;
}

/** Datum do kojeg se zapis smije čuvati. */
function retainUntil(now, days) {
  return new Date((now || new Date()).getTime() + (days || RETENTION.days) * 86400000);
}

module.exports = { redactPII, noticeText, retainUntil, NOTICE_TEXT };
