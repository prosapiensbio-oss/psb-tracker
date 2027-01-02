import { chybajuOdpovede, nazovOdpovede, predoslyMesiac } from "../../lib/psb/otazkyMesiaca";
import { zruseneZaMesiac } from "../../lib/psb/zruseneTreningy";
import { mzdoveHodiny } from "../../lib/psb/mzdoveHodiny";
import { jeNehmotny } from "../../lib/psb/fakturaRiadky";
import { oznam, pocuvaj } from "../../lib/psb/obnovaSignal";
import type { SporneKonanie } from "../../lib/psb/sporneKonanie";
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { nazovFazy } from "../../lib/psb/mapaCyklu";
import { mzdaZaskoku } from "../../lib/psb/zaskok";
import { breakEvenRad, PNL, pnlCalc, SPOLOCNE, VZAS_MONTHS, PRVY_MESIAC_OTAZOK, PRVY_MESIAC_Z_FIO, vzasVerzia, nastavBtcVyplaty, nastavHodinyNavyse, nastavHodinyZTrackera, nastavJarekZTrackera, nastavMatyasZTrackera, nastavNakladyZFio, nastavPnlOverrides, nastavPrijmyZTrackera, nastavRucnePrijmy, nastavVyplaty, nastavZdrojDlhu, nastavZmenyKategorii, nazovKategorie, pnlHodnota, pnlOverridesNaUlozenie } from "../../lib/psb/vzas";
import { cakaNaPotvrdenie, patriDoFiltra } from "../../lib/psb/filtrePohybov";
import type { ExtraReportu, MesiacReportu } from "../../lib/psb/mesacnyReport";
import { hodnotaKlienta, koncentracia, obnovaBalickov, odchody, prezitie100, prveTreningy, retencia6 } from "../../lib/psb/metrikyKlientov";
import { jeVratenieVydavku, prijemDoPnl } from "../../lib/psb/kategoriePrijmov";
import { platnySplit, rozdelPohyb, PRIJEM, type PohybSplits, type SplitCiast } from "../../lib/psb/pohybSplit";
import { PRESUN, REZERVA_FIRMY } from "../../lib/psb/fio";
import { ALZA_CAKA } from "./AlzaUzavierka";
import { dokladyPreBtcPlatbu, platiebPodlaDni } from "../../lib/psb/btcSparovanie";
import { OTVORENIE_PODLA_DRUHU, ZAVER_PODLA_DRUHU, type TemaDruh } from "../../lib/psb/temaDna";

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
} from "../../lib/psb/client";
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
} from "../../lib/psb/compute";
import type { BtcKnihaPlatba, RegisterItem } from "../../lib/psb/compute";
import { btcPlatbyJednotlivo, btcPodlaKlientov } from "../../lib/psb/btcKontrola";
import { polozkaZastaranaBanka, polozkyBtcNesedi } from "../../lib/psb/penazneNotifikacie";
import { polozkyDochadzky, type DataDochadzky, type UdalostDochadzky } from "../../lib/psb/mojaDochadzka";
import { polozkyHodin } from "../../lib/psb/notifikaciaHodin";
import { breakEvenPriemer, spocitajRezervu } from "../../lib/psb/rezerva";
import { odlozeneOd, stavRezervnehoUctu } from "../../lib/psb/rezervaOdlozenie";
import { BetaPruh } from "./BetaPruh";
import { Workspace } from "./Workspace";
import type { FakturaPredvolba } from "./VydaneFaktury";
import { UDALOST_NAVRHU, type FakturaNavrh } from "../../lib/psb/fakturaNavrh";
import { Prechod } from "./Prechod";
import { buildAiContext } from "../../lib/psb/aiContext";
import { aiKontextZ, chybajuceDokladyZ, dovodyZ, frontyZ, hodinyPolozkyZ, kontrolaBankyZ, kontrolaWebuZ, krokyZamkuZ, nezapisaneZ, prekazkyZamkuZ, pripomienkyZ, registerAllZ, registerZ, ritualsZ, uzavierkaPreAiZ, zmenyMetrikZ, type KrokUzavierky, type BalicekRiadok } from "../../lib/psb/stavAppky";
import { spocitajPeniazeZFio, type FaPol, type FioOdpoved } from "../../lib/psb/peniazeZFio";
import { bezAktivnehoBalicka, treningyZObochZdrojov, vMinuseKlienta } from "../../lib/psb/bezBalicka";
import { dlznici as spocitajDlznikov } from "../../lib/psb/dlznici";
import { platiteliaZOverridov } from "../../lib/psb/platiZa";
import { zostavaPoPlatnosti } from "../../lib/psb/platnostZostatok";

/** Riadky z `/api/balicky` a `/api/platby`, ktoré kŕmia fronty Workspace. */
type PlatbaRiadok = { klient: string; datum: string; suma_czk: number; zrusene_at: string | null; vopred?: number | null };
import { Assistant, useAssistantChat } from "./Assistant";
import { REKLAMA_AGENT } from "./ReklamaDozor";
import { JarvisOkno } from "./JarvisOkno";
import { fmtDMY, monthLabel, normName } from "../../lib/psb/format";
import { barterovePredaje } from "../../lib/psb/barter";
import { balicekPreOs } from "../../lib/psb/klientOsCasu";
import { ObdobieCtx } from "../../lib/psb/obdobie";
import { jeBeta } from "../../lib/psb/beta";
import { C, S, mix, tab } from "../../lib/psb/theme";
import type { ClientOverride, PSBData } from "../../lib/psb/types";
import { EMPTY_DATA } from "../../lib/psb/types";
import type { IngestResult } from "../../lib/psb/db.server";
import { Icon, KostraObrazovky } from "./ui";
import { PosuvnyRad } from "./PosuvnyRad";
import { Login } from "./Login";
import { Dashboard } from "./Dashboard";
import { Treningy } from "./Treningy";
import { Klienti } from "./Klienti";
import { Marketing } from "./Marketing";
import { VYSLEDKY_LISTY, Vysledky, Vzas } from "./Vzas";
import { Kalendar, type KalUdalost, type Zmena as KalZmena } from "./Kalendar";
import { terezkinoRano } from "./JarvisDnes";
import { krokyZa, oknoMesiacov } from "./MarketingLievik";
import { tokyKlientov } from "./Fluktuacia";
import { VYCHODZIA_TEMA } from "./ThemeSwitch";
import { Udaje } from "./Udaje";
import { CAS_BUILDU, verziaServera } from "../../lib/psb/verzia";
import { HladanieKlienta } from "./Hladanie";
import { pocetCakajucich, ZapisButton } from "./Zapis";
import { MobilNavigacia } from "./MobilNavigacia";
import { useMobilRozlozenie } from "./useMobilRozlozenie";
import { mimoWorkspace, ritualy as spocitajRitualy, stavHotovostiHotovy } from "../../lib/psb/rituals";
import { jeKontrolaPenazi, jeReklamaDozoru, klucSuhrnuReklam } from "../../lib/psb/kontrolaPenazi";
import { trenerZPrihlasenia } from "../../lib/psb/workspaceKarty";
import { nastavRozpis, pridajDoRozpisu, type PohybZaBunku } from "../../lib/psb/rozpis";
import { chybajuceNaklady, dvojiteZapisy, nesediSPravidlom, nezhodyPrijmov, nezhodySExcelom, zastaranaBanka, citajUkoncene, UKONCENE_KLUC, type BankovyMesiac, type NesediSPravidlom, type Pohyb, type PravidloNaKontrolu, type UkoncenyNaklad } from "../../lib/psb/kontrolaNakladov";
import { KANALY, MKT_MESACNE, MKT_TOP, nastavIgPrispevky, nastavMarketingZImportu, nastavWebZImportu, nastavAdsZImportu, nastavWebStranky, nastavWebRychlost, nastavKanaly } from "../../lib/psb/marketing";
import { dnesPraha, terazPraha } from "../../lib/psb/cas";
import { UDALOST_DO_EDITORA } from "../../lib/psb/doEditora";
import { mozeDopredu, mozeSpat, posun, pridaj, tu, zacni, type Stopa } from "../../lib/psb/stopaPohybu";
import * as Sk from "../../lib/psb/sklonovanie";

export type Actions = {
  /** Vráti `false`, keď zápis na serveri neprešiel — obrazovka to nesmie zamlčať. */
  setOverride: (name: string, key: keyof ClientOverride, value: unknown) => Promise<boolean>;
  ackAnomaly: (key: string, note: string, ack?: boolean) => void;
  /** Presné meno a ručný stav klienta, ako je teraz zapísaný. `null` = takého nepoznáme. */
  stavKlienta: (name: string) => { meno: string; status: string } | null;
  /** Otvorí vo Workspace faktúru na ďalší balíček predvyplnenú pre klienta. */
  fakturaNaDalsi: (meno: string) => void;
  ingest: (files: { filename: string; text: string }[]) => Promise<IngestResult[]>;
  refresh: () => Promise<void>;
  /**
   * Prepočítaj všetko okolo peňazí. Volá ho každý, kto zapísal pohyb,
   * faktúru, platbu, balíček, stav hotovosti alebo zámok mesiaca —
   * `refresh()` na to nestačí, ten sťahuje iba /api/data.
   */
  prepocitajPeniaze: () => void;
  /** Tvrdé obnovenie kalendára: stiahne ho teraz a prepočíta zostatky. */
  obnovKalendar: () => Promise<void>;
  /**
   * Zapíše do Kalendára, že sa tréning nekonal — z ktorejkoľvek obrazovky.
   *
   * Jerry, 17. 8. 2026: „keď napíšem, že Josef nepríde na jednom mieste, bude
   * o tom vedieť aj druhé miesto." Bez tohto sa odpoveď v notifikácii ukladala
   * ako poznámka a Kalendár o nej nevedel — a naopak. Toto je ten jeden zápis,
   * ktorý vidia obe strany: notifikácie stíchnu, Kalendár má záznam aj dôvod.
   */
  zapisZrusenie: (klient: string, datum: string, poznamka: string) => Promise<void>;
  /** Priradí názov z kalendára klientovi (alebo typu) — potvrdenie návrhu z notifikácie. */
  mapujKalendar: (nazov: string, trener: string, typ: string, klient: string | null) => Promise<void>;
  /**
   * Dopíše klientovi hodiny ako ručný balíček — z ktorejkoľvek obrazovky.
   *
   * Jerry, 28. 9. 2026 pri končiacej platnosti: „daj do notifikácií rovno
   * možnosť namiesto pýtania sa." Notifikácia, ktorá vymenuje, čo sa dá
   * urobiť, a potom pošle človeka urobiť to inam, je polovičná odpoveď.
   */
  dopisHodiny: (klient: string, nazov: string, hodiny: number, platnostOd: string, poznamka: string) => Promise<boolean>;
};

// Deep-link from Dashboard click-throughs: focus one week (Tréningy → Prehľad) or one month (Financie → Zárobky).
/** Jeden krok mesačnej uzávierky. */
export type { KrokUzavierky } from "../../lib/psb/stavAppky";

export type NavFocus = {
  week?: string; month?: string; client?: string; trainer?: string; nonce?: number;
  /** Kategória v P&L („fixne.prevadzka.najom") — upozornenie o chýbajúcom
   *  nájme má otvoriť TEN riadok, nie tabuľku so štyridsiatimi. */
  kategoria?: string;
  /** Klik na dlaždicu, ktorá hovorí o SKUPINE ľudí (napr. „11 odmlčaných“),
   *  otvorí Klientov len s nimi. Predtým doviedol na zoznam všetkých a človek
   *  si tých jedenásť musel nájsť sám — čo je presne tá práca, ktorú mala
   *  dlaždica ušetriť. */
  skupina?: { label: string; mena: string[] };
  /** Prepínač, ktorý sa má na cieľovej obrazovke rovno zapnúť. Notifikácia
   *  „Dopyty bez odpovede prečo" hovorí o prepínači „len nevyriešené" — a
   *  doviesť človeka k zoznamu, kde si ho musí zapnúť sám, je polovičná
   *  práca (Terezka, 22. 8. 2026). */
  filter?: string;
  /**
   * Konkrétny slot v Mape nákupného cyklu.
   *
   * Doviesť človeka na mapu a nechať ho hľadať bunku, z ktorej pred piatimi
   * minútami odišiel, je polovičná práca — presne tá, ktorú má preklik ušetriť.
   * `napadId` je nepovinné: keď ho vieme (Jarvis práve príspevok založil),
   * otvorí sa priamo ten, inak sa otvorí prázdny slot mesiaca a fázy.
   */
  slot?: { mesiac: string; faza: number; napadId?: string };
  /**
   * Na ktorú kartu Kalendára zrolovať. „zmeny" (východisková) = Zmeny
   * v kalendári, „nezname" = Nové názvy v kalendári.
   *
   * Jerry, 3. 9. 2026: klik na „N udalostí appka nepozná" ho prekliklo na
   * Zmeny v kalendári, hoci potreboval Nové názvy — dve rôzne karty, dovtedy
   * oba prekliky viedli na tú istú.
   */
  sekcia?: "zmeny" | "nezname" | "terminy";
  /**
   * Predvyplnenie Ponuky termínov (naplánovaná ponuka úvodnej lekcie,
   * 26. 11. 2026). Zámerne NIE `client`: ten navigate presmeruje na profil.
   */
  ponuka?: { klient: string; uvodny: boolean };
};

// Five top-level areas, each answering a different question, left to right as a
// story: what is happening now → the work → where the next client comes from →
// the money → how it is going against the plan. Marketing and Výsledky used to
// live inside Tracker and VZAS; both answer questions their host did not.
/** Druhá appka — bitcoinová evidencia. Kokpit z nej už ťahá rezervu
 *  (podpísaným odkazom cez /api/btc-reserve); táto konštanta je to isté
 *  miesto pre ľudí. */
export const BTC_APP = "https://btc.prosapiensbio.workers.dev";

const TABS = [
  // ── Šesť záložiek namiesto ôsmich (Jerry, 10. 8. 2026) ────────────────────
  //
  // Triedené podľa toho, ako často tam človek chodí, nie podľa oblastí:
  // denne Kokpit a Kalendár, týždenne Klienti, mesačne Peniaze a Mesiac.
  //
  // Vnútorné `id` zostávajú NEZMENENÉ, hoci sa nápisy menia. Visia na nich
  // adresy (#vzas/pnl), cieľové odkazy v registri, Jarvisove ⟦odkazy⟧ aj
  // uložené rozloženia — premenovať id znamená potichu odpojiť desiatky
  // miest. Nápis je vec, ktorú vidí človek; id je vec, ktorú vidí kód.
  // Poradie podľa toho, čo Jerry rieši najčastejšie (29. 8. 2026): ľudia
  // a peniaze pred kalendárom, ktorý si aj tak pozerá v Google.
  // Nápis „Dnes", nie „Kokpit": appka sa volá Kokpit celá a hlavná obrazovka
  // nie je jej zhrnutie, je to zoznam toho, čo dnes čaká na ruku. `id`
  // zostáva „dashboard" — visia naň adresy, ciele rituálov aj Jarvisove odkazy.
  { id: "dashboard", label: "Dnes", icon: "home" },
  // Workspace — administratíva ako kopa kariet: to, čo sa v appke VYPĹŇA.
  // Poradie radu od 5. 10. 2026 (Jerry): Dnes · Workspace · Kalendár ·
  // Firma · Marketing · Prechod · Upload — denná práca vpredu, pohľady za ňou.
  { id: "workspace", label: "Workspace", icon: "kopa" },
  { id: "kalendar", label: "Kalendár", icon: "calendar" },
  // Obsahom je prevádzka — tréningy, klienti, 6M, fluktuácia — ale všetko
  // sú to ľudia, tak sa to tak aj volá.
  // Klienti, Peniaze a Výsledky sa 22. 9. 2026 zliali do jednej záložky
  // FIRMA. Spoločný menovateľ: v žiadnej z nich sa nič nevypĺňa — sú to tri
  // pohľady na to isté, len z inej vzdialenosti (ľudia → peniaze → čas).
  // `id` zostávajú, lebo na nich visia adresy (#vzas/pnl), ciele rituálov aj
  // Jarvisove odkazy; mení sa len to, že v rade záložiek ich zastupuje jedno
  // tlačidlo a prepína sa medzi nimi o riadok nižšie.
  { id: "tracker", label: "Klienti", icon: "userCheck", skupina: "firma" },
  { id: "vzas", label: "Peniaze", icon: "wallet", skupina: "firma" },
  // Výsledky = mesačné a kvartálne pohľady, KPI, ciele, správa mesiaca.
  // Nahrávanie dát a uzávierka odišli do záložky Upload — robili sa
  // striedavo, ale sú to dva rôzne úkony a nahrať CSV treba aj mimo
  // uzávierky. `id` zostáva „mesiac“, adresa je aj tak #vysledky/…
  { id: "mesiac", label: "Výsledky", icon: "barChart", skupina: "firma" },
  { id: "marketing", label: "Marketing", icon: "activity" },
  // Dočasná záložka na odchod od PTmindera (22. 9. 2026). Tri meradlá
  // súbežného chodu najprv viseli v Kalendári — Jerry v ten istý deň: „keď
  // kliknem na kalendár, už to nie je len kalendár, ale aj platby atď."
  // Jedna otázka na záložku; a keď sa PTminder vypne, táto sa celá zmaže.
  // Nápis „Evidencia" od 28. 10. 2026 (Jerry: zmienky o PTminderi preč, karty
  // ostávajú — zápis balíčkov, kniha platieb, dávky, firmy klientov). `id`
  // ostáva „prechod", visia naň adresy a odkazy.
  { id: "prechod", label: "Evidencia", icon: "prechod" },
  // Nastavenia (od 30. 11. 2026, predtým „Upload"). Jerry: „záložka Upload…
  // môžeme premenovať na Nastavenia a ak existuje ešte niečo, čo sa dá
  // v Kokpite nastaviť, zaradil by som to tam." Ručné nahrávanie CSV sa od
  // konca PTmindera nepoužíva (posledné 21. 10.), ostalo dole ako záloha.
  // `id` zostáva „udaje", lebo naň visia adresy (#udaje), ciele rituálov aj
  // Jarvisove odkazy — nápis je vec pre človeka, id je vec pre kód.
  { id: "udaje", label: "Nastavenia", icon: "settings" },
  // Jarvis ako záložka, nie ako panel v rohu.
  //
  // Panel v pravom dolnom rohu je dobrý na jednu otázku medzi prácou. Na
  // rozobranie veci — s dokumentmi, so staršími debatami po ruke — je malý.
  // Toto je ten istý Jarvis vo veľkom rozložení; keď je táto záložka otvorená,
  // plávajúci panel sa skryje, aby dve okná nedržali rozchádzajúci sa stav.
  //
  // POZOR: v rade záložiek sa NEVYKRESĽUJE — od 17. 8. 2026 stojí o riadok
  // vyššie, v hlavičke medzi „+ Zápis" a „Odhlásiť sa" (Jerry). V zozname
  // zostáva, lebo naň visí adresa #jarvis, Jarvisove vlastné ⟦odkazy⟧ aj
  // ciele z registra — a tie prechádzajú kontrolou proti TABS.
  { id: "jarvis", label: "Jarvis", icon: "sparkles" },
];

/** Záložky, ktoré majú vlastné miesto mimo radu záložiek. */
const MIMO_RAD = ["jarvis"];

/** Záložky pod jedným tlačidlom „Firma". Poradie určuje ich poradie v TABS. */
const FIRMA_IDS = TABS.filter((t) => (t as { skupina?: string }).skupina === "firma").map((t) => t.id);

/**
 * Riadok pod záložkami, keď je otvorená Firma.
 *
 * Je PLOCHÝ: „Tréningy" a „Klienti" boli doteraz o úroveň nižšie, vnútri
 * záložky Klienti. Po zlúčení by z toho boli tri úrovne (Firma → Klienti →
 * Tréningy) a to je o jednu viac, než koľko sa dá udržať v hlave.
 */
const FIRMA_SEKCIE: { id: string; label: string; icon: string; tab: string; sekcia?: string }[] = [
  { id: "treningy", label: "Tréningy", icon: "calendar", tab: "tracker", sekcia: "treningy" },
  { id: "klienti", label: "Klienti", icon: "userCheck", tab: "tracker", sekcia: "klienti" },
  { id: "vzas", label: "Peniaze", icon: "wallet", tab: "vzas" },
  { id: "mesiac", label: "Výsledky", icon: "barChart", tab: "mesiac" },
];


/** Staré podzáložky Marketingu → nové. Nikdy sa nemažú. */
const MKT_ALIAS: Record<string, string> = { algoritmus: "kanaly", dosah: "obsah" };

/** Staré adresy tabov → nové. Nikdy sa nemažú (pravidlo z 10. 8.). */
/** Staré adresy tabov → nové. „udaje" sa 29. 8. 2026 vrátilo ako vlastná
 *  záložka (Upload), preto tu už nie je. */
// Mená zo záložiek v adrese: `#firma` nebola záložka a klik na odkaz neurobil nič;
// `#btc` píše appka sama (cestaZoStavu) a po obnovení stránky pristál na Dnes.
const TAB_ALIAS: Record<string, string> = { vysledky: "mesiac", firma: "tracker", dnes: "dashboard", peniaze: "vzas", btc: "btc", bitcoin: "btc" };

const TRACKER_SECTIONS = [
  { id: "treningy", label: "Tréningy", icon: "calendar" },
  { id: "klienti", label: "Klienti", icon: "userCheck" },
];
const TRACKER_IDS = TRACKER_SECTIONS.map((s) => s.id);

