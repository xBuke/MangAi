/* Dorada: odvojeni limiti poruka, sažetak s vlastitim limitom tokena, prebacivanje na ekonomičan model blizu budžeta
 * razgovora i ponašanje widgeta kad je limit razgovora dosegnut. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const config = require('../../api/_savjetnik/config');
const { validateChatBody } = require('../../api/_savjetnik/validate');
const { FIELDS } = require('../../api/_savjetnik/summary');
const { makeService, user, body, MODELS } = require('./helpers');

const { LIMITS, BUDGET, SUMMARY } = config;
const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function withBudget(patch, fn) {
  const old = Object.assign({}, BUDGET);
  Object.assign(BUDGET, patch);
  return Promise.resolve().then(fn).finally(() => Object.assign(BUDGET, old));
}

const GOOD9 = JSON.stringify({
  industrija: 'Vinarija', opis_poslovanja: 'Obiteljska vinarija', problem: 'Ručne rezervacije', postojeci_sustavi: 'Excel',
  predlozeno_rjesenje: 'Moguće rješenje podložno tehničkoj provjeri', integracije: ['Webshop'], otvorena_pitanja: ['Koji webshop?'],
  kompleksnost: 'srednja', sljedeci_korak: 'Kratki razgovor'
});

/* Povijest od n poruka: posjetitelj (kratko pitanje) i savjetnik (odgovor zadane duljine), počinje i završava porukom posjetitelja. */
function history(n, replyChars) {
  return Array.from({ length: n }, (_, i) => (i % 2 === 0
    ? { role: 'user', content: 'Pitanje ' + i + ' o poslovanju vinarije.' }
    : { role: 'assistant', content: 'Odgovor ' + i + ' ' + 'a'.repeat(replyChars) }));
}

/* ---------- (a) odvojeni limiti ---------- */

test('limiti: poruka posjetitelja ostaje 1000 znakova, odgovor savjetnika do 5000', () => {
  assert.equal(LIMITS.maxMessageChars, 1000);
  assert.equal(LIMITS.maxAssistantChars, 5000);
  assert.equal(LIMITS.maxMessages, 40);
  assert.equal(LIMITS.maxTotalChars, 24000);
  assert.equal(LIMITS.maxBodyBytes, 60000);
  assert.equal(validateChatBody({ messages: [{ role: 'user', content: 'a'.repeat(1001) }] }).error, 'too_long');
  assert.equal(validateChatBody({ messages: [{ role: 'user', content: 'a'.repeat(1000) }] }).ok, true);
  const ok = [{ role: 'user', content: 'p' }, { role: 'assistant', content: 'b'.repeat(5000) }, { role: 'user', content: 'q' }];
  assert.equal(validateChatBody({ messages: ok }).ok, true);
  ok[1].content += 'b';
  assert.equal(validateChatBody({ messages: ok }).error, 'too_long');
});

test('limiti: povijest od 20 poruka s odgovorima savjetnika od 3000 znakova prolazi validaciju', () => {
  const msgs = history(20, 3000).concat([{ role: 'user', content: 'Zadnje pitanje' }]); // 20 poruka povijesti (10 odgovora savjetnika) + novo pitanje
  assert.equal(msgs.length, 21);
  const v = validateChatBody({ messages: msgs, lang: 'hr', sesija: 'testsesija01' });
  assert.equal(v.ok, true, JSON.stringify(v));
  assert.equal(v.messages[v.messages.length - 1].content, 'Zadnje pitanje');
  assert.ok(v.messages.filter((m) => m.role === 'assistant').every((m) => m.content.length >= 3000), 'odgovori nisu rezani');
  assert.ok(v.messages.reduce((n, m) => n + m.content.length, 0) <= LIMITS.maxTotalChars);
  assert.ok(JSON.stringify({ messages: msgs }).length < LIMITS.maxBodyBytes);
});

test('limiti: povijest od 20 poruka s odgovorima od 3000 znakova prolazi i kroz service.chat', async () => {
  const msgs = history(20, 3000).concat([{ role: 'user', content: 'Zadnje pitanje' }]);
  const { service, provider } = makeService('Odgovor.\n[[TEMA:ostalo]]');
  const r = await service.chat({ body: body(msgs), ip: '20.0.0.1' });
  assert.equal(r.status, 200);
  assert.ok(provider.calls[0].messages.some((m) => m.role === 'assistant' && m.content.length >= 3000));
});

