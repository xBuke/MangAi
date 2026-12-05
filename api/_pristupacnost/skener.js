/**
 * Jezgra skenera pristupačnosti (v2).
 *
 * Otvori naslovnicu i nekoliko važnih podstranica u bezglavom Chromiumu, na svakoj pokrene
 * axe-core (WCAG 2.1 A i AA = zakonski minimum; WCAG 2.2 i dobre prakse kao preporuke),
 * pa doda provjere koje axe nema:
 *   – prilagodba na uski zaslon 320 px (WCAG 1.4.10)
 *   – jezik stranice naspram stvarnog jezika teksta (3.1.1)
 *   – video ili zvuk koji se sam pokreće (1.4.2)
 *   – Izjava o pristupačnosti: postoji li i ima li obvezne dijelove
 *   – tehničke napomene (HTTPS, certifikat, dokumenti, sitni tekst…), bez utjecaja na ocjenu
 * i složi ocjenu 0–100.
 *
 * Koristi ga api/pristupacnost.js (provjera s weba) i scripts/pristupacnost/skupno.js
 * (skupno skeniranje za ljestvicu). Svaki korak ima svoj rok, pa jedna loša podstranica
 * ne ruši cijelu provjeru.
 */

const dns = require('dns').promises;
const net = require('net');
const tls = require('tls');
const fs = require('fs');
const PRAVILA = require('./pravila-hr');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const AXE_VERZIJA = require('axe-core/package.json').version;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0 Safari/537.36 MangAI-pristupacnost/2.0 (+https://mangai.hr/pristupacnost/)';

/* Ocjena po uzoru na Lighthouse: udio prođenih pravila, svako pravilo s težinom prema utjecaju.
   Palo pravilo teži više ako se ponavlja na mnogo mjesta (do +60 %) i na više stranica (do +30 %). */
const TEZINA = { critical: 10, serious: 7, moderate: 4, minor: 2 };
/* Utjecaj pravila WCAG 2.1 A/AA u axe-core (za prođena pravila, koja axe vraća bez utjecaja). */
const UTJECAJ = {"area-alt":"critical","aria-allowed-attr":"critical","aria-braille-equivalent":"serious","aria-command-name":"serious","aria-conditional-attr":"serious","aria-deprecated-role":"minor","aria-hidden-body":"critical","aria-hidden-focus":"serious","aria-input-field-name":"serious","aria-meter-name":"serious","aria-progressbar-name":"serious","aria-prohibited-attr":"serious","aria-required-attr":"critical","aria-required-children":"critical","aria-required-parent":"critical","aria-roledescription":"serious","aria-roles":"critical","aria-tab-name":"serious","aria-toggle-field-name":"serious","aria-tooltip-name":"serious","aria-valid-attr-value":"critical","aria-valid-attr":"critical","audio-caption":"critical","autocomplete-valid":"serious","avoid-inline-spacing":"serious","blink":"serious","button-name":"critical","bypass":"serious","color-contrast":"serious","css-orientation-lock":"serious","definition-list":"serious","dlitem":"serious","document-title":"serious","duplicate-id-aria":"critical","form-field-multiple-labels":"moderate","frame-focusable-content":"serious","frame-title-unique":"serious","frame-title":"serious","html-has-lang":"serious","html-lang-valid":"serious","html-xml-lang-mismatch":"moderate","image-alt":"critical","input-button-name":"critical","input-image-alt":"critical","label-content-name-mismatch":"serious","label":"critical","link-in-text-block":"serious","link-name":"serious","list":"serious","listitem":"serious","marquee":"serious","meta-refresh":"critical","meta-viewport":"moderate","nested-interactive":"serious","no-autoplay-audio":"moderate","object-alt":"serious","p-as-heading":"serious","role-img-alt":"serious","scrollable-region-focusable":"serious","select-name":"critical","server-side-image-map":"minor","summary-name":"serious","svg-img-alt":"serious","table-fake-caption":"serious","td-has-header":"critical","td-headers-attr":"serious","th-has-data-cells":"serious","valid-lang":"serious","video-caption":"critical"};
const PREPORUKA_BOD = 1;   // dobre prakse i WCAG 2.2: po 1 bod, najviše PREPORUKA_MAX ukupno
const PREPORUKA_MAX = 6;
const IMPACT_HR = { critical: 'kritično', serious: 'ozbiljno', moderate: 'umjereno', minor: 'manje', preporuka: 'preporuka' };

const OBAVEZNO = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const PREPORUKE = ['wcag22aa', 'best-practice'];
/* Dobre prakse koje na javnim stranicama daju previše šuma ili dupliraju WCAG pravila. */
const PREPORUKE_BEZ = new Set(['region', 'landmark-complementary-is-top-level', 'landmark-no-duplicate-contentinfo', 'landmark-unique', 'presentation-role-conflict']);

const KLJUCNE_PODSTRANICE = [
  /pristupa[čc]nost|accessibility/i,
  /kontakt|contact/i,
  /natje[čc]aj|javn[aeiu]\s+nabav|nabava/i,
  /obrasc|obrazac|e-?usluge|zahtjev/i,
  /dokument|akti|odluk|propis|slu[žz]beni\s+glasnik/i,
  /vijest|novost|obavijest|aktualno/i,
  /prora[čc]un|financ/i,
  /o\s+(op[ćc]ini|gradu|nama)|povijest|ustroj|uprav/i,
  /turiz|kultur|udruge|sport/i
];

/* ---------- pomoćno ---------- */

function greska(kod, poruka) {
  const e = new Error(poruka);
  e.kod = kod;
  return e;
}

function kratko(s, n) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function sRokom(promise, ms, kod, poruka) {
  let t;
  return Promise.race([
    promise,
    new Promise((_, rej) => { t = setTimeout(() => rej(greska(kod, poruka)), ms); })
  ]).finally(() => clearTimeout(t));
}

function privatnaAdresa(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    if (s.startsWith('::ffff:')) return privatnaAdresa(s.slice(7));
    return s === '::1' || s === '::' || /^f[cd]/.test(s) || /^fe[89ab]/.test(s);
  }
  return true;
}

