/* mangai.hr/pristupacnost/ljestvica – sav tekst iz podataka ide kroz textContent. */
(function () {
  'use strict';
  var podaci = [];
  var tb = document.getElementById('lj-redovi');
  var trazi = document.getElementById('lj-trazi');
  var zup = document.getElementById('lj-zupanija');
  var vrsta = document.getElementById('lj-vrsta');
  var broj = document.getElementById('lj-broj');
  var VRSTA = { grad: 'Grad', opcina: 'Općina', zupanija: 'Županija' };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd'); }
  function razred(o) { return o >= 90 ? 'dobro' : (o >= 70 ? 'srednje' : 'lose'); }

  function brojke() {
    var ul = document.getElementById('lj-brojke');
    ul.textContent = '';
    var n = podaci.length;
    var pros = n ? Math.round(podaci.reduce(function (a, t) { return a + t.ocjena; }, 0) / n) : 0;
    var izj = podaci.filter(function (t) { return t.izjava; }).length;
    var dobri = podaci.filter(function (t) { return t.ocjena >= 90; }).length;
    [[n, 'provjerenih stranica'], [pros, 'prosječna ocjena'], [n ? Math.round(100 * izj / n) + ' %' : '–', 'ima izjavu o pristupačnosti'], [dobri, 'ocjena 90 ili više']].forEach(function (x) {
      var li = el('li'); li.appendChild(el('b', null, String(x[0]))); li.appendChild(el('span', null, x[1])); ul.appendChild(li);
    });
  }

  function crtaj() {
    var q = norm(trazi.value.trim());
    var z = zup.value;
    var v = vrsta.value;
    var lista = podaci.filter(function (t) {
      return (!q || norm(t.naziv).indexOf(q) !== -1 || norm(t.domena).indexOf(q) !== -1) && (!z || t.zupanija === z) && (!v || t.vrsta === v);
    });
    tb.textContent = '';
    var frag = document.createDocumentFragment();
    lista.forEach(function (t) {
      var tr = el('tr');
      tr.appendChild(el('td', null, String(podaci.indexOf(t) + 1)));
      var tdN = el('td', 'naziv');
      tdN.appendChild(el('b', null, (VRSTA[t.vrsta] && t.vrsta !== 'zupanija' ? VRSTA[t.vrsta] + ' ' : '') + t.naziv));
      tdN.appendChild(el('span', null, t.domena || ''));
      tr.appendChild(tdN);
      tr.appendChild(el('td', null, t.zupanija || ''));
      var tdO = el('td');
      var o = el('div', 'lj-ocjena');
      o.appendChild(el('b', null, String(t.ocjena)));
      var tr2 = el('span', 'lj-traka ' + razred(t.ocjena)); tr2.setAttribute('aria-hidden', 'true');
      var i = el('i'); i.style.width = Math.max(0, Math.min(100, t.ocjena)) + '%'; tr2.appendChild(i);
      o.appendChild(tr2);
      tdO.appendChild(o);
      tr.appendChild(tdO);
      tr.appendChild(el('td', null, t.izjava ? 'da' : 'ne'));
      var tdL = el('td');
      var a = el('a', 'inline', 'Rezultat');
      a.href = '/pristupacnost/?id=' + encodeURIComponent(t.id);
      a.setAttribute('aria-label', 'Rezultat provjere: ' + t.naziv);
      tdL.appendChild(a);
      tr.appendChild(tdL);
      frag.appendChild(tr);
    });
    tb.appendChild(frag);
    broj.textContent = lista.length === podaci.length ? 'Prikazano svih ' + podaci.length + '.' : 'Prikazano ' + lista.length + ' od ' + podaci.length + '.';
  }

  [trazi, zup, vrsta].forEach(function (x) { x.addEventListener('input', crtaj); x.addEventListener('change', crtaj); });
  document.getElementById('lj-filteri').addEventListener('submit', function (e) { e.preventDefault(); });

  fetch('/api/pristupacnost?ljestvica=1')
    .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
    .then(function (j) {
      podaci = (j.tijela || []).filter(function (t) { return typeof t.ocjena === 'number'; });
      podaci.sort(function (a, b) { return b.ocjena - a.ocjena || String(a.naziv).localeCompare(String(b.naziv), 'hr'); });
      Array.from(new Set(podaci.map(function (t) { return t.zupanija; }).filter(Boolean))).sort(function (a, b) { return a.localeCompare(b, 'hr'); })
        .forEach(function (z) { var op = el('option', null, z); op.value = z; zup.appendChild(op); });
      var datumi = podaci.map(function (t) { return t.datum; }).filter(Boolean).sort();
      if (datumi.length) document.getElementById('lj-datum').textContent = 'Provjereno: ' + new Date(datumi[datumi.length - 1]).toLocaleDateString('hr-HR').replace(/\.?\s*$/, '') + '.';
      brojke();
      crtaj();
      var q = new URLSearchParams(location.search).get('trazi');
      if (q) { trazi.value = q; crtaj(); }
    })
    .catch(function () {
      document.getElementById('lj-brojke').textContent = '';
      broj.textContent = 'Ljestvica se trenutno ne može učitati. Pokušajte ponovno za nekoliko minuta.';
    });
})();
