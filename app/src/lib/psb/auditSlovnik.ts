/**
 * SLOVNÍK AKCIÍ V `vzas_audit` — čo ktorá `action` znamená a čo je v ktorom stĺpci.
 *
 * Jarvis smie čítať `vzas_audit`, ale bez slovníka hádal. 14. 12. 2026 tvrdil,
 * že sa SMS nezapisujú — pritom ich tam bolo vyše sto, len meno a číslo
 * klienta sedia v stĺpci `payment_id` („Meno · číslo“). `payment_id` nie je
 * platba, je to všeobecný stĺpec „predmet“ (`audit()` ho plní z `predmet`).
 *
 * Každá akcia, ktorú kód zapisuje, musí mať tu riadok — stráži to
 * `auditSlovnik.test.ts` (prečíta zdrojáky a porovná). Akcie, ktoré sú už len
 * v databáze (ručné opravy, zrušené funkcie), majú značku „(staré, už sa
 * nezapisuje)“.
 *
 * Skratky v popisoch: payment_id = predmet, old/new = old_value/new_value.
 */

export const AUDIT_SLOVNIK: Record<string, string> = {
  // ── SMS klientom (payment_id = „Meno · číslo“, new = počet správ · id brány · pre: príjemca) ──
  "sms-odoslana": "SMS klientovi o hodinách/balíčku (odkaz /v/). payment_id = „Meno · číslo“, new = počet správ · id brány · pre: príjemca (keď nie klient)",
  "sms-uvodny": "SMS okolo úvodného tréningu (odkaz /u/). payment_id = „Meno · číslo“, new = počet správ · id brány",
  "sms-ponuka": "SMS s ponukou termínov (odkaz /t/). payment_id = „Meno · číslo“, new = počet správ · id brány",
  "sms-kalendar": "SMS s odkazom na odber kalendára tréningov (/k/). payment_id = „Meno · číslo“",
  "sms-fotky": "SMS s odkazom na fotky a porovnania (/f/). payment_id = „Meno · číslo“",
  "sms-anamneza": "SMS s odkazom na anamnézu (/a/). payment_id = „Meno · číslo“",
  "sms-faktura": "SMS s odkazom na faktúru. payment_id = „Meno · číslo · faktúra ČÍSLO“, new = počet správ · id brány · pre: príjemca",
  "sms-narodeniny": "SMS s prosbou o dátum narodenia (odkaz /v/na…). payment_id = „Meno · číslo“",
  "sms-zmluva": "SMS s odkazom na zmluvu 6M (/z/). payment_id = „Meno · číslo“",
  "sms-hromadna": "Hromadná SMS viacerým klientom (každý má svoj riadok). payment_id = „Meno · číslo“",
  "sms-dotaznik": "SMS s osobným odkazom na anonymný dotazník (/d/). payment_id = „Meno · číslo“",
  "sms-zlyhala": "SMS NEODIŠLA — chyba brány. payment_id = „Meno · číslo“, old = text chyby",
  "sms-brana-nastavena": "Zmenená SMS brána (nie správa klientovi). payment_id = názov brány",

  // ── Klienti, profil, denník ──
  "uprava-klienta": "Ručná zmena údaju v profile klienta. payment_id = „Meno · pole“ (napr. narodeniny, zdroj, plati_za), new = nová hodnota",
  "premenovanie": "Klient premenovaný naprieč tabuľkami. payment_id = „klient Staré meno“, new = nové meno · počet dotknutých riadkov",
  "zmazanie-klienta": "Klient zmazaný. payment_id = meno, new = koľko riadkov z ktorých tabuliek zmizlo, reason = dôvod",
  "dennik-zapis": "Zápis do denníka klienta. payment_id = meno, new = začiatok poznámky",
  "anamneza-zapis": "Tréner zapísal/upravil anamnézu (obsah je šifrovaný, tu nie je). payment_id = meno klienta",
  "anamneza-klient": "Klient sám vyplnil otázky anamnézy cez odkaz /a/. payment_id = meno",
  "anamnezy-import": "Anamnézy prevzaté z Google Forms. payment_id = „X z Y z Google Forms“",
  "meranie": "Bolesť zapísaná trénerom (dnes ju klepne klient sám). payment_id = meno, new = „bolesť N/10“",
  "narodeniny-od-klienta": "Klient sám vyplnil dátum narodenia cez odkaz zo SMS. payment_id = meno",
  "sukromny-kontakt": "Súkromný kontakt (Moja dochádzka, napr. Leon Box) uložený. payment_id = meno, new = JSON s aktivitou",
  "sukromny-kontakt-zmazany": "Súkromný kontakt zmazaný. payment_id = meno",

  // ── Kalendár a tréningy (uid = id udalosti Google|začiatok) ──
  "trening-nahodeny": "Tréning zapísaný z Kokpitu do Google Kalendára. payment_id = „názov · začiatok · tréner“, new = uid udalosti",
  "trening-z-ponuky": "Klient si vybral termín z ponuky /t/ a tréning sa zapísal do kalendára. payment_id = „Meno · začiatok · tréner“, new = uid",
  "ponuka-zapis-zlyhal": "Termín z ponuky /t/ sa nepodarilo zapísať do kalendára. payment_id = „Meno · začiatok“, new = chyba",
  "trening-presunuty": "Tréning presunutý z Kokpitu. payment_id = „uid · tréner“, old = pôvodný začiatok, new = nový začiatok (pražský čas)",
  "trening-zruseny-z-kokpitu": "Tréning zmazaný z Google Kalendára cez Kokpit. payment_id = uid udalosti",
  "trening-druh": "Ručne zmenený druh udalosti (tréning/úvodný/…) — rozhoduje, či sa strhne hodina. payment_id = „Meno · deň“, new = druh",
  "trening-iny-trener": "Tréning prepísaný na iného trénera. payment_id = „Meno · začiatok“, old = pôvodný tréner, new = nový",
  "trening-zdarma": "Hodina darovaná zdarma (nestrhne sa z balíčka). payment_id = „Meno deň“, month = mesiac, reason = dôvod",
  "trening-zdarma-zrusene": "Zrušená hodina zdarma. payment_id = „Meno deň“, month = mesiac",
  "kalendar-konanie": "Tréner označil, či klient prišiel. payment_id = „Meno · začiatok“, new = „bol tam“ / „neprišiel“",
  "kalendar-presun-sam": "Kokpit sám zistil presunuté tréningy v kalendári. payment_id = „N zmien“, new = „Meno: presunuli sme na …; …“",
  "kalendar-pravidlo-mena": "Pravidlo názov udalosti → klient a druh. payment_id = „Tréner: názov“, old = predošlý klient, new = „klient · druh“",
  "kalendar-klient-udalosti": "Udalosti priradený iný klient. payment_id = „Tréner: názov · začiatok“, old = pôvodný klient, new = nový",
  "kalendar-nie-treningy": "Názvy udalostí označené ako nie tréning. payment_id = „N názvov“, new = zoznam „Tréner: názov“",
  "kalendar-historia": "Hromadné stiahnutie histórie kalendára. payment_id = „Tréner od–do“, new = počet udalostí",
  "kalendar-mobil-novy": "Klientovi vznikol nový odkaz na odber kalendára (/k/). payment_id = meno",
  "kalendar-mobil-odkaz": "Vyžiadaný existujúci odkaz na odber kalendára (/k/). payment_id = meno",
  "kontakt-sparovany": "Fakturačný kontakt (firma) spárovaný s klientom. payment_id = „Firma → Klient“",

  // ── Ponuky termínov a úvodný ──
  "ponuka-vytvorena": "Vytvorená ponuka termínov /t/. payment_id = klient, new = JSON {token, terminov, platiDo}",
  "ponuka-zrusena": "Ponuka termínov zrušená. payment_id = token",
  "ponuka-naplanovana": "Ponuka naplánovaná na neskorší deň. payment_id = kontakt, new = JSON {den, uvodny}",
  "ponuka-plan-zruseny": "Zrušená naplánovaná ponuka. payment_id = id plánu",
  "uvodny-odkaz": "Vytvorený odkaz /u/ k úvodnému. payment_id = klient, new = „pred úvodným/po úvodnom · s ponukou · cena Kč“",
  "uvodny-fotky": "K odkazu po úvodnom pripojené/odobrané fotky pred a po. payment_id = klient, new = počet alebo „odobrané“",
  "fakturacne-udaje": "Uložené fakturačné údaje klienta (trénerom alebo klientom cez /u/). payment_id = meno, new = predvolená firma",

  // ── Balíčky a členstvá (payment_id = „Klient — názov balíčka“, new = „hodiny h, od–do“) ──
  "balicek-novy": "Balíček zapísaný ručne. payment_id = „Klient — názov“, new = „hodiny h, od–do (prenesené)“",
  "balicek-automaticky": "Balíček vznikol sám prvým tréningom po skončení predošlého. payment_id = „Klient — názov“, new = „hodiny h, od–do“",
  "balicek-predplatne-pokracuje": "Ďalšie obdobie předplatného vzniklo samo. payment_id = „Klient — názov“, new = „hodiny h, od–do (z toho N h prenesené)“",
  "balicek-prevod-hodin": "Zvyšok hodín z ukončeného předplatného prevedený inému klientovi. payment_id = „Príjemca — Doplnenie členstva“",
  "balicek-uprava": "Upravený balíček. payment_id = „Klient — názov“, new = hodiny a platnosť",
  "balicek-zruseny": "Balíček zrušený. payment_id = id balíčka alebo meno klienta (automatický posunutý za doplnenie), month = mesiac",
  "balicek-vrateny": "Zrušený balíček obnovený. payment_id = id balíčka",
  "balicek-presun-hodin": "Nevyčerpané hodiny presunuté do ďalšieho balíčka. payment_id = klient, new = „N h z balíčka do … → …“",
  "balicek-predlzeny": "Platnosť balíčka predĺžená (zranenie, dovolenka). payment_id = klient, old = „názov do dátumu“, new = „do dátumu · poznámka“",
  "balicek-ukonceny": "Balíček ukončený s vrátením peňazí. payment_id = „Klient — názov“, old = hodiny · cena, new = odtrénované · nová cena · vrátené",
  "predplatne-ukoncene": "Předplatné ukončené. payment_id = klient, month = mesiac, old = „názov od dátumu“, new = poznámka",
  "balicky-naliatie": "Balíčky hromadne naliate z exportu PTmindera. payment_id = „N z exportu“, new = preskočené",
  "balicek-uvodny-spatne": "Spätne doplnené úvodné tréningy ako balíčky (8. 10. 2026). (staré, už sa nezapisuje)",
  "balicek-pridaj": "Ručne pridaný balíček (ručná oprava cez Claude). (staré, už sa nezapisuje)",
  "balicek-pridany": "Ručne pridaný balíček (ručná oprava cez Claude). payment_id = id balíčka. (staré, už sa nezapisuje)",
  "balicek-zrus": "Ručne zrušený balíček (ručná oprava cez Claude). (staré, už sa nezapisuje)",
  "balicek-upraveny": "Ručne upravená cena balíčka. old = balíček a cena, new = nová cena. (staré, už sa nezapisuje)",
  "balicek-oprava": "Ručná oprava balíčka. old/new = pôvodný a opravený stav, reason = prečo. (staré, už sa nezapisuje)",
  "balicek-hodiny-oprava": "Ručná oprava počtu hodín balíčka. payment_id = klient, old/new = hodiny. (staré, už sa nezapisuje)",
  "balicek-presun-oprava": "Ručná oprava presunu hodín. old/new = pôvodný a opravený stav. (staré, už sa nezapisuje)",
  "platnost-zostatok": "Ručne potvrdené prepadnutie hodín po konci platnosti. new = „N h prepadlo“. (staré, už sa nezapisuje)",

  // ── Platby klientov ──
  "platba-priradena": "Platba z banky priradená klientovi. payment_id = klient, new = „suma Kč · dátum“",
  "platba-hotovost": "Zapísaná platba v hotovosti. payment_id = klient, new = „suma Kč · dátum“",
  "platba-upravena": "Upravená zapísaná platba. payment_id = id platby, new = „suma Kč · dátum“",
  "platba-rozdelena": "Jedna platba rozdelená medzi viacerých klientov. payment_id = „dátum · suma“ alebo „Klient · suma“, new = „Klient: suma · …“",
  "platba-preradena": "Platba preradená inému klientovi. payment_id = „Starý → Nový“, old = pôvodný klient, new = „suma · dátum“",
  "platba-zrusena": "Platba zrušená. payment_id = id platby",
  "platba-vratena": "Zrušená platba obnovená. payment_id = id platby",
  "platba-pravidlo-zmazane": "Zmazané naučené pravidlo odosielateľ → klient. payment_id = vzor odosielateľa, old = klient, new = dôvod",
  "platba-pravidlo-nahradene": "Naučené pravidlo odosielateľ → klient prepísané. payment_id = vzor, old = starý klient, new = nový",
  "platba-pravidlo-chyba": "Pravidlo platby sa nepodarilo uložiť. payment_id = vzor alebo id pohybu, new = chyba",
  "platby-davka": "Hromadné priradenie platieb. payment_id = „hotovo z N“, new = naučené pravidlá, reason = chyby",
  "platby-od": "Nastavený mesiac, od ktorého sa súdi súbežný chod platieb. payment_id = mesiac RRRR-MM",
  "faktura-platba": "Platba priradená podľa čísla vydanej faktúry. payment_id = číslo faktúry, new = „Klient · suma · dátum“",
  "btc-nie-je-platba": "Položka z bitcoinovej knihy označená, že nie je platba klienta. payment_id = kľúč btc:…",
  "platby-btc-potvrdene": "Bitcoinová platba z knihy potvrdená a priradená. payment_id = „Klient suma · …“, new = „zdroj · dátum · sats“",
  "platby-btc-import": "Platby prevzaté z bitcoinovej knihy. new = „Klient dátum suma · …“. (staré, už sa nezapisuje)",
  "platba-btc-dohodnuta": "Ručne opravená dohodnutá suma BTC platby v Kč. payment_id = klient, old/new = suma. (staré, už sa nezapisuje)",
  "platba-oprava": "Ručná oprava platby alebo mapovania platiteľa. old/new = pred a po, reason = prečo. (staré, už sa nezapisuje)",
  "platba-uprava": "Ručná oprava sumy platby. payment_id = klient, old/new = „suma · dátum“. (staré, už sa nezapisuje)",
  "platba-sposob-oprava": "Ručná oprava spôsobu platby (hotovosť/banka). old/new = spôsob. (staré, už sa nezapisuje)",
  "platba-vopred-oprava": "Ručná oprava príznaku platby vopred. old/new = „vopred 0/1“. (staré, už sa nezapisuje)",
  "predaj-zmazany": "Ručne zmazaný predaj balíčka z PTmindera. old = suma, reason = prečo. (staré, už sa nezapisuje)",
  "sedenie-preradene": "Ručne preradený tréning inému klientovi. payment_id = id sedenia, old/new = klient. (staré, už sa nezapisuje)",
  "override": "Ručne nastavené, kto za koho platí (plati_za). old/new = pred a po. (staré, už sa nezapisuje)",
  "tréning-dopísaný": "Ručne dopísané tréningy podľa PTmindera. month = mesiac, new = počet sedení. (staré, už sa nezapisuje)",
  "tréning-zmazaný": "Ručne zmazané chybné tréningy z PTmindera. month = mesiac, old = počet a suma. (staré, už sa nezapisuje)",

  // ── Vydané faktúry klientom (payment_id = číslo faktúry alebo id) ──
  "faktura-vystavena": "Vystavená faktúra klientovi. payment_id = „ČÍSLO · Klient (+ ďalší)“, new = suma Kč",
  "faktura-uprava": "Upravená vydaná faktúra. payment_id = id faktúry",
  "faktura-doplnena": "Do vydanej faktúry pridané položky. payment_id = „ČÍSLO · Klient“, new = pridané položky",
  "faktura-storno": "Vydaná faktúra stornovaná. payment_id = id faktúry, new = dôvod",
  "faktura-zmazana": "Vydaná faktúra zmazaná (skúšobná/omyl). payment_id = „ČÍSLO · Klient“, old = suma",
  "faktura-uhradena": "Vydaná faktúra ručne označená ako uhradená. payment_id = id faktúry",
  "faktura-neuhradena": "Vydanej faktúre ručne zrušená úhrada. payment_id = id faktúry",
  "faktura-uhradena-auto": "Vydaná faktúra sama označená ako uhradená (sedí platba). payment_id = id faktúry, new = „uhradená dátum — prečo“",
  "faktura-odoslana": "Vydaná faktúra ručne označená ako odoslaná. payment_id = id faktúry, new = komu",
  "faktura-odoslana-mailom": "Vydaná faktúra odoslaná mailom z Kokpitu. payment_id = „ČÍSLO · e-mail“",
  "faktura-mail-zlyhal": "Mail s faktúrou NEODIŠIEL. payment_id = „ČÍSLO · e-mail“, old = chyba",
  "faktura-odkaz-otvoreny": "Klient otvoril odkaz na faktúru. payment_id = číslo faktúry",
  "faktura-na-dalsi-pripojena": "Faktúra zaplatená vopred pripojená k novému balíčku. payment_id = „ČÍSLO · Klient“, new = názov balíčka",
  "vypis-hodin-odoslany": "Klientovi poslaný mailom výpis hodín. payment_id = „Klient · e-mail“",
  "vypis-mail-zlyhal": "Mail s výpisom hodín NEODIŠIEL. payment_id = „Klient · e-mail“, old = chyba",
  "kontakty-import": "Import fakturačných kontaktov (firmy) z CSV. payment_id = „N kontaktov“",
  "fakturacia-udaje": "Ručne doplnená fakturačná adresa z ARES. payment_id = klient, new = adresa. (staré, už sa nezapisuje)",

  // ── Poukazy ──
  "poukaz-predany": "Predaný darčekový poukaz. payment_id = číslo P-…, new = „kupujúci · balíček · cena · spôsob platby“",
  "poukaz-uplatneny": "Poukaz uplatnený klientom. payment_id = číslo P-…, new = „klient · balíček · cena“",
  "poukaz-prepadol": "Poukaz prepadol (6 mesiacov). payment_id = číslo P-…, new = kupujúci · balíček",
  "poukaz-zruseny": "Poukaz zrušený. payment_id = číslo P-…, new = kupujúci · balíček · cena",

  // ── Zmluvy 6M ──
  "zmluva-vytvorena": "Vytvorená zmluva 6M. payment_id = klient, new = JSON {id}",
  "zmluva-podpisana": "Klient podpísal zmluvu cez /z/. payment_id = klient, new = JSON {id, verzia}",
  "zmluva-zrusena": "Zmluva zrušená. payment_id = id zmluvy",
  "zmluva-mail": "Podpísaná zmluva poslaná mailom. payment_id = „Klient · e-maily“",
  "zmluva-mail-zlyhal": "Mail so zmluvou NEODIŠIEL. payment_id = „Klient · e-maily“, old = chyba",
  "zmluva-mail-skuska": "Skúšobný mail so zmluvou. payment_id = e-maily",

  // ── Fotky, kartotéka, editor ──
  "fotka-nahrata": "Fotka nahratá do kartotéky. payment_id = klient, new = JSON {den, pohlad, suhlas}",
  "fotka-prepisana": "Fotka v kartotéke nahradená novou. payment_id = klient, new = JSON {id}",
  "fotka-zmazana": "Fotka zmazaná z kartotéky. payment_id = klient, old = JSON {den, pohlad}",
  "fotky-presun-den": "Fotky presunuté na iný deň. payment_id = klient, old = pôvodný deň, new = JSON {den, fotiek}",
  "fotky-suhlas-osobne": "Tréner zapísal osobný súhlas klienta s fotkami. payment_id = klient, new = „dal“/„zrušený“",
  "fotky-suhlas": "Klient sám dal/odvolal súhlas cez /f/. payment_id = klient, new = hodnota",
  "fotky-odkaz": "Vytvorený odkaz /f/ s fotkami pre klienta. payment_id = klient, new = JSON {fotky, platiDo}",
  "fotky-odkaz-zruseny": "Odkaz /f/ zrušený. payment_id = token",
  "fotky-odpoved": "Klient odpovedal cez odkaz /f/. payment_id = klient",
  "editor-navrhy-zmazane": "Po odoslaní fotiek zmazané rozrobené návrhy v editore. payment_id = klient, new = počet",

  // ── Dopyty (leady) ──
  "dopyt-z-webu": "Nový dopyt z formulára na webe. payment_id = id dopytu (web-dátum-e-mail), new = „meno · e-mail · kampaň“",
  "kontrola-dopytu": "Nočná SKÚŠKA formulára na webe, nie skutočný dopyt. payment_id = id skúšobného dopytu",
  "dopyt-z-mailu": "Dopyty prevzaté zo schránky info@. payment_id = „N nových“, new = „Meno (dátum) · …“, actor = cron/app",
  "dopyt-ozvanie": "Zapísané, kedy sa tréner dopytu ozval. payment_id = id dopytu, new = kedy/ako",
  "zmazanie-dopytu": "Dopyt zmazaný. payment_id = id dopytu",
  "email-dopyt": "Mail zo schránky info@ zmenený na dopyt. payment_id = „Meno · e-mail“",
  "mail-odpoved-dopyt": "Odpoveď na newsletter zmenená na dopyt. payment_id = id dopytu",
  "historia-vyziadana": "Klient v maile klikol „Chcem celú históriu“. payment_id = „Meno · e-mail“",
  "historia-odoslana": "Klientovi odoslaná história tréningov mailom. payment_id = „Meno · e-maily“",
  "historia-mail-zlyhal": "Mail s históriou tréningov NEODIŠIEL. payment_id = „Meno · e-maily“, old = chyba",
  "dopyt-stav": "Ručne zapísaný stav dopytu. payment_id = id dopytu, new = stav, reason = poznámka. (staré, už sa nezapisuje)",
  "dopyt-zdroj": "Ručne zmenený zdroj dopytov (web → reklama). old/new = zdroj. (staré, už sa nezapisuje)",
  "dopyt-zmazany": "Ručne zmazaný testovací dopyt. payment_id = id dopytu, old = meno a e-mail. (staré, už sa nezapisuje)",

  // ── Schránka info@ (karta Email) ──
  "email-odpoved": "Odpoveď z karty Email odoslaná. payment_id = „Klient alebo adresy · predmet“",
  "email-odpoved-zlyhala": "Odpoveď z karty Email NEODIŠLA. payment_id = adresy, old = chyba",
  "email-odstraneny": "Mail zo schránky info@ odstránený. payment_id = „Odosielateľ · predmet“, new = kam (kôš)",

  // ── Mailer (newsletter cez Resend) ──
  "mail-odoslany": "Odoslané vydanie newslettera. payment_id = id vydania, new = „predmet · N adresátov · skupiny“",
  "mail-davka-zlyhala": "Dávka newslettera zlyhala. payment_id = id vydania, new = chyba",
  "mail-webhook-zlyhal": "Spracovanie udalosti z Resendu zlyhalo. payment_id = typ udalosti, new = chyba",
  "mail-nepisat": "Adresa ručne vyradená z newslettera. payment_id = e-mail",
  "mail-potvrdene": "Odberateľ potvrdil prihlásenie (double opt-in). payment_id = id odberateľa",
  "mail-prihlaseny-spat": "Odberateľ sa prihlásil späť. payment_id = id vydania",
  "mail-odhlaseny": "Odberateľ sa odhlásil z newslettera. payment_id = id vydania",
  "mail-prihlaska-strop": "Prihláška na newsletter odmietnutá (strop čakajúcich za 24 h). payment_id = stránka, new = e-mail",
  "mail-potvrdenie-zlyhalo": "Potvrdzovací mail k prihláške NEODIŠIEL. payment_id = stránka, new = chyba",

  // ── Banka (Fio), výdavky a zošit ──
  "import-banka-auto": "Nočný import pohybov z Fio. payment_id = „N pohybov“, new = obdobie, výdavky, príjmy, zostatok; actor = plánovač",
  "import-banka": "Ručný import pohybov z banky. payment_id = „N pohybov“, new = pridané, duplicity, pravidlá",
  "fio-zostatok": "Zapísaný zostatok na účte Fio. payment_id = „suma Kč“, new = „k dátumu“",
  "uprava-banka": "Zmenená kategória bankových pohybov. payment_id = „N pohybov“ alebo fio:id, new = kategória, month = mesiac",
  "pohyb-poznamka": "Poznámka k bankovému pohybu. payment_id = fio:id, new = text",
  "banka-potvrdene": "Výdavky potvrdené v kontrole peňazí. payment_id = „N výdavkov“, new = „potvrdené X z Y“",
  "banka-potvrdenie-zrusene": "Zrušené potvrdenie výdavkov. payment_id = „N výdavkov“",
  "banka-potvrdenie-chyba": "Potvrdenie výdavkov zlyhalo. payment_id = „N výdavkov“, new = chyba",
  "banka-krok-spat": "Krok späť v potvrdzovaní výdavkov. payment_id = „N pohybov“, new = vrátené",
  "zosit-zdvojenie": "Zošit: rozhodnuté, či sú dva riadky ten istý pohyb. payment_id = kľúč otázky, new = „ista/dve: riadok ↔ riadok“",
  "import-faktura": "Import faktúry od dodávateľa (napr. Alza) po položkách. payment_id = „Dodávateľ · číslo“, new = položky a pravidlá",
  "faktura-kategoria": "Kategória položky faktúry od dodávateľa. payment_id = „číslo · položka“, old/new = kategória, month = mesiac",
  "faktura-potvrdena": "Faktúry od dodávateľa potvrdené. new = číslo alebo „N dokladov: …“, month = mesiac",
  "faktura-vratena": "Zrušené potvrdenie faktúr od dodávateľa. new = čísla dokladov, month = mesiac",
  "faktura-polozka-zmazana": "Zmazané položky faktúry od dodávateľa. old = položky, new = počet a suma, month = mesiac",
  "banka-kategoria": "Ručne zmenená kategória pohybu. old/new = kategória. (staré, už sa nezapisuje)",
  "kategoria": "Ručne zmenená kategória pohybu. payment_id = id pohybu, old/new = kategória. (staré, už sa nezapisuje)",
  "uprava-pravidla": "Ručne zmenené pravidlo kategórie pohybov. old/new = kategória. (staré, už sa nezapisuje)",
  "pravidlo-zmazane": "Zmazané pravidlo mena platiteľa. payment_id = vzor, old = „vzor → klient“. (staré, už sa nezapisuje)",
  "vyplata-hotovost": "Ručne zapísaná výplata v hotovosti. new = suma a kategória. (staré, už sa nezapisuje)",
  "zmazanie-duplicity": "Ručne zmazaný zdvojený bankový pohyb. old = JSON pohybu, reason = prečo. (staré, už sa nezapisuje)",
  "zosit-prijem": "Ručne zapísaný príjem zo zošita. new = „suma · dátum · kategória“. (staré, už sa nezapisuje)",
  "btc-parovanie-rucne": "Ručné spárovanie BTC nákupov s objednávkami. old/new = párovanie. (staré, už sa nezapisuje)",
  "faktury-zapis": "Ručne zapísané faktúry z Alzy. new = položky a suma. (staré, už sa nezapisuje)",
  "faktury-zmazane": "Ručne zmazané zápisy faktúr z Alzy. old = položky a suma. (staré, už sa nezapisuje)",

  // ── Uzávierka a obdobia ──
  "zamknutie-obdobia": "Mesiac uzamknutý (uzávierka). payment_id = month = RRRR-MM, old/new = otvorené/zamknuté, reason = poznámka",
  "odomknutie-obdobia": "Mesiac odomknutý. payment_id = month = RRRR-MM, old/new = zamknuté/otvorené, reason = poznámka",
  "report-plnenie": "Stav plnenia návrhu z mesačného reportu. payment_id = „mesiac · otázka“, month = mesiac, new = stav",
  "otazky-mesiaca": "Ručne doplnené odpovede na otázky mesiaca. month = mesiac, new = kľúče=hodnoty. (staré, už sa nezapisuje)",
  "peniaze-z-kokpitu": "Prepnutie peňazí z PTmindera na Kokpit. payment_id = mesiac. (staré, už sa nezapisuje)",
  "tyzden": "Zmenené týždenné poznámky/skóre. month = PONDELOK týždňa (RRRR-MM-DD, nie mesiac), old/new = JSON pred a po",

  // ── Moja dochádzka (súkromné aktivity trénera, payment_id = „Tréner · aktivita“) ──
  "dochadzka-aktivita": "Pridaná súkromná aktivita trénera (napr. Box). payment_id = „Tréner · aktivita“",
  "dochadzka-aktivita-zmazana": "Zmazaná súkromná aktivita. payment_id = „Tréner · aktivita“",
  "dochadzka-nakup": "Zapísaný nákup hodín aktivity. payment_id = „Tréner · aktivita“, new = JSON {datum, hodiny, suma}",
  "dochadzka-nakup-samo": "Nákup hodín aktivity zapísaný sám z platby. payment_id = „Tréner · aktivita“, new = JSON {datum, hodiny, suma, zdroj}",
  "dochadzka-nakup-zmazany": "Zmazaný nákup hodín aktivity. payment_id = „Tréner · dátum“, old = JSON nákupu",
  "dochadzka-trening": "Zapísaný súkromný tréning aktivity. payment_id = „Tréner · aktivita · začiatok“",
  "dochadzka-trening-zmazany": "Zmazaný súkromný tréning. payment_id = „Tréner · začiatok“",
  "dochadzka-cena": "Cena hodiny aktivity. payment_id = „Tréner · aktivita“, new = „suma CZK/EUR“",
  "dochadzka-serie": "K aktivite priradené série udalostí z kalendára. payment_id = „Tréner · aktivita“, new = id sérií",

  // ── Register a Jarvis ──
  "skrytie-signalu": "Signál v Registri odkliknutý/skrytý. payment_id = kľúč signálu „druh|…“ (napr. sms|dátum|Meno), reason = poznámka",
  "vratenie-signalu": "Skrytý signál v Registri vrátený späť. payment_id = kľúč signálu",
  "zapis-zaveru": "Jarvis/tréner zapísal záver do pamäte. payment_id = téma, new = text záveru",
  "vyhodnotenie-zaveru": "Vyhodnotený záver (zabralo/nezabralo). payment_id = id záveru, new = stav, reason = výsledok",
  "jarvis-rano-spomenul": "Ktoré položky registra padli v rannej správe Jarvisa (aby ich neopakoval). new = JSON {den, polozky:[{kluc, otlacok}]}",
  "jarvis-rano-spomenul-terezka": "To isté pre Terezkinu rannú správu (od 22. 12. 2026).",
  "jarvis-dnes-snimka": "Tréningy dnes a zajtra pri poslednej správe Jarvisa; s ňou sa cez deň porovnáva kalendár. new = JSON {den, treningy}",
  "jarvis-zmena-dna": "Jarvis sa sám ozval pri zmene dneška či zajtrajška v kalendári. old = model, new = JSON {den, zmena, spotreba}",
  "jarvis-spotreba": "Spotreba tokenov jednej otázky Jarvisa alebo rannej správy. old = model, new = JSON {kola, vstup, zapis, citanie, vystup, vyber}",

  // ── Marketing, reklamy, štatistiky ──
  "zapis": "Zápis marketingového plánu alebo nápadu. payment_id = „marketingový plán/nápad“, new = názov alebo text",
  "zmazanie": "Zmazaný marketingový nápad. payment_id = „marketingový nápad“, old = text",
  "reklama": "Operácia s Meta reklamou. payment_id = „kampan/nova/propagacia/stav/cielenie id“ alebo akcia, new = čo sa stalo",
  "metricool-stiahnute": "Stiahnuté čísla z Metricoolu. payment_id = mesiac, new = počty reels/príspevkov/stories/metrík",
  "metricool-api-zlyhalo": "Sťahovanie z Metricoolu zlyhalo. payment_id = mesiac, new = chyba",
  "metricool-pripojeny": "Metricool pripojený. payment_id = „Metricool“",
  "metricool-odpojeny": "Metricool odpojený. payment_id = „Metricool“",
  "metricool-api-kluc": "Prístupový kľúč k Metricoolu uložený/zmazaný (hodnota sa nezapisuje). new = „uložený“/„zmazaný“",
  "konkurenti-nacitani": "Načítané príspevky konkurentov z Metricoolu. new = účty, príspevky, dni",
  "import-zostava-pdf": "Import PDF zostavy štatistík. payment_id = súbor, new = metriky · kanály · mesiace",
  "generovanie": "Vygenerovaný obrázok do titulky. new = prompt. (staré, už sa nezapisuje)",

  // ── Importy a záloha ──
  "import": "Import dát. payment_id = súbor (PTminder CSV, štatistiky) alebo zdroj („google“, „google ads“, „text webu“, „rýchlosť stránok“), new = výsledok",
  "zaloha": "Stiahnutá záloha databázy. payment_id = súbor, new = tabuľky a riadky",
  "export-vsetko": "Export celej databázy pre AI. new = počet tabuliek",
  "skusobne-data": "Ručne založené skúšobné dáta. (staré, už sa nezapisuje)",
  "test-zmazany": "Ručne zmazané skúšobné dáta. (staré, už sa nezapisuje)",
  "kalendar-mapovanie-oprava": "Ručná oprava mapovania udalostí na klienta. old/new = mapovanie. (staré, už sa nezapisuje)",

  // ── Konta, nastavenia, appka ──
  "nastavenie": "Zmenené nastavenie. payment_id = kľúč, old/new = hodnota; pri heslách a kľúčoch je hodnota [skryté]",
  "nove-konto": "Konto používateľa založené alebo nové heslo (heslo sa nezapisuje). payment_id = login",
  "uprava-konta": "Upravené konto (aktívne, heslo). payment_id = login, new = čo sa zmenilo",
  "odhlasenie-vsade": "Konto odhlásené na všetkých zariadeniach. payment_id = login",
  "dotaznik-uzavrety": "Uzavreté kolo anonymného dotazníka. payment_id = id kola, new = názov",
  "chyba-prehliadaca": "Chyba appky v prehliadači. payment_id = adresa, new = JSON {sprava, stack, sirka, ua}",
  "strizna-nahrava": "Video z mobilu sa začalo nahrávať do Strižne. payment_id = súbor, new = JSON {id, velkost}",
  "strizna-nahrate": "Video do Strižne nahraté. payment_id = súbor, new = JSON {id, velkost}",
  "strizna-stiahnute": "Strižňa si nahraté video stiahla. payment_id = súbor",
  "strizna-zrusene": "Nahrávanie do Strižne zrušené. payment_id = súbor",

  // ── Wishlist ──
  "wishlist-pridanie": "Položka pridaná do wishlistu. payment_id = názov, new = cena",
  "wishlist-nakup": "Položka wishlistu kúpená/vrátená. payment_id = názov, old/new = „chce sa“/„kúpené“",
  "wishlist-zmazanie": "Položka wishlistu zmazaná. payment_id = názov",
};