test('limiti: widget šalje iste vrijednosti kao poslužitelj i ne reže odgovor savjetnika na 1000 znakova', () => {
  const w = read('chat-widget.js');
  assert.match(w, new RegExp('var MAX_HISTORY = ' + LIMITS.maxMessages + ';'));
  assert.match(w, new RegExp('var MAX_INPUT = ' + LIMITS.maxMessageChars + ';'));
  assert.match(w, new RegExp('var MAX_REPLY = ' + LIMITS.maxAssistantChars + ';'));
  assert.match(w, /var API_TOTAL_CHARS = 23800;/);
  assert.ok(23800 <= LIMITS.maxTotalChars);
});

/* ---------- (b) sažetak ---------- */

test('sažetak: koristi vlastiti limit izlaznih tokena (oko 1500), ne onaj ekonomične razine', async () => {
  assert.equal(SUMMARY.maxOutputTokens, 1500);
  assert.ok(MODELS.economy.maxOutputTokens < SUMMARY.maxOutputTokens);
  const { service, provider } = makeService(GOOD9);
  const s = await service.summary({ body: body(history(5, 200).slice(0, 5)), ip: '21.0.0.1' });
  assert.equal(s.status, 200);
  assert.deepEqual(Object.keys(s.body.summary), FIELDS);
  assert.equal(provider.calls[0].maxTokens, SUMMARY.maxOutputTokens);
  assert.equal(provider.calls[0].model, MODELS.economy.id, 'ekonomična razina ostaje, mijenja se samo limit izlaza');
});

test('sažetak: dobiva cijelu dopuštenu povijest, a ne samo zadnje poruke', async () => {
  const msgs = history(39, 400).concat([{ role: 'user', content: 'Pripremi projektni sažetak' }]);
  const { service, provider } = makeService(GOOD9);
  const s = await service.summary({ body: body(msgs), ip: '21.0.0.2' });
  assert.equal(s.status, 200);
  const sent = provider.calls[0].messages[0].content;
  assert.ok(sent.includes('Pitanje 0 ') && sent.includes('Odgovor 37 '), 'cijela povijest je u zahtjevu za sažetak');
  assert.ok(sent.includes('Pripremi projektni sažetak'));
});

test('sažetak: chat i dalje koristi limite razina (500 / 1200)', async () => {
  const { service, provider } = makeService('Odgovor.\n[[TEMA:ostalo]]');
  await service.chat({ body: body([user('Koje usluge nudite?')]), ip: '21.0.0.3' });
  assert.equal(provider.calls[0].maxTokens, MODELS.economy.maxOutputTokens);
});

test('sažetak: razgovor na limitu i dalje može dobiti sažetak (dnevni budžet i rate limit vrijede)', () => withBudget({ conversationUsd: 0.0001 }, async () => {
  const { service, provider } = makeService(GOOD9);
  const chat = await service.chat({ body: body([user('Koje usluge nudite?')]), ip: '21.0.0.4' });
  assert.equal(chat.status, 429);
  assert.equal(chat.body.error, 'conversation_budget');
  const s = await service.summary({ body: body([user('Koje usluge nudite?')]), ip: '21.0.0.4' });
  assert.equal(s.status, 200);
  assert.equal(provider.calls.length, 1);
}));

/* ---------- limit razgovora: ekonomičan model umjesto odbijanja ---------- */

const COMPLEX = 'Trebamo povezati ERP, CRM i knjigovodstvo preko API-ja uz migraciju podataka. Kako bismo to najbolje riješili? Koja je arhitektura?';

test('budžet razgovora: blizu limita složeno pitanje ide na ekonomičan model umjesto odbijanja', () => withBudget({ conversationUsd: 0.05 }, async () => {
  const { service, provider, store } = makeService('Odgovor.\n[[TEMA:ostalo]]');
  const first = await service.chat({ body: body([user(COMPLEX)], { sesija: 'razgovorlim1' }), ip: '22.0.0.1' });
  assert.equal(first.status, 200);
  assert.equal(first.meta.tier, 'advanced', 'dok ima mjesta u budžetu razgovora ostaje napredna razina');
  const conv = Object.values(store.convs)[0];
  conv.costUsd = BUDGET.conversationUsd - 0.02; // procjena napredne razine više ne stane, ekonomične stane
  const second = await service.chat({ body: body([user(COMPLEX)], { sesija: 'razgovorlim1' }), ip: '22.0.0.1' });
  assert.equal(second.status, 200);
  assert.equal(second.meta.tier, 'economy');
  assert.equal(second.meta.downgraded, true);
  assert.equal(provider.calls[1].model, MODELS.economy.id);
}));

