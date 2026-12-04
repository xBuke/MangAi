/* Analitika savjetnika: razvrstavanje, metrike, odvojenost stvarnog kontakta od AI procjene (mock, bez modela i baze). */

const test = require('node:test');
const assert = require('node:assert/strict');

const { classify, buildQuestionEvent, buildContactEvent, unansweredReason } = require('../../api/_savjetnik/analytics');
const { computeMetrics } = require('../../api/_savjetnik/metrics');
const { createService } = require('../../api/_savjetnik/service');
const { createMockProvider, createMemoryStore, user, body } = require('./helpers');

const NOW = new Date('2026-03-10T12:00:00Z');
const at = (min) => new Date(NOW.getTime() - min * 60000).toISOString();

test('analitika: industrija, problem i tehnologije dolaze iz zatvorenih popisa', () => {
  const c = classify('Imamo mali hotel, rezervacije vodimo ručno u Excelu, treba nam integracija s Booking.com i WhatsApp');
  assert.equal(c.industrija, 'turizam_smjestaj');
  assert.ok(c.problemi.includes('rezervacije_i_termini') && c.problemi.includes('rucni_poslovi'));
  ['tablice_i_dokumenti', 'api_i_webhook', 'poruke_i_chat'].forEach((k) => assert.ok(c.tehnologije.includes(k), k));
  assert.equal(classify('bok').industrija, 'nepoznato');
});

test('analitika: red ne sadrži tekst razgovora ni kontakt podatke', () => {
  const ev = buildQuestionEvent({
    sessionKey: 's:abc', lang: 'hr', userMessages: ['Moj hotel, pišite na ana@primjer.hr ili 091 234 5678', 'Kako riješiti rezervacije?'],
    reply: 'Nemam potvrđen odgovor na to.', tema: 'automatizacija', chunks: [{ url: '/x' }], usage: { inputTokens: 100, outputTokens: 20 }, costUsd: 0.0002, tier: 'economy'
  });
  const json = JSON.stringify(ev);
  assert.ok(!/ana@primjer|091 234|Moj hotel/.test(json), json);
  assert.equal(ev.neodgovoreno, true);
  assert.equal(ev.razlog_neodgovoreno, 'model_nesiguran');
  assert.ok(ev.pitanje_neodgovoreno.length <= 300);
  assert.equal(ev.ulaz_tokena, 100);
  const k = buildContactEvent({ sessionKey: 's:abc', lang: 'hr', source: 'obrazac_widget' });
  assert.deepEqual(Object.keys(k).sort(), ['izvor', 'jezik', 'sesija', 'vrsta']);
});

test('analitika: pitanje bez odgovora kad pravila, model ili izvori ne daju potvrđen odgovor', () => {
  assert.equal(unansweredReason({ guard: 'cijena', reply: 'x', chunks: [{}], question: 'Koliko košta stranica?' }), 'pravila');
  assert.equal(unansweredReason({ error: true }), 'greska');
  assert.equal(unansweredReason({ reply: 'Ne znam.', chunks: [{}], question: 'Imate li ovo?' }), 'model_nesiguran');
  assert.equal(unansweredReason({ reply: 'Imamo.', chunks: [], question: 'Izrađujete li aplikacije za dostavu?', tema: 'aplikacija' }), 'nema_izvora');
  assert.equal(unansweredReason({ reply: 'Imamo.', chunks: [{}], question: 'Izrađujete li aplikacije?', tema: 'aplikacija' }), null);
});

test('faze: napredovanje kroz razgovor i odustajanje po zadnjoj dosegnutoj fazi', () => {
  const mk = (ses, faza, min, extra) => Object.assign({ vrsta: 'pitanje', sesija: ses, vrijeme: at(min), faza, industrija: 'nepoznato', problemi: [], tehnologije: [], ai_procjena_leada: 'nizak', trosak_usd: 0.001, ulaz_tokena: 10, izlaz_tokena: 5 }, extra || {});
  const m = computeMetrics([
    mk('a', 'discovery', 200), mk('a', 'solution', 190),         // odustao u solution (najdalja faza)
    mk('b', 'discovery', 100),                                    // odustao u discovery
    mk('c', 'value', 5),                                          // još aktivan: nije odustao
    mk('d', 'conversion', 300), { vrsta: 'kontakt_potvrden', sesija: 'd', vrijeme: at(290), izvor: 'sazetak_privola' }
  ], { now: NOW, days: 30 });
  assert.equal(m.razgovori_zapoceti, 4);
  assert.deepEqual(m.odustajanja_po_fazama, { discovery: 1, qualification: 0, solution: 1, value: 0, conversion: 0 });
});

