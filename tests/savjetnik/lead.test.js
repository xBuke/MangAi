/* Kartica za kontakt (5. 12. 2026.): savjetnik iz razgovora popuni karticu, posjetitelj je provjeri i pošalje uz privolu,
 * lead ide u CRM ureda (office.leads, proizvod 'web') i Marku stiže obavijest. Model, baza i slanje su lažni. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const lead = require('../../api/_savjetnik/lead');
const { createService } = require('../../api/_savjetnik/service');
const { createMockProvider, createMemoryStore, user, body } = require('./helpers');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const DRAFT = JSON.stringify({
  tip_organizacije: 'Servis klima uređaja', problem_i_cilj: 'Gube upite s weba i telefona; žele ih na jednom mjestu.', prvi_opseg: 'Obrazac i AI odgovor na upite',
  integracije: ['Web stranica', 'E-pošta'], poznati_rok: 'do proljeća', otvorena_pitanja: ['Tko odgovara vikendom?'],
  ime: 'Ivana Horvat', naziv: 'Klima Horvat', email: 'ivana@primjer.hr', telefon: '091 234 5678', kako: 'poziv', kada: 'sutra poslijepodne', budzet: 'oko 2000 €', ocjena: 'vruce'
});

const CARD = {
  ime: 'Ivana Horvat', naziv: 'Klima Horvat', telefon: '091 234 5678', email: 'ivana@primjer.hr', kako: 'poziv', kada: 'sutra poslijepodne', budzet: 'oko 2000 €', ocjena: 'vruce',
  tip_organizacije: 'Servis klima uređaja', problem_i_cilj: 'Gube upite.', prvi_opseg: 'Obrazac', integracije: ['Web'], poznati_rok: '', otvorena_pitanja: []
};

function fakeDb() {
  const calls = [];
  return { calls, q: async (sql, params) => { calls.push({ sql, params }); return { id: 41, novi: true }; } };
}

function service(opts) {
  const o = opts || {};
  const db = o.db === undefined ? fakeDb() : o.db;
  const notified = [];
  const logs = [];
  const s = createService({
    provider: createMockProvider(o.reply || DRAFT), store: createMemoryStore(), salt: 'test-sol', log: async (r) => { logs.push(r); },
    leadDb: db, notify: async (l, id, extra) => { notified.push({ l, id, extra }); return { ok: true, via: 'test' }; }
  });
  return { s, db, notified, logs };
}

const convo = [user('Imamo servis klima i gubimo upite s weba.'), { role: 'assistant', content: 'Predlažem obrazac i AI odgovor. Kako se zovete i na koji broj da vam se Marko javi?' }, user('Ivana Horvat, 091 234 5678, sutra poslijepodne')];

test('kartica: model iz razgovora daje sažetak i kontakt; kontakt se ne briše, budžet ostaje s iznosom', () => {
  const r = lead.parseDraft(DRAFT);
  assert.ok(r.ok);
  assert.equal(r.draft.ime, 'Ivana Horvat');
  assert.equal(r.draft.telefon, '091 234 5678');
  assert.equal(r.draft.email, 'ivana@primjer.hr');
  assert.equal(r.draft.kako, 'poziv');
  assert.equal(r.draft.budzet, 'oko 2000 €');
  assert.equal(r.draft.ocjena, 'vruce');
  assert.equal(r.draft.problem_i_cilj, 'Gube upite s weba i telefona; žele ih na jednom mjestu.');
  const bad = lead.parseDraft(JSON.stringify({ problem_i_cilj: 'x', email: 'nije-adresa', telefon: '12', kako: 'golub', ocjena: 'super' }));
  assert.equal(bad.draft.email, '');
  assert.equal(bad.draft.telefon, '');
  assert.equal(bad.draft.kako, '');
  assert.equal(bad.draft.ocjena, 'toplo');
});

test('kartica: upute za model dopuštaju prepisati kontakt samo u polja kartice', () => {
  const req = lead.draftRequest(convo, 'hr', '', null);
  assert.match(req.system, /ime, naziv, email, telefon/);
  assert.match(req.system, /Osim u poljima kartice ispod, ne prepisuj kontakt podatke/);
  assert.match(req.system, /"vruce"/);
  assert.match(req.messages[0].content, /<razgovor>/);
});

test('kartica: provjera traži privolu, ime i kontakt koji odgovara načinu javljanja', () => {
  assert.equal(lead.validateLead(CARD, false).error, 'consent_required');
  assert.equal(lead.validateLead(Object.assign({}, CARD, { ime: '' }), true).error, 'name_required');
  assert.equal(lead.validateLead(Object.assign({}, CARD, { telefon: '', email: '' }), true).error, 'contact_required');
  assert.equal(lead.validateLead(Object.assign({}, CARD, { telefon: '' }), true).error, 'phone_required');
  assert.equal(lead.validateLead(Object.assign({}, CARD, { kako: 'mail', email: '' }), true).error, 'email_required');
  assert.equal(lead.validateLead(Object.assign({}, CARD, { email: 'x@' }), true).error, 'bad_email');
  const ok = lead.validateLead(Object.assign({}, CARD, { ime: '<b>Ivana</b> Horvat' }), true);
  assert.ok(ok.ok);
  assert.equal(ok.lead.ime, 'Ivana Horvat', 'HTML se uklanja');
  assert.equal(ok.lead.summary.problem_i_cilj, 'Gube upite.');
});

test('kartica: poslužitelj složi karticu iz razgovora (ekonomičan model), ništa ne sprema', async () => {
  const { s, db } = service();
  const r = await s.draft({ body: body(convo), ip: '30.0.0.1' });
  assert.equal(r.status, 200);
  assert.equal(r.body.kartica.ime, 'Ivana Horvat');
  assert.equal(db.calls.length, 0);
});

test('lead: poslana kartica ide u office.leads (web, chat) i Marku stiže obavijest', async () => {
  const { s, db, notified, logs } = service();
  const r = await s.submitLead({ body: body(convo.concat({ role: 'assistant', content: 'Kartica je ispod.' }, user('Pošalji Marku')), { event: 'lead', kartica: CARD, privola: true, page: '/usluge/ai-chatbot/' }), ip: '30.0.0.2' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, id: 41, obavijest: true });
  assert.equal(db.calls.length, 1);
  const { sql, params } = db.calls[0];
  assert.match(sql, /insert into leads/);
  assert.match(sql, /'web'/);
  assert.match(sql, /'chat'/);
  assert.match(sql, /on conflict \(product, ext_key\) where ext_key is not null do update/);
  assert.equal(params.phone, '091 234 5678');
  assert.equal(params.contact_name, 'Ivana Horvat');
  assert.equal(params.contact_how, 'poziv');
  assert.equal(params.page, '/usluge/ai-chatbot/');
  assert.equal(params.conversation.length, 4, 'oznaka slanja nije dio spremljenog razgovora');
  assert.ok(/^chat:[0-9a-f]{24}$/.test(params.ext_key), 'ključ razgovora je sažetak sesije, ne sama sesija');
  assert.ok(!sql.includes('Ivana'), 'podaci idu samo kroz parametre');
  assert.equal(notified.length, 1);
  assert.equal(logs[0].vrsta, 'kontakt_poslan');
});

test('lead: kad obavijest sa poslužitelja ne prođe, odgovor nosi tijelo obavijesti za preglednik', async () => {
  const db = fakeDb();
  const s = createService({ provider: createMockProvider(DRAFT), store: createMemoryStore(), salt: 'x', log: async () => {}, leadDb: db, preview: true,
    notify: async () => ({ ok: false, via: 'formsubmit', message: 'http 403' }) });
  const r = await s.submitLead({ body: body(convo.concat({ role: 'assistant', content: 'Kartica je ispod.' }, user('Pošalji Marku')), { kartica: CARD, privola: true }), ip: '30.0.0.9' });
  assert.equal(r.status, 200);
  assert.equal(r.body.obavijest, false);
  assert.match(r.body.mail._subject, /^\[PREVIEW\] Lead s weba/);
  assert.equal(r.body.mail['Mobitel'], '091 234 5678');
});

test('lead: bez privole, bez kontakta ili bez CRM-a nema spremanja ni obavijesti', async () => {
  let x = service();
  let r = await x.s.submitLead({ body: body(convo, { kartica: CARD, privola: false }), ip: '30.0.0.3' });
  assert.equal(r.status, 400);
  assert.equal(x.db.calls.length + x.notified.length, 0);
  r = await x.s.submitLead({ body: body(convo, { kartica: Object.assign({}, CARD, { telefon: '', email: '' }), privola: true }), ip: '30.0.0.3' });
  assert.equal(r.body.error, 'contact_required');
  x = service({ db: null });
  r = await x.s.submitLead({ body: body(convo, { kartica: CARD, privola: true }), ip: '30.0.0.4' });
  assert.equal(r.status, 503);
  assert.equal(x.notified.length, 0);
});

test('lead: greška baze vraća 503 i ne šalje obavijest', async () => {
  const { s, notified } = service({ db: { q: async () => { throw new Error('db_500'); } } });
  const r = await s.submitLead({ body: body(convo, { kartica: CARD, privola: true }), ip: '30.0.0.5' });
  assert.equal(r.status, 503);
  assert.equal(notified.length, 0);
});

test('obavijest: naslov nosi ocjenu, način i vrijeme; preview je označen; poveznica vodi na leadove iz savjetnika', () => {
  const l = lead.validateLead(CARD, true).lead;
  const m = lead.mailText(l, 41, { page: '/', preview: true });
  assert.match(m.subject, /^\[PREVIEW\] Lead s weba \(vruće\): Ivana Horvat, Klima Horvat · poziv, sutra poslijepodne$/);
  assert.equal(m.fields['Mobitel'], '091 234 5678');
  assert.match(m.fields.CRM, /mangai\.hr\/ured#leadovi-web/);
  assert.ok(!/^\[PREVIEW\]/.test(lead.mailText(l, 41, { page: '/' }).subject));
});

test('obavijest: FormSubmit dobiva polja i _replyto; greška mreže ne baca', async () => {
  const l = lead.validateLead(CARD, true).lead;
  let sent = null;
  const ok = await lead.notifyLead(l, 7, { page: '/' }, async (url, opts) => { sent = { url, opts }; return { ok: true, status: 200, text: async () => JSON.stringify({ success: 'true' }) }; });
  assert.ok(ok.ok);
  assert.equal(sent.url, 'https://formsubmit.co/ajax/info@mangai.hr');
  const b = JSON.parse(sent.opts.body);
  assert.equal(b._replyto, 'ivana@primjer.hr');
  assert.equal(b['Ime'], 'Ivana Horvat');
  const fail = await lead.notifyLead(l, 7, {}, async () => { throw new Error('offline'); });
  assert.equal(fail.ok, false);
  const refused = await lead.notifyLead(l, 7, {}, async () => ({ ok: false, status: 403, text: async () => '<html>Make sure you open this page through a web server</html>' }));
  assert.equal(refused.ok, false);
  assert.match(refused.message, /^http 403 /, 'razlog odbijanja ostaje u zapisu');
});

/* ---------- widget: oznaka [[KONTAKT]] otvara karticu; kartica se šalje tek uz privolu ---------- */

