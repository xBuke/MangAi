-- MangAI savjetnik: analitika razgovora i red za ručnu provjeru prijedloga znanja.
-- SAMO DATOTEKA ZA PREGLED: ne primjenjuje se automatski i nije primijenjena. Pokreće se ručno, jednom, u Supabase
-- projektu u kojem su već primijenjeni savjetnik_sigurnost.sql i pregled_chat_upita.sql (koriste ga
-- savjetnik_provjeri_token i redak 'citanje_token_sha256' u public.web_chat_postavke). Skripta je idempotentna.
--
-- Tokeni (u bazi je samo sha256; sami tokeni su na Vercelu):
--   zapis analitike i prijedloga  → CHATLOG_TOKEN           (redak 'savjetnik_token_sha256', već postoji)
--   čitanje (samo /api/admin)     → CHATLOG_READ_TOKEN      (redak 'citanje_token_sha256', već postoji)
--   brisanje po roku (ručno)      → CHATLOG_PURGE_TOKEN     (novi redak 'savjetnik_brisanje_token_sha256'):
--     insert into public.web_chat_postavke (kljuc, vrijednost)
--     values ('savjetnik_brisanje_token_sha256', encode(extensions.digest('<CHATLOG_PURGE_TOKEN>', 'sha256'), 'hex'))
--     on conflict (kljuc) do update set vrijednost = excluded.vrijednost;
--
-- Minimizacija: tablica analitike ne sadrži tekst razgovora ni kontakt podatke. Sadrži oznake iz zatvorenih popisa,
-- brojke i hash sesije; jedini slobodan tekst je već redigirano pitanje bez odgovora (do 300 znakova).
-- Stvarni kontakt (vrsta 'kontakt_potvrden') i AI procjena leada (ai_procjena_leada) su zasebna polja.

begin;

create table if not exists public.savjetnik_analitika (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  vrsta text not null check (vrsta in ('pitanje', 'sazetak', 'kontakt_potvrden')),
  sesija text not null,
  jezik text,
  faza text check (faza in ('discovery', 'qualification', 'solution', 'value', 'conversion')),
  industrija text,
  problemi text[] not null default '{}',
  tehnologije text[] not null default '{}',
  tema text,
  neodgovoreno boolean not null default false,
  razlog_neodgovoreno text,
  pitanje_neodgovoreno text check (pitanje_neodgovoreno is null or length(pitanje_neodgovoreno) <= 320),
  ai_procjena_leada text check (ai_procjena_leada in ('nizak', 'srednji', 'kvalificiran')),
  izvor text,
  ulaz_tokena integer not null default 0,
  izlaz_tokena integer not null default 0,
  trosak_usd numeric(12, 6) not null default 0,
  razina_modela text
);
create index if not exists savjetnik_analitika_created_idx on public.savjetnik_analitika (created_at);
alter table public.savjetnik_analitika enable row level security;

-- Red za ručnu provjeru. Status se pri zapisu uvijek postavlja na 'na_cekanju'; promjenu statusa radi samo
-- vlasnik projekta ručno. Nikakav kod ne upisuje u javnu bazu znanja (chat/baza-znanja.json, content/savjetnik).
create table if not exists public.savjetnik_prijedlozi_znanja (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  sesija text,
  jezik text,
  tekst text not null check (length(tekst) <= 320),
  status text not null default 'na_cekanju' check (status in ('na_cekanju', 'odobreno', 'odbijeno')),
  pregledano timestamptz
);
create index if not exists savjetnik_prijedlozi_status_idx on public.savjetnik_prijedlozi_znanja (status, created_at);
alter table public.savjetnik_prijedlozi_znanja enable row level security;

-- ------------------------------------------------------------ zapis analitike
create or replace function public.savjetnik_analitika_zapisi(p_token text, p_red json)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v text := p_red->>'vrsta';
begin
  perform public.savjetnik_provjeri_token(p_token);
  if v is null or v not in ('pitanje', 'sazetak', 'kontakt_potvrden') or coalesce(length(p_red->>'sesija'), 0) not between 1 and 100 then
    raise exception 'neispravan zapis' using errcode = '22023';
  end if;
  insert into public.savjetnik_analitika (
    vrsta, sesija, jezik, faza, industrija, problemi, tehnologije, tema, neodgovoreno, razlog_neodgovoreno,
    pitanje_neodgovoreno, ai_procjena_leada, izvor, ulaz_tokena, izlaz_tokena, trosak_usd, razina_modela
  ) values (
    v, p_red->>'sesija', left(p_red->>'jezik', 5),
    case when p_red->>'faza' in ('discovery', 'qualification', 'solution', 'value', 'conversion') then p_red->>'faza' end,
    left(p_red->>'industrija', 40),
    coalesce(array(select e from json_array_elements_text(coalesce(p_red->'problemi', '[]'::json)) as e where e ~ '^[a-z_]{1,40}$' limit 12), '{}'),
    coalesce(array(select e from json_array_elements_text(coalesce(p_red->'tehnologije', '[]'::json)) as e where e ~ '^[a-z_]{1,40}$' limit 12), '{}'),
    left(p_red->>'tema', 40),
    coalesce((p_red->>'neodgovoreno')::boolean, false), left(p_red->>'razlog_neodgovoreno', 40),
    left(p_red->>'pitanje_neodgovoreno', 320),
    case when p_red->>'ai_procjena_leada' in ('nizak', 'srednji', 'kvalificiran') then p_red->>'ai_procjena_leada' end,
    left(p_red->>'izvor', 40),
    greatest(0, least(coalesce((p_red->>'ulaz_tokena')::integer, 0), 1000000)),
    greatest(0, least(coalesce((p_red->>'izlaz_tokena')::integer, 0), 1000000)),
    greatest(0, least(coalesce((p_red->>'trosak_usd')::numeric, 0), 100)),
    left(p_red->>'razina_modela', 20)
  );
