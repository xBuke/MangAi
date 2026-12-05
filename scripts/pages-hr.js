/**
 * Sadržaj zasebnih stranica (HR): usluge, javni sektor, primjeri, o meni, kontakt.
 * Generira ih scripts/generate-blog.js u <path>/index.html, zajedno s blogom i sitemapom.
 *
 * Polja stranice:
 *   path        URL stranice (sa završnom kosom crtom)
 *   nav         koja stavka izbornika je aktivna
 *   crumbs      [[href, naziv], ...] – zadnja stavka je trenutna stranica (href null)
 *   metaTitle   <title> bez " | MangAI" (dodaje se sam)
 *   description meta opis (do ~160 znakova)
 *   h1, lead    naslov i uvodni odlomak
 *   heroActions false = bez gumba u zaglavlju stranice
 *   heroHtml    vlastiti HTML radnji u zaglavlju stranice (zamjenjuje zadane gumbe)
 *   ctaTitle, ctaText, ctaActions  vlastiti završni poziv (inače zajednički)
 *   body        HTML sekcija ispod zaglavlja
 *   faq         [{q, a}] – prikazuje se i ide u FAQPage shemu
 *   schema      dodatni JSON-LD objekti (BreadcrumbList i FAQPage dodaju se sami)
 *   cta         false = bez završnog poziva na kontakt
 *   scripts     dodatni <script> na kraju stranice
 *   lastmod     datum zadnje izmjene sadržaja (sitemap)
 */

const SITE = 'https://mangai.hr';
const PHONE_HREF = 'tel:+385923557476';
const LASTMOD = '2026-11-20';

const arrow = '<span aria-hidden="true">→</span>';

/** Popis "Povezano" na dnu stranice */
function related(title, links) {
  return `
        <section class="section page-related" aria-labelledby="related-title">
            <div class="wrap">
                <h2 id="related-title">${title}</h2>
                <ul class="link-list">
                    ${links.map(([href, label, note]) => `<li><a href="${href}">${label}</a>${note ? `<span>${note}</span>` : ''}</li>`).join('\n                    ')}
                </ul>
            </div>
        </section>`;
}

/** Četiri koraka suradnje (isti postupak kao na početnoj) */
function steps(items, title = 'Kako radimo', intro = '') {
  return `
        <section class="section" aria-labelledby="steps-title">
            <div class="wrap">
                <div class="section-head">
                    <h2 id="steps-title">${title}</h2>
                    ${intro ? `<p>${intro}</p>` : ''}
                </div>
                <ol class="steps">
                    ${items.map(([h, p]) => `<li><h3>${h}</h3><p>${p}</p></li>`).join('\n                    ')}
                </ol>
            </div>
        </section>`;
}

const STEPS_DEFAULT = [
  ['Razgovor', 'Pola sata telefonom ili uživo. Opišete što vam treba, mi pitamo ono što nedostaje. Bez obveze.'],
  ['Ponuda', 'Pisana ponuda s opsegom, rokom i fiksnim iznosom. Sve je dogovoreno prije početka.'],
  ['Izrada', 'Radimo u kratkim koracima i redovito vam pokazujemo napredak, pa izmjene stižu na vrijeme.'],
  ['Predaja i podrška', 'Dobivate sustav, upute i pristupne podatke. Održavanje po dogovoru, mjesečno ili po potrebi.'],
];

function service(name, description, url, extra = {}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name,
    description,
    url: SITE + url,
    provider: { '@id': `${SITE}/#obrt` },
    areaServed: { '@type': 'Country', name: 'Hrvatska' },
    inLanguage: 'hr',
    ...extra,
  };
}

/* ======================================================================
   /usluge/
   ====================================================================== */
const usluge = {
  path: '/usluge/',
  nav: '/usluge/',
  crumbs: [['/', 'Početna'], [null, 'Usluge']],
  metaTitle: 'Usluge: web stranice, aplikacije, AI i održavanje',
  description: 'Web stranice i webshopovi, AI asistenti, automatizacija poslovanja, aplikacije po mjeri i održavanje za tvrtke, ustanove i javne naručitelje. Svaki projekt po mjeri, uz pisanu ponudu.',
  h1: 'Usluge',
  lead: 'Od web stranice do aplikacije po mjeri. Svaki projekt vodimo izravno, od prvog razgovora do predaje, a opseg i rok dogovaramo pisano prije početka.',
  body: `
        <section class="section" aria-label="Popis usluga">
            <div class="wrap">
                <ul class="services-list">
                    <li>
                        <h2 class="h3"><a href="/usluge/izrada-web-stranica/">Izrada web stranica i webshopa</a></h2>
                        <p>Brza, pregledna stranica koja radi na mobitelu i dovodi upite, a ne samo stoji na internetu.</p>
                        <p class="examples"><strong>Primjeri:</strong> stranica tvrtke, apartmana ili ordinacije, WooCommerce webshop, landing za kampanju.</p>
                        <p class="more"><a href="/usluge/izrada-web-stranica/">Više o izradi web stranica ${arrow}</a></p>
                    </li>
                    <li>
                        <h2 class="h3"><a href="/usluge/ai-chatbot/">AI chatbot i asistent</a></h2>
                        <p>Odgovara na česta pitanja iz vaših podataka, prima upite i rezervacije 0–24 te vam šalje sažetak.</p>
                        <p class="examples"><strong>Primjeri:</strong> rezervacije termina, upiti za nekretnine, asistent na webu ili WhatsAppu.</p>
                        <p class="more"><a href="/usluge/ai-chatbot/">Više o AI chatbotu ${arrow}</a></p>
                    </li>
                    <li>
                        <h2 class="h3"><a href="/usluge/ai-automatizacija/">AI automatizacija poslovanja</a></h2>
                        <p>Ponavljajuće zadatke prepuštate sustavu: podsjetnike, izvještaje, unos podataka i follow-up.</p>
                        <p class="examples"><strong>Primjeri:</strong> upiti iz forme ravno u tablicu ili CRM, automatski podsjetnici klijentima.</p>
                        <p class="more"><a href="/usluge/ai-automatizacija/">Više o automatizaciji ${arrow}</a></p>
                    </li>
                    <li>
                        <h2 class="h3"><a href="/usluge/aplikacije-po-mjeri/">Aplikacije po mjeri</a></h2>
                        <p>Interni alati i web aplikacije za točno vaš način rada, bez plaćanja funkcija koje ne koristite.</p>
                        <p class="examples"><strong>Primjeri:</strong> evidencija narudžbi, nadzorna ploča, portal za klijente, loyalty kartice.</p>
                        <p class="more"><a href="/usluge/aplikacije-po-mjeri/">Više o aplikacijama ${arrow}</a></p>
                    </li>
                    <li>
                        <h2 class="h3"><a href="/usluge/odrzavanje/">Održavanje i hosting</a></h2>
                        <p>Ažuriranja, sigurnosne kopije, hosting i manje izmjene, da stranica i sustavi rade i iduće godine.</p>
                        <p class="examples"><strong>Primjeri:</strong> ugovor o održavanju, preuzimanje postojeće stranice.</p>
                        <p class="more"><a href="/usluge/odrzavanje/">Više o održavanju ${arrow}</a></p>
                    </li>
                    <li id="savjetovanje">
                        <h2 class="h3">Savjetovanje i edukacija</h2>
                        <p>Gdje vam AI stvarno štedi vrijeme, a gdje nije vrijedan novca. Konkretno, za vaš posao, bez prodaje alata koji vam ne trebaju.</p>
                        <p class="examples"><strong>Primjeri:</strong> pregled procesa, plan uvođenja AI alata, radionica za zaposlenike o sigurnom korištenju AI-ja.</p>
                    </li>
                </ul>
            </div>
        </section>

        <section class="section gov" aria-labelledby="gov-teaser-title">
            <div class="wrap page-split">
                <div>
                    <h2 id="gov-teaser-title">Radite u općini, gradu ili ustanovi?</h2>
                    <p class="page-lead-dark">Pristupačne web stranice prema WCAG 2.1 AA, e-usluge za građane, AI asistent iz službenih dokumenata i održavanje. Uz e-račun, dokumentaciju i predaju izvornog koda.</p>
                </div>
                <p><a href="/javni-sektor/" class="btn btn-primary">Usluge za javne naručitelje</a></p>
            </div>
        </section>
${steps(STEPS_DEFAULT, 'Kako radimo', 'Isti postupak za tvrtku i za ustanovu, samo s više ili manje papira.')}`,
  faq: [
    { q: 'Ne znam koja mi usluga treba. Što da napravim?', a: 'Opišite problem svojim riječima, npr. „propuštam pozive dok radim” ili „ručno prepisujem narudžbe”. Na uvodnom razgovoru predložimo najjednostavnije rješenje, a ponekad je to i gotov alat koji vam ne trebamo izrađivati mi.' },
    { q: 'Mogu li naručiti samo dio, npr. samo chatbot za postojeću stranicu?', a: 'Da. Chatbot, automatizacija ili održavanje mogu se dodati postojećoj stranici, bez obzira tko ju je izradio.' },
    { q: 'Radite li s programima koje već koristim?', a: 'U pravilu da. Povezujemo web forme, e-poštu, tablice, kalendar i CRM, Google Workspace i Microsoft 365 te druge sustave koji imaju API.' },
    { q: 'Kako se ugovara posao?', a: 'Svaki projekt dobiva pisanu ponudu s opsegom, rokom i fiksnim iznosom. Pravila suradnje, od ponude do predaje izvornog koda, napisana su u uvjetima poslovanja.' },
  ],
  schema: [{
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Usluge',
    url: `${SITE}/usluge/`,
    inLanguage: 'hr',
    about: { '@id': `${SITE}/#obrt` },
    hasPart: [
      { '@type': 'Service', name: 'Izrada web stranica i webshopa', url: `${SITE}/usluge/izrada-web-stranica/` },
      { '@type': 'Service', name: 'AI chatbot i asistent', url: `${SITE}/usluge/ai-chatbot/` },
      { '@type': 'Service', name: 'AI automatizacija poslovanja', url: `${SITE}/usluge/ai-automatizacija/` },
      { '@type': 'Service', name: 'Aplikacije po mjeri', url: `${SITE}/usluge/aplikacije-po-mjeri/` },
      { '@type': 'Service', name: 'Održavanje web stranica i hosting', url: `${SITE}/usluge/odrzavanje/` },
    ],
  }],
};

