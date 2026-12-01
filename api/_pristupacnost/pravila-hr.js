/**
 * Hrvatski opisi najčešćih pravila axe-core (WCAG 2.1 A/AA).
 * naslov: kratko što ne valja; zasto: tko zbog toga ne može koristiti stranicu; popravak: što napraviti.
 * Pravila kojih ovdje nema prikazuju se s engleskim opisom iz axe-corea.
 */

module.exports = {
  'color-contrast': {
    naslov: 'Premali kontrast teksta i pozadine',
    zasto: 'Slabovidne osobe i svi koji čitaju na suncu ili na lošem zaslonu teško čitaju takav tekst.',
    popravak: 'Potamnite tekst ili posvijetlite pozadinu dok omjer kontrasta ne bude barem 4,5:1 (za veliki tekst 3:1).'
  },
  'image-alt': {
    naslov: 'Slike bez opisa (alt teksta)',
    zasto: 'Čitač zaslona slijepoj osobi ne može reći što je na slici, pa izgubi obavijest ili poveznicu.',
    popravak: 'Svakoj slici dodajte kratak opis u atribut alt; ukrasnim slikama stavite prazan alt="".'
  },
  'link-name': {
    naslov: 'Poveznice bez teksta',
    zasto: 'Čitač zaslona za takvu poveznicu kaže samo „poveznica”, bez kamo vodi (česte su ikone društvenih mreža).',
    popravak: 'Dodajte vidljiv tekst ili aria-label, npr. aria-label="Facebook stranica Općine".'
  },
  'button-name': {
    naslov: 'Gumbi bez naziva',
    zasto: 'Korisnik čitača zaslona ne zna što gumb radi (npr. izbornik, tražilica, zatvaranje prozora).',
    popravak: 'Dodajte tekst u gumb ili aria-label koji opisuje radnju.'
  },
  'input-button-name': {
    naslov: 'Gumbi u obrascima bez naziva',
    zasto: 'Korisnik čitača zaslona ne zna što gumb u obrascu radi.',
    popravak: 'Dodajte atribut value ili aria-label s nazivom radnje (npr. „Pošalji”).'
  },
  'label': {
    naslov: 'Polja obrasca bez oznake',
    zasto: 'Slijepa osoba ne zna što treba upisati u polje (npr. tražilica, prijava na novosti, kontakt obrazac).',
    popravak: 'Svakom polju dodajte <label> povezan preko for/id ili aria-label.'
  },
  'select-name': {
    naslov: 'Padajući izbornici bez oznake',
    zasto: 'Korisnik čitača zaslona ne zna što bira.',
    popravak: 'Dodajte <label> ili aria-label padajućem izborniku.'
  },
  'html-has-lang': {
    naslov: 'Nije označen jezik stranice',
    zasto: 'Čitač zaslona hrvatski tekst čita engleskim izgovorom, pa je nerazumljiv.',
    popravak: 'U oznaku <html> dodajte lang="hr".'
  },
  'html-lang-valid': {
    naslov: 'Neispravna oznaka jezika stranice',
    zasto: 'Čitač zaslona ne prepoznaje jezik i tekst čita pogrešnim izgovorom.',
    popravak: 'Postavite ispravnu oznaku, npr. lang="hr".'
  },
  'valid-lang': {
    naslov: 'Neispravna oznaka jezika dijela teksta',
    zasto: 'Čitač zaslona taj dio čita pogrešnim izgovorom.',
    popravak: 'Koristite ispravne oznake jezika (hr, en, de, it…).'
  },
  'document-title': {
    naslov: 'Stranica nema naslov',
    zasto: 'Korisnik čitača zaslona ne zna na kojoj je stranici ni u kojoj kartici preglednika.',
    popravak: 'Dodajte smislen <title>, npr. „Natječaji | Općina …”.'
  },
  'frame-title': {
    naslov: 'Ugrađeni sadržaji (iframe) bez naslova',
    zasto: 'Karte, videi i obrasci ugrađeni u stranicu čitaču zaslona izgledaju kao bezimeni okvir.',
    popravak: 'Svakom <iframe> dodajte title, npr. title="Karta lokacije Općine".'
  },
  'list': {
    naslov: 'Neispravno složeni popisi',
    zasto: 'Čitač zaslona ne zna koliko stavki ima popis (često izbornici).',
    popravak: 'U <ul> i <ol> smiju biti samo <li> elementi.'
  },
  'listitem': {
    naslov: 'Stavke popisa izvan popisa',
    zasto: 'Čitač zaslona pogrešno najavljuje strukturu izbornika ili popisa.',
    popravak: 'Svaki <li> mora biti unutar <ul> ili <ol>.'
  },
  'meta-viewport': {
    naslov: 'Zabranjeno povećavanje na mobitelu',
    zasto: 'Slabovidni ne mogu prstima povećati tekst na mobitelu.',
    popravak: 'Iz meta viewport maknite user-scalable=no i maximum-scale=1.'
  },
  'aria-allowed-attr': {
    naslov: 'Pogrešni ARIA atributi',
    zasto: 'Pomoćne tehnologije dobivaju krive informacije o elementima stranice.',
    popravak: 'Uklonite ARIA atribute koji nisu dopušteni za tu ulogu elementa.'
  },
  'aria-required-attr': {
    naslov: 'Nedostaju obavezni ARIA atributi',
    zasto: 'Pomoćne tehnologije ne mogu ispravno opisati element (npr. klizač ili kartice).',
    popravak: 'Dodajte obavezne ARIA atribute za ulogu elementa.'
  },
  'aria-valid-attr-value': {
    naslov: 'Neispravne vrijednosti ARIA atributa',
    zasto: 'Pomoćne tehnologije dobivaju pogrešne podatke (npr. upućivanje na nepostojeći element).',
    popravak: 'Ispravite vrijednosti ARIA atributa.'
  },
  'aria-valid-attr': {
    naslov: 'Nepostojeći ARIA atributi',
    zasto: 'Pomoćne tehnologije ih ignoriraju, pa element ostaje bez opisa.',
    popravak: 'Ispravite tipfelere u nazivima ARIA atributa.'
  },
  'aria-hidden-focus': {
    naslov: 'Skriveni elementi na koje se može doći tipkovnicom',
    zasto: 'Korisnik tipkovnice dođe na element koji čitač zaslona ne najavljuje, pa se izgubi.',
    popravak: 'Elementima s aria-hidden="true" maknite mogućnost fokusa ili ukinite aria-hidden.'
  },
  'aria-roles': {
    naslov: 'Neispravne ARIA uloge',
    zasto: 'Pomoćne tehnologije ne znaju što element jest.',
    popravak: 'Koristite samo postojeće ARIA uloge ili ih maknite.'
  },
  'aria-command-name': {
    naslov: 'Elementi za radnju bez naziva',
    zasto: 'Korisnik čitača zaslona ne zna što element radi.',
    popravak: 'Dodajte aria-label ili tekst elementu s ulogom button, link ili menuitem.'
  },
  'aria-input-field-name': {
    naslov: 'Polja za unos bez naziva',
    zasto: 'Korisnik čitača zaslona ne zna što treba upisati.',
    popravak: 'Dodajte aria-label ili aria-labelledby polju.'
  },
  'aria-toggle-field-name': {
    naslov: 'Prekidači bez naziva',
    zasto: 'Korisnik čitača zaslona ne zna što uključuje ili isključuje.',
    popravak: 'Dodajte aria-label prekidaču.'
  },
  'aria-prohibited-attr': {
    naslov: 'Zabranjeni ARIA atributi',
    zasto: 'Opis elementa se ne čita ili se čita pogrešno.',
    popravak: 'Maknite aria-label s elemenata koji ga ne smiju imati ili im dodajte ulogu.'
  },
  'svg-img-alt': {
    naslov: 'Ikone i grafike (SVG) bez opisa',
    zasto: 'Čitač zaslona ne može reći što grafika prikazuje.',
    popravak: 'Dodajte <title> ili aria-label grafici s role="img".'
  },
  'role-img-alt': {
    naslov: 'Slike bez opisa (role="img")',
    zasto: 'Čitač zaslona ne može reći što je na slici.',
    popravak: 'Dodajte aria-label elementu s ulogom img.'
  },
  'input-image-alt': {
    naslov: 'Slikovni gumbi bez opisa',
    zasto: 'Korisnik ne zna što gumb radi.',
    popravak: 'Dodajte alt tekst slikovnom gumbu (input type="image").'
  },
  'area-alt': {
    naslov: 'Dijelovi slikovne karte bez opisa',
    zasto: 'Korisnik čitača zaslona ne zna kamo vode dijelovi karte.',
    popravak: 'Svakom <area> dodajte alt tekst.'
  },
  'object-alt': {
    naslov: 'Ugrađeni objekti bez opisa',
    zasto: 'Čitač zaslona ne može reći što objekt prikazuje.',
    popravak: 'Dodajte tekstualnu zamjenu ugrađenom objektu.'
  },
  'link-in-text-block': {
    naslov: 'Poveznice u tekstu razlikuju se samo bojom',
    zasto: 'Osobe koje ne razlikuju boje ne vide gdje je poveznica.',
    popravak: 'Podcrtajte poveznice u tekstu ili im povećajte kontrast prema okolnom tekstu.'
  },
  'nested-interactive': {
    naslov: 'Gumb ili poveznica unutar drugog gumba',
    zasto: 'Čitač zaslona i tipkovnica ne mogu doći do unutarnjeg elementa.',
    popravak: 'Razdvojite ugniježđene elemente za klik.'
  },
  'scrollable-region-focusable': {
    naslov: 'Područja s klizanjem nedostupna tipkovnici',
    zasto: 'Korisnik bez miša ne može pročitati sadržaj koji se pomiče unutar okvira.',
    popravak: 'Dodajte tabindex="0" području koje se pomiče ili unutra stavite element koji prima fokus.'
  },
  'duplicate-id-aria': {
    naslov: 'Isti ID na više elemenata koje koristi ARIA',
    zasto: 'Oznake polja i opisi vežu se na krivi element.',
    popravak: 'Svaki ID na stranici mora biti jedinstven.'
  },
  'form-field-multiple-labels': {
    naslov: 'Polje obrasca s više oznaka',
    zasto: 'Čitač zaslona čita zbunjujuću ili samo jednu oznaku.',
    popravak: 'Ostavite jednu oznaku po polju.'
  },
  'bypass': {
    naslov: 'Nema načina da se preskoči izbornik',
    zasto: 'Korisnik tipkovnice mora na svakoj stranici proći kroz cijeli izbornik da dođe do sadržaja.',
    popravak: 'Dodajte poveznicu „Preskoči na sadržaj” na vrh stranice ili orijentire (header, nav, main).'
  },
  'td-headers-attr': {
    naslov: 'Tablice s krivo povezanim zaglavljima',
    zasto: 'Čitač zaslona ne zna kojem stupcu pripada podatak.',
    popravak: 'Atribut headers mora upućivati na zaglavlja iste tablice.'
  },
  'th-has-data-cells': {
    naslov: 'Zaglavlja tablice bez podataka',
    zasto: 'Čitač zaslona pogrešno najavljuje strukturu tablice.',
    popravak: 'Provjerite strukturu tablice ili maknite suvišna zaglavlja.'
  },
  'definition-list': {
    naslov: 'Neispravno složene liste definicija',
    zasto: 'Čitač zaslona pogrešno najavljuje strukturu.',
    popravak: 'U <dl> smiju biti samo <dt>, <dd> i <div>.'
  },
  'dlitem': {
    naslov: 'Stavke definicija izvan liste',
    zasto: 'Čitač zaslona pogrešno najavljuje strukturu.',
    popravak: '<dt> i <dd> moraju biti unutar <dl>.'
  },
  'autocomplete-valid': {
    naslov: 'Neispravne oznake za automatsko popunjavanje',
    zasto: 'Osobe s motoričkim ili kognitivnim teškoćama ne mogu koristiti automatsko popunjavanje obrazaca.',
    popravak: 'Koristite ispravne vrijednosti atributa autocomplete (name, email, tel…).'
  },
  'video-caption': {
    naslov: 'Video bez titlova',
    zasto: 'Gluhe i nagluhe osobe ne mogu pratiti video.',
    popravak: 'Dodajte titlove (track kind="captions").'
  },
  'meta-refresh': {
    naslov: 'Stranica se sama osvježava ili preusmjerava',
    zasto: 'Korisnici koji sporije čitaju izgube sadržaj prije nego ga pročitaju.',
    popravak: 'Maknite automatsko osvježavanje ili dajte korisniku kontrolu nad njim.'
  },
  'blink': { naslov: 'Treptajući tekst', zasto: 'Ometa čitanje i može smetati osobama s epilepsijom.', popravak: 'Maknite <blink>.' },
  'marquee': { naslov: 'Tekst koji se sam pomiče', zasto: 'Teško ga je pročitati i ne može se zaustaviti.', popravak: 'Maknite <marquee>.' },
  'server-side-image-map': { naslov: 'Slikovne karte na poslužitelju', zasto: 'Nedostupne tipkovnici.', popravak: 'Zamijenite ih slikovnom kartom s <area> ili poveznicama.' },
  'image-redundant-alt': { naslov: 'Opis slike ponavlja tekst pokraj nje', zasto: 'Čitač zaslona isto čita dvaput.', popravak: 'Skratite ili ispraznite alt kad je tekst već uz sliku.' },
  'label-content-name-mismatch': {
    naslov: 'Vidljivi tekst se ne poklapa s nazivom za čitač zaslona',
    zasto: 'Korisnici koji stranicu upravljaju glasom izgovore ono što vide, a element se zove drugačije, pa naredba ne radi.',
    popravak: 'Neka aria-label sadrži vidljivi tekst elementa, npr. gumb „Traži” s aria-label="Traži na stranici".'
  },
  'aria-required-children': {
    naslov: 'ARIA elementima nedostaju obavezni podelementi',
    zasto: 'Izbornici, popisi i kartice čitaču zaslona izgledaju prazno ili pokvareno.',
    popravak: 'Dodajte podelemente s ispravnim ulogama (npr. menuitem unutar menu) ili maknite ulogu.'
  },
  'aria-required-parent': {
    naslov: 'ARIA elementi izvan svog roditelja',
    zasto: 'Čitač zaslona ne zna kojem izborniku ili popisu stavka pripada.',
    popravak: 'Stavite element unutar roditelja s ispravnom ulogom ili maknite ulogu.'
  },
  'aria-dialog-name': {
    naslov: 'Skočni prozori bez naslova',
    zasto: 'Kad se otvori prozor (npr. obavijest o kolačićima), korisnik čitača zaslona ne zna što je to.',
    popravak: 'Dodajte prozoru aria-label ili aria-labelledby koji upućuje na njegov naslov.'
  },
  'aria-tooltip-name': {
    naslov: 'Oblačići s pomoći bez teksta',
    zasto: 'Čitač zaslona ne može pročitati sadržaj oblačića.',
    popravak: 'Dodajte tekst ili aria-label elementu s ulogom tooltip.'
  },
  'frame-focusable-content': {
    naslov: 'Ugrađeni sadržaj nedostupan tipkovnici',
    zasto: 'Korisnik tipkovnice ne može ući u kartu, video ili obrazac ugrađen u stranicu.',
    popravak: 'Maknite tabindex="-1" s iframea koji sadrži elemente za interakciju.'
  },
  'presentation-role-conflict': {
    naslov: 'Ukrasni elementi koji primaju fokus',
    zasto: 'Element označen kao ukras ipak dobiva fokus, pa zbunjuje korisnike čitača zaslona.',
    popravak: 'Maknite role="presentation"/"none" ili mogućnost fokusa s elementa.'
  },
  'heading-order': {
    naslov: 'Naslovi preskaču razine (npr. s h2 na h4)',
    zasto: 'Korisnici čitača zaslona kreću se po naslovima kao po sadržaju knjige; preskočena razina zbunjuje strukturu.',
    popravak: 'Naslove slažite redom: h1, pa h2, pa h3, bez preskakanja razina.'
  },
  'landmark-one-main': {
    naslov: 'Stranica nema označen glavni sadržaj (main)',
    zasto: 'Korisnik čitača zaslona ne može jednom naredbom skočiti na glavni sadržaj.',
    popravak: 'Glavni sadržaj stavite u element <main>.'
  },
  'page-has-heading-one': {
    naslov: 'Stranica nema glavni naslov (h1)',
    zasto: 'Korisnik čitača zaslona ne zna odmah o čemu je stranica.',
    popravak: 'Dodajte jedan naslov h1 s nazivom stranice.'
  },
  'tabindex': {
    naslov: 'Elementi s tabindex većim od 0',
    zasto: 'Mijenjaju prirodan redoslijed kretanja tipkovnicom, pa korisnik skače po stranici nepredvidivo.',
    popravak: 'Koristite tabindex="0" ili "-1", a redoslijed uredite rasporedom u HTML-u.'
  },
  'target-size': {
    naslov: 'Premale površine za dodir (WCAG 2.2)',
    zasto: 'Osobe s drhtanjem ruku ili na mobitelu teško pogode male gumbe i poveznice.',
    popravak: 'Gumbi i poveznice za dodir trebaju biti barem 24 × 24 piksela ili dovoljno razmaknuti.'
  },
  'skip-link': {
    naslov: 'Poveznica „Preskoči na sadržaj” ne vodi nikamo',
    zasto: 'Korisnik tipkovnice klikne poveznicu, ali ostaje na istom mjestu.',
    popravak: 'Cilj poveznice (npr. #sadrzaj) mora postojati na stranici.'
  },
  'empty-heading': {
    naslov: 'Prazni naslovi',
    zasto: 'Čitač zaslona najavi naslov bez teksta, što zbunjuje.',
    popravak: 'Uklonite prazne naslove ili im dodajte tekst.'
  },
  'aria-allowed-role': {
    naslov: 'Neprikladne ARIA uloge na elementima',
    zasto: 'Element se čitaču zaslona predstavlja kao nešto što nije.',
    popravak: 'Maknite ulogu koja se ne smije koristiti na tom elementu.'
  },
  'landmark-no-duplicate-banner': {
    naslov: 'Više zaglavlja (banner) na stranici',
    zasto: 'Korisnik čitača zaslona nailazi na više „glavnih” zaglavlja i ne zna koje je pravo.',
    popravak: 'Stranica treba imati jedno glavno zaglavlje <header> na najvišoj razini.'
  },
  'meta-viewport-large': {
    naslov: 'Ograničeno povećavanje na mobitelu',
    zasto: 'Slabovidni ne mogu dovoljno povećati sadržaj.',
    popravak: 'Iz meta viewport maknite ograničenje maximum-scale.'
  },
  'izjava-o-pristupacnosti': {
    naslov: 'Na naslovnici nije pronađena Izjava o pristupačnosti',
    zasto: 'Zakon o pristupačnosti mrežnih stranica tijelima javnog sektora propisuje objavu Izjave o pristupačnosti, a korisnici preko nje prijavljuju probleme.',
    popravak: 'Objavite Izjavu o pristupačnosti i stavite poveznicu na nju u podnožje svake stranice.'
  }
};
