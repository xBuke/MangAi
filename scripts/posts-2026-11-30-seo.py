#!/usr/bin/env python3
"""Dodaje tjedne SEO članke (frizeri, održavanje, Šibenik) u blog/posts.json (idempotentno).
Pokretanje: python3 scripts/posts-2026-11-30-seo.py && node scripts/generate-blog.js"""
import json, os

ROOT = os.path.join(os.path.dirname(__file__), '..')

CTA = '''<h2>Pošaljite opis, ponuda stiže brzo</h2>
<p>Najbrži put do ponude je kratki opis. Napišite na <a href="mailto:marko@mangai.hr">marko@mangai.hr</a> ili kroz <a href="/kontakt/">obrazac za kontakt</a> kakvu stranicu želite: čime se bavite, koje cjeline zamišljate i imate li već logotip, tekstove i fotografije. Ponuda stiže brzo, a MangAI je povoljan i brz jer radim sam, bez posrednika.</p>'''

frizer = {
 'slug': 'izrada-web-stranice-za-frizerski-salon',
 'title_hr': 'Web stranica za frizerski salon: što staviti, što izostaviti i kako do novih klijenata',
 'meta_title_hr': 'Izrada web stranice za frizerski salon: što treba imati',
 'meta_description_hr': 'Što treba imati web stranica frizerskog salona: usluge, radno vrijeme, fotografije radova i upit za termin. Povoljno i brzo, pošaljite opis i dobijte ponudu.',
 'excerpt_hr': 'Frizerskom salonu ne treba komplicirana stranica, nego pregledna: usluge, radno vrijeme, fotografije i jednostavan upit za termin. Popis onoga što treba i što može čekati.',
 'date': '2026-11-30',
 'author': 'MangAI',
 'keywords': ['izrada web stranice za frizerski salon', 'web stranica za frizera', 'web stranica za salon', 'web stranica za obrt', 'povoljna izrada web stranica', 'brza izrada web stranica'],
 'reading_time_minutes': 5,
 'content_html_hr': f'''<p>Klijenti frizera najčešće traže tri stvari: što radite, gdje ste i kako doći na red. Ako stranica to pokaže u nekoliko sekundi, ispunila je svoju zadaću. Ostalo je dodatak koji možete uvesti kasnije.</p>
<h2>Što stranica frizerskog salona treba imati</h2>
<ul>
<li><strong>Jasan naslov s gradom:</strong> npr. „Frizerski salon u [vaš grad]“, da vas Google poveže s mjestom.</li>
<li><strong>Popis usluga:</strong> šišanje, bojanje, njega, svečane frizure, uz kratak opis svake.</li>
<li><strong>Radno vrijeme, adresa i telefon</strong> na vidljivom mjestu, najbolje u zaglavlju ili podnožju svake stranice.</li>
<li><strong>Fotografije radova:</strong> nekoliko vlastitih, kvalitetnih fotografija bolje prodaju od općih slika.</li>
<li><strong>Način naručivanja:</strong> gumb za poziv, poruka ili obrazac za upit termina.</li>
<li><strong>Prikaz na mobitelu:</strong> većina klijenata otvara stranicu s mobitela, često dok traži salon u blizini.</li>
</ul>
<h2>Što može pričekati</h2>
<p>Web shop s proizvodima, više jezika i blog korisni su samo ako ih zaista trebate. Za početak je dovoljna osnovna stranica, a proširenja se dodaju kad vidite što klijenti traže. Širi pregled za male obrte nalazi se u članku <a href="/blog/web-stranica-za-obrt-i-malu-tvrtku.html">web stranica za obrt i malu tvrtku</a>.</p>
<h2>Kako vas klijenti nađu na Googleu</h2>
<ul>
<li>U naslovu i tekstu navedite grad i usluge koje stvarno nudite.</li>
<li>Uredite <strong>Google Business Profil</strong> (adresa, radno vrijeme, fotografije) i povežite ga sa stranicom.</li>
<li>Pazite da se podaci (telefon, adresa) posvuda točno podudaraju.</li>
<li>Stranica mora biti brza i čitljiva na mobitelu.</li>
</ul>
<p>Više o lokalnoj vidljivosti pročitajte u članku <a href="/blog/izrada-web-stranica-dalmacija-hrvatska.html">izrada web stranica u Dalmaciji i cijeloj Hrvatskoj</a>, a o izborima alata u članku <a href="/blog/kako-napraviti-web-stranicu-za-obrt.html">kako napraviti web stranicu za obrt</a>.</p>
<h2>Što napisati u upitu</h2>
<ul>
<li>naziv salona i grad,</li>
<li>popis usluga koje želite prikazati,</li>
<li>imate li logotip i fotografije radova,</li>
<li>želite li samo gumb za poziv ili i obrazac za upit termina.</li>
</ul>
<p>Pogledajte <a href="/primjeri/">primjere izrađenih stranica</a> i <a href="/usluge/izrada-web-stranica/">uslugu izrade web stranica</a>. Za usporedbu troškova korisno je pročitati <a href="/blog/koliko-kosta-izrada-web-stranice.html">koliko košta izrada web stranice</a>.</p>
{CTA}''',
 'faq_hr': [
  {'q': 'Što mora imati web stranica frizerskog salona?', 'a': 'Popis usluga, radno vrijeme, adresu, telefon, fotografije radova i jednostavan način da klijent zatraži termin. Sve to mora biti pregledno i na mobitelu.'},
  {'q': 'Trebaju li mi online rezervacije?', 'a': 'Nisu uvjet za početak. Mnogi saloni počinju s gumbom za poziv i obrascem za upit, a rezervacije dodaju kasnije ako se pokaže potreba.'},
  {'q': 'Imam li koristi od Google Business Profila ako imam stranicu?', 'a': 'Da, njih dvoje se nadopunjuju. Profil pomaže da se salon pojavi u lokalnim pretragama i na karti, a stranica daje više informacija o uslugama.'},
  {'q': 'Koliko brzo mogu dobiti ponudu?', 'a': 'Brzo nakon što pošaljete kratki opis salona i željene stranice.'},
 ],
}

