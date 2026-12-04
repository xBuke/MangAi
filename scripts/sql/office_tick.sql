-- MangAI Office — pozadinski otkucaj (Supabase: pg_cron + pg_net).
-- Pokreće se nakon office.sql. Dok se u sučelju ne uključi "Pozadinski rad", ništa nije zakazano.
-- Otkucaj zove funkciju na Vercelu samo kad u redu ima posla, pa bez zadataka nema ni poziva ni troška.

begin;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create or replace function office.tick() returns void
language plpgsql security definer set search_path = '' as $$
declare cfg jsonb;
begin
  select value into cfg from office.private where key = 'tick';
  if cfg is null or not coalesce((cfg->>'enabled')::boolean, false) then return; end if;
  if not exists (select 1 from office.tasks
                  where status in ('QUEUED', 'WAITING_FOR_AGENT', 'REVIEW')
                     or (status = 'IN_PROGRESS' and lease_until < now()))
     and not exists (select 1 from office.schedule s
                      where s.enabled and (now() at time zone s.tz)::time >= s.local_time
                        and (s.last_run is null or (s.last_run at time zone s.tz)::date < (now() at time zone s.tz)::date)
                        -- dok je ured pauziran zakazano se ne pokreće, pa ni otkucaj ne zove funkciju svake minute uprazno
                        and coalesce((select value from office.settings where key = 'paused'), 'false'::jsonb) <> 'true'::jsonb) then
    return; -- nema posla ni zakazane aktivnosti kojoj je došlo vrijeme
  end if;
  perform net.http_post(
    url := cfg->>'url',
    body := '{"akcija":"otkucaj"}'::jsonb,
    headers := jsonb_build_object('content-type', 'application/json', 'user-agent', 'MangAI-Office-Tick/1',
                                  'x-office-tick', cfg->>'token'),
    timeout_milliseconds := 8000);
  update office.private set value = value || jsonb_build_object('last', now()), updated_at = now() where key = 'tick';
end $$;

-- uključivanje/isključivanje; adresa je ograničena na produkcijsku funkciju ureda
create or replace function office.tick_set(p_enabled boolean, p_url text default 'https://mangai.hr/api/admin/office') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_token text;
begin
  if p_enabled then
    if p_url !~ '^https://mangai\.hr/api/admin/office$' then
      raise exception 'office_tick_url' using errcode = 'P0001';
    end if;
    v_token := encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex');
    insert into office.private (key, value) values ('tick', jsonb_build_object('enabled', true, 'url', p_url, 'token', v_token))
    on conflict (key) do update set value = excluded.value, updated_at = now();
    perform cron.unschedule(jobid) from cron.job where jobname = 'office-tick';
    perform cron.schedule('office-tick', '* * * * *', 'select office.tick()');
  else
    update office.private set value = jsonb_build_object('enabled', false), updated_at = now() where key = 'tick';
    perform cron.unschedule(jobid) from cron.job where jobname = 'office-tick';
  end if;
  return office.tick_status();
end $$;

create or replace function office.tick_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'available', true,
    'enabled', coalesce((select (value->>'enabled')::boolean from office.private where key = 'tick'), false),
    'last', (select value->>'last' from office.private where key = 'tick'),
    'scheduled', exists (select 1 from cron.job where jobname = 'office-tick'));
$$;

create or replace function office.tick_check(p_token text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value->>'enabled')::boolean and length(coalesce(p_token, '')) >= 32 and value->>'token' = p_token
                     from office.private where key = 'tick'), false);
$$;

revoke all on function office.tick() from public;
revoke all on function office.tick_set(boolean, text) from public;
revoke all on function office.tick_status() from public;
revoke all on function office.tick_check(text) from public;
grant execute on function office.tick_set(boolean, text) to office_app;
grant execute on function office.tick_status() to office_app;
grant execute on function office.tick_check(text) to office_app;

commit;
