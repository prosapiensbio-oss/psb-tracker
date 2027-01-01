/**
 * STAV APPKY BEZ OBRAZOVKY — register, uzávierka a fronty, ktoré do
 * 14. 12. 2026 žili len ako useMemo v App.tsx.
 *
 * Prehliadač ich volá v App (každý výpočet vo vlastnom useMemo, s tými istými
 * závislosťami ako predtým); server ich volá pri skladaní Jarvisovho kontextu
 * (jarvisKontext.server.ts). Jedna definícia — inak by Jarvis videl iný
 * register a inú uzávierku než obrazovka.
 *
 * Telá sú presunuté doslova. Názov funkcie = názov pôvodnej premennej + Z.
 */
import { KONTROLA_MESIACA_OD, NAZOV_NALEZU, nalezyMesiaca } from "./kontrolaMesiaca";
import { chybajuOdpovede, nazovOdpovede, predoslyMesiac } from "./otazkyMesiaca";
import { zruseneZaMesiac } from "./zruseneTreningy";
import { mzdoveHodiny } from "./mzdoveHodiny";
import { jeNehmotny } from "./fakturaRiadky";
import { oznam, pocuvaj } from "./obnovaSignal";
import type { SporneKonanie } from "./sporneKonanie";
import { nazovFazy } from "./mapaCyklu";
import { mzdaZaskoku } from "./zaskok";
import { breakEvenRad, PNL, pnlCalc, SPOLOCNE, VZAS_MONTHS, PRVY_MESIAC_OTAZOK, PRVY_MESIAC_Z_FIO, vzasVerzia, nastavBtcVyplaty, nastavHodinyNavyse, nastavHodinyZTrackera, nastavJarekZTrackera, nastavMatyasZTrackera, nastavNakladyZFio, nastavPnlOverrides, nastavPrijmyZTrackera, nastavRucnePrijmy, nastavVyplaty, nastavZmenyKategorii, nazovKategorie, pnlHodnota, pnlOverridesNaUlozenie } from "./vzas";
import { cakaNaPotvrdenie, patriDoFiltra } from "./filtrePohybov";
import type { ExtraReportu, MesiacReportu } from "./mesacnyReport";
import { hodnotaKlienta, koncentracia, obnovaBalickov, odchody, prezitie100, prveTreningy, retencia6 } from "./metrikyKlientov";
import { jeVratenieVydavku, prijemDoPnl } from "./kategoriePrijmov";
import { platnySplit, rozdelPohyb, PRIJEM, type PohybSplits, type SplitCiast } from "./pohybSplit";
import { PRESUN, REZERVA_FIRMY } from "./fio";
import { dokladyPreBtcPlatbu, platiebPodlaDni } from "./btcSparovanie";
import { OTVORENIE_PODLA_DRUHU, ZAVER_PODLA_DRUHU, type TemaDruh } from "./temaDna";
import {
  checkSession,
  fetchData,
  fetchMonthNotes,
  fetchWeekEntries,
  ingestFiles,
  logout as apiLogout,
  saveAnomaly,
  saveOverride,
  fetchBtcReserve,
  fetchPeriods,
  fetchVzasSettings,
  saveVzasSetting,
  type BtcNakup,
} from "./client";
import { stavPolozkyRegistra,
  parujVysvetlenia,
  zruseneTreningy,
  odstranDuplicity,
  najdiKlienta,
  menoKluc,
  kotvaDat,
  capacityByTrainer,
  monthlyFinance,
  nastavObjednaneZKalendara,
  deriveClients,
  deriveRegister,
  dnesneTreningy, zaplateneVopredNaDalsi,
  deriveSixM,
  nezapisaneDoRegistra,
  pripomienkySlubov,
  pripomienkaDovodu,
  ktoDnesTrenoval,
  TRAINERS,
} from "./compute";
import type { BtcKnihaPlatba, RegisterItem } from "./compute";
import { btcPlatbyJednotlivo, btcPodlaKlientov } from "./btcKontrola";
import { polozkaZastaranaBanka, polozkyBtcNesedi } from "./penazneNotifikacie";
import { polozkyDochadzky, type DataDochadzky, type UdalostDochadzky } from "./mojaDochadzka";
import { polozkyHodin } from "./notifikaciaHodin";
import { breakEvenPriemer, spocitajRezervu } from "./rezerva";
import { odlozeneOd, stavRezervnehoUctu } from "./rezervaOdlozenie";
import { UDALOST_NAVRHU, type FakturaNavrh } from "./fakturaNavrh";
import { buildAiContext } from "./aiContext";
import { spocitajPeniazeZFio, type FaPol, type FioOdpoved } from "./peniazeZFio";
import { bezAktivnehoBalicka, treningyZObochZdrojov, vMinuseKlienta } from "./bezBalicka";
import { dlznici as spocitajDlznikov } from "./dlznici";
import { platiteliaZOverridov } from "./platiZa";
import { zostavaPoPlatnosti } from "./platnostZostatok";
import { fmtDMY, monthLabel, normName } from "./format";
import { barterovePredaje } from "./barter";
import { balicekPreOs } from "./klientOsCasu";
import { ObdobieCtx } from "./obdobie";
import { jeBeta } from "./beta";
import { C, S, mix, tab } from "./theme";
import type { ClientOverride, PSBData } from "./types";
import { EMPTY_DATA } from "./types";
import type { IngestResult } from "./db.server";
import { CAS_BUILDU, verziaServera } from "./verzia";
import { mimoWorkspace, ritualy as spocitajRitualy, stavHotovostiHotovy } from "./rituals";
import { jeKontrolaPenazi, jeReklamaDozoru, klucSuhrnuReklam } from "./kontrolaPenazi";
import { trenerZPrihlasenia } from "./workspaceKarty";
import { nastavRozpis, pridajDoRozpisu, type PohybZaBunku } from "./rozpis";
import { chybajuceNaklady, dvojiteZapisy, nesediSPravidlom, nezhodyPrijmov, nezhodySExcelom, zastaranaBanka, type BankovyMesiac, type NesediSPravidlom, type Pohyb, type PravidloNaKontrolu, type UkoncenyNaklad } from "./kontrolaNakladov";
import { KANALY, MKT_MESACNE, MKT_TOP, nastavIgPrispevky, nastavMarketingZImportu, nastavWebZImportu, nastavAdsZImportu, nastavWebStranky, nastavWebRychlost, nastavKanaly } from "./marketing";
import { dnesPraha, terazPraha } from "./cas";
import { UDALOST_DO_EDITORA } from "./doEditora";
import { mozeDopredu, mozeSpat, posun, pridaj, tu, zacni, type Stopa } from "./stopaPohybu";
import * as Sk from "./sklonovanie";
import type { KalUdalost, Zmena as KalZmena } from "../../components/psb/Kalendar";
import { tokyKlientov } from "../../components/psb/Fluktuacia";
import { krokyZa, oknoMesiacov } from "../../components/psb/MarketingLievik";
import { ALZA_CAKA } from "../../components/psb/AlzaUzavierka";
import type { CapacityRow, ClientAgg, SixMRow } from "./compute";
import type { NavFocus } from "../../components/psb/App";

export type KrokUzavierky = {
  id: string;
  label: string;
  hotovo: boolean;
  /** Krátka veta o stave — „658 pohybov" alebo „chýba výpis". */
  detail: string;
  tab?: string;
  sub?: string;
  /** Čo na cieľovej obrazovke otvoriť — inak človek dopadne na zoznam. */
  focus?: NavFocus;
};

export type BalicekRiadok = {
  klient: string; nazov: string; hodiny: number | null; platnost_od: string;
  platnost_do: string | null; cena_czk: number | null; zdroj: string; zrusene_at: string | null;
  poznamka?: string | null;
};

