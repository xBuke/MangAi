/**
 * MangAI savjetnik – odgovara na pitanja posjetitelja iz javne baze znanja i sadržaja mangai.hr.
 *
 * POST /api/chat
 *   { "messages": [{ "role": "user"|"assistant", "content": "..." }], "lang": "hr"|"en", "page": "/usluge/", "sesija": "...", "kontekst": ""|"javni"|"poslovni" }
 * → { "reply": "...", "contact": true|false, "sources": [{ "url", "title" }] }
 *
 *   { "event": "sazetak", "messages": [...] }                       → { "summary": {...} }   (ništa se ne šalje)
 *   Savjetnik ne šalje upite: sažetak se u pregledniku prenosi u obrazac za upit, a šalje ga posjetitelj.
 *   { "event": "kontakt_poslan" }                                   → 204 (statistika)
 *   { "event": "kartica", "messages": [...] }                       → { "kartica": {...} }   (sažetak + kontakt iz razgovora; ništa se ne sprema)
 *   { "event": "lead", "messages": [...], "kartica": {...}, "privola": true } → { "ok": true, "id" }  (CRM ureda + obavijest Marku)
 *
 * Logika je u api/_savjetnik/ (config.js: modeli, budžet, ograničenja; providers/: sloj prema modelu;
 * scripts/sql/savjetnik_sigurnost.sql: rate limit i budžet u Supabaseu).
 *
 * Varijable okruženja na Vercelu: ANTHROPIC_* (vidi providers/anthropic.js), CHATLOG_SUPABASE_URL,
 * CHATLOG_SUPABASE_KEY, CHATLOG_TOKEN, nije obavezno CHAT_HASH_SALT, CHAT_DAILY_BUDGET_USD,
 * CHAT_RETENTION_DAYS, CHAT_MODEL_ECONOMY, CHAT_MODEL_ADVANCED, CHAT_BLOCKED_TERMS.
 */

const config = require('./_savjetnik/config');
const { getProvider } = require('./_savjetnik/providers');
const { createSupabaseStore } = require('./_savjetnik/store');
const { createLogger } = require('./_savjetnik/log');
const { createAnalyticsWriter } = require('./_savjetnik/analytics-store');
const { createService } = require('./_savjetnik/service');
const { createScanLoader } = require('./_savjetnik/sken');
const { pickContext } = require('./_savjetnik/search');
const { systemPrompt } = require('./_savjetnik/prompt');
const officeDb = require('./admin/_office/db');

const ALLOWED_ORIGINS = [/^https:\/\/(www\.)?mangai\.hr$/, /^https:\/\/[a-z0-9-]+\.vercel\.app$/, /^http:\/\/localhost(:\d+)?$/];

function send(res, status, body, headers) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  Object.keys(headers || {}).forEach((k) => res.setHeader(k, headers[k]));
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    if (req.body.length > config.LIMITS.maxBodyBytes) throw new Error('too large');
    return JSON.parse(req.body);
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > config.LIMITS.maxBodyBytes) throw new Error('too large');
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

/* Vercel zamrzne funkciju čim pošalje odgovor; waitUntil drži je živom dok se zapis ne spremi. */
function waitUntil(promise) {
  const ctx = globalThis[Symbol.for('@vercel/request-context')];
  const store = ctx && typeof ctx.get === 'function' ? ctx.get() : null;
  if (store && typeof store.waitUntil === 'function') {
    store.waitUntil(promise);
    return null;
  }
  return promise;
}

const provider = getProvider(config.DEFAULT_PROVIDER);
const store = createSupabaseStore();
const logUpit = createLogger();
/* Zapis ide u pozadinu (waitUntil); ako pozadina nije dostupna, čeka se prije odgovora. */
const analytics = createAnalyticsWriter();
const service = createService({
  provider, store, log: (row) => waitUntil(logUpit(row)),
  analytics: (row) => waitUntil(analytics.event(row)), suggest: (row) => waitUntil(analytics.suggestion(row)),
  loadScan: createScanLoader(),
  /* CRM ureda (office.leads) i obavijest Marku; bez konfiguracije ureda kartica vraća 503, a widget nudi obrazac */
  leadDb: officeDb.ready() ? officeDb : null,
  preview: process.env.VERCEL_ENV !== 'production',
  background: (p) => { const pending = waitUntil(p); return pending; },
  /* FormSubmit iza Cloudflarea odbija zahtjeve s Vercela (403 „Just a moment”, provjereno 5. 12. 2026.), pa obavijest šalje
     preglednik posjetitelja (widget), kao stranica skenera. notifyLead ostaje za slanje sa poslužitelja kad se spoji Zoho ureda. */
  notify: async () => ({ ok: false, via: 'preglednik' })
});

module.exports = async function handler(req, res) {
  const origin = req.headers.origin || '';
  if (origin && ALLOWED_ORIGINS.some((re) => re.test(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return send(res, 204, {});
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' });
  if (origin && !ALLOWED_ORIGINS.some((re) => re.test(origin))) return send(res, 403, { error: 'forbidden' });

  if (!provider.configured() || !store.configured()) return send(res, 503, { error: 'not_configured' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';

  let body;
  try { body = await readBody(req); } catch (e) { return send(res, e && e.message === 'too large' ? 413 : 400, { error: e && e.message === 'too large' ? 'too_large' : 'bad_request' }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'bad_request' });

  if (body.event === 'kontakt_poslan') {
    const sesija = typeof body.sesija === 'string' && /^[a-z0-9]{8,40}$/i.test(body.sesija) ? body.sesija : null;
    const pending = waitUntil(logUpit({ vrsta: 'kontakt_poslan', sesija, jezik: body.lang === 'en' ? 'en' : 'hr', stranica: typeof body.page === 'string' ? body.page.slice(0, 200) : '' }));
    if (pending) await pending;
    await service.contactSent({ body, ip });
    return send(res, 204, {});
  }

  let out;
  if (body.event === 'sazetak') out = await service.summary({ body, ip, request: req });
  else if (body.event === 'kartica') out = await service.draft({ body, ip, request: req });
  else if (body.event === 'lead') out = await service.submitLead({ body, ip, request: req });
  else out = await service.chat({ body, ip, request: req });

  const headers = out.retryAfter ? { 'Retry-After': String(out.retryAfter) } : {};
  /* Razina modela i potrošnja odgovora (bez tajni); koristi ih scripts/savjetnik-scenariji.js. */
  if (out.meta && out.meta.usage) {
    headers['X-Savjetnik-Tier'] = String(out.meta.tier);
    headers['X-Savjetnik-Tokens'] = (out.meta.usage.inputTokens || 0) + '/' + (out.meta.usage.outputTokens || 0);
    headers['X-Savjetnik-Cost-Usd'] = Number(out.meta.costUsd || 0).toFixed(6);
  }
  return send(res, out.status, out.body, headers);
};

module.exports.pickContext = pickContext;
module.exports.systemPrompt = systemPrompt;