test('metrike: stvarni kontakt i AI procjena leada su odvojena polja i ne utječu jedno na drugo', () => {
  const q = (ses, lead, min) => ({ vrsta: 'pitanje', sesija: ses, vrijeme: at(min), faza: 'value', industrija: 'trgovina', problemi: ['narudzbe_i_webshop'], tehnologije: [], ai_procjena_leada: lead, trosak_usd: 0.01, ulaz_tokena: 100, izlaz_tokena: 50 });
  const rows = [q('a', 'kvalificiran', 100), q('b', 'kvalificiran', 90), q('c', 'nizak', 80),
    { vrsta: 'kontakt_potvrden', sesija: 'c', vrijeme: at(70), izvor: 'obrazac_widget' }];
  const m = computeMetrics(rows, { now: NOW });
  assert.equal(m.ai_procjena.kvalificirani_leadovi, 2);
  assert.equal(m.kontakti.poslano_uz_privolu, 1);        // kontakt je potvrdio posjetitelj čija je AI procjena niska
  assert.deepEqual(m.kontakti.po_izvoru, { obrazac_widget: 1 });
  assert.ok(!('leadovi' in m) && !('ukupno_leadova' in m), 'nema spojene metrike');
  assert.equal(m.trosak.po_kvalificiranom_leadu_usd, 0.015);
  assert.equal(m.trosak.po_potvrdenom_kontaktu_usd, 0.03);
  assert.equal(m.trosak.po_razgovoru_usd, 0.01);
  const none = computeMetrics([q('a', 'nizak', 100)], { now: NOW });
  assert.equal(none.trosak.po_kvalificiranom_leadu_usd, null);
  assert.equal(none.kontakti.poslano_uz_privolu, 0);
});

test('metrike: tokeni, sažeci, problemi, industrije i neodgovorena pitanja', () => {
  const base = { vrsta: 'pitanje', sesija: 'a', faza: 'discovery', industrija: 'nepoznato', problemi: [], tehnologije: [], ai_procjena_leada: 'nizak', trosak_usd: 0, ulaz_tokena: 100, izlaz_tokena: 40 };
  const m = computeMetrics([
    Object.assign({}, base, { vrijeme: at(60), industrija: 'turizam_smjestaj', problemi: ['rezervacije_i_termini'], tehnologije: ['crm'] }),
    Object.assign({}, base, { vrijeme: at(50), neodgovoreno: true, razlog_neodgovoreno: 'pravila', pitanje_neodgovoreno: 'Koliko košta?' }),
    Object.assign({}, base, { vrijeme: at(40), vrsta: 'sazetak', faza: 'conversion' })
  ], { now: NOW });
  assert.equal(m.tokeni.ukupno, 420);
  assert.equal(m.sazeci_generirani, 1);
  assert.deepEqual(m.industrije, [{ kljuc: 'turizam_smjestaj', broj: 1 }]);
  assert.deepEqual(m.najcesci_problemi, [{ kljuc: 'rezervacije_i_termini', broj: 1 }]);
  assert.deepEqual(m.tehnologije_i_integracije, [{ kljuc: 'crm', broj: 1 }]);
  assert.equal(m.neodgovorena_pitanja.broj, 1);
});

test('servis: svaki upit šalje red analitike s tokenima i troškom, a kontakt se bilježi odvojeno', async () => {
  const rows = [];
  const provider = createMockProvider('Moguće rješenje je chatbot.\n[[TEMA:ai_chatbot]]');
  const service = createService({ provider, store: createMemoryStore(), salt: 's', log: async () => {}, analytics: async (r) => { rows.push(r); }, deliver: async () => {} });
  const out = await service.chat({ body: body([user('Imam hotel i želim chatbot za rezervacije')]), ip: '12.0.0.1' });
  assert.equal(out.status, 200);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].vrsta, 'pitanje');
  assert.ok(rows[0].ulaz_tokena > 0 && rows[0].izlaz_tokena > 0 && rows[0].trosak_usd > 0);
  assert.ok(rows[0].sesija.startsWith('s:') && !rows[0].sesija.includes('testsesija01'), 'sesija je hashirana');
  await service.contactSent({ body: { sesija: 'testsesija01', lang: 'hr' }, ip: '12.0.0.1' });
  assert.equal(rows[1].vrsta, 'kontakt_potvrden');
  assert.equal(rows[1].izvor, 'obrazac_widget');
  assert.equal(rows[1].sesija, rows[0].sesija, 'ista sesija kao upit');
  assert.ok(!('ai_procjena_leada' in rows[1]));
});

test('servis: greška analitike ne ruši odgovor savjetniku', async () => {
  const provider = createMockProvider('Odgovor.\n[[TEMA:ostalo]]');
  const service = createService({ provider, store: createMemoryStore(), salt: 's', log: async () => {}, analytics: async () => { throw new Error('baza'); } });
  const out = await service.chat({ body: body([user('Što radite?')]), ip: '12.0.0.2' });
  assert.equal(out.status, 200);
});