/** Všetko, z čoho sa register, uzávierka a fronty počítajú. */
export type StavAppky = {
  data: PSBData;
  clients: Record<string, ClientAgg>;
  sixM: SixMRow[];
  capacity: CapacityRow[];
  bankaPohyby: Record<string, Record<string, Pohyb[]>>;
  bankaPrijmy: Record<string, number>;
  bankaSumy: BankovyMesiac;
  bankaNaPotvrdenie: Record<string, number>;
  bankaNaPotvrdenieKto: Record<string, string[]>;
  btcBezDokladu: BtcNakup[];
  btcPlatby: BtcKnihaPlatba[];
  btcPrijmy: Record<string, number>;
  btcNakupy: Record<string, BtcNakup[]>;
  btcNenacitane: boolean;
  btcParovanie: Record<string, string[]>;
  dochadzka: { d: DataDochadzky; udalosti: UdalostDochadzky[]; teraz: string } | null;
  guillermoUdal: KalUdalost[];
  guillermoZazn: { datum: string; druh: string; hodiny: number }[];
  kalUdalosti: KalUdalost[];
  kalZmeny: KalZmena[];
  kalNevysvetlene: KalZmena[];
  sporneKonanie: SporneKonanie[];
  buduceTreningy: { klient: string | null; zaciatok: string }[];
  pravidloNesedi: NesediSPravidlom[];
  /** Náklady zrušené rozhodnutím (`ukoncene_naklady`) — nehlásia sa ako chýbajúce. */
  ukonceneNaklady: UkoncenyNaklad[];
  zamknuteMesiace: string[];
  zapisy: { weeks: Record<string, Record<string, string>>; mesiace: Record<string, { note?: string; answers?: Record<string, string> }>; nacitane: boolean };
  webMetriky: { gsc: { m: string; kliky: number }[]; ga4: { m: string; udalosti: number }[] };
  webNaposledy: string | null;
  hotovostMesiace: Set<string>;
  hotovostPosledny: Record<string, string>;
  kanalyMesiace: string[];
  stavHotovosti: { hotovost: number; datum: string } | null;
  smsOdoslane: Record<string, string> | null;
  temaDna: { tema: string; odkial: string; druh?: TemaDruh } | null;
  fakturyMesiaca: Record<string, number>;
  fakturyNepotvrdene: Record<string, number>;
  fakturyNezaradene: Record<string, number>;
  zositOtazky: Record<string, number> | null;
  balickyRiadky: BalicekRiadok[];
  // Medzivýsledky (počítajú sa funkciami nižšie, v tomto poradí).
  register: RegisterItem[];
  kontrolaBanky: RegisterItem[];
  zmenyMetrik: RegisterItem[];
  chybajuceDoklady: { mesiac: string; chybaju: string[] };
  rituals: ReturnType<typeof spocitajRitualy>;
  nezapisane: RegisterItem[];
  kontrolaWebu: RegisterItem[];
  dovody: RegisterItem[];
  pripomienky: RegisterItem[];
  hodinyPolozky: RegisterItem[];
  registerAll: RegisterItem[];
  krokyZamku: (mk: string) => KrokUzavierky[];
  prekazkyZamku: (mk: string, preJarvisa?: boolean) => string[];
};

/** To isté ako `stavPolozky` v App: stav položky registra podľa odpovedí. */
const stavZ = (data: PSBData) =>
  (key: string, rodinaVstup?: string, platneOd?: string) => stavPolozkyRegistra(key, data.anomalyAck || {}, rodinaVstup, undefined, platneOd);

/**
 * Moja dochádzka do registra (14. 11. 2026). Mimo bloku peňažných kontrol:
 * tie patria Jerrymu, toto majiteľovi aktivity (Box môže mať aj Terezka).
 */
export function registerDochadzky(
  v: { d: DataDochadzky; udalosti: UdalostDochadzky[] },
  ack: Parameters<typeof stavPolozkyRegistra>[1],
) {
  return polozkyDochadzky(v.d, v.udalosti, terazPraha()).map((p) => ({
    key: p.key, category: "Anomália" as const, tone: p.tone, title: p.title, detail: p.detail, priority: 30,
    client: "workspace|dochadzka", trener: p.kto, ...stavPolozkyRegistra(p.key, ack, "dochadzka"),
  }));
}

export function registerZ(v: Pick<StavAppky, "buduceTreningy" | "capacity" | "clients" | "data" | "kalUdalosti" | "kalZmeny" | "sixM">) {
  const { buduceTreningy, capacity, clients, data, kalUdalosti, kalZmeny, sixM } = v;
  return (() => deriveRegister(data, clients, sixM, capacity, { udalosti: kalUdalosti, zmeny: kalZmeny, buduce: buduceTreningy }))();
}

