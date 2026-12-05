'use strict';
/**
 * Adapteri pružatelja AI modela. Identitet agenta (uloga, prompt, kontekst) živi u bazi i ne ovisi o adapteru:
 * agent sutra može raditi na drugom pružatelju promjenom jednog retka u tablici office.agents / office.models.
 *
 * Svaki adapter ima isto sučelje:
 *   configured()            je li pristup postavljen (bez mrežnog poziva)
 *   generate(o)             jedan poziv; vraća { content, text, toolCalls, stopReason, usage, model, requestId, rate, durationMs }
 *   stream(o)               isto, ali kao asinkroni generator ({ type: 'text', text } ... { type: 'done', result })
 *   listModels(ctx)         dostupni modeli (provjera konfiguracije bez troška tokena)
 *   supportsTools           podržava li adapter pozive alata
 * Greške su uvijek ProviderError s poljima code, status, retryable, retryAfter, uncertain.
 * Nazivi i cijene modela NISU u kodu: dolaze iz tablice office.models.
 */

const E = process.env;

class ProviderError extends Error {
  constructor(code, o) {
    super((o && o.message) || code);
    this.code = code;
    this.status = (o && o.status) || 0;
    this.retryable = Boolean(o && o.retryable);
    this.retryAfter = (o && o.retryAfter) || 0;
    this.uncertain = Boolean(o && o.uncertain); // ne zna se je li pružatelj obradio (i naplatio) zahtjev
  }
}

const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0);

function fromStatus(status, type, message, retryAfter) {
  const msg = String(message || type || '').slice(0, 300);
  if (status === 401) return new ProviderError('auth', { status, message: msg });
  if (status === 403) return new ProviderError('permission', { status, message: msg });
  if (status === 404) return new ProviderError('not_found', { status, message: msg });
  if (status === 413) return new ProviderError('too_large', { status, message: msg });
  if (status === 429) return new ProviderError('rate_limit', { status, message: msg, retryable: true, retryAfter: retryAfter || 30 });
  if (status === 529 || status === 503) return new ProviderError('overloaded', { status, message: msg, retryable: true, retryAfter: retryAfter || 20 });
  if (status >= 500) return new ProviderError('server', { status, message: msg, retryable: true, retryAfter: retryAfter || 15, uncertain: true });
  return new ProviderError('invalid_request', { status, message: msg });
}

function fromThrown(e) {
  if (e instanceof ProviderError) return e;
  const name = e && e.name;
  if (name === 'TimeoutError' || name === 'AbortError') return new ProviderError('timeout', { retryable: true, uncertain: true, message: 'istek vremena' });
  return new ProviderError('network', { retryable: true, uncertain: true, message: String(e && e.message).slice(0, 200) });
}

/* ------------------------------------------------------------------ Anthropic */

const A_API = 'https://api.anthropic.com';
const A_VERSION = () => E.OFFICE_ANTHROPIC_VERSION || '2026-10-21';

function wif() {
  return {
    ruleId: E.OFFICE_ANTHROPIC_FEDERATION_RULE_ID,
    orgId: E.OFFICE_ANTHROPIC_ORGANIZATION_ID || E.ANTHROPIC_ORGANIZATION_ID,
    serviceAccountId: E.OFFICE_ANTHROPIC_SERVICE_ACCOUNT_ID,
    workspaceId: E.OFFICE_ANTHROPIC_WORKSPACE_ID
  };
}

/** 'key' | 'wif' | null. Namjerno se NE koristi servisni račun javnog savjetnika (ANTHROPIC_FEDERATION_RULE_ID). */
function anthropicMode() {
  if (E.OFFICE_ANTHROPIC_KEY) return 'key';
  const w = wif();
  return w.ruleId && w.orgId && w.serviceAccountId ? 'wif' : null;
}

let cachedAccess = null;
let pendingAccess = null;

