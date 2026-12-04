/**
 * Anthropic implementacija sučelja complete(...).
 *
 * Pristup bez statičnog API ključa, preko Workload Identity Federation: Vercelov OIDC token
 * (zaglavlje x-vercel-oidc-token) razmjenjuje se za token s audienceom https://api.anthropic.com,
 * a taj za kratkotrajni pristupni token servisnog računa.
 *
 * Varijable okruženja: ANTHROPIC_FEDERATION_RULE_ID, ANTHROPIC_ORGANIZATION_ID,
 * ANTHROPIC_SERVICE_ACCOUNT_ID, ANTHROPIC_WORKSPACE_ID (WIF) ili ANTHROPIC_API_KEY (lokalno testiranje).
 */

const API = 'https://api.anthropic.com';
const API_VERSION = '2026-10-21';

/* Koliko izlaznih tokena dodati kad model ne dopušta isključivanje razmišljanja. */
const THINKING_HEADROOM = 2000;

function createAnthropicProvider(deps) {
  const env = (deps && deps.env) || process.env;
  const doFetch = (deps && deps.fetch) || fetch;
  const wif = {
    ruleId: env.ANTHROPIC_FEDERATION_RULE_ID,
    orgId: env.ANTHROPIC_ORGANIZATION_ID,
    serviceAccountId: env.ANTHROPIC_SERVICE_ACCOUNT_ID,
    workspaceId: env.ANTHROPIC_WORKSPACE_ID
  };
  let cachedAccess = null; // { token, expiresAt }
  let pendingAccess = null;

  async function vercelTokenForAnthropic(request) {
    const headers = (request && request.headers) || {};
    const base = headers['x-vercel-oidc-token'] || env.VERCEL_OIDC_TOKEN;
    if (!base) throw new Error('nema Vercel OIDC tokena');
    const r = await doFetch('https://oidc.vercel.com/~token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ token: base, aud: API })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || typeof data.token !== 'string') throw new Error('Vercel razmjena tokena: ' + r.status);
    return data.token;
  }

  async function exchangeForAccessToken(request) {
    const assertion = await vercelTokenForAnthropic(request);
    const body = {
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
      federation_rule_id: wif.ruleId,
      organization_id: wif.orgId,
      service_account_id: wif.serviceAccountId
    };
    if (wif.workspaceId) body.workspace_id = wif.workspaceId;
    const r = await doFetch(API + '/v1/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || typeof data.access_token !== 'string') throw new Error('Anthropic razmjena tokena: ' + r.status);
    const lifetime = Number(data.expires_in) > 0 ? Number(data.expires_in) : 300;
    return { token: data.access_token, expiresAt: Date.now() + lifetime * 1000 };
  }

  async function authHeaders(request) {
    if (env.ANTHROPIC_API_KEY) return { 'x-api-key': env.ANTHROPIC_API_KEY };
    if (!cachedAccess || cachedAccess.expiresAt - Date.now() < 60 * 1000) {
      if (!pendingAccess) {
        pendingAccess = exchangeForAccessToken(request)
          .then((t) => { cachedAccess = t; return t; })
          .finally(() => { pendingAccess = null; });
      }
      await pendingAccess;
    }
    return { authorization: 'Bearer ' + cachedAccess.token };
  }

  return {
    name: 'anthropic',

    configured() {
      return Boolean(env.ANTHROPIC_API_KEY || (wif.ruleId && wif.orgId && wif.serviceAccountId));
    },

    async complete({ model, system, messages, maxTokens, signal, request }) {
      const auth = await authHeaders(request);
      const call = (body) => doFetch(API + '/v1/messages', {
        method: 'POST',
        signal,
        headers: Object.assign({ 'content-type': 'application/json', 'anthropic-version': API_VERSION }, auth),
        body: JSON.stringify(body)
      });
      // Razmišljanje je isključeno. S njim model dio izlaznog limita potroši prije prve riječi, pa odgovor savjetnika
      // stane usred rečenice i traje dvostruko dulje (izmjereno na previewu 4. 12. 2026.: 13 s i odrezan odgovor).
      let r = await call({ model, max_tokens: maxTokens, system, messages, thinking: { type: 'disabled' } });
      let data = await r.json().catch(() => ({}));
      if (r.status === 400 && /thinking/i.test(String((data && data.error && data.error.message) || ''))) {
        // model koji taj parametar ne prima: isti poziv bez njega, s prostorom za razmišljanje povrh odgovora
        r = await call({ model, max_tokens: maxTokens + THINKING_HEADROOM, system, messages });
        data = await r.json().catch(() => ({}));
      }
      if (r.status === 401) cachedAccess = null; // sljedeći zahtjev radi novu razmjenu
      if (!r.ok) {
        const err = new Error('Anthropic API ' + r.status);
        err.status = r.status;
        throw err;
      }
      let text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      if (data.stop_reason === 'max_tokens') {
        // odgovor je stao na limitu: posjetitelj ne smije vidjeti pola rečenice
        console.warn('Savjetnik: odgovor odrezan na limitu izlaza', model, (data.content || []).map((b) => b.type).join(','));
        const cut = Math.max(text.lastIndexOf('. '), text.lastIndexOf('.\n'), text.lastIndexOf('!'), text.lastIndexOf('?'));
        if (cut > text.length / 2) text = text.slice(0, cut + 1);
      }
      const usage = data.usage || {};
      return {
        text,
        usage: { inputTokens: Number(usage.input_tokens) || 0, outputTokens: Number(usage.output_tokens) || 0 },
        stopReason: data.stop_reason || '',
        model: data.model || model
      };
    }
  };
}

module.exports = { createAnthropicProvider };
