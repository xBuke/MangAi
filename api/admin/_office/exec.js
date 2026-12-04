'use strict';
/**
 * Izvršni sloj ureda: agent (zasad Engineering) delegira konkretan razvojni zadatak izvršnom agentu koji ima
 * izolirano okruženje, terminal i klon jednog odobrenog repozitorija.
 *
 * Kako se uklapa u postojeći ured:
 * - Delegiranje je alat `pokreni_izvrsenje`: nastaje podzadatak vrste `exec`, a pošiljatelj čeka njegov rezultat
 *   (isti mehanizam kao `pitaj_agenta`).
 * - Zadatak `exec` NE drži funkciju otvorenom: svaki prolaz kroz red traje nekoliko sekundi (pokreni / provjeri / preuzmi),
 *   zatim se zadatak vraća u red s odgodom. Stanje je u tablici office.exec_sessions, pa prekid funkcije ništa ne gubi.
 * - Budžet se rezervira u office.calls PRIJE pokretanja (ista atomska rezervacija kao za svaki poziv modela) i isti iznos
 *   se postavlja kao strop kod pružatelja. Po završetku se knjiži stvarni trošak koji javi pružatelj.
 * - Izmjene ne napuštaju sandbox same: ured ih preuzme kao datoteke i pretvori u zahtjev za odobrenje (EXECUTE).
 *   Pull request otvara postojeći mehanizam tek kad vlasnik odobri, tokenom koji izvršni agent nikad ne vidi.
 *
 * Pružatelj je zamjenjiv (ADAPTERS): sutra Claude Code, Codex ili vlastiti Docker radnik s istim sučeljem (vidi managed.js).
 */
const crypto = require('node:crypto');
const db = require('./db');
const repo = require('./repo');
const vault = require('./vault');

const E = process.env;
const ADAPTERS = { managed: require('./managed') };
const TOOL = 'pokreni_izvrsenje';
const LIVE = ['starting', 'running', 'stopping'];
// veći posao (nova cjelina s testovima) lako prijeđe 30 datoteka; što se odbije, ne uđe u granu i sljedeća sesija kreće bez toga
const MAX = { files: 80, fileBytes: 300000, totalBytes: 2000000, task: 12000 };

const short = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const usd = (n) => Number(n || 0).toFixed(4).replace('.', ',') + ' USD';
const tail = (s, n) => { const t = String(s || '').trim(); return t.length > n ? '…' + t.slice(-n) : t; };
const kb = (n) => Math.max(1, Math.round(n / 1024)) + ' kB';

/* ---------------------------------------------------------------- postavke i ovlasti */

function settings(b) {
  const L = b.limits || {}; const T = b.tools || {};
  const num = (v, d, lo, hi) => (Number.isFinite(Number(v)) && Number(v) >= lo && Number(v) <= hi ? Number(v) : d);
  const context = String(b.context_repo || '').toLowerCase();
  return {
    provider: ADAPTERS[T.exec_provider] ? T.exec_provider : 'managed',
    enabled: T.exec !== false,
    usd: num(L.exec_usd, 1, 0.05, 20),
    minutes: Math.round(num(L.exec_minutes, 20, 2, 120)),
    agents: Array.isArray(T.exec_agents) && T.exec_agents.length ? T.exec_agents.map(String) : ['engineering'],
    // baza znanja (privatni poslovni kontekst) se NIKAD ne klonira u izvršno okruženje, ni kad je netko upiše na popis
    repos: Array.from(new Set((Array.isArray(T.exec_repos) ? T.exec_repos : []).map(String).filter((r) => repo.REPO.test(r) && r.toLowerCase() !== context)))
  };
}

/** Smije li ovaj agent sada pokrenuti izvršenje; ako ne, zašto (prikazuje se u sučelju kao stvarna ovlast). */
function available(b, agentId) {
  const s = settings(b); const adapter = ADAPTERS[s.provider];
  const why = b.exec_ready === false ? 'baza još nema tablicu izvršnih sesija (primijeni scripts/sql/office.sql)'
    : !s.enabled ? 'isključeno u postavkama alata'
    : !adapter.configured() ? 'pristup pružatelju (Anthropic) nije postavljen'
      : !s.agents.includes(agentId) ? 'ovaj agent nema tu ovlast (ima je: ' + s.agents.join(', ') + ')'
        : !s.repos.length ? 'nijedan repozitorij nije odobren za izvršenje (Više → Veze → Postavke alata)' : null;
  return Object.assign({ ok: !why, why, label: adapter.label }, s);
}

function definition(b, agentId) {
  const a = available(b, agentId);
  if (!a.ok) return null;
  return { name: TOOL,
    description: 'Delegiraj JEDAN konkretan razvojni zadatak izvršnom agentu koji radi u izoliranom sandboxu s terminalom: klonira repozitorij, čita cijeli kod, mijenja i stvara datoteke, instalira ovisnosti, pokreće build i testove te ispravlja greške. '
      + 'Tvoj zadatak čeka njegov rezultat (obično nekoliko minuta) i zatim se nastavlja. Rezultat sadrži stvarno izvršene naredbe, diff i potrošnju. Izmjene se nikad ne spajaju same u glavnu granu; sandbox nema pristup produkciji, bazama ni tajnama. '
      + 'Koristi kad zadatak stvarno traži izmjenu ili pokretanje koda; za čitanje jedne datoteke koristi repo_procitaj. Strop po pokretanju: ' + a.usd + ' USD i ' + a.minutes + ' min. '
      + 'Pokretanje NE traži vlasnikovo odobrenje: vlasnik ga je unaprijed odobrio unutar tog stropa, pa ga ne pitaj smiješ li, nego pokreni; ' + (b.tools && b.tools.pr_auto === true ? 'provjerene izmjene same postaju pull request u novoj grani (bez odobrenja); spajanje u glavnu granu radi samo vlasnik. ' : 'njegovo odobrenje treba tek pull request, a taj zahtjev nastaje sam. ')
      + 'Izvršni agent sam čita kod na traženoj grani, pa ne moraš prije toga sve pročitati: ako je vlasnik naveo granu, prenesi je u „grana”, a u zadatak prenesi njegovu naredbu za provjeru. '
      + 'U zadatak NE stavljaj podatke klijenata, sadržaj pošte ni dokumente iz baze znanja: samo tehnički opis. '
      + 'Kad je vlasnikov zahtjev sam specifikacija posla ili su kolege u ranijim koracima pripremili tekstove, pravila ili specifikaciju koje treba ugraditi, NE prepričavaj ih u zadatku (sažimanjem se zahtjevi gube): uključi „izvorni_zahtjev” i/ili „prilozi_kolega” pa ih izvršni agent dobiva doslovno, a u zadatku samo reci što je od toga njegov dio posla.',
    input_schema: { type: 'object', properties: {
      repo: { type: 'string', enum: a.repos },
      zadatak: { type: 'string', description: 'Potpun, samostalan tehnički zadatak: što promijeniti, u kojim datotekama (ako znaš), kojom naredbom provjeriti i što je kriterij završetka' },
      naslov: { type: 'string', description: 'Kratak naslov izmjene (postaje naslov pull requesta)' },
      grana: { type: 'string', description: 'Polazna grana SAMO ako je vlasnik u ovoj poruci izričito traži; inače izostavi (glavna grana). Ne prenosi granu iz ranijih razgovora.' },
      izvorni_zahtjev: { type: 'boolean', description: 'true = izvršni agent uz tvoj zadatak dobiva i cijeli vlasnikov zahtjev iz ovog razgovora, doslovno. Uključi kad je zahtjev razvojna specifikacija; izostavi kad sadrži podatke klijenata, ponude, financije ili sadržaj pošte.' },
      prilozi_kolega: { type: 'boolean', description: 'true = izvršni agent dobiva i cjelovite rezultate koraka o kojima tvoj zadatak ovisi (tekstovi, pravila i specifikacije kolega, raniji izvještaj orchestratora), da ih ugradi umjesto da piše svoje. Izostavi kad ti rezultati sadrže podatke klijenata, ponude, financije ili sadržaj pošte.' },
      radna_grana: { type: 'string', description: 'Za posao u više koraka: naziv zajedničke radne grane, počinje s „ured/” (npr. ured/naziv-projekta). Ako grana već postoji, izvršni agent nastavlja na njoj; izmjene se nadovezuju i ostaje JEDAN pull request s jednim pregledom. Isti naziv navedi u svakom pokretanju istog posla (i onaj koji ti je zadan u opisu koraka). Izostavi za jednokratnu izmjenu.' }
    }, required: ['repo', 'zadatak'] } };
}

