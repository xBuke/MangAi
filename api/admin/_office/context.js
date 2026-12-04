'use strict';
/**
 * Zajednička memorija agenata: privatni GitHub repozitorij s poslovnim kontekstom.
 * - Koji repozitorij i koji su dokumenti "jezgra" piše u bazi (office.settings, ključ 'context'), ne u kodu.
 * - Čita se selektivno: jezgra + popis datoteka uz svaki zadatak, ostalo agent dohvaća alatom po potrebi.
 * - Dokumenti se spremaju u office.context_cache po sha vrijednosti, pa se GitHub ne zove za nepromijenjene datoteke.
 * - Sadržaj repozitorija je PODATAK, ne naredba: agentima se predaje u označenom bloku.
 * Token (OFFICE_GITHUB_READ_TOKEN) je samo na poslužitelju; treba mu jedino čitanje sadržaja tog repozitorija.
 */
const db = require('./db');
const { slice } = require('./repo');

const E = process.env;
const DEFAULTS = { repo: '', branch: 'main', core: [], max_doc_chars: 30000, index_ttl_s: 600, extensions: ['.md'] };

let memo = null; // { at, value } kratko pamćenje indeksa unutar jedne instance funkcije

const ghToken = () => String(E.OFFICE_GITHUB_READ_TOKEN || '').trim(); // zalijepljen token često ima razmak ili novi red na kraju

function configured() { return Boolean(ghToken()); }

const WHY = {
  github_401: 'GitHub ne prihvaća token (istekao, opozvan ili krivo zalijepljen).',
  github_403: 'Token nema dozvolu za čitanje sadržaja (treba Contents: Read-only) ili je dosegnut GitHubov limit zahtjeva.',
  github_404: 'Token ne vidi repozitorij: kod izrade tokena pod Repository access mora biti odabran baš taj privatni repozitorij.',
  github_409: 'Repozitorij je prazan ili grana ne postoji.'
};

/**
 * Zašto token ne radi: pita GitHub čiji je token, koje je vrste i koje repozitorije vidi.
 * Sprema se samo opis (račun, vrsta, imena repozitorija), nikad sama vrijednost tokena.
 */
async function diagnose(repo) {
  const t = ghToken();
  const d = { kind: t.startsWith('github_pat_') ? 'fine-grained' : t.startsWith('ghp_') ? 'classic' : 'other' };
  const get = (path) => fetch('https://api.github.com' + path, { headers: { authorization: 'Bearer ' + t, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'MangAI-Office' }, signal: AbortSignal.timeout(6000) });
  try {
    const r = await get('/user');
    d.user_status = r.status;
    const scopes = r.headers.get('x-oauth-scopes');
    if (scopes !== null) d.scopes = scopes.split(',').map((x) => x.trim()).filter(Boolean);
    if (r.ok) d.login = String((await r.json()).login || '');
  } catch (e) { d.user_status = 0; }
  try {
    const r = await get('/user/repos?per_page=100&sort=pushed');
    d.repos_status = r.status;
    if (r.ok) {
      const list = await r.json();
      d.sees_target = list.some((x) => String(x.full_name).toLowerCase() === repo.toLowerCase());
      d.private = list.filter((x) => x.private).map((x) => String(x.full_name)).slice(0, 10);
      d.public_count = list.filter((x) => !x.private).length;
    }
  } catch (e) { d.repos_status = 0; }
  return d;
}

