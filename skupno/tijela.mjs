/**
 * Popis svih županija, gradova i općina u Hrvatskoj sa službenim web adresama.
 *
 * 1. Wikidata: sve stavke čiji je tip "municipality/city/town/county of/in Croatia",
 *    s nazivom, županijom i službenom stranicom (P856) ako postoji.
 * 2. Za svaku jedinicu provjeri kandidate (Wikidata + uobičajeni oblici domena,
 *    npr. opcina-okrug.hr, okrug.hr, grad-x.hr) i uzme prvu adresu koja se otvara
 *    i na kojoj se spominje naziv jedinice.
 *
 * Izlaz: podaci/tijela.json
 */
import fs from 'node:fs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0 Safari/537.36 MangAI-pristupacnost/2.0 (+https://mangai.hr/pristupacnost/)';
const ZAPIS = [];
function log(...a) { const l = a.join(' '); ZAPIS.push(l); console.log(l); }

// 1. korak: vrste (P31) poznatih jedinica, pronađene po hrvatskom nazivu (brz upit)
const UPIT_VRSTE = `
SELECT DISTINCT ?tip ?tipL WHERE {
  VALUES ?naziv { "Okrug"@hr "Hlebine"@hr "Kaštela"@hr "Split"@hr "Ploče"@hr "Splitsko-dalmatinska županija"@hr "Dubrovačko-neretvanska županija"@hr "Vrlika"@hr "Novigrad Podravski"@hr }
  ?item rdfs:label ?naziv ; wdt:P17 wd:Q224 ; wdt:P31 ?tip .
  ?tip rdfs:label ?tipL . FILTER(LANG(?tipL) = "en")
}`;

// 2. korak: sve jedinice tih vrsta u Hrvatskoj
const upitJedinice = (tipovi) => `
SELECT ?item ?naziv ?tip ?web ?zupNaziv WHERE {
  VALUES ?tip { ${tipovi.map((t) => 'wd:' + t).join(' ')} }
  ?item wdt:P31 ?tip ; wdt:P17 wd:Q224 .
  FILTER NOT EXISTS { ?item wdt:P576 ?kraj }
  OPTIONAL { ?item rdfs:label ?naziv . FILTER(LANG(?naziv) = "hr") }
  OPTIONAL { ?item wdt:P856 ?web }
  OPTIONAL { ?item wdt:P131 ?zup . ?zup wdt:P31 ?zupTip . VALUES ?zupTip { ${tipovi.map((t) => 'wd:' + t).join(' ')} } ?zup rdfs:label ?zupNaziv . FILTER(LANG(?zupNaziv) = "hr") }
}`;