function normalizirajUrl(ulaz) {
  let s = String(ulaz == null ? '' : ulaz).trim().replace(/^[<"'(\s]+|[>"')\s]+$/g, '');
  if (!s) throw greska('neispravna_adresa', 'Upišite adresu stranice.');
  if (s.length > 400) throw greska('neispravna_adresa', 'Adresa je preduga.');
  if (/\s/.test(s)) throw greska('neispravna_adresa', 'Adresa ne smije sadržavati razmake. Upišite npr. www.opcina-primjer.hr.');
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^https?:\/\//i.test(s) && !/^[^/]+\.[a-z]{2,}:\d+/i.test(s)) {
    throw greska('neispravna_adresa', 'Podržane su samo http i https adrese.');
  }
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch (e) { throw greska('neispravna_adresa', 'To ne izgleda kao adresa web stranice.'); }
  if (u.username || u.password) throw greska('neispravna_adresa', 'Adresa ne smije sadržavati korisničko ime ili lozinku.');
  if (u.port && !['80', '443'].includes(u.port)) throw greska('neispravna_adresa', 'Podržane su samo uobičajene web adrese (bez posebnog porta).');
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (net.isIP(host.replace(/^\[|\]$/g, ''))) throw greska('neispravna_adresa', 'Upišite naziv domene, a ne IP adresu.');
  if (!host.includes('.') || /\.(local|internal|lan|home|corp|localhost|test|invalid|example)$/.test(host) || host === 'localhost') {
    throw greska('neispravna_adresa', 'Upišite javnu adresu stranice, npr. www.opcina-primjer.hr.');
  }
  if (!/^[a-z0-9.-]+$/.test(host) || /(^|\.)-|-(\.|$)|\.\./.test(host) || !/\.[a-z]{2,}$|\.xn--[a-z0-9-]+$/.test(host)) {
    throw greska('neispravna_adresa', 'Naziv domene nije ispravan.');
  }
  u.hash = '';
  return u;
}

async function provjeriDns(host) {
  let adrese;
  try {
    adrese = await sRokom(dns.lookup(host, { all: true }), 6000, 'nema_domene', 'Domena ne odgovara.');
  } catch (e) {
    throw greska('nema_domene', 'Domena ' + host + ' ne postoji ili trenutno ne odgovara.');
  }
  if (!adrese.length || adrese.some((a) => privatnaAdresa(a.address))) {
    throw greska('neispravna_adresa', 'Ta adresa nije javna.');
  }
}

/* Provjera certifikata izvan preglednika (preglednik namjerno prihvaća i loše certifikate). */
function provjeriCertifikat(host) {
  return new Promise((resolve) => {
    let gotovo = false;
    let s;
    const kraj = (r) => { if (!gotovo) { gotovo = true; try { s && s.destroy(); } catch (e) { /* */ } resolve(r); } };
    try {
      s = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: true, timeout: 6000 }, () => {
        const c = s.getPeerCertificate();
        const istice = c && c.valid_to ? new Date(c.valid_to) : null;
        kraj({ ok: true, istice: istice && !isNaN(istice) ? istice.toISOString() : null });
      });
      s.on('error', (e) => kraj({ ok: false, kod: e.code || 'TLS', poruka: e.message }));
      s.on('timeout', () => kraj({ ok: false, kod: 'TIMEOUT', poruka: 'Isteklo vrijeme' }));
    } catch (e) {
      kraj({ ok: false, kod: 'TLS', poruka: e.message });
    }
  });
}

/* ---------- preglednik ---------- */

let preglednikPromise = null;

async function preglednik() {
  if (preglednikPromise) {
    const b = await preglednikPromise.catch(() => null);
    if (b && b.connected) return b;
    preglednikPromise = null;
  }
  preglednikPromise = (async () => {
    const puppeteer = (await import('puppeteer-core')).default;
    let executablePath = process.env.SKENER_CHROME_PATH;
    let args = ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'];
    if (!executablePath) {
      const chromium = (await import('@sparticuz/chromium')).default;
      executablePath = await chromium.executablePath();
      args = chromium.args;
    }
    if (process.env.SKENER_CHROME_ARGS) args = args.concat(process.env.SKENER_CHROME_ARGS.split('|').filter(Boolean));
    const b = await puppeteer.launch({
      executablePath, args, headless: true, acceptInsecureCerts: true,
      defaultViewport: { width: 1280, height: 900 }, protocolTimeout: 60000
    });
    b.on('disconnected', () => { preglednikPromise = null; });
    return b;
  })();
  preglednikPromise.catch(() => { preglednikPromise = null; });
  return preglednikPromise;
}

async function zatvoriPreglednik() {
  const p = preglednikPromise;
  preglednikPromise = null;
  if (p) { const b = await p.catch(() => null); if (b) await b.close().catch(() => {}); }
}

async function novaStranica(context) {
  const page = await context.newPage();
  await page.setUserAgent(UA);
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'hr-HR,hr;q=0.9,en;q=0.6' });
  page.setDefaultTimeout(15000);
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  page.on('popup', (p) => p && p.close().catch(() => {}));
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const t = req.resourceType();
    let host = '';
    try { host = new URL(req.url()).hostname.replace(/^\[|\]$/g, ''); } catch (e) { /* data:, blob: */ }
    const losHost = host && (host === 'localhost' || (net.isIP(host) && privatnaAdresa(host)));
    // video i zvuk ne trebaju; slike trebaju zbog stvarnog rasporeda i kontrasta
    if (t === 'media' || losHost) req.abort().catch(() => {});
    else req.continue().catch(() => {});
  });
  return page;
}

/* ---------- jedna stranica ---------- */

async function otvori(page, url, rokMs) {
  let odgovor = null;
  try {
    odgovor = await page.goto(url, { waitUntil: 'networkidle2', timeout: rokMs });
  } catch (e) {
    const m = String(e && e.message);
    if (!/timeout/i.test(m)) {
      if (/ERR_NAME_NOT_RESOLVED/.test(m)) throw greska('nema_domene', 'Domena ne postoji.');
      if (/ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ERR_CONNECTION_TIMED_OUT|ERR_SSL|ERR_CERT|ERR_EMPTY_RESPONSE|ERR_BLOCKED_BY_CLIENT|ERR_ADDRESS_UNREACHABLE/.test(m)) throw greska('veza', m);
      if (/ERR_ABORTED/.test(m)) throw greska('nije_html', 'Adresa ne vodi na web stranicu (možda je dokument za preuzimanje).');
      if (/ERR_TOO_MANY_REDIRECTS/.test(m)) throw greska('nedostupno', 'Stranica se beskonačno preusmjerava.');
      throw greska('nedostupno', 'Stranica se nije otvorila: ' + kratko(m, 120));
    }
    // stranice s analitikom koja stalno nešto učitava: uzmi što je stiglo
  }
  await new Promise((r) => setTimeout(r, 700)); // sadržaj koji dolazi JavaScriptom
  return odgovor;
}

/* axe radi u izoliranom svijetu (kao proširenje preglednika): dijeli DOM sa stranicom, ali
   ne i njezine skripte, pa ga stranica koja pregazi ugrađene objekte (Node, Element…) ne može srušiti. */
