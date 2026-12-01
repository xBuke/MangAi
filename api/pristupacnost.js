/**
 * Skener pristupačnosti – mangai.hr/pristupacnost
 *
 * POST /api/pristupacnost { akcija: "skeniraj", url }
 *   → { id, ...rezultat }   (WCAG 2.1 A/AA preko axe-core, ocjena 0–100)
 * GET  /api/pristupacnost?ljestvica
 *   → zadnji rezultati skupnog skeniranja gradova, općina i županija (javna ljestvica)
 * GET  /api/pristupacnost?id=<uuid>
 *   → spremljeni rezultat (poveznica za dijeljenje i za izvještaj općini)
 * POST /api/pristupacnost { akcija: "izvjestaj", id, email, ime, ustanova, uloga, zeli_kontakt, privola }
 *   → { ok: true }   zahtjev za punim izvještajem (lead)
 *
 * Podaci idu u Supabase (tablice pristupacnost_*) preko security definer funkcija,
 * s istim varijablama i tokenom kao zapis upita savjetnika:
 *   CHATLOG_SUPABASE_URL, CHATLOG_SUPABASE_KEY, CHATLOG_TOKEN
 * Bez njih skener i dalje radi, samo se ništa ne sprema.
 * SKENER_CHROME_PATH (nije obavezno): lokalni Chrome za testiranje.
 */

const crypto = require('crypto');
const { skeniraj, normalizirajUrl } = require('./_pristupacnost/skener');

const DB = {
  url: process.env.CHATLOG_SUPABASE_URL,
  key: process.env.CHATLOG_SUPABASE_KEY,
  token: process.env.CHATLOG_TOKEN
};
const ALLOWED_ORIGINS = [/^https:\/\/(www\.)?mangai\.hr$/, /^https:\/\/[a-z0-9-]+\.vercel\.app$/, /^http:\/\/localhost(:\d+)?$/];
const SAT_LIMIT = 12; // skeniranja po IP adresi na sat (spremljena u bazi)
const MEM_LIMIT = { windowMs: 10 * 60 * 1000, max: 6 }; // dodatna zaštita unutar jedne instance
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(JSON.stringify(body));
}

const hits = new Map();
function memLimit(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < MEM_LIMIT.windowMs);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > MEM_LIMIT.max;
}

function ipHash(ip) {
  return crypto.createHash('sha256').update('pristupacnost:' + (process.env.CHATLOG_TOKEN || '') + ':' + ip).digest('hex').slice(0, 32);
}

async function rpc(fn, args, timeoutMs) {
  if (!DB.url || !DB.key || !DB.token) return { ok: false, skip: true };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || 4000);
  try {
    const r = await fetch(DB.url + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json', apikey: DB.key },
      body: JSON.stringify(Object.assign({ p_token: DB.token }, args))
    });
    const text = await r.text();
    if (!r.ok) {
      console.error('Supabase ' + fn + ':', r.status, text.slice(0, 200));
      return { ok: false, status: r.status, text };
    }
    return { ok: true, data: text ? JSON.parse(text) : null };
  } catch (e) {
    console.error('Supabase ' + fn + ':', e && e.message);
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 20000) break;
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { return {}; }
}

function javno(r, id) {
  return {
    id: id || r.id || null,
    created_at: r.created_at || new Date().toISOString(),
    url: r.url, konacni_url: r.konacni_url, domena: r.domena, naslov: r.naslov,
    ocjena: r.ocjena, pogreske: r.pogreske, kriticne: r.kriticne, ozbiljne: r.ozbiljne, umjerene: r.umjerene, manje: r.manje,
    pravila_prosla: r.pravila_prosla, pravila_pala: r.pravila_pala,
    izjava_pronadjena: r.izjava_pronadjena, izjava_url: r.izjava_url,
    rezultat: r.rezultat
  };
}