/* ======================================================================
   /usluge/izrada-web-stranica/
   ====================================================================== */
const web = {
  path: '/usluge/izrada-web-stranica/',
  nav: '/usluge/',
  crumbs: [['/', 'Početna'], ['/usluge/', 'Usluge'], [null, 'Izrada web stranica']],
  metaTitle: 'Izrada web stranica i webshopova po mjeri',
  description: 'Izrada web stranica i webshopova po mjeri za tvrtke, apartmane, ordinacije i ustanove. Brze na mobitelu, vidljive na Googleu i izrađene da dovode upite.',
  h1: 'Izrada web stranica po mjeri',
  lead: 'Brza, pregledna stranica koja radi na mobitelu i dovodi upite. Izrađuje se prema vašem poslu, sadržaju i vizualnom identitetu, a nakon objave ostaje održavana.',
  body: `
        <section class="section" aria-labelledby="ukljuceno-title">
            <div class="wrap page-split">
                <div class="prose">
                    <h2 id="ukljuceno-title">Što dobivate</h2>
                    <ul>
                        <li>stranicu prilagođenu mobitelu, jer s mobitela dolazi većina posjeta,</li>
                        <li>pregled usluga, radno vrijeme, kontakt i poveznicu na Google Karte,</li>
                        <li>obrazac za upit ili zahtjev za termin, koji vam stiže odmah,</li>
                        <li>galeriju fotografija vašeg prostora i rada,</li>
                        <li>osnovnu postavku za Google: naslove, opise, sitemap i prijavu u Google Search Console,</li>
                        <li>politiku privatnosti i usklađenost s GDPR-om,</li>
                        <li>vaše boje, logotip i tekstove, bez „izradio taj i taj” u podnožju.</li>
                    </ul>
                    <p>Nakon objave stranicu mogu i održavati: hosting, tehničko održavanje i izmjene sadržaja. Ne morate ništa uređivati sami: pošaljete poruku i promjena je na stranici.</p>
                </div>
                <aside class="price-box" aria-label="Ponuda">
                    <p class="price-label">Svaki projekt po mjeri</p>
                    <p class="price-sub">Nakon uvodnog razgovora dobivate pisanu ponudu s opsegom, rokom i fiksnim iznosom.</p>
                    <a href="/kontakt/" class="btn btn-primary">Zatraži ponudu</a>
                </aside>
            </div>
        </section>

        <section class="section" aria-labelledby="dobra-title">
            <div class="wrap page-split">
                <div class="prose">
                    <h2 id="dobra-title">Što stranica mora raditi da se isplati</h2>
                    <p><strong>Učitati se odmah.</strong> Ako se stranica na mobitelu otvara nekoliko sekundi, dio ljudi odustane prije nego išta vidi. Ciljamo ocjenu 90 ili više u Googleovom alatu Lighthouse za mobitel.</p>
                    <p><strong>Dovesti do poziva ili upita.</strong> Telefon, obrazac i „Zatražite termin” vidljivi su bez traženja. Stranica koja samo lijepo izgleda ne donosi posao.</p>
                    <p><strong>Biti pronađena.</strong> Naslovi, opisi i podaci o tvrtki postavljeni su tako da ih Google razumije, a ime, adresa i telefon isti su na stranici i na Google Business profilu.</p>
                    <p><strong>Biti čitljiva svima.</strong> Dovoljan kontrast, jasni naslovi i obrasci s oznakama. To pomaže i starijim posjetiteljima i tražilicama.</p>
                    <p>Više o tome kako se pojaviti i u odgovorima ChatGPT-a i Googleovog AI sažetka pročitajte u <a href="/blog/vidljivost-u-ai-odgovorima-chatgpt-google.html">vodiču o vidljivosti u AI odgovorima</a>.</p>
                </div>
                <div class="prose">
                    <h2>Za koga radimo stranice</h2>
                    <p>Za tvrtke, obrte i iznajmljivače kojima stranica mora dovoditi upite: salone, ordinacije, servise, apartmane, restorane i udruge.</p>
                    <p>Webshopovi, višejezične stranice i stranice javnih naručitelja predaju se s izvornim kodom i dokumentacijom. Za općine, gradove i ustanove pogledajte <a href="/javni-sektor/">usluge za javni sektor</a>.</p>
                </div>
            </div>
        </section>
${steps([
    ['Razgovor', 'Kratko telefonom ili uživo: što radite, tko su vam klijenti i što stranica treba postići.'],
    ['Ponuda i sadržaj', 'Pisana ponuda s opsegom i rokom. Pošaljete tekstove i fotografije, a mi pomognemo s onim što nedostaje.'],
    ['Prva verzija', 'Pokažem stranicu na probnoj adresi, prođemo je zajedno na mobitelu i ispravim što treba.'],
    ['Objava', 'Stranica ide na vašu domenu, prijavim je Googleu i povežem s Google Business profilom.'],
  ], 'Kako nastaje stranica')}
${related('Povezano', [
    ['/usluge/ai-chatbot/', 'AI chatbot i asistent', 'odgovori i upiti 0–24 na vašoj stranici'],
    ['/usluge/odrzavanje/', 'Održavanje i hosting', 'za stranice koje smo izradili i one koje nismo'],
    ['/primjeri/', 'Primjeri po djelatnostima', 'isprobajte kako izgleda asistent za salon ili apartmane'],
  ])}`,
  faq: [
    { q: 'Kako dolazim do ponude?', a: 'Nakon uvodnog razgovora dobivate pisanu ponudu s opsegom, rokom i fiksnim iznosom. Opseg ovisi o broju stranica, jezicima, sadržaju i povezivanju s drugim sustavima.' },
    { q: 'Što je s održavanjem nakon objave?', a: 'Stranicu mogu nastaviti održavati: hosting, tehničko održavanje i izmjene sadržaja. Ako želite drugog izvođača, dobivate sve pristupe i izvorni kod.' },
    { q: 'Koliko traje izrada?', a: 'Najviše ovisi o tome koliko brzo stignu tekstovi i fotografije. Rok je naveden u ponudi, a jednostavna stranica ne traži mjesece rada.' },
    { q: 'Mogu li sam mijenjati sadržaj stranice?', a: 'Izmjene sadržaja dio su održavanja, pa ih ne morate raditi sami. Ako želite sami uređivati sadržaj, dogovorimo stranicu s administracijom.' },
    { q: 'Hoće li se stranica vidjeti na Googleu?', a: 'Svaku stranicu postavljamo s naslovima, opisima i sitemapom, prijavimo je u Google Search Console i povežemo s Google Business profilom. Pozicija ovisi i o konkurenciji, ali tehnički dio je ispravan od prvog dana.' },
    { q: 'Koliko brzo dobivam ponudu?', a: 'Na upit odgovaramo unutar jednog do dva radna dana. Što je opis posla točniji, to je ponuda brža, a stiže pismeno s cijenom i rokom.' },
  ],
  schema: [service(
    'Izrada web stranica',
    'Izrada web stranica i webshopova po mjeri: brza stranica za mobitel s uslugama, kontaktom i obrascem za upit.',
    '/usluge/izrada-web-stranica/',
    { serviceType: 'Izrada web stranica' }
  )],
};

/* ======================================================================
   /usluge/ai-chatbot/
   ====================================================================== */