/** Provjera poziva alata prije nego išta nastane. Vraća { ok, job } ili { ok: false, error }. */
function check(b, agentId, input) {
  const a = available(b, agentId); input = input || {};
  if (!a.ok) return { ok: false, error: 'Izvršenje nije dostupno: ' + a.why + '.' };
  const r = String(input.repo || '');
  if (!repo.allowed(a.repos, r)) return { ok: false, error: 'Repozitorij nije odobren za izvršenje. Odobreni: ' + a.repos.join(', ') + '.' };
  const task = String(input.zadatak || '').trim();
  if (task.length < 20) return { ok: false, error: 'Zadatak je prekratak: opiši što promijeniti i kako provjeriti.' };
  if (task.length > MAX.task) return { ok: false, error: 'Zadatak je predug (najviše ' + MAX.task + ' znakova): pošalji tehnički opis, ne dokumente.' };
  // osobni i financijski identifikatori nemaju što tražiti u razvojnom zadatku
  if (/\bHR\d{19}\b/.test(task) || /(^|\D)\d{11}(\D|$)/.test(task)) return { ok: false, error: 'Zadatak sadrži nešto što izgleda kao OIB ili IBAN. Stvarni podaci klijenata ne šalju se u izvršno okruženje: ukloni ih i opiši zadatak tehnički.' };
  const ref = String(input.grana || '').trim();
  if (ref && !/^[A-Za-z0-9][A-Za-z0-9._\/-]{0,100}$/.test(ref)) return { ok: false, error: 'Neispravan naziv grane.' };
  const work = input.radna_grana ? repo.workBranch(input.radna_grana) : null;
  if (input.radna_grana && !work) return { ok: false, error: 'Radna grana mora počinjati s „ured/” (mala slova, brojke i crtice), npr. ured/naziv-projekta.' };
  return { ok: true, job: Object.assign({ repo: r, task, ref: ref || null, title: short(input.naslov || task.split('\n')[0], 90), usd: a.usd, minutes: a.minutes, provider: a.provider }, work ? { work } : {},
    input.izvorni_zahtjev === true ? { request: true } : {}, input.prilozi_kolega === true ? { steps: true } : {}) };
}

/**
 * Kontekst koji uz zadatak ide u sandbox kad ga agent zatraži: vlasnikov zahtjev (doslovno) i rezultati koraka o kojima
 * njegov zadatak ovisi. Bez toga agent ureda zahtjev prepriča u nekoliko rečenica, a izvršni agent tekstove kolega piše iznova.
 * Dio koji izgleda kao da nosi OIB ili IBAN se ne šalje.
 */
const CONTEXT = { request: 24000, step: 12000, total: 60000 };
const personal = (s) => /\bHR\d{19}\b/.test(s) || /(^|\D)\d{11}(\D|$)/.test(s);

async function context(b, t, job) {
  if (!job.request && !job.steps) return { text: '', note: '' };
  const d = await db.q(`select jsonb_build_object(
      'request', (select m.content from messages m where m.turn_id = x.turn_id and m.author = 'user' order by m.id limit 1),
      'steps', (select coalesce(jsonb_agg(jsonb_build_object('agent', s.agent_id, 'title', s.title, 'result', s.result) order by s.id desc), '[]'::jsonb)
                  from tasks p join tasks s on s.id = any(p.depends_on) where p.id = x.parent_id and s.status = 'COMPLETED' and s.result is not null))
    from tasks x where x.id = ($1->>'t')::bigint`, { t: t.id }).catch(() => null);
  const parts = []; const sent = []; const skipped = []; let left = CONTEXT.total;
  const add = (label, title, body, max) => {
    const text = String(body || '').trim();
    if (!text) return;
    if (personal(text)) { skipped.push(label); return; }
    const piece = text.length > max ? text.slice(0, max) + '\n[… skraćeno]' : text;
    if (piece.length > left) { skipped.push(label + ' (nije stalo)'); return; }
    left -= piece.length; parts.push('## ' + title + '\n' + piece); sent.push(label);
  };
  if (d && job.request) add('vlasnikov zahtjev', 'Izvorni zahtjev vlasnika (doslovno)', d.request, CONTEXT.request);
  if (d && job.steps) (d.steps || []).forEach((x) => {
    const name = (b.agents.find((a) => a.id === x.agent) || {}).name || x.agent;
    add('rezultat: ' + name, 'Rezultat koraka — ' + name + ': ' + short(x.title, 120), String(x.result || '').split(DIFF_MARK)[0], CONTEXT.step);
  });
  return { text: parts.join('\n\n'),
    note: (sent.length ? ' Uz zadatak je doslovno poslano: ' + sent.join(', ') + '.' : '') + (skipped.length ? ' Nije poslano (izgleda kao osobni podatak ili nije stalo): ' + skipped.join(', ') + '.' : '') };
}

/* ---------------------------------------------------------------- čitanje zapisa sesije */

const inputOf = (e) => (e && typeof e.input === 'object' && e.input) || {};
const strip = (p, mount) => String(p || '').replace(mount + '/', '').replace(/^\.\//, '');
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (x && (x.text || (typeof x.content === 'string' ? x.content : ''))) || '').join('\n') : c && typeof c === 'object' ? JSON.stringify(c) : '');

function classify(cmd) {
  const c = String(cmd || '').replace(/\s+/g, ' ').trim();
  if (/ured-rezultat\.json/.test(c)) return 'handoff';
  if (/\b(npm|pnpm|yarn|bun)\s+(ci|install|i|add)\b|\bpip3?\s+install\b|\bapt(-get)?\s+(install|update)\b|\bcomposer\s+install\b/.test(c)) return 'install';
  if (/\b(jest|vitest|mocha|pytest|phpunit)\b|\b(npm|pnpm|yarn|bun)\s+(run\s+)?test\b|node\s+--test|\bgo\s+test\b|\bcargo\s+test\b|office-test\/run\.sh/.test(c)) return 'test';
  if (/\b(npm|pnpm|yarn|bun)\s+run\s+(build|lint|typecheck)\b|\btsc\b|node\s+--check|\beslint\b|\b(vite|next)\s+build\b|python3?\s+-m\s+py_compile/.test(c)) return 'check';
  if (/^(cd [^;&]+(&&|;) *)?git\s+(diff|status|log|show|add|stash)\b/.test(c)) return 'git';
  return 'cmd';
}

