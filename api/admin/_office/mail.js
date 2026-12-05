'use strict';
/**
 * Pošta ureda: Zoho Mail i Gmail preko njihovih službenih API-ja (OAuth, bez lozinki).
 * - Agenti mogu ČITATI popis i sadržaj poruka. Slanje postoji samo kao radnja koju sustav izvrši NAKON vlasnikova odobrenja.
 * - Tokeni su šifrirani u trezoru (vault.js); klijentski ID i tajna su u varijablama okruženja.
 * - Sadržaj poruka je podatak iz vanjskog svijeta: agentima se predaje označen kao podatak, nikad kao naredba.
 */
const vault = require('./vault');

const E = process.env;
const env = (k) => String(E[k] || '').trim(); // zalijepljena vrijednost često ima razmak ili novi red na kraju
/* Zoho drži račune u odvojenim podatkovnim centrima; prijava i API moraju ići u onaj u kojem je račun. */
const ZOHO_DC = { eu: 'zoho.eu', com: 'zoho.com', in: 'zoho.in', 'com.au': 'zoho.com.au', jp: 'zoho.jp', sa: 'zoho.sa', uk: 'zoho.uk', ca: 'zohocloud.ca' };
const ZOHO_DOMAINS = Object.values(ZOHO_DC);
/** Domena centra iz Zohova odgovora (`accounts-server`) ili spremljena uz račun; sve što nije Zohov poslužitelj se odbacuje. */
function zohoDomain(server) {
  const m = /^(?:https:\/\/)?accounts\.([a-z.]+)\/?$/.exec(String(server || '').trim().toLowerCase());
  return m && ZOHO_DOMAINS.includes(m[1]) ? m[1] : null;
}
const PROVIDERS = {
  zoho: {
    label: 'Zoho Mail',
    client: () => ({ id: env('OFFICE_ZOHO_CLIENT_ID'), secret: env('OFFICE_ZOHO_CLIENT_SECRET') }),
    domain: (known) => zohoDomain('accounts.' + (known || '')) || ZOHO_DC[env('OFFICE_ZOHO_DC').toLowerCase().replace(/^\./, '')] || ZOHO_DC.eu,
    auth() { return 'https://accounts.' + this.domain() + '/oauth/v2/auth'; },
    token(known) { return 'https://accounts.' + this.domain(known) + '/oauth/v2/token'; },
    scope: 'ZohoMail.messages.READ,ZohoMail.messages.CREATE,ZohoMail.accounts.READ'
  },
  gmail: {
    label: 'Gmail',
    client: () => ({ id: env('OFFICE_GOOGLE_CLIENT_ID'), secret: env('OFFICE_GOOGLE_CLIENT_SECRET') }),
    auth: () => 'https://accounts.google.com/o/oauth2/v2/auth',
    token: () => 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send'
  }
};
const STATE_NAME = { zoho: 'zoho', gmail: 'google' }; // naziv u potpisanom stanju (samo mala slova)
const FROM_STATE = { zoho: 'zoho', google: 'gmail' };

class MailError extends Error { constructor(code, message) { super(message || code); this.code = code; } }
const configured = (p) => Boolean(PROVIDERS[p] && PROVIDERS[p].client().id && PROVIDERS[p].client().secret && vault.ready());
const qs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');

async function http(url, opts, what) {
  let r;
  try { r = await fetch(url, Object.assign({ signal: AbortSignal.timeout(15000) }, opts || {})); }
  catch (e) { throw new MailError('network', what + ': servis nije dostupan'); }
  const text = await r.text();
  let data = null; try { data = JSON.parse(text); } catch (e) { /* nije JSON */ }
  if (!r.ok) throw new MailError('http_' + r.status, what + ': ' + r.status + ' ' + String((data && (data.error_description || (data.error && data.error.message) || data.error || (data.status && data.status.description))) || '').slice(0, 160));
  return data;
}

/* ---------- spajanje (OAuth, tijek s autorizacijskim kodom) ---------- */

async function connectUrl(p, redirectUri) {
  if (!configured(p)) throw new MailError('not_configured', 'Nedostaju klijentski ID i tajna za ' + PROVIDERS[p].label + '.');
  const state = await vault.issueState(STATE_NAME[p]);
  return PROVIDERS[p].auth() + '?' + qs({ client_id: PROVIDERS[p].client().id, redirect_uri: redirectUri, response_type: 'code', scope: PROVIDERS[p].scope, access_type: 'offline', prompt: 'consent', state });
}

