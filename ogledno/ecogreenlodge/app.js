/* EcoGreenLodge – ogledni primjer (MangAI, mangai.hr). Vlastiti kod, bez okvira.
   Svi podaci ostaju u pregledniku (localStorage). AI ide preko /api/ecogreenlodge; ako nije dostupan,
   odgovori se slažu iz istih kriterija ovdje u pregledniku. */
(function () {
  'use strict';

  var STORE = 'egl-demo-v1';
  var API = '/api/ecogreenlodge';
  var KB = null;
  var S = load();
  var current = 'uvod';
  var aiOnline = null;
  var chatLog = [];
  var assessFilter = 'sve';
  var docSel = 'politika';
  var metric = 'e';

  /* ---------------- tekstovi ---------------- */
  var T = {
    hr: {
      disclaimer: 'Ogledni primjer koji je izradio MangAI za projekt EcoGreenLodge – nije službeni proizvod Altus savjetovanja ni Europske komisije.',
      brandSub: 'AI asistent za EU Ecolabel', heroEyebrow: 'EU Ecolabel · turistički smještaj',
      heroTitle: 'Koliko ste daleko od <em>EU Ecolabela</em>?',
      heroLead: 'Hotel, kamp ili apartmani: odgovorite na kriterije, odmah vidite što ispunjavate, što fali i koliko bodova nedostaje, te preuzmite plan i dokumente.',
      ctaExample: 'Isprobaj na primjeru apartmana', ctaStart: 'Počni sa svojim objektom',
      howTitle: 'Kako radi', howTime: 'Podaci ostaju samo u vašem pregledniku. Bez prijave.',
      how: ['Profil objekta: vrsta, jedinice, lokacija, sezona', 'Samoprocjena po službenim kriterijima, uz dokaze', 'Rezultat: usklađenost, bodovi i semafor po područjima', '„Što mi fali”: koraci poredani po težini i trošku', 'AI asistent, dokumenti i praćenje potrošnje'],
      facts: [['22', 'obvezna kriterija'], ['45', 'izbornih kriterija'], ['20', 'bodova minimalno za smještaj']],
      srcLine: 'Brojke iz Odluke Komisije (EU) 2017/175, pročišćeni tekst; kriteriji vrijede do 31. 12. 2027.',
      tabs: { profil: 'Profil', procjena: 'Samoprocjena', rezultat: 'Rezultat', fali: 'Što mi fali', ai: 'AI asistent', dokumenti: 'Dokumenti', pracenje: 'Praćenje' },
      nextTitle: 'Isti sustav proširuje se na EcoGreenFurn (namještaj) i EcoGreenScreen (zasloni).',
      nextText: 'Kriteriji, samoprocjena, AI asistent i dokumenti rade na isti način za svaku skupinu proizvoda EU Ecolabela.',
      prodLodge: 'turistički smještaj', prodFurn: 'namještaj', prodScreen: 'elektronički zasloni',
      footData: 'Svi podaci su demo podaci i spremaju se samo u vašem pregledniku (localStorage). Nema prijave ni baze podataka.',
      reset: 'Obriši moje podatke', footLabel: '„EU Ecolabel” ovdje je samo naziv programa; demo ne koristi službeni logotip.',
      footSrc: 'Izvor kriterija: Odluka Komisije (EU) 2017/175 o kriterijima za dodjelu znaka za okoliš EU-a za turistički smještaj (EUR-Lex, pročišćeni tekst 20. 12. 2024.). Zahtjevi su u demu skraćeni; za certifikaciju vrijedi službeni tekst i nadležno tijelo.',
      close: 'Zatvori', confirmReset: 'Obrisati sve podatke ovog demoa iz preglednika?', resetDone: 'Podaci su obrisani.',
      // profil
      pTitle: 'Profil objekta', pLead: 'Osnovni podaci određuju koji kriteriji vrijede i koliko bodova trebate.',
      pVrsta: 'Vrsta objekta', vrste: { hotel: 'Hotel', kamp: 'Kamp', apartmani: 'Apartmani' },
      pNaziv: 'Naziv objekta', pJedinice: 'Broj smještajnih jedinica', pJedHint: 'sobe, apartmani ili parcele',
      pLokacija: 'Lokacija', pSezona: 'Sezona', sezone: { cijela: 'Cijela godina', ljeto: 'Svibanj – listopad', kratka: 'Lipanj – rujan' },
      pOdg: 'Odgovorna osoba', pUsluge: 'Dodatne usluge (prag bodova)',
      uHrana: 'Upravitelj pruža usluge hrane (npr. doručak)', uHranaS: '+3 boda na prag; vrijedi obvezni kriterij 17',
      uZelene: 'Gostima su dostupne zelene površine', uZeleneS: '+3 boda na prag',
      uWell: 'Sadržaji za slobodno vrijeme ili fitness', uWellS: '+3 boda na prag (5 ako je wellness otvoren i za vanjske goste)',
      uWellJ: 'Wellness je otvoren i za vanjske goste', uKol: 'Kamp pruža kolektivne usluge', uKolS: 'prag 24 umjesto 20 bodova',
      pNext: 'Dalje na samoprocjenu', saved: 'Spremljeno u pregledniku',
      // procjena
      aTitle: 'Samoprocjena po kriterijima', aLead: 'Za svaki kriterij odaberite da, djelomično ili ne i upišite gdje je dokaz. Obvezni kriteriji moraju biti ispunjeni; izborni donose bodove.',
      all: 'Sve', obvGroup: 'Obvezni kriteriji', izbGroup: 'Izborni kriteriji', answered: 'odgovoreno',
      da: 'Da', dj: 'Djelomično', ne: 'Ne', na: 'N/P', naLong: 'nije primjenjivo',
      obv: 'obvezni', izb: 'do {n} b.', more: 'Što traži i koji je dokaz', req: 'Zahtjev', ev: 'Dokaz',
      proof: 'Dokaz (npr. račun, fotografija, ugovor)', aNext: 'Pogledaj rezultat', onlyMissing: 'Samo neodgovoreni',
      partialNote: 'U demu „djelomično” kod izbornih kriterija donosi pola bodova; stvarni bodovi ovise o podkriterijima u Odluci.',
      // rezultat
      rTitle: 'Rezultat', rLead: 'Usklađenost s obveznim kriterijima, bodovi iz izbornih kriterija i stanje po područjima.',
      compliance: 'usklađenost s obveznim kriterijima', mandMet: '{a} od {b} obveznih kriterija ispunjeno',
      missingN: 'Fale vam još {n} obvezna kriterija', missing1: 'Fali vam još 1 obvezni kriterij', missing0: 'Svi obvezni kriteriji su ispunjeni',
      missingTxt: 'Bez njih EU Ecolabel nije moguće dobiti. Plan s koracima je pripremljen.',
      okTxt: 'Provjerite još bodove iz izbornih kriterija.',
      pointsT: 'Bodovi iz izbornih kriterija', threshold: 'prag {n}', pointsOf: '{a} od potrebnih {b} bodova',
      pointsShort: 'Nedostaje {n} bodova', pointsOk: 'Prag bodova je dosegnut',
      areasT: 'Po područjima', aG: 'u redu', aY: 'djelomično ili neodgovoreno', aR: 'neispunjen obvezni kriterij',
      areaLine: 'obvezni {a}/{b} · bodovi {p}', areaPts: 'samo izborni · bodovi {p}', fastest: 'Najbrži put do praga:', toPlan: 'Pogledaj što mi fali', pdfPlan: 'Preuzmi plan (PDF)',
      unanswered: '{n} kriterija još bez odgovora',
      // fali
      fTitle: 'Što mi fali', fLead: 'Koraci za ispunjavanje, poredani po težini i trošku: najprije obvezni kriteriji, zatim najjeftiniji put do praga bodova.',
      fMand: 'Obvezno', fOpt: 'Za bodove', fDiff: 'težina', fCost: 'trošak', fCrit: 'kriterij {n}',
      fNone: 'Nema otvorenih koraka. Sljedeće: prijava nadležnom tijelu za EU Ecolabel.',
      fGain: '+{n} b.', fEmpty: 'Najprije ispunite samoprocjenu.',
      // ai
      aiTitle: 'AI asistent', aiLead: 'Pitajte o kriterijima. Odgovori su isključivo iz kriterija EU Ecolabela, uz broj kriterija.',
      aiName: 'Asistent za EU Ecolabel', aiOn: 'AI (Claude) · odgovara iz kriterija', aiOff: 'Odgovori iz kriterija (bez AI-ja)',
      aiChecking: 'provjera…', aiHello: 'Pozdrav! Pitajte me što god vas zanima o kriterijima EU Ecolabela za turistički smještaj, npr. kako dokazati obnovljivu energiju ili koliko bodova trebate.',
      aiPh: 'Upišite pitanje…', aiNote: 'Razgovor se ne sprema. Ne upisujte osobne podatke.',
      aiSuggest: 'Primjeri pitanja', aiFallback: 'odgovor iz kriterija', aiFrom: 'Kriteriji:', aiSend: 'Pošalji',
      aiNoMatch: 'U kriterijima nisam našao odgovor na to pitanje. Pogledajte službeni tekst Odluke (EU) 2017/175 ili se obratite nadležnom tijelu za EU Ecolabel.',
      sugg: ['Kako dokazati potrošnju energije iz obnovljivih izvora?', 'Koliko bodova trebaju apartmani bez doručka?', 'Smije li tuš imati protok 10 l/min?', 'Moram li mijenjati ručnike svaki dan?', 'Što trebam za osposobljavanje osoblja?'],
      // dokumenti
      dTitle: 'Generator dokumenata', dLead: 'Predlošci popunjeni podacima vašeg objekta. Preuzmite ih kao PDF i doradite.',
      dPol: 'Politika zaštite okoliša', dPolS: 'kriterij 1 · energija, voda, otpad, ciljevi',
      dPlan: 'Plan praćenja potrošnje', dPlanS: 'kriterij 5 · energija, voda, otpad, kemikalije',
      dFali: 'Plan „Što mi fali”', dFaliS: 'koraci do EU Ecolabela, iz samoprocjene',
      dTargets: 'Ciljevi smanjenja u 2 godine (%)', dE: 'energija po noćenju', dV: 'voda po noćenju', dO: 'otpad po noćenju',
      dDownload: 'Preuzmi PDF', dLoading: 'Izrađujem PDF…', dDone: 'PDF je preuzet', dDemo: 'Predložak iz oglednog primjera EcoGreenLodge (MangAI). Prije uporabe provjerite sa službenim tekstom Odluke (EU) 2017/175.',
      // praćenje
      mTitle: 'Praćenje nakon certifikacije', mLead: 'Mjesečni unos potrošnje. Graf pokazuje trend po noćenju i upozorava kad mjesec odstupi više od 20 % od prosjeka prethodnih mjeseci.',
      mMonth: 'Mjesec', mE: 'Struja (kWh)', mV: 'Voda (m³)', mO: 'Otpad (kg)', mN: 'Noćenja', mAdd: 'Dodaj mjesec',
      mDemo: 'Učitaj demo podatke', mClear: 'Obriši unose', mNone: 'Još nema unosa. Učitajte demo podatke ili dodajte mjesec.',
      mWarn: '{m}: {k} po noćenju {d} % iznad prosjeka prethodnih mjeseci ({v} naspram {a}). Provjerite curenje ili kvar.',
      mOk: 'Nema odstupanja većih od 20 %.', mAvg: 'prosjek', mPer: 'po noćenju',
      kE: 'struja', kV: 'voda', kO: 'otpad', uE: 'kWh', uV: 'm³', uO: 'kg', del: 'Obriši',
      // primjer
      exName: 'Apartmani Maslina', exLoc: 'Makarska', exOdg: 'Ivana Horvat',
      exDone: 'Primjer je popunjen: apartmani, 6 jedinica. Rezultat je spreman.',
      polTitle: 'Politika zaštite okoliša', planTitle: 'Plan praćenja potrošnje', faliTitle: 'Plan do EU Ecolabela – što nedostaje',
      months: ['sij', 'velj', 'ožu', 'tra', 'svi', 'lip', 'srp', 'kol', 'ruj', 'lis', 'stu', 'pro']
    },
    en: {
      disclaimer: 'Demo built by MangAI for the EcoGreenLodge project – not an official product of Altus savjetovanje or the European Commission.',
      brandSub: 'AI assistant for the EU Ecolabel', heroEyebrow: 'EU Ecolabel · tourist accommodation',
      heroTitle: 'How far are you from the <em>EU Ecolabel</em>?',
      heroLead: 'Hotel, campsite or apartments: answer the criteria, see at once what you meet, what is missing and how many points you lack, then download the plan and documents.',
      ctaExample: 'Try it with a sample apartment', ctaStart: 'Start with your property',
      howTitle: 'How it works', howTime: 'Data stays in your browser only. No sign-up.',
      how: ['Property profile: type, units, location, season', 'Self-assessment against the official criteria, with evidence', 'Result: compliance, points and traffic lights per area', '“What am I missing”: steps ranked by effort and cost', 'AI assistant, documents and consumption monitoring'],
      facts: [['22', 'mandatory criteria'], ['45', 'optional criteria'], ['20', 'minimum points for accommodation']],
      srcLine: 'Figures from Commission Decision (EU) 2017/175, consolidated text; criteria valid until 31 Dec 2027.',
      tabs: { profil: 'Profile', procjena: 'Self-assessment', rezultat: 'Result', fali: 'What’s missing', ai: 'AI assistant', dokumenti: 'Documents', pracenje: 'Monitoring' },
      nextTitle: 'The same system extends to EcoGreenFurn (furniture) and EcoGreenScreen (displays).',
      nextText: 'Criteria, self-assessment, AI assistant and documents work the same way for every EU Ecolabel product group.',
      prodLodge: 'tourist accommodation', prodFurn: 'furniture', prodScreen: 'electronic displays',
      footData: 'All data is demo data and is stored only in your browser (localStorage). No sign-up, no database.',
      reset: 'Delete my data', footLabel: '“EU Ecolabel” is used here only as the programme name; the demo does not use the official logo.',
      footSrc: 'Criteria source: Commission Decision (EU) 2017/175 establishing EU Ecolabel criteria for tourist accommodation (EUR-Lex, consolidated text 20 Dec 2024). Requirements are shortened in this demo; the official text and competent body prevail.',
      close: 'Close', confirmReset: 'Delete all data of this demo from the browser?', resetDone: 'Data deleted.',
      pTitle: 'Property profile', pLead: 'Basic data decides which criteria apply and how many points you need.',
      pVrsta: 'Property type', vrste: { hotel: 'Hotel', kamp: 'Campsite', apartmani: 'Apartments' },
      pNaziv: 'Property name', pJedinice: 'Number of units', pJedHint: 'rooms, apartments or pitches',
      pLokacija: 'Location', pSezona: 'Season', sezone: { cijela: 'All year', ljeto: 'May – October', kratka: 'June – September' },
      pOdg: 'Responsible person', pUsluge: 'Extra services (points threshold)',
      uHrana: 'Management provides food services (e.g. breakfast)', uHranaS: '+3 points; mandatory criterion 17 applies',
      uZelene: 'Green areas available to guests', uZeleneS: '+3 points',
      uWell: 'Leisure or fitness facilities', uWellS: '+3 points (5 if the wellness centre is open to non-residents)',
      uWellJ: 'Wellness open to non-residents', uKol: 'Campsite provides collective services', uKolS: 'threshold 24 instead of 20',
      pNext: 'Continue to self-assessment', saved: 'Saved in your browser',
      aTitle: 'Self-assessment', aLead: 'For each criterion choose yes, partly or no and note where the evidence is. Mandatory criteria must be met; optional ones earn points.',
      all: 'All', obvGroup: 'Mandatory criteria', izbGroup: 'Optional criteria', answered: 'answered',
      da: 'Yes', dj: 'Partly', ne: 'No', na: 'N/A', naLong: 'not applicable',
      obv: 'mandatory', izb: 'up to {n} pts', more: 'Requirement and evidence', req: 'Requirement', ev: 'Evidence',
      proof: 'Evidence (e.g. invoice, photo, contract)', aNext: 'See the result', onlyMissing: 'Unanswered only',
      partialNote: 'In this demo “partly” on optional criteria earns half the points; real points depend on sub-criteria in the Decision.',
      rTitle: 'Result', rLead: 'Compliance with mandatory criteria, points from optional criteria and status per area.',
      compliance: 'compliance with mandatory criteria', mandMet: '{a} of {b} mandatory criteria met',
      missingN: 'You are still missing {n} mandatory criteria', missing1: 'You are still missing 1 mandatory criterion', missing0: 'All mandatory criteria are met',
      missingTxt: 'Without them the EU Ecolabel cannot be awarded. A step-by-step plan is ready.',
      okTxt: 'Check the points from optional criteria too.',
      pointsT: 'Points from optional criteria', threshold: 'threshold {n}', pointsOf: '{a} of the required {b} points',
      pointsShort: '{n} points missing', pointsOk: 'Points threshold reached',
      areasT: 'By area', aG: 'fine', aY: 'partly or unanswered', aR: 'mandatory criterion not met',
      areaLine: 'mandatory {a}/{b} · points {p}', areaPts: 'optional only · points {p}', fastest: 'Fastest route to the threshold:', toPlan: 'See what’s missing', pdfPlan: 'Download plan (PDF)',
      unanswered: '{n} criteria not answered yet',
      fTitle: 'What am I missing', fLead: 'Steps ranked by effort and cost: mandatory criteria first, then the cheapest route to the points threshold.',
      fMand: 'Mandatory', fOpt: 'For points', fDiff: 'effort', fCost: 'cost', fCrit: 'criterion {n}',
      fNone: 'No open steps. Next: apply to the EU Ecolabel competent body.',
      fGain: '+{n} pts', fEmpty: 'Complete the self-assessment first.',
      aiTitle: 'AI assistant', aiLead: 'Ask about the criteria. Answers come only from the EU Ecolabel criteria, with the criterion number.',
      aiName: 'EU Ecolabel assistant', aiOn: 'AI (Claude) · answers from the criteria', aiOff: 'Answers from the criteria (no AI)',
      aiChecking: 'checking…', aiHello: 'Hello! Ask me anything about the EU Ecolabel criteria for tourist accommodation, e.g. how to prove renewable energy or how many points you need.',
      aiPh: 'Type a question…', aiNote: 'The conversation is not stored. Do not enter personal data.',
      aiSuggest: 'Example questions', aiFallback: 'answer from the criteria', aiFrom: 'Criteria:', aiSend: 'Send',
      aiNoMatch: 'I could not find an answer in the criteria. Please check the official text of Decision (EU) 2017/175 or contact the EU Ecolabel competent body.',
      sugg: ['How do I prove energy from renewable sources?', 'How many points do apartments without breakfast need?', 'May a shower have a flow of 10 l/min?', 'Do I have to change towels every day?', 'What do I need for staff training?'],
      dTitle: 'Document generator', dLead: 'Templates filled with your property data. Download them as PDF and refine.',
      dPol: 'Environmental policy', dPolS: 'criterion 1 · energy, water, waste, targets',
      dPlan: 'Consumption monitoring plan', dPlanS: 'criterion 5 · energy, water, waste, chemicals',
      dFali: '“What’s missing” plan', dFaliS: 'steps to the EU Ecolabel, from your self-assessment',
      dTargets: 'Reduction targets in 2 years (%)', dE: 'energy per guest-night', dV: 'water per guest-night', dO: 'waste per guest-night',
      dDownload: 'Download PDF', dLoading: 'Creating PDF…', dDone: 'PDF downloaded', dDemo: 'Template from the EcoGreenLodge demo (MangAI). Check against the official text of Decision (EU) 2017/175 before use.',
      mTitle: 'Monitoring after certification', mLead: 'Monthly consumption entry. The chart shows the trend per guest-night and warns when a month deviates more than 20% from the average of previous months.',
      mMonth: 'Month', mE: 'Electricity (kWh)', mV: 'Water (m³)', mO: 'Waste (kg)', mN: 'Guest-nights', mAdd: 'Add month',
      mDemo: 'Load demo data', mClear: 'Clear entries', mNone: 'No entries yet. Load demo data or add a month.',
      mWarn: '{m}: {k} per guest-night {d}% above the average of previous months ({v} vs {a}). Check for a leak or fault.',
      mOk: 'No deviations above 20%.', mAvg: 'average', mPer: 'per guest-night',
      kE: 'electricity', kV: 'water', kO: 'waste', uE: 'kWh', uV: 'm³', uO: 'kg', del: 'Delete',
      exName: 'Maslina Apartments', exLoc: 'Makarska', exOdg: 'Ivana Horvat',
      exDone: 'Sample filled in: apartments, 6 units. The result is ready.',
      polTitle: 'Environmental policy', planTitle: 'Consumption monitoring plan', faliTitle: 'Plan to the EU Ecolabel – what is missing',
      months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    }
  };
  function t(k, vars) {
    var s = (T[S.lang] && T[S.lang][k] !== undefined) ? T[S.lang][k] : T.hr[k];
    if (typeof s === 'string' && vars) Object.keys(vars).forEach(function (v) { s = s.split('{' + v + '}').join(vars[v]); });
    return s;
  }

  /* ---------------- pomoćno ---------------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(n, d) { return Number(n).toLocaleString(S.lang === 'en' ? 'en-GB' : 'hr-HR', { maximumFractionDigits: d == null ? 1 : d, minimumFractionDigits: 0 }); }
  function L(o) { return o ? (o[S.lang] || o.hr) : ''; }
  function load() {
    var d = null;
    try { d = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { d = null; }
    d = d || {};
    d.lang = d.lang === 'en' ? 'en' : 'hr';
    d.profil = d.profil || { vrsta: 'apartmani', naziv: '', jedinice: '', lokacija: '', sezona: 'ljeto', odg: '', hrana: false, zelene: false, wellness: false, wellnessJ: false, kolektivne: false };
    d.odg = d.odg || {};
    d.mj = d.mj || [];
    d.ciljevi = d.ciljevi || { e: 10, v: 10, o: 15 };
    return d;
  }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) { /* privatni način rada */ } }
  function toast(msg) {
    var box = $('#toasts'); var el = document.createElement('div');
    el.className = 'mk-toast'; el.textContent = msg; box.appendChild(el);
    setTimeout(function () { el.remove(); }, 2600);
  }
  function announce(msg) { var a = $('#announce'); a.textContent = ''; setTimeout(function () { a.textContent = msg; }, 30); }
  function crit(id) { return KB.kriteriji.filter(function (c) { return c.id === id; })[0]; }

  /* ---------------- izračun ---------------- */
  function applies(c) {
    return !(c.id === 17 && !S.profil.hrana); // kriterij 17 vrijedi samo uz usluge hrane
  }
  function prag() {
    var p = KB.prag, pr = S.profil;
    var base = pr.vrsta === 'kamp' ? (pr.kolektivne ? p.kamp_kolektivne : p.kamp) : p.smjestaj;
    var extra = (pr.hrana ? p.hrana : 0) + (pr.zelene ? p.zelene : 0) + (pr.wellness ? (pr.wellnessJ ? p.wellness_javni : p.wellness) : 0);
    return { base: base, extra: extra, total: base + extra };
  }
  function ans(c) {
    if (c.obv && !applies(c)) return 'na';
    return (S.odg[c.id] && S.odg[c.id].v) || '';
  }
  function compute() {
    var mand = KB.kriteriji.filter(function (c) { return c.obv; });
    var opt = KB.kriteriji.filter(function (c) { return !c.obv; });
    var met = 0, missing = [], unans = 0, pts = 0;
    mand.forEach(function (c) {
      var a = ans(c);
      if (a === 'da' || a === 'na') met++; else missing.push(c);
      if (!a) unans++;
    });
    opt.forEach(function (c) {
      var a = ans(c);
      if (a === 'da') pts += c.bod; else if (a === 'dj') pts += c.bod / 2;
      if (!a) unans++;
    });
    var areas = {};
    Object.keys(KB.podrucja).forEach(function (k) { areas[k] = { mand: 0, met: 0, bad: 0, open: 0, pts: 0, max: 0 }; });
    KB.kriteriji.forEach(function (c) {
      var A = areas[c.pod], a = ans(c);
      if (c.obv) { A.mand++; if (a === 'da' || a === 'na') A.met++; else if (a === 'ne') A.bad++; else A.open++; }
      else { A.max += c.bod; if (a === 'da') A.pts += c.bod; else if (a === 'dj') { A.pts += c.bod / 2; A.open++; } else if (!a) A.open++; }
    });
    Object.keys(areas).forEach(function (k) {
      var A = areas[k];
      A.light = A.bad > 0 || (A.mand && A.met < A.mand && A.open === 0) ? 'r' : ((A.mand && A.met < A.mand) || (!A.mand && A.pts === 0) ? 'y' : 'g');
    });
    var p = prag();
    return { mandN: mand.length, met: met, missing: missing, unans: unans, pts: Math.round(pts * 100) / 100, prag: p, areas: areas, pct: Math.round(met / mand.length * 100) };
  }
  function plan() {
    var r = compute(), steps = [];
    r.missing.forEach(function (c) { steps.push({ c: c, obv: true, gain: 0 }); });
    steps.sort(function (a, b) { return (a.c.tez + a.c.tro) - (b.c.tez + b.c.tro) || a.c.id - b.c.id; });
    var need = Math.max(0, r.prag.total - r.pts);
    var cands = KB.kriteriji.filter(function (c) { return !c.obv && ans(c) !== 'da'; }).map(function (c) {
      var gain = ans(c) === 'dj' ? c.bod / 2 : c.bod;
      return { c: c, obv: false, gain: gain, score: (c.tez + c.tro) / gain };
    }).sort(function (a, b) { return a.score - b.score || b.gain - a.gain; });
    var got = 0, opt = [];
    for (var i = 0; i < cands.length && got < need; i++) {
      if ((cands[i].c.id === 41 || cands[i].c.id === 47) && S.profil.vrsta === 'apartmani') continue; // bazen
      if ((cands[i].c.id === 65 || cands[i].c.id === 53) && !S.profil.hrana) continue; // samo uz usluge hrane i pića
      opt.push(cands[i]); got += cands[i].gain;
    }
    opt.sort(function (a, b) { return (a.c.tez + a.c.tro) - (b.c.tez + b.c.tro) || b.gain - a.gain; });
    return { r: r, steps: steps.concat(opt), need: need };
  }

  /* ---------------- navigacija ---------------- */
  var ORDER = ['profil', 'procjena', 'rezultat', 'fali', 'ai', 'dokumenti', 'pracenje'];
  function renderTabs() {
    var r = KB ? compute() : null;
    $('#tabs').innerHTML = ORDER.map(function (k, i) {
      var dot = (k === 'fali' && r && r.missing.length) ? '<span class="dot" aria-hidden="true"></span>' : '';
      return '<button class="tab" role="tab" type="button" data-go="' + k + '" aria-selected="' + (current === k) + '"><i>' + (i + 1) + '</i>' + esc(t('tabs')[k]) + dot + '</button>';
    }).join('');
  }
  function go(k, noScroll) {
    current = k;
    $$('[data-panel]').forEach(function (p) { p.hidden = (k === 'uvod') ? p.dataset.panel !== 'uvod' : p.dataset.panel !== k; });
    if (k !== 'uvod') render(k);
    renderTabs();
    if (!noScroll) window.scrollTo({ top: 0, behavior: 'smooth' });
    try { history.replaceState(null, '', k === 'uvod' ? location.pathname : '#' + k); } catch (e) { /* */ }
  }
  function render(k) {
    ({ profil: rProfil, procjena: rProcjena, rezultat: rRezultat, fali: rFali, ai: rAi, dokumenti: rDok, pracenje: rPracenje })[k]();
  }
  function staticTexts() {
    document.documentElement.lang = S.lang;
    $$('[data-t]').forEach(function (el) { el.textContent = t(el.dataset.t); });
    $$('[data-t-html]').forEach(function (el) { el.innerHTML = t(el.dataset.tHtml); });
    $$('[data-lang]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.lang === S.lang)); });
    $('#how').innerHTML = t('how').map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('');
    $('#facts').innerHTML = t('facts').map(function (f) { return '<div class="fact"><b>' + f[0] + '</b><span>' + esc(f[1]) + '</span></div>'; }).join('');
    $('#src-line').textContent = t('srcLine');
    $('#foot-src').innerHTML = esc(t('footSrc')) + ' <a href="' + KB.izvor.url + '" rel="noopener" target="_blank">EUR-Lex</a>';
  }

  /* ---------------- 1. profil ---------------- */
  var ICON = {
    hotel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 21V5a1 1 0 011-1h9a1 1 0 011 1v16M15 9h4a1 1 0 011 1v11M3 21h18M8 8h3M8 12h3M8 16h3"/></svg>',
    kamp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 20L12 5l9 15H3zM12 5v15M9 20l3-5 3 5"/></svg>',
    apartmani: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 11l9-7 9 7M5 10v10h14V10M10 20v-5h4v5"/></svg>'
  };
  function rProfil() {
    var p = S.profil;
    var el = $('#p-profil');
    el.innerHTML = '<div class="panel__head"><div><h2>' + esc(t('pTitle')) + '</h2><p>' + esc(t('pLead')) + '</p></div></div>' +
      '<form class="card" id="f-profil" novalidate>' +
      '<fieldset style="border:0;padding:0;margin:0 0 14px"><legend class="field"><span>' + esc(t('pVrsta')) + '</span></legend><div class="choice" style="margin-top:6px">' +
      ['hotel', 'kamp', 'apartmani'].map(function (v) { return '<label><input type="radio" name="vrsta" value="' + v + '"' + (p.vrsta === v ? ' checked' : '') + '><span>' + ICON[v] + esc(t('vrste')[v]) + '</span></label>'; }).join('') +
      '</div></fieldset>' +
      '<div class="grid2">' +
      '<label class="field"><span>' + esc(t('pNaziv')) + '</span><input class="mk-input" name="naziv" value="' + esc(p.naziv) + '" autocomplete="organization"></label>' +
      '<label class="field"><span>' + esc(t('pJedinice')) + '</span><input class="mk-input" name="jedinice" type="number" min="1" inputmode="numeric" value="' + esc(p.jedinice) + '"><small>' + esc(t('pJedHint')) + '</small></label>' +
      '<label class="field"><span>' + esc(t('pLokacija')) + '</span><input class="mk-input" name="lokacija" value="' + esc(p.lokacija) + '"></label>' +
      '<label class="field"><span>' + esc(t('pSezona')) + '</span><select class="mk-input" name="sezona">' + Object.keys(t('sezone')).map(function (s) { return '<option value="' + s + '"' + (p.sezona === s ? ' selected' : '') + '>' + esc(t('sezone')[s]) + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>' + esc(t('pOdg')) + '</span><input class="mk-input" name="odg" value="' + esc(p.odg) + '" autocomplete="name"></label>' +
      '</div>' +
      '<div class="field" style="margin-top:16px"><span>' + esc(t('pUsluge')) + '</span><div class="checks">' +
      chk('hrana', t('uHrana'), t('uHranaS')) + chk('zelene', t('uZelene'), t('uZeleneS')) + chk('wellness', t('uWell'), t('uWellS')) +
      (p.wellness ? chk('wellnessJ', t('uWellJ'), '') : '') + (p.vrsta === 'kamp' ? chk('kolektivne', t('uKol'), t('uKolS')) : '') +
      '</div></div>' +
      '<div class="form-foot"><span class="note" id="prag-note"></span><button class="mk-btn mk-btn--primary" type="button" data-go="procjena">' + esc(t('pNext')) + ' →</button></div>' +
      '</form>';
    function chk(k, a, b) { return '<label class="check"><input type="checkbox" name="' + k + '"' + (p[k] ? ' checked' : '') + '><span>' + esc(a) + (b ? '<small>' + esc(b) + '</small>' : '') + '</span></label>'; }
    var f = $('#f-profil');
    function upd() { var pr = prag(); $('#prag-note').textContent = (S.lang === 'en' ? 'Points threshold: ' : 'Prag bodova: ') + pr.total + (pr.extra ? ' (' + pr.base + ' + ' + pr.extra + ')' : ''); }
    f.addEventListener('input', function (e) {
      var n = e.target.name; if (!n) return;
      p[n] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      save(); upd();
      if (n === 'wellness' || n === 'vrsta') rProfil();
    });
    upd();
  }

  /* ---------------- 2. samoprocjena ---------------- */
  function rProcjena() {
    var el = $('#p-procjena');
    var counts = {};
    var areas = Object.keys(KB.podrucja);
    var r = compute();
    var total = KB.kriteriji.length, done = total - r.unans;
    var chips = '<button class="chip" type="button" data-f="sve" aria-pressed="' + (assessFilter === 'sve') + '">' + esc(t('all')) + ' <em>' + total + '</em></button>' +
      areas.map(function (a) { var n = KB.kriteriji.filter(function (c) { return c.pod === a; }).length; return '<button class="chip" type="button" data-f="' + a + '" aria-pressed="' + (assessFilter === a) + '">' + esc(L(KB.podrucja[a])) + ' <em>' + n + '</em></button>'; }).join('') +
      '<button class="chip" type="button" data-f="open" aria-pressed="' + (assessFilter === 'open') + '">' + esc(t('onlyMissing')) + ' <em>' + r.unans + '</em></button>';
    var list = KB.kriteriji.filter(function (c) {
      if (assessFilter === 'sve') return true;
      if (assessFilter === 'open') return !ans(c);
      return c.pod === assessFilter;
    });
    function group(obv) {
      var g = list.filter(function (c) { return c.obv === obv; });
      if (!g.length) return '';
      return '<div class="group-title"><h3>' + esc(t(obv ? 'obvGroup' : 'izbGroup')) + '</h3><span>' + g.length + '</span></div>' + g.map(card).join('');
    }
    el.innerHTML = '<div class="panel__head"><div><h2>' + esc(t('aTitle')) + '</h2><p>' + esc(t('aLead')) + '</p></div>' +
      '<button class="mk-btn mk-btn--primary" type="button" data-go="rezultat">' + esc(t('aNext')) + ' →</button></div>' +
      '<div class="assess-bar"><div class="chips" role="group">' + chips + '</div>' +
      '<div class="progress-row"><div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + done + '"><i style="width:' + (done / total * 100) + '%"></i></div><span>' + done + ' / ' + total + ' ' + esc(t('answered')) + '</span></div></div>' +
      '<div id="crit-list">' + group(true) + group(false) + '</div>' +
      '<p class="note" style="margin-top:8px">' + esc(t('partialNote')) + '</p>' +
      '<div class="form-foot"><span></span><button class="mk-btn mk-btn--primary" type="button" data-go="rezultat">' + esc(t('aNext')) + ' →</button></div>';
    $$('.chip', el).forEach(function (b) { b.addEventListener('click', function () { assessFilter = b.dataset.f; rProcjena(); }); });
    var listEl = $('#crit-list');
    listEl.addEventListener('change', function (e) {
      var inp = e.target; if (inp.type !== 'radio') return;
      var id = Number(inp.name.slice(2));
      S.odg[id] = S.odg[id] || {}; S.odg[id].v = inp.value; save();
      var cardEl = inp.closest('.crit'); cardEl.className = 'crit is-' + inp.value;
      var rr = compute(), d = KB.kriteriji.length - rr.unans;
      $('.progress i', el).style.width = (d / KB.kriteriji.length * 100) + '%';
      $('.progress-row span', el).textContent = d + ' / ' + KB.kriteriji.length + ' ' + t('answered');
      renderTabs();
    });
    listEl.addEventListener('input', function (e) {
      if (!e.target.dataset.proof) return;
      var id = Number(e.target.dataset.proof); S.odg[id] = S.odg[id] || {}; S.odg[id].dokaz = e.target.value; save();
    });
  }
  function card(c) {
    var a = ans(c), o = S.odg[c.id] || {};
    var forcedNa = c.obv && !applies(c);
    var opts = ['da', 'dj', 'ne'].concat(c.na || forcedNa ? ['na'] : []);
    var seg = '<div class="seg" role="radiogroup" aria-label="' + esc((S.lang === 'en' ? 'Criterion ' : 'Kriterij ') + c.id) + '">' + opts.map(function (v) {
      return '<label><input type="radio" name="c-' + c.id + '" value="' + v + '"' + (a === v ? ' checked' : '') + (forcedNa && v !== 'na' ? ' disabled' : '') + (v === 'na' ? ' title="' + esc(t('naLong')) + '"' : '') + '><span>' + esc(t(v)) + '</span></label>';
    }).join('') + '</div>';
    var badge = c.obv ? '<span class="badge badge--obv">' + esc(t('obv')) + '</span>' : '<span class="badge badge--izb">' + esc(t('izb', { n: num(c.bod) })) + '</span>';
    return '<article class="crit' + (a ? ' is-' + a : '') + '" id="k-' + c.id + '">' +
      '<div class="crit__title"><span class="crit__num">' + c.id + '</span><h4>' + esc(L(c.naziv)) + ' ' + badge + '</h4></div>' + seg +
      '<details><summary>' + esc(t('more')) + '</summary><p><b>' + esc(t('req')) + ':</b> ' + esc(L(c.zahtjev)) + '</p>' + (c.dokaz ? '<p><b>' + esc(t('ev')) + ':</b> ' + esc(L(c.dokaz)) + '</p>' : '') + '</details>' +
      '<div class="crit__proof"><input class="mk-input" data-proof="' + c.id + '" placeholder="' + esc(t('proof')) + '" value="' + esc(o.dokaz || '') + '" aria-label="' + esc(t('proof')) + '"></div>' +
      '</article>';
  }

  /* ---------------- 3. rezultat ---------------- */
  function rRezultat() {
    var r = compute(), el = $('#p-rezultat');
    var C = 2 * Math.PI * 54, off = C * (1 - r.pct / 100);
    var miss = r.missing.length;
    var alertCls = miss ? 'alert--bad' : 'alert--ok';
    var missT = miss === 0 ? t('missing0') : (miss === 1 ? t('missing1') : t('missingN', { n: miss }));
    var pmax = Math.max(r.prag.total * 1.5, r.pts + 4);
    var ptsOk = r.pts >= r.prag.total;
    el.innerHTML = '<div class="panel__head"><div><h2>' + esc(t('rTitle')) + (S.profil.naziv ? ' – ' + esc(S.profil.naziv) : '') + '</h2><p>' + esc(t('rLead')) + '</p></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="mk-btn" type="button" id="r-pdf">' + esc(t('pdfPlan')) + '</button><button class="mk-btn mk-btn--primary" type="button" data-go="fali">' + esc(t('toPlan')) + ' →</button></div></div>' +
      '<div class="score">' +
      '<div class="card"><div class="big"><svg class="ring" viewBox="0 0 132 132" role="img" aria-label="' + r.pct + ' %"><circle class="bg" cx="66" cy="66" r="54"/><circle class="fg" cx="66" cy="66" r="54" stroke-dasharray="' + C + '" stroke-dashoffset="' + off + '"/><text x="66" y="66">' + r.pct + '%</text></svg>' +
      '<div><h3>' + esc(t('mandMet', { a: r.met, b: r.mandN })) + '</h3><p>' + esc(t('compliance')) + (r.unans ? ' · ' + esc(t('unanswered', { n: r.unans })) : '') + '</p></div></div>' +
      '<div class="alert ' + alertCls + '" style="margin-top:14px">' + (miss ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>') +
      '<div><b>' + esc(missT) + '</b>' + esc(miss ? t('missingTxt') : t('okTxt')) + (miss ? '<div style="margin-top:6px">' + r.missing.map(function (c) { return '<button class="cite" type="button" data-crit="' + c.id + '"><b>' + c.id + '</b>' + esc(L(c.naziv)) + '</button>'; }).join(' ') + '</div>' : '') + '</div></div></div>' +
      '<div class="card"><h3 style="font-size:16px">' + esc(t('pointsT')) + '</h3><div class="points">' +
      '<div class="points__bar" role="img" aria-label="' + esc(t('pointsOf', { a: num(r.pts), b: r.prag.total })) + '"><i style="width:' + Math.min(100, r.pts / pmax * 100) + '%"></i><b style="left:' + (r.prag.total / pmax * 100) + '%">' + esc(t('threshold', { n: r.prag.total })) + '</b></div>' +
      '<div class="points__legend"><span><strong style="color:var(--mk-ink);font-size:20px">' + num(r.pts) + '</strong> ' + esc(t('pointsOf', { a: '', b: r.prag.total }).replace(/^\s*/, '')) + '</span></div>' +
      '<div class="alert ' + (ptsOk ? 'alert--ok' : 'alert--warn') + '" style="margin-top:12px"><div><b>' + esc(ptsOk ? t('pointsOk') : t('pointsShort', { n: num(r.prag.total - r.pts) })) + '</b>' + (r.prag.extra ? esc((S.lang === 'en' ? 'Threshold ' : 'Prag ') + r.prag.base + ' + ' + r.prag.extra + (S.lang === 'en' ? ' for extra services.' : ' za dodatne usluge.')) : '') + '</div></div>' +
      (ptsOk ? '' : '<p class="note" style="margin:14px 0 6px">' + esc(t('fastest')) + '</p><div style="display:flex;flex-wrap:wrap;gap:6px">' + plan().steps.filter(function (x) { return !x.obv; }).slice(0, 4).map(function (x) { return '<button class="cite" type="button" data-crit="' + x.c.id + '"><b>+' + num(x.gain) + '</b>' + esc(L(x.c.naziv)) + '</button>'; }).join('') + '</div>') +
      '</div></div></div>' +
      '<h3 style="margin:22px 0 4px;font-size:17px">' + esc(t('areasT')) + '</h3>' +
      '<p class="note"><span class="light light--g" style="display:inline-block;vertical-align:-2px"></span> ' + esc(t('aG')) + ' &nbsp; <span class="light light--y" style="display:inline-block;vertical-align:-2px"></span> ' + esc(t('aY')) + ' &nbsp; <span class="light light--r" style="display:inline-block;vertical-align:-2px"></span> ' + esc(t('aR')) + '</p>' +
      '<div class="areas">' + Object.keys(r.areas).map(function (k) {
        var A = r.areas[k];
        return '<div class="area"><div class="area__top"><span>' + esc(L(KB.podrucja[k])) + '</span><span class="light light--' + A.light + '" role="img" aria-label="' + esc(t(A.light === 'g' ? 'aG' : A.light === 'y' ? 'aY' : 'aR')) + '"></span></div><small>' + esc(A.mand ? t('areaLine', { a: A.met, b: A.mand, p: num(A.pts) + ' / ' + num(A.max) }) : t('areaPts', { p: num(A.pts) + ' / ' + num(A.max) })) + '</small></div>';
      }).join('') + '</div>';
    $('#r-pdf').addEventListener('click', function () { pdfDownload('fali'); });
  }

  /* ---------------- 4. što mi fali ---------------- */
  function meter(n) { var s = ''; for (var i = 1; i <= 3; i++) s += '<s class="' + (i <= n ? 'on' : '') + '"></s>'; return '<i aria-hidden="true">' + s + '</i>'; }
  function rFali() {
    var P = plan(), el = $('#p-fali');
    var answeredAny = Object.keys(S.odg).length > 0;
    var items = P.steps.map(function (s) {
      return '<li class="' + (s.obv ? 'is-obv' : '') + '"><h4>' + esc(s.obv ? L(s.c.korak) : L(s.c.naziv) + ' (' + t('fGain', { n: num(s.gain) }) + ')') + '</h4>' +
        '<p>' + esc(s.obv ? L(s.c.naziv) : L(s.c.zahtjev)) + '</p>' +
        '<div class="meters"><span class="badge ' + (s.obv ? 'badge--obv' : 'badge--izb') + '">' + esc(s.obv ? t('fMand') : t('fOpt')) + '</span>' +
        '<span class="meter">' + esc(t('fDiff')) + ' ' + meter(s.c.tez) + '</span><span class="meter">' + esc(t('fCost')) + ' ' + meter(s.c.tro) + '</span>' +
        '<button class="linkbtn" type="button" data-crit="' + s.c.id + '">' + esc(t('fCrit', { n: s.c.id })) + '</button></div></li>';
    }).join('');
    el.innerHTML = '<div class="panel__head"><div><h2>' + esc(t('fTitle')) + '</h2><p>' + esc(t('fLead')) + '</p></div>' +
      '<button class="mk-btn mk-btn--primary" type="button" id="f-pdf"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>' + esc(t('pdfPlan')) + '</button></div>' +
      (!answeredAny ? '<div class="alert alert--warn"><div><b>' + esc(t('fEmpty')) + '</b></div></div>' :
        (P.steps.length ? '<ol class="todo">' + items + '</ol>' : '<div class="alert alert--ok"><div><b>' + esc(t('fNone')) + '</b></div></div>'));
    $('#f-pdf').addEventListener('click', function () { pdfDownload('fali'); });
  }

  /* ---------------- 5. AI asistent ---------------- */
  var PREP = {
    hr: [
      { q: /obnovljiv|zelen[aeu] (energ|struj)|jamstv|solar|sunčan|fotonapon/, ids: [12, 38, 39, 5],
        a: 'Za električnu energiju iz obnovljivih izvora dokaz ovisi o tome kako je nabavljate:\n- **Nabava od opskrbljivača (kriterij 12, obvezni):** izjava ili ugovor opskrbljivača s udjelom obnovljive energije i popis opskrbljivača zelene tarife; ako koristite jamstva podrijetla, i izjave njihova izdavatelja. Ako nijedan opskrbljivač ne nudi zelenu tarifu, prilažete dokaz o tome.\n- **Bodovi za 100 % obnovljivu tarifu (kriterij 38):** do 4 boda.\n- **Vlastita proizvodnja, npr. sunčana elektrana (kriterij 39):** 1, 3 ili 5 bodova za najmanje 10, 20 ili 50 % godišnje potrošnje.\nUdio energije iz vlastitih obnovljivih izvora bilježite i u praćenju potrošnje (kriterij 5).' },
      { q: /bod|prag|koliko .*treba/, ids: [17],
        a: 'Iz izbornih kriterija turistički smještaj mora skupiti **najmanje 20 bodova**. Prag raste za **3 boda** ako upravitelj pruža usluge hrane, za **3 boda** ako su gostima dostupne zelene površine i za **3 boda** za sadržaje za slobodno vrijeme ili fitness (**5** ako je wellness otvoren i za vanjske goste). Kamp treba 20 bodova, odnosno 24 uz kolektivne usluge.\nApartmani bez doručka i bez tih sadržaja trebaju dakle **20 bodova**, a obvezni kriterij 17 (otpad od hrane) za njih ne vrijedi.' },
      { q: /tuš|slavin|protok|l\/min/, ids: [14, 42],
        a: 'Ne. Prema **kriteriju 14 (obvezni)** prosječni protok slavina i tuševa u kupaonicama smije biti **najviše 8,5 l/min** (kade, kišni i masažni tuševi su izuzeti). Tuš od 10 l/min treba zamijeniti ili mu ugraditi ograničivač protoka.\n**Dokaz:** izjava i mjerenje protoka (mjerač ili kanta i štoperica).\nZa dodatna **2 boda (kriterij 42)** tuševi smiju imati najviše 7 l/min, a slavine 6 l/min.' },
      { q: /ručnik|posteljin|rublj|plaht/, ids: [16],
        a: 'Ne. Prema **kriteriju 16 (obvezni)** posteljina i ručnici mijenjaju se zadano **rjeđe od svakodnevno**, a učestalost određujete u programu djelovanja; češće samo na zahtjev gosta (osim ako propis ili certifikacija traže drukčije).\n**Dokaz:** izjava i dokumentacija o učestalosti promjene, npr. obavijest gostima u kupaonici.' },
      { q: /osoblj|obuk|osposob|zaposlen/, ids: [2],
        a: 'Prema **kriteriju 2 (obvezni)** svo osoblje, uključujući podugovaratelje, osposobljava se o politici zaštite okoliša, EU Ecolabelu i mjerama za energiju, vodu, kemikalije, otpad, prijevoz i informiranje gostiju. **Novo osoblje u roku od 4 tjedna** od početka rada, a svi se osvježavaju **najmanje jednom godišnje**.\n**Dokaz:** izjava, program i sadržaj osposobljavanja te evidencija tko je, o čemu i kada osposobljen.' }
    ],
    en: [
      { q: /renewab|green (energ|electric|tariff)|guarantee|solar|photovolt/, ids: [12, 38, 39, 5],
        a: 'The evidence for renewable electricity depends on how you obtain it:\n- **From a supplier (criterion 12, mandatory):** a supplier declaration or contract showing the renewable share and a list of green-tariff suppliers; for guarantees of origin, the issuer’s declarations. If no supplier offers a green tariff, provide proof of that.\n- **Points for a 100% renewable tariff (criterion 38):** up to 4 points.\n- **On-site generation, e.g. solar (criterion 39):** 1, 3 or 5 points for at least 10, 20 or 50% of annual consumption.\nAlso record the share of on-site renewables in consumption monitoring (criterion 5).' },
      { q: /point|threshold|how many/, ids: [17],
        a: 'Tourist accommodation must collect **at least 20 points** from optional criteria. The threshold rises by **3 points** if management provides food services, **3 points** if green areas are available to guests and **3 points** for leisure or fitness facilities (**5** if the wellness centre is open to non-residents). Campsites need 20 points, or 24 with collective services.\nApartments without breakfast or those facilities therefore need **20 points**, and mandatory criterion 17 (food waste) does not apply to them.' },
      { q: /shower|tap|flow|l\/min/, ids: [14, 42],
        a: 'No. Under **criterion 14 (mandatory)** the average flow of bathroom taps and showers must be **at most 8.5 l/min** (bathtubs, rain and massage showers exempt). A 10 l/min shower needs replacing or a flow limiter.\n**Evidence:** declaration and a flow test (flow meter, or bucket and timer).\nFor an extra **2 points (criterion 42)**, showers may use at most 7 l/min and taps 6 l/min.' },
      { q: /towel|sheet|laundr|bed ?cloth/, ids: [16],
        a: 'No. Under **criterion 16 (mandatory)** sheets and towels are changed by default **less often than daily**, at a frequency set in your action programme; more often only on guest request (unless law or a certification requires otherwise).\n**Evidence:** declaration and documentation of the change frequency, e.g. a bathroom notice for guests.' },
      { q: /staff|train|employee/, ids: [2],
        a: 'Under **criterion 2 (mandatory)** all staff, including subcontracted workers, are trained on the environmental policy, the EU Ecolabel and energy, water, chemicals, waste, transport and guest-information measures. **New staff within 4 weeks** of starting, and everyone updated **at least once a year**.\n**Evidence:** declaration, training programme and content, and records of who was trained, on what and when.' }
    ]
  };
  function normTxt(s) { return String(s || '').toLowerCase().replace(/č|ć/g, 'c').replace(/š/g, 's').replace(/ž/g, 'z').replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function toks(s) { var stop = /^(i|a|u|na|za|je|su|se|da|li|ili|od|do|po|o|s|sa|iz|ne|to|kako|sto|koji|koja|koje|moram|mogu|trebam|treba|smije|smijem|koristiti|koristi|imati|the|and|or|of|to|in|on|for|is|are|do|does|how|what|my|i)$/; return normTxt(s).split(/[^a-z0-9]+/).filter(function (w) { return w.length > 2 && !stop.test(w); }).map(function (w) { return w.slice(0, 5); }); }
  function localSearch(q) {
    var qt = toks(q);
    var nums = (q.match(/\b(\d{1,2})\b/g) || []).map(Number);
    return KB.kriteriji.map(function (c) {
      var hay = toks(c.naziv.hr + ' ' + c.naziv.en).concat(toks(c.naziv.hr + ' ' + c.naziv.en)).concat(toks(c.zahtjev.hr + ' ' + c.zahtjev.en));
      var s = 0; qt.forEach(function (w) { hay.forEach(function (h) { if (h === w) s += 1; }); });
      if (nums.indexOf(c.id) !== -1) s += 5;
      return { c: c, s: s };
    }).filter(function (x) { return x.s > 0; }).sort(function (a, b) { return b.s - a.s; }).filter(function (x, i, arr) { return i === 0 || (i === 1 && x.s >= arr[0].s * 0.6); }).map(function (x) { return x.c; });
  }
  function localAnswer(q) {
    var nq = normTxt(q);
    var prep = PREP[S.lang].filter(function (p) { return p.q.test(nq) || p.q.test(q.toLowerCase()); })[0];
    if (prep) return { reply: prep.a, criteria: prep.ids.slice(0, 3), local: true };
    var hits = localSearch(q);
    if (!hits.length) return { reply: t('aiNoMatch'), criteria: [], local: true };
    var en = S.lang === 'en';
    var txt = hits.map(function (c) {
      return '**' + (en ? 'Criterion ' : 'Kriterij ') + c.id + ' – ' + L(c.naziv) + '** (' + (c.obv ? t('obv') : t('izb', { n: num(c.bod) })) + ')\n' + L(c.zahtjev) + (c.dokaz ? '\n**' + t('ev') + ':** ' + L(c.dokaz) : '');
    }).join('\n\n');
    return { reply: txt, criteria: hits.map(function (c) { return c.id; }), local: true };
  }
  function md(s) {
    s = String(s || '').replace(/\[\[[^\]]*\]\]?/g, '').trim();
    var lines = esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').split('\n');
    var out = '', inUl = false;
    lines.forEach(function (ln) {
      if (/^\s*[-•]\s+/.test(ln)) { if (!inUl) { out += '<ul>'; inUl = true; } out += '<li>' + ln.replace(/^\s*[-•]\s+/, '') + '</li>'; }
      else { if (inUl) { out += '</ul>'; inUl = false; } if (ln.trim()) out += '<p>' + ln + '</p>'; }
    });
    if (inUl) out += '</ul>';
    return out;
  }
  function rAi() {
    var el = $('#p-ai');
    el.innerHTML = '<div class="panel__head"><div><h2>' + esc(t('aiTitle')) + '</h2><p>' + esc(t('aiLead')) + '</p></div></div>' +
      '<div class="chat-wrap"><div class="mk-chat"><div class="mk-chat__head"><span class="mk-chat__avatar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 19c0-8 5-13 14-13-1 8-5 13-12 13"/></svg></span><div><b>' + esc(t('aiName')) + '</b><small class="status' + (aiOnline ? ' is-ai' : '') + '" id="ai-status">' + esc(aiOnline === null ? t('aiChecking') : (aiOnline ? t('aiOn') : t('aiOff'))) + '</small></div></div>' +
      '<div class="mk-chat__thread" id="thread" aria-live="polite" tabindex="0"></div>' +
      '<div class="mk-composer"><form id="chat-form"><textarea id="chat-in" rows="1" maxlength="400" placeholder="' + esc(t('aiPh')) + '" aria-label="' + esc(t('aiPh')) + '"></textarea><button type="submit" aria-label="' + esc(t('aiSend')) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></form><p>' + esc(t('aiNote')) + '</p></div></div>' +
      '<div class="suggest"><h3>' + esc(t('aiSuggest')) + '</h3>' + t('sugg').map(function (s) { return '<button type="button" data-q="' + esc(s) + '">' + esc(s) + '</button>'; }).join('') + '</div></div>';
    var th = $('#thread');
    if (!chatLog.length) addBot({ reply: t('aiHello'), criteria: [] }, true);
    else chatLog.forEach(function (m) { if (m.role === 'user') addUser(m.content, true); else addBot(m.data, true); });
    $('#chat-form').addEventListener('submit', function (e) { e.preventDefault(); ask($('#chat-in').value); });
    $('#chat-in').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(this.value); } });
    $$('.suggest button', el).forEach(function (b) { b.addEventListener('click', function () { ask(b.dataset.q); }); });
    function addUser(txt, replay) { var d = document.createElement('div'); d.className = 'mk-msg mk-msg--user'; d.textContent = txt; th.appendChild(d); th.scrollTop = th.scrollHeight; if (!replay) chatLog.push({ role: 'user', content: txt }); }
    function addBot(data, replay) {
      var d = document.createElement('div'); d.className = 'mk-msg mk-msg--bot';
      var meta = '';
      if (data.criteria && data.criteria.length) meta += '<span>' + esc(t('aiFrom')) + '</span>' + data.criteria.map(function (id) { var c = crit(id); return c ? '<button class="cite" type="button" data-crit="' + id + '"><b>' + id + '</b>' + esc(L(c.naziv)) + '</button>' : ''; }).join('');
      if (data.local) meta += '<span>· ' + esc(t('aiFallback')) + '</span>';
      d.innerHTML = '<div class="mk-msg__body">' + md(data.reply) + '</div>' + (meta ? '<div class="mk-msg__meta">' + meta + '</div>' : '');
      th.appendChild(d); th.scrollTop = th.scrollHeight;
      if (!replay && data !== null) chatLog.push({ role: 'assistant', content: data.reply, data: data });
    }
    function ask(q) {
      q = String(q || '').trim(); if (!q) return;
      $('#chat-in').value = '';
      addUser(q);
      var typing = document.createElement('div'); typing.className = 'mk-typing'; typing.innerHTML = '<i></i><i></i><i></i>'; th.appendChild(typing); th.scrollTop = th.scrollHeight;
      var msgs = chatLog.filter(function (m) { return m.content; }).slice(-6).map(function (m) { return { role: m.role, content: m.content }; });
      var done = function (data) { typing.remove(); addBot(data); };
      if (aiOnline === false) { setTimeout(function () { done(localAnswer(q)); }, 450); return; }
      var ctl = window.AbortController ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 20000);
      fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: msgs, lang: S.lang }), signal: ctl ? ctl.signal : undefined })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (data) { clearTimeout(timer); if (!data || !data.reply) throw new Error('empty'); setStatus(true); done({ reply: data.reply, criteria: data.criteria || [] }); })
        .catch(function () { clearTimeout(timer); setStatus(false); done(localAnswer(q)); });
    }
  }
  function setStatus(on) { aiOnline = on; var s = $('#ai-status'); if (s) { s.textContent = on ? t('aiOn') : t('aiOff'); s.classList.toggle('is-ai', on); } }
  function checkAi() {
    fetch(API, { method: 'GET' }).then(function (r) { return r.ok ? r.json() : { configured: false }; })
      .then(function (d) { setStatus(Boolean(d && d.configured)); }).catch(function () { setStatus(false); });
  }

  /* ---------------- 6. dokumenti ---------------- */
  function today() { var d = new Date(); return S.lang === 'en' ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear() + '.'; }
  function propName() { return S.profil.naziv || (S.lang === 'en' ? '[property name]' : '[naziv objekta]'); }
  function docModel(kind) {
    var en = S.lang === 'en', p = S.profil, c = S.ciljevi;
    var who = p.odg || (en ? '[responsible person]' : '[odgovorna osoba]');
    var place = p.lokacija || (en ? '[location]' : '[mjesto]');
    var vrsta = t('vrste')[p.vrsta] || '';
    var head = { title: '', sub: propName() + ' · ' + vrsta + (p.jedinice ? ' · ' + p.jedinice + (en ? ' units' : ' jedinica') : '') + ' · ' + place + ' · ' + today(), blocks: [] };
    var B = head.blocks;
    if (kind === 'politika') {
      head.title = t('polTitle');
      if (en) {
        B.push({ p: propName() + ' is committed to reducing its environmental impact and to meeting the EU Ecolabel criteria for tourist accommodation (Decision (EU) 2017/175, criterion 1). This policy covers energy, water and waste and is available to guests and staff.' });
        B.push({ h: '1. Our commitments' }, { ul: ['Use energy efficiently and increase the share of renewable electricity (criteria 6–13, 38–40).', 'Save water: fittings at most 8.5 l/min and laundry reduction (criteria 14–16).', 'Prevent and separate waste, avoid single-use items (criteria 17–19).', 'Choose ecolabelled detergents and avoid pesticides where possible (criteria 54–55, 66).', 'Inform guests and promote sustainable transport (criteria 3, 21).'] });
        B.push({ h: '2. Targets for the next 2 years' }, { table: { head: ['Indicator', 'Target', 'How we measure'], rows: [['Electricity per guest-night', '−' + c.e + ' %', 'monthly meter reading'], ['Water per guest-night', '−' + c.v + ' %', 'monthly water bill'], ['Waste per guest-night', '−' + c.o + ' %', 'weighing / municipal records']] } });
        B.push({ h: '3. Action programme and evaluation' }, { p: 'We set an action programme with targets at least every 2 years and carry out an internal evaluation every year, with corrective actions. Guest feedback (questionnaire and complaints) is taken into account.' });
        B.push({ h: '4. Responsibilities and training' }, { p: 'Responsible person: ' + who + '. All staff are trained on this policy within 4 weeks of starting and at least once a year (criterion 2).' });
        B.push({ sign: [who, place + ', ' + today()] });
      } else {
        B.push({ p: propName() + ' obvezuje se smanjivati utjecaj na okoliš i ispunjavati kriterije EU Ecolabela za turistički smještaj (Odluka (EU) 2017/175, kriterij 1). Politika obuhvaća energiju, vodu i otpad i dostupna je gostima i osoblju.' });
        B.push({ h: '1. Naše obveze' }, { ul: ['Učinkovito koristimo energiju i povećavamo udio električne energije iz obnovljivih izvora (kriteriji 6–13, 38–40).', 'Štedimo vodu: armatura najviše 8,5 l/min i manje pranja rublja (kriteriji 14–16).', 'Sprječavamo i odvajamo otpad te izbjegavamo jednokratne predmete (kriteriji 17–19).', 'Biramo sredstva za čišćenje s oznakom za okoliš i izbjegavamo pesticide (kriteriji 54–55, 66).', 'Informiramo goste i promičemo održivi prijevoz (kriteriji 3, 21).'] });
        B.push({ h: '2. Ciljevi za sljedeće 2 godine' }, { table: { head: ['Pokazatelj', 'Cilj', 'Kako mjerimo'], rows: [['Struja po noćenju', '−' + c.e + ' %', 'mjesečno očitanje brojila'], ['Voda po noćenju', '−' + c.v + ' %', 'mjesečni račun za vodu'], ['Otpad po noćenju', '−' + c.o + ' %', 'vaganje / evidencija komunalca']] } });
        B.push({ h: '3. Program djelovanja i evaluacija' }, { p: 'Program djelovanja s ciljevima donosimo najmanje svake 2 godine, a internu evaluaciju s korektivnim mjerama provodimo svake godine. U obzir uzimamo povratne informacije gostiju (upitnik i pritužbe).' });
        B.push({ h: '4. Odgovornosti i osposobljavanje' }, { p: 'Odgovorna osoba: ' + who + '. Svo osoblje upoznaje se s ovom politikom u roku od 4 tjedna od početka rada i najmanje jednom godišnje (kriterij 2).' });
        B.push({ sign: [who, place + ', ' + today()] });
      }
    } else if (kind === 'plan') {
      head.title = t('planTitle');
      var base = baseline();
      B.push({ p: en ? 'This plan describes how ' + propName() + ' collects consumption data monthly, as required by criterion 5 of Decision (EU) 2017/175, and how deviations are handled.' : 'Plan opisuje kako ' + propName() + ' mjesečno prikuplja podatke o potrošnji, kako traži kriterij 5 Odluke (EU) 2017/175, i što radi kad potrošnja odstupi.' });
      B.push({ h: en ? '1. Indicators' : '1. Pokazatelji' }, { table: { head: en ? ['Indicator', 'Source', 'Frequency', 'Baseline'] : ['Pokazatelj', 'Izvor podataka', 'Učestalost', 'Početno stanje'], rows: [
        [en ? 'Electricity (kWh per guest-night)' : 'Struja (kWh po noćenju)', en ? 'meter / bill' : 'brojilo / račun', en ? 'monthly' : 'mjesečno', base.e],
        [en ? 'Share of on-site renewables (%)' : 'Udio vlastitih obnovljivih izvora (%)', en ? 'inverter / bill' : 'izmjenjivač / račun', en ? 'monthly' : 'mjesečno', '—'],
        [en ? 'Water (m³ per guest-night, incl. irrigation)' : 'Voda (m³ po noćenju, s navodnjavanjem)', en ? 'water meter' : 'vodomjer', en ? 'monthly' : 'mjesečno', base.v],
        [en ? 'Waste (kg per guest-night; food waste separately)' : 'Otpad (kg po noćenju; otpad od hrane zasebno)', en ? 'weighing' : 'vaganje', en ? 'monthly' : 'mjesečno', base.o],
        [en ? 'Chemicals (kg or l purchased)' : 'Kemikalije (kg ili l nabavljeno)', en ? 'purchase invoices' : 'računi nabave', en ? 'yearly' : 'godišnje', '—']] } });
      B.push({ h: en ? '2. Warning threshold' : '2. Prag upozorenja' }, { p: en ? 'If a month is more than 20% above the average of previous months per guest-night, the responsible person checks for leaks or faults within 7 days and records the finding in the maintenance register (criterion 4).' : 'Ako je mjesec po noćenju više od 20 % iznad prosjeka prethodnih mjeseci, odgovorna osoba u roku od 7 dana provjerava curenje ili kvar i nalaz upisuje u registar održavanja (kriterij 4).' });
      B.push({ h: en ? '3. Reporting' : '3. Izvještavanje' }, { p: en ? 'A data summary is attached to the internal evaluation report within 2 years of the application and every 2 years after that. Responsible person: ' + who + '.' : 'Sažetak podataka prilaže se izvješću o internoj evaluaciji u roku od 2 godine od prijave i zatim svake 2 godine. Odgovorna osoba: ' + who + '.' });
      B.push({ sign: [who, place + ', ' + today()] });
    } else {
      head.title = t('faliTitle');
      var P = plan(), r = P.r;
      B.push({ p: (en ? 'Self-assessment result: ' : 'Rezultat samoprocjene: ') + t('mandMet', { a: r.met, b: r.mandN }) + ' (' + r.pct + ' %). ' + t('pointsOf', { a: num(r.pts), b: r.prag.total }) + '.' });
      var mand = P.steps.filter(function (s) { return s.obv; }), opt = P.steps.filter(function (s) { return !s.obv; });
      if (mand.length) B.push({ h: (en ? '1. Mandatory criteria to meet (' : '1. Obvezni kriteriji koje treba ispuniti (') + mand.length + ')' }, { table: { head: en ? ['#', 'Step', 'Criterion', 'Evidence'] : ['#', 'Korak', 'Kriterij', 'Dokaz'], rows: mand.map(function (s, i) { return [String(i + 1), L(s.c.korak), s.c.id + ' ' + L(s.c.naziv), L(s.c.dokaz)]; }) } });
      if (opt.length) B.push({ h: (en ? '2. Cheapest route to the points threshold (missing ' : '2. Najjeftiniji put do praga bodova (nedostaje ') + num(P.need) + ')' }, { table: { head: en ? ['#', 'Criterion', 'Points', 'Effort / cost'] : ['#', 'Kriterij', 'Bodovi', 'Težina / trošak'], rows: opt.map(function (s, i) { return [String(i + 1), s.c.id + ' ' + L(s.c.naziv), '+' + num(s.gain), s.c.tez + ' / ' + s.c.tro + ' (1–3)']; }) } });
      if (!P.steps.length) B.push({ p: t('fNone') });
      B.push({ p: en ? 'Next: prepare the evidence, then apply to the EU Ecolabel competent body.' : 'Sljedeće: pripremite dokaze i podnesite prijavu nadležnom tijelu za EU Ecolabel.' });
    }
    return head;
  }
  function baseline() {
    var m = S.mj.filter(function (x) { return x.n > 0; });
    if (!m.length) return { e: '—', v: '—', o: '—' };
    var s = { e: 0, v: 0, o: 0, n: 0 }; m.forEach(function (x) { s.e += +x.e; s.v += +x.v; s.o += +x.o; s.n += +x.n; });
    return { e: num(s.e / s.n, 1) + ' kWh', v: num(s.v / s.n, 3) + ' m³', o: num(s.o / s.n, 2) + ' kg' };
  }
  function docHtml(m) {
    return '<div class="paper"><div class="paper__band"></div><h3>' + esc(m.title) + '</h3><p class="sub">' + esc(m.sub) + '</p>' + m.blocks.map(function (b) {
      if (b.h) return '<h4>' + esc(b.h) + '</h4>';
      if (b.p) return '<p>' + esc(b.p) + '</p>';
      if (b.ul) return '<ul>' + b.ul.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
      if (b.table) return '<table><thead><tr>' + b.table.head.map(function (x) { return '<th>' + esc(x) + '</th>'; }).join('') + '</tr></thead><tbody>' + b.table.rows.map(function (r) { return '<tr>' + r.map(function (x) { return '<td>' + esc(x) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
      if (b.sign) return '<p style="margin-top:22px">' + esc(b.sign[1]) + '<br><br>______________________<br>' + esc(b.sign[0]) + '</p>';
      return '';
    }).join('') + '<p class="wm">' + esc(t('dDemo')) + '</p></div>';
  }
  function rDok() {
    var el = $('#p-dokumenti');
    var pick = [['politika', t('dPol'), t('dPolS')], ['plan', t('dPlan'), t('dPlanS')], ['fali', t('dFali'), t('dFaliS')]];
    el.innerHTML = '<div class="panel__head"><div><h2>' + esc(t('dTitle')) + '</h2><p>' + esc(t('dLead')) + '</p></div></div>' +
      '<div class="docs"><div class="doc-pick">' + pick.map(function (d) { return '<button type="button" data-doc="' + d[0] + '" aria-pressed="' + (docSel === d[0]) + '"><b>' + esc(d[1]) + '</b><small>' + esc(d[2]) + '</small></button>'; }).join('') +
      (docSel === 'politika' ? '<div class="card" style="padding:14px"><div class="field"><span>' + esc(t('dTargets')) + '</span></div><div class="grid3" style="gap:8px;margin-top:6px">' +
        [['e', t('dE')], ['v', t('dV')], ['o', t('dO')]].map(function (x) { return '<label class="field"><small>' + esc(x[1]) + '</small><input class="mk-input" type="number" min="0" max="80" data-cilj="' + x[0] + '" value="' + esc(S.ciljevi[x[0]]) + '"></label>'; }).join('') + '</div></div>' : '') +
      '<button class="mk-btn mk-btn--primary" type="button" id="d-pdf"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>' + esc(t('dDownload')) + '</button>' +
      (!S.profil.naziv ? '<p class="note">' + (S.lang === 'en' ? 'Tip: fill in the profile so the template uses your property name.' : 'Savjet: ispunite profil da predložak koristi naziv vašeg objekta.') + ' <button class="linkbtn" type="button" data-go="profil">' + esc(t('tabs').profil) + '</button></p>' : '') +
      '</div><div id="doc-prev">' + docHtml(docModel(docSel)) + '</div></div>';
    $$('[data-doc]', el).forEach(function (b) { b.addEventListener('click', function () { docSel = b.dataset.doc; rDok(); }); });
    $$('[data-cilj]', el).forEach(function (i) { i.addEventListener('input', function () { S.ciljevi[i.dataset.cilj] = Math.max(0, Math.min(80, Number(i.value) || 0)); save(); $('#doc-prev').innerHTML = docHtml(docModel(docSel)); }); });
    $('#d-pdf').addEventListener('click', function () { pdfDownload(docSel); });
  }

  /* PDF: jsPDF (MIT) + Geist (SIL OFL) radi hrvatskih znakova; učitava se tek na klik */
  var pdfLibs = null;
  function loadScript(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
  function libs() { if (!pdfLibs) pdfLibs = Promise.all([loadScript('vendor/jspdf.umd.min.js'), loadScript('vendor/geist-pdf.js')]); return pdfLibs; }
  function slug(s) { return normTxt(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60); }
  function pdfDownload(kind) {
    toast(t('dLoading'));
    libs().then(function () {
      var m = docModel(kind);
      var J = window.jspdf.jsPDF, doc = new J({ unit: 'mm', format: 'a4' });
      doc.addFileToVFS('Geist-Regular.ttf', window.EGL_FONTS.regular); doc.addFont('Geist-Regular.ttf', 'Geist', 'normal');
      doc.addFileToVFS('Geist-SemiBold.ttf', window.EGL_FONTS.semibold); doc.addFont('Geist-SemiBold.ttf', 'Geist', 'bold');
      var W = 210, H = 297, ML = 20, MR = 20, TW = W - ML - MR, y = 0;
      var green = [45, 91, 79], ink = [19, 35, 29], soft = [79, 96, 88], line = [219, 227, 217];
      function band() {
        doc.setFillColor(18, 51, 42); doc.rect(0, 0, W, 14, 'F'); doc.setFillColor(143, 209, 106); doc.rect(0, 14, W, 1.2, 'F');
        doc.setFont('Geist', 'bold'); doc.setFontSize(10); doc.setTextColor(255, 255, 255); doc.text('EcoGreenLodge', ML, 9.2);
        doc.setFont('Geist', 'normal'); doc.setFontSize(7.5); doc.setTextColor(200, 220, 208);
        doc.text(S.lang === 'en' ? 'Demo built by MangAI – not an official product of Altus savjetovanje or the European Commission' : 'Ogledni primjer (MangAI) – nije službeni proizvod Altus savjetovanja ni Europske komisije', W - MR, 9.2, { align: 'right' });
        y = 28;
      }
      function foot(n) {
        doc.setDrawColor(line[0], line[1], line[2]); doc.line(ML, H - 14, W - MR, H - 14);
        doc.setFont('Geist', 'normal'); doc.setFontSize(7.2); doc.setTextColor(soft[0], soft[1], soft[2]);
        doc.text(doc.splitTextToSize(t('dDemo'), TW - 20), ML, H - 9.5); doc.text(String(n), W - MR, H - 9.5, { align: 'right' });
      }
      var page = 1; band();
      function need(h) { if (y + h > H - 20) { foot(page); doc.addPage(); page++; band(); } }
      function para(txt, size, bold, color, gap) {
        doc.setFont('Geist', bold ? 'bold' : 'normal'); doc.setFontSize(size); var c = color || ink; doc.setTextColor(c[0], c[1], c[2]);
        var lines = doc.splitTextToSize(txt, TW), lh = size * 0.42;
        lines.forEach(function (l) { need(lh); doc.text(l, ML, y); y += lh; });
        y += gap == null ? 2.4 : gap;
      }
      para(m.title, 20, true, ink, 1.5);
      para(m.sub, 9, false, soft, 5);
      m.blocks.forEach(function (b) {
        if (b.h) { y += 2; need(10); para(b.h, 12, true, green, 1.2); }
        else if (b.p) para(b.p, 10, false);
        else if (b.ul) b.ul.forEach(function (x) {
          doc.setFont('Geist', 'normal'); doc.setFontSize(10); var lines = doc.splitTextToSize(x, TW - 6);
          need(lines.length * 4.3); doc.setFillColor(143, 209, 106); doc.rect(ML + 0.6, y - 2.4, 2, 2, 'F'); doc.setTextColor(ink[0], ink[1], ink[2]);
          lines.forEach(function (l) { doc.text(l, ML + 6, y); y += 4.3; }); y += 0.8;
        });
        else if (b.table) {
          var cols = b.table.head.length, ws;
          if (cols === 4 && b.table.head[0] === '#') ws = [8, 62, 50, TW - 120];
          else if (cols === 4) ws = [62, 38, 28, TW - 128];
          else ws = [70, 30, TW - 100];
          var row = function (cells, hdr) {
            doc.setFont('Geist', hdr ? 'bold' : 'normal'); doc.setFontSize(hdr ? 7.8 : 9);
            var split = cells.map(function (c, i) { return doc.splitTextToSize(String(c), ws[i] - 3); });
            var h = Math.max.apply(null, split.map(function (s) { return s.length; })) * (hdr ? 3.6 : 3.9) + 3;
            need(h);
            if (hdr) { doc.setFillColor(238, 242, 234); doc.rect(ML, y - 3.6, TW, h, 'F'); }
            var x = ML; doc.setTextColor(hdr ? soft[0] : ink[0], hdr ? soft[1] : ink[1], hdr ? soft[2] : ink[2]);
            split.forEach(function (s, i) { s.forEach(function (l, j) { doc.text(l, x + 1.5, y + j * (hdr ? 3.6 : 3.9)); }); x += ws[i]; });
            y += h - 0.6; doc.setDrawColor(line[0], line[1], line[2]); doc.line(ML, y - 3, ML + TW, y - 3);
          };
          y += 2; row(b.table.head, true); b.table.rows.forEach(function (r) { row(r, false); }); y += 3;
        } else if (b.sign) { y += 8; need(24); para(b.sign[1], 10, false, ink, 12); doc.setDrawColor(ink[0], ink[1], ink[2]); doc.line(ML, y, ML + 60, y); y += 4.5; para(b.sign[0], 9, false, soft); }
      });
      foot(page);
      doc.setProperties({ title: m.title + ' – ' + propName(), author: 'EcoGreenLodge (ogledni primjer, MangAI)', creator: 'MangAI' });
      doc.save(slug(m.title + '-' + (S.profil.naziv || 'ecogreenlodge')) + '.pdf');
      toast(t('dDone'));
    }).catch(function () { toast('PDF error'); });
  }

  /* ---------------- 7. praćenje ---------------- */
  var DEMO_MJ = [
    { m: '2026-05', e: 2950, v: 32, o: 160, n: 210 }, { m: '2026-06', e: 6100, v: 63, o: 310, n: 420 },
    { m: '2026-07', e: 8800, v: 84, o: 420, n: 560 }, { m: '2026-08', e: 9300, v: 121, o: 445, n: 590 },
    { m: '2026-09', e: 5800, v: 60, o: 300, n: 400 }, { m: '2026-10', e: 2700, v: 27, o: 140, n: 180 }
  ];
  function mLabel(m) { var p = m.split('-'); return t('months')[Number(p[1]) - 1] + ' ' + p[0].slice(2); }
  function series(k) { return S.mj.slice().sort(function (a, b) { return a.m < b.m ? -1 : 1; }).map(function (x) { return { m: x.m, v: x.n > 0 ? x[k] / x.n : 0, raw: x }; }); }
  function deviations(k) {
    var s = series(k), out = [];
    s.forEach(function (pt, i) {
      var prev = s.slice(Math.max(0, i - 3), i).filter(function (x) { return x.v > 0; });
      if (prev.length < 2 || !pt.v) return;
      var avg = prev.reduce(function (a, b) { return a + b.v; }, 0) / prev.length;
      var d = (pt.v - avg) / avg * 100;
      if (d > 20) out.push({ i: i, m: pt.m, d: Math.round(d), v: pt.v, a: avg });
    });
    return out;
  }
  function chartSvg(k) {
    var s = series(k); if (!s.length) return '';
    var w = 640, h = 240, pl = 46, pr = 14, pt = 16, pb = 30;
    var max = Math.max.apply(null, s.map(function (x) { return x.v; })) * 1.18 || 1;
    var X = function (i) { return pl + (s.length === 1 ? (w - pl - pr) / 2 : i * (w - pl - pr) / (s.length - 1)); };
    var Y = function (v) { return pt + (h - pt - pb) * (1 - v / max); };
    var bad = deviations(k).map(function (d) { return d.i; });
    var dec = k === 'v' ? 3 : (k === 'o' ? 2 : 1);
    var grid = '', i;
    for (i = 0; i <= 4; i++) { var gv = max * i / 4, gy = Y(gv); grid += '<line class="grid" x1="' + pl + '" x2="' + (w - pr) + '" y1="' + gy + '" y2="' + gy + '"/><text x="' + (pl - 6) + '" y="' + (gy + 4) + '" text-anchor="end">' + num(gv, dec) + '</text>'; }
    var avg = s.reduce(function (a, b) { return a + b.v; }, 0) / s.length;
    var path = s.map(function (x, j) { return (j ? 'L' : 'M') + X(j).toFixed(1) + ' ' + Y(x.v).toFixed(1); }).join(' ');
    var area = path + ' L' + X(s.length - 1).toFixed(1) + ' ' + Y(0) + ' L' + X(0).toFixed(1) + ' ' + Y(0) + ' Z';
    var unit = t('u' + k.toUpperCase());
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + esc(t('k' + k.toUpperCase()) + ' ' + t('mPer')) + '">' + grid +
      '<path class="band" d="' + area + '"/><line class="avg" x1="' + pl + '" x2="' + (w - pr) + '" y1="' + Y(avg) + '" y2="' + Y(avg) + '"/><text x="' + (w - pr) + '" y="' + (Y(avg) - 5) + '" text-anchor="end">' + esc(t('mAvg')) + ' ' + num(avg, dec) + ' ' + unit + '</text>' +
      '<path class="line" d="' + path + '"/>' +
      s.map(function (x, j) { return '<circle class="pt' + (bad.indexOf(j) !== -1 ? ' is-bad' : '') + '" cx="' + X(j) + '" cy="' + Y(x.v) + '" r="' + (bad.indexOf(j) !== -1 ? 6 : 4.5) + '"><title>' + esc(mLabel(x.m) + ': ' + num(x.v, dec) + ' ' + unit) + '</title></circle><text x="' + X(j) + '" y="' + (h - 8) + '" text-anchor="middle">' + esc(mLabel(x.m)) + '</text>'; }).join('') + '</svg>';
  }
  function rPracenje() {
    var el = $('#p-pracenje');
    var keys = [['e', t('kE')], ['v', t('kV')], ['o', t('kO')]];
    var warnAll = [];
    keys.forEach(function (k) { deviations(k[0]).forEach(function (d) { warnAll.push({ k: k[0], d: d }); }); });
    var rows = S.mj.slice().sort(function (a, b) { return a.m < b.m ? -1 : 1; });
    var badSet = {}; warnAll.forEach(function (w) { badSet[w.d.m + w.k] = true; });
    var now = new Date(); var defM = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    el.innerHTML = '<div class="panel__head"><div><h2>' + esc(t('mTitle')) + '</h2><p>' + esc(t('mLead')) + '</p></div></div>' +
      '<div class="mon"><form class="card" id="m-form"><div class="grid2" style="gap:10px">' +
      '<label class="field" style="grid-column:1/-1"><span>' + esc(t('mMonth')) + '</span><input class="mk-input" type="month" name="m" value="' + defM + '" required></label>' +
      '<label class="field"><span>' + esc(t('mE')) + '</span><input class="mk-input" type="number" min="0" step="any" name="e" required></label>' +
      '<label class="field"><span>' + esc(t('mV')) + '</span><input class="mk-input" type="number" min="0" step="any" name="v" required></label>' +
      '<label class="field"><span>' + esc(t('mO')) + '</span><input class="mk-input" type="number" min="0" step="any" name="o" required></label>' +
      '<label class="field"><span>' + esc(t('mN')) + '</span><input class="mk-input" type="number" min="1" step="1" name="n" required></label></div>' +
      '<div style="display:grid;gap:8px;margin-top:14px"><button class="mk-btn mk-btn--primary" type="submit">' + esc(t('mAdd')) + '</button><button class="mk-btn" type="button" id="m-demo">' + esc(t('mDemo')) + '</button>' + (rows.length ? '<button class="mk-btn mk-btn--ghost mk-btn--sm" type="button" id="m-clear">' + esc(t('mClear')) + '</button>' : '') + '</div></form>' +
      '<div class="card">' + (rows.length ? '<div class="chips" role="group" style="margin-bottom:10px">' + keys.map(function (k) { return '<button class="chip" type="button" data-metric="' + k[0] + '" aria-pressed="' + (metric === k[0]) + '">' + esc(k[1]) + ' · ' + esc(t('u' + k[0].toUpperCase())) + '/' + esc(S.lang === 'en' ? 'night' : 'noćenje') + '</button>'; }).join('') + '</div>' +
        '<div class="chart">' + chartSvg(metric) + '</div>' +
        '<ul class="warns">' + (warnAll.length ? warnAll.map(function (w) { var dec = w.k === 'v' ? 3 : 2; return '<li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l10 18H2L12 3zM12 10v5M12 18v.5"/></svg><span>' + esc(t('mWarn', { m: mLabel(w.d.m), k: t('k' + w.k.toUpperCase()), d: w.d.d, v: num(w.d.v, dec), a: num(w.d.a, dec) })) + '</span></li>'; }).join('') : '<li class="ok"><span>' + esc(t('mOk')) + '</span></li>') + '</ul>' +
        '<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>' + esc(t('mMonth')) + '</th><th>kWh</th><th>m³</th><th>kg</th><th>' + esc(t('mN')) + '</th><th></th></tr></thead><tbody>' +
        rows.map(function (x) { return '<tr><td>' + esc(mLabel(x.m)) + '</td><td class="' + (badSet[x.m + 'e'] ? 'bad' : '') + '">' + num(x.e, 0) + '</td><td class="' + (badSet[x.m + 'v'] ? 'bad' : '') + '">' + num(x.v, 1) + '</td><td class="' + (badSet[x.m + 'o'] ? 'bad' : '') + '">' + num(x.o, 0) + '</td><td>' + num(x.n, 0) + '</td><td><button type="button" data-del="' + x.m + '" aria-label="' + esc(t('del') + ' ' + mLabel(x.m)) + '">×</button></td></tr>'; }).join('') +
        '</tbody></table></div>' : '<p class="note">' + esc(t('mNone')) + '</p>') + '</div></div>';
    $('#m-form').addEventListener('submit', function (e) {
      e.preventDefault(); var f = e.target;
      var rec = { m: f.m.value, e: +f.e.value, v: +f.v.value, o: +f.o.value, n: +f.n.value };
      if (!rec.m || !(rec.n > 0)) return;
      S.mj = S.mj.filter(function (x) { return x.m !== rec.m; }).concat([rec]); save(); rPracenje(); toast(t('saved'));
      var w = deviations('e').concat(deviations('v'), deviations('o')).filter(function (d) { return d.m === rec.m; });
      if (w.length) announce(t('mWarn', { m: mLabel(rec.m), k: '', d: w[0].d, v: '', a: '' }));
    });
    $('#m-demo').addEventListener('click', function () { S.mj = DEMO_MJ.map(function (x) { return Object.assign({}, x); }); metric = 'v'; save(); rPracenje(); });
    var cl = $('#m-clear'); if (cl) cl.addEventListener('click', function () { S.mj = []; save(); rPracenje(); });
    $$('[data-metric]', el).forEach(function (b) { b.addEventListener('click', function () { metric = b.dataset.metric; rPracenje(); }); });
    $$('[data-del]', el).forEach(function (b) { b.addEventListener('click', function () { S.mj = S.mj.filter(function (x) { return x.m !== b.dataset.del; }); save(); rPracenje(); }); });
  }

  /* ---------------- primjer: apartmani u 3 minute ---------------- */
  function fillExample() {
    S.profil = { vrsta: 'apartmani', naziv: t('exName'), jedinice: '6', lokacija: t('exLoc'), sezona: 'ljeto', odg: t('exOdg'), hrana: false, zelene: false, wellness: false, wellnessJ: false, kolektivne: false };
    var A = {
      1: ['da', 'Politika okoliša, 2026.'], 2: ['ne', ''], 3: ['da', 'Letak u apartmanu'], 4: ['da', 'Servis klime, svibanj 2026.'], 5: ['ne', ''],
      6: ['da', 'Bojleri razred A'], 7: ['da', 'Klime A++ (račun)'], 8: ['da', 'LED u svim jedinicama'], 9: ['na', ''], 10: ['da', 'Kartični prekidači'],
      11: ['da', ''], 12: ['da', 'Ugovor – zelena tarifa'], 13: ['da', 'Grijanje dizalicom topline'], 14: ['dj', 'Dva tuša oko 10 l/min'], 15: ['da', 'WC 4,5/3 l'],
      16: ['da', 'Promjena svaka 3 dana'], 18: ['da', 'Dozatori'], 19: ['da', 'Spremnici za odvajanje'], 20: ['da', 'Nepušački apartmani'], 21: ['ne', ''], 22: ['da', 'Web stranica'],
      31: ['da', 'Perilice A, LED'], 38: ['da', '100 % obnovljiva tarifa'], 42: ['dj', ''], 46: ['dj', ''], 50: ['da', 'Autohtono bilje'], 60: ['da', ''], 63: ['dj', '2 bicikla']
    };
    S.odg = {};
    KB.kriteriji.forEach(function (c) {
      if (A[c.id]) S.odg[c.id] = { v: A[c.id][0], dokaz: S.lang === 'en' ? '' : A[c.id][1] };
      else if (!c.obv) S.odg[c.id] = { v: 'ne', dokaz: '' };
    });
    if (!S.mj.length) S.mj = DEMO_MJ.map(function (x) { return Object.assign({}, x); });
    metric = 'v';
    save();
    go('rezultat');
    toast(t('exDone'));
  }

  /* ---------------- dijalog kriterija ---------------- */
  function openCrit(id) {
    var c = crit(id); if (!c) return;
    $('#dlg-crit-body').innerHTML = '<span class="badge ' + (c.obv ? 'badge--obv' : 'badge--izb') + '" style="margin:0">' + esc(c.obv ? t('obv') : t('izb', { n: num(c.bod) })) + ' · ' + esc(L(KB.podrucja[c.pod])) + '</span>' +
      '<h2 id="dlg-crit-h">' + (S.lang === 'en' ? 'Criterion ' : 'Kriterij ') + c.id + ' – ' + esc(L(c.naziv)) + '</h2>' +
      '<p><b>' + esc(t('req')) + ':</b> ' + esc(L(c.zahtjev)) + '</p>' + (c.dokaz ? '<p><b>' + esc(t('ev')) + ':</b> ' + esc(L(c.dokaz)) + '</p>' : '') +
      '<p style="font-size:13px">' + esc(L(KB.izvor)) + '</p>';
    var d = $('#dlg-crit'); if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }

  /* ---------------- pokretanje ---------------- */
  document.addEventListener('click', function (e) {
    var g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); go(g.dataset.go); return; }
    var c = e.target.closest('[data-crit]'); if (c) { openCrit(Number(c.dataset.crit)); return; }
    var l = e.target.closest('[data-lang]'); if (l) { S.lang = l.dataset.lang; save(); staticTexts(); go(current, true); }
  });
  $('#dlg-crit-close').addEventListener('click', function () { $('#dlg-crit').close(); });
  $('#btn-primjer').addEventListener('click', fillExample);
  $('#btn-reset').addEventListener('click', function () {
    if (!window.confirm(t('confirmReset'))) return;
    try { localStorage.removeItem(STORE); } catch (e) { /* */ }
    var lang = S.lang; S = load(); S.lang = lang; chatLog = []; save(); go('uvod'); toast(t('resetDone'));
  });

  fetch('kriteriji.json').then(function (r) { return r.json(); }).then(function (kb) {
    KB = kb;
    var q = new URLSearchParams(location.search);
    if (q.get('lang') === 'en' || q.get('lang') === 'hr') { S.lang = q.get('lang'); save(); }
    staticTexts();
    var h = location.hash.replace('#', '');
    go(ORDER.indexOf(h) !== -1 ? h : 'uvod', true);
    checkAi();
  });
})();
