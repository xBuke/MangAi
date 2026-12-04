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

test('putovi koje agent smije dirati', () => {
  for (const bad of ['../x', '.env', '.github/workflows/a.yml', 'a/.git/config', 'k.pem', 'node_modules/x.js', '']) assert.equal(repo._safePath(bad), null, bad);
  assert.equal(repo._safePath('/api/admin/office.js'), 'api/admin/office.js');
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
