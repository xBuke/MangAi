/**
 * Pretraga sadržaja stranice (chat/site-index.*.json) i javne baze znanja (chat/baza-znanja.json).
 * Indekse gradi scripts/build-chat-index.js.
 */

const { LIMITS } = require('./config');

const INDEX = {
  hr: require('../../chat/site-index.hr.json'),
  en: require('../../chat/site-index.en.json')
};
const KNOWLEDGE = require('../../chat/baza-znanja.json');

const STOP = new Set((
  'i a u na za je su se da li ili od do po o s sa iz kod ne ni to taj ta te ti mi vi on ona ono oni koji koja koje kojeg što sto kako kad kada gdje zašto zasto ' +
  'li bi biti bio sam si smo ste će ce mogu može moze imate imam ima jel jeli dali mi me vam vas nam nas moj moja vaš vas vaša vasa ' +
  'the and or of to in on for is are be do does can you your we our it this that what how when where why which with from an'
).split(' '));

function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/č|ć/g, 'c').replace(/š/g, 's').replace(/ž/g, 'z').replace(/đ/g, 'd')
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/* Gruba "stemizacija" za hrvatski: prvih 5 znakova riječi pokriva većinu padeža. */
function tokens(s) {
  return norm(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w)).map((w) => (w.length > 5 ? w.slice(0, 5) : w));
}

function prepare(index) {
  const chunks = index.chunks.concat(KNOWLEDGE.chunks);
  const docs = chunks.map((c) => {
    const body = tokens(c.text);
    const head = tokens(c.title + ' ' + c.heading);
    const tf = new Map();
    body.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1));
    head.forEach((t) => tf.set(t, (tf.get(t) || 0) + 3)); // naslov vrijedi više
    return { chunk: c, tf, len: body.length + head.length * 3 };
  });
  const df = new Map();
  docs.forEach((d) => d.tf.forEach((_, t) => df.set(t, (df.get(t) || 0) + 1)));
  const avg = docs.reduce((n, d) => n + d.len, 0) / Math.max(docs.length, 1);
  return { docs, df, avg, n: docs.length, pages: index.pages };
}

const PREPARED = { hr: prepare(INDEX.hr), en: prepare(INDEX.en) };

function search(prep, query, pageUrl) {
  const q = Array.from(new Set(tokens(query)));
  const k1 = 1.4;
  const b = 0.7;
  return prep.docs.map((d) => {
    let score = 0;
    q.forEach((t) => {
      const f = d.tf.get(t);
      if (!f) return;
      const idf = Math.log(1 + (prep.n - prep.df.get(t) + 0.5) / (prep.df.get(t) + 0.5));
      score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.len / prep.avg));
    });
    const url = d.chunk.url;
    if (score > 0 && pageUrl && url === pageUrl) score *= 1.25; // stranica na kojoj je posjetitelj
    if (score > 0 && !url) score *= 1.3;                          // javna baza znanja
    else if (score > 0 && !/^\/blog\//.test(url) && !/^\/en\/blog\//.test(url)) score *= 1.15; // glavne stranice prije članaka
    return { score, chunk: d.chunk };
  }).filter((r) => r.score > 0).sort((a, b2) => b2.score - a.score);
}

function pickContext(lang, query, pageUrl) {
  let results = search(PREPARED[lang], query, pageUrl);
  if (lang === 'en') {
    // engleska verzija stranice je kraća; dopuni hrvatskim sadržajem
    results = results.concat(search(PREPARED.hr, query, null).map((r) => ({ score: r.score * 0.8, chunk: r.chunk })))
      .sort((a, b2) => b2.score - a.score);
  }
  const budget = LIMITS.contextChars;
  const picked = [];
  let used = 0;
  const perPage = {};
  for (const r of results) {
    const len = r.chunk.text.length;
    const pageKey = r.chunk.url || 'baza';
    if (used + len > budget) continue;
    if ((perPage[pageKey] || 0) >= 4) continue;
    picked.push(r.chunk);
    perPage[pageKey] = (perPage[pageKey] || 0) + 1;
    used += len;
    if (used > budget * 0.9) break;
  }
  return picked;
}

/** Putanje stranica na koje odgovor smije imati poveznicu. */
function allowedPaths() {
  const set = new Set();
  PREPARED.hr.pages.concat(PREPARED.en.pages).forEach((p) => set.add(p.url));
  ['/kontakt/', '/en/', '/primjeri/', '/pristupacnost/'].forEach((p) => set.add(p));
  return set;
}

module.exports = { pickContext, PREPARED, allowedPaths, tokens };