async function izoliraniSvijet(page) {
  if (page.__mangaiSvijet && page.__mangaiSvijet.url === page.url()) return page.__mangaiSvijet;
  const cdp = page.__mangaiCdp || (page.__mangaiCdp = await page.createCDPSession());
  const { frameTree } = await cdp.send('Page.getFrameTree');
  const { executionContextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'mangai-axe', grantUniveralAccess: false });
  const r = await cdp.send('Runtime.evaluate', { expression: AXE_SOURCE + ';typeof axe', contextId: executionContextId, returnByValue: true });
  if (r.exceptionDetails || !r.result || r.result.value !== 'object') throw greska('axe_ucitavanje', 'axe se nije učitao');
  page.__mangaiSvijet = { cdp, id: executionContextId, url: page.url() };
  return page.__mangaiSvijet;
}

async function uSvijetu(page, izraz, rokMs, kod) {
  let r;
  for (let pokusaj = 0; pokusaj < 2; pokusaj++) {
    const sv = await izoliraniSvijet(page);
    try {
      r = await sRokom(sv.cdp.send('Runtime.evaluate', { expression: izraz, contextId: sv.id, awaitPromise: true, returnByValue: true }), rokMs, kod || 'axe_rok', 'Provjera je trajala predugo.');
      break;
    } catch (e) {
      // stranica se u međuvremenu preusmjerila (JavaScript) pa je svijet nestao: napravi novi
      if (pokusaj === 0 && /context|Execution|Target closed|destroyed|not found/i.test(String(e.message))) {
        page.__mangaiSvijet = null;
        await new Promise((res) => setTimeout(res, 800));
        continue;
      }
      throw e;
    }
  }
  if (r.exceptionDetails) {
    const opis = (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text || 'greška';
    throw greska('axe_greska', String(opis).split('\n')[0].slice(0, 160));
  }
  return r.result.value;
}

async function pokreniAxe(page, tagovi, rokMs) {
  return uSvijetu(page, `(async (tagovi) => {
    const r = await axe.run(document, {
      runOnly: { type: 'tag', values: tagovi },
      resultTypes: ['violations'],
      iframes: false,
      selectors: true,
      elementRef: false
    });
    const krati = (s, n) => { s = String(s || '').replace(/\\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
    return {
      violations: r.violations.map((v) => ({
        id: v.id, impact: v.impact, help: v.help, description: v.description, helpUrl: v.helpUrl, tags: v.tags,
        nodes: v.nodes.slice(0, 60).map((n) => ({ html: krati(n.html, 240), target: krati(Array.isArray(n.target) ? n.target.join(' ') : String(n.target), 180) })),
        ukupno: v.nodes.length
      })),
      passes: r.passes.map((p) => p.id),
      incomplete: r.incomplete.map((p) => p.id)
    };
  })(${JSON.stringify(tagovi)})`, rokMs);
}

/* Podaci o stranici koje axe ne daje. */
async function podaciStranice(page) {
  return uSvijetu(page, '(' + function () {
    const tekst = (el) => ((el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || '')).replace(/\s+/g, ' ').trim();
    const linkovi = Array.from(document.querySelectorAll('a[href]'));
    const izjava = linkovi.find((a) => /izjav\w*\s+o\s+(digitalnoj\s+)?pristupa[čc]nosti|accessibility statement/i.test(tekst(a)) ||
      (/pristupa[čc]nost/i.test(tekst(a)) && tekst(a).length < 60 && !/postavke|alat|traka|pove[ćc]aj|kontrast/i.test(tekst(a))) ||
      /izjava[-_]?o[-_]?(digitalnoj[-_]?)?pristupa|accessibility[-_]?statement|\/pristupacnost\/?($|[?#])/i.test(a.getAttribute('href') || ''));
    const html = document.documentElement.outerHTML.slice(0, 400000);
    const overlay = /userway|accessibe|acsbapp|equalweb|nagishli|enable\.co\.il|pojo-a11y|one-click-accessibility|wp-accessibility-helper|accessibility-toolbar|eye-able|recite\.me|sienna-a11y|ally-widget/i.test(html) ||
      /postavke pristupa[čc]nosti|alati za pristupa[čc]nost|pristupa[čc]nost[^<]{0,40}(pove[ćc]aj|smanji) (tekst|slova)/i.test(document.body ? document.body.innerText.slice(0, 20000) : '');
    const body = document.body ? document.body.innerText || '' : '';
    const uzorak = body.slice(0, 6000);
    const hrZnakovi = (uzorak.match(/[čćžšđČĆŽŠĐ]/g) || []).length;
    const hrRijeci = (uzorak.match(/(^|[^\p{L}])(je|se|na|za|od|su|općin\p{L}*|grad\p{L}*|obavijest\p{L}*|natječaj\p{L}*|vijesti|kontakt)(?=[^\p{L}]|$)/giu) || []).length;
    const enRijeci = (uzorak.match(/(^|[^\p{L}])(the|and|of|to|is|for|with|news|contact)(?=[^\p{L}]|$)/giu) || []).length;
    const dokumenti = linkovi.filter((a) => /\.(pdf|docx?|xlsx?|odt|ods)(\?|#|$)/i.test(a.getAttribute('href') || '')).length;
    const videoAuto = Array.from(document.querySelectorAll('video[autoplay]')).filter((v) => !v.muted && !v.hasAttribute('muted')).length;
    const audioAuto = document.querySelectorAll('audio[autoplay]').length;
    const iframeAuto = Array.from(document.querySelectorAll('iframe[src*="autoplay=1"]')).filter((f) => !/mute=1/.test(f.src)).length;
    let sitniTekst = 0;
    if (document.body) {
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n; let br = 0;
      while ((n = tw.nextNode()) && br < 4000) {
        br++;
        const t = n.textContent.trim();
        if (t.length < 3 || !n.parentElement) continue;
        const cs = getComputedStyle(n.parentElement);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = n.parentElement.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (parseFloat(cs.fontSize) < 11) sitniTekst++;
      }
    }
    return {
      naslov: document.title || '',
      overlay,
      jezik: (document.documentElement.getAttribute('lang') || '').trim(),
      izjava: izjava ? izjava.href : null,
      hrZnakovi, hrRijeci, enRijeci,
      dokumenti, videoAuto: videoAuto + audioAuto + iframeAuto,
      sitniTekst,
      h1: document.querySelectorAll('h1').length,
      elemenata: document.getElementsByTagName('*').length,
      duljinaTeksta: body.length,
      linkovi: linkovi.map((a) => ({ href: a.href, tekst: tekst(a).slice(0, 80) })).filter((l) => /^https?:/i.test(l.href)).slice(0, 600)
    };
  }.toString() + ')()', 20000, 'nedostupno');
}

/* Prilagodba sadržaja na širinu 320 px bez vodoravnog pomicanja (WCAG 1.4.10). */
async function provjeriReflow(page) {
  try {
    await page.setViewport({ width: 320, height: 640 });
    await new Promise((r) => setTimeout(r, 600));
    return await page.evaluate(() => {
      const w = document.documentElement.clientWidth;
      const sw = Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0);
      const ox = document.body ? getComputedStyle(document.body).overflowX : '';
      const prelaze = [];
      if (sw > w + 4 && ox !== 'hidden') {
        for (const el of document.querySelectorAll('body *')) {
          const r = el.getBoundingClientRect();
          if (r.right > w + 4 && r.width > 40) {
            const cs = getComputedStyle(el);
            if (cs.position === 'fixed' || cs.visibility === 'hidden' || cs.display === 'none') continue;
            prelaze.push(el.outerHTML.replace(/\s+/g, ' ').slice(0, 200));
            if (prelaze.length >= 3) break;
          }
        }
      }
      return { sirina: w, sadrzaj: ox === 'hidden' ? w : sw, prelaze };
    });
  } catch (e) {
    return null;
  } finally {
    await page.setViewport({ width: 1280, height: 900 }).catch(() => {});
  }
}

/* Vidi li se gdje je fokus tipkovnice (WCAG 2.4.7): pravim pritiscima tipke Tab prođe
   prvih 14 elemenata i usporedi izgled sa i bez fokusa. Prijelazi (transition) se gase
   da mjerenje ne uhvati sredinu animacije. */
async function provjeriFokus(page) {
  try {
    await page.evaluate(() => {
      const st = document.createElement('style');
      st.id = '__mangai_bez_prijelaza';
      st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
      document.head && document.head.appendChild(st);
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      window.scrollTo(0, 0);
    });
    const uzorci = [];
    const vidjeni = new Set();
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Tab');
      const r = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body || el === document.documentElement) return null;
        const rect = el.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) return { skriven: true };
        // samo ono što se stvarno vidi: obrub bez debljine ili pseudoelement bez sadržaja se ne broji
        const obrub = (c) => (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) ? [c.outlineStyle, c.outlineWidth, c.outlineColor, c.outlineOffset].join(' ') : 'bez';
        const pseudo = (x) => (x.content && x.content !== 'none' && x.content !== 'normal') ? [x.content, x.backgroundColor, x.borderColor, x.boxShadow, x.width, x.height].join(' ') : 'bez';
        const svojstva = (e) => {
          const c = getComputedStyle(e);
          return [obrub(c), c.boxShadow, c.borderColor, c.borderWidth, c.backgroundColor, c.color,
            c.textDecorationLine, c.textDecorationColor, c.transform, c.opacity, pseudo(getComputedStyle(e, '::after')), pseudo(getComputedStyle(e, '::before'))].join('|');
        };
        const sFokusom = svojstva(el) + '#' + (el.parentElement ? svojstva(el.parentElement) : '');
        const html = el.outerHTML.replace(/\s+/g, ' ').slice(0, 200);
        el.blur();
        const bezFokusa = svojstva(el) + '#' + (el.parentElement ? svojstva(el.parentElement) : '');
        el.focus({ preventScroll: true });
        return { vidljiv: sFokusom !== bezFokusa, html };
      });
      if (!r || r.skriven || vidjeni.has(r.html)) continue;
      vidjeni.add(r.html);
      uzorci.push(r);
    }
    return uzorci;
  } catch (e) {
    return null;
  } finally {
    await page.evaluate(() => { const st = document.getElementById('__mangai_bez_prijelaza'); if (st) st.remove(); }).catch(() => {});
  }
}

