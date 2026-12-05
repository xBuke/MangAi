/**
 * Testno odredište kontaktnog obrasca za pregledne (preview) i lokalne adrese.
 *
 * Na produkciji ne postoji (404): ondje obrazac ide na FormSubmit kao i dosad. Na previewu consent.js preusmjeri
 * obrazac ovamo, pa se cijeli put (ispuna → slanje → potvrda ?sent=true) može proći bez stvarne e-pošte.
 * Ništa se ne šalje, ne sprema i ne zapisuje osim imena primljenih polja.
 */

async function readForm(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = typeof req.body === 'string' ? req.body : '';
  if (!raw) {
    const chunks = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > 30000) break; chunks.push(c); }
    raw = Buffer.concat(chunks).toString('utf8');
  }
  const out = {};
  new URLSearchParams(raw).forEach((v, k) => { out[k] = v; });
  return out;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (process.env.VERCEL_ENV === 'production') { res.statusCode = 404; return res.end('Not found'); }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end('Method not allowed'); }
  const form = await readForm(req);
  const next = typeof form._next === 'string' && /^\/[a-z0-9/_-]*\?sent=true(#[a-z-]+)?$/i.test(form._next) ? form._next : '/kontakt/?sent=true#contact';
  console.log('test-upit: primljena polja', Object.keys(form).filter((k) => k[0] !== '_').join(','));
  res.statusCode = 303;
  res.setHeader('Location', next);
  res.end();
};
