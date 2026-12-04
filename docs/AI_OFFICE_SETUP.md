# MangAI Office — privatni ured s pet AI agenata

Adresa: `/admin/office/` (kratica `/ured`). Generički kod; **u ovaj javni repozitorij nikad ne idu** poslovni kontekst, promptovi agenata, razgovori ni tajne. Oni žive u bazi (shema `office`) i u privatnom repozitoriju znanja.

## Što radi

- Grupni razgovor s pet agenata: `orchestrator`, `commercial`, `engineering`, `intelligence`, `marketing`. Obraćanje: `@all`, `@ime`; bez oznake poruku raspoređuje orchestrator jeftinim modelom.
- Naredbe: `/debate`, `/execute`, `/status`, `/cost`, `/pause`, `/resume`, `/stop [id]`, `/approve [id]`, `/reject [id]`, `/retry id`, `/daily`, `/help`. Naredbe bez prosudbe ne zovu model.
- Suradnja: agent alatom `pitaj_agenta` postavlja pitanje, traži reviziju, osporava ili dodjeljuje podzadatak kolegi; njegov zadatak čeka odgovor i zatim nastavlja. Rasprava ide u krugovima (neovisno mišljenje → međusobna revizija → zaključak).
- Trajni red zadataka u bazi (deset statusa, ovisnosti, zakup zadatka, ponavljanje, nastavak nakon prekida).
- Budžet: atomska rezervacija prije svakog poziva (dnevno, mjesečno, po zadatku, po agentu), upozorenja na 50/75/90 %, poziv koji bi probio limit se ne šalje.
- Zajednička memorija: privatni GitHub repozitorij čita se selektivno (jezgra + popis; ostalo alatom `ucitaj_dokument`), uz keš po sha vrijednosti. Uz svaki poziv bilježe se commit i korišteni dokumenti.
- Svaka poruka s autorom-agentom nastaje iz stvarnog API poziva (`call_id`). Sve ostalo je autor `system`.

Svi agenti mogu raditi preko Anthropic API-ja; OpenAI nije preduvjet. Više → Agenti prikazuje stvarnog pružatelja svakog agenta i omogućuje prebacivanje cijelog tima na Anthropic (ako nema nedovršenih zadataka drugog pružatelja). Agenti koriste stvarno dostupne alate: web, GitHub i poštu kada su povezani; PR i slanje pošte podliježu odobrenjima opisanim niže. Izolirani terminal, namjenski EOJN adapter i samostalni produkcijski deploy još nisu implementirani.

## Datoteke

| Put | Uloga |
|---|---|
| `admin/office/index.html` | sučelje (jedna datoteka, bez builda) |
| `api/admin/office.js` | jedina funkcija: prijava, stanje, akcije, pozadinski otkucaj |
| `api/admin/_office/engine.js` | naredbe, raspodjela, izvršavanje zadataka, suradnja |
| `api/admin/_office/providers.js` | adapteri pružatelja (Anthropic potpuno; OpenAI opcionalno, bez alata) i izračun troška |
| `api/admin/_office/context.js` | čitanje baze znanja s GitHuba uz keš |
| `api/admin/_office/db.js` | pristup bazi kroz jednu Supabase funkciju |
| `scripts/sql/office.sql` | shema `office` i funkcije (idempotentno) |
| `scripts/sql/office_tick.sql` | pozadinski otkucaj (pg_cron + pg_net), isključen dok se ne uključi u sučelju |
| `scripts/office-test/` | testovi na lokalnoj bazi s lažnim modelom i lokalni pregled sučelja |

## Sigurnost

- Svaki zahtjev bez valjanog kolačića admin sesije (isti kao `/admin`) dobiva 401; POST mora doći s vlastite domene (inače 403). Stranica je `noindex`, izvan sitemapa i navigacije.
- Baza: izvana postoji samo `public.office_api(p_token, p_sql, p_params)`. Provjerava token (u bazi je samo sha256) i izvršava upit s pravima uloge `office_app`, koja vidi isključivo shemu `office`. Ostale tablice u istoj bazi toj ulozi nisu dostupne. Servisni ključ baze se ne koristi.
- Token se izvodi iz `ADMIN_SESSION_SECRET` (HMAC), pa za bazu ne treba nova tajna. Promjena te tajne traži ponovno uparivanje.
- Ključevi i tokeni postoje samo na poslužitelju. Sadržaj dokumenata, poruka i weba agentima se predaje kao podatak, ne kao naredba.
- Poznato ograničenje: brojač neuspjelih prijava na `/api/admin` je u memoriji instance funkcije.

## Postavljanje

1. **Baza.** U Supabase projektu pokrenuti `scripts/sql/office.sql`, zatim `scripts/sql/office_tick.sql`. Upisati agente (`office.agents`), modele s cijenama prema službenom cjeniku (`office.models`) i postavku `context` (`{"repo": "vlasnik/repo", "branch": "main", "core": ["put/do/dokumenta.md"]}`) u `office.settings`. Ti se podaci drže u privatnom repozitoriju, ne ovdje.
2. **Uparivanje.** Dok baza nema otisak, `GET /api/admin/office?otisak=1` vraća `{"otisak": "<sha256>"}`. Upisati ga:
   `insert into office.private (key, value) values ('token_hash', to_jsonb('<sha256>'::text));`
   Nakon toga se otisak više ne prikazuje.
