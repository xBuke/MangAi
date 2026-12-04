/* Analitika: pohrana, red prijedloga znanja, brisanje po roku, pristup samo kroz admin (mock, bez baze i modela). */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const config = require('../../api/_savjetnik/config');
const { sanitizeReply } = require('../../api/_savjetnik/sanitize');
const { createAnalyticsWriter, purgeExpired } = require('../../api/_savjetnik/analytics-store');
const { createService } = require('../../api/_savjetnik/service');
const { createMockProvider, createMemoryStore, user, body } = require('./helpers');

const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ENV = { CHATLOG_SUPABASE_URL: 'https://x.test', CHATLOG_SUPABASE_KEY: 'k', CHATLOG_TOKEN: 'write', CHATLOG_READ_TOKEN: 'read', CHATLOG_PURGE_TOKEN: 'purge' };

function recorder() {
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, text: async () => '' }; };
  return { calls, fetch };
}

test('minimizacija: zapis analitike redigira pitanje bez odgovora i ne šalje kontakt tekst', async () => {
  const { calls, fetch } = recorder();
  await createAnalyticsWriter({ env: ENV, fetch }).event({ vrsta: 'pitanje', sesija: 's:1', pitanje_neodgovoreno: 'Javite se na ana@primjer.hr ili 091 234 5678' });
  assert.match(calls[0].url, /rpc\/savjetnik_analitika_zapisi$/);
  assert.equal(calls[0].body.p_token, 'write');
  assert.ok(!/ana@primjer|091 234/.test(JSON.stringify(calls[0].body)), JSON.stringify(calls[0].body));
});

test('znanje: marker prijedloga se uklanja iz odgovora i vraća se kao prijedlog', () => {
  const out = sanitizeReply('Odgovor posjetitelju.\n[[ZNANJE: MangAI nudi hosting u EU]]\n[[TEMA:odrzavanje]]');
  assert.equal(out.reply, 'Odgovor posjetitelju.');
  assert.equal(out.prijedlog, 'MangAI nudi hosting u EU');
  assert.equal(sanitizeReply('Samo odgovor.').prijedlog, null);
  assert.equal(sanitizeReply('Ukupno 500 € za stranicu\n[[ZNANJE: nešto]]').prijedlog, null, 'zaštićeni odgovor ne nosi prijedlog');
});

test('znanje: prijedlog modela ide samo u red na čekanju, nikad u javnu bazu znanja', async () => {
  const kbFiles = ['chat/baza-znanja.json', 'content/savjetnik/baza-znanja.md', 'chat/knowledge.hr.json'];
  const before = kbFiles.map((f) => read(f));
  const { calls, fetch } = recorder();
  const writer = createAnalyticsWriter({ env: ENV, fetch });
  const provider = createMockProvider('Nemam potvrđen odgovor, pošaljite pitanje MangAI-ju.\n[[ZNANJE: MangAI nudi hosting u EU, ana@primjer.hr]]\n[[TEMA:odrzavanje]]');
  const service = createService({ provider, store: createMemoryStore(), salt: 's', log: async () => {}, analytics: (r) => writer.event(r), suggest: (r) => writer.suggestion(r) });
  const out = await service.chat({ body: body([user('Nudite li hosting u EU?')]), ip: '13.0.0.1' });
  assert.equal(out.status, 200);
  assert.ok(!/ZNANJE|hosting u EU/.test(out.body.reply), 'prijedlog nije vidljiv posjetitelju');
  const sug = calls.filter((c) => /prijedlog_znanja_dodaj$/.test(c.url));
  assert.equal(sug.length, 1);
  assert.ok(!('p_status' in sug[0].body), 'status se ne šalje: baza uvijek postavlja na_cekanju');
  assert.ok(!/ana@primjer/.test(sug[0].body.p_tekst), sug[0].body.p_tekst);
  assert.deepEqual(kbFiles.map((f) => read(f)), before);
  const sql = read('scripts/sql/savjetnik_analitika.sql');
  assert.match(sql, /status text not null default 'na_cekanju'/);
  assert.match(sql, /values \(left\(p_sesija, 100\), left\(p_jezik, 5\), left\(trim\(p_tekst\), 320\), 'na_cekanju'\)/);
  ['api/_savjetnik/analytics-store.js', 'api/_savjetnik/service.js', 'api/chat.js'].forEach((f) => assert.ok(!/writeFile|appendFile/.test(read(f)), f));
});