function prepoznajBlokadu(status, naslov, tekst) {
  if (/suspendedpage|account suspended|this account has been suspended/i.test(naslov + ' ' + String(tekst || '').slice(0, 300))) return false;
  if (/just a moment|attention required|checking your browser|ddos-guard|request rejected|pristup odbijen|verify you are human|captcha/i.test(naslov + ' ' + String(tekst || '').slice(0, 300))) return true;
  return status === 403 || status === 429;
}

async function skenirajStranicu(context, url, o, glavna) {
  const page = await novaStranica(context);
  const pocetak = Date.now();
  try {
    const odgovor = await otvori(page, url, glavna ? o.rokGlavna : o.rokPodstranica);
    const status = odgovor ? odgovor.status() : null;
    const tip = odgovor ? (odgovor.headers()['content-type'] || '') : '';
    if (tip && !/html|xml/i.test(tip)) throw greska('nije_html', 'Adresa ne vodi na web stranicu nego na datoteku (' + kratko(tip.split(';')[0], 40) + ').');
    // izolirani svijet i axe pripremaju se zasebno (teške stranice: učitavanje axe zna potrajati)
    await sRokom(izoliraniSvijet(page), o.rokPripreme, 'nedostupno', 'Preglednik nije mogao pripremiti provjeru stranice.').catch(async (e) => {
      page.__mangaiSvijet = null;
      await new Promise((r) => setTimeout(r, 1500));
      await sRokom(izoliraniSvijet(page), o.rokPripreme, 'nedostupno', 'Preglednik nije mogao pripremiti provjeru stranice.');
    });
    const podaci = await sRokom(podaciStranice(page), 20000, 'nedostupno', 'Stranica se nije mogla pročitati u zadanom vremenu.');
    const pocetakTeksta = await page.evaluate(() => (document.body ? document.body.innerText : '').slice(0, 300)).catch(() => '');
    if (/suspendedpage\.cgi/i.test(page.url()) || /account suspended|this account has been suspended/i.test(podaci.naslov + ' ' + pocetakTeksta)) {
      throw greska('nedostupno', 'Stranica je isključena kod pružatelja hostinga (račun suspendiran).');
    }
    if (prepoznajBlokadu(status, podaci.naslov, pocetakTeksta)) {
      throw greska('blokirano', 'Stranica je blokirala automatsku provjeru (zaštita od robota' + (status ? ', kod ' + status : '') + '). Takvu stranicu provjeravamo ručno.');
    }
    if (status && status >= 400) throw greska('nedostupno', 'Stranica je vratila grešku ' + status + '.');
    if (podaci.elemenata < 15 && podaci.duljinaTeksta < 40) throw greska('prazno', 'Stranica je prazna ili se sadržaj nije učitao.');
    // animacije na kraj i jedan prolaz kroz stranicu (sadržaj koji se pojavljuje pri pomicanju),
    // da kontrast ne mjerimo usred prijelaza ili na elementima koji još nisu „izronili”
    await sRokom(page.evaluate(async () => {
      const st = document.createElement('style');
      st.id = '__mangai_staticno';
      st.textContent = '*,*::before,*::after{transition-duration:0s!important;transition-delay:0s!important;animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;scroll-behavior:auto!important}';
      (document.head || document.documentElement).appendChild(st);
      const visina = Math.min(document.documentElement.scrollHeight, 25000);
      for (let y = 0; y < visina; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 50)); }
      window.scrollTo(0, 0);
      await new Promise((r) => setTimeout(r, 400));
    }), 12000, 'pomicanje', '').catch(() => {});
    const obavezno = await pokreniAxe(page, OBAVEZNO, glavna ? 25000 : 15000);
    const bezJs = false;
    const preporuke = o.preporuke ? await pokreniAxe(page, PREPORUKE, 12000).catch(() => null) : null;
    const fokus = glavna ? await provjeriFokus(page) : null;
    const reflow = glavna ? await provjeriReflow(page) : null;
    return { url, konacni: page.url(), status, podaci, obavezno, preporuke, reflow, fokus, bezJs, trajanje: Date.now() - pocetak };
  } finally {
    await page.close().catch(() => {});
  }
}