export function kontrolaBankyZ(v: Pick<StavAppky, "bankaPohyby" | "bankaPrijmy" | "bankaSumy" | "btcBezDokladu" | "btcPlatby" | "btcPrijmy" | "clients" | "data" | "dochadzka" | "guillermoUdal" | "guillermoZazn" | "kalUdalosti" | "kalZmeny" | "pravidloNesedi" | "sixM" | "ukonceneNaklady" | "zamknuteMesiace" | "zapisy">) {
  const { bankaPohyby, bankaPrijmy, bankaSumy, btcBezDokladu, btcPlatby, btcPrijmy, clients, data, dochadzka, guillermoUdal, guillermoZazn, kalUdalosti, kalZmeny, pravidloNesedi, sixM, ukonceneNaklady, zamknuteMesiace, zapisy } = v;
  const stavPolozky = stavZ(data);
  return (() => {
    const out: RegisterItem[] = [];
    const ack = data.anomalyAck || {};
    // Posledný UZAVRETÝ mesiac, nie posledný v dátach.
    //
    // Siedmeho augusta hlásila appka „za aug 26 nedorazil nájom" — a pritom
    // august ešte len začal a nájom sa platí okolo desiateho. Kontrola sa
    // pozerala na posledný mesiac v banke, čo je vždy ten rozbehnutý. Rovnaká
    // rodina chýb ako kotva dát: kód, ktorý predpokladá, že mesiac s dátami je
    // mesiac hotový.
    // (0) Nedorazil samotný VÝPIS. Musí to stáť pred kontrolou uzavretých
    // mesiacov, a to nie je detail: keď výpis nedorazí, chýbajúci mesiac nie
    // je uzavretý, takže by ho `chybajuceNaklady` preskočili a appka by o tom
    // mlčala tým hlasnejšie, čím väčšia je diera. Pri prázdnej banke sa navyše
    // o riadok nižšie vyskakuje z celej kontroly.
    //
    // Hotovosť sa nepočíta — tá sa zapisuje ručne v zošite a o tom, či prišiel
    // výpis z Fio, nehovorí nič.
    const poslednyPohybBanky = Object.values(bankaPohyby)
      .flatMap((mes) => Object.values(mes).flat())
      .filter((x) => !x.hotovost)
      .reduce((m, x) => (x.datum > m ? x.datum : m), "");
    // Text aj kľúč sú v lib/psb/penazneNotifikacie.ts — tú istú funkciu
    // volá ranná dávka notifikácií na telefón.
    const polozkaBanka = polozkaZastaranaBanka(poslednyPohybBanky, data.anomalyAck || {});
    if (polozkaBanka) out.push(polozkaBanka);

    // (0b) Bitcoinové platby, ktoré nesedia s PTminderom.
    //
    // Dovtedy o nich vedela len karta „Kontrola bitcoinových platieb" vo
    // Financiách — a nikto sa to nedozvedel, kým na ňu nešiel. Jerry, 31. 8.
    // 2026: „to by mala byť notifikácia pre Jerryho, peniaze má na starosti
    // on." Preto sem, a preto s `trener: "Jerry"`.
    //
    // Hlási sa LEN `nesedi`, nie `ciastocne`: čiastočná platba v bitcoine je
    // bežná vec (zvyšok prišiel inou cestou) a upozornenie by z nej urobilo
    // problém, ktorý neexistuje.
    // Bitcoinové platby, ktoré nesedia s PTminderom. Text aj kľúč sú
    // v lib/psb/penazneNotifikacie.ts — tú istú funkciu volá ranná dávka
    // notifikácií na telefón, takže sa obrazovka a telefón nemôžu rozísť.
    out.push(...polozkyBtcNesedi(data.payments, btcPlatby, data.anomalyAck || {}));

    // (0c) Sedenia u Guillerma minuté (Jerry, 9. 10. 2026: „guillermo −1 mi
    // nevyskakuje"). Výpočet aj kľúč sú v lib/psb/guillermo.ts — volá ju aj
    // ranná správa na telefón.
    // (0d) Moja dochádzka — „Box — dnes posledný tréning“, mínus. Patrí majiteľovi aktivity, nie Jerrymu.
    if (dochadzka) out.push(...registerDochadzky(dochadzka, ack));
    // Stará notifikácia „Guillermo: sedenia minuté“ je preč (14. 11. 2026) — nahradila ju Moja dochádzka (0d).

    const beziaci = dnesPraha().slice(0, 7);
    const mesiace = Object.keys(bankaSumy).filter((m) => m < beziaci).sort();
    if (!mesiace.length) return out;
    const posledny = mesiace[mesiace.length - 1];

    // (1) Pravidelný náklad, ktorý nedorazil. Toto je jediná kontrola v appke,
    // ktorá sa pozerá na to, čo v dátach NIE JE — a preto ako jediná vie
    // zachytiť nezaplatený nájom.
    for (const n of chybajuceNaklady(bankaSumy, posledny, undefined, ukonceneNaklady)) {
      const key = `naklad|${n.kluc}`;
      const meno = nazovKategorie(n.kategoria);
      out.push({
        key, category: "Anomália", tone: n.druh === "chyba" ? "red" : "orange",
        title: n.druh === "chyba"
          ? `${meno}: v ${monthLabel(n.mesiac)} nedorazil`
          : n.druh === "vyskocil"
            ? `${meno}: v ${monthLabel(n.mesiac)} výrazne vyšší`
            : `${meno}: v ${monthLabel(n.mesiac)} výrazne nižší`,
        // Rozbalený register ukazuje detail, nie titulok — bez mena na jeho
        // začiatku sa z položky nedá zistiť, ČO vlastne chýba.
        detail: n.druh === "chyba"
          ? `${meno} — platilo sa ${n.zMesiacov} zo 4 predošlých mesiacov, obvykle ${Math.round(n.obvykle).toLocaleString("cs-CZ")} Kč, ale za ${monthLabel(n.mesiac)} v banke nie je nič. Buď je pohyb zaradený inde, platilo sa v hotovosti, alebo faktúra nie je uhradená. Zisk za ten mesiac je zatiaľ o túto sumu vyšší, než bude.`
          : n.druh === "vyskocil"
            // August 2026: domáci nájom 23 000 sa pri importe zaradil do nájmu
            // štúdia (52 750 namiesto 29 750) a nič sa neozvalo.
            ? `${meno} — obvykle ${Math.round(n.obvykle).toLocaleString("cs-CZ")} Kč, za ${monthLabel(n.mesiac)} ${Math.round(n.teraz).toLocaleString("cs-CZ")} Kč, o ${Math.round(n.teraz - n.obvykle).toLocaleString("cs-CZ")} Kč viac. Buď sa sem zaradil pohyb, ktorý patrí inam (súkromný alebo spoločný výdavok, kaucia, dvojitý zápis), alebo sa naozaj platilo viac. Zisk za ten mesiac je zatiaľ o rozdiel nižší, ak je to chyba.`
            : `${meno} — obvykle ${Math.round(n.obvykle).toLocaleString("cs-CZ")} Kč, za ${monthLabel(n.mesiac)} len ${Math.round(n.teraz).toLocaleString("cs-CZ")} Kč. Buď je časť zaradená inde, alebo sa platilo menej.`,
        // Peniaze má na starosti Jerry (31. 8. 2026).
        trener: "Jerry",
        ...stavPolozky(key, `naklad|${n.kategoria}`),
        // Cieľ nesie mesiac aj kategóriu: P&L sa otvorí, riadok rozbalí,
        // zvýrazní a odroluje sa k nemu. Predtým to bola správna obrazovka
        // so štyridsiatimi riadkami a hľadaním od začiatku.
        priority: n.druh === "chyba" ? 3 : n.druh === "vyskocil" ? 5 : 7, client: `vzas|pnl|${n.mesiac}|${n.kategoria}`,
      });
    }

    // (1a2) Bitcoinové výbery bez faktúry sa v registri NEHLÁSIA (Jerry,
    // 21. 8. 2026: „tento druh notifikácií ma nezaujíma"). Párovanie dokladov
    // k platbám zostáva v Upload → Bitcoin, kde si ho pozrie, keď chce.

    // (1b) Ten istý výdavok dvoma cestami — z banky aj zo zošita. Vyzerá
    // úplne normálne z oboch strán a nájde sa len tak, že sa niekto pozrie.
    for (const d of dvojiteZapisy(bankaPohyby)) {
      const key = `dvojity|${d.kluc}`;
      const meno = nazovKategorie(d.kategoria);
      const zdroje = d.pohyby.some((x) => x.hotovost) && d.pohyby.some((x) => !x.hotovost);
      out.push({
        key, category: "Anomália", tone: "red",
        title: `${meno}: ${d.pohyby.length} platby v ${monthLabel(d.mesiac)}`,
        detail: `${meno} — za ${monthLabel(d.mesiac)} sú zapísané ${d.pohyby.length} platby (${d.pohyby.map((x) => `${fmtDMY(x.datum)} ${Math.round(x.suma).toLocaleString("cs-CZ")} Kč${x.hotovost ? " zo zošita" : " z banky"}`).join(", ")}), spolu ${Math.round(d.spolu).toLocaleString("cs-CZ")} Kč. Inokedy tam býva jedna.` +
          (zdroje ? " Jedna je z banky a jedna zo zošita — vyzerá to, že ten istý výdavok dorazil dvoma cestami." : "") +
          " Ak je to naozaj dvakrát, oprav to v Údaje → Zapísané pohyby (kategória mimo ten pohyb vylúči).",
        // Cieľ nesie mesiac aj kategóriu: v P&L sa zvýrazní riadok a Zapísané
        // pohyby pod ním sa nafiltrujú presne na tie dva pohyby, o ktorých
        // upozornenie hovorí. Predtým to viedlo na Údaje a hľadalo sa
        // v sedemsto riadkoch (revízia 18. 8. 2026).
        // Peniaze má na starosti Jerry (31. 8. 2026).
        trener: "Jerry",
        ...stavPolozky(key, `dvojity|${d.kategoria}`), priority: 2, client: `vzas|pnl|${d.mesiac}|${d.kategoria}`,
      });
    }

    // (1b2) Nové pravidlo nesedí so starším zaradením. Pravidlá sa spätne
    // neaplikujú, takže pohyb zaradený zle pred vznikom pravidla zostal zle
    // navždy — august 2026 (domáci nájom v nájme štúdia) pod pravidlom
    // „najom pradlacka" zo 7. 10. Kokpit sa len pýta, nič nepreraďuje.
    for (const n of pravidloNesedi) {
      const key = n.kluc;
      const ciel = nazovKategorie(n.kategoria);
      const zamknute = n.pohyby.filter((p) => zamknuteMesiace.includes(p.mesiac));
      // nazovKategorie pozná len riadky P&L; výplaty a kôš mimo pomenuje sama veta.
      const nazov = (k: string) => k === "mimo" ? "mimo (súkromné)" : k === "vyplaty.jerry" ? "výplata Jerry" : k === "vyplaty.terezka" ? "výplata Terezka" : nazovKategorie(k);
      const zoznam = n.pohyby.map((p) =>
        `${fmtDMY(p.datum)} ${Math.round(Math.abs(p.suma)).toLocaleString("cs-CZ")} Kč ako ${nazov(p.kategoria)}${zamknuteMesiace.includes(p.mesiac) ? " (uzavretý mesiac)" : ""}`).join(", ");
      const prvy = n.pohyby[0];
      out.push({
        key, category: "Anomália", tone: "orange",
        title: `Pravidlo „${n.vzor}“ → ${ciel}: ${n.pohyby.length === 1 ? "starší pohyb je" : `${n.pohyby.length} staršie pohyby sú`} zaradené inak`,
        detail: `Od ${fmtDMY(n.pravidloOd.slice(0, 10))} platí pravidlo „${n.vzor}“ → ${ciel} (tak je zaradených ${n.zhoda} z ${n.spolu} pohybov s týmto textom). Pred ním sa zapísalo inak: ${zoznam}. Pravidlá sa spätne neaplikujú — ak patria do ${ciel}, preraď ich ručne; ak je iné zaradenie zámer, daj Vybavené.` +
          (zamknute.length === n.pohyby.length
            ? " Mesiac je uzavretý: oprava len s odomknutím (Uzávierka) a so záznamom v audite."
            : zamknute.length ? ` ${zamknute.length} z nich je v uzavretom mesiaci — tie len s odomknutím.` : ""),
        trener: "Jerry",
        ...stavPolozky(key, undefined, n.platneOd),
        priority: 6, client: `vzas|pnl|${prvy.mesiac}|${prvy.kategoria}`,
      });
    }

    // (1c) Čo prišlo na účet vs. čo hovorí PTminder. Tržby sa z banky nikdy
    // nepočítajú, takže bez tejto kontroly by zabudnutá platba v PTminderi
    // nemala ako vyjsť najavo.
    const ptPodlaMesiaca: Record<string, number> = {};
    for (const m of monthlyFinance(data)) ptPodlaMesiaca[m.month] = m.cash;
    // Banka + zošit + BTC. Tri cesty, ktorými peniaze reálne prídu.
    const prijmySpolu: Record<string, number> = { ...bankaPrijmy };
    for (const [mk, v] of Object.entries(btcPrijmy)) prijmySpolu[mk] = (prijmySpolu[mk] || 0) + v;
    for (const n of nezhodyPrijmov(prijmySpolu, ptPodlaMesiaca)) {
      const key = `prijmy|${n.mesiac}`;
      // Od mesiaca s peniazmi z Kokpitu sú tržby `data.payments` platby
      // zapísané v Kokpite, nie PTminder (22. 10. 2026 — veta klamala).
      const zdrojTrzieb = data.peniazeOd && n.mesiac >= data.peniazeOd ? "Kokpit" : "archív platieb";
      const chybaZapis = zdrojTrzieb === "Kokpit" ? "chýba zapísaná platba v Kokpite (nespárovaná z banky, zošit, bitcoin)" : "chýba platba v archíve platieb";
      out.push({
        key, category: "Zmena", tone: "orange",
        // Peniaze má na starosti Jerry (31. 8. 2026).
        trener: "Jerry",
        title: `${monthLabel(n.mesiac)}: banka a ${zdrojTrzieb} sa v príjmoch líšia o ${n.rozdiel.toLocaleString("cs-CZ")} Kč`,
        detail: n.bankaViac
          ? `Za ${monthLabel(n.mesiac)} prišlo tromi cestami (účet + zošit + BTC) ${n.banka.toLocaleString("cs-CZ")} Kč, ale ${zdrojTrzieb} hlási tržby ${n.ptminder.toLocaleString("cs-CZ")} Kč — o ${n.rozdiel.toLocaleString("cs-CZ")} Kč MENEJ. Buď ${chybaZapis}, alebo časť príjmu nie je tržba (vklad, vratka, preplatok) a patrí do koša „mimo".`
          : `Za ${monthLabel(n.mesiac)} hlási ${zdrojTrzieb} tržby ${n.ptminder.toLocaleString("cs-CZ")} Kč, ale tromi cestami (účet + zošit + BTC) prišlo len ${n.banka.toLocaleString("cs-CZ")} Kč — o ${n.rozdiel.toLocaleString("cs-CZ")} Kč menej. Buď časť platieb ešte nedorazila, alebo prišla ďalšou cestou, o ktorej appka nevie, alebo je to barter.`,
        // Mesiac stačí — príjmy nemajú kategóriu; Zapísané pohyby sa naň
        // nafiltrujú a je vidieť, čo v ten mesiac naozaj prišlo.
        ...stavPolozky(key), priority: 6, client: `vzas|pnl|${n.mesiac}`,
      });
    }

    // (2) Excel vs. banka za mesiace, ktoré import neprepisuje. Doteraz sa dal
    // rozdiel nájsť len rozkliknutím jednej bunky po druhej — sto klikov,
    // ktoré nikto neurobí. Zhrnú sa do JEDNEJ položky: register má povedať, že
    // je čo riešiť, nie vysypať štyridsať riadkov.
    const nezhody = nezhodySExcelom(bankaSumy, pnlHodnota, PRVY_MESIAC_Z_FIO);
    if (nezhody.length) {
      const key = `nezhody|${PRVY_MESIAC_Z_FIO}|${nezhody.length}`;
      const top = nezhody.slice(0, 3)
        .map((n) => `${nazovKategorie(n.kategoria)} ${monthLabel(n.mesiac)}: Excel ${Math.round(n.excel).toLocaleString("cs-CZ")} vs banka ${Math.round(n.banka).toLocaleString("cs-CZ")}`)
        .join(" · ");
      out.push({
        key, category: "Zmena", tone: "orange",
        // Peniaze má na starosti Jerry (31. 8. 2026).
        trener: "Jerry",
        title: `Excel a banka sa rozchádzajú v ${nezhody.length} ${nezhody.length === 1 ? "položke" : nezhody.length < 5 ? "položkách" : "položkách"}`,
        detail: `Mesiace do jún 2026 berú číslo z Excelu, banka slúži na kontrolu. Najväčšie rozdiely — ${top}. Celý zoznam je vo VZAS → Zisky a straty, klikom na číslo.`,
        ...stavPolozky(key), priority: 9, client: "vzas|pnl",
      });
    }
    // ── Odchody bez dôvodu ────────────────────────────────────────────────
    //
    // Appka vidí, že človek prestal chodiť. Nevidí prečo — a to je jediná vec,
    // ktorú sa nedá dopočítať a o rok už ani spýtať. Kým dôvod chýba, položka
    // visí v registri; keď sa vo Fluktuácii doplní, zmizne sama.
    //
    // Pýta sa len na uzavreté mesiace. Kto stíchol tento mesiac, sa ešte môže
    // vrátiť a otázka „prečo odišiel" by bola predčasná — presne ten omyl, na
    // ktorý sme narazili pri anomáliách bežiaceho mesiaca.
    //
    // A pýta sa len na mesiace OD PRVÉHO ŽIVÉHO (júl 2026). Jerry: „čo sa stalo
    // pred júlom už nechcem riešiť." Je to správne rozhodnutie, nie lenivosť:
    // dôvod odchodu spred roka si nikto verne nespomenie a vymyslený dôvod je
    // horší než chýbajúci. Register mal pritom osem takých mesiacov naraz —
    // osem položiek, ktoré sa nedali vybaviť, len prehliadať.
    {
      const beziaci = dnesPraha().slice(0, 7);
      const toky = tokyKlientov(data, clients).mesacne;
      for (const [mk, v] of toky) {
        if (mk < PRVY_MESIAC_OTAZOK || mk >= beziaci || !v.odisli.length) continue;
        const odpovede = zapisy.mesiace?.[mk]?.answers || {};
        const bezDovodu = v.odisli.filter((meno) => !(odpovede[`odchod__${meno}`] || "").trim());
        if (!bezDovodu.length) continue;
        // Jedna položka na TRÉNERA, nie na mesiac.
        //
        // Predtým to bol jeden riadok so všetkými menami — a Jerry v ňom
        // čítal mená klientok, ktoré trénuje Terezka. Meno v texte sa filtrom
        // orezať nedá; orezať sa dá len položka, takže musí byť rozdelená už
        // pri vzniku. Kto nemá určeného trénera, ostáva v spoločnej skupine.
        const podlaTrenera = new Map<string, string[]>();
        for (const meno of bezDovodu) {
          const t = clients[meno]?.primaryTrainer;
          const k = t === "Jerry" || t === "Terezka" ? t : "";
          podlaTrenera.set(k, [...(podlaTrenera.get(k) || []), meno]);
        }
        for (const [trener, mena] of podlaTrenera) {
          const key = `odchody|${mk}${trener ? `|${trener}` : ""}`;
          out.push({
            key, category: "Rozhodnutie", tone: "orange",
            title: `${monthLabel(mk)}: ${mena.length === 1 ? "odišiel klient" : `odišli ${mena.length} klienti`} a nevieme prečo${trener ? ` (${trener})` : ""}`,
            detail: `${mena.join(", ")} — odchod v ${monthLabel(mk)} a dôvod nikde nie je. Dôvod je jediná vec, ktorú appka o odchode nezistí, a o rok sa naň už nikto nespýta. Doplň ho v Klienti → Fluktuácia, po rozkliknutí mesiaca.`,
            ...stavPolozky(key, "odchody"), priority: 5, client: "klienti|rast",
            // Filter podľa trénera potrebuje meno, nie cieľ prekliku. Stačí
            // jedno — všetci v skupine majú toho istého trénera.
            oKom: mena[0],
          });
        }
      }
    }

    // ── Koho dnes uvidíš a čo mu treba povedať ────────────────────────────
    //
    // Všetky tieto veci appka vedela už včera — narodeniny, dochádzajúci
    // balíček, piaty mesiac. Chýbal jediný údaj: KEDY toho človeka naozaj
    // stretneš. Ten prináša kalendár, a tým sa z evidencie stáva pripomienka
    // v okamihu, keď sa s ňou dá niečo spraviť.
    //
    // Zámerne len na dnešok. Zoznam „tento týždeň" by sa čítal ako plán a
    // strácal by naliehavosť; toto je veta, ktorú si prečítaš ráno a večer je
    // buď vybavená, alebo prepadla.
    // Dnešné tréningy — výpočet je v lib/psb/compute.ts, aby ho okrem
    // obrazovky videla aj ranná dávka notifikácií na telefón.
    out.push(...dnesneTreningy(clients, sixM, { udalosti: kalUdalosti, zmeny: kalZmeny }, data.anomalyAck || {}, undefined, data.fakturyNaDalsi, zaplateneVopredNaDalsi(data)));

    return out;
  })();
}

