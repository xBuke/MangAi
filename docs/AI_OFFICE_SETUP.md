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
- Stanje ureda: uz svaki zadatak (osim mišljenja u raspravi i odgovora kolegi) agent dobiva blok koji ured izvede iz postavki i baze: alati po agentu, zahtjevi koji čekaju, zadnje vlasnikove odluke i zadnja izvršenja s pull requestovima. Orchestrator zato pri raspodjeli i planu ne ovisi o onome što piše u starim porukama.
- Nakon odluke: opći zahtjev koji vlasnik odobri vraća posao agentu koji ga je tražio (zadatak „Nastavak nakon odobrenja”); odbijanje uz napomenu vraća mu prijedlog na doradu. Tijekom pauze se nastavak ne pokreće. Zahtjev s točnom radnjom (pošta, PR) i dalje izvršava sam ured.

Svi agenti mogu raditi preko Anthropic API-ja; OpenAI nije preduvjet. Više → Agenti prikazuje stvarnog pružatelja svakog agenta i omogućuje prebacivanje cijelog tima na Anthropic (ako nema nedovršenih zadataka drugog pružatelja). Agenti koriste stvarno dostupne alate: web, GitHub i poštu kada su povezani; PR i slanje pošte podliježu odobrenjima opisanim niže. Terminal, build i testovi postoje kroz izvršni sloj opisan niže. Namjenski EOJN adapter ne postoji, a produkcijski deploy agenti ne mogu pokrenuti.

## Datoteke

| Put | Uloga |
|---|---|
| `admin/office/index.html` | sučelje (jedna datoteka, bez builda) |
| `api/admin/office.js` | jedina funkcija: prijava, stanje, akcije, pozadinski otkucaj |
| `api/admin/_office/engine.js` | naredbe, raspodjela, izvršavanje zadataka, suradnja |
| `api/admin/_office/providers.js` | adapteri pružatelja (Anthropic potpuno; OpenAI opcionalno, bez alata) i izračun troška |
| `api/admin/_office/context.js` | čitanje baze znanja s GitHuba uz keš |
| `api/admin/_office/exec.js` | izvršni sloj: delegiranje razvojnog zadatka u izolirani sandbox, budžet, zapis sesije, zahtjev za PR |
| `api/admin/_office/managed.js` | izvršni pružatelj Claude Managed Agents (zamjenjiv: isto sučelje za Claude Code, Codex ili Docker radnika) |
| `api/admin/_office/leads.js` | tablica leadova: alati agenata i upiti za sučelje |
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

## Izvršni sloj (terminal, build, testovi)

Agent s ovlašću (zadano samo `engineering`) alatom `pokreni_izvrsenje` delegira jedan razvojni zadatak izvršnom agentu u izoliranom sandboxu (Claude Managed Agents). Nije zasebna aplikacija ni novi chat: nastaje podzadatak vrste `exec` u istom redu, a pošiljatelj čeka rezultat.

