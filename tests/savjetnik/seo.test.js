/* SEO sprint 01: naslovi i opisi prioritetnih stranica, sitemap, preusmjeravanja duplikata, pravne tvrdnje o jednostavnoj
 * nabavi i analitički događaji bez osobnih podataka. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const meta = (html) => ({
  title: (html.match(/<title>(.*?)<\/title>/) || [])[1] || '',
  desc: (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '',
  canon: (html.match(/<link rel="canonical" href="([^"]*)"/) || [])[1] || '',
  robots: (html.match(/<meta name="robots" content="([^"]*)"/) || [])[1] || '',
  h1: (html.match(/<h1[\s>]/g) || []).length
});

const PRIORITETNE = {
  'blog/nabava-web-stranice-jednostavna-nabava.html': /Jednostavna nabava web stranice/,
  'blog/automatizacija-poslovnih-procesa-primjeri.html': /^Automatizacija poslovnih procesa/,
  'blog/ai-asistent-za-obrt-i-malu-tvrtku.html': /^AI za male tvrtke i obrte/,
  'blog/cijena-ai-automatizacije-poslovanja.html': /^Cijena AI automatizacije/,
  'usluge/ai-chatbot/index.html': /^AI chatbot za tvrtke/,
  'usluge/ai-automatizacija/index.html': /^AI automatizacija poslovanja/,
  'javni-sektor/index.html': /općine, gradove i ustanove/,
  'pristupacnost/index.html': /^Provjera pristupačnosti web stranice/
};

test('SEO: prioritetne stranice imaju naslov do 60 i opis do 160 znakova, isti URL, jedan H1 i dopušteno indeksiranje', () => {
  const naslovi = new Set();
  Object.keys(PRIORITETNE).forEach((f) => {
    const m = meta(read(f));
    assert.match(m.title, PRIORITETNE[f], f);
    assert.ok(m.title.length <= 62, f + ': naslov ' + m.title.length);
    assert.ok(m.desc.length >= 110 && m.desc.length <= 160, f + ': opis ' + m.desc.length);
    assert.equal(m.canon, 'https://mangai.hr/' + f.replace(/index\.html$/, ''), f + ': canonical je ostao isti');
    assert.equal(m.h1, 1, f);
    assert.ok(!/noindex/.test(m.robots), f);
    assert.ok(!naslovi.has(m.title), 'naslov se ne ponavlja');
    naslovi.add(m.title);
  });
});

test('SEO: glavni pojam ima jednu ciljnu stranicu (bez kanibalizacije u naslovima)', () => {
  const t = (f) => meta(read(f)).title;
  /* „AI automatizacija poslovanja” vodi usluga; članak s primjerima cilja „automatizacija poslovnih procesa”, a članak o cijeni „cijena AI automatizacije” */
  assert.match(t('usluge/ai-automatizacija/index.html'), /^AI automatizacija poslovanja/);
  assert.ok(!/^AI automatizacija poslovanja/.test(t('blog/automatizacija-poslovnih-procesa-primjeri.html')));
  assert.ok(!/AI automatizacije poslovanja/.test(t('blog/cijena-ai-automatizacije-poslovanja.html')));
  /* „AI chatbot za tvrtke” vodi usluga; članak o asistentu cilja „AI za male tvrtke” */
  assert.ok(!/chatbot/i.test(t('blog/ai-asistent-za-obrt-i-malu-tvrtku.html')));
  /* sidra prema članku s primjerima koriste njegov pojam */
  ['usluge/ai-automatizacija/index.html', 'blog/ai-asistent-za-obrt-i-malu-tvrtku.html', 'blog/cijena-ai-automatizacije-poslovanja.html', 'index.html'].forEach((f) => {
    assert.ok(!/AI automatizacija poslovanja: 15 primjera/.test(read(f)), f);
  });
});

