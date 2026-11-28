-- Pregled upita savjetnika za mangai.hr/admin (čita /api/admin).
-- Pokreće se jednom u Supabase projektu u kojem je tablica web_chat_upiti.
-- Funkcija vraća samo sažetke i zadnja pitanja, i to samo uz token za čitanje
-- (u bazi je spremljen samo njegov sha256; sam token je na Vercelu kao CHATLOG_READ_TOKEN).

insert into public.web_chat_postavke (kljuc, vrijednost)
values ('citanje_token_sha256', '1899b3560e36e537b52c434875e824e0ac914a4be433694e0a0eaad319db5ae2')
on conflict (kljuc) do update set vrijednost = excluded.vrijednost;

create or replace function public.pregled_chat_upita(p_token text, p_dana integer default 30)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  d integer := greatest(1, least(coalesce(p_dana, 30), 365));
  od timestamptz := now() - make_interval(days => d);
  prije timestamptz := now() - make_interval(days => d * 2);
  danas date := (now() at time zone 'Europe/Zagreb')::date;
begin
  if p_token is null or encode(extensions.digest(p_token, 'sha256'), 'hex') is distinct from
     (select vrijednost from public.web_chat_postavke where kljuc = 'citanje_token_sha256') then
    raise exception 'nije dopušteno' using errcode = '42501';
  end if;

  return json_build_object(
    'dana', d,
    'generirano', now(),
    'kpi', (
      select json_build_object(
        'pitanja', count(*) filter (where vrsta = 'pitanje' and created_at >= od),
        'pitanja_prije', count(*) filter (where vrsta = 'pitanje' and created_at >= prije and created_at < od),
        'razgovori', count(distinct sesija) filter (where vrsta = 'pitanje' and created_at >= od),
        'kontakt_ponuden', count(*) filter (where vrsta = 'pitanje' and kontakt and created_at >= od),
        'kontakt_poslan', count(*) filter (where vrsta = 'kontakt_poslan' and created_at >= od),
        'greske', count(*) filter (where vrsta = 'pitanje' and greska is not null and created_at >= od),
        'prosjek_ms', round(avg(trajanje_ms) filter (where vrsta = 'pitanje' and greska is null and created_at >= od))
      )
      from public.web_chat_upiti
      where created_at >= prije
    ),
    'po_danu', (
      select coalesce(json_agg(json_build_object('dan', to_char(g.dan, 'YYYY-MM-DD'), 'pitanja', g.n) order by g.dan), '[]'::json)
      from (
        select s.dan::date as dan, count(u.id) as n
        from generate_series(danas - (d - 1), danas, interval '1 day') as s(dan)
        left join public.web_chat_upiti u
          on u.vrsta = 'pitanje' and (u.created_at at time zone 'Europe/Zagreb')::date = s.dan::date
        group by s.dan
      ) g
    ),
    'teme', (
      select coalesce(json_agg(json_build_object('tema', t.tema, 'broj', t.n) order by t.n desc, t.tema), '[]'::json)
      from (
        select coalesce(tema, 'ostalo') as tema, count(*) as n
        from public.web_chat_upiti
        where vrsta = 'pitanje' and greska is null and created_at >= od
        group by 1
      ) t
    ),
    'stranice', (
      select coalesce(json_agg(json_build_object('stranica', s.stranica, 'broj', s.n) order by s.n desc, s.stranica), '[]'::json)
      from (
        select coalesce(stranica, '(nepoznato)') as stranica, count(*) as n
        from public.web_chat_upiti
        where vrsta = 'pitanje' and created_at >= od
        group by 1
        order by 2 desc, 1
        limit 15
      ) s
    ),
    'zadnja', (
      select coalesce(json_agg(json_build_object(
        'id', z.id,
        'vrijeme', to_char(z.created_at at time zone 'Europe/Zagreb', 'YYYY-MM-DD HH24:MI'),
        'sesija', z.sesija,
        'jezik', z.jezik,
        'stranica', z.stranica,
        'tema', z.tema,
        'pitanje', z.pitanje,
        'odgovor', z.odgovor,
        'kontakt', z.kontakt,
        'greska', z.greska
      ) order by z.created_at desc), '[]'::json)
      from (
        select * from public.web_chat_upiti
        where vrsta = 'pitanje' and created_at >= od
        order by created_at desc
        limit 200
      ) z
    ),
    'kontakti', (
      select coalesce(json_agg(json_build_object(
        'vrijeme', to_char(k.created_at at time zone 'Europe/Zagreb', 'YYYY-MM-DD HH24:MI'),
        'sesija', k.sesija,
        'stranica', k.stranica
      ) order by k.created_at desc), '[]'::json)
      from (
        select * from public.web_chat_upiti
        where vrsta = 'kontakt_poslan' and created_at >= od
        order by created_at desc
        limit 50
      ) k
    )
  );
end;
$$;

revoke all on function public.pregled_chat_upita(text, integer) from public;
grant execute on function public.pregled_chat_upita(text, integer) to anon;