- **Tijek.** Rezervacija budžeta → sesija (klon repozitorija u `/workspace/repo`) → kratki prolazi kroz red svakih ~15 s (provjera stanja i novih događaja, sažetak u razgovor) → preuzimanje predanog rezultata → zahtjev za odobrenje → PR. Nijedna funkcija nije otvorena tijekom rada; stanje je u `office.exec_sessions`, pa se nakon prekida nastavlja.
- **Budžet.** Strop po sesiji (`exec_usd`, zadano 1 USD) rezervira se u `office.calls` prije pokretanja i postavlja kao `budget.max_list_cost` kod pružatelja; `exec_minutes` (zadano 20) je vremensko ograničenje nakon kojeg ured šalje prekid. Po završetku se knjiži stvarni `usage.list_cost` (tokeni, keš, runtime, web pretrage) pod pružateljem `anthropic-managed`, pa ulazi u trošak po zadatku, projektu, agentu i modelu. Sesija koja stane na budžetu čeka `/retry id` (nova rezervacija, viši strop iste sesije).
- **Jedna sesija po zadatku.** `exec_sessions.task_id` je jedinstven; ako ishod pokretanja nije poznat, sesija se traži po jedinstvenom naslovu prije ikakvog novog pokretanja.
- **Zaustavljanje.** `/stop id` (ili gumb) šalje prekid; čistač knjiži stvarni trošak i arhivira sesiju. Sesija bez živog zadatka se uvijek zaustavlja.
- **Što je provjereno.** Rezultat sadrži zapis koji ured sam izvede iz događaja sesije (pročitane i izmijenjene datoteke, naredbe i kraj njihova ispisa, predane datoteke, upozorenja, potrošnja), odvojeno od sažetka izvršnog agenta. Taj se zapis prilaže odgovoru agenta neizmijenjen, a orchestrator ga dobiva pri objedinjavanju.
- **Sigurnost.** Sandbox ne dobiva nijednu tajnu ureda: javni repozitorij se klonira bez tokena, privatni samo zasebnim tokenom za čitanje (`OFFICE_GITHUB_EXEC_TOKEN`; token za pisanje se odbija). Mreža okruženja je ograničena na registre paketa, web alati su isključeni. Izmjene izlaze isključivo kao datoteke koje ured preuzme; PR otvara postojeći mehanizam odobrenja u novoj grani `ured/…` od commita na kojem je sesija radila. Nema pisanja u glavnu granu, force pusha, spajanja, brisanja ni produkcijskog deploya. Putovi poput `.github/` i `.env` se odbijaju. Repozitorij baze znanja se nikad ne klonira; u zadatak ne idu podaci klijenata (OIB/IBAN se odbijaju, ostalo je pravilo za agenta i odabir repozitorija).
- **Postavljanje.** Više → Veze → Postavke alata → „Repozitoriji koje izvršni agent smije klonirati”. Managed Agents koristi istu prijavu kao modeli (WIF opseg `workspace:developer` ili ključ). Podaci sesija ostaju kod Anthropica dok se sesija ne obriše (nije ZDR).
- **Radna grana.** Za posao u više koraka agent alatu predaje `radna_grana` (uvijek `ured/…`): prva sesija stvara granu i PR, svaka sljedeća kreće s te grane i dodaje commitove na isti PR, pa ostaje jedan pregled. Ako se grana u međuvremenu promijenila, izmjene idu u zasebnu granu s PR-om prema radnoj grani (ništa se ne prepisuje). Isto vrijedi za `repo_prijedlog`.
- **Drugi pružatelj.** `exec.js` poznaje samo sučelje iz `managed.js` (`start`, `get`, `events`, `interrupt`, `budget`, `files`…); novi pružatelj je novi modul u `ADAPTERS` i postavka `tools.exec_provider`.

### Što izvršni agent dobiva uz zadatak

Agent ureda zadatak za sandbox piše sam i pritom ga sažima. Da se zahtjevi i gotovi tekstovi kolega ne izgube, alat `pokreni_izvrsenje` ima dvije zastavice: `izvorni_zahtjev` (vlasnikov zahtjev iz tog razgovora, doslovno) i `prilozi_kolega` (rezultati koraka o kojima zadatak ovisi). Prilozi idu u sandbox samo kad ih agent uključi, najviše 60 000 znakova, a dio koji izgleda kao da nosi OIB ili IBAN se ne šalje. Što je poslano piše u poruci o pokretanju sesije.

### Provjera prema zahtjevu i dorada

Kad `/execute` ima više koraka, orchestrator u završnom izvještaju prolazi vlasnikov zahtjev cjelinu po cjelinu i provjerava ga alatima, ne samo iz sažetaka kolega. Ako nešto bitno nije ispunjeno, a agenti to mogu napraviti, sam pokreće doradu (najviše četiri koraka) i nakon nje piše novi izvještaj. Dopušten je jedan krug dorade, uz `!vazno` dva. Ono što čeka vlasnikovu odluku, ključ ili trošak ne ide u doradu, nego u popis za vlasnika.

## Leadovi

Jedna tablica `office.leads` za sve proizvode (stupac `product`, npr. `spiso`, `podrum`). Vide je vlasnik (Arhiva → Leadovi: filtri, promjena statusa, bilješka) i agenti (alati `leadovi_popis`, `lead_azuriraj`, `lead_dodaj`).

- **Statusi:** `novo` → `spreman` → `poslano` → `odgovorio` → `proba` → `kupac`; sporedno `ne`, `ne_sada`, `odjava`, `preskoci`.
- **Što agent ne može:** postaviti `spreman` (to je vlasnikovo odobrenje prvog vala) ni mijenjati lead u statusu `odjava`. U popisu je lead označen `ODJAVLJEN` i kad se isti kontakt odjavio kod drugog proizvoda.
- **Ništa ne izlazi van:** promjena statusa je unutarnji zapis. Pošta i dalje ide samo kroz `posta_nacrt` i odobrenje.
- **Trag:** svaka promjena dopisuje se u `history` (tko, kada, iz kojeg u koji status).
- **Uvoz:** nema sučelja; postojeće tablice uvoze se jednom SQL-om (`insert into office.leads …`), uz `ext_key` (npr. matični broj) da ponovljeni uvoz ne stvara duplikate.
- **Isključivanje alata:** postavka `tools.leads = false`.
- Dok dopuna baze nije pokrenuta, sučelje piše da tablica nije postavljena, a alati agentu vraćaju istu poruku umjesto greške.

