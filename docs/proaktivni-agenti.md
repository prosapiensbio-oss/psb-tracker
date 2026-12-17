# Proaktívni agenti: čo robia, ako, a čo z toho patrí Jarvisovi

Research 17. 12. 2026 (web, overené čítaním stránok; čo je len z úryvku vyhľadávania, je označené **neoverené**). Zadanie Jerryho: „chcem aby si spravil research proaktívnych agentov, zistil čo robia, ako robia, ako fungujú, a to nasadiť na Jarvisa.“

## 1. Čo robia dnešní proaktívni asistenti

### Meta Muse (od 8. 9. 2026, USA)
- Pracuje aj po zatvorení appky. Ozve sa, keď sa „niečo zmení“ alebo keď potrebuje schválenie. Navrhuje aj sám z toho, čo si pamätá.
- Mail a nákup len po schválení. Prístup k mailu si človek zvolí: len čítať, alebo čítať aj posielať. Každý krok má záznam (audit trail).
- Pamäť: pamätá si aj vec spomenutú raz; dá sa mu povedať „zabudni“.
- Ako vyberá, čo stojí za vyrušenie, Meta nezverejnila.
- Zdroj: https://about.fb.com/news/2026/09/introducing-muse-personal-ai-agent/
- Staršie testy Mety (AI Studio, 7/2025): bot napíše prvý len po rozhovore a len raz. Keď človek neodpovie, už nepíše. Zdroj: https://techcrunch.com/2025/07/03/meta-has-found-another-way-to-keep-you-engaged-chatbots-that-message-you-first/

### ChatGPT Pulse (OpenAI, 9/2025)
- V noci si urobí prieskum a ráno doručí 5–10 kariet. Feed končí vetou „to je na dnes všetko“, zámerne nie nekonečný.
- Karta platí len v ten deň. Ostane, keď si ju človek uloží alebo sa k nej spýta.
- Učí sa z palca hore/dole na karte a z „Curate“ (človek povie, čo chce zajtra). Históriu spätnej väzby si človek vidí a vie ju zmazať.
- Nič nevykoná, len pripraví (napr. návrh programu stretnutia).
- Zdroj: https://openai.com/index/introducing-chatgpt-pulse/

### ChatGPT Tasks
- Spúšťač podľa času (platené plány až každú hodinu) alebo udalosti (Gmail, Slack, GitHub): **spúšťač → podmienka → zadanie**.
- „Sledovacia“ úloha sa ozve len pri relevantnej zmene, pamätá si predošlé behy a skončí, keď nastane koncová podmienka.
- Strop aktívnych úloh: 3 až 15 podľa plánu. Úloha sa sama pozastaví, keď je nepoužívaná. Čo posiela správy alebo mení dáta, čaká na schválenie.
- Zdroj: https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt

### Google Gemini: Daily Brief, Spark, Scheduled Actions
- **Daily Brief** (z pokusu CC, v Gemini od 5/2026) má dve časti: „Top of mind“ (čo sa dá urobiť dnes) a „Looking ahead“ (ďalšie kroky k dlhším cieľom).
  - Pri každej položke: Hotovo (s krokom späť), Zahodiť, Pomohlo / Nepomohlo, Zdroj a „opýtaj sa na to“. Tieto signály menia ďalšie briefy.
  - Zdroj: https://support.google.com/gemini/answer/17077455
- **Spark** (od 5/2026) beží nepretržite. Spúšťače si píše človek: „vždy keď príde potvrdenie rezervácie…“, „každý piatok o 8…“.
  - Pred peniazmi a mailami sa pýta. Koncepty ukladá na kontrolu.
  - Zdroj: https://www.androidauthority.com/google-gemini-spark-3668600/
- **Scheduled Actions**: čas alebo udalosť, najviac 10 aktívnych. Zdroj: https://blog.google/products/gemini/scheduled-actions-gemini-app/

### Google Labs CC (12/2025, rodinná verzia 9/2026)
- Každé ráno mail „Your Day Ahead“: program, úlohy, novinky z Gmailu, Kalendára a Drive.
- Pripraví koncepty mailov a udalostí; mail pošle len samotnému používateľovi.
- Učí sa z odpovede na ten mail. Rodinná verzia drží spoločnú pamäť oddelene od osobnej a pri cudzích ľuďoch sa pýta.
- Zdroje: https://blog.google/technology/google-labs/cc-ai-agent/, https://blog.google/innovation-and-ai/models-and-research/google-labs/cc-expanding-to-groups/

### Lindy
- Podmienené sledovanie: „povedz mi, keď Sarah odpíše“, „ozvi sa Acme, keď týždeň mlčia“.
- Ranný aj večerný súhrn v čase, ktorý si človek vyberie.
- Učí sa z vety: „faktúry mi už nehlás“ a prestane. Nastavenia sa menia rozhovorom.
- Pri akcii navonok má prepínač „pýtať sa na potvrdenie“ (**neoverené**, len z úryvku dokumentácie).
- Zdroj: https://docs.lindy.ai

