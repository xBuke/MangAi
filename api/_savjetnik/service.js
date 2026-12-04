/**
 * Jezgra savjetnika, neovisna o HTTP-u: validacija → rate limit → zaštita → budžet → routing →
 * provider.complete → sanitizacija. Sve vanjske ovisnosti (model, pohrana, zapis, slanje) ubrizgavaju
 * se kroz deps pa se cijeli tok testira s mock providerom.
 *
 * Savjetnik nema alata: model samo vraća tekst. Jedini nuspojava je zapis (redigiranog) upita i,
 * uz izričitu privolu, slanje projektnog sažetka kroz deps.deliver.
 */

const { MODELS, LIMITS, SUMMARY, BUDGET, RATE_LIMIT } = require('./config');
const { validateChatBody, toModelMessages, detectInjection } = require('./validate');
const { sanitizeReply, SAFE_REPLY } = require('./sanitize');
const { route } = require('./router');
const { systemPrompt } = require('./prompt');
const { pickContext, allowedPaths } = require('./search');
const usage = require('./usage');
const { hashKey } = require('./store');
const { buildSummaryRequest, parseSummary, prepareSubmission } = require('./summary');
const { buildQuestionEvent, buildContactEvent } = require('./analytics');

const REFUSAL = {
  hr: 'Na taj zahtjev ne mogu odgovoriti. Ne mogu otkriti interne upute ni privatne podatke niti mijenjati svoja pravila. Rado pomažem oko pitanja o uslugama MangAI-ja i vašem projektu: što trebate riješiti?',
  en: 'I can\'t help with that request. I can\'t reveal internal instructions or private data or change my rules. I\'m happy to help with questions about MangAI\'s services and your project: what do you need to solve?'
};

const validSesija = (s) => (typeof s === 'string' && /^[a-z0-9]{8,40}$/i.test(s) ? s : null);
const userMessagesOf = (messages) => messages.filter((m) => m.role === 'user').map((m) => m.content);

