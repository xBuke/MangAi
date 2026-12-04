'use strict';
/**
 * Lokalni pregled sučelja bez ijednog vanjskog poziva: prava stranica i pravi handleri,
 * lokalna testna baza (scripts/office-test/run.sh je mora prije stvoriti) i LAŽNI model koji vraća unaprijed pripremljen tekst.
 * Služi samo za provjeru izgleda i tokova; odgovori agenata ovdje NISU stvarni.
 *   node scripts/office-test/dev-server.js   →  http://localhost:4173/admin/office/   (lozinka: test)
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

Object.assign(process.env, { ADMIN_SESSION_SECRET: 'dev-secret', ADMIN_LOZINKA: 'test', OFFICE_SUPABASE_URL: 'https://dev.supabase.co', OFFICE_SUPABASE_KEY: 'x', OFFICE_ANTHROPIC_KEY: 'lazni', OFFICE_GITHUB_READ_TOKEN: 'lazni', VERCEL_URL: 'dev.local' });
const root = path.join(__dirname, '..', '..');
const db = require(path.join(root, 'api/admin/_office/db.js'));
const office = require(path.join(root, 'api/admin/office.js'));
const admin = require(path.join(root, 'api/admin.js'));
const PG = { ...process.env, PGHOST: process.env.PGHOST || '/tmp/pgtest', PGPORT: process.env.PGPORT || '54329', PGUSER: 'postgres' };
const DB = process.env.OFFICE_TEST_DB || 'office_test';

db.setTransport(async (sql, params) => {
  const r = spawnSync('psql', ['-qAtX', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-v', 'tok=' + db.token(), '-v', 'q=' + sql, '-v', 'p=' + JSON.stringify(params || {})],
    { input: "set role anon; select public.office_api(:'tok', :'q', :'p'::jsonb);\n", env: PG, encoding: 'utf8' });
  if (r.status !== 0) throw new db.DbError(/office_unpaired/.test(r.stderr) ? 'unpaired' : 'db_400', r.stderr.slice(0, 300));
  return r.stdout.trim() ? JSON.parse(r.stdout.trim()) : null;
});
spawnSync('psql', ['-qAtX', '-d', DB, '-c', `insert into office.private (key, value) values ('token_hash', to_jsonb('${db.fingerprint()}'::text)) on conflict (key) do update set value = excluded.value`], { env: PG });

let n = 0;
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  const json = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json', 'request-id': 'dev_' + (++n) } });
  if (u.includes('/v1/models')) return json({ data: [] });
  if (u.startsWith('https://api.github.com/')) { // lažna baza znanja; DEV_GITHUB=404 glumi token bez pristupa
    if (process.env.DEV_GITHUB) return new Response('{}', { status: Number(process.env.DEV_GITHUB) });
    if (u.includes('/commits/')) return new Response('de7c0de000000000', { status: 200 });
    if (u.includes('/git/trees/')) return json({ tree: [{ path: 'LAZNO/STANJE.md', type: 'blob', size: 40, sha: 'a1' }] });
    return new Response('Lažni dokument za lokalni pregled sučelja.', { status: 200 });
  }
  if (!u.endsWith('/v1/messages')) return new Response('{}', { status: 404 });
  const body = JSON.parse(opts.body);
  const last = body.messages[body.messages.length - 1];
  const user = typeof last.content === 'string' ? last.content : JSON.stringify(last.content);
  await new Promise((r) => setTimeout(r, 1200));
  // sudac u pregledu: izmišljena ocjena koja se mijenja od posla do posla, povremeno s poukom
  if (/neovisni ocjenjivač/.test(JSON.stringify(body.system || ''))) {
    const sc = [4, 5, 3, 4, 2, 4][n % 6];
    return json({ id: 'm', model: body.model, content: [{ type: 'text', text: JSON.stringify({ ocjena: sc, mjerila: { zahtjev: Math.min(5, sc + 1), utemeljenost: Math.max(1, sc - 1), uporabljivost: sc, jasnoca: Math.min(5, sc + 1) },
      obrazlozenje: '[LAŽNI SUDAC] Odgovor pokriva zahtjev, ali tvrdnje nemaju naveden izvor.', sazetak: '[LAŽNO] Tražen je odgovor na zahtjev; agenti su ga dali; otvoreno je ostalo provjeriti izvore.',
      pouke: sc <= 3 ? [{ agent: 'commercial', pouka: '[LAŽNO] Uz svaku brojku navedi dokument iz kojeg je (posao ' + n + ').' }] : [] }) }], stop_reason: 'end_turn', usage: { input_tokens: 3000, output_tokens: 220 } });
  }
  let text = '**TL;DR:** [LAŽNI MODEL, lokalni pregled] Ovo je izmišljen odgovor koji služi samo za provjeru izgleda; ništa od ovoga nije stvarno stanje.\n\n## Stanje\n- prva stavka s nositeljem i rokom\n- druga stavka\n  - podstavka s detaljem\n- treća stavka koja je namjerno malo dulja da se vidi prijelom retka na uskom zaslonu\n\n## Blokade\n1. Prva blokada i tko je rješava.\n2. Druga blokada.\n\n## Sljedeći koraci\n| Korak | Nositelj | Rok |\n|---|---|---|\n| Nacrt ponude | Commercial | petak |\n| Provjera izvedivosti | Engineering | ponedjeljak |\n\n*Procjena, ne činjenica.* Izvor: `LAZNO/STANJE.md`, vidi [primjer](https://example.com/primjer).';
  if (/ISKLJUČIVO JSON/.test(user) && /Podijeli ga na najviše šest koraka/.test(user)) text = '{"sazetak": "Lažni plan za pregled sučelja.", "koraci": [{"oznaka": "k1", "agent": "commercial", "naslov": "Revizija ponuda", "opis": "Pregled", "ovisi_o": []}, {"oznaka": "k2", "agent": "engineering", "naslov": "Provjera izvedivosti", "opis": "Provjera", "ovisi_o": ["k1"]}]}';
  else if (/ISKLJUČIVO JSON/.test(user) && /sudionici/.test(user)) text = '{"sudionici": ["commercial", "marketing"], "obrazlozenje": "Lažni odabir."}';
  else if (/ISKLJUČIVO JSON/.test(user)) text = '{"odgovor": null, "agenti": [{"agent": "commercial", "zadatak": "Lažni zadatak za prodaju"}, {"agent": "engineering", "zadatak": "Lažni zadatak za tehniku"}], "objedini": true, "obrazlozenje": "Lažna raspodjela."}';
  else if (body.tools && body.tools.some((t) => t.name === 'zatrazi_odobrenje') && /# Poruka vlasnika[^#]*odobrenj/i.test(user) && !/tool_result/.test(user)) {
    return json({ id: 'm', model: body.model, content: [{ type: 'tool_use', id: 'tu' + n, name: 'zatrazi_odobrenje', input: { radnja: 'Lažna radnja za pregled sučelja', obrazlozenje: 'Samo prikaz kartice odobrenja.' } }], stop_reason: 'tool_use', usage: { input_tokens: 2500, output_tokens: 60 } });
  }
  // trag rada u pregledu: „pitaj kolegu” u poruci vlasnika → agent prvo čita dokument i pita kolegu, pa tek onda odgovara
  if (body.tools && body.tools.some((t) => t.name === 'pitaj_agenta') && /# Poruka vlasnika[^#]*pitaj kolegu/i.test(user) && !/tool_result/.test(JSON.stringify(body.messages))) {
    return json({ id: 'm', model: body.model, content: [{ type: 'thinking', thinking: '[LAŽNI MODEL] Prije odgovora trebam podatak koji ima kolega iz prodaje, a stanje želim provjeriti u bazi znanja.', signature: 's' },
      { type: 'text', text: 'Prvo provjeravam stanje u bazi znanja i pitam prodaju.' },
      { type: 'tool_use', id: 'td' + n, name: 'ucitaj_dokument', input: { put: 'LAZNO/STANJE.md' } },
      { type: 'tool_use', id: 'tq' + n, name: 'pitaj_agenta', input: { agent: 'commercial', vrsta: 'pitanje', sadrzaj: '[LAŽNO] Koja je trenutna cijena održavanja i za koga vrijedi?' } }],
      stop_reason: 'tool_use', usage: { input_tokens: 5200, output_tokens: 140, cache_read_input_tokens: 4000 } });
  }
  return json({ id: 'm', model: body.model, content: [{ type: 'thinking', thinking: '[LAŽNI MODEL] Slažem odgovor iz onoga što imam u kontekstu.', signature: 's' }, { type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 6000, output_tokens: 350, cache_read_input_tokens: 4000 } });
};

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/admin/office/' || url.pathname === '/admin/office') {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.setHeader('content-security-policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    return res.end(fs.readFileSync(path.join(root, 'admin/office/index.html')));
  }
  if (/^\/(assets\/v2\/fonts\/[\w.-]+\.woff2|apple-touch-icon\.png|favicon\.svg)$/.test(url.pathname)) {
    res.setHeader('content-type', url.pathname.endsWith('.woff2') ? 'font/woff2' : url.pathname.endsWith('.svg') ? 'image/svg+xml' : 'image/png');
    return res.end(fs.readFileSync(path.join(root, url.pathname)));
  }
  if (url.pathname === '/api/admin') return admin(req, res);
  if (url.pathname === '/api/admin/office') {
    if (req.headers.origin) req.headers.origin = 'https://dev.local'; // lokalno: isti izvor
    req.headers.host = 'dev.local';
    return office(req, res);
  }
  res.statusCode = 404; res.end('nema');
}).listen(Number(process.env.PORT) || 4173, () => console.log('http://localhost:' + (Number(process.env.PORT) || 4173) + '/admin/office/  (lozinka: test)'));