async function exchange(oidcToken) {
  const base = oidcToken || E.VERCEL_OIDC_TOKEN;
  if (!base) throw new ProviderError('auth', { message: 'nema Vercel OIDC tokena' });
  const w = wif();
  // Pravilo federacije može tražiti audience s kosom crtom na kraju ili bez nje; proba se oboje.
  // Za svaki pokušaj uzima se novi Vercelov token (izdavatelj ima zaštitu od ponovne upotrebe istog tokena).
  const audiences = Array.from(new Set([E.OFFICE_ANTHROPIC_AUDIENCE, A_API, A_API + '/'].filter(Boolean)));
  let last = new ProviderError('auth', { message: 'razmjena tokena nije uspjela' });
  for (const aud of audiences) {
    // Vercelov OIDC token ima audience https://vercel.com/<tim>; Anthropic traži svoj
    const v = await fetch('https://oidc.vercel.com/~token', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ token: base, aud }),
      signal: AbortSignal.timeout(8000)
    });
    const vd = await v.json().catch(() => ({}));
    if (!v.ok || typeof vd.token !== 'string') {
      last = new ProviderError('auth', { status: v.status, message: 'Vercel razmjena tokena nije uspjela (' + v.status + ')' });
      continue;
    }
    const body = {
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: vd.token,
      federation_rule_id: w.ruleId,
      organization_id: w.orgId,
      service_account_id: w.serviceAccountId
    };
    if (w.workspaceId) body.workspace_id = w.workspaceId;
    const r = await fetch(A_API + '/v1/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000)
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && typeof d.access_token === 'string') {
      const life = Number(d.expires_in) > 0 ? Number(d.expires_in) : 300;
      return { token: d.access_token, expiresAt: Date.now() + life * 1000 };
    }
    // razlog odbijanja (bez tajni) ide u poruku greške da se u uredu vidi što treba popraviti u pravilu
    const why = [d.error && (d.error.type || d.error), d.error_description || (d.error && d.error.message)]
      .filter((x) => typeof x === 'string').join(': ').slice(0, 220);
    last = new ProviderError('auth', { status: r.status, message: 'Anthropic razmjena tokena nije uspjela (' + r.status + (why ? ', ' + why : '') + ')' });
    if (r.status >= 500) break;
  }
  throw last;
}

async function anthropicAuth(ctx) {
  const mode = anthropicMode();
  if (mode === 'key') return { 'x-api-key': E.OFFICE_ANTHROPIC_KEY };
  if (mode !== 'wif') throw new ProviderError('not_configured', { message: 'Anthropic pristup nije postavljen' });
  if (!cachedAccess || cachedAccess.expiresAt - Date.now() < 60000) {
    if (!pendingAccess) {
      pendingAccess = exchange(ctx && ctx.oidcToken)
        .then((t) => { cachedAccess = t; return t; })
        .finally(() => { pendingAccess = null; });
    }
    await pendingAccess;
  }
  return { authorization: 'Bearer ' + cachedAccess.token };
}

function anthropicBody(o, withEffort) {
  const body = { model: o.model, max_tokens: o.maxTokens, messages: o.messages };
  if (o.system && o.system.length) {
    body.system = o.system.filter((b) => b && b.text).map((b) => (b.cache
      ? { type: 'text', text: b.text, cache_control: { type: 'ephemeral' } }
      : { type: 'text', text: b.text }));
  }
  if (o.tools && o.tools.length) body.tools = o.tools;
  if (withEffort && o.effort) body.output_config = { effort: o.effort };
  // Petlja alata: automatska oznaka keša ide na zadnji blok razgovora i pomiče se sa svakim korakom, pa idući poziv
  // dotadašnje korake čita iz keša umjesto da ih ponovno plaća u punoj cijeni. Uz oznaku na zajedničkom bloku to su dvije od četiri.
  if (o.cacheThread) body.cache_control = { type: 'ephemeral' };
  return body;
}

function anthropicRate(headers) {
  const h = (k) => headers.get(k);
  return {
    requests_remaining: h('anthropic-ratelimit-requests-remaining'),
    input_tokens_remaining: h('anthropic-ratelimit-input-tokens-remaining'),
    output_tokens_remaining: h('anthropic-ratelimit-output-tokens-remaining'),
    retry_after: h('retry-after')
  };
}

