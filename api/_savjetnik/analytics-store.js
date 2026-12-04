/**
 * Pohrana analitike (Supabase RPC, scripts/sql/savjetnik_analitika.sql). Datoteka nije pokrenuta na bazi.
 *
 *  - zapis analitike i prijedloga znanja: token za zapis (CHATLOG_TOKEN, isti kao za upite)
 *  - čitanje: samo admin (api/admin.js, nakon provjere sesije) s tokenom za čitanje (CHATLOG_READ_TOKEN)
 *  - brisanje po roku: purgeExpired; NIKAD se ne poziva automatski, samo ručno ili iz budućeg zadatka;
 *    traži vlastiti token CHATLOG_PURGE_TOKEN
 *
 * Prijedlozi činjenica za bazu znanja ulaze isključivo u red za ručnu provjeru sa statusom 'na_cekanju'
 * (tablica savjetnik_prijedlozi_znanja). Ništa se ne upisuje u javnu bazu znanja.
 */

const { RETENTION } = require('./config');
const { redactPII } = require('./retention');
const { stripHtml } = require('./sanitize');

const MAX_SUGGESTION_CHARS = 300;

async function callRpc({ env, fetch: doFetch, name, params, timeoutMs }) {
  const url = env.CHATLOG_SUPABASE_URL;
  const key = env.CHATLOG_SUPABASE_KEY;
  if (!url || !key) throw new Error('pohrana nije konfigurirana');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || 2500);
  try {
    const r = await doFetch(url + '/rest/v1/rpc/' + name, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json', apikey: key },
      body: JSON.stringify(params)
    });
    if (!r.ok) throw new Error('RPC ' + name + ': ' + r.status);
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  } finally {
    clearTimeout(timer);
  }
}

/** Zapis analitike i prijedloga znanja (poziva ga servis; greške nikad ne smiju srušiti odgovor). */
function createAnalyticsWriter(opts) {
  const env = (opts && opts.env) || process.env;
  const doFetch = (opts && opts.fetch) || fetch;

  async function write(name, params) {
    if (!env.CHATLOG_TOKEN) return;
    try {
      await callRpc({ env, fetch: doFetch, name, params: Object.assign({ p_token: env.CHATLOG_TOKEN }, params) });
    } catch (e) {
      console.error('Zapis analitike nije uspio:', e && e.message);
    }
  }

  return {
    async event(row) {
      const clean = Object.assign({}, row);
      if (clean.pitanje_neodgovoreno) clean.pitanje_neodgovoreno = redactPII(clean.pitanje_neodgovoreno, 300);
      await write('savjetnik_analitika_zapisi', { p_red: clean });
    },
    async suggestion({ sesija, jezik, text }) {
      const t = redactPII(stripHtml(text || ''), MAX_SUGGESTION_CHARS).trim();
      if (!t) return;
      await write('savjetnik_prijedlog_znanja_dodaj', { p_sesija: sesija || null, p_jezik: jezik === 'en' ? 'en' : 'hr', p_tekst: t });
    }
  };
}

/** Čitanje redaka analitike i prijedloga na čekanju; samo za admin (api/admin.js). */
async function fetchAnalyticsRows({ env, fetch: doFetch, days }) {
  const token = env.CHATLOG_READ_TOKEN;
  if (!token) throw new Error('token za čitanje nije postavljen');
  return callRpc({ env, fetch: doFetch || fetch, name: 'savjetnik_analitika_pregled', params: { p_token: token, p_dana: days }, timeoutMs: 15000 });
}

/**
 * Briše podatke analitike i prijedloge starije od roka (zadano RETENTION.days iz config.js).
 * Ne pokreće se automatski: nijedan handler je ne poziva.
 */
async function purgeExpired(opts) {
  const o = opts || {};
  const env = o.env || process.env;
  const days = o.days || RETENTION.days;
  const token = env.CHATLOG_PURGE_TOKEN;
  if (!token) throw new Error('CHATLOG_PURGE_TOKEN nije postavljen');
  return callRpc({ env, fetch: o.fetch || fetch, name: 'savjetnik_analitika_ocisti', params: { p_token: token, p_dana: days }, timeoutMs: 15000 });
}

module.exports = { createAnalyticsWriter, fetchAnalyticsRows, purgeExpired, MAX_SUGGESTION_CHARS };
