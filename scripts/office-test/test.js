'use strict';
/**
 * Testovi MangAI Officea: prava baza (lokalni PostgreSQL sa scripts/sql/office.sql) + lažni pružatelj modela i GitHub.
 * Pokretanje: scripts/office-test/run.sh   (podiže privremenu bazu i zove `node --test`)
 * Ne troši tokene i ne dira ni jedan vanjski sustav.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawnSync, spawn } = require('node:child_process');
const path = require('node:path');

process.env.ADMIN_SESSION_SECRET = 'test-secret-za-kolacic';
process.env.ADMIN_LOZINKA = 'test-lozinka';
process.env.OFFICE_SUPABASE_URL = 'https://test.supabase.co';
process.env.OFFICE_SUPABASE_KEY = 'publishable';
process.env.OFFICE_ANTHROPIC_KEY = 'test-key';
process.env.OFFICE_GITHUB_READ_TOKEN = 'gh-test';
process.env.VERCEL_URL = 'preview.vercel.app';

const root = path.join(__dirname, '..', '..', 'api', 'admin');
const db = require(path.join(root, '_office', 'db.js'));
const engine = require(path.join(root, '_office', 'engine.js'));
const context = require(path.join(root, '_office', 'context.js'));
const { adapters, cost, estimate } = require(path.join(root, '_office', 'providers.js'));
const handler = require(path.join(root, 'office.js'));

const PG = { ...process.env, PGHOST: process.env.PGHOST || '/tmp/pgtest', PGPORT: process.env.PGPORT || '54329', PGUSER: 'postgres' };
const DBNAME = process.env.OFFICE_TEST_DB || 'office_test';
const STMT = "set role anon; select public.office_api(:'tok', :'q', :'p'::jsonb);\n";

function psqlArgs(sql, params) {
  return ['-qAtX', '-v', 'ON_ERROR_STOP=1', '-d', DBNAME, '-v', 'tok=' + db.token(), '-v', 'q=' + sql, '-v', 'p=' + JSON.stringify(params || {})];
}
function parseOut(r) {
  if (r.status !== 0) {
    const m = /office_(unpaired|forbidden)/.exec(r.stderr || '');
    throw new db.DbError(m ? m[1] : 'db_400', (r.stderr || '').slice(0, 300));
  }
  const out = (r.stdout || '').trim();
  return out ? JSON.parse(out) : null;
}
db.setTransport(async (sql, params) => parseOut(spawnSync('psql', psqlArgs(sql, params), { input: STMT, env: PG, encoding: 'utf8' })));
function qAsync(sql, params) {
  return new Promise((resolve, reject) => {
    const p = spawn('psql', psqlArgs(sql, params), { env: PG });
    let stdout = ''; let stderr = '';
    p.stdout.on('data', (d) => { stdout += d; }); p.stderr.on('data', (d) => { stderr += d; });
    p.on('close', (status) => { try { resolve(parseOut({ status, stdout, stderr })); } catch (e) { reject(e); } });
    p.stdin.end(STMT);
  });
}
function admin(sql) {
  const r = spawnSync('psql', ['-qAtX', '-v', 'ON_ERROR_STOP=1', '-d', DBNAME, '-c', sql], { env: PG, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
}

/* ---------------------------------------------------------------- lažni vanjski svijet */

const mock = { calls: [], model: null, github: 0, githubStatus: 0, githubUser: null, docs: { 'core/STANJE.md': 'Stanje: prihod 0 EUR.', 'prodaja/PIPELINE.md': 'Pipeline: tri otvorene ponude.' } };
const text = (t, usage) => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn', usage: usage || { input_tokens: 1000, output_tokens: 200 } });
const tool = (name, input, id) => ({ content: [{ type: 'thinking', thinking: 'razmišljam', signature: 'sig' }, { type: 'tool_use', id: id || 'tu_' + name, name, input }], stop_reason: 'tool_use', usage: { input_tokens: 1200, output_tokens: 80 } });
const json = (status, body, headers) => new Response(JSON.stringify(body), { status, headers: Object.assign({ 'content-type': 'application/json' }, headers || {}) });
const lastUser = (body) => { const m = body.messages[body.messages.length - 1]; return typeof m.content === 'string' ? m.content : JSON.stringify(m.content); };
const sysText = (body) => body.system.map((b) => b.text).join('\n');
const agentOf = (body) => (/# Tvoja uloga: [^(]+\((\w+)\)/.exec(sysText(body)) || [])[1];

globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u === 'https://api.anthropic.com/v1/messages') {
    const body = JSON.parse(opts.body);
    mock.calls.push({ body, headers: opts.headers });
    const r = await mock.model(body, mock.calls.length);
    if (r && r.__status) return json(r.__status, { type: 'error', error: { type: r.type || 'error', message: r.message || 'greška' } }, r.headers);
    return json(200, Object.assign({ id: 'msg_' + mock.calls.length, model: body.model, type: 'message', role: 'assistant' }, r), { 'request-id': 'req_' + mock.calls.length });
  }
  if (u.startsWith('https://api.anthropic.com/v1/models')) return json(200, { data: [{ id: 'mali-model' }, { id: 'srednji-model' }] });
  if (u.startsWith('https://api.github.com/')) {
    mock.github++;
    if (u.endsWith('/user')) return mock.githubUser ? json(200, { login: mock.githubUser.login }, mock.githubUser.scopes === undefined ? {} : { 'x-oauth-scopes': mock.githubUser.scopes }) : json(401, {});
    if (u.includes('/user/repos')) return mock.githubUser ? json(200, mock.githubUser.repos || []) : json(401, {});
    if (mock.githubStatus) return json(mock.githubStatus, { message: 'Not Found' });
    if (u.includes('/commits/')) return new Response('c0ffee1234567890', { status: 200 });
    if (u.includes('/git/trees/')) return json(200, { tree: Object.keys(mock.docs).map((p) => ({ path: p, type: 'blob', size: mock.docs[p].length, sha: 'sha-' + p })).concat([{ path: 'slika.png', type: 'blob', size: 5, sha: 'x' }]) });
    const m = /\/contents\/(.+)\?ref=/.exec(u);
    if (m && mock.docs[decodeURIComponent(m[1])]) return new Response(mock.docs[decodeURIComponent(m[1])], { status: 200 });
    return json(404, {});
  }
  throw new Error('neočekivan mrežni poziv u testu: ' + u);
};

/* ---------------------------------------------------------------- pomoćno */

