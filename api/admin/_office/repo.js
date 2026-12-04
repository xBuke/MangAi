'use strict';
/**
 * GitHub za agente: čitanje koda i prijedlog izmjene kao pull request u zasebnoj grani.
 * - Agent NIKAD ne piše u glavnu granu i ne spaja PR; to radi vlasnik na GitHubu.
 * - PR se bez odobrenja otvara samo u repozitoriju baze znanja i samo za .md datoteke (ništa se ne objavljuje ni ne gradi).
 *   Svaka druga izmjena (kod, javni repozitorij) prvo postaje zahtjev za odobrenje, jer PR pokreće gradnju pregleda
 *   i, u javnom repozitoriju, vidljiv je svima.
 * - Dopušteni su samo repozitoriji s popisa u postavkama. Mape .github i datoteke s tajnama se ne diraju.
 */
const E = process.env;
const token = () => String(E.OFFICE_GITHUB_WRITE_TOKEN || '').trim();
const readToken = () => token() || String(E.OFFICE_GITHUB_READ_TOKEN || '').trim();
const canWrite = () => Boolean(token());
const canRead = () => Boolean(readToken());

class RepoError extends Error { constructor(code, message) { super(message || code); this.code = code; } }
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

async function gh(path, opts, write) {
  const t = write ? token() : readToken();
  if (!t) throw new RepoError('not_configured', 'Pristup GitHubu nije postavljen.');
  let r;
  try {
    r = await fetch('https://api.github.com' + path, Object.assign({ signal: AbortSignal.timeout(12000) }, opts || {}, {
      headers: Object.assign({ authorization: 'Bearer ' + t, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'MangAI-Office' }, (opts && opts.headers) || {}) }));
  } catch (e) { throw new RepoError('network', 'GitHub nije dostupan.'); }
  if (r.status === 404) throw new RepoError('not_found', 'GitHub: nije pronađeno ili token nema pristup (' + path.split('?')[0].slice(0, 80) + ').');
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new RepoError('github_' + r.status, 'GitHub ' + r.status + ': ' + String(d.message || '').slice(0, 140)); }
  return r;
}

const OPEN_DOTFILES = ['.vercelignore', '.gitignore', '.nvmrc', '.node-version', '.editorconfig'];

/** Put unutar repozitorija koji agent smije dirati. */
function safePath(p) {
  const s = String(p || '').trim().replace(/^\/+/, '');
  if (!s || s.length > 200 || s.includes('..') || s.includes('\\') || /[\u0000-\u001f]/.test(s)) return null;
  // bez skrivenih datoteka i mapa (.github, .env…); iznimka su bezopasne postavke gradnje u korijenu: bez .vercelignore agent ne može ni vidjeti zašto preview pada
  if (/(^|\/)\./.test(s) && !OPEN_DOTFILES.includes(s)) return null;
  if (/(^|\/)(node_modules|vendor)\//.test(s) || /\.(pem|key|p12|pfx)$/i.test(s)) return null;
  return s;
}

const allowed = (repos, repo) => REPO.test(String(repo || '')) && (repos || []).some((r) => r.toLowerCase() === String(repo).toLowerCase());

async function info(repo) {
  const d = await (await gh('/repos/' + repo)).json();
  return { branch: d.default_branch, isPrivate: Boolean(d.private) };
}

/** Naziv grane (ili commit) koji agent smije zatražiti; prazno znači glavnu granu. */
function refOf(ref) {
  const r = String(ref || '').trim();
  if (!r) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._\/-]{0,120}$/.test(r) || r.includes('..')) throw new RepoError('bad_ref', 'Neispravan naziv grane.');
  return r;
}

/**
 * Radna grana ureda: zajednička grana za posao u više koraka, da se izmjene nadovezuju i ostane jedan pull request.
 * Uvijek pod „ured/” (mala slova, brojke, crtice); glavna i tuđe grane se tako ne mogu ni navesti.
 */
function workBranch(name) {
  const s = String(name || '').trim().toLowerCase();
  return /^ured\/[a-z0-9][a-z0-9-]{1,60}$/.test(s) ? s : null;
}

async function branchExists(repo, branch, write) {
  try { return (await (await gh('/repos/' + repo + '/git/ref/heads/' + enc(branch), null, write)).json()).object.sha || true; }
  catch (e) { if (e.code === 'not_found') return false; throw e; }
}