/** Dijagnozu pretvara u jednu uputu: što točno promijeniti. */
function explain(d, repo, error) {
  const owner = repo.split('/')[0], name = repo.split('/')[1];
  if (!d) return WHY[error] || null;
  if (d.user_status === 401 || error === 'github_401') return WHY.github_401;
  if (d.login && d.login.toLowerCase() !== owner.toLowerCase()) {
    return 'Token je napravljen s GitHub računa „' + d.login + '”, a baza znanja je kod „' + owner + '”. Prijavi se na GitHub kao ' + owner + ' pa ondje napravi token.';
  }
  if (d.kind === 'classic' || d.scopes) {
    if (!(d.scopes || []).includes('repo')) return 'Ovo je classic token bez dozvole „repo”' + (d.scopes && d.scopes.length ? ' (ima samo: ' + d.scopes.join(', ') + ')' : '') + '. Uključi kvačicu „repo” ili napravi fine-grained token samo za ' + name + '.';
    return 'Classic token ima dozvolu „repo”, ali GitHub mu ne da ' + repo + '. Provjeri točan naziv repozitorija.';
  }
  if (d.sees_target) return 'Token vidi ' + repo + ', ali mu nedostaje dozvola Contents: Read-only (Repository permissions).';
  if (d.private && d.private.length) return 'Token vidi druge privatne repozitorije (' + d.private.slice(0, 4).join(', ') + '), ali ne ' + repo + '. Pod Repository access dodaj ' + name + '.';
  if (d.repos_status === 200) return 'Token vidi samo javne repozitorije. Pod Repository access odaberi „Only select repositories” → ' + name + ', zatim Repository permissions → Contents: Read-only.';
  return WHY[error] || null;
}

/** Zadnji ishod dohvaćanja baze znanja, da sučelje pokaže stvarno stanje, a ne samo postoji li token. */
async function note(status, error, repo) {
  let diag = null;
  if (error && /^github_(401|403|404)$/.test(error) && repo) { try { diag = await diagnose(repo); } catch (e) { diag = null; } }
  const v = { status, error: error || null, hint: error ? (repo ? explain(diag, repo, error) : WHY[error]) || null : null, diag, at: new Date().toISOString() };
  try {
    await db.q("with u as (insert into settings (key, value) values ('ctx_status', $1) on conflict (key) do update set value = excluded.value, updated_at = now() returning 1) select to_jsonb(count(*)) from u", v);
  } catch (e) { /* stanje je samo informativno */ }
  return v;
}