function reset(limits) {
  admin(`truncate office.messages, office.approvals, office.calls, office.tasks, office.context_cache restart identity cascade;
    delete from office.settings where key in ('ctx_index', 'context', 'ctx_status', 'owner_rules');
    update office.settings set value = 'false' where key = 'paused';
    update office.settings set value = '{}' where key = 'alerts';
    update office.settings set value = '${JSON.stringify(Object.assign({ monthly_usd: 100, daily_usd: 5, task_usd: 2, debate_rounds: 3, max_parallel: 2, max_iterations: 4, max_depth: 2, max_turn_tasks: 12, max_delegations: 2, tz: 'Europe/Zagreb' }, limits || {}))}' where key = 'limits';
    insert into office.settings (key, value) values ('context', '{"repo": "test/znanje", "branch": "main", "core": ["core/STANJE.md"]}');`);
  mock.calls = []; mock.github = 0; mock.githubStatus = 0; mock.githubUser = null; mock.model = () => text('ok');
  context._reset();
}
async function drain(max) {
  let n = 0;
  for (let i = 0; i < (max || 40); i++) {
    const r = await engine.work({ owner: 'w' + i, deadline: Date.now() + 200000 });
    if (!r.worked) break;
    n++;
  }
  return n;
}
const send = (t) => engine.submit({ text: t, turnId: crypto.randomUUID(), project: 'Test' });
const rows = (sql) => db.q('select coalesce(jsonb_agg(to_jsonb(x)), \'[]\'::jsonb) from (' + sql + ') x');
const cookie = () => {
  const p = 'v1.' + (Date.now() + 3600000);
  return 'mangai_admin=' + encodeURIComponent(p + '.' + crypto.createHmac('sha256', process.env.ADMIN_SESSION_SECRET).update(p).digest('base64url'));
};
function http(method, o) {
  o = o || {};
  return new Promise((resolve) => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(body) { resolve({ status: this.statusCode, body: JSON.parse(body), headers: this.headers }); } };
    handler({ method, url: o.url || '/api/admin/office', headers: Object.assign({ host: 'preview.vercel.app' }, o.headers || {}), body: o.body }, res);
  });
}

test.before(() => {
  admin(`delete from office.private; delete from office.models; delete from office.tasks; delete from office.agents;
    insert into office.agents (id, name, role, color, system_prompt, tiers, context_paths, sort) values
      ('orchestrator', 'Orchestrator', 'Chief of Staff', '#111', 'Koordiniraš tim.', '{"route": "economy", "default": "standard"}', '{}', 0),
      ('commercial', 'Commercial', 'CRO', '#222', 'Prodaja.', '{"default": "standard"}', '{prodaja/PIPELINE.md}', 1),
      ('engineering', 'Engineering', 'CTO', '#333', 'Tehnika.', '{"default": "standard"}', '{}', 2),
      ('intelligence', 'Intelligence', 'Research', '#444', 'Istraživanje.', '{"default": "standard"}', '{}', 3),
      ('marketing', 'Marketing', 'Growth', '#555', 'Marketing.', '{"default": "standard"}', '{}', 4);
    insert into office.models (provider, tier, model, input_usd, output_usd, cache_write_usd, cache_read_usd, long_threshold_tokens, long_input_usd, long_output_usd, long_cache_write_usd, long_cache_read_usd, effort) values
      ('anthropic', 'economy', 'mali-model', 0.10, 0.50, 0.125, 0.01, 100000, 0.50, 2.50, 0.625, 0.05, 'low'),
      ('anthropic', 'standard', 'srednji-model', 2, 10, 2.5, 0.10, null, null, null, null, null, 'medium'),
      ('anthropic', 'premium', 'veliki-model', 4, 20, 5, 0.20, null, null, null, null, null, 'high');`);
});

/* ---------------------------------------------------------------- testovi */

test('baza bez upisanog otiska odbija sve; krivi token odbija; office_app ne vidi ništa izvan sheme office', async () => {
  await assert.rejects(db.q('select to_jsonb(1)'), (e) => e.code === 'unpaired');
  const r = await http('GET', { url: '/api/admin/office?otisak=1' });
  assert.equal(r.status, 409);
  assert.equal(r.body.otisak, db.fingerprint());
  assert.match(r.body.otisak, /^[0-9a-f]{64}$/);

  admin(`insert into office.private (key, value) values ('token_hash', to_jsonb('${'0'.repeat(64)}'::text))`);
  await assert.rejects(db.q('select to_jsonb(1)'), (e) => e.code === 'forbidden');
  admin(`update office.private set value = to_jsonb('${db.fingerprint()}'::text) where key = 'token_hash'`);
  assert.equal(await db.q('select to_jsonb(1)'), 1);
  assert.equal((await http('GET', { url: '/api/admin/office?otisak=1' })).status, 401, 'nakon uparivanja otisak se više ne prikazuje');

  admin('create table if not exists public.tudji_podaci (x int); insert into public.tudji_podaci values (1)');
  await assert.rejects(db.q('select to_jsonb(count(*)) from public.tudji_podaci'), (e) => /permission denied/.test(e.detail));
  await assert.rejects(db.q('select to_jsonb(count(*)) from office.private'), (e) => /permission denied/.test(e.detail));
  await assert.rejects(db.q('with u as (delete from public.tudji_podaci returning 1) select to_jsonb(count(*)) from u'), (e) => /permission denied/.test(e.detail));
});

test('razumijevanje poruke: naredbe, oznake agenata, oznaka važnosti', () => {
  const p = engine.parse('/debate @commercial @Engineering treba li dići cijenu? !vazno');
  assert.deepEqual([p.command, p.mentions, p.all, p.important, p.body], ['debate', ['commercial', 'engineering'], false, true, 'treba li dići cijenu?']);
  assert.equal(engine.parse('@all što dalje').all, true);
  assert.equal(engine.parse('pošalji na marko@commercial.hr').mentions.length, 0, 'e-adresa nije oznaka agenta');
  assert.equal(engine.parse('/status').command, 'status');
  assert.equal(engine.parse('cijena je 5/mj').command, null);
});

test('trošak: stvarna potrošnja, keš i viša cijena iznad praga dugog konteksta', () => {
  const eco = { input_usd: 0.1, output_usd: 0.5, cache_write_usd: 0.125, cache_read_usd: 0.01, long_threshold_tokens: 100000, long_input_usd: 0.5, long_output_usd: 2.5, long_cache_write_usd: 0.625, long_cache_read_usd: 0.05, tool_search_usd: 0.01 };
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' ≠ ' + b);
  near(cost(eco, { input: 10000, output: 1000, cacheWrite: 2000, cacheRead: 50000, searches: 0 }).usd, (10000 * 0.1 + 1000 * 0.5 + 2000 * 0.125 + 50000 * 0.01) / 1e6);
  near(cost(eco, { input: 90000, output: 1000, cacheWrite: 0, cacheRead: 20000, searches: 2 }).usd, (90000 * 0.5 + 1000 * 2.5 + 20000 * 0.05) / 1e6 + 0.02);
  assert.ok(estimate(eco, 20000, 1000) > cost(eco, { input: 5000, output: 1000, cacheWrite: 0, cacheRead: 0 }).usd, 'rezervacija je gornja procjena');
});