async function files(repo, folder, ref) {
  const i = await info(repo);
  if (refOf(ref)) i.branch = refOf(ref);
  const tree = await (await gh('/repos/' + repo + '/git/trees/' + encodeURIComponent(i.branch) + '?recursive=1')).json();
  const prefix = String(folder || '').replace(/^\/+|\/+$/g, '');
  const rows = (tree.tree || []).filter((f) => f.type === 'blob' && safePath(f.path) && (!prefix || f.path === prefix || f.path.startsWith(prefix + '/')));
  return { branch: i.branch, total: rows.length, rows: rows.slice(0, 300).map((f) => f.path + ' (' + Math.max(1, Math.round((f.size || 0) / 1024)) + ' kB)') };
}

/**
 * Dio teksta po retcima, da se velika datoteka može pročitati cijela u više poziva.
 * from: prvi redak (1 = početak), count: najviše redaka. Bez from vraća cijeli tekst ako stane, inače prvi dio s uputom za nastavak.
 * numbers: svaki redak počinje svojim stvarnim brojem u datoteci i tabulatorom.
 */
function slice(text, from, count, maxChars, numbers) {
  const max = maxChars || 40000;
  if (!from && !count && text.length <= max) return numbers ? text.split('\n').map((l, k) => (k + 1) + '\t' + l).join('\n') : text;
  const lines = text.split('\n');
  const start = Math.min(Math.max(1, Math.round(Number(from)) || 1), Math.max(1, lines.length));
  const want = Math.min(2000, Math.max(1, Math.round(Number(count)) || 2000));
  const out = []; let size = 0; let i = start - 1;
  for (; i < lines.length && out.length < want; i++) {
    // redak dulji od cijelog dopuštenog dijela (npr. minificirana datoteka) se reže, da čitanje uvijek napreduje
    const line = lines[i].length > max ? lines[i].slice(0, max) + ' […redak skraćen]' : lines[i];
    if (out.length && size + line.length + 1 > max) break;
    out.push(line); size += line.length + 1;
  }
  const end = start - 1 + out.length;
  return '[retci ' + start + '–' + end + ' od ' + lines.length + (end < lines.length ? '; nastavak: od=' + (end + 1) : '; kraj datoteke') + ']\n' + (numbers ? out.map((l, k) => (start + k) + '\t' + l) : out).join('\n');
}

async function read(repo, path, from, count, ref, numbers) {
  const p = safePath(path);
  if (!p) throw new RepoError('bad_path', 'Taj put nije dopušten.');
  const r = refOf(ref);
  const text = await (await gh('/repos/' + repo + '/contents/' + enc(p) + (r ? '?ref=' + encodeURIComponent(r) : ''), { headers: { accept: 'application/vnd.github.raw+json' } })).text();
  return slice(text, from, count, undefined, numbers);
}

/** Provjera prijedloga prije ičega drugog. Vraća { ok, change } ili { ok: false, error }. */
function check(repos, input) {
  const repo = String(input.repo || '');
  if (!allowed(repos, repo)) return { ok: false, error: 'Repozitorij nije na popisu dopuštenih.' };
  const list = Array.isArray(input.datoteke) ? input.datoteke : [];
  if (!list.length || list.length > 6) return { ok: false, error: 'Prijedlog mora imati jednu do šest datoteka.' };
  const out = [];
  for (const f of list) {
    const p = safePath(f && f.put), c = f && typeof f.sadrzaj === 'string' ? f.sadrzaj : null;
    if (!p || c === null) return { ok: false, error: 'Nedopušten put ili prazan sadržaj: ' + String(f && f.put).slice(0, 80) };
    if (Buffer.byteLength(c, 'utf8') > 80000) return { ok: false, error: 'Datoteka je prevelika (najviše 80 kB): ' + p };
    if (out.some((x) => x.path === p)) return { ok: false, error: 'Ista datoteka navedena dvaput: ' + p };
    out.push({ path: p, content: c });
  }
  const title = String(input.naslov || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!title) return { ok: false, error: 'Prijedlog mora imati naslov.' };
  const work = input.radna_grana ? workBranch(input.radna_grana) : null;
  if (input.radna_grana && !work) return { ok: false, error: 'Radna grana mora počinjati s „ured/” (mala slova, brojke i crtice), npr. ured/naziv-projekta.' };
  return { ok: true, change: Object.assign({ repo, title, body: String(input.opis || '').trim().slice(0, 4000), files: out }, work ? { work } : {}) };
}

