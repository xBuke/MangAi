-- Leadovi iz savjetnika na mangai.hr (proizvod 'web', kanal 'chat') u postojećoj tablici office.leads.
-- Pokreće se nakon office.sql. Skripta je idempotentna i samo dodaje: postojeći redovi i stupci se ne mijenjaju.
--
-- Nova polja (sva nisu obavezna, pa leadovi iz outreacha ostaju kakvi jesu):
--   contact_name  ime osobe koja je ostavila kontakt
--   phone         mobitel ili telefon
--   contact_how   kako se javiti: poziv | whatsapp | mail
--   contact_when  kada odgovara (tekst posjetitelja, npr. „sutra poslijepodne”)
--   budget        budžet kako ga je posjetitelj rekao (tekst, ne broj)
--   page          stranica s koje je razgovor
--   consent_at    trenutak privole
--   summary       sažetak razgovora (jsonb, polja iz api/_savjetnik/summary.js)
--   conversation  razgovor (jsonb, [{role, content}])
--   industry      branša s fiksnog popisa (api/_savjetnik/lead.js INDUSTRIES); savjetnik je bira, vlasnik ispravlja
--   seen_at       kad je vlasnik prvi put otvorio lead u uredu (brojač neotvorenih)
--   followup      nacrt prve poruke ({kanal, naslov, tekst, at}) koji vlasnik pregleda i pošalje sam
-- Statusi za tijek web-leada: novo → javljeno (javio sam se) → ponuda (ponuda poslana) → kupac (posao) / ne.
--
-- Čuvanje: web-leadovi se brišu 12 mjeseci nakon nastanka, ili 30 dana nakon što dobiju status 'ne' ili 'odjava'
-- (30 dana da slučajan klik u sučelju ne izbriše lead odmah). Posao 'web-leadovi-ocisti' u pg_cronu, jednom dnevno.

begin;

alter table office.leads add column if not exists contact_name text;
alter table office.leads add column if not exists phone text;
alter table office.leads add column if not exists contact_how text;
alter table office.leads add column if not exists contact_when text;
alter table office.leads add column if not exists budget text;
alter table office.leads add column if not exists page text;
alter table office.leads add column if not exists consent_at timestamptz;
alter table office.leads add column if not exists summary jsonb;
alter table office.leads add column if not exists conversation jsonb;
alter table office.leads add column if not exists industry text;
alter table office.leads add column if not exists seen_at timestamptz;
alter table office.leads add column if not exists followup jsonb;

alter table office.leads drop constraint if exists leads_status_check;
alter table office.leads add constraint leads_status_check check (status in ('novo', 'spreman', 'poslano', 'odgovorio', 'proba', 'kupac', 'ne', 'ne_sada', 'odjava', 'preskoci', 'javljeno', 'ponuda'));

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'leads_contact_how_check' and conrelid = 'office.leads'::regclass) then
    alter table office.leads add constraint leads_contact_how_check check (contact_how is null or contact_how in ('poziv', 'whatsapp', 'mail'));
  end if;
end $$;

-- kanal 'chat' uz postojeće
alter table office.leads drop constraint if exists leads_channel_check;
alter table office.leads add constraint leads_channel_check check (channel in ('mail', 'pismo', 'telefon', 'obrazac', 'chat', 'drugo'));

create index if not exists leads_web_new on office.leads (created_at desc) where product = 'web';

create or replace function office.web_leadovi_ocisti() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n bigint;
begin
  delete from office.leads
   where product = 'web'
     and (created_at < now() - interval '12 months'
          or (status in ('ne', 'odjava') and updated_at < now() - interval '30 days'));
  get diagnostics n = row_count;
  return jsonb_build_object('obrisano', n);
end $$;
revoke all on function office.web_leadovi_ocisti() from public;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'web-leadovi-ocisti';
    perform cron.schedule('web-leadovi-ocisti', '17 3 * * *', 'select office.web_leadovi_ocisti()');
  end if;
end $$;

commit;