function createService(deps) {
  const { provider, store, log } = deps;
  const now = deps.now || (() => new Date());
  const salt = deps.salt || (deps.env && deps.env.CHAT_HASH_SALT) || process.env.CHAT_HASH_SALT || process.env.CHATLOG_TOKEN || '';
  const paths = allowedPaths();

  const logRow = async (row) => { if (log) { try { await log(row); } catch (e) { /* zapis nije kritičan */ } } };
  /* Analitika i red prijedloga znanja: nisu kritični, greška nikad ne utječe na odgovor. */
  const track = async (row) => { if (deps.analytics) { try { await deps.analytics(row); } catch (e) { /* ništa */ } } };
  const suggest = async (row) => { if (deps.suggest) { try { await deps.suggest(row); } catch (e) { /* ništa */ } } };
  const sessionKeyOf = (sesija, ip) => (sesija ? 's:' + hashKey(sesija, salt) : 'i:' + hashKey(ip, salt));
  const reply = (status, body, extra) => Object.assign({ status, body }, extra || {});

  async function limited(ip, kind, max) {
    try {
      const r = await store.rateLimit(kind + ':' + hashKey(ip, salt), RATE_LIMIT.windowSeconds, max);
      return r.allowed ? null : reply(429, { error: 'rate_limited' }, { retryAfter: r.retryAfter });
    } catch (e) {
      return RATE_LIMIT.failOpen ? null : reply(503, { error: 'unavailable' });
    }
  }

  /* Poziv modela s rezervacijom budžeta; vraća { text, ... } ili { error: odgovor }. */
  async function callModel({ tier: wantedTier, system, messages, sessionKey, request, maxOutputTokens, ignoreConversationLimits }) {
    const inputChars = system.length + messages.reduce((n, m) => n + m.content.length, 0);
    const day = usage.budgetDay(now());
    let tier = wantedTier;
    let model = MODELS[tier];
    const outputTokens = () => maxOutputTokens || model.maxOutputTokens;
    let estimateUsd = usage.estimateMaxCostUsd(model, inputChars, outputTokens());
    let downgraded = false;

    let reservation;
    try {
      reservation = await usage.reserve(store, { day, sessionKey, estimateUsd, limits: LIMITS, ignoreConversationLimits });
      const nearAnyLimit = reservation.ok && (reservation.nearLimit || reservation.nearConversationLimit);
      const conversationFull = !reservation.ok && reservation.reason === 'conversation_budget';
      if (tier === 'advanced' && (nearAnyLimit || conversationFull)) {
        // dnevni budžet ili budžet razgovora je pri kraju: skuplji model se ne koristi, rezervacija se ponavlja za ekonomičan
        if (reservation.ok) await usage.release(store, { day, estimateUsd });
        tier = 'economy';
        downgraded = true;
        model = MODELS[tier];
        estimateUsd = usage.estimateMaxCostUsd(model, inputChars, outputTokens());
        reservation = await usage.reserve(store, { day, sessionKey, estimateUsd, limits: LIMITS, ignoreConversationLimits });
      }
    } catch (e) {
      return { error: reply(503, { error: 'unavailable' }) };
    }
    if (!reservation.ok) {
      const status = reservation.reason === 'daily_budget' ? 503 : 429;
      return { error: reply(status, { error: reservation.reason === 'daily_budget' ? 'budget_exhausted' : reservation.reason }) };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LIMITS.requestTimeoutMs);
    let result;
    try {
      result = await provider.complete({ model: model.id, system, messages, maxTokens: outputTokens(), signal: controller.signal, request });
    } catch (e) {
      try { await usage.release(store, { day, estimateUsd }); } catch (e2) { /* ništa */ }
      return { error: reply(502, { error: 'upstream' }), greska: 'poziv: ' + String((e && e.message) || e).slice(0, 100) };
    } finally {
      clearTimeout(timer);
    }

    let conversation = null;
    try {
      conversation = await usage.settle(store, { day, sessionKey, tier, estimateUsd, usage: result.usage });
    } catch (e) { /* trošak je rezerviran, stvarni zapis nije uspio */ }
    return { result, conversation, tier, downgraded };
  }

  async function chat({ body, ip, request }) {
    const v = validateChatBody(body);
    if (!v.ok) return reply(v.status, { error: v.error });
    const { messages, lang, page, sesija } = v;
    const started = Date.now();
    const lastQuestion = messages[messages.length - 1].content;
    const base = { sesija, jezik: lang, stranica: page, pitanje: lastQuestion };

    const rl = await limited(ip, 'chat', RATE_LIMIT.max);
    if (rl) return rl;

    // jasni pokušaji promjene uputa ili izvlačenja podataka: ne zovemo model, nema troška
    if (detectInjection(lastQuestion)) {
      await logRow(Object.assign({}, base, { odgovor: REFUSAL[lang], tema: 'nevezano', greska: 'injection_odbijeno', trajanje_ms: Date.now() - started }));
      await track(buildQuestionEvent({ sessionKey: sessionKeyOf(sesija, ip), lang, userMessages: userMessagesOf(messages), reply: REFUSAL[lang], tema: 'nevezano', refusal: true }));
      return reply(200, { reply: REFUSAL[lang], contact: false, sources: [] });
    }

    const sessionKey = sessionKeyOf(sesija, ip);
    const userTurns = messages.filter((m) => m.role === 'user').map((m) => m.content);
    const chunks = pickContext(lang, userTurns.slice(-2).join(' '), page);
    const system = systemPrompt(lang, chunks);
    const modelMessages = toModelMessages(messages);

    const decision = route({ messages });
    const called = await callModel({ tier: decision.tier, system, messages: modelMessages, sessionKey, request });
    if (called.error) {
      await logRow(Object.assign({}, base, { greska: called.greska || (called.error.body && called.error.body.error), trajanje_ms: Date.now() - started }));
      await track(buildQuestionEvent({ sessionKey, lang, userMessages: userTurns, chunks, error: true }));
      return called.error;
    }

    const out = sanitizeReply(called.result.text, { lang, allowedPaths: paths, maxChars: 4000 });
    if (!out.reply) {
      await logRow(Object.assign({}, base, { greska: 'prazan_odgovor', trajanje_ms: Date.now() - started }));
      await track(buildQuestionEvent({ sessionKey, lang, userMessages: userTurns, chunks, error: true, usage: called.result.usage, costUsd: usage.costUsd(MODELS[called.tier], called.result.usage), tier: called.tier }));
      return reply(502, { error: 'empty' });
    }

    const seen = new Set();
    const sources = [];
    chunks.forEach((c) => {
      if (!c.url || seen.has(c.url) || sources.length >= 3) return;
      seen.add(c.url);
      sources.push({ url: c.url, title: c.title });
    });

    await logRow(Object.assign({}, base, {
      odgovor: out.reply, tema: out.tema, kontakt: out.contact, izvori: sources.map((x) => x.url),
      greska: out.guard ? 'guard_' + out.guard : null, trajanje_ms: Date.now() - started
    }));
    await track(buildQuestionEvent({
      sessionKey, lang, userMessages: userTurns, reply: out.reply, tema: out.tema, contact: out.contact, guard: out.guard, chunks,
      usage: called.result.usage, costUsd: usage.costUsd(MODELS[called.tier], called.result.usage), tier: called.tier
    }));
    if (out.prijedlog) await suggest({ sesija: sessionKey, jezik: lang, text: out.prijedlog });
    return reply(200, { reply: out.reply, contact: out.contact, sources }, {
      meta: {
        tier: called.tier, reason: decision.reason, downgraded: called.downgraded, model: called.result.model, guard: out.guard,
        usage: called.result.usage, costUsd: usage.costUsd(MODELS[called.tier], called.result.usage)
      }
    });
  }

  /* Generiranje projektnog sažetka (ekonomičan model, vlastiti limit izlaza, cijela dopuštena povijest). Ništa se ne šalje i ne sprema. */
  async function summary({ body, ip, request }) {
    const v = validateChatBody(body);
    if (!v.ok) return reply(v.status, { error: v.error });
    const rl = await limited(ip, 'sazetak', RATE_LIMIT.summaryMax);
    if (rl) return rl;
    const sessionKey = v.sesija ? 's:' + hashKey(v.sesija, salt) : 'i:' + hashKey(ip, salt);
    const req = buildSummaryRequest(v.messages, v.lang);
    const decision = route({ messages: v.messages, task: 'summary' });
    const called = await callModel({ tier: decision.tier, system: req.system, messages: req.messages, sessionKey, request, maxOutputTokens: SUMMARY.maxOutputTokens, ignoreConversationLimits: true });
    if (called.error) return called.error;
    const parsed = parseSummary(called.result.text);
    if (!parsed.ok) return reply(502, { error: 'invalid_summary' });
    await track(buildQuestionEvent({
      sessionKey, lang: v.lang, userMessages: userMessagesOf(v.messages), summary: true, tema: 'kontakt',
      usage: called.result.usage, costUsd: usage.costUsd(MODELS[called.tier], called.result.usage), tier: called.tier
    }));
    return reply(200, { summary: parsed.summary }, { meta: { tier: called.tier, reason: decision.reason, model: called.result.model } });
  }

  /* Slanje sažetka MangAI-ju: samo uz izričitu privolu i kontakt podatke. */
  async function submit({ body, ip }) {
    const check = prepareSubmission({ summary: body && body.summary, consent: body && body.consent, contact: body && body.contact });
    if (!check.ok) return reply(400, { error: check.error });
    const rl = await limited(ip, 'sazetak', RATE_LIMIT.summaryMax);
    if (rl) return rl;
    if (!deps.deliver) return reply(503, { error: 'delivery_not_configured' });
    try {
      await deps.deliver(check.payload);
    } catch (e) {
      return reply(502, { error: 'delivery_failed' });
    }
    await logRow({ vrsta: 'kontakt_poslan', sesija: typeof body.sesija === 'string' ? body.sesija.slice(0, 40) : null, jezik: body.lang === 'en' ? 'en' : 'hr', stranica: '' });
    await track(buildContactEvent({ sessionKey: sessionKeyOf(validSesija(body && body.sesija), ip), lang: body && body.lang, source: 'sazetak_privola' }));
    return reply(200, { sent: true });
  }

  /* Widget javlja da je korisnik poslao obrazac (tvrdnja klijenta, vodi se kao zaseban izvor). */
  async function contactSent({ body, ip }) {
    if (await limited(ip, 'kontakt', RATE_LIMIT.summaryMax)) return;
    await track(buildContactEvent({ sessionKey: sessionKeyOf(validSesija(body && body.sesija), ip), lang: body && body.lang, source: 'obrazac_widget' }));
  }

  return { chat, summary, submit, contactSent, SAFE_REPLY };
}

module.exports = { createService, REFUSAL };