const chatbot = {
  path: '/usluge/ai-chatbot/',
  nav: '/usluge/',
  crumbs: [['/', 'Početna'], ['/usluge/', 'Usluge'], [null, 'AI chatbot']],
  metaTitle: 'AI chatbot za tvrtke: web stranica i WhatsApp',
  description: 'AI chatbot za tvrtke i obrte: asistent na web stranici i WhatsAppu odgovara iz vaših podataka, prima upite i rezervacije 0–24 i predaje ih vama.',
  h1: 'AI asistent za tvrtke: chatbot za web stranicu i WhatsApp',
  lastmod: '2026-12-05',
  lead: 'Asistent odgovara na česta pitanja iz vaših podataka, prima upite i rezervacije 0–24 i šalje vam sažetak. Kad ne zna odgovor, ne izmišlja, nego ponudi da vas klijent dobije na telefon.',
  body: `
        <section class="section" aria-labelledby="radi-title">
            <div class="wrap page-split">
                <div class="prose">
                    <h2 id="radi-title">Što asistent radi</h2>
                    <ul>
                        <li>odgovara iz vašeg cjenika, opisa usluga, radnog vremena, uvjeta i čestih pitanja,</li>
                        <li>postavi nekoliko pitanja da upit bude potpun: što, kada, za koga, okvirni budžet,</li>
                        <li>upiše upit ili zahtjev za termin i pošalje vam kratak sažetak,</li>
                        <li>odgovara na jeziku klijenta, pa i strancima na engleskom ili njemačkom,</li>
                        <li>prepušta razgovor vama kad nije siguran ili kad klijent to traži.</li>
                    </ul>
                    <h2>Što ne radi</h2>
                    <p>Ne izmišlja cijene i rokove kojih nema u podacima, ne obećava popuste koje niste odobrili i ne daje pravne ni medicinske savjete. To su pravila koja zapišemo zajedno i provjerimo na stvarnim pitanjima prije puštanja u rad.</p>
                </div>
                <div class="prose">
                    <h2>Gdje može raditi</h2>
                    <p><strong>Na vašoj web stranici</strong>, kao prozorčić u kutu. Dodaje se na novu stranicu ili na postojeću, uključujući WordPress.</p>
                    <p><strong>Na WhatsAppu</strong>, preko Metine WhatsApp Business Platforme. Za to trebaju verifikacija tvrtke i zaseban broj, a Meta naplaćuje poruke koje šaljete po predlošku, poput podsjetnika.</p>
                    <p><strong>Na Messengeru i Instagramu</strong> po dogovoru, jer Meta prije uključivanja traži pregled aplikacije.</p>
                    <p>Kako to izgleda iz perspektive klijenta i vlasnika, isprobajte u <a href="/primjeri/" data-mjesto="usluga-chatbot">primjerima po djelatnostima</a>. Asistent u kutu ove stranice radi na isti način: pitajte ga nešto o svom slučaju. <button type="button" class="skok" data-open-chat="1" data-chat-context="poslovni" data-mjesto="usluga-chatbot">Razgovarajte sa savjetnikom</button></p>
                </div>
            </div>
        </section>

        <section class="section" aria-labelledby="djelatnosti-title">
            <div class="wrap">
                <div class="section-head">
                    <h2 id="djelatnosti-title">Gdje se najbrže isplati</h2>
                    <p>Najveći učinak je tamo gdje upiti stižu navečer i vikendom, a vi ih ne stignete odmah odgovoriti.</p>
                </div>
                <ul class="demo-list">
                    <li><a href="/demo/salon/"><span class="demo-sector">Saloni i frizeri</span><span class="demo-what">Pitanja o uslugama i cijenama, zahtjevi za termin i podsjetnik dan prije.</span><span class="demo-open">Isprobaj demo</span></a></li>
                    <li><a href="/demo/apartmani/"><span class="demo-sector">Apartmani</span><span class="demo-what">Odgovori gostima na više jezika, slobodni datumi i upute za dolazak.</span><span class="demo-open">Isprobaj demo</span></a></li>
                    <li><a href="/demo/nekretnine/"><span class="demo-sector">Nekretnine</span><span class="demo-what">Pitanja o budžetu i rokovima, zakazivanje razgleda i sažetak za agenta.</span><span class="demo-open">Isprobaj demo</span></a></li>
                    <li><a href="/demo/ordinacija/"><span class="demo-sector">Ordinacije</span><span class="demo-what">Zahtjevi za termin, upute prije pregleda, a hitni slučajevi odmah na telefon ili 112.</span><span class="demo-open">Isprobaj demo</span></a></li>
                </ul>
            </div>
        </section>
${steps([
    ['Podaci', 'Skupimo cjenik, usluge, radno vrijeme, česta pitanja i uvjete. To je jedini izvor iz kojeg asistent odgovara.'],
    ['Pravila', 'Zapišemo što smije, a što ne: popusti, rokovi, osjetljive teme i kada razgovor ide vama.'],
    ['Testiranje', 'Prođemo stvarna pitanja vaših klijenata, uključujući ona nezgodna, i ispravim odgovore prije objave.'],
    ['Rad i praćenje', 'Asistent kreće s radom, a razgovore pregledavamo i dopunjujemo podatke kad se pojavi novo pitanje.'],
  ], 'Kako ga postavljamo')}

        <section class="section" aria-labelledby="ponuda-title">
            <div class="wrap page-split">
                <div class="prose">
                    <h2 id="ponuda-title">Što ulazi u ponudu</h2>
                    <p>Ponuda ima jednokratni dio, za postavljanje, podatke, pravila i testiranje, te mjesečni dio: korištenje AI modela, hosting, održavanje i, ako asistent radi na WhatsAppu, Metine naknade za poruke po predlošku.</p>
                    <p>Svaka je stavka u ponudi navedena zasebno, pa unaprijed znate što je izrada, a što redoviti trošak rada sustava.</p>
                    <p>Detaljniji pregled gotovih alata i rješenja po mjeri pročitajte u članku <a href="/blog/ai-chatbot-za-web-stranicu.html">AI chatbot za web stranicu i prodaju</a>, a što asistent preuzima u maloj tvrtki u članku <a href="/blog/ai-asistent-za-obrt-i-malu-tvrtku.html">AI za male tvrtke i obrte</a>.</p>
                </div>
                <div class="prose">
                    <h2>Zakon i privatnost</h2>
                    <p>Od 2. kolovoza 2026. Akt o umjetnoj inteligenciji traži da ljudi znaju da razgovaraju s AI sustavom, pa asistent to jasno kaže.</p>
                    <p>Kad asistent obrađuje osobne podatke, poput imena i broja telefona, sklapamo ugovor o obradi podataka, a podaci se čuvaju na poslužiteljima u EU.</p>
                </div>
            </div>
        </section>
${related('Povezano', [
    ['/usluge/ai-automatizacija/', 'AI automatizacija poslovanja', 'upiti iz chata ravno u tablicu, CRM ili kalendar'],
    ['/usluge/izrada-web-stranica/', 'Izrada web stranica', 'asistent kao dodatak novoj stranici'],
    ['/blog/ai-chatbot-za-web-stranicu.html', 'AI chatbot za web stranicu: što radi i koliko košta', 'vodič s pitanjima prije narudžbe'],
  ])}`,
  faq: [
    { q: 'Što je AI chatbot za tvrtke?', a: 'Asistent koji na web stranici ili WhatsAppu odgovara na pitanja klijenata iz podataka tvrtke (cjenik, usluge, radno vrijeme, uvjeti), prima upite i zahtjeve za termin i šalje ih vlasniku. Kad ne zna odgovor, razgovor prepušta čovjeku.' },
    { q: 'Od čega se sastoji cijena AI chatbota?', a: 'Od jednokratnog dijela (postavljanje, podaci, pravila i testiranje) i mjesečnog dijela (korištenje AI modela, hosting, održavanje i, na WhatsAppu, Metine naknade). Iznos ovisi o opsegu, pa stiže u pisanoj ponudi sa zasebno navedenim stavkama.' },
    { q: 'Može li AI chatbot raditi na sajtu koji već imam?', a: 'Da. Dodaje se na većinu postojećih web stranica (sajtova), uključujući WordPress, bez izrade nove stranice.' },
    { q: 'Na kojim jezicima odgovara?', a: 'Na jeziku na kojem mu klijent piše: hrvatskom, engleskom, njemačkom, talijanskom i drugima. Zato je posebno koristan za apartmane i turizam.' },
    { q: 'Gdje vidim upite i razgovore?', a: 'Sažetak svakog upita stiže vam e-poštom ili u tablicu, CRM ili kalendar, ovisno o dogovoru. Razgovore možete pregledati i naknadno.' },
    { q: 'Zamjenjuje li asistent zaposlenika?', a: 'Ne. Preuzima ponavljajuća pitanja i upite izvan radnog vremena, a odluke i dogovori ostaju vama.' },
    { q: 'Koliko brzo dobivam ponudu?', a: 'Na upit odgovaramo unutar jednog do dva radna dana. Što je opis posla točniji, to je ponuda brža, a stiže pismeno s cijenom i rokom.' },
  ],
  schema: [service(
    'AI chatbot i asistent',
    'AI asistent za web stranicu i WhatsApp koji odgovara iz podataka tvrtke, prima upite i rezervacije 0–24 i šalje sažetak vlasniku.',
    '/usluge/ai-chatbot/',
    { serviceType: 'AI chatbot' }
  )],
};

/* ======================================================================
   /usluge/ai-automatizacija/
   ====================================================================== */