## Trošak

Sustav računa procjenu: stvarni tokeni iz odgovora API-ja (ulaz, izlaz, pisanje i čitanje keša) × cijena iz `office.models`. Službeni obračun je kod pružatelja; uz to treba postaviti i limit na strani pružatelja. Poziv nepoznatog ishoda (istek vremena) drži rezervaciju dok se ručno ne uskladi.

## Testovi

`scripts/office-test/run.sh` podiže privremenu bazu na lokalnom PostgreSQL-u i pokreće `node --test`: pristup (401/403/405), izolacija uloge, raspodjela, rasprava, suradnja agenata, odobrenja, budžet pri istodobnim zahtjevima, dvostruko izvršavanje, istek zakupa, greške pružatelja, `/stop`, `/pause`, stream adaptera. Model i GitHub su lažni; testovi ne troše tokene.
Izvršni sloj se testira s lažnim Managed Agents API-jem (pokretanje, napredak, budžet, nastavak, zaustavljanje, dvostruko pokretanje, sigurnosna pravila).
`node --test scripts/office-test/unit.js` pokreće jedinične testove bez baze i mreže.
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

## Karta, tok rada i arhiva (4. 12. 2026.)

Ured bilježi kako je posao tekao i pokazuje ga na tri mjesta. Ništa od toga ne mijenja kako agenti rade; sve se izvodi iz stvarnih zadataka, poruka i poziva.

- **Karta → Tim**: shema odozgo prema dolje (ti → Orchestrator → agenti → sandbox). Broj na liniji je koliko su se puta dvoje obratili jedno drugome (danas ili zadnjih 7 dana), izveden iz poruka. Isprekidana žuta linija znači da posao tuda upravo teče. Dodir na agenta otvara njegov tok rada.
- **Karta → Posao**: graf jednog zahtjeva. Svaki čvor je zadatak; linija je ovisnost, a isprekidana linija pitanje kolegi ili izvršenje koda. Dodir na čvor otvara što je agent dobio, kako je radio i što je vratio.
- **Arhiva**: svi poslovi od prvog dana, složeni po danu, tjednu, vrsti posla ili projektu, s pretragom po tekstu zahtjeva, naslovima i rezultatima zadataka. Posao je jedan vlasnikov zahtjev ili jedno zakazano pokretanje, sa svime što je iz njega nastalo.

### Trag rada

Tablica `office.trace` čuva korake svakog zadatka redom: primljeni nalog, svaki poziv modelu (model, tokeni, trošak, trajanje), razmišljanje koje je model vratio, pozive alata s ulazom i početkom rezultata, obraćanje kolegi, pristigle odgovore i završni odgovor. Upis nikad ne zaustavlja posao: ako tablice nema, ured radi dalje, a tok rada pokazuje nalog, poruke i rezultat.

Tablicu stvara `scripts/sql/office.sql` (ponovno pokretanje je sigurno). Samo za nju:

```sql
create table if not exists office.trace (
  id bigint generated always as identity primary key,
  task_id bigint not null references office.tasks(id),
  turn_id uuid not null, agent_id text, call_id uuid, kind text not null,
  title text not null default '', body text, meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now());
create index if not exists trace_task_idx on office.trace (task_id, id);
create index if not exists trace_turn_idx on office.trace (turn_id, id);
create index if not exists tasks_created_idx on office.tasks (created_at);
alter table office.trace enable row level security;
revoke all on office.trace from public;
grant select, insert, update, delete on office.trace to office_app;
drop policy if exists office_app_all on office.trace;
create policy office_app_all on office.trace for all to office_app using (true) with check (true);
```

### Orchestrator