export function zmenyMetrikZ(v: Pick<StavAppky, "data" | "webMetriky">) {
  const { data, webMetriky } = v;
  const stavPolozky = stavZ(data);
  return (() => {
    const ack = data.anomalyAck || {};
    const beziaci = dnesPraha().slice(0, 7);
    const out: RegisterItem[] = [];
    const over = (rad: { m: string; v: number }[], kluc: string, nazov: string, ciel: string) => {
      const uzavrete = rad.filter((r) => r.m < beziaci && r.v > 0).sort((a, b) => a.m.localeCompare(b.m));
      if (uzavrete.length < 4) return;
      const posledny = uzavrete[uzavrete.length - 1];
      const zaklad = uzavrete.slice(-4, -1).reduce((a, r) => a + r.v, 0) / 3;
      if (zaklad > 0 && posledny.v < zaklad * 0.7) {
        const key = `zmena|${kluc}|${posledny.m}`;
        out.push({
          key, category: "Zmena", tone: "orange",
          title: `${nazov} klesli`,
          detail: `${nazov} za ${posledny.m}: ${Math.round(posledny.v).toLocaleString("cs-CZ")} — o ${Math.round((1 - posledny.v / zaklad) * 100)} % pod priemerom predošlých 3 mesiacov`,
          ...stavPolozky(key), priority: 8, client: ciel,
        });
      }
    };
    over(monthlyFinance(data).map((m) => ({ m: m.month, v: m.cash })), "trzby", "Prijaté tržby", "financie|trzby");
    over(webMetriky.gsc.map((g) => ({ m: g.m, v: g.kliky })), "gsc", "Kliky z Googlu", "marketing|dosah");
    over(webMetriky.ga4.map((g) => ({ m: g.m, v: g.udalosti })), "ga4", "Odoslané formuláre", "marketing|lievik");
    return out;
  })();
}

