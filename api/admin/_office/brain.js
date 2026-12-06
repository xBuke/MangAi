'use strict';
/**
 * Karta drugog mozga za prikaz u uredu (Karta → Mozak): svaki dokument baze znanja je čvor, a veza postoji kad jedan dokument
 * upućuje na drugi (Markdown poveznica ili put u `kosim navodnicima`, kakve koriste ugovori poslova).
 * - Računa se jednom po commitu baze znanja i sprema u settings 'ctx_map'; sadržaj dokumenata dolazi iz postojećeg keša (context.doc).
 * - Samo čitanje i samo za prijavljenog vlasnika. Sadržaj dokumenata je podatak.
 */
const db = require('./db');
const context = require('./context');

const BUDGET_MS = 18000; // funkcija ima 30 s; ostatak čeka sljedeći poziv (keš dokumenata ubrzava nastavak)
const GROUPS = { '00-master-context': 'Kontekst', '01-personal': 'Osobno', '02-mangai': 'MangAI', '03-projects': 'Projekti', '04-finances': 'Financije', '05-sales': 'Prodaja',
  '06-infrastructure': 'Infrastruktura', '07-decisions': 'Odluke', '08-research': 'Istraživanje', '09-roadmap': 'Plan', '10-ai-handover': 'Predaja AI-ju', ured: 'Ured' };

/** Put poveznice razriješen prema mapi dokumenta (bez izlaska iz repozitorija). */
function resolve(from, link) {
  const out = link.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of link.replace(/^\//, '').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!out.length) return null; out.pop(); } else out.push(part);
  }
  return out.join('/');
}

/** Putovi na koje dokument upućuje: [tekst](put.md) relativno, i `put/do/datoteke.md` od korijena repozitorija. */
function links(path, text, known) {
  const found = new Set();
  const add = (p) => { if (p && p !== path && known.has(p)) found.add(p); };
  for (const m of text.matchAll(/\]\(([^)\s#]+\.md)(?:#[^)]*)?\)/g)) if (!/^[a-z]+:/i.test(m[1])) add(resolve(path, decodeURIComponent(m[1])));
  for (const m of text.matchAll(/`([A-Za-z0-9_./-]+\.md)(?:#[^`]*)?`/g)) add(m[1].replace(/^\.?\//, ''));
  return Array.from(found);
}

function describe(path, text) {
  const title = (/^#\s+(.+)$/m.exec(text) || [])[1];
  const state = (/Stanje[^0-9\n]{0,24}(\d{1,2}\. \d{1,2}\. \d{4})/.exec(text) || [])[1];
  const top = path.includes('/') ? path.split('/')[0] : '';
  return { p: path, t: String(title || path.split('/').pop()).replace(/[*_`]/g, '').slice(0, 80), g: GROUPS[top] || (top ? top : 'Korijen'), k: Math.round(text.length / 100) / 10, d: state || '' };
}

/** Karta: { status, commit, nodes: [{p,t,g,k,d,n}], edges: [[i,j]], partial? }. */
async function map(force) {
  const ix = await context.index(Boolean(force));
  if (!ix.files || !ix.files.length) return { status: ix.status || 'unavailable', nodes: [], edges: [] };
  const saved = await db.q("select to_jsonb(value) from settings where key = 'ctx_map'");
  if (!force && saved && saved.commit === ix.commit && !saved.partial) return Object.assign({ status: 'ready' }, saved);
  const files = ix.files.filter((f) => f.path.toLowerCase().endsWith('.md')).sort((a, b) => a.path.localeCompare(b.path));
  const known = new Set(files.map((f) => f.path));
  const t0 = Date.now();
  const got = new Map();
  let next = 0;
  const worker = async () => {
    while (next < files.length && Date.now() - t0 < BUDGET_MS) {
      const f = files[next++];
      const d = await context.doc(f.path, ix);
      if (d.ok) got.set(f.path, String(d.content || ''));
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  const order = files.filter((f) => got.has(f.path)).map((f) => f.path);
  const at = new Map(order.map((p, i) => [p, i]));
  const nodes = order.map((p) => describe(p, got.get(p)));
  const seen = new Set();
  const edges = [];
  order.forEach((p, i) => links(p, got.get(p), known).forEach((q) => {
    const j = at.get(q);
    if (j === undefined) return;
    const key = i < j ? i + ':' + j : j + ':' + i;
    if (!seen.has(key)) { seen.add(key); edges.push([i, j]); }
  }));
  const deg = nodes.map(() => 0);
  edges.forEach(([a, b]) => { deg[a]++; deg[b]++; });
  nodes.forEach((n, i) => { n.n = deg[i]; });
  const value = { commit: ix.commit, repo: ix.cfg.repo, made: new Date().toISOString(), nodes, edges, total: files.length, partial: order.length < files.length };
  await db.q("with u as (insert into settings (key, value) values ('ctx_map', $1) on conflict (key) do update set value = excluded.value, updated_at = now() returning 1) select to_jsonb(count(*)) from u", value);
  return Object.assign({ status: 'ready' }, value);
}

/** Jedan dokument za čitanje u uredu (do ograničenja veličine iz postavki baze znanja). */
async function read(path) {
  if (typeof path !== 'string' || !/^[A-Za-z0-9_./ -]{1,200}\.md$/.test(path) || path.includes('..')) return { ok: false, error: 'bad_path' };
  const d = await context.doc(path);
  return d.ok ? { ok: true, path: d.path, content: d.content, commit: d.commit } : { ok: false, error: d.error };
}

module.exports = { map, read, links, resolve, describe };
