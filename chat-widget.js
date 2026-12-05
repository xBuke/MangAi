/* MangAI savjetnik – odgovara na pitanja iz sadržaja mangai.hr (AI, /api/chat),
 * a vođeni tijek "za koga je projekt → prijedlog → ponuda" ostaje kao sporedna opcija.
 *
 * Sadržaj za brze odgovore i vođeni tijek: /chat/knowledge.hr.json i /chat/knowledge.en.json
 * (koriste se i kao rezerva kad AI nije dostupan).
 * Otvaranje: element s data-open-chat="1" (s data-chat-flow="..." pokreće vođeni tijek),
 * ili window.MangAIChat.open() / .open('savjetnik') / .ask('pitanje').
 */
(function () {
  'use strict';

  var knowledge = null;
  var root = null;
  var panel = null;
  var launcher = null;
  var messagesEl = null;
  var quickRepliesEl = null;
  var inputForm = null;
  var inputEl = null;
  var sendBtn = null;
  var flowState = null;
  var answers = [];
  var history = [];       // razgovor s AI-jem: [{ role, content }]
  var transcript = [];    // prikazane poruke: [{ text, isUser, html }]
  var pending = false;
  var lastFocus = null;
  var summaryBar = null;
  var summaryView = null;
  var summaryOffered = false;
  /* Kontekst razgovora: '' (općenito), 'javni' ili 'poslovni'. Dolazi sa stranice s koje je savjetnik otvoren, a posjetitelj ga može promijeniti. */
  var kontekst = /^\/(en\/)?javni-sektor/.test(window.location.pathname) ? 'javni' : /^\/usluge\//.test(window.location.pathname) ? 'poslovni' : '';
  var contextSelect = null, govLine = null;
  var kontekstChosen = false;   // posjetitelj je na ovoj stranici sam odabrao kontekst (ulaz s kartice ili izbornik)  // savjetnik je predložio kontakt ili sažetak
  var summaryBusy = false;
  var leadSent = false;          // kartica je poslana u ovom razgovoru: traka „Ostavite kontakt” se više ne nudi
  var cardAfterReply = false;   // odgovor je nosio oznaku kontakta: kartica se otvara kad zahtjev završi
  var sken = null;             // kontekst skeniranja pristupačnosti: { id, povratak, opis } (postavlja stranica skenera)
  var summaryRun = 0;          // povećava se pri svakom otvaranju/zatvaranju pogleda, pa zakašnjeli odgovor ne oživi zatvoren pogled

  var CONTACT_SECTION_ID = 'contact';
  var CONTACT_FORM_ID = 'contact-form';
  var GUIDED_FLOW = 'savjetnik';
  var FLOW_ALIASES = { ai_savjetnik: 'savjetnik', discovery: 'savjetnik' };
  var CHAT_API = '/api/chat';
  var STORE_KEY = 'mangai-chat-v2';
  var MAX_HISTORY = 40;           // poruka povijesti (posjetitelj i savjetnik), kao LIMITS.maxMessages na poslužitelju
  var MAX_INPUT = 1000;           // jedna poruka posjetitelja
  var MAX_REPLY = 5000;           // jedan odgovor savjetnika u povijesti
  var SESSION_KEY = 'mangai-chat-sesija';

  /* Nasumična oznaka razgovora (samo za statistiku, ne identificira osobu). */
  var sesija = (function () {
    var id = null;
    try { id = sessionStorage.getItem(SESSION_KEY); } catch (e) { /* ništa */ }
    if (!id || !/^[a-z0-9]{8,40}$/i.test(id)) {
      id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      try { sessionStorage.setItem(SESSION_KEY, id); } catch (e) { /* ništa */ }
    }
    return id;
  })();

  var isEn = (function () {
    var path = (window.location && window.location.pathname) || '';
    var lang = (document.documentElement && document.documentElement.getAttribute('lang')) || '';
    return path.indexOf('/en') === 0 || lang === 'en';
  })();

  var KNOWLEDGE_URL = isEn ? '/chat/knowledge.en.json' : '/chat/knowledge.hr.json';
  var CONTACT_PAGE = isEn ? '/en/#contact' : '/kontakt/';

  var STRINGS = isEn ? {
    launcher: 'Let\'s talk?',
    launcherAria: 'Talk to the MangAI advisor',
    title: 'MangAI advisor',
    subtitle: 'AI advisor. Rough estimates here; exact scope, deadline and price in a written quote.',
    nudge: 'Tell us what slows your business down, and we\'ll tell you how we would solve it and how long it would take.',
    nudgeClose: 'Hide',
    closeAria: 'Close the advisor',
    restart: 'New chat',
    welcome: 'Hello! Tell us what slows your business down, and we\'ll tell you how we would solve it and roughly how long it would take.',
    welcomes: {},
    inputPlaceholder: 'Type your question…',
    inputLabel: 'Your question',
    sendAria: 'Send question',
    typing: 'Writing an answer',
    aiError: 'I can\'t answer right now.',
    rateLimited: 'You\'ve asked a lot of questions in a short time. Please wait a few minutes, or write to marko@mangai.hr.',
    limitReached: 'This conversation has reached its length limit. Leave your contact: I fill in the card from what we discussed, you check it and send it to Marko.',
    fallbackMessage: 'I don\'t have a ready answer for that. Carry your question over to the enquiry form and we\'ll reply in person.',
    fallbackCta: 'Carry over to the enquiry',
    contactCta: 'Leave your contact',
    softCtaQuestion: 'Would you like us to send you a proposal and a quote?',
    softCtaYes: 'Yes, prepare the enquiry',
    softCtaNo: 'Just looking',
    afterSoftCtaYes: 'Great. I filled in the card from your answers. Add your contact details, check it and send it.',
    afterSoftCtaNo: 'Of course. Ask me anything else below, or call +385 92 355 7476.',
    footerText: 'Prefer to talk?',
    footerPhone: '+385 92 355 7476',
    footerOffer: 'Request a proposal',
    summaryBtn: 'Prepare enquiry summary',
    contextLabel: 'Conversation for',
    contextOptions: ['General', 'Public body', 'Company or trade'],
    starters: {
      javni: ['Can an assistant answer citizens from our regulations?', 'What must a municipality website have?', 'How do you hand over source code and documentation?'],
      poslovni: ['We lose enquiries that arrive through several channels', 'We need an app instead of Excel sheets', 'Can you connect our existing software?']
    },
    govDirect: 'Have a request for quotation ready? Send it to ',
    sourcesLabel: 'Sources',
    summaryTransfer: 'Carry over to the enquiry',
    summaryLocal: 'I could not prepare the summary just now, so I carried over your own messages. Add to them before you carry them over.',
    summaryTransferNote: 'The summary goes into the enquiry form. You enter your contact details there, and the enquiry is sent only when you send it.',
    summaryTransferred: 'The summary is in the enquiry form. Add your contact details and send it when ready.',
    summaryFormNote: 'Carried over from a conversation with the AI advisor on mangai.hr; reviewed by the sender.',
    scanQuestion: 'Explain this accessibility check result: what it means for visitors, what to check first and what needs a manual review.',
    scanFindings: 'Findings',
    scanTransferred: 'The finding is in the enquiry form. Edit the description, add your contact details and send it when ready.',
    draftRestored: 'Your edits are kept. Add your contact details and send it when ready.',
    backToScan: 'Back to the result',
    choose: 'Please choose',
    notSelected: 'Not selected',
    summaryFields: ['Type of organisation', 'Problem and goal', 'Proposed first scope', 'Integrations', 'Known deadline', 'Open questions'],
    summaryHint: 'Check the details and correct anything that is wrong. Nothing is sent from here.',
    summaryPrivacyHref: '/privacy.html',
    summaryLoading: 'Preparing the summary…',
    summaryBack: 'Back to the conversation',
    summaryUnknown: 'not specified',
    cardBtn: 'Leave your contact',
    cardLoading: 'Filling in the card from our conversation…',
    cardHint: 'I filled this in from our conversation. Check it, correct anything that is wrong and send it. Marko will get back to you the way you choose.',
    cardContact: 'Contact',
    cardName: 'Name and surname',
    cardOrg: 'Company or organisation (optional)',
    cardPhone: 'Mobile',
    cardEmail: 'Email',
    cardHow: 'How should we get back to you?',
    cardHowOptions: { poziv: 'Phone call', whatsapp: 'WhatsApp', mail: 'Email' },
    cardWhen: 'When suits you? (optional)',
    cardWhenPlaceholder: 'e.g. tomorrow afternoon',
    cardBudget: 'Rough budget (optional)',
    cardDetails: 'Summary of the conversation',
    cardConsent: 'I agree that MangAI stores this contact and conversation in order to get back to me. Kept for at most 12 months.',
    cardPrivacy: 'Privacy policy',
    cardSend: 'Send to Marko',
    cardSending: 'Sending…',
    cardViaForm: 'Use the enquiry form instead',
    cardErrName: 'Please enter your name.',
    cardErrContact: 'Please enter a mobile number or an email address.',
    cardErrPhone: 'For a call or WhatsApp we need a mobile number.',
    cardErrEmail: 'For a reply by email we need an email address.',
    cardErrBadEmail: 'The email address does not look right.',
    cardErrConsent: 'Please tick the consent so we can store the contact.',
    cardErrSend: 'Sending did not work just now. Try again, or use the enquiry form.',
    cardThanks: 'Thank you, {ime}! Marko has your summary and will get back to you {kako}{kada}.',
    cardThanksHow: { poziv: 'by phone', whatsapp: 'on WhatsApp', mail: 'by email' }
  } : {
    launcher: 'Popričajmo?',
    launcherAria: 'Popričajte s MangAI savjetnikom',
    title: 'MangAI savjetnik',
    subtitle: 'AI savjetnik. Ovdje su okvirne procjene; točan opseg, rok i cijena stižu u pisanoj ponudi.',
    nudge: 'Recite nam što vas muči u poslu, a mi ćemo vam reći kako bismo to riješili i koliko bi trajalo.',
    nudgeClose: 'Sakrij',
    closeAria: 'Zatvori savjetnika',
    restart: 'Novi razgovor',
    welcome: 'Dobar dan! Recite nam što vas muči u poslu, a mi ćemo vam reći kako bismo to riješili i koliko bi okvirno trajalo.',
    /* pozdrav prema stranici s koje je savjetnik otvoren (prvi odgovarajući prefiks putanje) */
    welcomes: {
      '/javni-sektor': 'Dobar dan! Pripremate nabavu web stranice ili digitalne usluge? Recite što vam treba, pa ćemo proći kako bismo to izveli i koliko bi okvirno trajalo.',
      '/usluge/ai-chatbot': 'Dobar dan! Odakle vam najčešće stižu upiti i na što odlazi najviše vremena? Recite nam, pa ćemo vam pokazati kako bi asistent to preuzeo.',
      '/usluge/ai-automatizacija': 'Dobar dan! Koji posao u firmi ručno ponavljate svaki tjedan? Opišite ga, pa ćemo vam reći kako bismo ga automatizirali i koliko bi to trajalo.',
      '/usluge/izrada-web-stranica': 'Dobar dan! Trebate novu stranicu ili srediti postojeću? Recite čime se bavite, pa ćemo predložiti kako bi stranica izgledala i koliko bi trajala izrada.',
      '/usluge/aplikacije-po-mjeri': 'Dobar dan! Što danas vodite u tablicama ili na papiru, a htjeli biste na jednom mjestu? Opišite, pa ćemo vam reći kako bismo to složili.',
      '/usluge/odrzavanje': 'Dobar dan! Imate stranicu koju netko treba održavati ili srediti? Recite što vas muči s njom.',
      '/pristupacnost': 'Dobar dan! Zanima vas što znači nalaz provjere ili što prvo popraviti? Pitajte. Nalaze možemo i ispraviti umjesto vas.',
      '/blog/': 'Dobar dan! Imate pitanje o ovoj temi ili konkretan problem u poslu? Pitajte, odgovaram odmah.'
    },
    inputPlaceholder: 'Napišite pitanje…',
    inputLabel: 'Vaše pitanje',
    sendAria: 'Pošalji pitanje',
    typing: 'Pišem odgovor',
    aiError: 'Trenutno ne mogu odgovoriti.',
    rateLimited: 'Postavili ste puno pitanja u kratkom vremenu. Pričekajte nekoliko minuta ili pišite na marko@mangai.hr.',
    limitReached: 'Ovaj razgovor je dosegnuo ograničenje duljine. Ostavite kontakt: karticu popunim iz dosadašnjeg razgovora, vi je provjerite i pošaljete Marku.',
    fallbackMessage: 'Na to nemam spreman odgovor. Prenesite pitanje u obrazac za upit i odgovorit ćemo vam osobno.',
    fallbackCta: 'Prenesi u upit',
    contactCta: 'Ostavite kontakt',
    softCtaQuestion: 'Želite li da vam pošaljemo prijedlog i ponudu?',
    softCtaYes: 'Da, pripremi upit',
    softCtaNo: 'Samo razgledavam',
    afterSoftCtaYes: 'U redu. Popunio sam karticu prema vašim odgovorima. Dodajte kontakt, provjerite i pošaljite.',
    afterSoftCtaNo: 'Naravno. Pitajte me ispod što god vas zanima ili nazovite 092 355 7476.',
    footerText: 'Radije razgovarate?',
    footerPhone: '092 355 7476',
    footerOffer: 'Zatražite ponudu',
    summaryBtn: 'Pripremi sažetak upita',
    contextLabel: 'Razgovor za',
    contextOptions: ['Općenito', 'Javni naručitelj', 'Tvrtka ili obrt'],
    starters: {
      javni: ['Može li asistent odgovarati građanima iz naših pravilnika?', 'Što mora imati web stranica općine?', 'Kako predajete izvorni kod i dokumentaciju?'],
      poslovni: ['Gubimo upite koji stižu s više kanala', 'Trebamo aplikaciju umjesto Excel tablica', 'Možete li povezati naše postojeće programe?']
    },
    govDirect: 'Imate gotov poziv za dostavu ponude? Pošaljite ga na ',
    sourcesLabel: 'Izvori',
    summaryTransfer: 'Prenesi u upit',
    summaryLocal: 'Sažetak trenutačno ne mogu složiti, pa sam prenio vaše poruke. Dopunite ih prije prijenosa.',
    summaryTransferNote: 'Sažetak se prenosi u obrazac za upit. Kontakt upisujete ondje, a upit se šalje tek kad ga sami pošaljete.',
    summaryTransferred: 'Sažetak je u obrascu za upit. Dodajte kontakt i pošaljite kad budete spremni.',
    summaryFormNote: 'Preneseno iz razgovora s AI savjetnikom na mangai.hr; pregledao pošiljatelj.',
    scanQuestion: 'Objasnite mi nalaz provjere pristupačnosti: što znači za posjetitelje stranice, što prvo provjeriti i što traži ručni pregled?',
    scanFindings: 'Nalazi',
    scanTransferred: 'Nalaz je u obrascu za upit. Uredite opis, dodajte kontakt i pošaljite kad budete spremni.',
    draftRestored: 'Vaše izmjene su sačuvane. Dodajte kontakt i pošaljite kad budete spremni.',
    backToScan: 'Natrag na nalaz',
    choose: 'Odaberite',
    notSelected: 'Nije odabrano',
    summaryFields: ['Tip organizacije', 'Problem i cilj', 'Predloženi prvi opseg', 'Integracije', 'Poznati rok', 'Otvorena pitanja'],
    summaryHint: 'Provjerite podatke i ispravite što nije točno. Odavde se ništa ne šalje.',
    summaryPrivacyHref: '/privacy_hr.html',
    summaryLoading: 'Pripremam sažetak…',
    summaryBack: 'Natrag na razgovor',
    summaryUnknown: 'nije navedeno',
    cardBtn: 'Ostavite kontakt',
    cardLoading: 'Popunjavam karticu iz našeg razgovora…',
    cardHint: 'Popunio sam iz našeg razgovora. Provjerite, ispravite što nije točno i pošaljite. Marko će vam se javiti kako odaberete.',
    cardContact: 'Kontakt',
    cardName: 'Ime i prezime',
    cardOrg: 'Tvrtka ili organizacija (nije obavezno)',
    cardPhone: 'Mobitel',
    cardEmail: 'E-pošta',
    cardHow: 'Kako da vam se javimo?',
    cardHowOptions: { poziv: 'Poziv', whatsapp: 'WhatsApp', mail: 'E-pošta' },
    cardWhen: 'Kada vam odgovara? (nije obavezno)',
    cardWhenPlaceholder: 'npr. sutra poslijepodne',
    cardBudget: 'Okvirni budžet (nije obavezno)',
    cardDetails: 'Sažetak razgovora',
    cardConsent: 'Slažem se da MangAI spremi ovaj kontakt i razgovor kako bi mi se javio. Čuva se najviše 12 mjeseci.',
    cardPrivacy: 'Pravila privatnosti',
    cardSend: 'Pošalji Marku',
    cardSending: 'Šaljem…',
    cardViaForm: 'Radije preko obrasca',
    cardErrName: 'Upišite ime.',
    cardErrContact: 'Upišite broj mobitela ili e-adresu.',
    cardErrPhone: 'Za poziv ili WhatsApp treba broj mobitela.',
    cardErrEmail: 'Za odgovor e-poštom treba e-adresa.',
    cardErrBadEmail: 'E-adresa ne izgleda ispravno.',
    cardErrConsent: 'Označite privolu kako bismo mogli spremiti kontakt.',
    cardErrSend: 'Slanje trenutačno nije uspjelo. Pokušajte ponovno ili pošaljite preko obrasca.',
    cardThanks: 'Hvala, {ime}! Marko je dobio sažetak i javit će vam se {kako}{kada}.',
    cardThanksHow: { poziv: 'pozivom', whatsapp: 'na WhatsApp', mail: 'e-poštom' }
  };

  /* Polja sažetka upita (ključevi su isti kao u api/_savjetnik/summary.js); redoslijed prati summaryFields. */
  var SUMMARY_KEYS = ['tip_organizacije', 'problem_i_cilj', 'prvi_opseg', 'integracije', 'poznati_rok', 'otvorena_pitanja'];
  var SUMMARY_LISTS = { integracije: true, otvorena_pitanja: true };
  var SUMMARY_MIN_TURNS = 3;      // koliko pitanja posjetitelja treba za ponudu sažetka (ako savjetnik ranije ne predloži kontakt)
  var SUMMARY_MIN_CHARS = 200;
  var API_TOTAL_CHARS = 23800;    // poslužitelj ograničava zbroj na 24000 znakova (LIMITS.maxTotalChars)

  var ICON_CHAT = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12z"/></svg>';
  var ICON_CLOSE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  var ICON_SEND = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>';

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function normalize(text) {
    if (!text || typeof text !== 'string') return '';
    return text.toLowerCase().trim()
      .replace(/č/g, 'c').replace(/ć/g, 'c')
      .replace(/š/g, 's').replace(/ž/g, 'z').replace(/đ/g, 'd');
  }

  function resolveFlow(name) {
    name = name || GUIDED_FLOW;
    return FLOW_ALIASES[name] || name;
  }

  function loadKnowledge(cb) {
    if (knowledge) { cb(knowledge); return; }
    fetch(KNOWLEDGE_URL)
      .then(function (r) { return r.json(); })
      .then(function (data) { knowledge = data; cb(knowledge); })
      .catch(function () { knowledge = { faqs: [], quick_replies: [], flows: {} }; cb(knowledge); });
  }

  /* Lokalni odgovor iz knowledge.json – rezerva kad AI nije dostupan. */
  function getLocalReply(input) {
    var faqs = (knowledge && knowledge.faqs) || [];
    var qNorm = normalize(input);
    var i, j;
    if (!qNorm) return null;
    for (i = 0; i < faqs.length; i++) {
      if (normalize(faqs[i].q) === qNorm) return faqs[i].a;
    }
    for (i = 0; i < faqs.length; i++) {
      var tags = faqs[i].tags || [];
      for (j = 0; j < tags.length; j++) {
        if (qNorm.indexOf(normalize(tags[j])) !== -1) return faqs[i].a;
      }
    }
    return null;
  }

  /* ---------- prikaz odgovora (siguran podskup markdowna) ---------- */

  function safeHref(url) {
    url = String(url || '').trim();
    if (/^\/(?!\/)/.test(url)) return url;
    if (/^https:\/\/(www\.)?mangai\.hr(\/|$)/i.test(url)) return url.replace(/^https:\/\/(www\.)?mangai\.hr/i, '') || '/';
    if (/^mailto:[^\s@]+@[^\s@]+$/i.test(url)) return url;
    if (/^tel:\+?[\d\s]+$/i.test(url)) return url;
    return null;
  }

  /* Odgovori modela ulaze u stranicu samo kao tekstualni čvorovi i elementi izrađeni preko createElement
     (nikad kao HTML niz): oznake u odgovoru ostaju vidljiv tekst, a poveznice prolaze safeHref. */
  function appendInline(parent, text) {
    var re = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|([\w.+-]+@[\w-]+\.[\w.]+[a-z])/gi;
    var last = 0;
    var m;
    var el;
    while ((m = re.exec(text))) {
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      if (m[1] !== undefined) {
        var href = safeHref(m[2]);
        if (href) {
          el = document.createElement('a');
          el.setAttribute('href', href);
          el.textContent = m[1];
          parent.appendChild(el);
        } else {
          parent.appendChild(document.createTextNode(m[1]));
        }
      } else if (m[3] !== undefined) {
        el = document.createElement('strong');
        el.textContent = m[3];
        parent.appendChild(el);
      } else {
        el = document.createElement('a');
        el.setAttribute('href', 'mailto:' + m[4]);
        el.textContent = m[4];
        parent.appendChild(el);
      }
      last = re.lastIndex;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }

  function renderMarkdownInto(container, text) {
    var lines = String(text).replace(/\r/g, '').split('\n');
    var list = null;
    lines.forEach(function (raw) {
      var line = raw.trim();
      var item = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
      if (item) {
        if (!list) { list = document.createElement('ul'); container.appendChild(list); }
        var li = document.createElement('li');
        appendInline(li, item[1]);
        list.appendChild(li);
        return;
      }
      list = null;
      if (line) {
        var p = document.createElement('p');
        appendInline(p, line.replace(/^#+\s*/, ''));
        container.appendChild(p);
      }
    });
  }

  /* ---------- pamćenje razgovora između stranica ---------- */

  function save() {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify({
        lang: isEn ? 'en' : 'hr',
        history: history.slice(-MAX_HISTORY),
        offered: summaryOffered,
        kontekst: kontekst,
        sken: sken,
        transcript: transcript.slice(-40)
      }));
    } catch (e) { /* privatni način ili isključena pohrana */ }
  }

  function restore() {
    try {
      var data = JSON.parse(sessionStorage.getItem(STORE_KEY) || 'null');
      if (!data || data.lang !== (isEn ? 'en' : 'hr') || !data.transcript || !data.transcript.length) return false;
      history = data.history || [];
      summaryOffered = data.offered === true;
      /* razgovor u tijeku nosi kontekst koji je posjetitelj odabrao, i kad prijeđe na drugu stranicu */
      if (!kontekstChosen && (data.kontekst === 'javni' || data.kontekst === 'poslovni' || data.kontekst === '')) setContext(data.kontekst);
      if (!sken && data.sken && typeof data.sken === 'object') sken = data.sken;
      transcript = [];
      messagesEl.innerHTML = '';
      data.transcript.forEach(function (m) { appendMessage(m.text, m.isUser, m.html); });
      updateSummaryBar();
      return true;
    } catch (e) { return false; }
  }

  function clearStore() {
    try { sessionStorage.removeItem(STORE_KEY); } catch (e) { /* ništa */ }
  }

  /* ---------- DOM ---------- */

  function render() {
    root = document.getElementById('mangai-chat-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'mangai-chat-root';
      document.body.appendChild(root);
    }
    if (root.querySelector('.mangai-chat-panel')) return;

    launcher = document.createElement('button');
    launcher.type = 'button';
    launcher.className = 'mangai-chat-launcher';
    launcher.setAttribute('aria-label', STRINGS.launcherAria);
    launcher.setAttribute('aria-expanded', 'false');
    launcher.setAttribute('aria-controls', 'mangai-chat-panel');
    launcher.innerHTML = ICON_CHAT + '<span class="mangai-chat-launcher-text">' + esc(STRINGS.launcher) + '</span>';
    root.appendChild(launcher);

    panel = document.createElement('div');
    panel.className = 'mangai-chat-panel';
    panel.id = 'mangai-chat-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'false');
    panel.setAttribute('aria-labelledby', 'mangai-chat-title');
    panel.hidden = true;
    panel.innerHTML =
      '<div class="mangai-chat-header">' +
        '<div class="mangai-chat-heading">' +
          '<p class="mangai-chat-title" id="mangai-chat-title">' + esc(STRINGS.title) + '</p>' +
          '<p class="mangai-chat-subtitle">' + esc(STRINGS.subtitle) + '</p>' +
        '</div>' +
        '<button type="button" class="mangai-chat-restart">' + esc(STRINGS.restart) + '</button>' +
        '<button type="button" class="mangai-chat-close" aria-label="' + esc(STRINGS.closeAria) + '">' + ICON_CLOSE + '</button>' +
      '</div>' +
      '<div class="mangai-chat-context">' +
        '<label for="mangai-chat-context">' + esc(STRINGS.contextLabel) + '</label>' +
        '<select id="mangai-chat-context">' +
          '<option value="">' + esc(STRINGS.contextOptions[0]) + '</option>' +
          '<option value="javni">' + esc(STRINGS.contextOptions[1]) + '</option>' +
          '<option value="poslovni">' + esc(STRINGS.contextOptions[2]) + '</option>' +
        '</select>' +
        '<p class="mangai-chat-gov" hidden>' + esc(STRINGS.govDirect) + '<a href="mailto:marko@mangai.hr">marko@mangai.hr</a></p>' +
      '</div>' +
      '<div class="mangai-chat-messages" aria-live="polite"></div>' +
      '<div class="mangai-chat-summary" hidden></div>' +
      '<div class="mangai-chat-quick-replies"></div>' +
      '<div class="mangai-chat-summary-bar" hidden><button type="button" class="mangai-chat-summary-open">' + esc(STRINGS.cardBtn) + '</button></div>' +
      '<form class="mangai-chat-input" novalidate>' +
        '<label class="mangai-chat-sr" for="mangai-chat-question">' + esc(STRINGS.inputLabel) + '</label>' +
        '<textarea id="mangai-chat-question" rows="1" maxlength="' + MAX_INPUT + '" placeholder="' + esc(STRINGS.inputPlaceholder) + '"></textarea>' +
        '<button type="submit" class="mangai-chat-send" aria-label="' + esc(STRINGS.sendAria) + '">' + ICON_SEND + '</button>' +
      '</form>' +
      '<p class="mangai-chat-footer">' + esc(STRINGS.footerText) + ' <a href="tel:+385923557476">' + esc(STRINGS.footerPhone) + '</a>' +
        '<span class="mangai-chat-footer-sep" aria-hidden="true">·</span>' +
        '<button type="button" class="mangai-chat-offer">' + esc(STRINGS.footerOffer) + '</button></p>';
    root.appendChild(panel);

    messagesEl = panel.querySelector('.mangai-chat-messages');
    quickRepliesEl = panel.querySelector('.mangai-chat-quick-replies');
    summaryBar = panel.querySelector('.mangai-chat-summary-bar');
    summaryView = panel.querySelector('.mangai-chat-summary');
    inputForm = panel.querySelector('.mangai-chat-input');
    inputEl = panel.querySelector('#mangai-chat-question');
    sendBtn = panel.querySelector('.mangai-chat-send');

    launcher.addEventListener('click', toggle);
    panel.querySelector('.mangai-chat-close').addEventListener('click', close);
    panel.querySelector('.mangai-chat-restart').addEventListener('click', function () { startChat(true); focusInput(); });
    panel.querySelector('.mangai-chat-offer').addEventListener('click', requestQuote);
    summaryBar.querySelector('.mangai-chat-summary-open').addEventListener('click', openCard);
    quickRepliesEl.addEventListener('click', onQuickReplyClick);
    inputForm.addEventListener('submit', function (e) { e.preventDefault(); submitInput(); });
    inputEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submitInput(); }
    });
    inputEl.addEventListener('input', autoGrow);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && panel && !panel.hidden) close();
    });
  }

  function autoGrow() {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 120) + 'px';
    inputEl.style.overflowY = inputEl.scrollHeight > 120 ? 'auto' : 'hidden';
  }

  function focusInput() {
    if (inputEl && window.matchMedia && !window.matchMedia('(max-width: 560px)').matches) {
      setTimeout(function () { inputEl.focus(); }, 120);
    }
  }

  /* Izvori odgovora: samo poveznice na stranice ove domene koje je vratio poslužitelj; naslov ide kao tekst. */
  function appendSources(node, sources) {
    if (!node || !Array.isArray(sources) || !sources.length) return;
    var wrap = document.createElement('p');
    wrap.className = 'mangai-chat-sources';
    wrap.appendChild(document.createTextNode(STRINGS.sourcesLabel + ': '));
    var n = 0;
    sources.forEach(function (src) {
      if (n >= 3 || !src || typeof src.url !== 'string' || !/^\/(?!\/)[A-Za-z0-9\-._~\/#?=&%]*$/.test(src.url)) return;
      if (n++) wrap.appendChild(document.createTextNode(' · '));
      var a = document.createElement('a');
      a.setAttribute('href', src.url);
      a.textContent = String(src.title || src.url).slice(0, 80);
      wrap.appendChild(a);
    });
    if (n) (node.querySelector('.mangai-chat-msg-bubble') || node).appendChild(wrap);
  }

  function appendMessage(text, isUser, formatted) {
    if (!messagesEl || !text) return null;
    var div = document.createElement('div');
    div.className = 'mangai-chat-msg ' + (isUser ? 'mangai-chat-msg-user' : 'mangai-chat-msg-bot');
    var bubble = document.createElement('div');
    bubble.className = 'mangai-chat-msg-bubble' + (formatted ? ' mangai-chat-md' : '');
    if (formatted) renderMarkdownInto(bubble, text);
    else bubble.textContent = text;
    div.appendChild(bubble);
    messagesEl.appendChild(div);
    transcript.push({ text: text, isUser: !!isUser, html: !!formatted });
    scrollMessages();
    return div;
  }

  function showTyping() {
    var div = document.createElement('div');
    div.className = 'mangai-chat-msg mangai-chat-msg-bot mangai-chat-typing';
    div.innerHTML = '<div class="mangai-chat-msg-bubble" role="status" aria-label="' + esc(STRINGS.typing) + '"><i></i><i></i><i></i></div>';
    messagesEl.appendChild(div);
    scrollMessages();
    return div;
  }

  function setQuickReplies(items, kind) {
    quickRepliesEl.innerHTML = '';
    quickRepliesEl.setAttribute('data-kind', kind || 'questions');
    (items || []).forEach(function (label) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mangai-chat-quick-reply';
      btn.textContent = label;
      btn.setAttribute(kind === 'options' ? 'data-option' : 'data-question', label);
      quickRepliesEl.appendChild(btn);
    });
    scrollMessages();
  }

  function clearQuickReplies() {
    quickRepliesEl.innerHTML = '';
  }

  function scrollMessages() {
    if (!messagesEl) return;
    var go = function () { messagesEl.scrollTop = messagesEl.scrollHeight; };
    go();
    if (window.requestAnimationFrame) window.requestAnimationFrame(go);
  }

  function showSuggestions() {
    flowState = null;
    /* Neobavezna početna pitanja: prate odabrani kontekst; unos je slobodan od prve poruke. */
    setQuickReplies(STRINGS.starters[kontekst] || (knowledge && knowledge.quick_replies) || [], 'questions');
  }

  /* ---------- AI razgovor ---------- */

  function submitInput() {
    if (pending) return;
    var text = (inputEl.value || '').trim().slice(0, MAX_INPUT);
    if (!text) return;
    inputEl.value = '';
    autoGrow();
    askQuestion(text);
  }

  function setPending(on) {
    pending = on;
    sendBtn.disabled = on;
    inputForm.classList.toggle('is-pending', on);
    updateSummaryBar();
  }

  /* Poslužitelj javlja da je razgovor dosegnuo svoj budžet ili broj upita: to nije tehnička greška. */
  function isConversationLimit(data) {
    return !!data && (data.error === 'conversation_budget' || data.error === 'conversation_turns');
  }

  /* Ponuda umjesto greške: sažetak upita (traka sa sažetkom) ili kontakt. Povijest ostaje, pa sažetak može nastati iz nje. */
  function showConversationLimit() {
    history.pop(); // pitanje na koje nema odgovora ne ostaje u povijesti
    summaryOffered = true;
    appendMessage(STRINGS.limitReached, false);
    flowState = { step: 'contact_cta' };
    setQuickReplies([STRINGS.contactCta], 'options');
    updateSummaryBar();
    save();
  }

  function askQuestion(text) {
    clearQuickReplies();
    flowState = null;
    /* prva poruka posjetitelja u razgovoru: početak rada sa savjetnikom (bez teksta poruke) */
    if (!history.some(function (m) { return m.role === 'user'; })) track('advisor_start', { mjesto: currentPlace(), kontekst: kontekst || 'opcenito' });
    appendMessage(text, true);
    history.push({ role: 'user', content: text });
    history = history.slice(-MAX_HISTORY);
    save();

    setPending(true);
    var typing = showTyping();

    return fetch(CHAT_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: apiMessages(), lang: isEn ? 'en' : 'hr', page: window.location.pathname, sesija: sesija, kontekst: kontekst, sken: (sken && sken.id) || undefined })
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) { return { status: r.status, data: data }; });
      })
      .then(function (res) {
        typing.remove();
        if (res.status === 200 && res.data && res.data.reply) {
          history.push({ role: 'assistant', content: res.data.reply });
          var bubble = appendMessage(res.data.reply, false, true);
          appendSources(bubble, res.data.sources);
          save();
          if (res.data.contact) {
            /* savjetnik je skupio dovoljno (ili posjetitelj traži kontakt): kartica se sama popuni iz razgovora,
               čim ovaj zahtjev završi (dok je `pending`, openCard ništa ne radi) */
            summaryOffered = true;
            cardAfterReply = true;
          }
          return;
        }
        if (res.status === 429 && isConversationLimit(res.data)) {
          showConversationLimit();
          return;
        }
        if (res.status === 429) {
          history.pop();
          appendMessage(STRINGS.rateLimited, false);
          save();
          return;
        }
        throw new Error('chat ' + res.status);
      })
      .catch(function (err) {
        if (typing.parentNode) typing.remove();
        if (window.console) console.warn('MangAI savjetnik: AI nije dostupan, koristim lokalne odgovore', err);
        history.pop(); // neodgovoreno pitanje ne ostaje u povijesti za AI
        loadKnowledge(function () {
          var local = getLocalReply(text);
          if (local) {
            appendMessage(local, false);
            showSuggestions();
          } else {
            appendMessage(STRINGS.aiError + ' ' + STRINGS.fallbackMessage, false);
            flowState = { step: 'fallback_cta' };
            setQuickReplies([STRINGS.fallbackCta], 'options');
          }
          save();
        });
      })
      .then(function () {
        setPending(false);
        if (cardAfterReply) { cardAfterReply = false; openCard(); }
      });
  }

  /* ---------- Zahtjev za ponudu: sažetak → postojeći obrazac za upit ---------- */

  var QUOTE_MIN_CHARS = 40;

  /* Je li posjetitelj u razgovoru već opisao projekt vlastitim porukama? */
  function hasProjectData() {
    var chars = history.reduce(function (n, m) { return m.role === 'user' ? n + String(m.content).length : n; }, 0);
    return !!sken || chars >= QUOTE_MIN_CHARS;
  }

  /* Sažetak bez poziva modela: odgovori na dva kratka pitanja i vlastite poruke posjetitelja. Ostala polja dopunjuje posjetitelj. */
  function localSummary() {
    var own = history.filter(function (m) { return m.role === 'user'; }).slice(-3).map(function (m) { return String(m.content).slice(0, 400); });
    return {
      tip_organizacije: answers[0] || '',
      problem_i_cilj: [sken && sken.opis ? String(sken.opis).split('\n\nRezultat:')[0] : '', answers.slice(1).join(', ')].concat(sken ? [] : own).filter(Boolean).join('\n'),
      prvi_opseg: '',
      integracije: [],
      poznati_rok: '',
      otvorena_pitanja: []
    };
  }

  /* „Zatražite ponudu”: ako razgovor već sadrži podatke o projektu, odmah uređivi sažetak s gumbom „Prenesi u upit”;
     inače dva kratka pitanja. Kontakt se nikad ne traži ovdje nego u obrascu za upit, koji posjetitelj šalje sam. */
  function requestQuote() {
    if (pending || summaryBusy) return;
    if (hasProjectData()) { clearQuickReplies(); flowState = null; openCard(); return; }
    startFlow(GUIDED_FLOW);
  }

  /* ---------- Projektni sažetak ---------- */

  /* Povijest za poslužitelj: poruka posjetitelja najviše MAX_INPUT, odgovor savjetnika najviše MAX_REPLY znakova,
     a zbroj ispod ograničenja poslužitelja. Najstarije poruke otpadaju prve. */
  function apiMessages(extra) {
    var msgs = history.map(function (m) { return { role: m.role, content: String(m.content).slice(0, m.role === 'assistant' ? MAX_REPLY : MAX_INPUT) }; });
    if (extra) msgs.push(extra);
    var total = msgs.reduce(function (n, m) { return n + m.content.length; }, 0);
    while (msgs.length > 1 && total > API_TOTAL_CHARS) total -= msgs.shift().content.length;
    return msgs;
  }

  /* Sažetak se nudi kad je razgovor dovoljno konkretan: savjetnik je predložio kontakt ili je posjetitelj opisao poslovanje kroz nekoliko poruka. */
  function summaryEligible() {
    var users = history.filter(function (m) { return m.role === 'user'; });
    var chars = users.reduce(function (n, m) { return n + m.content.length; }, 0);
    return summaryOffered || (users.length >= SUMMARY_MIN_TURNS && chars >= SUMMARY_MIN_CHARS);
  }

  function updateSummaryBar() {
    if (!summaryBar) return;
    var viewOpen = panel && panel.classList.contains('is-summary');
    summaryBar.hidden = !(summaryEligible() && !leadSent && !pending && !summaryBusy && !viewOpen);
  }

  function summaryLabel(text, forId) {
    var l = document.createElement('label');
    l.setAttribute('for', forId);
    l.textContent = text;
    return l;
  }

  /* Obrazac sa šest uređivih polja, bez kontakta (kontakt se upisuje tek u obrascu za upit). Vrijednosti idu isključivo preko .value / textContent. */
  function buildSummaryForm(summary) {
    var form = document.createElement('form');
    form.className = 'mangai-chat-summary-form';
    form.setAttribute('novalidate', '');
    form.setAttribute('aria-label', STRINGS.summaryBtn);

    var hint = document.createElement('p');
    hint.className = 'mangai-chat-summary-hint';
    hint.textContent = STRINGS.summaryHint;
    form.appendChild(hint);

    var controls = {};
    SUMMARY_KEYS.forEach(function (key, i) {
      var id = 'mangai-chat-sum-' + key;
      var value = summary ? summary[key] : '';
      var control = document.createElement('textarea');
      control.rows = SUMMARY_LISTS[key] ? 3 : 2;
      control.setAttribute('placeholder', STRINGS.summaryUnknown);
      var text = Array.isArray(value) ? value.join('\n') : (typeof value === 'string' ? value : '');
      control.value = /^(nije navedeno|not specified)$/i.test(text.trim()) ? '' : text;
      control.id = id;
      form.appendChild(summaryLabel(STRINGS.summaryFields[i], id));
      form.appendChild(control);
      controls[key] = control;
    });

    var note = document.createElement('p');
    note.className = 'mangai-chat-summary-hint';
    note.textContent = STRINGS.summaryTransferNote;
    form.appendChild(note);

    var error = document.createElement('p');
    error.className = 'mangai-chat-form-error';
    error.setAttribute('role', 'alert');
    error.hidden = true;
    form.appendChild(error);

    var submit = document.createElement('button');
    submit.type = 'submit';
    submit.className = 'mangai-chat-submit';
    submit.textContent = STRINGS.summaryTransfer;
    form.appendChild(submit);

    function read() {
      var out = {};
      SUMMARY_KEYS.forEach(function (key) {
        var v = String(controls[key].value || '');
        if (SUMMARY_LISTS[key]) {
          out[key] = v.split('\n').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 8);
        } else {
          out[key] = v.trim();
        }
      });
      return out;
    }

    return { form: form, controls: controls, error: error, submit: submit, read: read };
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  /* Prazni pogled sažetka, ali ostavlja gumb za povratak u razgovor. */
  function clearNodeKeepBack(node) {
    Array.prototype.slice.call(node.children || []).forEach(function (el) {
      if (String(el.className || '').indexOf('mangai-chat-summary-back') === -1) node.removeChild(el);
    });
  }

  function showSummaryView() {
    panel.classList.add('is-summary');
    summaryView.hidden = false;
    clearNode(summaryView);
    var back = document.createElement('button');
    back.type = 'button';
    back.className = 'mangai-chat-summary-back';
    back.textContent = STRINGS.summaryBack;
    back.addEventListener('click', closeSummary);
    summaryView.appendChild(back);
    updateSummaryBar();
    return back;
  }

  function showSummaryMessage(text, role) {
    var old = summaryView.querySelector('.mangai-chat-summary-msg');
    if (old) old.remove();
    var p = document.createElement('p');
    p.className = 'mangai-chat-summary-msg';
    p.setAttribute('role', role || 'status');
    p.textContent = text;
    summaryView.appendChild(p);
    return p;
  }

  function closeSummary() {
    if (!summaryView || summaryView.hidden) return;
    summaryRun++;
    panel.classList.remove('is-summary');
    summaryView.hidden = true;
    clearNode(summaryView);
    updateSummaryBar();
    scrollMessages();
    focusInput();
  }

  /* Uređivi sažetak u pogledu sažetka; `note` je poštena napomena kad sažetak nije složio model. */
  function mountSummary(summary, note) {
    clearNodeKeepBack(summaryView);
    if (note) showSummaryMessage(note, 'status');
    var built = buildSummaryForm(summary);
    built.form.addEventListener('submit', function (e) { e.preventDefault(); transferSummary(built); });
    summaryView.appendChild(built.form);
    var first = built.controls[SUMMARY_KEYS[0]];
    if (first && first.focus) first.focus();
    return built;
  }

  /* Sažetak iz dva kratka pitanja (bez poziva modela). */
  function openLocalSummary() {
    if (pending || summaryBusy) return;
    summaryRun++;
    showSummaryView();
    mountSummary(localSummary());
  }

  function openSummary() {
    if (pending || summaryBusy) return;
    summaryBusy = true;
    var run = ++summaryRun;
    var back = showSummaryView();
    showSummaryMessage(STRINGS.summaryLoading, 'status');
    back.focus();

    fetch(CHAT_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'sazetak',
        messages: apiMessages({ role: 'user', content: STRINGS.summaryBtn }),
        kontekst: kontekst,
        sken: (sken && sken.id) || undefined,
        lang: isEn ? 'en' : 'hr',
        page: window.location.pathname,
        sesija: sesija
      })
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) { return { status: r.status, data: data }; });
      })
      .then(function (res) {
        if (run !== summaryRun) return;
        if (res.status === 200 && res.data && res.data.summary) { mountSummary(res.data.summary); return; }
        mountSummary(localSummary(), STRINGS.summaryLocal);
      })
      .catch(function (err) {
        if (window.console) console.warn('MangAI savjetnik: sažetak nije dostupan', err);
        if (run === summaryRun) mountSummary(localSummary(), STRINGS.summaryLocal);
      })
      .then(function () {
        summaryBusy = false;
        updateSummaryBar();
      });
  }

  /* ---------- Kartica za kontakt: savjetnik je popuni iz razgovora, posjetitelj provjeri i pošalje ---------- */

  var CARD_KEYS = ['ime', 'naziv', 'telefon', 'email', 'kako', 'kada', 'budzet'];

  function cardField(form, key, label, type, value, extra) {
    var id = 'mangai-chat-card-' + key;
    form.appendChild(summaryLabel(label, id));
    var el = document.createElement('input');
    el.type = type || 'text';
    el.id = id;
    el.value = value || '';
    if (extra && extra.autocomplete) el.setAttribute('autocomplete', extra.autocomplete);
    if (extra && extra.placeholder) el.setAttribute('placeholder', extra.placeholder);
    if (extra && extra.inputmode) el.setAttribute('inputmode', extra.inputmode);
    el.setAttribute('maxlength', String((extra && extra.max) || 120));
    form.appendChild(el);
    return el;
  }

  /* Polja kartice; sažetak razgovora je ispod, sklopljen, jer ga je složio savjetnik. Vrijednosti idu isključivo preko .value. */
  function buildCardForm(card) {
    card = card || {};
    var form = document.createElement('form');
    form.className = 'mangai-chat-summary-form mangai-chat-card';
    form.setAttribute('novalidate', '');
    form.setAttribute('aria-label', STRINGS.cardBtn);

    var hint = document.createElement('p');
    hint.className = 'mangai-chat-summary-hint';
    hint.textContent = STRINGS.cardHint;
    form.appendChild(hint);

    var c = {};
    c.ime = cardField(form, 'ime', STRINGS.cardName, 'text', card.ime, { autocomplete: 'name', max: 100 });
    c.naziv = cardField(form, 'naziv', STRINGS.cardOrg, 'text', card.naziv, { autocomplete: 'organization', max: 160 });
    c.telefon = cardField(form, 'telefon', STRINGS.cardPhone, 'tel', card.telefon, { autocomplete: 'tel', inputmode: 'tel', max: 30 });
    c.email = cardField(form, 'email', STRINGS.cardEmail, 'email', card.email, { autocomplete: 'email', max: 200 });

    form.appendChild(summaryLabel(STRINGS.cardHow, 'mangai-chat-card-kako'));
    c.kako = document.createElement('select');
    c.kako.id = 'mangai-chat-card-kako';
    ['poziv', 'whatsapp', 'mail'].forEach(function (k) {
      var o = document.createElement('option');
      o.value = k;
      o.textContent = STRINGS.cardHowOptions[k];
      c.kako.appendChild(o);
    });
    c.kako.value = card.kako || (card.telefon ? 'poziv' : (card.email ? 'mail' : 'poziv'));
    form.appendChild(c.kako);

    c.kada = cardField(form, 'kada', STRINGS.cardWhen, 'text', card.kada, { placeholder: STRINGS.cardWhenPlaceholder, max: 120 });
    c.budzet = cardField(form, 'budzet', STRINGS.cardBudget, 'text', card.budzet, { max: 120 });

    /* sažetak razgovora: isti šest polja kao sažetak upita, uređiv */
    var details = document.createElement('details');
    details.className = 'mangai-chat-card-details';
    var sum = document.createElement('summary');
    sum.textContent = STRINGS.cardDetails;
    details.appendChild(sum);
    var built = buildSummaryForm(card);
    /* iz obrasca sažetka uzimaju se samo polja; uputa, napomena i gumb sažetka ovdje ne trebaju */
    Array.prototype.slice.call(built.form.children).forEach(function (el) {
      if (el.tagName === 'LABEL' || el.tagName === 'TEXTAREA') details.appendChild(el);
    });
    form.appendChild(details);

    var consentWrap = document.createElement('p');
    consentWrap.className = 'mangai-chat-card-consent';
    c.privola = document.createElement('input');
    c.privola.type = 'checkbox';
    c.privola.id = 'mangai-chat-card-privola';
    var cl = document.createElement('label');
    cl.setAttribute('for', 'mangai-chat-card-privola');
    cl.textContent = STRINGS.cardConsent + ' ';
    var pl = document.createElement('a');
    pl.href = STRINGS.summaryPrivacyHref;
    pl.target = '_blank';
    pl.rel = 'noopener';
    pl.textContent = STRINGS.cardPrivacy;
    cl.appendChild(pl);
    consentWrap.appendChild(c.privola);
    consentWrap.appendChild(cl);
    form.appendChild(consentWrap);

    var error = document.createElement('p');
    error.className = 'mangai-chat-form-error';
    error.setAttribute('role', 'alert');
    error.hidden = true;
    form.appendChild(error);

    var submit = document.createElement('button');
    submit.type = 'submit';
    submit.className = 'mangai-chat-submit';
    submit.textContent = STRINGS.cardSend;
    form.appendChild(submit);

    var viaForm = document.createElement('button');
    viaForm.type = 'button';
    viaForm.className = 'mangai-chat-card-alt';
    viaForm.textContent = STRINGS.cardViaForm;
    form.appendChild(viaForm);

    function read() {
      var out = built.read();
      CARD_KEYS.forEach(function (k) { out[k] = String(c[k].value || '').trim(); });
      return out;
    }

    /* provjera u pregledniku; poslužitelj provjerava isto (api/_savjetnik/lead.js) */
    function check(d) {
      var mailOk = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(d.email);
      var phoneOk = d.telefon.replace(/\D/g, '').length >= 6;
      if (!d.ime) return [STRINGS.cardErrName, c.ime];
      if (!d.telefon && !d.email) return [STRINGS.cardErrContact, c.telefon];
      if (d.email && !mailOk) return [STRINGS.cardErrBadEmail, c.email];
      if ((d.kako === 'poziv' || d.kako === 'whatsapp') && !phoneOk) return [STRINGS.cardErrPhone, c.telefon];
      if (d.kako === 'mail' && !mailOk) return [STRINGS.cardErrEmail, c.email];
      if (!c.privola.checked) return [STRINGS.cardErrConsent, c.privola];
      return null;
    }

    return { form: form, controls: c, error: error, submit: submit, viaForm: viaForm, read: read, check: check, summary: built, ocjena: card.ocjena || '', bransa: card.bransa || '' };
  }

  function mountCard(card, note) {
    clearNodeKeepBack(summaryView);
    if (note) showSummaryMessage(note, 'status');
    var built = buildCardForm(card);
    built.form.addEventListener('submit', function (e) { e.preventDefault(); sendCard(built); });
    built.viaForm.addEventListener('click', function () { transferSummary(built.summary); });
    summaryView.appendChild(built.form);
    var firstEmpty = ['ime', 'telefon', 'email'].map(function (k) { return built.controls[k]; }).filter(function (el) { return !el.value; })[0];
    var focusEl = firstEmpty || built.controls.privola;
    if (focusEl && focusEl.focus) focusEl.focus();
    return built;
  }

  function openCard() {
    if (pending || summaryBusy) return;
    summaryBusy = true;
    var run = ++summaryRun;
    var back = showSummaryView();
    showSummaryMessage(STRINGS.cardLoading, 'status');
    back.focus();
    track('kartica_otvorena', { mjesto: currentPlace(), kontekst: kontekst || 'opcenito' });

    fetch(CHAT_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'kartica',
        messages: apiMessages({ role: 'user', content: STRINGS.cardBtn }),
        kontekst: kontekst,
        sken: (sken && sken.id) || undefined,
        lang: isEn ? 'en' : 'hr',
        page: window.location.pathname,
        sesija: sesija
      })
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) { return { status: r.status, data: data }; });
      })
      .then(function (res) {
        if (run !== summaryRun) return;
        if (res.status === 200 && res.data && res.data.kartica) { mountCard(res.data.kartica); return; }
        mountCard(localSummary(), STRINGS.summaryLocal);
      })
      .catch(function (err) {
        if (window.console) console.warn('MangAI savjetnik: kartica nije dostupna', err);
        if (run === summaryRun) mountCard(localSummary(), STRINGS.summaryLocal);
      })
      .then(function () {
        summaryBusy = false;
        updateSummaryBar();
      });
  }

  var CARD_ERRORS = { name_required: 'cardErrName', contact_required: 'cardErrContact', phone_required: 'cardErrPhone', email_required: 'cardErrEmail', bad_email: 'cardErrBadEmail', consent_required: 'cardErrConsent' };

  function sendCard(built) {
    var d = built.read();
    var bad = built.check(d);
    built.error.hidden = true;
    if (bad) {
      built.error.textContent = bad[0];
      built.error.hidden = false;
      if (bad[1] && bad[1].focus) bad[1].focus();
      return;
    }
    if (summaryBusy) return;
    summaryBusy = true;
    built.submit.disabled = true;
    built.submit.textContent = STRINGS.cardSending;
    var kartica = {};
    Object.keys(d).forEach(function (k) { kartica[k] = d[k]; });
    kartica.ocjena = built.ocjena;
    kartica.bransa = built.bransa;   // branšu bira savjetnik; Marko je ispravlja u uredu
    fetch(CHAT_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'lead', messages: apiMessages({ role: 'user', content: STRINGS.cardSend }), kartica: kartica, privola: true, kontekst: kontekst, lang: isEn ? 'en' : 'hr', page: window.location.pathname, sesija: sesija })
    })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (data) { return { status: r.status, data: data }; }); })
      .then(function (res) {
        if (res.status === 200 && res.data && res.data.ok) {
          if (res.data.mail && typeof res.data.mail === 'object') notifyFromBrowser(res.data.mail);
          leadSent = true;
          closeSummary();
          summaryOffered = false;
          track('lead_poslan', { mjesto: currentPlace(), kontekst: kontekst || 'opcenito', kako: d.kako });
          var ime = d.ime.split(/\s+/)[0];
          appendMessage(STRINGS.cardThanks.replace('{ime}', ime).replace('{kako}', STRINGS.cardThanksHow[d.kako] || '').replace('{kada}', d.kada ? ' (' + d.kada + ')' : ''), false);
          clearQuickReplies();
          save();
          return;
        }
        var key = res.data && CARD_ERRORS[res.data.error];
        built.error.textContent = key ? STRINGS[key] : STRINGS.cardErrSend;
        built.error.hidden = false;
      })
      .catch(function () {
        built.error.textContent = STRINGS.cardErrSend;
        built.error.hidden = false;
      })
      .then(function () {
        summaryBusy = false;
        if (built.submit.isConnected) { built.submit.disabled = false; built.submit.textContent = STRINGS.cardSend; }
        updateSummaryBar();
      });
  }

  /* Rezerva: kad poslužitelj ne uspije poslati obavijest Marku, šalje je preglednik na FormSubmit (aktiviran za mangai.hr),
     kao stranica skenera. Tijelo je složio poslužitelj iz kartice koju je posjetitelj upravo poslao; lead je već u CRM-u. */
  var NOTIFY_URL = 'https://formsubmit.co/ajax/info@mangai.hr';
  function notifyFromBrowser(mail) {
    try {
      fetch(NOTIFY_URL, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(mail) })
        .catch(function () { /* lead je u CRM-u i bez obavijesti */ });
    } catch (e) { /* ništa */ }
  }

  /* ---------- Pozdrav prema stranici i oblačić uz gumb ---------- */

  function pageWelcome() {
    var path = window.location.pathname || '/';
    var map = STRINGS.welcomes || {};
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) if (path.indexOf(keys[i]) === 0) return map[keys[i]];
    return STRINGS.welcome;
  }

  var NUDGE_KEY = 'mangai-chat-oblacic';
  var NUDGE_DELAY_MS = 12000;
  var NUDGE_SKIP = /^\/(?:en\/)?(?:privacy|terms|uvjeti-poslovanja|izjava-o-pristupacnosti|admin|ured|404)/;
  var nudgeEl = null;

  function hideNudge(remember) {
    if (nudgeEl) { nudgeEl.remove(); nudgeEl = null; }
    if (remember) { try { sessionStorage.setItem(NUDGE_KEY, '1'); } catch (e) { /* ništa */ } }
  }

  /* Jednom po posjetu, 12 s nakon učitavanja, ako savjetnik još nije otvoren. Nikad ne otvara savjetnika sam. */
  function scheduleNudge() {
    if (NUDGE_SKIP.test(window.location.pathname || '')) return;
    try { if (sessionStorage.getItem(NUDGE_KEY)) return; } catch (e) { return; }
    setTimeout(function () {
      if (!launcher || (panel && !panel.hidden) || transcript.length || document.body.classList.contains('mangai-chat-open')) return;
      try { if (sessionStorage.getItem(NUDGE_KEY)) return; } catch (e) { return; }
      nudgeEl = document.createElement('div');
      nudgeEl.className = 'mangai-chat-nudge';
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'mangai-chat-nudge-text';
      b.textContent = STRINGS.nudge;
      b.addEventListener('click', function () { hideNudge(true); track('oblacic_klik', { mjesto: currentPlace() }); open(); });
      var x = document.createElement('button');
      x.type = 'button';
      x.className = 'mangai-chat-nudge-close';
      x.setAttribute('aria-label', STRINGS.nudgeClose);
      x.textContent = '×';
      x.addEventListener('click', function () { hideNudge(true); });
      nudgeEl.appendChild(b);
      nudgeEl.appendChild(x);
      root.appendChild(nudgeEl);
      try { sessionStorage.setItem(NUDGE_KEY, '1'); } catch (e) { /* ništa */ }
      track('oblacic_prikaz', { mjesto: currentPlace() });
    }, NUDGE_DELAY_MS);
  }

  /* Sažetak ide u postojeći obrazac za upit (isti na početnoj i na stranici kontakta): posjetitelj ondje upisuje kontakt
     i sam šalje. Ako obrasca nema na ovoj stranici, sažetak putuje na stranicu s obrascem. Savjetnik ništa ne šalje. */
  var TRANSFER_KEY = 'mangai_chat_sazetak';

  /* Tekst za polje „Što trebate?”. Tip organizacije ide u izbornik „Tko ste”; u tekstu ostaje samo kad kaže više od izbornika. */
  function summaryText(data, skipType) {
    var lines = [];
    SUMMARY_KEYS.forEach(function (key, i) {
      if (skipType && key === 'tip_organizacije') return;
      var v = data[key];
      var text = Array.isArray(v) ? v.join('; ') : String(v || '');
      if (text) lines.push(STRINGS.summaryFields[i] + ': ' + text);
    });
    lines.push('');
    lines.push(STRINGS.summaryFormNote);
    return lines.join('\n');
  }

  /* Redoslijed izbornika „Tko ste” isti je na svim obrascima: tvrtka, udruga ili ustanova, javni naručitelj, privatna osoba. */
  function orgIndex(tip, ctx, optionTexts) {
    var t = String(tip || '').trim().toLowerCase();
    var i;
    for (i = 0; i < optionTexts.length; i++) if (t && String(optionTexts[i]).trim().toLowerCase() === t) return i;
    var flow = knowledge && knowledge.flows && knowledge.flows[GUIDED_FLOW];
    var first = flow && flow.steps && flow.steps[0] && flow.steps[0].options;
    if (t && first) for (i = 0; i < first.length; i++) if (String(first[i]).trim().toLowerCase() === t) return i;
    if (ctx === 'javni') return 2;
    if (/javn|op[cć]in|\bgrad\b|[zž]upanij|ministar|public|municipal|\bcity\b|county/.test(t)) return 2;
    if (/udrug|ustanov|[sš]kol|vrti[cć]|muzej|knji[zž]nic|association|institution|school|museum/.test(t)) return 1;
    if (/privatn|fizi[cč]k|individual|private person/.test(t)) return 3;
    if (/obrt|tvrtk|d\.o\.o|poduze[cć]|firma|servis|company|business|trade|shop/.test(t) || ctx === 'poslovni') return 0;
    return -1;
  }

  var DRAFT_KEY = 'mangai_upit_nacrt';   // ručne izmjene obrasca nakon prijenosa (samo u ovoj sesiji preglednika)
  var SOURCE_KEY = 'mangai_upit_izvor';  // odakle je upit prenesen; čita ga consent.js kad se slanje potvrdi
  var DRAFT_FIELDS = ['name', 'email', 'phone', 'who', 'description', 'timeline'];

  function readDraft() {
    try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) { return null; }
  }

  /* Povratak je dopušten samo na stranicu skenera na ovoj domeni. */
  function safeBack(href) {
    return typeof href === 'string' && /^\/pristupacnost\/(\?id=[0-9a-f-]{36})?#rezultat$/i.test(href) ? href : null;
  }

  function track(name, params) {
    if (window.mangaiTrack) window.mangaiTrack(name, params || {});
  }

  /* Izbornik bez odabira: prazna prva stavka. Ako je obrazac nema, dodaje se samo za ovaj prijenos. */
  function unselect(select, label) {
    if (!select) return;
    var empty = Array.prototype.filter.call(select.options, function (o) { return o.value === ''; })[0];
    if (!empty) {
      empty = document.createElement('option');
      empty.value = '';
      empty.textContent = label;
      select.insertBefore(empty, select.firstChild);
    }
    select.value = '';
  }

  function watchDraft(form, meta) {
    if (form.__mangaiDraft) { form.__mangaiDraft = meta; return; }
    form.__mangaiDraft = meta;
    var saveDraft = function () {
      var polja = {};
      DRAFT_FIELDS.forEach(function (id) { var el = form.querySelector('#' + id); if (el) polja[id] = el.value; });
      var m = form.__mangaiDraft || {};
      try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ kljuc: m.kljuc || '', izvor: m.izvor || '', povratak: m.povratak || null, polja: polja })); } catch (e) { /* ništa */ }
    };
    form.addEventListener('input', saveDraft);
    form.addEventListener('change', saveDraft);
    saveDraft();
  }

  function fillEnquiryForm(payload, restored) {
    var form = document.getElementById('contact-form');
    var field = form && form.querySelector('#description, textarea[name="opis"]');
    if (!form || !field || !payload || typeof payload.text !== 'string') return false;
    var fromScan = payload.izvor === 'skener';
    var back = safeBack(payload.povratak);
    var who = form.querySelector('#who');
    var timeline = form.querySelector('#timeline');
    var draft = readDraft();
    var keep = !!(draft && draft.polja && payload.kljuc && draft.kljuc === payload.kljuc);

    if (keep) {
      /* isti nalaz ili razgovor već je prenesen: ručne izmjene imaju prednost pred novim prijenosom */
      DRAFT_FIELDS.forEach(function (id) {
        var el = form.querySelector('#' + id);
        if (!el || typeof draft.polja[id] !== 'string') return;
        if (el.tagName === 'SELECT' && draft.polja[id] === '') unselect(el, STRINGS.choose);
        else el.value = draft.polja[id];
      });
    } else {
      field.value = payload.text.slice(0, 4000);
      if (who && typeof payload.org === 'number' && payload.org >= 0 && payload.org < ORG_OPTIONS.length) {
        var wanted = ORG_OPTIONS[payload.org].toLowerCase();
        Array.prototype.forEach.call(who.options, function (o) { if (String(o.textContent).trim().toLowerCase() === wanted) who.value = o.value; });
      } else if (who) {
        unselect(who, STRINGS.choose); /* tip organizacije koji nije poznat ne pretpostavlja se: bira ga pošiljatelj */
      }
      /* rok koji posjetitelj nije naveo ostaje neodabran */
      if (timeline) unselect(timeline, STRINGS.notSelected);
    }
    /* preneseni opis treba biti vidljiv bez pomicanja unutar polja */
    try { field.rows = Math.max(Number(field.rows) || 5, Math.min(14, field.value.split('\n').length + 2)); } catch (e) { /* visina polja nije bitna za prijenos */ }

    var note = form.querySelector('.mangai-transfer-note');
    if (!note) {
      note = document.createElement('p');
      note.className = 'mangai-transfer-note full';
      note.setAttribute('role', 'status');
      form.insertBefore(note, form.firstChild);
    }
    note.textContent = keep ? STRINGS.draftRestored : (fromScan ? STRINGS.scanTransferred : STRINGS.summaryTransferred);
    if (back) {
      var link = document.createElement('a');
      link.href = back;
      link.className = 'mangai-transfer-back';
      link.textContent = STRINGS.backToScan;
      note.appendChild(document.createTextNode(' '));
      note.appendChild(link);
    }
    var izvor = fromScan ? 'skener' : (back ? 'savjetnik_skener' : 'savjetnik');
    try { sessionStorage.setItem(SOURCE_KEY, JSON.stringify({ izvor: izvor, mjesto: String(payload.mjesto || '').slice(0, 40) })); } catch (e) { /* ništa */ }
    watchDraft(form, { kljuc: payload.kljuc || '', izvor: izvor, povratak: back });
    if (!restored) track('upit_prijenos', { izvor: izvor, mjesto: String(payload.mjesto || 'izravno').slice(0, 40), sacuvane_izmjene: keep ? 1 : 0 });

    /* Pomak i fokus idu nakon što se ploča savjetnika zatvori i vrati fokus na gumb koji ju je otvorio. */
    var first = form.querySelector('#name, input[name="ime"]') || field;
    setTimeout(function () {
      try { form.scrollIntoView({ block: 'start' }); } catch (e) { form.scrollIntoView(); }
      if (first && first.focus) first.focus({ preventScroll: true });
    }, 80);
    return true;
  }

  /* Tekstovi izbornika „Tko ste” (isti redoslijed na svim obrascima); koristi se i kad obrasca nema na ovoj stranici. */
  var ORG_OPTIONS = isEn ? ['Business', 'Association or institution', 'Public body', 'Individual'] : ['Obrt ili tvrtka', 'Udruga ili ustanova', 'Javni naručitelj', 'Privatna osoba'];

  function transferSummary(built) {
    var data = built.read();
    var org = orgIndex(data.tip_organizacije, kontekst, ORG_OPTIONS);
    var same = org >= 0 && String(data.tip_organizacije || '').trim().toLowerCase() === ORG_OPTIONS[org].toLowerCase();
    var flow = knowledge && knowledge.flows && knowledge.flows[GUIDED_FLOW];
    var first = (flow && flow.steps && flow.steps[0] && flow.steps[0].options) || [];
    if (!same && org >= 0 && first[org] && String(first[org]).toLowerCase() === String(data.tip_organizacije || '').trim().toLowerCase()) same = true;
    var payload = { text: summaryText(data, same), org: org, kontekst: kontekst, izvor: 'savjetnik', kljuc: 'savjetnik:' + sesija + ':' + history.length, mjesto: currentPlace() };
    if (sken) {
      payload.povratak = sken.povratak || null;
      if (sken.poveznica) payload.text += '\n' + (isEn ? 'Result: ' : 'Rezultat: ') + sken.poveznica;
    }
    closeSummary();
    summaryOffered = false;
    answers = [];
    track('advisor_lead', { mjesto: currentPlace(), kontekst: kontekst || 'opcenito', skener: sken ? 1 : 0 });
    appendMessage(STRINGS.summaryTransferred, false);
    save();
    close();
    if (fillEnquiryForm(payload)) return;
    try { sessionStorage.setItem(TRANSFER_KEY, JSON.stringify(payload)); } catch (e) { /* bez pohrane sažetak ostaje u razgovoru */ }
    window.location.href = isEn ? '/en/#contact' : '/kontakt/#contact-form';
  }

  /* Nakon prelaska na stranicu s obrascem: preuzmi sažetak koji je posjetitelj prenio. */
  function receiveTransfer() {
    var raw = null;
    try { raw = sessionStorage.getItem(TRANSFER_KEY); } catch (e) { return; }
    var form = document.getElementById('contact-form');
    if (!raw) {
      /* povratak na obrazac bez novog prijenosa (npr. gumb Natrag): vrati sačuvane izmjene ako je obrazac prazan */
      var draft = readDraft();
      var field = form && form.querySelector('#description');
      if (draft && draft.polja && field && !field.value && !form.hidden && /sent=true/.test(window.location.search) === false) {
        fillEnquiryForm({ text: String(draft.polja.description || ''), org: -1, izvor: draft.izvor === 'skener' ? 'skener' : 'savjetnik', kljuc: draft.kljuc, povratak: draft.povratak }, true);
      }
      return;
    }
    var payload = null;
    try { payload = JSON.parse(raw); } catch (e) { payload = null; }
    if (fillEnquiryForm(payload)) { try { sessionStorage.removeItem(TRANSFER_KEY); } catch (e) { /* ništa */ } }
  }

  function currentPlace() {
    try { return sessionStorage.getItem('mangai_mjesto') || 'izravno'; } catch (e) { return 'izravno'; }
  }

  /* „Objasnite mi nalaz” na stranici skenera: razgovor dobiva kontekst tog skeniranja. Poslužitelj rezultat čita
     sam, po oznaci; bez spremljenog rezultata nalazi (naši nazivi pravila) idu u samo pitanje. */
  function explainScan(o) {
    o = o || {};
    show();
    startChat(false);
    loadKnowledge(function () {
      sken = {
        id: typeof o.id === 'string' && /^[0-9a-f-]{36}$/i.test(o.id) ? o.id : null,
        povratak: safeBack(o.povratak),
        poveznica: typeof o.poveznica === 'string' && /^https:\/\/mangai\.hr\/pristupacnost\/\?id=[0-9a-f-]{36}$/i.test(o.poveznica) ? o.poveznica : '',
        opis: String(o.opis || '').slice(0, 1500)
      };
      var q = STRINGS.scanQuestion;
      if (!sken.id && o.nalazi && o.nalazi.length) {
        q += '\n' + String(o.obuhvat || '').slice(0, 200) + '\n' + STRINGS.scanFindings + ': ' + o.nalazi.map(function (x) { return String(x).slice(0, 120); }).join('; ');
      }
      if (!pending) askQuestion(q.slice(0, MAX_INPUT));
    });
  }

  /* ---------- Vođeni tijek (ponuda) ---------- */

  function runFlowStep(flowName, stepId) {
    var flow = knowledge && knowledge.flows && knowledge.flows[flowName];
    if (!flow || !flow.steps) return;
    var step = null;
    for (var i = 0; i < flow.steps.length; i++) {
      if (flow.steps[i].id === stepId) { step = flow.steps[i]; break; }
    }
    if (!step) return;

    (step.messages || []).forEach(function (m) { appendMessage(m, false); });

    if (step.soft_cta) {
      appendMessage(step.soft_cta_question || STRINGS.softCtaQuestion, false);
      flowState = { flowName: flowName, step: 'soft_cta' };
      setQuickReplies([STRINGS.softCtaYes, STRINGS.softCtaNo], 'options');
      save();
      return;
    }
    if (step.options && step.options.length) {
      flowState = { flowName: flowName, stepId: stepId, next: step.next || {} };
      setQuickReplies(step.options, 'options');
      save();
      return;
    }
    clearQuickReplies();
    flowState = null;
    save();
  }

  function handleOption(text) {
    appendMessage(text, true);

    if (flowState && (flowState.step === 'fallback_cta' || flowState.step === 'contact_cta')) {
      flowState = null;
      clearQuickReplies();
      save();
      requestQuote();
      return;
    }
    if (flowState && flowState.step === 'soft_cta') {
      if (text === STRINGS.softCtaYes) {
        appendMessage(STRINGS.afterSoftCtaYes, false);
        clearQuickReplies();
        flowState = null;
        openCard();
      } else {
        appendMessage(STRINGS.afterSoftCtaNo, false);
        clearQuickReplies();
        flowState = null;
        focusInput();
      }
      save();
      return;
    }
    if (!flowState) return;

    answers.push(text);
    var nextId = (flowState.next || {})[text];
    if (nextId) runFlowStep(flowState.flowName, nextId);
    else { clearQuickReplies(); flowState = null; }
  }

  function onQuickReplyClick(e) {
    var btn = e.target.closest('.mangai-chat-quick-reply');
    if (!btn || btn.disabled || pending) return;
    e.preventDefault();
    Array.prototype.forEach.call(quickRepliesEl.children, function (b) { b.disabled = true; });
    var option = btn.getAttribute('data-option');
    var question = btn.getAttribute('data-question');
    if (option) handleOption(option);
    else if (question) askQuestion(question);
  }

  /* Novi razgovor: pozdrav, prijedlozi pitanja i polje za unos. */
  function startChat(reset) {
    render();
    loadKnowledge(function () {
      if (!reset && transcript.length) return;
      if (!reset && restore()) {
        flowState = null;
        return;
      }
      messagesEl.innerHTML = '';
      transcript = [];
      history = [];
      answers = [];
      sken = null;
      summaryOffered = false;
      leadSent = false;
      closeSummary();
      flowState = null;
      clearStore();
      appendMessage(pageWelcome(), false);
      showSuggestions();
    });
  }

  /* Vođeni tijek prema ponudi; nastavlja se na postojeći razgovor. */
  function startFlow(flowName) {
    render();
    flowName = resolveFlow(flowName);
    loadKnowledge(function () {
      if (!transcript.length) restore();
      answers = [];
      flowState = null;
      var flow = knowledge.flows && knowledge.flows[flowName];
      if (!flow || !flow.steps || !flow.steps.length) {
        if (!transcript.length) startChat(true);
        return;
      }
      runFlowStep(flowName, flow.steps[0].id);
    });
  }

  /* ---------- Otvaranje / zatvaranje ---------- */

  function setContext(value) {
    kontekst = value === 'javni' || value === 'poslovni' ? value : '';
    if (contextSelect) contextSelect.value = kontekst;
    if (govLine) govLine.hidden = kontekst !== 'javni';
    /* dok razgovor još nije počeo, početna pitanja prate promjenu konteksta */
    if (quickRepliesEl && !history.length && !flowState && quickRepliesEl.getAttribute('data-kind') === 'questions') showSuggestions();
  }

  function show() {
    render();
    hideNudge(true);
    if (!contextSelect) {
      contextSelect = panel.querySelector('#mangai-chat-context');
      govLine = panel.querySelector('.mangai-chat-gov');
      if (contextSelect) contextSelect.addEventListener('change', function () { kontekstChosen = true; setContext(contextSelect.value); if (history.length) save(); });
    }
    setContext(kontekst);
    if (panel.hidden) {
      lastFocus = document.activeElement;
      panel.hidden = false;
      launcher.setAttribute('aria-expanded', 'true');
      document.body.classList.add('mangai-chat-open');
    }
  }

  function open(flowName) {
    show();
    if (flowName) startFlow(flowName);
    else startChat(false);
    if (flowName) {
      setTimeout(function () {
        var first = panel.querySelector('.mangai-chat-quick-reply') || inputEl;
        if (first) first.focus();
      }, 150);
    } else {
      focusInput();
    }
  }

  function close() {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    launcher.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('mangai-chat-open');
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  }

  function toggle() {
    if (panel && !panel.hidden) close();
    else open();
  }

  function scrollToContact() {
    var section = document.getElementById(CONTACT_SECTION_ID);
    if (!section) { window.location.href = CONTACT_PAGE; return; }
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    var form = document.getElementById(CONTACT_FORM_ID);
    var first = form && form.querySelector('input:not([type="hidden"]), select, textarea');
    if (first) setTimeout(function () { first.focus(); }, 400);
  }

  window.MangAIChat = {
    open: open,
    close: close,
    toggle: toggle,
    openFromLauncher: toggle,
    startFlow: startFlow,
    scrollToContact: scrollToContact,
    explainScan: explainScan,
    ask: function (text) {
      show();
      startChat(false);
      loadKnowledge(function () { if (!pending) askQuestion(String(text || '').slice(0, MAX_INPUT)); });
    }
  };

  /* Samo za testove: ako harness postavi window.__MANGAI_CHAT_TEST__ prije učitavanja, dobiva čiste funkcije prikaza. */
  if (window.__MANGAI_CHAT_TEST__) {
    window.__MANGAI_CHAT_TEST__.api = {
      renderMarkdownInto: renderMarkdownInto,
      buildSummaryForm: buildSummaryForm,
      apiMessages: apiMessages,
      render: render,
      askQuestion: askQuestion,
      summaryEligible: summaryEligible,
      setHistory: function (h) { history = h; },
      setOffered: function (v) { summaryOffered = !!v; },
      summaryText: summaryText,
      orgIndex: orgIndex,
      localSummary: localSummary,
      hasProjectData: hasProjectData,
      requestQuote: requestQuote,
      setAnswers: function (a) { answers = a; },
      fillEnquiryForm: fillEnquiryForm,
      transferSummary: transferSummary,
      appendSources: appendSources,
      setContext: function (v) { kontekst = v; },
      setScan: function (v) { sken = v; },
      explainScan: explainScan,
      receiveTransfer: receiveTransfer,
      buildCardForm: buildCardForm,
      openCard: openCard,
      pageWelcome: pageWelcome,
      strings: STRINGS
    };
  }

  function init() {
    render();
    receiveTransfer();
    scheduleNudge();
    document.addEventListener('click', function (e) {
      var opener = e.target.closest('[data-open-chat="1"]');
      if (opener) {
        e.preventDefault();
        var ctx = opener.getAttribute('data-chat-context');
        if (ctx !== null) { kontekst = ctx === 'javni' || ctx === 'poslovni' ? ctx : ''; kontekstChosen = true; }
        var question = opener.getAttribute('data-chat-question');
        if (question) { window.MangAIChat.ask(question); return; }
        open(opener.getAttribute('data-chat-flow') || null);
        /* ulaz može predložiti što upisati (npr. iz članka): samo tekst u praznom polju, ništa se ne šalje */
        var hint = opener.getAttribute('data-chat-placeholder');
        if (hint && inputEl) inputEl.setAttribute('placeholder', hint.slice(0, 80));
        return;
      }
      if (e.target.closest('[data-chat-scroll-contact="1"]')) {
        e.preventDefault();
        scrollToContact();
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
