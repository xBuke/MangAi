/**
 * Jezgra skenera pristupačnosti: otvori stranicu u bezglavom Chromiumu, pokrene axe-core
 * (WCAG 2.1 A i AA), potraži poveznicu na Izjavu o pristupačnosti i složi ocjenu 0–100.
 *
 * Koristi ga api/pristupacnost.js (pojedinačna provjera s weba), a kasnije i skupno
 * skeniranje za ljestvicu općina i gradova.
 */

const dns = require('dns').promises;
const net = require('net');
const fs = require('fs');
const PRAVILA = require('./pravila-hr');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0 Safari/537.36 MangAI-pristupacnost/1.0 (+https://mangai.hr/pristupacnost/)';

/* Kazneni bodovi po pravilu koje padne, prema težini. */
const TEZINA = { critical: 12, serious: 8, moderate: 4, minor: 2 };
const IZJAVA_KAZNA = 8;
const IMPACT_HR = { critical: 'kritično', serious: 'ozbiljno', moderate: 'umjereno', minor: 'manje' };

/* ---------- provjera adrese (bez pristupa unutarnjim mrežama) ---------- */

function privatnaAdresa(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    if (s.startsWith('::ffff:')) return privatnaAdresa(s.slice(7));
    return s === '::1' || s === '::' || s.startsWith('fc') || s.startsWith('fd') || s.startsWith('fe80');
  }
  return true;
}

function normalizirajUrl(ulaz) {
  let s = String(ulaz || '').trim();
  if (!s) throw greska('neispravna_adresa', 'Upišite adresu stranice.');
  if (s.length > 400) throw greska('neispravna_adresa', 'Adresa je preduga.');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch (e) { throw greska('neispravna_adresa', 'To ne izgleda kao adresa web stranice.'); }
  if (!/^https?:$/.test(u.protocol)) throw greska('neispravna_adresa', 'Podržane su samo http i https adrese.');
  if (u.username || u.password) throw greska('neispravna_adresa', 'Adresa ne smije sadržavati korisničko ime ili lozinku.');
  const host = u.hostname.toLowerCase();
  if (!host.includes('.') || host.endsWith('.local') || host.endsWith('.internal') || host === 'localhost') {
    throw greska('neispravna_adresa', 'Upišite javnu adresu stranice, npr. www.opcina.hr.');
  }
  if (net.isIP(host) && privatnaAdresa(host)) throw greska('neispravna_adresa', 'Ta adresa nije javna.');
  u.hash = '';
  return u;
}

async function provjeriDns(host) {
  if (net.isIP(host)) return;
  let adrese;
  try {
    adrese = await dns.lookup(host, { all: true });
  } catch (e) {
    throw greska('nema_domene', 'Ta domena ne postoji ili trenutno ne odgovara.');
  }
  if (!adrese.length || adrese.some((a) => privatnaAdresa(a.address))) {
    throw greska('neispravna_adresa', 'Ta adresa nije javna.');
  }
}

function greska(kod, poruka) {
  const e = new Error(poruka);
  e.kod = kod;
  return e;
}

/* ---------- preglednik ---------- */

let preglednikPromise = null;

async function preglednik() {
  if (preglednikPromise) {
    const b = await preglednikPromise.catch(() => null);
    if (b && b.connected) return b;
  }
  preglednikPromise = (async () => {
    const puppeteer = (await import('puppeteer-core')).default;
    let executablePath = process.env.SKENER_CHROME_PATH;
    let args = ['--no-sandbox', '--disable-dev-shm-usage'];
    if (!executablePath) {
      const chromium = (await import('@sparticuz/chromium')).default;
      executablePath = await chromium.executablePath();
      args = chromium.args;
    }
    if (process.env.SKENER_CHROME_ARGS) args = args.concat(process.env.SKENER_CHROME_ARGS.split('|').filter(Boolean));
    return puppeteer.launch({ executablePath, args, headless: true, defaultViewport: { width: 1280, height: 900 } });
  })();
  return preglednikPromise;
}

/* ---------- skeniranje ---------- */

function wcagOznake(tags) {
  return (tags || [])
    .filter((t) => /^wcag\d{3,4}$/.test(t))
    .map((t) => t.slice(4).split('').join('.').replace(/^(\d)\.(\d)\.(\d)\.(\d)$/, '$1.$2.$3$4'));
}

function razina(tags) {
  if ((tags || []).some((t) => /^wcag2\d?a$/.test(t))) return 'A';
  if ((tags || []).some((t) => /^wcag2\d?aa$/.test(t))) return 'AA';
  return null;
}

function kratko(s, n) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