function anthropicResult(data, o, headers, started) {
  const u = data.usage;
  if (!u || !Number.isFinite(Number(u.input_tokens)) || !Number.isFinite(Number(u.output_tokens))) {
    throw new ProviderError('usage_unknown', { uncertain: true, message: 'odgovor bez podataka o potrošnji' });
  }
  const content = Array.isArray(data.content) ? data.content : [];
  // Tekst s navodima iz web pretrage stiže razlomljen na više blokova usred rečenice: takvi se spajaju bez prijeloma.
  let text = '', cited = false; const sources = new Map();
  for (const b of content) {
    if (b.type !== 'text') continue;
    const has = Array.isArray(b.citations) && b.citations.length > 0;
    text += (text && !has && !cited ? '\n' : '') + (b.text || '');
    cited = has;
    if (has) for (const c of b.citations) if (c && /^https:\/\//.test(String(c.url || '')) && !sources.has(c.url)) sources.set(c.url, String(c.title || c.url));
  }
  return {
    content,
    text: text.trim(),
    raw: text, // neobrezano: kad se odrezan odgovor nastavlja, razmak na spoju ne smije nestati
    sources: Array.from(sources, ([url, title]) => ({ url, title })),
    toolCalls: content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, input: b.input || {} })),
    stopReason: data.stop_reason || null,
    usage: {
      input: num(u.input_tokens),
      output: num(u.output_tokens),
      cacheWrite: num(u.cache_creation_input_tokens),
      cacheRead: num(u.cache_read_input_tokens),
      searches: num(u.server_tool_use && u.server_tool_use.web_search_requests)
    },
    model: data.model || o.model,
    requestId: (headers && headers.get('request-id')) || data.id || null,
    rate: headers ? anthropicRate(headers) : {},
    durationMs: Date.now() - started
  };
}

// Ako API odbije automatsku oznaku keša razgovora, ova instanca je više ne šalje (posao ne smije stati zbog uštede).
let threadCacheOk = true;

async function anthropicPost(o, stream) {
  const auth = await anthropicAuth(o);
  const send = (withEffort, withCache) => fetch(A_API + '/v1/messages', {
    method: 'POST',
    headers: Object.assign({ 'content-type': 'application/json', 'anthropic-version': A_VERSION() }, auth),
    body: JSON.stringify(Object.assign(anthropicBody(Object.assign({}, o, { cacheThread: withCache }), withEffort), stream ? { stream: true } : {})),
    signal: AbortSignal.timeout(o.timeoutMs || 120000)
  });
  let cache = Boolean(o.cacheThread) && threadCacheOk;
  let r = await send(true, cache);
  if (r.status === 400 && cache) {
    // zahtjev s 400 nije obrađen ni naplaćen: ako je razlog oznaka keša, ponovi bez nje
    const d = await r.clone().json().catch(() => ({}));
    if (/cache_control/i.test(String((d && d.error && d.error.message) || ''))) { threadCacheOk = false; cache = false; r = await send(true, false); }
  }
  // model ili verzija API-ja koja ne prima output_config: ponovi bez te postavke (zahtjev s 400 nije obrađen ni naplaćen)
  if (r.status === 400 && o.effort) r = await send(false, cache);
  if (r.status === 401) cachedAccess = null;
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw fromStatus(r.status, d && d.error && d.error.type, d && d.error && d.error.message, num(r.headers.get('retry-after')));
  }
  return r;
}

async function* sse(response) {
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of response.body) {
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.search(/\r?\n\r?\n/)) !== -1) {
      const raw = buf.slice(0, i);
      buf = buf.slice(i + (buf[i] === '\r' ? 4 : 2));
      const data = raw.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
      if (data && data !== '[DONE]') {
        try { yield JSON.parse(data); } catch (e) { /* nepotpun događaj se preskače */ }
      }
    }
  }
}