const automatizacija = {
  path: '/usluge/ai-automatizacija/',
  nav: '/usluge/',
  crumbs: [['/', 'Početna'], ['/usluge/', 'Usluge'], [null, 'AI automatizacija']],
  metaTitle: 'AI automatizacija poslovanja za tvrtke i obrte',
  description: 'AI automatizacija poslovanja: upiti u CRM, podsjetnici, ponude, obrada računa i izvještaji bez ručnog prepisivanja. Krećemo od jednog procesa, uz pisanu ponudu.',
  h1: 'AI automatizacija poslovanja',
  lastmod: '2026-12-05',
  lead: 'AI automatizacija poslovanja znači da ponavljajuće zadatke preuzima sustav: prepisivanje upita, podsjetnike, ponude, izvještaje i follow-up. MangAI je hrvatski obrt koji takve automatizacije i AI rješenja po mjeri radi za tvrtke i obrte u Hrvatskoj. Krećemo od jednog procesa koji vam svaki tjedan oduzima najviše vremena.',
  body: `
        <section class="section" aria-labelledby="sto-title">
            <div class="wrap">
                <div class="section-head">
                    <h2 id="sto-title">Što se najčešće automatizira</h2>
                    <p>Poslovi koji se ponavljaju, imaju jasna pravila i danas traže prepisivanje iz jednog programa u drugi.</p>
                </div>
                <ul class="services-list">
                    <li>
                        <h3>Upiti ravno u tablicu ili CRM</h3>
                        <p>Upit s web forme, iz e-pošte ili s chata sam se upiše, razvrsta i dodijeli, a vi dobijete obavijest.</p>
                    </li>
                    <li>
                        <h3>Podsjetnici klijentima</h3>
                        <p>Podsjetnik za termin dan prije, za neplaćeni račun ili za redoviti servis, bez ručnog slanja.</p>
                    </li>
                    <li>
                        <h3>Ponude i follow-up</h3>
                        <p>Ponuda iz predloška u nekoliko klikova, a ako klijent ne odgovori, sustav vas podsjeti da se javite.</p>
                    </li>
                    <li>
                        <h3>Podaci iz dokumenata i obrada računa</h3>
                        <p>AI izvlači podatke iz narudžbi, računa ili e-pošte i upisuje ih u tablicu, a vi samo provjerite.</p>
                    </li>
                    <li>
                        <h3>Tjedni izvještaj</h3>
                        <p>Brojke iz tablica, webshopa i kalendara slože se u kratak sažetak koji stiže svaki ponedjeljak.</p>
                    </li>
                    <li>
                        <h3>Prijedlozi odgovora</h3>
                        <p>Na česta pitanja u e-pošti AI pripremi odgovor, a vi ga pročitate, ispravite i pošaljete.</p>
                    </li>
                </ul>
            </div>
        </section>

        <section class="section" aria-labelledby="prvi-title">
            <div class="wrap page-split">
                <div class="prose">
                    <h2 id="prvi-title">Kako odabrati prvi proces</h2>
                    <p>Zapišite tjedan dana sve što radite ručno, a ponavlja se. Za svaki posao procijenite koliko se često ponavlja, koliko vremena uzima i ima li jasna pravila. Prvi kandidat je posao koji je čest, dosadan i svaki put isti.</p>
                    <p>Prije početka zajedno izračunamo isplati li se: sati tjedno puta vrijednost vašeg sata, u odnosu na ulaganje u izradu. Ako se ne isplati, reći ćemo vam.</p>
                    <p>Petnaest konkretnih primjera pročitajte u članku <a href="/blog/automatizacija-poslovnih-procesa-primjeri.html">Automatizacija poslovnih procesa: 15 primjera</a>, širi pregled u vodiču <a href="/blog/ai-automatizacija-poslovanja-hrvatska.html">Kako uvesti AI automatizaciju</a>, a od čega se sastoji trošak u članku <a href="/blog/cijena-ai-automatizacije-poslovanja.html">Cijena AI automatizacije</a>.</p>
                    <h3>Primjer: upit za servis</h3>
                    <p>Klijent pošalje upit kroz obrazac. Sustav ga zapiše s vrstom kvara i kontaktom, voditelj ga dodijeli serviseru, a serviser dobije obavijest s podacima iz upita. To je primjer primjene, a ne opis isporučenog projekta.</p>
                    <p><button type="button" class="skok" data-open-chat="1" data-chat-context="poslovni" data-chat-placeholder="Opišite proces koji želite pojednostaviti" data-mjesto="usluga-automatizacija">Opišite proces savjetniku</button> <a class="skok" href="/primjeri/" data-mjesto="usluga-automatizacija">Isprobajte primjere</a></p>
                </div>
                <div class="prose">
                    <h2>Alati i vaši sustavi</h2>
                    <p>Najčešće ne morate mijenjati programe koje koristite. Povezujemo e-poštu, tablice, kalendar i CRM, Google Workspace, Microsoft 365, WhatsApp i druge sustave koji imaju API, uz alate poput n8n-a ili vlastiti kod.</p>
                    <p>AI modeli (Claude, ChatGPT, Gemini) koriste se tamo gdje treba pročitati, sažeti ili razvrstati tekst. Gdje su dovoljna obična pravila, AI ne treba i ne plaćate ga.</p>
                    <p>Osjetljive korake, poput slanja ponude klijentu ili plaćanja, sustav priprema, a vi odobravate.</p>
                </div>
            </div>
        </section>
${steps([
    ['Pregled procesa', 'Prođemo kako posao danas izgleda, korak po korak, i gdje se gubi vrijeme.'],
    ['Prijedlog i ponuda', 'Opis rješenja, procjena uštede, opseg i rok.'],
    ['Izrada i test', 'Automatizacija se gradi i testira na vašim stvarnim podacima prije nego što preuzme posao.'],
    ['Predaja', 'Upute, dokumentacija i obavijest kad nešto ne prođe. Održavanje po dogovoru.'],
  ], 'Kako izgleda suradnja')}
${related('Povezano', [
    ['/usluge/ai-chatbot/', 'AI chatbot i asistent', 'upiti s weba i WhatsAppa koji se sami upisuju'],
    ['/usluge/aplikacije-po-mjeri/', 'Aplikacije po mjeri', 'kad tablica više nije dovoljna'],
    ['/blog/ai-implementacija-plan-roi-hrvatska.html', 'AI implementacija i ROI za male tvrtke', 'procjena spremnosti, plan i izračun povrata'],
  ])}`,
  faq: [
    { q: 'Što je AI automatizacija poslovanja?', a: 'Prepuštanje ponavljajućih poslova softveru, uz AI model ondje gdje treba razumjeti slobodno pisan tekst ili dokumente. Tipični primjeri su upis upita u tablicu ili CRM, podsjetnici, nacrti ponuda, obrada računa i redoviti izvještaji. Osjetljive korake i dalje odobrava čovjek.' },
    { q: 'Koja tvrtka radi AI automatizaciju poslovnih procesa u Hrvatskoj?', a: 'MangAI, hrvatski obrt iz Ploča, radi AI automatizaciju poslovnih procesa za tvrtke, obrte i ustanove u Hrvatskoj, na daljinu. Projekt vodi izravno, od prvog razgovora do predaje, bez posrednika.' },
    { q: 'Tko radi AI rješenja po mjeri i integracije za tvrtke?', a: 'MangAI izrađuje AI rješenja po mjeri: chatbotove, obradu dokumenata i povezivanje postojećih sustava (e-pošta, tablice, CRM, webshop). Za ponudu je dovoljno poslati kratak opis što trebate.' },
    { q: 'Što je procjena spremnosti za AI?', a: 'Kratak pregled koji su procesi u poslovanju dobri kandidati za AI, koje podatke i sustave imate te isplati li se ulaganje. Detalje i plan su u članku „AI implementacija i ROI za male tvrtke” na ovom blogu.' },
    { q: 'Moram li mijenjati programe koje koristim?', a: 'Najčešće ne. Automatizacija povezuje ono što već imate: e-poštu, tablice, kalendar, CRM ili webshop, preko njihovih API-ja.' },
    { q: 'Što ako automatizacija zakaže?', a: 'Svaka automatizacija javlja grešku kad neki korak ne prođe, pa ništa ne nestane tiho. Dobivate i dokumentaciju, tako da sustav može održavati i netko drugi.' },
    { q: 'Je li sigurno slati podatke AI modelu?', a: 'Koristimo poslovne API-je pružatelja AI modela, šaljemo samo podatke potrebne za zadatak i ne koristimo alate koji vaše podatke koriste za treniranje modela. Kad se obrađuju osobni podaci, sklapamo ugovor o obradi podataka.' },
    { q: 'Koliko se može uštedjeti?', a: 'Ovisi o procesu. Zato prije početka računamo koliko sati tjedno posao uzima i koliko je ulaganje u izradu, pa odlučujete na temelju brojki.' },
    { q: 'Koliko brzo dobivam ponudu?', a: 'Na upit odgovaramo unutar jednog do dva radna dana. Što je opis posla točniji, to je ponuda brža, a stiže pismeno s cijenom i rokom.' },
  ],
  schema: [service(
    'AI automatizacija poslovanja',
    'Automatizacija poslovnih procesa za tvrtke i ustanove: upiti u tablicu ili CRM, podsjetnici, izvještaji, obrada dokumenata i follow-up.',
    '/usluge/ai-automatizacija/',
    { serviceType: 'Automatizacija poslovnih procesa' }
  )],
};

/* ======================================================================
   /usluge/aplikacije-po-mjeri/
   ====================================================================== */
