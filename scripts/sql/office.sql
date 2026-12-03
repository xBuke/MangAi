-- Run once in the intended private Supabase project. No client access.
begin;
create table if not exists public.office_runs (
 id uuid primary key, turn_id uuid not null, provider text not null check(provider in ('anthropic','openai')),
 model text not null, project text not null, prompt text not null, reply text,
 status text not null default 'reserved' check(status in ('reserved','done','uncertain')),
 reserved_usd numeric not null check(reserved_usd>=0), cost_usd numeric check(cost_usd>=0),
 input_tokens bigint, output_tokens bigint, cache_read_tokens bigint, cache_write_tokens bigint,
 provider_request_id text, context_status text, created_at timestamptz not null default now(), finished_at timestamptz,
 unique(turn_id,provider)
);
alter table public.office_runs enable row level security;
revoke all on public.office_runs from public, anon, authenticated;
grant select,insert,update on public.office_runs to service_role;
create index if not exists office_runs_month_idx on public.office_runs(provider,created_at);
create or replace function public.office_reserve(p_id uuid,p_turn uuid,p_provider text,p_model text,p_project text,p_prompt text,p_reserve numeric,p_budget numeric,p_context text)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare used numeric;
begin
 if p_provider not in ('anthropic','openai') or p_reserve<=0 or p_budget<=0 or p_reserve>2 then return false; end if;
 perform pg_advisory_xact_lock(hashtext('office:'||p_provider));
 select coalesce(sum(case when status='done' then coalesce(cost_usd,reserved_usd) else reserved_usd end),0) into used
 from public.office_runs where provider=p_provider and created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC';
 if used+p_reserve>p_budget then return false; end if;
 insert into public.office_runs(id,turn_id,provider,model,project,prompt,reserved_usd,context_status)
 values(p_id,p_turn,p_provider,p_model,p_project,p_prompt,p_reserve,p_context) on conflict(turn_id,provider) do nothing;
 return found;
end $$;
create or replace function public.office_usage()
returns table(provider text, spent_usd numeric, held_usd numeric, completed bigint, input_tokens numeric, output_tokens numeric)
language sql stable security invoker set search_path=public,pg_temp as $$
 select r.provider,coalesce(sum(r.cost_usd) filter(where r.status='done'),0),coalesce(sum(r.reserved_usd) filter(where r.status<>'done'),0),
 count(*) filter(where r.status='done'),coalesce(sum(r.input_tokens),0),coalesce(sum(r.output_tokens),0)
 from public.office_runs r where r.created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC' group by r.provider;
$$;
revoke all on function public.office_reserve(uuid,uuid,text,text,text,text,numeric,numeric,text) from public,anon,authenticated;
revoke all on function public.office_usage() from public,anon,authenticated;
grant execute on function public.office_reserve(uuid,uuid,text,text,text,text,numeric,numeric,text) to service_role;
grant execute on function public.office_usage() to service_role;
commit;
