// Builds a compact, accurate snapshot of the studio's data for the AI assistant.
// The numbers here must match what the dashboard cards show — so the assistant
// can explain any value ("prečo v tejto karte vidím toto číslo") and reason over
// the alerts. Where a card recomputes something (zones, weekly hours, capacity
// util, top KPIs), we mirror that exact logic below rather than reuse a
// deprecated field (e.g. capacity.effHours is reference-only, NOT what the card shows).
import { vetaChybajucej } from "./kontrolaPlatieb";
import { suhrnUhrad, vetaCakania, vetaSuhrnu } from "./uhradyBalickov";
import { platbyNaZaplatenie, stavPlatieb, type StavPlatby } from "./platbyMesiaca";
import { ROCNE_PLATBY, rocneNaZaplatenie } from "./rocnePlatby";
import { nechceHovor } from "./dopytTestPostury";
import { breakEvenRad, ZMIERNENE_DLHY, PNL, SALARY, VZAS_MONTHS, pnlCalc, poslednyMesiacSDatami, salaryCalc as pnlSalary, tempoDlhu, CURRENT_ERA } from "./vzas";
import { dlhVMene, satsSpolu, stavAktivity, type DataDochadzky, type UdalostDochadzky } from "./mojaDochadzka";
import { priemerDochadzky } from "./profil";
import { textZostatku } from "./zostatokText";
import { klucZdroja } from "./zdroje";
import {
  GA4_MESACNE, GSC_DOPYTY, GSC_MESACNE, GSC_STRANY,
  MKT_CLANKY, MKT_MESACNE,
  GADS_DOPYTY,
  GADS_KAMPANE,
  GADS_VALUTA,
  WEB_RYCHLOST,
  WEB_STRANKY,
} from "./marketing";
import { IG_PRISPEVKY, obsahRiadky } from "./marketing";
import { prilezitosti, soZamerom } from "./google";
import { adsMesiace, zhrnutieAds } from "./googleAds";
import { chybyNaStrankach, najdiAdresuPodlaTitulku, prilezitostiTitulkov } from "./webObsah";
import { hodnotenie } from "./pagespeed";
import { parovanieDopytov } from "./parovanieDopytov";
import {
  cenaZaSedenie,
  kotvaDat,
  najdiKlienta,
  tokyKlientov,
  ziskavanieKlientov,
  monthlyFinance,
  predictEarnings, predictCash,
  sessionAnalysisPSB,
  TARGET_H,
  ZONE_HI,
  ZONE_LO,
  type CapacityRow,
  type ClientAgg,
  type RegisterItem,
  type SixMRow,
  bezDohodnutehoTerminu,
  odmlcaniKlienti,
  odpovedeZRegistra,
  vytazenieSpolu,
  poUvodnomNikdy,
} from "./compute";
import { rozborUvodnych } from "./uvodneTreningy";
import type { BezBalicka } from "./bezBalicka";
import type { Dlznik } from "./dlznici";
import type { ZostavaPoPlatnosti } from "./platnostZostatok";
import { monthLabel, normName, weekKey, weekLabel } from "./format";
import type { PSBData } from "./types";
import { CIEL_MESIACOV, chybaDoCiela } from "./rezerva";
import { zhrnutiePocitov } from "./pocitovka";
import { dnesPraha } from "./cas";
import { odlozeneOd, odlozenieTeraz, REZERVA_CISLO, REZERVA_DNI, REZERVA_PODIEL, stavRezervnehoUctu } from "./rezervaOdlozenie";
import { trvanieText, zaciatokSpoluprace } from "./spolupraca";
import { metrikyDozoru, suhrnDozoru } from "./reklamaDozor";

const r1 = (n: number) => Math.round(n * 10) / 10;
const r0 = (n: number) => Math.round(n);

export type AiContext = ReturnType<typeof buildAiContext>;

/**
 * Mesačná uzávierka — kroky a prekážky pre mesiac, ktorý sa práve zatvára.
 *
 * Doplnené 11. 8.: Jarvis videl register aj dáta, ale nie to, čo appka od
 * Jerryho ešte chce, aby sa mesiac dal zamknúť. Na otázku „čo mi chýba do
 * uzávierky júla“ preto nevedel odpovedať, hoci to appka má spočítané na
 * jednom mieste (krokyZamku).
 */
export type UzavierkaPreAi = {
  mesiac: string;
  zamknuty: boolean;
  kroky: { id: string; label: string; hotovo: boolean; detail: string }[];
  prekazky: string[];
};

/** Kalendár — len to, čo z neho Jarvis potrebuje. Zámerne nie celý typ z Kalendár.tsx. */
export type KalendarPreAi = {
  udalosti: { zaciatok: string; klient: string | null; trener: string; typ: string | null }[];
  zmeny: { kedy: string; druh: string; klient: string | null; nazov: string | null; pred: string | null; po: string | null; trener: string; poznamka?: string | null }[];
};

/** Rezerva, ako ju počíta lib/psb/rezerva.ts — to isté číslo ako dlaždica. */
/**
 * Bitcoin po klientoch. Bez tohto Jarvis na „koľko Knapčok zaplatil v BTC"
 * odpovie, že nevie — hoci to karta klienta ukazuje (Jerry, 2. 9. 2026).
 */
export type BtcPreAi = {
  kurzCzkZaBtc: number | null;
  kurzKedy: string | null;
  klienti: { klient: string; sats: number; czkVtedy: number; czkDnes: number | null; rozdielCzk: number | null; rozdielPct: number | null; platieb: number }[];
  /** Jednotlivé platby — bez nich sa nedá odpovedať na „a za tú poslednú?". */
  platby?: { klient: string; datum: string; sats: number; czkVtedy: number; czkDnes: number | null }[];
  /** Čo z rezervy odišlo — kedy, koľko a komu. */
  vyplaty?: { datum: string; sats: number; czk: number | null; poznamka?: string; kto?: string }[];
  /** Dokúpené satoshi mimo klientskych platieb. */
  nakupy?: { datum: string; sats: number; czk: number | null; poznamka?: string }[];
  cielSats?: number | null;
};

export type RezervaPreAi = {
  majetok: number | null;
  mesiace: number | null;
  uplna: boolean;
  bePriem: number | null;
  datumStavu: string | null;
};

