'use strict';
/**
 * Pristup bazi ureda: jedna Supabase funkcija public.office_api(p_token, p_sql, p_params).
 * Token se izvodi iz ADMIN_SESSION_SECRET (ili se zada u OFFICE_DB_TOKEN); u bazi je samo njegov sha256,
 * pa ni baza ni preglednik nikad ne vide tajnu. Upiti nikad ne sadrže korisnički tekst: sve vrijednosti idu kroz $1 (jsonb).
 */
const crypto = require('node:crypto');

const E = process.env;

function config() {
  return { url: E.OFFICE_SUPABASE_URL || E.CHATLOG_SUPABASE_URL || '', key: E.OFFICE_SUPABASE_KEY || E.CHATLOG_SUPABASE_KEY || '' };
}

function token() {
  if (E.OFFICE_DB_TOKEN) return E.OFFICE_DB_TOKEN;
  if (!E.ADMIN_SESSION_SECRET) return null;
  return crypto.createHmac('sha256', E.ADMIN_SESSION_SECRET).update('mangai-office-db-v1').digest('base64url');
}

/** sha256 tokena: jedino što se upisuje u bazu pri uparivanju (iz njega se token ne može izvesti) */
function fingerprint() {
  const t = token();
  return t ? crypto.createHash('sha256').update(t).digest('hex') : null;
}

function ready() {
  const c = config();
  return Boolean(c.url && c.key && token());
}

class DbError extends Error {
  constructor(code, detail) { super(code); this.code = code; this.detail = detail || ''; }
}

async function httpTransport(sql, params) {
  const c = config();
  let url;
  try { url = new URL(c.url); } catch (e) { throw new DbError('config'); }
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.supabase.co')) throw new DbError('config');
  let r;
  try {
    r = await fetch(url.origin + '/rest/v1/rpc/office_api', {
      method: 'POST',
      headers: { apikey: c.key, 'content-type': 'application/json' },
      body: JSON.stringify({ p_token: token(), p_sql: sql, p_params: params || {} }),
      signal: AbortSignal.timeout(12000)
    });
  } catch (e) {
    throw new DbError('network', String(e && e.message).slice(0, 120));
  }
  const text = await r.text();
  if (!r.ok) {
    let msg = '';
    try { msg = JSON.parse(text).message || ''; } catch (e) { /* nije JSON */ }
    if (msg === 'office_unpaired') throw new DbError('unpaired');
    if (msg === 'office_forbidden') throw new DbError('forbidden');
    if (r.status === 404) throw new DbError('missing');
    throw new DbError('db_' + r.status, msg.slice(0, 200));
  }
  return text ? JSON.parse(text) : null;
}

let transport = httpTransport;

/** Izvrši jedan upit; upit mora vratiti jednu jsonb vrijednost. */
function q(sql, params) {
  if (!ready()) return Promise.reject(new DbError('config'));
  return transport(sql, params || {});
}

/** Poziv funkcije sheme office koja prima i vraća jsonb. */
function fn(name, params) {
  if (!/^[a-z_]+$/.test(name)) throw new DbError('config');
  return q('select office.' + name + '($1)', params || {});
}

module.exports = { q, fn, ready, token, fingerprint, DbError, setTransport: (t) => { transport = t || httpTransport; } };
