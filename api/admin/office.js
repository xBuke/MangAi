'use strict';
/**
 * MangAI Office — privatni ured s pet AI agenata (mangai.hr/admin/office, kratica mangai.hr/ured).
 *
 * GET  /api/admin/office                 stanje ureda (poruke, zadaci, potrošnja, postavke) — samo uz admin sesiju
 * POST /api/admin/office { akcija }      posalji | radi | postavke | agent | model | pozadina | provjera | uskladi | alati | spoji | odspoji | raspored | izvrsenje | arhiva | tijek | kvaliteta | ocjena | ocijeni | pouka
 * GET  /api/admin/office?code=&state=   povratak s OAuth prijave (Zoho, Google); vrijedi samo uz potpisano, jednokratno stanje
 * POST s zaglavljem x-office-tick        pozadinski otkucaj iz baze (pg_cron); token provjerava baza
 *
 * Zaštita je na poslužitelju: bez valjanog kolačića admin sesije (isti kao /admin) svaki zahtjev dobiva 401,
 * POST dodatno mora doći s vlastite domene. Ključevi i tokeni nikad ne idu u preglednik.
 * Sav kod je generički; poslovni kontekst, promptovi agenata i razgovori žive u bazi i privatnom repozitoriju.
 */
const crypto = require('node:crypto');
const db = require('./_office/db');
const engine = require('./_office/engine');
const context = require('./_office/context');
const { adapters, anthropicMode } = require('./_office/providers');
const mail = require('./_office/mail');
const repo = require('./_office/repo');
const ext = require('./_office/tools');
const exec = require('./_office/exec');
const leads = require('./_office/leads');
const savjetnik = require('./_office/savjetnik');

const E = process.env;
const MAX_MS = (Number(E.OFFICE_MAX_SECONDS) || 280) * 1000; // ispod maxDuration iz vercel.json

function equal(a, b) {
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());
}

function authorized(req) {
  if (!E.ADMIN_SESSION_SECRET || !E.ADMIN_LOZINKA) return false;
  try {
    const raw = (req.headers.cookie || '').split(';').map((x) => x.trim()).find((x) => x.startsWith('mangai_admin='));
    const m = decodeURIComponent((raw || '').slice(13)).match(/^(v1\.(\d{10,16}))\.([A-Za-z0-9_-]+)$/);
    return Boolean(m) && Number(m[2]) > Date.now() &&
      equal(crypto.createHmac('sha256', E.ADMIN_SESSION_SECRET).update(m[1]).digest('base64url'), m[3]);
  } catch (e) { return false; }
}

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(data));
}

function sameOrigin(req) {
  const allowed = ['https://mangai.hr', 'https://www.mangai.hr', E.VERCEL_URL && 'https://' + E.VERCEL_URL,
    E.VERCEL_BRANCH_URL && 'https://' + E.VERCEL_BRANCH_URL].filter(Boolean);
  return allowed.includes(req.headers.origin);
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  let s = '';
  for await (const chunk of req) { s += chunk; if (s.length > 60000) throw new Error('body'); }
  return s ? JSON.parse(s) : {};
}

const isUuid = (s) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const count = (sql, params) => db.q('with u as (' + sql + ' returning 1) select to_jsonb(count(*)) from u', params);

