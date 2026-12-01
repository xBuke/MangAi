/**
 * Skenira jedan dio (shard) popisa podaci/tijela.json istim skenerom kao mangai.hr/pristupacnost.
 * SHARD=0..SHARDS-1, SHARDS=broj dijelova. Izlaz: podaci/rezultati-<SHARD>.json
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { skeniraj, zatvoriPreglednik } = require('./skener.js');

const SHARD = Number(process.env.SHARD || 0);
const SHARDS = Number(process.env.SHARDS || 1);
const PARALELNO = 1; // jedna po jedna: preglednik se povremeno zatvara, pa paralelno ide preko više poslova (matrix)
const ROK_PO_STRANICI = 220000;
const LISTA = process.env.LISTA || 'tijela'; // 'tijela' (JLP(R)S) ili 'nasi' (naše stranice i ogledni primjeri)
const MAX_PODSTRANICA = Number(process.env.MAX_PODSTRANICA || 8);

function stisni(r) {
  // manje podataka po stranici: najviše 2 primjera po problemu
  const p = (x) => Object.assign({}, x, { primjeri: (x.primjeri || []).slice(0, 2) });
  r.rezultat.problemi = r.rezultat.problemi.map(p);
  r.rezultat.preporuke = (r.rezultat.preporuke || []).map((x) => Object.assign(p(x), { primjeri: [] }));
  return r;
}

async function main() {
  const sva = JSON.parse(fs.readFileSync(`podaci/${LISTA}.json`, 'utf8')).filter((t) => t.url);
  const moja = sva.filter((_, i) => i % SHARDS === SHARD);
  console.log(`Dio ${SHARD + 1}/${SHARDS}: ${moja.length} stranica`);
  const izlaz = [];
  let i = 0;
  let gotovo = 0;
  const radnik = async () => {
    while (i < moja.length) {
      const t = moja[i++];
      const pocetak = Date.now();
      let zapis;
      try {
        const r = await Promise.race([
          skeniraj(t.url, { maxPodstranica: MAX_PODSTRANICA, rokGlavna: 30000, rokPodstranica: 15000, ukupniRok: 180000, paralelno: 2, rokPripreme: 25000 }),
          new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('Skeniranje je trajalo predugo.'), { kod: 'rok' })), ROK_PO_STRANICI))
        ]);
        zapis = { qid: t.qid, url: t.url, rezultat: stisni(r) };
      } catch (e) {
        zapis = { qid: t.qid, url: t.url, greska: (e.kod || 'greska') + ': ' + String(e.message).slice(0, 200) };
      }
      izlaz.push(zapis);
      gotovo++;
      console.log(`[${gotovo}/${moja.length}] ${t.naziv} – ${zapis.rezultat ? zapis.rezultat.ocjena : zapis.greska} (${Math.round((Date.now() - pocetak) / 1000)} s)`);
      if (gotovo % 20 === 0) await zatvoriPreglednik(); // svježi preglednik svakih 20 stranica
    }
  };
  await Promise.all(Array.from({ length: PARALELNO }, radnik));
  await zatvoriPreglednik();
  fs.mkdirSync('podaci', { recursive: true });
  fs.writeFileSync(LISTA === 'nasi' ? 'podaci/nasi-rezultati.json' : `podaci/rezultati-${SHARD}.json`, JSON.stringify(izlaz));
}

main().catch((e) => { console.error(e); process.exit(1); });
