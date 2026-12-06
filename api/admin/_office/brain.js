'use strict';
/**
 * Karta drugog mozga za prikaz u uredu (Karta → Mozak): svaki dokument baze znanja je čvor, a veza postoji kad jedan dokument
 * upućuje na drugi (Markdown poveznica ili put u `kosim navodnicima`, kakve koriste ugovori poslova).
 * - Uz to: smjer svake veze (links), ugovori poslova s tablicom Ulaza (jobs: tko, kada, što čita i zašto, kojim alatima radi),
 *   jezgra koju dobije svaki posao (core) i dan zadnje izmjene svakog dokumenta iz gita (m).
 * - Računa se jednom po commitu baze znanja i sprema u settings 'ctx_map'; sadržaj dokumenata dolazi iz postojećeg keša (context.doc).
 *   Datum izmjene se pamti po sha vrijednosti datoteke, pa se GitHub pita samo za promijenjene datoteke.
 * - Samo čitanje i samo za prijavljenog vlasnika. Sadržaj dokumenata je podatak.
 */
const db = require('./db');
const context = require('./context');

const BUDGET_MS = 18000; // funkcija ima 30 s; ostatak čeka sljedeći poziv (keš dokumenata ubrzava nastavak)
const DATES_MS = 3000; // toliko dulje smiju trajati upiti za datume izmjene
const VERSION = 2; // oblik spremljene karte; stariji zapis se računa ponovno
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

/**
 * Ugovor posla: ured/poslovi/<posao>/CONTEXT.md ili ured/<tok>/<faza>/CONTEXT.md (isto pravilo kao context.contractPath).
 * Vraća { id, who, when, ins: [{ p, s, w }], tools, talk } ili null ako dokument nije ugovor. Redci tablice „Ulazi” čitaju se
 * kao u context.inputs; redak bez puta do .md je alat (alat `ime`), razgovor u uredu ili drugi izvor.
 */