export function chybajuceDokladyZ(v: Pick<StavAppky, "bankaSumy" | "data" | "hotovostMesiace" | "kanalyMesiace">) {
  const { bankaSumy, data, hotovostMesiace, kanalyMesiace } = v;
  return (() => {
    const dnes = new Date();
    const min = new Date(dnes.getFullYear(), dnes.getMonth() - 1, 1);
    const mk = `${min.getFullYear()}-${String(min.getMonth() + 1).padStart(2, "0")}`;
    const chybaju: string[] = [];
    if (!bankaSumy[mk]) chybaju.push("výpis z Fio");
    if (!MKT_MESACNE.some((r) => r.m === mk) && !kanalyMesiace.includes(mk)) chybaju.push("Metricool");
    // Bez zošita chýba hotovosť — a s ňou časť nákladov aj výplat. Mesiac,
    // ktorý sa uzavrie bez nej, vyzerá ziskovejší, než bol.
    if (!hotovostMesiace.has(mk)) chybaju.push("zošit (hotovostné platby)");
    return { mesiac: mk, chybaju };
  })();
}

export function ritualsZ(v: Pick<StavAppky, "chybajuceDoklady" | "stavHotovosti" | "zapisy">) {
  const { chybajuceDoklady, stavHotovosti, zapisy } = v;
  return (() => spocitajRitualy(new Date(), zapisy.weeks, zapisy.mesiace, chybajuceDoklady, { nacitane: zapisy.nacitane, stavDatum: stavHotovosti?.datum }).filter(mimoWorkspace))();
}

export function nezapisaneZ(v: Pick<StavAppky, "clients" | "data" | "kalNevysvetlene" | "sporneKonanie">) {
  const { clients, data, kalNevysvetlene, sporneKonanie } = v;
  const stavPolozky = stavZ(data);
  return (() => nezapisaneDoRegistra({
      leads: data.leads || [],
      menaKlientov: Object.keys(clients),
      dnes: dnesPraha(),
      zmeny: kalNevysvetlene.map((z) => ({ druh: z.druh, trener: z.trener, kedy: z.kedy })),
      sporneKonanie: sporneKonanie.map((x) => ({ klient: x.klient, trener: x.trener, zaciatok: x.zaciatok })),
      // Lievik za posledných 12 mesiacov — tie isté čísla, aké vidno
      // v Marketingu. Keby sa počítali zvlášť, appka by spochybňovala niečo
      // iné, než ukazuje.
      podiely: (() => {
        const kotva = kotvaDat(data);
        const mesiace = oknoMesiacov(data, "12m").filter((m) => !kotva.plny || m <= kotva.plny);
        const k = krokyZa(data, clients, mesiace);
        return [
          {
            nazov: "Po úvodnom klient", zo: k.uvodne, preslo: k.klienti,
            coOverit: "Over, čo appka počíta za klienta: úvodný tréning je platený, takže „má platbu“ splní každý, kto naň prišiel. Klient je ten, kto prišiel ZNOVA.",
          },
          {
            nazov: "Z dopytu klient", zo: k.dopyty, preslo: k.zDopytu,
            coOverit: "Over, či sa konvertujú DOPYTY, nie klienti — klienti z odporúčaní nemajú zapísaný dopyt a podiel potom presiahne sto percent.",
          },
        ];
      })(),
    }).map((r: ReturnType<typeof nezapisaneDoRegistra>[number]) => ({ ...r, ...stavPolozky(r.key, undefined, r.platneOd) })))();
}

export function kontrolaWebuZ(v: Pick<StavAppky, "webNaposledy" | "data">) {
  const { webNaposledy, data } = v;
  const stavPolozky = stavZ(data);
  return (() => {
    if (!webNaposledy) return [] as RegisterItem[];
    const dni = Math.floor((Date.now() - new Date(webNaposledy).getTime()) / 86400_000);
    if (!Number.isFinite(dni) || dni < 30) return [] as RegisterItem[];
    // Kľúč nesie MESIAC, nie deň: inak by sa položka po skrytí vrátila zajtra
    // s novým kľúčom a „Skryť" by vyzeralo ako pokazené.
    const key = `web|text|${dnesPraha().slice(0, 7)}`;
    return [{
      key, category: "Anomália" as const, tone: "blue" as const,
      title: `Text webu sa nečítal ${Sk.dni(dni)}`,
      detail: `Kópia webu v appke je z ${fmtDMY(webNaposledy.slice(0, 10))}. Nové články a prepísané titulky v nej nie sú, takže Jarvis o nich nevie a odpovedá zo starého. Údaje → Napojenia → „Prečítať web“ — nové adresy zo sitemapy pribudnú samé a text sa stiahne len tam, kde sa naozaj zmenil.`,
      ...stavPolozky(key),
      client: "udaje|",
      priority: 60,
    }];
  })();
}

export function dovodyZ(v: Pick<StavAppky, "clients" | "data" | "kalUdalosti">) {
  const { clients, data, kalUdalosti } = v;
  return (() => pripomienkaDovodu(
      clients,
      [...(data.packages || []), ...(data.balickyKokpit || [])],
      kalUdalosti.map((u) => ({ klient: u.klient, zaciatok: u.zaciatok, typ: u.typ, zmizlaAt: (u as { zmizlaAt?: string | null }).zmizlaAt ?? null })),
      data.anomalyAck || {},
    ))();
}

export function pripomienkyZ(v: Pick<StavAppky, "data" | "kalUdalosti" | "kalZmeny">) {
  const { data, kalUdalosti, kalZmeny } = v;
  return (() => pripomienkySlubov(
      kalUdalosti.map((u) => ({ zaciatok: u.zaciatok, klient: u.klient, typ: u.typ, nazov: u.nazov, trener: u.trener, zmizlaAt: (u as { zmizlaAt?: string | null }).zmizlaAt ?? null })),
      (data.leads || []).map((l) => ({ date: l.date, name: l.name, source: l.source, referrer: l.referrer })),
      data.anomalyAck || {},
      new Date(),
      kalZmeny,
    ))();
}

export function hodinyPolozkyZ(v: Pick<StavAppky, "clients" | "data" | "kalUdalosti" | "smsOdoslane">) {
  const { clients, data, kalUdalosti, smsOdoslane } = v;
  return (() => (smsOdoslane ? polozkyHodin(clients, kalUdalosti, data.platbyKokpit || [], data.balickyKokpit || [], smsOdoslane, data.anomalyAck || {}, undefined, data.fakturyNaDalsi, zaplateneVopredNaDalsi(data)) : []))();
}

