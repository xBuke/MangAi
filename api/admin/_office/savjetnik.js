'use strict';
/**
 * Kartica „Leadovi” u uredu: što savjetnik na mangai.hr vidi osim leadova s kontaktom.
 * - razgovori bez kontakta (zapis web_chat_upiti, redigiran, čuva se 30 dana), složeni u niti po sesiji i razvrstani po branši
 * - analitika savjetnika (savjetnik_analitika, ista kao na starom /admin)
 * Podaci se čitaju Supabase funkcijama s tokenom za čitanje (CHATLOG_READ_TOKEN), kao api/admin.js; ured ih samo prikazuje.
 */
const { fetchAnalyticsRows } = require('../../_savjetnik/analytics-store');
const { computeMetrics } = require('../../_savjetnik/metrics');
const { classify } = require('../../_savjetnik/analytics');
const { INDUSTRIES } = require('../../_savjetnik/lead');

const E = process.env;

async function stats(days, doFetch) {
  const url = E.CHATLOG_SUPABASE_URL, key = E.CHATLOG_SUPABASE_KEY, token = E.CHATLOG_READ_TOKEN;
  if (!url || !key || !token) throw new Error('nije_postavljeno');
  const r = await (doFetch || fetch)(url + '/rest/v1/rpc/pregled_chat_upita', {
    method: 'POST', headers: { 'content-type': 'application/json', apikey: key },
    body: JSON.stringify({ p_token: token, p_dana: days }), signal: AbortSignal.timeout(15000)
  });
  if (!r.ok) throw new Error('pregled_chat_upita ' + r.status);
  return r.json();
}

/** Pitanja iz zapisa složena u razgovore (sesija), s branšom prepoznatom iz poruka posjetitelja. */
function threads(zadnja) {
  const by = new Map();
  (zadnja || []).slice().reverse().forEach((q) => {
    const k = q.sesija || ('bez-' + q.id);
    if (!by.has(k)) by.set(k, { sesija: k, od: q.vrijeme, do: q.vrijeme, stranica: q.stranica, poruke: [], kontakt_ponuden: false });
    const t = by.get(k);
    t.do = q.vrijeme;
    t.poruke.push({ pitanje: q.pitanje || '', odgovor: q.odgovor || '', tema: q.tema || null, greska: q.greska || null });
    if (q.kontakt) t.kontakt_ponuden = true;
  });
  return Array.from(by.values()).map((t) => {
    const c = classify(t.poruke.map((p) => p.pitanje).join(' '));
    const ind = Object.prototype.hasOwnProperty.call(INDUSTRIES, c.industrija) ? c.industrija : 'ostalo';
    return Object.assign(t, { industry: ind, problemi: c.problemi, tehnologije: c.tehnologije });
  }).sort((a, b) => (a.do < b.do ? 1 : -1));
}

async function overview(days, deps) {
  const d = Math.min(90, Math.max(1, Math.round(Number(days) || 30)));
  const o = deps || {};
  const [st, an] = await Promise.all([
    stats(d, o.fetch).catch((e) => ({ error: String(e.message || e) })),
    fetchAnalyticsRows({ env: E, fetch: o.fetch, days: d }).catch((e) => ({ error: String(e.message || e) }))
  ]);
  return {
    dana: d,
    industries: INDUSTRIES,
    kpi: st.error ? null : st.kpi,
    teme: st.error ? [] : st.teme,
    stranice: st.error ? [] : st.stranice,
    razgovori: st.error ? [] : threads(st.zadnja),
    metrike: an.error ? null : computeMetrics(an.redovi || [], { days: d }),
    prijedlozi: an.error ? [] : (an.prijedlozi || []),
    greske: [st.error, an.error].filter(Boolean)
  };
}

module.exports = { overview, threads };
