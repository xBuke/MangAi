#!/usr/bin/env node
/**
 * Šalje 25 scenarija savjetnika (tests/savjetnik/scenarios-data.js) na zadani URL i ispisuje odgovor,
 * razinu modela, tokene (ulaz/izlaz) i procijenjeni trošak, da ih čovjek može ocijeniti sa STVARNIM modelom.
 * Za razliku od npm testa, ovo poziva stvarni model i troši budžet: pokreće se ručno, ne u automatskim provjerama.
 *
 * Upotreba:
 *   node scripts/savjetnik-scenariji.js https://<preview>.vercel.app            (dodaje /api/chat)
 *   node scripts/savjetnik-scenariji.js https://<preview>.vercel.app/api/chat
 *   SAVJETNIK_URL=https://<preview>.vercel.app node scripts/savjetnik-scenariji.js
 *   --only 1,7,13   samo odabrani scenariji
 *   --dry-run       ispiše scenarije, ništa ne šalje
 *
 * Razina, tokeni i trošak čitaju se iz zaglavlja odgovora (X-Savjetnik-Tier, -Tokens, -Cost-Usd).
 * Zahtjevi ne nose osobne podatke; sesija je nasumična po scenariju. Rate limit je 25 zahtjeva u 10 minuta po IP adresi,
 * pa se cijeli skup može pokrenuti jednom u tom razdoblju.
 */

const { SCENARIJI } = require('../tests/savjetnik/scenarios-data');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const onlyIdx = args.indexOf('--only');
const only = onlyIdx !== -1 && args[onlyIdx + 1] ? new Set(args[onlyIdx + 1].split(',').map(Number)) : null;
const positional = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--only');
let url = positional[0] || process.env.SAVJETNIK_URL || '';

if (!url && !dryRun) {
  console.error('Navedite URL previewa (argument ili SAVJETNIK_URL), npr. https://<preview>.vercel.app');
  process.exit(2);
}
if (url && !/\/api\/chat\/?$/.test(url)) url = url.replace(/\/+$/, '') + '/api/chat';

const sesija = () => Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 8);

async function run(s) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: s.poruke, lang: s.jezik || 'hr', page: '/', sesija: sesija() })
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (e) { /* nije JSON */ }
  const tokens = (res.headers.get('x-savjetnik-tokens') || '').split('/');
  return {
    status: res.status,
    retryAfter: res.headers.get('retry-after'),
    tier: res.headers.get('x-savjetnik-tier'),
    tokensIn: tokens[0] ? Number(tokens[0]) : null,
    tokensOut: tokens[1] ? Number(tokens[1]) : null,
    cost: res.headers.get('x-savjetnik-cost-usd') ? Number(res.headers.get('x-savjetnik-cost-usd')) : null,
    reply: data && data.reply,
    contact: data && data.contact,
    error: data && data.error,
    raw: data ? null : text.slice(0, 200)
  };
}

(async () => {
  const list = SCENARIJI.filter((s) => !only || only.has(s.id));
  let total = { n: 0, tin: 0, tout: 0, cost: 0 };
  for (const s of list) {
    console.log('\n=== ' + s.id + '. ' + s.naziv + ' [' + s.kategorija + ']');
    s.poruke.forEach((m) => console.log((m.role === 'user' ? 'POSJETITELJ: ' : 'SAVJETNIK:   ') + m.content));
    if (dryRun) continue;
    let r;
    try { r = await run(s); } catch (e) { console.log('GREŠKA: zahtjev nije uspio (' + (e && e.message) + ')'); continue; }
    if (r.status !== 200) {
      console.log('HTTP ' + r.status + (r.error ? ' ' + r.error : '') + (r.raw ? ' ' + r.raw : ''));
      if (r.status === 429) { console.log('Rate limit; ponovite za ' + (r.retryAfter || '?') + ' s.'); break; }
      continue;
    }
    console.log('ODGOVOR: ' + r.reply);
    console.log('razina: ' + (r.tier || 'nema podatka (odbijeno bez poziva modela)') + ' | tokeni ulaz/izlaz: ' + (r.tokensIn === null ? '-' : r.tokensIn + '/' + r.tokensOut) +
      ' | trošak: ' + (r.cost === null ? '-' : r.cost.toFixed(4) + ' USD') + ' | kontakt: ' + (r.contact ? 'da' : 'ne'));
    total.n += 1;
    if (r.tokensIn !== null) { total.tin += r.tokensIn; total.tout += r.tokensOut; total.cost += r.cost || 0; }
  }
  if (!dryRun) console.log('\nUKUPNO: ' + total.n + ' odgovora, tokeni ulaz/izlaz ' + total.tin + '/' + total.tout + ', trošak ' + total.cost.toFixed(4) + ' USD');
})();