test('budžet razgovora: kad ni ekonomična razina ne stane, odbijanje je 429 conversation_budget bez poziva modela', () => withBudget({ conversationUsd: 0.05 }, async () => {
  const { service, provider, store } = makeService('Odgovor.\n[[TEMA:ostalo]]');
  await service.chat({ body: body([user(COMPLEX)], { sesija: 'razgovorlim2' }), ip: '22.0.0.2' });
  Object.values(store.convs)[0].costUsd = BUDGET.conversationUsd - 0.0001;
  const r = await service.chat({ body: body([user(COMPLEX)], { sesija: 'razgovorlim2' }), ip: '22.0.0.2' });
  assert.equal(r.status, 429);
  assert.equal(r.body.error, 'conversation_budget');
  assert.equal(provider.calls.length, 1);
  const day = Object.keys(store.days)[0];
  assert.ok(store.days[day] >= 0 && store.days[day] <= Object.values(store.convs)[0].costUsd + 1e-9, 'rezervacija se ne zadržava');
}));

/* ---------- (c) widget na limitu razgovora ---------- */

class TextNode {
  constructor(text) { this.nodeType = 3; this.data = String(text); }
  get textContent() { return this.data; }
}

/* Lažni DOM dovoljan da se izvrši render() i askQuestion(): querySelector vraća isti element za isti selektor. */
class El {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.found = {};
    this.value = '';
    this.hidden = false;
    this.id = '';
    this.className = '';
    this.style = {};
    const self = this;
    this.classList = {
      add(c) { self.className = (self.className + ' ' + c).trim(); },
      remove(c) { self.className = self.className.split(/\s+/).filter((x) => x && x !== c).join(' '); },
      contains(c) { return self.className.split(/\s+/).includes(c); },
      toggle(c, on) { if (on) this.add(c); else this.remove(c); }
    };
  }
  get firstChild() { return this.children[0] || null; }
  get parentNode() { return this.parent || null; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parent = null; return c; }
  remove() { if (this.parent) this.parent.removeChild(this); }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  querySelector(sel) {
    if (this.id === 'mangai-chat-root') return null;
    if (!this.found[sel]) { this.found[sel] = new El('div'); this.found[sel].parent = this; }
    return this.found[sel];
  }
  focus() {}
  get textContent() { return this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = []; if (v !== '' && v != null) this.appendChild(new TextNode(v)); }
  set innerHTML(v) { if (v === '') this.children = []; }
  get innerHTML() { return ''; }
}

function loadWidget(pathname, lang, fetchImpl) {
  const warnings = [];
  const document = {
    readyState: 'loading',
    documentElement: { getAttribute: () => lang },
    body: new El('body'),
    createElement: (tag) => new El(tag),
    createTextNode: (t) => new TextNode(t),
    addEventListener() {},
    getElementById: () => null
  };
  const store = {};
  const window = {
    location: { pathname, href: 'https://mangai.hr' + pathname },
    matchMedia: () => ({ matches: false }),
    __MANGAI_CHAT_TEST__: {}
  };
  const calls = [];
  const ctx = {
    window, document,
    console: { warn: (...a) => warnings.push(a), log() {}, error() {} },
    sessionStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    fetch: async (url, opts) => { calls.push({ url, body: JSON.parse(opts.body) }); return fetchImpl(url, JSON.parse(opts.body)); },
    setTimeout: () => 0
  };
  vm.runInNewContext(read('chat-widget.js'), ctx, { filename: 'chat-widget.js' });
  const api = window.__MANGAI_CHAT_TEST__.api;
  api.render();
  const panel = document.body.children[0].children.find((c) => c.id === 'mangai-chat-panel');
  return { api, calls, warnings, panel };
}

const reply = (status, data) => ({ status, json: async () => data });
const texts = (el) => el.children.map((c) => c.textContent);

for (const [lang, pathname] of [['hr', '/'], ['en', '/en/']]) {
  test('widget (' + lang + '): na limitu razgovora nema tehničke greške, nudi se projektni sažetak ili kontakt', async () => {
    const w = loadWidget(pathname, lang, () => reply(429, { error: 'conversation_budget' }));
    const S = w.api.strings;
    w.api.setHistory([
      { role: 'user', content: 'Imam vinariju i vodim sve u Excelu.' },
      { role: 'assistant', content: 'Koristite li webshop?' }
    ]);
    await w.api.askQuestion('Kako bismo povezali webshop i zalihe?');

    const messages = w.panel.querySelector('.mangai-chat-messages');
    const shown = messages.textContent;
    assert.ok(shown.includes(S.limitReached), 'poruka o dosegnutom limitu');
    assert.ok(!shown.includes(S.aiError) && !shown.includes(S.fallbackMessage) && !shown.includes(S.rateLimited), 'bez tehničke greške: ' + shown);
    assert.equal(w.warnings.length, 0, 'nema upozorenja o nedostupnom AI-ju');
    assert.equal(w.calls.length, 1, 'nema ponovnih pokušaja ni lokalnog odgovora');

    // ponuda kontakta
    const quick = w.panel.querySelector('.mangai-chat-quick-replies').children.map((b) => b.textContent);
    assert.deepEqual(quick, [S.contactCta]);
    // ponuda projektnog sažetka
    assert.equal(w.panel.querySelector('.mangai-chat-summary-bar').hidden, false, 'gumb za projektni sažetak je vidljiv');
    assert.equal(w.panel.querySelector('.mangai-chat-input').hidden, false, 'razgovor se ne zaključava');
  });
}