const WHY = {
  invalid_client: 'Zoho ne poznaje taj Client ID u podatkovnom centru računa. Provjeri Client ID i da je klijent napravljen pod istim Zoho računom koji spajaš.',
  invalid_client_secret: 'Client Secret nije točan. Upiši ga ponovno u Vercel i objavi.',
  invalid_code: 'Kod prijave je istekao ili je već iskorišten. Pokreni spajanje ponovno.',
  invalid_grant: 'Kod prijave je istekao ili je već iskorišten. Pokreni spajanje ponovno.'
};

async function tokenCall(p, form, known) {
  const c = PROVIDERS[p].client();
  const d = await http(PROVIDERS[p].token(known), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: qs(Object.assign({ client_id: c.id, client_secret: c.secret }, form)) }, 'Prijava na ' + PROVIDERS[p].label);
  if (!d || !d.access_token) {
    const err = String((d && d.error) || '');
    throw new MailError('token', PROVIDERS[p].label + ': ' + (WHY[err] || 'prijava nije uspjela: ' + String((d && (d.error_description || d.error)) || 'nema tokena').slice(0, 100)));
  }
  return d;
}

/** `server` je Zohov `accounts-server` iz povratka s prijave: kaže u kojem je centru račun. */
async function finishConnect(state, code, redirectUri, server) {
  const p = FROM_STATE[await vault.redeemState(state)];
  if (!p || !configured(p)) throw new MailError('state', 'Zahtjev za spajanje nije valjan ili je istekao. Pokreni spajanje ponovno iz ureda.');
  const dc = p === 'zoho' ? zohoDomain(server) || PROVIDERS.zoho.domain() : undefined;
  const d = await tokenCall(p, { grant_type: 'authorization_code', code, redirect_uri: redirectUri }, dc);
  if (!d.refresh_token) throw new MailError('token', PROVIDERS[p].label + ' nije vratio trajni token. Ukloni pristup aplikaciji kod pružatelja pa spoji ponovno.');
  const secret = { refresh: d.refresh_token, access: d.access_token, exp: Date.now() + (Number(d.expires_in) || 3000) * 1000 };
  const who = await identity(p, secret.access, dc);
  await vault.put('mail:' + p, secret, Object.assign({ connected_at: new Date().toISOString() }, dc ? { dc } : {}, who));
  return { provider: p, email: who.email };
}

async function session(p) {
  const v = await vault.get('mail:' + p);
  if (!v) throw new MailError('not_connected', PROVIDERS[p] ? PROVIDERS[p].label + ' nije spojen.' : 'Nepoznat račun pošte.');
  if (v.secret.exp > Date.now() + 60000) return { token: v.secret.access, pub: v.pub };
  const d = await tokenCall(p, { grant_type: 'refresh_token', refresh_token: v.secret.refresh }, v.pub && v.pub.dc);
  const secret = { refresh: d.refresh_token || v.secret.refresh, access: d.access_token, exp: Date.now() + (Number(d.expires_in) || 3000) * 1000 };
  await vault.put('mail:' + p, secret, v.pub);
  return { token: secret.access, pub: v.pub };
}

const disconnect = (p) => vault.drop('mail:' + p);

/* ---------- pomoćno: HTML u čisti tekst, zaglavlja, adrese ---------- */

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const entities = (s) => String(s || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 31 && n < 0x10ffff ? String.fromCodePoint(n) : ' '; }
  return ENT[e.toLowerCase()] !== undefined ? ENT[e.toLowerCase()] : m;
});
function plain(html, max) {
  const t = entities(String(html || '')
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d|blockquote)>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > max ? t.slice(0, max) + '\n[… skraćeno, poruka ima ' + t.length + ' znakova]' : t;
}
const ADDR = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[a-z]{2,}$/i;
/** Primatelji: jedna do pet adresa odvojenih zarezom; sve drugo se odbija prije nego išta ode van. */
function recipients(s) {
  const list = String(s || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean);
  if (!list.length || list.length > 5 || !list.every((x) => ADDR.test(x))) return null;
  return list;
}
const oneLine = (s, n) => String(s || '').replace(/[\r\n]+/g, ' ').trim().slice(0, n);

/* ---------- Zoho ---------- */

const zapi = (dc) => 'https://mail.' + PROVIDERS.zoho.domain(dc) + '/api';
const zhead = (token) => ({ authorization: 'Zoho-oauthtoken ' + token, accept: 'application/json' });