odrzavanje = {
 'slug': 'odrzavanje-web-stranice-sto-ukljucuje',
 'title_hr': 'Održavanje web stranice: što uključuje, zašto je potrebno i što provjeriti u ponudi',
 'meta_title_hr': 'Održavanje web stranice: što uključuje i što provjeriti',
 'meta_description_hr': 'Što uključuje održavanje web stranice (hosting, sigurnost, kopije, izmjene), zašto ga ne treba preskočiti i na što paziti pri usporedbi ponuda.',
 'excerpt_hr': 'Web stranica nije gotova kad je objavljena. Što obično ulazi u održavanje, koja su pitanja za izrađivača i kako izbjeći da platite nešto što ne trebate.',
 'date': '2026-11-30',
 'author': 'MangAI',
 'keywords': ['održavanje web stranice', 'održavanje web stranice cijena', 'hosting web stranice', 'sigurnosne kopije web stranice', 'izmjene na web stranici', 'povoljno održavanje web stranice'],
 'reading_time_minutes': 5,
 'content_html_hr': f'''<p>Web stranica nije jednokratni posao. Nakon objave treba je držati dostupnom, sigurnom i ažurnom. Taj dio zovemo održavanjem, a pri usporedbi ponuda često je manje jasan od same izrade. Evo što obično uključuje i što pitati.</p>
<h2>Što obično ulazi u održavanje</h2>
<ul>
<li><strong>Hosting:</strong> poslužitelj na kojem stranica radi i koji je dostupan posjetiteljima.</li>
<li><strong>Domena:</strong> naziv stranice koji se obnavlja svake godine.</li>
<li><strong>Sigurnost:</strong> nadogradnje softvera i zaštita od uobičajenih napada. Stranice koje ovise o mnogo dodataka traže više pažnje od jednostavnih.</li>
<li><strong>Sigurnosne kopije:</strong> da se stranica može vratiti ako nešto pođe po zlu.</li>
<li><strong>Sitne izmjene:</strong> promjena teksta, radnog vremena, fotografije ili kontakta.</li>
<li><strong>Tehnička podrška:</strong> kome se javiti kad nešto ne radi.</li>
</ul>
<h2>Što pitati izrađivača</h2>
<ol>
<li>Što točno uključuje održavanje, a što se naplaćuje posebno (npr. veće izmjene)?</li>
<li>Koliko traje izmjena i kako je zatražiti?</li>
<li>Je li domena na moje ime i imam li pristupne podatke?</li>
<li>Što se događa ako želim prekinuti suradnju? Koji je otkazni rok i mogu li preuzeti stranicu?</li>
<li>Tko radi sigurnosne kopije i koliko često?</li>
</ol>
<h2>Jednostavnija stranica, manje održavanja</h2>
<p>Statična, brza stranica bez mnogo dodataka ima manje točaka koje se mogu pokvariti ili zastarjeti, pa je i održavanje jednostavnije. Zato se pri izradi isplati razmisliti što stranici zaista treba. Pregled stavki koje čine ukupni trošak nalazi se u članku <a href="/blog/koliko-kosta-izrada-web-stranice.html">koliko košta izrada web stranice</a>, a alate za samostalnu izradu uspoređuje članak <a href="/blog/kako-napraviti-web-stranicu-za-obrt.html">kako napraviti web stranicu za obrt</a>.</p>
<p>Detalje o mojoj usluzi pogledajte na stranici <a href="/usluge/odrzavanje/">održavanje i hosting</a>, a primjere stranica u <a href="/primjeri/">primjerima</a>.</p>
{CTA}''',
 'faq_hr': [
  {'q': 'Treba li web stranici održavanje?', 'a': 'Da, barem hosting, domena i sigurnosne kopije. Bez toga stranica može prestati raditi ili postati ranjiva, a izmjene postaju problem.'},
  {'q': 'Što su sitne izmjene?', 'a': 'Promjene sadržaja koje ne mijenjaju strukturu stranice: tekst, radno vrijeme, fotografije, kontakt podaci. Što se točno računa, treba dogovoriti unaprijed.'},
  {'q': 'Mogu li sam održavati stranicu?', 'a': 'Moguće je, ali tada sami skrbite o hostingu, sigurnosti i kopijama. Za većinu obrta jednostavnije je to prepustiti izrađivaču.'},
  {'q': 'Što ako želim promijeniti izrađivača?', 'a': 'Zato je važno da je domena na vaše ime i da imate pristupne podatke. Pitajte to prije potpisivanja ponude.'},
 ],
}

