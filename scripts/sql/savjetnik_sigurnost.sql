-- MangAI savjetnik: rate limit, dnevni budžet, potrošnja po razgovoru i čuvanje upita.
-- SAMO DATOTEKA ZA PREGLED: ne primjenjuje se automatski. Pokreće se ručno, jednom, u Supabase projektu
-- u kojem je tablica public.web_chat_upiti (kao i pregled_chat_upita.sql). Skripta je idempotentna.
--
-- Prije prve upotrebe: u public.web_chat_postavke dodati redak 'savjetnik_token_sha256' sa sha256 vrijednošću
-- tokena CHATLOG_TOKEN (sam token ostaje samo na Vercelu), npr.:
--   insert into public.web_chat_postavke (kljuc, vrijednost)
--   values ('savjetnik_token_sha256', encode(extensions.digest('<CHATLOG_TOKEN>', 'sha256'), 'hex'))
--   on conflict (kljuc) do update set vrijednost = excluded.vrijednost;
-- Bez tog retka sve funkcije odbijaju poziv (api/chat.js tada odgovara 503 i ne zove model).
--
-- Sva brojanja su atomarna (insert ... on conflict do update), pa su točna i uz više paralelnih
-- serverless instanci. U memoriji aplikacije se ne drži ništa.

begin;

-- ------------------------------------------------------------ rate limit (fiksni prozor po ključu)
create table if not exists public.savjetnik_rate_limit (
  kljuc text not null,
  prozor_pocetak timestamptz not null,
  broj integer not null default 0,
  primary key (kljuc, prozor_pocetak)
);
alter table public.savjetnik_rate_limit enable row level security;

-- ------------------------------------------------------------ dnevna potrošnja (budžet)
create table if not exists public.savjetnik_potrosnja_dan (
  dan date primary key,
  potroseno_usd numeric(12, 6) not null default 0,
  azurirano timestamptz not null default now()
);
alter table public.savjetnik_potrosnja_dan enable row level security;

-- ------------------------------------------------------------ potrošnja po razgovoru
create table if not exists public.savjetnik_razgovor (
  sesija text primary key,
  upita integer not null default 0,
  ulaz_tokena bigint not null default 0,
  izlaz_tokena bigint not null default 0,
  trosak_usd numeric(12, 6) not null default 0,
  kreirano timestamptz not null default now(),
  azurirano timestamptz not null default now()
);
alter table public.savjetnik_razgovor enable row level security;