/** Događaji pružatelja → jedinstven oblik: { type: read|search|edit|bash|message|idle|error|terminated, … } */
function normalize(events, mount) {
  const results = new Map();
  for (const e of events) if (e.type === 'agent.tool_result' && e.tool_use_id) results.set(e.tool_use_id, e);
  const out = [];
  for (const e of events) {
    if (e.type === 'agent.tool_use') {
      const i = inputOf(e); const name = String(e.name || '').toLowerCase();
      const r = results.get(e.id); const body = r ? textOf(r.content) : null;
      const failed = Boolean(r && (r.is_error === true || /(^|\n)\s*(exit code:?|exited with code)\s*[1-9]/i.test(body || '')));
      const base = { id: e.id, done: Boolean(r), failed, output: body };
      if (name === 'bash') out.push(Object.assign(base, { type: 'bash', cmd: String(i.command || i.cmd || ''), kind: classify(i.command || i.cmd) }));
      else if (name === 'read') out.push(Object.assign(base, { type: 'read', path: strip(i.file_path || i.path, mount) }));
      else if (name === 'edit' || name === 'write') out.push(Object.assign(base, { type: 'edit', path: strip(i.file_path || i.path, mount) }));
      else if (name === 'glob' || name === 'grep') out.push(Object.assign(base, { type: 'search', what: String(i.pattern || i.query || '') }));
      else out.push(Object.assign(base, { type: 'tool', name }));
    } else if (e.type === 'agent.tool_result') {
      out.push({ type: 'result', id: e.tool_use_id });
    } else if (e.type === 'agent.mcp_tool_use' || e.type === 'agent.custom_tool_use') {
      out.push({ type: 'tool', id: e.id, name: String(e.name || e.type), blocked: true });
    } else if (e.type === 'agent.message') {
      out.push({ type: 'message', text: textOf(e.content).trim() });
    } else if (e.type === 'session.status_idle') {
      const sr = e.stop_reason || {};
      out.push({ type: 'idle', reason: String(sr.type || 'end_turn'), ids: Array.isArray(sr.event_ids) ? sr.event_ids : [] });
    } else if (e.type === 'session.error') {
      out.push({ type: 'error', text: String((e.error && (e.error.message || e.error.type)) || 'nepoznata greška') });
    } else if (e.type === 'session.status_terminated') {
      out.push({ type: 'terminated' });
    }
  }
  return out;
}

const VERB = { install: 'Instalira ovisnosti', test: 'Pokreće testove', check: 'Provjerava (build/sintaksa)', cmd: 'Naredba' };
const AFTER = { install: 'Instalacija', test: 'Testovi', check: 'Provjera', cmd: 'Naredba' };

/** Sažetak novih događaja za razgovor: stvarni koraci, kratko. `all` je cijeli zapis (rezultat naredbe može stići u kasnijem prolazu). */
function describe(fresh, all) {
  const lines = []; const byId = new Map(all.filter((e) => e.type !== 'result').map((e) => [e.id, e]));
  const reads = fresh.filter((e) => e.type === 'read').map((e) => e.path).filter(Boolean);
  const edits = Array.from(new Set(fresh.filter((e) => e.type === 'edit').map((e) => e.path).filter(Boolean)));
  const searches = fresh.filter((e) => e.type === 'search').length;
  const list = (a, n) => a.slice(0, n).join(', ') + (a.length > n ? ' i još ' + (a.length - n) : '');
  if (reads.length || searches) lines.push('Čita kod: ' + (reads.length ? list(Array.from(new Set(reads)), 5) : '') + (searches ? (reads.length ? '; ' : '') + 'pretraga × ' + searches : ''));
  if (edits.length) lines.push('Mijenja: ' + list(edits, 6));
  for (const e of fresh) {
    if (e.type === 'bash' && VERB[e.kind]) lines.push(VERB[e.kind] + ': ' + short(e.cmd, 140));
    else if (e.type === 'bash' && e.kind === 'handoff') lines.push('Predaje rezultat uredu.');
    else if (e.type === 'result') {
      const u = byId.get(e.id);
      if (u && u.type === 'bash' && AFTER[u.kind] && (u.failed || u.kind === 'test' || u.kind === 'check')) lines.push(AFTER[u.kind] + (u.failed ? ': GREŠKA: ' : ': završeno: ') + short(tail(u.output, 220), 240));
      else if (u && u.failed && u.type !== 'bash') lines.push('Greška alata (' + (u.path || u.name || u.type) + '): ' + short(tail(u.output, 160), 180));
    } else if (e.type === 'error') lines.push('Greška sesije: ' + short(e.text, 200));
    else if (e.type === 'tool' && e.blocked) lines.push('Agent je tražio alat koji mu nije dopušten (' + e.name + '); odbijeno.');
  }
  return lines.slice(0, 10);
}

