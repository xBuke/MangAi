/* mangai.hr/pristupacnost – čiste funkcije za tekst rezultata i opis upita.
   Bez DOM-a, pa ih koriste i stranica skenera i testovi (node --test). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MangAISkenerTekst = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* Hrvatski oblik uz broj: 1, 21 → jednina; 2–4, 22–24 → paukal; 0, 5–20, 11–14 → množina. */
  function oblik(n, jednina, paukal, mnozina) {
    var m10 = Math.abs(n) % 10, m100 = Math.abs(n) % 100;
    if (m10 === 1 && m100 !== 11) return jednina;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return paukal;
    return mnozina;
  }

  function pogresaka(n) { return n + ' ' + oblik(n, 'pogreška', 'pogreške', 'pogrešaka'); }
  function stranica(n) { return n + ' ' + oblik(n, 'stranica', 'stranice', 'stranica'); }
  function vrsta(n) { return n + ' ' + oblik(n, 'vrsta', 'vrste', 'vrsta'); }
  function podstranica(n) { return n + ' ' + oblik(n, 'podstranica', 'podstranice', 'podstranica'); }

  /* „Pronađena je 1 pogreška”, „Pronađene su 3 pogreške”, „Pronađeno je 12 pogrešaka”. */
  function pronadjeno(n) {
    return oblik(n, 'Pronađena je ', 'Pronađene su ', 'Pronađeno je ') + pogresaka(n);
  }
  function pregledano(n) {
    return oblik(n, 'Pregledana je ', 'Pregledane su ', 'Pregledano je ') + stranica(n);
  }

  var RED = { critical: 0, serious: 1, moderate: 2, minor: 3 };
  var TEZINA = { critical: 'kritično', serious: 'ozbiljno', moderate: 'umjereno', minor: 'manje' };

  function problemi(r) {
    var p = (r && r.rezultat && r.rezultat.problemi) || [];
    return p.slice().sort(function (a, b) {
      var d = (RED[a.tezina] == null ? 9 : RED[a.tezina]) - (RED[b.tezina] == null ? 9 : RED[b.tezina]);
      return d || ((b.broj || 0) - (a.broj || 0));
    });
  }

  /* Stvarni obuhvat: koliko je stranica pregledano i koliko ih se nije otvorilo. */
  function obuhvat(r) {
    var rez = (r && r.rezultat) || {};
    var n = (rez.stranice || []).length || 1;
    var neuspjelo = 0;
    if (rez.obuhvat && typeof rez.obuhvat.neuspjelo === 'number') neuspjelo = rez.obuhvat.neuspjelo;
    else {
      /* stariji spremljeni rezultati: broj stoji samo u tehničkoj napomeni */
      (rez.napomene || []).forEach(function (x) {
        var m = x && x.vrsta === 'podstranice' && /^(\d+)/.exec(String(x.tekst || ''));
        if (m) neuspjelo = Number(m[1]);
      });
    }
    var bezJs = (rez.napomene || []).some(function (x) { return x && x.vrsta === 'javascript'; });
    return { pregledano: n, neuspjelo: neuspjelo, bezJs: bezJs, djelomicno: neuspjelo > 0 || bezJs };
  }

  function obuhvatTekst(r) {
    var o = obuhvat(r);
    var t = pregledano(o.pregledano) + (o.pregledano === 1 ? ' (naslovnica).' : ' (naslovnica i ' + podstranica(o.pregledano - 1) + ').');
    if (o.neuspjelo > 0) {
      t = 'Djelomičan rezultat. ' + pregledano(o.pregledano) + ' od ' + (o.pregledano + o.neuspjelo) + ' planiranih: ' +
        podstranica(o.neuspjelo) + oblik(o.neuspjelo, ' se nije otvorila', ' se nisu otvorile', ' se nije otvorilo') + ' u zadanom vremenu.';
    }
    if (o.bezJs) t += ' Dio stranica provjeren je bez JavaScripta, pa sadržaj koji se učitava skriptama nije obuhvaćen.';
    return t;
  }

  /* Opis stanja prema najtežem pronađenom problemu (ne prema ocjeni). */
  function stanje(r) {
    var p = problemi(r);
    if (!p.length) return { kljuc: 'bez', tekst: 'Automatska provjera nije našla pogreške' };
    var t = p[0].tezina;
    if (t === 'critical') return { kljuc: 'kriticno', tekst: 'Ima kritičnih prepreka' };
    if (t === 'serious') return { kljuc: 'ozbiljno', tekst: 'Ima ozbiljnih prepreka' };
    if (t === 'moderate') return { kljuc: 'umjereno', tekst: 'Ima umjerenih problema' };
    return { kljuc: 'manje', tekst: 'Ima manjih problema' };
  }

  function sazetak(r) {
    var p = problemi(r);
    if (!p.length) {
      return 'Automatski su provjereni kontrast, opisi slika, oznake polja i gumba, nazivi poveznica, oznaka jezika, prikaz na zaslonu širokom 320 piksela i izjava o pristupačnosti. ' +
        'Ručno još treba provjeriti rad samo tipkovnicom, redoslijed čitanja čitačem zaslona, titlove videa, dokumente (PDF) i razumljivost teksta.';
    }
    var n = Number(r.pogreske) || p.reduce(function (s, x) { return s + (x.broj || 0); }, 0);
    return pronadjeno(n) + ' (' + vrsta(p.length) + ' problema). Popis je poredan od najtežih.';
  }

  function sljedeciKorak(r) {
    var p = problemi(r);
    var o = obuhvat(r);
    if (!p.length) {
      return o.djelomicno
        ? 'Ponovite provjeru kasnije ili zatražite ručni pregled: dio stranice nije obuhvaćen.'
        : 'Sljedeći korak je ručni pregled tipkovnicom i čitačem zaslona. Automatska provjera to ne može potvrditi.';
    }
    var prvi = p[0];
    var t = 'Prvo riješite: ' + prvi.naslov + '.';
    if (prvi.tezina === 'critical') t += ' Takva prepreka dijelu posjetitelja onemogućuje korištenje stranice.';
    else if (prvi.tezina === 'serious') t += ' Takva prepreka dijelu posjetitelja znatno otežava korištenje stranice.';
    return t;
  }

  function datum(iso) {
    var d = iso ? new Date(iso) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    return d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear() + '.';
  }

  function skrati(s, max) {
    s = String(s || '');
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  /* Opis za obrazac upita, iz perspektive pošiljatelja. Samo javna adresa, obuhvat i naši nazivi nalaza;
     ništa iz sadržaja skenirane stranice. */
  function opisUpita(r, poveznica) {
    var p = problemi(r);
    var o = obuhvat(r);
    var adresa = skrati(r.konacni_url || r.url || r.domena || '', 200);
    var redci = [];
    redci.push((p.length ? 'Trebam ispravke pristupačnosti na stranici ' : 'Trebam ručni pregled pristupačnosti stranice ') + adresa + '.');
    var n = Number(r.pogreske) || p.reduce(function (s, x) { return s + (x.broj || 0); }, 0);
    var uvod = 'Automatska provjera na mangai.hr (' + datum(r.created_at) + '): ' + pregledano(o.pregledano).toLowerCase() +
      (o.neuspjelo > 0 ? ' od ' + (o.pregledano + o.neuspjelo) + ' planiranih' : '');
    if (p.length) uvod += ', ' + pronadjeno(n).toLowerCase() + ' (' + vrsta(p.length) + ' problema).';
    else uvod += ', bez automatski pronađenih pogrešaka.';
    redci.push(uvod);
    if (p.length) {
      redci.push('');
      redci.push('Glavni nalazi:');
      p.slice(0, 4).forEach(function (x) {
        redci.push('- ' + (TEZINA[x.tezina] || x.tezina_hr || 'nalaz') + ': ' + skrati(x.naslov, 110) + (x.broj > 1 && !x.izjava ? ' (' + x.broj + ' ×)' : ''));
      });
      if (p.length > 4) redci.push('- i još ' + vrsta(p.length - 4) + ' problema');
    }
    if (poveznica) { redci.push(''); redci.push('Rezultat: ' + poveznica); }
    return redci.join('\n');
  }

  /* Ishod za analitiku: bez adrese i bez brojeva koji bi otkrili stranicu. */
  function ishod(r) {
    if (obuhvat(r).djelomicno) return 'djelomicno';
    return problemi(r).length ? 'nalazi' : 'bez_nalaza';
  }

  return {
    oblik: oblik, pogresaka: pogresaka, stranica: stranica, vrsta: vrsta, pronadjeno: pronadjeno, pregledano: pregledano,
    problemi: problemi, obuhvat: obuhvat, obuhvatTekst: obuhvatTekst, stanje: stanje, sazetak: sazetak,
    sljedeciKorak: sljedeciKorak, opisUpita: opisUpita, ishod: ishod, datum: datum
  };
});