const aplikacije = {
  path: '/usluge/aplikacije-po-mjeri/',
  nav: '/usluge/',
  crumbs: [['/', 'Početna'], ['/usluge/', 'Usluge'], [null, 'Aplikacije po mjeri']],
  metaTitle: 'Izrada aplikacija po mjeri: interni alati i portali',
  description: 'Web aplikacije i interni alati po mjeri za tvrtke i ustanove: evidencije, nadzorne ploče, portali za klijente i loyalty kartice. Izvorni kod ostaje vama.',
  h1: 'Aplikacije po mjeri',
  lead: 'Kad gotov program traži da mijenjate način rada, a tablica više ne stiže, izrađujemo web aplikaciju koja radi točno ono što vam treba, bez plaćanja funkcija koje ne koristite.',
  body: `
        <section class="section" aria-labelledby="primjeri-app-title">
            <div class="wrap">
                <div class="section-head">
                    <h2 id="primjeri-app-title">Što najčešće radimo</h2>
                </div>
                <ul class="services-list">
                    <li>
                        <h3>Evidencija narudžbi i zaliha</h3>
                        <p>Umjesto tablice koju uređuju tri osobe: jedan popis, statusi, tko je što promijenio i izvoz u Excel kad zatreba.</p>
                    </li>
                    <li>
                        <h3>Nadzorna ploča</h3>
                        <p>Brojke iz webshopa, knjigovodstva, kalendara i tablica na jednom mjestu, osvježene same od sebe.</p>
                    </li>
                    <li>
                        <h3>Portal za klijente</h3>
                        <p>Klijent se prijavi i vidi status svog posla, dokumente i račune, umjesto da zove i pita.</p>
                    </li>
                    <li>
                        <h3>Rezervacije i termini</h3>
                        <p>Kalendar sa slobodnim terminima po uslugama i zaposlenicima, podsjetnici i pregled za vlasnika.</p>
                    </li>
                    <li>
                        <h3>Loyalty kartice</h3>
                        <p>Digitalna kartica s QR kodom, leveli po broju posjeta, ručno dodijeljeni level za stalne mušterije i profil mušterije.</p>
                    </li>
                    <li>
                        <h3>Interni alati za ured</h3>
                        <p>Obrasci, odobrenja i evidencije koje danas idu e-poštom i papirom, složeni u jedan jednostavan alat.</p>
                    </li>
                </ul>
            </div>
        </section>

        <section class="section" aria-labelledby="smisla-title">
            <div class="wrap page-split">
                <div class="prose">
                    <h2 id="smisla-title">Kad aplikacija po mjeri ima smisla</h2>
                    <p>Ima smisla kad posao radite na svoj način i to vam je prednost, kad isti podaci žive u tri tablice ili kad gotov program plaćate za deset korisnika, a koristite dvije funkcije.</p>
                    <p>Nema smisla ako postoji gotov alat koji radi ono što trebate. Tada ćemo vam ga preporučiti, a ne prodavati izradu.</p>
                    <p>Krećemo od najmanje verzije koja rješava glavni problem. Kad je u upotrebi, dograđuje se ono što se pokaže potrebnim.</p>
                </div>
                <div class="prose">
                    <h2>Tehnologija i vlasništvo</h2>
                    <p>Aplikacije radimo u TypeScriptu, Reactu i Next.js-u, s bazom PostgreSQL (Supabase), a za obradu podataka koristimo Python. Rade u pregledniku na mobitelu i računalu, bez instalacije.</p>
                    <p>Izvorni kod svega što je izrađeno za vas, dokumentacija i pristupi ostaju vama, pa aplikaciju kasnije može održavati i netko drugi. Hosting je u EU kad aplikacija obrađuje osobne podatke.</p>
                </div>
            </div>
        </section>
${steps(STEPS_DEFAULT)}
${related('Povezano', [
    ['/usluge/ai-automatizacija/', 'AI automatizacija poslovanja', 'kad je dovoljno povezati postojeće programe'],
    ['/usluge/odrzavanje/', 'Održavanje i hosting', 'ažuriranja i podrška nakon predaje'],
    ['/o-nama/', 'O nama', 'tko radi posao i kako'],
  ])}`,
  faq: [
    { q: 'Kako se određuje opseg aplikacije?', a: 'Krećemo od najmanje verzije koja rješava glavni problem. Opseg, rok i iznos fiksni su i navedeni u pisanoj ponudi.' },
    { q: 'Radi li aplikacija na mobitelu?', a: 'Da. Web aplikacija radi u pregledniku na mobitelu, tabletu i računalu, a na mobitelu se može dodati na početni zaslon kao ikona.' },
    { q: 'Tko je vlasnik koda?', a: 'Vi. Dobivate izvorni kod svega što je izrađeno za vas, dokumentaciju i pristupe, s pravom da ga mijenjate i date drugom izvođaču.' },
    { q: 'Može li se aplikacija povezati s programima koje već koristim?', a: 'Da, ako ti programi imaju API ili izvoz podataka. To provjerimo na početku, prije ponude.' },
  ],
  schema: [service(
    'Aplikacije po mjeri',
    'Izrada web aplikacija i internih alata po mjeri: evidencije, nadzorne ploče, portali za klijente, rezervacije i loyalty kartice.',
    '/usluge/aplikacije-po-mjeri/',
    { serviceType: 'Razvoj programske podrške po mjeri' }
  )],
};

/* ======================================================================
   /usluge/odrzavanje/
   ====================================================================== */
const odrzavanje = {
  path: '/usluge/odrzavanje/',
  nav: '/usluge/',
  crumbs: [['/', 'Početna'], ['/usluge/', 'Usluge'], [null, 'Održavanje i hosting']],
  metaTitle: 'Održavanje web stranica i hosting',
  description: 'Mjesečno održavanje web stranica i aplikacija: ažuriranja, sigurnosne nadogradnje, kopije, nadzor dostupnosti i manje izmjene. Preuzimam i postojeće stranice.',
  h1: 'Održavanje web stranica i hosting',
  lead: 'Ažuriranja, sigurnosne nadogradnje, kopije i manje izmjene, da stranica i sustavi rade i iduće godine. Preuzimamo i stranice koje je izradio netko drugi.',
  body: `
        <section class="section" aria-labelledby="ukljucuje-title">
            <div class="wrap page-split">
                <div class="prose">
                    <h2 id="ukljucuje-title">Što uključuje održavanje</h2>
                    <ul>
                        <li>redovita ažuriranja sustava i dodataka, npr. WordPressa i WooCommercea,</li>
                        <li>sigurnosne nadogradnje čim izađu,</li>
                        <li>redovite sigurnosne kopije, iz kojih se stranica može vratiti,</li>
                        <li>nadzor dostupnosti: ako stranica prestane raditi, saznam prije vas,</li>
                        <li>manje izmjene sadržaja: tekstovi, radno vrijeme i fotografije,</li>
                        <li>hosting i pomoć oko domene, e-pošte i Google Business profila.</li>
                    </ul>
                    <p>Nove funkcije i veće izmjene nisu dio održavanja. Za njih dobivate zasebnu ponudu, pa nema iznenađenja na računu.</p>
                </div>
                <aside class="price-box" aria-label="Ugovor o održavanju">
                    <p class="price-label">Ugovor o održavanju</p>
                    <p class="price-sub">Opseg i uvjeti ovise o sustavu. Dobivate ih pisano, nakon pregleda stranice ili aplikacije.</p>
                    <p class="price-note">Otkazni rok je 30 dana. Po prestanku predajemo sve pristupe i zadnju sigurnosnu kopiju.</p>
                    <a href="/kontakt/" class="btn btn-primary">Zatraži pregled stranice</a>
                </aside>
            </div>
        </section>
${steps([
    ['Pregled', 'Provjerim verzije, sigurnost, kopije, brzinu i tko ima pristupe. Pregled dobivate pisano.'],
    ['Popis popravaka', 'Što je hitno, a što može čekati, s ponudom za svaku stavku. Odlučujete vi.'],
    ['Preuzimanje', 'Pristupi se prebacuju na vaše ime gdje je moguće, a prije ijedne promjene radi se puna kopija.'],
    ['Redovito održavanje', 'Ažuriranja, kopije i nadzor svaki mjesec, a za izmjene pošaljete poruku.'],
  ], 'Preuzimanje postojeće stranice', 'Ako se prethodni izvođač više ne javlja ili stranica nije ažurirana godinama, krećemo od pregleda.')}
${related('Povezano', [
    ['/usluge/izrada-web-stranica/', 'Izrada web stranica', 'kad je bolje napraviti novu nego krpati staru'],
    ['/javni-sektor/', 'Za javne naručitelje', 'godišnji ugovor o održavanju i preuzimanje od prethodnog izvođača'],
    ['/uvjeti-poslovanja.html', 'Uvjeti poslovanja', 'jamstvo, otkaz i predaja pristupa'],
  ])}`,
  faq: [
    { q: 'Možete li preuzeti stranicu koju je radio netko drugi?', a: 'Da. Krećemo od pregleda stanja i pristupa, a nakon toga dobivate popis potrebnih popravaka i ponudu za redovito održavanje.' },
    { q: 'Što ako stranica bude hakirana ili prestane raditi?', a: 'Stranica se vraća iz zadnje ispravne kopije, a zatim se uklanja uzrok: zastarjeli dodatak, slaba lozinka ili ranjivost. Redovita ažuriranja i kopije postoje upravo zato da se to ne dogodi ili da se brzo popravi.' },
    { q: 'Mogu li otkazati održavanje?', a: 'Da, uz otkazni rok od 30 dana. Po prestanku predajemo sve pristupe i zadnju sigurnosnu kopiju.' },
    { q: 'Uključuje li održavanje nove funkcije?', a: 'Ne. Manje izmjene sadržaja su uključene, a nove funkcije i veće promjene dobivaju zasebnu ponudu.' },
  ],
  schema: [service(
    'Održavanje web stranica i hosting',
    'Mjesečno održavanje web stranica i aplikacija: ažuriranja, sigurnosne nadogradnje, kopije, nadzor dostupnosti, hosting i manje izmjene.',
    '/usluge/odrzavanje/',
    { serviceType: 'Održavanje web stranica' }
  )],
};

/* ======================================================================
   /javni-sektor/
   ====================================================================== */