async function skeniraj(ulaz, opcije) {
  const o = Object.assign({ timeoutMs: 20000 }, opcije);
  const pocetak = Date.now();
  const u = normalizirajUrl(ulaz);
  await provjeriDns(u.hostname);

  const b = await preglednik();
  const context = await b.createBrowserContext();
  const page = await context.newPage();
  try {
    await page.setUserAgent(UA);
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'hr-HR,hr;q=0.9,en;q=0.6' });
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const t = req.resourceType();
      let host = '';
      try { host = new URL(req.url()).hostname; } catch (e) { /* data: i sl. */ }
      if (t === 'media' || t === 'image' || (host && net.isIP(host) && privatnaAdresa(host)) || host === 'localhost') {
        req.abort().catch(() => {});
      } else {
        req.continue().catch(() => {});
      }
    });

    let odgovor;
    try {
      odgovor = await page.goto(u.href, { waitUntil: 'networkidle2', timeout: o.timeoutMs });
    } catch (e) {
      // stranice s analitikom koja stalno nešto učitava: uzmi ono što je stiglo
      if (!/timeout/i.test(String(e && e.message))) throw greska('nedostupno', 'Stranica se nije otvorila: ' + kratko(e.message, 120));
    }
    const status = odgovor ? odgovor.status() : null;
    if (status && status >= 400) throw greska('nedostupno', 'Stranica je vratila grešku ' + status + '.');

    const konacni = new URL(page.url());
    if (konacni.hostname !== u.hostname) await provjeriDns(konacni.hostname);

    await page.evaluate(AXE_SOURCE);
    const axe = await page.evaluate(async () => {
      // eslint-disable-next-line no-undef
      const r = await axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        resultTypes: ['violations'],
        iframes: false
      });
      return {
        violations: r.violations.map((v) => ({
          id: v.id, impact: v.impact, help: v.help, description: v.description, helpUrl: v.helpUrl, tags: v.tags,
          nodes: v.nodes.map((n) => ({ html: n.html, target: n.target, summary: n.failureSummary }))
        })),
        passes: r.passes.length,
        incomplete: r.incomplete.length
      };
    });

    const stranica = await page.evaluate(() => {
      const linkovi = Array.from(document.querySelectorAll('a[href]'));
      const tekst = (a) => ((a.textContent || '') + ' ' + (a.getAttribute('aria-label') || '') + ' ' + (a.getAttribute('title') || '')).replace(/\s+/g, ' ').trim();
      const izjava = linkovi.find((a) => /izjav\w*\s+o\s+pristupa[čc]nosti|accessibility statement|^pristupa[čc]nost$/i.test(tekst(a)) ||
        /izjava[-_]?o[-_]?pristupa|accessibility[-_]?statement/i.test(a.getAttribute('href') || ''));
      return {
        naslov: document.title || '',
        jezik: document.documentElement.getAttribute('lang') || '',
        izjava: izjava ? izjava.href : null,
        elemenata: document.querySelectorAll('*').length
      };
    });

    return slozi({ u, konacni, axe, stranica, trajanje: Date.now() - pocetak });
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

function slozi({ u, konacni, axe, stranica, trajanje }) {
  const brojac = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  let kazna = 0;
  let pogreske = 0;

  const problemi = axe.violations.map((v) => {
    const impact = v.impact || 'moderate';
    const n = v.nodes.length;
    brojac[impact] = (brojac[impact] || 0) + 1;
    pogreske += n;
    kazna += (TEZINA[impact] || 4) * (1 + Math.min(1, Math.log10(Math.max(n, 1)) / 2));
    const hr = PRAVILA[v.id];
    return {
      pravilo: v.id,
      tezina: impact,
      tezina_hr: IMPACT_HR[impact] || impact,
      broj: n,
      naslov: hr ? hr.naslov : v.help,
      zasto: hr ? hr.zasto : v.description,
      popravak: hr ? hr.popravak : null,
      wcag: wcagOznake(v.tags),
      razina: razina(v.tags),
      vise: v.helpUrl,
      primjeri: v.nodes.slice(0, 3).map((x) => ({
        html: kratko(x.html, 220),
        selektor: kratko(Array.isArray(x.target) ? x.target.join(' ') : String(x.target), 160)
      }))
    };
  });

  if (!stranica.izjava) {
    kazna += IZJAVA_KAZNA;
    const hr = PRAVILA['izjava-o-pristupacnosti'];
    problemi.push({
      pravilo: 'izjava-o-pristupacnosti', tezina: 'serious', tezina_hr: IMPACT_HR.serious, broj: 1,
      naslov: hr.naslov, zasto: hr.zasto, popravak: hr.popravak, wcag: [], razina: null, vise: null, primjeri: []
    });
    brojac.serious += 1;
  }

  const red = { critical: 0, serious: 1, moderate: 2, minor: 3 };
  problemi.sort((a, b) => (red[a.tezina] - red[b.tezina]) || (b.broj - a.broj));

  const ocjena = Math.max(0, Math.min(100, Math.round(100 - kazna)));
  return {
    url: u.href,
    konacni_url: konacni.href,
    domena: konacni.hostname.replace(/^www\./, ''),
    naslov: kratko(stranica.naslov, 200),
    ocjena,
    pogreske,
    kriticne: brojac.critical,
    ozbiljne: brojac.serious,
    umjerene: brojac.moderate,
    manje: brojac.minor,
    pravila_prosla: axe.passes,
    pravila_pala: axe.violations.length,
    izjava_pronadjena: !!stranica.izjava,
    izjava_url: stranica.izjava,
    trajanje_ms: trajanje,
    rezultat: {
      verzija: 1,
      standard: 'WCAG 2.1 A i AA (axe-core)',
      jezik_stranice: stranica.jezik,
      za_rucnu_provjeru: axe.incomplete,
      problemi
    }
  };
}

module.exports = { skeniraj, normalizirajUrl, slozi };