export function registerAllZ(v: Pick<StavAppky, "data" | "dovody" | "hodinyPolozky" | "kontrolaBanky" | "kontrolaWebu" | "nezapisane" | "pripomienky" | "register" | "rituals" | "temaDna" | "zmenyMetrik">) {
  const { data, dovody, hodinyPolozky, kontrolaBanky, kontrolaWebu, nezapisane, pripomienky, register, rituals, temaDna, zmenyMetrik } = v;
  const stavPolozky = stavZ(data);
  return (() => {
    const ack = data.anomalyAck || {};
    const extra = rituals
      .filter((r) => r.splatne)
      .map((r) => ({
        key: `zapis|${r.id}`,
        category: "Zápis" as const,
        tone: (r.druh === "kvartal" || r.druh === "kontrola" ? "blue" : "orange") as "blue" | "orange",
        // Meno v titulku len pri TÝŽDENNOM zápise. Tam ho oba tréneri majú
        // každý svoje a bez mena by sa dva riadky nedali rozoznať. Mesačná
        // kontrola je Jerryho a nikto iný ju nevidí — „(Jerry)" by tam bolo
        // len šumom, ktorý nič nehovorí.
        title: r.trener && r.druh === "tyzden" ? `${r.nadpis} (${r.trener})` : r.nadpis,
        // Meno patrí aj do detailu — riadok registra kreslí DETAIL, nie titulok,
        // takže bez toho by Terezka nevidela, že tá pripomienka je jej.
        detail: `${r.trener && r.druh === "tyzden" ? `${r.nadpis} — ${r.trener}` : r.nadpis} — ${r.detail}`,
        // Bez trénera by týždenná únava svietila obom a filter by pri nej
        // neznamenal nič — Terezka by videla Jerryho zápis a naopak.
        trener: r.trener,
        ...stavPolozky(`zapis|${r.id}`),
        // Cieľ navigácie sa vezie v `client` — register nemá vlastné pole na
        // odkaz a zaviesť ho kvôli trom položkám by bolo viac kódu než úžitku.
        client: `${r.ciel.tab}|${r.ciel.sub || ""}${r.ciel.mesiac ? `|${r.ciel.mesiac}` : r.ciel.tyzden ? `|t:${r.ciel.tyzden}` : ""}`,
        priority: r.druh === "tyzden" ? 5 : r.druh === "mesiac" ? 6 : r.druh === "kontrola" ? 35 : 40,
      }));
    // Až tu, keď sú všetky zdroje pokope: „nový klient" je len konštatovanie
    // a ustúpi úlohám o tom istom človeku (SMS, chýbajúci dopyt). Kontext
    // o nepotvrdenom klientovi je v Klientoch, nie v treťom riadku notifikácií.
    // Téma dňa — Jerryho, úplne dole (priorita 90), modrá, informatívna.
    // Kľúč nesie DEŇ, takže „Skryť" ju umlčí len na dnes a zajtra príde nová.
    const temaPolozka = temaDna ? [{
      key: `tema|${dnesPraha()}`,
      category: "Zápis" as const,
      tone: "blue" as const,
      title: "🎥 Téma na hovorené video",
      // Samotná téma ide do DETAILU — riadok registra kreslí detail, nie
      // titulok, takže v titulku ju Jerry nevidel (4. 9. 2026).
      detail: `${temaDna.tema}${temaDna.druh ? ` 🎬 Pred kamerou maj hotové dve vety — otvorenie: ${OTVORENIE_PODLA_DRUHU[temaDna.druh]} A zavretie: ${ZAVER_PODLA_DRUHU[temaDna.druh]}` : ""} · zdroj: ${temaDna.odkial}. Nemusíš to nakrútiť — je to inšpirácia na deň, keď máš čas a priestor.`,
      trener: "Jerry",
      priority: 90,
      ...stavPolozky(`tema|${dnesPraha()}`),
    }] : [];
    return odstranDuplicity(
      [...extra, ...nezapisane, ...kontrolaBanky, ...zmenyMetrik, ...kontrolaWebu, ...pripomienky, ...dovody, ...register, ...hodinyPolozky, ...temaPolozka],
    ).sort((a, b) => a.priority - b.priority);
  })();
}