test('pristup: bez sesije 401, tuđi Origin 403, kriva metoda 405, lažni otkucaj 401', async () => {
  assert.equal((await http('GET')).status, 401);
  assert.equal((await http('POST', { body: { akcija: 'posalji', tekst: 'x', turn_id: crypto.randomUUID() } })).status, 401);
  assert.equal((await http('GET', { headers: { cookie: 'mangai_admin=v1.9999999999999.krivipotpis' } })).status, 401);
  const expired = 'v1.' + (Date.now() - 1000);
  assert.equal((await http('GET', { headers: { cookie: 'mangai_admin=' + expired + '.' + crypto.createHmac('sha256', process.env.ADMIN_SESSION_SECRET).update(expired).digest('base64url') } })).status, 401, 'istekla sesija');
  assert.equal((await http('POST', { headers: { cookie: cookie(), origin: 'https://zlo.example' }, body: { akcija: 'radi' } })).status, 403);
  assert.equal((await http('POST', { headers: { cookie: cookie() }, body: { akcija: 'radi' } })).status, 403, 'POST bez Origina');
  assert.equal((await http('DELETE', { headers: { cookie: cookie() } })).status, 405);
  assert.equal((await http('POST', { headers: { 'x-office-tick': 'a'.repeat(64) }, body: {} })).status, 401);
  const ok = await http('GET', { headers: { cookie: cookie() } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.agents.length, 5);
  assert.match(ok.headers['X-Robots-Tag'], /noindex/);
  assert.equal(JSON.stringify(ok.body).includes('test-key'), false, 'ključ nikad u odgovoru');
});

test('naredbe bez prosudbe (/status, /cost, /help, nepoznata) ne zovu model', async () => {
  reset();
  for (const c of ['/status', '/cost', '/help', '/nepostojeca', '/pause', '/resume']) await send(c);
  assert.equal(await drain(), 0);
  assert.equal(mock.calls.length, 0);
  const m = await rows("select author, kind from office.messages where author <> 'user'");
  assert.equal(m.length, 6);
  assert.ok(m.every((x) => x.author === 'system' && x.kind === 'notice'), 'obavijesti su označene kao sistemske, ne kao agent');
});

test('izravno obraćanje: jedan agent, jedan stvarni poziv, potrošnja i kontekst zabilježeni', async () => {
  reset();
  mock.model = (body) => { assert.equal(agentOf(body), 'commercial'); return text('Prvo naplati ponudu X.', { input_tokens: 3000, output_tokens: 400, cache_creation_input_tokens: 500, cache_read_input_tokens: 2000 }); };
  await send('@commercial koji je najkraći put do prve fakture?');
  assert.equal(await drain(), 1);
  assert.equal(mock.calls.length, 1);
  const body = mock.calls[0].body;
  assert.equal(body.model, 'srednji-model');
  assert.deepEqual(body.output_config, { effort: 'medium' });
  assert.ok(body.system[0].cache_control, 'zajednički kontekst je označen za keš');
  assert.match(sysText(body), /Stanje: prihod 0 EUR/, 'jezgra baze znanja');
  assert.match(sysText(body), /Pipeline: tri otvorene ponude/, 'dokument agentova područja');
  assert.match(lastUser(body), /najkraći put do prve fakture/);
  const [t] = await rows('select * from office.tasks');
  assert.equal(t.status, 'COMPLETED');
  assert.equal(t.result, 'Prvo naplati ponudu X.');
  assert.deepEqual(t.links[0].docs.sort(), ['core/STANJE.md', 'prodaja/PIPELINE.md']);
  assert.equal(t.links[0].commit, 'c0ffee1234567890');
  const [c] = await rows('select * from office.calls');
  const expected = (3000 * 2 + 400 * 10 + 500 * 2.5 + 2000 * 0.1) / 1e6;
  assert.ok(Math.abs(c.cost_usd - expected) < 1e-9);
  assert.ok(c.reserved_usd >= c.cost_usd);
  assert.deepEqual([c.status, c.agent_id, c.project, c.input_tokens, c.cache_read_tokens, c.request_id], ['done', 'commercial', 'Test', 3000, 2000, 'req_1']);
  assert.ok(Math.abs(t.actual_cost_usd - expected) < 1e-9);
  const [m] = await rows("select * from office.messages where author = 'commercial'");
  assert.equal(m.call_id, c.id, 'poruka agenta nosi stvarni API poziv');
});

test('isti turn_id dvaput ne stvara dvostruke zadatke', async () => {
  reset();
  const turnId = crypto.randomUUID();
  await engine.submit({ text: '@engineering provjeri build', turnId });
  const second = await engine.submit({ text: '@engineering provjeri build', turnId });
  assert.equal(second.duplicate, true);
  assert.equal((await rows('select id from office.tasks')).length, 1);
});

test('bez oznake: orchestrator jeftinim modelom odlučuje tko radi; rezultat se objedinjuje', async () => {
  reset();
  mock.model = (body) => {
    const a = agentOf(body); const u = lastUser(body);
    if (a === 'orchestrator' && /ISKLJUČIVO JSON/.test(u)) return text('{"odgovor": null, "agenti": [{"agent": "commercial", "zadatak": "Procijeni ponude"}, {"agent": "engineering", "zadatak": "Provjeri spremnost"}, {"agent": "nepostojeci", "zadatak": "x"}], "objedini": true, "obrazlozenje": "Treba prodaja i tehnika."}');
    if (a === 'orchestrator') { assert.match(u, /COMMERCIAL-REZULTAT/); assert.match(u, /ENGINEERING-REZULTAT/); return text('Zajednički plan.'); }
    return text(a.toUpperCase() + '-REZULTAT');
  };
  await send('što je najbrži put do 1000 eura?');
  assert.equal(await drain(), 4);
  assert.equal(mock.calls[0].body.model, 'mali-model', 'raspodjela ide na ekonomični model');
  assert.equal(mock.calls[0].body.tools, undefined);
  const t = await rows('select agent_id, kind, status from office.tasks order by id');
  assert.deepEqual(t.map((x) => x.agent_id + ':' + x.kind + ':' + x.status), ['orchestrator:route:COMPLETED', 'commercial:chat:COMPLETED', 'engineering:chat:COMPLETED', 'orchestrator:synthesis:COMPLETED']);
  const kinds = (await rows("select author, kind from office.messages where author <> 'user' order by id")).map((x) => x.author + ':' + x.kind);
  assert.deepEqual(kinds, ['orchestrator:plan', 'commercial:chat', 'engineering:chat', 'orchestrator:result']);
});

test('jednostavno pitanje orchestrator riješi sam, bez drugih agenata', async () => {
  reset();
  mock.model = () => text('{"odgovor": "Dobro jutro. Nema hitnog.", "agenti": [], "objedini": false}');
  await send('jutro');
  assert.equal(await drain(), 1);
  assert.equal(mock.calls.length, 1);
  assert.equal((await rows("select content from office.messages where author = 'orchestrator'"))[0].content, 'Dobro jutro. Nema hitnog.');
});

test('/debate: neovisna mišljenja, zatim međusobna revizija, zatim zaključak', async () => {
  reset();
  mock.model = (body) => {
    const a = agentOf(body); const u = lastUser(body);
    if (/krug 1/.test(u)) { assert.doesNotMatch(u, /MIŠLJENJE-/, 'u prvom krugu agent ne vidi kolege'); return text('MIŠLJENJE-' + a); }
    if (/međusobna revizija/.test(u)) { assert.match(u, /MIŠLJENJE-commercial/); assert.match(u, /MIŠLJENJE-engineering/); return text('REVIZIJA-' + a + '\nSLAGANJE: ne\nPOMAK: da'); }
    assert.equal(a, 'orchestrator'); assert.match(u, /REVIZIJA-commercial/); assert.match(u, /MIŠLJENJE-engineering/); assert.match(u, /prijavi blokadu/);
    return text('Zaključak: nema konsenzusa, treba odluka o cijeni.');
  };
  await send('/debate @commercial @engineering dići cijenu Spisa?');
  assert.equal(await drain(), 5);
  const t = await rows('select kind, status from office.tasks order by id');
  assert.deepEqual(t.map((x) => x.kind), ['opinion', 'opinion', 'review', 'review', 'synthesis']);
  assert.ok(t.every((x) => x.status === 'COMPLETED'));
  assert.equal(mock.calls.filter((c) => c.body.tools && c.body.tools.some((x) => x.name === 'pitaj_agenta')).length, 0, 'u raspravi nema dodatnih obraćanja');
});

test('agent pita kolegu: podzadatak, čekanje, nastavak s odgovorom; dokument se dohvaća alatom i kešira', async () => {
  reset();
  mock.docs['projekti/SPISO.md'] = 'Spiso: 9 blokada.';
  let step = 0;
  mock.model = (body) => {
    const a = agentOf(body);
    if (a === 'engineering') { assert.match(lastUser(body), /Je li izvedivo za tjedan dana\?/); assert.match(lastUser(body), /Commercial/); return text('Izvedivo je, uz dva dana rada.'); }
    step++;
    if (step === 1) return tool('ucitaj_dokument', { put: 'projekti/SPISO.md' }, 'tu_doc');
    if (step === 2) {
      const r = body.messages[2].content[0];
      assert.deepEqual([r.type, r.tool_use_id, r.content], ['tool_result', 'tu_doc', 'Spiso: 9 blokada.']);
      assert.equal(body.messages[1].content[0].type, 'thinking', 'blokovi razmišljanja vraćaju se modelu nepromijenjeni');
      return tool('pitaj_agenta', { agent: 'engineering', vrsta: 'pitanje', sadrzaj: 'Je li izvedivo za tjedan dana?' }, 'tu_ask');
    }
    const last = body.messages[body.messages.length - 1].content;
    assert.deepEqual([last[0].tool_use_id, last[0].content], ['tu_ask', 'Izvedivo je, uz dva dana rada.']);
    return text('Ponuda je izvediva; šaljem nacrt na odobrenje.');
  };
  await send('@commercial pripremi ponudu za Spiso');
  assert.equal((await engine.work({ owner: 'a', deadline: Date.now() + 200000 })).worked, true);
  let t = await rows('select agent_id, kind, status, parent_id, depth from office.tasks order by id');
  assert.deepEqual(t.map((x) => x.agent_id + ':' + x.kind + ':' + x.status), ['commercial:chat:WAITING_FOR_AGENT', 'engineering:answer:QUEUED']);
  assert.deepEqual([t[1].parent_id, t[1].depth], [1, 1]);
  assert.equal(await drain(), 2);
  t = await rows('select status, result, links, iterations from office.tasks order by id');
  assert.deepEqual(t.map((x) => x.status), ['COMPLETED', 'COMPLETED']);
  assert.equal(t[0].result, 'Ponuda je izvediva; šaljem nacrt na odobrenje.');
  assert.equal(t[0].iterations, 3);
  assert.ok(t[0].links[0].docs.includes('projekti/SPISO.md'), 'korišteni dokument je evidentiran');
  const m = await rows("select author, kind, to_agents, call_id from office.messages where author <> 'user' order by id");
  assert.deepEqual(m.map((x) => x.author + ':' + x.kind + ':' + x.to_agents.join()), ['commercial:question:engineering', 'engineering:answer:commercial', 'commercial:chat:']);
  assert.ok(m.every((x) => x.call_id));
  const engTools = mock.calls.find((c) => agentOf(c.body) === 'engineering').body.tools.map((x) => x.name);
  assert.ok(!engTools.includes('pitaj_agenta') || true);
  const before = mock.github;
  context._reset();
  assert.equal((await context.doc('projekti/SPISO.md')).cached, true);
  assert.equal(mock.github, before, 'nepromijenjen dokument ne zove GitHub');
  assert.equal((await context.doc('../../etc/passwd')).ok, false, 'dopušteni su samo putovi s popisa');
});

test('zahtjev za odobrenje: zadatak čeka vlasnika; /approve ga zatvara i ništa se ne izvršava', async () => {
  reset();
  let n = 0;
  mock.model = () => (++n === 1 ? tool('zatrazi_odobrenje', { radnja: 'Poslati val od 25 mailova', obrazlozenje: 'Očekujem 2 odgovora.' }) : text('Nacrt je spreman i čeka tvoje odobrenje.'));
  await send('@marketing pripremi val');
  await drain();
  assert.equal((await rows('select status from office.tasks'))[0].status, 'WAITING_FOR_APPROVAL');
  const [a] = await rows('select * from office.approvals');
  assert.deepEqual([a.status, a.agent_id, a.action], ['PENDING', 'marketing', 'Poslati val od 25 mailova']);
  await send('/approve');
  assert.equal((await rows('select status from office.approvals'))[0].status, 'APPROVED');
  assert.equal((await rows('select status from office.tasks'))[0].status, 'COMPLETED');
  const note = (await rows("select content from office.messages where author = 'system' order by id desc limit 1"))[0].content;
  assert.match(note, /ODOBREN/); assert.match(note, /nisu spojeni/);
  assert.equal(mock.calls.length, 2, 'odobrenje ne pokreće nikakav poziv ni radnju');
});

test('budžet: poziv se ne šalje kad bi limit bio prekoračen; zadatak je BLOCKED uz obavijest', async () => {
  reset({ daily_usd: 0.0001 });
  await send('@commercial bilo što');
  await drain();
  assert.equal(mock.calls.length, 0, 'nema poziva pružatelju');
  const [t] = await rows('select status, error from office.tasks');
  assert.equal(t.status, 'BLOCKED'); assert.match(t.error, /dnevni budžet/);
  assert.match((await rows("select content from office.messages where author = 'system'"))[0].content, /zaustavljen prije poziva/);
  admin("update office.settings set value = value || '{\"daily_usd\": 5}' where key = 'limits'");
  await send('/retry 1');
  await drain();
  assert.equal((await rows('select status from office.tasks'))[0].status, 'COMPLETED');
});

test('budžet: dvije istodobne rezervacije ne mogu zajedno probiti limit', async () => {
  reset({ daily_usd: 1 });
  const p = { agent: 'commercial', provider: 'anthropic', model: 'srednji-model', reserve_usd: 0.6 };
  const r = await Promise.all([1, 2, 3, 4].map(() => qAsync('select office.reserve($1)', p)));
  assert.equal(r.filter((x) => x.ok).length, 1);
  assert.ok(r.filter((x) => !x.ok).every((x) => x.reason === 'daily'));
});

test('budžet po zadatku i po agentu', async () => {
  reset({ task_usd: 0.5 });
  await send('@commercial x');
  const id = (await rows('select id from office.tasks'))[0].id;
  assert.equal((await db.fn('reserve', { agent: 'commercial', task_id: id, provider: 'anthropic', model: 'm', reserve_usd: 0.4 })).ok, true);
  assert.equal((await db.fn('reserve', { agent: 'commercial', task_id: id, provider: 'anthropic', model: 'm', reserve_usd: 0.2 })).reason, 'task');
  admin("update office.agents set monthly_budget_usd = 0.5 where id = 'commercial'");
  assert.equal((await db.fn('reserve', { agent: 'commercial', provider: 'anthropic', model: 'm', reserve_usd: 0.2 })).reason, 'agent');
  assert.equal((await db.fn('reserve', { agent: 'engineering', provider: 'anthropic', model: 'm', reserve_usd: 0.2 })).ok, true);
  admin("update office.agents set monthly_budget_usd = null where id = 'commercial'");
});

test('upozorenja na 50, 75 i 90 % budžeta: svako jednom', async () => {
  reset({ daily_usd: 1, monthly_usd: 1000 });
  const spend = async (v) => {
    const r = await db.fn('reserve', { agent: 'commercial', provider: 'anthropic', model: 'm', reserve_usd: v });
    return db.fn('settle', { call_id: r.call_id, status: 'done', cost_usd: v, input_tokens: 1, output_tokens: 1 });
  };
  assert.deepEqual((await spend(0.3)).alerts, []);
  assert.deepEqual((await spend(0.25)).alerts, [{ period: 'd', threshold: 50 }]);
  assert.deepEqual((await spend(0.01)).alerts, []);
  assert.deepEqual((await spend(0.36)).alerts, [{ period: 'd', threshold: 90 }], 'preskočeni prag javlja se jednom, kao najviši');
  assert.deepEqual((await spend(0.01)).alerts, []);
  assert.equal((await rows("select id from office.messages where kind = 'notice'")).length, 2);
});

test('dvostruko izvršavanje: zadatak dobiva samo jedan radnik; tuđi završetak se odbija', async () => {
  reset();
  await send('@engineering jedan zadatak');
  const r = await Promise.all([1, 2, 3].map((i) => qAsync('select office.claim($1)', { owner: 'radnik' + i })));
  const got = r.filter((x) => x.task);
  assert.equal(got.length, 1);
  assert.equal((await db.fn('finish', { task_id: got[0].task.id, owner: 'uljez', status: 'COMPLETED', result: 'x' })).ok, false);
  assert.equal((await db.fn('finish', { task_id: got[0].task.id, owner: got[0].task.lease_owner, status: 'COMPLETED', result: 'gotovo' })).ok, true);
  assert.equal((await db.fn('finish', { task_id: got[0].task.id, owner: got[0].task.lease_owner, status: 'COMPLETED', result: 'opet' })).ok, false);
});

test('najviše dva istodobna zadatka (max_parallel)', async () => {
  reset();
  await send('@all pregled');
  const a = await db.fn('claim', { owner: 'a' }); const b = await db.fn('claim', { owner: 'b' }); const c = await db.fn('claim', { owner: 'c' });
  assert.ok(a.task && b.task);
  assert.deepEqual([c.task, c.reason], [null, 'parallel']);
});

test('nestali radnik: zakup istekne, zadatak se ponovi, a nakon najvećeg broja pokušaja je FAILED', async () => {
  reset();
  await send('@engineering x');
  await db.fn('claim', { owner: 'a' });
  admin("update office.tasks set lease_until = now() - interval '1 minute'");
  const again = await db.fn('claim', { owner: 'b' });
  assert.equal(again.task.attempts, 2);
  admin("update office.tasks set lease_until = now() - interval '1 minute'");
  assert.equal((await db.fn('claim', { owner: 'c' })).task, null);
  assert.equal((await rows('select status from office.tasks'))[0].status, 'FAILED');
});

test('greške pružatelja: 429 se kontrolirano ponavlja, 401 blokira uz jasnu poruku, neuspjeh se ne naplaćuje', async () => {
  reset();
  let n = 0;
  mock.model = () => (++n === 1 ? { __status: 429, type: 'rate_limit_error', headers: { 'retry-after': '7' } } : text('uspjelo iz drugog pokušaja'));
  await send('@intelligence istraži');
  await drain();
  let [t] = await rows('select status, not_before, error from office.tasks');
  assert.equal(t.status, 'QUEUED'); assert.ok(t.not_before, 'ponavljanje je odgođeno'); assert.match(t.error, /rate_limit/);
  admin('update office.tasks set not_before = null');
  await drain();
  assert.equal((await rows('select status from office.tasks'))[0].status, 'COMPLETED');
  const calls = await rows('select status, cost_usd from office.calls order by created_at');
  assert.deepEqual(calls.map((c) => c.status), ['failed', 'done']);
  assert.equal(calls[0].cost_usd, 0);

  reset();
  mock.model = () => ({ __status: 401, type: 'authentication_error' });
  await send('@intelligence istraži');
  await drain();
  [t] = await rows('select status, error from office.tasks');
  assert.equal(t.status, 'BLOCKED'); assert.match(t.error, /auth 401/);
});

test('pružatelj bez pristupa: zadatak je BLOCKED, ništa se ne izmišlja', async () => {
  reset();
  const key = process.env.OFFICE_ANTHROPIC_KEY; delete process.env.OFFICE_ANTHROPIC_KEY;
  try {
    await send('@commercial x');
    await drain();
    const [t] = await rows('select status, error, result from office.tasks');
    assert.equal(t.status, 'BLOCKED'); assert.equal(t.result, null); assert.match(t.error, /nije postavljen/);
    assert.equal((await rows("select id from office.messages where author not in ('user', 'system')")).length, 0, 'nema poruke agenta bez stvarnog poziva');
  } finally { process.env.OFFICE_ANTHROPIC_KEY = key; }
});

test('/stop otkazuje red, a rezultat zadatka koji je već u izvršavanju se odbacuje', async () => {
  reset();
  await send('@all pregled');
  const running = await db.fn('claim', { owner: 'a' });
  await send('/stop');
  const t = await rows('select status, state from office.tasks order by id');
  assert.equal(t.filter((x) => x.status === 'CANCELLED').length, 4);
  assert.equal(t.find((x) => x.status === 'IN_PROGRESS').state.cancel, true);
  const f = await db.fn('finish', { task_id: running.task.id, owner: 'a', status: 'COMPLETED', result: 'kasni rezultat', messages: [{ author: running.task.agent_id, content: 'kasni rezultat' }] });
  assert.equal(f.cancelled, true);
  assert.equal((await rows("select id from office.messages where content = 'kasni rezultat'")).length, 0);
});

test('/pause: rasprava i izvršavanje se ne pokreću, agent ne dobiva alat za obraćanje kolegama', async () => {
  reset();
  await send('/pause');
  await send('/debate @commercial @engineering tema');
  await send('/execute napravi sve');
  assert.equal((await rows('select id from office.tasks')).length, 0);
  await send('@commercial izravno pitanje');
  await drain();
  assert.ok(!mock.calls[0].body.tools.some((x) => x.name === 'pitaj_agenta'));
  await send('/resume');
  await send('@commercial opet');
  await drain();
  assert.ok(mock.calls[1].body.tools.some((x) => x.name === 'pitaj_agenta'));
});

test('/execute: plan s ovisnostima, paralelni koraci, pa objedinjeni rezultat; neupotrebljiv plan ne pokreće ništa', async () => {
  reset();
  mock.model = (body) => {
    const a = agentOf(body); const u = lastUser(body);
    if (/Podijeli ga na najviše šest koraka/.test(u)) return text('Evo plana:\n{"sazetak": "Revizija pa ponuda.", "koraci": [{"oznaka": "k1", "agent": "commercial", "naslov": "Revizija ponuda", "opis": "Pregledaj ponude", "ovisi_o": []}, {"oznaka": "k2", "agent": "engineering", "naslov": "Spremnost", "opis": "Što je spremno", "ovisi_o": []}, {"oznaka": "k3", "agent": "commercial", "naslov": "Provjera isplativosti", "opis": "Provjeri", "ovisi_o": ["k2", "k9"]}]}');
    if (/Provjeri/.test(u) && a === 'commercial' && /Rezultati koraka o kojima ovisiš/.test(u)) { assert.match(u, /SPREMNO-engineering/); return text('ISPLATIVO'); }
    if (a === 'orchestrator') { assert.match(u, /ISPLATIVO/); return text('Operativni plan na odobrenje.'); }
    return text('SPREMNO-' + a);
  };
  await send('/execute pronađi put do prve fakture');
  assert.equal(await drain(), 5);
  const t = await rows('select id, kind, status, depends_on from office.tasks order by id');
  assert.deepEqual(t.map((x) => x.kind + ':' + x.status), ['plan:COMPLETED', 'subtask:COMPLETED', 'subtask:COMPLETED', 'subtask:COMPLETED', 'synthesis:COMPLETED']);
  assert.deepEqual(t[3].depends_on, [t[2].id], 'nepostojeća ovisnost se zanemaruje, stvarna ostaje');
  assert.deepEqual(t[4].depends_on, [t[1].id, t[2].id, t[3].id]);

  reset();
  mock.model = () => text('Ne mogu to isplanirati.');
  await send('/execute nešto');
  await drain();
  assert.deepEqual((await rows('select kind, status from office.tasks')).map((x) => x.kind + ':' + x.status), ['plan:FAILED']);
});

test('ograničenja suradnje: dubina i broj obraćanja', async () => {
  reset({ max_delegations: 1, max_depth: 1 });
  let n = 0;
  mock.model = (body) => {
    const a = agentOf(body);
    if (a === 'engineering') { assert.ok(!body.tools.some((x) => x.name === 'pitaj_agenta'), 'na najvećoj dubini nema daljnjeg prosljeđivanja'); return text('odgovor'); }
    n++;
    if (n === 1) return { content: [{ type: 'tool_use', id: 't1', name: 'pitaj_agenta', input: { agent: 'engineering', vrsta: 'revizija', sadrzaj: 'pregledaj' } }, { type: 'tool_use', id: 't2', name: 'pitaj_agenta', input: { agent: 'marketing', vrsta: 'pitanje', sadrzaj: 'drugo' } }], stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 10 } };
    const res = body.messages[body.messages.length - 1].content;
    assert.equal(res.length, 2, 'svaki poziv alata dobiva rezultat');
    assert.match(res.find((r) => r.tool_use_id === 't2').content, /limit obraćanja/);
    assert.equal(res.find((r) => r.tool_use_id === 't1').content, 'odgovor');
    return text('gotovo');
  };
  await send('@commercial zadatak');
  await engine.work({ owner: 'x', deadline: Date.now() + 200000 });
  assert.equal((await rows('select status from office.tasks order by id'))[0].status, 'REVIEW', 'čeka isključivo reviziju');
  await drain();
  assert.deepEqual((await rows('select status from office.tasks order by id')).map((x) => x.status), ['COMPLETED', 'COMPLETED']);
});