/* ---------- izbor podstranica ---------- */

function odaberiPodstranice(linkovi, pocetni, max) {
  const host = pocetni.hostname.replace(/^www\./, '');
  const prefiks = pocetni.pathname !== '/' ? pocetni.pathname.replace(/[^/]*$/, '') : '';
  const vidjeno = new Set([(pocetni.origin + pocetni.pathname).replace(/\/$/, '')]);
  const kandidati = [];
  for (const l of linkovi || []) {
    let u;
    try { u = new URL(l.href); } catch (e) { continue; }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, '') !== host) continue;
    if (prefiks && !u.pathname.startsWith(prefiks)) continue; // provjera podstranice (npr. /ogledno/x/) ostaje u njoj
    if (/\.(pdf|docx?|xlsx?|zip|rar|7z|jpe?g|png|gif|webp|mp4|mp3|odt|ods|pptx?|xml|txt|ics)$/i.test(u.pathname)) continue;
    if (/(prijava|login|odjava|logout|wp-admin|wp-login|cart|kosarica|search|trazi|print|rss|feed|lang=|\/en\/|\/de\/|\/it\/)/i.test(u.pathname + u.search)) continue;
    u.hash = '';
    const kljuc = (u.origin + u.pathname).replace(/\/$/, ''); // ?paket=x i slične inačice iste stranice broje se jednom
    if (vidjeno.has(kljuc)) continue;
    vidjeno.add(kljuc);
    const izvor = (l.tekst || '') + ' ' + decodeURIComponent(u.pathname).replace(/[-_/]/g, ' ');
    const prioritet = KLJUCNE_PODSTRANICE.findIndex((re) => re.test(izvor));
    kandidati.push({ url: u.href, prioritet: prioritet === -1 ? 99 : prioritet, dubina: u.pathname.split('/').filter(Boolean).length });
  }
  kandidati.sort((a, b) => a.prioritet - b.prioritet || a.dubina - b.dubina);
  const izabrane = [];
  const kategorije = new Set();
  for (const k of kandidati) {
    if (izabrane.length >= max) break;
    if (k.prioritet !== 99 && kategorije.has(k.prioritet)) continue;
    if (k.prioritet !== 99) kategorije.add(k.prioritet);
    izabrane.push(k.url);
  }
  return izabrane;
}

/* ---------- izjava o pristupačnosti ---------- */