async function zohoIdentity(token, dc) {
  const d = await http(zapi(dc) + '/accounts', { headers: zhead(token) }, 'Zoho račun');
  const a = (d && d.data && d.data[0]) || {};
  const email = a.primaryEmailAddress || a.mailboxAddress || a.incomingUserName || (a.emailAddress && a.emailAddress[0] && a.emailAddress[0].mailId) || '';
  if (!a.accountId || !email) throw new MailError('account', 'Zoho nije vratio podatke o računu.');
  return { email: String(email), account_id: String(a.accountId) };
}

const zoho = {
  async list(s, o) {
    const d = await http(zapi(s.pub.dc) + '/accounts/' + s.pub.account_id + '/messages/view?' + qs({ limit: o.limit, status: o.unread ? 'unread' : 'all', includesent: o.sent ? 'true' : undefined }), { headers: zhead(s.token) }, 'Zoho popis');
    return ((d && d.data) || []).filter((m) => m.messageId && m.folderId).map((m) => ({
      id: m.folderId + ':' + m.messageId, from: entities(m.fromAddress || m.sender), to: entities(m.toAddress), subject: entities(m.subject), summary: entities(m.summary),
      date: new Date(Number(m.receivedTime || m.sentDateInGMT)).toISOString(), unread: String(m.status) === '0'
    }));
  },
  async read(s, id) {
    const m = /^(\d{5,25}):(\d{5,25})$/.exec(String(id));
    if (!m) throw new MailError('bad_id', 'Neispravna oznaka poruke.');
    const d = await http(zapi(s.pub.dc) + '/accounts/' + s.pub.account_id + '/folders/' + m[1] + '/messages/' + m[2] + '/content', { headers: zhead(s.token) }, 'Zoho poruka');
    return plain(d && d.data && d.data.content, 6000);
  },
  async send(s, mail) {
    // odgovor u istoj niti: Zoho „Reply to an email” (POST …/messages/{messageId}, action reply); inače nova poruka
    const r = mail.reply ? /^(\d{5,25}):(\d{5,25})$/.exec(String(mail.reply)) : null;
    if (mail.reply && !r) throw new MailError('bad_id', 'Neispravna oznaka poruke na koju se odgovara.');
    await http(zapi(s.pub.dc) + '/accounts/' + s.pub.account_id + '/messages' + (r ? '/' + r[2] : ''), { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, zhead(s.token)),
      body: JSON.stringify(Object.assign({ fromAddress: s.pub.email, toAddress: mail.to.join(','), subject: mail.subject, content: mail.body, mailFormat: 'plaintext' }, r ? { action: 'reply' } : {})) }, r ? 'Zoho odgovor' : 'Zoho slanje');
  }
};

/* ---------- Gmail ---------- */

const GAPI = 'https://gmail.googleapis.com/gmail/v1/users/me';
const ghead = (token) => ({ authorization: 'Bearer ' + token, accept: 'application/json' });
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const header = (msg, name) => (((msg.payload && msg.payload.headers) || []).find((h) => String(h.name).toLowerCase() === name) || {}).value || '';

function gmailBody(part) {
  if (!part) return '';
  const data = part.body && part.body.data ? Buffer.from(part.body.data, 'base64url').toString('utf8') : '';
  if (part.mimeType === 'text/plain' && data) return data;
  const kids = part.parts || [];
  const text = kids.map(gmailBody).find(Boolean);
  if (text) return text;
  return part.mimeType === 'text/html' && data ? data : '';
}