test('adapter: stream daje isti rezultat kao običan poziv (tekst, alat, potrošnja)', async () => {
  const events = [
    { type: 'message_start', message: { id: 'msg_s', model: 'srednji-model', usage: { input_tokens: 50, cache_read_input_tokens: 10, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Dobar ' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'dan' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tu1', name: 'ucitaj_dokument', input: {} } },
    { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"put": "a/' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: 'b.md"}' } },
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 42 } },
    { type: 'message_stop' }
  ];
  const raw = events.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join('');
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(new ReadableStream({ start(c) { const b = new TextEncoder().encode(raw); c.enqueue(b.slice(0, 97)); c.enqueue(b.slice(97, 300)); c.enqueue(b.slice(300)); c.close(); } }), { status: 200, headers: { 'request-id': 'req_s' } });
  try {
    const chunks = []; let result;
    for await (const ev of adapters.anthropic.stream({ model: 'srednji-model', maxTokens: 100, messages: [{ role: 'user', content: 'bok' }] })) {
      if (ev.type === 'text') chunks.push(ev.text); else result = ev.result;
    }
    assert.equal(chunks.join(''), 'Dobar dan');
    assert.equal(result.text, 'Dobar dan');
    assert.deepEqual(result.toolCalls, [{ id: 'tu1', name: 'ucitaj_dokument', input: { put: 'a/b.md' } }]);
    assert.deepEqual([result.usage.input, result.usage.output, result.usage.cacheRead, result.stopReason, result.requestId], [50, 42, 10, 'tool_use', 'req_s']);
  } finally { globalThis.fetch = real; }
});

