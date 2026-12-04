/**
 * Token i trošak po razgovoru, procjena prije poziva i dnevni budžet s tvrdim zaustavljanjem.
 * Stanje (potrošnja po danu i po razgovoru) živi u pohrani (Supabase), ne u memoriji instance.
 */

const { MODELS, BUDGET } = require('./config');

function costUsd(modelCfg, usage) {
  const p = modelCfg.price;
  return ((usage.inputTokens || 0) * p.inputPerMTok + (usage.outputTokens || 0) * p.outputPerMTok) / 1e6;
}

/** Pesimistična gornja procjena troška poziva (cijeli ulaz + najviše dopušteni izlaz). */
function estimateMaxCostUsd(modelCfg, inputChars, maxOutputTokens) {
  const inTokens = Math.ceil(inputChars / BUDGET.charsPerToken) + 50;
  return costUsd(modelCfg, { inputTokens: inTokens, outputTokens: maxOutputTokens });
}

/** Dan u zoni Europe/Zagreb (YYYY-MM-DD); budžet se resetira ponoć po zagrebačkom vremenu. */
function budgetDay(now) {
  const d = now || new Date();
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zagreb', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t).value;
  return get('year') + '-' + get('month') + '-' + get('day');
}

/**
 * Rezervira procijenjeni trošak prije poziva. Ako bi dnevni budžet bio prekoračen, poziv se NE radi.
 * nearLimit: dnevni budžet je pri kraju; nearConversationLimit: razgovor je potrošio većinu svog budžeta.
 * ignoreConversationLimits (projektni sažetak): zaključak razgovora ne smije blokirati sažetak; dnevni budžet i dalje vrijedi.
 * @returns {Promise<{ok:true, nearLimit:boolean, nearConversationLimit:boolean} | {ok:false, reason:'daily_budget'|'conversation_budget'|'conversation_turns'}>}
 */
async function reserve(store, { day, sessionKey, estimateUsd, limits, ignoreConversationLimits }) {
  let nearConversationLimit = false;
  if (!ignoreConversationLimits) {
    const conv = await store.conversationState(sessionKey);
    if (conv.queries >= limits.maxConversationTurns) return { ok: false, reason: 'conversation_turns' };
    if (conv.costUsd + estimateUsd > BUDGET.conversationUsd) return { ok: false, reason: 'conversation_budget' };
    nearConversationLimit = conv.costUsd + estimateUsd >= BUDGET.conversationUsd * BUDGET.softStopRatio;
  }
  const res = await store.reserveBudget(day, estimateUsd, BUDGET.dailyUsd);
  if (!res.allowed) return { ok: false, reason: 'daily_budget' };
  return { ok: true, nearLimit: res.spentUsd >= BUDGET.dailyUsd * BUDGET.softStopRatio, nearConversationLimit };
}

/** Nakon poziva: ispravlja rezervaciju na stvarni trošak i zbraja tokene razgovora. */
async function settle(store, { day, sessionKey, tier, estimateUsd, usage }) {
  const actual = costUsd(MODELS[tier], usage);
  await store.adjustBudget(day, actual - estimateUsd);
  return store.recordConversation(sessionKey, { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, costUsd: actual });
}

/** Poziv nije uspio: rezervacija se vraća. */
async function release(store, { day, estimateUsd }) {
  await store.adjustBudget(day, -estimateUsd);
}

module.exports = { costUsd, estimateMaxCostUsd, budgetDay, reserve, settle, release };
