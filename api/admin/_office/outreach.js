'use strict';
/**
 * Pravila hladne pošte kao tvrde granice u kodu (vlasnikova odluka 5. 12. 2026.), neovisno o tome što agent napiše ili vlasnik odobri:
 * - najviše N hladnih poruka dnevno po proizvodu (zadano 20), sve do 12:00 po zagrebačkom vremenu
 * - samo pravnim osobama (pravni oblik upisan i nije obrt, OPG ni fizička osoba)
 * - nikad odjavljenima i nikad u isključena mjesta (popis po proizvodu)
 * - kampanja proizvoda stoji dok je zaustavljena (tri povrata pošte ili ijedna pritužba; zaustavlja je vlasnik ili zakazani zadatak)
 * „Hladna” je poruka primatelju koji je u tablici leadova sa statusom novo ili spreman. Odgovor nekome tko nam je pisao nije hladan
 * i na njega se odnosi samo zabrana za odjavljene. Isto vrijedi za lead iz savjetnika na mangai.hr (kanal 'chat'): sam je ostavio
 * kontakt uz privolu i čeka da mu se javimo, pa pravila hladne pošte za njega ne vrijede i ne označava se „poslano”.
 * Postavke: office.settings ključ 'outreach' = { daily, until, excluded: { '*': [...], <proizvod>: [...] }, stop: { <proizvod>: razlog } }.
 */
const db = require('./db');

const TZ = 'Europe/Zagreb';
const DEFAULTS = { daily: 20, until: '12:00',
  excluded: { '*': ['Ploče', 'Opuzen', 'Metković', 'Kula Norinska', 'Slivno', 'Zažablje', 'Pojezerje', 'Gradac', 'Vrgorac'], spiso: ['Metković', 'Ploče', 'Opuzen', 'Gradac'] } };