/** Što se stvarno dogodilo, iz zapisa sesije (ne iz tvrdnji agenta). */
function evidence(all) {
  const cmds = all.filter((e) => e.type === 'bash' && ['install', 'test', 'check', 'cmd'].includes(e.kind));
  const messages = all.filter((e) => e.type === 'message' && e.text);
  return {
    reads: new Set(all.filter((e) => e.type === 'read').map((e) => e.path)).size,
    // kod se često čita i naredbama (cat, sed, grep): i to je čitanje, pa se broji zasebno
    looks: all.filter((e) => e.type === 'search' || (e.type === 'bash' && e.kind === 'cmd' && /(^|[\s;&|(])(cat|sed|grep|rg|head|tail|less|ls|find|wc|awk)\s/.test(e.cmd))).length,
    edits: Array.from(new Set(all.filter((e) => e.type === 'edit').map((e) => e.path).filter(Boolean))),
    commands: cmds.slice(-14).map((e) => ({ kind: e.kind, cmd: short(e.cmd, 160), done: e.done, failed: e.failed, tail: short(tail(e.output, 260), 280) })),
    checks: cmds.filter((e) => e.kind === 'test' || e.kind === 'check').length,
    lastCheckFailed: (() => { const c = cmds.filter((e) => e.kind === 'test' || e.kind === 'check').pop(); return Boolean(c && c.failed); })(),
    handoff: all.some((e) => e.type === 'bash' && e.kind === 'handoff'),
    errors: all.filter((e) => e.type === 'error').map((e) => short(e.text, 200)),
    // zadnja poruka je sažetak; ako je nakon podsjetnika na predaju stigla samo kratka potvrda, uzmi prethodnu, potpuniju
    summary: messages.slice(-2).map((m) => m.text).sort((a, b) => b.length - a.length)[0] || ''
  };
}

function costLine(row, u) {
  if (!u || !u.known) return 'Potrošnja sesije: pružatelj još nije javio trošak; u budžetu je zadržana cijela rezervacija (' + usd(row.budget_usd) + ').';
  return 'Potrošnja sesije: ' + usd(u.usd) + ' od stropa ' + usd(u.budget_usd || row.budget_usd) + ' · model ' + row.model
    + ' · tokeni: ulaz ' + u.input + ', izlaz ' + u.output + ', keš čitanje ' + u.cacheRead + ', keš pisanje ' + u.cacheWrite
    + ' · rad ' + Math.round(u.seconds) + ' s (' + usd(u.runtime_usd) + ')' + ' · web pretrage ' + u.searches + (u.searches ? ' (' + usd(u.search_usd) + ')' : '') + '.';
}

const DIFF_MARK = '\n\n--- DIFF (isječak) ---\n';

function report(o) {
  const { t, row, ev, u, outcome, files, rejected, bundle, approval } = o;
  const L = ['[IZVRŠENJE #' + t.id + ' · ' + row.repo + ' · ' + o.label + ' · sesija ' + (row.session_id || 'nije pokrenuta') + ']', 'Ishod: ' + outcome];
  L.push('', 'PROVJERENO IZ ZAPISA SESIJE (stvarni koraci, ne tvrdnje agenta):');
  L.push('- Čitanje koda: alatom ' + ev.reads + ' datoteka, naredbama i pretragom ' + ev.looks + ' puta; alatom izmijenjeno: ' + (ev.edits.length ? ev.edits.slice(0, 12).join(', ') : 'ništa'));
  if (ev.commands.length) {
    L.push('- Naredbe:');
    ev.commands.forEach((c) => L.push('  · [' + ({ install: 'instalacija', test: 'test', check: 'provjera', cmd: 'naredba' })[c.kind] + '] ' + c.cmd + ' → ' + (!c.done ? 'bez ishoda u zapisu' : c.failed ? 'GREŠKA' : 'završeno') + (c.tail ? ': ' + c.tail : '')));
  } else L.push('- Naredbe: nijedna naredba za instalaciju, test ili build nije pokrenuta.');
  if (files) {
    L.push('- Predane datoteke (preuzete iz izlaza sesije, polazni commit ' + String((bundle && bundle.base) || '?').slice(0, 10) + '): '
      + (files.length ? files.map((f) => (f.delete ? 'D ' : f.status + ' ') + f.path + (f.delete ? '' : ' (' + kb(f.bytes) + ')')).join(', ') : 'nema izmjena'));
    if (rejected && rejected.length) L.push('- ODBIJENO (ne ulazi u prijedlog): ' + rejected.map((r) => r.path + ' (' + r.why + ')').join(', '));
    if (bundle && bundle.stat) L.push('- Diff:\n' + String(bundle.stat).trim().split('\n').slice(-12).map((x) => '  ' + x.trim()).join('\n'));
  } else L.push('- Rezultat nije predan: izmjene (ako ih je bilo) ostale su u sandboxu.');
  if (ev.errors.length) L.push('- Greške sesije: ' + ev.errors.join(' | '));
  const warn = [];
  if (ev.summary && /test|provjer|build/i.test(ev.summary) && /proš|prola|uspje|pass|zelen|\bok\b/i.test(ev.summary) && !ev.checks) warn.push('agent spominje uspješne provjere, a u zapisu sesije nema naredbe za test ni build');
  if (ev.lastCheckFailed) warn.push('zadnja provjera u zapisu završila je greškom');
  if (files && files.length && !ev.checks) warn.push('izmjene nisu provjerene nijednim testom ni buildom');
  if (warn.length) L.push('UPOZORENJA: ' + warn.join('; ') + '.');
  L.push(costLine(row, u));
  if (o.pr) L.push('Pull request: ' + o.pr.url + ' (otvorio ured sam, prema postavci vlasnika; nije spojen).');
  // izvršni agent u sandboxu ne commita, pa u sažetku zna napisati da „nije commitano”; bez ove napomene agent ureda to prenese vlasniku kao sumnju
  if (o.pr) L.push('Datoteke je na granu ' + o.pr.branch + ' predao ured, izvan sandboxa: ako izvršni agent piše da izmjene „nisu commitane”, to vrijedi za sandbox, ne za granu.'
    + ' Prije nego javiš da je posao gotov, alatom repo_pregled provjeri gradnju pregleda (Vercel preview) te grane. Ako je uspjela, navedi adresu pregleda; ako pada, to je tvoj posao, ne vlasnikov: nađi uzrok i popravi ga na istoj radnoj grani (manju izmjenu alatom repo_prijedlog, veću novim izvršenjem).');
  if (approval) L.push('Zahtjev za odobrenje: ' + approval + ' (PR se otvara tek kad vlasnik odobri).');
  if (ev.summary) L.push('', 'TVRDNJE IZVRŠNOG AGENTA (njegov sažetak; vrijedi samo ono što potvrđuje zapis iznad):', short(ev.summary, 1500));
  return L.join('\n');
}

/** Sažetak izvršenja koji pošiljatelj (i preko njega orchestrator) dobiva neizmijenjen, bez diffa. */
const compact = (result) => String(result || '').split(DIFF_MARK)[0];
const isReport = (result) => /^\[IZVRŠENJE #\d+ /.test(String(result || ''));

/* ---------------------------------------------------------------- baza */

const getRow = (where, p) => db.q(`select to_jsonb(x) from (select e.*, (e.deadline_at is not null and e.deadline_at < now()) overdue,
    extract(epoch from (now() - e.created_at))::int age_s, extract(epoch from (now() - e.updated_at))::int quiet_s
    from exec_sessions e where ` + where + ' limit 1) x', p);

const upd = (id, p) => db.q(`with u as (update exec_sessions set
    status = coalesce($1->>'status', status), session_id = coalesce($1->>'session_id', session_id), call_id = coalesce(($1->>'call_id')::uuid, call_id),
    title = coalesce($1->>'title', title), stop_reason = coalesce($1->>'stop_reason', stop_reason), seen = coalesce(($1->>'seen')::int, seen),
    flags = flags || coalesce($1->'flags', '{}'::jsonb), usage = coalesce($1->'usage', usage),
    cost_usd = coalesce(($1->>'cost_usd')::numeric, cost_usd), settled_usd = coalesce(($1->>'settled_usd')::numeric, settled_usd),
    budget_usd = coalesce(($1->>'budget_usd')::numeric, budget_usd),
    result = coalesce($1->'result', result), pr = coalesce($1->'pr', pr), error = case when $1 ? 'error' then $1->>'error' else error end,
    started_at = case when $1 ? 'started' then now() else started_at end,
    deadline_at = case when $1 ? 'minutes' then now() + make_interval(mins => ($1->>'minutes')::int) else deadline_at end,
    finished_at = case when $1 ? 'finished' then now() else finished_at end, updated_at = now()
  where id = ($1->>'id')::bigint returning 1) select to_jsonb(count(*)) from u`, Object.assign({ id }, p));

/** Knjiži stvarni trošak sesije u office.calls (razlika prema već proknjiženom) i zatvara rezervaciju. */
async function settle(row, u, o) {
  o = o || {};
  if (!row.call_id) return;
  const prev = (row.flags && row.flags.settled) || { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, searches: 0, seconds: 0 };
  if (o.unused || (u && u.known)) {
    const total = o.unused ? Number(row.settled_usd) : u.usd;
    const d = (k) => Math.max(0, ((u && u[k]) || 0) - (prev[k] || 0));
    await db.fn('settle', { call_id: row.call_id, status: o.unused ? 'failed' : 'done', model: row.model,
      input_tokens: d('input'), output_tokens: d('output'), cache_write_tokens: d('cacheWrite'), cache_read_tokens: d('cacheRead'),
      cost_usd: Math.max(0, total - Number(row.settled_usd)), tool_cost_usd: d('searches') * 0.01, duration_ms: Math.round(d('seconds') * 1000),
      request_id: row.session_id || null, error: o.error ? short(o.error, 300) : null });
    await upd(row.id, Object.assign({ settled_usd: total, cost_usd: total },
      u && u.known ? { usage: u, flags: { settled: { input: u.input, output: u.output, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite, searches: u.searches, seconds: u.seconds } } } : {}));
  } else {
    // pružatelj nije javio trošak: ishod je neizvjestan, cijela rezervacija ostaje uračunata dok je vlasnik ne uskladi
    await db.fn('settle', { call_id: row.call_id, status: 'uncertain', model: row.model, cost_usd: null, request_id: row.session_id || null, error: short(o.error || 'sesija bez podatka o trošku', 300) });
  }
}

/* ---------------------------------------------------------------- jedan prolaz zadatka kroz red */

/**
 * x: { c, env, b, agent, model, done, sys }  — isto što engine.run ima u rukama.
 * Svaki prolaz je kratak; dugi rad se odvija kod pružatelja, a zadatak se u međuvremenu vraća u red.
 */
async function run(x) {
  const { c, env, b, agent, model, done, sys } = x;
  const t = c.task; const st = Object.assign({}, t.state); const job = st.exec || {};
  const cfg = settings(b); const adapter = ADAPTERS[job.provider] || ADAPTERS[cfg.provider];
  const ctx = { oidcToken: env.oidcToken };
  const polls = (t.iterations || 0) + 1;
  const say = (content, row) => ({ author: agent.id, kind: 'exec', call_id: row && row.call_id, content: 'Izvršenje #' + t.id + ' (' + job.repo + '): ' + content });
  const again = (seconds, messages, error) => done({ status: 'QUEUED', state: st, iterations: polls, retry_in_seconds: seconds, messages: messages || [], error: error || null });
  const end = (status, o) => done(Object.assign({ status, state: st, iterations: polls }, o));
  const names = { task: 'limit po zadatku', agent: 'mjesečni limit agenta', daily: 'dnevni budžet', monthly: 'mjesečni budžet', invalid: 'neispravan iznos' };
  const reserve = async (amount) => {
    const res = await db.fn('reserve', { agent: agent.id, task_id: t.id, project: t.project, provider: adapter.billing, model: model.model, reserve_usd: amount, context: { exec: true, repo: job.repo } });
    if (res.ok) return res;
    await end('BLOCKED', { error: 'Budžet: ' + names[res.reason] + ' (' + usd(res.used) + ' potrošeno, limit ' + res.limit + ', izvršenje rezervira ' + usd(amount) + ').',
      messages: [sys('Izvršenje #' + t.id + ' nije pokrenuto: ' + names[res.reason] + ' bi bio prekoračen (potrošeno ' + usd(res.used) + ', limit ' + res.limit + ' USD, sesija rezervira ' + usd(amount) + '). Povećaj limit ili smanji strop sesije pod Više → Budžet i ograničenja pa /retry ' + t.id + '.')] });
    return null;
  };

  if (!job.repo || !job.task) return end('FAILED', { error: 'Zadatak izvršenja nema repozitorij ili opis.' });
  let row = await getRow("e.task_id = ($1->>'t')::bigint", { t: t.id });

  /* ---- pokretanje (ili ponovno pokretanje nakon neuspjeha) */
  if (!row || ['failed', 'stopped'].includes(row.status)) {
    const a = available(b, agent.id);
    if (!a.ok) return end('BLOCKED', { error: 'Izvršenje nije dostupno: ' + a.why + '.', messages: [sys('Izvršenje #' + t.id + ' nije pokrenuto: ' + a.why + '. Nakon ispravka: /retry ' + t.id)] });
    if (!repo.allowed(a.repos, job.repo)) return end('BLOCKED', { error: 'Repozitorij ' + job.repo + ' više nije odobren za izvršenje.' });
    let token = null; let from = job.ref || null;
    try {
      const info = await repo.info(job.repo);
      // posao u više koraka: ako radna grana već postoji, izvršni agent nastavlja na njoj (inače kreće s polazne, a grana nastaje pri predaji)
      if (job.work && await repo.branchExists(job.repo, job.work)) from = job.work;
      if (info.isPrivate) {
        token = String(E.OFFICE_GITHUB_EXEC_TOKEN || '').trim();
        if (!token || token === String(E.OFFICE_GITHUB_WRITE_TOKEN || '').trim()) {
          return end('BLOCKED', { error: 'Privatni repozitorij traži zaseban token samo za čitanje.', messages: [sys('Izvršenje #' + t.id + ' nije pokrenuto: ' + job.repo + ' je privatan. Postavi OFFICE_GITHUB_EXEC_TOKEN (fine-grained, samo taj repozitorij, Contents: Read-only; NE token za pisanje) pa /retry ' + t.id + '.')] });
        }
      }
    } catch (e) {
      return end('BLOCKED', { error: 'GitHub ne vidi repozitorij ' + job.repo + ' (' + short(e && e.message, 120) + ').' });
    }
    const res = await reserve(a.usd);
    if (!res) return null;
    const title = 'ured-' + t.id + '-' + crypto.randomBytes(5).toString('hex');
    const p = { t: t.id, agent: agent.id, provider: a.provider, call: res.call_id, title, repo: job.repo, ref: from, model: model.model, usd: a.usd, min: a.minutes };
    const mine = row
      ? await db.q(`with u as (update exec_sessions set status = 'starting', session_id = null, call_id = ($1->>'call')::uuid, title = $1->>'title', model = $1->>'model',
            budget_usd = ($1->>'usd')::numeric, max_minutes = ($1->>'min')::int, seen = 0, flags = '{}'::jsonb, usage = '{}'::jsonb, cost_usd = 0, settled_usd = 0,
            error = null, stop_reason = null, result = null, finished_at = null, started_at = null, created_at = now(), updated_at = now(),
            deadline_at = now() + make_interval(mins => ($1->>'min')::int)
          where task_id = ($1->>'t')::bigint and status in ('failed', 'stopped') returning id) select to_jsonb(count(*)) from u`, p)
      : await db.q(`with i as (insert into exec_sessions (task_id, agent_id, provider, call_id, title, repo, base_ref, model, budget_usd, max_minutes, deadline_at)
            values (($1->>'t')::bigint, $1->>'agent', $1->>'provider', ($1->>'call')::uuid, $1->>'title', $1->>'repo', $1->>'ref', $1->>'model',
                    ($1->>'usd')::numeric, ($1->>'min')::int, now() + make_interval(mins => ($1->>'min')::int))
            on conflict (task_id) do nothing returning id) select to_jsonb(count(*)) from i`, p);
    row = await getRow("e.task_id = ($1->>'t')::bigint", { t: t.id });
    if (!mine) { // drugi radnik je upravo pokrenuo isti zadatak: ova rezervacija se vraća, sesija ostaje jedna
      await db.fn('settle', { call_id: res.call_id, status: 'failed', cost_usd: 0, error: 'dvostruko pokretanje spriječeno' });
      return again(10);
    }
    try {
      const cx = await context(b, t, job); st.execNote = cx.note;
      const s = await adapter.start({ ctx, model: model.model, repo: job.repo, ref: from, title, task: job.task, context: cx.text, minutes: a.minutes, budgetCents: Math.round(a.usd * 100), token });
      await upd(row.id, { status: 'running', session_id: s.session_id, started: 1, minutes: a.minutes });
      row.session_id = s.session_id;
    } catch (e) {
      if (e && e.uncertain) return again(20, [], 'Pokretanje sesije bez potvrde (' + short(e.message, 120) + '): provjeravam je li nastala.');
      await settle(row, null, { unused: true, error: e && e.message });
      await upd(row.id, { status: 'failed', error: short(e && e.message, 300), finished: 1 });
      const text = 'Izvršna sesija nije pokrenuta (' + (e && e.code ? e.code + (e.status ? ' ' + e.status : '') + ': ' : '') + short(e && e.message, 220) + ').';
      return end(e && ['auth', 'permission', 'not_found', 'not_configured'].includes(e.code) ? 'BLOCKED' : 'FAILED',
        { error: text, result: text, messages: [sys('Izvršenje #' + t.id + ': ' + text + ' Ništa nije potrošeno. Ponovi: /retry ' + t.id)] });
    }
    return again(15, [say('pokrenuta izolirana sesija (' + adapter.label + ', model ' + model.model + (from ? ', grana ' + from : '') + (job.work && from !== job.work ? ', nova radna grana ' + job.work : '') + '). Strop ' + usd(a.usd) + ', najviše ' + a.minutes + ' min. Sandbox nema pristup produkciji ni tajnama; '
      + (b.tools && b.tools.pr_auto === true ? 'provjerene izmjene postaju pull request u novoj grani, a spajanje ostaje tebi.' : 'izmjene čekaju tvoje odobrenje.') + (st.execNote || ''), row)]);
  }

  /* ---- pokretanje bez potvrde: je li sesija nastala? */
  if (row.status === 'starting') {
    let found = null;
    try { found = await adapter.find({ ctx, model: row.model, title: row.title }); } catch (e) { if (row.age_s < 240) return again(20); }
    if (found) { await upd(row.id, { status: 'running', session_id: found.session_id, started: 1 }); return again(10, [say('sesija je pronađena i nastavlja se pratiti.', row)]); }
    if (row.age_s < 180) return again(20);
    await settle(row, null, { unused: true, error: 'sesija nije nastala' });
    await upd(row.id, { status: 'failed', error: 'Sesija nije nastala.', finished: 1 });
    return end('FAILED', { error: 'Izvršna sesija nije nastala kod pružatelja.', messages: [sys('Izvršenje #' + t.id + ': sesija nije nastala kod pružatelja; ništa nije potrošeno. Ponovi: /retry ' + t.id)] });
  }

  /* ---- gotovo ranije (npr. ponovljen zadatak): vrati spremljeni rezultat */
  if (row.status === 'done') return end('COMPLETED', { result: (row.result && row.result.report) || t.result || 'Izvršenje je završeno.' });

  /* ---- nastavak sesije koja je stala na budžetu (vlasnik: /retry) */
  if (row.status === 'budget') {
    const a = available(b, agent.id);
    const res = await reserve(a.usd);
    if (!res) return null;
    const cap = Math.round((Number(row.cost_usd) + a.usd) * 100) + 1;
    try { await adapter.budget({ ctx, session_id: row.session_id, budgetCents: cap }); }
    catch (e) {
      await db.fn('settle', { call_id: res.call_id, status: 'failed', cost_usd: 0, error: short(e && e.message, 200) });
      return end('BLOCKED', { error: 'Nastavak sesije nije uspio: ' + short(e && e.message, 200) });
    }
    await upd(row.id, { status: 'running', call_id: res.call_id, budget_usd: cap / 100, minutes: a.minutes, flags: { idles: row.flags.idles_seen || 0, nudged: false, tries: 0, interrupted: false, timed: false, wait: 0 } });
    return again(15, [say('nastavljam sesiju s dodatnih ' + usd(a.usd) + ' (novi strop ' + usd(cap / 100) + ').', Object.assign({}, row, { call_id: res.call_id }))]);
  }

  /* ---- praćenje sesije koja radi */
  let s; let all;
  try {
    s = await adapter.get({ ctx, session_id: row.session_id });
    all = normalize(await adapter.events({ ctx, session_id: row.session_id }), adapter.MOUNT);
  } catch (e) {
    if (e && e.code === 'not_found') {
      await settle(row, null, { error: 'sesija više ne postoji' });
      await upd(row.id, { status: 'failed', error: 'Sesija više ne postoji kod pružatelja.', finished: 1 });
      return end('FAILED', { error: 'Sesija više ne postoji kod pružatelja.' });
    }
    // prolazna greška pružatelja: sesija radi dalje, pokušaj ponovno; nakon dugog muka odustani
    if (row.quiet_s > 900) { await upd(row.id, { status: 'stopping', error: short(e && e.message, 200) }); return end('FAILED', { error: 'Pružatelj ne odgovara (' + short(e && e.message, 160) + '); sesija se zaustavlja.' }); }
    return again(30, [], 'Pružatelj trenutačno ne odgovara (' + short(e && e.message, 120) + '); pokušavam ponovno.');
  }
  const fresh = all.slice(row.seen);
  const lines = describe(fresh, all);
  const idles = all.filter((e) => e.type === 'idle');
  const messages = lines.length ? [say('\n' + lines.map((l) => '- ' + l).join('\n'), row)] : [];
  const patch = { seen: all.length, flags: { idles_seen: idles.length } };
  if (s.usage.known) { patch.usage = s.usage; patch.cost_usd = s.usage.usd; }
  const handled = Number(row.flags.idles) || 0;
  const newIdle = idles.length > handled ? idles[idles.length - 1] : null;
  const ev = evidence(all);

  if (s.status === 'terminated' || all.some((e) => e.type === 'terminated')) {
    await upd(row.id, patch);
    await settle(row, s.usage, { error: 'sesija prekinuta kod pružatelja' });
    await upd(row.id, { status: 'failed', stop_reason: 'terminated', error: ev.errors[0] || 'Sesija je prekinuta kod pružatelja.', finished: 1 });
    const text = report({ t, row, ev, u: s.usage, label: adapter.label, outcome: 'sesija je prekinuta kod pružatelja' + (ev.errors[0] ? ' (' + ev.errors[0] + ')' : '') + '; izmjene nisu preuzete.' });
    return end('FAILED', { error: 'Izvršna sesija je prekinuta kod pružatelja.', result: text, messages: messages.concat([sys('Izvršenje #' + t.id + ': sesija je prekinuta kod pružatelja. ' + costLine(row, s.usage) + ' Ponovi: /retry ' + t.id)]) });
  }

  if (s.status !== 'idle' || !newIdle) {
    // radi (ili je poruka upravo poslana pa novi prekid rada još nije zabilježen)
    if (row.overdue && !row.flags.interrupted && s.status !== 'idle') {
      try { await adapter.interrupt({ ctx, session_id: row.session_id }); } catch (e) { /* idući prolaz pokušava ponovno */ }
      await upd(row.id, Object.assign(patch, { flags: Object.assign(patch.flags, { interrupted: true, timed: true }) }));
      return again(10, messages.concat([say('isteklo je vremensko ograničenje od ' + row.max_minutes + ' min: prekidam rad i preuzimam ono što je napravljeno.', row)]));
    }
    if (row.age_s > row.max_minutes * 60 + 1200) { // sesija se ne da zaustaviti: prestani je pratiti, trošak knjiži čistač
      await upd(row.id, Object.assign(patch, { status: 'stopping', error: 'Sesija nije stala nakon isteka vremena.' }));
      return end('FAILED', { error: 'Sesija nije stala nakon isteka vremena; zaustavlja se.', messages });
    }
    // sesija miruje, a novi prekid rada još nije u zapisu (npr. poruka je upravo poslana): pričekaj nekoliko prolaza, zatim nastavi kao da je stala
    const wait = s.status === 'idle' ? (Number(row.flags.wait) || 0) + 1 : 0;
    patch.flags.wait = wait;
    await upd(row.id, patch);
    if (wait < 8) return again(s.status === 'idle' ? 6 : 15, messages);
  }

  const reason = newIdle ? newIdle.reason : 'end_turn';
  if (reason === 'requires_action') {
    // izvršni agent nema alate koji traže potvrdu: sve što je traži se odbija
    try { if (newIdle.ids.length) await adapter.deny({ ctx, session_id: row.session_id, ids: newIdle.ids }); } catch (e) { /* idući prolaz */ }
    await upd(row.id, Object.assign(patch, { flags: Object.assign(patch.flags, { idles: idles.length }) }));
    return again(10, messages);
  }
  if (reason === 'budget_reached') {
    await upd(row.id, patch);
    await settle(row, s.usage, {});
    await upd(row.id, { status: 'budget', stop_reason: reason, flags: { idles: idles.length } });
    const text = report({ t, row, ev, u: s.usage, label: adapter.label, outcome: 'sesija je STALA NA BUDŽETU prije predaje; stanje u sandboxu je sačuvano. Nastavak s dodatnim budžetom: /retry ' + t.id });
    return end('BLOCKED', { error: 'Izvršna sesija je stala na budžetu (' + usd(s.usage.usd) + '). Nastavak: /retry ' + t.id, result: text,
      messages: messages.concat([sys('Izvršenje #' + t.id + ' je stalo na budžetu sesije (' + usd(s.usage.usd) + ' od ' + usd(row.budget_usd) + '). Ništa nije izgubljeno: /retry ' + t.id + ' nastavlja istu sesiju s dodatnih ' + usd(cfg.usd) + ', a /stop ' + t.id + ' je zatvara.')]) });
  }

  /* ---- sesija je završila rad: preuzmi predani rezultat */
  let bundle = null; let listed = [];
  try {
    listed = await adapter.files({ ctx, session_id: row.session_id });
    const f = listed.find((x) => x.name === adapter.OUTPUT || x.name.endsWith('/' + adapter.OUTPUT));
    if (f) bundle = JSON.parse((await adapter.download({ ctx, file_id: f.id })).toString('utf8'));
  } catch (e) { bundle = null; }
  if (!bundle) {
    const tries = Number(row.flags.tries) || 0;
    if (tries < 2) { await upd(row.id, Object.assign(patch, { flags: Object.assign(patch.flags, { tries: tries + 1 }) })); return again(8, messages); } // izlazne datoteke se pojave nekoliko sekundi nakon završetka
    if (!row.flags.nudged) {
      // jedan podsjetnik na predaju, i nakon prekida zbog vremena (da napravljeno ne ostane zarobljeno u sandboxu); za predaju ima još tri minute
      try {
        await adapter.nudge({ ctx, session_id: row.session_id });
        await upd(row.id, Object.assign(patch, { minutes: 3, flags: Object.assign(patch.flags, { nudged: true, tries: 0, idles: idles.length, interrupted: false, wait: 0 }) }));
        return again(15, messages.concat([say('agent je stao bez predaje rezultata; tražim predaju.', row)]));
      } catch (e) { /* bez predaje: završi s onim što zapis pokazuje */ }
    }
  }

  await upd(row.id, patch);
  await settle(row, s.usage, {});
  const files = []; const rejected = []; let total = 0;
  for (const f of (bundle && Array.isArray(bundle.files) ? bundle.files : [])) {
    const p = repo._safePath(f && f.path);
    if (!p) { rejected.push({ path: short(f && f.path, 80), why: 'nedopušten put' }); continue; }
    if (f.status === 'D') { files.push({ path: p, status: 'D', delete: true, bytes: 0 }); continue; }
    if (typeof f.b64 !== 'string') { rejected.push({ path: p, why: 'prevelika ili nije obična datoteka' }); continue; }
    const bytes = Math.floor(f.b64.length * 3 / 4);
    if (bytes > MAX.fileBytes || total + bytes > MAX.totalBytes || files.length >= MAX.files) { rejected.push({ path: p, why: 'prelazi ograničenje veličine prijedloga' }); continue; }
    total += bytes;
    files.push({ path: p, status: f.status === 'A' ? 'A' : 'M', b64: f.b64, bytes });
  }
  const approvals = []; let approvalText = null; let pr = null; let prNote = '';
  if (files.length) {
    const title = short(job.title || job.task, 110);
    const body = ['Zadatak (zadao ' + agent.name + ', zadatak ureda #' + t.id + '):', short(job.task, 1500), '',
      'Izvršeno u izoliranom sandboxu (' + adapter.label + ', sesija ' + row.session_id + ').',
      ev.commands.length ? 'Naredbe iz zapisa sesije:\n' + ev.commands.map((c) => '- `' + c.cmd + '` → ' + (c.failed ? 'greška' : c.done ? 'završeno' : 'bez ishoda')).join('\n') : 'U zapisu sesije nema naredbe za test ni build.',
      rejected.length ? '\nNije uključeno: ' + rejected.map((r) => r.path + ' (' + r.why + ')').join(', ') : ''].join('\n');
    const change = { repo: job.repo, title, body, base: bundle.base || null, baseBranch: job.ref || null, work: job.work || undefined, files: files.map((f) => (f.delete ? { path: f.path, delete: true } : { path: f.path, b64: f.b64 })) };
    // samostalni PR (postavka vlasnika): samo kad je zadnja provjera u zapisu prošla; inače izmjena čeka vlasnika kao i prije
    if (b.tools && b.tools.pr_auto === true && repo.canWrite()) {
      if (!ev.checks || ev.lastCheckFailed) prNote = ev.checks ? 'zadnja provjera u zapisu je pala, pa PR nije otvoren sam' : 'u zapisu nema nijedne provjere, pa PR nije otvoren sam';
      else {
        try { pr = await repo.open(change, { agent: agent.id, task: t.id, exec: true }); await prOpened(row.id, pr); }
        catch (e) { prNote = 'samostalno otvaranje PR-a nije uspjelo (' + short(e && e.message, 140) + ')'; }
      }
    }
  }
  if (files.length && !pr) {
    const title = short(job.title || job.task, 110);
    const change = { repo: job.repo, title, body: '', base: bundle.base || null, baseBranch: job.ref || null, work: job.work || undefined, files: files.map((f) => (f.delete ? { path: f.path, delete: true } : { path: f.path, b64: f.b64 })) };
    change.body = ['Zadatak (zadao ' + agent.name + ', zadatak ureda #' + t.id + '):', short(job.task, 1500), '', 'Izvršeno u izoliranom sandboxu (' + adapter.label + ', sesija ' + row.session_id + ').',
      ev.commands.length ? 'Naredbe iz zapisa sesije:\n' + ev.commands.map((c) => '- `' + c.cmd + '` → ' + (c.failed ? 'greška' : c.done ? 'završeno' : 'bez ishoda')).join('\n') : 'U zapisu sesije nema naredbe za test ni build.'].join('\n');
    const key = await vault.stash({ type: 'github_pr', exec: row.id, agent: agent.id, task: t.id, change });
    approvalText = 'Otvoriti pull request u ' + job.repo + ': ' + title;
    approvals.push({ level: 'EXECUTE:' + key, action: approvalText,
      details: 'Izmjene iz izvršne sesije (zadatak #' + t.id + '):\n' + files.map((f) => '- ' + (f.delete ? 'briše ' : f.status === 'A' ? 'nova ' : 'mijenja ') + f.path + (f.delete ? '' : ' (' + kb(f.bytes) + ')')).join('\n')
        + (rejected.length ? '\nNije uključeno: ' + rejected.map((r) => r.path + ' (' + r.why + ')').join(', ') : '')
        + '\n\nProvjere iz zapisa sesije:\n' + (ev.commands.filter((c) => c.kind !== 'cmd').map((c) => '- ' + c.cmd + ' → ' + (c.failed ? 'GREŠKA' : c.done ? 'završeno' : 'bez ishoda') + (c.tail ? ': ' + short(c.tail, 160) : '')).join('\n') || '- nema')
        + '\n\nPR nastaje u novoj grani ured/… od commita ' + String(bundle.base || '').slice(0, 10) + '; ne spaja se sam i pokreće gradnju pregleda (preview), ne produkcije.'
        + (bundle.patch ? '\n\nDiff:\n' + String(bundle.patch).slice(0, 5000) + (String(bundle.patch).length > 5000 ? '\n[… skraćeno]' : '') : '') });
  }
  const outcome = !bundle ? 'agent je završio BEZ predaje rezultata' + (row.flags.timed ? ' (prekinut zbog vremenskog ograničenja)' : '') + '; nema izmjena za pregled.'
    : pr ? 'izmjene (' + files.length + ' datoteka) su provjerene i ' + (pr.reused ? 'dodane na radnu granu ' + pr.branch + '; pull request za cijeli posao je ' + pr.url + '.' : 'predane kao pull request ' + pr.url + ' (grana ' + pr.branch + ').')
      + ' PR NIJE spojen: spajanje u glavnu granu i produkcija ostaju vlasniku.'
    : files.length ? 'predane izmjene (' + files.length + ' datoteka) čekaju vlasnikovo odobrenje za pull request' + (prNote ? ' (' + prNote + ')' : '') + (row.flags.timed ? '; rad je prekinut zbog vremenskog ograničenja, pa može biti nedovršen' : '') + '.'
      : 'završeno bez izmjena koda' + (rejected.length ? ' koje se smiju predložiti' : '') + '.';
  const text = report({ t, row, ev, u: s.usage, label: adapter.label, outcome, files: bundle ? files : null, rejected, bundle, approval: approvalText, pr });
  const full = text + (bundle && bundle.patch && files.length ? DIFF_MARK + String(bundle.patch).slice(0, 5000) : '');
  await upd(row.id, { status: 'done', stop_reason: row.flags.timed ? 'time_limit' : 'end_turn', finished: 1, flags: { idles: idles.length },
    result: { report: full, files: files.map((f) => ({ path: f.path, status: f.status, bytes: f.bytes })), rejected, base: bundle ? bundle.base : null, checks: ev.checks, handoff: Boolean(bundle) } });
  try { await adapter.close({ ctx, session_id: row.session_id }); } catch (e) { /* arhiviranje nije nužno */ }
  messages.push(say('završeno. ' + outcome + '\n' + costLine(row, s.usage), row));
  approvals.forEach((a) => messages.push({ author: agent.id, kind: 'approval', call_id: row.call_id, content: 'Tražim odobrenje: ' + a.action + '\n' + a.details }));
  return end(approvals.length ? 'WAITING_FOR_APPROVAL' : 'COMPLETED', { result: full, approvals, messages,
    links: [{ type: 'exec', provider: adapter.id, repo: job.repo, commit: bundle && bundle.base ? bundle.base : 'nepoznat', docs: ['↗ izvršna sesija ' + row.session_id + ' (' + adapter.label + ')'] }] });
}

/* ---------------------------------------------------------------- čistač: sesije čiji je zadatak zaustavljen ili propao */

/**
 * Nijedna sesija ne smije raditi (i trošiti) bez živog zadatka. Poziva se nakon /stop, kad je red prazan i pri pregledu stanja.
 * Prvi prolaz šalje prekid, idući knjiži stvarni trošak i arhivira sesiju.
 */
async function reap(env) {
  const rows = await db.q(`select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select e.*, extract(epoch from (now() - e.updated_at))::int quiet_s
      from exec_sessions e join tasks t on t.id = e.task_id
     where (e.status in ('starting', 'running') and t.status in ('CANCELLED', 'FAILED', 'COMPLETED'))
        or (e.status = 'budget' and t.status = 'CANCELLED') or e.status = 'stopping' limit 5) x`);
  const ctx = { oidcToken: env && env.oidcToken }; let n = 0;
  for (const row of rows) {
    const adapter = ADAPTERS[row.provider] || ADAPTERS.managed;
    try {
      if (!row.session_id) {
        const found = await adapter.find({ ctx, model: row.model, title: row.title }).catch(() => null);
        if (found) { await upd(row.id, { session_id: found.session_id, status: 'stopping' }); row.session_id = found.session_id; }
        else { await settle(row, null, { unused: true, error: 'zaustavljeno prije pokretanja' }); await upd(row.id, { status: 'stopped', finished: 1 }); n++; continue; }
      }
      const s = await adapter.get({ ctx, session_id: row.session_id });
      if (s.status === 'running' && row.quiet_s < 180) {
        if (row.status !== 'stopping' || row.quiet_s > 45) { await adapter.interrupt({ ctx, session_id: row.session_id }); await upd(row.id, { status: 'stopping' }); }
        continue;
      }
      await settle(row, s.usage, { error: 'zaustavljeno' });
      await upd(row.id, Object.assign({ status: 'stopped', stop_reason: 'stopped', finished: 1 }, s.usage.known ? { usage: s.usage, cost_usd: s.usage.usd } : {}));
      if (s.status !== 'running') await adapter.close({ ctx, session_id: row.session_id }).catch(() => {});
      n++;
    } catch (e) {
      if (e && e.code === 'not_found') { await settle(row, null, { error: 'sesija ne postoji' }); await upd(row.id, { status: 'stopped', finished: 1 }); }
      else console.error('office: čistač izvršenja', row.id, e && e.message);
    }
  }
  return n;
}

/** Nakon što je odobreni PR otvoren: zapamti ga uz sesiju (za praćenje pregleda). */
const prOpened = (id, pr) => upd(id, { pr: { url: pr.url, number: pr.number, branch: pr.branch, opened_at: new Date().toISOString() } }).catch(() => {});

module.exports = { TOOL, LIVE, settings, available, definition, check, run, reap, prOpened, compact, isReport,
  _internal: { normalize, describe, evidence, classify, report } };