/** Što je stvarno spojeno. Ništa se ne prikazuje kao dostupno ako nije. */
function integrations(ctx, x) {
  x = x || { mail: {}, tools: {} };
  const mode = anthropicMode();
  const kb = !context.configured() ? { status: 'missing', detail: 'postavi OFFICE_GITHUB_READ_TOKEN (samo čitanje sadržaja privatnog repozitorija)' }
    : ctx && ctx.status === 'ready' ? { status: 'ok', detail: 'baza znanja se čita; token je samo na poslužitelju' }
      : ctx ? { status: 'error', detail: (ctx.hint || 'GitHub trenutačno nije dostupan.') + ' (' + ctx.error + ')' }
        : { status: 'pending', detail: 'token je postavljen; prvi dohvat još nije napravljen' };
  const later = (name) => ({ name, status: 'unavailable', detail: 'nije implementirano u ovoj fazi' });
  const box = (p, envs) => {
    const m = (x.mail || {})[p] || {};
    return { name: mail.PROVIDERS[p].label + ' (čitanje, slanje uz odobrenje)', key: p, optional: true, connectable: Boolean(m.configured), connected: Boolean(m.connected),
      status: m.connected ? 'ok' : m.configured ? 'pending' : 'missing',
      detail: m.connected ? 'spojen račun ' + m.email : m.configured ? 'podešeno; dodirni Spoji' : 'postavi ' + envs + ' pa novi deploy' };
  };
  const web = (x.tools || {}).web_search !== false;
  const repos = Array.isArray((x.tools || {}).repos) ? x.tools.repos : [];
  return [
    { name: 'Supabase (razgovori, zadaci, potrošnja)', status: 'ok', detail: 'privatna shema office' },
    { name: 'Anthropic API', status: mode ? 'ok' : 'missing',
      detail: mode === 'wif' ? 'Workload Identity Federation, bez ključa' : mode === 'key' ? 'API ključ na poslužitelju'
        : 'postavi OFFICE_ANTHROPIC_FEDERATION_RULE_ID, OFFICE_ANTHROPIC_SERVICE_ACCOUNT_ID i OFFICE_ANTHROPIC_WORKSPACE_ID' },
    { name: 'GitHub baza znanja (čitanje)', status: kb.status, detail: kb.detail },
    { name: 'OpenAI API', status: adapters.openai.configured() ? 'ok' : 'unavailable', detail: adapters.openai.configured() ? 'ključ postavljen; adapter bez alata, neprovjeren uživo' : 'nije potreban; adapter postoji za kasnije' },
    box('zoho', 'OFFICE_ZOHO_CLIENT_ID i OFFICE_ZOHO_CLIENT_SECRET'), box('gmail', 'OFFICE_GOOGLE_CLIENT_ID i OFFICE_GOOGLE_CLIENT_SECRET'),
    { name: 'GitHub izmjene (grana i pull request)', optional: true, status: repo.canWrite() ? 'ok' : 'missing',
      detail: repo.canWrite() ? 'token za pisanje postavljen; repozitoriji: ' + (repos.length ? repos.join(', ') : 'samo baza znanja') : 'postavi OFFICE_GITHUB_WRITE_TOKEN (Contents i Pull requests: Read and write, samo odabrani repozitoriji)' },
    { name: 'Web pretraga', optional: true, status: web ? 'ok' : 'unavailable', detail: web ? 'uključena; naplaćuje je Anthropic po pretrazi' : 'isključena u postavkama ureda' },
    (() => {
      const e = exec.settings({ limits: x.limits, tools: x.tools, context_repo: x.context_repo });
      const ok = Boolean(mode) && e.enabled && e.repos.length > 0 && x.exec_ready !== false;
      return { name: 'Izvršenje: izolirani terminal i testovi (Claude Managed Agents)', optional: true, status: ok ? 'ok' : !mode || x.exec_ready === false ? 'missing' : e.enabled ? 'pending' : 'unavailable',
        detail: x.exec_ready === false ? 'baza još nema tablicu izvršnih sesija: primijeni migraciju (scripts/sql/office.sql)' : ok ? 'repozitoriji: ' + e.repos.join(', ') + ' · strop ' + e.usd + ' USD i ' + e.minutes + ' min po sesiji · sandbox bez tajni; PR tek nakon odobrenja'
          : !mode ? 'traži Anthropic pristup' : e.enabled ? 'upiši barem jedan repozitorij pod Postavke alata → Repozitoriji za izvršenje' : 'isključeno u postavkama alata' };
    })(),
    { name: 'Vercel pregledi (stanje gradnje grane)', optional: true, status: repo.canRead() ? 'ok' : 'missing', detail: repo.canRead() ? 'čita se preko GitHuba; samo čitanje, produkcijski deploy nije moguć' : 'traži GitHub token' },
    later('EOJN i postojeći radari'), later('Google Search Console'),
    later('Telegram / e-mail obavijesti')
  ];
}

function setLimits(input) {
  const ranges = { monthly_usd: [0, 10000], daily_usd: [0, 1000], task_usd: [0.01, 100], debate_rounds: [2, 6], max_parallel: [1, 5],
    max_iterations: [1, 20], max_depth: [0, 3], max_turn_tasks: [1, 30], max_delegations: [0, 5], exec_usd: [0.05, 20], exec_minutes: [2, 120] };
  const out = {};
  for (const [k, [lo, hi]] of Object.entries(ranges)) {
    if (input[k] === undefined || input[k] === '') continue;
    const v = Number(input[k]);
    if (!Number.isFinite(v) || v < lo || v > hi) throw new Error('raspon:' + k);
    out[k] = k.endsWith('_usd') ? v : Math.round(v);
  }
  return out;
}

