/**
 * Središnja konfiguracija savjetnika: modeli, ograničenja, budžet, rate limit i čuvanje upita.
 * Jedino mjesto na kojem se mijenjaju identifikatori modela i cijene po tokenu.
 * Vrijednosti se mogu nadjačati varijablama okruženja (nazivi uz svaku vrijednost).
 */

function num(name, fallback) {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/*
 * Razine modela. "advanced" (Sonnet) vodi svaki razgovor (Markova odluka 5. 12. 2026.); "economy" (Haiku) radi sažetak
 * i kartice za kontakt te preuzima razgovor kad se približi dnevni budžet ili budžet razgovora.
 * Cijene su USD po milijun tokena i služe samo za procjenu troška; provjeriti prema službenom cjeniku
 * pružatelja prije puštanja u rad.
 */
const MODELS = {
  economy: {
    provider: 'anthropic',
    id: process.env.CHAT_MODEL_ECONOMY || process.env.CHAT_MODEL || 'claude-haiku-5-5',
    maxOutputTokens: num('CHAT_MAX_OUTPUT_ECONOMY', 800),   // savjetodavni odgovor s potpitanjem ne stane u 500
    price: { inputPerMTok: num('CHAT_PRICE_IN_ECONOMY', 1), outputPerMTok: num('CHAT_PRICE_OUT_ECONOMY', 5) }
  },
  advanced: {
    provider: 'anthropic',
    id: process.env.CHAT_MODEL_ADVANCED || 'claude-sonnet-5-5',
    maxOutputTokens: num('CHAT_MAX_OUTPUT_ADVANCED', 1200),
    price: { inputPerMTok: num('CHAT_PRICE_IN_ADVANCED', 3), outputPerMTok: num('CHAT_PRICE_OUT_ADVANCED', 15) }
  }
};

const LIMITS = {
  maxBodyBytes: 60000,
  maxMessages: 40,            // poruka povijesti (posjetitelj i savjetnik zajedno)
  maxMessageChars: 1000,      // jedna poruka posjetitelja; veće se odbija, ne skraćuje
  maxAssistantChars: 5000,    // jedan odgovor savjetnika u povijesti
  maxTotalChars: 24000,       // zbroj svih poruka u zahtjevu; starije poruke otpadaju prve
  maxPageChars: 200,
  contextChars: 8000,         // znakova sadržaja stranice po pitanju
  maxConversationTurns: 30,   // upita po razgovoru
  summaryMaxFieldChars: 600,
  requestTimeoutMs: 25000
};

/* Sažetak upita ima vlastiti limit izlaza: polja u JSON-u ne stanu u limit ekonomične razine. */
const SUMMARY = {
  maxOutputTokens: num('CHAT_MAX_OUTPUT_SUMMARY', 1500)
};

const BUDGET = {
  dailyUsd: num('CHAT_DAILY_BUDGET_USD', 10),            // tvrdo ograničenje po danu (Europe/Zagreb)
  conversationUsd: num('CHAT_CONVERSATION_BUDGET_USD', 1),
  softStopRatio: 0.8,                                   // iznad toga svi upiti idu na ekonomičan model
  charsPerToken: 3                                      // pesimistična procjena ulaznih tokena
};

const RATE_LIMIT = {
  windowSeconds: num('CHAT_RATE_WINDOW_S', 600),
  max: num('CHAT_RATE_MAX', 25),
  summaryMax: num('CHAT_RATE_SUMMARY_MAX', 5),
  failOpen: false                                       // ako brojač nije dostupan, zahtjev se odbija
};

const RETENTION = {
  days: num('CHAT_RETENTION_DAYS', 30),                 // koristi ga i funkcija savjetnik_ocisti u bazi
  maxLoggedChars: 600
};

/* Pojmovi koje odgovor nikad ne smije sadržavati (zarez-odvojeno, npr. imena klijenata). */
const BLOCKED_TERMS = (process.env.CHAT_BLOCKED_TERMS || '').split(',').map((s) => s.trim()).filter(Boolean);

const DEFAULT_PROVIDER = 'anthropic';

module.exports = { MODELS, LIMITS, SUMMARY, BUDGET, RATE_LIMIT, RETENTION, BLOCKED_TERMS, DEFAULT_PROVIDER };
