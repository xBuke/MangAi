/**
 * Spaja podaci/rezultati-*.json u podaci/rezultati.json i piše sažetak podaci/SAZETAK.md.
 */
import fs from 'node:fs';

const tijela = JSON.parse(fs.readFileSync('podaci/tijela.json', 'utf8'));
const poQid = new Map(tijela.map((t) => [t.qid, t]));
const rezultati = [];
for (const f of fs.readdirSync('podaci').filter((f) => /^rezultati-\d+\.json$/.test(f))) {
  rezultati.push(...JSON.parse(fs.readFileSync('podaci/' + f, 'utf8')));
  fs.unlinkSync('podaci/' + f);
}
const datum = new Date().toISOString().slice(0, 10);
fs.writeFileSync('podaci/rezultati.json', JSON.stringify({ datum, broj: rezultati.length, rezultati }));

const ok = rezultati.filter((r) => r.rezultat);
const ocjene = ok.map((r) => r.rezultat.ocjena).sort((a, b) => a - b);
const pros = ocjene.length ? Math.round(ocjene.reduce((a, b) => a + b, 0) / ocjene.length) : 0;
const med = ocjene.length ? ocjene[Math.floor(ocjene.length / 2)] : 0;
const izjava = ok.filter((r) => r.rezultat.izjava_pronadjena).length;
const pravila = {};
ok.forEach((r) => r.rezultat.rezultat.problemi.forEach((p) => { pravila[p.pravilo] = (pravila[p.pravilo] || 0) + 1; }));
const top = Object.entries(pravila).sort((a, b) => b[1] - a[1]).slice(0, 15);
const red = (r) => { const t = poQid.get(r.qid) || {}; return `| ${t.naziv} | ${t.vrsta} | ${t.zupanija || ''} | ${r.rezultat.ocjena} | ${r.rezultat.izjava_pronadjena ? 'da' : 'ne'} |`; };

const md = `# Pristupačnost web stranica JLP(R)S – ${datum}

- jedinica na popisu: ${tijela.length}, s web adresom: ${tijela.filter((t) => t.url).length}
- uspješno skenirano: ${ok.length}, neuspjelo: ${rezultati.length - ok.length}
- prosječna ocjena: ${pros}, medijan: ${med}
- izjava o pristupačnosti pronađena: ${izjava} od ${ok.length} (${ok.length ? Math.round(100 * izjava / ok.length) : 0} %)
- ocjena ≥ 90: ${ocjene.filter((o) => o >= 90).length} · 70–89: ${ocjene.filter((o) => o >= 70 && o < 90).length} · < 70: ${ocjene.filter((o) => o < 70).length}

## Najčešći problemi (broj stranica)
${top.map(([k, v]) => `- ${k}: ${v}`).join('\n')}

## Najbolje ocijenjene
| Naziv | Vrsta | Županija | Ocjena | Izjava |
|---|---|---|---|---|
${ok.slice().sort((a, b) => b.rezultat.ocjena - a.rezultat.ocjena).slice(0, 25).map(red).join('\n')}

## Neuspjela skeniranja
${rezultati.filter((r) => !r.rezultat).map((r) => `- ${(poQid.get(r.qid) || {}).naziv}: ${r.url} – ${r.greska}`).join('\n')}
`;
fs.writeFileSync('podaci/SAZETAK.md', md);
console.log(md.split('\n').slice(0, 12).join('\n'));
