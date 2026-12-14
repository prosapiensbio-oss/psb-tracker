/**
 * PENIAZE Z BANKY A FAKTÚR — výpočet, ktorý do 14. 12. 2026 žil len v App.tsx.
 *
 * Z výpisu Fio, faktúr, rozdelení pohybov a bitcoinovej knihy skladá náklady,
 * výplaty, rozpis buniek P&L, príjmy a fronty na potvrdenie. Prehliadač ho
 * volá v App a výsledok kladie do stavu a do skladov vo vzas.ts; server ho
 * volá pri skladaní Jarvisovho kontextu (jarvisKontext.server.ts). Jedna
 * definícia — inak by Jarvis a obrazovka mali dva rôzne zisky.
 *
 * Kód je presunutý doslova; zmenilo sa len to, že namiesto `setX(...)` sa
 * plní `out`. Žiadna logika sa tu nemení.
 */
import { jeNehmotny } from "./fakturaRiadky";
import { PRESUN, REZERVA_FIRMY } from "./fio";
import { PRIJEM, platnySplit, rozdelPohyb, type PohybSplits } from "./pohybSplit";
import { pridajDoRozpisu, type PohybZaBunku } from "./rozpis";
import { jeVratenieVydavku, prijemDoPnl } from "./kategoriePrijmov";
import { PRVY_MESIAC_Z_FIO } from "./vzas";
import { dokladyPreBtcPlatbu, platiebPodlaDni } from "./btcSparovanie";
import { cakaNaPotvrdenie, patriDoFiltra } from "./filtrePohybov";
import { fmtDMY } from "./format";
import { nesediSPravidlom, type NesediSPravidlom, type Pohyb, type PravidloNaKontrolu } from "./kontrolaNakladov";
import type { BtcNakup } from "./client";

export type FaPol = { faktura: string; dodavatel: string; datum: string; cena: number; kategoria: string; nazov?: string; potvrdene?: string | null };
export type FioOdpoved = { pohyby?: { datum: string; suma: number; kategoria: string; protistrana?: string; poznamka?: string; typ?: string; kluc?: string; potvrdene?: boolean; vlozene?: string }[]; pravidla?: PravidloNaKontrolu[] };

/** Meno dodávateľa/protistrany na porovnanie: malé písmená, bez diakritiky,
 *  nepísmenové znaky na medzery. Slúži párovaniu bankového pohybu s faktúrou —
 *  dodávateľ faktúry sa musí nájsť v protistrane pohybu (viď kandidatiB). */