async function handleSkeniraj(req, res, body, ip) {
  if (memLimit(ip)) return send(res, 429, { error: 'rate_limited', poruka: 'Previše provjera u kratkom vremenu. Pokušajte za desetak minuta.' });
  const hash = ipHash(ip);
  const broj = await rpc('pristupacnost_broj_s_ip', { p_ip_hash: hash });
  if (broj.ok && Number(broj.data) >= SAT_LIMIT) {
    return send(res, 429, { error: 'rate_limited', poruka: 'Dosegnuli ste broj provjera za ovaj sat. Pokušajte kasnije ili nam se javite za puni pregled.' });
  }

  // ista adresa provjerena nedavno → vrati spremljeni rezultat (brže i jeftinije)
  let normal;
  try {
    normal = normalizirajUrl(body.url).href;
  } catch (e) {
    return send(res, 400, { error: e.kod || 'neispravna_adresa', poruka: e.message });
  }
  if (!body.osvjezi) {
    const nedavno = await rpc('pristupacnost_nedavno', { p_url: normal, p_sati: 12 });
    if (nedavno.ok && nedavno.data) {
      const d = await rpc('pristupacnost_dohvati', { p_id: nedavno.data });
      if (d.ok && d.data && d.data.rezultat && d.data.rezultat.verzija >= 2) return send(res, 200, Object.assign(javno(d.data), { iz_predmemorije: true }));
    }
  }

  let r;
  try {
    r = await skeniraj(normal);
  } catch (e) {
    const kod = e.kod || 'greska';
    const poznato = ['neispravna_adresa', 'nema_domene', 'nedostupno', 'blokirano', 'nije_html', 'prazno'].includes(kod);
    if (kod !== 'neispravna_adresa') {
      await rpc('pristupacnost_zabiljezi', { p_podaci: { url: normal.slice(0, 500), domena: new URL(normal).hostname, greska: kod + ': ' + String(e.message).slice(0, 200), ip_hash: hash } });
    }
    const status = { neispravna_adresa: 400, nije_html: 400, nema_domene: 404, blokirano: 422, prazno: 422 }[kod] || 502;
    console.error('Skeniranje nije uspjelo:', kod, normal, e && e.message);
    return send(res, status, { error: kod, poruka: poznato ? e.message : 'Provjera nije uspjela. Pokušajte ponovno za minutu.' });
  }

  const zapis = await rpc('pristupacnost_zabiljezi', { p_podaci: Object.assign({ izvor: 'web', ip_hash: hash }, r) });
  return send(res, 200, javno(r, zapis.ok ? zapis.data : null));
}

async function handleIzvjestaj(req, res, body) {
  const email = String(body.email || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return send(res, 400, { error: 'email', poruka: 'Upišite ispravnu e-adresu.' });
  if (body.privola !== true) return send(res, 400, { error: 'privola', poruka: 'Potrebna je privola za obradu podataka.' });
  const id = UUID_RE.test(String(body.id || '')) ? body.id : null;
  const r = await rpc('pristupacnost_lead', {
    p_skeniranje: id, p_email: email, p_ime: body.ime ? String(body.ime).slice(0, 120) : null,
    p_ustanova: body.ustanova ? String(body.ustanova).slice(0, 200) : null,
    p_uloga: body.uloga ? String(body.uloga).slice(0, 80) : null,
    p_zeli_kontakt: !!body.zeli_kontakt, p_privola: true
  });
  if (!r.ok) return send(res, 503, { error: 'nije_spremljeno', poruka: 'Zahtjev nije spremljen. Pišite nam na info@mangai.hr.' });
  return send(res, 200, { ok: true });
}

module.exports = async function handler(req, res) {
  const origin = req.headers.origin || '';
  if (origin && ALLOWED_ORIGINS.some((re) => re.test(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
  }
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }

  if (req.method === 'GET') {
    const q = new URL(req.url, 'http://x').searchParams;
    if (q.get('ljestvica') !== null || (req.query && req.query.ljestvica !== undefined)) {
      const l = await rpc('pristupacnost_ljestvica', {}, 8000);
      if (!l.ok) return send(res, 503, { error: 'nedostupno' });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
      return res.end(JSON.stringify({ tijela: l.data || [] }));
    }
    const id = String((req.query && req.query.id) || q.get('id') || '');
    if (!UUID_RE.test(id)) return send(res, 400, { error: 'id' });
    const d = await rpc('pristupacnost_dohvati', { p_id: id });
    if (!d.ok) return send(res, 503, { error: 'nedostupno' });
    if (!d.data) return send(res, 404, { error: 'nema' });
    return send(res, 200, javno(d.data));
  }

  if (req.method !== 'POST') return send(res, 405, { error: 'method' });
  if (origin && !ALLOWED_ORIGINS.some((re) => re.test(origin))) return send(res, 403, { error: 'forbidden' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const body = await readBody(req);

  if (body.akcija === 'skeniraj') return handleSkeniraj(req, res, body, ip);
  if (body.akcija === 'izvjestaj') return handleIzvjestaj(req, res, body);
  return send(res, 400, { error: 'akcija' });
};
