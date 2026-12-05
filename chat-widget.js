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
  var formWrap = null;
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
  var summaryRun = 0;          // povećava se pri svakom otvaranju/zatvaranju pogleda, pa zakašnjeli odgovor ne oživi zatvoren pogled

  var CONTACT_SECTION_ID = 'contact';
  var CONTACT_FORM_ID = 'contact-form';
  var GUIDED_FLOW = 'savjetnik';
  var FLOW_ALIASES = { ai_savjetnik: 'savjetnik', discovery: 'savjetnik' };
  var FORMSUBMIT_AJAX_URL = 'https://formsubmit.co/ajax/info@mangai.hr';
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
    launcher: 'Ask',
    launcherAria: 'Ask the MangAI advisor',
    title: 'MangAI advisor',
    subtitle: 'AI advisor. Possible solutions need a technical check, facts about MangAI come from public content, no prices or deadlines.',
    closeAria: 'Close the advisor',
    restart: 'New chat',
    welcome: 'Hello! Tell me what your business does and what slows it down, and we can go through possible solutions together. You can also ask anything about MangAI.',
    inputPlaceholder: 'Type your question…',
    inputLabel: 'Your question',
    sendAria: 'Send question',
    typing: 'Writing an answer',
    aiError: 'I can\'t answer right now.',
    rateLimited: 'You\'ve asked a lot of questions in a short time. Please wait a few minutes, or write to marko@mangai.hr.',
    limitReached: 'This conversation has reached its length limit. You can prepare an enquiry summary from what we discussed and review it before sending, or leave your contact details and MangAI will take it from there.',
    formName: 'Full name',
    formEmail: 'Email',
    formPhone: 'Phone',
    formMessage: 'Your enquiry',
    optional: '(optional)',
    submitBtn: 'Send enquiry',
    sending: 'Sending…',
    successMessage: 'Your enquiry has been sent. We\'ll get back to you.',
    fallbackMessage: 'I don\'t have a ready answer for that. Leave your details and we\'ll reply in person.',
    fallbackCta: 'Leave my details',
    contactCta: 'Leave my details',
    contactIntro: 'Leave your details below; I\'ve added your questions to the enquiry.',
    softCtaQuestion: 'Would you like us to send you a proposal and a quote?',
    softCtaYes: 'Yes, send a proposal',
    softCtaNo: 'Just looking',
    afterSoftCtaYes: 'Great. Leave your details below; I\'ve already filled in the enquiry from your answers.',
    afterSoftCtaNo: 'Of course. Ask me anything else below, or call +385 92 355 7476.',
    formErrorName: 'Enter your full name.',
    formErrorEmail: 'Enter a valid email address.',
    formErrorMessage: 'Describe briefly what you need.',
    formConsent: 'I agree that my details and enquiry are sent to MangAI so they can contact me.',
    formErrorConsent: 'Please tick the box to agree before sending.',
    sendError: 'The enquiry could not be sent. Please email marko@mangai.hr or call +385 92 355 7476.',
    footerText: 'Prefer to talk?',
    footerPhone: '+385 92 355 7476',
    footerOffer: 'Request a proposal',
    summaryFor: 'For',
    summaryNeed: 'Needs',
    summaryQuestions: 'Questions asked in the advisor:',
    summaryNote: 'Additional details:',
    subject: 'MangAI – enquiry from the advisor (EN)',
    summaryBtn: 'Prepare enquiry summary',
    contextLabel: 'Conversation for',
    contextOptions: ['General', 'Public body', 'Company or trade'],
    starters: {
      javni: ['Can an assistant answer citizens from our regulations?', 'What must a municipality website have?', 'How do you hand over source code and documentation?'],
      poslovni: ['We lose enquiries that arrive through several channels', 'We need an app instead of Excel sheets', 'Can you connect our existing software?']
    },
    govDirect: 'Have a request for quotation ready? Send it to ',
    sourcesLabel: 'Sources',
    summaryTransfer: 'Carry over to the enquiry form',
    summaryTransferNote: 'The summary goes into the enquiry form. You add your contact details there and send it yourself.',
    summaryTransferred: 'The summary is in the enquiry form. Add your contact details and send it when ready.',
    summaryFormNote: 'Summary prepared with the AI advisor on mangai.hr and reviewed by the sender.',
    summaryFields: ['Type of organisation', 'Problem and goal', 'Proposed first scope', 'Integrations', 'Known deadline', 'Open questions'],
    summaryHint: 'Check the details and correct anything that is wrong. Nothing is sent from here.',
    summaryPrivacyHref: '/privacy.html',
    summaryLoading: 'Preparing the summary…',
    summaryBack: 'Back to the conversation',
    summaryUnknown: 'not specified'
  } : {
    launcher: 'Pitajte',
    launcherAria: 'Pitajte MangAI savjetnika',
    title: 'MangAI savjetnik',
    subtitle: 'AI savjetnik. Moguća rješenja traže tehničku provjeru, činjenice o MangAI-ju su iz javnog sadržaja, bez cijena i rokova.',
    closeAria: 'Zatvori savjetnika',
    restart: 'Novi razgovor',
    welcome: 'Dobar dan! Opišite čime se bavite i što vas u poslovanju usporava, pa ćemo zajedno proći moguća rješenja. Možete pitati i bilo što o MangAI-ju.',
    inputPlaceholder: 'Napišite pitanje…',
    inputLabel: 'Vaše pitanje',
    sendAria: 'Pošalji pitanje',
    typing: 'Pišem odgovor',
    aiError: 'Trenutno ne mogu odgovoriti.',
    rateLimited: 'Postavili ste puno pitanja u kratkom vremenu. Pričekajte nekoliko minuta ili pišite na marko@mangai.hr.',
    limitReached: 'Ovaj razgovor je dosegnuo ograničenje duljine. Iz dosadašnjeg razgovora možete pripremiti sažetak upita i pregledati ga prije slanja ili ostaviti kontakt pa će MangAI preuzeti dalje.',
    formName: 'Ime i prezime',
    formEmail: 'E-pošta',
    formPhone: 'Telefon',
    formMessage: 'Vaš upit',
    optional: '(nije obavezno)',
    submitBtn: 'Pošalji upit',
    sending: 'Šaljem…',
    successMessage: 'Upit je poslan. Javit ćemo vam se.',
    fallbackMessage: 'Na to nemam spreman odgovor. Ostavite kontakt i odgovorit ćemo vam osobno.',
    fallbackCta: 'Ostavit ću kontakt',
    contactCta: 'Ostavit ću kontakt',
    contactIntro: 'Ostavite kontakt ispod; vaša pitanja sam već dodao u upit.',
    softCtaQuestion: 'Želite li da vam pošaljemo prijedlog i ponudu?',
    softCtaYes: 'Da, pošaljite prijedlog',
    softCtaNo: 'Samo razgledavam',
    afterSoftCtaYes: 'U redu. Ostavite kontakt ispod; upit sam već ispunio prema vašim odgovorima.',
    afterSoftCtaNo: 'Naravno. Pitajte me ispod što god vas zanima ili nazovite 092 355 7476.',
    formErrorName: 'Upišite ime i prezime.',
    formErrorEmail: 'Upišite ispravnu adresu e-pošte.',
    formErrorMessage: 'Ukratko opišite što trebate.',
    formConsent: 'Pristajem da se moji podaci i upit pošalju MangAI-ju kako bi me kontaktirali.',
    formErrorConsent: 'Označite privolu prije slanja.',
    sendError: 'Upit nije poslan. Pošaljite ga na marko@mangai.hr ili nazovite 092 355 7476.',
    footerText: 'Radije razgovarate?',
    footerPhone: '092 355 7476',
    footerOffer: 'Zatražite ponudu',
    summaryFor: 'Za',
    summaryNeed: 'Treba',
    summaryQuestions: 'Pitanja postavljena u savjetniku:',
    summaryNote: 'Dodatni opis:',
    subject: 'MangAI – upit iz savjetnika',
    summaryBtn: 'Pripremi sažetak upita',
    contextLabel: 'Razgovor za',
    contextOptions: ['Općenito', 'Javni naručitelj', 'Tvrtka ili obrt'],
    starters: {
      javni: ['Može li asistent odgovarati građanima iz naših pravilnika?', 'Što mora imati web stranica općine?', 'Kako predajete izvorni kod i dokumentaciju?'],
      poslovni: ['Gubimo upite koji stižu s više kanala', 'Trebamo aplikaciju umjesto Excel tablica', 'Možete li povezati naše postojeće programe?']
    },
    govDirect: 'Imate gotov poziv za dostavu ponude? Pošaljite ga na ',
    sourcesLabel: 'Izvori',
    summaryTransfer: 'Prenesi u obrazac za upit',
    summaryTransferNote: 'Sažetak se prenosi u obrazac za upit. Kontakt upisujete ondje i upit šaljete sami.',
    summaryTransferred: 'Sažetak je u obrascu za upit. Dodajte kontakt i pošaljite kad budete spremni.',
    summaryFormNote: 'Sažetak je pripremljen uz AI savjetnika na mangai.hr, a pregledao ga je pošiljatelj.',
    summaryFields: ['Tip organizacije', 'Problem i cilj', 'Predloženi prvi opseg', 'Integracije', 'Poznati rok', 'Otvorena pitanja'],
    summaryHint: 'Provjerite podatke i ispravite što nije točno. Odavde se ništa ne šalje.',
    summaryPrivacyHref: '/privacy_hr.html',
    summaryLoading: 'Pripremam sažetak…',
    summaryBack: 'Natrag na razgovor',
    summaryUnknown: 'nije navedeno'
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
      '<div class="mangai-chat-summary-bar" hidden><button type="button" class="mangai-chat-summary-open">' + esc(STRINGS.summaryBtn) + '</button></div>' +
      '<form class="mangai-chat-form" id="mangai-chat-form" novalidate hidden>' +
        '<label for="mangai-chat-name">' + esc(STRINGS.formName) + '</label>' +
        '<input type="text" id="mangai-chat-name" autocomplete="name" required>' +
        '<label for="mangai-chat-email">' + esc(STRINGS.formEmail) + '</label>' +
        '<input type="email" id="mangai-chat-email" autocomplete="email" required>' +
        '<label for="mangai-chat-phone">' + esc(STRINGS.formPhone) + ' <span class="mangai-chat-optional">' + esc(STRINGS.optional) + '</span></label>' +
        '<input type="tel" id="mangai-chat-phone" autocomplete="tel">' +
        '<label for="mangai-chat-message">' + esc(STRINGS.formMessage) + '</label>' +
        '<textarea id="mangai-chat-message" rows="4" required></textarea>' +
        '<label class="mangai-chat-consent"><input type="checkbox" id="mangai-chat-consent"> <span>' + esc(STRINGS.formConsent) + '</span></label>' +
        '<p class="mangai-chat-form-error" id="mangai-chat-form-error" role="alert" hidden></p>' +
        '<button type="submit" class="mangai-chat-submit">' + esc(STRINGS.submitBtn) + '</button>' +
      '</form>' +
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
    formWrap = panel.querySelector('.mangai-chat-form');
    inputForm = panel.querySelector('.mangai-chat-input');
    inputEl = panel.querySelector('#mangai-chat-question');
    sendBtn = panel.querySelector('.mangai-chat-send');

    launcher.addEventListener('click', toggle);
    panel.querySelector('.mangai-chat-close').addEventListener('click', close);
    panel.querySelector('.mangai-chat-restart').addEventListener('click', function () { startChat(true); focusInput(); });
    panel.querySelector('.mangai-chat-offer').addEventListener('click', function () { startFlow(GUIDED_FLOW); });
    formWrap.addEventListener('submit', function (e) { e.preventDefault(); submitLeadForm(); });
    summaryBar.querySelector('.mangai-chat-summary-open').addEventListener('click', openSummary);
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
    hideLeadForm();
    clearQuickReplies();
    flowState = null;
    appendMessage(text, true);
    history.push({ role: 'user', content: text });
    history = history.slice(-MAX_HISTORY);
    save();

    setPending(true);
    var typing = showTyping();

    return fetch(CHAT_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: apiMessages(), lang: isEn ? 'en' : 'hr', page: window.location.pathname, sesija: sesija, kontekst: kontekst })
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
          if (res.data.contact) {
            summaryOffered = true;
            flowState = { step: 'contact_cta' };
            setQuickReplies([STRINGS.contactCta], 'options');
          }
          save();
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
      .then(function () { setPending(false); });
  }

  /* ---------- Forma ---------- */

  function buildSummary() {
    var lines = [];
    if (answers[0]) lines.push(STRINGS.summaryFor + ': ' + answers[0]);
    if (answers.length > 1) lines.push(STRINGS.summaryNeed + ': ' + answers.slice(1).join(', '));
    var questions = history.filter(function (m) { return m.role === 'user'; }).map(function (m) { return '- ' + m.content; });
    if (questions.length) {
      if (lines.length) lines.push('');
      lines.push(STRINGS.summaryQuestions);
      lines = lines.concat(questions.slice(-5));
    }
    return lines.length ? lines.join('\n') + '\n\n' + STRINGS.summaryNote + ' ' : '';
  }

  function showLeadForm() {
    quickRepliesEl.innerHTML = '';
    var msg = document.getElementById('mangai-chat-message');
    if (msg) msg.value = buildSummary();
    formWrap.hidden = false;
    inputForm.hidden = true;
    updateSummaryBar();
    scrollMessages();
    var nameEl = document.getElementById('mangai-chat-name');
    if (nameEl) nameEl.focus();
    flowState = { step: 'lead_form' };
  }

  function hideLeadForm() {
    if (formWrap) formWrap.hidden = true;
    if (inputForm) inputForm.hidden = false;
    updateSummaryBar();
  }

  function submitLeadForm() {
    var name = document.getElementById('mangai-chat-name').value.trim();
    var email = document.getElementById('mangai-chat-email').value.trim();
    var phone = document.getElementById('mangai-chat-phone').value.trim();
    var message = document.getElementById('mangai-chat-message').value.trim();
    var errorEl = document.getElementById('mangai-chat-form-error');
    var error = !name ? STRINGS.formErrorName
      : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? STRINGS.formErrorEmail
      : !message ? STRINGS.formErrorMessage
      : !document.getElementById('mangai-chat-consent').checked ? STRINGS.formErrorConsent
      : '';
    if (error) {
      errorEl.textContent = error;
      errorEl.hidden = false;
      return;
    }
    errorEl.hidden = true;

    var submitBtn = formWrap.querySelector('.mangai-chat-submit');
    submitBtn.disabled = true;
    submitBtn.textContent = STRINGS.sending;

    var payload = {
      ime: name,
      email: email,
      telefon: phone,
      upit: message,
      stranica: window.location.href,
      _subject: STRINGS.subject,
      _template: 'table',
      _captcha: 'false'
    };

    fetch(FORMSUBMIT_AJAX_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (data) {
        var ok = data && (data.success === true || data.success === 'true');
        if (!ok) throw new Error((data && data.message) || 'send failed');
        hideLeadForm();
        formWrap.reset();
        appendMessage(STRINGS.successMessage, false);
        try {
          fetch(CHAT_API, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ event: 'kontakt_poslan', lang: isEn ? 'en' : 'hr', page: window.location.pathname, sesija: sesija }),
            keepalive: true
          }).catch(function () {});
        } catch (e) { /* statistika nije bitna za korisnika */ }
        answers = [];
        flowState = null;
        save();
      })
      .catch(function (err) {
        if (window.console) console.warn('MangAI savjetnik: slanje nije uspjelo', err);
        errorEl.textContent = STRINGS.sendError;
        errorEl.hidden = false;
      })
      .then(function () {
        submitBtn.disabled = false;
        submitBtn.textContent = STRINGS.submitBtn;
      });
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
    summaryBar.hidden = !(summaryEligible() && !pending && !summaryBusy && !viewOpen && formWrap && formWrap.hidden);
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
        if (res.status === 200 && res.data && res.data.summary) {
          var old = summaryView.querySelector('.mangai-chat-summary-msg');
          if (old) old.remove();
          var built = buildSummaryForm(res.data.summary);
          built.form.addEventListener('submit', function (e) { e.preventDefault(); transferSummary(built); });
          summaryView.appendChild(built.form);
          var first = built.controls[SUMMARY_KEYS[0]];
          if (first && first.focus) first.focus();
          return;
        }
        showSummaryMessage(res.status === 429 ? STRINGS.rateLimited : STRINGS.aiError, 'alert');
      })
      .catch(function (err) {
        if (window.console) console.warn('MangAI savjetnik: sažetak nije dostupan', err);
        if (run === summaryRun) showSummaryMessage(STRINGS.aiError, 'alert');
      })
      .then(function () {
        summaryBusy = false;
        updateSummaryBar();
      });
  }

  /* Sažetak ide u postojeći obrazac za upit (isti na početnoj i na stranici kontakta): posjetitelj ondje upisuje kontakt
     i sam šalje. Ako obrasca nema na ovoj stranici, sažetak putuje na stranicu s obrascem. Savjetnik ništa ne šalje. */
  var TRANSFER_KEY = 'mangai_chat_sazetak';

  function summaryText(data) {
    var lines = [];
    SUMMARY_KEYS.forEach(function (key, i) {
      var v = data[key];
      var text = Array.isArray(v) ? v.join('; ') : String(v || '');
      if (text) lines.push(STRINGS.summaryFields[i] + ': ' + text);
    });
    lines.push('');
    lines.push(STRINGS.summaryFormNote);
    return lines.join('\n');
  }

  function fillEnquiryForm(payload) {
    var form = document.getElementById('contact-form');
    var field = form && form.querySelector('#description, textarea[name="opis"]');
    if (!form || !field || !payload || typeof payload.text !== 'string') return false;
    field.value = payload.text.slice(0, 4000);
    var who = form.querySelector('#who');
    if (who && payload.kontekst === 'javni') {
      for (var i = 0; i < who.options.length; i++) {
        if (/javni|public/i.test(who.options[i].value + ' ' + who.options[i].text)) { who.selectedIndex = i; break; }
      }
    }
    var note = form.querySelector('.mangai-transfer-note');
    if (!note) {
      note = document.createElement('p');
      note.className = 'mangai-transfer-note full';
      note.setAttribute('role', 'status');
      form.insertBefore(note, form.firstChild);
    }
    note.textContent = STRINGS.summaryTransferred;
    /* Pomak i fokus idu nakon što se ploča savjetnika zatvori i vrati fokus na gumb koji ju je otvorio. */
    var first = form.querySelector('#name, input[name="ime"]') || field;
    setTimeout(function () {
      try { form.scrollIntoView({ block: 'start' }); } catch (e) { form.scrollIntoView(); }
      if (first && first.focus) first.focus({ preventScroll: true });
    }, 80);
    return true;
  }

  function transferSummary(built) {
    var payload = { text: summaryText(built.read()), kontekst: kontekst };
    closeSummary();
    summaryOffered = false;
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
    if (!raw) return;
    var payload = null;
    try { payload = JSON.parse(raw); } catch (e) { payload = null; }
    if (fillEnquiryForm(payload)) { try { sessionStorage.removeItem(TRANSFER_KEY); } catch (e) { /* ništa */ } }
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
      if (flowState.step === 'contact_cta') appendMessage(STRINGS.contactIntro, false);
      showLeadForm();
      save();
      return;
    }
    if (flowState && flowState.step === 'soft_cta') {
      if (text === STRINGS.softCtaYes) {
        appendMessage(STRINGS.afterSoftCtaYes, false);
        showLeadForm();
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
    hideLeadForm();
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
      summaryOffered = false;
      closeSummary();
      flowState = null;
      clearStore();
      appendMessage(STRINGS.welcome, false);
      showSuggestions();
    });
  }

  /* Vođeni tijek prema ponudi; nastavlja se na postojeći razgovor. */
  function startFlow(flowName) {
    render();
    flowName = resolveFlow(flowName);
    hideLeadForm();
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
      fillEnquiryForm: fillEnquiryForm,
      transferSummary: transferSummary,
      appendSources: appendSources,
      setContext: function (v) { kontekst = v; },
      strings: STRINGS
    };
  }

  function init() {
    render();
    receiveTransfer();
    document.addEventListener('click', function (e) {
      var opener = e.target.closest('[data-open-chat="1"]');
      if (opener) {
        e.preventDefault();
        var ctx = opener.getAttribute('data-chat-context');
        if (ctx !== null) { kontekst = ctx === 'javni' || ctx === 'poslovni' ? ctx : ''; kontekstChosen = true; }
        var question = opener.getAttribute('data-chat-question');
        if (question) { window.MangAIChat.ask(question); return; }
        open(opener.getAttribute('data-chat-flow') || null);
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
