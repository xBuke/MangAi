'use strict';
/**
 * Trezor ureda: pristupni tokeni vanjskih servisa (OAuth) spremljeni u bazi ŠIFRIRANI.
 * - Ključ šifriranja izvodi se iz ADMIN_SESSION_SECRET (postoji samo na poslužitelju); u bazi je samo šifrat (AES-256-GCM).
 * - Uz šifrat stoji mali javni opis (adresa računa, vrijeme spajanja) koji sučelje smije prikazati.
 * - Tokeni nikad ne idu u preglednik, u poruke agentima ni u zapisnik.
 */
const crypto = require('node:crypto');
const db = require('./db');

const E = process.env;
const key = (label) => crypto.createHmac('sha256', String(E.ADMIN_SESSION_SECRET || '')).update('mangai-office-' + label).digest();
const ready = () => Boolean(E.ADMIN_SESSION_SECRET);

function seal(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key('vault-v1'), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function unseal(box) {
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key('vault-v1'), Buffer.from(box.iv, 'base64'));
    d.setAuthTag(Buffer.from(box.tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8'));
  } catch (e) { return null; } // promijenjena tajna sesije ili oštećen zapis: treba ponovno spajanje
}

const upsert = (k, v) => db.q("with u as (insert into settings (key, value) values ($1->>'k', $1->'v') on conflict (key) do update set value = excluded.value, updated_at = now() returning 1) select to_jsonb(count(*)) from u", { k, v });
const remove = (k) => db.q("with u as (delete from settings where key = $1->>'k' returning 1) select to_jsonb(count(*)) from u", { k });
const read = (k) => db.q("select to_jsonb(s.value) from settings s where s.key = $1->>'k'", { k });

/** Sprema tajni dio šifrirano, javni dio čitljivo. */
async function put(name, secret, pub) { await upsert('vault:' + name, Object.assign({}, pub || {}, { box: seal(secret) })); }

/** Vraća { secret, pub } ili null. */
async function get(name) {
  const row = await read('vault:' + name);
  if (!row || !row.box) return null;
  const secret = unseal(row.box);
  if (!secret) return null;
  const pub = Object.assign({}, row); delete pub.box;
  return { secret, pub };
}

const drop = (name) => remove('vault:' + name);

/* ---------- potpisano stanje za OAuth povratak (kolačić sesije je SameSite=Strict, pa na povratku s tuđe domene ne stiže) */

async function issueState(provider) {
  const nonce = crypto.randomBytes(12).toString('base64url');
  const p = provider + '.' + (Date.now() + 600000) + '.' + nonce;
  await upsert('oauth_pending:' + provider, { nonce });
  return p + '.' + crypto.createHmac('sha256', key('oauth-state-v1')).update(p).digest('base64url');
}

/** Provjerava potpis, rok i jednokratnost; vraća naziv pružatelja ili null. */
async function redeemState(state) {
  const m = /^([a-z]{3,12})\.(\d{13})\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{43})$/.exec(String(state || ''));
  if (!m || Number(m[2]) < Date.now()) return null;
  const want = crypto.createHmac('sha256', key('oauth-state-v1')).update(m[1] + '.' + m[2] + '.' + m[3]).digest('base64url');
  if (!crypto.timingSafeEqual(Buffer.from(want), Buffer.from(m[4]))) return null;
  const pending = await read('oauth_pending:' + m[1]);
  if (!pending || pending.nonce !== m[3]) return null;
  await remove('oauth_pending:' + m[1]);
  return m[1];
}

/* ---------- radnje koje čekaju odobrenje: što se točno izvršava kad vlasnik odobri */

async function stash(payload) { const k = crypto.randomUUID(); await upsert('exec:' + k, payload); return k; }
const peek = (k) => read('exec:' + k);
const discard = (k) => remove('exec:' + k);

module.exports = { ready, put, get, drop, issueState, redeemState, stash, peek, discard, _seal: seal, _unseal: unseal };