function contract(path, text) {
  const m = /^ured\/([a-z0-9-]{2,40})\/([a-z0-9-]{2,40})\/CONTEXT\.md$/.exec(path);
  if (!m) return null;
  const id = m[1] === 'poslovi' ? m[2] : m[1] + '/' + m[2];
  if (context.contractPath(id) !== path) return null;
  const head = String(text).split(/\n##\s/)[0];
  const who = ((/Tko:\s*([a-z][a-z0-9_-]*)/i.exec(head) || [])[1] || '').toLowerCase();
  const when = ((/Kada:\s*(.+?)\.(?:\s|$)/.exec(head) || [])[1] || '').replace(/`/g, '').trim().slice(0, 200);
  const ins = [], tools = [];
  let talk = false;
  for (const line of (context.section(text, 'Ulazi') || '').split('\n')) {
    if (!/^\|/.test(line) || /^\|\s*-/.test(line)) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (/^izvor$/i.test(cells[0] || '')) continue;
    const paths = Array.from(String(cells[0] || '').matchAll(/`([^`]+\/[^`#]+\.md)(?:#([^`]+))?`/g));
    if (!paths.length) {
      const tool = /alat\s+`([^`]+)`/.exec(cells[0] || '');
      if (tool) tools.push(tool[1]); else if (/razgovor/i.test(cells[0] || '')) talk = true; else if (cells[0]) tools.push(cells[0].replace(/`/g, '').slice(0, 80));
      continue;
    }
    const col = cells[1] || '';
    const fromCol = /^cijela/i.test(col) ? null : col.split(';').map((x) => x.trim()).filter(Boolean);
    for (const x of paths) ins.push({ p: x[1], s: x[2] ? [x[2]] : (fromCol && fromCol.length ? fromCol : null), w: (cells[2] || '').replace(/`/g, '').slice(0, 200) });
  }
  return { id, who, when, ins, tools, talk };
}

/** Karta bez internog pamćenja datuma (to ostaje samo u bazi). */
function publicMap(value) {
  const out = Object.assign({ status: 'ready' }, value);
  delete out.dates;
  return out;
}

/** Karta: { status, commit, nodes: [{p,t,g,k,d,n,m}], edges: [[i,j]], links: [[od,do]], jobs, core, mode, partial? }. */
async function map(force) {
  const ix = await context.index(Boolean(force));
  if (!ix.files || !ix.files.length) return { status: ix.status || 'unavailable', nodes: [], edges: [] };
  const saved = await db.q("select to_jsonb(value) from settings where key = 'ctx_map'");
  if (!force && saved && saved.v === VERSION && saved.commit === ix.commit && !saved.partial) return publicMap(saved);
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
  const dir = []; // usmjereno: [dokument koji upućuje, dokument na koji upućuje]
  order.forEach((p, i) => links(p, got.get(p), known).forEach((q) => {
    const j = at.get(q);
    if (j === undefined) return;
    dir.push([i, j]);
    const key = i < j ? i + ':' + j : j + ':' + i;
    if (!seen.has(key)) { seen.add(key); edges.push([i, j]); }
  }));
  // ugovori poslova: što koji posao čita (dokument, odjeljci, razlog, koliko znakova učita) i čime radi
  const jobs = [];
  order.forEach((p, i) => {
    const c = contract(p, got.get(p));
    if (!c) return;
    c.i = i;
    c.ins = c.ins.map((r) => {
      const j = at.get(r.p);
      if (j === undefined) return { i: -1, p: r.p, s: r.s, w: r.w, c: 0 };
      const full = got.get(r.p);
      const missing = [];
      let chars = 0;
      if (!r.s) chars = full.length;
      else for (const name of r.s) { const body = context.section(full, name); if (body === null) missing.push(name); else chars += body.length; }
      return Object.assign({ i: j, s: r.s, w: r.w, c: chars }, missing.length ? { x: missing } : {});
    });
    jobs.push(c);
  });
  // dan zadnje izmjene: poznato po sha vrijednosti datoteke ostaje, GitHub se pita samo za ostale (u okviru preostalog vremena)
  const shaOf = new Map(files.map((f) => [f.path, f.sha]));
  const old = (saved && saved.repo === ix.cfg.repo && saved.dates) || {};
  const dates = {};
  const need = [];
  order.forEach((p) => { const h = old[p]; if (h && h[0] === shaOf.get(p)) dates[p] = h; else need.push(p); });
  let dn = 0;
  let dateErr = false;
  const dateWorker = async () => {
    while (dn < need.length && !dateErr && Date.now() - t0 < BUDGET_MS + DATES_MS) {
      const p = need[dn++];
      try { dates[p] = [shaOf.get(p), await context.lastChange(p, ix)]; } catch (e) { dateErr = true; }
    }
  };
  await Promise.all(Array.from({ length: 8 }, dateWorker));
  nodes.forEach((n) => { n.m = (dates[n.p] && dates[n.p][1]) || ''; });
  const datesLeft = !dateErr && need.some((p) => !dates[p]);
  const deg = nodes.map(() => 0);
  edges.forEach(([a, b]) => { deg[a]++; deg[b]++; });
  nodes.forEach((n, i) => { n.n = deg[i]; });
  const core = (ix.cfg.icm_core || []).map((p) => at.get(p)).filter((i) => i !== undefined);
  const value = { v: VERSION, commit: ix.commit, repo: ix.cfg.repo, made: new Date().toISOString(), nodes, edges, links: dir, jobs, core, mode: ix.cfg.mode === 'icm' ? 'icm' : 'legacy',
    total: files.length, partial: order.length < files.length || datesLeft, dates };
  await db.q("with u as (insert into settings (key, value) values ('ctx_map', $1) on conflict (key) do update set value = excluded.value, updated_at = now() returning 1) select to_jsonb(count(*)) from u", value);
  return publicMap(value);
}

/** Jedan dokument za čitanje u uredu (do ograničenja veličine iz postavki baze znanja). */
async function read(path) {
  if (typeof path !== 'string' || !/^[A-Za-z0-9_./ -]{1,200}\.md$/.test(path) || path.includes('..')) return { ok: false, error: 'bad_path' };
  const d = await context.doc(path);
  return d.ok ? { ok: true, path: d.path, content: d.content, commit: d.commit } : { ok: false, error: d.error };
}

module.exports = { map, read, links, resolve, describe, contract };
