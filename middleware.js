/**
 * Vercel Routing Middleware – odbija robote za treniranje AI modela, SEO alate i
 * alate za skidanje sadržaja (403) prije nego dobiju stranicu.
 *
 * Tražilice (Googlebot, Bingbot…), pregledi poveznica (Facebook, WhatsApp, Slack…)
 * i AI pretraga koja navodi izvor (OAI-SearchBot, ChatGPT-User, PerplexityBot,
 * Claude-SearchBot, Claude-User) NISU na popisu i prolaze normalno.
 * Isti popis je u robots.txt; ovo je za robote koji robots.txt ignoriraju.
 */

export const BLOKIRANI = new RegExp([
  // treniranje AI modela
  'GPTBot', 'CCBot', 'ClaudeBot', 'anthropic-ai', 'Bytespider', 'meta-externalagent', 'FacebookBot',
  'Amazonbot', 'cohere-ai', 'cohere-training', 'Diffbot', 'ImagesiftBot', 'Omgili', 'Timpibot',
  'AI2Bot', 'PanguBot', 'Kangaroo Bot',
  // SEO alati i skupljači
  'AhrefsBot', 'SemrushBot', 'MJ12bot', 'DotBot', 'BLEXBot', 'DataForSeoBot', 'serpstatbot',
  'MegaIndex', 'HTTrack', 'Scrapy',
  // programske biblioteke za skidanje
  'python-requests', 'python-urllib', 'aiohttp', 'python-httpx', 'Go-http-client', 'libwww-perl',
  'Wget/', 'curl/', 'okhttp', 'Apache-HttpClient', 'colly', 'PhantomJS', 'HeadlessChrome'
].map((s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|'), 'i');

const IZUZETI = /Lighthouse|PageSpeed|Google-InspectionTool|MangAI/i;

export function blokiran(ua) {
  if (!ua) return true; // bez User-Agenta šalju samo skripte
  return BLOKIRANI.test(ua) && !IZUZETI.test(ua);
}

export const config = {
  runtime: 'nodejs',
  // robots.txt, sitemap i llms.txt uvijek dostupni; statični resursi preskočeni radi brzine
  matcher: ['/((?!robots\\.txt$|sitemap\\.xml$|llms\\.txt$|assets/|.*\\.(?:css|js|png|jpe?g|gif|svg|ico|webp|avif|woff2?|webmanifest)$).*)']
};

export default function middleware(request) {
  if (blokiran(request.headers.get('user-agent') || '')) {
    return new Response('Pristup nije dopušten. Access denied.\n', {
      status: 403,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }
    });
  }
  // ništa ne vraćamo → zahtjev ide dalje normalno
}