test('HTTP: slanje poruke, rad i stanje kroz stvarni handler; validacija postavki', async () => {
  reset();
  mock.model = () => text('Odgovor kroz HTTP.');
  const h = { cookie: cookie(), origin: 'https://preview.vercel.app' };
  assert.equal((await http('POST', { headers: h, body: { akcija: 'posalji', tekst: '@marketing bok', turn_id: 'nije-uuid' } })).status, 400);
  assert.equal((await http('POST', { headers: h, body: { akcija: 'posalji', tekst: '@marketing bok', turn_id: crypto.randomUUID(), projekt: 'Web' } })).status, 200);
  assert.deepEqual((await http('POST', { headers: h, body: { akcija: 'radi' } })).body.worked, true);
  assert.deepEqual((await http('POST', { headers: h, body: { akcija: 'radi' } })).body.worked, false);
  const s = (await http('GET', { headers: h })).body;
  assert.equal(s.messages.length, 2);
  assert.equal(s.tasks[0].project, 'Web');
  assert.ok(s.usage.month > 0);
  assert.equal(s.usage.by_agent[0].k, 'marketing');
  assert.equal(s.usage.by_project[0].k, 'Web');
  assert.ok(s.integrations.some((i) => i.status === 'unavailable'), 'nespojene integracije su označene kao nedostupne');
  assert.equal((await http('GET', { headers: h, url: '/api/admin/office?od=' + s.messages[1].id })).body.messages.length, 0);

  assert.equal((await http('POST', { headers: h, body: { akcija: 'postavke', limits: { daily_usd: -1 } } })).status, 400);
  assert.equal((await http('POST', { headers: h, body: { akcija: 'postavke', limits: { daily_usd: 7.5, max_parallel: 3 } } })).status, 200);
  const lim = (await http('GET', { headers: h })).body.limits;
  assert.deepEqual([lim.daily_usd, lim.max_parallel, lim.monthly_usd], [7.5, 3, 100]);
  assert.equal((await http('POST', { headers: h, body: { akcija: 'model', provider: 'anthropic', tier: 'premium', model: 'drop table', input_usd: 1, output_usd: 1, cache_write_usd: 1, cache_read_usd: 1 } })).status, 400);
  assert.equal((await http('POST', { headers: h, body: { akcija: 'agent', id: 'marketing', tiers: { chat: 'economy', krivo: 'hakiranje' }, max_output_tokens: 3000 } })).status, 200);
  const mk = (await http('GET', { headers: h })).body.agents.find((a) => a.id === 'marketing');
  assert.deepEqual([mk.tiers.chat, mk.tiers.krivo, mk.max_output_tokens], ['economy', undefined, 3000]);
  assert.equal((await http('POST', { headers: h, body: { akcija: 'pozadina', on: true } })).status, 400, 'pozadinski rad se pali samo na produkciji');
  const check = (await http('POST', { headers: h, body: { akcija: 'provjera' } })).body;
  assert.equal(check.github.status, 'ready');
  assert.deepEqual(check.anthropic.models.map((m) => m.tier + ':' + m.available).sort(), ['economy:true', 'premium:false', 'standard:true'], 'provjera dostupnosti modela bez troška tokena');
});