const anthropic = {
  id: 'anthropic',
  supportsTools: true,
  configured: () => anthropicMode(),

  async generate(o) {
    const started = Date.now();
    try {
      const r = await anthropicPost(o, false);
      const data = await r.json();
      return anthropicResult(data, o, r.headers, started);
    } catch (e) { throw fromThrown(e); }
  },

  async* stream(o) {
    const started = Date.now();
    try {
      const r = await anthropicPost(o, true);
      const msg = { content: [], usage: {}, stop_reason: null, model: o.model, id: null };
      const partial = {};
      for await (const ev of sse(r)) {
        if (ev.type === 'message_start' && ev.message) {
          msg.id = ev.message.id; msg.model = ev.message.model || msg.model; msg.usage = Object.assign({}, ev.message.usage);
        } else if (ev.type === 'content_block_start') {
          msg.content[ev.index] = Object.assign({}, ev.content_block);
          if (ev.content_block.type === 'tool_use') partial[ev.index] = '';
        } else if (ev.type === 'content_block_delta' && msg.content[ev.index]) {
          const b = msg.content[ev.index]; const d = ev.delta || {};
          if (d.type === 'text_delta') { b.text = (b.text || '') + d.text; yield { type: 'text', text: d.text }; }
          else if (d.type === 'input_json_delta') partial[ev.index] += d.partial_json || '';
          else if (d.type === 'thinking_delta') b.thinking = (b.thinking || '') + (d.thinking || '');
          else if (d.type === 'signature_delta') b.signature = (b.signature || '') + (d.signature || '');
        } else if (ev.type === 'content_block_stop' && partial[ev.index] !== undefined) {
          try { msg.content[ev.index].input = partial[ev.index] ? JSON.parse(partial[ev.index]) : {}; } catch (e) { msg.content[ev.index].input = {}; }
        } else if (ev.type === 'message_delta') {
          if (ev.delta && ev.delta.stop_reason) msg.stop_reason = ev.delta.stop_reason;
          if (ev.usage) Object.assign(msg.usage, ev.usage);
        } else if (ev.type === 'error') {
          throw new ProviderError(ev.error && ev.error.type === 'overloaded_error' ? 'overloaded' : 'server',
            { retryable: true, uncertain: true, message: ev.error && ev.error.message });
        }
      }
      msg.content = msg.content.filter(Boolean);
      yield { type: 'done', result: anthropicResult(msg, o, r.headers, started) };
    } catch (e) { throw fromThrown(e); }
  },

  async listModels(ctx) {
    try {
      const auth = await anthropicAuth(ctx || {});
      const r = await fetch(A_API + '/v1/models?limit=1000', {
        headers: Object.assign({ 'anthropic-version': A_VERSION() }, auth), signal: AbortSignal.timeout(10000)
      });
      if (r.status === 401) cachedAccess = null;
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw fromStatus(r.status, d && d.error && d.error.type, d && d.error && d.error.message);
      return (d.data || []).map((m) => m.id);
    } catch (e) { throw fromThrown(e); }
  }
};

/**
 * Opći poziv Claude API-ja izvan Messages (Managed Agents, Files): ista prijava kao za modele.
 * o: { method, body, beta, raw, timeoutMs, oidcToken }. Vraća JSON (ili Buffer uz raw). Greške su ProviderError.
 */
async function anthropicRequest(path, o) {
  o = o || {};
  try {
    const auth = await anthropicAuth(o);
    const headers = Object.assign({ 'anthropic-version': A_VERSION() }, o.beta ? { 'anthropic-beta': o.beta } : {},
      o.body !== undefined ? { 'content-type': 'application/json' } : {}, auth);
    const r = await fetch(A_API + path, { method: o.method || (o.body !== undefined ? 'POST' : 'GET'), headers,
      body: o.body !== undefined ? JSON.stringify(o.body) : undefined, signal: AbortSignal.timeout(o.timeoutMs || 20000) });
    if (r.status === 401) cachedAccess = null;
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      throw fromStatus(r.status, d && d.error && d.error.type, d && d.error && d.error.message, num(r.headers.get('retry-after')));
    }
    if (o.raw) return Buffer.from(await r.arrayBuffer());
    return await r.json().catch(() => ({}));
  } catch (e) { throw fromThrown(e); }
}

/* ------------------------------------------------------------------ OpenAI (opcionalno; bez ključa ostaje isključen) */

function flatten(messages) {
  return messages.map((m) => {
    const c = typeof m.content === 'string' ? m.content
      : (m.content || []).map((b) => (b.type === 'text' ? b.text : b.type === 'tool_result' ? String(b.content) : '')).join('\n');
    return (m.role === 'assistant' ? 'Asistent' : 'Korisnik') + ':\n' + c;
  }).join('\n\n');
}

