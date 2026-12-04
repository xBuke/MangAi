/**
 * Pohrana za rate limit, budžet i potrošnju razgovora: Supabase RPC funkcije
 * (scripts/sql/savjetnik_sigurnost.sql). Sve je atomarno u bazi pa radi i uz više paralelnih
 * serverless instanci; u memoriji instance se ne drži ništa.
 *
 * Sučelje pohrane (isto koristi i testna implementacija):
 *   rateLimit(key, windowSeconds, max)      → { allowed, count, retryAfter }
 *   reserveBudget(day, usd, limitUsd)       → { allowed, spentUsd }
 *   adjustBudget(day, deltaUsd)             → void
 *   conversationState(sessionKey)           → { queries, inputTokens, outputTokens, costUsd }
 *   recordConversation(sessionKey, usage)   → isto kao conversationState
 */

const crypto = require('crypto');

function hashKey(value, salt) {
  return crypto.createHash('sha256').update(String(salt || '') + '|' + String(value)).digest('hex').slice(0, 32);
}

function createSupabaseStore(opts) {
  const env = (opts && opts.env) || process.env;
  const doFetch = (opts && opts.fetch) || fetch;
  const url = env.CHATLOG_SUPABASE_URL;
  const key = env.CHATLOG_SUPABASE_KEY;
  const token = env.CHATLOG_TOKEN;

  async function rpc(name, params) {
    if (!url || !key || !token) throw new Error('pohrana nije konfigurirana');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const r = await doFetch(url + '/rest/v1/rpc/' + name, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'content-type': 'application/json', apikey: key },
        body: JSON.stringify(Object.assign({ p_token: token }, params))
      });
      if (!r.ok) throw new Error('RPC ' + name + ': ' + r.status);
      return await r.json();
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    configured() { return Boolean(url && key && token); },

    async rateLimit(k, windowSeconds, max) {
      const d = await rpc('savjetnik_rate_limit', { p_kljuc: k, p_prozor_s: windowSeconds, p_max: max });
      return { allowed: !!d.dopusteno, count: Number(d.broj) || 0, retryAfter: Number(d.ponovi_za_s) || 0 };
    },

    async reserveBudget(day, usd, limitUsd) {
      const d = await rpc('savjetnik_budzet_rezerviraj', { p_dan: day, p_iznos: usd, p_limit: limitUsd });
      return { allowed: !!d.dopusteno, spentUsd: Number(d.potroseno) || 0 };
    },

    async adjustBudget(day, deltaUsd) {
      await rpc('savjetnik_budzet_uskladi', { p_dan: day, p_razlika: deltaUsd });
    },

    async conversationState(sessionKey) {
      const d = await rpc('savjetnik_razgovor_stanje', { p_sesija: sessionKey });
      return normalizeConversation(d);
    },

    async recordConversation(sessionKey, usage) {
      const d = await rpc('savjetnik_razgovor_zapisi', {
        p_sesija: sessionKey, p_ulaz: usage.inputTokens, p_izlaz: usage.outputTokens, p_trosak: usage.costUsd
      });
      return normalizeConversation(d);
    }
  };
}

function normalizeConversation(d) {
  return {
    queries: Number(d && d.upita) || 0,
    inputTokens: Number(d && d.ulaz_tokena) || 0,
    outputTokens: Number(d && d.izlaz_tokena) || 0,
    costUsd: Number(d && d.trosak_usd) || 0
  };
}

module.exports = { createSupabaseStore, hashKey };
