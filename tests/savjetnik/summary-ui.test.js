/* Projektni sažetak u sučelju: devet polja, ispravak, privola i siguran prikaz (bez innerHTML-a iz odgovora modela).
 * Widget se izvršava u vm kontekstu s minimalnim lažnim DOM-om; innerHTML je u njemu zabranjen (baca grešku). */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { validateChatBody } = require('../../api/_savjetnik/validate');
const { parseSummary, prepareSubmission, buildSummaryRequest, FIELDS } = require('../../api/_savjetnik/summary');
const { makeService, user, body } = require('./helpers');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* ---------- lažni DOM ---------- */

class TextNode {
  constructor(text) { this.nodeType = 3; this.data = String(text); }
  get textContent() { return this.data; }
}

class El {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.value = '';
    this.hidden = false;
    this.id = '';
    this.className = '';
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
  querySelector() { return null; }
  focus() {}
  get textContent() { return this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = []; if (v !== '' && v != null) this.appendChild(new TextNode(v)); }
  set innerHTML(v) { throw new Error('innerHTML je zabranjen u ovom testu: ' + String(v).slice(0, 60)); }
  get innerHTML() { return ''; }
}

function walk(node, fn) {
  fn(node);
  (node.children || []).forEach((c) => walk(c, fn));
}