-- ------------------------------------------------------------ provjera tokena (isti obrazac kao pregled_chat_upita)
create or replace function public.savjetnik_provjeri_token(p_token text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_token is null or encode(extensions.digest(p_token, 'sha256'), 'hex') is distinct from
     (select vrijednost from public.web_chat_postavke where kljuc = 'savjetnik_token_sha256') then
    raise exception 'nije dopušteno' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.savjetnik_provjeri_token(text) from public, anon;

-- ------------------------------------------------------------ rate limit
create or replace function public.savjetnik_rate_limit(p_token text, p_kljuc text, p_prozor_s integer, p_max integer)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  w integer := greatest(10, least(coalesce(p_prozor_s, 600), 86400));
  pocetak timestamptz;
  n integer;
begin
  perform public.savjetnik_provjeri_token(p_token);
  if p_kljuc is null or length(p_kljuc) > 100 then
    raise exception 'neispravan ključ' using errcode = '22023';
  end if;
  pocetak := to_timestamp(floor(extract(epoch from now()) / w) * w);

  insert into public.savjetnik_rate_limit as r (kljuc, prozor_pocetak, broj)
  values (p_kljuc, pocetak, 1)
  on conflict (kljuc, prozor_pocetak) do update set broj = r.broj + 1
  returning r.broj into n;

  -- povremeno čišćenje starih prozora (jeftino: indeks po primarnom ključu)
  if random() < 0.01 then
    delete from public.savjetnik_rate_limit where prozor_pocetak < now() - interval '2 days';
  end if;

  return json_build_object(
    'dopusteno', n <= p_max,
    'broj', n,
    'ponovi_za_s', greatest(1, ceil(extract(epoch from (pocetak + make_interval(secs => w) - now()))))
  );
end;
$$;

-- ------------------------------------------------------------ dnevni budžet: tvrdo zaustavljanje
create or replace function public.savjetnik_budzet_rezerviraj(p_token text, p_dan date, p_iznos numeric, p_limit numeric)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  ukupno numeric;
begin
  perform public.savjetnik_provjeri_token(p_token);
  if p_iznos is null or p_iznos < 0 or p_limit is null or p_limit <= 0 then
    raise exception 'neispravni parametri' using errcode = '22023';
  end if;
  if p_iznos > p_limit then
    return json_build_object('dopusteno', false, 'potroseno', 0);
  end if;

  insert into public.savjetnik_potrosnja_dan as d (dan, potroseno_usd) values (p_dan, 0)
  on conflict (dan) do nothing;

  -- uvjetno povećanje u jednom izrazu: dva paralelna zahtjeva ne mogu zajedno prijeći limit
  update public.savjetnik_potrosnja_dan as d
     set potroseno_usd = d.potroseno_usd + p_iznos, azurirano = now()
   where d.dan = p_dan and d.potroseno_usd + p_iznos <= p_limit
  returning d.potroseno_usd into ukupno;

  if ukupno is null then
    select potroseno_usd into ukupno from public.savjetnik_potrosnja_dan where dan = p_dan;
    return json_build_object('dopusteno', false, 'potroseno', coalesce(ukupno, 0));
  end if;
  return json_build_object('dopusteno', true, 'potroseno', ukupno);
end;
$$;

create or replace function public.savjetnik_budzet_uskladi(p_token text, p_dan date, p_razlika numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.savjetnik_provjeri_token(p_token);
  insert into public.savjetnik_potrosnja_dan as d (dan, potroseno_usd) values (p_dan, greatest(0, coalesce(p_razlika, 0)))
  on conflict (dan) do update
    set potroseno_usd = greatest(0, d.potroseno_usd + coalesce(p_razlika, 0)), azurirano = now();
end;
$$;

-- ------------------------------------------------------------ potrošnja po razgovoru
create or replace function public.savjetnik_razgovor_stanje(p_token text, p_sesija text)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.savjetnik_razgovor%rowtype;
begin
  perform public.savjetnik_provjeri_token(p_token);
  select * into r from public.savjetnik_razgovor where sesija = p_sesija;
  return json_build_object(
    'upita', coalesce(r.upita, 0), 'ulaz_tokena', coalesce(r.ulaz_tokena, 0),
    'izlaz_tokena', coalesce(r.izlaz_tokena, 0), 'trosak_usd', coalesce(r.trosak_usd, 0)
  );
end;
$$;

create or replace function public.savjetnik_razgovor_zapisi(p_token text, p_sesija text, p_ulaz integer, p_izlaz integer, p_trosak numeric)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.savjetnik_razgovor%rowtype;
begin
  perform public.savjetnik_provjeri_token(p_token);
  if p_sesija is null or length(p_sesija) > 100 then
    raise exception 'neispravna sesija' using errcode = '22023';
  end if;
  insert into public.savjetnik_razgovor as g (sesija, upita, ulaz_tokena, izlaz_tokena, trosak_usd)
  values (p_sesija, 1, greatest(0, coalesce(p_ulaz, 0)), greatest(0, coalesce(p_izlaz, 0)), greatest(0, coalesce(p_trosak, 0)))
  on conflict (sesija) do update set
    upita = g.upita + 1,
    ulaz_tokena = g.ulaz_tokena + greatest(0, coalesce(p_ulaz, 0)),
    izlaz_tokena = g.izlaz_tokena + greatest(0, coalesce(p_izlaz, 0)),
    trosak_usd = g.trosak_usd + greatest(0, coalesce(p_trosak, 0)),
    azurirano = now()
  returning * into r;
  return json_build_object('upita', r.upita, 'ulaz_tokena', r.ulaz_tokena, 'izlaz_tokena', r.izlaz_tokena, 'trosak_usd', r.trosak_usd);
end;
$$;

-- ------------------------------------------------------------ čuvanje upita
-- Briše upite i podatke o razgovorima starije od zadanog broja dana (zadano: CHAT_RETENTION_DAYS u api/_savjetnik/config.js).
-- Nije dostupna anonimnoj ulozi; zove je zakazani posao (pg_cron) ili vlasnik projekta.
create or replace function public.savjetnik_ocisti(p_dana integer default 30)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  d integer := greatest(1, least(coalesce(p_dana, 30), 3650));
  n_upiti bigint;
  n_razgovori bigint;
begin
  delete from public.web_chat_upiti where created_at < now() - make_interval(days => d);
  get diagnostics n_upiti = row_count;
  delete from public.savjetnik_razgovor where azurirano < now() - make_interval(days => d);
  get diagnostics n_razgovori = row_count;
  delete from public.savjetnik_rate_limit where prozor_pocetak < now() - interval '2 days';
  -- analitika i prijedlozi znanja (scripts/sql/savjetnik_analitika.sql) imaju isti rok; tablice ne moraju postojati
  if to_regclass('public.savjetnik_analitika') is not null then
    delete from public.savjetnik_analitika where created_at < now() - make_interval(days => d);
  end if;
  if to_regclass('public.savjetnik_prijedlozi_znanja') is not null then
    delete from public.savjetnik_prijedlozi_znanja where created_at < now() - make_interval(days => d);
  end if;
  return json_build_object('upiti', n_upiti, 'razgovori', n_razgovori, 'dana', d);
end;
$$;
revoke all on function public.savjetnik_ocisti(integer) from public, anon;

-- ------------------------------------------------------------ prava izvršavanja
revoke all on function public.savjetnik_rate_limit(text, text, integer, integer) from public;
revoke all on function public.savjetnik_budzet_rezerviraj(text, date, numeric, numeric) from public;
revoke all on function public.savjetnik_budzet_uskladi(text, date, numeric) from public;
revoke all on function public.savjetnik_razgovor_stanje(text, text) from public;
revoke all on function public.savjetnik_razgovor_zapisi(text, text, integer, integer, numeric) from public;
grant execute on function public.savjetnik_rate_limit(text, text, integer, integer) to anon;
grant execute on function public.savjetnik_budzet_rezerviraj(text, date, numeric, numeric) to anon;
grant execute on function public.savjetnik_budzet_uskladi(text, date, numeric) to anon;
grant execute on function public.savjetnik_razgovor_stanje(text, text) to anon;
grant execute on function public.savjetnik_razgovor_zapisi(text, text, integer, integer, numeric) to anon;

-- ------------------------------------------------------------ zakazano čišćenje (pg_cron, jednom dnevno)
-- Briše upite i podatke o razgovorima starije od 30 dana (isto kao CHAT_RETENTION_DAYS u api/_savjetnik/config.js;
-- ako se on promijeni, promijeniti i broj ovdje). Svaki dan u 03:17 UTC. Idempotentno: stari posao istog naziva se zamjenjuje.
-- pg_cron mora biti uključen u Supabaseu (Database > Extensions). Posao se pokreće tek kad vlasnik primijeni ovu datoteku.
-- Za provjeru: select jobname, schedule, active from cron.job where jobname = 'savjetnik-ocisti';
-- Za zaustavljanje: select cron.unschedule('savjetnik-ocisti');
create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'savjetnik-ocisti';
  perform cron.schedule('savjetnik-ocisti', '17 3 * * *', 'select public.savjetnik_ocisti(30)');
end
$$;

commit;