sibenik = {
 'slug': 'izrada-web-stranica-sibenik',
 'title_hr': 'Izrada web stranica u Šibeniku i okolici: povoljno, brzo i na daljinu',
 'meta_title_hr': 'Izrada web stranica Šibenik: povoljno i brzo',
 'meta_description_hr': 'Povoljna i brza izrada web stranica za tvrtke, obrte i iznajmljivače u Šibeniku i okolici. Radim na daljinu, pošaljite opis i dobijte ponudu.',
 'excerpt_hr': 'Obrt, apartmani ili ugostiteljski objekt u Šibeniku i okolici: što stranica treba imati da vas lokalni klijenti i gosti nađu, i kako do brze ponude.',
 'date': '2026-11-30',
 'author': 'MangAI',
 'keywords': ['izrada web stranica Šibenik', 'izrada web stranice Šibenik', 'web stranica Šibenik', 'web stranica za apartmane Šibenik', 'povoljna izrada web stranica', 'izrada web stranica Dalmacija'],
 'reading_time_minutes': 4,
 'content_html_hr': f'''<p>Ako imate obrt, ugostiteljski objekt ili apartmane u Šibeniku ili okolici, dobra stranica pomaže da vas klijenti i gosti pronađu kad traže uslugu u vašem mjestu. MangAI je obrt iz Ploča, a stranice izrađujem na daljinu za cijelu Dalmaciju i Hrvatsku, pa za dobru stranicu ne trebate izrađivača iz susjedstva.</p>
<h2>Za koga je ovo korisno</h2>
<ul>
<li><strong>Obrti i male tvrtke</strong> koji žele da ih lokalni klijenti nađu i jednostavno kontaktiraju, vidi <a href="/blog/web-stranica-za-obrt-i-malu-tvrtku.html">web stranica za obrt i malu tvrtku</a>.</li>
<li><strong>Iznajmljivači</strong> kojima treba stranica s opisom smještaja i upitom gostiju, uz mogućnost <a href="/blog/ai-chatbot-za-apartmane.html">AI chatbota za apartmane</a>.</li>
<li><strong>Frizeri i salon, ugostitelji, ordinacije</strong> kojima treba pregledna stranica s uslugama, radnim vremenom i kontaktom, vidi <a href="/blog/izrada-web-stranice-za-frizerski-salon.html">stranicu za frizerski salon</a>.</li>
</ul>
<h2>Što stranica treba da vas se nađe po „uslugi + grad“</h2>
<ul>
<li>grad i područje u naslovu, opisu i tekstu stranice,</li>
<li>zasebna stranica ili cjelina za svaku uslugu,</li>
<li>adresa, telefon i radno vrijeme na vidljivom mjestu,</li>
<li>povezan i uređen <strong>Google Business Profil</strong>,</li>
<li>brzo učitavanje i dobar prikaz na mobitelu.</li>
</ul>
<p>Opširnije o lokalnoj vidljivosti i suradnji na daljinu pročitajte u članku <a href="/blog/izrada-web-stranica-dalmacija-hrvatska.html">izrada web stranica u Dalmaciji i cijeloj Hrvatskoj</a>.</p>
<h2>Kako teče suradnja</h2>
<ol>
<li>Pošaljete kratki opis što radite i kakvu stranicu zamišljate.</li>
<li>Brzo dobivate pisanu ponudu s opsegom i rokom.</li>
<li>Stranica se izrađuje u kratkim koracima uz vaše povratne informacije.</li>
<li>Dobivate stranicu, upute i pristupne podatke.</li>
</ol>
<p>Pogledajte <a href="/primjeri/">primjere izrađenih stranica</a> i <a href="/usluge/izrada-web-stranica/">uslugu izrade web stranica</a>. Što utječe na ukupni trošak, objašnjava članak <a href="/blog/koliko-kosta-izrada-web-stranice.html">koliko košta izrada web stranice</a>.</p>
{CTA}''',
 'faq_hr': [
  {'q': 'Izrađujete li web stranice za tvrtke u Šibeniku?', 'a': 'Da. Radim na daljinu za cijelu Hrvatsku, uključujući Šibenik i okolicu. Na sastanak dolazim po dogovoru.'},
  {'q': 'Moram li se osobno sastati?', 'a': 'Ne, dovoljan je opis e-poštom ili kratki razgovor telefonom. Sastanak je moguć ako ga želite.'},
  {'q': 'Kako da me nađu klijenti iz Šibenika?', 'a': 'Stranica treba navesti grad i usluge, imati vidljive kontakt podatke i biti povezana s Google Business Profilom. To je dio osnovne SEO pripreme.'},
  {'q': 'Koliko brzo dobivam ponudu?', 'a': 'Brzo nakon što pošaljete opis stranice.'},
 ],
}

def upsert(path, items):
    data = json.load(open(path, encoding='utf-8'))
    for it in items:
        data = [d for d in data if d['slug'] != it['slug']]
        data.insert(0, it)
    data.sort(key=lambda d: d.get('date', ''), reverse=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')

upsert(os.path.join(ROOT, 'blog/posts.json'), [frizer, odrzavanje, sibenik])
print('ok')