### Motion a Reclaim (kalendár)
- Pri novej schôdzke, kolízii alebo ohrozenom termíne sami preplánujú drobné veci bez pýtania.
- Človeka vyrušia len vtedy, keď sa to nedá vyriešiť („nezmestí sa“). Dôležitú vec si človek vie zamknúť, aby sa nehýbala.
- Zdroje: https://www.usemotion.com/help/time-management/auto-scheduling/reference-auto-scheduling/how-auto-scheduling-works-behind-the-scenes, https://help.reclaim.ai/en/articles/6207587

### Ďalší
- **Superhuman** vráti mail bez odpovede aj s hotovým konceptom. Koncept nikdy neodíde sám.
- **Apple** má prioritné notifikácie: najdôležitejšie hore, vypínateľné po appkách. Po falošných súhrnoch správ (1/2025) označuje AI text kurzívou a upozornením.
- **Notion Custom Agents**: plán alebo udalosť (databáza, Slack, kalendár). Každý beh má záznam, čo ho spustil a prečo konal.
- **Copilot Autopilot** (9/2026) zatiaľ len v súkromnom náhľade.

## 2. Vzory, ktoré sa dajú preniesť

| # | Vzor | Kto ho má | Jarvis dnes |
|---|---|---|---|
| 1 | Jedna ranná dávka namiesto pípania cez deň | Pulse, Daily Brief, CC, Lindy | **má** (6:30, push-rano) |
| 2 | Konečný zoznam s koncom („nič ďalšie nehorí“) | Pulse | **má** (najviac 3 veci) |
| 3 | Udalosť → podmienka → správa, len pri zmene | ChatGPT Tasks, Spark, Notion, Lindy | **nemá**: kalendár sa mení skoro denne, Jarvis o tom nevie, kým sa ho Jerry nespýta |
| 4 | Vec, na ktorú sa už reagovalo alebo ktorá sa nezmenila, sa nevracia | Pulse (karta len na deň), Daily Brief (Hotovo / Zahodiť) | **slabé**: Jan Kral rozpísaný 5× za 6 dní, reklama odložená „po novom roku“ sa 17. 12. vrátila |
| 5 | Riadenie vetou („toto mi nehlás“) | Lindy, CC, Pulse Curate | **čiastočne**: zápis o klientovi áno, o druhu vecí nie |
| 6 | Sledovanie s koncom („ozvi sa, keď…“, „ako to dopadlo“) | Lindy, Tasks | **nemá**: rady „dohodni to na hodine“ sa nikde neuzavrú |
| 7 | Koncept zadarmo, odoslanie len po kliku | Muse, Spark, Superhuman, CC | **má** pri mailoch, **nemá** pri ponuke termínu |
| 8 | Stropy proaktivity: počet správ, jedna nevybavená, potom ticho | Tasks, Meta AI Studio | **má** tiché hodiny, strop cez deň chýba (cez deň Jarvis nepíše) |
| 9 | Drobnosti vyrieši sám, vyruší len pri tom, čo nevie | Motion, Reclaim | **má** zápis bez kliku |
| 10 | Stopa, prečo sa ozval | Gemini (Zdroj), Muse, Notion | **má** cez «meno» a odkaz na register |
| 11 | Pamäť, ktorú sa dá opraviť („zabudni“) | Muse, Lindy, CC | **má** cez denník a pauzy |

## 3. Čo ukázali Jerryho ranné rozhovory (12.–17. 12. 2026)

- **Opakovanie:** Jana Krala Jarvis rozpisoval 12., 13., 14., 16. a 17. 12. Martinka 13., 14. a 17. 12. Kláru Malíčkovú 17. 12. trikrát za deň.
- **Zabudnutá odpoveď:** 15. 12. „reklamu zapneme až po novom roku“, Jarvis odpísal „nechám ju vypnutú“. 17. 12. ju veľký chat spomenul znova.
- **Kalendár cez deň:** 17. 12. Jerry trikrát písal „aktualizuj to / ranný súhrn / kalendár sa zmenil“. Od 1. 12. sa dnešok alebo zajtrajšok menil skoro každý deň (1 až 4 zmeny, zdroj `kal_zmeny`).
- **Neuzavreté rady:** „nový balíček by som s ním dohodol rovno dnes pri tréningu“ (Gažo 14. 12., Široký 17. 12.). Či sa to stalo, appka nevie, a o deň príde tá istá rada.
- **Čo funguje:** jedna dlhá veta o štyroch klientoch (15. 12.) sa zapísala celá bez kliku. Odpoveď na Gmail tiež funguje.

## 4. Návrh pre Jarvisa

Návrhy sú v `navrhy-kokpitu/jarvis-proaktivny.html` (A–D).
- **A** Ozve sa sám pri zmene dneška alebo zajtrajška (vzor 3 + 8).
- **B** Neopakuje to isté a pamätá si „až po…“ (vzor 4 + 5).
- **C** Večer sa spýta, ako dopadlo to, čo ráno radil (vzor 6).
- **D** Hotová ponuka termínu, odíde až klikom (vzor 7).

Čo sme zámerne nebrali:
- Palce hore/dole pri každej vete: Jerry odpovedá vetou a zápis z nej je silnejší signál než palec.
- Nočný „research“ z webu (Pulse): Jarvis má knižnicu aj Kokpit a Jerryho meradlo je ušetrená práca, nie nové čítanie.
- Samostatné nakupovanie a posielanie bez kliku (Muse, Alexa Auto-Buy): pri klientoch a peniazoch platí, že von nič neodíde samo.