test('čuvanje: brisanje po roku koristi RETENTION, traži vlastiti token i nigdje se ne pokreće automatski', async () => {
  const { calls, fetch } = recorder();
  await purgeExpired({ env: ENV, fetch });
  assert.match(calls[0].url, /rpc\/savjetnik_analitika_ocisti$/);
  assert.deepEqual(calls[0].body, { p_token: 'purge', p_dana: config.RETENTION.days });
  await purgeExpired({ env: ENV, fetch, days: 7 });
  assert.equal(calls[1].body.p_dana, 7);
  await assert.rejects(() => purgeExpired({ env: Object.assign({}, ENV, { CHATLOG_PURGE_TOKEN: '' }), fetch }), /CHATLOG_PURGE_TOKEN/);
  const n = calls.length;
  ['api/chat.js', 'api/admin.js', 'api/_savjetnik/service.js', 'api/_savjetnik/log.js', 'middleware.js'].forEach((f) => assert.ok(!/purgeExpired/.test(read(f)), 'automatski poziv u ' + f));
  assert.equal(calls.length, n);
  assert.ok(!/cron\.schedule\(/.test(read('scripts/sql/savjetnik_analitika.sql').replace(/^--.*$/gm, '')), 'SQL ne zakazuje brisanje');
});

test('obavijest: tekst postoji kao konstanta i nije uključen u javne datoteke', () => {
  const { NOTICE_TEXT } = require('../../api/_savjetnik/retention');
  assert.ok(NOTICE_TEXT.hr.length < 600 && NOTICE_TEXT.en.length < 600);
  ['chat-widget.js', 'api/chat.js', 'index.html'].forEach((f) => assert.ok(!/NOTICE_TEXT|noticeText/.test(read(f)), f));
});

/* ---------- pristup samo kroz admin ---------- */

function mockRes() {
  const res = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  return res;
}

async function adminCall(handler, req) {
  const res = mockRes();
  await handler(Object.assign({ headers: {}, method: 'GET', url: '/api/admin' }, req), res);
  return { status: res.statusCode, headers: res.headers, json: res.body ? JSON.parse(res.body) : null };
}

test('pristup: analitika se čita samo uz admin sesiju; javni dijelovi nemaju put do metrika', async () => {
  const saved = Object.assign({}, process.env);
  Object.assign(process.env, ENV, { ADMIN_LOZINKA: 'lozinka-test', ADMIN_SESSION_SECRET: 'tajna-test' });
  const realFetch = globalThis.fetch;
  const fetched = [];
  globalThis.fetch = async (url, init) => {
    fetched.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200, text: async () => JSON.stringify({ redovi: [{ vrijeme: new Date().toISOString(), vrsta: 'pitanje', sesija: 'a', faza: 'discovery', industrija: 'nepoznato', problemi: [], tehnologije: [], ai_procjena_leada: 'nizak', trosak_usd: 0.01, ulaz_tokena: 1, izlaz_tokena: 1 }], prijedlozi: [{ id: 1, tekst: 'Prijedlog', status: 'na_cekanju' }] }) };
  };
  try {
    delete require.cache[require.resolve('../../api/admin.js')];
    const handler = require('../../api/admin.js');
    const anon = await adminCall(handler, { url: '/api/admin?pogled=analitika&dana=30' });
    assert.equal(anon.status, 401);
    const forged = await adminCall(handler, { url: '/api/admin?pogled=analitika', headers: { cookie: 'mangai_admin=v1.9999999999999.abc' } });
    assert.equal(forged.status, 401);
    assert.equal(fetched.length, 0, 'baza se ne zove bez sesije');

    const login = mockRes();
    await handler({ method: 'POST', headers: {}, body: { akcija: 'prijava', lozinka: 'lozinka-test' } }, login);
    assert.equal(login.statusCode, 200);
    const cookie = login.headers['Set-Cookie'].split(';')[0];
    const ok = await adminCall(handler, { url: '/api/admin?pogled=analitika&dana=30', headers: { cookie } });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.metrike.razgovori_zapoceti, 1);
    assert.equal(ok.json.prijedlozi_znanja.status, 'na_cekanju');
    assert.equal(fetched[0].body.p_token, 'read');
    assert.match(fetched[0].url, /savjetnik_analitika_pregled$/);
  } finally {
    globalThis.fetch = realFetch;
    Object.keys(process.env).forEach((k) => { if (!(k in saved)) delete process.env[k]; });
    Object.assign(process.env, saved);
  }
});

test('pristup: javni kod (chat, servis, log, widget) ne čita metrike ni token za čitanje', () => {
  ['api/chat.js', 'api/_savjetnik/service.js', 'api/_savjetnik/log.js', 'api/_savjetnik/store.js', 'chat-widget.js'].forEach((f) => {
    assert.ok(!/fetchAnalyticsRows|computeMetrics|CHATLOG_READ_TOKEN|savjetnik_analitika_pregled/.test(read(f)), f);
  });
  const sql = read('scripts/sql/savjetnik_analitika.sql');
  assert.match(sql, /savjetnik_analitika_pregled[\s\S]*citanje_token_sha256/);
  assert.match(sql, /alter table public\.savjetnik_analitika enable row level security/);
  assert.match(sql, /alter table public\.savjetnik_prijedlozi_znanja enable row level security/);
});
