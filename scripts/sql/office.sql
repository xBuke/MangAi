-- MangAI Office — operativna memorija (razgovori, zadaci, odobrenja, potrošnja, postavke).
--
-- Sve živi u privatnoj shemi `office`; izvana je dostupna jedna jedina funkcija,
-- public.office_api(p_token, p_sql, p_params). Ona provjeri token (u bazi je samo sha256) i
-- izvrši upit s pravima uloge `office_app`, koja vidi isključivo shemu `office`.
-- Postojeće tablice (Podrum, skener, savjetnik) se ne diraju i ulozi office_app nisu dostupne.
--
-- Skripta je idempotentna. Generički kod: bez poslovnog konteksta, promptova i tajni.

begin;

create schema if not exists office;
revoke all on schema office from public;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'office_app') then
    create role office_app nologin;
  end if;
end $$;
grant office_app to current_user;
grant usage, create on schema office to office_app;

-- ---------------------------------------------------------------- tablice

-- tajni podaci sustava (sha256 pristupnog tokena, token otkucaja); office_app im NEMA pristup
create table if not exists office.private (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists office.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists office.agents (
  id text primary key,
  name text not null,
  role text not null,
  color text not null default '#888888',
  system_prompt text not null,
  provider text not null default 'anthropic',
  tiers jsonb not null default '{}'::jsonb,          -- vrsta zadatka -> razina modela
  context_paths text[] not null default '{}',        -- dokumenti koje agent uvijek dobije
  monthly_budget_usd numeric check (monthly_budget_usd is null or monthly_budget_usd >= 0),
  max_output_tokens int not null default 4000 check (max_output_tokens between 200 and 32000),
  enabled boolean not null default true,
  sort int not null default 0,
  updated_at timestamptz not null default now()
);

-- model po pružatelju i razini; cijene u USD za milijun tokena, upisane prema službenom cjeniku
create table if not exists office.models (
  provider text not null,
  tier text not null check (tier in ('economy', 'standard', 'premium')),
  model text not null,
  input_usd numeric not null check (input_usd >= 0),
  output_usd numeric not null check (output_usd >= 0),
  cache_write_usd numeric not null check (cache_write_usd >= 0),
  cache_read_usd numeric not null check (cache_read_usd >= 0),
  long_threshold_tokens int,                          -- npr. viša cijena iznad N ulaznih tokena
  long_input_usd numeric, long_output_usd numeric, long_cache_write_usd numeric, long_cache_read_usd numeric,
  tool_search_usd numeric not null default 0,         -- cijena jedne web pretrage (ako je alat uključen)
  effort text check (effort is null or effort in ('low', 'medium', 'high')),
  price_source text,
  price_checked_at date,
  updated_at timestamptz not null default now(),
  primary key (provider, tier)
);

create table if not exists office.tasks (
  id bigint generated always as identity primary key,
  turn_id uuid not null,
  parent_id bigint references office.tasks(id),
  depth int not null default 0,
  title text not null,
  description text not null default '',
  project text not null default 'Općenito',
  agent_id text not null references office.agents(id),
  kind text not null default 'chat',
  priority int not null default 3 check (priority between 1 and 5),
  status text not null default 'QUEUED' check (status in (
    'BACKLOG', 'QUEUED', 'IN_PROGRESS', 'WAITING_FOR_AGENT', 'WAITING_FOR_APPROVAL',
    'BLOCKED', 'REVIEW', 'COMPLETED', 'FAILED', 'CANCELLED')),
  depends_on bigint[] not null default '{}',
  est_cost_usd numeric,
  actual_cost_usd numeric not null default 0,
  started_at timestamptz,
  finished_at timestamptz,
  result text,
  links jsonb not null default '[]'::jsonb,           -- korišteni dokumenti, commitovi, datoteke
  approvals jsonb not null default '[]'::jsonb,       -- id-evi traženih odobrenja
  state jsonb not null default '{}'::jsonb,           -- nit razgovora za nastavak, brojači
  attempts int not null default 0,
  max_attempts int not null default 2,
  iterations int not null default 0,
  not_before timestamptz,
  lease_owner text,
  lease_until timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tasks_status_idx on office.tasks (status, priority, id);
create index if not exists tasks_turn_idx on office.tasks (turn_id);
create index if not exists tasks_parent_idx on office.tasks (parent_id);

create table if not exists office.calls (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  model text not null,
  agent_id text,
  task_id bigint references office.tasks(id),
  project text,
  input_tokens bigint, output_tokens bigint, cache_write_tokens bigint, cache_read_tokens bigint,
  tool_cost_usd numeric not null default 0,
  reserved_usd numeric not null check (reserved_usd >= 0),
  cost_usd numeric check (cost_usd >= 0),
  duration_ms int,
  status text not null default 'reserved' check (status in ('reserved', 'done', 'failed', 'uncertain')),
  request_id text,
  context jsonb not null default '{}'::jsonb,         -- commit baze znanja i korišteni dokumenti
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists calls_created_idx on office.calls (created_at);
create index if not exists calls_task_idx on office.calls (task_id);

create table if not exists office.messages (
  id bigint generated always as identity primary key,
  turn_id uuid not null,
  author text not null,                               -- 'user' | 'system' | id agenta
  kind text not null default 'chat',
  to_agents text[] not null default '{}',
  content text not null,
  task_id bigint references office.tasks(id),
  call_id uuid references office.calls(id),           -- poruka agenta uvijek nosi stvarni API poziv
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create unique index if not exists messages_user_turn_idx on office.messages (turn_id) where author = 'user';
create index if not exists messages_turn_idx on office.messages (turn_id);

create table if not exists office.approvals (
  id bigint generated always as identity primary key,
  task_id bigint references office.tasks(id),
  agent_id text,
  action text not null,
  level text not null default 'APPROVAL_REQUIRED',
  details text not null default '',
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create table if not exists office.context_cache (
  path text primary key,
  blob_sha text not null,
  commit_sha text,
  content text not null,
  bytes int not null,
  fetched_at timestamptz not null default now()
);

create table if not exists office.schedule (
  id int generated always as identity primary key,
  local_time time not null,
  tz text not null default 'Europe/Zagreb',
  title text not null,
  command text not null,
  enabled boolean not null default false,
  last_run timestamptz
);
-- days: dani u tjednu kad se redak pokreće, ISO brojevi (1 = ponedjeljak … 7 = nedjelja), npr. '1,2,3,4,5'; null = svaki dan
alter table office.schedule add column if not exists days text check (days is null or days ~ '^[1-7](,[1-7])*$');

-- izvršne sesije: izolirano okruženje s terminalom i repozitorijem (trenutačno Claude Managed Agents) vezano uz jedan zadatak
-- jedan zadatak = najviše jedna sesija (unique task_id): isti zadatak ne može pokrenuti dvije
create table if not exists office.exec_sessions (
  id bigint generated always as identity primary key,
  task_id bigint not null unique references office.tasks(id),
  agent_id text,
  provider text not null default 'managed',
  call_id uuid references office.calls(id),            -- trenutačna rezervacija budžeta
  session_id text,                                     -- oznaka sesije kod pružatelja
  title text not null unique,                          -- jedinstveni naslov: po njemu se sesija pronalazi ako ishod pokretanja nije poznat
  repo text not null,
  base_ref text,
  model text,
  status text not null default 'starting' check (status in (
    'starting', 'running', 'budget', 'stopping', 'done', 'failed', 'stopped')),
  stop_reason text,
  budget_usd numeric not null check (budget_usd > 0),  -- strop potrošnje postavljen i kod pružatelja
  max_minutes int not null check (max_minutes > 0),
  seen int not null default 0,                         -- koliko je događaja sesije već prikazano u razgovoru
  flags jsonb not null default '{}'::jsonb,
  usage jsonb not null default '{}'::jsonb,            -- zadnja poznata potrošnja prema pružatelju (tokeni, keš, runtime, pretrage)
  cost_usd numeric not null default 0,                 -- zadnji poznati trošak sesije po cjeniku pružatelja
  settled_usd numeric not null default 0,              -- dio troška koji je već proknjižen u office.calls
  result jsonb,
  pr jsonb,
  error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  deadline_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists exec_sessions_status_idx on office.exec_sessions (status);

-- trag rada: koraci svakog zadatka redom kojim su nastali (što je agent dobio, što je mislio, koje je alate zvao i što su
-- vratili, kome se obratio, što je odgovorio). Služi samo prikazu (karta, tok rada, arhiva): rad ureda o njemu ne ovisi.
create table if not exists office.trace (
  id bigint generated always as identity primary key,
  task_id bigint not null references office.tasks(id),
  turn_id uuid not null,
  agent_id text,
  call_id uuid,                                        -- poziv modelu iz kojeg je korak nastao (ako jest)
  kind text not null,                                  -- start | resume | call | think | say | tool | ask | exec | approval | done | error
  title text not null default '',
  body text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists trace_task_idx on office.trace (task_id, id);
create index if not exists trace_turn_idx on office.trace (turn_id, id);
create index if not exists tasks_created_idx on office.tasks (created_at);

-- kvaliteta: ocjena svakog posla. Jedan redak po poslu i izvoru: automatski sudac (score 1–5, mjerila, obrazloženje, sažetak posla)
-- i vlasnik (vote: 1 dobro, -1 loše, uz napomenu). Sažetak posla je i pamćenje ureda o tom poslu.
create table if not exists office.reviews (
  id bigint generated always as identity primary key,
  turn_id uuid not null,
  source text not null check (source in ('judge', 'owner')),
  score int check (score between 1 and 5),
  vote int check (vote in (-1, 1)),
  verdict text,
  criteria jsonb not null default '{}'::jsonb,
  summary text,
  note text,
  call_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (turn_id, source)
);
create index if not exists reviews_created_idx on office.reviews (created_at);

-- pamćenje: pouke koje agenti dobivaju uz svaki budući zadatak (agent_id null = svi). Izvor: vlasnik ili sudac.
-- Sučeva pouka koju vlasnik obriše ostaje skrivena (hidden), da je sudac ne bi ponovno predložio.
create table if not exists office.lessons (
  id bigint generated always as identity primary key,
  agent_id text,
  text text not null,
  source text not null check (source in ('judge', 'owner')),
  turn_id uuid,
  enabled boolean not null default true,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- leadovi: jedna tablica za sve proizvode; vide je vlasnik (sučelje) i agenti (alati leadovi_popis, lead_azuriraj, lead_dodaj).
-- ext_key je stabilan ključ iz izvora (npr. matični broj iz registra) za uvoz bez duplikata; history bilježi tko je što promijenio.
create table if not exists office.leads (
  id bigint generated always as identity primary key,
  product text not null check (product ~ '^[a-z0-9][a-z0-9-]{1,29}$'),
  ext_key text,
  name text not null,
  country text not null default 'HR' check (country ~ '^[A-Z]{2}$'),
  region text,
  place text,
  email text,
  channel text not null default 'mail' check (channel in ('mail', 'pismo', 'telefon', 'obrazac', 'drugo')),
  legal_form text,
  status text not null default 'novo' check (status in ('novo', 'spreman', 'poslano', 'odgovorio', 'proba', 'kupac', 'ne', 'ne_sada', 'odjava', 'preskoci')),
  score text check (score in ('vruce', 'toplo', 'hladno')),
  source text,
  note text,
  sent_at date,
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists leads_ext_key on office.leads (product, ext_key) where ext_key is not null;
create index if not exists leads_pick on office.leads (product, status, id);
create index if not exists leads_email on office.leads (lower(email)) where email is not null;

-- izvještaji izvana: sažeci koje zakazani zadaci izvan ureda upisuju nakon svakog pokretanja; ured ih samo čita (alat izvjestaji, jutarnji pregled).
create table if not exists office.reports (
  id bigint generated always as identity primary key,
  source text not null check (source ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  title text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists reports_recent on office.reports (created_at desc, id desc);

-- ---------------------------------------------------------------- prava

alter table office.private enable row level security;
alter table office.settings enable row level security;
alter table office.agents enable row level security;
alter table office.models enable row level security;
alter table office.tasks enable row level security;
alter table office.calls enable row level security;
alter table office.messages enable row level security;
alter table office.approvals enable row level security;
alter table office.context_cache enable row level security;
alter table office.schedule enable row level security;
alter table office.exec_sessions enable row level security;
alter table office.trace enable row level security;
alter table office.reviews enable row level security;
alter table office.lessons enable row level security;
alter table office.leads enable row level security;
alter table office.reports enable row level security;

do $$ declare t text; begin
  foreach t in array array['settings', 'agents', 'models', 'tasks', 'calls', 'messages', 'approvals', 'context_cache', 'schedule', 'exec_sessions', 'trace', 'reviews', 'lessons', 'leads', 'reports'] loop
    execute format('revoke all on office.%I from public', t);
    execute format('grant select, insert, update, delete on office.%I to office_app', t);
    execute format('drop policy if exists office_app_all on office.%I', t);
    execute format('create policy office_app_all on office.%I for all to office_app using (true) with check (true)', t);
  end loop;
end $$;
revoke all on office.private from public, office_app;

insert into office.settings (key, value) values
  ('limits', '{"monthly_usd": 100, "daily_usd": 5, "task_usd": 2, "debate_rounds": 3, "max_parallel": 2,
               "max_iterations": 4, "max_depth": 2, "max_turn_tasks": 12, "max_delegations": 2, "tz": "Europe/Zagreb"}'::jsonb),
  ('paused', 'false'::jsonb),
  ('alerts', '{}'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------- funkcije (rade s pravima pozivatelja = office_app)

-- zbroj potrošnje: završeni pozivi po stvarnom trošku, otvoreni i neizvjesni po rezervaciji
create or replace function office.spent(p_from timestamptz, p_agent text default null, p_task bigint default null)
returns numeric language sql stable set search_path = office, pg_temp as $$
  select coalesce(sum(case when status in ('done', 'failed') then coalesce(cost_usd, 0) else reserved_usd end), 0)
    from calls
   where (p_from is null or created_at >= p_from)
     and (p_agent is null or agent_id = p_agent)
     and (p_task is null or task_id = p_task);
$$;

-- atomska rezervacija budžeta prije API poziva (dva paralelna agenta ne mogu zajedno probiti limit)
create or replace function office.reserve(p jsonb) returns jsonb
language plpgsql set search_path = office, pg_temp as $$
declare
  lim jsonb; tz text; d0 timestamptz; m0 timestamptz;
  v_res numeric := (p->>'reserve_usd')::numeric;
  v_task bigint := (p->>'task_id')::bigint;
  v_agent text := p->>'agent';
  a_lim numeric; used numeric; v_id uuid;
begin
  if v_res is null or v_res <= 0 then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  perform pg_advisory_xact_lock(7701, 1);
  -- rezervacije bez ishoda starije od 20 min: poziv je prekinut, ishod nepoznat (rezervacija ostaje uračunata)
  -- (rezervacija žive izvršne sesije traje koliko i sesija: nju zatvara izvršni sloj stvarnim troškom)
  update calls set status = 'uncertain', finished_at = now(), error = coalesce(error, 'bez potvrde ishoda')
   where status = 'reserved' and created_at < now() - interval '20 minutes'
     and not exists (select 1 from exec_sessions e where e.call_id = calls.id and e.status in ('starting', 'running', 'stopping'));
  select value into lim from settings where key = 'limits';
  tz := coalesce(lim->>'tz', 'Europe/Zagreb');
  d0 := date_trunc('day', now() at time zone tz) at time zone tz;
  m0 := date_trunc('month', now() at time zone tz) at time zone tz;

  if v_task is not null and (lim->>'task_usd') is not null then
    used := office.spent(null, null, v_task);
    if used + v_res > (lim->>'task_usd')::numeric then
      return jsonb_build_object('ok', false, 'reason', 'task', 'limit', (lim->>'task_usd')::numeric, 'used', used);
    end if;
  end if;
  select monthly_budget_usd into a_lim from agents where id = v_agent;
  if a_lim is not null then
    used := office.spent(m0, v_agent, null);
    if used + v_res > a_lim then
      return jsonb_build_object('ok', false, 'reason', 'agent', 'limit', a_lim, 'used', used);
    end if;
  end if;
  if (lim->>'daily_usd') is not null then
    used := office.spent(d0, null, null);
    if used + v_res > (lim->>'daily_usd')::numeric then
      return jsonb_build_object('ok', false, 'reason', 'daily', 'limit', (lim->>'daily_usd')::numeric, 'used', used);
    end if;
  end if;
  if (lim->>'monthly_usd') is not null then
    used := office.spent(m0, null, null);
    if used + v_res > (lim->>'monthly_usd')::numeric then
      return jsonb_build_object('ok', false, 'reason', 'monthly', 'limit', (lim->>'monthly_usd')::numeric, 'used', used);
    end if;
  end if;

  insert into calls (provider, model, agent_id, task_id, project, reserved_usd, context)
  values (p->>'provider', p->>'model', v_agent, v_task, p->>'project', v_res, coalesce(p->'context', '{}'::jsonb))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'call_id', v_id);
end $$;

-- upis stvarne potrošnje nakon poziva + upozorenja na 50/75/90 % dnevnog i mjesečnog budžeta
create or replace function office.settle(p jsonb) returns jsonb
language plpgsql set search_path = office, pg_temp as $$
declare
  v_call uuid := (p->>'call_id')::uuid;
  v_task bigint; v_turn uuid; lim jsonb; tz text; d0 timestamptz; m0 timestamptz;
  al jsonb; dkey text; mkey text; pct numeric; thr int; lim_v numeric; used numeric;
  done_list jsonb; notes jsonb := '[]'::jsonb; per text;
begin
  update calls set
    status = coalesce(p->>'status', 'done'),
    model = coalesce(p->>'model', model),
    input_tokens = (p->>'input_tokens')::bigint,
    output_tokens = (p->>'output_tokens')::bigint,
    cache_write_tokens = (p->>'cache_write_tokens')::bigint,
    cache_read_tokens = (p->>'cache_read_tokens')::bigint,
    tool_cost_usd = coalesce((p->>'tool_cost_usd')::numeric, 0),
    cost_usd = (p->>'cost_usd')::numeric,
    duration_ms = (p->>'duration_ms')::int,
    request_id = p->>'request_id',
    error = p->>'error',
    finished_at = now()
  where id = v_call and status = 'reserved'
  returning task_id into v_task;
  if not found then return jsonb_build_object('ok', false); end if;

  if v_task is not null then
    update tasks set actual_cost_usd = office.spent(null, null, v_task), updated_at = now() where id = v_task
    returning turn_id into v_turn;
  end if;

  perform pg_advisory_xact_lock(7701, 3);
  select value into lim from settings where key = 'limits';
  select value into al from settings where key = 'alerts';
  al := coalesce(al, '{}'::jsonb);
  tz := coalesce(lim->>'tz', 'Europe/Zagreb');
  d0 := date_trunc('day', now() at time zone tz) at time zone tz;
  m0 := date_trunc('month', now() at time zone tz) at time zone tz;
  dkey := to_char(now() at time zone tz, 'YYYY-MM-DD');
  mkey := to_char(now() at time zone tz, 'YYYY-MM');
  if al->>'d' is distinct from dkey then al := al || jsonb_build_object('d', dkey, 'dt', '[]'::jsonb); end if;
  if al->>'m' is distinct from mkey then al := al || jsonb_build_object('m', mkey, 'mt', '[]'::jsonb); end if;

  foreach per in array array['d', 'm'] loop
    lim_v := case per when 'd' then (lim->>'daily_usd')::numeric else (lim->>'monthly_usd')::numeric end;
    continue when lim_v is null or lim_v <= 0;
    used := office.spent(case per when 'd' then d0 else m0 end, null, null);
    pct := used / lim_v * 100;
    done_list := coalesce(al->(per || 't'), '[]'::jsonb);
    foreach thr in array array[90, 75, 50] loop
      if pct >= thr and not done_list @> to_jsonb(thr) then
        -- upiši sve niže pragove kao javljene i objavi jednu obavijest za najviši
        done_list := (select jsonb_agg(distinct x) from (select jsonb_array_elements(done_list) x
                       union select to_jsonb(t) from unnest(array[50, 75, 90]) t where t <= thr) s);
        insert into messages (turn_id, author, kind, content, task_id, meta)
        values (coalesce(v_turn, gen_random_uuid()), 'system', 'notice',
                format('Upozorenje o budžetu: potrošeno %s %% %s budžeta (%s od %s USD).',
                       thr, case per when 'd' then 'dnevnog' else 'mjesečnog' end, round(used, 4), lim_v),
                v_task, jsonb_build_object('alert', per, 'threshold', thr));
        notes := notes || jsonb_build_object('period', per, 'threshold', thr);
        exit;
      end if;
    end loop;
    al := al || jsonb_build_object(per || 't', done_list);
  end loop;
  update settings set value = al, updated_at = now() where key = 'alerts';
  return jsonb_build_object('ok', true, 'alerts', notes);
end $$;

-- upis zadataka; "key" je privremena oznaka kojom se zadaci iz istog poziva međusobno referenciraju
create or replace function office.add_tasks(p_turn uuid, p_parent bigint, p_depth int, p_tasks jsonb) returns jsonb
language plpgsql set search_path = office, pg_temp as $$
declare t jsonb; keymap jsonb := '{}'::jsonb; v_id bigint; deps bigint[];
begin
  for t in select * from jsonb_array_elements(coalesce(p_tasks, '[]'::jsonb)) loop
    deps := array(select (keymap->>x)::bigint from jsonb_array_elements_text(coalesce(t->'deps', '[]'::jsonb)) x where keymap ? x)
         || array(select x::bigint from jsonb_array_elements_text(coalesce(t->'dep_ids', '[]'::jsonb)) x);
    insert into tasks (turn_id, parent_id, depth, title, description, project, agent_id, kind, priority,
                       depends_on, est_cost_usd, state, max_attempts, status)
    values (p_turn, p_parent, coalesce(p_depth, 0), left(coalesce(t->>'title', 'Zadatak'), 200), coalesce(t->>'description', ''),
            left(coalesce(nullif(t->>'project', ''), 'Općenito'), 80), t->>'agent', coalesce(t->>'kind', 'chat'),
            coalesce((t->>'priority')::int, 3), deps, (t->>'est_cost_usd')::numeric,
            coalesce(t->'state', '{}'::jsonb), coalesce((t->>'max_attempts')::int, 2), coalesce(t->>'status', 'QUEUED'))
    returning id into v_id;
    keymap := keymap || jsonb_build_object(coalesce(t->>'key', v_id::text), v_id);
  end loop;
  return keymap;
end $$;

create or replace function office.add_messages(p_turn uuid, p_task bigint, p_messages jsonb, p_keys jsonb default '{}'::jsonb) returns jsonb
language plpgsql set search_path = office, pg_temp as $$
declare m jsonb; ids jsonb := '[]'::jsonb; v_id bigint;
begin
  for m in select * from jsonb_array_elements(coalesce(p_messages, '[]'::jsonb)) loop
    insert into messages (turn_id, author, kind, to_agents, content, task_id, call_id, meta)
    values (p_turn, m->>'author', coalesce(m->>'kind', 'chat'),
            array(select jsonb_array_elements_text(coalesce(m->'to', '[]'::jsonb))),
            m->>'content',
            coalesce((p_keys->>(m->>'task_key'))::bigint, (m->>'task_id')::bigint, p_task),
            (m->>'call_id')::uuid, coalesce(m->'meta', '{}'::jsonb))
    returning id into v_id;
    ids := ids || to_jsonb(v_id);
  end loop;
  return ids;
end $$;

-- nova poruka vlasnika + zadaci koji iz nje slijede; isti turn_id drugi put ne radi ništa
create or replace function office.post(p jsonb) returns jsonb
language plpgsql set search_path = office, pg_temp as $$
declare v_turn uuid := (p->>'turn_id')::uuid; v_msg bigint; keys jsonb; ids jsonb;
begin
  if p ? 'user_text' then
    insert into messages (turn_id, author, kind, to_agents, content, meta)
    values (v_turn, 'user', 'chat', array(select jsonb_array_elements_text(coalesce(p->'to', '[]'::jsonb))),
            p->>'user_text', coalesce(p->'meta', '{}'::jsonb))
    on conflict do nothing returning id into v_msg;
    if v_msg is null then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  end if;
  keys := office.add_tasks(v_turn, null, 0, p->'tasks');
  ids := office.add_messages(v_turn, null, p->'messages', keys);
  return jsonb_build_object('ok', true, 'keys', keys, 'message_ids', ids, 'user_message_id', v_msg);
end $$;

-- preuzimanje sljedećeg zadatka: jedan radnik po zadatku (zakup), ograničen broj istodobnih
create or replace function office.claim(p jsonb) returns jsonb
language plpgsql set search_path = office, pg_temp as $$
declare
  v_owner text := p->>'owner';
  v_lease int := coalesce((p->>'lease_seconds')::int, 360);
  v_max int; v_running int; v_id bigint; tk tasks%rowtype;
begin
  perform pg_advisory_xact_lock(7701, 2);
  -- istekli zakupi: radnik je nestao; ponovi do max_attempts, zatim FAILED
  update tasks set
    status = case when attempts >= max_attempts then 'FAILED' else 'QUEUED' end,
    error = case when attempts >= max_attempts then 'Radnik nije potvrdio završetak (istekao zakup).' else error end,
    finished_at = case when attempts >= max_attempts then now() else finished_at end,
    lease_owner = null, lease_until = null, updated_at = now()
  where status = 'IN_PROGRESS' and lease_until < now();
  -- zadaci koji čekaju kolege nastavljaju kad su svi traženi odgovori gotovi
  update tasks t set status = 'QUEUED', updated_at = now()
  where t.status in ('WAITING_FOR_AGENT', 'REVIEW')
    and not exists (
      select 1 from tasks c
       where c.id in (select x::bigint from jsonb_array_elements_text(coalesce(t.state->'awaiting', '[]'::jsonb)) x)
         and c.status not in ('COMPLETED', 'FAILED', 'CANCELLED', 'WAITING_FOR_APPROVAL'));

  select coalesce((value->>'max_parallel')::int, 2) into v_max from settings where key = 'limits';
  select count(*) into v_running from tasks where status = 'IN_PROGRESS';
  if v_running >= coalesce(v_max, 2) then return jsonb_build_object('task', null, 'reason', 'parallel'); end if;

  select t.id into v_id from tasks t
   where t.status = 'QUEUED' and (t.not_before is null or t.not_before <= now())
     and not exists (select 1 from tasks d where d.id = any(t.depends_on)
                      and d.status not in ('COMPLETED', 'FAILED', 'CANCELLED', 'WAITING_FOR_APPROVAL'))
   order by t.priority, t.id limit 1 for update skip locked;
  if v_id is null then return jsonb_build_object('task', null, 'reason', 'empty'); end if;

  update tasks set status = 'IN_PROGRESS', started_at = coalesce(started_at, now()), attempts = attempts + 1,
         lease_owner = v_owner, lease_until = now() + make_interval(secs => v_lease), not_before = null, updated_at = now()
   where id = v_id returning * into tk;

  return jsonb_build_object(
    'task', to_jsonb(tk),
    'agent', (select to_jsonb(a) from agents a where a.id = tk.agent_id),
    'deps', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'agent_id', d.agent_id, 'title', d.title, 'kind', d.kind,
                    'status', d.status, 'result', d.result) order by d.id), '[]'::jsonb)
               from tasks d where d.id = any(tk.depends_on)),
    'children', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'agent_id', c.agent_id, 'status', c.status,
                    'result', c.result, 'error', c.error) order by c.id), '[]'::jsonb)
                   from tasks c
                  where c.id in (select x::bigint from jsonb_array_elements_text(coalesce(tk.state->'awaiting', '[]'::jsonb)) x)));
end $$;

-- završetak (ili predaja) zadatka: samo radnik koji drži zakup; upisuje poruke, podzadatke i zahtjeve za odobrenje
create or replace function office.finish(p jsonb) returns jsonb
language plpgsql set search_path = office, pg_temp as $$
declare
  tk tasks%rowtype; v_status text := p->>'status';
  child_keys jsonb := '{}'::jsonb; follow_keys jsonb := '{}'::jsonb; msg_ids jsonb; a jsonb; appr jsonb := '[]'::jsonb; v_id bigint;
  v_state jsonb; v_final boolean;
begin
  select * into tk from tasks where id = (p->>'task_id')::bigint for update;
  if not found or tk.status <> 'IN_PROGRESS' or tk.lease_owner is distinct from (p->>'owner') then
    return jsonb_build_object('ok', false, 'reason', 'lease');
  end if;
  if coalesce((tk.state->>'cancel')::boolean, false) then
    update tasks set status = 'CANCELLED', finished_at = now(), lease_owner = null, lease_until = null, updated_at = now() where id = tk.id;
    return jsonb_build_object('ok', true, 'cancelled', true);
  end if;

  child_keys := office.add_tasks(tk.turn_id, tk.id, tk.depth + 1, p->'children');
  follow_keys := office.add_tasks(tk.turn_id, null, 0, p->'followups');
  msg_ids := office.add_messages(tk.turn_id, tk.id, p->'messages', child_keys || follow_keys);
  for a in select * from jsonb_array_elements(coalesce(p->'approvals', '[]'::jsonb)) loop
    insert into approvals (task_id, agent_id, action, level, details)
    values (tk.id, tk.agent_id, left(a->>'action', 300), coalesce(a->>'level', 'APPROVAL_REQUIRED'), coalesce(a->>'details', ''))
    returning id into v_id;
    appr := appr || to_jsonb(v_id);
  end loop;

  v_state := coalesce(p->'state', tk.state);
  if v_status in ('WAITING_FOR_AGENT', 'REVIEW') then
    v_state := v_state || jsonb_build_object('awaiting', (select coalesce(jsonb_agg(value), '[]'::jsonb) from jsonb_each(child_keys)));
  end if;
  v_final := v_status in ('COMPLETED', 'FAILED', 'CANCELLED', 'WAITING_FOR_APPROVAL', 'BLOCKED');
  update tasks set
    status = v_status,
    result = coalesce(p->>'result', result),
    error = p->>'error',
    state = v_state,
    links = case when p ? 'links' then p->'links' else links end,
    approvals = approvals || appr,
    iterations = coalesce((p->>'iterations')::int, iterations),
    attempts = case when v_status in ('WAITING_FOR_AGENT', 'REVIEW') or (v_status = 'QUEUED' and not coalesce((p->>'count_attempt')::boolean, false)) then 0 else attempts end,
    not_before = case when p ? 'retry_in_seconds' then now() + make_interval(secs => (p->>'retry_in_seconds')::int) else null end,
    finished_at = case when v_final then now() else null end,
    lease_owner = null, lease_until = null, updated_at = now()
  where id = tk.id;
  return jsonb_build_object('ok', true, 'children', child_keys, 'followups', follow_keys, 'message_ids', msg_ids, 'approvals', appr);
end $$;

do $$ declare f text; begin
  foreach f in array array[
    'office.spent(timestamptz, text, bigint)', 'office.reserve(jsonb)', 'office.settle(jsonb)',
    'office.add_tasks(uuid, bigint, int, jsonb)', 'office.add_messages(uuid, bigint, jsonb, jsonb)',
    'office.post(jsonb)', 'office.claim(jsonb)', 'office.finish(jsonb)'] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to office_app', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- ulaz

-- izvršava jedan upit s pravima office_app; upit mora vratiti jednu jsonb vrijednost, parametri su u $1
create or replace function office.exec(p_sql text, p_params jsonb) returns jsonb
language plpgsql security definer set search_path = office, pg_temp as $$
declare r jsonb;
begin
  execute p_sql into r using p_params;
  return r;
end $$;
alter function office.exec(text, jsonb) owner to office_app;
revoke all on function office.exec(text, jsonb) from public;
grant execute on function office.exec(text, jsonb) to current_user;

create or replace function public.office_api(p_token text, p_sql text, p_params jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare h text;
begin
  select value #>> '{}' into h from office.private where key = 'token_hash';
  if h is null then
    raise exception 'office_unpaired' using errcode = 'P0001';
  end if;
  if p_token is null or encode(sha256(convert_to(p_token, 'UTF8')), 'hex') <> h then
    raise exception 'office_forbidden' using errcode = 'P0001';
  end if;
  return office.exec(p_sql, coalesce(p_params, '{}'::jsonb));
end $$;
revoke all on function public.office_api(text, text, jsonb) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant execute on function public.office_api(text, text, jsonb) to anon;
  end if;
end $$;

commit;