export function krokyZamkuZ(v: Pick<StavAppky, "bankaNaPotvrdenie" | "bankaPohyby" | "bankaSumy" | "btcBezDokladu" | "btcNakupy" | "btcNenacitane" | "btcParovanie" | "clients" | "data" | "fakturyMesiaca" | "fakturyNepotvrdene" | "fakturyNezaradene" | "hotovostMesiace" | "hotovostPosledny" | "kanalyMesiace" | "registerAll" | "stavHotovosti" | "zapisy" | "zositOtazky">) {
  const { bankaNaPotvrdenie, bankaPohyby, bankaSumy, btcBezDokladu, btcNakupy, btcNenacitane, btcParovanie, clients, data, fakturyMesiaca, fakturyNepotvrdene, fakturyNezaradene, hotovostMesiace, hotovostPosledny, kanalyMesiace, registerAll, stavHotovosti, zapisy, zositOtazky } = v;
  return ((mk: string): KrokUzavierky[] => {
    const z = zapisy.mesiace?.[mk];
    /**
     * OTÁZKY MESIACA SÚ ZODPOVEDANÉ, AŽ KEĎ ODPOVEDALI OBAJA.
     *
     * Jerry, 8. 10. 2026: „dáva mi to ponuku uzamknutia mesiaca — ako mi to
     * môže ponúkať, pokiaľ Terezka daný mesiac svojimi slovami nepopísala?"
     * Krok sa dovtedy odškrtol od PRVEJ odpovede, takže Jerryho štyri vety
     * zavreli mesiac aj za ňu. Odpovede sú pritom po ľuďoch
     * (`<otázka>__jerry`, `<otázka>__terezka`) — stačilo ich spočítať zvlášť.
     */
    // Od 11/2026 každý zodpovie všetky svoje otázky („nič" je jeden klik).
    const chybaju = (["jerry", "terezka"] as const)
      .filter((kto) => chybajuOdpovede(mk, kto, z?.answers, zapisy.mesiace?.[predoslyMesiac(mk)]?.answers).length > 0);
    const odpovedane = Object.values(z?.answers || {}).filter((v) => String(v).trim()).length;
    const nevybavene = registerAll.filter((r) => r.key.includes(mk) && !r.acked && r.category !== "Zápis");
    /**
     * Kto mal v tomto mesiaci úvodný tréning a nemá zapísaný zdroj.
     *
     * Zdroj sa plní SÁM z dopytov: zapíšeš dopyt so zdrojom, a keď z človeka
     * bude klient, appka mu ho doplní. Za apríl–júl 2026 to vyšlo na sto
     * percent, takže tento krok bude väčšinou hneď odškrtnutý.
     *
     * Zmysel má pre ten jeden prípad, ktorý prekĺzne: človek, čo prišiel bez
     * zapísaného dopytu (Zuzana Spoligova, úvodný v auguste). Bez tejto
     * kontroly sa o ňom nedozvieš nikdy — v marketingu proste ticho spadne
     * do „nevyplnené" a skreslí porovnanie zdrojov.
     *
     * Anamnéza tu ZÁMERNE nie je podmienkou. Bola jednorazovým dobehnutím
     * histórie (46 zo 47 v auguste 2026); ako mesačný rituál by pridala prácu
     * za informáciu, ktorú appka už má.
     */
    const bezZdroja = (() => {
      const uvodniVMesiaci = new Set(
        data.sessions
          .filter((s) => s.sessionType === "UVODNE" && s.date.slice(0, 7) === mk)
          .map((s) => s.client),
      );
      const mena = Object.values(clients).map((c) => c.name);
      const chyba: string[] = [];
      for (const meno of uvodniVMesiaci) {
        const kanonicke = najdiKlienta(mena, meno);
        const c = kanonicke ? clients[kanonicke] : undefined;
        // Kto v Klientoch vôbec nie je (jednorazový úvodný), zdroj mať nemôže —
        // hlásiť ho by bola otrava bez akcie.
        if (c && !c.zdroj) chyba.push(c.name);
      }
      return chyba.sort((a, b) => a.localeCompare(b, "sk"));
    })();
    return [
      // Krok „PTminder" je od 28. 10. 2026 preč (Jerry: „odstrániť import,
      // tlačidlá, porovnávania a krok uzávierky — môžeš už teraz, import spravím
      // cez teba"). Posledný export za október nahrá Claude, nie uzávierka.
      // Krok „Výpis z Fio" je od 29. 10. 2026 preč (Jerry: „zatrieďovanie
      // robiť na týždennej báze… a potom to odstráň z uzávierky"). Banka sa
      // sťahuje sama každú noc, výdavky sa potvrdzujú v Kontrole peňazí.
      // Zamknutie to stráži ďalej — viď `prekazkyZamku`.
      {
        id: "zosit",
        label: "Zošit (hotovosť)",
        ...(() => {
          const posl = hotovostPosledny[mk];
          const otazok = zositOtazky ? zositOtazky[mk] || 0 : 0;
          const kedy = posl ? `posledný zápis ${Number(posl.slice(8, 10))}. ${Number(posl.slice(5, 7))}.` : "";
          const problemy = [
            hotovostMesiace.has(mk) ? "" : "za mesiac nie je zapísaný ani riadok — zapíš zošit v Kontrole peňazí",
            otazok ? `${otazok} ${otazok === 1 ? "otázka" : otazok < 5 ? "otázky" : "otázok"} na zdvojenie čaká` : "",
            zositOtazky === null ? "otázky na zdvojenie sa nedali overiť" : "",
          ].filter(Boolean);
          return {
            hotovo: problemy.length === 0,
            detail: problemy.length ? [kedy, ...problemy].filter(Boolean).join(" · ") : `zapísaný, ${kedy} — skontroluj, či je to koniec mesiaca`,
          };
        })(),
        tab: "workspace",
        sub: "kontroly",
      },
      {
        // Platby a hodiny (Jerry, 26. 12. 2026) — pravidlá v `kontrolaMesiaca.ts`.
        id: "platbyHodiny",
        label: "Platby a hodiny",
        ...(() => {
          const n = nalezyMesiaca(mk, { clients, dlhy: data.dlhy, platbyBezBalicka: data.platbyBezBalicka, chybajucePlatby: data.chybajucePlatby, dvePlatby: data.dvePlatby, acks: data.anomalyAck || {} });
          const druhy = (Object.keys(NAZOV_NALEZU) as (keyof typeof NAZOV_NALEZU)[])
            .map((d) => ({ d, mena: [...new Set(n.filter((x) => x.druh === d).map((x) => x.klient))] })).filter((x) => x.mena.length);
          return {
            hotovo: n.length === 0,
            detail: mk < KONTROLA_MESIACA_OD ? "kontroluje sa od decembra 2026"
              : n.length ? druhy.map((x) => `${NAZOV_NALEZU[x.d].toLowerCase()}: ${x.mena.join(", ")}`).join(" · ")
                : "každý balíček má platbu a hodiny sedia",
          };
        })(),
        tab: "workspace",
        sub: "platby",
      },
      {
        // Alza a nákupy bitcoinom (Jerry, 9. 10. 2026): faktúry nahrané,
        // spárované s platbami bitcoinom a položky rozdelené. Kto v mesiaci
        // bitcoinom nenakupoval a nemá faktúru, má krok hotový sám.
        id: "alza",
        label: "Alza a nákupy bitcoinom",
        ...(() => {
          /**
           * „BEZ FAKTÚRY" SA MUSÍ PÝTAŤ TO ISTÉ, ČO KARTA POD KROKOM.
           *
           * Jerry, 11. 10. 2026: „prečo Alza ukazuje, že nie je hotová?" —
           * krok hlásil 4 platby bez faktúry a karta o pár centimetrov nižšie
           * tvrdila „každá platba z peňaženky má svoj doklad". Dve protichodné
           * tvrdenia o tej istej veci, lebo každé stálo na inej definícii:
           * karta sa pýta, či má platba záznam v `btc_parovanie` (ručný pár
           * alebo „súkromné"), krok sa pozeral len na výsledok automatiky.
           *
           * Odteraz obe: bez faktúry je tá, ktorú automat nespároval A ktorá
           * nemá ani ručné rozhodnutie. Pri rozpore je vždy lepšie pýtať sa
           * raz než zmierovať dve odpovede.
           */
          const bez = btcBezDokladu.filter(
            (p) => String(p.datum).slice(0, 7) === mk && !(btcParovanie[String(p.id)] || []).length,
          ).length;
          const nez = fakturyNezaradene[mk] || 0;
          /**
           * ČO NEVIEM, NEHLÁSIM AKO HOTOVÉ (Jerry, 9. 10. 2026: „nahral som
           * 1 faktúru, aj to som ju nepotvrdil, a ukazuje mi, že je všetko
           * hotové"). Krok počítal len to, čo je V DATABÁZE — a rozpísaná,
           * nepotvrdená faktúra tam nie je. Tri ticha, ktoré sa tvárili ako
           * poriadok:
           *   • rozpis čaká na potvrdenie (sessionStorage `psb-alza-caka`),
           *   • bitcoinová kniha sa nenačítala, takže niet s čím porovnávať,
           *   • za mesiac nie je ANI faktúra, ani platba — to nie je „spárované".
           */
          const caka = (() => {
            try {
              const x = JSON.parse(localStorage.getItem(ALZA_CAKA) || "null") as { mesiac?: string; faktury?: unknown[] } | null;
              return x && x.mesiac === mk && Array.isArray(x.faktury) ? x.faktury.length : 0;
            } catch { return 0; }
          })();
          const nepotvrdenych = fakturyNepotvrdene[mk] || 0;
          const knihaChyba = btcNenacitane || Object.keys(btcNakupy).length === 0;
          const platiebVMesiaci = (btcNakupy[mk] || []).length;
          const nic = platiebVMesiaci === 0 && !fakturyMesiaca[mk];
          const problemy = [
            caka ? `${caka} ${caka === 1 ? "faktúra čaká" : caka < 5 ? "faktúry čakajú" : "faktúr čaká"} na potvrdenie` : "",
            bez ? `${bez} ${bez === 1 ? "platba" : bez < 5 ? "platby" : "platieb"} bitcoinom bez faktúry` : "",
            nez ? `${nez} ${nez === 1 ? "položka" : nez < 5 ? "položky" : "položiek"} bez kategórie` : "",
            // Potvrdenie je Jerryho „mám to vybavené" — bez neho krok nie je
            // hotový, aj keby všetko malo kategóriu.
            !nez && nepotvrdenych ? `${nepotvrdenych} ${nepotvrdenych === 1 ? "doklad čaká" : nepotvrdenych < 5 ? "doklady čakajú" : "dokladov čaká"} na potvrdenie` : "",
            knihaChyba ? "bitcoinová kniha sa nenačítala — neviem to posúdiť" : "",
          ].filter(Boolean);
          return {
            hotovo: problemy.length === 0 && !nic,
            detail: problemy.length ? problemy.join(" · ")
              : nic ? "za tento mesiac nie je faktúra ani platba bitcoinom"
                : "faktúry spárované, rozdelené a vybavené",
          };
        })(),
      },
      {
        id: "metricool",
        label: "Metricool",
        hotovo: MKT_MESACNE.some((r) => r.m === mk) || kanalyMesiace.includes(mk),
        detail: MKT_MESACNE.some((r) => r.m === mk) || kanalyMesiace.includes(mk) ? "nahratý" : "chýba — stiahni z Metricoolu",
        tab: "workspace",
        sub: "uzavierka",
      },
      {
        id: "zdroje",
        label: "Odkiaľ prišli",
        hotovo: bezZdroja.length === 0,
        detail: bezZdroja.length === 0
          ? "všetci úvodní majú zdroj"
          : `${bezZdroja.length}× chýba zdroj: ${bezZdroja.slice(0, 4).join(", ")}${bezZdroja.length > 4 ? "…" : ""}`,
        tab: "tracker",
        sub: "klienti",
        focus: bezZdroja.length ? { skupina: { label: `Úvodný ${mk} bez zdroja`, mena: bezZdroja }, nonce: Date.now() } : undefined,
      },
      {
        id: "otazky",
        label: "Otázky mesiaca",
        hotovo: chybaju.length === 0,
        detail: chybaju.length === 0
          ? `${odpovedane} zodpovedaných — obaja`
          : odpovedane > 0
            ? `${odpovedane} zodpovedaných · čaká sa na ${chybaju.map((x) => `${x === "jerry" ? "Jerryho" : "Terezku"} — ${x === "jerry" ? "Jerry" : "Terezka"}: ${chybajuOdpovede(mk, x, z?.answers, zapisy.mesiace?.[predoslyMesiac(mk)]?.answers).join("; ")}`).join(" a ")}`
            : "žiadna odpoveď",
        // Otázky mesiaca žijú vo Výsledky → Mesačné, nie v Peniazoch. Prvá
        // verzia mierila na tabuľku tržieb: správna obrazovka na pohľad, ale
        // nie tá, kde sa odpovedá. Focus riadok rozbalí a doskroluje k otázkam.
        tab: "vysledky",
        sub: "mesacne",
        focus: { month: mk, nonce: Date.now() },
      },
      {
        // Stav hotovosti k uzávierke. Zošit hovorí, čo cez obálku pretieklo;
        // toto hovorí, čo v nej zostalo — a bez toho sa nedá povedať, koľko
        // firma naozaj má. Účet sa doplní sám z výpisu, bitcoin z druhej
        // appky; hotovosť je jediné číslo, ktoré musí opísať človek.
        id: "hotovostStav",
        label: "Stav hotovosti",
        hotovo: stavHotovostiHotovy(stavHotovosti?.datum, mk),
        detail: stavHotovosti
          ? (stavHotovostiHotovy(stavHotovosti.datum, mk)
              ? `${Math.round(stavHotovosti.hotovost).toLocaleString("cs-CZ")} Kč k ${fmtDMY(stavHotovosti.datum)}`
              : `naposledy ${fmtDMY(stavHotovosti.datum)} — prepíš na koniec mesiaca`)
          : "nezapísaný — spočítaj obálku",
        tab: "vzas",
        sub: "cashflow",
      },
      {
        id: "upozornenia",
        label: "Upozornenia mesiaca",
        hotovo: nevybavene.length === 0,
        detail: nevybavene.length
          ? nevybavene.map((r) => r.title).join(" · ")
          : "všetky vysvetlené",
        // Kam viesť: tam, kde sa TO KONKRÉTNE upozornenie rieši, nie na
        // dashboard. Každá položka registra si svoj cieľ nesie v `client`
        // (napr. „udaje|" pri platbe bez faktúry); klik na dashboard človeka
        // len vysypal medzi dvadsať iných riadkov a hľadal si to sám.
        ...(() => {
          const c = nevybavene[0]?.client || "";
          const [t, sub] = c.includes("|") ? c.split("|") : ["", ""];
          return t ? { tab: t, sub: sub || undefined } : { tab: "dashboard" };
        })(),
      },
    ];
  });
}

