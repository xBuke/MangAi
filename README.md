# Skupno skeniranje pristupačnosti (JLP(R)S)

Grana samo za GitHub Actions, ne objavljuje se na Vercelu (`vercel.json`).

- `skupno/tijela.mjs` – popis županija, gradova i općina iz Wikidate i pronalazak službenih stranica
- `skupno/skeniraj.mjs` – skeniranje istim skenerom kao mangai.hr/pristupacnost (`skupno/skener.js` je kopija iz `api/_pristupacnost/` na `main`)
- `skupno/spoji.mjs` – spajanje rezultata i sažetak

Pokretanje: izmijeni `.github/pokreni-pristupacnost` i pushaj. Rezultati: `podaci/`.