/** Dynamicky skladané akcie a záchrana pre neznáme — kľúč je predpona. */
export const AUDIT_PREDPONY: Record<string, string> = {
  "sms-": "SMS klientovi z Kokpitu (druh je za pomlčkou). payment_id = „Meno · číslo“, new = počet správ · id brány",
  "faktura-": "Vydaná faktúra klientovi alebo faktúra od dodávateľa. payment_id = číslo alebo id faktúry",
  "balicek-": "Zmena balíčka/členstva klienta. payment_id = „Klient — názov“, klient alebo id balíčka",
  "platba-": "Platba klienta. payment_id = klient alebo id platby",
  "platby-": "Hromadná práca s platbami klientov",
  "trening-": "Tréning v kalendári. payment_id = meno, začiatok alebo uid udalosti",
  "kalendar-": "Kalendár a priradenie udalostí ku klientom",
  "dochadzka-": "Moja dochádzka (súkromné aktivity trénera). payment_id = „Tréner · aktivita“",
  "mail-": "Newsletter (Mailer cez Resend)",
  "email-": "Schránka info@ (karta Email)",
  "fotk": "Fotky klienta v kartotéke alebo odkaz /f/. payment_id = klient",
  "zmluva-": "Zmluva 6M. payment_id = klient",
  "poukaz-": "Darčekový poukaz. payment_id = číslo P-…",
  "ponuka-": "Ponuka termínov /t/",
  "dopyt-": "Dopyt (lead). payment_id = id dopytu",
  "banka-": "Bankové pohyby a ich potvrdzovanie",
  "metricool-": "Metricool (štatistiky sietí)",
  "strizna-": "Nahrávanie videa do Strižne. payment_id = súbor",
  "wishlist-": "Wishlist. payment_id = názov položky",
};