export const normDodavatel = (s?: string) =>
  (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Ktoré faktúry dokopy tvoria jednu platbu.
 *
 * Jeden nákup sa často rozpadne na viac dokladov — Alza rozdelí objednávku
 * podľa skladov a z 2 588 Kč zaplatených naraz sú tri faktúry (2 202 + 175 +
 * 199). Párovanie jedna platba = jedna faktúra ich nikdy nenájde a náklad
 * zostane mimo výkazu.
 *
 * Hľadá sa najmenšia skupina, ktorá sa do tolerancie trafí. Prehľadáva sa
 * úplne, ale len medzi dokladmi v okne ±7 dní a najviac po štvoriciach —
 * väčšia objednávka sa rozpadne zriedka a kombinácií by inak boli tisíce.
 */
export function skupinaFaktur(
  kandidati: { cislo: string; celkom: number; datum: string; dodavatel: string }[],
  ciel: number,
  tolerancia: number,
): string[] | null {
  // Skupina smie vzniknúť LEN z jednej objednávky: rovnaký dodávateľ, rovnaký
  // deň. To je totiž jediné, čo rozdelená objednávka naozaj znamená — Alza
  // rozseká jeden nákup podľa skladov, nie naprieč týždňami a obchodmi.
  //
  // Bez tohto pravidla vznikajú náhodné súčty. Bankový pohyb 759 Kč z 27. 7.
  // si takto vzal faktúry 399 Kč z 1. 8. a 359 Kč z 21. 7. — dokopy 758 Kč,
  // do koruny presne, a pritom spolu nemajú nič. Tá 399 patrila platbe
  // bitcoinom a tá zostala bez dokladu. Pri dvoch stovkách pohybov a hŕstke
  // faktúr je taká zhoda skôr pravidlom než výnimkou.
  const jednaObjednavka = (c: typeof kandidati) =>
    c.length < 2 || c.every((x) => x.datum === c[0].datum && x.dodavatel === c[0].dodavatel);
  // Rozhoduje ODCHÝLKA, až potom počet faktúr.
  //
  // Prvá verzia uprednostňovala menšiu skupinu a mýlila sa: platba 2 588 Kč
  // z 25. 7. si vybrala dvojicu 359 + 2 202 (odchýlka 27) namiesto správnej
  // trojice 2 202 + 175 + 199 (odchýlka 12), lebo dvojica je „menšia".
  // Tá 359 pritom patrila k inej platbe, ktorá potom zostala nespárovaná.
  // Suma je tvrdý údaj, počet dokladov je len tvar objednávky.
  let najlepsia: { cisla: string[]; odchylka: number } | null = null;
  const zvaz = (polozky: typeof kandidati, sucet: number) => {
    const odchylka = Math.abs(sucet - ciel);
    if (odchylka > tolerancia) return;
    if (!jednaObjednavka(polozky)) return;
    const cisla = polozky.map((x) => x.cislo);
    if (!najlepsia || odchylka < najlepsia.odchylka - 0.005 || (Math.abs(odchylka - najlepsia.odchylka) <= 0.005 && cisla.length < najlepsia.cisla.length)) {
      najlepsia = { cisla, odchylka };
    }
  };
  const n = Math.min(kandidati.length, 12);
  const K = kandidati;
  for (let i = 0; i < n; i++) {
    zvaz([K[i]], K[i].celkom);
    for (let j = i + 1; j < n; j++) {
      zvaz([K[i], K[j]], K[i].celkom + K[j].celkom);
      for (let k = j + 1; k < n; k++) {
        zvaz([K[i], K[j], K[k]], K[i].celkom + K[j].celkom + K[k].celkom);
        for (let l = k + 1; l < n; l++) {
          zvaz([K[i], K[j], K[k], K[l]], K[i].celkom + K[j].celkom + K[k].celkom + K[l].celkom);
        }
      }
    }
  }
  return najlepsia ? (najlepsia as { cisla: string[] }).cisla : null;
}

export type PeniazeZFio = {
  fakturyNezaradene: Record<string, number>;
  fakturyMesiaca: Record<string, number>;
  fakturyNepotvrdene: Record<string, number>;
  btcBezDokladu: BtcNakup[];
  btcSparovane: BtcNakup[];
  volneFaktury: { cislo: string; datum: string; celkom: number; dodavatel: string; obsadena?: boolean }[];
  rozpis: Record<string, PohybZaBunku[]>;
  hotovostMesiace: Set<string>;
  hotovostPosledny: Record<string, string>;
  sumy: Record<string, Record<string, number>>;
  naPotvrdenie: Record<string, number>;
  naPotvrdenieKto: Record<string, string[]>;
  fakturyKPohybom: Record<string, { cisla: string[]; poloziek: number }>;
  pohybyPodla: Record<string, Record<string, Pohyb[]>>;
  pravidloNesedi: NesediSPravidlom[];
  prijmyBanka: Record<string, number>;
  vyplaty: Record<string, { jerry: number; terezka: number }>;
  rucnePrijmy: Record<string, number>;
};

export function spocitajPeniazeZFio(
  j: FioOdpoved,
  fa: FaPol[],
  v: { pohybSplits: PohybSplits; btcParovanie: Record<string, string[]>; btcNakupy: Record<string, BtcNakup[]>; peniazeOd: string },
): PeniazeZFio {
  const { pohybSplits, btcParovanie, btcNakupy, peniazeOd } = v;
  const out = {} as PeniazeZFio;

  const doklady = new Map<string, { datum: string; celkom: number; polozky: FaPol[] }>();
  {
    const nez: Record<string, number> = {};
    const poMesiacoch: Record<string, Set<string>> = {};
    const caka: Record<string, Set<string>> = {};
    for (const p of fa) {
      const m = String(p.datum).slice(0, 7);
      // Doprava a zľavy („Nehmotný produkt …") sa v kroku Alza zbalia
      // a kategóriu nikdy nedostanú — keby sa počítali, číslo by sa
      // nikdy nedostalo na nulu a krok uzávierky by sa nedal zavrieť.
      // Vybavený doklad sa nepočíta vôbec — je uzavretý.
      if (!p.kategoria && !jeNehmotny(p.nazov || "") && !p.potvrdene) nez[m] = (nez[m] || 0) + 1;
      (poMesiacoch[m] ||= new Set()).add(p.faktura);
      if (!p.potvrdene) (caka[m] ||= new Set()).add(p.faktura);
    }
    out.fakturyNezaradene = nez;
    out.fakturyMesiaca = (Object.fromEntries(Object.entries(poMesiacoch).map(([m, v]) => [m, v.size])));
    out.fakturyNepotvrdene = (Object.fromEntries(Object.entries(caka).map(([m, v]) => [m, v.size])));
  }
  for (const p of fa) {
    const e = doklady.get(p.faktura) || { datum: p.datum, celkom: 0, polozky: [] as FaPol[] };
    e.celkom += p.cena;
    e.polozky.push(p);
    doklady.set(p.faktura, e);
  }
  // Položka bez kategórie dedí prevažujúcu kategóriu svojho dokladu.
  //
  // Alza píše zľavy a dopravu ako samostatné riadky („Sleva 15 % k
  // položce…", −104,85 Kč) a tie pri kategorizácii ľahko zostanú prázdne.
  // Zahodiť ich znamená zapísať tovar za cenu PRED zľavou: augustové
  // faktúry tak boli v P&L o 145 Kč drahšie, než koľko z peňaženky
  // naozaj odišlo. Zľava patrí k tovaru, ktorý zlacnela — teda do jeho
  // kategórie. Doklad, ktorý nemá kategorizované vôbec nič, sa nemení:
  // tam nie je od čoho dediť a mlčať je čestnejšie než hádať.
  for (const d of doklady.values()) {
    const vahy: Record<string, number> = {};
    for (const p of d.polozky) if (p.kategoria && p.kategoria !== "mimo") vahy[p.kategoria] = (vahy[p.kategoria] || 0) + Math.abs(p.cena);
    const hlavna = Object.entries(vahy).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!hlavna) continue;
    for (const p of d.polozky) if (!p.kategoria) p.kategoria = hlavna;
  }
  const pouzite = new Set<string>();
  const fakturyKPohybom: Record<string, { cisla: string[]; poloziek: number }> = {};

  /**
   * Jedna položka faktúry → správna kopa.
   *
   * Revízia našla, že položky s kategóriou `vyplaty.*` sa vo VŠETKÝCH
   * troch párovacích slučkách ticho zahadzovali — neboli náklad, neboli
   * výplata, neboli nič. Terezkina kozmetika na júlových faktúrach
   * (1 242,27 Kč) tak zmizla z výkazu úplne: zisk bol o toľko vyšší
   * a jej vybraté o toľko nižšie. Nákup osobnej veci na firemnú kartu
   * je pritom výplata v naturáliách a patrí do „poslané".
   */
  const zapocitajPolozku = (mk: string, pol: FaPol, popis: string, doklad: string) => {
    if (!pol.kategoria || pol.kategoria === "mimo" || pol.kategoria === PRESUN || pol.kategoria === REZERVA_FIRMY) return;
    if (pol.kategoria.startsWith("vyplaty")) {
      const v = (vyplaty[mk] ||= { jerry: 0, terezka: 0 });
      if (pol.kategoria === "vyplaty.jerry") v.jerry += pol.cena;
      else if (pol.kategoria === "vyplaty.terezka") v.terezka += pol.cena;
      else { v.jerry += pol.cena / 2; v.terezka += pol.cena / 2; }
      return;
    }
    (sumy[mk] ||= {});
    sumy[mk][pol.kategoria] = (sumy[mk][pol.kategoria] || 0) + pol.cena;
    pridajDoRozpisu(rozpis, mk, pol.kategoria, { datum: String(pol.datum).slice(0, 10), popis, suma: pol.cena, zdroj: "faktura", doklad });
  };

  const sumy: Record<string, Record<string, number>> = {};
  // Súčty nestačia na kontrolu dvojitého zápisu — tá potrebuje vedieť,
  // koľko pohybov za tým číslom stojí a odkiaľ prišli.
  const pohybyPodla: Record<string, Record<string, Pohyb[]>> = {};
  const vyplaty: Record<string, { jerry: number; terezka: number }> = {};
  // Rozpis sa plní pri tom istom prechode ako súčty — inak by sa to, čo
  // tabuľka ukáže po rozkliknutí, mohlo rozísť s číslom nad ním.
  const rozpis: Record<string, PohybZaBunku[]> = {};
  const prijmyBanka: Record<string, number> = {};
  // Ručný príjem (úvodný v hotovosti) — plní ho split s cieľom `prijem`.
  const rucnePrijmy: Record<string, number> = {};
  // Zaradí JEDNU časť pohybu (rozdeleného alebo priradeného) na jej cieľ.
  // `ciastka` je so znamienkom: záporná = výdavok, kladná = príjem/vrátenie.
  // Vďaka tomu vrátenie (kladná časť na nákladový cieľ) ten náklad odčíta.
  const zaradCiast = (mk: string, ciel: string, ciastka: number, meta: { datum: string; popis: string }) => {
    if (!ciel || ciel === "mimo" || ciel === PRESUN || ciel === REZERVA_FIRMY) return;  // osobné mimo P&L a presuny medzi vlastnými peniazmi
    if (ciel.startsWith(PRIJEM)) {
      // Od mesiaca, keď sú peniaze z Kokpitu (`data.peniazeOd`), je
      // úvodný v hotovosti PLATBA klienta vo vlastnej evidencii — ako
      // ručný príjem by sa v P&L započítal druhýkrát.
      if (!(peniazeOd && mk >= peniazeOd)) rucnePrijmy[mk] = (rucnePrijmy[mk] || 0) + ciastka;
      return;
    }
    if (ciel.startsWith("vyplaty")) {
      const v = (vyplaty[mk] ||= { jerry: 0, terezka: 0 });
      const suma = -ciastka;                              // výdavok → +, vrátenie → −
      if (ciel === "vyplaty.jerry") v.jerry += suma;
      else if (ciel === "vyplaty.terezka") v.terezka += suma;
      else { v.jerry += suma / 2; v.terezka += suma / 2; }
      return;
    }
    (sumy[mk] ||= {});
    sumy[mk][ciel] = (sumy[mk][ciel] || 0) + -ciastka;    // výdavok → +náklad, vrátenie → −náklad
    pridajDoRozpisu(rozpis, mk, ciel, { datum: meta.datum, popis: meta.popis, suma: -ciastka, zdroj: "banka" });
  };
  for (const p of j.pohyby || []) {
    // Rozdelený/priradený pohyb má prednosť pred bežným zaradením:
    // split telefónu (50/50), ručný príjem, vrátenie od Alzy. Je to
    // VÝSLOVNÝ opt-in podľa dedup_key, takže sa netýka pohybov, ktorých
    // sa Jerry nedotkol — automatická kategória na kladnom riadku P&L
    // ticho nemení.
    const split = p.kluc ? pohybSplits[p.kluc] : undefined;
    if (platnySplit(split)) {
      const mk = String(p.datum).slice(0, 7);
      // Príchodzí pohyb (vrátenie) aj tak patrí do kontrolného súčtu.
      if (p.suma > 0) prijmyBanka[mk] = (prijmyBanka[mk] || 0) + p.suma;
      const popis = [p.protistrana, p.poznamka].filter(Boolean).join(" · ") || (p.suma > 0 ? "vrátenie / príjem" : "bankový pohyb");
      for (const c of rozdelPohyb(p.suma, split)) zaradCiast(mk, c.ciel, c.ciastka, { datum: String(p.datum).slice(0, 10), popis });
      continue;
    }
    // Príchodzie pohyby sa do nákladov nerátajú, ale sčítať ich treba —
    // sú jediné nezávislé svedectvo o tom, čo naozaj prišlo, a jediný
    // spôsob, ako skontrolovať PTminder.
    // Príchodzí pohyb s kategóriou výdavku je VRÁTENIE toho výdavku
    // („Chata vratenie" +11 000 ako vyplaty.jerry, 20. 10. 2026) —
    // ide ďalej ako výdavok so záporným znamienkom, aby ho znížil.
    const vratenie = p.suma > 0 && jeVratenieVydavku(p.kategoria, String(p.datum).slice(0, 7));
    if (p.suma > 0) {
      // VŠETKY príchodzie pohyby, bez ohľadu na kategóriu.
      //
      // Pôvodne som vynechával kôš „mimo" v domnienke, že sa tým dá
      // kontrola umlčať. To bolo naopak: pri VÝDAVKU znamená „mimo"
      // súkromný nákup, ktorý do P&L nepatrí, ale pri PRÍJME znamená
      // „toto je duplicita PTmindera, nerátaj to druhýkrát ako tržbu".
      // Peniaze na účet aj tak prišli. Keď Jerry tých 31 júlových
      // platieb zaradil, kontrola prestala vidieť banku úplne a ohlásila
      // dieru 181 962 Kč, ktorá neexistuje.
      const mkP = String(p.datum).slice(0, 7);
      prijmyBanka[mkP] = (prijmyBanka[mkP] || 0) + p.suma;
      // Predaj produktu / iný príjem (nie platba klienta) → Iné príjmy,
      // ale až od mesiaca tržieb z Kokpitu; predtým je v PTminderi.
      if (prijemDoPnl(p.kategoria, mkP, peniazeOd)) rucnePrijmy[mkP] = (rucnePrijmy[mkP] || 0) + p.suma;
      if (!vratenie) continue;
    }
    if (!vratenie && (p.suma >= 0 || !p.kategoria || p.kategoria === "mimo" || p.kategoria === PRESUN || p.kategoria === REZERVA_FIRMY)) continue;
    const mk = String(p.datum).slice(0, 7);
    if (p.kategoria.startsWith("vyplaty")) {
      const v = (vyplaty[mk] ||= { jerry: 0, terezka: 0 });
      // Výplata bez určenia a spoločná sa delí na polovicu — inak by celá
      // pristála jednému a dlh druhého by sa rozišiel s realitou.
      if (p.kategoria === "vyplaty.jerry") v.jerry += -p.suma;
      else if (p.kategoria === "vyplaty.terezka") v.terezka += -p.suma;
      else { v.jerry += -p.suma / 2; v.terezka += -p.suma / 2; }
      continue;
    }
    // Sedí tento pohyb na niektorý doklad? Suma do koruny, dátum do
    // siedmich dní — karta sa zúčtuje o pár dní neskôr než nákup.
    //
    // Aj tu môže jedna platba pokrývať VIAC faktúr: Alza rozdelí
    // objednávku podľa skladov a z jedného stiahnutia z karty sú tri
    // doklady. Tolerancia zostáva korunová — skupina, ktorá dá presne
    // zaplatenú sumu, je takmer isto tá správna.
    //
    // ALE dodávateľ MUSÍ sedieť s protistranou pohybu. Suma do koruny sama
    // nestačí: 8. 9. 2026 sa PTminder (−2 266,37 Kč, 2. 8.) spároval s Alza
    // faktúrou 4027438058 (2 266 Kč, 1. 8.), lebo sedeli na korunu a dátum.
    // Výsledok: PTminder zmizol z `fixne.apps.ptminder` (falošná anomália
    // „nedorazil") a jeho náklad sa zaúčtoval pod Alza položky. Párovanie
    // je nástroj na rozbitie ALZA platby na položky — patrí len k platbe
    // tomu istému dodávateľovi. „Alza" v protistrane áno, „PTMINDER" nie.
    const protiN = normDodavatel(p.protistrana);
    const dodavatelSedi = (dod: string) =>
      normDodavatel(dod).split(" ").filter((t) => t.length >= 4).some((t) => protiN.includes(t));
    let rozpisany = false;
    const kandidatiB = [...doklady.entries()]
      .filter(([c, d]) => !pouzite.has(c)
        && Math.abs(Date.parse(p.datum) - Date.parse(d.datum)) / 86400000 <= 7
        && dodavatelSedi(d.polozky[0]?.dodavatel || ""))
      .map(([c, d]) => ({ cislo: c, celkom: d.celkom, datum: d.datum, dodavatel: d.polozky[0]?.dodavatel || "" }));
    // Vrátenie sa s faktúrou nepáruje — doklad patrí k pôvodnému výdavku.
    const skupinaB = vratenie ? null : skupinaFaktur(kandidatiB, -p.suma, 1);
    for (const cislo of skupinaB || []) {
      const d = doklady.get(cislo);
      if (!d) continue;
      pouzite.add(cislo);
      for (const pol of d.polozky) zapocitajPolozku(mk, pol, `${pol.dodavatel ? `${pol.dodavatel} — ` : ""}${pol.nazov || "položka faktúry"}`, cislo);
      rozpisany = true;
      if (p.kluc) {
        const z = (fakturyKPohybom[p.kluc] ||= { cisla: [], poloziek: 0 });
        z.cisla.push(cislo);
        z.poloziek += d.polozky.length;
      }
    }
    if (rozpisany) continue;
    (sumy[mk] ||= {});
    sumy[mk][p.kategoria] = (sumy[mk][p.kategoria] || 0) + -p.suma;
    pridajDoRozpisu(rozpis, mk, p.kategoria, {
      datum: String(p.datum).slice(0, 10),
      // Protistrana je meno, poznámka je text platby — spolu dávajú riadok,
      // v ktorom sa Jerry vie orientovať bez otvárania banky.
      popis: [p.protistrana, p.poznamka].filter(Boolean).join(" · ") || "bankový pohyb",
      suma: -p.suma, zdroj: "banka",
    });
    // Aj jednotlivé pohyby, nielen súčet — kontrola dvojitého zápisu
    // potrebuje vedieť, koľko ich za tým číslom stojí a odkiaľ prišli.
    ((pohybyPodla[mk] ||= {})[p.kategoria] ||= []).push({
      datum: String(p.datum).slice(0, 10),
      suma: -p.suma,
      hotovost: p.typ === "hotovosť",
      popis: [p.protistrana, p.poznamka].filter(Boolean).join(" · ") || "",
    });
  }
  // ── Faktúry zaplatené bitcoinom ──────────────────────────────────
  //
  // Až doteraz sa náklad z faktúry dostal do P&L jedine tak, že sa
  // faktúra spárovala s BANKOVÝM pohybom. Faktúra zaplatená z peňaženky
  // žiadny bankový pohyb nemá — takže sa nikdy nenavštívila a jej náklad
  // do výkazu nedorazil. Doklad v appke bol, číslo v P&L nie.
  //
  // Zdrojom pravdy zostáva FAKTÚRA (má položky aj kategórie); výber
  // z peňaženky je len dôkaz, že sa zaplatilo, a kedy. Preto sa páruje
  // rovnako ako bankový pohyb, len s väčšou toleranciou: suma v Kč sa
  // prepočítava kurzom v čase transakcie, takže na korunu sedieť nemusí.
  const bezDokladu: BtcNakup[] = [];
  // Ručne potvrdené páry sa spracujú PRVÉ a ich faktúry sa zamknú —
  // automatika ich potom nemá ako priradiť inam.
  const rucne = new Set<string>();
  for (const [idStr, cisla] of Object.entries(btcParovanie)) {
    const nak = Object.values(btcNakupy).flat().find((x) => String(x.id) === idStr);
    if (!nak) continue;
    const mk = String(nak.datum).slice(0, 7);
    if (mk < PRVY_MESIAC_Z_FIO) continue;
    rucne.add(idStr);
    for (const cislo of cisla) {
      const d = doklady.get(cislo);
      if (!d || pouzite.has(cislo)) continue;
      pouzite.add(cislo);
      for (const pol of d.polozky) zapocitajPolozku(mk, pol, `${pol.nazov || pol.dodavatel || "položka"} · zaplatené bitcoinom (spárované ručne)`, cislo);
    }
  }
  // CHRONOLOGICKY, od najstaršej platby.
  //
  // Kniha vracia platby od najnovšej a v tomto poradí sa aj párovali —
  // platba z 1. augusta si tak stihla vziať faktúry z 25. júla (sú v okne
  // ±7 dní), júlová platba potom siahla po faktúre z 21. 7. a tá
  // najstaršia zostala bez dokladu. Reťaz posunutých priradení.
  //
  // Od najstaršej to nenastane: každá platba si najprv nájde svoje
  // vlastné doklady a ďalšia berie až to, čo naozaj zostalo.
  const vsetkyNakupy = Object.values(btcNakupy).flat()
    .slice()
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
  {
    // DÁTUM je prvé kritérium (Jerry, 6. 9. 2026): keď na deň pripadá
    // jediná BTC platba, patria jej všetky blízke doklady toho dňa — Alza
    // jednu objednávku roztrhne na viac dokladov, lebo nevie dodať všetko
    // naraz. Suma je len KONTROLA (výber z peňaženky sa od faktúry líši
    // o poplatok/spread a presne nikdy nesedí), rozlišuje len vtedy, keď
    // je platieb v deň viac. Logika je v `dokladyPreBtcPlatbu` s testami.
    const platiebVDen = platiebPodlaDni(
      vsetkyNakupy
        .filter((n) => (n.czk || 0) && !rucne.has(String(n.id)) && !/konsolid/i.test(n.poznamka || "") && String(n.datum).slice(0, 7) >= PRVY_MESIAC_Z_FIO)
        .map((n) => n.datum)
    );
    for (const nakup of vsetkyNakupy) {
      const czk = nakup.czk || 0;
      if (!czk) continue;
      if (rucne.has(String(nakup.id))) continue; // človek už rozhodol
      // Konsolidácia peňaženky (Muun zlúči drobné UTXO do jedného) NIE JE
      // nákup — je to interný presun, ktorý kniha zapíše ako výber. Nemá
      // faktúru a do nákladov nepatrí, tak ho medzi „bez dokladu" nehádž.
      if (/konsolid/i.test(nakup.poznamka || "")) continue;
      const mk = String(nakup.datum).slice(0, 7);
      if (mk < PRVY_MESIAC_Z_FIO) continue;
      // Blízke nepoužité doklady: ±3 dni (rozdelená objednávka sa fakturuje
      // aj o deň-dva neskôr). Užšie než predtým — dátum teraz rozhoduje.
      const blizke = [...doklady.entries()]
        .filter(([c, dd]) => !pouzite.has(c) && Math.abs(Date.parse(nakup.datum) - Date.parse(dd.datum)) / 86400000 <= 3)
        .map(([c, dd]) => ({ cislo: c, celkom: dd.celkom, datum: dd.datum, dodavatel: dd.polozky[0]?.dodavatel || "" }));
      const skupina = blizke.length ? dokladyPreBtcPlatbu(nakup.datum, czk, blizke, platiebVDen, skupinaFaktur) : [];
      if (!skupina.length) { bezDokladu.push(nakup); continue; }
      for (const cislo of skupina) {
        const dd = doklady.get(cislo);
        if (!dd) continue;
        pouzite.add(cislo);
        for (const pol of dd.polozky) zapocitajPolozku(mk, pol, `${pol.nazov || pol.dodavatel || "položka"} · zaplatené bitcoinom${skupina.length > 1 ? ` (${skupina.length} dokladov naraz)` : ""}`, cislo);
      }
    }
  }
  // Ktoré výbery z peňaženky nenašli doklad — zoznam sa plní priamo pri
  // párovaní, nie dodatočným hľadaním. Predtým sa to skúšalo znova a
  // s inou logikou, takže výsledky sa mohli rozísť.
  // POZOR na rozdiel: `btcBezDokladu` je zoznam platieb, ktoré doklad
  // naozaj nemajú — z neho sa robí upozornenie a podmienka uzávierky.
  // Ručne spárované idú zvlášť: na obrazovku párovania patria (inak sa
  // raz potvrdený pár nedá opraviť), ale medzi „bez faktúry" nie.
  //
  // Prvá verzia ich zlievala do jedného poľa a uzávierka potom hlásila
  // „2× platba bez faktúry", hoci tá istá obrazovka o riadok nižšie
  // tvrdila, že každá platba svoj doklad má. Dva protichodné údaje
  // z jedného zdroja sú horšie než jeden chýbajúci.
  const rucneNakupy = Object.keys(btcParovanie)
    .map((id) => Object.values(btcNakupy).flat().find((x) => String(x.id) === id))
    .filter((x): x is BtcNakup => !!x && String(x.datum).slice(0, 7) >= PRVY_MESIAC_Z_FIO);
  out.btcBezDokladu = bezDokladu;
  out.btcSparovane = (rucneNakupy.sort((a, b) => String(b.datum).localeCompare(String(a.datum))));
  // Doklady, ktoré nikto nepoužil — ponuka pre ručné spárovanie.
  // Do ponuky patria aj doklady, ktoré drží niektorý ručný pár — inak by
  // sa z už potvrdeného spárovania nedalo nič odobrať ani doplniť.
  const drziRucne = new Set(Object.values(btcParovanie).flat());
  // Do ponuky idú VŠETKY doklady, nielen voľné. Automat páruje nenásytne
  // a vie faktúru prideliť nesprávnej platbe; potom tá správna platba
  // zostane „bez dokladu" a jej faktúra sa v ponuke neukáže — človek ju
  // nemá ako prebrať (Jerry, 5. 9. 2026). `obsadena` = automat ju drží pri
  // inej platbe; zaškrtnutím sa ručne presunie sem a automat ju už obíde.
  out.volneFaktury = (
    [...doklady.entries()]
      .map(([c, d]) => ({ cislo: c, datum: d.datum, celkom: Math.round(d.celkom * 100) / 100, dodavatel: d.polozky[0]?.dodavatel || "", obsadena: pouzite.has(c) && !drziRucne.has(c) }))
      .sort((a, b) => b.datum.localeCompare(a.datum))
  );

  out.rozpis = rozpis;
  // Zošit sa pozná podľa typu pohybu — mesiac netreba pýtať, vyplýva z
  // dátumov, ktoré sa pri prepise potvrdzujú.
  out.hotovostMesiace = (new Set(
    (j.pohyby || []).filter((x) => x.typ === "hotovosť").map((x) => String(x.datum).slice(0, 7)),
  ));
  out.hotovostPosledny = (() => {
    const m: Record<string, string> = {};
    for (const x of j.pohyby || []) {
      if (x.typ !== "hotovosť") continue;
      const d = String(x.datum).slice(0, 10), k = d.slice(0, 7);
      if (!m[k] || d > m[k]) m[k] = d;
    }
    return m;
  })();
  // Sumy si drží aj React — register z nich robí kontrolu „čo nedorazilo"
  // a „čo nesedí s Excelom". Bez toho by o nich vedel len model.
  out.sumy = sumy;
  // Oranžové fajky po mesiacoch — krok Fio v uzávierke je hotový, až
  // keď ich v mesiaci niet (Jerry, 7. 10. 2026). Nezaradené sa rátajú
  // tiež: bez kategórie výdavok v P&L nie je vôbec.
  const naPotvrdenie: Record<string, number> = {};
  const naPotvrdenieKto: Record<string, string[]> = {};
  for (const p of j.pohyby || []) {
    const maSplit = !!(p.kluc && platnySplit(pohybSplits[p.kluc]));
    if (cakaNaPotvrdenie({ ...p, rozpisanyFakturou: !!(p.kluc && fakturyKPohybom[p.kluc]) }, maSplit) || patriDoFiltra(p, "nezaradene", maSplit)) {
      const mk = String(p.datum).slice(0, 7);
      naPotvrdenie[mk] = (naPotvrdenie[mk] || 0) + 1;
      const filter = !p.kategoria ? "Nezaradené"
        : patriDoFiltra(p, "vyplaty", maSplit) ? "Výplaty" : patriDoFiltra(p, "sukromne", maSplit) ? "Súkromné" : "Náklady";
      (naPotvrdenieKto[mk] ||= []).push(`${fmtDMY(String(p.datum).slice(0, 10))} ${String(p.protistrana || p.poznamka || "").split(" · ")[0].slice(0, 40)} ${Math.round(Math.abs(p.suma)).toLocaleString("cs-CZ")} Kč (filter ${filter})`);
    }
  }
  out.naPotvrdenie = naPotvrdenie;
  out.naPotvrdenieKto = naPotvrdenieKto;
  out.fakturyKPohybom = fakturyKPohybom;
  out.pohybyPodla = pohybyPodla;
  // Rozdelený pohyb (split) rozhoduje rozdelením, nie kategóriou — pravidlo
  // sa ho netýka. Ostatné výdavky idú celé, aj potvrdené: hromadné
  // potvrdenie „história" (7. 10. 2026) skrylo presne takýto pohyb.
  out.pravidloNesedi = (nesediSPravidlom(
    (j.pohyby || [])
      .filter((p) => !(p.kluc && platnySplit(pohybSplits[p.kluc])))
      .map((p) => ({ ...p, datum: String(p.datum).slice(0, 10), kluc: p.kluc || "" })),
    j.pravidla || [],
  ));
  out.prijmyBanka = prijmyBanka;
  // Rozpis má odteraz vlastnú verziu (nastavRozpis vyššie), takže sa
  // netreba spoliehať na tik „pre istotu".
  out.vyplaty = vyplaty;
  // Ručný príjem berie CELÝ obraz z tohto prechodu — mesiac bez neho sa
  // vynuluje, takže zrušené priradenie nenechá po sebe starú sumu.
  out.rucnePrijmy = rucnePrijmy;
  return out;
}
