'use strict';
/**
 * Jedinični testovi bez baze i bez mreže: čista logika ureda (čitanje u dijelovima, sigurni putovi, zapis izvršne sesije).
 * Pokretanje: node --test scripts/office-test/unit.js
 * Cijeli skup s bazom (PostgreSQL) i lažnim pružateljima: scripts/office-test/run.sh
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.join(__dirname, '..', '..', 'api', 'admin', '_office');
const repo = require(path.join(root, 'repo.js'));
const exec = require(path.join(root, 'exec.js'));
const engine = require(path.join(root, 'engine.js'));

test('čitanje u dijelovima: mali tekst cijel, veliki po retcima s uputom za nastavak', () => {
  assert.equal(repo.slice('a\nb'), 'a\nb');
  const big = Array.from({ length: 5000 }, (_, i) => 'redak ' + (i + 1)).join('\n');
  const first = repo.slice(big, null, null, 1000);
  const m = /^\[retci 1–(\d+) od 5000; nastavak: od=(\d+)\]\n/.exec(first);
  assert.ok(m); assert.equal(Number(m[2]), Number(m[1]) + 1);
  assert.ok(first.length < 1100);
  assert.match(repo.slice(big, 4999, 10), /^\[retci 4999–5000 od 5000; kraj datoteke\]\nredak 4999\nredak 5000$/);
  assert.match(repo.slice(big, 99999), /^\[retci 5000–5000 od 5000; kraj datoteke\]/);
});

test('čitanje u dijelovima: predugi redak se skraćuje i čitanje napreduje na idući redak', () => {
  const text = 'x'.repeat(50) + '\nkraj';
  const first = repo.slice(text, null, null, 10);
  assert.equal(first, '[retci 1–1 od 2; nastavak: od=2]\n' + 'x'.repeat(10) + ' […redak skraćen]');
  const next = repo.slice(text, 2, null, 10);
  assert.equal(next, '[retci 2–2 od 2; kraj datoteke]\nkraj');
});

test('čitanje u dijelovima: brojevi=true daje stvarni broj retka i tabulator, bez opcije izlaz je isti', () => {
  const big = Array.from({ length: 5000 }, (_, i) => 'redak ' + (i + 1)).join('\n');
  const body = (s) => s.split('\n').filter((l) => !l.startsWith('[retci '));
  const small = repo.slice('a\nb', null, null, undefined, true);
  assert.equal(small, '1\ta\n2\tb');
  const first = repo.slice(big, null, null, 1000, true);
  assert.ok(body(first).every((l, i) => l === (i + 1) + '\tredak ' + (i + 1)));
  const from = repo.slice(big, 4990, 5, undefined, true);
  assert.equal(from, '[retci 4990–4994 od 5000; nastavak: od=4995]\n4990\tredak 4990\n4991\tredak 4991\n4992\tredak 4992\n4993\tredak 4993\n4994\tredak 4994');
  const text = 'x'.repeat(50) + '\nkraj';
  assert.equal(repo.slice(text, 2, null, 10, true), '[retci 2–2 od 2; kraj datoteke]\n2\tkraj');
  assert.equal(repo.slice(text, null, null, 10, true), '[retci 1–1 od 2; nastavak: od=2]\n1\t' + 'x'.repeat(10) + ' […redak skraćen]');
  for (const args of [[big], [big, null, null, 1000], [big, 4990, 5], [text, null, null, 10], [text, 2, null, 10], ['a\nb']]) {
    assert.equal(repo.slice(...args, undefined, false), repo.slice(...args));
    assert.equal(repo.slice(...args, undefined), repo.slice(...args));
  }
});

test('putovi koje agent smije dirati', () => {
  for (const bad of ['../x', '.env', '.github/workflows/a.yml', 'a/.git/config', 'k.pem', 'node_modules/x.js', '']) assert.equal(repo._safePath(bad), null, bad);
  assert.equal(repo._safePath('/api/admin/office.js'), 'api/admin/office.js');
  for (const ok of ['.vercelignore', '.gitignore']) assert.equal(repo._safePath(ok), ok, 'postavke gradnje u korijenu smiju se čitati i predložiti');
  for (const bad of ['.npmrc', '.env.local', 'a/.vercelignore']) assert.equal(repo._safePath(bad), null, bad);
});

test('zapis izvršne sesije: vrste naredbi, stvarni koraci i dokazi', () => {
  const { classify, normalize, describe, evidence } = exec._internal;
  assert.equal(classify('npm ci'), 'install'); assert.equal(classify('node --test scripts/office-test/unit.js'), 'test');
  assert.equal(classify('node --check api/admin/office.js'), 'check'); assert.equal(classify('git diff --stat'), 'git'); assert.equal(classify('ls -la'), 'cmd');
  const all = normalize([
    { id: 'a', type: 'agent.tool_use', name: 'read', input: { file_path: '/workspace/repo/package.json' } },
    { type: 'agent.tool_result', tool_use_id: 'a', content: [{ type: 'text', text: '{}' }] },
    { id: 'b', type: 'agent.tool_use', name: 'edit', input: { file_path: '/workspace/repo/lib/x.js' } },
    { id: 'c', type: 'agent.tool_use', name: 'bash', input: { command: 'npm test' } },
    { type: 'agent.tool_result', tool_use_id: 'c', content: 'Exit code: 1\n1 failing' },
    { type: 'agent.message', content: [{ type: 'text', text: 'Testovi prolaze.' }] },
    { type: 'session.status_idle', stop_reason: { type: 'end_turn' } }
  ], '/workspace/repo');
  assert.deepEqual(describe(all, all), ['Čita kod: package.json', 'Mijenja: lib/x.js', 'Pokreće testove: npm test', 'Testovi: GREŠKA: Exit code: 1 1 failing']);
  const ev = evidence(all);
  assert.equal(ev.reads, 1); assert.deepEqual(ev.edits, ['lib/x.js']); assert.equal(ev.checks, 1); assert.equal(ev.lastCheckFailed, true); assert.equal(ev.handoff, false);
  assert.equal(ev.summary, 'Testovi prolaze.');
});

test('poruka vlasnika: naredbe i oznake agenata', () => {
  const p = engine.parse('/execute @engineering popravi test !vazno');
  assert.equal(p.command, 'execute'); assert.deepEqual(p.mentions, ['engineering']); assert.equal(p.important, true); assert.equal(p.body, 'popravi test');
});

test('radna grana posla: izvedena iz zahtjeva, uvijek valjan naziv ured/…, ista za isti zahtjev', () => {
  const tb = engine._internal.turnBranch;
  assert.equal(tb('/execute @engineering Napravi novu stranicu za Čerin i đakovačke šljive!', '0b30c096-e219-21c9-ac4f-6dac9e7d00b9'), 'ured/napravi-novu-stranicu-cerin-0b30c0');
  assert.equal(tb('', 'ABCDEF12-0000'), 'ured/posao-abcdef');
  for (const [t, id] of [['a b c', 'ffffffff'], ['!vazno @all /debate', '12345678'], ['x'.repeat(300) + ' ' + 'y'.repeat(300), 'deadbeef'], ['Ünïcödé — naslov, s interpunkcijom…', '0a1b2c3d']]) {
    assert.ok(repo.workBranch(tb(t, id)), tb(t, id));
    assert.equal(tb(t, id), tb(t, id));
  }
});

test('vrsta posla za arhivu: izvedena iz vrsta zadataka', () => {
  const wt = engine._internal.workType;
  assert.equal(wt(['route', 'chat']), 'razgovor'); assert.equal(wt(['route', 'chat', 'synthesis']), 'tim'); assert.equal(wt(['plan', 'subtask', 'synthesis']), 'plan');
  assert.equal(wt(['plan', 'subtask', 'exec']), 'razvoj'); assert.equal(wt(['opinion', 'review', 'synthesis']), 'rasprava');
  assert.equal(wt(['daily'], 'Zakazano (Jutarnji pregled pošte i rokova): /jutro'), 'jutro'); assert.equal(wt(['daily'], '/daily'), 'izvjestaj');
});

test('kvaliteta: pouka je kratko pravilo bez poveznica i adresa; postavke su uključene dok ih vlasnik ne isključi', () => {
  const q = require(path.join(root, 'quality.js'));
  assert.equal(q.cleanLesson('Uvijek   navedi izvor.\nVidi https://x.example/a i piši na a@b.hr `kod`'), 'Uvijek navedi izvor. Vidi i piši na kod');
  assert.equal(q.cleanLesson('kratko'), null); assert.equal(q.cleanLesson(null), null);
  assert.equal(q.cleanLesson('a'.repeat(500)).length, 240);
  assert.deepEqual(q.parseJson('Evo: {"ocjena": 4} kraj'), { ocjena: 4 }); assert.equal(q.parseJson('nema'), null); assert.equal(q.parseJson('{pokvareno}'), null);
  assert.deepEqual(q.prefs({}), { judge: true, lessons: true, since: null });
  assert.deepEqual(q.prefs({ quality: { judge: false, lessons: false, since: 'x' } }), { judge: false, lessons: false, since: 'x' });
});