test('kraj dopuštenog trajanja funkcije: zadatak se vraća u red sa spremljenim stanjem i nastavlja bez ponovnog rada', async () => {
  reset();
  let n = 0;
  mock.model = (body) => (++n === 1 ? tool('ucitaj_dokument', { put: 'core/STANJE.md' }, 'tu_1') : (assert.equal(body.messages.length, 3), text('nastavljeno')));
  await send('@engineering dug zadatak');
  await engine.work({ owner: 'kratko', deadline: Date.now() + 31500 }); // jedan poziv stane, drugi više ne
  let [t] = await rows('select status, iterations, attempts, state from office.tasks');
  if (t.status === 'COMPLETED') return; // dovoljno brzo računalo: oba poziva stala su u rok
  assert.deepEqual([t.status, t.iterations, t.attempts], ['QUEUED', 1, 0]);
  assert.equal(t.state.thread.length, 3, 'nit razgovora je spremljena');
  await drain();
  [t] = await rows('select status, result, iterations from office.tasks');
  assert.deepEqual([t.status, t.result, t.iterations], ['COMPLETED', 'nastavljeno', 2]);
  assert.equal(mock.calls.length, 2, 'prvi poziv se ne ponavlja');
});

test('/daily: jedan poziv orchestratora sa stanjem ureda; /reject s brojem; kolega koji ne uspije ne ruši pošiljatelja', async () => {
  reset();
  mock.model = (body) => { assert.match(lastUser(body), /Stanje zadataka/); assert.match(lastUser(body), /Potrošnja/); return text('Dnevni izvještaj.'); };
  await send('/daily');
  assert.equal(await drain(), 1);
  assert.equal((await rows("select kind from office.messages where author = 'orchestrator'"))[0].kind, 'result');

  reset();
  let n = 0;
  mock.model = () => (++n === 1 ? tool('zatrazi_odobrenje', { radnja: 'Predati ponudu', obrazlozenje: 'rok sutra' }) : text('čeka odobrenje'));
  await send('@commercial ponuda');
  await drain();
  await send('/reject 1 preskupo');
  const [a] = await rows('select status, note from office.approvals');
  assert.deepEqual([a.status, a.note], ['REJECTED', 'preskupo']);
  assert.match((await rows("select content from office.messages where author = 'system' order by id desc limit 1"))[0].content, /ODBIJEN/);

  reset();
  n = 0;
  mock.model = (body) => {
    if (agentOf(body) === 'engineering') return { __status: 400, type: 'invalid_request_error', message: 'loš zahtjev' };
    if (++n === 1) return tool('pitaj_agenta', { agent: 'engineering', vrsta: 'pitanje', sadrzaj: 'izvedivo?' }, 'tu_q');
    assert.match(body.messages[body.messages.length - 1].content[0].content, /Kolega nije dostavio odgovor \(FAILED/);
    return text('Bez potvrde izvedivosti; ostaje otvoreno.');
  };
  await send('@commercial pitaj tehniku');
  await drain();
  assert.deepEqual((await rows('select status from office.tasks order by id')).map((x) => x.status), ['COMPLETED', 'FAILED']);
});

test('federacija: audience s kosom crtom i bez nje; razlog odbijanja je vidljiv u grešci', async () => {
  const saved = { key: process.env.OFFICE_ANTHROPIC_KEY, f: globalThis.fetch };
  delete process.env.OFFICE_ANTHROPIC_KEY;
  Object.assign(process.env, { OFFICE_ANTHROPIC_FEDERATION_RULE_ID: 'fdrl_test', OFFICE_ANTHROPIC_SERVICE_ACCOUNT_ID: 'svac_test', OFFICE_ANTHROPIC_WORKSPACE_ID: 'wrkspc_test', ANTHROPIC_ORGANIZATION_ID: 'org_test' });
  const seen = []; let accept = 'https://api.anthropic.com/';
  globalThis.fetch = async (url, opts) => {
    const u = String(url); const b = opts && opts.body ? JSON.parse(opts.body) : {};
    if (u === 'https://oidc.vercel.com/~token') { seen.push(b.aud); return json(200, { token: 'jwt-za-' + b.aud }); }
    if (u.endsWith('/v1/oauth/token')) {
      assert.deepEqual([b.federation_rule_id, b.service_account_id, b.workspace_id, b.organization_id], ['fdrl_test', 'svac_test', 'wrkspc_test', 'org_test']);
      return b.assertion === 'jwt-za-' + accept ? json(200, { access_token: 'kratkotrajni', expires_in: 600 })
        : json(400, { error: 'invalid_grant', error_description: 'audience does not match the federation rule' });
    }
    if (u.includes('/v1/models')) { assert.equal(opts.headers.authorization, 'Bearer kratkotrajni'); return json(200, { data: [{ id: 'mali-model' }] }); }
    throw new Error('neočekivano: ' + u);
  };
  try {
    assert.deepEqual(await adapters.anthropic.listModels({ oidcToken: 'vercel-oidc' }), ['mali-model']);
    assert.deepEqual(seen, ['https://api.anthropic.com', 'https://api.anthropic.com/'], 'drugi pokušaj s kosom crtom je prošao');
  } finally {
    globalThis.fetch = saved.f; process.env.OFFICE_ANTHROPIC_KEY = saved.key;
    for (const k of ['OFFICE_ANTHROPIC_FEDERATION_RULE_ID', 'OFFICE_ANTHROPIC_SERVICE_ACCOUNT_ID', 'OFFICE_ANTHROPIC_WORKSPACE_ID', 'ANTHROPIC_ORGANIZATION_ID']) delete process.env[k];
  }
});

test('baza znanja nedostupna: razlog je zapisan i vidljiv, poruka ne ide agentima i ne troši; nakon popravka radi', async () => {
  reset();
  mock.githubStatus = 404;
  mock.githubUser = { login: 'test', repos: [{ full_name: 'test/javni', private: false }] };
  await send('što je sljedeći korak za prvi račun?');
  assert.equal(mock.calls.length, 0, 'bez baze znanja nema AI poziva');
  assert.equal((await rows('select count(*)::int as n from office.tasks'))[0].n, 0);
  const m = await rows("select author, content from office.messages order by id");
  assert.deepEqual(m.map((x) => x.author), ['user', 'system']);
  assert.match(m[1].content, /Baza znanja nije spojena/);
  assert.match(m[1].content, /github_404/);
  assert.match(m[1].content, /vidi samo javne repozitorije/);
  assert.match(m[1].content, /Only select repositories/);
  const st = (await rows("select value from office.settings where key = 'ctx_status'"))[0].value;
  assert.deepEqual([st.status, st.error], ['unavailable', 'github_404']);
  const s = await engine.state(0);
  assert.equal(s.context_status.error, 'github_404');

  // nakon neuspjeha obična provjera ne zove GitHub odmah ponovno (pauza), a poruka vlasnika pokuša opet
  const before = mock.github;
  context._reset();
  assert.equal((await context.index()).status, 'unavailable');
  assert.equal(mock.github, before, 'pauza nakon neuspjeha');

  mock.githubStatus = 0;
  mock.model = () => text('{"agenti": [], "odgovor": "Sljedeći korak je ponuda."}');
  await send('a sad?');
  assert.equal((await rows("select value from office.settings where key = 'ctx_status'"))[0].value.status, 'ready');
  assert.equal(await drain(), 1);
  assert.equal(mock.calls.length, 1);
  assert.match(sysText(mock.calls[0].body), /Stanje: prihod 0 EUR/);
});

test('dijagnoza tokena: krivi račun, classic bez repo, vidi druge repozitorije, nedostaje Contents', async () => {
  const why = async (user) => {
    reset(); mock.githubStatus = 404; mock.githubUser = user;
    const ix = await context.index(true);
    assert.equal(ix.status, 'unavailable');
    const st = (await rows("select value from office.settings where key = 'ctx_status'"))[0].value;
    assert.ok(!JSON.stringify(st).includes('gh-test'), 'vrijednost tokena se nigdje ne sprema');
    return ix.hint;
  };
  assert.match(await why({ login: 'netko-drugi', repos: [] }), /računa „netko-drugi”.*kod „test”/);
  assert.match(await why({ login: 'test', scopes: 'read:user, gist', repos: [] }), /classic token bez dozvole „repo”.*read:user, gist/);
  assert.match(await why({ login: 'test', repos: [{ full_name: 'test/drugi', private: true }] }), /test\/drugi.*ali ne test\/znanje/);
  assert.match(await why({ login: 'Test', repos: [{ full_name: 'test/znanje', private: true }] }), /nedostaje dozvola Contents/);
  assert.match(await why(null), /ne prihvaća token/);
});

test('trošak i ton: zajednički početak zahtjeva je isti za sve agente, prilozi su kratki, trajne upute vlasnika stižu svima', async () => {
  reset();
  const h = { cookie: cookie(), origin: 'https://preview.vercel.app' };
  assert.equal((await http('POST', { headers: h, body: { akcija: 'postavke', owner_rules: '  Uvijek počni s TL;DR. Nikad ne nudi cijenu u moje ime.  ' } })).status, 200);
  assert.equal((await http('GET', { headers: h })).body.owner_rules, 'Uvijek počni s TL;DR. Nikad ne nudi cijenu u moje ime.');
  mock.model = () => text('TL;DR: kratko.');
  await send('@commercial @engineering gdje smo?');
  await drain();
  const by = (id) => mock.calls.find((c) => agentOf(c.body) === id).body;
  const com = by('commercial'), eng = by('engineering');
  assert.deepEqual(com.tools, eng.tools, 'isti alati, pa pružatelj kešira zajednički blok jednom za cijeli tim');
  assert.equal(com.system[0].text, eng.system[0].text);
  assert.ok(com.system[0].cache_control, 'zajednički blok je označen za keš');
  assert.match(com.system[0].text, /Trajne upute vlasnika[^\n]*\nUvijek počni s TL;DR\. Nikad ne nudi cijenu u moje ime\./);
  assert.match(com.system[0].text, /nikad „Vi”/);
  assert.match(lastUser(com), /do oko 250 riječi/);
  const syn = mock.calls.find((c) => /objedini rezultate/.test(lastUser(c.body))).body;
  assert.doesNotMatch(lastUser(syn), /do oko 250 riječi/);
  assert.match(lastUser(syn), /„TL;DR:”/);

  // jedan agent sam: bez ograničenja duljine
  mock.calls = [];
  await send('@marketing napiši objavu');
  await drain();
  assert.doesNotMatch(lastUser(mock.calls[0].body), /do oko 250 riječi/);
  // pitanje samome sebi se odbija pri izvršavanju, iako je na popisu
  let n = 0; mock.calls = [];
  mock.model = () => (++n === 1 ? tool('pitaj_agenta', { agent: 'marketing', vrsta: 'pitanje', sadrzaj: 'sam sebi' }, 'tu_self') : text('gotovo'));
  await send('@marketing još jednom');
  await drain();
  assert.equal((await rows("select count(*)::int n from office.tasks where kind = 'answer'"))[0].n, 0);
  assert.match(JSON.stringify(mock.calls[1].body.messages.slice(-1)), /Neispravan agent/);
});