test('widget: kontakt iz odgovora otvara karticu, nema više skoka u obrazac; obrazac ostaje rezerva', () => {
  const w = read('chat-widget.js');
  const ask = w.slice(w.indexOf('function askQuestion'), w.indexOf('/* ---------- Zahtjev za ponudu'));
  assert.match(ask, /if \(res\.data\.contact\) \{[\s\S]*?cardAfterReply = true;/);
  assert.match(ask, /setPending\(false\);\s*if \(cardAfterReply\) \{ cardAfterReply = false; openCard\(\); \}/, 'kartica se otvara tek kad zahtjev završi');
  assert.match(w, /event: 'kartica'/);
  assert.match(w, /event: 'lead', messages: apiMessages\(\{ role: 'user', content: STRINGS\.cardSend \}\), kartica: kartica, privola: true/, 'zadnja poruka mora biti posjetiteljeva (validacija)');
  assert.match(w, /viaForm\.addEventListener\('click', function \(\) \{ transferSummary\(built\.summary\); \}\)/);
  assert.match(w, /if \(!c\.privola\.checked\) return \[STRINGS\.cardErrConsent/);
});

test('widget: gumb „Popričajmo?”, oblačić jednom po posjetu nakon 12 s, nikad na pravnim stranicama, pozdrav prema stranici', () => {
  const w = read('chat-widget.js');
  assert.match(w, /launcher: 'Popričajmo\?'/);
  assert.match(w, /var NUDGE_DELAY_MS = 12000;/);
  assert.match(w, /NUDGE_SKIP = \/\^\\\/\(\?:en\\\/\)\?\(\?:privacy\|terms\|uvjeti-poslovanja\|izjava-o-pristupacnosti\|admin\|ured\|404\)\//);
  assert.match(w, /nudge: 'Recite nam što vas muči u poslu, a mi ćemo vam reći kako bismo to riješili i koliko bi trajalo\.'/);
  assert.ok(!/nudgeEl[^;]*open\(\);\s*\}, NUDGE_DELAY_MS/.test(w), 'oblačić ne otvara savjetnika sam');
  ['/javni-sektor', '/usluge/ai-chatbot', '/usluge/ai-automatizacija', '/pristupacnost', '/blog/'].forEach((k) => assert.ok(w.includes("'" + k + "': 'Dobar dan!"), k));
});

class TextNode { constructor(t) { this.nodeType = 3; this.data = String(t); } get textContent() { return this.data; } }
class El {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.attributes = {}; this.listeners = {}; this.value = ''; this.hidden = false; this.checked = false; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); return c; }
  remove() { if (this.parent) this.parent.removeChild(this); }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  querySelector() { return null; }
  focus() {}
  get textContent() { return this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = []; if (v !== '' && v != null) this.appendChild(new TextNode(v)); }
  set innerHTML(v) { throw new Error('innerHTML: ' + String(v).slice(0, 40)); }
}

