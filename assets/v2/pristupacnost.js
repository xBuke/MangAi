/* mangai.hr/pristupacnost – klijentski dio skenera. Sav tekst sa skeniranih stranica ide kroz textContent. */
(function () {
  'use strict';

  var API = '/api/pristupacnost';
  var form = document.getElementById('skener-form');
  var input = document.getElementById('skener-url');
  var gumb = document.getElementById('skener-gumb');
  var status = document.getElementById('skener-status');
  var rezSekcija = document.getElementById('rezultat');
  var izvSekcija = document.getElementById('izvjestaj');
  var izvForm = document.getElementById('izvjestaj-form');
  var izvStatus = document.getElementById('izvjestaj-status');
  var zadnjiId = null;
  var zadnji = null;
  var FORMSUBMIT = 'https://formsubmit.co/ajax/info@mangai.hr';

  var KORACI = ['Otvaram naslovnicu…', 'Pokrećem provjere WCAG 2.1…', 'Provjeravam izgled na mobitelu (320 px)…', 'Otvaram važne podstranice…', 'Provjeravam kontrast, slike, obrasce i poveznice…', 'Čitam izjavu o pristupačnosti…', 'Slažem rezultat…'];

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function postaviStatus(tekst, vrsta) {
    status.textContent = '';
    status.className = 'skener-status' + (vrsta === 'greska' ? ' greska' : '');
    if (!tekst) return;
    if (vrsta === 'rad') status.appendChild(el('span', 'skener-spin'));
    status.appendChild(el('span', null, tekst));
  }

  function razred(o) {
    if (o >= 90) return { kljuc: 'dobro', tekst: 'Dobro, uz manje ispravke' };
    if (o >= 70) return { kljuc: 'srednje', tekst: 'Treba popraviti' };
    return { kljuc: 'lose', tekst: 'Ozbiljni problemi s pristupačnošću' };
  }

  function sklonidbaGresaka(n) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return 'pogreška';
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'pogreške';
    return 'pogrešaka';
  }

  function vrsteTekst(n) {
    if (n === 1) return 'jednu vrstu';
    var m10 = n % 10, m100 = n % 100;
    return n + (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? ' vrste' : ' vrsta');
  }

  function nacrtajProbleme(lista, vrsta, otvorenih) {
    lista.textContent = '';
    vrsta.forEach(function (p, i) {
      var d = el('details');
      if (i < otvorenih) d.open = true;
      var s = el('summary');
      s.appendChild(el('span', 'tezina ' + p.tezina, p.tezina_hr));
      s.appendChild(el('span', 'naslov', p.naslov));
      s.appendChild(el('span', 'koliko', p.izjava || p.pravilo === 'reflow-320' ? '' : p.broj + ' ×'));
      d.appendChild(s);
      var t = el('div', 'tijelo');
      var zasto = el('p');
      zasto.appendChild(el('strong', null, 'Zašto je važno: '));
      zasto.appendChild(document.createTextNode(p.zasto || ''));
      t.appendChild(zasto);
      if (p.popravak) {
        var pop = el('p');
        pop.appendChild(el('strong', null, p.izjava && p.pravilo !== 'izjava-o-pristupacnosti' ? 'Što nedostaje: ' : 'Kako popraviti: '));
        pop.appendChild(document.createTextNode(p.popravak));
        t.appendChild(pop);
      }
      if (p.stranica > 1) t.appendChild(el('p', 'gdje', 'Pojavljuje se na ' + p.stranica + (p.stranica % 10 >= 2 && p.stranica % 10 <= 4 && (p.stranica % 100 < 12 || p.stranica % 100 > 14) ? ' provjerene stranice.' : ' provjerenih stranica.')));
      if (p.wcag && p.wcag.length) t.appendChild(el('p', 'wcag', 'WCAG ' + p.wcag.join(', ') + (p.razina ? ' (razina ' + p.razina + ')' : '')));
      var prim = (p.primjeri || []).filter(function (x) { return x.html; });
      if (prim.length) {
        var pr = el('div', 'primjeri');
        pr.appendChild(el('strong', null, 'Primjeri na stranici:'));
        prim.forEach(function (x) { pr.appendChild(el('code', null, (x.stranica && x.stranica !== '/' ? x.stranica + '  ' : '') + x.html)); });
        t.appendChild(pr);
      }
      d.appendChild(t);
      lista.appendChild(d);
    });
  }

  function prikazi(r) {
    zadnjiId = r.id || null;
    zadnji = r;
    var raz = razred(r.ocjena);
    var oc = document.getElementById('rez-ocjena');
    oc.setAttribute('data-razred', raz.kljuc);
    oc.style.setProperty('--p', r.ocjena + '%');
    document.getElementById('rez-broj').firstChild.nodeValue = String(r.ocjena);
    document.getElementById('rez-razred').textContent = raz.tekst;
    document.getElementById('rez-domena').textContent = r.konacni_url || r.url;
    document.getElementById('rez-kriticne').textContent = r.kriticne;
    document.getElementById('rez-ozbiljne').textContent = r.ozbiljne;
    document.getElementById('rez-umjerene').textContent = r.umjerene;
    document.getElementById('rez-manje').textContent = r.manje;

    var vrsta = (r.rezultat && r.rezultat.problemi) || [];
    var pravila = vrsta.length;
    document.getElementById('rez-sazetak-tekst').textContent = pravila === 0
      ? 'Automatska provjera nije pronašla pogreške. To je odličan početak, ali dio zahtjeva (redoslijed čitanja, rad tipkovnicom, titlovi, jasnoća teksta) može provjeriti samo čovjek.'
      : 'Našli smo ' + r.pogreske + ' ' + sklonidbaGresaka(r.pogreske) + ', svrstanih u ' + vrsteTekst(pravila) + ' problema. Popis je poredan od najtežih. Ostatak stranice obično ima još grešaka iste vrste.';

    var izj = document.getElementById('rez-izjava');
    izj.textContent = '';
    if (r.izjava_pronadjena) {
      izj.className = 'rez-izjava';
      izj.appendChild(el('strong', null, 'Izjava o pristupačnosti: pronađena poveznica. '));
      izj.appendChild(el('span', null, 'Provjerite je li ažurna i ima li kontakt za prijavu problema.'));
    } else {
      izj.className = 'rez-izjava nema';
      izj.appendChild(el('strong', null, 'Izjava o pristupačnosti: nije pronađena na naslovnici. '));
      izj.appendChild(el('span', null, 'Tijela javnog sektora moraju je objaviti i povezati s naslovnice.'));
    }

    nacrtajProbleme(document.getElementById('problemi'), vrsta, 2);

    var stranice = (r.rezultat && r.rezultat.stranice) || [];
    var rs = document.getElementById('rez-stranice');
    rs.textContent = '';
    if (stranice.length) {
      rs.appendChild(document.createTextNode(stranice.length === 1 ? 'Provjerena stranica: ' : 'Provjerene stranice (' + stranice.length + '): '));
      stranice.forEach(function (x) { rs.appendChild(el('code', null, x.staza)); });
    }

    var nap = (r.rezultat && r.rezultat.napomene) || [];
    var nb = document.getElementById('rez-napomene-blok');
    var nl = document.getElementById('rez-napomene');
    nl.textContent = '';
    nap.forEach(function (n) { nl.appendChild(el('li', null, n.tekst)); });
    nb.hidden = nap.length === 0;

    var prep = (r.rezultat && r.rezultat.preporuke) || [];
    var pb = document.getElementById('rez-preporuke-blok');
    document.getElementById('rez-preporuke-broj').textContent = prep.length;
    nacrtajProbleme(document.getElementById('preporuke'), prep, 0);
    pb.hidden = prep.length === 0;

    document.getElementById('rez-rucno').textContent = r.rezultat && r.rezultat.za_rucnu_provjeru
      ? 'Još ' + r.rezultat.za_rucnu_provjeru + ' provjera skener nije mogao sam potvrditi (npr. kontrast teksta preko slika). Njih treba pregledati ručno.'
      : '';

    rezSekcija.hidden = false;
    izvSekcija.hidden = false;
    if (zadnjiId && window.history && history.replaceState) {
      var u = new URL(window.location.href);
      u.searchParams.set('id', zadnjiId);
      history.replaceState(null, '', u.pathname + u.search);
    }
    document.getElementById('rez-naslov').focus();
  }

  function skeniraj(url) {
    var korak = 0;
    postaviStatus(KORACI[0], 'rad');
    var tajmer = setInterval(function () {
      korak = Math.min(korak + 1, KORACI.length - 1);
      postaviStatus(KORACI[korak], 'rad');
    }, 6500);
    gumb.disabled = true;
    gumb.setAttribute('aria-busy', 'true');

    var ctrl = window.AbortController ? new AbortController() : null;
    var rok = setTimeout(function () { if (ctrl) ctrl.abort(); }, 80000);
    fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ akcija: 'skeniraj', url: url }), signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (!x.ok) throw new Error(x.j && x.j.poruka ? x.j.poruka : 'Provjera nije uspjela. Pokušajte ponovno.');
        postaviStatus('Gotovo: ocjena ' + x.j.ocjena + ' od 100.');
        prikazi(x.j);
      })
      .catch(function (e) {
        var poruka = e && e.name === 'AbortError' ? 'Provjera traje predugo. Stranica je vjerojatno vrlo spora; pokušajte ponovno ili nam se javite za ručni pregled.'
          : (e && e.message && !/Failed to fetch|NetworkError|Load failed|JSON/i.test(e.message) ? e.message : 'Veza nije uspjela. Pokušajte ponovno.');
        postaviStatus(poruka, 'greska');
      })
      .then(function () {
        clearInterval(tajmer);
        clearTimeout(rok);
        gumb.disabled = false;
        gumb.removeAttribute('aria-busy');
      });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = input.value.trim();
    if (!v) { postaviStatus('Upišite adresu stranice, npr. www.opcina-primjer.hr.', 'greska'); input.focus(); return; }
    skeniraj(v);
  });

  // Obavijest Marku na info@mangai.hr (isti put kao kontakt obrazac savjetnika); zahtjev je već spremljen u bazi.
  function obavijesti(p) {
    var r = zadnji || {};
    var poveznica = zadnjiId ? 'https://mangai.hr/pristupacnost/?id=' + zadnjiId : '';
    fetch(FORMSUBMIT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        _subject: 'Skener pristupačnosti: zahtjev za izvještaj – ' + (r.domena || 'nepoznato'),
        _template: 'table',
        _captcha: 'false',
        email: p.email,
        ime: p.ime || '-',
        ustanova: p.ustanova || '-',
        zeli_razgovor: p.zeli_kontakt ? 'da' : 'ne',
        stranica: r.konacni_url || r.url || '-',
        ocjena: r.ocjena != null ? r.ocjena + '/100' : '-',
        rezultat: poveznica || '-'
      })
    }).catch(function () {});
  }

  izvForm.addEventListener('submit', function (e) {
    e.preventDefault();
    izvStatus.className = 'izvjestaj-status';
    var podaci = {
      akcija: 'izvjestaj',
      id: zadnjiId,
      email: izvForm.email.value.trim(),
      ime: izvForm.ime.value.trim(),
      ustanova: izvForm.ustanova.value.trim(),
      zeli_kontakt: izvForm.zeli_kontakt.checked,
      privola: izvForm.privola.checked
    };
    if (!podaci.privola) { izvStatus.className = 'izvjestaj-status greska'; izvStatus.textContent = 'Za slanje izvještaja potrebna je privola.'; izvForm.privola.focus(); return; }
    izvStatus.textContent = 'Šaljem…';
    fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(podaci) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (!x.ok) throw new Error(x.j && x.j.poruka ? x.j.poruka : 'Slanje nije uspjelo.');
        obavijesti(podaci);
        izvStatus.className = 'izvjestaj-status ok';
        izvStatus.textContent = 'Hvala! Puni izvještaj šaljemo na ' + podaci.email + ' u roku od jednog radnog dana.';
        izvForm.reset();
      })
      .catch(function (e2) {
        izvStatus.className = 'izvjestaj-status greska';
        izvStatus.textContent = e2.message || 'Slanje nije uspjelo. Pišite nam na marko@mangai.hr.';
      });
  });

  // Dijeljena poveznica: /pristupacnost/?id=… ili ?url=… (iz maila općini)
  var q = new URLSearchParams(window.location.search);
  var id = q.get('id');
  var qurl = q.get('url');
  if (id && /^[0-9a-f-]{36}$/i.test(id)) {
    postaviStatus('Učitavam spremljeni rezultat…', 'rad');
    fetch(API + '?id=' + encodeURIComponent(id))
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (j) { input.value = j.konacni_url || j.url; postaviStatus('Rezultat provjere od ' + new Date(j.created_at).toLocaleDateString('hr-HR').replace(/\.?\s*$/, '') + '.'); prikazi(j); })
      .catch(function () { postaviStatus('Spremljeni rezultat nije pronađen. Pokrenite novu provjeru.', 'greska'); });
  } else if (qurl) {
    input.value = qurl;
  }
})();
