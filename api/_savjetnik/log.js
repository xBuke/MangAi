/**
 * Zapis upita (Supabase, tablica web_chat_upiti preko RPC-a zabiljezi_chat_upit).
 * Pitanja i odgovori zapisuju se tek nakon redakcije osobnih podataka (retention.redactPII);
 * rok čuvanja provodi funkcija savjetnik_ocisti (scripts/sql/savjetnik_sigurnost.sql).
 */

const { redactPII } = require('./retention');

function createLogger(opts) {
  const env = (opts && opts.env) || process.env;
  const doFetch = (opts && opts.fetch) || fetch;

  return async function logUpit(row) {
    const url = env.CHATLOG_SUPABASE_URL;
    const key = env.CHATLOG_SUPABASE_KEY;
    const token = env.CHATLOG_TOKEN;
    if (!url || !key || !token) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const r = await doFetch(url + '/rest/v1/rpc/zabiljezi_chat_upit', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'content-type': 'application/json', apikey: key },
        body: JSON.stringify({
          p_token: token,
          p_vrsta: row.vrsta || 'pitanje',
          p_sesija: row.sesija || null,
          p_jezik: row.jezik || null,
          p_stranica: row.stranica || null,
          p_pitanje: row.pitanje ? redactPII(row.pitanje) : null,
          p_odgovor: row.odgovor ? redactPII(row.odgovor) : null,
          p_tema: row.tema || null,
          p_kontakt: !!row.kontakt,
          p_izvori: row.izvori || null,
          p_greska: row.greska || null,
          p_trajanje_ms: row.trajanje_ms || null
        })
      });
      if (!r.ok) console.error('Zapis upita nije uspio:', r.status);
    } catch (e) {
      console.error('Zapis upita nije uspio:', e && e.message);
    } finally {
      clearTimeout(timer);
    }
  };
}

module.exports = { createLogger };