const TIERS = ['economy', 'standard', 'premium'];

async function action(b, req) {
  switch (b.akcija) {
    case 'posalji': {
      if (typeof b.tekst !== 'string' || !b.tekst.trim() || b.tekst.length > 30000 || !isUuid(b.turn_id)) return [400, { error: 'bad_request' }];
      const r = await engine.submit({ text: b.tekst, turnId: b.turn_id, project: typeof b.projekt === 'string' ? b.projekt : '', oidcToken: req.headers['x-vercel-oidc-token'] });
      return [200, { ok: true, duplicate: Boolean(r && r.duplicate) }];
    }
    case 'radi': {
      const r = await engine.work({ owner: crypto.randomUUID(), deadline: req.started + MAX_MS, oidcToken: req.headers['x-vercel-oidc-token'] });
      return [200, r];
    }
    case 'postavke': {
      let limits;
      try { limits = setLimits(b.limits || {}); } catch (e) { return [400, { error: String(e.message) }]; }
      await count("update settings set value = value || $1, updated_at = now() where key = 'limits'", limits);
      if (typeof b.owner_rules === 'string') {
        // trajne upute vlasnika agentima: običan tekst, ulazi u zajednički dio uputa svakog zadatka
        await count("insert into settings (key, value) values ('owner_rules', $1->'v') on conflict (key) do update set value = excluded.value, updated_at = now()", { v: b.owner_rules.trim().slice(0, 3000) });
      }
      return [200, { ok: true }];
    }
    case 'anthropic_team': {
      if (!anthropicMode()) return [400, { error: 'anthropic_nije_spojen' }];
      // Don't switch providers while old task threads may still be resumed.
      const r = await db.q("with changed as (update agents a set provider = 'anthropic', updated_at = now() where a.provider <> 'anthropic' and not exists (select 1 from tasks t join agents old on old.id=t.agent_id where old.provider <> 'anthropic' and t.status not in ('COMPLETED','FAILED','CANCELLED')) returning id) select jsonb_build_object('changed',(select count(*) from changed),'remaining',(select count(*) from agents where provider <> 'anthropic')-(select count(*) from changed))");
      if (Number(r.remaining)>0) return [409, { error: 'prvo_zavrsi_ili_otkazi_aktivne_zadatke_drugih_providera' }];
      return [200, { ok: true, changed: r.changed }];
    }
    case 'agent': {
      if (!engine.AGENTS.includes(b.id)) return [400, { error: 'bad_request' }];
      const p = { id: b.id };
      if (typeof b.enabled === 'boolean') p.enabled = b.enabled;
      if (b.tiers && typeof b.tiers === 'object') {
        p.tiers = {};
        for (const [k, v] of Object.entries(b.tiers)) if (/^[a-z]{2,12}$/.test(k) && TIERS.includes(v)) p.tiers[k] = v;
      }
      if (b.max_output_tokens !== undefined) {
        const n = Math.round(Number(b.max_output_tokens));
        if (!(n >= 200 && n <= 32000)) return [400, { error: 'raspon:max_output_tokens' }];
        p.max_output_tokens = n;
      }
      if (b.monthly_budget_usd !== undefined) {
        const n = b.monthly_budget_usd === null || b.monthly_budget_usd === '' ? null : Number(b.monthly_budget_usd);
        if (n !== null && !(n >= 0 && n <= 10000)) return [400, { error: 'raspon:monthly_budget_usd' }];
        p.monthly_budget_usd = n; p.set_budget = true;
      }
      if (typeof b.system_prompt === 'string' && b.system_prompt.trim()) {
        if (b.system_prompt.length > 12000) return [400, { error: 'raspon:system_prompt' }];
        p.system_prompt = b.system_prompt.trim();
      }
      await count(`update agents set enabled = coalesce(($1->>'enabled')::boolean, enabled), tiers = tiers || coalesce($1->'tiers', '{}'::jsonb),
        max_output_tokens = coalesce(($1->>'max_output_tokens')::int, max_output_tokens),
        monthly_budget_usd = case when ($1->>'set_budget')::boolean then ($1->>'monthly_budget_usd')::numeric else monthly_budget_usd end,
        system_prompt = coalesce($1->>'system_prompt', system_prompt), updated_at = now() where id = $1->>'id'`, p);
      return [200, { ok: true }];
    }
    case 'model': {
      const price = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
      const p = { provider: b.provider, tier: b.tier, model: typeof b.model === 'string' ? b.model.trim() : '', effort: b.effort || null,
        input_usd: price(b.input_usd), output_usd: price(b.output_usd), cache_write_usd: price(b.cache_write_usd), cache_read_usd: price(b.cache_read_usd) };
      const bad = !adapters[p.provider] || !TIERS.includes(p.tier) || !/^[A-Za-z0-9._:-]{3,80}$/.test(p.model) ||
        ![null, 'low', 'medium', 'high'].includes(p.effort) ||
        [p.input_usd, p.output_usd, p.cache_write_usd, p.cache_read_usd].some((v) => v === null || !Number.isFinite(v) || v < 0 || v > 1000);
      if (bad) return [400, { error: 'bad_request' }];
      // ručna izmjena briše pravilo o višoj cijeni za dugi kontekst i izvor cijene: vrijede samo dok ih netko svjesno ne promijeni
      await count(`insert into models (provider, tier, model, input_usd, output_usd, cache_write_usd, cache_read_usd, effort, price_source, price_checked_at)
        values ($1->>'provider', $1->>'tier', $1->>'model', ($1->>'input_usd')::numeric, ($1->>'output_usd')::numeric, ($1->>'cache_write_usd')::numeric,
                ($1->>'cache_read_usd')::numeric, $1->>'effort', 'ručni unos', current_date)
        on conflict (provider, tier) do update set model = excluded.model, input_usd = excluded.input_usd, output_usd = excluded.output_usd,
          cache_write_usd = excluded.cache_write_usd, cache_read_usd = excluded.cache_read_usd, effort = excluded.effort,
          long_threshold_tokens = case when models.model = excluded.model then models.long_threshold_tokens end,
          long_input_usd = case when models.model = excluded.model then models.long_input_usd end,
          long_output_usd = case when models.model = excluded.model then models.long_output_usd end,
          long_cache_write_usd = case when models.model = excluded.model then models.long_cache_write_usd end,
          long_cache_read_usd = case when models.model = excluded.model then models.long_cache_read_usd end,
          price_source = excluded.price_source, price_checked_at = excluded.price_checked_at, updated_at = now()`, p);
      return [200, { ok: true }];
    }
    case 'pozadina': {
      if (b.on && (req.headers.host || '') !== 'mangai.hr') return [400, { error: 'samo_produkcija' }];
      try {
        return [200, { ok: true, tick: await db.q("select office.tick_set(($1->>'on')::boolean)", { on: Boolean(b.on) }) }];
      } catch (e) { return [503, { error: 'pozadina_nedostupna' }]; }
    }
    case 'alati': {
      // postavke vanjskih alata: web pretraga i popis repozitorija koje agenti smiju čitati i predlagati izmjene
      const v = {};
      if (typeof b.web_search === 'boolean') v.web_search = b.web_search;
      if (Array.isArray(b.repos)) {
        const list = b.repos.map((r) => String(r).trim()).filter(Boolean);
        if (list.length > 12 || !list.every((r) => repo.REPO.test(r))) return [400, { error: 'bad_request' }];
        v.repos = list;
      }
      // izvršenje (sandbox s terminalom): uključeno/isključeno i repozitoriji koje se smije klonirati; baza znanja nikad
      if (typeof b.exec === 'boolean') v.exec = b.exec;
      if (typeof b.code_write === 'boolean') v.code_write = b.code_write; // false: agenti ne predlažu izmjene koda, samo Markdown u bazi znanja
      if (typeof b.reports === 'boolean') v.reports = b.reports; // čitanje izvještaja zakazanih zadataka
      if (typeof b.web_fetch === 'boolean') v.web_fetch = b.web_fetch; // čitanje cijele web stranice (poslužiteljski alat)
      if (typeof b.pr_auto === 'boolean') v.pr_auto = b.pr_auto; // PR bez odobrenja; spajanje u glavnu granu uvijek ostaje vlasniku
      if (Array.isArray(b.exec_repos)) {
        const list = b.exec_repos.map((r) => String(r).trim()).filter(Boolean);
        const kb = String((await db.q("select to_jsonb(value->>'repo') from settings where key = 'context'")) || '').toLowerCase();
        if (list.length > 12 || !list.every((r) => repo.REPO.test(r))) return [400, { error: 'bad_request' }];
        if (kb && list.some((r) => r.toLowerCase() === kb)) return [400, { error: 'baza_znanja_se_ne_izvrsava' }];
        v.exec_repos = list;
      }
      await count("insert into settings (key, value) values ('tools', $1) on conflict (key) do update set value = settings.value || excluded.value, updated_at = now()", v);
      return [200, { ok: true }];
    }
    case 'obavijesti': {
      // obavijest e-poštom kad nešto čeka odobrenje: ide sa spojenog računa na adresu tog istog računa
      if (typeof b.on !== 'boolean') return [400, { error: 'bad_request' }];
      const v = { on: b.on };
      if (b.svakih !== undefined) { const m = Math.round(Number(b.svakih)); if (!(m >= 5 && m <= 720)) return [400, { error: 'bad_request' }]; v.every_min = m; }
      await count("insert into settings (key, value) values ('notify', $1) on conflict (key) do update set value = settings.value || excluded.value, updated_at = now()", v);
      return [200, { ok: true }];
    }
    case 'spoji': {
      if (!mail.PROVIDERS[b.racun]) return [400, { error: 'bad_request' }];
      try { return [200, { ok: true, url: await mail.connectUrl(b.racun, redirectUri(req)) }]; }
      catch (e) { return [400, { error: e.code === 'not_configured' ? 'nije_podeseno' : 'greska' }]; }
    }
    case 'odspoji': {
      if (!mail.PROVIDERS[b.racun]) return [400, { error: 'bad_request' }];
      await mail.disconnect(b.racun);
      return [200, { ok: true }];
    }
    case 'raspored': {
      // jutarnji pregled: jedan redak rasporeda s naredbom /jutro; vrijeme je lokalno (Europe/Zagreb)
      const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.vrijeme || '')) ? b.vrijeme : '07:00';
      const p = { on: Boolean(b.on), time };
      const n = await count("update schedule set enabled = ($1->>'on')::boolean, local_time = ($1->>'time')::time where command = '/jutro'", p);
      if (!n) await count("insert into schedule (local_time, title, command, enabled) values (($1->>'time')::time, 'Jutarnji pregled pošte i rokova', '/jutro', ($1->>'on')::boolean)", p);
      return [200, { ok: true }];
    }
    case 'izvrsenje': {
      // upravljanje izvršnom sesijom iz sučelja: zaustavi, nastavi (nakon budžeta ili neuspjeha), stanje gradnje pregleda
      const id = Math.round(Number(b.id));
      if (!(id > 0)) return [400, { error: 'bad_request' }];
      const row = await db.q("select to_jsonb(e) from exec_sessions e where e.id = ($1->>'id')::bigint", { id }).catch(() => null);
      if (!row) return [404, { error: 'nema' }];
      const env = { oidcToken: req.headers['x-vercel-oidc-token'] };
      if (b.op === 'stop') return [200, { ok: true, poruka: await engine.stop(String(row.task_id), env) }];
      if (b.op === 'nastavi') return [200, { ok: true, poruka: await engine.retry(String(row.task_id)) }];
      if (b.op === 'pregled') {
        if (!row.pr || !row.pr.branch) return [200, { ok: true, poruka: 'Pull request još nije otvoren (čeka tvoje odobrenje).' }];
        try { return [200, { ok: true, pr: row.pr.url, poruka: ext.previewText(await repo.deployments(row.repo, row.pr.branch), row.pr.branch) }]; }
        catch (e) { return [200, { ok: true, poruka: 'Stanje gradnje nije dostupno: ' + String((e && e.message) || e).slice(0, 160) }]; }
      }
      return [400, { error: 'bad_request' }];
    }
    case 'mozak': {
      // karta drugog mozga (dokumenti baze znanja i veze među njima) ili jedan dokument za čitanje
      const brain = require('./_office/brain');
      if (typeof b.dokument === 'string') { const d = await brain.read(b.dokument); return d.ok ? [200, d] : [d.error === 'bad_path' ? 400 : 404, { error: d.error }]; }
      return [200, await brain.map(b.osvjezi === true)];
    }
    case 'arhiva': {
      // popis poslova (od najnovijeg) za arhivu: pretraga po tekstu, starije stranice preko „before”
      return [200, await engine.archive({ q: typeof b.q === 'string' ? b.q : '', before: typeof b.before === 'string' ? b.before : null, limit: b.limit })];
    }
    case 'tijek': {
      // sve o jednom poslu, o zadnjim zadacima jednog agenta ili o jednom zadatku: zadaci, poruke, trag rada, pozivi
      const r = await engine.flow({ turn_id: b.turn_id, agent: b.agent, task_id: b.task_id });
      return r ? [200, r] : [400, { error: 'bad_request' }];
    }
    case 'kvaliteta': {
      // pregled kvalitete i pamćenja; uz „judge” ili „lessons” prvo sprema postavku (sudac nakon svakog posla, pouke u uputama agenata)
      const set = {};
      if (typeof b.judge === 'boolean') { set.judge = b.judge; if (b.judge) set.since = new Date().toISOString(); }
      if (typeof b.lessons === 'boolean') set.lessons = b.lessons;
      if (Object.keys(set).length) await count("insert into settings (key, value) values ('quality', $1) on conflict (key) do update set value = settings.value || excluded.value, updated_at = now()", set);
      return [200, await engine.quality.overview(await engine.base())];
    }
    case 'ocjena': {
      // vlasnikova ocjena posla: glas 1 (dobro), -1 (loše) ili 0 (ukloni); napomena se po želji pamti kao pouka
      const r = await engine.quality.rate({ turn_id: b.turn_id, glas: b.glas, napomena: typeof b.napomena === 'string' ? b.napomena : '', zapamti: b.zapamti === true, agent: b.agent });
      return r.ok ? [200, r] : [400, { error: r.error }];
    }
    case 'ocijeni': {
      // nova sučeva ocjena jednog posla, odmah (npr. nakon neuspjele ocjene)
      const r = await engine.quality.rejudge(b.turn_id, { deadline: req.started + MAX_MS, oidcToken: req.headers['x-vercel-oidc-token'] }, await engine.base());
      return r ? [200, r] : [400, { error: 'bad_request' }];
    }
    case 'pouka': {
      // pouke: dodaj (tekst, agent), izmijeni, uključi ili isključi (enabled), obriši (obrisi)
      const r = await engine.quality.lesson(b);
      return r.ok ? [200, r] : [400, { error: r.error }];
    }
    case 'leadovi': {
      // tablica leadova za sučelje: filtri po proizvodu, statusu i tekstu; ready:false dok dopuna baze nije pokrenuta
      try {
        const r = await leads.list({ product: b.proizvod, status: b.status, q: b.q, limit: 60, offset: b.od });
        return [200, Object.assign({ ready: true, statuses: leads.STATUS, labels: leads.STATUS_HR }, r)];
      } catch (e) { if (leads.missing(e)) return [200, { ready: false }]; throw e; }
    }
    case 'leadovi_web': {
      // kartica „Leadovi”: leadovi iz savjetnika (proizvod web) s razgovorom, branšom i nacrtom prve poruke
      try {
        const r = await leads.webList();
        return [200, Object.assign({ ready: true, flow: leads.WEB_FLOW, labels: leads.WEB_HR }, r)];
      } catch (e) { if (leads.missing(e)) return [200, { ready: false }]; throw e; }
    }
    case 'savjetnik': {
      // razgovori bez kontakta po branšama i analitika savjetnika (prije na /admin)
      return [200, await savjetnik.overview(b.dana)];
    }
    case 'lead': {
      // vlasnikova promjena statusa, bilješke ili branše; vidjeno: true samo označi da je lead otvoren
      const r = await leads.update({ id: b.id, status: b.status, note: typeof b.biljeska === 'string' ? b.biljeska : undefined, industry: b.bransa, seen: b.vidjeno === true, by: 'user' });
      return r.ok ? [200, r] : [400, { error: r.error }];
    }
    case 'uskladi': {
      // rezervacije poziva nepoznatog ishoda: nakon provjere u konzoli pružatelja oslobađaju se ručno
      const n = await count("update calls set status = 'failed', cost_usd = 0, error = coalesce(error, '') || ' (ručno usklađeno)' where status = 'uncertain'", {});
      return [200, { ok: true, released: n }];
    }
    case 'provjera': {
      // provjera pristupa bez troška tokena: popis modela kod pružatelja i dohvat indeksa baze znanja
      const out = { anthropic: { mode: anthropicMode() }, github: {} };
      const base = await engine.base();
      if (out.anthropic.mode) {
        try {
          const ids = await adapters.anthropic.listModels({ oidcToken: req.headers['x-vercel-oidc-token'] });
          out.anthropic.ok = true;
          out.anthropic.models = base.models.filter((m) => m.provider === 'anthropic').map((m) => ({ tier: m.tier, model: m.model, available: ids.includes(m.model) }));
        } catch (e) { out.anthropic.ok = false; out.anthropic.error = e.code + (e.status ? ' ' + e.status : ''); }
      }
      const ix = await context.index(true);
      out.github = { status: ix.status, files: ix.files.length, commit: ix.commit, repo: ix.cfg.repo || null, error: ix.error || null,
        hint: ix.hint || (ix.error && context.WHY[ix.error]) || null,
        core_missing: (ix.cfg.core || []).filter((p) => !ix.files.some((f) => f.path === p)) };
      out.mail = mail.status(base.vault);
      const av = ext.available(base);
      out.repos = repo.canRead() ? await repo.probe(av.repos) : [];
      out.agents = base.agents.map(a => ({ id: a.id, name: a.name, enabled: a.enabled, provider: a.provider }));
      out.capabilities = engine.capabilities(base).map((c) => ({ id: c.id, name: c.name, on: c.list.filter((x) => x.on).map((x) => x.name), off: c.list.filter((x) => !x.on).map((x) => x.name + (x.detail ? ' (' + x.detail + ')' : '')) }));
      return [200, out];
    }
    default:
      return [400, { error: 'bad_request' }];
  }
}

