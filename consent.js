/*
 * MangAI – privola za kolačiće + Google Analytics 4
 *
 * Google Analytics se NE učitava dok posjetitelj ne klikne "Prihvati".
 * Odbijanje je jednako lako kao prihvaćanje; izbor se pamti 12 mjeseci
 * (localStorage "mangai_consent"), a može se promijeniti bilo kad preko
 * poveznice "Postavke kolačića" u podnožju ili gumba u pravilima privatnosti
 * (element s atributom data-cookie-settings).
 *
 * Događaji koji se šalju uz automatsko mjerenje GA4:
 *   generate_lead  – slanje kontakt forme
 *   contact_click  – klik na telefon / e-poštu (method: phone | email)
 *   chat_open      – otvaranje savjetnika
 *   ulaz           – klik na označeni ulaz (data-mjesto): cilj skener | savjetnik | poziv | upit
 *   skener_ulaz, scanner_complete, skener_greska, skener_odabir – stranica skenera (assets/v2/pristupacnost.js)
 *   advisor_start  – prva poruka posjetitelja savjetniku; advisor_lead – sažetak prenesen u obrazac (chat-widget.js)
 *   demo_open      – klik na primjer (/demo/…, /ogledno/…), s nazivom primjera
 *   procurement_contact_click – klik na e-poštu „Poziv za dostavu ponude”
 *   upit_prijenos  – nalaz ili sažetak prenesen u obrazac (chat-widget.js)
 *   upit_poslan    – potvrđeno slanje: povratak s FormSubmita (?sent=true)
 *   oblacic_prikaz, oblacic_klik – oblačić uz gumb savjetnika (chat-widget.js)
 *   kartica_otvorena, lead_poslan – kartica za kontakt u savjetniku otvorena / poslana (s načinom javljanja, bez kontakta)
 * Svi nose samo oznaku mjesta na webu (mjesto) i vrstu koraka. Kontakt, tekst razgovora i adrese skeniranih
 * stranica ne šalju se; na stranici skenera iz adrese stranice uklanja se upit (?url=, ?id=).
 * Drugi skripti mogu slati događaje preko window.mangaiTrack(ime, parametri).
 */