function loadWidget(pathname, lang) {
  const created = [];
  const document = {
    readyState: 'loading',
    documentElement: { getAttribute: () => lang },
    body: new El('body'),
    createElement(tag) { const e = new El(tag); created.push(e); return e; },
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
  const ctx = {
    window, document, console,
    sessionStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    fetch: async () => { throw new Error('mreža nije dostupna u testu'); },
    setTimeout: () => 0
  };
  vm.runInNewContext(read('chat-widget.js'), ctx, { filename: 'chat-widget.js' });
  return { api: window.__MANGAI_CHAT_TEST__.api, created };
}

const HOSTILE = '<img src=x onerror=alert(1)><script>alert(2)</script>';
const SUMMARY = {
  industrija: 'Vinarija',
  opis_poslovanja: 'Obiteljska vinarija s degustacijama',
  problem: HOSTILE,
  postojeci_sustavi: 'Excel',
  predlozeno_rjesenje: 'Moguće rješenje podložno tehničkoj provjeri',
  integracije: ['Webshop', 'Blagajna'],
  otvorena_pitanja: ['Koji webshop?'],
  kompleksnost: 'visoka',
  sljedeci_korak: 'nije navedeno'
};

const LABELS = {
  hr: ['Industrija', 'Opis poslovanja', 'Prepoznati problemi', 'Postojeći sustavi', 'Predloženo rješenje', 'Potrebne integracije', 'Otvorena pitanja', 'Potencijalna složenost', 'Preporučeni sljedeći korak'],
  en: ['Industry', 'Business description', 'Identified problems', 'Existing systems', 'Proposed solution', 'Required integrations', 'Open questions', 'Potential complexity', 'Recommended next step']
};

/* ---------- devet polja ---------- */

for (const [lang, pathname] of [['hr', '/'], ['en', '/en/']]) {
  test('sažetak (' + lang + '): prikazuje svih devet polja s tekstovima iz priloga Marketinga, redom', () => {
    const { api } = loadWidget(pathname, lang);
    const built = api.buildSummaryForm(SUMMARY);
    const labels = [];
    walk(built.form, (n) => { if (n.tagName === 'LABEL' && n.attributes.for && /^mangai-chat-sum-[a-z_]+$/.test(n.attributes.for) && !/-(name|email|phone|consent)$/.test(n.attributes.for)) labels.push(n.textContent); });
    assert.deepEqual(labels, LABELS[lang]);
    assert.equal(Object.keys(built.controls).length, 9);
    assert.deepEqual(Object.keys(built.controls), FIELDS, 'ključevi odgovaraju poljima poslužitelja');
  });
}

test('sažetak: uputa, polja za kontakt i tekst privole doslovno iz priloga (HR i EN)', () => {
  const widget = read('chat-widget.js');
  [
    'Pripremi projektni sažetak', 'Prepare project summary',
    'Provjerite podatke i ispravite što nije točno prije slanja.',
    'Check the details and correct anything that is wrong before sending.',
    'Ime i prezime', 'Telefon (neobavezno)', 'Full name', 'Phone (optional)',
    'Sažetak i kontaktne podatke šaljemo MangAI-ju samo ako ih vi potvrdite. Kako obrađujemo podatke, pročitajte u ',
    'pravilima privatnosti', '/privacy_hr.html',
    'We send the summary and your contact details to MangAI only if you confirm. Read how we process data in the ',
    'privacy policy', '/privacy.html'
  ].forEach((s) => assert.ok(widget.includes(s), 'nedostaje: ' + s));
});

test('sažetak: nepoznata polja ostaju prazna za dopunu, popisi se prikazuju po jedan u retku', () => {
  const { api } = loadWidget('/', 'hr');
  const built = api.buildSummaryForm(SUMMARY);
  assert.equal(built.controls.sljedeci_korak.value, '');
  assert.equal(built.controls.integracije.value, 'Webshop\nBlagajna');
  assert.equal(built.controls.kompleksnost.value, 'visoka');
  assert.equal(api.buildSummaryForm(null).controls.kompleksnost.value, 'srednja');
});

/* ---------- ispravak ---------- */

test('sažetak: posjetitelj može ispraviti svako polje, a ispravak ide u zahtjev', () => {
  const { api } = loadWidget('/', 'hr');
  const built = api.buildSummaryForm(SUMMARY);
  built.controls.industrija.value = '  Hotel ';
  built.controls.integracije.value = 'PMS\n\n  Kalendar  \n';
  built.controls.kompleksnost.value = 'niska';
  built.controls.sljedeci_korak.value = 'Kratki razgovor';
  const out = built.read();
  assert.deepEqual(Object.keys(out), FIELDS);
  assert.equal(out.industrija, 'Hotel');
  assert.deepEqual(Array.from(out.integracije), ['PMS', 'Kalendar']);
  assert.equal(out.kompleksnost, 'niska');
  assert.equal(out.sljedeci_korak, 'Kratki razgovor');
});

test('sažetak: ispravljen sažetak prolazi provjeru poslužitelja i stiže sa svih devet polja', async () => {
  const { api } = loadWidget('/', 'hr');
  const built = api.buildSummaryForm({ industrija: 'Vinarija' });
  built.controls.opis_poslovanja.value = 'Obiteljska vinarija';
  built.controls.problem.value = 'Excel za sve';
  built.controls.postojeci_sustavi.value = 'Excel';
  built.controls.predlozeno_rjesenje.value = 'Moguće rješenje podložno tehničkoj provjeri';
  built.controls.sljedeci_korak.value = 'Kratki razgovor';
  const { service, delivered } = makeService('x');
  const r = await service.submit({ body: { summary: built.read(), consent: true, contact: { ime: 'Ana Horvat', email: 'ana@primjer.hr' } }, ip: '13.0.0.1' });
  assert.equal(r.status, 200);
  assert.equal(delivered.length, 1);
  assert.deepEqual(Object.keys(delivered[0].sazetak), FIELDS);
  assert.equal(delivered[0].sazetak.opis_poslovanja, 'Obiteljska vinarija');
  assert.match(read('api/chat.js'), /Opis poslovanja: /, 'opis poslovanja stiže i u poruku MangAI-ju');
});

test('sažetak: poslužitelj generira svih devet polja i na engleskom traži engleski tekst', async () => {
  const GOOD9 = JSON.stringify(Object.assign({}, SUMMARY, { problem: 'Ručne rezervacije', sljedeci_korak: 'Kratki razgovor' }));
  const { service, provider } = makeService(GOOD9);
  const s = await service.summary({ body: body([user('Imam vinariju i sve vodimo u Excelu.')], { lang: 'en' }), ip: '13.0.0.2' });
  assert.equal(s.status, 200);
  assert.deepEqual(Object.keys(s.body.summary), FIELDS);
  assert.match(provider.calls[0].system, /engleskom/);
  assert.ok(buildSummaryRequest([user('x')], 'hr').system.includes('na hrvatskom'));
  assert.ok(parseSummary(GOOD9).ok);
});

/* ---------- privola ---------- */

test('privola: widget šalje sažetak samo uz ime, ispravnu e-adresu i označenu privolu, i to događajem posalji_sazetak', () => {
  const w = read('chat-widget.js');
  const fn = w.slice(w.indexOf('function submitSummary'), w.indexOf('/* ---------- Vođeni tijek'));
  assert.match(fn, /formErrorName/);
  assert.match(fn, /formErrorEmail/);
  assert.match(fn, /formErrorConsent/);
  assert.match(fn, /built\.consent\.checked/);
  assert.match(fn, /event: 'posalji_sazetak'/);
  assert.match(fn, /consent: true/);
  assert.match(fn, /telefon: phone/);
  const bad = fn.indexOf('if (error)');
  assert.ok(bad > -1 && bad < fn.indexOf("fetch(CHAT_API"), 'provjera je prije slanja');
  assert.match(w, /event: 'sazetak'/);
});

test('privola: obrazac ima potvrdni okvir s poveznicom na pravila privatnosti, a telefon nije obavezan', () => {
  for (const [lang, pathname, href] of [['hr', '/', '/privacy_hr.html'], ['en', '/en/', '/privacy.html']]) {
    const { api } = loadWidget(pathname, lang);
    const built = api.buildSummaryForm(SUMMARY);
    assert.equal(built.consent.type, 'checkbox');
    assert.equal(built.consent.checked === true, false, 'privola nije unaprijed označena');
    let link = null;
    walk(built.form, (n) => { if (n.tagName === 'A') link = n; });
    assert.equal(link.attributes.href, href);
    assert.equal(link.attributes.rel, 'noopener');
    assert.equal(built.phone.attributes.required, undefined);
  }
});

test('privola: bez privole poslužitelj ne šalje ni ispravljeni sažetak', async () => {
  const { service, delivered } = makeService('x');
  const { api } = loadWidget('/', 'hr');
  const built = api.buildSummaryForm(SUMMARY);
  assert.equal(prepareSubmission({ summary: built.read(), consent: false, contact: { ime: 'A', email: 'a@b.hr' } }).ok, false);
  const r = await service.submit({ body: { summary: built.read(), consent: undefined, contact: { ime: 'Ana', email: 'ana@primjer.hr' } }, ip: '13.0.0.3' });
  assert.equal(r.status, 400);
  assert.equal(delivered.length, 0);
});

/* ---------- ponuda sažetka i povijest ---------- */

test('ponuda sažetka: tek kad je razgovor dovoljno konkretan ili savjetnik predloži kontakt', () => {
  const { api } = loadWidget('/', 'hr');
  api.setHistory([{ role: 'user', content: 'Bok' }]);
  assert.equal(api.summaryEligible(), false);
  api.setHistory([{ role: 'user', content: 'Imam vinariju.' }, { role: 'assistant', content: 'Koristite li webshop?' }, { role: 'user', content: 'Da.' }, { role: 'assistant', content: 'Što s blagajnom?' }, { role: 'user', content: 'Ne.' }]);
  assert.equal(api.summaryEligible(), false, 'tri kratka odgovora nisu dovoljno konkretan razgovor');
  api.setOffered(true);
  assert.equal(api.summaryEligible(), true);
  api.setOffered(false);
  const long = 'Imamo vinariju i sve vodimo u Excelu: zalihe, narudžbe, proizvodnju i rezervacije degustacija. '.repeat(2);
  api.setHistory([{ role: 'user', content: long }, { role: 'assistant', content: 'a' }, { role: 'user', content: 'Webshop je na WooCommerceu.' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'Računovodstvo vodi vanjski ured.' }]);
  assert.equal(api.summaryEligible(), true);
});

test('povijest za poslužitelj: duljina odgovora savjetnika ne smije srušiti sljedeći zahtjev ni sažetak', () => {
  const { api } = loadWidget('/', 'hr');
  const h = [];
  for (let i = 0; i < 6; i++) {
    h.push({ role: 'user', content: 'Pitanje ' + i + ' ' + 'x'.repeat(300) });
    h.push({ role: 'assistant', content: 'Odgovor ' + i + ' ' + 'y'.repeat(3500) });
  }
  h.pop();
  h.push({ role: 'assistant', content: 'z'.repeat(3500) });
  api.setHistory(h);
  const msgs = api.apiMessages({ role: 'user', content: api.strings.summaryBtn });
  assert.ok(msgs.every((m) => m.content.length <= (m.role === 'assistant' ? 5000 : 1000)));
  assert.ok(msgs.some((m) => m.role === 'assistant' && m.content.length > 1000), 'odgovor savjetnika nije rezan na 1000 znakova');
  assert.ok(msgs.reduce((n, m) => n + m.content.length, 0) <= 23800);
  assert.equal(msgs[msgs.length - 1].role, 'user');
  const v = validateChatBody({ messages: msgs, lang: 'hr', sesija: 'testsesija01' });
  assert.equal(v.ok, true, JSON.stringify(v));
});

/* ---------- siguran prikaz ---------- */

test('siguran prikaz: neprijateljski sažetak završava kao vrijednosti polja, ne kao elementi', () => {
  const { api, created } = loadWidget('/', 'hr');
  const built = api.buildSummaryForm(SUMMARY);
  const tags = new Set();
  walk(built.form, (n) => { if (n.tagName) tags.add(n.tagName); });
  assert.ok(!tags.has('IMG') && !tags.has('SCRIPT'), [...tags].join(','));
  assert.equal(built.controls.problem.value, HOSTILE);
  assert.ok(!created.some((e) => e.tagName === 'IMG' || e.tagName === 'SCRIPT'));
  assert.ok(!built.form.textContent.includes('<img'), 'oznake se ne prikazuju ni kao tekst izvan polja');
});

test('siguran prikaz: odgovor modela postaje tekstualni čvorovi, poveznice prolaze samo dopuštene adrese', () => {
  const { api, created } = loadWidget('/', 'hr');
  const box = new El('div');
  api.renderMarkdownInto(box, '**Važno** ' + HOSTILE + '\n- [Usluge](/usluge/) i [loše](javascript:alert(1)) i [van](https://zlo.example/x)\n- marko@mangai.hr\n# Naslov');
  const tags = new Set();
  walk(box, (n) => { if (n.tagName) tags.add(n.tagName); });
  assert.deepEqual([...tags].sort(), ['A', 'DIV', 'LI', 'P', 'STRONG', 'UL']);
  assert.ok(box.textContent.includes(HOSTILE), 'oznake su ostale vidljiv tekst');
  assert.ok(!created.some((e) => e.tagName === 'IMG' || e.tagName === 'SCRIPT'));
  const hrefs = [];
  walk(box, (n) => { if (n.tagName === 'A') hrefs.push(n.attributes.href); });
  assert.deepEqual(hrefs, ['/usluge/', 'mailto:marko@mangai.hr']);
});

test('siguran prikaz: u widgetu nijedan innerHTML ne prima podatke iz odgovora, sažetka ni povijesti', () => {
  const w = read('chat-widget.js');
  const lines = w.split('\n').map((l, i) => ({ l, n: i + 1 })).filter((x) => /\.innerHTML\s*[+]?=/.test(x.l));
  assert.ok(lines.length > 0);
  lines.forEach(({ l, n }) => {
    assert.ok(!/\b(reply|res|data|summary|history|transcript|content|markdown|answer|local)\b/.test(l), 'innerHTML s dinamičkim podatkom, redak ' + n + ': ' + l.trim());
  });
  assert.ok(!/insertAdjacentHTML|outerHTML|document\.write|\beval\(|new Function/.test(w));
  assert.ok(!/renderMarkdown\(/.test(w), 'stari HTML renderer je uklonjen');
  const fnStart = w.indexOf('function appendInline');
  const fnEnd = w.indexOf('/* ---------- pamćenje razgovora');
  assert.ok(!/innerHTML/.test(w.slice(fnStart, fnEnd)), 'renderer odgovora ne koristi innerHTML');
  const sumStart = w.indexOf('/* ---------- Projektni sažetak');
  const sumEnd = w.indexOf('/* ---------- Vođeni tijek');
  assert.ok(!/innerHTML/.test(w.slice(sumStart, sumEnd)), 'sučelje sažetka ne koristi innerHTML');
});

/* ---------- stranice ---------- */

test('stranice: MBO i neprovjerene tvrdnje nisu na početnim stranicama (HR i EN)', () => {
  for (const f of ['index.html', 'en/index.html']) {
    const h = read(f);
    assert.ok(!/MBO|mati[cč]ni broj/i.test(h), f + ': MBO');
  }
  const en = read('en/index.html');
  assert.ok(!/1[–-]2 working days|reply within|half an hour|EU hosting|WhatsApp|ChatGPT|Docker/i.test(en));
  assert.ok(!/<span class="tag">Call/.test(en));
});

test('stranice: en/index.html čuva canonical, hreflang i JSON-LD, a struktura prati hr', () => {
  const en = read('en/index.html');
  const hr = read('index.html');
  assert.match(en, /<link rel="canonical" href="https:\/\/mangai\.hr\/en\/">/);
  assert.match(en, /hreflang="hr" href="https:\/\/mangai\.hr\/"/);
  assert.match(en, /hreflang="en" href="https:\/\/mangai\.hr\/en\/"/);
  assert.match(en, /hreflang="x-default" href="https:\/\/mangai\.hr\/"/);
  const blocks = [...en.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  assert.deepEqual(blocks.map((b) => b['@type']), ['ProfessionalService', 'FAQPage']);
  assert.equal(blocks[0].url, 'https://mangai.hr/en/');
  assert.ok(!('vatID' in blocks[0]) && !/MBO/.test(JSON.stringify(blocks)));
  assert.equal(blocks[1].mainEntity.length, 7);
  assert.equal((en.match(/<summary>/g) || []).length, 7, 'vidljiva pitanja odgovaraju JSON-LD-u');
  assert.match(en, /<h1 class="hero-title px" id="hero-title">You know your business\. We know how to improve it\.<\/h1>/);
  assert.equal((en.match(/class="chip"/g) || []).length, 6);
  assert.equal((en.match(/class="cap"/g) || []).length, 12);
  assert.equal((en.match(/class="lab[ "]/g) || []).length, (hr.match(/class="lab[ "]/g) || []).length);
  ['id="advisor"', 'id="services"', 'id="labs"', 'id="public-sector"', 'id="how"', 'id="faq"', 'id="contact"'].forEach((id) => assert.ok(en.includes(id), id));
  assert.match(en, /<script src="\/chat-widget\.js" defer>/);
});

test('privatnost: odlomak o razgovorima sa savjetnikom je objavljen, s rokom od 30 dana koji odgovara zakazanom brisanju', () => {
  // Objava vrijedi samo uz aktivan pg_cron posao savjetnik-ocisti (scripts/sql/savjetnik_sigurnost.sql); rok u tekstu, u pozivu posla i u konfiguraciji mora biti isti.
  const sql = read('scripts/sql/savjetnik_sigurnost.sql');
  assert.match(sql, /cron\.schedule\('savjetnik-ocisti', '[^']+', 'select public\.savjetnik_ocisti\(30\)'\)/);
  assert.match(sql, /delete from public\.savjetnik_analitika where created_at </, 'isti rok vrijedi i za analitiku');
  assert.equal(require('../../api/_savjetnik/config').RETENTION.days, 30);
  for (const [f, title, claim, hash, old] of [
    ['privacy_hr.html', 'Razgovori s AI savjetnikom', /čuvaju se 30 dana, a zatim se automatski brišu/, /skraćeni sažetak \(hash\), najdulje dva dana/, /Pitanja savjetniku: 12 mjeseci/],
    ['privacy.html', 'Conversations with the AI advisor', /kept for 30 days and then deleted automatically/, /shortened hash of it is kept briefly, for two days at most/, /Questions to the advisor: 12 months/]]) {
    const visible = read(f).replace(/<!--[\s\S]*?-->/g, '');
    assert.ok(visible.includes('<h2>' + title + '</h2>'), f + ': naslov je vidljiv');
    assert.ok(claim.test(visible), f + ': rok od 30 dana');
    assert.ok(hash.test(visible), f + ': sažetak IP adrese je naveden');
    assert.ok(!old.test(visible), f + ': stari rok od 12 mjeseci je uklonjen');
    assert.ok(!/NIJE OBJAVLJENO/.test(read(f)));
  }
});

test('stranice: matični broj obrta (MBO) nije ni u jednom javnom fajlu', () => {
  const skip = new Set(['node_modules', '.git', 'tests', 'scripts', 'api', 'content', 'docs']);
  const found = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.posix.join(dir, e.name);
      if (e.isDirectory()) { if (!skip.has(e.name)) walk(rel); continue; }
      if (!/\.(html|js|json|txt|xml|css|webmanifest)$/.test(e.name)) continue;
      const t = read(rel);
      if (/\bMBO\b\W{0,12}\d|mati[cč]ni broj obrta\W{0,12}\d|craft registration number\W{0,12}(\(MBO\))?\W{0,12}\d|\bMBO\b\s*:/i.test(t)) found.push(rel);
    }
  };
  walk('.');
  assert.deepEqual(found, [], 'MBO u javnim datotekama');
});