end;
$$;

create or replace function public.savjetnik_prijedlog_znanja_dodaj(p_token text, p_sesija text, p_jezik text, p_tekst text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.savjetnik_provjeri_token(p_token);
  if p_tekst is null or length(trim(p_tekst)) < 5 then
    raise exception 'neispravan prijedlog' using errcode = '22023';
  end if;
  -- ograničenje reda i bez duplikata; status je uvijek 'na_cekanju'
  if (select count(*) from public.savjetnik_prijedlozi_znanja where status = 'na_cekanju') >= 500 then
    return;
  end if;
  if exists (select 1 from public.savjetnik_prijedlozi_znanja where status = 'na_cekanju' and tekst = left(trim(p_tekst), 320)) then
    return;
  end if;
  insert into public.savjetnik_prijedlozi_znanja (sesija, jezik, tekst, status)
  values (left(p_sesija, 100), left(p_jezik, 5), left(trim(p_tekst), 320), 'na_cekanju');
end;
$$;

-- ------------------------------------------------------------ čitanje (samo admin, token za čitanje)
create or replace function public.savjetnik_analitika_pregled(p_token text, p_dana integer default 30)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  d integer := greatest(1, least(coalesce(p_dana, 30), 365));
begin
  if p_token is null or encode(extensions.digest(p_token, 'sha256'), 'hex') is distinct from
     (select vrijednost from public.web_chat_postavke where kljuc = 'citanje_token_sha256') then
    raise exception 'nije dopušteno' using errcode = '42501';
  end if;
  return json_build_object(
    'dana', d,
    'redovi', (
      select coalesce(json_agg(r order by r.vrijeme), '[]'::json) from (
        select created_at as vrijeme, vrsta, sesija, jezik, faza, industrija, problemi, tehnologije, tema, neodgovoreno,
               razlog_neodgovoreno, pitanje_neodgovoreno, ai_procjena_leada, izvor, ulaz_tokena, izlaz_tokena, trosak_usd, razina_modela
        from public.savjetnik_analitika
        where created_at >= now() - make_interval(days => d)
        order by created_at desc
        limit 20000
      ) r
    ),
    'prijedlozi', (
      select coalesce(json_agg(p order by p.created_at desc), '[]'::json) from (
        select id, created_at, jezik, tekst, status
        from public.savjetnik_prijedlozi_znanja
        where status = 'na_cekanju'
        order by created_at desc
        limit 200
      ) p
    )
  );
end;
$$;

-- ------------------------------------------------------------ brisanje po roku (ručno, nikad automatski)
-- Briše analitiku i prijedloge starije od p_dana (zadano: CHAT_RETENTION_DAYS u api/_savjetnik/config.js)
-- i, ako postoji, poziva savjetnik_ocisti za upite i razgovore. Zove se ručno (purgeExpired u analytics-store.js).
create or replace function public.savjetnik_analitika_ocisti(p_token text, p_dana integer default 30)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  d integer := greatest(1, least(coalesce(p_dana, 30), 3650));
  n_analitika bigint;
  n_prijedlozi bigint;
begin
  if p_token is null or encode(extensions.digest(p_token, 'sha256'), 'hex') is distinct from
     (select vrijednost from public.web_chat_postavke where kljuc = 'savjetnik_brisanje_token_sha256') then
    raise exception 'nije dopušteno' using errcode = '42501';
  end if;
  delete from public.savjetnik_analitika where created_at < now() - make_interval(days => d);
  get diagnostics n_analitika = row_count;
  delete from public.savjetnik_prijedlozi_znanja where created_at < now() - make_interval(days => d);
  get diagnostics n_prijedlozi = row_count;
  if to_regprocedure('public.savjetnik_ocisti(integer)') is not null then
    perform public.savjetnik_ocisti(d);
  end if;
  return json_build_object('analitika', n_analitika, 'prijedlozi', n_prijedlozi, 'dana', d);
end;
$$;

-- ------------------------------------------------------------ prava izvršavanja (svaka funkcija traži svoj token)
revoke all on function public.savjetnik_analitika_zapisi(text, json) from public;
revoke all on function public.savjetnik_prijedlog_znanja_dodaj(text, text, text, text) from public;
revoke all on function public.savjetnik_analitika_pregled(text, integer) from public;
revoke all on function public.savjetnik_analitika_ocisti(text, integer) from public;
grant execute on function public.savjetnik_analitika_zapisi(text, json) to anon;
grant execute on function public.savjetnik_prijedlog_znanja_dodaj(text, text, text, text) to anon;
grant execute on function public.savjetnik_analitika_pregled(text, integer) to anon;
grant execute on function public.savjetnik_analitika_ocisti(text, integer) to anon;

commit;
