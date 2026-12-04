# NACRT: odlomak o razgovorima sa savjetnikom (privatnost)

**Status: objavljeno u `privacy_hr.html` i `privacy.html` (4. 12. 2026.), uz dopunu o sažetku IP adrese i analitici.** Objava vrijedi samo uz aktivan zakazani posao `savjetnik-ocisti`. Izvorna napomena: Odlomak se smije prenijeti u `privacy_hr.html` i `privacy.html` tek kad vlasnik primijeni
`scripts/sql/savjetnik_sigurnost.sql` u Supabaseu (zakazani posao pg_cron `savjetnik-ocisti`, jednom dnevno) i provjeri da posao radi
(`select jobname, schedule, active from cron.job where jobname = 'savjetnik-ocisti';`). Do tada je brisanje po roku samo datoteka, a ne stvarnost,
pa javni tekst ne smije tvrditi da se razgovori brišu nakon 30 dana.

Rok u tekstu (30 dana) mora odgovarati `CHAT_RETENTION_DAYS` (`api/_savjetnik/config.js`) i broju u pozivu `savjetnik_ocisti(30)` u migraciji.

## Hrvatski (za `privacy_hr.html`)

### Razgovori s AI savjetnikom

Savjetnik na stranici je AI sustav, ne čovjek. Dok razgovarate s njim, bilježe se tekst vaših pitanja i odgovora savjetnika, stranica na kojoj ste pitali, vrijeme te nasumična oznaka razgovora. Ne bilježi se IP adresa, a e-adrese, brojevi telefona i slični podaci koje upišete u pitanje zamjenjuju se oznakom prije spremanja. Bilježi se i potrošnja (broj tokena) radi kontrole troška.

Zapisi razgovora čuvaju se 30 dana, a zatim se automatski brišu. Služe za poboljšanje savjetnika i stranice te za zaštitu od zlouporabe.

Savjetnik ne traži osobne podatke i nije ih potrebno upisivati u razgovor. Kontakt podaci šalju se MangAI-ju samo ako sami ispunite obrazac ili, nakon što pregledate projektni sažetak, izričito pristanete na slanje. Tekst razgovora obrađuje pružatelj AI modela (Anthropic) u svrhu izrade odgovora; ne prima vaše ime ni kontakt podatke osim ako ih sami upišete u razgovor.

## English (for `privacy.html`)

### Conversations with the AI advisor

The advisor on the site is an AI system, not a human. While you talk to it, we record the text of your questions and the advisor's answers, the page you asked on, the time and a random conversation ID. No IP address is recorded, and email addresses, phone numbers and similar data typed into a question are replaced with a placeholder before storage. Usage (token counts) is also recorded to control costs.

Conversation records are kept for 30 days and then deleted automatically. They are used to improve the advisor and the site and to prevent abuse.

The advisor does not ask for personal data and you do not need to enter any in the conversation. Contact details are sent to MangAI only if you fill in the form yourself or, after reviewing a project summary, explicitly agree to send it. The conversation text is processed by the AI model provider (Anthropic) to produce answers; it does not receive your name or contact details unless you type them into the conversation.

## Napomene za objavu

- Postojeće stranice privatnosti već navode "Pitanja savjetniku: 12 mjeseci, a zatim se automatski brišu" (u `privacy_hr.html` i `privacy.html`). To je u neskladu s rokom od 30 dana i, dok posao nije zakazan, nije potvrđeno ni da se brisanje događa. Pri objavi zamijeniti tu stavku i ovaj odlomak zajedno.
- Redak "Pitanja savjetniku na stranici" u tablici prikupljenih podataka treba nadopuniti podacima o projektnom sažetku (slanje samo uz privolu) kad se sučelje za sažetak objavi.
- `savjetnik_ocisti` briše upite (`web_chat_upiti`), potrošnju po razgovoru i stare brojače. Analitika (`savjetnik_analitika`) i prijedlozi znanja brišu se zasebnom funkcijom `savjetnik_analitika_ocisti`, koju ništa ne zakazuje; prije objave odlučiti hoće li i ona biti zakazana ili javni tekst treba reći drugačije.