const javni = {
  path: '/javni-sektor/',
  nav: '/javni-sektor/',
  crumbs: [['/', 'Početna'], [null, 'Javni sektor']],
  metaTitle: 'Web stranice i e-usluge za općine, gradove i ustanove',
  description: 'Pristupačne web stranice (WCAG 2.1 AA), e-usluge, AI asistent i održavanje za općine, gradove i ustanove. Jednostavna nabava i EOJN, predaja izvornog koda.',
  h1: 'Za javne naručitelje',
  lead: 'Web stranice, e-usluge i održavanje za općine, gradove, škole, ustanove i turističke zajednice, uz urednu dokumentaciju i predaju izvornog koda.',
  lastmod: '2026-12-05',
  heroHtml: `
                <div class="hero-actions">
                    <a href="mailto:marko@mangai.hr?subject=Poziv%20za%20dostavu%20ponude" class="btn btn-primary" data-mjesto="javni-sektor-poziv">Pošaljite poziv za dostavu ponude</a>
                    <a href="/kontakt/" class="btn btn-ghost">Pošaljite upit</a>
                </div>
                <p class="gov-channel">Poziv i dokumentaciju pošaljite na <a href="mailto:marko@mangai.hr">marko@mangai.hr</a>. Na postupke objavljene u EOJN RH javljamo se izravno. Telefon: <a href="tel:+385923557476">092 355 7476</a>.</p>
                <ul class="gov-jump" aria-label="Na ovoj stranici">
                    <li><a href="#obveze">E-račun, dokumentacija i predaja koda</a></li>
                    <li><a href="#cpv">CPV oznake</a></li>
                    <li><a href="#nabava">Kako izgleda nabava</a></li>
                    <li><button type="button" class="linkish" data-open-chat="1" data-chat-context="javni">Pitajte savjetnika</button></li>
                </ul>`,
  ctaTitle: 'Imate pripremljen poziv ili opis posla?',
  ctaText: 'Pošaljite poziv za dostavu ponude ili ukratko opišite što trebate. Na poziv odgovaramo u traženom roku, s jasnim opsegom, cijenom, rokom i dokumentima koje naručitelj traži.',
  ctaActions: `
                        <a href="mailto:marko@mangai.hr?subject=Poziv%20za%20dostavu%20ponude" class="btn btn-primary" data-mjesto="javni-sektor-poziv">Pošaljite poziv za dostavu ponude</a>
                        <a href="/kontakt/" class="btn btn-ghost">Pošaljite upit</a>
                        <a href="tel:+385923557476" class="btn btn-ghost">Nazovite 092 355 7476</a>`,
  body: `
        <section class="section" aria-labelledby="gov-usluge-title">
            <div class="wrap">
                <div class="section-head">
                    <h2 id="gov-usluge-title">Što radimo za javni sektor</h2>
                    <p>Usluge koje se najčešće nabavljaju jednostavnom nabavom ili preko EOJN-a, s jasnim opsegom i rokom.</p>
                </div>
                <ul class="services-list">
                    <li>
                        <h3>Web stranice dostupne svima</h3>
                        <p>Izrada i redizajn službenih stranica u skladu sa Zakonom o pristupačnosti mrežnih stranica (WCAG 2.1 AA), sa svim obveznim informacijama na jednom mjestu.</p>
                        <p class="examples"><strong>Uključuje:</strong> izjavu o pristupačnosti, CMS za djelatnike, obuku za uređivanje.</p>
                    </li>
                    <li>
                        <h3>Održavanje i hosting</h3>
                        <p>Redovita ažuriranja, sigurnosne nadogradnje, kopije i nadzor dostupnosti postojećih stranica i aplikacija.</p>
                        <p class="examples"><strong>Uključuje:</strong> godišnji ugovor o održavanju, preuzimanje od prethodnog izvođača.</p>
                    </li>
                    <li>
                        <h3>E-usluge za građane</h3>
                        <p>Digitalni obrasci, prijave i zahtjevi koji stižu ravno u ured, umjesto papira i skeniranja.</p>
                        <p class="examples"><strong>Uključuje:</strong> prijave na natječaje i programe, komunalne prijave, rezervacije prostora.</p>
                    </li>
                    <li>
                        <h3>AI asistent za građane i turiste</h3>
                        <p>Odgovara na česta pitanja na temelju vaših službenih dokumenata, na hrvatskom i stranim jezicima. <a href="/demo/opcina/">Pogledajte demo za općinu</a> (izmišljeni podaci, nije isporučeni projekt).</p>
                        <p class="examples"><strong>Uključuje:</strong> asistent turističke zajednice, upute za građane, radno vrijeme i kontakti.</p>
                    </li>
                    <li>
                        <h3>Interni alati i automatizacija</h3>
                        <p>Manje aplikacije i automatizacije koje skraćuju administraciju u uredu.</p>
                        <p class="examples"><strong>Uključuje:</strong> evidencije, izvještaji, povezivanje postojećih sustava.</p>
                    </li>
                    <li>
                        <h3>Edukacija djelatnika</h3>
                        <p>Praktične radionice o sigurnom korištenju AI alata u svakodnevnom radu ustanove.</p>
                        <p class="examples"><strong>Uključuje:</strong> radionicu na lokaciji ili online, pisane upute za djelatnike.</p>
                    </li>
                </ul>
            </div>
        </section>

        <section class="section gov" id="obveze" aria-labelledby="obveze-title">
            <div class="wrap">
                <div class="section-head">
                    <h2 id="obveze-title">Što možete očekivati</h2>
                    <p>Posao predajemo tako da ga sutra može preuzeti revizija ili drugi izvođač.</p>
                </div>
                <div class="gov-grid">
                    <ul class="commitments">
                        <li><strong>Dokumentacija</strong><span>Uz sustav predajemo dokumentaciju, pristupne podatke i obuku djelatnika za uređivanje.</span></li>
                        <li><strong>Izvorni kod i prava ostaju vama</strong><span>Predajemo kod, dokumentaciju i pristupe, pa sustav može održavati i netko drugi.</span></li>
                        <li><strong>Pristupačnost</strong><span>Web stranice radimo prema WCAG 2.1 AA i Zakonu o pristupačnosti mrežnih stranica, uz izjavu o pristupačnosti. <a class="inline" href="/pristupacnost/" data-mjesto="javni-sektor">Provjerite pristupačnost svoje stranice</a></span></li>
                        <li><strong>E-račun i zaštita podataka</strong><span>E-račun, ugovor o obradi osobnih podataka i uvjeti hostinga rješavaju se uz dogovor i ovise o konkretnom ugovoru.</span></li>
                        <li><strong>Na terenu kad treba</strong><span>Sjedište je u Pločama, a na sastanke i primopredaju dolazimo po dogovoru bilo gdje u Hrvatskoj.</span></li>
                    </ul>
                    <div class="cpv" id="cpv">
                        <h3>Područja nabave (CPV)</h3>
                        <p>Usluge koje nudimo, prema zajedničkom rječniku javne nabave.</p>
                        <dl>
                            <div><dt>72000000</dt><dd>Usluge informacijske tehnologije</dd></div>
                            <div><dt>72230000</dt><dd>Razvoj programske podrške po mjeri</dd></div>
                            <div><dt>72413000</dt><dd>Izrada web stranica</dd></div>
                            <div><dt>72267000</dt><dd>Održavanje programske podrške</dd></div>
                            <div><dt>72220000</dt><dd>Savjetovanje o sustavima i tehnologiji</dd></div>
                            <div><dt>80500000</dt><dd>Usluge osposobljavanja</dd></div>
                        </dl>
                        <div class="gov-cta">
                            <p>Pošaljite poziv za dostavu ponude na <a class="inline" href="mailto:marko@mangai.hr?subject=Poziv%20za%20dostavu%20ponude">marko@mangai.hr</a>.</p>
                        </div>
                    </div>
                </div>
            </div>
        </section>

        <section class="section" id="nabava" aria-labelledby="nabava-title">
            <div class="wrap page-split">
                <div class="prose">
                    <h2 id="nabava-title">Kako izgleda nabava</h2>
                    <p>Većina ovih usluga nabavlja se jednostavnom nabavom, koja od 1. rujna 2026. za usluge vrijedi do 50.000 € bez PDV-a. Jednostavna nabava procijenjene vrijednosti veće od 15.000 € od istog se datuma provodi kroz modul jednostavne nabave u Elektroničkom oglasniku javne nabave (EOJN RH), kao i postupci javne nabave. Na postupke objavljene u EOJN RH javljamo se ondje, a pozive koje prema svom općem aktu šaljete izravno možete poslati e-poštom.</p>
                    <p>Na poziv za dostavu ponude odgovaramo u traženom roku, s jasnim opsegom, cijenom, rokom i dokumentima koje naručitelj traži. Ako opis posla još pišete, pogledajte što bi u njega trebalo ući da stranica radi i nakon predaje.</p>
                </div>
                <div class="prose">
                    <h2>Korisni vodiči</h2>
                    <ul class="link-list compact">
                        <li><a href="/blog/nabava-web-stranice-jednostavna-nabava.html">Kako naručiti web stranicu kroz jednostavnu nabavu</a><span>novi pragovi i opis posla</span></li>
                        <li><a href="/blog/pristupacnost-web-stranica-javni-sektor.html">Pristupačnost web stranica u javnom sektoru</a><span>zakon, izjava i provjera u deset koraka</span></li>
                        <li><a href="/blog/sto-mora-imati-web-stranica-opcine.html">Što mora imati web stranica općine ili grada</a><span>popis obveznih informacija</span></li>
                    </ul>
                </div>
            </div>
        </section>`,
  faq: [
    { q: 'Javljate li se na pozive za dostavu ponuda?', a: 'Da. Poziv pošaljite na marko@mangai.hr, a na postupke objavljene u EOJN RH javljamo se izravno. Ponudu šaljemo u traženom roku.' },
    { q: 'Kako se provodi jednostavna nabava od 1. rujna 2026.?', a: 'Prag za robu i usluge je 50.000 € bez PDV-a. Jednostavna nabava procijenjene vrijednosti veće od 15.000 € provodi se kroz modul jednostavne nabave u EOJN RH, a ostalo uređuje opći akt naručitelja. Detalji su u članku o jednostavnoj nabavi web stranice.' },
    { q: 'Izdajete li e-račune?', a: 'E-račun se rješava uz dogovor i ovisi o konkretnom ugovoru, kao i ugovor o obradi osobnih podataka i uvjeti hostinga.' },
    { q: 'Što dobivamo pri predaji?', a: 'Izvorni kod, dokumentaciju, pristupne podatke, izjavu o pristupačnosti za web stranice i obuku djelatnika za uređivanje. Domena, hosting i korisnički računi vode se na naručitelja kad god je to moguće.' },
    { q: 'Može li obrt biti ponuditelj?', a: 'Može. Obrt sudjeluje u jednostavnoj i javnoj nabavi kao i tvrtka, a uvjete sposobnosti određuje naručitelj u dokumentaciji o nabavi.' },
  ],
  schema: [service(
    'Web stranice i e-usluge za javne naručitelje',
    'Pristupačne web stranice prema WCAG 2.1 AA, e-usluge za građane, AI asistent, interni alati, održavanje i edukacija za općine, gradove i ustanove.',
    '/javni-sektor/',
    { serviceType: 'Usluge informacijske tehnologije', audience: { '@type': 'Audience', audienceType: 'Javni naručitelji' } }
  )],
};