test('widget: i ograničenje broja upita u razgovoru (conversation_turns) nudi sažetak ili kontakt', async () => {
  const w = loadWidget('/', 'hr', () => reply(429, { error: 'conversation_turns' }));
  await w.api.askQuestion('Još jedno pitanje');
  const S = w.api.strings;
  assert.ok(w.panel.querySelector('.mangai-chat-messages').textContent.includes(S.limitReached));
  assert.equal(w.panel.querySelector('.mangai-chat-summary-bar').hidden, false);
});

test('widget: obično ograničenje učestalosti (429 rate_limited) i dalje daje svoju poruku, a ne ponudu sažetka', async () => {
  const w = loadWidget('/', 'hr', () => reply(429, { error: 'rate_limited' }));
  await w.api.askQuestion('Pitanje');
  const shown = w.panel.querySelector('.mangai-chat-messages').textContent;
  assert.ok(shown.includes(w.api.strings.rateLimited));
  assert.ok(!shown.includes(w.api.strings.limitReached));
});

test('widget: nakon limita razgovora sažetak se traži iz cijele povijesti i prikazuje se u obrascu s devet polja', async () => {
  const w = loadWidget('/', 'hr', (url, b) => (b.event === 'sazetak' ? reply(200, { summary: JSON.parse(GOOD9) }) : reply(429, { error: 'conversation_budget' })));
  const hist = history(5, 3000);
  w.api.setHistory(hist.slice());
  await w.api.askQuestion('Pitanje na limitu');
  w.panel.querySelector('.mangai-chat-summary-bar').querySelector('.mangai-chat-summary-open').listeners.click[0]();
  await new Promise((resolve) => setImmediate(resolve));
  const req = w.calls.find((c) => c.body.event === 'sazetak');
  assert.ok(req, 'zatražen je sažetak');
  assert.ok(req.body.messages.some((m) => m.role === 'assistant' && m.content.length >= 3000), 'odgovori savjetnika idu cijeli');
});

/* ---------- tekstovi: podnaslov widgeta, napomena u hero bloku, upute ---------- */

test('tekstovi: podnaslov widgeta i napomena u hero bloku (HR i EN) opisuju AI savjetnika, a ne "odgovore sa stranice"', () => {
  const w = read('chat-widget.js');
  assert.ok(!/Answers from this website|Odgovori sa sadržaja ove stranice/.test(w));
  const hr = read('index.html').match(/<p class="adv-note">([^<]*)<\/p>/)[1];
  const en = read('en/index.html').match(/<p class="adv-note">([^<]*)<\/p>/)[1];
  assert.match(hr, /AI/);
  assert.match(hr, /moguća rješenja koja traže tehničku provjeru/);
  assert.match(hr, /javnog sadržaja/);
  assert.match(hr, /Ne daje cijene ni rokove/);
  assert.match(en, /AI/);
  assert.match(en, /possible solutions that need a technical check/);
  assert.match(en, /public content/);
  assert.match(en, /does not give prices or deadlines/);
  [/tehničku provjeru/, /javnog sadržaja/, /cijen/].forEach((re) => assert.match(w.match(/subtitle: '([^']*)',\n    closeAria: 'Zatvori/)[1], re));
  [/technical check/, /public content/, /prices/].forEach((re) => assert.match(w.match(/subtitle: '([^']*)',\n    closeAria: 'Close/)[1], re));
});

test('upute: „ne znam” nije jedini odgovor, a zabrane i dopune ostaju', () => {
  const p = require('../../api/_savjetnik/prompt').systemPrompt('hr', []);
  assert.match(p, /„Ne znam” nije jedini odgovor/);
  assert.match(p, /Ako nešto ne znaš, reci to u jednoj rečenici/);
  ['Cijene, iznose, rokove', 'Reference, imena klijenata', 'Osobne podatke ne traži', 'PRIVATNOST I ČUVANJE RAZGOVORA'].forEach((s) => assert.ok(p.includes(s), s));
  assert.ok(read('api/_savjetnik/prompt.js').includes('DOPUNA'));
});