function slug(s) {
  return String(s).toLowerCase()
    .replace(/[čć]/g, 'c').replace(/š/g, 's').replace(/ž/g, 'z').replace(/đ/g, 'd')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
const bez = (s) => slug(s).replace(/-/g, '');

function vrstaIz(tipL) {
  if (/municipality/i.test(tipL)) return 'opcina';
  if (/county/i.test(tipL)) return 'zupanija';
  return 'grad';
}

async function wikidata(upit) {
  const url = 'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(upit);
  for (let i = 0; i < 3; i++) {
    try {
      const c = new AbortController();
      const t = setTimeout(() => c.abort(), 90000);
      const r = await fetch(url, { signal: c.signal, headers: { 'user-agent': 'MangAI-pristupacnost/2.0 (https://mangai.hr)', accept: 'application/sparql-results+json' } }).finally(() => clearTimeout(t));
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return (await r.json()).results.bindings;
    } catch (e) {
      log('Wikidata pokušaj', i + 1, e.message);
      await new Promise((res) => setTimeout(res, 5000 * (i + 1)));
    }
  }
  throw new Error('Wikidata nije odgovorila');
}

async function otvori(url) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 12000);
  try {
    const r = await fetch(url, { redirect: 'follow', signal: c.signal, headers: { 'user-agent': UA, 'accept-language': 'hr-HR,hr;q=0.9' } });
    const tip = r.headers.get('content-type') || '';
    if (!r.ok || !/html/i.test(tip)) return null;
    const tekst = (await r.text()).slice(0, 200000);
    return { url: r.url, tekst };
  } catch (e) {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function kandidati(t) {
  const s = slug(t.naziv.replace(/^(Grad|Općina)\s+/i, ''));
  const out = [];
  for (const w of t.wikidataWeb) out.push(w);
  if (t.vrsta === 'opcina') out.push(`https://www.opcina-${s}.hr/`, `https://opcina-${s}.hr/`, `https://www.${s}.hr/`, `https://www.opcina${s.replace(/-/g, '')}.hr/`);
  if (t.vrsta === 'grad') out.push(`https://www.${s}.hr/`, `https://www.grad-${s}.hr/`, `https://grad-${s}.hr/`, `https://${s}.hr/`);
  if (t.vrsta === 'zupanija') out.push(`https://www.${s}.hr/`, `https://${s}.hr/`);
  return Array.from(new Set(out.map((u) => u.replace(/^http:\/\//, 'https://'))));
}

function pripada(t, stranica) {
  const tekst = bez(stranica.tekst.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').slice(0, 60000));
  const ime = bez(t.naziv.replace(/^(Grad|Općina)\s+/i, '').replace(/\s+županija$/i, ''));
  if (!ime || !tekst.includes(ime)) return false;
  if (t.vrsta === 'opcina') return tekst.includes('opcin');
  if (t.vrsta === 'grad') return tekst.includes('grad');
  return tekst.includes('zupanij');
}

/* Službena e-adresa s naslovnice (mailto), prednost adresama ureda. */
function emailIz(html, domena) {
  const sve = Array.from(new Set((html.match(/mailto:([^"'?\s>]+)/gi) || []).map((m) => decodeURIComponent(m.slice(7)).toLowerCase().trim())))
    .filter((e) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e));
  const d = (domena || '').replace(/^www\./, '');
  const bod = (e) => (e.endsWith('@' + d) ? 4 : 0) + (/^(opcina|grad|info|pisarnica|ured|tajnik|procelnik|zupanija|kontakt)/.test(e) ? 2 : 0);
  return sve.sort((a, b) => bod(b) - bod(a))[0] || null;
}

async function pronadiWeb(t) {
  for (const k of kandidati(t)) {
    const s = await otvori(k);
    if (s && pripada(t, s)) {
      let email = emailIz(s.tekst, new URL(s.url).hostname);
      if (!email) {
        const kontakt = await otvori(new URL('/kontakt', s.url).href);
        if (kontakt) email = emailIz(kontakt.tekst, new URL(s.url).hostname);
      }
      return { url: s.url, izvor: t.wikidataWeb.includes(k) ? 'wikidata' : 'pogodak', email };
    }
  }
  // Wikidata adresa koja se otvara, iako naziv nije pronađen (npr. stranica se gradi JavaScriptom)
  for (const w of t.wikidataWeb) {
    const s = await otvori(w);
    if (s) return { url: s.url, izvor: 'wikidata-neprovjereno' };
  }
  // Wikidata adresa se nije otvorila iz ovog programa (npr. istekao certifikat ili blokada
  // stranih adresa); skener s pravim preglednikom to sam provjeri i zabilježi napomenu
  if (t.wikidataWeb.length) return { url: t.wikidataWeb[0], izvor: 'wikidata-nedostupno' };
  return { url: null, izvor: null };
}

async function main() {
  const vrste = await wikidata(UPIT_VRSTE);
  const tipovi = {};
  for (const r of vrste) {
    const id = r.tip.value.split('/').pop();
    log('vrsta', id, r.tipL.value);
    if (/^(municipality|city|town|county)\b.*croatia/i.test(r.tipL.value)) tipovi[id] = vrstaIz(r.tipL.value);
  }
  if (!Object.keys(tipovi).length) throw new Error('Nisu pronađene vrste jedinica na Wikidati');
  log('Koristim vrste:', JSON.stringify(tipovi));
  const redovi = await wikidata(upitJedinice(Object.keys(tipovi)));
  const mapa = new Map();
  for (const r of redovi) {
    const qid = r.item.value.split('/').pop();
    const naziv = r.naziv ? r.naziv.value : null;
    if (!naziv) continue;
    const v = tipovi[r.tip.value.split('/').pop()];
    let t = mapa.get(qid);
    if (!t) {
      t = { qid, naziv, vrsta: v, zupanija: null, wikidataWeb: [] };
      mapa.set(qid, t);
    }
    if (v === 'grad' && t.vrsta === 'zupanija') t.vrsta = 'grad'; // Grad Zagreb je i grad i županija
    if (r.web && !t.wikidataWeb.includes(r.web.value)) t.wikidataWeb.push(r.web.value);
    if (r.zupNaziv && !t.zupanija && r.zupNaziv.value !== naziv) t.zupanija = r.zupNaziv.value;
  }
  const tijela = Array.from(mapa.values()).sort((a, b) => a.vrsta.localeCompare(b.vrsta) || a.naziv.localeCompare(b.naziv, 'hr'));
  log('Wikidata:', tijela.length, 'jedinica', JSON.stringify(tijela.reduce((o, t) => { o[t.vrsta] = (o[t.vrsta] || 0) + 1; return o; }, {})));

  let i = 0;
  const radnik = async () => {
    while (i < tijela.length) {
      const t = tijela[i++];
      const w = await pronadiWeb(t);
      t.url = w.url;
      t.url_izvor = w.izvor;
      t.email = w.email || null;
      if (t.vrsta === 'zupanija' && !t.zupanija) t.zupanija = t.naziv;
    }
  };
  await Promise.all(Array.from({ length: 16 }, radnik));

  // Wikidata ponekad ima dva zapisa za istu jedinicu (npr. „Viškovo” i „Općina Viškovo”):
  // zadrži onaj s županijom i kraćim nazivom
  const poUrl = new Map();
  for (const t of tijela) {
    if (!t.url) continue;
    const k = t.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').toLowerCase();
    const prije = poUrl.get(k);
    const bolji = (a, b) => (!!b.zupanija - !!a.zupanija) || (a.naziv.length - b.naziv.length);
    if (!prije || bolji(t, prije) < 0) poUrl.set(k, t);
  }
  const zadrzani = new Set(poUrl.values());
  const prije = tijela.length;
  for (let j = tijela.length - 1; j >= 0; j--) if (tijela[j].url && !zadrzani.has(tijela[j])) tijela.splice(j, 1);
  for (const t of tijela) if (!t.zupanija && /^(Grad\s+)?Zagreb$/i.test(t.naziv)) t.zupanija = 'Grad Zagreb';
  log('Uklonjeno duplikata:', prije - tijela.length);
  const bezWeba = tijela.filter((t) => !t.url);
  log('S web adresom:', tijela.length - bezWeba.length, '| bez:', bezWeba.length);
  bezWeba.slice(0, 80).forEach((t) => log('  bez weba:', t.vrsta, t.naziv, t.wikidataWeb.join(' ')));
  fs.mkdirSync('podaci', { recursive: true });
  fs.writeFileSync('podaci/tijela.json', JSON.stringify(tijela.map(({ qid, naziv, vrsta, zupanija, url, url_izvor, email }) => ({ qid, naziv, vrsta, zupanija, url, url_izvor, email })), null, 1));
}

function spremiZapis() { try { fs.mkdirSync('podaci', { recursive: true }); fs.writeFileSync('podaci/zapisnik-tijela.txt', ZAPIS.join('\n') + '\n'); } catch (e) { /* */ } }
main().then(spremiZapis).catch((e) => { log('GREŠKA', e && e.stack || e); spremiZapis(); process.exit(1); });