/* ======================================================================
   /primjeri/
   ====================================================================== */
const DEMOS = [
  ['/demo/salon/', 'Beauty salon', 'Nedjelja navečer, poruka na WhatsAppu. Asistent ponudi slobodne termine, upiše rezervaciju u kalendar i zakaže podsjetnik, a vlasnica to vidi ujutro.'],
  ['/demo/apartmani/', 'Apartmani i turizam', 'Gost piše na njemačkom u 23:30. Asistent odgovara na njemačkom, provjeri datume i pošalje vam upit preveden na hrvatski, spreman za potvrdu.'],
  ['/demo/ordinacija/', 'Ordinacija i klinika', 'Asistent odgovara na česta pitanja pacijenata, prima zahtjeve za termin i šalje upute prije pregleda, a hitne slučajeve odmah upućuje na telefon ili 112.'],
  ['/demo/odvjetnik/', 'Odvjetnički ured', 'Stranka je dobila otkaz. Asistent prikupi podatke, označi mogući kratak rok i zakaže konzultacije, a odvjetnica dobije sažetak predmeta prije razgovora.'],
  ['/demo/nekretnine/', 'Nekretnine', 'Asistent odgovara na upite za oglase, postavlja prava pitanja o budžetu i rokovima te zakazuje razgled, a agent dobiva kvalificiran upit sa sažetkom.'],
  ['/demo/opcina/', 'Općina ili grad', 'Građanin u nedjelju navečer prijavi kvar javne rasvjete. Prijava dobije broj, lokaciju i opis te odlazi komunalnom redaru, bez poziva na centralu.'],
];

const primjeri = {
  path: '/primjeri/',
  nav: '/primjeri/',
  crumbs: [['/', 'Početna'], [null, 'Primjeri']],
  metaTitle: 'Primjeri AI asistenata po djelatnostima',
  description: 'Isprobajte AI asistenta za beauty salon, apartmane, ordinaciju, odvjetnički ured, nekretnine i općinu. Odgovarate kao klijent, a ploča vlasnika puni se pred vama.',
  h1: 'Primjeri',
  lead: 'Šest asistenata koje možete isprobati odmah. Odgovarate kao klijent na WhatsAppu ili web stranici, a na ploči vlasnika gledate kako se upit sam upisuje, polje po polje.',
  heroActions: false,
  body: `
        <section class="section" aria-label="Popis primjera">
            <div class="wrap">
                <ul class="demo-list demo-list-rich">
                    ${DEMOS.map(([href, sector, what]) => `<li><a href="${href}"><span class="demo-sector">${sector}</span><span class="demo-what">${what}</span><span class="demo-open">Isprobaj demo</span></a></li>`).join('\n                    ')}
                    <li><a href="/kontakt/"><span class="demo-sector">Vaša djelatnost?</span><span class="demo-what">Opišite kako radite, pa zajedno vidimo kako bi asistent izgledao kod vas.</span><span class="demo-open">Pošaljite upit</span></a></li>
                </ul>
                <p class="demo-note">Svaki demo traje oko pola minute i radi s izmišljenim podacima. Prava verzija radi se prema vašim procesima, sustavima i vizualnom identitetu.</p>
            </div>
        </section>

        <section class="section" aria-labelledby="spiso-title">
            <div class="wrap app-feature">
                <div class="prose">
                    <p class="app-kicker">Aplikacija · odvjetnički uredi</p>
                    <h2 id="spiso-title">Spiso: rokovi, spisi i naplata na jednom mjestu</h2>
                    <p>Spiso je naša aplikacija za odvjetničke urede od 1 do 10 ljudi: računa rokove po ZPP-u, prati predmete na e-Predmetu, prima dokumente od klijenata i priprema troškovnik i račun s barkodom.</p>
                    <div class="app-actions">
                        <a class="btn btn-primary" href="https://spiso.mangai.hr/" target="_blank" rel="noopener">Pogledaj Spiso</a>
                    </div>
                </div>
                <a class="app-shot" href="https://spiso.mangai.hr/" target="_blank" rel="noopener" aria-label="Spiso, aplikacija za odvjetničke urede">
                    <span class="app-bar" aria-hidden="true"><i></i><i></i><i></i><span>spiso.mangai.hr</span></span>
                    <img src="/assets/v2/img/demo-spiso.webp" alt="Nadzorna ploča Spiso s rokovima, ročištima i neplaćenim računima" width="880" height="376" loading="lazy" decoding="async">
                </a>
            </div>
        </section>

        <section class="section" aria-labelledby="pravo-title">
            <div class="wrap page-split">
                <div class="prose">
                    <h2 id="pravo-title">Od primjera do pravog asistenta</h2>
                    <p>U pravoj verziji asistent odgovara iz vašeg cjenika, usluga, radnog vremena i čestih pitanja, poštuje pravila koja zajedno zapišemo i upisuje upite tamo gdje ih već pratite: u e-poštu, tablicu, kalendar ili CRM.</p>
                    <p>Može raditi na vašoj web stranici, na WhatsAppu ili na oba mjesta. Kako ga postavljamo i što ulazi u ponudu, pročitajte na stranici <a href="/usluge/ai-chatbot/">AI chatbot i asistent</a>.</p>
                </div>
                <div class="prose">
                    <h2>Web stranice</h2>
                    <p>Uz asistente izrađujemo i web stranice, od prezentacijske stranice do webshopa. Što je uključeno, pogledajte na stranici <a href="/usluge/izrada-web-stranica/">izrada web stranica</a>.</p>
                </div>
            </div>
        </section>`,
  faq: [
    { q: 'Jesu li primjeri pravi sustavi?', a: 'Primjeri rade s izmišljenim podacima i prikazuju koncept: razgovor s klijentom, karticu upita koja se puni tijekom razgovora i ploču vlasnika. Prava verzija povezuje se s vašim podacima, kalendarom i kanalima.' },
    { q: 'Mogu li dobiti primjer za svoju djelatnost?', a: 'Da. Opišite kako radite i koja pitanja klijenti najčešće postavljaju, pa vam pokažem kako bi asistent izgledao kod vas.' },
  ],
  schema: [{
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Primjeri AI asistenata po djelatnostima',
    url: `${SITE}/primjeri/`,
    inLanguage: 'hr',
    about: { '@id': `${SITE}/#obrt` },
  }],
};

/* ======================================================================
   /o-nama/
   ====================================================================== */