- **Sam prelazi u plan.** Poruka bez oznake agenta ide na raspodjelu. Orchestrator odmjerava trud: jednostavno riješi sam, pitanje iz jednog područja daje jednom agentu, odluku koja traži više pogleda dvojici ili trojici, a veći zadatak (više cjelina, koraci koji ovise jedan o drugome, izmjena koda u više koraka) pokreće kao plan, isto kao `/execute`. Tijekom pauze plan se ne pokreće.
- **Nalog ima tri dijela**: cilj, očekivani rezultat i granice. Vrijedi za raspodjelu i za korake plana; dva agenta ne dobivaju isti posao.
- **Jedna radna grana po zahtjevu.** Granu imenuje ured, ne agent: `ured/<riječi zahtjeva>-<oznaka zahtjeva>`. Prva grana upotrijebljena u zahtjevu vrijedi za sve njegove zadatke u tom repozitoriju, pa izmjene završe na istoj grani i u jednom pull requestu. Ako u zahtjevu još nema grane, a agent navede postojeću `ured/…`, nastavlja se na njoj (nastavak ranijeg posla).

### API

`POST /api/admin/office` s `akcija: "arhiva"` (`q`, `before`, `limit`) vraća popis poslova; `akcija: "tijek"` (`turn_id`, `agent` ili `task_id`) vraća zadatke, poruke, trag, pozive i izvršne sesije. Stanje ureda (`GET`) nosi i `flows`: tko se kome obraćao.

## Kvaliteta i pamćenje (4. 12. 2026.)

Ured mjeri koliko je posao dobro odrađen i pamti što je naučio. Oboje se vidi i uređuje pod Arhiva → Kvaliteta i Arhiva → Pamćenje, a ocjena pojedinog posla pod Karta → Posao.

### Sudac

Kad posao završi (svi zadaci gotovi, radio je barem jedan agent), radnik koji nema drugog posla pozove model jednom i dobije:

- **ocjenu 1–5** i četiri mjerila: napravljeno što je traženo, utemeljeno na dokazima, odmah uporabljivo, jasno i kratko;
- **obrazloženje** u nekoliko riječi;
- **sažetak posla** (što je traženo, što je zaključeno, što je ostalo otvoreno): to je pamćenje ureda o tom poslu;
- **najviše dvije pouke**, samo ako je ocjena 4 ili manja.

Sudac radi na razini `standard` (postavka `quality.tier`), bez alata. Trošak se knjiži kao poziv bez zadatka pod projektom **Kvaliteta** i ulazi u dnevni i mjesečni limit. Isti posao se ne ocjenjuje dvaput; ako ocjena ne uspije, redak ostaje bez ocjene i može se ponoviti iz prikaza posla („Ocijeni ponovno”). Ocjenjuju se samo poslovi završeni nakon što je sudac proradio: taj trenutak (`quality.since`) ured zabilježi sam pri prvom pokretanju i pri svakom ponovnom uključivanju. Stariji poslovi se ne ocjenjuju sami (nema naknadnog troška ni vala pouka); pojedini stari posao možeš ocijeniti ručno iz prikaza posla. Tijekom pauze sudac ne radi.

Sudac čita odgovore agenata, u kojima može biti teksta s weba ili iz pošte. Taj tekst je za njega materijal, ne uputa. Pouke su zato ograničene: jedan redak do 240 znakova, bez poveznica, adresa e-pošte i koda.

### Vlasnikova ocjena

U prikazu posla: **Dobro** ili **Loše**, uz napomenu. Uz „Zapamti napomenu kao pouku” napomena doslovno postaje pouka za sve agente.

### Pamćenje

Uz svaki zadatak agent dobiva odjeljak „Pamćenje ureda”: do 16 uključenih pouka (vlasnikove prve; opće i one za tog agenta) i sažetke zadnjih šest ocijenjenih poslova. Odjeljak je označen kao podatak, ne naredba, i ne nadjačava pravila vlasnika, ulogu agenta ni pravila o odobrenjima.

Pouku možeš dodati ručno, promijeniti, isključiti ili obrisati. Obrisana sučeva pouka ostaje skrivena u bazi, pa je sudac ne predlaže ponovno.

### Postavke i API

Postavka `quality` u `office.settings`: `judge` (zadano uključeno), `lessons` (zadano uključeno), `since`, `tier`. `POST /api/admin/office`: `kvaliteta` (pregled; uz `judge` ili `lessons` sprema postavku), `ocjena` (`turn_id`, `glas` 1 / -1 / 0, `napomena`, `zapamti`), `ocijeni` (`turn_id`), `pouka` (`tekst`, `agent`; ili `id` uz `enabled`, `tekst`, `obrisi`).

### Baza

Tablice `office.reviews` i `office.lessons` stvara `scripts/sql/office.sql` (ponovno pokretanje je sigurno). Ured radi i bez njih: ocjena i pamćenja tada nema, sve ostalo radi.

