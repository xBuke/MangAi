/**
 * Izračun metrika iz redaka analitike (api/_savjetnik/analytics.js). Čista funkcija, bez pristupa bazi.
 *
 * Zasebna skupine, namjerno nespojene:
 *   kontakti   – stvarni kontakti koje je korisnik potvrdio slanjem obrasca (vrsta 'kontakt_potvrden')
 *   ai_procjena – automatska procjena kvalitete leada (polje ai_procjena_leada)
 */

const { PHASES } = require('./analytics');

const INACTIVE_MS = 30 * 60 * 1000;

function top(counter, limit) {
  return Object.keys(counter).map((k) => ({ kljuc: k, broj: counter[k] }))
    .sort((a, b) => b.broj - a.broj || (a.kljuc < b.kljuc ? -1 : 1)).slice(0, limit || 15);
}

function ratio(sum, n) { return n > 0 ? Math.round((sum / n) * 1e6) / 1e6 : null; }
function bump(counter, key) { counter[key] = (counter[key] || 0) + 1; }

/**
 * @param {object[]} rows redci s poljima vrsta, sesija, vrijeme (ISO) i ostalim iz analytics.js
 * @param {{days?:number, now?:Date, inactiveMs?:number}} [opts]
 */
function computeMetrics(rows, opts) {
  const o = opts || {};
  const now = (o.now || new Date()).getTime();
  const inactiveMs = o.inactiveMs || INACTIVE_MS;

  const convs = {};
  const unanswered = [];
  const contacts = { ukupno: 0, po_izvoru: {} };
  let summaries = 0;
  const tokens = { ulaz: 0, izlaz: 0 };
  let costUsd = 0;

  (rows || []).forEach((r) => {
    const t = Date.parse(r.vrijeme) || 0;
    const c = convs[r.sesija] || (convs[r.sesija] = { phase: -1, last: 0, industry: null, problems: new Set(), tech: new Set(), lead: -1, cost: 0, contact: false, asked: false });
    c.last = Math.max(c.last, t);
    c.cost += Number(r.trosak_usd) || 0;
    costUsd += Number(r.trosak_usd) || 0;
    tokens.ulaz += Number(r.ulaz_tokena) || 0;
    tokens.izlaz += Number(r.izlaz_tokena) || 0;

    if (r.vrsta === 'kontakt_potvrden') {
      c.contact = true;
      contacts.ukupno += 1;
      bump(contacts.po_izvoru, r.izvor || 'nepoznato');
      return;
    }
    c.asked = true;
    if (r.vrsta === 'sazetak') summaries += 1;
    c.phase = Math.max(c.phase, PHASES.indexOf(r.faza));
    if (r.industrija && r.industrija !== 'nepoznato') c.industry = r.industrija;
    (r.problemi || []).forEach((p) => c.problems.add(p));
    (r.tehnologije || []).forEach((p) => c.tech.add(p));
    c.lead = Math.max(c.lead, ['nizak', 'srednji', 'kvalificiran'].indexOf(r.ai_procjena_leada));
    if (r.neodgovoreno) unanswered.push({ vrijeme: r.vrijeme, pitanje: r.pitanje_neodgovoreno || null, razlog: r.razlog_neodgovoreno || null });
  });

  const started = Object.keys(convs).filter((k) => convs[k].asked).map((k) => convs[k]);
  const problems = {};
  const industries = {};
  const tech = {};
  const dropouts = {};
  PHASES.forEach((p) => { dropouts[p] = 0; });
  const leadLevels = { nizak: 0, srednji: 0, kvalificiran: 0 };

  started.forEach((c) => {
    c.problems.forEach((p) => bump(problems, p));
    c.tech.forEach((p) => bump(tech, p));
    bump(industries, c.industry || 'nepoznato');
    if (!c.contact && now - c.last >= inactiveMs && c.phase >= 0) dropouts[PHASES[c.phase]] += 1;
    leadLevels[['nizak', 'srednji', 'kvalificiran'][Math.max(0, c.lead)]] += 1;
  });

  const n = started.length;
  const costSum = started.reduce((s, c) => s + c.cost, 0);
  const qualified = leadLevels.kvalificiran;

  return {
    razdoblje_dana: o.days || null,
    razgovori_zapoceti: n,
    najcesci_problemi: top(problems),
    industrije: top(industries),
    tehnologije_i_integracije: top(tech),
    neodgovorena_pitanja: { broj: unanswered.length, najnovija: unanswered.sort((a, b) => (a.vrijeme < b.vrijeme ? 1 : -1)).slice(0, 20) },
    odustajanja_po_fazama: dropouts,
    sazeci_generirani: summaries,
    /* Stvarni kontakti: korisnik je poslao obrazac. Ne ovisi o procjeni leada. */
    kontakti: { poslano_uz_privolu: contacts.ukupno, po_izvoru: contacts.po_izvoru },
    /* Automatska procjena pravilima: nije potvrda interesa niti kontakt. */
    ai_procjena: { kvalificirani_leadovi: qualified, po_razini: leadLevels },
    tokeni: { ulaz: tokens.ulaz, izlaz: tokens.izlaz, ukupno: tokens.ulaz + tokens.izlaz },
    trosak: {
      ukupno_usd: Math.round(costUsd * 1e6) / 1e6,
      po_razgovoru_usd: ratio(costSum, n),
      po_kvalificiranom_leadu_usd: ratio(costSum, qualified),
      po_potvrdenom_kontaktu_usd: ratio(costSum, contacts.ukupno)
    }
  };
}

module.exports = { computeMetrics, INACTIVE_MS };