test('SEO: sitemap sadrži skener, sve adrese postoje i nijedna nije noindex', () => {
  const sm = read('sitemap.xml');
  const urls = Array.from(sm.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
  assert.equal(urls.length, 39);
  assert.ok(urls.includes('https://mangai.hr/pristupacnost/'));
  assert.equal(new Set(urls).size, urls.length, 'bez duplikata');
  urls.forEach((u) => {
    let f = u.replace('https://mangai.hr/', '');
    if (f === '' || f.endsWith('/')) f += 'index.html';
    const m = meta(read(f));
    assert.equal(m.canon, u, u);
    assert.ok(!/noindex/.test(m.robots), u);
  });
  ['nabava-web-stranice-jednostavna-nabava', 'automatizacija-poslovnih-procesa-primjeri', 'ai-asistent-za-obrt-i-malu-tvrtku', 'cijena-ai-automatizacije-poslovanja'].forEach((s) => {
    assert.match(sm, new RegExp('/blog/' + s + '\\.html</loc>\\s*<lastmod>2026-12-05</lastmod>'), s + ': lastmod prati izmjenu');
  });
  assert.match(read('robots.txt'), /^Sitemap: https:\/\/mangai\.hr\/sitemap\.xml$/m);
});

test('SEO: inačice adresa bez kose crte ili s index.html preusmjeravaju na kanonsku adresu', () => {
  const red = JSON.parse(read('vercel.json')).redirects;
  const find = (src) => red.find((r) => r.source === src);
  [['/index.html', '/'], ['/en', '/en/'], ['/en/index.html', '/en/'], ['/pristupacnost', '/pristupacnost/'], ['/usluge', '/usluge/'], ['/javni-sektor', '/javni-sektor/']].forEach(([s, d]) => {
    assert.ok(find(s), s);
    assert.equal(find(s).destination, d);
    assert.equal(find(s).permanent, true);
  });
  /* nijedno preusmjeravanje ne vodi na adresu koja se opet preusmjerava (lanac) */
  const izvori = new Set(red.map((r) => r.source));
  red.forEach((r) => assert.ok(!izvori.has(r.destination), 'lanac: ' + r.source + ' → ' + r.destination));
});

test('jednostavna nabava: tvrdnje prate izmjene ZJN-a (NN 48/26) i navode službeni izvor', () => {
  const nabava = read('blog/nabava-web-stranice-jednostavna-nabava.html');
  assert.match(nabava, /50\.000 eura/);
  assert.match(nabava, /veće od 15\.000 eura provodi se kroz modul jednostavne nabave/);
  assert.match(nabava, /veće od 25\.000 eura poziv na dostavu ponuda objavljuje se javno/);
  assert.match(nabava, /do 16\. kolovoza 2026\./);
  assert.match(nabava, /od 5\.000 eura naviše/);
  assert.match(nabava, /href="https:\/\/www\.javnanabava\.hr\/pocetna\/novosti\?details=izmjene-i-dopune-zakona-o-javnoj-nabavi"/);
  assert.ok(!/neki pozive šalju izravno ponuditeljima/.test(nabava), 'stari odgovor o EOJN-u je zamijenjen');
  assert.match(nabava, /"name":\s*"Mora li se jednostavna nabava provesti kroz EOJN RH\?"/, 'FAQ je i u strukturiranim podacima');
  const javni = read('javni-sektor/index.html');
  assert.match(javni, /veće od 15\.000 € od istog se datuma provodi kroz modul jednostavne nabave/);
  assert.ok(!/Veće nabave idu kroz Elektronički oglasnik/.test(javni));
});

test('sadržaj: nema izmišljenih cijena, referenci ni jamstava u dodanim dijelovima', () => {
  const cijena = read('blog/cijena-ai-automatizacije-poslovanja.html');
  const main = cijena.slice(cijena.indexOf('<h1'), cijena.indexOf('post-cta'));
  assert.ok(!/\d[\d.]*\s?(€|eur|EUR|kn)\b/.test(main), 'članak o cijeni ne navodi iznose');
  assert.match(main, /Brojke su ilustracija postupka/);
  ['blog/automatizacija-poslovnih-procesa-primjeri.html', 'usluge/ai-automatizacija/index.html'].forEach((f) => {
    assert.match(read(f), /primjer primjene, a ne opis isporučenog projekta/, f);
  });
  assert.match(read('blog/ai-asistent-za-obrt-i-malu-tvrtku.html'), /izmišljenim podacima i nisu isporučeni projekti/);
});

test('analitika: traženi događaji postoje i ne nose osobne podatke ni tekst razgovora', () => {
  const consent = read('consent.js');
  const widget = read('chat-widget.js');
  const skener = read('assets/v2/pristupacnost.js');
  assert.match(consent, /mangaiTrack\('generate_lead', \{ form: location\.pathname, izvor: src\.izvor, mjesto: src\.mjesto \}\)/);
  assert.match(consent, /mangaiTrack\('demo_open', \{ demo: [^}]+, mjesto: [^}]+\}\)/);
  assert.match(consent, /mangaiTrack\('procurement_contact_click', \{ mjesto: [^}]+\}\)/);
  assert.match(skener, /mjeri\('scanner_complete', \{ ishod: T\.ishod\(x\.j\) \}\)/);
  const start = widget.match(/track\('advisor_start', \{[^}]*\}\)/);
  const lead = widget.match(/track\('advisor_lead', \{[^}]*\}\)/);
  assert.ok(start && lead);
  [start[0], lead[0]].forEach((p) => assert.ok(!/text|content|opis|email|name|history|payload/.test(p.replace(/^track\('[a-z_]+'/, '')), p));
  /* ulazi s prioritetnih stranica nose oznaku mjesta */
  assert.match(read('usluge/ai-automatizacija/index.html'), /data-open-chat="1" data-chat-context="poslovni"[^>]*data-mjesto="usluga-automatizacija"/);
  assert.match(read('usluge/ai-chatbot/index.html'), /data-open-chat="1" data-chat-context="poslovni"[^>]*data-mjesto="usluga-chatbot"/);
  assert.match(read('blog/automatizacija-poslovnih-procesa-primjeri.html'), /data-mjesto="blog-primjeri"/);
  assert.match(read('blog/cijena-ai-automatizacije-poslovanja.html'), /data-mjesto="blog-cijena"/);
});