export function buildAiContext(
  data: PSBData,
  clients: Record<string, ClientAgg>,
  sixM: SixMRow[],
  capacity: CapacityRow[],
  register: RegisterItem[],
  kalendar?: KalendarPreAi,
  uzavierka?: UzavierkaPreAi,
  rezerva?: RezervaPreAi,
  btc?: BtcPreAi,
  /** Moja dochádzka (Box, Guillermo) — nahradila starú kartu Guillermo 14. 11. 2026. */
  mojaDochadzka?: { d: DataDochadzky; udalosti: UdalostDochadzky[]; teraz: string } | null,
  /** Hotové meradlo súbežného chodu zo servera — sem sa neprepočítava. */
  porovnanie?: unknown,
  /** To isté pre balíčky (`/api/balicky`). */
  balicky?: { spolu: number; sedi: number; rozdiel: number; mlci: number; poExport: string; riadky: { klient: string; kokpit: number | null; ptminder: number | null; rozdiel: number | null; stav: string }[] } | null,
  /** A to isté pre platby (`/api/platby`). */
  platby?: { porovnanie: { mesiace: { mesiac: string; kokpit: number; ptminder: number; rozdiel: number }[]; kokpit: number; ptminder: number; rozdiel: number } | null; cakaju: number } | null,
  /** Dve fronty z Workspace — hotové, nie na prepočítanie (28. 9. 2026). */
  fronty?: { bezBalicka: BezBalicka[]; dlznici: Dlznik[]; platnost?: ZostavaPoPlatnosti[] } | null,
) {
  const clientList = Object.values(clients);

  /**
   * Týždeň sa Jarvisovi posiela ako ROZSAH, nie ako jeden deň.
   *
   * `weekLabel` dáva len pondelok („17.8.“) a Jarvis si musí domyslieť, čo to
   * je za obdobie. 30. 8. 2026 si domyslel „18.–24. 8.“ a „11.–17. 8.“ —
   * posunuté o deň — a k tomu priradil čísla, ktoré nesedeli ani na jedno
   * okno. Jerrymu potom tvrdil pokles 5 %, kým dlaždica hovorila 18 %.
   * Rozsah aj strojové `od`/`do` nedávajú priestor na hádanie.
   */
  const rozsahTyzdna = (k: string) => {
    const od = new Date(`${k}T00:00:00Z`);
    const do_ = new Date(od.getTime() + 6 * 86400_000);
    const isoDo = do_.toISOString().slice(0, 10);
    return {
      tyzden: `${od.getUTCDate()}.–${do_.getUTCDate()}. ${do_.getUTCMonth() + 1}. ${do_.getUTCFullYear()}`,
      od: k,
      do: isoDo,
    };
  };

  // ── Weekly hours per trainer (same source as the "Odrobené hodiny/týždeň" card) ──
  const weekMap: Record<string, { Jerry: number; Terezka: number; iny: number }> = {};
  for (const s of data.sessions) {
    const k = weekKey(s.date);
    const e = (weekMap[k] ||= { Jerry: 0, Terezka: 0, iny: 0 });
    if (s.sessionTrainer === "Jerry") e.Jerry += s.duration / 60;
    else if (s.sessionTrainer === "Terezka") e.Terezka += s.duration / 60;
    // Tretí tréner (Matyáš) patrí do súčtu — dlaždica ho počíta a hlavička
    // tohto súboru sľubuje rovnaké čísla ako obrazovka.
    else e.iny += s.duration / 60;
  }
  const weekRows = Object.entries(weekMap).sort((a, b) => a[0].localeCompare(b[0]));

  // Posledný týždeň vypadne, keď je USEKNUTÝ dátami (export končí v strede
  // týždňa) — rovnaké pravidlo ako dlaždica. Jarvis inak ťahal priemer dole
  // polovičným týždňom a hlásil iné číslo než obrazovka.
  // Rovnaké pravidlo ako dlaždica (poslednyTyzdenNeuplny): týždeň je celý,
  // až keď dáta končia nedeľou.
  const poslednyDen = data.sessions.reduce((m, s) => (s.date > m ? s.date : m), "").slice(0, 10);
  const useknuty = poslednyDen && new Date(`${poslednyDen}T00:00:00Z`).getUTCDay() !== 0 ? weekKey(poslednyDen) : "";
  const perWeekTotal = weekRows
    .filter(([k]) => k !== useknuty)
    .map(([k, v]) => ({ label: rozsahTyzdna(k).tyzden, h: v.Jerry + v.Terezka + v.iny })).filter((p) => p.h > 0);
  let wMax = perWeekTotal[0], wMin = perWeekTotal[0], wSum = 0;
  for (const p of perWeekTotal) {
    wSum += p.h;
    if (wMax && p.h > wMax.h) wMax = p;
    if (wMin && p.h < wMin.h) wMin = p;
  }
  const tyzdenneHodiny = perWeekTotal.length
    ? { priemer: r1(wSum / perWeekTotal.length), max: { tyzden: wMax.label, hodiny: r0(wMax.h) }, min: { tyzden: wMin.label, hodiny: r0(wMin.h) }, pocetTyzdnov: perWeekTotal.length, zdravaZona: `${ZONE_LO}–${ZONE_HI}h na trénera` }
    : null;
  // Full weekly history split by trainer — lets the bot answer "koľko urobil Jerry vs Terezka v týždni X".
  const tyzdennePodlaTrenera = weekRows.map(([k, v]) => ({ ...rozsahTyzdna(k), jerry: r1(v.Jerry), terezka: r1(v.Terezka), spolu: r1(v.Jerry + v.Terezka) }));

  // ── Zdravá zóna donut: trainer-weeks in / below / above the zone ──
  let zdrava = 0, pod = 0, nad = 0;
  for (const [, v] of weekRows) {
    for (const t of ["Jerry", "Terezka"] as const) {
      const h = v[t];
      if (!h) continue;
      if (h >= ZONE_LO && h <= ZONE_HI) zdrava++;
      else if (h < ZONE_LO) pod++;
      else nad++;
    }
  }
  const zTotal = zdrava + pod + nad || 1;
  const zdravaZona = {
    zdrava: { pocet: zdrava, pct: r0((zdrava / zTotal) * 100) },
    podZonou: { pocet: pod, pct: r0((pod / zTotal) * 100) },
    nadZonou: { pocet: nad, pct: r0((nad / zTotal) * 100) },
    poznamka: "Počíta koľko trénerských týždňov (Jerry aj Terezka zvlášť) padlo do zdravej zóny 24–34h, pod ňu alebo nad ňu, za celé obdobie. Nie je to percento hodín, ale percento týždňov.",
  };

  // ── Top KPIs (the 4 big cards) ──
  const weeks = data.sessions.map((s) => weekKey(s.date)).sort();
  const lastWeek = weeks[weeks.length - 1];
  const weekHours = data.sessions.filter((s) => weekKey(s.date) === lastWeek).reduce((a, s) => a + s.duration / 60, 0);

  const fin = monthlyFinance(data);
  // Kotva dát (11. 8. — test Jarvisa). `fin` končí BEŽIACIM mesiacom, nie
  // posledným plným. Kým sa tu bral posledný riadok ako „posledný mesiac“,
  // Jarvis na „koľko sme zarobili minulý mesiac“ odpovedal jedenástimi dňami
  // augusta (48 595 Kč) namiesto júla (199 463 Kč) — a rovnaký rozrobený
  // mesiac padal aj do priemeru, minima a maxima. Appka sama sa tejto chybe
  // vyhýba cez kotvaDat(); kontext o nej dovtedy nevedel.
  const kotva = kotvaDat(data);
  const plny = fin.filter((m) => !kotva.plny || m.month <= kotva.plny);
  const lastMonth = plny[plny.length - 1];
  const beziaci = kotva.ciastocny ? fin.find((m) => m.month === kotva.mesiac) : undefined;
  const kpi = {
    aktivnychKlientov: clientList.filter((c) => c.status !== "Neaktívny").length,
    // Ľudia bez jediného tréningu (dopyty, dohodnuté úvodné) — filter „Dopyty /
    // čakajú" na stole klienta, do aktívnych sa nerátajú.
    cakajuNaPrvyTrening: [...new Set([...clientList.map((c) => c.name), ...Object.keys(data.clientOverrides || {})].map(normName))]
      .filter((k) => !clientList.some((c) => normName(c.name) === k && c.sessionCount > 0)).length,
    // To isté číslo ako „Ø ostatní" v profile a Ø dochádzka vo Firme → Klienti.
    priemernaDochadzkaAktivnychPct: r0(priemerDochadzky(clientList).podiel * 100),
    // Ø cena sedenia = prijaté peniaze ÷ odtrénované sedenia (cenaZaSedenie).
    // Vždy povedz obdobie a menovateľ; cena zapísaná pri sedení sa už nikde neukazuje.
    cenaSedenia: lastMonth
      ? (() => {
        const rok = lastMonth.month.slice(0, 4);
        const m = cenaZaSedenie(data, (mk) => mk === lastMonth.month);
        const r = cenaZaSedenie(data, (mk) => mk.slice(0, 4) === rok && mk <= lastMonth.month);
        return {
          poslednyPlnyMesiac: { mesiac: monthLabel(lastMonth.month), czk: r0(m.czk), sedeni: m.sedeni },
          rokDoPoslednehoPlneho: { rok, czk: r0(r.czk), sedeni: r.sedeni },
        };
      })()
      : null,
    // Vedome NIE „tento týždeň“: bežiaci týždeň ešte nie je celý, takže
    // posledný úplný je spravidla ten minulý. Názov klamal.
    odrobenePoslednyUplnyTyzden: { hodiny: r0(weekHours), ...(lastWeek ? rozsahTyzdna(lastWeek) : { tyzden: null, od: null, do: null }) },
    zarobkyPoslednyPlnyMesiac: lastMonth ? { mesiac: monthLabel(lastMonth.month), czk: r0(lastMonth.revenue) } : null,
    klientov6M: sixM.length,
  };

  // ── Earnings ──
  const finActual = fin.map((m) => ({ mesiac: monthLabel(m.month), vyfakturovane: r0(m.revenue), prijateTrzby: r0(m.cash), jerry: r0(m.byTrainer["Jerry"]?.revenue || 0), terezka: r0(m.byTrainer["Terezka"]?.revenue || 0), sedeni: m.sessions, ...(m.month === kotva.mesiac && kotva.ciastocny ? { rozrobeny: true } : {}) }));
  // Priemer/min/max LEN z plných mesiacov — jedenásť dní augusta nie je mesiac.
  const revVals = plny.map((m) => m.revenue).filter((v) => v > 0);
  const earnAvg = revVals.length ? r0(revVals.reduce((a, b) => a + b, 0) / revVals.length) : 0;
  const earnMax = revVals.length ? r0(Math.max(...revVals)) : 0;
  const earnMin = revVals.length ? r0(Math.min(...revVals)) : 0;
  const pred = predictEarnings(data, clients, { excludeSpecial: false, horizon: 3 });
  // Jeden model tržieb (Jerry, 9. 8.): Jarvis musí hovoriť to isté číslo ako
  // dlaždica na Kokpite a obrazovka Predikcia — teda model obnov z balíčkov
  // + kalendár, nie scenáre z predictEarnings.
  const cashPred3 = predictCash(data, clients, 3);
  const cashSum = (k: "expected" | "lo" | "hi") => cashPred3.months.reduce((a, m) => a + m[k], 0);

  // ── Session trend ──
  const trendRaw = sessionAnalysisPSB(data.sessions);
  const trend = trendRaw.map((m) => ({ mesiac: monthLabel(m.month), celkovo: m.total, offline: m.offline, online: m.onlineTc, uvodne: m.uvodne, ...(m.month === kotva.mesiac && kotva.ciastocny ? { rozrobeny: true } : {}) }));
  // Kto vedie úvodné — to isté číslo, aké ukazuje karta vo Firme → Tréningy →
  // Analýza sedení. Bez tohto kľúča by si Jarvis pomer počítal zo `sessions`
  // sám a odpovedal inak než obrazovka.
  const uvodne = rozborUvodnych(data.sessions);
  const trendPlne = trendRaw.filter((m) => !kotva.plny || m.month <= kotva.plny);
  const trendAvg = trendPlne.length ? r1(trendPlne.reduce((a, b) => a + b.total, 0) / trendPlne.length) : 0;

  // ── Tempo + dôvera (same averaging as the dashboard cards) ──
  const pc = pred.perClient;
  const tempoAvg = pc.length ? r1(pc.reduce((a, c) => a + c.burnRate, 0) / pc.length) : 0;
  const confAvg = pc.length ? r0((pc.reduce((a, c) => a + c.confidence, 0) / pc.length) * 100) : 0;

  // ── Capacity ("Dvojitý strop" — use the SAME fields the card shows, not effHours) ──
  const capPerTrainer = capacity.map((c) => ({
    trener: c.trainer,
    typickyTyzden: r0(c.recentWeekly),
    rusnyTyzden: r0(c.busyWeekly),
    vytazeniePct: r0(c.util),
    zvladneEste: c.canTake,
    odporucanie: c.advice,
  }));
  const avgAll = capacity.reduce((a, c) => a + c.recentWeekly, 0);
  const busyAll = capacity.reduce((a, c) => a + c.busyWeekly, 0);
  const capSpolu = {
    typickyTyzden: r0(avgAll),
    rusnyTyzden: r0(busyAll),
    idealSpolu: `${TARGET_H * 2}h (2×${TARGET_H}h)`,
    // Jedna definícia (compute.ts) — kontext mal vlastnú kópiu vzorca.
    vytazeniePct: vytazenieSpolu(capacity) ?? 0,
    zvladneEste: capacity.reduce((a, c) => a + c.canTake, 0),
    poznamka: `Vyťaženie z reálnych hodín, "dvojitý strop": rastie kým typický týždeň (priemer) nedosiahne ideál ${TARGET_H}h ALEBO rušný týždeň (80. percentil) nenarazí na ${ZONE_HI}h — čo príde skôr. 100 % = jeden strop naplnený.`,
  };

  // Distributions.
  const dist = (fn: (c: ClientAgg) => string) => {
    const m: Record<string, number> = {};
    for (const c of clientList) m[fn(c)] = (m[fn(c)] || 0) + 1;
    return m;
  };
  const phase = (n: number) => (n <= 6 ? "Obnova (1–6)" : n <= 18 ? "Integrácia (7–18)" : "Udržateľnosť (19+)");
  const sixMPhases: Record<string, number> = {};
  for (const c of sixM) sixMPhases[phase(c.monthInPhase)] = (sixMPhases[phase(c.monthInPhase)] || 0) + 1;

  // Per-client detail (compact) — lets the assistant reason about and edit a
  // specific client (status, note, trainer…). Sorted by most recent session.
  // Posledných 12 mesiacov stačí — staršie sa nemenia a zabrali by miesto,
  // ktoré potrebuje zoznam klientov.
  const pnlMesiace = VZAS_MONTHS.slice(-12);
  const _p = pnlCalc();
  // Poslané, nárok a hodiny PO OSOBE a PO MESIACOCH — ten istý mzdový model
  // (salaryCalc), aký beží na obrazovke J&T Výplaty. 9. 9. 2026 Jarvis nevedel
  // odpovedať „koľko má Jerry reálne na hodinu za posledné 3 mesiace / od
  // začiatku roka", lebo v kontexte mal Jerryho POSLANÉ len za posledný mesiac
  // (dlhyVyplaty.poslanePoslednyMesiac) a spadol na prázdne SQL vzas_payments.
  const _sc = { jerry: pnlSalary("jerry"), terezka: pnlSalary("terezka") };
  const _dochadzka = mojaDochadzka
    ? mojaDochadzka.d.aktivity.map((a) => {
        const s = stavAktivity(a, mojaDochadzka.d.nakupy, mojaDochadzka.udalosti, mojaDochadzka.teraz);
        return { kto: a.kto, aktivita: a.nazov, zostatok: s.zostatok, cenaHodiny: a.cenaHodiny ? { suma: a.cenaHodiny, mena: a.mena || "CZK" } : null, minusVMene: dlhVMene(a, s.zostatok), zaplateneSatsSpolu: satsSpolu(a, mojaDochadzka.d.nakupy) || null, kupene: s.kupene, odtrenovane: s.odtrenovane, dojde: s.dojde, naplanovane: s.naplanovane, poslednaPlatba: s.poslednyNakup ? { datum: s.poslednyNakup.datum, hodiny: s.poslednyNakup.hodiny, sumaKc: s.poslednyNakup.sumaKc, sats: s.poslednyNakup.sats ?? null } : null };
      })
    : null;
  const pnlSuhrn: Record<string, Record<string, number>> = {};
  for (const mk of pnlMesiace) {
    const idx = VZAS_MONTHS.indexOf(mk);
    if (idx < 0 || idx > poslednyMesiacSDatami()) continue;
    pnlSuhrn[mk] = {
      prijmy: Math.round(_p.prijmy[idx] || 0),
      naklady_bez_vyplat: Math.round(_p.bezVyplat[idx] || 0),
      vyplaty_poslane: Math.round(_p.vyplatySpolu[idx] || 0),
      poslane_jerry: Math.round(_sc.jerry.poslane[idx] || 0),
      poslane_terezka: Math.round(_sc.terezka.poslane[idx] || 0),
      narok_jerry: Math.round(_sc.jerry.narok[idx] || 0),
      narok_terezka: Math.round(_sc.terezka.narok[idx] || 0),
      hodiny_jerry: Math.round((SALARY.jerry.hours[idx] || 0) * 10) / 10,
      hodiny_terezka: Math.round((SALARY.terezka.hours[idx] || 0) * 10) / 10,
      naklady_spolu: Math.round(_p.celkoveNaklady[idx] || 0),
      hruby_zisk: Math.round(_p.hrubyZisk[idx] || 0),
      marza_pct: Math.round((_p.marza[idx] || 0) * 10) / 10,
      // Break-even KONKRÉTNEHO mesiaca — dlaždica ho pri uzavretom mesiaci
      // ukazuje, a Jarvis 27. 8. 2026 tvrdil, že „appka nemá samostatné
      // číslo pre júl", lebo v kontexte mal len polročný priemer.
      break_even: Math.round(breakEvenRad()[idx] || 0),
    };
  }
  const pnlPolozky: Record<string, Record<string, number>> = {};
  for (const [sekK, sek] of Object.entries(PNL)) {
    for (const [subK, sub] of Object.entries(sek.subcategories)) {
      for (const [itemK, item] of Object.entries(sub.items)) {
        const kluc = `${sekK}.${subK}.${itemK}`;
        const podlaMesiaca: Record<string, number> = {};
        pnlMesiace.forEach((mk) => {
          const i = VZAS_MONTHS.indexOf(mk);
          const v = Math.round(item.values[i] || 0);
          if (v !== 0) podlaMesiaca[mk] = v;
        });
        if (Object.keys(podlaMesiaca).length) pnlPolozky[`${kluc}|${sub.label} · ${item.label}`] = podlaMesiaca;
      }
    }
  }

  // Ø cena sedenia po klientovi — jedným prechodom, nie `cenaZaSedenie` na
  // každého zo 119 klientov (to je 119× celá história cez normName). Že to
  // dáva to isté číslo ako kanonická funkcia, drží test v aiContext.test.ts.
  const cenaPoKlientovi: Record<string, { cash: number; sedeni: number }> = {};
  const bunka = (meno: string) => (cenaPoKlientovi[normName(meno)] ||= { cash: 0, sedeni: 0 });
  for (const s of data.sessions) bunka(s.client).sedeni++;
  for (const p of data.payments) if (p.client) bunka(p.client).cash += p.amount;

  // ── Kalendár ──────────────────────────────────────────────────────────────
  //
  // Evidencia je účtovníctvo, kalendár je predpoveď — a Jarvis dovtedy videl len
  // to prvé. Preto na „koľko sa mi tento týždeň zrušilo“ nevedel odpovedať a na
  // „kde vidím zrušené tréningy“ dokonca tvrdil, že to appka nesleduje.
  //
  // Ide sem len rozumné okno: zmeny za posledných 30 dní a objednané hodiny do
  // konca budúceho týždňa. Celý kalendár by zabral miesto, ktoré potrebuje
  // zoznam klientov.
  /**
   * Má web tú adresu ešte v sitemape?
   *
   * Search Console si pamätá roky dozadu, takže jeho zoznam stránok obsahuje
   * aj zrušené články. `web_stranky` je oproti tomu presný odraz sitemapy,
   * teda toho, čo web NAOZAJ má.
   */
  const sitemapaUrl = new Set(WEB_STRANKY.map((w) => w.url.replace(/\/$/, "").toLowerCase()));
  const vSitemapeUrl = (u: string) => sitemapaUrl.has(String(u || "").replace(/\/$/, "").toLowerCase());

  /**
   * Súbežný chod s PTminderom SKONČIL 19. 10. 2026 (odchod z PTmindera,
   * krok 3, 20. 10. 2026). Porovnania sa nepočítajú — do PTmindera sa
   * nezapisuje, takže by merali len to, že stojí. Parametre `porovnanie`,
   * `balicky` a `platby.porovnanie` sa ignorujú; ostali kvôli volajúcim.
   */
  void porovnanie; void balicky;
  const subeznyChodBlok = {
    poznamka: "PREČÍTAJ, NEPOČÍTAJ. Do PTmindera sa od 19. 10. 2026 nezapisuje; posledný export je z 19. 10. Kokpit je jediná evidencia dochádzky (Google kalendár), hodín (balíčky v Kokpite) aj peňazí (od 10/2026). Porovnania Kokpit ↔ PTminder sú vypnuté — na otázku „sedí to s PTminderom?“ odpovedz, že sa už neporovnáva. Zostatok hodín klienta je od 20. 10. 2026 vždy z balíčkov v Kokpite; kto v Kokpite nemá aktívny balíček, je bez balíčka, aj keby v poslednom exporte hodiny mal. Ako vznikol, hovorí jeho „zostatokOdkial“. Staré členstvá zaplatené v PTminderi ďalej rozhoduje jedno pravidlo „zaplatený“ (poistka z PTmindera).",
    cakaNaPriradenie: platby?.cakaju ?? 0,
  };

  const kalendarBlok = (() => {
    if (!kalendar) return null;
    const dnes = dnesPraha();
    const posun = (d: number) => dnesPraha(new Date(Date.now() + d * 86400000));
    const od = posun(-30), doKedy = posun(14);
    const den = (z: { pred: string | null; po: string | null; kedy: string }) => (z.pred || z.po || z.kedy || "").slice(0, 10);

    const zmeny = kalendar.zmeny
      .filter((z) => den(z) >= od)
      .sort((a, b) => den(b).localeCompare(den(a)))
      .map((z) => ({ den: den(z), druh: z.druh, klient: z.klient || z.nazov, trener: z.trener, vysvetlene: !!z.poznamka, poznamka: z.poznamka || null }));

    const zrusene = zmeny.filter((z) => z.druh === "zrusene");
    const objednane = kalendar.udalosti
      .filter((u) => (u.typ === "trening" || u.typ === "uvodny") && u.zaciatok.slice(0, 10) >= dnes && u.zaciatok.slice(0, 10) <= doKedy)
      .map((u) => ({ den: u.zaciatok.slice(0, 10), klient: u.klient, trener: u.trener, typ: u.typ }))
      .sort((a, b) => a.den.localeCompare(b.den));

    return {
      poznamka: "Zdroj: Google Kalendár, rozdiel medzi dvoma stiahnutiami. Sleduje sa od 31. 7. 2026 — na skoršie mesiace odpoveď NEEXISTUJE, nie je to „nula“. Kalendár je predpoveď, kniha platieb je účtovníctvo: objednaná hodina nie je tržba. Obrazovka: Kalendár → Zmeny v kalendári. „zrusenePodlaKlienta“ je hotový rebríček zoradený od najviac zrušení — na otázku „komu najviac“ ber odtiaľ, NEPOČÍTAJ výskyty z riadkov v „zmeny“.",
      zmenyOd: od,
      zruseneSpolu: zrusene.length,
      // Mesačné počty z toho istého pravidla ako report a prezentácia (4. 12. 2026).
      zruseneMesacne: data.zruseneMesacne || null,
      zruseneMesacnePoznamka: "PREČÍTAJ, NEPOČÍTAJ. Zrušené tréningy po mesiacoch pôvodného termínu — to isté číslo ako Uzávierka → Report/Prezentácia, riadok „Zrušené tréningy“. Nerátajú sa presuny („presunuli sme“), chyby v zápise ani staré nespárované záznamy; zmiznutý termín bez vysvetlenia sa ráta. Sleduje sa od 8/2026, skôr údaj neexistuje.",
      zruseneNevysvetlene: zrusene.filter((z) => !z.vysvetlene).length,
      // Rebríček je spočítaný TU, nie z riadkov nižšie. 17. 8. 2026 Jarvis
      // nad 31 riadkami vyhlásil, že najviac zrušení má trojica po troch —
      // a prehliadol Michala Knapčoka so štyrmi. Počítať výskyty očami je
      // zbytočné riziko tam, kde sa to dá spočítať raz a správne.
      zrusenePodlaKlienta: (() => {
        const podla: Record<string, number> = {};
        for (const z of zrusene) { const k = z.klient || "(bez mena)"; podla[k] = (podla[k] || 0) + 1; }
        return Object.entries(podla)
          .map(([klient, zruseni]) => ({ klient, zruseni }))
          .sort((a, b) => b.zruseni - a.zruseni || a.klient.localeCompare(b.klient));
      })(),
      zmeny,
      objednaneDo: doKedy,
      objednane,
    };
  })();

  // ── Získavanie klientov (deravé vedro) ────────────────────────────────────
  //
  // Toto je číslo, z ktorého sa počíta rozpočet na reklamu — a je to iné číslo
  // než „koľko mám voľných miest“. Bez neho Jarvis plánoval na statických 18
  // miestach a vychádzali mu polovičné rozpočty.
  const toky = tokyKlientov(data, clients);
  const zisk = ziskavanieKlientov(
    { prisloMes: toky.prisloMes, odisloMes: toky.odisloMes, aktivnych: toky.zoznam.filter((c) => !c._odisiel).length },
    capacity.reduce((a, c) => a + c.canTake, 0),
  );
  // `data.leads` sú LEN dopyty na úvodný tréning — stiahnutia lead magnetu
  // sa oddeľujú už v db.server.ts a žijú v `data.magnety` (24. 9. 2026).
  const dopytySpolu = (data.leads || []).length;
  const ziskavanie = {
    poznamka: "Voľné miesta sú statické, klientela je prietok: kým zapĺňaš, tečie. Počet klientov, ktorých treba ZÍSKAŤ = voľné miesta + odchod × mesiace. Odchod sa počíta z TICHA (posledná hodina viac než 60 dní dozadu), nie zo zrušenia. Priemer za posledných 12 UZAVRETÝCH mesiacov; mesiace, kde ticho ešte nedozrelo, sa do odchodu nerátajú. Sú to tie isté čísla, aké ukazuje obrazovka Rast a strata — jeden zdroj. Obrazovka: Kokpit, karta „Koľko klientov naozaj treba“.",
    aktivnych: zisk.aktivnych,
    volnychMiest: zisk.volnychMiest,
    odchodMes: zisk.odchodMes,
    prichodMes: zisk.prichodMes,
    cistyMes: zisk.cistyMes,
    mesiacovNaZaplnenie: zisk.mesiacovNaZaplnenie,
    trebaZiskat: { za6mes: zisk.trebaZiskat(6), za12mes: zisk.trebaZiskat(12) },
    dopytovSpolu: dopytySpolu,
  };

  /** Podiel dopytov, z ktorých sa stal klient, čo zostal (5+ sedení). */
  const konverziaZostal = (() => {
    const mena = clientList.map((c) => c.name);
    const videne = new Set<string>();
    let spolu = 0, zostal = 0;
    for (const l of data.leads || []) {
      const kluc = normName(l.name || "");
      if (!kluc || videne.has(kluc)) continue;
      videne.add(kluc);
      spolu++;
      const m = najdiKlienta(mena, l.name || "");
      if (m && clients[m] && clients[m].sessionCount >= 5) zostal++;
    }
    return spolu ? zostal / spolu : 0;
  })();

  // ── Koľko si môžeme dovoliť zaplatiť za jeden dopyt ───────────────────────
  //
  // Číslo, ktorým sa riadi rozpočet na reklamu — a ktoré sa nedá odvodiť
  // z ničoho, čo appka ukazovala predtým. Kľúčové je, že NIE JE jedno,
  // ku ktorému trénerovi klient pôjde:
  //
  //   Terezkine hodiny — 850 Kč/h je náklad firmy, zo sedenia zostane rozdiel.
  //   Jerryho hodiny   — tých istých 850 Kč je jeho vlastná výplata, z domácnosti
  //                      neodíde. Klient na jeho kalendári má hodnotu skoro
  //                      celého sedenia, teda rádovo štyrikrát viac.
  //
  // Preto sa strop počíta zvlášť a nie priemerom. Jerry to 11. 8. sformuloval
  // sám: „mám síce 18 voľných, ale reklama sa oplatí inak podľa toho, komu
  // toho klienta dám."
  const ekonomikaDopytu = (() => {
    const SADZBA = 850;              // nárok trénera nad 60 hodín
    const cena = cenaZaSedenie(data, () => true).czk;
    const sedeniNaKlienta = clientList.filter((c) => c.sessionCount >= 5).length
      ? clientList.filter((c) => c.sessionCount >= 5).reduce((a, c) => a + c.sessionCount, 0) /
        clientList.filter((c) => c.sessionCount >= 5).length
      : 0;
    return {
      poznamka: "Strop = koľko sa dá zaplatiť za JEDEN dopyt a byť na nule. Počíta sa: (hodnota klienta × konverzia dopyt→zostal). Hodnota klienta je iná podľa trénera — u Terezky je 850 Kč/h náklad firmy, u Jerryho je to jeho vlastná výplata. Reálny strop je medzi tými dvoma podľa toho, komu klienti pôjdu. Cieľová cena má byť výrazne pod stropom, nie na ňom.",
      cenaSedenia: r0(cena),
      sedeniNaKlienta: r0(sedeniNaKlienta),
      sadzbaTrenera: SADZBA,
      konverziaDopytNaKlienta: Math.round(konverziaZostal * 1000) / 10,
      hodnotaKlienta: { uTerezky: r0(Math.max(0, cena - SADZBA) * sedeniNaKlienta), uJerryho: r0(cena * sedeniNaKlienta) },
      stropZaDopyt: {
        uTerezky: r0(Math.max(0, cena - SADZBA) * sedeniNaKlienta * konverziaZostal),
        uJerryho: r0(cena * sedeniNaKlienta * konverziaZostal),
      },
    };
  })();

  // ── Marketing ─────────────────────────────────────────────────────────────
  //
  // Jarvis má byť plánovač marketingu, nie len účtovník tréningov — a na plán
  // nestačia knihy, treba čísla, proti ktorým sa plán meria. Preto sem ide
  // všetko, z čoho sa dá rozhodnúť, ale AGREGOVANE: 130 príspevkov po jednom
  // by zabralo miesto, ktoré potrebuje zoznam klientov, a stejne sa z nich
  // číta len „ktorý typ háku funguje“.
  //
  // Čo sa zámerne NEPOSIELA: surové kanály z Metricoolu (163 riadkov, jediný
  // mesiac — na trend nestačia) a celé znenie kníh (tie sú v <pozadie_psb>).
  const marketing = (() => {
    const r2 = (n: number) => Math.round(n * 100) / 100;

    // Obsah po kategórii háku — „čo funguje“ sa neurčuje z videní, ale
    // z uložení a zdieľaní: videnie je algoritmus, uloženie je človek.
    // JEDEN ZDROJ: živá tabuľka z Meta API. Statický súbor zostáva len ako
    // história pre obdobie, ktoré API nedáva — čísla sa z neho už neberú.
    const zive = obsahRiadky();
    const podlaHooku: Record<string, { kusov: number; ulozenia: number; videnia: number; zdielania: number; vr: number }> = {};
    for (const o of zive) {
      const e = (podlaHooku[o.k] ||= { kusov: 0, ulozenia: 0, videnia: 0, zdielania: 0, vr: 0 });
      e.kusov++; e.ulozenia += o.u; e.videnia += o.v; e.zdielania += o.z; e.vr += o.vr;
    }
    const hooky = Object.entries(podlaHooku)
      .map(([kategoria, e]) => ({
        kategoria, kusov: e.kusov,
        ulozeniaNaKus: r2(e.ulozenia / e.kusov),
        videniaNaKus: r0(e.videnia / e.kusov),
        zdielaniaNaKus: r2(e.zdielania / e.kusov),
        viewRate: r2(e.vr / e.kusov),
      }))
      .sort((a, b) => b.kusov - a.kusov);

    // KATEGÓRIE SA UŽ NEREBRÍČKUJÚ — a je to zámer, nie opomenutie.
    //
    // Priemer sú DVE uloženia na príspevok. Rozdiel medzi „najlepšou" a
    // „najhoršou" kategóriou je pol uloženia, čo pri ôsmich príspevkoch
    // mesačne nie je signál, ale šum. Kým tu bolo poradie („1. z 5 podľa
    // uložení"), čítalo sa ako záver a stavala sa na ňom obsahová stratégia.
    // Zoradené je to podľa POČTU KUSOV — to je fakt o tom, čo sa publikuje,
    // nie tvrdenie o tom, čo funguje.
    const priemUlozeni = zive.length ? zive.reduce((a, o) => a + o.u, 0) / zive.length : 0;
    const zhrnutieHookov = hooky.length
      ? `Rozdelenie podľa typu úvodu, zoradené podľa počtu kusov. NEROBÍ SA Z TOHO REBRÍČEK a nehovor, že niektorá kategória „funguje najlepšie": priemer je ${r2(priemUlozeni)} uloženia na príspevok, takže rozdiel medzi kategóriami je v desatinách a pri tomto objeme je to šum, nie výsledok. Keď sa pýta, čo publikovať, ber to z DOPYTU vo vyhľadávaní (tam sú stovky zobrazení a overený záujem) alebo z konkrétnych najlepších kusov — nie z priemeru kategórie.`
      : "Zatiaľ žiadny obsah.";

    const zoradene = [...zive].sort((a, b) => b.u + b.z - (a.u + a.z));
    const kus = (o: (typeof zive)[number]) => ({ m: o.m, format: o.f, kategoria: o.k, hook: o.h.slice(0, 90), ulozenia: o.u, videnia: o.v, zdielania: o.z, viewRate: o.vr });

    // Zdroje klientov — jediné miesto, kde sa marketing dotýka peňazí.
    const zdroje: Record<string, number> = {};
    for (const c of clientList) if (klucZdroja(c.zdroj)) zdroje[klucZdroja(c.zdroj)] = (zdroje[klucZdroja(c.zdroj)] || 0) + 1;
    const dopytyZdroje: Record<string, number> = {};
    for (const l of data.leads || []) if (l.source) dopytyZdroje[l.source] = (dopytyZdroje[l.source] || 0) + 1;

    // Náklady na marketing z P&L, po mesiacoch, aj ako % z tržieb.
    const mkt = PNL.fixne?.subcategories?.marketing;
    const naklady: Record<string, number> = {};
    if (mkt) {
      for (const item of Object.values(mkt.items)) {
        VZAS_MONTHS.forEach((mk, i) => {
          const v = Math.round(item.values[i] || 0);
          if (v) naklady[mk] = (naklady[mk] || 0) + v;
        });
      }
    }

    // Kotva marketingových dát. 11. 8.: MKT_MESACNE končilo júnom, júlové
    // čísla boli len v databáze (kanaly_mesiace, mkt_prispevky) — a Jarvis
    // z chýbajúceho riadku vyrobil tvrdenie „v júli spadol obsah na nulu“,
    // hoci júl bol s 32 kusmi najsilnejší mesiac v roku. Chýbajúci mesiac
    // NIE JE nula. Tá istá rodina chýb ako kotva dát pri tržbách, len na
    // druhom konci appky.
    const poslednyMkt = MKT_MESACNE.length ? MKT_MESACNE[MKT_MESACNE.length - 1].m : null;
    const poslednyGsc = GSC_MESACNE.length ? GSC_MESACNE[GSC_MESACNE.length - 1].m : null;
    const poslednyGa4 = GA4_MESACNE.length ? GA4_MESACNE[GA4_MESACNE.length - 1].m : null;

    return {
      poznamka: "Rozhoduje sa z ULOŽENÍ a ZDIEĽANÍ, nie z videní — videnie je algoritmus, uloženie je človek. Obsah je agregovaný po kategórii háku; jednotlivé kusy sú len v najlepších/najhorších. Kanály z Metricoolu (Threads, TikTok, Konkurencia) sú v databáze len za jeden mesiac, na trend nestačia — keď ich treba, vytiahni ich dopytom z kanaly_mesiace. Obrazovka: Marketing.",
      kotva: {
        instagramDo: poslednyMkt,
        vyhladavanieDo: poslednyGsc,
        webDo: poslednyGa4,
        neuplneMesiace: MKT_MESACNE.filter((m) => m.neuplny).map((m) => ({ m: m.m, chybaKusov: m.chybaKusov ?? null })),
        poznamka: "Rady končia týmito mesiacmi. Mesiac, ktorý v rade NIE JE, znamená „ešte nenahraté“ — NIKDY nie nulu a nikdy nie prepad. Mesiac uvedený v „neuplneMesiace“ má nahratú len ČASŤ príspevkov: jeho čísla sú dolná hranica, nie výsledok, a nesmie sa z nich čítať pokles. Pri oboch prípadoch to povedz nahlas a ponúkni, že sa doplní export z Metricoolu.",
      },
      instagramMesacne: MKT_MESACNE,
      // Retencia. Watch time je jediné pole v exporte, ktoré hovorí, ako dlho
      // človek video VYDRŽAL — uloženie hovorí len to, že sa mu páčilo. Pre
      // reklamu je to dôležitejšie: reklama nepotrebuje uloženie, potrebuje
      // udržať pozornosť. Doplnené 11. 8. z 18 mesiacov exportov, ktoré do
      // appky dovtedy nikto nenahral.
      retencia: (() => {
        const s = MKT_MESACNE.filter((m) => (m.watchTime || 0) > 0);
        if (!s.length) return null;
        const priem = s.reduce((a, m) => a + (m.watchTime || 0), 0) / s.length;
        return {
          poznamka: "Ø čas sledovania reelu v SEKUNDÁCH. Rozhoduje o tom, či hák drží — a je to lepší predpoklad pre reklamu než uloženia. Pozor: krátke video môže mať vysoký čas aj pri malom dosahu; vždy k tomu pozri view rate a počet videní.",
          priemerSek: Math.round((priem / 1000) * 10) / 10,
          poMesiacoch: s.map((m) => ({ m: m.m, sek: Math.round(((m.watchTime || 0) / 1000) * 10) / 10, reels: m.reels, viewRate: m.viewRate })),
        };
      })(),
      obsahZhrnutie: zhrnutieHookov,
      obsahPodlaHooku: hooky,
      obsahNajlepsie: zoradene.slice(0, 10).map(kus),
      obsahNajhorsie: zoradene.slice(-5).map(kus),
      web: {
        poznamka: "GA4, návštevnosť webu podľa zdroja. Mesiac s „chyba: true“ sa NEMERAL — nie je to nula a nesmie sa z neho čítať prepad; do súčtov ani priemerov nepatrí. Mesiac s „castocne: true“ má meranie rozbehnuté až v jeho priebehu, jeho číslo je dolná hranica. Search Console za tie isté mesiace ukazuje, koľko ľudí na web reálne prišlo — pri diere v GA4 odpovedaj z nej.",
        nemeraneMesiace: GA4_MESACNE.filter((m) => m.chyba).map((m) => m.m),
        mesacne: GA4_MESACNE,
      },
      vyhladavanie: {
        poznamka: "Google Search Console. „prilezitosti“ = veľa zobrazení, takmer žiadne kliky — téma, na ktorú sa už zobrazujeme, ale nikto neklikne; tam je najlacnejší obsah.",
        mesacne: GSC_MESACNE,
        topDopyty: GSC_DOPYTY.slice(0, 20),
        prilezitosti: prilezitosti(GSC_DOPYTY),
        lokalne: soZamerom(GSC_DOPYTY, 8),
        // „vSitemape" hovorí, či web tú adresu ešte MÁ. Search Console
        // ukazuje aj stránky, ktoré dávno nežijú — 17. 8. 2026 dal Jarvis
        // odkaz na dva články s najhorším CTR a oba vracali 404, lebo adresu
        // vzal odtiaľto. Odkaz na neexistujúcu stránku je presne to, čo
        // odkazy majú prestať robiť.
        topStrany: GSC_STRANY.slice(0, 12).map((g) => ({ ...g, vSitemape: vSitemapeUrl(g.url) })),
        poznamkaKPlanu: "V Marketingu → Čo publikovať je karta „Čo publikovať ďalej“ — počítané návrhy z týchto istých čísel. Keď sa pýta, čo publikovať, odpovedaj z „prilezitosti“ (téma, kde sa web zobrazuje a nikto neklikne — najlacnejší obsah, pozícia je už zaplatená) a z „topStrany“ (text, ktorý ľudia čítajú sami a stačí naň odkázať). Nikdy netvrdi príčinu — súbežnosť nie je dôkaz.",
        // Bez tohto by Jarvis odporúčal veci, ktoré Jerry na obrazovke práve
        // odklepol ako hotové — a to je presne ten druh straty odpovede,
        // ktorý register rieši. Kľúč `plan|obsah|napis|<téma>` píše tlačidlo
        // „hotové" v karte Čo publikovať ďalej.
        uzHotove: Object.entries(data.anomalyAck || {})
          .filter(([k]) => k.startsWith("plan|obsah|"))
          .map(([k, v]) => ({ co: k.replace("plan|obsah|", ""), kedy: (v.ackedAt || "").slice(0, 10) })),
        poznamkaKHotovym: "„uzHotove“ sú návrhy, ktoré Jerry označil za vybavené — NEODPORÚČAJ ich znova ako novú prácu. Tvar je `druh|čoho`: napis = stránku napísal, prepis = titulok prepísal, pripomen = na Instagrame pripomenul, rozsir = článok rozšíril. Keď sa na takú tému spýta sám, povedz, kedy to označil za hotové, a hovor o výsledku, nie o zadaní.",
      },
      // Google Ads. Prázdno tu neznamená, že sa neinzerovalo — znamená, že sa
      // ešte nestiahlo. Rozdiel medzi tým dvojím je celý rozdiel medzi
      // odpoveďou a nezmyslom, preto to má vlastnú poznámku.
      googleAds: {
        poznamka: GADS_KAMPANE.length
          ? "Výkon vlastných kampaní na Googli. Náklad je už v mene účtu, nie v mikrách. „konverzie: 0“ pri stovkách klikov takmer isto znamená, že sa konverzie NEMERALI — nie že nikto nekonvertoval; nikdy z toho nerob záver, že Google nefunguje. Kľúč „hladaneVyrazy“ sú SKUTOČNÉ vety, ktoré ľudia napísali do Googlu predtým, než klikli — je to cennejší dôkaz o dopyte než akýkoľvek odhad objemu hľadania, lebo je zaplatený vlastnými peniazmi."
          : "Google Ads sa ešte nestiahli. NEODPOVEDAJ, že sa na Googli neinzerovalo — v Nastaveniach → Napojenia je karta „Google Ads“ a treba stlačiť Stiahnuť. Prázdna tabuľka nie je dôkaz.",
        mesacne: adsMesiace(GADS_KAMPANE),
        kampane: GADS_KAMPANE.slice(0, 30),
        hladaneVyrazy: GADS_DOPYTY.slice(0, 40),
        zhrnutie: zhrnutieAds(adsMesiace(GADS_KAMPANE), GADS_VALUTA),
        valuta: GADS_VALUTA || "neznáma — nestiahlo sa",
        poznamkaKMene: "Náklad je v mene ÚČTU INZERENTA, ktorá je EUR — nie v korunách. Keď to prepočítavaš na koruny alebo porovnávaš s Metou (31 452 Kč) či s P&L, VŽDY to najprv preveď kurzom a povedz, aký kurz si použil. Manažérsky účet je vedený v korunách a preto v Google Ads ukazuje pri tomto účte nulu — to nie je chyba dát.",
        konverziePozor: "Hlásené konverzie z Google Ads NIE SÚ klienti. Kampaň Search_UvodniTrenink_03_2025 hlásila 299 konverzií za 437 EUR (marec–júl 2025) a za to isté obdobie začalo trénovať 16 klientov zo VŠETKÝCH kanálov spolu, z toho z Googlu jeden. Konverzná akcia meria niečo iné než klienta. NIKDY neuvádzaj cenu za konverziu z Google Ads ako cenu za klienta a nikdy podľa nej neodporúčaj budget. Zároveň z toho NEVYVODZUJ, že reklama nefungovala — z pokazenej metriky sa nedá vyvodiť ani úspech, ani neúspech.",
        overitelnostPozor: "Dáta o klientoch začínajú v roku 2025 (do 30. 9. 2026 archív PTmindera, od 1. 10. Kokpit). Kampane z 2023–2024 sú 558 z 857 konverzií a nemajú s čím byť porovnané — nikdy mať nebudú. Keď sa o nich Jerry spýta, povedz, že sa overiť NEDAJÚ, nie že boli neúspešné.",
        coDopytyHovoria: "Hľadané výrazy sú takmer výhradne informačné („cviky na záda“ 3413 zobrazení, „zdravotni cviceni“ 1322, „joga na bolavá záda“ 1191) — ľudia hľadajúci cvik zadarmo, nie trenéra. Komerčné miestne dopyty sú za 2,5 roka platenej reklamy nepatrné („osobní trenér brno“ 141 zobrazení, „trener brno“ 164, „fitness brno“ 299), čo POTVRDZUJE to isté, čo hovorí Search Console organicky. Z toho vyplýva, že platené hľadanie na získavanie klientov pre PSB zmysel nemá; hodnota týchto 16 587 dopytov je v OBSAHU — sú to presné slová, ktorými ľudia opisujú svoj problém.",
        objemHladania: "NIE JE k dispozícii. Plánovač kľúčových slov blokuje token na úrovni „prieskumník“; žiadosť o Basic bola podaná 14. 8. 2026. Ak sa Jerry pýta na objem hľadania, povedz, že sa čaká na Google, a NEODHADUJ ho — Search Console meria len tam, kde sa web už zobrazil, takže z nej sa objem dopytu vyčítať nedá.",
      },
      // Text vlastného webu. Doteraz Jarvis vedel o webe len čísla — kto
      // prišel a na čo hľadal — nie čo na stránkach STOJÍ. Preto sa dalo
      // povedať „15 777 zobrazení, 97 klikov" a nedalo sa povedať, čo s tým.
      webObsah: {
        poznamka: WEB_STRANKY.length
          ? "Titulky a popisy stránok vlastného webu, spojené so Search Console. Kľúč „titulkyNaPrepis“ sú stránky, ktoré Google ukazuje a nikto na ne neklikne — ich CTR je výrazne pod mediánom webu a je pri nich SÚČASNÝ titulok, takže sa dá povedať, čo prepísať. NAVRHUJ ÚPRAVY SÁM, nečakaj na vyzvanie: keď je reč o webe, o SEO alebo o tom, čo skúsiť, vytiahni najhoršie stránky a dávaj HOTOVÝ text pre <title> a meta description — nie radu, čo by sa dalo. Jerry si web postavil sám a vetu si prepíše; keď mu dáš „skús prepracovať titulok“, nedal si mu nič. Formát: pôvodný titulok → nový, a jedna veta prečo (aký symptóm alebo slovo tam pribudlo). Stavaj na symptóme, nie na anatómii — čísla PSB to potvrdzujú. Text stránok tu nie je celý; keď treba obsah konkrétnej stránky, hľadaj v tabuľke web_stranky (WHERE text LIKE), a až keď tam text nie je, otvor ju nástrojom web_fetch. POZOR: „stextom“ hovorí, koľko stránok má stiahnutý text. Keď je to menej než „stranok“, sťahovanie NIE JE DOKONČENÉ — prázdny text konkrétnej stránky vtedy neznamená, že je krátka či prázdna, ale že na ňu ešte nedošlo. Povedz to tak a pošli ho na Údaje → Napojenia → Prečítať web."
          : "Text webu sa ešte nestiahol. NEODPOVEDAJ, že o obsahu webu nič nevieš — v Údaje → Napojenia je karta „Text webu“ a treba stlačiť Prečítať web. Prázdna tabuľka nie je dôkaz.",
        stranok: WEB_STRANKY.length,
        // Koľko stránok má naozaj stiahnutý TEXT, nie len titulok. 17. 8. 2026
        // ich malo text 38 zo 79 a Jarvis na otázku „čo píše stránka o Lateral
        // Line" odpovedal, že pole je prázdne a stránka je asi extrémne krátka.
        // Pravdivé, ale nepoužiteľné: skutočný dôvod je, že sťahovanie textu
        // beží po dávkach a nikto nedoklikal zvyšok.
        stextom: WEB_STRANKY.filter((s) => (s.znakov || 0) > 0).length,
        titulky: WEB_STRANKY.map((s) => ({ url: s.url, typ: s.typ, titulok: s.titulok, popis: s.metaPopis })).slice(0, 90),
        // Technická kontrola z tých istých dát: duplicitné titulky, chýbajúce
        // popisy, odseknuté vety. Presne to, čo platené SEO nástroje predávajú
        // ako „audit", spočítané bez ďalšej služby.
        chyby: chybyNaStrankach(WEB_STRANKY.map((s) => ({ ...s, text: "" }))),
        // Rýchlosť je jediná časť technického SEO, ktorá sa nedá spočítať
        // z textu — preto sa meria Googlom. Veta, nie skóre: „47/100" sa nedá
        // opraviť, „človek čaká 4,3 s" áno.
        rychlost: WEB_RYCHLOST.length
          ? WEB_RYCHLOST.filter((r) => !r.chyba).map((r) => ({
              url: r.url, zariadenie: r.strategia === "mobile" ? "mobil" : "počítač",
              vykon: r.vykon, seo: r.seo, lcpMs: r.lcpMs,
              co: hodnotenie(r).veta, stav: hodnotenie(r).stav,
              najvacsiZisk: r.prilezitosti.slice(0, 3),
            }))
          : "Rýchlosť sa ešte nemerala. NEHOVOR, že o rýchlosti webu nič nevieš — v Nastaveniach → Napojenia je karta „Rýchlosť stránok“ a treba stlačiť Zmerať. Meria sa 20 najviac zobrazovaných stránok, mobil aj počítač.",
        // Návrhy na prepis titulku sa rátajú LEN nad stránkami, ktoré web má —
        // radiť prepísať titulok zrušenej stránky je práca navyše pre nikoho.
        titulkyNaPrepis: prilezitostiTitulkov(
          WEB_STRANKY.map((s) => ({ ...s, text: "" })),
          GSC_STRANY.filter((g) => vSitemapeUrl(g.url)).map((g) => ({ url: g.url, zobrazenia: g.zobrazenia, kliky: g.kliky })),
        ),
      },
      // Adresa ku každému článku — bez nej Jarvis vymenuje tri najčítanejšie
      // a nedá na ne preklik (17. 8. 2026). Vymyslieť si ju nesmie, tak mu ju
      // treba dať; keď sa nedá spárovať, je null a on povie len názov.
      clanky: MKT_CLANKY.slice(0, 15).map((c) => ({
        ...c,
        url: najdiAdresuPodlaTitulku(WEB_STRANKY.map((w) => ({ url: w.url, titulok: w.titulok })), c.nazov),
      })),
      zdrojeKlientov: {
        poznamka: "Odkiaľ prišli KLIENTI za CELÚ históriu. Vyplnené ručne pri úvodnom tréningu. POZOR: toto číslo sa NESMIE deliť počtom dopytov — dopyty sa evidujú až od januára 2026, takže by z toho vyšla nezmyselná konverzia (napr. 23 instagramových klientov ÷ 12 instagramových dopytov = 190 %). Konverzia je spočítaná v kľúči „lievik“ nad rovnakým obdobím; ber ju odtiaľ.",
        klienti: zdroje,
        bezZdroja: clientList.filter((c) => !c.zdroj).length,
      },
      // Lievik — jediné miesto, kde sa smie čítať konverzia.
      //
      // Prvá verzia mala vedľa seba klientov za celú históriu a dopyty od
      // januára 2026. Dve rôzne okná vedľa seba sú pozvánka k nezmyslu: podiel
      // z nich vychádza cez sto percent a znie presvedčivo.
      //
      // Tu sa počíta OBOJE z dopytov, teda nad tým istým obdobím, a mená sa
      // párujú cez najdiKlienta — inak „Lukáš Hanus“ z dopytu a „Lukas Hanus“
      // z PTmindera prežijú ako dvaja ľudia a konverzia vyjde nižšia.
      lievik: (() => {
        const parDopytov = parovanieDopytov(data, clients);
        const vsetkyDopyty = data.leads || [];
        const menaKlientov = clientList.map((c) => c.name);
        const podla: Record<string, { dopytov: number; trenoval: number; klient: number; zostal: number }> = {};
        const videne = new Set<string>();
        let spolu = 0, trenovaloS = 0, zostaloS = 0;
        for (const l of data.leads || []) {
          const kluc = normName(l.name || "");
          if (!kluc || videne.has(kluc)) continue;
          videne.add(kluc);
          const meno = najdiKlienta(menaKlientov, l.name || "");
          const k = meno ? clients[meno] : null;
          const e = (podla[l.source || "ine"] ||= { dopytov: 0, trenoval: 0, klient: 0, zostal: 0 });
          e.dopytov++; spolu++;
          if (k && k.sessionCount > 0) { e.trenoval++; trenovaloS++; }
          // „klient" = JEDINÁ definícia z compute (prišiel znova alebo doplatil
          // nad úvodný) — to isté číslo, ktoré ukazuje karta Lievik. Jarvis
          // dovtedy poznal len „zostal (5+)" a na otázku „koľko dopytov sa
          // stalo klientom" odpovedal iným číslom než obrazovka (19. 8. 2026).
          if (parDopytov.klient(l)) e.klient++;
          if (k && k.sessionCount >= 5) { e.zostal++; zostaloS++; }
        }
        const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
        // Rýchlosť odpovede — meria sa až od 12. 8. 2026, staršie dopyty
        // odpoveď zaznamenanú nemajú a do priemeru nesmú.
        const casy = (data.leads || [])
          .filter((l) => l.date >= "2026-08-12" && l.odpovedaneAt)
          .map((l) => (Date.parse(l.odpovedaneAt) - Date.parse(`${l.date}T00:00:00Z`)) / 3600000)
          .filter((h) => Number.isFinite(h) && h >= 0)
          .sort((a, b) => a - b);
        return {
          poznamka: "Dopyt → trénoval aspoň raz → zostal (5+ sedení), nad ROVNAKÝM obdobím. Toto je jediné miesto, odkiaľ sa smie brať konverzia. „zostal“ je prísnejšia a pravdivejšia miera než „trénoval“: kto prišiel dvakrát a zmizol, nikdy neobsadil miesto. Dopyty sa evidujú od januára 2026; staršie neexistujú.",
          spolu, trenovalo: trenovaloS, zostalo: zostaloS,
          // Tie isté čísla ako karty Lievik, Dopyty a kohorty (`parovanieDopytov`);
          // „spolu" a podlaZdroja sú počty ľudí, tieto tri počty dopytov.
          dopytov: vsetkyDopyty.length,
          naUvodny: vsetkyDopyty.filter((l) => parDopytov.uvodny(l)).length,
          klientov: vsetkyDopyty.filter((l) => parDopytov.klient(l)).length,
          trenovaloPct: pct(trenovaloS, spolu),
          // „klientovPct" je TO ISTÉ číslo ako konverzia na karte Lievik —
          // na otázku „koľko dopytov sa stalo klientom" odpovedaj týmto.
          klientovPct: pct(vsetkyDopyty.filter((l) => parDopytov.klient(l)).length, vsetkyDopyty.length), zostaloPct: pct(zostaloS, spolu),
          podlaZdroja: Object.fromEntries(Object.entries(podla).map(([z, e]) => [z, { ...e, zostaloPct: pct(e.zostal, e.dopytov) }])),
          // Kto prišiel na úvodný a už nikdy — vrátane dôvodu, ak ho niekto
          // zapísal. Obrazovka to vie od 13. 8., Jarvis až od 14. 8.: na otázku
          // „prečo nám ľudia po úvodnom nezostávajú“ odpovedal, že nevie, hoci
          // odpovede boli v databáze.
          poUvodnomNikdy: (() => {
            // Balíček a kalendár rozhodujú spolu so sedeniami — samotný export
            // z PTmindera chodí neskoro a robí z pokračujúcich klientov
            // stratené prípady (Roman Pavlik, 17. 8. 2026).
            const von = poUvodnomNikdy(clients, [...(data.packages || []), ...(data.balickyKokpit || [])], kalendar?.udalosti || []);
            return {
              poznamka: "Prišli na úvodný tréning, zaplatili zaň (1 100 Kč) a nikdy sa nevrátili. Kto si po úvodnom kúpil balíček alebo má v kalendári ďalší tréning, v zozname NIE JE — aj keď to v exporte z PTmindera ešte nevidno. `preco` je zapisané ručne v Marketing → Odkiaľ prišli klienti; `null` znamená, že to nikto nezapísal — nie že dôvod neexistuje. Keď sa dôvody opakujú, je to jediná vec z celého lievika, s ktorou sa dá niečo urobiť.",
              spolu: von.length,
              bezDovodu: von.filter((x) => !x.preco).length,
              ludia: von.slice(0, 20),
            };
          })(),
          rychlostOdpovede: {
            poznamka: "Medián hodín od dopytu po našu prvú odpoveď. Meria sa až od 12. 8. 2026 — staršie dopyty odpoveď zaznamenanú nemajú a nedá sa doplniť. V službách je to najsilnejšia páka na konverziu, silnejšia než cena aj než text reklamy.",
            medianHodin: casy.length ? Math.round(casy[Math.floor(casy.length / 2)]) : null,
            zmeranych: casy.length,
            cakaBezOdpovede: (data.leads || []).filter((l) => l.date >= "2026-08-12" && !l.odpovedaneAt && l.status === "novy" && !nechceHovor(l)).length,
            // Test postury so začiarknutým „Hovor: Ne" — analýzu posiela web, neozývať sa (30. 10. 2026).
            testPosturyBezHovoru: (data.leads || []).filter((l) => l.date >= "2026-08-12" && l.status === "novy" && nechceHovor(l)).map((l) => ({ meno: l.name, den: l.date })),
          },
        };
      })(),
      // Nápady sa do kontextu nelejú celé — je ich potenciálne stovky a Jarvis
      // si ich vytiahne dopytom, keď ich treba. Tu je len to, či vôbec sú, aby
      // vedel, že sa má pozrieť.
      napady: {
        poznamka: "Surové nápady na obsah z + Zápis sú v tabuľke mkt_napady — vytiahni si ich dopytom (stav = 'novy'), keď sa rieši, čo publikovať. Otázky klientov (zdroj = 'otazka_klienta') sú najcennejšie: je to jazyk, ktorým ľudia o svojom probléme naozaj hovoria. Použitý nápad má v stĺpci odkaz adresu hotového príspevku a v pouzite_at deň, keď vyšiel — z toho sa dá porovnať, ako fungujú témy z tréningu oproti témam z hlavy.",
      },
      // Mapa nákupného cyklu (23. 8. 2026). Rozloženie sa nedáva hotové —
      // je to obyčajné GROUP BY, ktoré si Jarvis spraví presnejšie sám. Čo mu
      // chýba, je VÝZNAM stĺpca `faza`; bez neho by čísla čítal ako kategórie.
      // Titulka a rozpis záberov sú od 3. 11. 2026 len v Strižni — inak bude Jerrymu radiť Canvu.
      titulka: {
        poznamka: "Titulku príspevku aj rozpis záberov robí STRIŽŇA, na karte príspevku → Titulka. Kokpit ich už nevyrába. Keď sa rieši, ako má príspevok vyzerať, pošli Jerryho tam, nie do Canvy ani do Kokpitu.",
      },
      mapaCyklu: {
        poznamka: "Stĺpec faza v ig_prispevky a mkt_napady je fáza nákupného cyklu podľa piatich stavov uvedomenia (Eugene Schwartz): 1 = nevie o probléme, 2 = tuší problém, 3 = hľadá riešenie, 4 = vyberá dodávateľa, 5 = rozhodnutý, 0 = nezaradené. NIE JE to to isté ako kategoria (tá hovorí, AKO je príspevok urobený — Edukácia, Klientsky príbeh; fáza hovorí, KOMU je určený). Keď sa rieši, čo publikovať, plánuje sa podľa fázy, nie podľa kategórie. Obrazovka je Marketing → Návrhy → Mapa nákupného cyklu.",
        zaradenieJeOdhad: "Fázy 116 príspevkov z 03/2025–08/2026 priradil model z textu háku 23. 8. 2026; starších 149 kusov má fazu 0 zámerne. Keď o rozložení hovoríš, povedz, že je to odhad — nie ručne overené zaradenie.",
        coUzVieme: "Rozloženie zverejnených bolo pri vzniku mapy 22/18/17/22/19 % — takmer rovnomerné. Nehovor Jerrymu, že mu 'chýba fáza X', kým si to neoveril dopytom; pri vzniku mapy to neplatilo a je to najlákavejší falošný nález.",
        uvodneVety: "Stĺpec uvodne_vety v mkt_napady sú ALTERNATÍVNE PRVÉ VETY scenára, jedna na riadok — to, čo Jerry skúsi, keď prvá veta pred kamerou nesadne. Nie sú to parafrázy tej istej vety: každá má chytiť iným koncom (otázka, tvrdenie, číslo). Navrhuje ich Claude Project spolu so scenárom a captionom; Jerry ich číta na natáčacom liste hneď pod scenárom.",
        kdePlanovat: "Tému, fázu a mesiac karty, mapu nápadov aj zadanie pre Project robí od 3. 11. 2026 STRIŽŇA, pre každý profil zvlášť. V Kokpite je Marketing → Čo publikovať len na čítanie, ostáva tam marketingový plán ProSapiens a návrhy z dát s tlačidlom Poslať do Strižne. Keď sa Jerry pýta, kde to spraví, pošli ho do Strižne.",
        planovanie: "Nápad s vyplneným planovane_na (RRRR-MM) a fazou > 0 je SLOT V PLÁNE na ten mesiac; nápad bez mesiaca je zásobník. Pole koncept je návrh captionu alebo popis, o čom to bude, kto je meno človeka, ktorý v tom vystupuje. Keď Jerry žiada návrhy na mesiac, pozri sa najprv dopytom, čo už na ten mesiac a fázu naplánované je, a nenavrhuj to isté.",
        plany: "Marketingové plány sú v tabuľke mkt_plany — vytiahni si ich dopytom, keď sa rieši smer, cieľ, rozpočet alebo „ako nám to ide“. Plán je OBAL, nie ďalší zoznam cieľov: viaže na obdobie cieľ, metriky, prístup a rozpočet. Keď Jerry navrhuje cieľ, over ho proti tomu, čo sa dialo v rovnako dlhom období predtým, a keď je nereálny, povedz to a navrhni číslo, ktoré reálne je. Obrazovka: Marketing → Čo publikovať → Marketingový plán. Plán bez metriky alebo bez obdobia sa nedá vyhodnotiť — to je jediná vec, ktorú appka odmietne uložiť.",
        dlzkaObsahu: "PREČÍTAJ, NEPOČÍTAJ. Medián času sledovania na jedno pozretie je 12,7 s (79 príspevkov s meraním z Metricoolu, stav 23. 8. 2026), 75 % pod 16,1 s, 90 % pod 19,9 s. Toto je najtvrdší podklad pre odporúčanie dĺžky — cudzie benchmarky sú až druhé. Dôležitá výhrada: dlhšie sledované príspevky NEMAJÚ viac uložení (1,77 vs 1,99), a najkratšie sledované majú naopak najvyšší dosah. Čas sledovania a zámer nie sú to isté; neodporúčaj naháňať čas sledovania ako cieľ. Obrazovka: Marketing → Čo publikovať → Mapa nákupného cyklu.",
        hotoveTexty: "Stĺpec hotovy_text nesie NAPÍSANÝ príspevok z Claude Projectu. Reťaz je: Kokpit drží zámer → Project napíše vety → vety sa vložia do karty v Strižni a odtiaľ do hotovy_text → Strižňa naplánuje a zverejní. V Kokpite sa tieto texty už nepíšu, len čítajú. Slot s vyplneným hotovy_text čaká len na zverejnenie; slot v blížiacom sa mesiaci s prázdnym hotovy_text znamená, že text ešte nikto nenapísal, a to je vec, na ktorú sa oplatí upozorniť. Keď Jerry rieši, čo má rozpracované, rozlišuj tieto tri stavy: naplánované (len mesiac a fáza), premyslené (koncept) a napísané (hotovy_text).",
      },
      naklady: { poznamka: "Marketingové položky z P&L (Facebook, Google, MultiBox, Offline).", poMesiacoch: naklady },
    };
  })();

  const klientiDetail = clientList
    .slice()
    .sort((a, b) => (b.lastSession || "").localeCompare(a.lastSession || ""))
    .map((c) => ({
      meno: c.name,
      segment: c.segment,
      status: c.status,
      /**
       * Človek pred prvým tréningom. Status má „Neaktívny", lebo nemá ani
       * jedno sedenie — ale neprestal chodiť, ešte nezačal. Bez tohto poľa
       * by Jarvis na otázku „kto príde na úvodný" odpovedal „neviem",
       * hoci to appka vie z kalendára (Jerry, 1. 10. 2026).
       */
      objednanyUvodny: c.objednanyUvodny || undefined,
      // Skončil s vrátením peňazí — balíček sa mu nepredáva, nula hodín nie je úloha.
      ukonceny: c.ukonceny || undefined,
      esteNetrenoval: c.objednanyUvodny && !c.sessionCount ? true : undefined,
      statusAuto: c.statusAuto,
      statusManual: c.statusOverride,
      pauzaDo: c.pauseUntil || null,
      trener: c.primaryTrainer,
      trenerManual: c.primaryTrainerOverride,
      balicek: c.membership || "Bez balíčka",
      zostatokSedeni: c.packageTotal ? textZostatku({ zostava: c.packageRemaining, spolu: c.packageTotal, odvodene: c.packageOdvodeny }) : null,
      // Záporný zostatok = tréningy nad rámec ZAPLATENÝCH hodín (Jerry, 3. 10.
      // 2026: „nezaplatený balík je 0"). Balíček s otvoreným poplatkom hodiny
      // nedáva, kým sa nezaplatí; mínus nie je dlh v korunách, dlh je v `dlh`.
      zostatokNadRamec: c.packageTotal && c.packageRemaining < 0 ? -c.packageRemaining : undefined,
      // „≈" znamená, že export zostatok nedal a appka ho dopočítala z odtrénovaných
      // hodín. Povedz to, keď sa na zostatok niekto pýta — nie je to presný zápis.
      zostatokDopocitany: c.packageOdvodeny || undefined,
      zostatokOdkial: c.packageOdkial || undefined,
      stavBalicka: c.packageStatus || null,
      typ: c.clientType,
      is6m: c.is6m,
      modalita: c.modality,
      zmluvaPodpisana: c.contractSigned,
      platiBitcoin: c.bitcoin,
      specialnaSadzba: c.specialRate,
      pozn_specialnaSadzba: c.specialRateNote || null,
      poznamkaTrenera: c.trainerNote || null,
      // Prečo po úvodnom tréningu už neprišiel. Jarvis bez toho odpovedal na
      // „prečo nám ľudia po úvodnom nezostávajú“ tak, že nevie — hoci odpovede
      // sú zapísané. Pole vzniklo 13. 8. a do kontextu sa dostalo až 14. 8.,
      // keď Jerry povedal, že staviam veci izolovane.
      precoNeprisiel: c.precoNeprisiel || null,
      pocetSedeni: c.sessionCount,
      hodinySpolu: r1(c.totalHours),
      // Jedna definícia pre celú appku (11. 8.). Predtým tu bol `c.paidAvg` —
      // priemer z ceny ZAPÍSANEJ pri sedení, kým Klienti, Tréningy aj graf na
      // Kokpite už dávno počítajú prijaté peniaze ÷ odtrénované sedenia. Pri
      // 19 % sedení je zapísaná cena nulová (platba visí na balíčku), takže
      // Jarvis hovoril o dvesto korún nižšie číslo než obrazovka vedľa neho.
      priemCenaSedenia: (() => { const b = cenaPoKlientovi[normName(c.name)]; return b && b.sedeni ? r0(b.cash / b.sedeni) : 0; })(),
      dochadzkaPct: r0(c.attendance * 100),
      prveSedenie: c.firstSession || null,
      posledneSedenie: c.lastSession || null,
      // Odkedy je klientom — aj spred 2025, z Client Listu PTmindera
      // (spolupraca.ts). prveSedenie je len prvé sedenie v DÁTACH (od 2025).
      ...(() => {
        const pt = (data.ptminderKlienti || {})[c.name];
        const z = zaciatokSpoluprace({ prvyTrening: c.firstSession, prvyTreningArchiv: pt?.prvyTrening, registracia: pt?.registracia, vytvoreny: pt?.vytvoreny }, dnesPraha());
        const lekcieSpolu = c.sessionCount + (pt?.lekciePred || 0);
        if (!z) return { lekcieSpolu };
        const koniec = c.status === "Neaktívny" ? ((c.lastSession || "").slice(0, 10) || pt?.neaktivnyOd || dnesPraha()) : dnesPraha();
        return { klientOd: z.den, spolupraca: trvanieText(z.den, koniec), lekcieSpolu };
      })(),
    }));

  return {
    // Register je PRVÝ zámerne. Kontext sa na serveri reže na pevnú dĺžku a
    // rez ide odzadu — kým bol register posledný, pri 60+ klientoch z neho
    // nezostalo nič a Jarvis na „zruš to upozornenie o nájme“ odpovedal, že
    // ho nenašiel. Malé a dôležité veci patria dopredu, dlhé zoznamy dozadu.
    naCoSaPozriet: register.map((r) => ({
      key: r.key,
      kategoria: r.category,
      zavaznost: r.tone === "red" ? "vysoká" : r.tone === "orange" ? "stredná" : "nízka",
      nadpis: r.title,
      detail: r.detail,
      akceptovane: r.acked,
      poznamka: r.note || null,
    })),
    /**
     * Dozor reklám (10. 10. 2026) — bežiace kampane od posledného rozhodnutia.
     * Tie isté čísla ako notifikácia a karta Marketing → Dozor reklám.
     */
    reklamaDozor: data.reklamaDozor ? {
      poznamka: "PREČÍTAJ, NEPOČÍTAJ. Hotové čísla dozoru reklám (lib/psb/reklamaDozor.ts), tie isté ako v notifikácii a v karte Marketing → Dozor reklám. Obdobie je od spustenia alebo od posledného rozhodnutia (nechať/vypnúť/rozpočet). Dopyty s odkazom = utm_term z reklamy patrí sade tejto kampane; dopyty z reklamy bez odkazu sa nedajú pripísať žiadnej kampani — netvrď, že sú z konkrétnej. Pri interakčných kampaniach Meta dopyty nemeria, počet DM povie len Jerry. Zmeniť rozpočet alebo vypnúť sa dá tlačidlami priamo v notifikácii.",
      nastavenie: data.reklamaDozor.nastavenie,
      kampane: suhrnDozoru(data.reklamaDozor, data.leads || [], data.anomalyAck || {}, dnesPraha()),
      // Pravý stĺpec Dozoru reklám — 30 dní peniaze a dopyty, 7 dní „dorazilo". dniPo je denný výdavok a počet dopytov z reklamy.
      metriky: metrikyDozoru(data.reklamaDozor, data.leads || [], dnesPraha()),
    } : null,
    /**
     * Čo Jarvis vie zvonku — rešerše a príručky uložené natrvalo.
     *
     * Posiela sa PREHĽAD, nie text: rešerš má 8 000 znakov a v kontexte každej
     * správy by vytláčala čísla. Jarvis vidí, že vedomosť existuje a o čom je;
     * keď ju potrebuje, vytiahne si text SQL dopytom (schéma to hovorí).
     *
     * `stare` je tam preto, aby o zastaranej rešerši hovoril s odstupom —
     * benchmarky zastarajú a Meta premenúva úrovne prístupu.
     */
    coVieZvonku: {
      poznamka:
        "Overené rešerše a rozhodnutia zvonku. Keď sa otázka dotýka témy niektorej položky (pozri oCom), NAJPRV si SQL dopytom vytiahni jej text a odpoveď oprí oň. NIKDY sa neodvolávaj na dokument, ktorý si v tomto rozhovore nečítal — vety typu „podľa onboardingu“ bez vytiahnutého textu sú vymyslený zdroj a Jerry na ne už doplatil.",
      polozky: (data.vedomosti || []).map((v) => {
      const dni = Math.floor((Date.now() - Date.parse(v.overeneAt || "")) / 86400000);
      const stare = !!v.obnovovatPoDnoch && Number.isFinite(dni) && dni > v.obnovovatPoDnoch;
      return {
        id: v.id,
        nazov: v.nazov,
        oCom: v.oCom,
        zdroj: v.zdroj,
        overeneAt: (v.overeneAt || "").slice(0, 10),
        stareDni: Number.isFinite(dni) ? dni : null,
        stare,
        poznamka: stare
          ? "Táto rešerš je staršia, než mala byť — čísla v nej ber s odstupom a povedz, že by sa mala obnoviť."
          : "POVINNÉ: keď sa otázka dotýka témy z oCom, NAJPRV si vytiahni celý text (SELECT text FROM jarvis_vedomosti WHERE id = ...) a až potom odpovedaj. Bez neho poznáš ČO, ale nie PREČO — a PREČO býva v otázke.",
      };
   }),
    },
    /**
     * Čo Jerry na upozornenia odpovedal — aj na tie, ktoré už zmizli.
     *
     * Register hovorí, čo je otvorené TERAZ. Toto je pamäť: vety, ktoré niekto
     * napísal do okienka „Odpovedať" alebo pri vybavení položky. Dovtedy sa
     * strácali spolu s položkou (SMS má okno 21 dní, dôvod odchodu 90) a
     * Jarvis o nich po mesiaci nevedel — hoci sedeli v databáze.
     */
    pamatOdpovedi: odpovedeZRegistra(data.anomalyAck || {}, 80, dnesPraha()),
    // ── Čím klienti platia ────────────────────────────────────────────────
    // Tri cesty s rôznou réžiou: účet, hotovosť, bitcoin. Bitcoin je pätina
    // tržieb a bez tohto rozdelenia by Jarvis na otázku „koľko chodí v BTC“
    // odpovedal, že nevie — hoci to appka počíta.
    platobneKanaly: (() => {
      // Z PTmindera (payment_method), nie z bankových pohybov. Revízia našla,
      // že banková verzia miešala okná: výpisy siahajú len po január 2026,
      // BTC kniha po júl 2025 — percentá z nezlučiteľných období. PTminder
      // pokrýva celú históriu a nesie presné meno pri každej platbe.
      const podla: Record<string, { czk: number; mena: Set<string>; poMes: Record<string, number> }> = {};
      for (const pl of data.payments) {
        if (!pl.client) continue;
        const m = pl.method || "bank";
        const e = (podla[m] ||= { czk: 0, mena: new Set(), poMes: {} });
        e.czk += pl.amount;
        e.mena.add(pl.client);
        const mk = pl.date.slice(0, 7);
        e.poMes[mk] = (e.poMes[mk] || 0) + pl.amount;
      }
      const spolu = Object.values(podla).reduce((a, e) => a + e.czk, 0);
      const pct = (x: number) => (spolu > 0 ? Math.round((x / spolu) * 1000) / 10 : 0);
      const rad = (m: string) => {
        const e = podla[m];
        return e ? { czk: Math.round(e.czk), pct: pct(e.czk), klientov: e.mena.size } : { czk: 0, pct: 0, klientov: 0 };
      };
      return {
        poznamka: "Zdroj: kniha platieb — do 9/2026 archív PTmindera (payment_method), od 10/2026 vlastná kniha Kokpitu. Kanál „Bitcoin“ = metóda other — v roku 2026 sedí s BTC appkou na percentá; rok 2025 v BTC appke chýba (kniha platí až od 31.7.2025). Percentá sú z PEŇAZÍ; klient platiaci dvoma cestami je v počtoch oboch kanálov. Graf: Peniaze → Po mesiacoch, karta „Čím klienti platia“.",
        ucet: rad("bank"),
        hotovost: rad("cash"),
        bitcoin: rad("other"),
        spoluCzk: Math.round(spolu),
        poslednych12: [...new Set(data.payments.filter((x) => x.client).map((x) => x.date.slice(0, 7)))]
          .sort().slice(-12)
          .map((m) => ({ m, ucet: Math.round(podla.bank?.poMes[m] || 0), hotovost: Math.round(podla.cash?.poMes[m] || 0), btc: Math.round(podla.other?.poMes[m] || 0) })),
      };
    })(),
    meta: {
      generatedAt: dnesPraha(),
      note: "Súhrnné čísla sú za OBOCH trénerov spolu (Jerry + Terezka), ak nie je uvedené inak. Rozpisy po trénerovi máš v zarobky.mesacne (jerry/terezka), tyzdennePodlaTrenera a kapacita.podlaTrenera. Detail každého klienta (aj editovateľné polia) je v klientiDetail.",
      totalClients: clientList.length,
      kotvaDat: {
        poslednyDenSDatami: kotva.den,
        poslednyPlnyMesiac: kotva.plny,
        beziaciMesiac: kotva.ciastocny ? kotva.mesiac : null,
        poznamka: "Dáta (tréningy od 1. 10. 2026 z kalendára, staršie z archívu PTmindera) končia dňom poslednyDenSDatami — nie dneškom. Mesiac označený príznakom rozrobeny je napočítaný len po tento deň; NIKDY ho neporovnávaj s plnými mesiacmi, nedávaj ho do priemerov a nenazývaj ho „minulý mesiac“. Otázky typu „koľko sme zarobili minulý mesiac“ sa týkajú poslednyPlnyMesiac.",
      },
    },
    beziaciMesiac: beziaci
      ? { mesiac: monthLabel(beziaci.month), doDna: kotva.den, vyfakturovane: r0(beziaci.revenue), prijateTrzby: r0(beziaci.cash), sedeni: beziaci.sessions, poznamka: "Rozrobený mesiac — čiastkový súčet, nie výsledok." }
      : null,
    kpi,
    /**
     * NEZAPLATENÉ — jedno pravidlo „zaplatený" (`data.dlhy`, 5. 10. 2026).
     * Tie isté položky ako karta Nezaplatené na Dnes, karta dlžníkov,
     * profil aj Prehľad peňazí. Dovtedy tu boli len poplatky z PTmindera.
     */
    nezaplatene: {
      pocet: (data.dlhy || []).length,
      spoluCzk: r0((data.dlhy || []).reduce((a, d) => a + d.doplatit, 0)),
      // Rozpad podľa trénera je tu preto, že karta v Kokpite sa filtruje
      // prepínačom trénera. Bez neho by Jerry videl na obrazovke „3 · 22 181"
      // a Jarvis mu na tú istú otázku odpovedal „10 · 76 331" — dve čísla pre
      // tú istú vec, a to je presne ten druh rozporu, ktorý appku zdiskredituje.
      podlaTrenera: (data.dlhy || []).reduce((m: Record<string, { pocet: number; spoluCzk: number }>, d) => {
        const t = clients[d.klient]?.primaryTrainer || "neznámy";
        const z = m[t] || (m[t] = { pocet: 0, spoluCzk: 0 });
        z.pocet++; z.spoluCzk = r0(z.spoluCzk + d.doplatit);
        return m;
      }, {}),
      polozky: (data.dlhy || []).map((d) => ({
        klient: d.klient, sumaCzk: r0(d.doplatit), cenaCzk: r0(d.cena), datum: d.den, zaCo: d.nazov,
        zdroj: d.zdroj === "kokpit" ? "balíček z Kokpitu" : "starý poplatok z archívu PTmindera",
        trener: clients[d.klient]?.primaryTrainer || "neznámy",
        cakanie: vetaCakania(data.uhradyBalickov, d.klient, d.den, dnesPraha()).text,
      })),
      akoDlhoPlatia: ((s) => (s ? { ...s, veta: vetaSuhrnu(s) } : null))(suhrnUhrad(data.uhradyBalickov)),
      poznamka: "PREČÍTAJ, NEPOČÍTAJ. Jedno pravidlo „zaplatený“ pre celý Kokpit: staré otvorené poplatky z archívu PTmindera mínus platby zapísané v Kokpite, balíčky nahodené v Kokpite, na ktoré platby nestačili (sumaCzk = koľko ešte chýba, cenaCzk = celá cena), a ten istý predaj zapísaný v oboch systémoch len raz. Kto má nezaplatený balíček, nemá z neho hodiny. Je to stav k poslednému importu a stiahnutiu banky — nehovor „dlhuje dnes“, ale „podľa Kokpitu je otvorené“. Karta v Kokpite sa filtruje trénerom, preto pri otázke jedného trénera použi podlaTrenera. Surový dopyt do tabuľky poplatky alebo balicky dá iné čísla — odpovedaj odtiaľto.",
    },
    /**
     * KTO CHODÍ BEZ BALÍČKA a KTO DLŽÍ — to isté, čo ukazujú dve karty vo
     * Workspace. Prišlo sem hotové, lebo appka to už spočítala z oboch
     * zdrojov naraz (export aj vlastná evidencia) a Jarvis by si to zo
     * `klientiDetail` poskladal inak.
     */
    bezBalicka: {
      pocet: (fronty?.bezBalicka || []).length,
      klienti: (fronty?.bezBalicka || []).map((x) => ({
        klient: x.meno, trener: x.trener, dovod: x.dovod, clenstvo: x.membership,
        vMinuseHodin: x.vMinuse, objednanychTerminov: x.objednanych, dniOdTreningu: x.dni,
      })),
      poznamka: "Klienti, ktorým nezostala ani hodina — aktívni, sporadickí do mesiaca po tréningu, každý s termínom v kalendári a ukončený, ktorý po ukončení trénoval — vo Workspace stoja v kroku 2 · SMS (vlastná karta „Bez balíčka“ neexistuje). vMinuseHodin = koľko tréningov už odtrénoval bez krytia, to isté číslo, aké v profile stojí ako −1, −2, −3; nula znamená „je presne na nule“, nie „nič nedlží“. Zoznam je zoradený od najväčšieho mínusu. Počíta sa z balíčkov v Kokpite, takže kto má platný balíček s hodinami, v zozname NIE JE. Paušály (GOLD, ONE YEAR) tu nie sú: nemíňajú sa po hodinách. PREČÍTAJ odtiaľto a nepočítaj si to z klientiDetail.",
    },
    // Predaje z PTmindera od 1. 10., ktoré Kokpit nemá v rovnakej podobe
    // (notifikácia „PTminder a Kokpit: iný balíček", 21. 10. 2026).
    rozporyPtminder: {
      poznamka: "Od 1. 10. 2026 je pravda Kokpit: dlh a hodiny sa počítajú z jeho balíčkov, tieto predaje z PTmindera dlh NEROBIA. Jerry 23. 10. 2026 rozhodol, že platí Kokpit — riadky sú len stopa po poslednom exporte, nehlásia sa a NIKDY netvrď, že klient dlží sumu z PTmindera.",
      polozky: (data.rozporyPtminder || []).map((r) => ({ klient: r.klient, od: r.den, ptminder: r.popis, sumaCzk: r.suma, kokpit: r.kokpit })),
    },
    dlznici: {
      pocet: (fronty?.dlznici || []).length,
      spoluCzk: r0((fronty?.dlznici || []).reduce((a, d) => a + d.spolu, 0)),
      klienti: (fronty?.dlznici || []).map((d) => {
        // Bitcoinový klient neplatí na účet — jeho platby sú v BTC knihe
        // (Jerry, 20. 10. 2026: „Jarvis má tiež ukazovať BTC platby pri dlžníkoch").
        const bitcoin = !!data.clientOverrides?.[d.meno]?.bitcoin;
        const k = normName(d.meno);
        const btcPlatby = bitcoin
          ? (btc?.platby || []).filter((p) => normName(p.klient) === k)
            .sort((a, b) => b.datum.localeCompare(a.datum)).slice(0, 3)
            .map((p) => ({ datum: p.datum.slice(0, 10), sats: p.sats, czkVtedy: p.czkVtedy }))
          : undefined;
        return {
          klient: d.meno, trener: d.trener, spoluCzk: d.spolu,
          zPoplatkovCzk: d.zPoplatkov, zBalickovCzk: d.zBalickov, najstarsiDen: d.najstarsi, dni: d.dni,
          // Za koho platí niekto iný, toho appka nemá zháňať — QR mu chodí
          // v odkaze platiteľa (Jerry, 21. 10. 2026).
          ...(d.platiZaNeho ? { zaNehoPlati: d.platiZaNeho } : {}),
          ...(bitcoin ? { platiBitcoinom: true, btcZlavaPct: Number(data.clientOverrides?.[d.meno]?.btcZlava) || 0, poslednePlatbyZBtcKnihy: btcPlatby } : {}),
        };
      }),
      poznamka: "Kto dlží peniaze — karta „Dlhujú peniaze“ vo Workspace. Sú to položky z „nezaplatene“ zoskupené po klientoch (jedno pravidlo „zaplatený“): zPoplatkovCzk zo starých poplatkov (archív PTmindera), zBalickovCzk za balíčky z Kokpitu. Na otázku „kto dlží“ odpovedaj odtiaľto. Pri klientovi s platiBitcoinom NEHĽADAJ platbu vo Fio: platí cez Lightning, jeho platby sú v BTC knihe (Bitcoin appka) — poslednePlatbyZBtcKnihy sú tri najnovšie odtiaľ (czkVtedy = koruny podľa kurzu v deň platby). Platba z BTC knihy sa do Kokpitu prevezme sama a ak je do 10 % od ceny balíčka, dlh zmaže; keď v knihe platba je, ale dlh ostal, povedz to nahlas (napr. iný deň alebo meno sa nespárovalo). Keď má dlžník `zaNehoPlati`, platí zaňho ten druhý (client_overrides.plati_za) — výzvu posielaj platiteľovi, nie jemu; v jeho odkaze /v/ je QR na súčet oboch dlhov a prijatá platba sa rozdelí späť na dve.",
    },
    platnostAHodiny: {
      pocet: (fronty?.platnost || []).length,
      klienti: (fronty?.platnost || []).map((x) => ({
        klient: x.meno, trener: x.trener, hodin: x.hodin, platnostDo: x.platnostDo,
        dniPoPlatnosti: x.dni, predplatne: x.predplatne, prenositelnychHodin: x.presunHodin,
      })),
      poznamka: "Komu končí (alebo do troch dní skončí) platnosť členstva a ešte mu zostávajú hodiny — karta „Platnosť končí, hodiny zostávajú“ vo Workspace a rovnaká notifikácia pod kľúčom platnost|. Sú z toho tri východiská a appka ani jedno nevyberá sama: hodiny prepadnú, dopíšu sa ako doplnenie (klient ich odtrénuje nad rámec platnosti), alebo sa pri PREDPLATNOM prenesú do ďalšieho balíčka — najviac dve hodiny, zvyšok prepadá aj tam. Od 22. 10. 2026 předplatné pokračuje SAMO: ďalší mesiac vznikne v deň po konci predošlého (kým předplatné ide v rade, aj ďalší polrok po prvých 6 mesiacoch) a nevyčerpané hodiny do 2 sa prenesú automaticky; pri předplatnom sa preto pýta len o hodinách nad 2. Keď sa Jerry rozhodne, odpoveď sa zapíše do anomaly_ack pod tým istým kľúčom.",
    },
    tyzdenneHodiny,
    tyzdennePodlaTrenera,
    zdravaZona,
    kapacita: { spolu: capSpolu, podlaTrenera: capPerTrainer },
    zarobky: {
      poslednyPlnyMesiac: lastMonth ? { mesiac: monthLabel(lastMonth.month), revenue: r0(lastMonth.revenue), sedeni: lastMonth.sessions } : null,
      mesacne: finActual,
      priemerMesacne: earnAvg,
      maxMesacne: earnMax,
      minMesacne: earnMin,
      poznamka: "Vyfakturované zárobky = hodnota odtrénovaných sedení (Payroll by Session). Ø/max/min LEN z plných mesiacov — rozrobený mesiac (mesacne[].rozrobeny) je z nich vynechaný, inak by sa z jedenástich dní stal „najhorší mesiac“.",
      odhadBuduciMesiac: cashPred3.months[0] ? { mesiac: monthLabel(cashPred3.months[0].month), realisticky: r0(cashPred3.months[0].expected), negativny: r0(cashPred3.months[0].lo), optimisticky: r0(cashPred3.months[0].hi) } : null,
      odhad3mes: { optimisticky: r0(cashSum("hi")), realisticky: r0(cashSum("expected")), negativny: r0(cashSum("lo")), mesacnyRunRate: r0(pred.monthlyRunRate) },
    },
    sedeniaTrend: { mesacne: trend, priemerMesacne: trendAvg, poznamka: "Ø len z plných mesiacov (rozrobený vynechaný)." },
    uvodneKtoVedie: {
      spolu: uvodne.celkom,
      treneri: uvodne.treneri.map((t) => ({ trener: t.trener, pocet: t.pocet, podielPct: r0(t.podiel) })),
      mesacne: uvodne.mesiace.map((m) => ({ mesiac: monthLabel(m.mesiac), podla: m.podla, celkom: m.celkom })),
      poznamka: "Kto viedol úvodné tréningy za celú históriu — to isté číslo, aké ukazuje karta „Kto vedie úvodné tréningy“ vo Firme → Tréningy → Analýza sedení. Na otázku „koľko % úvodných robí Jerry / Terezka“ prečítaj podielPct ODTIAĽTO a nepočítaj si to zo sessions. Úvodných je okolo troch za mesiac, takže mesačný podiel nič neznamená — obrazovka ho preto kreslí z kĺzavého okna šiestich mesiacov a ty rovnako nerob závery z jedného mesiaca.",
    },
    tempo: { priemerSedeniMes: tempoAvg, poznamka: "Priemerný počet sedení klienta za mesiac (z histórie)." },
    doveraObnovy: { priemerPct: confAvg, poznamka: "Priemerná pravdepodobnosť obnovy naprieč klientmi, vážená segmentom." },
    klienti: {
      spolu: clientList.length,
      podlaSegmentu: dist((c) => c.segment),
      podlaBalicka: dist((c) => c.membership || "Bez balíčka"),
      podlaModality: dist((c) => c.modality),
    },
    sixM: { spolu: sixM.length, podlaFazy: sixMPhases, poznamka: "6M proces: Obnova 1.–6. mesiac, Integrácia 7.–18., Udržateľnosť 19.+" },
    kalendar: kalendarBlok,
    subeznyChod: subeznyChodBlok,
    // Odkiaľ sú tržby (`spojPlatby`): bez toho by Jarvis rozdiel medzi
    // mesiacmi vysvetľoval biznisom, hoci sa zmenil zdroj.
    zdrojPenazi: {
      poznamka: "PREČÍTAJ, NEPOČÍTAJ. Tržby, grafy aj príjem v P&L berú platby pred mesiacom „od“ z archívu PTmindera, od neho z vlastnej evidencie Kokpitu (banka z Fio, hotovosť zo zošita, bitcoin z BTC knihy). „od“ je 2026-10 natrvalo — prepínač späť na PTminder bol 28. 10. 2026 zrušený, PTminder sa ruší. Rozdiel medzi mesiacmi na hranici môže byť zdrojom, nie biznisom.",
      od: data.peniazeOd || null,
    },
    uzavierka: uzavierka
      ? {
          poznamka: "Kroky mesačnej uzávierky pre posledný plný mesiac — to, čo appka od Jerryho ešte chce, aby sa mesiac dal ZAMKNÚŤ. „prekazky“ je hotový zoznam viet; keď je prázdny, mesiac sa dá zamknúť. Neodvodzuj to z registra ani z dát, appka to má spočítané. Obrazovka: Workspace → Uzávierka mesiaca.",
          ...uzavierka,
        }
      : null,
    rezerva: rezerva
      ? {
          poznamka: "Koľko mesiacov firma ustojí BEZ JEDINEJ TRŽBY: všetko, čo má (účet + hotovosť + bitcoin), delené priemerným break-evenom za pol roka. Toto je dlaždica „Rezerva“ na obrazovke Dnes a jediné miesto, odkiaľ sa rezerva smie brať — NEPOČÍTAJ si ju sám zo stavu hotovosti a NEHOVOR, že ju appka nepočíta. Cieľ sú 3 mesiace a je v poli „cielMesiacov“. Koľko korún do neho chýba, je v poli „chybaDoCielaCzk“ — PREČÍTAJ ho, nikdy si ten rozdiel nepočítaj sám; 18. 8. 2026 si na tú istú otázku dvakrát vyrátal iné číslo. „chybaDoCielaCzk: 0“ znamená, že rezerva je nad cieľom. „uplna: false“ znamená, že stav účtu a hotovosti nikto nezapísal a ráta sa len bitcoin — číslo je vtedy NIŽŠIE než skutočnosť a treba to povedať. Účet sa berie z hlavičky posledného bankového výpisu; ručne sa zapisuje už len hotovosť — v Peniaze → Cashflow, karta „Kde tie peniaze sú“.",
          mesiacov: rezerva.mesiace === null ? null : Math.round(rezerva.mesiace * 10) / 10,
          majetokCzk: rezerva.majetok === null ? null : Math.round(rezerva.majetok),
          uplna: rezerva.uplna,
          priemernyBreakEven: rezerva.bePriem === null ? null : Math.round(rezerva.bePriem),
          cielMesiacov: CIEL_MESIACOV,
          // Spočítané tu, nie v odpovedi. 18. 8. 2026 dal Jarvis na tú istú
          // otázku dvakrát iný rozdiel do cieľa (113 500 a 313 700 Kč) —
          // vstupy boli rovnaké, len si to rátal v hlave.
          chybaDoCielaCzk: chybaDoCiela(rezerva),
          stavZapisanyK: rezerva.datumStavu,
        }
      : null,
    rezervaFirmy: (() => {
      const s = odlozenieTeraz(data.payments, data.rezervaPrevody || [], data.anomalyAck || {}, dnesPraha());
      const o = s.obdobie;
      const r = s.teraz;
      return {
        poznamka: "PREČÍTAJ, NEPOČÍTAJ. Rezerva firmy (Jerry, 26. 10. 2026): 3. a 18. v mesiaci odložiť 5 % z platieb klientov za uplynulé obdobie (3. = platby 18.–2., 18. = platby 3.–17.) na rezervný účet PSB (stavRezervnehoUctu = súčet prevodov naň, je aj v rezerve firmy). Pripomienka v registri má kľúč rezerva|<deň> a zmizne sama, keď prevod príde vo výpise (odlozenePrevodom). odlozit je koľko ešte poslať, to isté číslo ako v pripomienke v registri: 5 % za toto obdobie (zaToToObdobie) plus neodložené z predošlého (neodlozenePredosle) mínus čo už odišlo. Suma je hotová, nerátaj ju z platieb sám.",
        podiel: REZERVA_PODIEL,
        dni: [...REZERVA_DNI],
        posledneSplatne: o.splatne,
        obdobie: { od: o.od, do: o.do },
        prijate: r.prijate,
        pocetPlatieb: r.pocet,
        odlozit: s.zostava,
        // Doplatok po prevode v termíne (platby dopísané neskôr) sa nepýta zvlášť, pripočíta sa k ďalšiemu termínu.
        doplatokNaDalsiTermin: s.presunute,
        zaToToObdobie: r.suma,
        neodlozenePredosle: s.dlzne?.suma || 0,
        odlozenePrevodom: odlozeneOd(data.rezervaPrevody || [], o.splatne),
        odlozeneVybavene: !!data.anomalyAck?.[`rezerva|${o.splatne}`],
        rezervnyUcet: `${REZERVA_CISLO}/2010`,
        stavRezervnehoUctu: stavRezervnehoUctu(data.rezervaPrevody || []),
      };
    })(),
    platbyMesiaca: (() => {
      const teraz = dnesPraha().slice(0, 7);
      const riadok = (x: StavPlatby) => ({
        platba: x.platba.nazov, suma: x.platba.suma, mesiac: x.mesiac, pripomenutOd: x.platba.den, termin: x.platba.termin || null,
        stav: x.zaplatene === "banka" ? "zaplatené (vo výpise)" : x.zaplatene === "rucne" ? "odkliknuté ako zaplatené" : x.pripomenut ? "NEZAPLATENÉ" : "ešte nie je čas",
        voVypise: x.pohyby.map((p) => ({ den: p.datum, suma: p.suma })),
      });
      return {
        poznamka: "PREČÍTAJ, NEPOČÍTAJ. Ručné pravidelné platby (Jerry, 30. 10. 2026): nájom Fanderlíková (prevádzka, nie stará adresa) a nájom Přadlácká sú DVA rôzne nájmy, plus štát Jerry, štát Terezka (2 platby) a splátka Jarkovi. Na otázku „je všetko zaplatené“ odpovedz z tohto poľa, nie z hľadania v banke. Zoznam na odklikanie je vo Workspace → Kontrola peňazí, pripomienky v registri majú kľúč platba-mesiaca|<id>|<mesiac>. Štát Jerry a nájom Přadlácká idú na Jerryho vlastný účet 2323438014 — vo výpise je presun k nemu, nie platba štátu či prenajímateľovi.",
        mesiac: teraz,
        platby: stavPlatieb(teraz, data.platbyPohyby || [], data.anomalyAck || {}).map(riadok),
        nezaplateneZaMinulyMesiac: platbyNaZaplatenie(data.platbyPohyby || [], data.anomalyAck || {}).filter((x) => x.mesiac < teraz).map(riadok),
      };
    })(),
    rocnePlatby: {
      poznamka: "PREČÍTAJ, NEPOČÍTAJ. Platby a termíny, ktoré sa opakujú raz za rok (Jerry, 10. 11. 2026): poistka zodpovednosti za priestor (ČPP, zmluva 0029969549, 10 mil. Kč, 7 315 Kč, 11. 11. 2026 – 10. 11. 2027, automatická obnova). Pripomienka sa v registri objaví 25. 10. 2027 (platba do 11. 11.) a 15. 9. 2027 (výpoveď alebo porovnanie najneskôr 29. 9. 2027); kľúč rocna-platba|<id>|<rok>.",
      zoznam: ROCNE_PLATBY.map((p) => ({ id: p.id, nazov: p.nazov, suma: p.suma, pripomenutOd: p.od, termin: p.termin })),
      cakaNaVybavenie: rocneNaZaplatenie(data.platbyPohyby || [], data.anomalyAck || {}).map((s) => ({ id: s.platba.id, nazov: s.platba.nazov, termin: s.platba.termin })),
    },
    /**
     * Kniha hodín od 1. 12. 2026 (`kontrolaHodin.ts`): zaplatené = odtrénované.
     * Len klienti, u ktorých karta ukazuje viac, než bolo zaplatené.
     */
    poukazy: {
      poznamka: "PREČÍTAJ, NEPOČÍTAJ. Predané darčekové poukazy (od 13. 12. 2026, Workspace → Platby a balíčky). stav: caka = čaká na platbu z banky/faktúry, zaplateny = peniaze prišli, nikto ho ešte neuplatnil, uplatneny = obdarovaný ho použil (uplatnil), prepadol, zruseny. Platí 6 mesiacov (platiDo). Tržba je v mesiaci PREDAJA: v tabuľke platby stojí pod klientom „Poukaz P-…“ a pri uplatnení sa prepíše na obdarovaného (dátum ostáva). Platby s klientom „Poukaz …“ nie sú klient — do dlhov ani klientov ich nerátaj.",
      zoznam: (data.poukazy || []).map((p) => ({ cislo: p.cislo, kupujuci: p.kupujuci, naCo: p.naCo, cena: p.cena, sposob: p.sposob, faktura: p.faktura || null, predane: p.predane, platiDo: p.platiDo, stav: p.stav, zaplatene: p.zaplatene, uplatnil: p.uplatnene?.klient || null, poznamka: p.poznamka || null })),
    },
    platbyBezBalicka: { poznamka: "PREČÍTAJ, NEPOČÍTAJ. Platby od 1. 12. 2026 staršie než 14 dní, na ktoré niet balíčka. Opačný smer (balíček bez platby) je dlh.", klienti: data.platbyBezBalicka || [] },
    chybajucePlatby: { poznamka: "PREČÍTAJ, NEPOČÍTAJ. Klienti, ktorí od 1. 6. 2026 kúpili viac, než zaplatili, a zoznam dlhov o tom nevie. Je to otázka na overenie (platba mohla prísť v hotovosti), NIE potvrdený dlh. K dlhom to nepripočítavaj. Rieši sa vo Workspace → Platby a balíčky.", klienti: (data.chybajucePlatby || []).map((x) => ({ meno: x.klient, chyba: x.chyba, veta: vetaChybajucej(x) })) },
    dvePlatbyVJedenDen: { poznamka: "Ručne zapísaná hotovosť a riadok zošita toho istého klienta v jeden deň. Kým tréner neodpovie, koľko klient dal, môže byť tržba započítaná dvakrát.", klienti: (data.dvePlatby || []).map((x) => ({ meno: x.klient, datum: x.datum, rucne: x.rucna.suma, zosit: x.zosit.suma })) },
    hodinyNesedia: {
      poznamka: "PREČÍTAJ, NEPOČÍTAJ. Od 1. 12. 2026 platí kontrola: zaplatené hodiny = odtrénované hodiny. Stav k 30. 11. 2026 sa prijal ako správny (staršie rozdiely sa zámerne neriešia; netvrď, kto a koľko mal nezaplatené). Tu sú len klienti, ktorým od 1. 12. karta ukazuje viac hodín, než zaplatili mínus odtrénovali. Prázdny zoznam = všetko sedí.",
      klienti: clientList
        .filter((c) => c.kontrolaHodin && c.kontrolaHodin.rozdiel >= 1)
        .map((c) => ({ meno: c.name, ...c.kontrolaHodin })),
    },
    dlhyVyplaty: (() => {
      // Dlh trénera voči firme (alebo firmy voči trénerovi) — to isté číslo,
      // aké ukazuje karta „Kam smeruje dlh" v Peniaze → J&T Výplaty. Ráta ho
      // salaryCalc, teda ten istý mzdový model ako obrazovka.
      //
      // 17. 8. 2026 na otázku „aký mám dlh" Jarvis odpovedal, že to nevie
      // a že „zdrojová tabuľka je prázdna" — pritom obrazovka vedľa hlásila
      // −132 402 Kč. Skúsil to potom dopočítať z bankových pohybov, kde sa
      // pod „Jerry vyplata" mieša výplata s topánkami. Toto je to isté zlyhanie
      // ako pri rezerve: číslo žilo len v obrazovke.
      try {
        const posl = poslednyMesiacSDatami();
        // Sklon sa ráta LEN z mesiacov pod dnešným mzdovým modelom (od sep
        // 2025) — presne ako karta na obrazovke. Pôžička z éry 70/30 bola
        // rozhodnutie, nie výstup vzorca, a keby sa priemerovala s dneškom,
        // vyšlo by dvojnásobné tempo než to, čo Jerry vidí na obrazovke.
        const odModelu = CURRENT_ERA.from;
        const osoba = (k: "jerry" | "terezka") => {
          const c = pnlSalary(k);
          const od = odModelu >= 0 ? odModelu : 0;
          // JEDEN výpočet tempa (vzas.ts `tempoDlhu`) a to isté okno, aké má
          // karta v predvolenom stave: tento kalendárny rok. Do 18. 8. 2026
          // tu boli dve vlastné čísla a karta tretie — tempo totiž závisí od
          // okna a bez neho je nezmysel. Okno sa preto posiela s číslom.
          const rok = new Date().getFullYear().toString();
          const idxRok = VZAS_MONTHS
            .map((m, i) => ((m as string).startsWith(rok) && i <= posl ? i : -1))
            .filter((i) => i >= 0);
          const t = tempoDlhu(k, idxRok.length ? idxRok : [od, posl]);
          return {
            dlhCzk: Math.round(c.cumDebt[posl]),
            smer: t.smer,
            tempoCzkMesacne: Math.round(t.tempo),
            tempoOkno: t.od && t.do ? `${t.od} – ${t.do} (${t.mesiacov} mes.)` : null,
            narokPoslednyMesiac: Math.round(c.narok[posl]),
            poslanePoslednyMesiac: Math.round(c.poslane[posl]),
          };
        };
        return {
          poznamka: "Dlh medzi trénerom a firmou podľa mzdového modelu (Nárok = fix 27 000 + (hodiny − 60) × 850, od októbra 2026 navyše hodiny navyše zo zápisov týždennej únavy × 450 Kč, najviac 40 h na osobu a obaja spolu najviac 25 000 Kč — výplatný model A, dohodnutý 26. 10. 2026; minulé mesiace sa neprepočítavajú; výplata chodí 3. za predošlý mesiac, počas mesiaca len záloha; Rozdiel = Nárok − Poslané; dlh sa kumuluje). ZÁPORNÉ číslo = tréner si vybral VIAC, než mu patrilo, teda dlží firme; kladné = firma dlží jemu. Toto je karta „Kam smeruje dlh“ v Peniaze → J&T Výplaty a jediné platné miesto — NIKDY to nedopočítavaj z bankových pohybov, tam sa pod „Jerry vyplata“ mieša výplata s osobnými nákupmi a chýba hotovosť. Mesiac, ku ktorému to platí, je „kMesiacu“. TEMPO (tempoCzkMesacne) je priemerný mesačný pohyb dlhu a platí nad oknom v „tempoOkno“ — je to to isté okno aj ten istý výpočet, aký má karta v predvolenom stave. Tempo bez okna je nezmysel: nad rokom 2026 vyjde iné číslo než nad celou érou modelu. VŽDY povedz aj okno. Keď má Jerry v prepínači iné obdobie, karta ukáže iné číslo — vtedy sa spýtaj, nad čím ho chce. Vlastné tempo z nároku a poslaného NEPOČÍTAJ.",
          kMesiacu: (VZAS_MONTHS[posl] as string) || null,
          zmiernenie: {
            poznamka: "Zmiernenie dlhu (hovor ZMIERNENÝ, nie odpustený). V dlhCzk je započítané až od uvedeného mesiaca; keď je kMesiacu starší, povedz dlh aj to, o koľko je od januára zmiernený. Nie je to výplata ani náklad.",
            zaznamy: ZMIERNENE_DLHY,
          },
          jerry: osoba("jerry"),
          terezka: osoba("terezka"),
        };
      } catch {
        return null;
      }
    })(),
    vysledkyKlientov: (() => {
      const odKlientov = (data.merania || []).filter((m) => m.zdroj === "klient");
      const podlaKlienta = new Map<string, typeof odKlientov>();
      for (const m of odKlientov) podlaKlienta.set(m.klient, [...(podlaKlienta.get(m.klient) || []), m]);

      const zhrnutia = [...podlaKlienta.entries()].map(([klient, riadky]) => ({
        klient,
        z: zhrnutiePocitov(riadky.map((x) => ({
          datum: x.datum, oblasti: x.oblasti, posun: x.posun, poznamka: x.poznamka,
        }))),
      }));
      const sPorovnanim = zhrnutia.filter(({ z }) => z.rady.some((r) => r.body.length > 1));

      return {
        poznamka: "PREČÍTAJ, NEPOČÍTAJ. Pocitovka — čo si klient sám klepne na svojej verejnej stránke (odkaz mu chodí v SMS). Pýta sa na TIE ISTÉ oblasti tela, ktoré si označil v anamnéze, na stupnici 0–10 (0 = najlepšie, 10 = najhoršie), na pocit zmeny (vôbec / trochu / veľmi) a otvorenou otázkou „Čo sa zmenilo?“. JE TO DOBROVOĽNÉ — klient nemusí odpovedať a nič sa mu nepredvyberá, takže chýbajúca odpoveď NIE JE odpoveď. V CELEJ POCITOVKE JE NIŽŠIE ČÍSLO LEPŠIE — „lepsieO“ je už prepočítané tak, že kladné znamená zlepšenie; NEOTÁČAJ to sám. Beží od 30. 9. 2026, takže malý počet odpovedí NEZNAMENÁ, že sa ľudia nezlepšujú — znamená, že sa ešte len začalo zbierať. PSB predáva zmenu stavu a toto je JEDINÉ miesto v appke, ktoré ju meria; tržby a dochádzka hovoria o vernosti, nie o výsledku. Jeden záznam nie je výsledok. Podrobnosti si vytiahni dopytom do klient_merania (WHERE zdroj = 'klient'), oblasti sú v oblasti_json.",
        odpovedaloKlientov: podlaKlienta.size,
        zaznamovSpolu: odKlientov.length,
        maPorovnanie: sPorovnanim.length,
        zlepsiloSaAsponVJednom: sPorovnanim.filter(({ z }) => z.rady.some((r) => r.body.length > 1 && r.lepsieO > 0)).length,
        zhorsiloSaAsponVJednom: sPorovnanim.filter(({ z }) => z.rady.some((r) => r.body.length > 1 && r.lepsieO < 0)).length,
        klienti: zhrnutia.map(({ klient, z }) => ({
          klient,
          poslednyDatum: z.posledne?.datum || null,
          hodnoteni: z.pocet,
          rady: z.rady.map((r) => ({
            co: r.nazov, prva: r.prva, posledna: r.posledna,
            lepsieO: r.body.length > 1 ? r.lepsieO : null, dni: r.dni,
          })),
          citiZmenu: z.posun?.text || null,
          // Vlastné slová klienta — to je to, čo z čísel nevyčítaš.
          napisal: z.odkazy.slice(0, 3),
        })),
      };
    })(),
    odmlcani: (() => {
      const zoznam = odmlcaniKlienti(clients, kalendar?.udalosti || []);
      return {
        poznamka: "Aktívni klienti zo segmentu Anchor alebo Stabilný, ktorí 14+ dní netrénovali A NEMAJÚ dohodnutý budúci termín v kalendári. Toto je dlaždica „Odmlčaní“ na obrazovke Dnes a JEDINÁ platná definícia toho slova — nepočítaj si vlastný zoznam z registra ani z posledných tréningov, register obsahuje aj iné veci (napr. otázku „je toto duch“) a vyjde ti iné číslo. 14 dní nie je náhoda: klient bez tréningu 14+ dní odchádza šesťkrát častejšie (48 % vs 8 %).",
        spolu: zoznam.length,
        pctAktivnych: (() => {
          const akt = clientList.filter((c) => c.status === "Aktívny").length;
          return akt ? Math.round((zoznam.length / akt) * 100) : 0;
        })(),
        klienti: zoznam,
      };
    })(),
    // Krok PRED odmlčaním. Bez tohto by Jarvis na „komu mám napísať" siahol
    // po odmlčaných, teda po ľuďoch, ktorí sú preč už dva týždne — a mlčal by
    // o tých, u ktorých ešte stačí poslať správu.
    bezTerminu: (() => {
      const zoznam = bezDohodnutehoTerminu(clients, kalendar?.udalosti || [], { zmeny: kalendar?.zmeny });
      return {
        poznamka: "Aktívni klienti s pravidelným rytmom, ktorí od posledného tréningu prekročili svoju BEŽNÚ medzeru a NEMAJÚ nič dohodnuté dopredu v kalendári. Je to krok PRED odmlčanými (tí sú 14+ dní): tu ešte stačí napísať správu. Zoznam obsahuje len variabilných klientov — kto má fixný slot, má termín v kalendári a nespadne sem. Rytmus je medián medzier medzi poslednými sedeniami, nie priemer. Dôvod môže byť aj neškodný (dovolenka) — pýtaj sa, netvrď, že klient odchádza.",
        spolu: zoznam.length,
        klienti: zoznam,
      };
    })(),
    // Čo kto zaplatil v bitcoine a čo to má za hodnotu dnes.
    bitcoinKlienti: btc ? {
      kurzCzkZaBtc: btc.kurzCzkZaBtc,
      kurzKedy: btc.kurzKedy,
      spoluSats: btc.klienti.reduce((a, k) => a + k.sats, 0),
      klienti: btc.klienti,
      // Platba po platbe. Súčet za klienta nestačil: na otázku „a koľko za tú
      // poslednú?" musel Jarvis 3. 9. 2026 povedať, že rozpad nemá — hoci ho
      // appka celý čas mala.
      platby: btc.platby || [],
      // Celá kniha z BTC appky — 99 riadkov, zmestí sa celá. Bez nej Jarvis
      // o rezerve vedel len súčet a na „kedy sme naposledy nakupovali" alebo
      // „koľko sme si vyplatili" odpovedal, že nevie.
      vyplaty: btc.vyplaty || [],
      nakupy: btc.nakupy || [],
      cielSats: btc.cielSats ?? null,
      poznamka: "CELÁ kniha z appky prosapiens-btc: platby klientov, výplaty z rezervy, dokúpené satoshi a cieľ. Je to druhá appka a vlastná databáza — do SQL dopytov (`dopyt_db`) sa NEDOSTANEŠ, tieto čísla sú jediná cesta k nim, tak ich nehľadaj v tabuľkách Kokpitu. `platby` sú JEDNOTLIVÉ platby (dátum, satoshi, hodnota vtedy aj dnes) — na otázku o konkrétnej platbe odpovedaj z nich, nie zo súčtu v `klienti`. POZOR, `czkVtedy` NIE JE FAKTUROVANÁ CENA — je to hodnota poslaných mincí v deň platby a od ceny balíčka sa líši o kurz a spread brány (Michal Knapčok 7. 7. 2026: PTminder 14 805 Kč, bitcoin 14 598 Kč). Keď sa niekto pýta, KOĽKO KLIENT ZAPLATIL, odpovedaj sumou z knihy platieb (do 9/2026 archív PTmindera, od 10/2026 Kokpit) — tá je zdroj pravdy o tržbách; tieto čísla hovoria, ČÍM zaplatil a čo to má za hodnotu. Ak nie je jasné, ktoré chce, povedz obe a pomenuj rozdiel. `czkDnes` sú tie isté satoshi dnešným kurzom, teda čo by mince stáli teraz. PREČÍTAJ, NEPOČÍTAJ: obe čísla sú hotové. NEZAMIEŇAJ so „zhodnotením“ z BTC appky — to je vážený výnos celej rezervy proti nákupnej cene. Keď kurz nie je známy, czkDnes je null a dnešná hodnota sa NETVRDÍ.",
    } : null,
    ziskavanie,
    ekonomikaDopytu,
    marketing,
    // P&L po položkách za posledných 12 mesiacov. Bez toho Jarvis na otázku
    // „ktorá aplikácia stála v apríli 780?“ nemá kde hľadať: hodnoty P&L žijú
    // v module (z Excelu + z importu), nie v databáze, takže ich nevytiahne ani
    // dopytom. Kľúč je presne ten, ktorým sa bunka aj opravuje.
    // Hotový súhrn P&L po mesiacoch. Bez neho Jarvis na „aký bol zisk“ hľadal
    // v bankových pohyboch a odpovedal buď zle, alebo vôbec — číslo, ktoré
    // appka počíta na jednom riadku, nemá zmysel nechať odvodzovať.
    pnlSuhrn: {
      poznamka: "HOTOVÝ P&L po mesiacoch — to isté číslo, aké ukazuje obrazovka Peniaze → Zisky a straty a dlaždica uzavretého mesiaca na obrazovke Dnes. Na otázku „aký bol zisk / tržby / náklady v mesiaci X“ PREČÍTAJ hruby_zisk / prijmy / naklady_spolu odtiaľto a NEPOČÍTAJ si ho sám z bankových pohybov ani z payments. 19. 8. 2026 si na „hrubý zisk júl 2026“ odpovedal 157 498 Kč — poskladal si to z banky a zabudol väčšinu výplat; obrazovka mala 133 465. Banka má pohyby, P&L má pravidlá (čo je náklad, čo výplata, čo osobné, čo barter) — bez tých pravidiel vyjde iné číslo. vyplaty_poslane sú VŠETKY poslané výplaty za mesiac (Jerry, Terezka, Matyáš, spoločné), nie len dva riadky z fio_transactions. VÝPLATA PO OSOBE A HODINOVKA: poslane_jerry / poslane_terezka = reálne poslané tomu človeku v tom mesiaci (mzdový model salaryCalc, to isté číslo ako riadok „Jerry/Terezka Poslané“ na obrazovke Peniaze → J&T Výplaty); narok_jerry/narok_terezka = nárok podľa modelu; hodiny_jerry/hodiny_terezka = mzdotvorné hodiny (offline+online, bez úvodných). PREČÍTAJ ich odtiaľto — NIKDY nehľadaj poslané v tabuľkách vzas_payments / vzas_payment_splits (sú prázdne, appka poslané drží v MODELI, nie v SQL) ani v bankových pohyboch (tam sa „Jerry vyplata“ mieša s osobnými nákupmi). Reálna hodinovka za obdobie = SÚČET poslane_<osoba> cez mesiace ÷ SÚČET hodiny_<osoba> cez tie isté mesiace (nie priemer mesačných hodinoviek). Keď sa ťa niekto spýta, odkiaľ číslo máš, povedz: z P&L appky, kľúč pnlSuhrn.",
      mesiace: pnlSuhrn,
    },
    mojaDochadzka: _dochadzka
      ? {
          poznamka: "MOJA DOCHÁDZKA — súkromné aktivity trénerov (Box, Guillermo/FP Spain), Workspace → Moja dochádzka. HOTOVÉ čísla z toho istého výpočtu ako karta: PREČÍTAJ `zostatok` (hodiny, ktoré ostávajú; záporné = mínus), `dojde` (deň poslednej zaplatenej hodiny podľa kalendára), `minusVMene` (mínus v mene ceny hodiny — toľko treba doplatiť; Guillermo 65 €/h, Box 800 Kč/h), `zaplateneSatsSpolu` (satoshi zaplatené spolu — Guillermovi sa platí v BTC na josefp@blink.sv). NEPOČÍTAJ si ich sám. Guillermo sa ráta z udalostí typu guillermo v oboch kalendároch, ostatné z kalendára majiteľa podľa názvu. Platby Guillermovi (FP Spain) sú Jerryho OSOBNÝ výdaj, nie firemný náklad — nikdy do P&L. Stará karta Guillermo a tabuľka guillermo_hodiny sa od 14. 11. 2026 nepoužívajú.",
          aktivity: _dochadzka,
        }
      : null,
    pnlPolozky,
    klientiDetail,
  };
}
