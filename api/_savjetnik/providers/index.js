/**
 * Sloj prema jezičnom modelu. Ostatak sustava poziva samo provider.complete(...).
 *
 * Sučelje:
 *   provider.name: string
 *   provider.complete({ model, system, messages, maxTokens, signal, request })
 *     → Promise<{ text: string, usage: { inputTokens: number, outputTokens: number }, stopReason: string, model: string }>
 *
 * Novi pružatelj = nova datoteka s createXProvider() i unos u FACTORIES; ništa drugo se ne mijenja.
 */

const { createAnthropicProvider } = require('./anthropic');

const FACTORIES = {
  anthropic: createAnthropicProvider
};

function getProvider(name, deps) {
  const factory = FACTORIES[name];
  if (!factory) throw new Error('nepoznat pružatelj: ' + name);
  return factory(deps);
}

module.exports = { getProvider, FACTORIES };