export function prekazkyZamkuZ(v: Pick<StavAppky, "bankaNaPotvrdenie" | "bankaNaPotvrdenieKto" | "bankaSumy" | "krokyZamku" | "registerAll">) {
  const { bankaNaPotvrdenie, bankaNaPotvrdenieKto, bankaSumy, krokyZamku, registerAll } = v;
  return ((mk: string, preJarvisa = false): string[] => {
    const out: string[] = [];
    for (const kr of krokyZamku(mk)) {
      if (kr.hotovo) continue;
      if (kr.id === "upozornenia") continue; // vypíšu sa nižšie menom aj s kľúčom
      out.push(`${kr.label}: ${kr.detail}`);
    }
    // Nevybavené upozornenia za ten mesiac — MENOM, nie počtom.
    //
    // Prvá verzia hlásila „2 nevysvetlené upozornenia" a Jarvis sa musel pýtať,
    // ktoré to sú. Vedieť to mal: register má v kontexte celý. Lenže počet
    // sa z neho spätne odvodiť nedá, a tak hádal. Čo appka už spočítala,
    // nemá nikoho nútiť odvodzovať znova.
    //
    // Pripomienka na uzávierku sa vynecháva — jej kľúč tiež obsahuje mesiac,
    // takže sa počítala druhýkrát pod iným menom hneď vedľa „nie sú
    // zodpovedané otázky mesiaca".
    const nevybavene = registerAll.filter((r) => r.key.includes(mk) && !r.acked && r.category !== "Zápis");
    for (const r of nevybavene) out.push(`nevysvetlené upozornenie „${r.title}"${preJarvisa ? ` (key: ${r.key})` : ""}`);
    // Zamknutý mesiac sa už nedá potvrdiť — nepotvrdené výdavky by v ňom
    // ostali navždy. Nie je to krok uzávierky (robia sa týždenne), len stráž.
    if (bankaNaPotvrdenie[mk]) out.push(`Na potvrdenie: ${Sk.vydavky(bankaNaPotvrdenie[mk])} (Workspace → Kontrola peňazí)${bankaNaPotvrdenieKto[mk]?.length ? ` — ${bankaNaPotvrdenieKto[mk].join("; ")}` : ""}`);
    if (!bankaSumy[mk]) out.push("za mesiac nie je stiahnutý výpis z Fio");
    return out;
  });
}

export function uzavierkaPreAiZ(v: Pick<StavAppky, "data" | "krokyZamku" | "prekazkyZamku" | "zamknuteMesiace">) {
  const { data, krokyZamku, prekazkyZamku, zamknuteMesiace } = v;
  return (() => {
    const mk = kotvaDat(data).plny;
    if (!mk) return undefined;
    const kroky = krokyZamku(mk).map((k) => ({ id: k.id, label: k.label, hotovo: k.hotovo, detail: k.detail }));
    return { mesiac: mk, zamknuty: zamknuteMesiace.includes(mk), kroky, prekazky: prekazkyZamku(mk, true) };
  })();
}

export function frontyZ(v: Pick<StavAppky, "balickyRiadky" | "buduceTreningy" | "clients" | "data" | "kalUdalosti">) {
  const { balickyRiadky, buduceTreningy, clients, data, kalUdalosti } = v;
  return (() => {
    const evidencia = balickyRiadky.map(balicekPreOs);
    const treneri: Record<string, string> = {};
    for (const [meno, c] of Object.entries(clients)) treneri[meno] = c.primaryTrainer || "";
    /** Zdroj osi času — ten istý, aký používa profil klienta. */
    const ZDROJ_OSI = {
      sessions: data.sessions as never,
      payments: data.payments as never,
      packages: (data.packages || []) as never,
      services: (data.services || []) as never,
      poplatky: (data.poplatky || []) as never,
      nezaplateneKokpit: data.nezaplateneKokpit || [],
      bezHodin: data.bezHodin, platbyKokpit: data.platbyKokpit,
      treningyZdarma: (data.treningyZdarma || []) as never,
      // Odpovede „koľko hodín pridalo doplnenie" — bez nich appka v tom
      // období nepočíta dlh (viď migráciu 0085).
      doplneniaHodiny: data.doplneniaHodiny || {},
      druhyTreningov: data.druhyTreningov || {},
      // Skutočné hodiny minulých členstiev z PTmindera — nie z názvu.
      historia: (data.historiaBalickov || []) as never,
      acks: data.anomalyAck,
      balicky: evidencia as never,
      kalUdalosti: (kalUdalosti || []) as never,
    };
    return {
      platnost: zostavaPoPlatnosti(Object.values(clients), undefined, [...(kalUdalosti || []), ...(buduceTreningy || [])]),
      bezBalicka: bezAktivnehoBalicka(
        Object.values(clients), evidencia, treningyZObochZdrojov(data.sessions, kalUdalosti || [], buduceTreningy), undefined,
        (meno) => vMinuseKlienta(meno, ZDROJ_OSI, clients[meno]?.packageTotal > 0 ? clients[meno].packageRemaining : null),
      ),
      // Jedno pravidlo „zaplatený" — dlžníci sú len zoskupený `data.dlhy`.
      dlznici: spocitajDlznikov(data.dlhy, treneri, undefined, platiteliaZOverridov(data.clientOverrides)),
    };
  })();
}

/** Bitcoinová kniha tak, ako ju App drží v stave (z `/api/btc-reserve`). */
export type BtcKniha = {
  vyplaty: { datum: string; sats: number; czk: number | null; poznamka?: string; kto?: string }[];
  nakupy: { datum: string; sats: number; czk: number | null; poznamka?: string }[];
  cielSats: number | null;
};

/**
 * Jarvisov kontext zo stavu appky — JEDNO volanie `buildAiContext` pre
 * prehliadač (App) aj server (`jarvisKontext.server.ts`).
 */
export function aiKontextZ(v: {
  data: PSBData; clients: Record<string, ClientAgg>; sixM: SixMRow[]; capacity: CapacityRow[];
  registerAll: RegisterItem[]; kalUdalosti: KalUdalost[]; kalZmeny: KalZmena[];
  uzavierkaPreAi: ReturnType<typeof uzavierkaPreAiZ>;
  btcCelkom: number | null; ucetStav: { suma: number; datum: string } | null; hotovostStav: { suma: number; datum: string } | null;
  btcKurz: { kurz: number | null; kedy: string | null }; btcPlatby: BtcKnihaPlatba[]; btcKniha: BtcKniha;
  dochadzka: StavAppky["dochadzka"]; platbyCakaju: number; fronty: ReturnType<typeof frontyZ>;
}) {
  const { data, clients, sixM, capacity, registerAll, kalUdalosti, kalZmeny, uzavierkaPreAi, btcCelkom, ucetStav, hotovostStav, btcKurz, btcPlatby, btcKniha, dochadzka, platbyCakaju, fronty } = v;
  return buildAiContext(data, clients, sixM, capacity, registerAll, { udalosti: kalUdalosti, zmeny: kalZmeny }, uzavierkaPreAi,
      // Rezerva sa počíta v lib/psb/rezerva.ts — tým istým výpočtom ako
      // dlaždica na Kokpite. Dve odpovede na to isté číslo boli 16. 8. reálny
      // stav appky a tá horšia znela istejšie.
      spocitajRezervu({ btcCzk: btcCelkom, ucet: ucetStav, hotovost: hotovostStav, rezervnyUcet: stavRezervnehoUctu(data.rezervaPrevody || []), bePriem: breakEvenPriemer().bePriem }),
      // Bitcoin po klientoch — ten istý výpočet, aký kŕmi kartu klienta.
      {
        kurzCzkZaBtc: btcKurz.kurz, kurzKedy: btcKurz.kedy,
        klienti: btcPodlaKlientov(btcPlatby, btcKurz.kurz, Object.keys(clients)),
        platby: btcPlatbyJednotlivo(btcPlatby, btcKurz.kurz, Object.keys(clients)),
        vyplaty: btcKniha.vyplaty, nakupy: btcKniha.nakupy, cielSats: btcKniha.cielSats,
      },
      dochadzka, null, null, { porovnanie: null, cakaju: platbyCakaju },
      // Tie isté dve fronty, aké ukazuje Workspace — hotové, nie na dopočítanie.
      fronty);
}