async function provjeriIzjavu(context, url) {
  if (!url) return null;
  if (/\.(pdf|docx?)(\?|#|$)/i.test(url) || /download|getfile|preuzmi|attachment/i.test(url)) {
    return { url, oblik: 'dokument', napomena: 'Izjava je objavljena kao dokument za preuzimanje, ne kao web stranica.' };
  }
  const page = await novaStranica(context);
  try {
    const odg = await otvori(page, url, 12000);
    const tip = odg ? (odg.headers()['content-type'] || '') : '';
    if (tip && !/html/i.test(tip)) return { url, oblik: 'dokument', napomena: 'Izjava je objavljena kao dokument za preuzimanje, ne kao web stranica.' };
    const t = await page.evaluate(() => (document.body ? document.body.innerText : '').replace(/\s+/g, ' ').slice(0, 30000));
    return {
      url, oblik: 'stranica',
      uskladenost: /(djelomi[čc]no\s+)?uskla[đd]en|nije\s+uskla[đd]en/i.test(t),
      datum: /20\d\d/.test(t),
      kontakt: /@|e-?mail|e-?po[šs]t/i.test(t),
      povjerenik: /povjereni\w*\s+za\s+informiranje|pristupinfo/i.test(t),
      duljina: t.length
    };
  } catch (e) {
    return { url, oblik: 'nedostupna', napomena: 'Poveznica na izjavu postoji, ali se stranica izjave nije otvorila.' };
  } finally {
    await page.close().catch(() => {});
  }
}

/* ---------- glavna funkcija ---------- */

async function skeniraj(ulaz, opcije) {
  const o = Object.assign({
    maxPodstranica: 4,        // uz naslovnicu
    rokGlavna: 20000,
    rokPodstranica: 12000,
    ukupniRok: 50000,         // web: stane u rok funkcije
    rokPripreme: 12000,       // učitavanje axe u izolirani svijet
    preporuke: true,
    paralelno: 2
  }, opcije);
  const pocetak = Date.now();
  const preostalo = () => o.ukupniRok - (Date.now() - pocetak);

  let u = normalizirajUrl(ulaz);
  await provjeriDns(u.hostname);

  const napomene = [];
  const cert = u.protocol === 'https:' ? provjeriCertifikat(u.hostname) : Promise.resolve(null);

  let context;
  for (let pokusaj = 0; pokusaj < 2 && !context; pokusaj++) {
    try {
      const b = await preglednik();
      context = await b.createBrowserContext();
    } catch (e) {
      await zatvoriPreglednik();
      if (pokusaj === 1) throw greska('greska', 'Preglednik se nije pokrenuo.');
    }
  }

  try {
    let glavna;
    if (u.protocol === 'http:') {
      // adrese iz popisa često su stare http:// poveznice; prvo pokušaj sigurnu vezu
      const h = new URL(u.href); h.protocol = 'https:';
      try {
        glavna = await skenirajStranicu(context, h.href, o, true);
        u = h;
      } catch (e) {
        if (e.kod !== 'veza' && e.kod !== 'nedostupno') throw e;
      }
    }
    if (!glavna) try {
      glavna = await skenirajStranicu(context, u.href, o, true);
    } catch (e) {
      if (e.kod === 'veza' && u.protocol === 'https:') {
        const h = new URL(u.href); h.protocol = 'http:';
        try {
          glavna = await skenirajStranicu(context, h.href, o, true);
        } catch (e2) {
          if (e2.kod === 'veza') throw greska('nedostupno', 'Stranica ne odgovara ni preko HTTPS-a ni preko HTTP-a.');
          throw e2;
        }
        napomene.push({ vrsta: 'https', tekst: 'Stranica se ne otvara preko HTTPS-a (sigurne veze), nego samo preko HTTP-a.' });
        u = h;
      } else if (e.kod === 'veza') {
        throw greska('nedostupno', 'Stranica ne odgovara.');
      } else if (/Target closed|Session closed|Protocol error|detached/i.test(String(e.message))) {
        await zatvoriPreglednik();
        throw greska('greska', 'Preglednik se zaustavio tijekom provjere. Pokušajte ponovno.');
      } else throw e;
    }

    const konacni = new URL(glavna.konacni);
    if (konacni.hostname !== u.hostname) await provjeriDns(konacni.hostname);
    if (konacni.protocol === 'http:' && !napomene.some((n) => n.vrsta === 'https')) {
      napomene.push({ vrsta: 'https', tekst: 'Stranica se otvara bez HTTPS-a (sigurne veze).' });
    }

    const podstranice = [];
    const neuspjele = [];
    const izbor = o.maxPodstranica > 0 ? odaberiPodstranice(glavna.podaci.linkovi, konacni, o.maxPodstranica) : [];
    const red = izbor.slice();
    const radnik = async () => {
      while (red.length && preostalo() > o.rokPodstranica + 6000) {
        const url = red.shift();
        try {
          const r = await skenirajStranicu(context, url, Object.assign({}, o, { preporuke: false }), false);
          podstranice.push(r);
        } catch (e) {
          neuspjele.push(url);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, o.paralelno) }, radnik));

    const izPodstranice = podstranice.find((p) => p.podaci && p.podaci.izjava);
    const izjavaUrl = glavna.podaci.izjava || (izPodstranice ? izPodstranice.podaci.izjava : null);
    const izjava = !izjavaUrl ? null : (preostalo() > 9000 ? await provjeriIzjavu(context, izjavaUrl) : { url: izjavaUrl, oblik: 'neprovjereno' });

    const certRez = await cert;
    if (certRez && !certRez.ok && konacni.protocol === 'https:') {
      napomene.push({ vrsta: 'certifikat', tekst: 'SSL certifikat nije ispravan ili je istekao (' + kratko(certRez.kod, 40) + '). Preglednici posjetiteljima mogu prikazati upozorenje.' });
    } else if (certRez && certRez.ok && certRez.istice && new Date(certRez.istice) - Date.now() < 14 * 86400000) {
      napomene.push({ vrsta: 'certifikat', tekst: 'SSL certifikat ističe za manje od 14 dana.' });
    }

    return slozi({ u, konacni, glavna, podstranice, neuspjele, izjava, napomene, trajanje: Date.now() - pocetak });
  } finally {
    await context.close().catch(() => {});
  }
}

/* ---------- ocjena i rezultat ---------- */

function wcagOznake(tags) {
  return (tags || [])
    .filter((t) => /^wcag\d{3,4}$/.test(t))
    .map((t) => {
      const d = t.slice(4);
      return d.length === 3 ? d.split('').join('.') : d[0] + '.' + d[1] + '.' + d.slice(2);
    });
}

function razina(tags) {
  if ((tags || []).some((t) => /^wcag2\d?a$/.test(t))) return 'A';
  if ((tags || []).some((t) => /^wcag2\d?aa$/.test(t) && t !== 'wcag22aa')) return 'AA';
  if ((tags || []).includes('wcag22aa')) return 'AA, WCAG 2.2';
  return null;
}

function stazaStranice(url) {
  try { const x = new URL(url); return decodeURIComponent(x.pathname + x.search).slice(0, 80) || '/'; } catch (e) { return String(url).slice(0, 80); }
}

function dodajProblem(mapa, v, stranica, vrsta) {
  let p = mapa.get(v.id);
  if (!p) {
    p = { id: v.id, impact: vrsta === 'preporuka' ? 'preporuka' : (v.impact || 'moderate'), tags: v.tags, help: v.help, description: v.description, helpUrl: v.helpUrl, primjeri: [], kljucevi: new Set(), stranice: new Set(), ukupno: 0 };
    mapa.set(v.id, p);
  }
  p.stranice.add(stranica);
  for (const n of v.nodes) {
    const k = n.html + '|' + n.target;
    if (p.kljucevi.has(k)) continue; // isti element na više stranica (zaglavlje, podnožje) broji se jednom
    p.kljucevi.add(k);
    p.ukupno++;
    if (p.primjeri.length < 4) p.primjeri.push({ html: n.html, selektor: n.target, stranica });
  }
  if (v.ukupno > v.nodes.length) p.ukupno += v.ukupno - v.nodes.length;
}