/** Popis akcie: najprv presná zhoda, potom najdlhšia predpona. */
export function popisAkcie(action: string): string | null {
  if (Object.hasOwn(AUDIT_SLOVNIK, action)) return AUDIT_SLOVNIK[action];
  let najlepsia: string | null = null;
  for (const p of Object.keys(AUDIT_PREDPONY)) {
    if (action.startsWith(p) && (!najlepsia || p.length > najlepsia.length)) najlepsia = p;
  }
  return najlepsia ? AUDIT_PREDPONY[najlepsia] : null;
}

/** Blok do promptu Jarvisa. */
export function textAuditSlovnika(): string {
  const riadky = [
    "<audit_slovnik>",
    "vzas_audit(at, actor, action, payment_id, month, old_value, new_value, reason): payment_id je všeobecný stĺpec „predmet“ (meno klienta, „Meno · číslo“, číslo faktúry, súbor…), NIE platba. at je UTC ISO, na pražský čas pripočítaj 1 h (v lete 2 h).",
    "Riadok = action: význam; old/new = old_value/new_value. Akcia, ktorá tu nie je, sa riadi predponou (zoznam na konci).",
    ...Object.entries(AUDIT_SLOVNIK).map(([k, v]) => `${k}: ${v}`),
    "Predpony: " + Object.entries(AUDIT_PREDPONY).map(([k, v]) => `${k}* = ${v}`).join(" | "),
    "</audit_slovnik>",
  ];
  return riadky.join("\n");
}