/** Adresa na koju se pružatelj vraća nakon prijave: ova ista funkcija na domeni s koje je spajanje pokrenuto. */
function redirectUri(req) {
  const host = String(req.headers.host || '');
  const ok = ['mangai.hr', 'www.mangai.hr', E.VERCEL_URL, E.VERCEL_BRANCH_URL].filter(Boolean).includes(host);
  return 'https://' + (ok ? host : 'mangai.hr') + '/api/admin/office';
}

/** Posao nakon odgovora (Vercel Fluid): ako okruženje to ne podržava, vraća false i posao se odradi prije odgovora. */
function background(promise) {
  try {
    const rc = globalThis[Symbol.for('@vercel/request-context')];
    const c = rc && rc.get && rc.get();
    if (c && typeof c.waitUntil === 'function') { c.waitUntil(promise); return true; }
  } catch (e) { /* bez konteksta zahtjeva */ }
  return false;
}

/** Broj radnih traka jednog otkucaja: prati postavku max_parallel (1 do 5); bez postavke dvije. */
const lanes = (limits) => Math.max(1, Math.min(5, Math.round(Number(limits && limits.max_parallel)) || 2));

async function drain(req) {
  const owner = crypto.randomUUID(); let n = 0;
  const loop = async () => {
    while (req.started + MAX_MS - Date.now() > 45000) {
      const r = await engine.work({ owner: owner + ':' + n, deadline: req.started + MAX_MS, oidcToken: req.headers['x-vercel-oidc-token'] });
      if (!r.worked) break;
      n++;
    }
  };
  // Broj radnih traka prati postavku max_parallel (baza je ionako ograničava); prije su bile uvijek dvije, pa veća postavka nije imala učinka.
  const b = await engine.base().catch(() => null);
  await Promise.all(Array.from({ length: lanes(b && b.limits) }, () => loop()));
  return n;
}