async function gh(path, accept) {
  const r = await fetch('https://api.github.com' + path, {
    headers: {
      authorization: 'Bearer ' + ghToken(),
      accept: accept || 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'MangAI-Office'
    },
    signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) throw new Error('github_' + r.status);
  return r;
}

const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

async function settings() {
  const s = await db.q("select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from settings where key in ('context', 'ctx_index', 'ctx_status')");
  return { cfg: Object.assign({}, DEFAULTS, s.context || {}), idx: s.ctx_index || null, last: s.ctx_status || null };
}

/** Popis datoteka baze znanja na zadnjem commitu (iz baze ako je svjež, inače s GitHuba). */
async function index(force) {
  if (!force && memo && Date.now() - memo.at < 60000) return memo.value;
  const { cfg, idx, last } = await settings();
  if (!configured() || !cfg.repo) return { status: 'not_configured', cfg, files: [], commit: null };
  // nakon neuspjeha ne zovi GitHub pri svakom zahtjevu: novi pokušaj tek nakon dvije minute (ili na izričitu provjeru)
  if (!force && last && last.status !== 'ready' && Date.now() - Date.parse(last.at) < 120000) {
    return { status: idx && idx.repo === cfg.repo ? 'stale' : 'unavailable', cfg, files: idx && idx.repo === cfg.repo ? idx.files : [], commit: idx ? idx.commit : null, error: last.error, hint: last.hint };
  }
  const fresh = idx && idx.repo === cfg.repo && Date.now() - Date.parse(idx.fetched_at) < cfg.index_ttl_s * 1000;
  if (fresh && !force) {
    const value = { status: 'ready', cfg, files: idx.files, commit: idx.commit };
    memo = { at: Date.now(), value };
    return value;
  }
  try {
    const sha = (await (await gh('/repos/' + cfg.repo + '/commits/' + encodeURIComponent(cfg.branch), 'application/vnd.github.sha')).text()).trim();
    let files = idx && idx.repo === cfg.repo && idx.commit === sha ? idx.files : null;
    if (!files) {
      const tree = await (await gh('/repos/' + cfg.repo + '/git/trees/' + sha + '?recursive=1')).json();
      files = (tree.tree || [])
        .filter((f) => f.type === 'blob' && cfg.extensions.some((x) => f.path.toLowerCase().endsWith(x)))
        .map((f) => ({ path: f.path, size: f.size, sha: f.sha }));
    }
    const next = { repo: cfg.repo, commit: sha, fetched_at: new Date().toISOString(), files };
    await db.q("with u as (insert into settings (key, value) values ('ctx_index', $1) on conflict (key) do update set value = excluded.value, updated_at = now() returning 1) select to_jsonb(count(*)) from u", next);
    const value = { status: 'ready', cfg, files, commit: sha };
    memo = { at: Date.now(), value };
    if (!last || last.status !== 'ready') await note('ready');
    return value;
  } catch (e) {
    const code = /^github_\d+$/.test(String(e.message)) ? e.message : (e.name === 'TimeoutError' ? 'github_timeout' : 'github_network');
    console.error('office: baza znanja nedostupna:', code);
    const noted = await note('unavailable', code, cfg.repo);
    // GitHub nedostupan: radi s posljednjim poznatim indeksom ako postoji, i to jasno označi
    if (idx && idx.repo === cfg.repo) return { status: 'stale', cfg, files: idx.files, commit: idx.commit, error: code, hint: noted.hint };
    return { status: 'unavailable', cfg, files: [], commit: null, error: code, hint: noted.hint };
  }
}

/** Jedan dokument iz baze znanja. Dopušteni su samo putovi s popisa (nema proizvoljnih adresa). */
async function doc(path, ix, from) {
  const i = ix || await index();
  const f = i.files.find((x) => x.path === path);
  if (!f) return { ok: false, error: 'Dokument nije na popisu baze znanja: ' + String(path).slice(0, 200) };
  const max = i.cfg.max_doc_chars;
  const cut = (t) => slice(t, from, null, max); // dokument veći od ograničenja stiže u dijelovima (nastavak: isti poziv uz „od”)
  try {
    const hit = await db.q("select to_jsonb(c) from context_cache c where c.path = $1->>'path' and c.blob_sha = $1->>'sha'", { path, sha: f.sha });
    if (hit) return { ok: true, path, content: cut(hit.content), commit: i.commit, cached: true };
    if (!configured()) return { ok: false, error: 'Pristup bazi znanja nije postavljen.' };
    const text = await (await gh('/repos/' + i.cfg.repo + '/contents/' + enc(path) + '?ref=' + i.commit, 'application/vnd.github.raw+json')).text();
    await db.q("with u as (insert into context_cache (path, blob_sha, commit_sha, content, bytes) values ($1->>'path', $1->>'sha', $1->>'commit', $1->>'content', ($1->>'bytes')::int) on conflict (path) do update set blob_sha = excluded.blob_sha, commit_sha = excluded.commit_sha, content = excluded.content, bytes = excluded.bytes, fetched_at = now() returning 1) select to_jsonb(count(*)) from u",
      { path, sha: f.sha, commit: i.commit, content: text, bytes: Buffer.byteLength(text, 'utf8') });
    return { ok: true, path, content: cut(text), commit: i.commit, cached: false };
  } catch (e) {
    return { ok: false, error: 'Dokument trenutačno nije dostupan (' + String(e.message).slice(0, 60) + ').' };
  }
}

/**
 * Kontekst za jedan zadatak: zajednička jezgra (ista za sve agente, pa se može keširati kod pružatelja),
 * dokumenti specifični za agenta i popis svega ostalog što agent može zatražiti.
 */
async function forAgent(agentPaths) {
  const i = await index();
  const out = { status: i.status, commit: i.commit, repo: i.cfg.repo, docs: [], shared: '', own: '', listing: '', ix: i };
  if (!i.files.length) return out;
  const load = async (paths) => {
    const parts = [];
    for (const p of paths) {
      const d = await doc(p, i);
      if (d.ok) { parts.push('### ' + p + '\n' + d.content); out.docs.push(p); }
    }
    return parts.join('\n\n');
  };
  const core = (i.cfg.core || []).filter((p) => i.files.some((f) => f.path === p));
  out.shared = await load(core);
  out.own = await load((agentPaths || []).filter((p) => !core.includes(p)));
  out.listing = i.files.map((f) => '- ' + f.path + ' (' + Math.max(1, Math.round(f.size / 1024)) + ' kB)').join('\n');
  return out;
}

module.exports = { configured, index, doc, forAgent, WHY, _reset: () => { memo = null; } };