/**
 * Prúžok „Aktualizovať", keď je na serveri novšia verzia než tá v pamäti.
 *
 * Jerry, 4. 9. 2026: „keď nasadíš niečo nové a ja som v appke, musím ju
 * vypnúť a zapnúť, aby sa to prepísalo — nedalo by sa priamo tlačidlo?"
 * Dalo. Číslo verzie appka porovnávať vedela už dole v Upmarke (`Verzia`),
 * ale kontrolovala len raz pri načítaní (dole v Upload) a nechala to schované. Toto ju
 * postaví navrch a hlavne ju spustí ZNOVA pri návrate z pozadia — na iPhone
 * je to presne tá chvíľa, keď v pamäti pokračuje starý kód a človek nevie, že
 * je zastaraný. Reload nič neuloží a nič nepokazí — len stiahne nový balík
 * (má iné meno súboru pri každom nasadení), takže nahradí presne to, čo treba.
 */
function NovaVerziaPas() {
  const [nova, setNova] = useState(false);
  useEffect(() => {
    // Vo vývoji je `CAS_BUILDU` prázdny — nič sa neporovnáva a prúžok nesvieti.
    if (!CAS_BUILDU) return;
    let zrusene = false;
    const skontroluj = async () => {
      const s = await verziaServera();
      // Raz zapnuté necháme zapnuté — keby ďalší dopyt zlyhal (telefón chvíľu
      // bez siete po prebudení), prúžok nesmie zmiznúť.
      if (!zrusene && s && s !== CAS_BUILDU) setNova(true);
    };
    void skontroluj();
    const priNavrate = () => { if (document.visibilityState === "visible") void skontroluj(); };
    document.addEventListener("visibilitychange", priNavrate);
    window.addEventListener("focus", priNavrate);
    // Aj počas otvorenej appky — keby nasadenie prišlo, kým sa Jerry pozerá.
    const t = setInterval(() => { void skontroluj(); }, 5 * 60 * 1000);
    return () => {
      zrusene = true;
      document.removeEventListener("visibilitychange", priNavrate);
      window.removeEventListener("focus", priNavrate);
      clearInterval(t);
    };
  }, []);
  if (!nova) return null;
  return (
    <div style={{ position: "sticky", top: 0, zIndex: 61, padding: "8px 16px", background: mix(C.accent, 20), borderBottom: `1px solid ${mix(C.accent, 55)}`, color: C.text, fontSize: 12.5, textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center", gap: 12, flexWrap: "wrap" }}>
      <span>Je pripravená novšia verzia Kokpitu.</span>
      <button
        onClick={() => {
          // Cache-busting navigácia, nie obyčajný reload: iOS PWA vie
          // `location.reload()` obslúžiť zo starého snímku shellu a stará
          // verzia zostane. Nová URL vždy vynúti čerstvý sieťový fetch (shell
          // je no-cache), takže sa natiahne nový index.html → nový JS bundle.
          try {
            const u = new URL(window.location.href);
            u.searchParams.set("v", String(Date.now()));
            window.location.replace(u.toString());
          } catch {
            window.location.reload();
          }
        }}
        style={{ padding: "4px 12px", borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 700, border: `1px solid ${mix(C.accent, 60)}`, background: mix(C.accent, 30), color: C.text, whiteSpace: "nowrap" }}
      >
        Aktualizovať
      </button>
    </div>
  );
}

/** Jedno miesto v Kokpite — to, čo vie tlačidlo späť obnoviť. */
type Miesto = {
  active: string; trackerSection: string; firmaSub: string; vzasSub: string;
  vysledkySub: string; marketingSub: string; treningySub: string; klientiSub: string;
  wsKarta: string; wsKlient: string;
};



export function PSBApp() {
  // Zvolená paleta sa musí nasadiť pri ŠTARTE appky.
  //
  // Doteraz to robil až komponent prepínača — a ten žije len na obrazovke
  // Údaje. Kým tam človek nezašiel, appka bežala vo východzej palete, a po
  // načítaní stránky sa vrátila späť: vyzeralo to, že sa výber neuloží, hoci
  // v localStorage celý čas bol. Nastavenie vzhľadu nesmie závisieť od toho,
  // ktorú obrazovku si otvoril.
  //
  // Bez uloženej voľby sa nastaví VYCHODZIA_TEMA (sklo), nie to, čo je v CSS
  // ako `:root` — inak by nový prehliadač či mobil ukázal starý vzhľad.
  useEffect(() => {
    try {
      const ulozena = localStorage.getItem("psb-theme");
      document.documentElement.setAttribute("data-psb-theme", ulozena || VYCHODZIA_TEMA);
    } catch {
      document.documentElement.setAttribute("data-psb-theme", VYCHODZIA_TEMA);
    }
  }, []);

  const [authed, setAuthed] = useState<boolean | null>(null);
  const [ktoSom, setKtoSom] = useState<string | null>(null);
  /** Telefón: ovládanie podľa návrhu C (naostro od 9. 10. 2026), inak `null`. */
  const mobil = useMobilRozlozenie();
  /** „+" v mobilnej lište otvára okno zápisu — každé ťuknutie zvýši číslo. */
  const [zapisSignal, setZapisSignal] = useState(0);
  /** Otvor Jarvisovu rannú správu (klik na notifikáciu alebo pruh bety). */
  const [ranoSignal, setRanoSignal] = useState(0);
  /** Koho otvoriť v pracovnom stole vo Workspace. */
  const [workspaceKlient, setWorkspaceKlient] = useState<string | null>(null);
  /** Krok Workspace, na ktorý sa má skočiť (odkaz z upozornenia alebo inej záložky). */
  const [workspaceKrok, setWorkspaceKrok] = useState<string | null>(null);
  /** Karta Workspace, na ktorú sa má skočiť — používa to späť/dopredu. */
  const [workspaceKarta, setWorkspaceKartu] = useState<string | null>(null);
  /** Kde vo Workspace človek stojí — hlási to Workspace, číta stopa pohybu. */
  const [kdeWorkspace, setKdeWorkspace] = useState<{ karta: string; klient: string }>({ karta: "", klient: "" });
  const [data, setData] = useState<PSBData>(EMPTY_DATA);
  // Mesiac, od ktorého sú peniaze z Kokpitu — číta ho výpočet ručného príjmu
  // v efekte banky, ktorý na `data` nezávisí (viď `zaradCiast`).
  const peniazeOdRef = useRef("");
  peniazeOdRef.current = data.peniazeOd || "";
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState("dashboard");
  /**
   * KLIK NA ZÁLOŽKU SA PREJAVÍ HNEĎ (rozbor Kokpitu, 1. 11. 2026: po kliku na
   * Workspace 2–3 s prázdno a v menu ešte svieti „Dnes").
   *
   * `active` sa zmení v tom istom prekreslení ako zvyšok miesta (stopa pohybu ho
   * číta celé naraz). Obsah záložky ide až po ňom: najprv sa NAMAĽUJE nové
   * zvýraznenie a kostra, potom sa stavia ťažká obrazovka. Samotné
   * `useDeferredValue` na to nestačí — odložené prekreslenie stihne začať ešte
   * pred maľovaním (zmerané: 808 ms bez jediného snímku), preto
   * `requestAnimationFrame` + časovač. Druhý časovač je poistka pre skrytú
   * záložku, kde rAF nebeží (tá istá pasca ako 28. 9. 2026 pri kope kariet).
   */
  const [obsahZalozky, setObsahZalozky] = useState(active);
  useEffect(() => {
    if (obsahZalozky === active) return;
    let hotovo = false;
    const postav = () => { if (!hotovo) { hotovo = true; startTransition(() => setObsahZalozky(active)); } };
    let t1: ReturnType<typeof setTimeout> | undefined;
    const r = requestAnimationFrame(() => { t1 = setTimeout(postav, 0); });
    const t2 = setTimeout(postav, 120);
    return () => { hotovo = true; cancelAnimationFrame(r); if (t1) clearTimeout(t1); clearTimeout(t2); };
  }, [active, obsahZalozky]);
  // Fotky označené v profile klienta → Workspace → Editor (lib/psb/doEditora.ts).
  useEffect(() => {
    const na = () => { setActive("workspace"); setWorkspaceKartu("editor"); };
    addEventListener(UDALOST_DO_EDITORA, na);
    return () => removeEventListener(UDALOST_DO_EDITORA, na);
  }, []);
  const [trackerSection, setTrackerSection] = useState("treningy");
  // Kam Firma otvorí, keď na ňu klikneš. Drží poslednú navštívenú sekciu —
  // pri uzávierke chodíš do Peňazí a nemá zmysel ťa zakaždým hodiť inam.
  const [firmaSub, setFirmaSub] = useState("tracker");

  // Do Firmy sa dá prísť aj zboku — odkazom z registra, od Jarvisa alebo
  // adresou (#vzas/pnl). Vtedy sa tiež musí zapamätať, kde človek skončil,
  // inak by ho tlačidlo Firma nabudúce hodilo inam, než kde naposledy bol.
  useEffect(() => { if (FIRMA_IDS.includes(active)) setFirmaSub(active); }, [active]);
  // Tržby, nie P&L: Peniaze sa otvárajú na tom, čo Jerry sleduje denne.
  const [vzasSub, setVzasSub] = useState("prehlad");
  /**
   * Rozpracovaná faktúra z balíčka.
   *
   * Jerry, 26. 9. 2026: „pri vytvorení balíčka vznikne možnosť vytvoriť
   * faktúru, pre ktorú keď sa rozhodnem, tak sa automaticky všetko vyplní."
   * Balíček je v Prechode, faktúry v Peniazoch — predvoľba ich spája, aby
   * nemusel nič prepisovať.
   */
  const [fakturaPredvolba, setFakturaPredvolba] = useState<FakturaPredvolba | null>(null);
  // Návrh faktúry z Jarvisa (13. 12. 2026): kartička v rozhovore o Workspace
  // nevie, pošle udalosť a tu sa z nej stane predvoľba formulára.
  useEffect(() => {
    const naNavrh = (e: Event) => {
      const n = (e as CustomEvent<FakturaNavrh>).detail;
      if (!n?.klient) return;
      setFakturaPredvolba({ klient: n.klient, popis: "", cena: 0, navrh: n });
      setActive("workspace");
    };
    window.addEventListener(UDALOST_NAVRHU, naNavrh);
    return () => window.removeEventListener(UDALOST_NAVRHU, naNavrh);
  }, []);
  /**
   * Meno klienta, ktorému sa ide písať — z karty „Balíček dojde".
   *
   * Otvorí jeho stôl a rovno na ňom rozbalí výpis tréningov. Rovnaká cesta
   * ako `fakturaPredvolba`, len iný formulár.
   */
  const [vypisPredvolba, setVypisPredvolba] = useState<string | null>(null);
  /** Ktorá polovica Mesiaca je otvorená: dáta a uzávierka, alebo výsledky. */
  const [vysledkySub, setVysledkySub] = useState("kvartalne");
  const [vysledkyFocus, setVysledkyFocus] = useState<NavFocus | null>(null);
  /** Marketing sa doteraz zamerať nedal — notifikácia „úvodný bez dopytu"
   *  doviedla na zoznam dopytov a meno si musel človek napísať sám. */
  const [marketingFocus, setMarketingFocus] = useState<NavFocus | null>(null);
  /**
   * Odkiaľ sa odišlo do Jarvisa a kam sa treba vrátiť.
   *
   * Jerry otvorí slot v Mape nákupného cyklu, pošle ho Jarvisovi a dostane
   * návrh. Bez tohto by sa musel preklikať späť cez Marketing → Čo publikovať
   * a nájsť tú istú bunku medzi šesťdesiatimi.
   */
  const [navratDoMapy, setNavratDoMapy] = useState<{ mesiac: string; faza: number; napadId?: string } | null>(null);
  /** Neúspešný zápis do dát — hlási sa raz pre celú appku, viď setOverride. */
  const [chybaZapisu, setChybaZapisu] = useState("");
  /**
   * /api/data zlyhalo (21. 10. 2026). `fetchData` po troch pokusoch vráti
   * EMPTY_DATA — ten istý objekt, nie kópiu —, takže sa to dá odlíšiť od
   * naozaj prázdnej databázy. loadData odvtedy na výpadku platieb či
   * balíčkov padá nahlas namiesto tichého „nikto nič nezaplatil“; bez pásu
   * by to obrazovka aj tak ukázala len ako prázdno.
   */
  const [dataChyba, setDataChyba] = useState(false);
  const [marketingSub, setMarketingSub] = useState("prehlad");
  // Filter trénera a obdobia žije tu, nie na každej obrazovke zvlášť.
  //
  // Doteraz mal svoj vlastný Dashboard, Tréningy, Klienti, Financie aj 6M — a
  // vo VZAS dokonca každá záložka svoj vlastný. Prepnutie na Terezku na jednej
  // obrazovke teda neznamenalo nič na druhej a človek si musel pamätať, čo kde
  // nastavil. To je presne opak jednej pravdy na jeden údaj.
  /**
   * Filter trénera sa pri prvom otvorení nastaví na TOHO, KTO JE PRIHLÁSENÝ.
   *
   * Kým sa všetci hlásili jedným heslom, nebolo z čoho vychádzať a „Obaja" bolo
   * jediná možnosť. Od 24. 8. 2026 majú Jerry aj Terezka vlastné konto, takže
   * appka vie, kto sa pozerá — a Terezke nemá zmysel otvárať Jerryho klientov.
   *
   * Mapuje sa cez PRIHLASOVACIE MENO, nie cez zobrazované: Terezkino konto sa
   * volá „Terka" a porovnanie s TRAINERS („Terezka") by nesadlo.
   *
   * Vlastná voľba prebíja a pamätá sa — kto si raz prepne na „Obaja", nechce to
   * robiť po každom načítaní.
   */
  // Uložená voľba sa PREČÍTA RAZ, pri prvom vykreslení, a drží sa v stave.
  // Čítať ju v efekte sa nedá: efekt, ktorý voľbu ukladá, je deklarovaný vyššie,
  // takže sa spustí prvý a zapíše „all" ešte predtým, než sa stihne zistiť, kto
  // je prihlásený — appka sa tak vždy otvorila na „Obaja" (nájdené 24. 8. 2026).
  const [ulozenaVolba] = useState<string | null>(() => {
    try { return localStorage.getItem("psb-trainer"); } catch { return null; }
  });
  const [trainer, setTrainer] = useState(ulozenaVolba || "all");
  useEffect(() => {
    try { localStorage.setItem("psb-trainer", trainer); } catch { /* nevadí */ }
  }, [trainer]);
  // Prihlásený človek sa dozvie až z odpovede servera; keď si voľbu ešte nikto
  // nespravil, nastaví sa podľa neho.
  useEffect(() => {
    let zrusene = false;
    if (ulozenaVolba) return;
    void fetch("/api/users", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((j: { ja?: string; users?: { login: string; name: string }[] }) => {
        if (zrusene || !j.ja) return;
        const konto = (j.users || []).find((u) => u.login === j.ja || u.name === j.ja);
        if (!konto) return;
        // Naviazané na TRAINERS, nie na natvrdo napísanú dvojicu — pri treťom
        // konte by zoznam v kóde nikto neaktualizoval. Porovnáva sa
        // prihlasovacie meno malými písmenami: konto „terezka" sadne na
        // trénerku „Terezka", hoci sa zobrazuje ako „Terka".
        const t = TRAINERS.find((x) => x.toLowerCase() === konto.login.toLowerCase());
        if (t) setTrainer(t);
      })
      .catch(() => {});
    return () => { zrusene = true; };
  }, [ulozenaVolba]);
  const [obdobie, setObdobie] = useState("2026");
  // Týždenné zápisy a mesačné poznámky nie sú v PSBData — majú vlastné tabuľky
  // a doteraz sa čítali až na obrazovke, kde sa píšu. Lenže pripomienka musí
  // vedieť, či je to vyplnené, skôr než tam človek príde.
  const [zapisy, setZapisy] = useState<{ weeks: Record<string, Record<string, string>>; mesiace: Record<string, { note?: string; answers?: Record<string, string> }>; nacitane: boolean }>({ weeks: {}, mesiace: {}, nacitane: false });
  const [treningySub, setTreningySub] = useState("prehled");
  const [klientiSub, setKlientiSub] = useState("klienti");
  const [treningyFocus, setTreningyFocus] = useState<NavFocus | null>(null);
  const [vzasFocus, setVzasFocus] = useState<NavFocus | null>(null);
  const [klientiFocus, setKlientiFocus] = useState<NavFocus | null>(null);
  const [kalendarFocus, setKalendarFocus] = useState<NavFocus | null>(null);

  // Kde som — v adrese, nie len v hlave appky.
  //
  // Doteraz appka po obnovení stránky vždy skončila na Dashboarde. Znamenalo to,
  // že sa nedal poslať odkaz („pozri sa na Jarkov dlh"), nefungovalo tlačidlo
  // späť a po každom nasadení sa človek musel preklikať tam, kde bol. Adresa je
  // najlacnejšia pamäť, akú prehliadač má.
  //
  // Formát je #zalozka/podzalozka, napr. #tracker/klienti alebo #vzas/jarek.
  const cestaZoStavu = () => {
    if (active === "tracker") {
      const pod = trackerSection === "treningy" ? treningySub : trackerSection === "klienti" ? klientiSub : "";
      return `#tracker/${trackerSection}${pod ? `/${pod}` : ""}`;
    }
    if (active === "vzas") return `#vzas/${vzasSub}`;
    if (active === "mesiac") return `#vysledky/${vysledkySub}`;
    if (active === "marketing") return `#marketing/${marketingSub}`;
    return `#${active}`;
  };

  const nastavZCesty = useCallback((hash: string) => {
    const [zal, pod, pod2] = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    if (!zal) return;
    if (!TABS.some((t) => t.id === zal) && !TAB_ALIAS[zal]) return;
    setActive(TAB_ALIAS[zal] || zal);
    if (zal === "tracker" && pod && TRACKER_IDS.includes(pod)) {
      setTrackerSection(pod);
      if (pod === "treningy" && pod2) setTreningySub(pod2);
      if (pod === "financie" && pod2) { setActive("vzas"); setVzasSub(pod2 === "klienti" ? "predikcia" : pod2); }
      if (pod === "klienti" && pod2) setKlientiSub(pod2);
    }
    if (zal === "jarvis" && pod === "rano") setRanoSignal((x) => x + 1);
    if (zal === "vzas" && pod) setVzasSub(pod);
    if (zal === "vysledky" && pod) setVysledkySub(pod);
    // Staré adresy sa nemažú, len presmerujú (pravidlo z 10. 8.).
    // „algoritmus" prestal byť záložkou, „dosah" sa rozdelil na tri.
    if (zal === "marketing" && pod) setMarketingSub(MKT_ALIAS[pod] || pod);
  }, []);

  /**
   * SPÄŤ A DOPREDU PO KOKPITE (Jerry, 8. 10. 2026).
   *
   * „Keď sa začínam pohybovať po Kokpite, potrebujem niekedy uskočiť na jednu
   * podstránku a potom sa z nej vrátiť späť — a vlastne to musí nanovo
   * vyhľadať, pretože späť tam nikde nie je."
   *
   * Adresa na to nestačí: appka do nej píše `replaceState` (inak by jedno
   * kliknutie na podzáložku znamenalo jeden krok späť v prehliadači) a hlavne
   * v nej nie je, ktorého KLIENTA mal človek otvoreného — a práve ten sa
   * hľadá nanovo. Stopa si preto pamätá celé miesto vrátane karty Workspace
   * a mena na stole.
   */
  const miesto: Miesto = {
    active, trackerSection, firmaSub, vzasSub, vysledkySub, marketingSub,
    treningySub, klientiSub,
    // Karta a klient patria k miestu len vtedy, keď je Workspace naozaj
    // otvorený. Inak by sa „Dnes" líšilo samo od seba podľa toho, čo zostalo
    // otvorené vedľa, a návrat by nikdy nesadol na svoj cieľ.
    wsKarta: active === "workspace" ? kdeWorkspace.karta : "",
    wsKlient: active === "workspace" ? kdeWorkspace.klient : "",
  };
  const klucMiesta = JSON.stringify(miesto);
  const [stopa, setStopa] = useState<Stopa<Miesto>>(() => zacni(miesto));
  /**
   * Kam sa práve vraciame. Nie boolean: návrat sa neudeje jedným
   * prekreslením — appka prepne záložku hneď, ale kartu Workspace si nastaví
   * až on sám, keď dostane signál. Medzitým by miesto „polovice cesty"
   * spadlo do stopy ako nový pohyb a vetva dopredu by sa stratila. Kým
   * nesedí cieľ, nezapisuje sa nič; poistka ho po dvoch sekundách pustí,
   * aby zablúdený návrat stopu neumŕtvil navždy.
   */
  const vraciameSa = useRef<string | null>(null);
  useEffect(() => {
    if (vraciameSa.current !== null) {
      if (vraciameSa.current === klucMiesta) vraciameSa.current = null;
      return;
    }
    setStopa((x) => pridaj(x, JSON.parse(klucMiesta) as Miesto, (a, b) => JSON.stringify(a) === JSON.stringify(b)));
  }, [klucMiesta]);

  /**
   * Stopa aj mimo prekreslenia — `chodPo` ju musí vedieť prečítať bez toho,
   * aby sa na ňu viazalo. Dosadzovanie stavu sa NESMIE diať vnútri updatera
   * `setStopa`: React ho vo vývoji volá dvakrát a appka by preskočila o dve
   * miesta.
   */
  const stopaRef = useRef(stopa);
  stopaRef.current = stopa;

  const chodPo = useCallback((smer: -1 | 1) => {
    const novy = posun(stopaRef.current, smer);
    if (!novy) return;
    {
      const m = tu(novy);
      vraciameSa.current = JSON.stringify(m);
      setTimeout(() => { vraciameSa.current = null; }, 2000);
      setStopa(novy);
      setActive(m.active);
      setTrackerSection(m.trackerSection);
      setFirmaSub(m.firmaSub);
      setVzasSub(m.vzasSub);
      setVysledkySub(m.vysledkySub);
      setMarketingSub(m.marketingSub);
      setTreningySub(m.treningySub);
      setKlientiSub(m.klientiSub);
      // Workspace si kartu aj klienta drží sám — povie sa mu, kam skočiť.
      if (m.active === "workspace") {
        if (m.wsKarta) setWorkspaceKartu(m.wsKarta);
        if (m.wsKlient) setWorkspaceKlient(m.wsKlient);
      }
    }
  }, []);

  // Klávesnica ako v prehliadači. V poli na písanie sa to nesmie chytať —
  // Alt+šípka tam posúva kurzor po slovách.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
      const spat = (e.altKey && e.key === "ArrowLeft") || ((e.metaKey || e.ctrlKey) && e.key === "[");
      const dopredu = (e.altKey && e.key === "ArrowRight") || ((e.metaKey || e.ctrlKey) && e.key === "]");
      if (!spat && !dopredu) return;
      e.preventDefault();
      chodPo(spat ? -1 : 1);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [chodPo]);

  // Pri štarte a pri tlačidle späť čítame z adresy.
  useEffect(() => {
    nastavZCesty(window.location.hash);
    const h = () => nastavZCesty(window.location.hash);
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, [nastavZCesty]);

  // Pri prepínaní zapisujeme. replaceState, nie pushState: každé kliknutie na
  // podzáložku by inak pridalo krok do histórie a tlačidlo späť by sa muselo
  // stláčať desaťkrát, kým by človek opustil appku.
  useEffect(() => {
    const c = cestaZoStavu();
    if (window.location.hash !== c) window.history.replaceState(null, "", c);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Navigate to a tab, optionally to a focused week/month/client. Dashboard
  // click-throughs still pass the old section ids (treningy/klienti/…), so map
  // those onto the Tracker tab + its section rather than making callers change.
  const navigate = useCallback((tab: string, sub?: string, focus?: NavFocus) => {
    if (tab === "jarvis" && sub === "rano") setRanoSignal((x) => x + 1);
    /**
     * PROFIL KLIENTA JE JEDEN — a je vo Workspace.
     *
     * Jerry, 24. 9. 2026: „v Klienti by mali byť všetci a keď chcem niekoho
     * profil, malo by ma to prekliknúť priamo do Workspace na jeho profil."
     * Dva profily s tými istými poľami znamenali dvojitú údržbu a boli
     * najčastejším zdrojom tichých rozdielov medzi obrazovkami.
     *
     * Presmerúva sa TU, nie na každom tlačidle: odkazov na klienta je plno
     * v registri, v hľadaní, v referenciách aj v Jarvisových cieľoch.
     */
    if (focus?.client) {
      setActive("workspace");
      setWorkspaceKlient(focus.client);
      return;
    }
    // Dozor reklám je od 19. 10. 2026 karta vo Workspace (Jerry: „dozor reklám
    // mi daj do Workspace"). Notifikácie dozoru, „Prebrať s Jarvisom" aj staré
    // odkazy vedú na „marketing|dozor" — presmerujú sa sem, nemažú sa.
    if (tab === "marketing" && sub === "dozor") {
      setActive("workspace");
      setWorkspaceKartu("reklamy");
      return;
    }
    // „workspace|email" — notifikácia o novej pošte otvorí kartu Email
    // (nie krok kopy; Email je karta, rovnako ako Dozor reklám).
    if (tab === "workspace" && sub === "faktury") {
      setActive("workspace");
      setWorkspaceKartu("faktury");
      return;
    }
    if (tab === "workspace" && sub === "email") {
      setActive("workspace");
      setWorkspaceKartu("email");
      return;
    }
    // „workspace|kalendar", „workspace|uzavierka"… — rovno na krok kopy.
    if (tab === "workspace") {
      setActive("workspace");
      if (sub) setWorkspaceKrok(sub);
      return;
    }
    // „6m" už nie je sekcia — je to pohľad v Klientoch. Staré odkazy (register,
    // karta na dashboarde) tým pádom vedú tam, kde 6M dnes žije.
    // Dopyty sa 12. 8. presťahovali z Klientov do Marketingu (Jerry: „prečo sú
    // v Klientoch, keď to súvisí s marketingom?"). Staré odkazy sa nemažú, len
    // presmerujú — v registri, v Jarvisových cieľoch aj v uložených cestách
    // ich je plno a odkaz, ktorý vyzerá funkčne a neurobí nič, je horší než
    // žiadny.
    if (tab === "klienti" && sub === "dopyty") {
      setActive("marketing");
      setMarketingSub("dopyty");
      if (focus) setMarketingFocus(focus);
      return;
    }
    if (tab === "6m") {
      setActive("tracker");
      setTrackerSection("klienti");
      setKlientiSub("6m");
      // Revízia 2026-08-08: skorý return zahadzoval focus — register „Lukáš:
      // 5. mesiac" otvoril 6M zoznam, ale Lukáša v ňom nezvýraznil a človek
      // ho hľadal sám medzi dvadsiatimi menami.
      if (focus) setKlientiFocus(focus);
      return;
    }
    // Bývalá sekcia Prevádzka → Financie žije v Peniazoch. Staré odkazy
    // (register, dashboard, Jarvisove ciele, uložené hash cesty) sa nemažú —
    // mapujú sa. „klienti" bývala štvrtá podzáložka Financií a jej obsah
    // (tempo a hodnota klientov) je dnes v Predikcii; „cashflow" vo Financiách
    // nikdy neexistoval, ale dva odkazy naň mierili.
    // Referencie sa presťahovali z Marketingu ku klientom.
    if (tab === "marketing" && sub === "referencie") {
      setActive("tracker");
      setTrackerSection("klienti");
      setKlientiSub("referencie");
      return;
    }
    if (tab === "financie") {
      const mapa: Record<string, string> = { trzby: "trzby", sedenia: "sedenia", predikcia: "predikcia", klienti: "predikcia", cashflow: "trzby" };
      setActive("vzas");
      setVzasSub(mapa[sub || ""] || "trzby");
      if (focus) setVzasFocus(focus);
      return;
    }
    if (TRACKER_IDS.includes(tab)) {
      setActive("tracker");
      setTrackerSection(tab);
    } else {
      // Staré id („vysledky", „udaje") vedú na Mesiac a rovno na tú správnu
      // polovicu. Odkazy z registra, Jarvisa aj uložené adresy tak fungujú
      // ďalej — presmerovanie, nie mazanie.
      setActive(TAB_ALIAS[tab] || tab);
    }
    if (tab === "treningy" && sub) setTreningySub(sub);
    if (tab === "klienti" && sub) setKlientiSub(sub);
    // Revízia 2026-08-08: PENIAZE tu chýbali úplne. Sub sa nastavoval pre
    // tréningy, klientov, výsledky aj marketing — ale nie pre vzas, takže
    // KAŽDÝ odkaz do Peňazí (dlaždica Zisk → P&L, Rezerva → Cashflow, kroky
    // uzávierky, Jarvisove ⟦odkazy⟧) pristál na naposledy otvorenej
    // podzáložke a vyzeralo to, že klik nefunguje. To isté s focusom —
    // nastavoval sa len v legacy vetve „financie", takže klik na „Max · júl"
    // v grafe tržieb mesiac nikdy neotvoril.
    if (tab === "vzas" && sub) setVzasSub(sub);
    if (tab === "vzas" && focus) setVzasFocus(focus);
    // Preklik z Dashboardu „Kalendár: N zmien →" nesie trénera — Kalendár sa
    // otvorí s tým istým filtrom a zroluje na tabuľku zmien.
    if (tab === "kalendar" && focus) setKalendarFocus(sub ? { ...focus, sekcia: sub as NavFocus["sekcia"] } : focus);
    // Podzáložka Výsledkov sa nikdy nenastavovala — pripomienka „Mesačná
    // uzávierka" tak doviedla človeka na Kvartálne a vyzeralo to, že klik
    // nefunguje. Rovnaká mechanika ako pri ostatných, len chýbala.
    if (tab === "vysledky" && sub) setVysledkySub(sub);
    if (tab === "marketing" && sub) setMarketingSub(MKT_ALIAS[sub] || sub);
    if (tab === "marketing" && focus) setMarketingFocus(focus);
    // Dopyty sa presťahovali z Klientov — preklik na ne chodí oboma cestami.
    if (tab === "klienti" && sub === "dopyty" && focus) setMarketingFocus(focus);
    // Fokus na klienta má zmysel len v zozname klientov. Keď bol človek práve
    // v Dopytoch alebo v Raste a strate a klikol na meno vo vyhľadávaní,
    // zameranie sa nastavilo do podzáložky, ktorú nevidno — a nič sa nestalo.
    // …a SKUPINA (dlaždica Odmlčaní, koláč platieb) rovnako: filter žije
    // v zozname klientov, takže bez vynútenia podzáložky sa čip nastavil
    // v pozadí a človek pozeral na Rast a stratu bez známky filtra.
    if (tab === "klienti" && !sub && (focus?.client || focus?.skupina)) setKlientiSub("klienti");
    if (tab === "treningy" && focus) setTreningyFocus(focus);
    if (tab === "klienti" && focus) setKlientiFocus(focus);
    if (tab === "vysledky" && focus) setVysledkyFocus(focus);
    // Zápisy mesiaca sa načítavajú raz pri štarte, ale odpovede na otázky sa
    // ukladajú v inom komponente s vlastným stavom. Kto vyplní otázky a prejde
    // do Uploadu zamknúť mesiac, narazil by na zámok tvrdiaci, že otázky
    // chýbajú — appka by ho poslala späť robiť, čo práve dokončil. Obnoviť
    // pri príchode na Údaje je lacné a rieši presne tento prechod.
    if (tab === "udaje") void nacitajZapisy();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // `silent` keeps the full-screen "Načítavam…" away on background refreshes —
  // it unmounts the whole tree, which threw the user out of whatever sub-tab
  // they were editing (e.g. every keystroke in Dopyty bounced back to Klienti).
  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const d = await fetchData();
    const zlyhalo = d === EMPTY_DATA;
    setDataChyba(zlyhalo);
    // Obnova na pozadí, ktorá zlyhala, nezmaže to, čo už na obrazovke je —
    // staré čísla s pásom „nenačítali sa“ sú lepšie než prázdna appka.
    if (!(zlyhalo && silent)) setData(d);
    if (!silent) setLoading(false);
  }, []);

  const nacitajZapisy = useCallback(async () => {
    const [weeks, mesiace] = await Promise.all([fetchWeekEntries(), fetchMonthNotes()]);
    setZapisy({ weeks, mesiace, nacitane: true });
  }, []);

  useEffect(() => {
    (async () => {
      const s = await checkSession();
      setAuthed(s.authed);
      setKtoSom(s.user);
      if (s.authed) { await load(); setDataHotove(true); void nacitajZapisy(); }
      else setLoading(false);
    })();
  }, [load, nacitajZapisy]);

  // Týždenná únava a odpovede na otázky mesiaca zhasínajú vlastné pripomienky
  // na Dnes. Dovtedy sa `zapisy` čítali len pri štarte a pri vstupe na Upload,
  // takže appka pripomínala aj to, čo bolo práve zapísané (kontrola 24. 9.).
  useEffect(() => pocuvaj("zapisy", () => void nacitajZapisy()), [nacitajZapisy]);
  // Zmazanie alebo premenovanie klienta mení `/api/data` — bez tohto by appka
  // posielala človeka obnoviť stránku, čo je ospravedlnenie, nie riešenie.
  useEffect(() => pocuvaj("klienti", () => void load(true)), [load]);
  /**
   * PLATBA MENÍ HODINY (od 4. 10. 2026). Nezaplatený balíček z Kokpitu
   * hodiny nedáva a platba ho zaplatí — `nezaplateneKokpit` počíta server
   * v `/api/data`. Bez nového načítania by po priradení platby karta
   * klienta ďalej ukazovala mínus, hoci peniaze prišli.
   */
  useEffect(() => pocuvaj("peniaze", () => void load(true)), [load]);
  // Dozor reklám je v `/api/data` (register) — po rozhodnutí sa načíta znova.
  useEffect(() => pocuvaj("reklama", () => void load(true)), [load]);
  /**
   * NÁVRAT DO APPKY = ČERSTVÉ DÁTA (Jerry, 19. 11. 2026). iPad ukazoval
   * Romana Pavlíka „nič nedlhuje · 13 lekcií · naposledy pred 7 dňami",
   * telefón v tú istú minútu „nezaplatené 7 790 · 1 h nad rámec · 14 lekcií"
   * — iPad mal dáta načítané pred ranným tréningom a pri návrate sa
   * kontrolovala len verzia appky, nie dáta. Po 10 minútach mimo appky
   * (alebo každých 15 minút, keď je appka otvorená) sa načíta to isté ako
   * po zápise: `/api/data` a kalendár. Ticho, rozpísané sa nestratí.
   */
  useEffect(() => {
    let posledne = Date.now();
    const obnov = () => {
      posledne = Date.now();
      oznam("klienti");
      oznam("kalendar");
    };
    const priNavrate = () => {
      if (document.visibilityState === "visible" && Date.now() - posledne >= 10 * 60 * 1000) obnov();
    };
    document.addEventListener("visibilitychange", priNavrate);
    window.addEventListener("focus", priNavrate);
    const t = setInterval(() => { if (document.visibilityState === "visible") obnov(); }, 15 * 60 * 1000);
    return () => {
      document.removeEventListener("visibilitychange", priNavrate);
      window.removeEventListener("focus", priNavrate);
      clearInterval(t);
    };
  }, []);

  const clients = useMemo(() => deriveClients(data), [data]);
  // Latest clients for tolerant name resolution in setOverride (e.g. AI passes "Jakub Stigut" → "Jakub Štigut").
  const clientsRef = useRef(clients);
  clientsRef.current = clients;
  // Pre návratku optimistického zápisu v ackAnomaly — akcie sú v useMemo
  // a stav v closure by bol zastaraný.
  const dataRef = useRef(data);
  dataRef.current = data;
  const sixM = useMemo(() => deriveSixM(data, clients), [data, clients]);
  const capacity = useMemo(() => capacityByTrainer(clients, data.sessions), [clients, data.sessions]);
  // Metrické zmeny — „prístroj si všimne, že sa zmenili jeho čísla".
  // Ohlásenia platforiem sú hypotézy o internete; prepad vlastných klikov je
  // fakt o nás. Pravidlo: posledný uzavretý mesiac vs priemer troch pred ním,
  // hlási sa až prepad o ≥30 % a len pri aspoň štyroch mesiacoch dát — menej
  // je šum, nie signál.
  const [webMetriky, setWebMetriky] = useState<{ gsc: { m: string; kliky: number }[]; ga4: { m: string; udalosti: number }[] }>({ gsc: [], ga4: [] });
  // Marketing má dva nezávislé zdroje: CSV exporty z Metricoolu (príspevok po
  // príspevku → MKT_MESACNE) a mesačnú zostavu v PDF, ktorú prečíta Jarvis
  // (→ kanaly_mesiace). Kontrola dokladov pozerala len na prvý, takže hlásila
  // „chýba Metricool" aj keď bola nahratá zostava. Stačí ktorýkoľvek.
  const [kanalyMesiace, setKanalyMesiace] = useState<string[]>([]);
  // Téma na dnešné hovorené video — do registra, aby ju Jerry našiel aj
  // v appke, nielen v rannej push (Jerry, 4. 9. 2026).
  const [temaDna, setTemaDna] = useState<{ tema: string; odkial: string; druh?: TemaDruh } | null>(null);
  useEffect(() => {
    void fetch("/api/tema", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; tema?: string; odkial?: string; druh?: TemaDruh }) => {
        if (j?.ok && j.tema) setTemaDna({ tema: j.tema, odkial: j.odkial || "", druh: j.druh });
      })
      .catch(() => {});
  }, []);
  // Mzdové hodiny pre mesiace, ktoré Excel nemá — priamo z PTmindera, bez
  // úvodných tréningov (tie sa platia zvlášť a do mzdových hodín nepatria).
  useEffect(() => {
    if (nastavHodinyZTrackera(mzdoveHodiny(data.sessions))) setFioTik((x) => x + 1);
  }, [data.sessions]);
  // Hodiny navyše (model A od 10/2026) do nároku — CENTRÁLNE, z toho istého
  // dôvodu ako hodiny vyššie; zdroj sú zápisy týždennej únavy z loadData.
  useEffect(() => {
    if (nastavHodinyNavyse(data.hodinyNavyse || {})) setFioTik((x) => x + 1);
  }, [data.hodinyNavyse]);
  // Matyášova mzda (záskok, DPP) pre mesiace mimo Excelu — zo sedení, CENTRÁLNE
  // z toho istého dôvodu ako hodiny vyššie (VZAS centrálne nalievanie).
  useEffect(() => {
    if (nastavMatyasZTrackera(mzdaZaskoku(data.sessions))) setFioTik((x) => x + 1);
  }, [data.sessions]);

  // Živé tržby z PTmindera do P&L — CENTRÁLNE. Pôvodne to volali len
  // Dashboard, DashGrafy a karta Peniaze; keď sa appka otvorila rovno na
  // Výsledkoch (pamätá si poslednú kartu), júl mal v kvartáloch tržby 0.
  // Funkcia, ktorá sa spúšťa len ako vedľajší účinok návštevy inej karty,
  // zlyhá presne vtedy, keď tú kartu nikto nenavštívi.
  useEffect(() => {
    const cash: Record<string, number> = {};
    for (const m of monthlyFinance(data)) cash[m.month] = m.cash;
    if (nastavPrijmyZTrackera(cash)) setFioTik((x) => x + 1);
  }, [data]);

  /**
   * Rezerva pre Jarvisa.
   *
   * Dlaždica na Kokpite hlásila „1,2 mes. · 219 371 Kč", ale číslo žilo len
   * v nej. Jarvis na otázku „aká je rezerva" 16. 8. odpovedal, že appka
   * rezervu nepočíta, a ponúkol miesto nej stav pokladne. Dve odpovede na to
   * isté, a tá horšia znela istejšie.
   */
  const [btcCelkom, setBtcCelkom] = useState<number | null>(null);
  /**
   * Bitcoinová kniha sa NENAČÍTALA (chýba kľúč — beta — alebo appka neodpovedá).
   * Bez nej P&L nevidí faktúry zaplatené bitcoinom ani výplaty v BTC a zisk
   * vyskočí nahor bez jediného slova. Tak vznikol „odskok augusta" 25. 9. 2026:
   * beta ukazovala +18 072 Kč, ostrý Kokpit správne −26 154 Kč.
   */
  const [btcNenacitane, setBtcNenacitane] = useState(false);
  /** Účet z hlavičky výpisu (`fio_zostatok`), hotovosť z ručného zápisu. */
  const [ucetStav, setUcetStav] = useState<{ suma: number; datum: string } | null>(null);
  const [hotovostStav, setHotovostStav] = useState<{ suma: number; datum: string } | null>(null);

  // Výplaty v bitcoine. Časť výplaty neodíde z účtu, ale z BTC rezervy — na
  // bankovom výpise nie sú, takže bez nich by mesiac vyzeral, akoby si tréner
  // vzal menej, než naozaj vzal.
  useEffect(() => {
    void fetchBtcReserve(true, true, true).then((r) => {
      setBtcNenacitane(!r);
      if (typeof r?.czk === "number") setBtcCelkom(r.czk);
      setBtcKurz({ kurz: r?.rateCzkPerBtc ?? null, kedy: r?.rateUpdatedAt ?? null });
      setBtcKniha({
        vyplaty: (r?.vyplaty || []) as never,
        nakupy: (r?.nakupy || []) as never,
        cielSats: r?.goalSats ?? null,
      });
      // Platby klientov v bitcoine sú TRŽBA, ktorá cez účet nikdy neprejde.
      // Bez nich kontrola príjmov hlásila, že za júl chýba 132 000 Kč — a
      // pritom 130 000 z toho prišlo v BTC.
      if (r?.platby?.length) {
        const bt: Record<string, number> = {};
        // Sats po klientoch — profil ukáže, koľko kto celkovo zaplatil v BTC.
        // Kľúčom je menoKluc, nie normName: „Procházka" (BTC kniha) vs
        // „Prochadzka" (PTminder) prežije normName ako dve rôzne mená
        // a klientov profil by jeho satoshi nikdy neukázal. Fuzzy kľúč
        // (priezvisko-5 + meno-3) spojí obe podoby.
        const podlaKluca: Record<string, number> = {};
        for (const x of r.platby) {
          bt[String(x.datum).slice(0, 7)] = (bt[String(x.datum).slice(0, 7)] || 0) + (x.czk || 0);
          if (x.klient) podlaKluca[menoKluc(x.klient)] = (podlaKluca[menoKluc(x.klient)] || 0) + (x.sats || 0);
        }
        setBtcPrijmy(bt);
        setBtcSatsKlienti(podlaKluca);
        setBtcPlatby(r.platby as BtcKnihaPlatba[]);
      }
      // Nákupy platené bitcoinom sa do P&L NEPÍŠU.
      //
      // Prvá verzia ich tam písala ako náklad — bola zlá. Jerry nahráva faktúry
      // (Alza a spol.) do Kokpitu a do bitcoinovej knihy zapisuje výpis
      // z peňaženky. Ten istý nákup teda existuje dvakrát: raz ako doklad, raz
      // ako výber. Doklad je náklad, výber je len spôsob úhrady — importovať
      // oboje znamená zaplatiť to v P&L dvakrát.
      //
      // Je to tá istá logika, akú už má appka pri PLATBÁCH klientov: zdrojom
      // pravdy o tržbách je PTminder, bitcoinová kniha len ukazuje, či platba
      // naozaj dorazila. Pri nákladoch je zdrojom pravdy faktúra a kniha
      // ukazuje, či a čím sa zaplatilo.
      if (r?.nakupy?.length) {
        const zoznam: Record<string, BtcNakup[]> = {};
        for (const x of r.nakupy) (zoznam[String(x.datum).slice(0, 7)] ||= []).push(x);
        setBtcNakupy(zoznam);
      }
      if (!r?.vyplaty?.length) return;
      const podlaMesiaca: Record<string, { jerry: number; terezka: number; jerryFp: number }> = {};
      for (const v of r.vyplaty) {
        const mk = v.datum.slice(0, 7);
        const e = (podlaMesiaca[mk] ||= { jerry: 0, terezka: 0, jerryFp: 0 });
        const czk = v.czk || 0;
        // „FP spain" nie je bežná výplata — v Exceli má vlastný riadok.
        // „Jose FP" (25. 11. 2026) je to isté — platba Josému za Guillerma.
        if (/fp\s*spain|(^|\s)jos[eé](\s|$)/i.test(v.poznamka)) e.jerryFp += czk;
        else if (v.kto === "terezka") e.terezka += czk;
        else if (v.kto === "jerry") e.jerry += czk;
        // Poznámka bez mena („Vyplata") sa delí na polovicu — ROVNAKO ako
        // neurčená výplata z banky o pár riadkov nižšie. Predtým padla celá
        // Jerrymu, takže tá istá neurčitosť sa v dvoch zdrojoch čítala
        // dvoma spôsobmi a dlhy sa líšili podľa toho, ktorou cestou peniaz
        // odišiel. V knihe je zatiaľ jediná taká (jún 2026, 997 Kč — mesiac
        // z Excelu, ten sa importom neprepisuje), takže sa tým nič nehýbe.
        else { e.jerry += czk / 2; e.terezka += czk / 2; }
      }
      if (nastavBtcVyplaty(podlaMesiaca)) setFioTik((x) => x + 1);
      return true;
    }).catch(() => false).then((ok) => {
      if (nastavZdrojDlhu("btc", ok !== false)) setFioTik((x) => x + 1);
    });
  }, []);

  // Barterové členstvá (Sofia) sa započítavajú ako splátka Jarkovho dlhu —
  // cenu balíčka vie PTminder, takže sa neprepisuje ručne.
  //
  // RAZ VIDENÝ BARTER JE ZÁZNAM V DLHOVEJ KNIHE, NIE SNÍMKA.
  //
  // `data.packages` je momentka aktuálnych balíčkov: keď Sofiin balíček
  // (20. 7. – 13. 9., 7 790 Kč) po skončení platnosti vypadne z exportu,
  // júl by zo vstupu zmizol a setter by ho vynuloval — Jarkov dlh by SPÄTNE
  // narástol o 7 790 Kč (revízia 19. 8. 2026). Splátka dlhu sa ale nedá
  // „odstať": čo sa raz započítalo, je história. Preto sa videné mesiace
  // ukladajú do vzas_settings a vstup pre setter je zjednotenie — snímka má
  // prednosť (kým balíček v exporte JE, oprava ceny sa prenesie), uložené
  // mesiace prežijú jej koniec. Oprava starého záznamu = ručne v nastaveniach.
  useEffect(() => {
    void (async () => {
      const podlaMesiaca: Record<string, number> = {};
      for (const p of barterovePredaje(data)) {
        const mk = p.validFrom.slice(0, 7);
        podlaMesiaca[mk] = (podlaMesiaca[mk] || 0) + p.payment;
      }
      const nastavenia = await fetchVzasSettings().catch(() => ({} as Record<string, unknown>));
      const ulozene = (nastavenia["barter_jarek"] || {}) as Record<string, number>;
      const spolu: Record<string, number> = { ...ulozene, ...podlaMesiaca };
      const pribudlo = Object.keys(spolu).some((mk) => spolu[mk] !== ulozene[mk]);
      if (pribudlo) void saveVzasSetting("barter_jarek", spolu);
      if (nastavJarekZTrackera(spolu)) setFioTik((x) => x + 1);
    })();
  }, [data.packages, data.balickyKokpit]);

  // Náklady z banky sa načítajú raz pre celú appku — model je modulový, takže
  // ich potrebuje aj dlaždica Zisk na dashboarde, nielen obrazovka VZAS.
  const [, setFioTik] = useState(0);
  const [bankaSumy, setBankaSumy] = useState<BankovyMesiac>({});
  /** Výdavky na potvrdenie alebo bez kategórie, po mesiacoch (krok Fio). */
  const [bankaNaPotvrdenie, setBankaNaPotvrdenie] = useState<Record<string, number>>({});
  /**
   * Ktoré to sú, menom (7. 12. 2026: Jerry odklikal Náklady a zámok ďalej
   * hlásil „4 výdavky" — boli pod filtrami Výplaty a Súkromné).
   */
  const [bankaNaPotvrdenieKto, setBankaNaPotvrdenieKto] = useState<Record<string, string[]>>({});
  const [bankaPohyby, setBankaPohyby] = useState<Record<string, Record<string, Pohyb[]>>>({});
  /** Staršie pohyby, ktoré nesedia s neskôr naučeným pravidlom (nesediSPravidlom). */
  const [pravidloNesedi, setPravidloNesedi] = useState<NesediSPravidlom[]>([]);
  /** Náklady, ktoré sa už zámerne neplatia (PTminder od 12/2026). */
  const [ukonceneNaklady, setUkonceneNaklady] = useState<UkoncenyNaklad[]>([]);
  const ulozUkoncene = useCallback(async (z: UkoncenyNaklad[]) => {
    const ok = await saveVzasSetting(UKONCENE_KLUC, z);
    if (ok) setUkonceneNaklady(z);
    return ok;
  }, []);
  /** Nákupy z BTC po mesiacoch — pre rozpis bunky aj pre kontrolu dvojitého zápisu. */
  const [btcNakupy, setBtcNakupy] = useState<Record<string, BtcNakup[]>>({});
  /** Výbery z BTC peňaženky, ku ktorým sa nenašla faktúra — náklad chýba v P&L. */
  const [btcBezDokladu, setBtcBezDokladu] = useState<BtcNakup[]>([]);
  /** Platby s ručne potvrdeným párom — patria na obrazovku párovania, nie medzi výstrahy. */
  const [btcSparovane, setBtcSparovane] = useState<BtcNakup[]>([]);
  /**
   * Ručne potvrdené páry: id výberu z knihy → čísla faktúr.
   *
   * Automatika páruje podľa sumy, lenže suma v Kč sa z bitcoinu odvodzuje
   * kurzom a platobná brána si berie spread — 3,5 % rozdiel je bežný, nie
   * chyba. Žiadna tolerancia to nespraví spoľahlivo: úzka nenájde nič, široká
   * spáruje nesprávne. Preto posledné slovo má človek a jeho rozhodnutie sa
   * pamätá; automatika sa doň už nemieša.
   */
  const [btcParovanie, setBtcParovanie] = useState<Record<string, string[]>>({});
  /** Rozdelenie/priradenie pohybov — split telefónov, ručný príjem, vrátenia.
   *  Kľúč = dedup_key pohybu (viď pohybSplit.pohybKluc). */
  const [pohybSplits, setPohybSplits] = useState<PohybSplits>({});
  /** Posledný zapísaný stav hotovosti — jeden z krokov uzávierky. */
  /**
   * PEŇAŽNÁ VERZIA — jedno počítadlo, ktoré prepočíta všetko okolo peňazí.
   *
   * Kontrola 24. 9. 2026 našla sedem miest, kde zápis prešiel, ale číslo sa
   * nepohlo: zaradenie pohybu do kategórie, import výpisu, zápis zošita,
   * faktúry, stav hotovosti v obálke, zámok mesiaca, hromadné zaradenie
   * Jarvisom. Dôvod bol vždy ten istý — peňažný stav v App sa číta raz pri
   * štarte alebo z efektu, ktorého závislosti sa tým zápisom nezmenia.
   * `actions.refresh()` nepomáha: ten sťahuje iba /api/data, a tieto veci
   * žijú v /api/fio, /api/faktury, /api/periods a vo vzas_settings.
   *
   * Preto jedno číslo v závislostiach všetkých peňažných efektov a jedna
   * akcia, ktorú zavolá každý, kto s peniazmi pohol. Sedem záplat by znamenalo
   * ôsme miesto, na ktoré sa zabudne.
   */
  const [penazVerzia, setPenazVerzia] = useState(0);
  // Obrazovky, ktoré zapisujú, sú zanorené hlboko a je ich vyše desať —
  // signál je preto modulový, nie prop. Detaily v obnovaSignal.ts.
  useEffect(() => pocuvaj("peniaze", () => setPenazVerzia((v) => v + 1)), []);
  const [kalVerzia, setKalVerzia] = useState(0);
  useEffect(() => pocuvaj("kalendar", () => setKalVerzia((v) => v + 1)), []);
  /** Uložené rozdelenia a páry sú načítané — banka sa bez nich spočíta zle. */
  const [nastaveniaHotove, setNastaveniaHotove] = useState(false);
  const [stavHotovosti, setStavHotovosti] = useState<{ hotovost: number; datum: string } | null>(null);
  /** Faktúry, ktoré zatiaľ nemajú platbu — ponuka pri ručnom párovaní. */
  /** Položky faktúr bez kategórie po mesiacoch — krok „Alza" v uzávierke. */
  const [fakturyNezaradene, setFakturyNezaradene] = useState<Record<string, number>>({});
  /** Koľko dokladov má mesiac — „nič za mesiac" a „všetko vybavené" nie je to isté. */
  const [fakturyMesiaca, setFakturyMesiaca] = useState<Record<string, number>>({});
  /** Doklady, ktoré Jerry ešte neoznačil za vybavené (krok Alza). */
  const [fakturyNepotvrdene, setFakturyNepotvrdene] = useState<Record<string, number>>({});
  /**
   * Bankové pohyby rozpísané podľa faktúry (Alza) → čísla dokladov a počet
   * položiek. Kontrola peňazí z toho povie „rozpísané podľa faktúry" alebo
   * „chýba faktúra" a takýto pohyb sa nepotvrdzuje (Jerry, 24. 11. 2026).
   */
  const [fakturyPohybov, setFakturyPohybov] = useState<Record<string, { cisla: string[]; poloziek: number }>>({});
  const [volneFaktury, setVolneFaktury] = useState<{ cislo: string; datum: string; celkom: number; dodavatel: string; obsadena?: boolean }[]>([]);
  useEffect(() => {
    void fetchVzasSettings().then((st) => {
      const p = st["btc_parovanie"];
      if (p && typeof p === "object") setBtcParovanie(p as Record<string, string[]>);
      setUkonceneNaklady(citajUkoncene(st[UKONCENE_KLUC]));
      const sp = st["pohyb_splits"];
      if (sp && typeof sp === "object") setPohybSplits(sp as PohybSplits);
      const h = st["stav_penazi"] as { hotovost: number; fio?: number; datum: string } | undefined;
      if (h && typeof h.hotovost === "number") {
        setStavHotovosti(h);
        setHotovostStav({ suma: h.hotovost, datum: h.datum });
      }
      // Účet: automatický zostatok z výpisu má prednosť; ručný `stav_penazi.fio`
      // zostáva len ako náhrada pre stav spred prvého importu s hlavičkou.
      const fz = st["fio_zostatok"] as { suma: number; datum: string } | undefined;
      if (fz && typeof fz.suma === "number") setUcetStav({ suma: fz.suma, datum: fz.datum });
      else if (h && typeof h.fio === "number") setUcetStav({ suma: h.fio, datum: h.datum });
      // Uložené opravy P&L, kategórie a mzdové nastavenia patria do modelu
      // CENTRÁLNE — pôvodne ich načítavali až karty Peniaze→P&L a Mzdy pri
      // svojom otvorení, takže Kvartálne otvorené rovno po štarte počítalo
      // bez Jerryho opráv. Rovnaká trieda chyby ako tržby nižšie.
      let zmena = false;
      const o = st["pnl_overrides"];
      if (o && typeof o === "object" && nastavPnlOverrides(o as never)) zmena = true;
      const kat = st["pnl_kategorie"];
      if (kat && typeof kat === "object" && nastavZmenyKategorii(kat as never)) zmena = true;
      const sal = st["salary_personal"];
      if (sal && typeof sal === "object" && nastavVyplaty(sal as never)) zmena = true;
      if (zmena) setFioTik((x) => x + 1);
    }).catch(() => {}).then(() => {
      nastavZdrojDlhu("nastavenia", true);
      setNastaveniaHotove(true);
    });
  }, [penazVerzia]);
  /** Uloží rozdelenie/priradenie jedného pohybu a prepočíta P&L. Prázdny
   *  zoznam = priradenie zrušené (pohyb sa vráti k svojmu bežnému správaniu). */
  const nastavPohybSplit = useCallback((kluc: string, casti: SplitCiast[]) => {
    setPohybSplits((prev) => {
      const next = { ...prev };
      if (casti.length) next[kluc] = casti;
      else delete next[kluc];
      void saveVzasSetting("pohyb_splits", next);
      return next;
    });
    setFioTik((x) => x + 1);
  }, []);
  /** Uloží pár a hneď prepočíta náklady. */
  const sparujBtc = useCallback((idVyberu: number, faktury: string[]) => {
    setBtcParovanie((prev) => {
      const next = { ...prev };
      if (faktury.length) next[String(idVyberu)] = faktury;
      else delete next[String(idVyberu)];
      void saveVzasSetting("btc_parovanie", next);
      return next;
    });
  }, []);
  /**
   * Udalosti z Google Kalendára — predbežná vrstva pre grafy.
   *
   * Načítava sa TU, nie v karte Kalendár: predikcie ich potrebujú aj vtedy, keď
   * na tú kartu nikto nešiel. Je to tá istá lekcia ako pri tržbách — čo sa
   * spúšťa len ako vedľajší účinok návštevy obrazovky, chýba presne vtedy, keď
   * tú obrazovku nikto neotvorí.
   */
  const [kalUdalosti, setKalUdalosti] = useState<KalUdalost[]>([]);
  /** Objednané tréningy ďaleko dopredu — len klient a deň (karta Balíčky). */
  const [buduceTreningy, setBuduceTreningy] = useState<{ klient: string | null; zaciatok: string }[]>([]);
  // Porovnania s PTminderom (dochádzka, hodiny, tržby) sú od 20. 10. 2026
  // vypnuté — do PTmindera sa nezapisuje (odchod z PTmindera, krok 3).
  /** Surové riadky vlastnej evidencie — kŕmia fronty „Bez balíčka" a „Dlhujú". */
  const [balickyRiadky, setBalickyRiadky] = useState<BalicekRiadok[]>([]);
  /**
   * /api/balicky zlyhalo (21. 10. 2026). Bez balíčkov z Kokpitu vyzerá
   * každý nahodený balíček ako chýbajúci a hodiny idú do mínusu — predtým
   * sa chyba prehltla a obrazovky to ukázali ako pravdu. Pás navrchu to
   * hovorí nahlas; zhasne pri prvom úspešnom načítaní.
   */
  const [balickyChyba, setBalickyChyba] = useState(false);
  /** Platby zapísané v Kokpite — bez nich by každý nahodený balíček vyzeral ako dlh. */
  const [vlastnePlatby, setVlastnePlatby] = useState<PlatbaRiadok[]>([]);
  const [platbyCakaju, setPlatbyCakaju] = useState(0);
  // Zmeny v kalendári si App drží kvôli Jarvisovi. Test 11. 8.: na „kde vidím
  // zrušené tréningy" odpovedal, že ich appka nesleduje — pritom ich sleduje
  // od 31. 7. a v tej chvíli ich mala v databáze 18. Nevidel ich, lebo
  // kalendár si sťahovala len obrazovka Kalendár, do kontextu nešiel.
  const [kalZmeny, setKalZmeny] = useState<KalZmena[]>([]);
  /**
   * Tréningy, ktoré z kalendára zmizli až po tom, čo sa mali konať.
   *
   * Nedá sa z nich automaticky nič vyvodiť (viď migráciu 0084), tak sa
   * Kokpit pýta. Kým nie je odpoveď, tréning sa nepočíta.
   */
  const [sporneKonanie, setSporneKonanie] = useState<SporneKonanie[]>([]);
  // Guillermo (FP Spain) záznamy + jeho tréningy — do Jarvisovho kontextu, nech
  // vie zostatok sedení. Berú sa z toho istého /api/kalendar fetchu ako udalosti.
  const [guillermoZazn, setGuillermoZazn] = useState<{ datum: string; druh: string; hodiny: number }[]>([]);
  const [guillermoUdal, setGuillermoUdal] = useState<KalUdalost[]>([]);
  /**
   * Moja dochádzka (14. 11. 2026) — súkromné aktivity oboch trénerov, len na
   * notifikácie „Box — dnes posledný tréning“. Karta si dáta ťahá sama.
   */
  const [dochadzka, setDochadzka] = useState<{ d: DataDochadzky; udalosti: UdalostDochadzky[]; teraz: string } | null>(null);
  useEffect(() => {
    const nacitaj = () => void fetch("/api/moja-dochadzka?vsetci=1", { credentials: "same-origin", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { ok?: boolean; aktivity?: DataDochadzky["aktivity"]; nakupy?: DataDochadzky["nakupy"]; udalosti?: UdalostDochadzky[]; teraz?: string } | null) => {
        if (j?.ok) setDochadzka({ d: { aktivity: j.aktivity || [], nakupy: j.nakupy || [] }, udalosti: j.udalosti || [], teraz: j.teraz || "" });
      })
      .catch(() => undefined);
    nacitaj();
    return pocuvaj("kalendar", nacitaj);
  }, []);
  /** Zmeny, ktoré ešte nikto nevysvetlil — `vysvetlene = 0`. */
  const [kalNevysvetlene, setKalNevysvetlene] = useState<KalZmena[]>([]);
  /**
   * Komu kedy naposledy odišla SMS (audit) — pre notifikáciu „posledná
   * hodina / mínus". Načíta sa pri štarte a po každej odoslanej SMS
   * (signál „sms"), inak by klient po správe z kroku 2 ostal svietiť.
   */
  const [smsOdoslane, setSmsOdoslane] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    const nacitaj = () => void fetch("/api/sms?odoslane=1", { credentials: "same-origin", cache: "no-store" })
      .then((r) => r.json()).then((j) => setSmsOdoslane(j?.ok ? (j.odoslane || {}) : {}))
      .catch(() => setSmsOdoslane({}));
    nacitaj();
    return pocuvaj("sms", nacitaj);
  }, []);
  // Ktoré mesiace sú uzavreté. Jarvis to potrebuje vedieť, aby nenavrhoval
  // opravy v zamknutom mesiaci a vedel povedať „júl sa už dá zamknúť".
  /** Hlavné dáta sú načítané — až potom sa smú spustiť ďalšie ťažké dopyty. */
  const [dataHotove, setDataHotove] = useState(false);
  // Hodiny a hodiny navyše už sú v modeli (efekty nad data.sessions vyššie).
  useEffect(() => {
    if (dataHotove && nastavZdrojDlhu("treningy", data.sessions.length > 0)) setFioTik((x) => x + 1);
  }, [dataHotove, data.sessions]);
  /**
   * BALÍČEK PRVÝM TRÉNINGOM — automaticky (Jerry, 4. 10. 2026: „balíčky
   * vznikajú automaticky začatím prvej hodiny"). Server prejde klientov
   * a tomu, kto trénuje bez balíčka, ho založí (`/api/balicky` akcia
   * `automaticky`). S ODSTUPOM po načítaní: ťažké dopyty naraz zhodili
   * 1. 9. 2026 worker (viď nižšie); a najviac raz za 10 minút na kartu.
   */
  useEffect(() => {
    if (!dataHotove) return;
    try {
      const kluc = "psb-automaticke-balicky";
      const posledne = Number(sessionStorage.getItem(kluc) || 0);
      if (Date.now() - posledne < 10 * 60 * 1000) return;
      sessionStorage.setItem(kluc, String(Date.now()));
    } catch { /* bez úložiska sa beží pri každom načítaní — server je idempotentný */ }
    const t = setTimeout(() => {
      void fetch("/api/balicky", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ akcia: "automaticky" }),
      }).then(async (r) => {
        const j = await r.json().catch(() => null) as { ok?: boolean; vznikli?: unknown[]; error?: string } | null;
        if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
        if (j.vznikli?.length) oznam("klienti");
      }).catch((e: unknown) => {
        // Nezhltnúť: balíček, ktorý nevznikol, je klient bez zostatku a dlhu.
        const sprava = e instanceof Error ? e.message : String(e);
        setChybaZapisu(`Automatické balíčky sa nezaložili (${sprava.slice(0, 120)}). Skúsi sa to znova pri ďalšom otvorení a v noci.`);
        void fetch("/api/chyba-prehliadaca", {
          method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
          body: JSON.stringify({ sprava: `automatické balíčky: ${sprava}`.slice(0, 500), adresa: window.location.href.slice(0, 300), sirka: window.innerWidth, ua: navigator.userAgent.slice(0, 200) }),
        }).catch(() => {});
      });
    }, 8000);
    return () => clearTimeout(t);
  }, [dataHotove]);
  const [zamknuteMesiace, setZamknuteMesiace] = useState<string[]>([]);
  useEffect(() => {
    void fetchPeriods().then(({ periods }) => setZamknuteMesiace(periods.filter((p) => p.locked).map((p) => p.month)));
  }, [penazVerzia]);
  /**
   * Kalendár čaká na /api/data. NIE je to kozmetika, je to oprava výpadku.
   *
   * 1. 9. 2026 appka ukazovala nulu klientov a „dáta len k — —". Nebola to
   * chyba v dátach ani v prihlásení: `/api/data` (928 kB) a `/api/kalendar`
   * vyštartovali NARAZ a worker na oboch vrátil 500. Zmerané v prehliadači —
   * samostatne `/api/data` vráti 200, spolu s kalendárom padnú obe.
   *
   * A padne to ticho: `fetchData()` pri neúspechu vráti EMPTY_DATA, takže
   * appka nevyzerá rozbito, len prázdno — a to sa nedá odlíšiť od „ešte nič
   * nemáš nahraté".
   *
   * Je to tá istá lekcia ako pri sťahovaní dvoch kalendárov 29. 8.: ťažká
   * práca patrí do jednej požiadavky na jeden zdroj, nie do dvoch naraz.
   */
  useEffect(() => {
    if (!dataHotove) return;
    void fetch("/api/balicky", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; balicky?: BalicekRiadok[] }) => {
        if (j.ok) { setBalickyRiadky(j.balicky || []); setBalickyChyba(false); } else setBalickyChyba(true);
      })
      .catch(() => setBalickyChyba(true));
    void fetch("/api/platby?klient=1", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; platby?: PlatbaRiadok[] }) => { if (j.ok) setVlastnePlatby(j.platby || []); })
      .catch(() => undefined);
    void fetch("/api/platby", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; nepriradene?: unknown[] }) => {
        if (!j.ok) return;
        setPlatbyCakaju((j.nepriradene || []).length);
      })
      .catch(() => undefined);
  }, [dataHotove, penazVerzia]);

  useEffect(() => {
    if (!dataHotove) return;
    void fetch("/api/kalendar", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; udalosti?: KalUdalost[]; zmenyHistoria?: KalZmena[]; zmeny?: KalZmena[]; guillermo?: { datum: string; druh: string; hodiny: number }[]; guillermoUdalosti?: KalUdalost[]; buduceTreningy?: { klient: string | null; zaciatok: string }[]; sporneKonanie?: SporneKonanie[] }) => {
        if (!j.ok || !Array.isArray(j.udalosti)) return;
        setKalUdalosti(j.udalosti);
        if (Array.isArray(j.guillermo)) setGuillermoZazn(j.guillermo);
        if (Array.isArray(j.guillermoUdalosti)) setGuillermoUdal(j.guillermoUdalosti);
        if (Array.isArray(j.buduceTreningy)) setBuduceTreningy(j.buduceTreningy);
        if (Array.isArray(j.zmenyHistoria)) setKalZmeny(j.zmenyHistoria);
        if (Array.isArray(j.sporneKonanie)) setSporneKonanie(j.sporneKonanie);
        // Nevysvetlené zmeny idú do registra — dovtedy o nich vedel len ten,
        // kto sám zašiel do Kalendára.
        if (Array.isArray(j.zmeny)) setKalNevysvetlene(j.zmeny);
        // Objednané hodiny idú do predikcie tržieb — centrálne, aby dashboard,
        // grafy, Financie aj VZAS počítali z toho istého.
        const dnes = dnesPraha();
        const objednane: Record<string, number> = {};
        for (const u of j.udalosti) {
          if ((u.typ !== "trening" && u.typ !== "uvodny") || !u.klient) continue;
          if (u.zaciatok.slice(0, 10) < dnes) continue;
          objednane[u.klient] = (objednane[u.klient] || 0) + 1;
        }
        if (nastavObjednaneZKalendara(objednane)) setFioTik((x) => x + 1);
      })
      .catch(() => {});
  }, [dataHotove, kalVerzia]);


  /**
   * Vysvetlenie z registra sa doručí Kalendáru.
   *
   * Jerry odpovie „dnes zrušil, štípla ho včela" na upozornenie o dnešnom
   * tréningu — a Kalendár sa o dva dni pýta, prečo tá hodina zmizla. Sú to
   * dve tabuľky a nič ich nespájalo, takže tú istú vetu musel napísať dvakrát.
   *
   * Veta počká pod kľúčom `kalvysv|meno|dátum`, lebo v okamihu odpovede
   * zrušenie ešte v dátach nie je — kalendár sa sťahuje ráno a večer. Tento
   * efekt beží po každom načítaní zmien a priradí ju, keď sa objaví.
   *
   * Podmienky sú v `parujVysvetlenia` a sú zámerne prísne: jediná nevysvetlená
   * zmena pre toho človeka, do týždňa od odpovede. Priradiť vetu k nesprávnemu
   * zrušeniu je horšie než sa spýtať dvakrát — Kalendár by prestal pýtať a
   * hodina by zostala bez dôvodu navždy.
   */
  useEffect(() => {
    const { hotove, expirovane } = parujVysvetlenia(data.anomalyAck || {}, kalNevysvetlene);
    if (!hotove.length && !expirovane.length) return;
    // Vypršané vety sa mažú — inak by sa v tabuľke hromadili navždy.
    for (const key of expirovane) actions.ackAnomaly(key, "", false);
    if (!hotove.length) return;
    void (async () => {
      for (const h of hotove) {
        // Veta sa z fronty maže AŽ PO potvrdenom zápise. Predtým ju zmazal aj
        // neúspešný POST — vysvetlenie bolo preč nadobro a Kalendár sa pýtal
        // na zmenu, ktorú Jerry už raz vysvetlil.
        const r = await fetch("/api/kalendar", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ akcia: "vysvetli", id: h.id, poznamka: h.poznamka }),
        }).then((x) => x.json()).catch(() => null);
        if (r?.ok) actions.ackAnomaly(h.key, "", false);
      }
      const j = await fetch("/api/kalendar", { credentials: "same-origin" }).then((r) => r.json()).catch(() => null);
      if (j?.ok && Array.isArray(j.zmeny)) setKalNevysvetlene(j.zmeny);
      if (j?.ok && Array.isArray(j.zmenyHistoria)) setKalZmeny(j.zmenyHistoria);
    })();
  }, [kalNevysvetlene, data.anomalyAck]); // eslint-disable-line react-hooks/exhaustive-deps

  // Kalendár ide do registra spolu s dátami: bez neho appka verí len exportu
  // z PTmindera a hlási „14 dní bez tréningu" na klienta, ktorý bol včera.
  const register = useMemo(() => registerZ({ buduceTreningy, capacity, clients, data, kalUdalosti, kalZmeny, sixM }), [data, clients, sixM, capacity, kalUdalosti, kalZmeny, buduceTreningy]);

  const [bankaPrijmy, setBankaPrijmy] = useState<Record<string, number>>({});
  const [btcPrijmy, setBtcPrijmy] = useState<Record<string, number>>({});
  // Surový zoznam BTC platieb, nielen mesačné súčty. Kontrola proti PTminderu
  // potrebuje jednotlivé platby — a odkedy z nej chodia notifikácie, potrebuje
  // ich aj register, nielen karta vo Financiách.
  const [btcPlatby, setBtcPlatby] = useState<BtcKnihaPlatba[]>([]);
  /** Dnešný kurz z BTC appky — bez neho sa dnešná hodnota netvrdí. */
  const [btcKurz, setBtcKurz] = useState<{ kurz: number | null; kedy: string | null }>({ kurz: null, kedy: null });
  /**
   * Výplaty, nákupy a cieľ z BTC appky — surové, pre Jarvisov kontext.
   *
   * Kokpit ich sťahoval už predtým, ale rozpúšťal si ich do mesačných súčtov
   * pre P&L a jednotlivé riadky zahodil. Jarvis tak o rezerve vedel len
   * celkovú sumu. Jerry, 3. 9. 2026: „je možné, aby Jarvis videl aj do BTC
   * appky?" Vidí — celá kniha má 99 riadkov a zmestí sa do kontextu celá,
   * takže netreba ani nový nástroj, ani dopyt navyše.
   */
  const [btcKniha, setBtcKniha] = useState<{
    vyplaty: { datum: string; sats: number; czk: number | null; poznamka?: string; kto?: string }[];
    nakupy: { datum: string; sats: number; czk: number | null; poznamka?: string }[];
    cielSats: number | null;
  }>({ vyplaty: [], nakupy: [], cielSats: null });
  const [btcSatsKlienti, setBtcSatsKlienti] = useState<Record<string, number>>({});
  const [hotovostMesiace, setHotovostMesiace] = useState<Set<string>>(new Set());
  /**
   * ZOŠIT V UZÁVIERKE UŽ LEN KONTROLUJE (Jerry, 30. 11. 2026). Zapisuje sa
   * každý týždeň v Kontrole peňazí; uzávierka sa pýta, či je mesiac zapísaný
   * (posledný deň zo zošita) a či pri ňom nečakajú otázky na zdvojenie —
   * tie isté, ktoré ukazuje karta zošita (`/api/zosit`, `najdiZdvojenia`).
   * `null` = nepodarilo sa overiť; vtedy krok hotový nie je.
   */
  const [hotovostPosledny, setHotovostPosledny] = useState<Record<string, string>>({});
  const [zositOtazky, setZositOtazky] = useState<Record<string, number> | null>({});
  useEffect(() => {
    let zivy = true;
    void fetch("/api/zosit", { credentials: "same-origin" })
      .then((r) => r.json() as Promise<{ ok?: boolean; podozrenia?: { riadok: { datum: string } }[] }>)
      .then((j) => {
        if (!zivy) return;
        if (!j?.ok) { setZositOtazky(null); return; }
        const m: Record<string, number> = {};
        for (const p of j.podozrenia || []) { const k = String(p.riadok?.datum || "").slice(0, 7); if (k) m[k] = (m[k] || 0) + 1; }
        setZositOtazky(m);
      })
      .catch(() => { if (zivy) setZositOtazky(null); });
    return () => { zivy = false; };
  }, [hotovostMesiace]);
  // Kedy sa naposledy čítal text webu. Sťahovanie musí spustiť človek (nočná
  // úloha už raz workera zhodila, je to napísané vo wrangler.jsonc), ale
  // PAMÄTAŤ si to nemusí — po mesiaci sa pripomenie samo.
  const [webNaposledy, setWebNaposledy] = useState<string | null>(null);
  useEffect(() => {
    void fetch("/api/web-obsah", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((j: { naposledy?: string | null }) => setWebNaposledy(j?.naposledy ?? null))
      .catch(() => {});
  }, []);
  // Príspevky z Instagramu — ŽIVÝ zdroj pre Jarvisov kontext. Dovtedy sa
  // kategórie brali zo statického súboru, ktorý sa so živou tabuľkou zhodol
  // na 62 % a končil júnom.
  // `igVerzia` je v závislostiach kontextu nižšie zámerne: príspevky prídu
  // až po prvom vykreslení a bez nej by Jarvis dostal kontext spočítaný
  // z prázdneho zoznamu — teda zo statického súboru, ktorý má nahradiť.
  const [igVerzia, setIgVerzia] = useState(0);
  const [mktVerzia, setMktVerzia] = useState(0);
  useEffect(() => {
    void fetch("/api/meta?co=instagram", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((j: { prispevky?: { mesiac: string; typ: string; kategoria: string; hook: string; ulozenia: number; videnia: number; zdielania: number; viewRate: number; permalink: string }[] }) => {
        if (nastavIgPrispevky(j.prispevky || [])) setIgVerzia((x) => x + 1);
      })
      .catch(() => {});
  }, []);

  /**
   * Odtlačok posledných nahratí. Závislosť na samotnom `data.uploadLog` púšťala
   * `/api/marketing` dvakrát pri každom štarte (prázdny zoznam, potom `/api/data`)
   * a znova pri každej obnove dát, lebo pole je zakaždým nové (1. 11. 2026).
   */
  const odtlacokNahrati = JSON.stringify((data.uploadLog || []).slice(0, 3));
  useEffect(() => {
    if (!dataHotove) return;
    void fetch("/api/marketing", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((j: Record<string, never[]> & { gadsValuta?: string }) => {
        setWebMetriky({ gsc: (j.gscMesacne as never[]) || [], ga4: (j.ga4 as never[]) || [] });
        setKanalyMesiace([...new Set(((j.kanaly as { mesiac: string }[]) || []).map((k) => String(k.mesiac)))]);
        // Marketingové moduly napĺňala DOTERAZ len obrazovka Marketing.
        //
        // Dôsledok: kto otvoril Kokpit rovno na Jarvisovi, dostal kontext bez
        // stránok webu — 17. 8. 2026 tvrdil, že „text webu je natiahnutý na 0
        // stránkach", hoci ich bolo 77. Neplatilo to teda podľa dát, ale podľa
        // toho, na ktorú záložku človek predtým klikol. Appka to teraz načíta
        // sama pri štarte a `mktVerzia` prepočíta Jarvisov kontext.
        nastavMarketingZImportu((j.mesacne as never[]) || [], (j.top as never[]) || []);
        nastavWebZImportu((j.ga4 as never[]) || [], (j.gscMesacne as never[]) || [], (j.gscDopyty as never[]) || [], (j.gscStrany as never[]) || [], (j.ga4Strany as never[]) || [], (j.gscZariadenia as never[]) || []);
        nastavAdsZImportu((j.gadsKampane as never[]) || [], (j.gadsDopyty as never[]) || [], j.gadsValuta || "");
        nastavWebStranky((j.webStranky as never[]) || []);
        nastavWebRychlost((j.webRychlost as never[]) || []);
        nastavKanaly((j.kanaly as never[]) || []);
        setMktVerzia((x) => x + 1);
      })
      .catch(() => {});
    // Znova po každom nahratí (zmení sa `uploadLog`) — inak krok uzávierky
    // „Metricool" ostal neodškrtnutý až do obnovenia stránky (5. 10. 2026).
  }, [dataHotove, odtlacokNahrati]);


  // Náklady od júla 2026 tečú z banky — Excel končí júnom. Sčítajú sa výdavky
  // podľa kategórie a mesiaca a zapíšu sa do P&L; staršie mesiace zostávajú
  // z Excelu, aby sa dali oboje porovnať.
  useEffect(() => {
    /**
     * ČAKÁ NA `/api/data` (kontrola po nasadení, 1. 11. 2026). Prechod číta
     * `peniazeOd`, ktorý prichádza až z `/api/data`, a od neho závisia Iné príjmy
     * v P&L (`prijemDoPnl`). Keď Fio dobehlo prvé, október mal príjmy 249 969,
     * keď druhé, 251 062 (o tringelt 114 a dobrytextil 979) — podľa toho, ktorý
     * dopyt vyhral, a nič to už neprepočítalo. Rovnaký zisk ukazovala Dnes aj
     * Uzávierka. `data.peniazeOd` v závislostiach je pre prípad, že prvé
     * `/api/data` zlyhalo a dáta prišli až s neskoršou obnovou.
     */
    if (!dataHotove || !nastaveniaHotove) return;
    void fetch("/api/fio", { credentials: "same-origin" })
      .then((r) => { if (!r.ok) throw new Error(`/api/fio ${r.status}`); return r.json(); })
      .then(async (j: FioOdpoved & { ok?: boolean }) => {
        // Chyba databázy príde ako 200 s `ok: false` a prázdnym zoznamom.
        if (j.ok === false) throw new Error("/api/fio ok: false");
        // Výpočet žije v lib/psb/peniazeZFio.ts — volá ho aj server pre Jarvisa.
        const fa: FaPol[] = await fetch("/api/faktury", { credentials: "same-origin" })
          .then((r) => r.json())
          .then((x: { polozky?: FaPol[] }) => x.polozky || [])
          .catch(() => [] as FaPol[]);
        const r = spocitajPeniazeZFio(j, fa, { pohybSplits, btcParovanie, btcNakupy, peniazeOd: peniazeOdRef.current });
        setFakturyNezaradene(r.fakturyNezaradene);
        setFakturyMesiaca(r.fakturyMesiaca);
        setFakturyNepotvrdene(r.fakturyNepotvrdene);
        setBtcBezDokladu(r.btcBezDokladu);
        setBtcSparovane(r.btcSparovane);
        setVolneFaktury(r.volneFaktury);
        if (nastavRozpis(r.rozpis)) setFioTik((x) => x + 1);
        setHotovostMesiace(r.hotovostMesiace);
        setHotovostPosledny(r.hotovostPosledny);
        setBankaSumy(r.sumy);
        setBankaNaPotvrdenie(r.naPotvrdenie);
        setBankaNaPotvrdenieKto(r.naPotvrdenieKto);
        setFakturyPohybov(r.fakturyKPohybom);
        setBankaPohyby(r.pohybyPodla);
        setPravidloNesedi(r.pravidloNesedi);
        setBankaPrijmy(r.prijmyBanka);
        if (nastavNakladyZFio(r.sumy, r.vyplaty)) setFioTik((x) => x + 1);
        if (nastavRucnePrijmy(r.rucnePrijmy)) setFioTik((x) => x + 1);
        if (nastavZdrojDlhu("banka", true)) setFioTik((x) => x + 1);
      })
      .catch(() => { if (nastavZdrojDlhu("banka", false)) setFioTik((x) => x + 1); });
  }, [dataHotove, nastaveniaHotove, data.peniazeOd, btcNakupy, btcParovanie, pohybSplits, penazVerzia]); // eslint-disable-line react-hooks/exhaustive-deps

  // Kontroly nad bankovými sumami. Register je jediné miesto, kam sa človek
  // pozerá, keď hľadá „čo mám spraviť" — ďalšia karta vedľa neho by znamenala
  // dve miesta na tú istú otázku.
  // Odloženie („pripomeň mi to o týždeň") nie je to isté ako vybavenie.
  // Appka poznala len „skryť navždy", takže odložiť sa dalo iba tak, že vec
  // zmizla — a s ňou aj pripomienka. Odložená položka sa vráti sama.
  //
  // Skladuje sa v tom istom poli ako poznámka k akceptácii, s predponou
  // „odlozene|DÁTUM|" — vlastnú tabuľku by si to nezaslúžilo a migrácia
  // existujúcich zápisov by bola drahšia než tento prefix.
  // Výpočet je v lib/psb/compute.ts, lebo ho potrebuje aj register sám a obe
  // pripomienky. Kým žil len tu, „Odložiť" fungovalo na menšine položiek a na
  // zvyšku znamenalo navždy — hoci tlačidlo svietilo na každom riadku.
  const stavPolozky = useCallback(
    (key: string, rodinaVstup?: string, platneOd?: string) => stavPolozkyRegistra(key, data.anomalyAck || {}, rodinaVstup, undefined, platneOd),
    [data.anomalyAck],
  );

  const kontrolaBanky = useMemo(() => kontrolaBankyZ({ bankaPohyby, bankaPrijmy, bankaSumy, btcBezDokladu, btcPlatby, btcPrijmy, clients, data, dochadzka, guillermoUdal, guillermoZazn, kalUdalosti, kalZmeny, pravidloNesedi, sixM, ukonceneNaklady, zamknuteMesiace, zapisy }), [bankaSumy, bankaPohyby, bankaPrijmy, btcPrijmy, btcPlatby, btcBezDokladu, data.payments, data.anomalyAck, kalUdalosti, clients, sixM, zapisy, guillermoZazn, guillermoUdal, pravidloNesedi, ukonceneNaklady, zamknuteMesiace, dochadzka]); // eslint-disable-line react-hooks/exhaustive-deps

  const zmenyMetrik = useMemo(() => zmenyMetrikZ({ data, webMetriky }), [data, webMetriky]);

  // Zoznam pre quick-poznámku v „+ Zápis": meno + existujúca poznámka, nech
  // sa edituje celá a nič sa slepo neprepíše.
  const zapisKlienti = useMemo(
    () => Object.values(clients).map((c) => ({ meno: c.name, poznamka: c.trainerNote || "" })).sort((a, b) => a.meno.localeCompare(b.meno)),
    [clients],
  );

  // Rituály: čo sa má zapísať a či je to zapísané. Doplnia sa do registra ako
  // ďalšie položky — nie ako samostatná karta. Register je jediné miesto, kam
  // sa človek pozerá, keď hľadá „čo mám spraviť"; druhý zoznam vedľa neho by
  // znamenal dve miesta na tú istú otázku.
  // Čo za uzatváraný mesiac ešte chýba. Odpovedať na otázky mesiaca nad
  // neúplnými číslami znamená písať odpoveď, ktorú bude treba prepísať —
  // pripomienka preto čaká a dovtedy hovorí, čo doplniť.
  const chybajuceDoklady = useMemo(() => chybajuceDokladyZ({ bankaSumy, data, hotovostMesiace, kanalyMesiace }), [data, bankaSumy, hotovostMesiace, kanalyMesiace]);

  const rituals = useMemo(() => ritualsZ({ chybajuceDoklady, stavHotovosti, zapisy }), [zapisy, chybajuceDoklady, stavHotovosti]);
  /**
   * Rituály pre „+ Zápis" — s tou istou odpoveďou a tým istým trénerom ako
   * register a ranná správa. Do 9. 10. 2026 dostával „+ Zápis" surové
   * rituály: „Vybavené" ich schovalo v registri aj na telefóne, ale v odznaku
   * „+ Zápis" ostali červené, a Terezka tam videla Jerryho stav hotovosti.
   */
  const ritualyZapisu = useMemo(() => {
    const ja = trenerZPrihlasenia(ktoSom);
    return rituals
      .filter((r) => !ja || !r.trener || r.trener === ja)
      .map((r) => {
        const odpovedane = stavPolozky(`zapis|${r.id}`).acked;
        return odpovedane ? { ...r, hotove: true, splatne: false } : r;
      });
  }, [rituals, ktoSom, stavPolozky]);
  // Veci, ktoré čakajú na vetu od človeka — dopyty bez dôvodu a nevysvetlené
  // zmeny v kalendári. Sú v jednom rade s ostatnými, aby sa na dashboarde
  // nemuselo hľadať na troch obrazovkách.
  const nezapisane = useMemo(() => nezapisaneZ({ clients, data, kalNevysvetlene, sporneKonanie }), [data.leads, clients, kalNevysvetlene, sporneKonanie, stavPolozky]);

  /**
   * Text webu je starší než mesiac.
   *
   * Jerry, 16. 8.: „súhlasím s tichou pripomienkou, ale daj to na 30 dní."
   * Bez nej Jarvis odpovedá na otázky o webe zo starej kópie — a to je horšie
   * než nevedieť, lebo to vyzerá ako odpoveď.
   */
  const kontrolaWebu = useMemo(() => kontrolaWebuZ({ webNaposledy, data }), [webNaposledy, stavPolozky]);

  /**
   * Sľuby dané človeku: SMS po úvodnom a 10 % za odporúčanie.
   *
   * Jerry si ich vypýtal 17. 8. 2026. Obe majú spoločné to, že sa nedajú
   * odvodiť zo žiadneho čísla — buď sa to spraví, alebo nie, a nikto sa
   * nedozvie. Kalendár vie o úvodnom v ten istý deň, PTminder až o pár dní
   * neskôr; SMS sa posiela hneď, tak sa berie kalendár.
   */
  /**
   * Otázka „prečo sa nevrátil" tam, kde sa Jerry aj tak pozerá.
   *
   * Pole na dôvod existovalo v Marketingu a bolo prázdne pri šiestich z trinástich
   * ľudí. Register je jediné miesto, ktoré otvára denne.
   */
  const dovody = useMemo(() => dovodyZ({ clients, data, kalUdalosti }), [clients, data.packages, data.balickyKokpit, kalUdalosti, data.anomalyAck]);

  const pripomienky = useMemo(() => pripomienkyZ({ data, kalUdalosti, kalZmeny }), [kalUdalosti, kalZmeny, data.leads, data.anomalyAck]);

  // Posledná hodina / mínus s tlačidlom na SMS (Jerry, 9. 10. 2026) — tá
  // istá funkcia ako v rannej správe na telefón (registerServer).
  const hodinyPolozky = useMemo(() => hodinyPolozkyZ({ clients, data, kalUdalosti, smsOdoslane }), [clients, kalUdalosti, data.platbyKokpit, data.balickyKokpit, smsOdoslane, data.anomalyAck, data.fakturyNaDalsi]);

  const registerAll = useMemo(() => registerAllZ({ data, dovody, hodinyPolozky, kontrolaBanky, kontrolaWebu, nezapisane, pripomienky, register, rituals, temaDna, zmenyMetrik }), [rituals, register, kontrolaBanky, zmenyMetrik, kontrolaWebu, pripomienky, dovody, nezapisane, hodinyPolozky, temaDna, data.anomalyAck]);

  // Notifikácie na Dnes BEZ kontroly peňazí — tá má kartu vo Workspace
  // (Jerry, 27. 10. 2026). Jarvis a uzávierka berú `registerAll` celý.
  const registerNaDnes = useMemo(() => {
    const ostatne = registerAll.filter((r) => !jeKontrolaPenazi(r.key) && !jeReklamaDozoru(r.key));
    // Reklamy: jedna notifikácia, ktorá preklikne do Dozoru reklám (27. 10. 2026).
    const reklamy = registerAll.filter((r) => jeReklamaDozoru(r.key) && !r.acked);
    if (!reklamy.length) return ostatne;
    const key = klucSuhrnuReklam(reklamy.map((r) => r.key));
    const suhrn = {
      key, category: "Rozhodnutie" as const, tone: (reklamy.some((r) => r.tone === "red") ? "red" : "orange") as "red" | "orange",
      title: `Skontrolovať reklamy (${reklamy.length})`,
      detail: `Skontrolovať reklamy — ${reklamy.length === 1 ? "jedna vec čaká" : `${reklamy.length} veci čakajú`} v Dozore reklám: ${reklamy.map((r) => r.title).join(" · ")}`,
      priority: Math.min(...reklamy.map((r) => r.priority)), client: "marketing|dozor", trener: "Jerry",
      ...stavPolozky(key),
    };
    return [...ostatne, suhrn].sort((a, b) => (a.acked === b.acked ? a.priority - b.priority : a.acked ? 1 : -1));
  }, [registerAll, stavPolozky]);

  // Jarvis dostáva CELÝ register vrátane kontrol nad bankou — inak by nevedel
  // o chýbajúcom nájme a na otázku „čo mi uniká" by odpovedal, že nič.
  // `vzasVerzia()` je v závislostiach zámerne: P&L sa napĺňa importom z banky
  // MIMO Reactu, takže bez nej by Jarvis dostal súhrn spočítaný ešte pred
  // načítaním nákladov — a odpovedal by na zisk z prázdnych čísel.
  // Čo bráni zamknutiu daného mesiaca. Jedno miesto, z ktorého číta aj
  // pripomienka na uzávierku, aj samotný zámok — dva rôzne zoznamy toho, čo
  // je „hotové", by sa časom rozišli.
  /**
   * Šesť krokov uzávierky ako STAV, nie ako odmietnutie.
   *
   * Predtým sa ten istý zoznam počítal len vtedy, keď Jerry klikol na zámok,
   * a vrátil sa ako veta „nedá sa, lebo…". To znamená, že sa dalo zistiť, čo
   * chýba, jedine pokusom o zamknutie — ako keby pilot robil predletovú
   * kontrolu tak, že sa pokúsi vzlietnuť a lietadlo mu povie, čo zabudol.
   * Teraz je to zoznam krokov s fajkami, ktorý sa dá pozerať kedykoľvek.
   */
  /** Mesiac uzávierky — ten istý výpočet ako vo Workspace (predošlý mesiac). */
  const mesiacUzavierkyApp = useMemo(() => {
    const d = new Date();
    return new Date(Date.UTC(d.getFullYear(), d.getMonth() - 1, 1)).toISOString().slice(0, 7);
  }, []);

  const krokyZamku = useCallback(krokyZamkuZ({ bankaNaPotvrdenie, bankaPohyby, bankaSumy, btcBezDokladu, btcNakupy, btcNenacitane, btcParovanie, clients, data, fakturyMesiaca, fakturyNepotvrdene, fakturyNezaradene, hotovostMesiace, hotovostPosledny, kanalyMesiace, registerAll, stavHotovosti, zapisy, zositOtazky }), [data, clients, bankaSumy, bankaNaPotvrdenie, bankaPohyby, kanalyMesiace, hotovostMesiace, hotovostPosledny, zositOtazky, zapisy, registerAll, stavHotovosti, btcBezDokladu, fakturyNezaradene, fakturyMesiaca, fakturyNepotvrdene, btcNakupy, btcNenacitane, btcParovanie]);

  /**
   * Všetko, čo appka o mesiaci vie, ako text pre mesačnú správu.
   *
   * Zámerne sem ide aj to, čo sa v appke inde „spotrebuje": vysvetlenia
   * z registra (tie sa odkliknú a zmiznú), odpovede na otázky mesiaca a ručné
   * opravy v P&L. Presne tie dôvody o rok chýbajú, keď sa človek pozrie na
   * číslo a nevie, prečo je také.
   */
  /**
   * Vstup mesačného/kvartálneho reportu (`mesacnyReport.ts`) — z tých istých
   * zdrojov, ktoré ukazujú obrazovky: P&L z `pnlCalc`, hodiny a klienti zo
   * sedení, Instagram z `kanaly_mesiace`, reklama z Mety (`spendAds`).
   */
  const vstupReportu = useCallback((mk: string, druh: "mesiac" | "kvartal" = "mesiac"): { mesiace: MesiacReportu[]; extra: ExtraReportu } => {
    const p = pnlCalc();
    const be = breakEvenRad();
    const appsKluce = Object.keys(PNL.fixne.subcategories.apps?.items || {}).map((k) => `fixne.apps.${k}`);
    const mesiace: MesiacReportu[] = [];
    const [y, m] = mk.split("-").map(Number);
    // 12 mesiacov: priemer šiestich pred mesiacom aj troch štvrťrokov pred kvartálom.
    const kluceMes = Array.from({ length: 13 }, (_, k) => new Date(Date.UTC(y, m - 1 - (12 - k), 1)).toISOString().slice(0, 7));
    const klientiMes = (mm: string) => new Set(data.sessions.filter((x) => x.date.slice(0, 7) === mm).map((x) => x.client));
    // Platby na obnovu balíčkov a koncentráciu: `data.payments` už JE zložené
    // (PTminder pred `peniazeOd`, Kokpit od neho — peniazeZKokpitu.ts).
    // Do 21. 10. 2026 sa k nemu pridávali aj platby Kokpitu a od októbra
    // sa rátali dvakrát (hodnota klienta v reporte vyšla nafúknutá).
    const platbyVsetky = (data.payments || []).map((x) => ({ klient: x.client, datum: x.date.slice(0, 10), suma: x.amount }));
    const prve = prveTreningy(data.sessions);
    const pctZ = (a: number, b: number) => (b ? (a / b) * 100 : undefined);
    for (const mm of kluceMes.slice(1)) {
      const i = VZAS_MONTHS.indexOf(mm);
      const sed = data.sessions.filter((x) => x.date.slice(0, 7) === mm);
      const kanal = (k: string, metrika: string) => KANALY.find((r) => r.mesiac === mm && r.kanal === k && r.metrika === metrika)?.hodnota;
      const ig = (metrika: string) => kanal("Instagram", metrika);
      const mkt = MKT_MESACNE.find((r) => r.m === mm);
      const predKlienti = klientiMes(kluceMes[kluceMes.indexOf(mm) - 1]);
      const terazKlienti = klientiMes(mm);
      const hodinyTrenera = (t: string) => sed.filter((x) => (x.sessionTrainer || "").toLowerCase().startsWith(t)).reduce((a, x) => a + (x.duration || 60) / 60, 0);
      mesiace.push({
        m: mm,
        hodiny: sed.reduce((a, x) => a + (x.duration || 60) / 60, 0),
        aktivni: terazKlienti.size,
        prestali: [...predKlienti].filter((c) => !terazKlienti.has(c)).length,
        hodinyUvodne: sed.filter((x) => x.sessionType === "UVODNE").reduce((a, x) => a + (x.duration || 60) / 60, 0),
        zrusene: zruseneZaMesiac(data.zruseneMesacne, mm),
        hodinyJerry: hodinyTrenera("jerry"),
        hodinyTerezka: hodinyTrenera("terez"),
        // Len zakladatelia — `vyplatySpolu` nesie aj Matyášovu mzdu (DPP), a tá je náklad prevádzky.
        vyplaty: i >= 0 && p.prijmy[i] ? (p.poslaneJerry[i] || 0) + (p.poslaneTerezka[i] || 0) : undefined,
        breakEven: i >= 0 && p.prijmy[i] ? be[i] : undefined,
        apps: i >= 0 ? appsKluce.reduce((a, k) => a + (pnlHodnota(k, mm) || 0), 0) : undefined,
        ai: i >= 0 ? pnlHodnota("fixne.apps.ai", mm) : undefined,
        vyplataJerry: i >= 0 && p.prijmy[i] ? p.poslaneJerry[i] : undefined,
        vyplataTerezka: i >= 0 && p.prijmy[i] ? p.poslaneTerezka[i] : undefined,
        // „Nájom" a „Nájom 2" sú pre človeka jedno — spoločný nájom bytu.
        spolocne: i >= 0 ? Object.entries(SPOLOCNE).reduce<Record<string, number>>((a, [k, v]) => {
          const nazov = k.replace(/\s+\d+$/, "");
          if (v[i]) a[nazov] = (a[nazov] || 0) + v[i];
          return a;
        }, {}) : undefined,
        dan: i >= 0 ? (pnlHodnota("fixne.prevadzka.statJerry", mm) || 0) + (pnlHodnota("fixne.prevadzka.statTerezka", mm) || 0) : undefined,
        ...(() => {
          const o = obnovaBalickov(balickyRiadky, platbyVsetky, mm);
          const pr = prezitie100(data.sessions, mm, prve);
          const re = retencia6(data.sessions, mm);
          const od = odchody(data.sessions, mm);
          return { obnovaPct: pctZ(o.obnovene, o.skoncilo), prezitiePct: pctZ(pr.ostali, pr.novi), retenciaPct: pctZ(re.ostali, re.kohorta), odchodyPct: pctZ(od.odisli, od.pred) };
        })(),
        // Lievik z TEJ ISTEJ funkcie ako Marketing (krokyZa): noví klienti =
        // prvý tréning v mesiaci a prišli znova alebo zaplatili (jeKlient),
        // úvodné = označené úvodné, z nich klientom `zUvodneho`. Kto začal
        // rovno balíčkom, úvodný nemá — preto môže byť klientov viac než
        // úvodných (Jerry 9. 10. 2026: „7 → 2 → 4"). Report to rozpíše.
        ...(() => {
          const k = krokyZa(data, clients, [mm]);
          return { uvodne: k.uvodne, novi: k.klienti, zUvodneho: k.zUvodnehoKlient, zDopytu: k.zDopytu, dopyty: k.dopyty };
        })(),
        dopytyReklama: (data.leads || []).filter((l) => (l.date || "").slice(0, 7) === mm && l.source === "reklama").length,
        googleTrasy: kanal("Google Business", "Directions"),
        googleWeb: kanal("Google Business", "Website clicks"),
        prijmy: i >= 0 && p.prijmy[i] ? p.prijmy[i] : undefined,
        naklady: i >= 0 && p.prijmy[i] ? p.celkoveNaklady[i] : undefined,
        zisk: i >= 0 && p.prijmy[i] ? p.hrubyZisk[i] : undefined,
        sledovatelia: ig("Followers"),
        prirastokIg: ig("Followers balance"),
        dosahReels: ig("Avg reach per reel"),
        reklama: mkt?.spendAds,
      });
    }
    // Obdobie extra údajov: mesiac, alebo celý štvrťrok pri kvartálnom reporte.
    const obdobie = druh === "kvartal"
      ? [0, 1, 2].map((k) => new Date(Date.UTC(y, m - 1 - k, 1)).toISOString().slice(0, 7))
      : [mk];
    const trenovali = new Set(data.sessions.filter((x) => obdobie.includes(x.date.slice(0, 7))).map((x) => x.client));
    const odmlcani = Object.values(clients).filter((c) => c.status === "Aktívny" && !trenovali.has(c.name)).length;
    const spolu: Record<string, number> = {};
    for (const o of obdobie) for (const [k, v] of Object.entries(bankaSumy[o] || {})) spolu[k] = (spolu[k] || 0) + v;
    // Náklady FIRMY — bez výplat, spoločných výdavkov domácnosti a súkromného
    // (tie sú v osobných financiách reportu, Jerry 8. 10. 2026).
    const vydaje = Object.entries(spolu).filter(([k]) => !k.startsWith("vyplaty") && !k.startsWith("spolocne") && k !== "mimo").sort((a, b) => b[1] - a[1]);
    const zdroje: Record<string, number> = {};
    for (const l of data.leads || []) if (obdobie.includes((l.date || "").slice(0, 7))) zdroje[l.source || "ine"] = (zdroje[l.source || "ine"] || 0) + 1;
    const NAZOV_ZDROJA: Record<string, string> = { odporucanie: "odporúčanie", referencia: "odporúčanie", reklama: "reklama", mail: "mail", web: "web", google: "Google", instagram: "Instagram", instagram_osobny: "Instagram (osobný)", telefon: "telefón", ine: "iné" };
    const reels = MKT_TOP.filter((r) => r.typ === "reel" && obdobie.includes(r.m)).sort((a, b) => b.views - a.views);
    /*
     * NOVÍ KLIENTI PODĽA ZDROJA A CENA ZA KLIENTA (Jerry 8. 10. 2026, výskum
     * kníh). Zdroj = dopyt toho človeka (pred prvým tréningom), inak zdroj
     * zapísaný pri klientovi. Cena sa dá povedať len pri reklame — ostatné
     * kanály nemajú priamy náklad a vymyslené číslo je horšie než žiadne.
     */
    const noviObdobia = krokyZa(data, clients, obdobie).kto.klienti;
    const podlaZdroja: Record<string, number> = {};
    for (const n of noviObdobia) {
      const c = clients[n.meno];
      const dopyt = (data.leads || [])
        .filter((l) => l.name && najdiKlienta([n.meno], l.name) && (!n.prvy || (l.date || "") <= n.prvy))
        .sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0];
      const z = dopyt?.source || c?.zdroj || "nezname";
      podlaZdroja[z] = (podlaZdroja[z] || 0) + 1;
    }
    const reklamaObdobia = obdobie.reduce((a, o) => a + (MKT_MESACNE.find((r) => r.m === o)?.spendAds || 0), 0);
    return {
      mesiace,
      extra: {
        odmlcani,
        zositChyba: obdobie.some((o) => !hotovostMesiace.has(o)),
        topVydaje: vydaje.slice(0, 3).map(([k, v]) => ({ nazov: nazovKategorie(k), suma: v })),
        /*
         * Výdavky po kategóriách proti priemeru (prezentácia, 12. 11. 2026).
         * Priemer je z rovnako dlhého obdobia z mesiacov pred reportom, ktoré
         * výpis pokrýva (najviac 6); kategória, v ktorej sa v nich neplatilo,
         * je „prvýkrát". Najväčší pohyb hovorí, za čo to bolo.
         */
        vydavky: (() => {
          const prvy = obdobie[obdobie.length - 1];
          const pred = Object.keys(bankaSumy).filter((o) => o < prvy).sort().slice(-6);
          return vydaje.map(([kat, suma]) => {
            const hodnoty = pred.map((o) => bankaSumy[o]?.[kat] || 0);
            const priemerMes = pred.length ? hodnoty.reduce((a, v) => a + v, 0) / pred.length : 0;
            const pohyby = obdobie.flatMap((o) => bankaPohyby[o]?.[kat] || []);
            const naj = pohyby.reduce<Pohyb | null>((a, x) => (!a || Math.abs(x.suma) > Math.abs(a.suma) ? x : a), null);
            return {
              kat, nazov: nazovKategorie(kat), suma,
              priemer: Math.round(priemerMes * obdobie.length),
              mesiacov: hodnoty.filter((v) => v > 0).length,
              najvacsi: naj ? { popis: naj.popis, suma: Math.abs(naj.suma) } : undefined,
            };
          });
        })(),
        // Z prevodov na rezervný účet (tie isté, z ktorých má Rezerva svoj stav) —
        // kategória „rezerva" v súčtoch výpisu nie je.
        odlozeneDoRezervy: odlozeneOd(data.rezervaPrevody || [], `${obdobie[obdobie.length - 1]}-01`, new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10)),
        zdroje: Object.entries(zdroje).sort((a, b) => b[1] - a[1]).map(([z, n]) => ({ zdroj: NAZOV_ZDROJA[z] || z, pocet: n })),
        najlepsiReel: reels[0] ? { hook: reels[0].hook, views: reels[0].views } : undefined,
        noviPodlaZdroja: Object.entries(podlaZdroja).sort((a, b) => b[1] - a[1]).map(([z, n]) => ({
          zdroj: NAZOV_ZDROJA[z] || (z === "nezname" ? "zdroj nezapísaný" : z),
          pocet: n,
          cena: z === "reklama" && reklamaObdobia > 0 ? Math.round(reklamaObdobia / n) : undefined,
        })),
        ...(() => {
          // Obnova za celé obdobie (pri kvartáli tri mesiace), ostatné ku koncu obdobia.
          const obnovy = obdobie.map((o) => obnovaBalickov(balickyRiadky, platbyVsetky, o));
          const koniec = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
          // Koncentrácia z tržieb obdobia — tie isté platby, z ktorých má P&L tržby.
          const k = koncentracia((data.payments || []).map((x) => ({ klient: x.client, datum: x.date.slice(0, 10), suma: x.amount })), obdobie);
          const odDna = new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 10);
          const rez = spocitajRezervu({ btcCzk: btcCelkom, ucet: ucetStav, hotovost: hotovostStav, rezervnyUcet: stavRezervnehoUctu(data.rezervaPrevody || []), bePriem: breakEvenPriemer().bePriem });
          return {
            obnova: { skoncilo: obnovy.reduce((a, o) => a + o.skoncilo, 0), obnovene: obnovy.reduce((a, o) => a + o.obnovene, 0) },
            bezObnovy: obnovy.flatMap((o) => o.bezObnovy),
            ukoncili: obnovy.flatMap((o) => o.ukoncili),
            prezitie: prezitie100(data.sessions, mk, prve),
            retencia: retencia6(data.sessions, mk),
            hodnotaKlienta: hodnotaKlienta(data.sessions, platbyVsetky, koniec),
            topKlient: k.topKlient,
            top20: k.spolu ? k.top20 : undefined,
            // Jerry, 8. 10. 2026: „strop Jerry 120, Terezka 120".
            strop: { jerry: 120, terezka: 120 },
            klientiTrenera: (() => {
              const sed = data.sessions.filter((x) => obdobie.includes(x.date.slice(0, 7)));
              const kolko = (t: string) => new Set(sed.filter((x) => (x.sessionTrainer || "").toLowerCase().startsWith(t)).map((x) => x.client)).size;
              return { jerry: kolko("jerry"), terezka: kolko("terez") };
            })(),
            rezervaMesiacov: rez.mesiace,
            dlzne: (data.dlhy || []).reduce((a, d) => a + (d.doplatit || 0), 0),
            predplateneHodiny: Object.values(clients).reduce((a, c) => a + Math.max(0, c.packageRemaining || 0), 0),
            odporucatelia: new Set((data.leads || []).filter((l) => l.source === "referencia" && (l.referrer || "").trim() && (l.date || "") >= odDna && (l.date || "") <= koniec).map((l) => normName(l.referrer))).size,
          };
        })(),
      },
    };
  }, [data, clients, bankaSumy, bankaPohyby, hotovostMesiace, mktVerzia, balickyRiadky, btcCelkom, ucetStav, hotovostStav]);

  const podkladyMesiaca = useCallback((mk: string): string => {
    const r: string[] = [];
    const kc = (n: number | undefined) => (n === undefined ? "—" : `${Math.round(n).toLocaleString("sk-SK")} Kč`);
    const predch = (() => {
      const [y, m] = mk.split("-").map(Number);
      return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
    })();

    r.push("== ČÍSLA ==");
    // pnlHodnota číta položky P&L, nie súčty — „prijmy" v nej nie je
    // a podklady pre Jarvisa písali pri tržbách aj zisku pomlčku.
    const pc = pnlCalc();
    const ix = (k: string) => VZAS_MONTHS.indexOf(k);
    const zRadu = (rad: number[], k: string) => (ix(k) >= 0 ? rad[ix(k)] : undefined);
    r.push(`Tržby: ${kc(zRadu(pc.prijmy, mk))} (predchádzajúci mesiac ${kc(zRadu(pc.prijmy, predch))})`);
    r.push(`Celkové náklady: ${kc(zRadu(pc.celkoveNaklady, mk))}`);
    r.push(`Hrubý zisk: ${kc(zRadu(pc.hrubyZisk, mk))}`);

    const sedeniaMes = data.sessions.filter((x) => x.date.slice(0, 7) === mk);
    const hodinyMes = sedeniaMes.reduce((a, x) => a + x.duration / 60, 0);
    r.push(`Odtrénované: ${Sk.sedenia(sedeniaMes.length)}, ${Sk.hodiny(Math.round(hodinyMes))}`);
    const noviMes = Object.values(clients).filter((c) => (c.firstSession || "").slice(0, 7) === mk);
    r.push(`Noví klienti: ${noviMes.length}${noviMes.length ? ` (${noviMes.map((c) => c.name).join(", ")})` : ""}`);
    const dopytyMes = (data.leads || []).filter((l) => (l.date || "").slice(0, 7) === mk).length;
    r.push(`Dopyty: ${dopytyMes}`);
    r.push(`Aktívnych klientov teraz: ${Object.values(clients).filter((c) => c.status !== "Neaktívny").length}`);

    // Ručné opravy v P&L — čo sa v mesiaci prepísalo oproti importu a prečo.
    const opravy = Object.entries(pnlOverridesNaUlozenie())
      .filter(([, m]) => (m as Record<string, number>)[mk] !== undefined)
      .map(([kat, m]) => `${nazovKategorie(kat)}: ${kc((m as Record<string, number>)[mk])}`);
    if (opravy.length) {
      r.push("", "== RUČNÉ OPRAVY V P&L ==");
      for (const o of opravy) r.push(`- ${o}`);
    }

    // Vysvetlenia z registra — vybavené aj nevybavené, aj s poznámkou.
    const polozky = registerAll.filter((x) => x.key.includes(mk));
    if (polozky.length) {
      r.push("", "== UPOZORNENIA MESIACA ==");
      for (const x of polozky) {
        const pozn = (x.note || "").replace(/^odlozene\|[^|]*\|/, "").trim();
        r.push(`- ${x.title}${x.acked ? " [vybavené]" : " [NEVYBAVENÉ]"}${pozn ? ` — vysvetlenie: ${pozn}` : ""}`);
      }
    }

    // Odpovede na otázky mesiaca — Jerryho vlastné slová o tom, čo sa dialo.
    const odp = zapisy.mesiace?.[mk]?.answers || {};
    const odpText = Object.entries(odp).filter(([, v]) => String(v).trim());
    if (odpText.length) {
      r.push("", "== ODPOVEDE NA OTÁZKY MESIACA ==");
      for (const [otazka, v] of odpText) r.push(`- ${nazovOdpovede(otazka)}: ${String(v).trim()}`);
    }

    const stara = zapisy.mesiace?.[mk]?.note;
    if (stara) {
      r.push("", "== ČO UŽ JE V KRONIKE (neopakuj to) ==", String(stara).slice(0, 2000));
    }
    return r.join("\n");
  }, [data, clients, registerAll, zapisy]);

  // Textová podoba pre zámok a pre Jarvisa — jeden zdroj, dve podoby.
  const prekazkyZamku = useCallback(prekazkyZamkuZ({ bankaNaPotvrdenie, bankaNaPotvrdenieKto, bankaSumy, krokyZamku, registerAll }), [krokyZamku, registerAll, bankaNaPotvrdenie, bankaNaPotvrdenieKto, bankaSumy]);

  // Uzávierka pre mesiac, ktorý sa práve zatvára — posledný PLNÝ podľa kotvy.
  // Bežiaci mesiac sa nezatvára, takže jeho kroky by boli len šum.
  const uzavierkaPreAi = useMemo(() => uzavierkaPreAiZ({ data, krokyZamku, prekazkyZamku, zamknuteMesiace }), [data, krokyZamku, prekazkyZamku, zamknuteMesiace]);

  /**
   * DVE FRONTY Z WORKSPACE, SPOČÍTANÉ RAZ.
   *
   * Tie isté zoznamy ukazuje kopa kariet aj Jarvis. Keby si ich každý počítal
   * sám, o týždeň by na otázku „kto nemá balíček" odpovedali inak — je to ten
   * istý dôvod, prečo rezerva aj dlh trénera žijú v `lib/psb`.
   */
  const fronty = useMemo(() => frontyZ({ balickyRiadky, buduceTreningy, clients, data, kalUdalosti }), [clients, balickyRiadky, data, kalUdalosti, buduceTreningy]);

  const aiContext = useMemo(
    () => aiKontextZ({ data, clients, sixM, capacity, registerAll, kalUdalosti, kalZmeny, uzavierkaPreAi, btcCelkom, ucetStav, hotovostStav, btcKurz, btcPlatby, btcKniha, dochadzka, platbyCakaju, fronty }),
    [data, clients, sixM, capacity, registerAll, kalUdalosti, kalZmeny, uzavierkaPreAi, btcCelkom, btcKurz, btcKniha, btcPlatby, ucetStav, hotovostStav, guillermoZazn, guillermoUdal, platbyCakaju, fronty, igVerzia, mktVerzia, vzasVerzia()], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Na porovnanie so serverovým kontextom (/api/jarvis-kontext) z konzoly.
  useEffect(() => { (window as unknown as { __psbAiKontext?: unknown }).__psbAiKontext = aiContext; }, [aiContext]);

  const actions = useMemo<Actions>(
    () => ({
      setOverride: async (name, key, value) => {
        // Resolve to the real client name (diacritics/case/whitespace-insensitive)
        // so an AI-proposed "Jakub Stigut" still edits "Jakub Štigut".
        const all = clientsRef.current;
        let canonical = name;
        if (!all[name]) {
          const target = normName(name);
          const hit = Object.keys(all).find((n) => normName(n) === target);
          if (hit) canonical = hit;
        }
        // Optimistic local update, then persist.
        const predtym = dataRef.current.clientOverrides[canonical];
        setData((prev) => ({
          ...prev,
          clientOverrides: { ...prev.clientOverrides, [canonical]: { ...prev.clientOverrides[canonical], [key]: value } },
        }));
        const { ok, zapisane } = await saveOverride(canonical, key, value);
        // Server môže zapísať VIAC polí, než o koľko ho appka požiadala
        // (zostatok balíčka si so sebou nesie dátum kotvy). Premietne sa
        // presne to, čo naozaj zapísal — appka jeho logiku nezrkadlí.
        if (ok && zapisane && Object.keys(zapisane).length > 1) {
          setData((prev) => ({
            ...prev,
            clientOverrides: { ...prev.clientOverrides, [canonical]: { ...prev.clientOverrides[canonical], ...zapisane } },
          }));
        }
        if (!ok) {
          // Karta klienta má štrnásť polí a každé volá tento setter. Obaliť
          // ich po jednom by znamenalo pätnáste miesto, na ktoré sa zabudne —
          // preto sa neúspech hlási TU, raz pre všetkých: pole sa vráti do
          // pôvodného stavu a appka to povie nahlas (revízia 18. 8. 2026).
          setData((prev) => ({
            ...prev,
            clientOverrides: { ...prev.clientOverrides, [canonical]: predtym ?? {} },
          }));
          setChybaZapisu(`Zmena pri klientovi ${canonical} sa NEZAPÍSALA — hodnota je späť. Skús znova.`);
        }
        return ok;
      },
      stavKlienta: (name) => {
        const all = clientsRef.current;
        const meno = all[name] ? name : Object.keys(all).find((n) => normName(n) === normName(name));
        return meno ? { meno, status: String(dataRef.current.clientOverrides[meno]?.status || "") } : null;
      },
      fakturaNaDalsi: (meno) => { setFakturaPredvolba({ klient: meno, popis: "", cena: 0, naDalsi: true }); setActive("workspace"); },
      ackAnomaly: (key, note, ack = true) => {
        const predtym = dataRef.current.anomalyAck[key];
        setData((prev) => {
          const next = { ...prev, anomalyAck: { ...prev.anomalyAck } };
          if (ack) next.anomalyAck[key] = { note, ackedAt: new Date().toISOString() };
          else delete next.anomalyAck[key];
          return next;
        });
        // Optimizmus s návratkou: keď server zápis odmietne, položka sa vráti
        // do stavu pred klikom — inak by „vybavené" vydržalo len do reloadu
        // a napísaná odpoveď by sa stratila bez stopy.
        void saveAnomaly(key, note, ack).then((ok) => {
          if (ok) return;
          setChybaZapisu("Odpoveď sa NEZAPÍSALA, položka je späť. Skús znova.");
          setData((prev) => {
            const next = { ...prev, anomalyAck: { ...prev.anomalyAck } };
            if (predtym) next.anomalyAck[key] = predtym;
            else delete next.anomalyAck[key];
            return next;
          });
        });
      },
      ingest: async (files) => {
        const res = await ingestFiles(files);
        // Ticho. Neticho by zaplo celoobrazovkové „Načítavam…", ktoré odmontuje
        // celý strom — a s ním aj kartu uploadu, jej rozbalený stav a pozíciu
        // scrollu. Po nahratí to vyzeralo, akoby appka skočila na začiatok a
        // upload sa sám zabalil; pritom sa len prekreslila od nuly.
        await load(true);
        // Porovnania s PTminderom a peňažné sumy nežijú v /api/data — bez
        // tohto ukazovali obrazovky nové čísla a Jarvis stále staré
        // (kontrola 24. 9. 2026).
        oznam("peniaze");
        oznam("kalendar");
        return res;
      },
      refresh: () => load(true),
      prepocitajPeniaze: () => setPenazVerzia((v) => v + 1),
      // Stiahne kalendár TERAZ a hneď načíta jeho udalosti aj dáta.
      // Cron beží ráno a večer; toto je pre chvíľu, keď človek práve dotrénoval
      // a chce vidieť zostatok bez čakania do večera.
      zapisZrusenie: async (klient, datum, poznamka) => {
        const r = await fetch("/api/kalendar", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ akcia: "zmena-rucne", druh: "zrusene", klient, datum, poznamka }),
        }).then((x) => x.json()).catch(() => null);
        // Server vie vrátiť {ok:false} aj s HTTP 200 — hlásiť úspech smie až
        // potvrdený zápis; volajúci (tlačidlo Netrénoval) na tom stavia text.
        if (!r?.ok) throw new Error("zápis zrušenia neprešiel");
        const j = await fetch("/api/kalendar", { credentials: "same-origin" }).then((r) => r.json()).catch(() => null);
        if (j?.ok && Array.isArray(j.zmeny)) setKalNevysvetlene(j.zmeny);
        if (j?.ok && Array.isArray(j.zmenyHistoria)) setKalZmeny(j.zmenyHistoria);
      },
      mapujKalendar: async (nazov, trener, typ, klient) => {
        // Tá istá akcia ako karta Nové názvy v Kalendári — jeden zápis, jedno
        // miesto. Notifikácia „Priradiť X → Y?" ju volá po potvrdení.
        const r = await fetch("/api/kalendar", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ akcia: "mapuj", nazov, trener, typ, klient }),
        }).then((x) => x.json()).catch(() => null);
        if (!r?.ok) throw new Error("priradenie neprešlo");
        // Kalendár sa znovu načíta — udalosti dostanú typ/klienta a notifikácia
        // zmizne sama, lebo názov už appka pozná.
        const j = await fetch("/api/kalendar", { credentials: "same-origin" }).then((r) => r.json()).catch(() => null);
        if (j?.ok && Array.isArray(j.udalosti)) setKalUdalosti(j.udalosti);
      },
      dopisHodiny: async (klient, nazov, hodiny, platnostOd, poznamka) => {
        // Tá istá akcia ako ručný zápis balíčka v profile klienta —
        // jeden zápis, jedno miesto. Cena je nula: tieto hodiny klient
        // zaplatil už v pôvodnom členstve.
        const r = await fetch("/api/balicky", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ akcia: "pridaj", klient, nazov, hodiny, platnostOd, cenaCzk: 0, poznamka }),
        }).then((x) => x.json()).catch(() => null);
        if (!r?.ok) return false;
        // Balíček mení zostatok aj peniaze — bez tohto by obrazovky držali staré.
        const j = await fetch("/api/balicky", { credentials: "same-origin" }).then((x) => x.json()).catch(() => null);
        if (j?.ok) { setBalickyRiadky(j.balicky || []); setBalickyChyba(false); } else setBalickyChyba(true);
        return true;
      },
      obnovKalendar: async () => {
        // Sťahovanie je ZÁPIS (kal_udalosti/kal_zmeny). Prehltnutá chyba
        // znamenala, že spinner zhasol nad STAROU snímkou a vyzeralo to ako
        // „nič sa nezmenilo" (revízia 19. 8. 2026). Výnimka letí ďalej —
        // volajúci ju cez .finally zloží a používateľ vidí, že klik zlyhal.
        const odp = await fetch("/api/kalendar", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ akcia: "stiahni" }),
        }).then((r) => r.json() as Promise<{ ok?: boolean; error?: string }>);
        if (odp?.ok === false) throw new Error(odp.error || "Kalendár sa nestiahol.");
        const j = await fetch("/api/kalendar", { credentials: "same-origin" }).then((r) => r.json()).catch(() => null);
        if (j?.ok && Array.isArray(j.udalosti)) {
          setKalUdalosti(j.udalosti);
          if (Array.isArray(j.zmenyHistoria)) setKalZmeny(j.zmenyHistoria as KalZmena[]);
          const dnesK = dnesPraha();
          const obj: Record<string, number> = {};
          for (const u of j.udalosti as KalUdalost[]) {
            if ((u.typ !== "trening" && u.typ !== "uvodny") || !u.klient) continue;
            if (u.zaciatok.slice(0, 10) < dnesK) continue;
            obj[u.klient] = (obj[u.klient] || 0) + 1;
          }
          if (nastavObjednaneZKalendara(obj)) setFioTik((x) => x + 1);
        }
        await load(true);
      },
    }),
    [load],
  );

  // Zdroj klienta sa dopĺňa z dopytu sám. Keď sa dopyt premení na klienta,
  // tá istá informácia sa doteraz zapisovala druhýkrát ručne — a väčšinou
  // nezapisovala vôbec. Beží po každom načítaní; klient s už vyplneným zdrojom
  // sa preskočí, takže sa nič neprepisuje a druhé kolo je no-op.
  useEffect(() => {
    const MAPA: Record<string, string> = {
      referencia: "referencia", reklama: "reklama", instagram: "instagram",
      instagram_osobny: "instagram", google: "google", web: "web", mail: "web",
      telefon: "ine", ine: "ine",
    };
    // najdiKlienta: presná zhoda, potom fuzzy — ale fuzzy len pri JEDNOM
    // kandidátovi, lebo tu sa podľa výsledku ZAPISUJE zdroj do overrides
    // a falošná zhoda by označkovala cudzieho klienta.
    const menaVsetkych = Object.values(clients).map((c) => c.name);
    for (const l of data.leads) {
      if (!l.name) continue;
      const meno = najdiKlienta(menaVsetkych, l.name);
      const c = meno ? clients[meno] : undefined;
      if (!c || c.zdroj) continue;
      actions.setOverride(c.name, "zdroj", MAPA[l.source] || "ine");
      if (l.source === "referencia" && l.referrer && !c.zdrojKto) actions.setOverride(c.name, "zdrojKto", l.referrer);
    }
  }, [data.leads, clients, actions]);


  // One shared chat brain for both the floating panel and the inline dashboard widget.
  // Keď Jarvis založí príspevok, návrat sa spresní naň — inak by tlačidlo
  // otvorilo prázdny slot tej bunky a Jerry by si nový návrh hľadal sám.
  const chat = useAssistantChat(aiContext, actions, (mesiac, faza, napadId) =>
    setNavratDoMapy({ mesiac, faza, napadId }), undefined, ktoSom);
  // Reklamný agent (10. 10. 2026) — druhá, pevná konverzácia vedľa dozoru
  // v Marketing → Dozor reklám. Nemieša sa s hlavným Jarvisom.
  const chatReklama = useAssistantChat(aiContext, actions, undefined, REKLAMA_AGENT);
  // Až keď je obrazovka vykreslená: záložka Jarvis pri otvorení začína nový
  // rozhovor a správu, ktorá prišla skôr, by zahodila (12. 12. 2026).
  const ranoVybavene = useRef(0);
  useEffect(() => {
    if (!authed || loading || ranoSignal === ranoVybavene.current) return;
    ranoVybavene.current = ranoSignal;
    void chat.otvorRano();
  }, [authed, loading, ranoSignal]); // eslint-disable-line react-hooks/exhaustive-deps
  // Clicking a client name in a bot reply → open that client in Klienti + pop the
  // floating chat open (so the conversation follows you onto the new tab).
  // Jerry má vedľa Notifikácií rozhovor; Terezka svoju správu na čítanie.
  const jarvisVedla = chat.asistent || (terezkinoRano() && ktoSom?.toLowerCase() === "terezka");
  const onClientClick = (name: string) => {
    navigate("klienti", undefined, { client: name, nonce: Date.now() });
    chat.setFloatingOpen(true);
  };

  if (authed === null || (authed && loading)) {
    return (
      <div style={{ minHeight: "100dvh", background: C.bg, color: C.text, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <p style={{ color: C.textMuted }}>Načítavam…</p>
      </div>
    );
  }

  // Po prihlásení sa stránka NAČÍTA ZNOVA, nie prepne stavom.
  //
  // Efekty v tomto komponente bežia už pri prvom vykreslení — teda aj vtedy,
  // keď je pred nimi prihlasovacia obrazovka. Bez cookie vrátia všetky 401
  // (banka, faktúry, marketing, nastavenia, bitcoin) a keďže majú prázdne
  // závislosti, po prihlásení sa už nikdy nezopakujú. Prepnutie stavom teda
  // vpustí človeka dnu do appky, ktorá má polovicu dát prázdnu: júl bez
  // nákladov, rezerva bez bitcoinu, uzávierka hlásiaca „chýba výpis".
  //
  // Na Higgsfielde to nikdy nevyskočilo, lebo tam bola cookie stále platná a
  // prihlasovacia obrazovka sa nezobrazila. Objavilo sa to až pri prvom
  // prihlásení na Cloudflare.
  //
  // Reload je zámerne hrubý nástroj: dovoľuje pribudnúť ďalšiemu efektu bez
  // toho, aby si naň niekto musel spomenúť. Zoznam závislostí by sa raz
  // zabudol doplniť a chyba by sa vrátila v tichosti.
  if (!authed) return <Login onSuccess={() => window.location.reload()} />;

  const logout = async () => {
    await apiLogout();
    setAuthed(false);
    setKtoSom(null);
    setData(EMPTY_DATA);
  };

  return (
    <ObdobieCtx.Provider value={{ obdobie, setObdobie }}>
    {/* `psb-app` existuje kvôli palete Živé sklo: mesh sa kreslí na <body>
        a tento kontajner ho svojím nepriehľadným pozadím prekryl — appka
        potom vyzerala len ako iné farby, nie ako sklo. V klasických paletách
        trieda nič nerobí. */}
    <div className="psb-app" style={{ minHeight: "100dvh", color: C.text }}>
      {/* Nová verzia nasadená → ponuka reloadu navrchu. Rieši „musím appku
          vypnúť a zapnúť". */}
      <NovaVerziaPas />
      {/* Neúspešný zápis nesmie zapadnúť. Pás je nad všetkým, aby ho človek
          videl aj vtedy, keď je práve inde na obrazovke. */}
      <BetaPruh onSkoc={navigate} />
      {chybaZapisu && (
        <div
          onClick={() => setChybaZapisu("")}
          title="Kliknutím zavrieš"
          style={{ position: "sticky", top: 0, zIndex: 60, cursor: "pointer", padding: "8px 16px", background: mix(C.red, 22), borderBottom: `1px solid ${mix(C.red, 55)}`, color: C.text, fontSize: 12.5, textAlign: "center" }}
        >
          {chybaZapisu} <span style={{ color: C.textDim }}>· zavrieť</span>
        </div>
      )}
      {(dataChyba || balickyChyba) && (
        <div
          role="alert"
          style={{ position: "sticky", top: 0, zIndex: 59, padding: "8px 16px", background: mix(C.orange, 22), borderBottom: `1px solid ${mix(C.orange, 55)}`, color: C.text, fontSize: 12.5, textAlign: "center" }}
        >
          {dataChyba && <div><b>Dáta Kokpitu sa nenačítali</b> — čísla na obrazovke môžu byť staré alebo prázdne. Obnov stránku; keď to trvá, je chyba na serveri.</div>}
          {balickyChyba && <div><b>Balíčky z Kokpitu sa nenačítali</b> — hodiny môžu byť zlé.</div>}
        </div>
      )}
      {mobil && (
        <>
          <MobilNavigacia
            aktivna={FIRMA_IDS.includes(active) ? "firma" : active}
            nadpis={FIRMA_IDS.includes(active) ? "Firma" : active === "btc" ? "Bitcoin" : (TABS.find((t) => t.id === active)?.label || "Kokpit")}
            ciele={[
              ...TABS.filter((t) => !MIMO_RAD.includes(t.id) && !(FIRMA_IDS.includes(t.id) && t.id !== FIRMA_IDS[0]))
                .map((t) => (FIRMA_IDS.includes(t.id) ? { id: "firma", label: "Firma", icon: "barChart" } : { id: t.id, label: t.label, icon: t.icon })),
              { id: "btc", label: "Bitcoin", icon: "bitcoin" },
              // Videá z telefónu pre Strižňu — na telefóne sa natáča, tak
              // nesmie byť schované za Marketing → rad podzáložiek.
              { id: "strizna-nahrat", label: "Nahrať do Strižne", icon: "upload" },
            ]}
            chod={(id) => (id === "strizna-nahrat" ? navigate("marketing", "nahrat") : setActive(id === "firma" ? firmaSub : id))}
            onZapis={() => setZapisSignal((n) => n + 1)}
            zapisCaka={pocetCakajucich(ritualyZapisu)}
            onJarvis={() => navigate("jarvis")}
            hladanie={<HladanieKlienta clients={clients} leads={data.leads} onPick={(meno) => navigate("klienti", undefined, { client: meno, nonce: Date.now() })} onPickLead={() => navigate("klienti", "dopyty")} />}
            mozeSpat={mozeSpat(stopa)}
            spat={() => chodPo(-1)}
            ktoSom={ktoSom}
            odhlasit={logout}
          />
          {/* Okno zápisu bez vlastného tlačidla — otvára ho „+" v lište. */}
          <ZapisButton bezTlacidla otvor={zapisSignal} ritualy={ritualyZapisu} onNavigate={(t, sub, tyzden) => {
            navigate(t, sub, tyzden ? { week: tyzden, nonce: Date.now() } : undefined);
            void nacitajZapisy();
          }} onRefresh={() => void actions.refresh()} klienti={zapisKlienti} dnesTrenoval={ktoDnesTrenoval(kalUdalosti, { zmeny: kalZmeny })} onDennikZapis={chat.spracujDennik} />
        </>
      )}
      {!mobil && (<>
      <div style={{ padding: "16px 16px 0", display: "flex", alignItems: "center", gap: 12, maxWidth: 1200, margin: "0 auto", flexWrap: "wrap" }}>
        {/* Logo je zároveň cesta domov — najstarší weborý zvyk a jediné miesto,
            kde ho každý hľadá inštinktívne. */}
        <button onClick={() => navigate("dashboard")} style={{ lineHeight: 1.1, background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" }}>
          <div style={{ fontSize: 20, fontWeight: 800, color: C.accent, letterSpacing: -0.3 }}>Kokpit</div>
          <div style={{ fontSize: 11, fontWeight: 500, color: C.textMuted, letterSpacing: 0.2 }}>ProSapiens Biomechanic</div>
        </button>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <HladanieKlienta clients={clients} leads={data.leads} onPick={(meno) => navigate("klienti", undefined, { client: meno, nonce: Date.now() })} onPickLead={() => navigate("klienti", "dopyty")} />
          <ZapisButton ritualy={ritualyZapisu} onNavigate={(t, sub, tyzden) => {
            navigate(t, sub, tyzden ? { week: tyzden, nonce: Date.now() } : undefined);
            void nacitajZapisy();
          }} onRefresh={() => void actions.refresh()} klienti={zapisKlienti} dnesTrenoval={ktoDnesTrenoval(kalUdalosti, { zmeny: kalZmeny })} onDennikZapis={chat.spracujDennik} />
          {/* Jarvis stojí vedľa „+ Zápis", nie v rade záložiek (Jerry, 17. 8.).
              Sú to dve tlačidlá toho istého druhu: obe sa dajú stlačiť kdekoľvek
              v appke a obe nie sú miesto, kam sa ide — sú to veci, ktoré sa
              robia. Rad záložiek je mapa obrazoviek; toto tam robilo zmätok.
              Tvar aj rozmery kopírujú „+ Zápis", aby dvojica držala spolu. */}
          <button
            // Otvorí panel, rovnako ako bublina vpravo dole (Jerry chce obe, 2. 11. 2026);
            // do veľkého rozloženia vedie ⤢ v jeho hlavičke.
            onClick={() => { if (active === "jarvis") return; if (chat.floatingOpen) chat.setFloatingOpen(false); else chat.otvorPrazdny(); }}
            title="Jarvis v okne — ⤢ v jeho hlavičke ho otvorí vo veľkom, s dokumentmi a staršími debatami"
            aria-pressed={chat.floatingOpen || active === "jarvis"}
            style={{
              display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap",
              padding: "6px 12px", borderRadius: 8, cursor: "pointer", fontSize: 12.5, fontWeight: 600,
              border: `1px solid ${active === "jarvis" || chat.floatingOpen ? mix(C.accent, 55) : C.border}`,
              background: active === "jarvis" || chat.floatingOpen ? mix(C.accent, 12) : "transparent",
              color: active === "jarvis" || chat.floatingOpen ? C.accentLight : C.textMuted,
            }}
          >
            <Icon name="sparkles" /> Jarvis
          </button>
          {ktoSom && ktoSom !== "app" && (
            <span style={{ fontSize: 12, color: C.textMuted }} title="Pod týmto menom sa zapisujú zmeny do auditu">
              {ktoSom.charAt(0).toUpperCase() + ktoSom.slice(1)}
            </span>
          )}
          <button onClick={logout} style={{ background: "none", border: "none", color: C.textDim, cursor: "pointer", fontSize: 12, whiteSpace: "nowrap" }}>
            Odhlásiť sa
          </button>
        </div>
      </div>
      <nav
        style={{
          display: "flex",
          gap: 4,
          padding: "12px 16px",
          borderBottom: `1px solid ${C.border}`,
          overflowX: "auto",
          maxWidth: 1200,
          margin: "0 auto",
        }}
      >
        {/* Späť a dopredu ako v prehliadači (Jerry, 8. 10. 2026). Stoja pred
            záložkami, lebo sa to číta zľava: odkiaľ idem, potom kam. */}
        {[{ smer: -1 as const, znak: "‹", popis: "Späť (Alt + ←)", moze: mozeSpat(stopa) },
          { smer: 1 as const, znak: "›", popis: "Dopredu (Alt + →)", moze: mozeDopredu(stopa) }].map((b) => (
          <button
            key={b.smer}
            onClick={() => chodPo(b.smer)}
            disabled={!b.moze}
            title={b.popis}
            aria-label={b.popis}
            style={{
              ...tab(false), flexShrink: 0, padding: "8px 11px", fontSize: 15, lineHeight: 1,
              color: b.moze ? C.textMuted : C.textDim,
              opacity: b.moze ? 1 : 0.4,
              cursor: b.moze ? "pointer" : "default",
            }}
          >
            {b.znak}
          </button>
        ))}
        {/* Workspace už nie je len v bete (Jerry, 23. 9. 2026: „nasaď to aj
            naostro"). Prešiel siedmimi kolami jeho pripomienok — karty dokola,
            filter podľa prihláseného, pevná výška, pracovný stôl klienta —
            a bez odomknutia by sa v ostrom Kokpite nedalo otvoriť vôbec. */}
        {TABS.filter((t) => !MIMO_RAD.includes(t.id)).map((t) => {
          // Tri záložky Firmy zastupuje jedno tlačidlo na mieste tej prvej.
          if (FIRMA_IDS.includes(t.id)) {
            if (t.id !== FIRMA_IDS[0]) return null;
            const vnutri = FIRMA_IDS.includes(active);
            return (
              <button
                key="firma"
                style={{ ...tab(vnutri), display: "inline-flex", alignItems: "center", gap: 7 }}
                onClick={() => setActive(firmaSub)}
              >
                <Icon name="barChart" /> Firma
              </button>
            );
          }
          return (
            <button key={t.id} style={{ ...tab(active === t.id), display: "inline-flex", alignItems: "center", gap: 7 }} onClick={() => setActive(t.id)}>
              <Icon name={t.icon} /> {t.label}
            </button>
          );
        })}
        {/* Bitcoin žije vo vlastnej appke (prosapiens-btc), ale Jerry (6. 9.
            2026) ju chce mať v JEDNOM okne — na iPhone je Kokpit appka na
            ploche a odkaz do inej domény ho vyhodí do Safari. Preto je to
            teraz ZÁLOŽKA s iframe: BTC appka sa načíta vnútri Kokpitu
            (prihlási sa sama cez podpísaný token v URL, nie cez cookie).
            Malé ↗ vedľa stále otvorí plnú obrazovku v novej karte. */}
        <button
          onClick={() => setActive("btc")}
          title="Bitcoinová evidencia — otvorí sa vnútri Kokpitu"
          style={{ ...tab(active === "btc"), marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 7, flexShrink: 0 }}
        >
          <Icon name="bitcoin" /> Bitcoin
        </button>
        <a
          href="/api/sso?prejst=1"
          target="_blank"
          rel="noopener noreferrer"
          title="Otvoriť na celú obrazovku v novej karte"
          style={{ ...tab(false), display: "inline-flex", alignItems: "center", textDecoration: "none", flexShrink: 0, padding: "8px 10px" }}
        >
          ↗
        </a>
      </nav>
      </>)}
      {/* Na telefóne miesto pod spodnou lištou, aby ju obsah nezakrýval. */}
      <div style={{ padding: 16, maxWidth: 1200, margin: "0 auto", paddingBottom: mobil ? "calc(96px + env(safe-area-inset-bottom))" : 16 }}>
        {FIRMA_IDS.includes(active) && (() => {
          const tlacidla = FIRMA_SEKCIE.map((s) => {
              const on = s.tab === active && (!s.sekcia || s.sekcia === trackerSection);
              return (
                <button
                  key={s.id}
                  data-aktivna={on ? "1" : undefined}
                  onClick={() => { setActive(s.tab); setFirmaSub(s.tab); if (s.sekcia) setTrackerSection(s.sekcia); }}
                  style={{
                    display: "inline-flex", alignItems: "center", gap: 7, flex: "none",
                    padding: mobil ? "6px 12px" : "7px 14px", borderRadius: 8,
                    border: `1px solid ${on ? C.accent : C.border}`,
                    background: on ? C.accentBg : "transparent",
                    color: on ? C.accentLight : C.textMuted,
                    fontSize: 13, fontWeight: 500, cursor: "pointer", whiteSpace: "nowrap",
                  }}
                >
                  <Icon name={s.icon} /> {s.label}
                </button>
              );
            });
          // Telefón: Výsledky stoja za okrajom a rad to musí povedať.
          return mobil
            ? <PosuvnyRad zmena={`${active}|${trackerSection}`} style={{ marginBottom: 10 }}>{tlacidla}</PosuvnyRad>
            : <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>{tlacidla}</div>;
        })()}
        {obsahZalozky !== active ? <KostraObrazovky /> : (<>
        {active === "dashboard" && (
          <Dashboard trainer={trainer} onTrainer={setTrainer} data={data} clients={clients} kalendar={kalUdalosti} buduceTreningy={buduceTreningy} kalZmeny={kalZmeny} kalNevysvetlene={kalNevysvetlene} register={registerNaDnes} sixM={sixM} capacity={capacity} actions={actions} onNavigate={navigate} assistantChat={chat} jarvisVedla={jarvisVedla} onClientClick={onClientClick} onVypisKlientovi={(m) => { setVypisPredvolba(m); setActive("workspace"); }} />
        )}

        {/* Bitcoinová evidencia vnútri Kokpitu (Jerry, 6. 9. 2026 — jedno okno).
            `/api/sso?prejst=1` presmeruje na BTC appku s podpísaným tokenom,
            iframe ho nasleduje a appka sa prihlási sama. Načíta sa až pri
            otvorení záložky — vždy čerstvé dáta. Na iPhone (PWA) môže iOS
            blokovať cookie BTC appky vnútri rámu; keby sa odhlasovala, cesta je
            proxy pod doménou Kokpitu — vtedy sa ozvi. */}
        {active === "btc" && (
          <iframe
            title="Bitcoinová evidencia"
            src="/api/sso?prejst=1"
            style={{ width: "100%", height: "calc(100dvh - 130px)", border: "none", borderRadius: 10, background: C.bg }}
          />
        )}

        {active === "tracker" && (
          <>
            {/* Riadok Tréningy/Klienti je od 22. 9. 2026 HORE, spolu s Peniazmi
                a Výsledkami — inak by boli tri úrovne pod sebou. */}
            {trackerSection === "treningy" && <Treningy data={data} clients={clients} sub={treningySub} onSub={setTreningySub} focus={treningyFocus} trainer={trainer} onTrainer={setTrainer} />}
            {trackerSection === "klienti" && <Klienti clients={clients} capacity={capacity} actions={actions} focus={klientiFocus} leads={data.leads} trainer={trainer} onTrainer={setTrainer} sixM={sixM} sub={klientiSub} onSub={setKlientiSub} data={data} btcSatsKlienti={btcSatsKlienti} onDennikZapis={chat.spracujDennik} kalUdalosti={kalUdalosti} kalZmeny={kalZmeny} onProfil={(m) => { setActive("workspace"); setWorkspaceKlient(m); }} />}
              </>
        )}

        {active === "marketing" && <Marketing data={data} clients={clients} leads={data.leads} chat={chat} chatReklama={chatReklama} sub={marketingSub} onSub={setMarketingSub} focus={marketingFocus} onKlient={(m) => navigate("klienti", undefined, { client: m, nonce: Date.now() })} refresh={actions.refresh} onPoznamkaStrata={(m, t) => actions.setOverride(m, "precoNeprisiel", t)} onNavigate={navigate} onAck={(k, zapnut, poznamka) => actions.ackAnomaly(k, zapnut ? (poznamka || "skryté hlásenie") : "", zapnut)} />}
        {active === "vzas" && btcNenacitane && (
          <div role="alert" style={{ margin: "0 0 12px", padding: "11px 14px", borderRadius: 10, background: mix(C.orange, 14), border: `1px solid ${mix(C.orange, 55)}`, color: C.text, fontSize: 13, lineHeight: 1.55 }}>
            <b>Bitcoinová kniha sa nenačítala</b> — náklady z faktúr zaplatených bitcoinom a výplaty v BTC v týchto číslach chýbajú,
            takže zisk vyzerá lepší, než je.{jeBeta() ? " V bete je to vždy (nemá kľúč k bitcoinovej appke) — peniaze over v ostrom Kokpite." : " Skús obnoviť stránku; keď to trvá, je chyba v bitcoinovej appke."}
          </div>
        )}
        {active === "vzas" && <Vzas sub={vzasSub} onSub={setVzasSub} data={data} clients={clients} focus={vzasFocus} onNavigate={navigate} pohybSplits={pohybSplits} nastavPohybSplit={nastavPohybSplit} fakturyPohybov={fakturyPohybov} />}
        {active === "kalendar" && <Kalendar clients={clients} data={data} focus={kalendarFocus} ktoSom={ktoSom} trainer={trainer} onTrainer={setTrainer} onNavigate={navigate} />}
        {active === "prechod" && (
          <Prechod
            mena={Object.keys(clients)}
            onFaktura={(p) => { setFakturaPredvolba(p); setActive("workspace"); }}
            onVypis={(m) => { setVypisPredvolba(m); setActive("workspace"); }}
            onKlient={onClientClick}
          />
        )}
        {active === "workspace" && <Workspace clients={clients} mena={Object.keys(clients)} ktoSom={ktoSom} data={data} kalUdalosti={kalUdalosti} buduceTreningy={buduceTreningy} btcSats={btcSatsKlienti} btc={{ platby: btcPlatby, kurz: btcKurz.kurz, kedy: btcKurz.kedy }} otvorKlienta={workspaceKlient} onOtvoreny={() => setWorkspaceKlient(null)} otvorKrok={workspaceKrok} onKrokOtvoreny={() => setWorkspaceKrok(null)} otvorKartu={workspaceKarta} onKartaOtvorena={() => setWorkspaceKartu(null)} onKde={setKdeWorkspace} vypisPredvolba={vypisPredvolba} onVypisPredvolbaSpracovana={() => setVypisPredvolba(null)} onOverride={(m, k, v) => actions.setOverride(m, k as never, v)} fakturaPredvolba={fakturaPredvolba} onFakturaPredvolbaSpracovana={() => setFakturaPredvolba(null)} krokyUzavierky={krokyZamku} prekazkyUzavierky={prekazkyZamku} podkladyUzavierky={podkladyMesiaca} reportUzavierky={vstupReportu} onNavigate={navigate} actions={actions} chat={chat} chatReklama={chatReklama} fakturyPohybov={fakturyPohybov} vydavkyNaPotvrdenie={Object.entries(bankaNaPotvrdenie).filter(([m]) => !zamknuteMesiace.includes(m)).reduce((a, [, n]) => a + (n || 0), 0)} register={registerAll} rozpory={[
            // Porovnania Kokpit vs PTminder sú od 20. 10. 2026 vypnuté (do PTmindera sa nezapisuje).
          ]} ukonceneNaklady={ukonceneNaklady} onUkonceneNaklady={ulozUkoncene} pohybSplits={pohybSplits} nastavPohybSplit={nastavPohybSplit} btcUzavierky={{ platby: [...btcBezDokladu, ...btcSparovane], faktury: volneFaktury, parovanie: btcParovanie, onSparuj: sparujBtc, vsetkyMesiaca: (btcNakupy[mesiacUzavierkyApp] || []).length }} />}

        {active === "jarvis" && (
          <JarvisOkno
            chat={chat}
            onClientClick={onClientClick}
            onNavigate={(t, sub) => navigate(t, sub)}
            navrat={navratDoMapy ? {
              popis: `mapy — ${navratDoMapy.mesiac} · ${nazovFazy(navratDoMapy.faza)}`,
              spat: () => {
                navigate("marketing", "navrhy", { slot: navratDoMapy, nonce: Date.now() });
                setNavratDoMapy(null);
              },
            } : null}
          />
        )}

        {/* MESIAC — mesačné výsledky. Nahrávanie a uzávierka sú vo vlastnej
            záložke Upload; tu zostalo to, čo sa mesiac ČÍTA, nie zapisuje. */}
        {active === "mesiac" && (
          <Vysledky data={data} onNavigate={navigate} clients={clients} sixM={sixM} capacity={capacity} register={register} sub={vysledkySub} onSub={setVysledkySub} focus={vysledkyFocus} />
        )}

        {/* UPLOAD — nahrať exporty a zavrieť mesiac. Vlastná záložka od
            29. 8. 2026; `id` zostalo „udaje" kvôli adresám a odkazom. */}
        {active === "udaje" && (
          <Udaje data={data} actions={actions} chat={chat} prekazky={prekazkyZamku} kroky={krokyZamku} podklady={podkladyMesiaca} onNavigate={navigate} btc={{ platby: [...btcBezDokladu, ...btcSparovane], faktury: volneFaktury, parovanie: btcParovanie, onSparuj: sparujBtc }} pohybSplits={pohybSplits} nastavPohybSplit={nastavPohybSplit} />
        )}
        </>)}

      </div>
      <div style={{ ...S.h3, textAlign: "center", color: C.textDim, fontSize: 11, padding: "8px 0 24px", fontWeight: 400 }}>
        ProSapiens Biomechanic · interný nástroj · nezdieľať externe
      </div>
      {/*
        Plávajúci panel sa v záložke Jarvis skryje. Nie je to obmedzenie —
        obidve okná zdieľajú ten istý stav, takže dve naraz by ukazovali to
        isté dvakrát a rozišli by sa pri rolovaní a písaní.
      */}
      {active !== "jarvis" && (
        <Assistant chat={chat} onClientClick={onClientClick} onNavigate={(tab2, sub) => navigate(tab2, sub)} bezSpustaca={!!mobil || (chat.asistent && active === "dashboard")} />
      )}
    </div>
    </ObdobieCtx.Provider>
  );
}
