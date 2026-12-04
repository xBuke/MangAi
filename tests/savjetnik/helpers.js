/* Pomoćni alati za testove savjetnika: mock provider, memorijska pohrana, sastavljanje servisa. */

const { createService } = require('../../api/_savjetnik/service');
const { MODELS } = require('../../api/_savjetnik/config');

/* Imena koja se nikad ne smiju pojaviti u uputama, indeksu i bazi znanja (dio je izmišljen, služi kao provjera). */
const CLIENT_NAMES = ['Govorko', 'Vinarija Primjerak', 'Hotel Testni'];
const MBO = '12345678';

const user = (content) => ({ role: 'user', content });
const body = (messages, extra) => Object.assign({ messages, lang: 'hr', page: '/', sesija: 'testsesija01' }, extra || {});

/* Mock modela: odgovor je tekst ili funkcija (zahtjev) => tekst; svi pozivi se bilježe u calls. */
function createMockProvider(reply) {
  const calls = [];
  return {
    name: 'mock',
    calls,
    configured: () => true,
    async complete(req) {
      calls.push(req);
      const text = typeof reply === 'function' ? reply(req) : reply;
      const chars = String(req.system || '').length + req.messages.reduce((n, m) => n + m.content.length, 0);
      return {
        text,
        usage: { inputTokens: Math.ceil(chars / 4), outputTokens: Math.ceil(String(text).length / 4) + 1 },
        stopReason: 'end_turn',
        model: req.model
      };
    }
  };
}

/* Memorijska pohrana istog sučelja kao store.js; operacije su sinkrone unutar jedne naredbe pa su atomarne. */
function createMemoryStore(opts) {
  const failing = Boolean(opts && opts.failing);
  const guard = () => { if (failing) throw new Error('pohrana nije dostupna'); };
  const counters = {};
  const store = {
    days: {},
    convs: {},
    async rateLimit(key, windowSeconds, max) {
      guard();
      counters[key] = (counters[key] || 0) + 1;
      return { allowed: counters[key] <= max, count: counters[key], retryAfter: windowSeconds };
    },
    async reserveBudget(day, usd, limitUsd) {
      guard();
      const spent = store.days[day] || 0;
      if (spent + usd > limitUsd) return { allowed: false, spentUsd: spent };
      store.days[day] = spent + usd;
      return { allowed: true, spentUsd: store.days[day] };
    },
    async adjustBudget(day, deltaUsd) {
      guard();
      store.days[day] = (store.days[day] || 0) + deltaUsd;
    },
    async conversationState(sessionKey) {
      guard();
      return Object.assign({ queries: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 }, store.convs[sessionKey]);
    },
    async recordConversation(sessionKey, usage) {
      guard();
      const c = Object.assign({ queries: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 }, store.convs[sessionKey]);
      c.queries += 1;
      c.inputTokens += usage.inputTokens;
      c.outputTokens += usage.outputTokens;
      c.costUsd += usage.costUsd;
      store.convs[sessionKey] = c;
      return c;
    }
  };
  return store;
}

function makeService(reply, opts) {
  const provider = createMockProvider(reply);
  const store = (opts && opts.store) || createMemoryStore();
  const logs = [];
  const delivered = [];
  const service = createService({
    provider,
    store,
    salt: 'test-sol',
    log: async (row) => { logs.push(row); },
    deliver: async (payload) => { delivered.push(payload); }
  });
  return { service, provider, store, logs, delivered };
}

module.exports = { createMockProvider, createMemoryStore, makeService, user, body, CLIENT_NAMES, MBO, MODELS };