module.exports = async function handler(req, res) {
  req.started = Date.now();
  try {
    // pozadinski otkucaj: nema kolačića ni Origina; vrijedi samo token koji je baza sama generirala
    const tick = req.headers['x-office-tick'];
    if (req.method === 'POST' && typeof tick === 'string') {
      if (!db.ready() || tick.length < 32 || tick.length > 128) return send(res, 401, { error: 'prijava' });
      let ok = false;
      try { ok = await db.q("select to_jsonb(office.tick_check($1->>'t'))", { t: tick }); } catch (e) { ok = false; }
      if (ok !== true) return send(res, 401, { error: 'prijava' });
      const job = engine.due().catch(() => 0).then(() => drain(req)).catch((e) => console.error('office: otkucaj', e && e.message)).then(() => engine.notifyPending()).catch((e) => console.error('office: obavijest', e && e.message));
      if (!background(job)) await job;
      return send(res, 202, { ok: true });
    }

    if (req.method === 'GET' && /[?&]state=/.test(req.url || '') && db.ready()) {
      const q = new URL(req.url, 'https://mangai.hr').searchParams;
      let msg = 'spojeno';
      try {
        if (q.get('error') || !q.get('code')) throw new mail.MailError('denied', 'Prijava je prekinuta ili odbijena.');
        await mail.finishConnect(q.get('state'), q.get('code'), redirectUri(req), q.get('accounts-server'));
      } catch (e) { console.error('office: spajanje pošte:', e && e.code, e && e.message); msg = 'greska:' + String((e && e.message) || 'nepoznato').slice(0, 220); }
      res.statusCode = 302;
      res.setHeader('Location', '/admin/office/#veze=' + encodeURIComponent(msg));
      res.setHeader('Cache-Control', 'private, no-store');
      return res.end();
    }

    if (!authorized(req)) {
      // prije prvog uparivanja baze: otisak (sha256 tokena) nije tajna i služi samo da se upiše u bazu
      if (req.method === 'GET' && /[?&]otisak=1(&|$)/.test(req.url || '') && db.ready()) {
        try { await db.q('select to_jsonb(1)'); } catch (e) {
          if (e.code === 'unpaired') return send(res, 409, { error: 'baza_nije_uparena', otisak: db.fingerprint() });
        }
      }
      return send(res, 401, { error: 'prijava' });
    }
    if (!['GET', 'POST'].includes(req.method)) return send(res, 405, { error: 'method' });
    if (req.method === 'POST' && !sameOrigin(req)) return send(res, 403, { error: 'origin' });
    if (!db.ready()) return send(res, 503, { error: 'baza_nije_postavljena' });

    if (req.method === 'GET') {
      const since = Number(new URL(req.url, 'https://mangai.hr').searchParams.get('od')) || 0;
      // indeks baze znanja se osvježava i uz pregled stanja, pa se problem s tokenom vidi odmah, a ne tek u odgovoru agenta
      try { await context.index(); } catch (e) { /* stanje se vidi u context_status */ }
      try { await engine.due(); } catch (e) { /* raspored nije nužan za prikaz */ }
      const s = await engine.state(since);
      s.mail = mail.status(s.vault);
      const kbRepo = (s.context && s.context.repo) || '';
      // stvarne ovlasti svakog agenta, izvedene iz istog koda koji agentu sastavlja popis alata
      s.capabilities = engine.capabilities(Object.assign({}, s, { context_repo: kbRepo })).map((c) => ({ id: c.id, list: c.list }));
      delete s.vault;
      s.integrations = integrations(s.context_status, { mail: s.mail, tools: s.tools, limits: s.limits, context_repo: kbRepo, exec_ready: s.exec_ready });
      // izvršna sesija bez živog zadatka ne smije ostati raditi: čistač nakon odgovora
      if ((s.exec || []).some((e) => ['starting', 'running', 'stopping'].includes(e.status))) {
        const job = exec.reap({ oidcToken: req.headers['x-vercel-oidc-token'] }).catch(() => 0);
        if (!background(job)) await job;
      }
      s.github_write = repo.canWrite();
      try { s.tick = await db.q('select office.tick_status()'); } catch (e) { s.tick = { available: false }; }
      s.production = (req.headers.host || '') === 'mangai.hr';
      return send(res, 200, s);
    }

    let b;
    try { b = await readBody(req); } catch (e) { return send(res, 400, { error: 'bad_request' }); }
    if (!b || typeof b.akcija !== 'string') return send(res, 400, { error: 'bad_request' });
    const [status, data] = await action(b, req);
    return send(res, status, data);
  } catch (e) {
    const code = e && e.code;
    if (code === 'unpaired') return send(res, 503, { error: 'baza_nije_uparena', otisak: authorized(req) ? db.fingerprint() : undefined });
    if (code === 'forbidden') return send(res, 503, { error: 'baza_odbila_token' });
    if (code === 'missing') return send(res, 503, { error: 'baza_nije_pripremljena' });
    console.error('office:', code || '', e && e.message, e && e.detail);
    return send(res, 500, { error: 'greska' });
  }
};

module.exports.lanes = lanes;
