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
// mode 'icm': sloj 0 i 1 (icm_core) za sve, a uz zadatak samo ugovor posla i odjeljci koje on traži (Interpretable Context Methodology).
// mode 'legacy': stara jezgra (core) + svi dokumenti agenta + popis svih datoteka. Prebacuje se u office.settings, bez deploya.
const DEFAULTS = { repo: '', branch: 'main', core: [], max_doc_chars: 30000, index_ttl_s: 600, extensions: ['.md'],
  mode: 'legacy', icm_core: ['ured/CLAUDE.md', 'ured/CONTEXT.md'], icm_own_chars: 36000 };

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

// ---- ICM: odjeljci, ugovori poslova ----
// Isto pravilo traženja odjeljka ima provjera u bazi znanja (xBuke/marko, scripts/provjeri-ugovore.mjs).
const norm = (s) => String(s).toLowerCase().replace(/[*`_]/g, '').replace(/^\d+[.)]\s*/, '').replace(/\s+/g, ' ').trim();

/** Odjeljak: od naslova koji počinje traženim tekstom do sljedećeg naslova iste ili više razine; null ako ga nema. */
function section(text, wanted) {
  const lines = String(text || '').split('\n');
  const w = norm(wanted);
  if (!w) return null;
  let start = -1, level = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = /^(#{1,6})\s+(.*)$/.exec(lines[i]);
    if (m && norm(m[2]).startsWith(w)) { start = i; level = m[1].length; break; }
  }
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const m = /^(#{1,6})\s+/.exec(lines[i]);
    if (m && m[1].length <= level) { end = i; break; }
  }
  return lines.slice(start, end).join('\n').trim();
}

const headings = (text) => String(text || '').split('\n').filter((l) => /^#{1,6}\s/.test(l)).map((l) => l.replace(/^#+\s+/, '').trim()).slice(0, 25);

/** Redci tablice „## Ulazi” ugovora: [{ path, sections: [..] | null }]; redci bez puta do .md (alati, razgovor) se preskaču. */
function inputs(text) {
  const body = section(text, 'Ulazi');
  if (!body) return [];
  const out = [];
  for (const line of body.split('\n')) {
    if (!/^\|/.test(line) || /^\|\s*-/.test(line)) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    const paths = Array.from(String(cells[0] || '').matchAll(/`([^`]+\/[^`#]+\.md)(?:#([^`]+))?`/g));
    if (!paths.length) continue;
    const col = cells[1] || '';
    const fromCol = /^cijela/i.test(col) ? null : col.split(';').map((x) => x.trim()).filter(Boolean);
    for (const m of paths) out.push({ path: m[1], sections: m[2] ? [m[2]] : fromCol });
  }
  return out;
}

const POSAO = /^[a-z0-9-]{2,40}(\/[a-z0-9-]{2,40})?$/;
/** posao:tjedni-plan → ured/poslovi/tjedni-plan/CONTEXT.md; posao:prodaja-spiso/02-kvalifikacija → ured/prodaja-spiso/02-kvalifikacija/CONTEXT.md */
function contractPath(posao) {
  const id = String(posao || '').trim();
  if (!POSAO.test(id)) return null;
  return id.includes('/') ? 'ured/' + id + '/CONTEXT.md' : 'ured/poslovi/' + id + '/CONTEXT.md';
}

/** „put#Odjeljak” → { path, sections } */
function splitRef(ref) {
  const s = String(ref || ''); const k = s.indexOf('#');
  return k < 0 ? { path: s, sections: null } : { path: s.slice(0, k), sections: [s.slice(k + 1)] };
}

/** Jedan dokument iz baze znanja. Dopušteni su samo putovi s popisa (nema proizvoljnih adresa). Put smije imati „#Odjeljak”. */
async function doc(path, ix, from) {
  const i = ix || await index();
  const ref = splitRef(path);
  if (ref.sections) {
    const d = await doc(ref.path, i);
    if (!d.ok) return d;
    const full = d.content;
    const s = section(full, ref.sections[0]);
    if (!s) return { ok: false, error: 'U dokumentu ' + ref.path + ' nema odjeljka „' + ref.sections[0].slice(0, 80) + '”. Naslovi: ' + headings(full).join(' · ') };
    return Object.assign({}, d, { path: ref.path + '#' + ref.sections[0], content: s });
  }
  const f = i.files.find((x) => x.path === path);
  if (!f) {
    // bez popisa svih datoteka u kontekstu agent griješi u putu: ponudi najbliže iz iste mape
    const dir = String(path).split('/').slice(0, -1).join('/');
    const near = i.files.filter((x) => dir && x.path.startsWith(dir + '/')).map((x) => x.path).slice(0, 15);
    const top = near.length ? near : Array.from(new Set(i.files.map((x) => x.path.split('/')[0]))).slice(0, 25);
    return { ok: false, error: 'Dokument nije na popisu baze znanja: ' + String(path).slice(0, 200) + '. ' + (near.length ? 'U toj mapi: ' : 'Mape: ') + top.join(', ') };
  }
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
 * dokumenti specifični za zadatak i (samo u načinu legacy) popis svega ostalog što agent može zatražiti.
 * opts: { posao, kind }. U načinu icm: posao → ugovor + odjeljci iz njegove tablice Ulaza; route → samo jezgra;
 * bez posla → dokumenti agenta (context_paths, smiju imati „#Odjeljak”).
 */
async function forAgent(agentPaths, opts) {
  opts = opts || {};
  const i = await index();
  const mode = i.cfg.mode === 'icm' ? 'icm' : 'legacy';
  const out = { status: i.status, commit: i.commit, repo: i.cfg.repo, docs: [], shared: '', own: '', listing: '', ix: i, mode, posao: null, missing: [], history: true };
  if (!i.files.length) return out;
  const loaded = new Set();
  const load = async (refs, budget) => {
    const parts = []; let used = 0;
    for (const r of refs) {
      const key = r.path + (r.sections ? '#' + r.sections.join(';') : '');
      if (loaded.has(key) || loaded.has(r.path)) continue;
      const pieces = [];
      if (r.sections) {
        for (const sec of r.sections) {
          const d = await doc(r.path + '#' + sec, i);
          if (d.ok) pieces.push({ label: r.path + '#' + sec, text: d.content }); else out.missing.push(r.path + '#' + sec);
        }
      } else {
        const d = await doc(r.path, i);
        if (d.ok) pieces.push({ label: r.path, text: d.content }); else out.missing.push(r.path);
      }
      for (const p of pieces) {
        if (budget && used + p.text.length > budget) { out.missing.push(p.label + ' (izostavljeno: preko ograničenja konteksta)'); continue; }
        parts.push('### ' + p.label + '\n' + p.text); out.docs.push(p.label); used += p.text.length;
      }
      loaded.add(key);
    }
    return parts.join('\n\n');
  };
  const exists = (p) => i.files.some((f) => f.path === p);

  if (mode === 'legacy') {
    const core = (i.cfg.core || []).filter(exists);
    out.shared = await load(core.map((p) => ({ path: p, sections: null })));
    core.forEach((p) => loaded.add(p));
    out.own = await load((agentPaths || []).map(splitRef).filter((r) => !core.includes(r.path)));
    out.listing = i.files.map((f) => '- ' + f.path + ' (' + Math.max(1, Math.round(f.size / 1024)) + ' kB)').join('\n');
    return out;
  }

  const core = (i.cfg.icm_core || DEFAULTS.icm_core).filter(exists);
  out.shared = await load(core.map((p) => ({ path: p, sections: null })));
  core.forEach((p) => loaded.add(p));
  if (opts.kind === 'route') return out; // usmjeravanje: dovoljni su sloj 0 i 1
  const budget = Number(i.cfg.icm_own_chars) || DEFAULTS.icm_own_chars;
  const cp = opts.posao ? contractPath(opts.posao) : null;
  if (cp && exists(cp)) {
    out.posao = opts.posao;
    const c = await doc(cp, i);
    if (c.ok) {
      loaded.add(cp);
      out.docs.push(cp);
      const rest = await load(inputs(c.content).filter((r) => !core.includes(r.path)), budget);
      out.own = '### Ugovor posla `posao:' + opts.posao + '` (' + cp + ')\n' + c.content + (rest ? '\n\n# Ulazi koje ugovor traži (učitao ured)\n' + rest : '');
      // povijest razgovora u uredu je sloj 4 kao i ostalo: ide samo ako je ugovor traži u tablici Ulaza
      out.history = /razgovor u uredu/i.test(section(c.content, 'Ulazi') || '');
      return out;
    }
  }
  if (opts.posao) out.missing.push('ugovor posla ' + opts.posao + (cp ? ' (' + cp + ')' : ' (neispravna oznaka)'));
  out.own = await load((agentPaths || []).map(splitRef).filter((r) => !core.includes(r.path)), budget);
  return out;
}

/** Dan zadnjeg commita koji je mijenjao datoteku (po zagrebačkom vremenu), za kartu mozga; '' ako ga GitHub ne zna. Samo čitanje. */
async function lastChange(path, i) {
  const r = await gh('/repos/' + i.cfg.repo + '/commits?path=' + encodeURIComponent(path) + '&sha=' + encodeURIComponent(i.commit) + '&per_page=1');
  const list = await r.json();
  const c = Array.isArray(list) && list[0] && list[0].commit;
  const d = c && ((c.committer && c.committer.date) || (c.author && c.author.date));
  const t = d ? new Date(d) : null;
  return t && !Number.isNaN(t.getTime()) ? t.toLocaleDateString('sv-SE', { timeZone: 'Europe/Zagreb' }) : '';
}

module.exports = { configured, index, doc, forAgent, section, inputs, contractPath, lastChange, WHY, _reset: () => { memo = null; } };