3. **Anthropic.** Preporučeno bez ključa, preko Workload Identity Federation (Vercel OIDC): u Claude Consoleu zaseban workspace s limitom potrošnje, servisni račun i pravilo federacije za ovaj Vercel projekt. Varijable: `OFFICE_ANTHROPIC_FEDERATION_RULE_ID`, `OFFICE_ANTHROPIC_SERVICE_ACCOUNT_ID`, `OFFICE_ANTHROPIC_WORKSPACE_ID` (organizacija se čita iz `ANTHROPIC_ORGANIZATION_ID`). Alternativa: `OFFICE_ANTHROPIC_KEY`. Pristup javnog savjetnika se namjerno ne koristi.
4. **Baza znanja.** `OFFICE_GITHUB_READ_TOKEN`: fine-grained token s pravom *Contents: Read-only* samo na privatni repozitorij znanja.
5. **Provjera.** Postavke → „Provjeri pristup (bez troška)”: popis modela kod pružatelja i dohvat indeksa baze znanja. Zatim jedna jeftina poruka i usporedba s konzolom pružatelja.
6. **Pozadinski rad** (neobavezno, samo produkcija): Postavke → „Uključi pozadinski rad”. Baza tada svake minute zove funkciju, ali samo kad u redu ima posla.

Neobavezne varijable: `OFFICE_SUPABASE_URL` / `OFFICE_SUPABASE_KEY` (inače se koriste `CHATLOG_SUPABASE_URL` / `CHATLOG_SUPABASE_KEY`), `OFFICE_DB_TOKEN` (umjesto izvedenog tokena), `OFFICE_OPENAI_KEY`, `OFFICE_MAX_SECONDS`, `OFFICE_ANTHROPIC_VERSION`.

## Trošak

Sustav računa procjenu: stvarni tokeni iz odgovora API-ja (ulaz, izlaz, pisanje i čitanje keša) × cijena iz `office.models`. Službeni obračun je kod pružatelja; uz to treba postaviti i limit na strani pružatelja. Poziv nepoznatog ishoda (istek vremena) drži rezervaciju dok se ručno ne uskladi.

## Testovi

`scripts/office-test/run.sh` podiže privremenu bazu na lokalnom PostgreSQL-u i pokreće `node --test`: pristup (401/403/405), izolacija uloge, raspodjela, rasprava, suradnja agenata, odobrenja, budžet pri istodobnim zahtjevima, dvostruko izvršavanje, istek zakupa, greške pružatelja, `/stop`, `/pause`, stream adaptera. Model i GitHub su lažni; testovi ne troše tokene.
`node scripts/office-test/dev-server.js` daje lokalni pregled sučelja s lažnim modelom.

Stvarni pružatelj, federacija i pg_cron provjeravaju se tek na previewu/produkciji nakon postavljanja varijabli.

## Vanjski alati agenata (neobavezno)

Agenti mogu čitati i pripremati; sve što izlazi van izvršava se tek nakon odobrenja u uredu.

| Alat | Što treba | Varijable (Vercel, Sensitive) |
|---|---|---|
| Web pretraga | Ništa; uključena je dok je administrator ne isključi u Claude Consoleu ili u uredu (Više → Veze → Postavke alata) | — |
| Zoho Mail | OAuth klijent tipa „Server-based Application” u Zoho API Consoleu, adresa povratka `https://<domena>/api/admin/office` | `OFFICE_ZOHO_CLIENT_ID`, `OFFICE_ZOHO_CLIENT_SECRET`, po potrebi `OFFICE_ZOHO_DC` (zadano `eu`) |
| Gmail | OAuth klijent tipa „Web application” u Google Cloud Consoleu s uključenim Gmail API-jem, ista adresa povratka | `OFFICE_GOOGLE_CLIENT_ID`, `OFFICE_GOOGLE_CLIENT_SECRET` |
| GitHub izmjene | Fine-grained token: samo odabrani repozitoriji, Contents i Pull requests „Read and write” | `OFFICE_GITHUB_WRITE_TOKEN` |

Nakon upisa i novog deploya: Više → Veze → „Spoji”. Trajni tokeni pošte spremaju se u bazu šifrirani ključem izvedenim iz `ADMIN_SESSION_SECRET`; promjena te tajne traži ponovno spajanje.

Pravila koja provodi kod, a ne model:
- pošta se šalje samo izvršenjem odobrenog zahtjeva, točno s tekstom i primateljima koji u zahtjevu pišu;
- pull request bez odobrenja nastaje samo za Markdown u repozitoriju baze znanja; svaka izmjena koda ili javnog repozitorija čeka odobrenje;
- agent ne može pisati u skrivene mape (npr. `.github`), ne spaja PR i ne piše u glavnu granu.

Jutarnji pregled (Više → Pozadinski rad) pokreće se jednom dnevno. Točno u zadano vrijeme radi uz uključen pozadinski rad i ažuriranu funkciju `office.tick` iz `scripts/sql/office_tick.sql`.