const oNama = {
  path: '/o-nama/',
  nav: '/o-nama/',
  crumbs: [['/', 'Početna'], [null, 'O nama']],
  metaTitle: 'O nama: tko stoji iza MangAI-ja',
  description: 'MangAI iz Ploča izrađuje web stranice, aplikacije i AI sustave po mjeri za tvrtke, ustanove i javne naručitelje. Projekt vodimo izravno, od prvog razgovora do predaje i održavanja.',
  h1: 'Izravno, bez posrednika',
  lead: 'MangAI izrađuje web stranice, aplikacije i AI sustave po mjeri. Projekt vodimo izravno, od prvog razgovora do predaje i održavanja.',
  body: `
        <section class="section" aria-labelledby="zasto-title">
            <div class="wrap page-split">
                <div class="prose">
                    <h2 id="zasto-title">Kako surađujemo</h2>
                    <p>Ne prolazite kroz prodajne predstavnike i lanac podizvođača. Razgovarate s ljudima koji rade posao i za njega odgovaraju. Kad nešto ne radi, znate koga nazvati.</p>
                    <h2>Kako koristimo AI</h2>
                    <p>Programiramo u TypeScriptu, Reactu, Next.js-u, Pythonu i PostgreSQL-u, a AI alate koristimo da bismo radili brže. Svaku liniju koda i svaki tekst pregledavamo prije predaje, a vaše povjerljive podatke ne unosimo u alate koji ih koriste za treniranje modela.</p>
                    <h2>Za koga radimo</h2>
                    <p>Za tvrtke i organizacije kojima treba stranica koja dovodi upite ili sustav koji preuzima ponavljajući posao, i za općine, gradove i ustanove kojima trebaju pristupačne stranice i e-usluge za građane.</p>
                    <h2>Gdje radimo</h2>
                    <p>Sjedište je u Pločama, u Dubrovačko-neretvanskoj županiji. Većinu posla radimo na daljinu za cijelu Hrvatsku, a na sastanke i primopredaju dolazimo po dogovoru.</p>
                    <p>Pravila suradnje, od ponude do predaje izvornog koda, napisana su u <a href="/uvjeti-poslovanja.html">uvjetima poslovanja</a>.</p>
                </div>
                <div class="about-plate-wrap">
                    <aside class="plate" aria-label="Podaci o obrtu">
                        <span class="plate-screw tl" aria-hidden="true"></span>
                        <span class="plate-screw tr" aria-hidden="true"></span>
                        <span class="plate-screw bl" aria-hidden="true"></span>
                        <span class="plate-screw br" aria-hidden="true"></span>
                        <p class="plate-name">Mang<span>AI</span></p>
                        <p class="plate-kind">obrt za računalno programiranje i savjetovanje</p>
                        <hr>
                        <address class="plate-contact">
                            <span>Vukovarska 5, 20340 Ploče</span>
                            <a href="tel:+385923557476">+385 92 355 7476</a>
                            <a href="mailto:marko@mangai.hr">marko@mangai.hr</a>
                        </address>
                        <p class="plate-note">Radimo na daljinu za cijelu Hrvatsku, a po potrebi dolazimo na teren.</p>
                    </aside>
                </div>
            </div>
        </section>
${steps(STEPS_DEFAULT, 'Kako radimoo', 'Isti postupak za tvrtku i za ustanovu, samo s više ili manje papira.')}

        <section class="section" aria-labelledby="alati-title">
            <div class="wrap">
                <div class="section-head">
                    <h2 id="alati-title">Alati s kojima radimo</h2>
                </div>
                <ul class="tag-list">
                    <li>Claude</li><li>ChatGPT</li><li>Gemini</li><li>Cursor</li><li>n8n</li><li>Supabase</li><li>PostgreSQL</li><li>Next.js</li><li>React</li><li>TypeScript</li><li>Python</li><li>WhatsApp</li><li>Google Workspace</li><li>Microsoft 365</li><li>WordPress</li><li>WooCommerce</li><li>Docker</li>
                </ul>
            </div>
        </section>`,
  faq: [],
  schema: [
    {
      '@context': 'https://schema.org',
      '@type': 'AboutPage',
      name: 'O nama',
      url: `${SITE}/o-nama/`,
      inLanguage: 'hr',
      about: { '@id': `${SITE}/#obrt` },
      mainEntity: { '@id': `${SITE}/#obrt` },
    },
  ],
};

/* ======================================================================
   /kontakt/
   ====================================================================== */
const kontakt = {
  path: '/kontakt/',
  nav: null,
  crumbs: [['/', 'Početna'], [null, 'Kontakt']],
  metaTitle: 'Kontakt: pošaljite upit ili nazovite',
  description: 'Pošaljite upit za web stranicu, AI chatbot ili automatizaciju. Telefon +385 92 355 7476, e-pošta marko@mangai.hr. Odgovaramo unutar jednog do dva radna dana.',
  h1: 'Kontakt',
  lead: 'Napišite ukratko što trebate. Odgovaramo unutar jednog do dva radna dana.',
  heroActions: false,
  cta: false,
  body: `
        <section class="section" id="contact" aria-label="Kontakt podaci i obrazac">
            <div class="wrap contact-grid">
                <div>
                    <address class="direct">
                        <div><span>Telefon</span><a href="tel:+385923557476">+385 92 355 7476</a></div>
                        <div><span>E-pošta</span><a href="mailto:marko@mangai.hr">marko@mangai.hr</a></div>
                        <div><span>Sjedište</span><strong>Vukovarska 5, 20340 Ploče</strong></div>
                    </address>
                    <div class="advisor">
                        <p>Niste sigurni što vam treba? Savjetnik vam u dva pitanja pomogne opisati upit.</p>
                        <button type="button" class="btn btn-ghost" data-open-chat="1" data-chat-flow="ai_savjetnik">Pokreni savjetnika</button>
                    </div>
                    <div class="prose contact-tips">
                        <h2>Što napisati u upitu</h2>
                        <ul>
                            <li>čime se bavite i tko su vam klijenti,</li>
                            <li>što vam danas oduzima vrijeme ili što nedostaje,</li>
                            <li>imate li već stranicu ili programe koje koristite,</li>
                            <li>okvirni rok i budžet, ako ih znate.</li>
                        </ul>
                        <p>Javni naručitelji mogu poslati poziv na dostavu ponude izravno na e-poštu.</p>
                    </div>
                </div>

                <div class="contact-form-wrapper">
                    <form id="contact-form" class="contact-form" action="https://formsubmit.co/info@mangai.hr" method="POST">
                        <input type="hidden" name="_captcha" value="false">
                        <input type="hidden" name="_subject" value="MangAI – novi upit s weba">
                        <input type="hidden" name="_template" value="table">
                        <input type="hidden" name="_next" value="https://mangai.hr/kontakt/?sent=true#contact">
                        <input type="text" name="_honey" style="display:none" tabindex="-1" autocomplete="off">

                        <div class="form-group">
                            <label for="name">Ime i prezime</label>
                            <input type="text" id="name" name="ime" autocomplete="name" required>
                        </div>
                        <div class="form-group">
                            <label for="email">E-pošta</label>
                            <input type="email" id="email" name="email" autocomplete="email" required>
                        </div>
                        <div class="form-group">
                            <label for="phone">Telefon <span class="optional">(nije obavezno)</span></label>
                            <input type="tel" id="phone" name="telefon" autocomplete="tel">
                        </div>
                        <div class="form-group">
                            <label for="who">Tko ste</label>
                            <select id="who" name="tko_ste" required>
                                <option value="Obrt ili tvrtka">Obrt ili tvrtka</option>
                                <option value="Udruga ili ustanova">Udruga ili ustanova</option>
                                <option value="Javni naručitelj">Javni naručitelj</option>
                                <option value="Privatna osoba">Privatna osoba</option>
                            </select>
                        </div>
                        <div class="form-group full">
                            <label for="description">Što trebate?</label>
                            <textarea id="description" name="opis" rows="5" required placeholder="Npr. nova web stranica s rezervacijama, AI asistent za upite ili aplikacija za internu evidenciju."></textarea>
                        </div>
                        <div class="form-group">
                            <label for="timeline">Kada želite krenuti <span class="optional">(nije obavezno)</span></label>
                            <select id="timeline" name="pocetak">
                                <option value="Što prije">Što prije</option>
                                <option value="Unutar 3 mjeseca">Unutar 3 mjeseca</option>
                                <option value="Kasnije">Kasnije</option>
                            </select>
                        </div>
                        <p class="form-consent">Podatke koristimo samo za odgovor na vaš upit. Više u <a href="/privacy_hr.html">pravilima privatnosti</a>.</p>
                        <div class="form-actions">
                            <button type="submit" class="btn btn-primary">Pošaljite upit</button>
                            <span class="form-helper">ili nazovite 092 355 7476</span>
                        </div>
                    </form>
                    <div id="contact-success" class="contact-success" role="status" aria-live="polite" hidden>
                        <h2 class="h3">Upit je poslan</h2>
                        <p>Hvala. Javit ćemo vam se unutar jednog do dva radna dana.</p>
                    </div>
                </div>
            </div>
        </section>`,
  faq: [
    { q: 'Koliko brzo odgovarate?', a: 'Na upite odgovaramo unutar jednog do dva radna dana. Za hitne stvari najbrže je nazvati na 092 355 7476.' },
    { q: 'Što slijedi nakon upita?', a: 'Javimo se s nekoliko pitanja ili prijedlogom termina za uvodni razgovor. Nakon njega dobivate pisanu ponudu s opsegom, rokom i fiksnim iznosom.' },
  ],
  schema: [{
    '@context': 'https://schema.org',
    '@type': 'ContactPage',
    name: 'Kontakt',
    url: `${SITE}/kontakt/`,
    inLanguage: 'hr',
    mainEntity: { '@id': `${SITE}/#obrt` },
  }],
  scripts: `    <script>
        (function () {
            var form = document.getElementById('contact-form');
            var submitBtn = form && form.querySelector('button[type="submit"]');
            /* Potvrdu slanja (?sent=true) prikazuje consent.js, i to samo nakon stvarnog povratka sa slanja ovog obrasca. */
            if (form && submitBtn) {
                form.addEventListener('submit', function () {
                    submitBtn.disabled = true;
                    submitBtn.textContent = 'Šaljem…';
                });
            }
        })();
    </script>
`,
};

const pages = [usluge, web, chatbot, automatizacija, aplikacije, odrzavanje, javni, primjeri, oNama, kontakt]
  .map((p) => ({ lastmod: LASTMOD, heroActions: true, cta: true, faq: [], schema: [], scripts: '', ...p }));

module.exports = { pages, PHONE_HREF };