function widgetApi(pathname) {
  const document = { readyState: 'loading', documentElement: { getAttribute: () => 'hr' }, body: new El('body'), createElement: (t) => new El(t), createTextNode: (t) => new TextNode(t), addEventListener() {}, getElementById: () => null };
  const window = { location: { pathname, href: 'https://mangai.hr' + pathname }, matchMedia: () => ({ matches: false }), __MANGAI_CHAT_TEST__: {} };
  const store = {};
  vm.runInNewContext(read('chat-widget.js'), { window, document, console, sessionStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } }, fetch: async () => { throw new Error('x'); }, setTimeout: () => 0 });
  return window.__MANGAI_CHAT_TEST__.api;
}

test('widget: kartica je popunjena iz razgovora (bez innerHTML-a) i ne prolazi bez privole i kontakta', () => {
  const api = widgetApi('/');
  const built = api.buildCardForm(Object.assign({}, CARD, { problem_i_cilj: '<img src=x onerror=alert(1)>' }));
  assert.equal(built.controls.ime.value, 'Ivana Horvat');
  assert.equal(built.controls.telefon.value, '091 234 5678');
  assert.equal(built.controls.kako.value, 'poziv');
  const d = built.read();
  assert.equal(d.problem_i_cilj, '<img src=x onerror=alert(1)>', 'tekst ide kroz .value, ne kao HTML');
  assert.equal(built.check(d)[0], api.strings.cardErrConsent);
  built.controls.privola.checked = true;
  assert.equal(built.check(built.read()), null);
  built.controls.telefon.value = '';
  assert.equal(built.check(built.read())[0], api.strings.cardErrPhone);
  built.controls.email.value = '';
  assert.equal(built.check(built.read())[0], api.strings.cardErrContact);
});

test('widget: pozdrav prati stranicu', () => {
  assert.match(widgetApi('/usluge/ai-automatizacija/').pageWelcome(), /ručno ponavljate/);
  assert.match(widgetApi('/javni-sektor/').pageWelcome(), /nabavu/);
  assert.match(widgetApi('/').pageWelcome(), /što vas muči u poslu/);
});
