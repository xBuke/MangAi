/**
 * Routing: razgovor → "advanced" (Sonnet), sažetak i kartica za kontakt → "economy" (Haiku).
 * Kad se približi budžet, service.callModel sam prebacuje na "economy". Bez dodatnog poziva modelu (pravila su deterministička).
 */

const INTEGRATION = /(integrac|povezi|sinkroniz|erp|crm|api\b|sap\b|migrac|fiskaliz|e-ra[cč]un|banka|knjigovod|skladi[sš]t|vi[sš]e sustava|postoje[cć]i sustav|legacy|webhook|izvje[sš]ta|workflow|n8n)/i;
const ADVISORY = /(kako bi|kako bismo|predlo[zž]i|preporu[cč]i|arhitektur|koje rje[sš]enje|kako rije[sš]iti|automatizir|optimizir|strategij|plan uvo[dđ]enja|mogu li|je li mogu[cć]e|isplati li se|usporedi|prednosti i nedostaci|how would|recommend|architecture|integrate|automate|which approach)/i;
const SIMPLE = /^(bok|dobar dan|pozdrav|hvala|zdravo|hello|hi|thanks|tko ste|ko ste|gdje ste|kontakt|radno vrijeme|što radite|sto radite|koje usluge|what do you do)\b/i;

/**
 * @param {{ messages: {role:string, content:string}[], task?: 'chat'|'summary', budgetNearLimit?: boolean }} input
 * @returns {{ tier: 'economy'|'advanced', reason: string }}
 */
function route(input) {
  if (input.task === 'summary') return { tier: 'economy', reason: 'sazetak' };
  if (input.budgetNearLimit) return { tier: 'economy', reason: 'budzet_blizu_limita' };

  const users = input.messages.filter((m) => m.role === 'user').map((m) => m.content);
  const last = users[users.length - 1] || '';
  const all = users.join(' ');

  /* od 5. 12. 2026. svaki razgovor vodi napredni model (kvaliteta prodajnog razgovora); bodovanje ispod ostaje samo kao razlog u zapisu */
  if (SIMPLE.test(last.trim()) && last.length < 80) return { tier: 'advanced', reason: 'jednostavno' };

  let score = 0;
  if (last.length > 350) score += 2;
  else if (last.length > 160) score += 1;
  if (INTEGRATION.test(all)) score += 1;
  if ((all.match(new RegExp(INTEGRATION.source, 'gi')) || []).length >= 2) score += 1;
  if (ADVISORY.test(last)) score += 1;
  if ((last.match(/\?/g) || []).length >= 2) score += 1;
  if (users.length >= 4 && last.length > 80) score += 1;

  return { tier: 'advanced', reason: score >= 3 ? 'slozeno_savjetovanje' : 'razgovor' };
}

module.exports = { route };