function slozi({ u, konacni, glavna, podstranice, neuspjele, izjava, napomene, trajanje }) {
  const sve = [glavna].concat(podstranice || []);
  const obavezni = new Map();
  const preporuke = new Map();
  const prosla = new Set();
  const zaRucno = new Set();

  for (const s of sve) {
    const st = stazaStranice(s.konacni || s.url);
    for (const v of s.obavezno.violations) dodajProblem(obavezni, v, st, 'obavezno');
    s.obavezno.passes.forEach((id) => prosla.add(id));
    s.obavezno.incomplete.forEach((id) => zaRucno.add(id));
  }
  for (const s of sve) {
    if (!s.preporuke) continue;
    const st = stazaStranice(s.konacni || s.url);
    for (const v of s.preporuke.violations) {
      if (PREPORUKE_BEZ.has(v.id) || obavezni.has(v.id)) continue;
      dodajProblem(preporuke, v, st, 'preporuka');
    }
  }
  for (const id of obavezni.keys()) prosla.delete(id);

  const g = glavna.podaci;
  const dodatni = [];

  if (glavna.reflow && glavna.reflow.sadrzaj > glavna.reflow.sirina + 4) {
    dodatni.push({
      id: 'reflow-320', impact: 'serious', tags: ['wcag2aa', 'wcag1410'], ukupno: 1, stranice: new Set(['/']),
      naslov: 'Sadržaj ne stane na uski zaslon (320 px)',
      zasto: 'Na mobitelu ili kod povećanja na 400 % korisnik mora pomicati stranicu vodoravno da bi pročitao svaki redak.',
      popravak: 'Elementi s fiksnom širinom (tablice, slike, izbornici) trebaju se prilagoditi širini zaslona; široke tablice stavite u okvir s vlastitim pomicanjem.',
      primjeri: (glavna.reflow.prelaze || []).map((h) => ({ html: h, selektor: '', stranica: '/' }))
    });
  }

  if (/^en/i.test(g.jezik) && g.hrZnakovi > 10 && g.hrRijeci > g.enRijeci * 2) {
    dodatni.push({
      id: 'krivi-jezik', impact: 'serious', tags: ['wcag2a', 'wcag311'], ukupno: 1, stranice: new Set(['/']),
      naslov: 'Stranica je označena kao engleska, a tekst je na hrvatskom',
      zasto: 'Čitač zaslona hrvatski tekst čita engleskim izgovorom, pa je slijepim osobama nerazumljiv.',
      popravak: 'U oznaci <html> promijenite lang="' + kratko(g.jezik, 10) + '" u lang="hr".',
      primjeri: [{ html: '<html lang="' + kratko(g.jezik, 10) + '">', selektor: 'html', stranica: '/' }]
    });
  }

  const fokus = glavna.fokus || [];
  const nevidljivi = fokus.filter((f) => !f.vidljiv);
  const fokusPao = fokus.length >= 3 && nevidljivi.length / fokus.length >= 0.5;
  if (fokusPao) {
    dodatni.push({
      id: 'fokus-nevidljiv', impact: 'serious', tags: ['wcag2aa', 'wcag247'], ukupno: nevidljivi.length, stranice: new Set(['/']),
      naslov: 'Ne vidi se gdje je fokus tipkovnice',
      zasto: 'Osobe koje stranicu koriste samo tipkovnicom (zbog motoričkih teškoća ili slabovidnosti) ne vide na kojoj su poveznici ili gumbu.',
      popravak: 'Ne uklanjajte obrub fokusa (outline: none) bez zamjene; dodajte jasan stil za :focus-visible, npr. obrub od 2 piksela u kontrastnoj boji.',
      primjeri: nevidljivi.slice(0, 3).map((f) => ({ html: f.html, selektor: '', stranica: '/' }))
    });
  }

  const naslovi = sve.map((x) => (x.podaci && x.podaci.naslov || '').trim().toLowerCase()).filter(Boolean);
  if (sve.length >= 3 && naslovi.length === sve.length && new Set(naslovi).size === 1) {
    dodatni.push({
      id: 'isti-naslov', impact: 'moderate', tags: ['wcag2a', 'wcag242'], ukupno: sve.length, stranice: new Set(sve.map((x) => stazaStranice(x.konacni || x.url))),
      naslov: 'Sve stranice imaju isti naslov',
      zasto: 'Korisnik čitača zaslona i svatko s više otvorenih kartica ne razlikuje stranice po naslovu.',
      popravak: 'Svaka stranica treba svoj naslov (title), npr. „Natječaji – Općina …”, „Kontakt – Općina …”.',
      primjeri: [{ html: '<title>' + kratko(sve[0].podaci.naslov, 120) + '</title>', selektor: 'title', stranica: '/' }]
    });
  }

  const sAutoplayom = sve.filter((s) => s.podaci && s.podaci.videoAuto > 0);
  if (sAutoplayom.length) {
    dodatni.push({
      id: 'zvuk-automatski', impact: 'serious', tags: ['wcag2a', 'wcag142'], ukupno: sAutoplayom.length, stranice: new Set(sAutoplayom.map((s) => stazaStranice(s.konacni))),
      naslov: 'Video ili zvuk se sam pokreće',
      zasto: 'Zvuk koji kreće sam prekriva čitač zaslona, pa slijepa osoba ne čuje ništa drugo.',
      popravak: 'Isključite automatsko pokretanje ili video pokrenite bez zvuka (muted) i dodajte gumb za zaustavljanje.',
      primjeri: []
    });
  }

  const izjavaNalazi = [];
  if (!izjava) {
    izjavaNalazi.push('nema');
  } else if (izjava.oblik === 'stranica') {
    if (!izjava.uskladenost) izjavaNalazi.push('U izjavi nije naveden stupanj usklađenosti (usklađena, djelomično usklađena ili nije usklađena).');
    if (!izjava.datum) izjavaNalazi.push('U izjavi nije pronađen datum pripreme ili ažuriranja.');
    if (!izjava.kontakt) izjavaNalazi.push('U izjavi nije pronađen kontakt (e-pošta) za prijavu problema s pristupačnošću.');
    if (!izjava.povjerenik) izjavaNalazi.push('U izjavi nije naveden Povjerenik za informiranje kao tijelo nadležno za praćenje provedbe.');
  }
  if (izjavaNalazi.length) {
    const nema = !izjava;
    const hr = PRAVILA['izjava-o-pristupacnosti'];
    dodatni.push({
      id: nema ? 'izjava-o-pristupacnosti' : 'izjava-nepotpuna', impact: nema ? 'serious' : 'moderate', tags: [], ukupno: nema ? 1 : izjavaNalazi.length, stranice: new Set(['/']),
      naslov: nema ? 'Nije pronađena Izjava o pristupačnosti' : 'Izjava o pristupačnosti je nepotpuna',
      zasto: nema ? hr.zasto : 'Propisani predložak traži stupanj usklađenosti, popis nepristupačnog sadržaja, datum, kontakt za povratne informacije i podatke o postupku praćenja provedbe.',
      popravak: nema ? hr.popravak : izjavaNalazi.join(' '),
      primjeri: [], izjava: true
    });
  }

  // ocjena: 100 × prođeno / (prođeno + palo), težine prema utjecaju pravila
  const obvezniPopis = Array.from(obavezni.values()).concat(dodatni);
  let prolaz = 0;
  for (const id of prosla) prolaz += TEZINA[UTJECAJ[id] || 'serious'];
  if (glavna.reflow && !dodatni.some((d) => d.id === 'reflow-320')) prolaz += TEZINA.serious;
  if (fokus.length >= 3 && !fokusPao) prolaz += TEZINA.serious;
  if (sve.length >= 3 && !dodatni.some((d) => d.id === 'isti-naslov')) prolaz += TEZINA.moderate;
  if (g.jezik && !dodatni.some((d) => d.id === 'krivi-jezik')) prolaz += TEZINA.serious;
  if (izjava && !dodatni.some((d) => d.izjava)) prolaz += TEZINA.serious;
  let pad = 0;
  for (const p of obvezniPopis) {
    const t = TEZINA[p.impact] || 4;
    const brojFaktor = Math.min(0.6, Math.log10(Math.max(p.ukupno, 1)) * 0.3);
    const stranicaFaktor = Math.min(0.3, ((p.stranice ? p.stranice.size : 1) - 1) * 0.1);
    pad += t * (1 + brojFaktor + stranicaFaktor);
  }
  const prepPopis = Array.from(preporuke.values());
  const osnova = prolaz + pad > 0 ? 100 * prolaz / (prolaz + pad) : 100;
  const ocjena = Math.max(0, Math.min(100, Math.round(osnova - Math.min(PREPORUKA_MAX, prepPopis.length * PREPORUKA_BOD))));

  const brojac = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  obvezniPopis.forEach((p) => { brojac[p.impact] = (brojac[p.impact] || 0) + 1; });

  const red = { critical: 0, serious: 1, moderate: 2, minor: 3, preporuka: 4 };
  const uIzlaz = (p) => {
    const hr = PRAVILA[p.id];
    const naslov = p.naslov || (hr ? hr.naslov : p.help);
    return {
      pravilo: p.id,
      tezina: p.impact,
      tezina_hr: IMPACT_HR[p.impact] || p.impact,
      broj: p.ukupno,
      stranica: p.stranice ? p.stranice.size : 1,
      naslov,
      zasto: p.zasto || (hr ? hr.zasto : p.description),
      popravak: p.popravak || (hr ? hr.popravak : null),
      wcag: wcagOznake(p.tags),
      razina: razina(p.tags),
      vise: p.helpUrl || null,
      primjeri: (p.primjeri || []).slice(0, 4),
      izjava: !!p.izjava
    };
  };
  const problemi = obvezniPopis.map(uIzlaz).sort((a, b) => (red[a.tezina] - red[b.tezina]) || (b.broj - a.broj));
  const preporukeIzlaz = prepPopis.map(uIzlaz).sort((a, b) => b.broj - a.broj);

  // tehničke napomene (ne ulaze u ocjenu)
  const dok = sve.reduce((n, s) => n + (s.podaci ? s.podaci.dokumenti : 0), 0);
  const mn = (n, j, d, m) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? j : (a >= 2 && a <= 4 && (b < 12 || b > 14) ? d : m); };
  if (dok > 0) napomene.push({ vrsta: 'dokumenti', tekst: 'Na provjerenim stranicama ' + mn(dok, 'je ', 'su ', 'je ') + dok + ' ' + mn(dok, 'poveznica', 'poveznice', 'poveznica') + ' na dokumente (PDF, Word, Excel). I dokumenti moraju biti pristupačni (označeni naslovi, pravi tekst umjesto skena, opisi slika); to se provjerava ručno.' });
  if (izjava && izjava.oblik === 'dokument') napomene.push({ vrsta: 'izjava', tekst: izjava.napomena + ' Bolje ju je objaviti kao web stranicu; sadržaj dokumenta treba provjeriti ručno.' });
  if (izjava && izjava.oblik === 'nedostupna') napomene.push({ vrsta: 'izjava', tekst: izjava.napomena });
  const sitni = sve.reduce((n, s) => n + (s.podaci ? s.podaci.sitniTekst : 0), 0);
  if (sitni > 5) napomene.push({ vrsta: 'tekst', tekst: 'Dio teksta (' + sitni + ' odlomaka) je manji od 11 piksela, što slabovidni teško čitaju.' });
  if (sve.some((x) => x.podaci && x.podaci.overlay)) napomene.push({ vrsta: 'traka', tekst: 'Stranica ima traku ili alat za pristupačnost (povećanje slova, kontrast i sl.). Takvi alati ne ispravljaju greške u kodu stranice i ne čine je usklađenom sa zakonom; korisnici s pomoćnim tehnologijama ih uglavnom ne koriste.' });
  if (sve.some((x) => x.bezJs)) napomene.push({ vrsta: 'javascript', tekst: 'JavaScript stranice ometa automatsku provjeru, pa je dio stranica provjeren bez njega. Sadržaj koji se učitava skriptama treba pregledati ručno.' });
  if (g.h1 === 0) napomene.push({ vrsta: 'struktura', tekst: 'Naslovnica nema glavni naslov (h1), pa se korisnici čitača zaslona teže snalaze.' });
  if (neuspjele && neuspjele.length) napomene.push({ vrsta: 'podstranice', tekst: neuspjele.length + (neuspjele.length === 1 ? ' podstranica se nije otvorila' : ' podstranice se nisu otvorile') + ' u zadanom vremenu, pa nisu ušle u provjeru.' });

  const zaRucnoIds = Array.from(zaRucno).filter((id) => !obavezni.has(id));

  return {
    url: u.href,
    konacni_url: konacni.href,
    domena: konacni.hostname.replace(/^www\./, ''),
    naslov: kratko(g.naslov, 200),
    ocjena,
    pogreske: problemi.reduce((n, p) => n + p.broj, 0),
    kriticne: brojac.critical,
    ozbiljne: brojac.serious,
    umjerene: brojac.moderate,
    manje: brojac.minor,
    pravila_prosla: prosla.size,
    pravila_pala: problemi.length,
    izjava_pronadjena: !!izjava,
    izjava_url: izjava ? izjava.url : null,
    trajanje_ms: trajanje,
    rezultat: {
      verzija: 2,
      standard: 'WCAG 2.1 A i AA (axe-core ' + AXE_VERZIJA + ') i dodatne provjere',
      jezik_stranice: g.jezik,
      stranice: sve.map((s) => ({ url: s.konacni || s.url, staza: stazaStranice(s.konacni || s.url), naslov: kratko(s.podaci && s.podaci.naslov, 120), problema: s.obavezno.violations.length })),
      obuhvat: { pregledano: sve.length, neuspjelo: (neuspjele || []).length },
      za_rucnu_provjeru: zaRucnoIds.length,
      za_rucnu_provjeru_pravila: zaRucnoIds.slice(0, 20),
      reflow: glavna.reflow ? { sirina: glavna.reflow.sirina, sadrzaj: glavna.reflow.sadrzaj } : null,
      fokus: fokus.length ? { provjereno: fokus.length, nevidljivo: nevidljivi.length } : null,
      izjava: izjava || null,
      problemi,
      preporuke: preporukeIzlaz,
      napomene
    }
  };
}

module.exports = { skeniraj, normalizirajUrl, slozi, odaberiPodstranice, zatvoriPreglednik, AXE_VERZIJA };