(function () {
  'use strict';

  var GA_ID = 'G-DK6WC08EJG'; // GA4 Measurement ID (Admin → Data streams → mangai.hr)
  var KEY = 'mangai_consent';
  var VERSION = 1;
  var MAX_AGE = 365 * 24 * 60 * 60 * 1000;

  var lang = (document.documentElement.lang || 'hr').slice(0, 2) === 'en' ? 'en' : 'hr';
  var T = {
    hr: {
      title: 'Kolačići',
      text: 'Uz vaš pristanak koristimo Google Analytics da vidimo koliko ljudi posjećuje stranicu i što čitaju. Bez pristanka se ne učitava.',
      accept: 'Prihvati',
      reject: 'Odbij',
      more: 'Pravila privatnosti',
      privacy: '/privacy_hr.html',
      settings: 'Postavke kolačića',
      aria: 'Obavijest o kolačićima'
    },
    en: {
      title: 'Cookies',
      text: 'With your consent we use Google Analytics to see how many people visit the site and what they read. Nothing loads without consent.',
      accept: 'Accept',
      reject: 'Reject',
      more: 'Privacy policy',
      privacy: '/privacy.html',
      settings: 'Cookie settings',
      aria: 'Cookie notice'
    }
  }[lang];

  var sentAtLoad = /[?&]sent=true(&|#|$)/.test(location.search);
  var gaReady = /^G-[A-Z0-9]{6,}$/.test(GA_ID) && GA_ID !== 'G-XXXXXXXXXX';
  var gaLoaded = false;

  // ---------- spremanje izbora ----------
  function readChoice() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return null;
      var c = JSON.parse(raw);
      if (!c || c.v !== VERSION || typeof c.analytics !== 'boolean') return null;
      if (Date.now() - (c.ts || 0) > MAX_AGE) return null;
      return c;
    } catch (e) { return null; }
  }

  /* Izbor iz ovog posjeta kad ga preglednik ne može spremiti (privatni način rada). */
  var memoryChoice = null;

  /* Trenutačna privola: true (prihvaćeno), false (odbijeno ili povučeno), null (još nema odluke).
     Čita se pri svakom slanju događaja, pa vrijedi i izbor promijenjen u drugoj kartici. */
  function consentNow() {
    var c = readChoice();
    if (c) return c.analytics;
    return memoryChoice;
  }

  function saveChoice(analytics) {
    memoryChoice = analytics;
    try {
      localStorage.setItem(KEY, JSON.stringify({ v: VERSION, analytics: analytics, ts: Date.now() }));
    } catch (e) { /* privatni način rada i sl. – izbor vrijedi do kraja posjeta */ }
  }

  // ---------- Google Analytics ----------
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }

  gtag('consent', 'default', {
    analytics_storage: 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied'
  });

  function loadGA() {
    if (gaLoaded || !gaReady) return;
    gaLoaded = true;
    window.gtag = gtag;
    gtag('consent', 'update', { analytics_storage: 'granted' });
    gtag('js', new Date());
    var cfg = { allow_google_signals: false, allow_ad_personalization_signals: false };
    /* skener: adresa provjerene stranice može stajati u ?url=, pa se u analitiku šalje stranica bez upita */
    if (/^\/pristupacnost\//.test(location.pathname)) cfg.page_location = location.origin + location.pathname;
    gtag('config', GA_ID, cfg);
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_ID);
    document.head.appendChild(s);
  }

  function removeGACookies() {
    var host = location.hostname;
    var parts = host.split('.');
    var domains = ['', host, '.' + host];
    if (parts.length > 2) domains.push('.' + parts.slice(-2).join('.'));
    document.cookie.split(';').forEach(function (c) {
      var name = c.split('=')[0].trim();
      if (name === '_ga' || name.indexOf('_ga_') === 0 || name === '_gid' || name === '_gat') {
        domains.forEach(function (d) {
          document.cookie = name + '=; Max-Age=0; path=/' + (d ? '; domain=' + d : '');
        });
      }
    });
  }

  function applyChoice(analytics) {
    if (analytics) {
      if (gaLoaded) gtag('consent', 'update', { analytics_storage: 'granted' }); // ponovno prihvaćanje nakon povlačenja
      else loadGA();
      flushQueue(true);
    } else {
      flushQueue(false);
      if (gaLoaded) gtag('consent', 'update', { analytics_storage: 'denied' });
      removeGACookies();
    }
  }

  /* Slanje događaja. Privola se provjerava pri SVAKOM slanju, ne samo pri učitavanju:
     - prihvaćeno: događaj se šalje;
     - odbijeno ili povučeno: događaj se odbacuje (ne čeka, pa ga ni kasnije prihvaćanje ne šalje);
     - još nema odluke: događaj čeka u redu i šalje se samo ako posjetitelj prihvati. */
  var queue = [];
  window.mangaiTrack = function (name, params) {
    var c = consentNow();
    if (c === false) { queue = []; return; }
    if (c === true && gaLoaded) { gtag('event', name, params || {}); return; }
    if (queue.length < 20) queue.push([name, params || {}]);
  };
  function flushQueue(send) {
    var q = queue; queue = [];
    if (send && consentNow() === true && gaLoaded) q.forEach(function (e) { gtag('event', e[0], e[1]); });
  }

  /* Oznaka mjesta na webu s kojeg je posjetitelj krenuo prema skeneru, savjetniku ili obrascu (bez osobnih podataka). */
  var MJESTO_KEY = 'mangai_mjesto';
  function setMjesto(v) {
    try { sessionStorage.setItem(MJESTO_KEY, String(v).slice(0, 40)); } catch (e) { /* ništa */ }
  }
  function getMjesto() {
    try { return sessionStorage.getItem(MJESTO_KEY) || 'izravno'; } catch (e) { return 'izravno'; }
  }

  // ---------- banner ----------
  var css = '' +
    '.mg-cc{position:fixed;left:20px;bottom:20px;z-index:1001;width:min(400px,calc(100vw - 40px));' +
    'background:#0D1514;color:#fff;border:1px solid #2A3634;border-radius:6px;padding:18px 18px 16px;' +
    'box-shadow:0 18px 48px rgba(0,0,0,.28);font-family:Geist,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;' +
    'font-size:14px;line-height:1.5;opacity:0;transform:translateY(12px);transition:opacity .35s cubic-bezier(.2,.8,.2,1),transform .35s cubic-bezier(.2,.8,.2,1)}' +
    '.mg-cc.is-in{opacity:1;transform:none}' +
    '.mg-cc h2{margin:0 0 6px;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#FFC93C}' +
    '.mg-cc p{margin:0 0 14px;color:rgba(255,255,255,.86)}' +
    '.mg-cc p a{color:#fff;text-decoration:underline;text-underline-offset:3px}' +
    '.mg-cc-row{display:flex;gap:8px}' +
    '.mg-cc button{flex:1;height:38px;border-radius:4px;font:500 13px/1 Geist,ui-sans-serif,system-ui,sans-serif;' +
    'letter-spacing:.02em;text-transform:uppercase;cursor:pointer;transition:background .2s,color .2s,border-color .2s}' +
    '.mg-cc .mg-cc-yes{background:#FFC93C;color:#0F1D1B;border:1px solid #FFC93C}' +
    '.mg-cc .mg-cc-yes:hover{background:#fff;border-color:#fff}' +
    '.mg-cc .mg-cc-no{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.55)}' +
    '.mg-cc .mg-cc-no:hover{border-color:#fff;background:rgba(255,255,255,.08)}' +
    '.mg-cc button:focus-visible,.mg-cc a:focus-visible{outline:2px solid #FFC93C;outline-offset:2px}' +
    '.mg-cc-link{background:none;border:0;padding:0;font:inherit;color:inherit;cursor:pointer;text-align:left}' +
    '.mg-cc-link:hover{text-decoration:underline;text-underline-offset:3px}' +
    '@media (max-width:560px){.mg-cc{left:12px;right:12px;bottom:12px;width:auto}}' +
    '@media (prefers-reduced-motion:reduce){.mg-cc{transition:none}}';

  var banner = null;

  function injectCSS() {
    if (document.getElementById('mg-cc-css')) return;
    var st = document.createElement('style');
    st.id = 'mg-cc-css';
    st.textContent = css;
    document.head.appendChild(st);
  }

  function closeBanner() {
    if (!banner) return;
    var b = banner;
    banner = null;
    b.classList.remove('is-in');
    setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, 350);
  }

  function choose(analytics) {
    saveChoice(analytics);
    applyChoice(analytics);
    closeBanner();
  }

  function showBanner() {
    if (banner) return;
    injectCSS();
    banner = document.createElement('section');
    banner.className = 'mg-cc';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', T.aria);
    banner.innerHTML =
      '<h2>' + T.title + '</h2>' +
      '<p>' + T.text + ' <a href="' + T.privacy + '">' + T.more + '</a></p>' +
      '<div class="mg-cc-row">' +
      '<button type="button" class="mg-cc-no">' + T.reject + '</button>' +
      '<button type="button" class="mg-cc-yes">' + T.accept + '</button>' +
      '</div>';
    banner.querySelector('.mg-cc-yes').addEventListener('click', function () { choose(true); });
    banner.querySelector('.mg-cc-no').addEventListener('click', function () { choose(false); });
    document.body.appendChild(banner);
    requestAnimationFrame(function () { requestAnimationFrame(function () { if (banner) banner.classList.add('is-in'); }); });
  }

  window.mangaiCookieSettings = showBanner;

  // ---------- "Postavke kolačića" u podnožju ----------
  function addFooterLink() {
    var privacyLink = document.querySelector('footer a[href*="privacy"]');
    if (!privacyLink) return;
    var li = privacyLink.closest('li');
    if (!li || li.parentNode.querySelector('[data-cookie-settings]')) return;
    injectCSS();
    var item = document.createElement('li');
    item.innerHTML = '<button type="button" class="mg-cc-link" data-cookie-settings>' + T.settings + '</button>';
    li.parentNode.insertBefore(item, li.nextSibling);
  }

  // ---------- praćenje događaja ----------
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('[data-cookie-settings]')) { e.preventDefault(); showBanner(); return; }
    var ulaz = t.closest('[data-mjesto]');
    if (ulaz) {
      var m = ulaz.getAttribute('data-mjesto');
      var href = ulaz.getAttribute('href') || '';
      var cilj = href.indexOf('mailto:') === 0 ? 'poziv' : href.indexOf('/pristupacnost') === 0 ? 'skener' : ulaz.hasAttribute('data-open-chat') ? 'savjetnik' : 'upit';
      setMjesto(m);
      window.mangaiTrack('ulaz', { mjesto: m, cilj: cilj });
    }
    var demo = t.closest('a[href^="/demo/"], a[href^="/ogledno/"]');
    if (demo) {
      var seg = (demo.getAttribute('href') || '').split('/').filter(Boolean);
      window.mangaiTrack('demo_open', { demo: String(seg[1] || seg[0] || '').slice(0, 40), mjesto: ulaz ? ulaz.getAttribute('data-mjesto') : location.pathname.slice(0, 40) });
    }
    var a = t.closest('a[href^="tel:"], a[href^="mailto:"]');
    if (a && /subject=Poziv/i.test(a.getAttribute('href'))) {
      window.mangaiTrack('procurement_contact_click', { mjesto: ulaz ? ulaz.getAttribute('data-mjesto') : location.pathname.slice(0, 40) });
    }
    if (a) {
      window.mangaiTrack('contact_click', { method: a.getAttribute('href').indexOf('tel:') === 0 ? 'phone' : 'email', mjesto: ulaz ? ulaz.getAttribute('data-mjesto') : 'ostalo' });
      return;
    }
    if (t.closest('.mangai-chat-launcher')) window.mangaiTrack('chat_open');
  });

  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (f && f.id === 'contact-form') {
      var src = upitIzvor();
      window.mangaiTrack('generate_lead', { form: location.pathname, izvor: src.izvor, mjesto: src.mjesto });
      zabiljeziSlanje(src);
    }
  }, true);

  /* Odakle je upit došao u obrazac: 'skener', 'savjetnik', 'savjetnik_skener' ili 'obrazac' (ručno ispunjen). */
  function upitIzvor() {
    var o = null;
    try { o = JSON.parse(sessionStorage.getItem('mangai_upit_izvor') || 'null'); } catch (e) { o = null; }
    return { izvor: (o && o.izvor) || 'obrazac', mjesto: (o && o.mjesto) || getMjesto() };
  }

  /* Pokrenuto slanje ovog obrasca u ovoj sesiji. Potvrda (?sent=true) vrijedi samo uz ovu oznaku, za isti obrazac,
     u roku od pola sata i najviše jednom. Oznaka pamti i koji je nacrt poslan, pa se briše samo taj. */
  var SLANJE_KEY = 'mangai_upit_slanje';
  var SLANJE_MAX_MS = 30 * 60 * 1000;

  function nacrtKljuc() {
    try {
      var d = JSON.parse(sessionStorage.getItem('mangai_upit_nacrt') || 'null');
      return d && typeof d.kljuc === 'string' ? d.kljuc : null;
    } catch (e) { return null; }
  }

  function zabiljeziSlanje(src) {
    try {
      sessionStorage.setItem(SLANJE_KEY, JSON.stringify({ form: location.pathname, t: Date.now(), izvor: src.izvor, mjesto: src.mjesto, nacrt: nacrtKljuc() }));
    } catch (e) { /* bez pohrane potvrda se ne bilježi */ }
  }

  /* Je li ovo stvarni povratak sa slanja ovog obrasca? Provjera troši oznaku pokrenutog slanja, pa za jedno slanje
     vrijedi jednom. Vraća oznaku slanja ili null (stara ili podijeljena poveznica, osvježavanje, drugi obrazac, isteklo). */
  function stvarniPovratak() {
    var s = null;
    try { s = JSON.parse(sessionStorage.getItem(SLANJE_KEY) || 'null'); } catch (e) { s = null; }
    if (!s || s.form !== location.pathname || typeof s.t !== 'number' || Date.now() - s.t > SLANJE_MAX_MS || Date.now() < s.t) return null;
    try { sessionStorage.removeItem(SLANJE_KEY); } catch (e) { return null; }
    return s;
  }

  /* Povratak na ?sent=true. Jedna provjera odlučuje o sve tri radnje: prikazu potvrde, događaju upit_poslan i brisanju
     poslanog nacrta. Bez stvarnog povratka obrazac ostaje vidljiv, ništa se ne bilježi i ništa se ne briše.
     Prikaz potvrde ne ovisi o analitičkoj privoli. Poziva se odmah pri učitavanju skripte (obrazac je već u dokumentu),
     prije skripte savjetnika koja u vidljiv obrazac vraća sačuvani nacrt. */
  function potvrdiSlanje() {
    if (!sentAtLoad) return;
    try {
      var u = new URL(location.href);
      u.searchParams.delete('sent');
      history.replaceState({}, document.title, u.pathname + u.search + u.hash);
    } catch (e) { /* adresa ostaje, potvrda svejedno vrijedi najviše jednom */ }
    var s = stvarniPovratak();
    if (!s) return;
    var f = document.getElementById('contact-form');
    var ok = document.getElementById('contact-success');
    if (f && ok) { f.hidden = true; ok.hidden = false; }
    window.mangaiTrack('upit_poslan', { izvor: String(s.izvor || 'obrazac').slice(0, 40), mjesto: String(s.mjesto || 'izravno').slice(0, 40), form: location.pathname });
    try {
      /* briše se samo nacrt koji je poslan; nacrt nastao nakon toga ostaje */
      if (nacrtKljuc() === (s.nacrt || null)) {
        sessionStorage.removeItem('mangai_upit_nacrt');
        sessionStorage.removeItem('mangai_upit_izvor');
      }
    } catch (e) { /* ništa */ }
  }

  /* Pregledne i lokalne adrese (ne mangai.hr): obrazac ide na testno odredište koje ništa ne šalje i ne sprema. */
  function testnoOdrediste() {
    if (/(^|\.)mangai\.hr$/.test(location.hostname)) return;
    var f = document.getElementById('contact-form');
    if (!f || !/formsubmit\.co/.test(f.getAttribute('action') || '')) return;
    f.setAttribute('action', '/api/test-upit');
    var next = f.querySelector('input[name="_next"]');
    /* testno odredište samo bira odredište potvrde iz zatvorenog popisa; vrijednost služi kao ključ */
    if (next) next.value = next.value.replace(/^https:\/\/mangai\.hr/, '');
    var n = document.createElement('p');
    n.className = 'mangai-test-note full';
    n.setAttribute('style', 'grid-column:1/-1;margin:0 0 4px;padding:8px 12px;border:1px dashed #8A5B00;border-radius:6px;font-size:.9rem;color:#1B2321;background:#fff');
    n.textContent = 'Testna adresa: obrazac ide na testno odredište. Ništa se ne šalje na info@mangai.hr i ništa se ne sprema.';
    f.insertBefore(n, f.firstChild);
  }

  // ---------- start ----------
  function init() {
    testnoOdrediste();
    if (!gaReady) return; // bez ID-a nema ni banera ni poveznice
    addFooterLink();
    var c = readChoice();
    if (c) applyChoice(c.analytics);
    else showBanner();
  }

  potvrdiSlanje(); // prije odluke o privoli događaj čeka u redu; prikaz potvrde ne čeka ništa
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
