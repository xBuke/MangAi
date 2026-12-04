/**
 * Admin pregled upita savjetnika – mangai.hr/admin
 *
 * POST /api/admin { akcija: "prijava", lozinka }  → postavlja kolačić sesije
 * POST /api/admin { akcija: "odjava" }            → briše kolačić
 * GET  /api/admin?dana=30                         → statistika i zadnja pitanja (uz valjanu sesiju)
 * GET  /api/admin?pogled=analitika&dana=30        → analitika savjetnika i prijedlozi znanja na čekanju (uz valjanu sesiju)
 *
 * Podatke čita Supabase funkcija pregled_chat_upita (scripts/sql/pregled_chat_upita.sql)
 * s tokenom za čitanje; preglednik nikad ne vidi ni token ni ključeve.
 *
 * Varijable okruženja na Vercelu:
 *   ADMIN_LOZINKA          lozinka za prijavu
 *   ADMIN_SESSION_SECRET   tajna za potpis kolačića (promjena odjavljuje sve sesije)
 *   CHATLOG_SUPABASE_URL, CHATLOG_SUPABASE_KEY (iste kao za zapis upita)
 *   CHATLOG_READ_TOKEN     token za funkciju pregled_chat_upita
 */

const crypto = require('crypto');
const { fetchAnalyticsRows } = require('./_savjetnik/analytics-store');
const { computeMetrics } = require('./_savjetnik/metrics');

const COOKIE = 'mangai_admin';
const SESSION_DAYS = 14;
const LOGIN_LIMIT = { windowMs: 15 * 60 * 1000, max: 8 };

const CFG = {
  lozinka: process.env.ADMIN_LOZINKA,
  secret: process.env.ADMIN_SESSION_SECRET,
  url: process.env.CHATLOG_SUPABASE_URL,
  key: process.env.CHATLOG_SUPABASE_KEY,
  readToken: process.env.CHATLOG_READ_TOKEN
};

function send(res, status, body, headers) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  Object.entries(headers || {}).forEach(([k, v]) => res.setHeader(k, v));
  res.end(JSON.stringify(body));
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function sign(value) {
  return crypto.createHmac('sha256', CFG.secret).update(value).digest('base64url');
}

function makeSession() {
  const exp = Date.now() + SESSION_DAYS * 24 * 3600 * 1000;
  const payload = 'v1.' + exp;
  return { value: payload + '.' + sign(payload), maxAge: SESSION_DAYS * 24 * 3600 };
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  const parts = raw.split(';').map((p) => p.trim());
  for (const p of parts) {
    const i = p.indexOf('=');
    if (i > 0 && p.slice(0, i) === name) return decodeURIComponent(p.slice(i + 1));
  }
  return null;
}

function validSession(req) {
  if (!CFG.secret) return false;
  const v = readCookie(req, COOKIE);
  if (!v) return false;
  const m = v.match(/^(v1\.(\d{10,16}))\.([A-Za-z0-9_-]+)$/);
  if (!m) return false;
  if (Number(m[2]) < Date.now()) return false;
  return safeEqual(sign(m[1]), m[3]);
}

function cookieHeader(value, maxAge) {
  return COOKIE + '=' + encodeURIComponent(value) + '; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=' + maxAge;
}

const attempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < LOGIN_LIMIT.windowMs);
  attempts.set(ip, list);
  if (attempts.size > 5000) attempts.clear();
  return list.length >= LOGIN_LIMIT.max;
}
function recordFailure(ip) {
  const list = attempts.get(ip) || [];
  list.push(Date.now());
  attempts.set(ip, list);
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (raw.length > 5000) throw new Error('too large');
  return raw ? JSON.parse(raw) : {};
}

async function fetchStats(dana) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const r = await fetch(CFG.url + '/rest/v1/rpc/pregled_chat_upita', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json', apikey: CFG.key },
      body: JSON.stringify({ p_token: CFG.readToken, p_dana: dana })
    });
    const text = await r.text();
    if (!r.ok) {
      console.error('pregled_chat_upita:', r.status, text.slice(0, 300));
      return { error: r.status === 404 ? 'funkcija_nedostaje' : 'baza' };
    }
    return { data: JSON.parse(text) };
  } catch (e) {
    console.error('pregled_chat_upita nije uspio:', e && e.message);
    return { error: 'baza' };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async function handler(req, res) {
  // samo s vlastite stranice (preglednici šalju Origin uz POST)
  const origin = req.headers.origin;
  if (req.method === 'POST' && origin && !/^https:\/\/((www\.)?mangai\.hr|[a-z0-9-]+\.vercel\.app)$|^http:\/\/localhost(:\d+)?$/.test(origin)) {
    return send(res, 403, { error: 'forbidden' });
  }

  if (!CFG.lozinka || !CFG.secret) return send(res, 503, { error: 'nije_postavljeno' });

  if (req.method === 'POST') {
    let body;
    try { body = await readBody(req); } catch (e) { return send(res, 400, { error: 'bad_request' }); }

    if (body.akcija === 'odjava') {
      return send(res, 200, { ok: true }, { 'Set-Cookie': cookieHeader('', 0) });
    }

    if (body.akcija === 'prijava') {
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
      if (tooManyAttempts(ip)) return send(res, 429, { error: 'previse_pokusaja' });
      const ok = typeof body.lozinka === 'string' && body.lozinka.length <= 200 && safeEqual(body.lozinka, CFG.lozinka);
      if (!ok) {
        recordFailure(ip);
        await new Promise((r) => setTimeout(r, 600));
        return send(res, 401, { error: 'pogresna_lozinka' });
      }
      attempts.delete(ip);
      const s = makeSession();
      return send(res, 200, { ok: true }, { 'Set-Cookie': cookieHeader(s.value, s.maxAge) });
    }

    return send(res, 400, { error: 'bad_request' });
  }

  if (req.method === 'GET') {
    if (!validSession(req)) return send(res, 401, { error: 'prijava' });
    if (!CFG.url || !CFG.key || !CFG.readToken) return send(res, 503, { error: 'nije_postavljeno' });
    const q = new URL(req.url, 'https://mangai.hr').searchParams;
    const dana = Math.min(365, Math.max(1, parseInt(q.get('dana'), 10) || 30));
    if (q.get('pogled') === 'analitika') {
      try {
        const raw = await fetchAnalyticsRows({ env: process.env, days: dana });
        return send(res, 200, {
          metrike: computeMetrics((raw && raw.redovi) || [], { days: dana }),
          prijedlozi_znanja: { status: 'na_cekanju', stavke: (raw && raw.prijedlozi) || [] }
        });
      } catch (e) {
        console.error('analitika nije uspjela:', e && e.message);
        return send(res, 502, { error: 'baza' });
      }
    }
    const r = await fetchStats(dana);
    if (r.error) return send(res, 502, { error: r.error });
    return send(res, 200, r.data);
  }

  return send(res, 405, { error: 'method_not_allowed' });
};