const NATURAL = /(^|[^a-zčćđšž])(obrt\w*|opg|fizičk\w*|samostaln\w*|s\.\s?p\.?)([^a-zčćđšž]|$)/i;
const PRODUCT = /^[a-z0-9][a-z0-9-]{1,29}$/;
const norm = (s) => String(s || '').replace(/đ/gi, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const missing = (e) => Boolean(e) && (e.code === 'missing' || (/leads/i.test(String(e.detail || '')) && /does not exist/i.test(String(e.detail || ''))));

function rules(cfg) {
  cfg = cfg && typeof cfg === 'object' ? cfg : {};
  const daily = Math.round(Number(cfg.daily));
  return { daily: daily >= 1 && daily <= 200 ? daily : DEFAULTS.daily, until: /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(String(cfg.until || '')) ? cfg.until : DEFAULTS.until,
    excluded: Object.assign({}, DEFAULTS.excluded, cfg.excluded && typeof cfg.excluded === 'object' ? cfg.excluded : {}), stop: cfg.stop && typeof cfg.stop === 'object' ? cfg.stop : {} };
}
const excludedFor = (r, product) => (Array.isArray(r.excluded[product]) ? r.excluded[product] : Array.isArray(r.excluded['*']) ? r.excluded['*'] : []);
const legalPerson = (form) => Boolean(String(form || '').trim()) && !NATURAL.test(String(form));

/**
 * Smije li poruka ovim primateljima van. phase 'draft' (agent priprema nacrt) provjerava ono što se do odobrenja neće promijeniti;
 * phase 'send' (vlasnik je odobrio) dodatno provjerava sat i dnevni broj. Vraća { ok, error?, cold: [id leadova koji time postaju „poslano”] }.
 */
async function check(to, phase) {
  const list = (Array.isArray(to) ? to : []).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  if (!list.length) return { ok: true, cold: [] };
  let s;
  try {
    s = await db.q(`select jsonb_build_object(
      'cfg', (select value from settings where key = 'outreach'),
      'now', to_char(now() at time zone ($1->>'tz'), 'HH24:MI'),
      'rows', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) from (
        select l.id, l.product, l.name, l.place, l.legal_form, l.status, l.channel, lower(l.email) as email,
          (select count(*) from leads d where d.product = l.product and d.sent_at = (now() at time zone ($1->>'tz'))::date) as today
        from leads l where l.email is not null and lower(l.email) in (select jsonb_array_elements_text($1->'to'))) x))`, { to: list, tz: TZ });
  } catch (e) {
    if (missing(e)) return { ok: true, cold: [] };
    throw e;
  }
  const r = rules(s.cfg);
  const no = (error) => ({ ok: false, error, cold: [] });
  const out = s.rows.find((x) => x.status === 'odjava');
  if (out) return no('Primatelj ' + out.email + ' se odjavio i ne smije dobiti nikakvu poruku (lead id ' + out.id + ').');
  const cold = s.rows.filter((x) => (x.status === 'novo' || x.status === 'spreman') && x.channel !== 'chat');
  const perProduct = {};
  for (const x of cold) {
    const where = 'lead id ' + x.id + ', ' + x.name;
    if (r.stop[x.product]) return no('Kampanja za ' + x.product + ' je zaustavljena: ' + String(r.stop[x.product]).slice(0, 200) + '. Nastavak određuje vlasnik naredbom /kampanja ' + x.product + ' nastavi.');
    if (!legalPerson(x.legal_form)) return no('Hladna pošta ide samo pravnim osobama (' + where + '): pravni oblik ' + (x.legal_form ? '„' + x.legal_form + '” je fizička osoba' : 'nije upisan, pa se ne može provjeriti') + '.');
    if (excludedFor(r, x.product).some((p) => norm(p) === norm(x.place))) return no('Mjesto ' + x.place + ' je na popisu isključenih područja za ' + x.product + ' (' + where + ').');
    perProduct[x.product] = perProduct[x.product] || { n: 0, today: Number(x.today) || 0 };
    perProduct[x.product].n++;
  }
  if (phase === 'send' && cold.length) {
    if (s.now >= r.until) return no('Hladna pošta šalje se samo do ' + r.until + ' (sada je ' + s.now + '). Odobri je sutra ujutro.');
    for (const p of Object.keys(perProduct)) {
      if (perProduct[p].today + perProduct[p].n > r.daily) return no('Dnevna granica od ' + r.daily + ' hladnih poruka za ' + p + ' je dosegnuta (danas ' + perProduct[p].today + '). Odobri je sljedeći radni dan ujutro.');
    }
  }
  return { ok: true, cold: cold.map((x) => x.id) };
}

/** Nakon uspješnog slanja: hladni leadovi postaju „poslano” s današnjim datumom, pa se broje u dnevnu granicu i ne dobivaju drugu poruku. */
async function sent(ids) {
  if (!Array.isArray(ids) || !ids.length) return 0;
  return db.q(`with u as (update leads set status = 'poslano', sent_at = (now() at time zone ($1->>'tz'))::date, updated_at = now(),
        history = history || jsonb_build_array(jsonb_build_object('at', now(), 'by', 'ured', 'from', status, 'to', 'poslano', 'note', 'Poslano iz ureda nakon odobrenja'))
      where id in (select (jsonb_array_elements_text($1->'ids'))::bigint) and status in ('novo', 'spreman') returning 1) select to_jsonb(count(*)) from u`, { ids: ids.map(String), tz: TZ });
}

/** Naredba vlasnika: /kampanja [proizvod stani razlog | proizvod nastavi]. Bez argumenata ispisuje pravila i zaustavljene kampanje. */
async function command(arg) {
  const m = String(arg || '').trim().match(/^(\S+)\s+(stani|nastavi)\b\s*(.*)$/is);
  const cfg = (await db.q("select to_jsonb(value) from settings where key = 'outreach'")) || {};
  const r = rules(cfg);
  if (!m) {
    const stopped = Object.keys(r.stop).filter((k) => r.stop[k]);
    return 'Pravila hladne pošte (tvrde granice): najviše ' + r.daily + ' dnevno po proizvodu, sve do ' + r.until + ', samo pravnim osobama, nikad odjavljenima.\n'
      + 'Isključena mjesta: ' + Object.keys(r.excluded).map((k) => (k === '*' ? 'ostali proizvodi' : k) + ': ' + (r.excluded[k] || []).join(', ')).join(' · ') + '\n'
      + (stopped.length ? 'Zaustavljene kampanje: ' + stopped.map((k) => k + ' (' + String(r.stop[k]).slice(0, 120) + ')').join('; ') : 'Nijedna kampanja nije zaustavljena.')
      + '\nZaustavljanje: /kampanja spiso stani razlog · nastavak: /kampanja spiso nastavi';
  }
  const product = m[1].toLowerCase();
  if (!PRODUCT.test(product)) return 'Proizvod je kratka oznaka malim slovima, npr. spiso ili podrum.';
  const stop = Object.assign({}, r.stop);
  const on = m[2].toLowerCase() === 'stani';
  if (on) stop[product] = (m[3].trim() || 'zaustavio vlasnik').slice(0, 200); else delete stop[product];
  await db.q("with u as (insert into settings (key, value) values ('outreach', $1) on conflict (key) do update set value = (settings.value - 'stop') || excluded.value, updated_at = now() returning 1) select to_jsonb(count(*)) from u", { stop });
  return on ? 'Kampanja za ' + product + ' je zaustavljena: iz ureda toj skupini ne ide hladna pošta dok ne napišeš /kampanja ' + product + ' nastavi.'
    : 'Kampanja za ' + product + ' je ponovno dopuštena.';
}

module.exports = { DEFAULTS, rules, check, sent, command, legalPerson };
