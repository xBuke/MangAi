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
const SPARQL = `
SELECT ?item ?naziv ?tipL ?web ?zupNaziv WHERE {
  ?item wdt:P31 ?tip .
  ?tip rdfs:label ?tipL . FILTER(LANG(?tipL) = "en")
  FILTER(REGEX(?tipL, "^(municipality|city|town|county) (of|in) Croatia$", "i"))
  FILTER NOT EXISTS { ?item wdt:P576 ?kraj }
  OPTIONAL { ?item rdfs:label ?naziv . FILTER(LANG(?naziv) = "hr") }
  OPTIONAL { ?item wdt:P856 ?web }
  OPTIONAL { ?item wdt:P131 ?zup . ?zup wdt:P31/rdfs:label ?zupTip . FILTER(LANG(?zupTip) = "en" && REGEX(?zupTip, "^county (of|in) Croatia$", "i")) ?zup rdfs:label ?zupNaziv . FILTER(LANG(?zupNaziv) = "hr") }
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

async function wikidata() {
  const url = 'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(SPARQL);
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'MangAI-pristupacnost/2.0 (https://mangai.hr; marko@mangai.hr)', accept: 'application/sparql-results+json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return (await r.json()).results.bindings;
    } catch (e) {
      console.error('Wikidata pokušaj', i + 1, e.message);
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

async function pronadiWeb(t) {
  for (const k of kandidati(t)) {
    const s = await otvori(k);
    if (s && pripada(t, s)) return { url: s.url, izvor: t.wikidataWeb.includes(k) ? 'wikidata' : 'pogodak' };
  }
  // Wikidata adresa koja se otvara, iako naziv nije pronađen (npr. stranica se gradi JavaScriptom)
  for (const w of t.wikidataWeb) {
    const s = await otvori(w);
    if (s) return { url: s.url, izvor: 'wikidata-neprovjereno' };
  }
  return { url: null, izvor: null };
}

async function main() {
  const redovi = await wikidata();
  const mapa = new Map();
  for (const r of redovi) {
    const qid = r.item.value.split('/').pop();
    const naziv = r.naziv ? r.naziv.value : null;
    if (!naziv) continue;
    let t = mapa.get(qid);
    if (!t) {
      t = { qid, naziv, vrsta: vrstaIz(r.tipL.value), zupanija: null, wikidataWeb: [] };
      mapa.set(qid, t);
    }
    // ista stavka može biti i grad i županija (Grad Zagreb)
    if (vrstaIz(r.tipL.value) === 'grad' && t.vrsta === 'zupanija') t.vrsta = 'grad';
    if (r.web && !t.wikidataWeb.includes(r.web.value)) t.wikidataWeb.push(r.web.value);
    if (r.zupNaziv && !t.zupanija) t.zupanija = r.zupNaziv.value;
  }
  const tijela = Array.from(mapa.values()).sort((a, b) => a.vrsta.localeCompare(b.vrsta) || a.naziv.localeCompare(b.naziv, 'hr'));
  console.log('Wikidata:', tijela.length, 'jedinica', JSON.stringify(tijela.reduce((o, t) => { o[t.vrsta] = (o[t.vrsta] || 0) + 1; return o; }, {})));

  let i = 0;
  const radnik = async () => {
    while (i < tijela.length) {
      const t = tijela[i++];
      const w = await pronadiWeb(t);
      t.url = w.url;
      t.url_izvor = w.izvor;
      if (t.vrsta === 'zupanija' && !t.zupanija) t.zupanija = t.naziv;
    }
  };
  await Promise.all(Array.from({ length: 16 }, radnik));

  const bezWeba = tijela.filter((t) => !t.url);
  console.log('S web adresom:', tijela.length - bezWeba.length, '| bez:', bezWeba.length);
  bezWeba.slice(0, 80).forEach((t) => console.log('  bez weba:', t.vrsta, t.naziv, t.wikidataWeb.join(' ')));
  fs.mkdirSync('podaci', { recursive: true });
  fs.writeFileSync('podaci/tijela.json', JSON.stringify(tijela.map(({ qid, naziv, vrsta, zupanija, url, url_izvor }) => ({ qid, naziv, vrsta, zupanija, url, url_izvor })), null, 1));
}

main().catch((e) => { console.error(e); process.exit(1); });