/** Smije li PR nastati odmah: samo baza znanja i samo Markdown. Sve ostalo traži odobrenje. */
const direct = (change, contextRepo) => Boolean(contextRepo) && change.repo.toLowerCase() === String(contextRepo).toLowerCase() && change.files.every((f) => /\.md$/i.test(f.path));

/**
 * Stvara granu, upisuje datoteke i otvara PR. Ne spaja ništa.
 * Uz change.work izmjene idu na zajedničku radnu granu ured/…: prvi put nastaju grana i PR, kasnije se na isti PR samo nadovezuju novi commitovi.
 */
async function open(change, who) {
  if (!canWrite()) throw new RepoError('not_configured', 'Token za pisanje na GitHub nije postavljen (OFFICE_GITHUB_WRITE_TOKEN).');
  const i = await info(change.repo);
  const post = (path, body, method) => gh(path, { method: method || 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, true);
  const sha40 = change.base && /^[0-9a-f]{40}$/.test(change.base) ? change.base : null; // izmjene iz izvršne sesije: commit na kojem su nastale
  let target = change.baseBranch || i.branch;
  let work = change.work ? workBranch(change.work) : null;
  if (change.work && !work) throw new RepoError('bad_ref', 'Radna grana mora počinjati s „ured/”.');
  let branch; let reuse = false;
  if (work) {
    const tip = await branchExists(change.repo, work, true);
    if (!tip) {
      const from = sha40 || (await (await gh('/repos/' + change.repo + '/git/ref/heads/' + enc(target), null, true)).json()).object.sha;
      await post('/repos/' + change.repo + '/git/refs', { ref: 'refs/heads/' + work, sha: from });
      branch = work;
    } else if (sha40 && tip !== true && tip !== sha40) {
      // radna grana se promijenila otkako je sesija krenula: ništa se ne prepisuje, izmjene idu u zasebnu granu s PR-om prema radnoj grani
      target = work; work = null;
    } else { branch = work; reuse = true; }
  }
  if (!branch) {
    // grana uvijek nastaje kao NOVA grana ured/…: glavna grana se nikad ne dira, ništa se ne spaja i ne briše
    const base = sha40 ? { object: { sha: sha40 } } : await (await gh('/repos/' + change.repo + '/git/ref/heads/' + enc(target), null, true)).json();
    const slug = change.title.toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'izmjena';
    branch = 'ured/' + String(who.agent || 'agent').replace(/[^a-z]/g, '') + '-' + Number(who.task || 0) + '-' + slug + '-' + Date.now().toString(36).slice(-4);
    await post('/repos/' + change.repo + '/git/refs', { ref: 'refs/heads/' + branch, sha: base.object.sha });
  }
  // Sve izmjene idu u JEDAN commit (Git Data API). Prije je svaka datoteka bila zaseban commit, a svaki commit pokreće jedan
  // Vercel deployment: izvršenje od 30 datoteka potrošilo je trećinu dnevnog limita deploymenta i preview je stao na 24 sata.
  const at = '/repos/' + change.repo;
  const tip = (await (await gh(at + '/git/ref/heads/' + enc(branch), null, true)).json()).object.sha;
  const baseTree = (await (await gh(at + '/git/commits/' + tip, null, true)).json()).tree.sha;
  let existing = null; // putanja → način (mode): izvršna datoteka ostaje izvršna, a nepostojeća se ne pokušava obrisati
  try {
    const full = await (await gh(at + '/git/trees/' + baseTree + '?recursive=1', null, true)).json();
    if (!full.truncated) existing = new Map((full.tree || []).filter((x) => x.type === 'blob').map((x) => [x.path, x.mode]));
  } catch (e) { if (e.code !== 'not_found') throw e; }
  const tree = [];
  for (const f of change.files) {
    if (f.delete) { if (!existing || existing.has(f.path)) tree.push({ path: f.path, mode: '100644', type: 'blob', sha: null }); continue; }
    const blob = await (await post(at + '/git/blobs', { content: typeof f.b64 === 'string' ? f.b64 : Buffer.from(f.content, 'utf8').toString('base64'), encoding: 'base64' })).json();
    tree.push({ path: f.path, mode: (existing && existing.get(f.path)) || '100644', type: 'blob', sha: blob.sha });
  }
  if (tree.length) {
    const next = await (await post(at + '/git/trees', { base_tree: baseTree, tree })).json();
    if (next.sha !== baseTree) {
      const commit = await (await post(at + '/git/commits', { message: change.title, tree: next.sha, parents: [tip] })).json();
      await post(at + '/git/refs/heads/' + enc(branch), { sha: commit.sha, force: false }, 'PATCH');
    }
  }
  if (reuse) {
    // jedan PR za cijelu radnu granu: ako je već otvoren, ove izmjene su novi commitovi na njemu
    let list = [];
    try { list = await (await gh('/repos/' + change.repo + '/pulls?state=open&per_page=5&head=' + encodeURIComponent(change.repo.split('/')[0] + ':' + branch), null, true)).json(); } catch (e) { if (e.code !== 'not_found') throw e; }
    const cur = Array.isArray(list) ? list.find((x) => x && x.number) : null;
    if (cur) return { url: cur.html_url, number: cur.number, branch, isPrivate: i.isPrivate, reused: true };
  }
  const note = '\n\n---\nPrijedlog je pripremio agent ' + (who.agent || '') + ' u MangAI uredu (zadatak #' + Number(who.task || 0) + '). ' + (who.exec ? 'Provjere je pokrenuo izvršni agent u sandboxu; pregled i spajanje' : 'Nije pregledan ni testiran; spajanje') + ' je odluka vlasnika.'
    + (work ? ' Ovo je radna grana ureda: daljnje izmjene istog posla stižu kao novi commitovi na ovaj PR.' : '');
  const pr = await (await post('/repos/' + change.repo + '/pulls', { title: change.title, head: branch, base: target, body: (change.body || '') + note })).json();
  return { url: pr.html_url, number: pr.number, branch, isPrivate: i.isPrivate, reused: false };
}

/**
 * Stanje gradnje pregleda (Vercel preview) za granu ili commit, onako kako ga Vercel javlja GitHubu.
 * Samo čitanje; produkcijski deploy ured ne može pokrenuti.
 */
async function deployments(repo, ref) {
  const r = String(ref || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._\/-]{0,120}$/.test(r)) throw new RepoError('bad_ref', 'Neispravan naziv grane ili commita.');
  const out = [];
  try {
    const st = await (await gh('/repos/' + repo + '/commits/' + enc(r) + '/status')).json();
    for (const x of (st.statuses || []).slice(0, 6)) out.push({ source: String(x.context || 'status'), state: String(x.state || ''), url: x.target_url || null, note: String(x.description || '') });
  } catch (e) { if (e.code !== 'not_found' && e.code !== 'github_403') throw e; }
  try {
    const list = await (await gh('/repos/' + repo + '/deployments?per_page=4&ref=' + encodeURIComponent(r))).json();
    for (const d of (Array.isArray(list) ? list : []).slice(0, 4)) {
      const sts = await (await gh('/repos/' + repo + '/deployments/' + Number(d.id) + '/statuses?per_page=1')).json();
      const s0 = (Array.isArray(sts) && sts[0]) || {};
      out.push({ source: 'deployment · ' + String(d.environment || ''), state: String(s0.state || 'pending'), url: s0.environment_url || s0.target_url || null, note: String(s0.description || ''), production: /^production$/i.test(String(d.environment || '')) });
    }
  } catch (e) { if (e.code !== 'not_found' && e.code !== 'github_403') throw e; }
  return out;
}

/** Provjera za sučelje: vidi li token repozitorije s popisa i smije li pisati. */
async function probe(repos) {
  const out = [];
  for (const r of (repos || []).slice(0, 12)) {
    try { const d = await (await gh('/repos/' + r)).json(); out.push({ repo: r, ok: true, isPrivate: Boolean(d.private), push: canWrite() && Boolean(d.permissions && d.permissions.push) }); }
    catch (e) { out.push({ repo: r, ok: false, error: e.code }); }
  }
  return out;
}

module.exports = { RepoError, REPO, canRead, canWrite, allowed, info, files, read, slice, check, direct, open, probe, deployments, workBranch, branchExists, _safePath: safePath };