const openai = {
  id: 'openai',
  supportsTools: false,
  configured: () => (E.OFFICE_OPENAI_KEY ? 'key' : null),

  async generate(o) {
    const started = Date.now();
    if (!E.OFFICE_OPENAI_KEY) throw new ProviderError('not_configured', { message: 'OpenAI ključ nije postavljen' });
    try {
      const r = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + E.OFFICE_OPENAI_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: o.model,
          instructions: (o.system || []).map((b) => b.text).join('\n\n'),
          input: flatten(o.messages),
          max_output_tokens: o.maxTokens,
          store: false
        }),
        signal: AbortSignal.timeout(o.timeoutMs || 120000)
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw fromStatus(r.status, d && d.error && d.error.type, d && d.error && d.error.message, num(r.headers.get('retry-after')));
      const u = d.usage;
      if (!u || !Number.isFinite(Number(u.input_tokens)) || !Number.isFinite(Number(u.output_tokens))) {
        throw new ProviderError('usage_unknown', { uncertain: true });
      }
      const cached = num(u.input_tokens_details && u.input_tokens_details.cached_tokens);
      const text = (d.output || []).flatMap((x) => x.content || []).filter((x) => x.type === 'output_text').map((x) => x.text || '').join('\n').trim();
      return {
        content: [{ type: 'text', text }], text, toolCalls: [], stopReason: d.status === 'incomplete' ? 'max_tokens' : 'end_turn',
        usage: { input: Math.max(0, num(u.input_tokens) - cached), output: num(u.output_tokens), cacheWrite: 0, cacheRead: cached, searches: 0 },
        model: d.model || o.model, requestId: d.id || null, rate: {}, durationMs: Date.now() - started
      };
    } catch (e) { throw fromThrown(e); }
  },

  // eslint-disable-next-line require-yield
  async* stream() { throw new ProviderError('unsupported', { message: 'stream za OpenAI nije implementiran' }); },

  async listModels() {
    if (!E.OFFICE_OPENAI_KEY) throw new ProviderError('not_configured');
    try {
      const r = await fetch('https://api.openai.com/v1/models', { headers: { authorization: 'Bearer ' + E.OFFICE_OPENAI_KEY }, signal: AbortSignal.timeout(10000) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw fromStatus(r.status, d && d.error && d.error.type, d && d.error && d.error.message);
      return (d.data || []).map((m) => m.id);
    } catch (e) { throw fromThrown(e); }
  }
};

/* ------------------------------------------------------------------ cijena */

function band(m, promptTokens) {
  const long = m.long_threshold_tokens && promptTokens > Number(m.long_threshold_tokens);
  const pick = (a, b) => num(long && a !== null && a !== undefined ? a : b);
  return {
    input: pick(m.long_input_usd, m.input_usd), output: pick(m.long_output_usd, m.output_usd),
    cacheWrite: pick(m.long_cache_write_usd, m.cache_write_usd), cacheRead: pick(m.long_cache_read_usd, m.cache_read_usd)
  };
}

/** Procijenjeni trošak poziva prema stvarnoj potrošnji iz odgovora i cijeni iz tablice office.models (USD). */
function cost(m, u) {
  const p = band(m, u.input + u.cacheWrite + u.cacheRead);
  const tools = (u.searches || 0) * num(m.tool_search_usd);
  return {
    usd: (u.input * p.input + u.output * p.output + u.cacheWrite * p.cacheWrite + u.cacheRead * p.cacheRead) / 1e6 + tools,
    tools
  };
}

/** Gornja procjena prije poziva (za rezervaciju budžeta): ~2 bajta po tokenu, sve po najskupljoj ulaznoj cijeni. */
function estimate(m, promptBytes, maxTokens) {
  const tokens = Math.ceil(promptBytes / 2) + 500;
  const p = band(m, tokens);
  return (tokens * Math.max(p.input, p.cacheWrite) + maxTokens * p.output) / 1e6;
}

const adapters = { anthropic, openai };

module.exports = { adapters, ProviderError, cost, estimate, anthropicMode, anthropicRequest, _resetThreadCache: () => { threadCacheOk = true; } };