const gmail = {
  async list(s, o) {
    const q = [o.query || 'in:inbox', o.unread ? 'is:unread' : ''].join(' ').trim();
    const d = await http(GAPI + '/messages?' + qs({ maxResults: o.limit, q }), { headers: ghead(s.token) }, 'Gmail popis');
    const ids = ((d && d.messages) || []).map((m) => m.id).slice(0, o.limit);
    const meta = await Promise.all(ids.map((id) => http(GAPI + '/messages/' + id + '?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject', { headers: ghead(s.token) }, 'Gmail poruka').catch(() => null)));
    return meta.filter(Boolean).map((m) => ({ id: m.id, from: header(m, 'from'), to: header(m, 'to'), subject: header(m, 'subject'), summary: entities(m.snippet),
      date: new Date(Number(m.internalDate)).toISOString(), unread: (m.labelIds || []).includes('UNREAD') }));
  },
  async read(s, id) {
    if (!/^[0-9a-f]{8,32}$/i.test(String(id))) throw new MailError('bad_id', 'Neispravna oznaka poruke.');
    const m = await http(GAPI + '/messages/' + id + '?format=full', { headers: ghead(s.token) }, 'Gmail poruka');
    return plain(gmailBody(m.payload), 6000);
  },
  async send(s, mail) {
    const raw = ['From: ' + s.pub.email, 'To: ' + mail.to.join(', '), 'Subject: =?UTF-8?B?' + Buffer.from(mail.subject, 'utf8').toString('base64') + '?=', 'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', (Buffer.from(mail.body, 'utf8').toString('base64').match(/.{1,76}/g) || []).join('\r\n')].join('\r\n');
    await http(GAPI + '/messages/send', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, ghead(s.token)), body: JSON.stringify({ raw: b64u(raw) }) }, 'Gmail slanje');
  }
};

const API = { zoho, gmail };

async function identity(p, token, dc) {
  if (p === 'zoho') return zohoIdentity(token, dc);
  const d = await http(GAPI + '/profile', { headers: ghead(token) }, 'Gmail račun');
  if (!d || !d.emailAddress) throw new MailError('account', 'Gmail nije vratio adresu računa.');
  return { email: String(d.emailAddress) };
}

/* ---------- ono što koriste alati ---------- */

async function list(p, o) {
  const s = await session(p);
  const rows = await API[p].list(s, { limit: Math.min(15, Math.max(1, Number(o.limit) || 8)), unread: Boolean(o.unread), query: oneLine(o.query, 200), sent: Boolean(o.sent) });
  return { account: s.pub.email, rows: rows.map((m) => ({ id: m.id, from: oneLine(m.from, 120), to: oneLine(m.to, 120), subject: oneLine(m.subject, 160), summary: oneLine(m.summary, 200), date: m.date, unread: m.unread })) };
}
async function read(p, id) { const s = await session(p); return API[p].read(s, id); }

/** Provjera nacrta prije nego postane zahtjev za odobrenje. Vraća { ok, mail } ili { ok: false, error }. */
function draft(p, input) {
  const to = recipients(input.prima);
  const subject = oneLine(input.naslov, 200), body = String(input.tekst || '').trim().slice(0, 12000);
  if (!API[p]) return { ok: false, error: 'Nepoznat račun pošte.' };
  if (!to) return { ok: false, error: 'Primatelj mora biti jedna do pet valjanih e-adresa odvojenih zarezom.' };
  if (!subject || !body) return { ok: false, error: 'Nacrt mora imati naslov i tekst.' };
  // odgovor u niti (samo Zoho): oznaka poruke iz popisa; drugdje i bez oznake ide kao nova poruka
  const reply = String(input.odgovor_na || '').trim();
  if (reply && (p !== 'zoho' || !/^\d{5,25}:\d{5,25}$/.test(reply))) return { ok: false, error: p !== 'zoho' ? 'Odgovor u niti radi samo za Zoho račun; pošalji kao novu poruku (bez odgovor_na).' : 'odgovor_na mora biti oznaka poruke iz popisa (posta_popis).' };
  return { ok: true, mail: Object.assign({ account: p, to, subject, body }, reply ? { reply } : {}) };
}

/** Stvarno slanje. Poziva se isključivo iz izvršavanja odobrene radnje. */
async function send(mail) {
  const to = recipients((mail.to || []).join(','));
  if (!API[mail.account] || !to || !mail.subject || !mail.body) throw new MailError('bad_mail', 'Nacrt nije potpun.');
  const s = await session(mail.account);
  await API[mail.account].send(s, { to, subject: oneLine(mail.subject, 200), body: String(mail.body), reply: mail.reply || null });
  return { from: s.pub.email, to };
}

/** Javno stanje za sučelje iz javnog dijela trezora (bez ikakvih tajni i bez dodatnih upita u bazu). */
function status(pub) {
  const out = {};
  for (const p of Object.keys(PROVIDERS)) {
    const v = (pub || {})['mail:' + p] || null;
    out[p] = { label: PROVIDERS[p].label, configured: configured(p), connected: Boolean(v), email: v ? v.email || null : null, connected_at: v ? v.connected_at || null : null };
  }
  return out;
}

module.exports = { PROVIDERS, MailError, configured, connectUrl, finishConnect, disconnect, list, read, draft, send, status, _plain: plain, _recipients: recipients };
