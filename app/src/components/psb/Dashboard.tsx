import { oznam } from "../../lib/psb/obnovaSignal";
import { DveOkna } from "./DveOkna";
import { JarvisDnes } from "./JarvisDnes";
import { otvorNahlad } from "../../lib/psb/nahladOkno";
import { SmsPoUvodnom } from "./SmsPoUvodnom";
import { nazovProduktu } from "../../lib/psb/nazvyProduktov";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

import { dlznici } from "../../lib/psb/dlznici";
import { vetaCakania } from "../../lib/psb/uhradyBalickov";
import { platiteliaZOverridov } from "../../lib/psb/platiZa";
import { textZostatku } from "../../lib/psb/zostatokText";
import { objednaneVerzia,
  doPlnehoMesiaca,
  priemerZUplnychObdobi,
  kotvaDat,
  monthlyFinance,
  predictCash,
  predictEarnings,
  TARGET_H,
  ZONE_HI,
  ZONE_LO,
  type CapacityRow,
  type FinanceMonth,
  type ClientAgg,
  type RegisterItem,
  type SixMRow,
  PRAH_ZASTARANIA,
  patriTrenerovi,
  odmlcaniKlienti,
  trenerZOdpovede,
  vytazenieSpolu,
  znieAkoZrusenie,
  DOVODY_ODCHODU,
  pocetUvodnych,
} from "../../lib/psb/compute";
import { fmtCZK, fmtDMY, monthLabel, normName, weekKey, weekLabel, kedyStrucne } from "../../lib/psb/format";
import { C, mix, S, badge, btn } from "../../lib/psb/theme";
import { Balicky, odtrenovaneMimoExportu, type KalUdalost } from "./Kalendar";
import { jeKlient } from "./MarketingLievik";
import { nastavPrijmyZTrackera, pnlCalc, poslednyMesiacSDatami, salaryCalc, vzasVerzia, VZAS_MONTHS } from "../../lib/psb/vzas";
import { breakEvenPriemer, poslednyUzavretyIdx } from "../../lib/psb/rezerva";
import { promptKontroly } from "../../lib/psb/kontrolnePrompty";
import { doSchranky } from "../../lib/psb/kopirovanie";
import { fetchBtcReserve, fetchVzasSettings, ozvalSomSa, saveLead } from "../../lib/psb/client";
import { SOURCES } from "./Klienti";
import { CIEL_MESIACOV, chybaDoCiela, spocitajRezervu } from "../../lib/psb/rezerva";
import { stavRezervnehoUctu } from "../../lib/psb/rezervaOdlozenie";
import { PrehladPanel, useZmenyOdMinule, type Pristroj, type Zmena } from "./Prehlad";
import {
  centerBody, GrafyKniznica, HLAVNE, hraniceObdobia, MiniStat, OBDOBIA_DASH, SEKCIE, useExtraGrafy, VYCHODZIE, WIDGETS,
  type SekciaId, type WidgetMeta,
} from "./DashGrafy";
import { tokyKlientov } from "./Fluktuacia";
import { SmsKlientovi } from "./SmsKlientovi";
import { cisloPreBranu, dlzkaSpravy } from "../../lib/psb/sms";
import { textSmsPoUvodnom, textSmsPredUvodnym } from "../../lib/psb/smsSablony";
import type { PSBData } from "../../lib/psb/types";
import type { Actions, NavFocus } from "./App";
import type { AssistantChat } from "./Assistant";
import { ReklamaRozhodnutie } from "./ReklamaDozor";
import { Card, Donut, Empty, H3, Info, Select, ValueBars, ZoneBars } from "./ui";
import { dnesPraha, posunDen } from "../../lib/psb/cas";
import * as Sk from "../../lib/psb/sklonovanie";

const catTone = (c: RegisterItem["category"]) =>
  c === "6M" ? "accent" : c === "Kapacita" || c === "Rozhodnutie" || c === "Zápis" ? "blue" : "orange";  // „Zmena" padá do orange — je to výstraha, nie informácia

const TRAINER_OPTS = [
  { value: "all", label: "Obaja" },
  { value: "Jerry", label: "Jerry" },
  { value: "Terezka", label: "Terezka" },
];

function TrainerPills({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
      <span style={{ fontSize: 12, color: C.textMuted }}>Tréner:</span>
      {TRAINER_OPTS.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          style={{
            padding: "5px 14px",
            borderRadius: 20,
            border: `1px solid ${value === o.value ? C.accent : C.border}`,
            background: value === o.value ? C.accentBg : "transparent",
            color: value === o.value ? C.accentLight : C.textMuted,
            fontSize: 12,
            cursor: "pointer",
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ── Reorderable dashboard layout (persisted in localStorage) ──────────────────
// Karty sú zoskupené do štyroch sekcií — štyri otázky pilota: máme peniaze?
// nezabíjame sa? rastú klienti? funguje prílev? Sekcia je vlastnosť karty,
// nie poradia — presúvanie a skrývanie (⠿) funguje ďalej, ale karta zostáva
// vo svojej sekcii. Kotvy vedľa prepínača trénerov na sekciu zrolujú.
//
// Katalóg všetkých grafov (aj tých, ktoré sa kreslia v DashGrafy.tsx) žije
// tam — tu sa len skladá to, čo je zapnuté.
// Preč odtiaľto šli aj „Ø tempo klienta" a „Ø dôvera obnovy". Priemer cez
// všetkých klientov neriadi nič — tempo aj dôvera majú zmysel pri konkrétnom
// človeku a tam obe sú, vo Financie → Predikcia. Na displeji zaberali miesto
// číslu, ktoré sa nedá použiť.
// Trend typov sedení a donut balíčkov tu boli tiež — a boli to presné kópie
// grafov z Tréningov → Analýza a z Klientov. Dashboard odpovedá na „čo sa deje
// teraz": tento týždeň, kapacita, peniaze tento mesiac, komu sa končí balíček.
// „Ako sa za rok menil pomer typov sedení" je analýza a patrí tam, kde sa s ňou
// dá pracovať — nie dvakrát, zakaždým s trochu iným filtrom.
// „register" a „asistent" tu zámerne nie sú. Register je pripnutý nad celým
// dashboardom — je to výstražný panel, nie kartička, ktorú si človek omylom
// presunie na koniec alebo skryje. Inline chat zmizol úplne: Jarvis je stále
// o klik ďaleko cez plávajúce tlačidlo a dve okná toho istého chatu vedľa seba
// boli len dve miesta, kde hľadať tú istú konverzáciu.
/**
 * Východzie poradie: HLAVNÉ grafy v Jerryho poradí, potom celá knižnica.
 *
 * Predtým to bolo poradie zápisu v registri — teda poradie, v akom karty
 * historicky pribúdali, čo nie je poradie, v akom sa čítajú. Hlavné grafy
 * teraz stoja navrchu aj v režime Usporiadať.
 */
const DEFAULT_ORDER = [...HLAVNE, ...WIDGETS.map((w) => w.id).filter((id) => !HLAVNE.includes(id))];
const DEFAULT_WIDTH: Record<string, number> = Object.fromEntries(WIDGETS.map((w) => [w.id, w.span]));
/** Vypnuté hneď po inštalácii = všetko, čo nie je medzi hlavnými. */
const DEFAULT_HIDDEN = WIDGETS.map((w) => w.id).filter((id) => !VYCHODZIE.has(id));
const ORDER_KEY = "psb-dash-order";
const HIDDEN_KEY = "psb-dash-hidden";
const WIDTH_KEY = "psb-dash-width";
const KNOWN_KEY = "psb-dash-known";
const KPI_KEY = "psb-dash-kpi";
/**
 * Verzia východzej zostavy kariet.
 *
 * Uložené rozloženie v prehliadači prebíja východzie nastavenie — a to je
 * správne, kým si ho človek sám poskladal. Lenže 10. 8. sa východzia zostava
 * prerobila od základu (zlúčené karty, zóny presunuté do grafu hodín) a Jerry
 * by z toho videl starú zostavu plus pár nových kariet navrch. Zmena verzie
 * teda uložené rozloženie RAZ zahodí a nastaví novú zostavu; kto si potom
 * niečo prepne, ostane mu to.
 */
const LAYOUT_VER_KEY = "psb-dash-ver";
// 2026-08-10b: hlavné grafy sa presťahovali z localStorage do kódu (HLAVNE) aj
// so šírkami. Nová východzia zostava je presne tá, ktorú mal Jerry poskladanú,
// takže toto zahodenie nič nestratí — len ju dostane na každý prehliadač.
const LAYOUT_VER = "2026-08-10b";

/**
 * Zapnuté karty navrch, vypnuté pod ne — poradie v rámci oboch skupín ostáva.
 * Sekcie sa filtrujú z toho istého poľa, takže to platí aj vnútri sekcie.
 */
const zoradPodlaZobrazenia = (poradie: string[], skryte: string[]) => [
  ...poradie.filter((id) => !skryte.includes(id)),
  ...poradie.filter((id) => skryte.includes(id)),
];

function useDashLayout() {
  const [order, setOrder] = useState<string[]>(DEFAULT_ORDER);
  const [hidden, setHidden] = useState<string[]>(DEFAULT_HIDDEN);
  const [widths, setWidths] = useState<Record<string, number>>(DEFAULT_WIDTH);
  /** Jednotlivé KPI riadky, ktoré si človek z karty odškrtol. */
  const [kpiSkryte, setKpiSkryte] = useState<string[]>([]);

  useEffect(() => {
    try {
      // Nová východzia zostava → uložené rozloženie sa raz zahodí.
      if (localStorage.getItem(LAYOUT_VER_KEY) !== LAYOUT_VER) {
        for (const k of [ORDER_KEY, HIDDEN_KEY, WIDTH_KEY, KNOWN_KEY]) localStorage.removeItem(k);
        localStorage.setItem(LAYOUT_VER_KEY, LAYOUT_VER);
      }
      const o = JSON.parse(localStorage.getItem(ORDER_KEY) || "null");
      // Poradie sa dorovná až po načítaní skrytých (nižšie) — bez nich sa nedá
      // povedať, čo je „zapnuté navrchu".
      const ulozenePoradie: string[] | null = Array.isArray(o)
        ? (() => {
            const known = o.filter((id: string) => DEFAULT_ORDER.includes(id));
            // Append any widget added in a later version that the saved order predates.
            return [...known, ...DEFAULT_ORDER.filter((id) => !known.includes(id))];
          })()
        : null;
      // Graf, ktorý appka pozná až od dnešnej verzie, sa nesmie objaviť sám —
      // inak by po nasadení knižnice vyskočilo na dashboard dvadsať nových
      // kariet. Preto zoznam „už videných" ID: čo v ňom nie je a nie je vo
      // východzej zostave, sa pridá medzi vypnuté a od tej chvíle si to riadi
      // človek. (Bez uloženého zoznamu = prvý štart → východzia zostava.)
      const videne: string[] = JSON.parse(localStorage.getItem(KNOWN_KEY) || "null") || [];
      const h = JSON.parse(localStorage.getItem(HIDDEN_KEY) || "null");
      const ulozeneHidden: string[] = Array.isArray(h) ? h.filter((id: string) => DEFAULT_ORDER.includes(id)) : [];
      const nove = DEFAULT_ORDER.filter((id) => !videne.includes(id) && !VYCHODZIE.has(id) && !ulozeneHidden.includes(id));
      // Prvé spustenie (nič uložené) berie východzie skryté; inak sa k uloženým
      // pridajú len tie naozaj nové. Výsledok sa MUSÍ uložiť spolu so zoznamom
      // známych ID — inak by pri ďalšom otvorení bolo „všetko už videné" proti
      // prázdnemu zoznamu skrytých a dashboard by sa zaplnil všetkými grafmi.
      const dalej = Array.isArray(h) || videne.length ? [...ulozeneHidden, ...nove] : DEFAULT_HIDDEN;
      setHidden(dalej);
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(dalej));
      localStorage.setItem(KNOWN_KEY, JSON.stringify(DEFAULT_ORDER));
      if (ulozenePoradie) setOrder(zoradPodlaZobrazenia(ulozenePoradie, dalej));

      const kp = JSON.parse(localStorage.getItem(KPI_KEY) || "null");
      if (Array.isArray(kp)) setKpiSkryte(kp);

      const w = JSON.parse(localStorage.getItem(WIDTH_KEY) || "null");
      if (w && typeof w === "object") {
        const merged: Record<string, number> = { ...DEFAULT_WIDTH };
        for (const id of DEFAULT_ORDER) if (w[id] === 1 || w[id] === 2) merged[id] = w[id];
        setWidths(merged);
      }
    } catch {
      /* ignore */
    }
  }, []);

  const persistOrder = (o: string[]) => {
    setOrder(o);
    try {
      localStorage.setItem(ORDER_KEY, JSON.stringify(o));
    } catch {
      /* ignore */
    }
  };
  // Berie aj funkciu, nie len hodnotu. Dva klikni-hneď-po-sebe (napr. „všetko"
  // vo viacerých sekciách) by inak obidva vychádzali z toho istého starého
  // zoznamu a druhý by prvý prepísal — presne to isté, čo kedysi zožralo
  // rýchle zápisy v client_overrides.
  const persistHidden = (h: string[] | ((p: string[]) => string[])) => {
    setHidden((prev) => {
      const next = typeof h === "function" ? h(prev) : h;
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };
  const persistWidths = (w: Record<string, number>) => {
    setWidths(w);
    try {
      localStorage.setItem(WIDTH_KEY, JSON.stringify(w));
    } catch {
      /* ignore */
    }
  };

  const move = (id: string, dir: -1 | 1) => {
    const i = order.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    persistOrder(next);
  };
  const dropOn = (dragId: string, targetId: string) => {
    if (dragId === targetId) return;
    const next = order.filter((x) => x !== dragId);
    const at = next.indexOf(targetId);
    next.splice(at, 0, dragId);
    persistOrder(next);
  };
  const toggleHide = (id: string) => {
    // Funkčná forma, nie `hidden` z closure: dva kliky v knižnici rýchlo za
    // sebou (zapnúť A, hneď zapnúť B) vychádzali oba zo starého zoznamu a
    // druhý prvý prepísal — A sa na obrazovke ukázala, ale v localStorage
    // zostala skrytá a po reloade zmizla (revízia 19. 8. 2026, overené
    // naživo). `persistHidden` túto formu berie presne kvôli tomu; toggleHide
    // ju len nepoužíval.
    setHidden((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      // Zapnuté karty držia poradie pred vypnutými (Jerry, 10. 8.: „keď dám
      // usporiadať, nech sú tie zobrazené navrchu a pod nimi všetky ostatné").
      // Zoraďuje sa v ULOŽENOM poradí, nie až pri kreslení: keby sa poradie
      // zobrazovalo inak, než je uložené, šípky ↑ ↓ by hýbali niečím iným, než
      // čo je pod nimi vidieť. Poradie sa odvodí z TOHO ISTÉHO `next` —
      // v jednom updateri, aby sa ani ono nedalo predbehnúť.
      setOrder((prevOrder) => {
        const o = zoradPodlaZobrazenia(prevOrder, next);
        try { localStorage.setItem(ORDER_KEY, JSON.stringify(o)); } catch { /* ignore */ }
        return o;
      });
      return next;
    });
  };
  /** Zapnúť/vypnúť celú sekciu naraz — z knižnice grafov. */
  const sekciaVsetko = (sekcia: SekciaId, zapnut: boolean) => {
    const ids = WIDGETS.filter((w) => w.sekcia === sekcia).map((w) => w.id);
    const next = zapnut ? hidden.filter((x) => !ids.includes(x)) : [...new Set([...hidden, ...ids])];
    persistHidden(next);
    persistOrder(zoradPodlaZobrazenia(order, next));
  };
  const setWidth = (id: string, w: 1 | 2) => persistWidths({ ...widths, [id]: w });
  const toggleKpi = (id: string) =>
    setKpiSkryte((p) => {
      const next = p.includes(id) ? p.filter((x) => x !== id) : [...p, id];
      try {
        localStorage.setItem(KPI_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  const reset = () => {
    persistOrder(DEFAULT_ORDER);
    persistHidden(DEFAULT_HIDDEN);
    persistWidths(DEFAULT_WIDTH);
    setKpiSkryte([]);
    try {
      localStorage.removeItem(KPI_KEY);
    } catch {
      /* ignore */
    }
  };

  return { order, hidden, widths, kpiSkryte, move, dropOn, toggleHide, sekciaVsetko, setWidth, toggleKpi, reset };
}

// 2 columns on wide screens, 1 on narrow — inline styles can't hold media queries.
function useDashColumns() {
  const [cols, setCols] = useState(2);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 760px)");
    const apply = () => setCols(mq.matches ? 1 : 2);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  return cols;
}

// Telefón. Nie je to to isté ako „jeden stĺpec": na 375 px má dashboard aj po
// zúžení cez dva metre výšky a človek sa k registru hore vráti len scrollovaním
// späť. Preto sa na telefóne grafy zbalia a rozbalia sa klikom — čísla a
// signály zostanú, tvary si vyžiada ten, kto ich chce.
function useTelefon() {
  const [je, setJe] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 560px)");
    const apply = () => setJe(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  return je;
}

/** Na telefóne sa graf skryje za klik; na väčšom displeji sa nič nemení. */
function Zbalitelny({ telefon, popis, children }: { telefon: boolean; popis: string; children: ReactNode }) {
  const [otvorene, setOtvorene] = useState(false);
  if (!telefon) return <>{children}</>;
  if (otvorene) return <>{children}</>;
  return (
    <button
      onClick={() => setOtvorene(true)}
      style={{
        width: "100%", padding: "10px 12px", borderRadius: 9, cursor: "pointer",
        border: `1px dashed ${mix(C.accent, 35)}`, background: "transparent",
        color: C.textMuted, fontSize: 12, textAlign: "left",
      }}
    >
      {popis} — <span style={{ color: C.accentLight }}>ukázať graf</span>
    </button>
  );
}

// Wrapper that gives a widget its grid span and, in arrange mode, the drag/move/hide chrome.
function WidgetShell({
  meta,
  cols,
  arranging,
  isHidden,
  layout,
  children,
}: {
  meta: WidgetMeta;
  cols: number;
  arranging: boolean;
  isHidden: boolean;
  layout: ReturnType<typeof useDashLayout>;
  children: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const storedW = layout.widths[meta.id] ?? meta.span;
  const span = Math.min(storedW, cols);
  // Grid gap handles spacing; the item stretches to its row height (equal-height rows).
  // noStretch widgets (register, chat) size to their own content instead of
  // filling the row height — so an empty register collapses to its header.
  const wrap: CSSProperties = { gridColumn: `span ${span}`, minWidth: 0, display: "flex", flexDirection: "column", alignSelf: meta.noStretch ? "start" : undefined };

  if (!arranging) return <div style={wrap}>{children}</div>;

  return (
    <div
      draggable
      onDragStart={(e) => { e.dataTransfer.setData("text/plain", meta.id); e.dataTransfer.effectAllowed = "move"; }}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const id = e.dataTransfer.getData("text/plain"); if (id) layout.dropOn(id, meta.id); }}
      style={{
        ...wrap,
        border: `2px dashed ${over ? C.accent : mix(C.accent, 30)}`,
        borderRadius: 12,
        padding: 6,
        background: over ? C.accentBg : "transparent",
        opacity: isHidden ? 0.45 : 1,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6, padding: "2px 4px" }}>
        <span style={{ cursor: "grab", color: C.textDim, fontSize: 15, lineHeight: 1 }} title="Ťahaj myšou">⠿</span>
        <span style={{ fontSize: 12, color: C.textMuted, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", flex: 1 }}>{meta.label}</span>
        {cols > 1 && (
          <button
            onClick={() => layout.setWidth(meta.id, storedW === 2 ? 1 : 2)}
            title={storedW === 2 ? "Zúžiť na 1 stĺpec" : "Rozšíriť na 2 stĺpce"}
            style={{ ...arrBtn, minWidth: 34 }}
          >
            {storedW === 2 ? "▭▭" : "▭"}
          </button>
        )}
        <button onClick={() => layout.move(meta.id, -1)} title="Posunúť vyššie" style={arrBtn}>↑</button>
        <button onClick={() => layout.move(meta.id, 1)} title="Posunúť nižšie" style={arrBtn}>↓</button>
        <button onClick={() => layout.toggleHide(meta.id)} title={isHidden ? "Zobraziť" : "Skryť"} style={{ ...arrBtn, color: isHidden ? C.textDim : C.accentLight }}>
          {isHidden ? "🚫" : "👁"}
        </button>
      </div>
      <div style={{ pointerEvents: "none", flex: 1, display: "flex", flexDirection: "column" }}>{children}</div>
    </div>
  );
}

const arrBtn: CSSProperties = {
  background: C.card,
  border: `1px solid ${C.border}`,
  borderRadius: 6,
  color: C.textMuted,
  cursor: "pointer",
  fontSize: 12,
  lineHeight: 1,
  padding: "4px 7px",
};

export function Dashboard({
  data,
  clients,
  register: registerVsetky,
  kalZmeny = [],
  kalNevysvetlene = [],
  sixM,
  capacity,
  actions,
  onNavigate,
  onVypisKlientovi,
  assistantChat,
  jarvisVedla,
  onClientClick,
  trainer,
  onTrainer,
  kalendar,
  buduceTreningy = [],
}: {
  data: PSBData;
  clients: Record<string, ClientAgg>;
  register: RegisterItem[];
  /** Zmeny v kalendári — ručne zapísané zrušenia majú vetovať aj odmlčaných. */
  kalZmeny?: { druh: string; klient: string | null; trener?: string | null; pred?: string | null; po?: string | null }[];
  /** Nevysvetlené zmeny v kalendári — tiché číslo pod notifikáciami s preklikom na tabuľku. */
  kalNevysvetlene?: { druh: string; trener: string }[];
  sixM: SixMRow[];
  capacity: CapacityRow[];
  actions: Actions;
  onNavigate: (tab: string, sub?: string, focus?: NavFocus) => void;
  /** „Napísať" z karty „Balíček dojde" — otvorí stôl klienta s výpisom. */
  onVypisKlientovi?: (meno: string) => void;
  assistantChat: AssistantChat;
  /** Jarvis s rannou správou vedľa Notifikácií — Jerry aj Terezka. */
  jarvisVedla?: boolean;
  onClientClick: (name: string) => void;
  trainer: string;
  onTrainer: (t: string) => void;
  /** Udalosti z Google Kalendára — predbežná vrstva, nikdy nie zápis. */
  kalendar: KalUdalost[];
  /** Objednané tréningy ďaleko dopredu — karta Balíčky (14-dňové okno na ne nestačí). */
  buduceTreningy?: { klient: string | null; zaciatok: string }[];
}) {
  const [showAcked, setShowAcked] = useState(false);
  const [registerExpanded, setRegisterExpanded] = useState(false);
  // Zabalený register. Východzí stav je zavretý (Jerry, 12. 8.) — pás nad ním
  // aj tak povie, či niečo horí, takže sa nedá prehliadnuť tým, že je zbalený.
  // Kým človek sám neklikne: vedľa Jarvisa na PC sú notifikácie rozbalené,
  // inak by vedľa neho ostala prázdna plocha. Na telefóne a inde zbalené.
  const [registerKlik, setRegisterOtvoreny] = useState<boolean | null>(null);
  const registerOtvoreny = registerKlik ?? (!!jarvisVedla && typeof window !== "undefined" && window.innerWidth >= 1000);
  // "prijate" = cash received (= PTminder "Payments" / tržby) — the default; "vyfakturovane" = value of trained sessions.
  const [earnMode, setEarnMode] = useState<"vyfakturovane" | "prijate">("prijate");
  const [arranging, setArranging] = useState(false);
  const [kniznica, setKniznica] = useState(false);
  // Grafy sa zobrazujú po jednej sekcii. Predtým boli všetky štyri pod sebou a
  // dashboard mal cez dva metre výšky — kto chcel marketing, skroloval cez
  // peniaze, vyťaženie aj klientov. Kotvy to neriešili: doskrolovali, ale
  // obrazovka zostala plná všetkého ostatného.
  // Filter obdobia pre grafy pod panelom. Panel prístrojov hore ho zámerne
  // NEPOČÚVA: prístroj má vždy hovoriť o tom, ako to je teraz. Kokpit, ktorý
  // sa dá prepnúť na „ukáž mi rok 2025", už nie je kokpit, ale archív.
  // Východzie obdobie je 2026 (Jerry, 11. 8.: „nech všetko zobrazuje od roku
  // 2026"). Uložená voľba prebíja — ale RAZ sa zahodí, inak by ten, kto mal
  // uložené „Celé obdobie", novú východziu hodnotu nikdy neuvidel. Rovnaká
  // poistka ako pri rozložení kariet.
  const [obdobie, setObdobie] = useState<string>(() => {
    try {
      if (localStorage.getItem("psb-dash-obdobie-ver") !== "2026") {
        localStorage.setItem("psb-dash-obdobie-ver", "2026");
        localStorage.setItem("psb-dash-obdobie", "2026");
        return "2026";
      }
      return localStorage.getItem("psb-dash-obdobie") || "2026";
    } catch {
      return "2026";
    }
  });
  const zvolObdobie = (v: string) => {
    // „Vlastné" nesie rozsah priamo v hodnote (custom:od|do). Výber z
    // rozbaľovačky ho založí prázdny, úprava dátumov ho posiela už hotový.
    const h = v === "custom" ? "custom:|" : v;
    setObdobie(h);
    try {
      localStorage.setItem("psb-dash-obdobie", h);
    } catch {
      /* ignore */
    }
  };
  // Východzia sekcia grafov je VYŤAŽENIE (Jerry, 10. 8.). Odrobené hodiny sú
  // preňho najdôležitejší graf a zároveň jediný, ktorý hovorí o najbližších
  // dňoch; peniaze sa čítajú raz mesačne pri uzávierke.
  // Sekcia bez jedinej karty sa nekreslí. Prepínač, v ktorom polovica tlačidiel
  // neukáže nič, je zoznam sľubov — a človek si ho odvykne prekliknúť celý.
  const sekcieSKartami = useMemo(
    () => SEKCIE.filter((sk) => WIDGETS.some((w) => w.sekcia === sk.id)),
    [],
  );
  const [sekcia, setSekcia] = useState<SekciaId>(() => {
    try {
      const u = localStorage.getItem("psb-dash-sekcia");
      return (SEKCIE.some((x) => x.id === u) ? u : "vytazenie") as SekciaId;
    } catch {
      return "vytazenie";
    }
  });
  const zvolSekciu = (id: SekciaId) => {
    setSekcia(id);
    try {
      localStorage.setItem("psb-dash-sekcia", id);
    } catch {
      /* ignore */
    }
  };
  const layout = useDashLayout();
  const cols = useDashColumns();
  const telefon = useTelefon();
  const matchT = (t: string) => trainer === "all" || t === trainer;

  // Zdravá zóna pre zvoleného trénera: pri „Obaja" je to dvojnásobok, lebo
  // karta sčítava oboch.
  const zonaLo = trainer === "all" ? ZONE_LO * 2 : ZONE_LO;
  const zonaHi = trainer === "all" ? ZONE_HI * 2 : ZONE_HI;

  // Jedna kotva pre celý dashboard: posledný deň, o ktorom appka niečo vie.
  // Grafy a dlaždice končia posledným plným mesiacom — rozrobený mesiac
  // vyzeral ako prepad, ktorý sa nestal.
  const kotva = useMemo(() => kotvaDat(data), [data]);

  const stats = useMemo(() => {
    const list = Object.values(clients);
    // "Aktívny" = everyone except Neaktívny (matches the Klienti tab count).
    const active = list.filter((c) => c.status !== "Neaktívny" && matchT(c.primaryTrainer)).length;
    const weeks = data.sessions.map((s) => weekKey(s.date)).sort();
    const lastWeek = weeks[weeks.length - 1];
    const weekHours = data.sessions
      .filter((s) => weekKey(s.date) === lastWeek && matchT(s.sessionTrainer))
      .reduce((a, s) => a + s.duration / 60, 0);
    // Po posledný PLNÝ mesiac. Predtým sa bral posledný v poli, čo je bežiaci
    // mesiac — piateho augusta teda „tržby za mesiac" znamenali tržby za 5 dní.
    const months = doPlnehoMesiaca(monthlyFinance(data), kotva, (m) => m.month);
    const lastMonth = months[months.length - 1];
    // Tržba = peniaz, ktorý prišiel. Doteraz tu bolo `revenue` — hodnota
    // odtrénovaných sedení — pod nálepkou „Zárobky". To je iné číslo a Jerry
    // sleduje tržby: čo prišlo na účet, nie čo sa odpracovalo. Tržby sa navyše
    // nedelia na trénera (platba v PTminderi trénera nemá), takže prepínač
    // trénera na tejto karte nič nerobí a nemá predstierať, že áno.
    const monthCash = lastMonth ? lastMonth.cash : 0;
    // Bežiaci mesiac zvlášť. Import z PTmindera chodí TÝŽDENNE, takže tržba za
    // rozbehnutý mesiac je živé číslo, ktoré sa dá sledovať — na rozdiel od
    // zisku, kde náklady pribudnú z Fio až raz mesačne (Jerry, 10. 8.).
    const beziaciMk = dnesPraha().slice(0, 7);
    const vsetkyMes = monthlyFinance(data);
    const beziaci = vsetkyMes.find((m) => m.month === beziaciMk);
    const beziaciCash = beziaci ? beziaci.cash : 0;
    const sixMCount = sixM.filter((c) => matchT(c.primaryTrainer)).length;
    return { active, weekHours, lastWeek, monthCash, lastMonth: lastMonth?.month, sixMCount, beziaciCash, beziaciMk };
  }, [clients, data, sixM, trainer, kotva]);

  // Zisk za posledný mesiac, ktorý má kompletný P&L — teda aj náklady.
  // Tržby za júl máme, ale náklady prídu až s Fio; ukázať „zisk" bez nich by
  // znamenalo vydávať tržbu za zisk. Preto sa berie posledný mesiac VZAS a
  // v popisku je jeho meno, nech je jasné, o ktorom mesiaci karta hovorí.
  // Pred výpočtom sa do VZAS pretlačia živé tržby (idempotentné).
  const zisk = useMemo(() => {
    const cash: Record<string, number> = {};
    for (const m of monthlyFinance(data)) cash[m.month] = m.cash;
    nastavPrijmyZTrackera(cash);
    const p = pnlCalc();
    // Posledný UZAVRETÝ mesiac, o ktorom appka niečo vie — nie posledný
    // s dátami. Deviateho augusta mal august tržby 36 965 (PTminder chodí
    // priebežne) a náklady 2 810 (dve BTC faktúry), takže „mesiac s dátami"
    // bol august a dlaždica hlásila zisk 34 155 — tržbu bežiaceho mesiaca
    // prezlečenú za zisk, presne to, čo tento komentár od začiatku zakazuje.
    // Rovnaká rodina chýb ako kotva dát: mesiac s dátami ešte nie je mesiac
    // hotový. Bežiaci mesiac sa preskočí; keby náhodou VŠETKY dáta ležali
    // v ňom (čerstvá inštalácia), vezme sa posledný s dátami ako núdza.
    // Kotva aj vzorec sú v lib/psb/rezerva.ts — jedna definícia pre dlaždicu,
    // grafy, HealthCard aj Jarvisa (do 18. 8. štyri kópie).
    const i = poslednyUzavretyIdx();
    const { be, bePriem } = (() => {
      const b = breakEvenPriemer();
      return { be: b.be ?? 0, bePriem: b.bePriem ?? 0 };
    })();
    const od = Math.max(0, i - 11);
    return {
      mesiac: VZAS_MONTHS[i] as string,
      v: p.hrubyZisk[i],
      rad: p.hrubyZisk.slice(od, i + 1),
      predch: i > 0 ? p.hrubyZisk[i - 1] : null,
      be,
      bePriem,
      prijmy: p.prijmy[i],
      odstupPct: be > 0 ? ((p.prijmy[i] - be) / be) * 100 : null,
    };
    // `vzasVerzia()` je tu zámerne: model sa mení mimo Reactu (import z banky),
    // takže bez nej by dlaždica ukazovala zisk spočítaný pred načítaním nákladov.
  }, [data, vzasVerzia()]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rast a strata v malom — Ø príchody/odchody za rok + posledné mesiace.
  // Odchod „dozrieva": posledné ~2 mesiace sa ešte nedá povedať, kto odišiel,
  // preto sa tam namiesto nuly ukazuje „?" — nula by klamala smerom k dobrému.
  const toky = useMemo(() => {
    const t = tokyKlientov(data, clients);
    const bezici = dnesPraha().slice(0, 7);
    const zrele = t.kotva ? new Date(Date.parse(t.kotva) - 60 * 86400000).toISOString().slice(0, 7) : bezici;
    // Najnovší mesiac hore — čítať zoznam zdola nahor je proti zvyku a pri
    // troch riadkoch sa to nedá zachrániť ani nadpisom.
    const posledne = t.mesacne.filter(([mk]) => mk < bezici).slice(-3).reverse()
      .map(([mk, v]) => ({ mk, prislo: v.prislo, odislo: mk < zrele ? v.odislo : null }));
    return { prisloMes: t.prisloMes, odisloMes: t.odisloMes, aktivnych: t.zoznam.filter((c) => !c._odisiel).length, posledne };
  }, [data, clients]);

  // Lievik: dopyty → úvodné → noví klienti za posledný PLNÝ mesiac.
  //
  // Pôvodne kreslil bežiaci mesiac, aby sa prílev dal sledovať v reálnom čase.
  // V praxi to znamenalo, že prvý týždeň v mesiaci karta hlásila samé nuly a
  // nazývala sa menom mesiaca, ktorý sa ešte nestal — porovnávať sa nedalo s
  // ničím. Uzavretý mesiac je celé číslo, ktoré niečo znamená; bežiaci mesiac
  // sa dopočíta vedľa ako priebeh, nie ako výsledok.
  const lievikMes = useMemo(() => {
    const mes = kotva.plny || dnesPraha().slice(0, 7);
    const zaMesiac = (mk: string) => {
      const dopyty = (data.leads || []).filter((l) => (l.date || "").slice(0, 7) === mk);
      const uvodne = pocetUvodnych(data.sessions.filter((s) => s.date.slice(0, 7) === mk));
      // Nový klient = tá istá definícia ako v lieviku (prišiel znova alebo
      // kúpil nad úvodný), bez vrátených. „Prvé sedenie v mesiaci" počítalo
      // aj ľudí, čo prišli raz na úvodný a zmizli — dvojica „12 dopytov ·
      // 14 nových" sa potom čítala ako konverzia 117 % (revízia 18. 8. 2026).
      const novi = Object.values(clients).filter((c) =>
        (c.firstSession || "").slice(0, 7) === mk && !c.vratenie && jeKlient(c, data.payments)).length;
      return { dopyty, uvodne, novi };
    };
    const u = zaMesiac(mes);
    const zdroje = new Map<string, number>();
    for (const l of u.dopyty) zdroje.set(l.source, (zdroje.get(l.source) || 0) + 1);
    // Bežiaci mesiac ako doplnok — nie ako hlavné číslo. Ukáže sa, len keď v
    // ňom už niečo je, nech prvý deň v mesiaci nesvieti riadok s nulami.
    const bezici = dnesPraha().slice(0, 7);
    const b = bezici > mes ? zaMesiac(bezici) : null;
    const priebeh = b && (b.dopyty.length || b.uvodne || b.novi)
      ? { mes: bezici, dopyty: b.dopyty.length, uvodne: b.uvodne, novi: b.novi }
      : null;
    return {
      mes, dopyty: u.dopyty.length, uvodne: u.uvodne, novi: u.novi,
      zdroje: [...zdroje.entries()].sort((a, b2) => b2[1] - a[1]),
      priebeh, kotva: kotva.den, bezDat: !kotva.plny,
    };
  }, [data, clients, kotva]);

  // Predikcia tržieb na najbližší mesiac — podľa Jerryho „to najdôležitejšie
  // číslo, aké appka počíta". Doteraz bola schovaná vo Financiách → Predikcia a
  // na dashboarde nebola vôbec.
  // Predikcia sa počíta RAZ a použijú ju dve dlaždice: odhad na ďalší mesiac
  // a „čaká sa ešte" v tržbách za bežiaci mesiac. Dve volania toho istého
  // modelu by sa raz rozišli v parametroch a nikto by si nevšimol prečo.
  const cashPredMes = useMemo(() => predictCash(data, clients, 2), [data, clients, kalendar]); // eslint-disable-line react-hooks/exhaustive-deps
  const trzbyOdhad = useMemo(() => {
    const cash = predictCash(data, clients, 1);
    return cash.months[0] || null;
    // `kalendar` je v závislostiach zámerne: objednané hodiny sa do predikcie
    // dostávajú modulovou cestou (nastavObjednaneZKalendara), takže bez tejto
    // závislosti by sa číslo prepočítalo až pri ďalšej zmene dát — teda niekedy.
  }, [data, clients, kalendar]);

  // All weeks (chronological) — the chart scrolls horizontally.
  const weekRows = useMemo(() => {
    const map: Record<string, { Jerry: number; Terezka: number; iny: number }> = {};
    for (const s of data.sessions) {
      const k = weekKey(s.date);
      const e = (map[k] ||= { Jerry: 0, Terezka: 0, iny: 0 });
      if (s.sessionTrainer === "Jerry") e.Jerry += s.duration / 60;
      else if (s.sessionTrainer === "Terezka") e.Terezka += s.duration / 60;
      // Matyáš odtrénoval 89 hodín (jan–aug 2025). Padali mimo grafu, hoci inde
      // v appke sa počítajú — pri „Obaja" tak chýbala celá jedna tretia osoba.
      else e.iny += s.duration / 60;
    }
    return Object.entries(map).sort((a, b) => a[0].localeCompare(b[0]));
  }, [data.sessions]);

  // Posledný týždeň býva useknutý: dáta z PTmindera končia v piatok, takže
  // sobota a nedeľa v ňom chýbajú. V grafe zostáva (aktuálna záťaž je zmyslom
  // tejto karty), ale z priemeru a z „najľahšieho týždňa" sa vyhadzuje — inak
  // by rozrobený týždeň vyhrával oboje a Ø by klesalo s každým importom.
  // Rezerva sa ťahá vždy — je to jeden z ôsmich prístrojov, nie voliteľná karta.
  const [btc, setBtc] = useState<{ czk: number | null; rateCzkPerBtc?: number | null; platby?: { klient: string | null; datum: string; sats: number; czk: number | null }[] } | null>(null);
  useEffect(() => {
    // `platby=1` navyše: z nich žije karta „Platby v bitcoine" v sekcii
    // Peniaze — kto, koľko, v satoshi aj v korunách, a čo tie satoshi za ten
    // čas spravili. Kurz sa berie z tej istej odpovede, aby sa zhodnotenie
    // rátalo proti rovnakému číslu ako v bitcoinovej appke.
    void fetchBtcReserve(true).then((r) => setBtc(r as never));
  }, []);
  // Skutočný stav účtu a hotovosti, zapísaný ručne v Peniaze → Cashflow.
  // Bez neho hovorila dlaždica Rezerva len o bitcoine — a to je časť majetku,
  // nie majetok. Runway sa neplánuje z jednej zásuvky.
  const [ucetStav, setUcetStav] = useState<{ suma: number; datum: string } | null>(null);
  const [hotovostStav, setHotovostStav] = useState<{ suma: number; datum: string } | null>(null);
  useEffect(() => {
    void fetchVzasSettings().then((st) => {
      const v = st["stav_penazi"] as { hotovost: number; fio?: number; datum: string } | undefined;
      if (v && typeof v.hotovost === "number") setHotovostStav({ suma: v.hotovost, datum: v.datum });
      // Účet z hlavičky výpisu; ručný zápis len ako náhrada za staré dáta.
      const fz = st["fio_zostatok"] as { suma: number; datum: string } | undefined;
      if (fz && typeof fz.suma === "number") setUcetStav({ suma: fz.suma, datum: fz.datum });
      else if (v && typeof v.fio === "number") setUcetStav({ suma: v.fio, datum: v.datum });
    });
  }, []);

  // ── Deväť prístrojov ───────────────────────────────────────────────────────
  // Výber a prahy stoja na rešerši (2026-08-07): Few (5–9 čísel, každé s
  // referenciou), Two-Brain (~15 000 posilňovní — zisk pred tržbou, churn,
  // dĺžka spolupráce), HFA 2025 (retencia), a štúdie o odmlčaní klientov
  // (14+ dní bez tréningu = šesťnásobná pravdepodobnosť odchodu, 48 % vs 8 %).
  //
  // Delia sa na dve pásma. „Ako to dopadlo" sú uzavreté čísla — už sa nedajú
  // ovplyvniť. „Čo sa chystá" sú predstihové: keď sa pokazia, na peniazoch to
  // ešte nevidno, ale už je rozhodnuté. Miešať ich do jednej mriežky znamená,
  // že sa nedá rozoznať, kde má ešte zmysel zasahovať.
  const pristroje = useMemo(() => {
    const mesiace = doPlnehoMesiaca(monthlyFinance(data), kotva, (m) => m.month);
    const cashRad = mesiace.slice(-12).map((m) => m.cash);
    const predchCash = mesiace.length > 1 ? mesiace[mesiace.length - 2].cash : null;

    // ── KOTVA: tržby za BEŽIACI mesiac (Jerry, 10. 8.) ──────────────────────
    //
    // Kotvou bol zisk za uzavretý mesiac — najdôležitejšie číslo v podniku,
    // ale také, s ktorým sa už nedá nič spraviť. Kokpit má ukazovať to, čo sa
    // ešte dá ovplyvniť, a platby chodia z PTmindera týždenne, takže tržba
    // rozbehnutého mesiaca je živá. Zisk zostáva — v tenkom riadku pod
    // prístrojmi, lebo náklady z banky prídu raz mesačne a živý zisk by bola
    // vymyslenina (9. 8. takto ukázal august ako 34 155 Kč).
    const dnesIso2 = dnesPraha();
    // „Čaká sa" = obnovy, ktorých termín padne do KONCA TOHTO mesiaca.
    //
    // Prvá verzia filtrovala perClient podľa `kedy === bežiaci mesiac` — a to
    // je vždy prázdne: mesačné kľúče predikcie začínajú mesiacom PO poslednom
    // mesiaci s platbami, takže bežiaci mesiac medzi nimi nikdy nie je a
    // obnova z 20. augusta sa účtuje septembru. Riadok „čaká sa ešte" sa tak
    // nikdy nezobrazil — tichá nula, presne ten druh chyby, čo nič nepovie.
    // `tyzdnov` je skutočná vzdialenosť obnovy v týždňoch, tak sa počíta z nej.
    const dniDoKonca = (() => {
      const t = new Date();
      return new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate() - t.getDate();
    })();
    // Kto sa do konca mesiaca chystá platiť. Zoznam a suma sú z JEDNÉHO
    // filtra — keby sa počítali zvlášť, raz by sa rozišli a klik by otvoril
    // iných ľudí, než z ktorých je poskladané číslo nad ním.
    const cakaSaKlienti = (cashPredMes?.perClient || []).filter((x) => x.tyzdnov * 7 <= dniDoKonca);
    const cakaSa = cakaSaKlienti.reduce((a, x) => a + x.suma * x.confidence, 0);
    // Klik na „čaká sa" otvorí tých ľudí (Jerry, 10. 8.): suma hovorí KOĽKO,
    // ale zavolať sa dá len konkrétnemu človeku. Zoradení podľa toho, kto má
    // obnovu najbližšie — to je poradie, v akom má zmysel ich obvolávať.
    const otvorCakajucich = () =>
      onNavigate("klienti", undefined, {
        skupina: {
          label: `Čaká sa platba do konca ${monthLabel(stats.beziaciMk)}`,
          mena: [...cakaSaKlienti].sort((a, b) => a.tyzdnov - b.tyzdnov).map((x) => x.name),
        },
        nonce: Date.now(),
      });
    const kotvaP: Pristroj = {
      id: "trzbyTeraz",
      label: "Tržby tento mesiac",
      hodnota: fmtCZK(stats.beziaciCash),
      podnadpis: `${monthLabel(stats.beziaciMk)} · k ${Number(dnesIso2.slice(8, 10))}. dňu`,
      pasmo: "ok",
      poznamka: cakaSa > 0 ? `čaká sa ešte ~${fmtCZK(cakaSa)} od ${cakaSaKlienti.length} klientov` : undefined,
      poznamkaKam: cakaSaKlienti.length ? () => otvorCakajucich() : undefined,
      vysvetlenie: "Peniaze, ktoré v tomto mesiaci UŽ prišli (účet + hotovosť + BTC) — aktualizuje sa s každou zapísanou platbou, takže sa dá sledovať priebežne. Pruh ukazuje, kam to smeruje: kde je dnes a kde bude, ak dobehnú aj očakávané obnovy. Zisk sa takto ukázať nedá — náklady chodia z banky raz mesačne a rozbehnutý mesiac by vyzeral ako rekordný. Uzavretý mesiac je v riadku pod prístrojmi.",
      seria: cashRad,
      kotva: cakaSa > 0
        ? { hodnota: stats.beziaciCash, ciel: stats.beziaciCash + cakaSa }
        : undefined,
      // Druhý pohľad (Jerry, 10. 8.): očakávané tržby chcel veľké, nie malým
      // písmom pod pruhom. Prepínač namiesto druhej dlaždice — je to to isté
      // číslo z druhej strany.
      prepinac: cakaSa > 0
        ? {
            label: "Očakávané",
            hodnota: `~${fmtCZK(stats.beziaciCash + cakaSa)}`,
            podnadpis: `${monthLabel(stats.beziaciMk)} · tento mesiac, ak dobehnú obnovy`,
            poznamka: `prišlo ${fmtCZK(stats.beziaciCash)} · čaká sa ~${fmtCZK(cakaSa)} od ${cakaSaKlienti.length} klientov`,
            poznamkaKam: cakaSaKlienti.length ? () => otvorCakajucich() : undefined,
          }
        : undefined,
      kam: () => onNavigate("vzas", "trzby"),
    };

    // ── ČO UŽ DOPADLO ────────────────────────────────────────────────────────
    const vysledok: Pristroj[] = [];

    // ODCHODY sa z Kokpitu vypustili (Jerry, 10. 8.): „neviem, čo mám z toho,
    // že viem, koľko ľudí odchádza." Je to zaostávajúci ukazovateľ — kým ho
    // uvidíš, rozhodnutie, ktoré ho spôsobilo, je tri mesiace staré. Žije
    // ďalej v Klienti → Fluktuácia a vo Výsledkoch, kde znie otázka „zabralo
    // to, čo sme zmenili?".
    const cisty = toky.prisloMes - toky.odisloMes;
    vysledok.push({
      id: "klienti",
      // Pri filtri trénera je to počet JEHO klientov — bez mena sa 32 čítalo
      // ako rozpor so zoznamom všetkých.
      label: trainer === "all" ? "Aktívni klienti" : `Aktívni klienti · ${trainer}`,
      hodnota: String(stats.active),
      podnadpis: `čistý rast ${cisty >= 0 ? "+" : ""}${cisty.toFixed(1).replace(".", ",")} / mes. · Ø ${toky.prisloMes.toFixed(1).replace(".", ",")} nových`,
      pasmo: cisty < -0.5 ? "zle" : cisty < 0 ? "pozor" : "ok",
      poznamka: cisty < 0 ? "odchádza viac, než prichádza" : undefined,
      vysvetlenie: "Počet aktívnych klientov a priemerný čistý rast za mesiac (prišlo mínus odišlo). Samotný počet je márnivé číslo — dôležitý je smer. Klesajúci čistý rast sa v tržbách prejaví až o dva-tri mesiace neskôr.",
      kam: () => onNavigate("klienti", "klienti"),
    });

    // Posledný týždeň v dátach býva useknutý — PTminder končí v piatok, takže
    // sobota a nedeľa v ňom chýbajú. Prístroj hlásil „37 h, pod zónou" za tri
    // odtrénované dni. Berie sa preto posledný CELÝ týždeň.
    const hodinyTyzdna = (r: (typeof weekRows)[number]) =>
      trainer === "all" ? r[1].Jerry + r[1].Terezka + r[1].iny : trainer === "Jerry" ? r[1].Jerry : r[1].Terezka;
    const useknuty = !!kotva.den && new Date(`${kotva.den}T00:00:00Z`).getUTCDay() !== 0;
    const uplne = useknuty ? weekRows.slice(0, -1) : weekRows;
    const poslTyzden = uplne[uplne.length - 1];
    const h = poslTyzden ? hodinyTyzdna(poslTyzden) : 0;
    // TENTO týždeň z kalendára, nie minulý z PTmindera (Jerry, 10. 8.).
    //
    // Prístroj hovoril, koľko sa odtrénovalo v poslednom UZAVRETOM týždni —
    // číslo pravdivé, ale mŕtve: s minulým týždňom sa už nedá nič spraviť.
    // Kalendár vie, čo je nachystané na tento, a to je vec, do ktorej sa dá
    // ešte zasiahnuť. Porovnanie s minulým týždňom (tiež z kalendára, aby sa
    // porovnávalo rovnaké s rovnakým) hovorí, ktorým smerom to ide.
    const pondelok = (d: Date) => {
      const x = new Date(d);
      x.setHours(0, 0, 0, 0);
      x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
      return x;
    };
    const tenPondelok = pondelok(new Date());
    const minPondelok = new Date(tenPondelok.getTime() - 7 * 86400000);
    const hodinyZKal = (od: Date, do_: Date) =>
      kalendar
        .filter((u) => (u.typ === "trening" || u.typ === "uvodny") && matchT(u.trener))
        .filter((u) => {
          const t = Date.parse(u.zaciatok);
          return t >= od.getTime() && t < do_.getTime();
        })
        .reduce((a, u) => {
          const min = (Date.parse(u.koniec) - Date.parse(u.zaciatok)) / 60000;
          // Udalosť bez konca (alebo s nezmyselnou dĺžkou) sa počíta ako hodina —
          // v kalendári stojí jeden tréning za jeden riadok.
          return a + (min > 5 && min < 300 ? min / 60 : 1);
        }, 0);
    // NEZARADENÉ SA NEZAPOČÍTAJÚ, ALE MUSIA SA PRIZNAŤ.
    //
    // 14. 9. 2026: Terezke dlaždica ukázala minulý týždeň 23 h, PTminder aj
    // kalendár 25. Chýbali „Kalva" (záskok za Jerryho — mapovanie mien je per
    // tréner, u Jerryho zaradený je, u nej nie) a nová „Monika Schnowalderová".
    // Hádať, že nezaradená udalosť je tréning, sa nesmie (v tom istom týždni
    // stál aj „Trening" bez klienta, ktorý v PTminderi nie je) — ale ticho ich
    // vynechať tvrdí, že tréning neexistuje. Preto sa ukáže počet a preklik
    // vedie do kalendára, kde sa jedným klikom zaradia.
    const nezaradeneZKal = (od: Date, do_: Date) =>
      kalendar.filter((u) => !u.typ && matchT(u.trener)).filter((u) => {
        const t = Date.parse(u.zaciatok);
        return t >= od.getTime() && t < do_.getTime();
      }).length;
    const hTento = hodinyZKal(tenPondelok, new Date(tenPondelok.getTime() + 7 * 86400000));
    const hMinuly = hodinyZKal(minPondelok, tenPondelok);
    const nezTento = nezaradeneZKal(tenPondelok, new Date(tenPondelok.getTime() + 7 * 86400000));
    const nezMinuly = nezaradeneZKal(minPondelok, tenPondelok);
    const nezText = (n: number) => `${n} ${n === 1 ? "nezaradená udalosť" : n < 5 ? "nezaradené udalosti" : "nezaradených udalostí"}`;
    const maKal = kalendar.length > 0;
    // Bez kalendára zostáva pôvodné číslo z PTmindera — appka bez pripojeného
    // kalendára nesmie stratiť prístroj, len ukáže to, čo vie.
    const hZobraz = maKal ? hTento : h;
    const zmenaTyzdna = maKal && hMinuly > 0 ? ((hTento - hMinuly) / hMinuly) * 100 : null;
    // Bezici tyzden patri medzi 'ako to ide', nie medzi 'co sa chysta':
    // je to teraz, nie vyhlad (Jerry, 10. 8.).
    vysledok.push({
      id: "hodiny",
      label: "Hodiny / týždeň",
      hodnota: `${hZobraz.toFixed(0)} h`,
      podnadpis: maKal
        ? `tento týždeň · nachystané v kalendári${nezTento ? ` · +${nezTento} nezaradené (nezapočítané)` : ""}`
        : poslTyzden ? `týž. ${weekLabel(poslTyzden[0])} · odtrénované` : undefined,
      pasmo: hZobraz === 0 ? "nevie" : hZobraz < zonaLo ? "pozor" : hZobraz > zonaHi ? "zle" : "ok",
      poznamka: hZobraz === 0 ? undefined
        : zmenaTyzdna !== null
          ? `${zmenaTyzdna >= 0 ? "+" : ""}${zmenaTyzdna.toFixed(0)} % oproti minulému týždňu (${hMinuly.toFixed(0)} h${nezMinuly ? ` + ${nezText(nezMinuly)}` : ""})`
          : hZobraz > zonaHi ? "nad zónou — riziko vyhorenia" : hZobraz < zonaLo ? "pod zónou" : `zóna ${zonaLo}–${zonaHi} h`,
      vysvetlenie: `Koľko hodín je na TENTO týždeň nachystaných v Google Kalendári — vrátane toho, čo sa už odtrénovalo. Počítajú sa len udalosti zaradené ako tréning alebo úvodný; udalosť s novým menom (nový klient, záskok za druhého trénera) je nezaradená, kým ju v Kalendári nezaradíš — dlaždica ju nezapočíta, ale napíše, koľko ich je. Porovnanie je s minulým týždňom z toho istého zdroja, aby sa porovnávalo rovnaké s rovnakým. Zdravá zóna je ${ZONE_LO}–${ZONE_HI} h na trénera; pri „Obaja“ sa zdvojnásobuje, lebo dlaždica sčítava oboch. Keď kalendár pripojený nie je, ukazuje sa posledný uzavretý týždeň z dát. Krivka pod číslom je história odtrénovaných týždňov.`,
      seria: uplne.slice(-12).map(hodinyTyzdna),
      kam: () => onNavigate("kalendar"),
    });

    // ── ČO SA CHYSTÁ ─────────────────────────────────────────────────────────
    const varovne: Pristroj[] = [];

    const odhad = trzbyOdhad?.expected ?? null;
    const beRef = zisk?.be ?? null;
    varovne.push({
      id: "odhad",
      // TOTO JE BUDÚCI MESIAC, nie ten bežiaci hore. Karta „Tržby tento mesiac"
      // (prepínač Očakávané) = prišlo + čaká sa za BEŽIACI mesiac; toto je
      // projekcia na ĎALŠÍ mesiac z balíčkov a kalendára. Jerry, 9. 9. 2026:
      // „mätúce, 2× odhad a každé iné číslo" — mesiac bol len v podnadpise
      // malým písmom, preto ide „budúci mesiac" priamo do názvu.
      label: "Odhad tržieb — budúci mesiac",
      hodnota: odhad === null ? "—" : fmtCZK(odhad),
      podnadpis: trzbyOdhad ? `${monthLabel(trzbyOdhad.month)} · projekcia z balíčkov a kalendára` : undefined,
      pasmo: odhad === null || beRef === null ? "nevie" : odhad < beRef ? "zle" : odhad < beRef * 1.2 ? "pozor" : "ok",
      poznamka: odhad !== null && beRef !== null && odhad < beRef ? "pod break-even" : "z rozchodených balíčkov",
      vysvetlenie: "Koľko peňazí príde BUDÚCI mesiac podľa zostatkov balíčkov a tempa klientov — vrátane toho, čo je objednané v Google Kalendári. Kto má dohodnutý termín, počíta sa ako aktívny, aj keď ho história odpísala. Porovnáva sa s break-evenom: odhad pod ním znamená stratový mesiac, ak sa nič nepredá. POZOR, nie je to to isté ako karta Tržby tento mesiac / Očakávané hore: tá je za BEŽIACI mesiac a skladá sa z peňazí, čo už prišli, plus obnov, ktoré ešte majú doraziť — preto býva vyššia. Táto je konzervatívna projekcia na mesiac, ktorý sa ešte nezačal.",
      kam: () => onNavigate("vzas", "predikcia"),
    });

    // Odmlčaní klienti — najdrahšie číslo v appke. 14 dní nie je náhodné:
    // klient bez tréningu 14+ dní odchádza šesťkrát častejšie (48 % vs 8 %).
    // Meria sa PODIELOM z aktívnych, nie počtom — pri 20 klientoch je päť
    // odmlčaných katastrofa, pri 60 bežný týždeň.
    //
    // Kalendár má právo veta: kto má dohodnutý budúci termín, nie je odmlčaný
    // — je na dovolenke, po operácii, alebo len platí obmesiac. Toto bývala
    // samostatná karta „Odpísaní, ale majú termín" v Kalendári a s touto
    // dlaždicou sa prekrývala do protirečenia: jedna kázala volať, druhá
    // vedľa hovorila „netreba, príde v pondelok". Jedna otázka, jedna karta.
    // Definícia je v compute.ts — tú istú používa Jarvisov kontext. Kým žila
    // len tu, dlaždica hlásila 3 a Jarvis na tú istú otázku 9.
    const ohrozeni = odmlcaniKlienti(clients, kalendar, { trener: (t) => matchT(t || ""), zmeny: kalZmeny });
    // Menovateľ = TÁ ISTÁ skupina, z ktorej sa dá odmlčať: aktívni so
    // segmentom Anchor/Stabilný u zvoleného trénera. Predtým sa delilo
    // všetkými okrem neaktívnych (aj Pauza, aj Sporadickí) — percento bolo
    // systematicky nižšie a prahy 15/25 % sa nedali dosiahnuť.
    const zaklad = Object.values(clients).filter((c) =>
      c.status === "Aktívny" && (c.segment === "Anchor" || c.segment === "Stabilný") && matchT(c.primaryTrainer || "")).length;
    const podiel = zaklad > 0 ? (ohrozeni.length / zaklad) * 100 : 0;
    varovne.push({
      id: "ohrozeni",
      label: "Odmlčaní",
      hodnota: String(ohrozeni.length),
      podnadpis: ohrozeni.length ? `${podiel.toFixed(0)} % stálych · 14+ dní` : "nikto sa neodmlčal",
      pasmo: !ohrozeni.length ? "ok" : podiel > 25 ? "zle" : podiel > 15 ? "pozor" : "ok",
      poznamka: ohrozeni.length ? ohrozeni.slice(0, 2).map((c) => c.meno.split(" ")[0]).join(", ") + (ohrozeni.length > 2 ? ` +${ohrozeni.length - 2}` : "") : undefined,
      dobreHore: false,
      vysvetlenie: "Pravidelní klienti (Anchor alebo Stabilný), ktorí 14 a viac dní netrénovali A nemajú v Google Kalendári žiadny budúci termín. Kto termín má, sa neráta — je na dovolenke či po operácii, nie na odchode. Hranica 14 dní nie je odhad: klient, ktorý toľko vynechá, odchádza zhruba šesťkrát častejšie než ten, čo chodí (48 % vs 8 %). Zdravé je do 15 % aktívnych, nad 25 % je to poplach. Kým je odmlčaný, dá sa ešte získať späť — potom už len ťažko. Klik otvorí zoznam presne týchto ľudí.",
      // Klik otvorí Klientov LEN s týmito ľuďmi. Doviesť na zoznam všetkých a
      // nechať človeka hľadať tých jedenásť je presne tá práca, ktorú mala
      // dlaždica ušetriť.
      kam: ohrozeni.length
        ? () => onNavigate("klienti", undefined, { skupina: { label: "Odmlčaní 14+ dní", mena: ohrozeni.map((c) => c.meno) }, nonce: Date.now() })
        : () => onNavigate("klienti", "klienti"),
    });

    const dopytyRad = (() => {
      const m: Record<string, number> = {};
      for (const l of data.leads || []) {
        const k = (l.date || "").slice(0, 7);
        if (k) m[k] = (m[k] || 0) + 1;
      }
      return Object.entries(m).sort((a, b) => a[0].localeCompare(b[0])).filter(([k]) => k <= (kotva.plny || "9999")).slice(-12).map(([, v]) => v);
    })();
    const priemDopyty = dopytyRad.length > 3 ? dopytyRad.slice(0, -1).reduce((a, b) => a + b, 0) / (dopytyRad.length - 1) : null;
    varovne.push({
      id: "dopyty",
      label: "Dopyty",
      hodnota: String(lievikMes.dopyty),
      // „nových KLIENTOV", nie „z nich": noví nie sú podmnožina dopytov —
      // referencia bez zapísaného dopytu je nový klient s nulou v dopytoch.
      // Revízia 19. 8.: 02/2026 malo 2 dopyty a 4 nových a čítalo sa to ako
      // 200 % konverzia.
      podnadpis: `${monthLabel(lievikMes.mes)} · ${lievikMes.novi} ${Sk.tvar(lievikMes.novi, "nový klient", "noví klienti", "nových klientov")}`,
      pasmo: priemDopyty === null ? "nevie" : lievikMes.dopyty < priemDopyty * 0.5 ? "zle" : lievikMes.dopyty < priemDopyty * 0.8 ? "pozor" : "ok",
      poznamka: priemDopyty === null ? undefined : `Ø ${priemDopyty.toFixed(1).replace(".", ",")} / mes.`,
      vysvetlenie: "Nové dopyty za posledný uzavretý mesiac a vedľa toho počet nových klientov toho istého mesiaca — POZOR, nie je to podmnožina dopytov: klient z referencie často žiadny zapísaný dopyt nemá, takže nových môže byť viac než dopytov. Dopyty predbiehajú tržby o dva až tri mesiace — keď klesnú, na peniazoch to ešte nevidno, ale už je rozhodnuté.",
      seria: dopytyRad,
      kam: () => onNavigate("marketing", "lievik"),
    });

    // Rezerva sa delí PRIEMERNÝM break-evenom za pol roka, nie tým z posledného
    // mesiaca. Júl mal break-even o tretinu vyšší než zvyčajne (výplaty za
    // rekordný mesiac), takže rezerva vychádzala na 0,9 mesiaca namiesto 1,2 —
    // runway sa neplánuje podľa najdrahšieho mesiaca.
    // Rezerva = VŠETKO, čo firma má: účet + hotovosť + bitcoin. Kým nie je
    // zapísaný stav účtu a hotovosti, ostáva len bitcoin a dlaždica to povie —
    // inak by tvrdila, že firma vydrží mesiac, hoci má na účte ďalších sto tisíc.
    // Riadok „9 klientov platí v BTC · 42 % tržieb" je preč (Jerry, 11. 8.).
    // Miešal dve okná v jednej vete: klientov rátal za posledný ROK, percentá
    // za posledný uzavretý MESIAC — takže dve čísla vedľa seba hovorili
    // o dvoch rôznych obdobiach a nedalo sa z nich nič usúdiť. Celá téma má
    // teraz vlastnú kartu „Platby v bitcoine" v sekcii Peniaze, kde je každé
    // číslo pri svojom období.
    const r = spocitajRezervu({ btcCzk: btc?.czk ?? null, ucet: ucetStav, hotovost: hotovostStav, rezervnyUcet: stavRezervnehoUctu(data.rezervaPrevody || []), bePriem: zisk?.bePriem ?? null });
    const majetok = r.majetok;
    const mesRez = r.mesiace;
    const chyba = chybaDoCiela(r);
    varovne.push({
      id: "rezerva",
      label: "Rezerva",
      hodnota: mesRez === null ? "—" : `${mesRez.toFixed(1).replace(".", ",")} mes.`,
      // Vek ručného stavu patrí na dlaždicu: BTC je živé, ale účet
      // a hotovosť sú z ručného zápisu — 27. 8. 2026 tam ticho sedel stav
      // z 8. 8. a číslo sa tvárilo ako dnešné. Prístroj kŕmený starým
      // senzorom to musí povedať sám, nie až po rozkliknutí.
      podnadpis: majetok === null ? "načítava sa"
        : r.datumStavu ? `${fmtCZK(majetok)} — účet a hotovosť z ${new Date(r.datumStavu).toLocaleDateString("sk-SK", { day: "numeric", month: "numeric" })}, BTC živé`
        : `${fmtCZK(majetok)} — zatiaľ len BTC`,
      pasmo: mesRez === null ? "nevie" : mesRez < 1 ? "zle" : mesRez < 3 ? "pozor" : "ok",
      // Číslo bez akcie je len číslo: „1,2 mesiaca" nepovie, čo s tým.
      // Koruny do cieľa áno — a sú spočítané tu, nie v hlave (rezerva.ts).
      poznamka: mesRez !== null && mesRez < CIEL_MESIACOV
        ? (chyba === null ? `cieľ sú ${CIEL_MESIACOV} mesiace` : `do ${CIEL_MESIACOV} mesiacov chýba ${fmtCZK(chyba)}`)
        : undefined,
      vysvetlenie: "Koľko mesiacov by firma ustála bez jedinej tržby — všetko, čo má (účet + hotovosť + bitcoin), delené priemerným break-evenom za pol roka. Účet sa berie z hlavičky posledného bankového výpisu (obnoví sa každým stiahnutím z banky); ručne sa zapisuje už len hotovosť v Peniaze → Cashflow, karta „Kde tie peniaze sú“. Dátum v podnadpise je najstarší z tých dvoch — rezerva je len taká čerstvá ako on. Tvoj cieľ „120 000 Kč+“ je v korunách; toto je to isté prepočítané na čas, čo je jediné, čo v zlom mesiaci rozhoduje.",
      kam: () => onNavigate("vzas", "cashflow"),
    });

    // Tenký riadok pod prístrojmi: uzavretý mesiac. Nie dlaždica — je to
    // vysvedčenie, nie prístroj.
    const uzavrety = zisk
      ? { mesiac: monthLabel(zisk.mesiac), zisk: zisk.v, trzby: zisk.prijmy, be: zisk.be }
      : null;
    return { kotva: kotvaP, vysledok, varovne, uzavrety };
  }, [data, clients, stats, zisk, trzbyOdhad, toky, lievikMes, weekRows, btc, ucetStav, hotovostStav, kotva, trainer, zonaLo, zonaHi, onNavigate]); // eslint-disable-line react-hooks/exhaustive-deps

  // Čerstvosť dát. Tichý dashboard nad tri týždne starým exportom vyzerá presne
  // ako tichý dashboard nad dobrými dátami — a to je najhorší možný stav
  // prístroja. Preto je zastaranosť sama o sebe výstraha.
  const cerstvost = useMemo(() => {
    if (!kotva.den) return { text: "—", zastarane: true };
    const dni = (Date.now() - Date.parse(kotva.den)) / 86400000;
    return { text: fmtDMY(kotva.den), zastarane: dni > PRAH_ZASTARANIA };
  }, [kotva]);

  // Snapshot pre „čo sa zmenilo od minule". Ukladajú sa len holé čísla, nie
  // celý stav — porovnáva sa to, čo sa dá vyjadriť jednou vetou.
  const snapHodnoty = useMemo(
    () => ({ trzby: stats.monthCash, klienti: stats.active, dopyty: lievikMes.dopyty, novi: lievikMes.novi, zisk: zisk?.v ?? 0 }),
    [stats.monthCash, stats.active, lievikMes.dopyty, lievikMes.novi, zisk],
  );
  const odMinule = useZmenyOdMinule(snapHodnoty, !!stats.lastMonth, trainer);
  const zmeny = useMemo<Zmena[]>(() => {
    if (!odMinule) return [];
    const p = odMinule.predtym;
    const out: Zmena[] = [];
    const pridaj = (kluc: string, label: string, fmt: (n: number) => string, dobreHore = true) => {
      const z = p[kluc];
      const na = snapHodnoty[kluc as keyof typeof snapHodnoty];
      if (typeof z === "number" && typeof na === "number" && z !== na) out.push({ label, z, na, fmt, dobreHore });
    };
    pridaj("trzby", "tržby", (n) => fmtCZK(Math.abs(n)));
    pridaj("klienti", "klienti", (n) => String(Math.abs(n)));
    pridaj("dopyty", "dopyty", (n) => String(Math.abs(n)));
    pridaj("novi", "noví", (n) => String(Math.abs(n)));
    return out;
  }, [odMinule, snapHodnoty]);

  const poslednyTyzdenNeuplny = useMemo(
    () => !!kotva.den && new Date(`${kotva.den}T00:00:00Z`).getUTCDay() !== 0,
    [kotva],
  );

  // Filter obdobia platí aj na týždenné grafy. Bez toho sa na Vyťažení — a to
  // je teraz prvá sekcia — dal filter prepnúť a nezmenilo sa nič, čo z neho
  // robilo ozdobu. Týždeň patrí do okna podľa mesiaca, v ktorom začína.
  const okno = useMemo(
    () => hraniceObdobia(obdobie, kotva.plny || dnesPraha().slice(0, 7)),
    [obdobie, kotva.plny],
  );
  const vOkne = (mk: string) => mk >= okno.od && mk <= okno.do_;

  /**
   * Horná hranica TÝŽDENNÝCH grafov — deň, nie mesiac.
   *
   * Jerry, 23. 9. 2026: „prečo zelené pásmo končí určitým týždňom a prečo
   * ukazuje, že som nad zónou nebol ani raz, keď som minulý týždeň urobil
   * 36 hodín?" Lebo `okno` sa ráta z poslednej KOTVY MESIACA (posledný plný
   * mesiac = august), a september tak z grafu aj zo zón vypadol celý. Na osi
   * zostal skok 31. 8. → 21. 9. (predpoveď z kalendára) a dva hotové
   * septembrové týždne — vrátane toho 36-hodinového — nikde.
   *
   * Pravidlo „graf končí posledným plným mesiacom" platí pre MESAČNÉ grafy.
   * Uzavretý týždeň v neuzavretom mesiaci je uzavretý údaj a patrí dnu;
   * hranicou je deň, po ktorý siahajú dáta (`kotva.den`).
   */
  const koniecTyzdnov = useMemo(() => {
    const poslednyDenMesiaca = `${okno.do_}-31`;
    if (!kotva.den) return poslednyDenMesiaca;
    // Historické obdobie (2025, konkrétny kvartál) sa kotvou neposúva.
    return okno.do_ >= kotva.den.slice(0, 7) || okno.do_ >= (kotva.plny || "")
      ? kotva.den
      : poslednyDenMesiaca;
  }, [okno.do_, kotva.den, kotva.plny]);

  const oknoTyzdnov = useMemo(
    () => weekRows.filter(([k]) => k.slice(0, 7) >= okno.od && k <= koniecTyzdnov),
    [weekRows, okno, koniecTyzdnov], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const weeklyHours = useMemo(() => {
    const maIneho = oknoTyzdnov.some(([, v]) => v.iny > 0);
    const series = trainer === "all"
      ? [
          { name: "Jerry", color: C.accent },
          { name: "Terezka", color: C.accentLight },
          ...(maIneho ? [{ name: "Matyáš", color: C.textDim }] : []),
        ]
      : [{ name: trainer, color: C.accent }];
    const skutocne = oknoTyzdnov.map(([k, v]) => ({
      label: weekLabel(k),
      values: trainer === "all"
        ? (maIneho ? [v.Jerry, v.Terezka, v.iny] : [v.Jerry, v.Terezka])
        : [trainer === "Jerry" ? v.Jerry : v.Terezka],
    }));

    /**
     * Jeden stĺpec navyše: kam smeruje TENTO týždeň.
     *
     * Posledný skutočný stĺpec je rozrobený — ukazuje len to, čo sa do dnešného
     * dňa stihlo odtrénovať, takže v pondelok vyzerá týždeň ako katastrofa.
     * Kalendár pozná celý týždeň vrátane zvyšku, a to je to jediné číslo, ktoré
     * v stredu naozaj niečo hovorí.
     *
     * Je to ODHAD, preto ⌁ a nie ďalší rovnocenný stĺpec: do priemeru, maxima
     * ani minima nevstupuje — tie počítajú s odtrénovaným, nie s objednaným.
     */
    const p2 = (n: number) => String(n).padStart(2, "0");
    const dnesD = new Date();
    dnesD.setHours(0, 0, 0, 0);
    dnesD.setDate(dnesD.getDate() - ((dnesD.getDay() + 6) % 7)); // pondelok
    const pondelokIso = `${dnesD.getFullYear()}-${p2(dnesD.getMonth() + 1)}-${p2(dnesD.getDate())}`;
    // Nedeľa z pondelka po dňoch — cez `toISOString` by miestna polnoc
    // spadla na sobotu a nedeľné tréningy by z týždňa vypadli.
    const koniecIso = posunDen(pondelokIso, 6);

    const tyz = { Jerry: 0, Terezka: 0, iny: 0 };
    let maKalendar = false;
    for (const u of kalendar) {
      if (u.typ === "sukromne" || u.typ === "netrening" || u.typ === "guillermo") continue;
      const d = u.zaciatok.slice(0, 10);
      if (d < pondelokIso || d > koniecIso) continue;
      maKalendar = true;
      const h = (Date.parse(`${u.koniec}:00Z`) - Date.parse(`${u.zaciatok}:00Z`)) / 3600000;
      if (u.trener === "Jerry") tyz.Jerry += h;
      else if (u.trener === "Terezka") tyz.Terezka += h;
      else tyz.iny += h;
    }

    const odhad = maKalendar
      ? [{
          label: `${weekLabel(pondelokIso)} ⌁`,
          forecast: true,
          values: trainer === "all"
            ? (maIneho ? [tyz.Jerry, tyz.Terezka, tyz.iny] : [tyz.Jerry, tyz.Terezka])
            : [trainer === "Jerry" ? tyz.Jerry : tyz.Terezka],
        }]
      : [];

    return { series, data: [...skutocne, ...odhad], odhadov: odhad.length };
  }, [oknoTyzdnov, trainer, kalendar]);

  // Ø / max / min weekly hours (basis follows the trainer pill: "all" = PSB total per week).
  /**
   * Ø, najťažší a najľahší týždeň — z TOHO ISTÉHO okna ako graf a zóny.
   *
   * Dovtedy sa rátali z celej histórie (`weekRows`), takže na jednej karte
   * stáli tri rôzne obdobia: graf a zóny za zvolené obdobie, priemer za 87
   * týždňov a „Max 36h · 14.9." ukazoval na týždeň, ktorý v grafe ani nebol.
   * Dve miesta, dve pravdy — appka má na to vlastné pravidlo.
   */
  const weekStats = useMemo(() => {
    const zdroj = poslednyTyzdenNeuplny ? oknoTyzdnov.slice(0, -1) : oknoTyzdnov;
    const hodiny = ([, v]: (typeof oknoTyzdnov)[number]) =>
      trainer === "all" ? v.Jerry + v.Terezka + v.iny : trainer === "Jerry" ? v.Jerry : v.Terezka;
    const pts = zdroj
      .map((r) => ({ label: weekLabel(r[0]), h: hodiny(r) }))
      .filter((p) => p.h > 0);
    if (!pts.length) return null;
    let max = pts[0], min = pts[0];
    for (const p of pts) {
      if (p.h > max.h) max = p;
      if (p.h < min.h) min = p;
    }
    // Priemer z tej istej funkcie ako Tréningy → Prehľad.
    const { avg, n } = priemerZUplnychObdobi(oknoTyzdnov.map(hodiny), poslednyTyzdenNeuplny);
    return { avg, max, min, n };
  }, [oknoTyzdnov, trainer, poslednyTyzdenNeuplny]);

  // Priemerné týždenné hodiny každého trénera zvlášť — počíta sa len z týždňov,
  // v ktorých daný tréner naozaj trénoval, inak by dovolenka jedného stiahla
  // priemer druhého.
  const podlaTrenera = useMemo(() => {
    const out = { Jerry: 0, Terezka: 0 } as Record<string, number>;
    for (const t of ["Jerry", "Terezka"] as const) {
      const h = weekRows.map(([, v]) => v[t]).filter((x) => x > 0);
      out[t] = h.length ? h.reduce((a, b) => a + b, 0) / h.length : 0;
    }
    return out;
  }, [weekRows]);

  // Kliknutie na kartu trénera prepne globálny filter — je to najrýchlejšia
  // cesta z „koľko kto odrobil" na „a čo z toho vyplýva".
  const setTrainerLocal = (t: string) => onTrainer(t);

  // How many trainer-weeks landed in / below / above the healthy zone.
  const zones = useMemo(() => {
    let zdrava = 0, pod = 0, nad = 0;
    const trainers = trainer === "all" ? (["Jerry", "Terezka"] as const) : [trainer];
    for (const [, v] of oknoTyzdnov) {
      for (const t of trainers) {
        const h = (v as Record<string, number>)[t];
        if (!h) continue;
        if (h >= ZONE_LO && h <= ZONE_HI) zdrava++;
        else if (h < ZONE_LO) pod++;
        else nad++;
      }
    }
    return { zdrava, pod, nad, total: zdrava + pod + nad };
  }, [oknoTyzdnov, trainer]);

  // Value of a month in the chosen earnings mode. "prijate" (cash) is studio-level
  // (payments aren't attributed to a trainer), so it ignores the trainer pill.
  const monthVal = (m: FinanceMonth) =>
    earnMode === "prijate" ? m.cash : trainer === "all" ? m.revenue : m.byTrainer[trainer]?.revenue || 0;

  const earnings = useMemo(() => {
    // Po posledný plný mesiac — rozrobený mesiac kreslil stĺpec pri zemi
    // a graf hlásil prepad. Predpoveď za ním nasleduje ako samostatný stĺpec.
    const months = doPlnehoMesiaca(monthlyFinance(data), kotva, (m) => m.month).filter((m) => vOkne(m.month));
    const bars: { label: string; value: number; forecast?: boolean }[] = months.map((m) => ({ label: monthLabel(m.month), value: monthVal(m) }));
    // Predpoveď dáva zmysel len vtedy, keď okno siaha po súčasnosť. Pri pohľade
    // na rok 2025 by stĺpec „august 2026" visel vo vzduchu.
    const doSucasnosti = okno.do_ >= (kotva.plny || "0000-00");
    if (!doSucasnosti) return bars;
    const pred = predictEarnings(data, clients, { excludeSpecial: false });
    const next2 = pred.months.slice(0, 1);
    if (earnMode === "prijate") {
      // Tržby chodia, keď niekomu skončí členstvo a kúpi si ďalšie — nie
      // rovnomerne. Priemer posledných mesiacov to rozmazal na plocho.
      // Jeden mesiac dopredu, nie dva — rovnako ako na obrazovke Predikcia.
      // Druhý stĺpec bol z väčšej časti dohad o obnovách, ktoré sa ešte nestali.
      const cash = predictCash(data, clients, 1);
      for (const cm of cash.months) bars.push({ label: monthLabel(cm.month), value: cm.expected, forecast: true });
    } else if (trainer === "all") {
      // Vyfakturované forecast = run-rate model (only for both trainers combined).
      for (const pm of next2) bars.push({ label: monthLabel(pm.month), value: Math.round(pm.guaranteed + pm.expected), forecast: true });
    }
    return bars;
  }, [data, clients, trainer, earnMode, kotva, okno, objednaneVerzia()]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ø / max / min monthly earnings over ACTUAL months (forecast excluded), following the trainer pill + mode.
  // Len plné mesiace: rozrobený mesiac bol vždy „min" a kazil aj priemer.
  const earningStats = useMemo(() => {
    // Ø / max / min musia platiť pre to isté okno ako stĺpce nad nimi — inak
    // by graf ukazoval rok 2025 a priemer pod ním celú históriu.
    const pts = doPlnehoMesiaca(monthlyFinance(data), kotva, (m) => m.month)
      .filter((m) => vOkne(m.month))
      .map((m) => ({ key: m.month, label: monthLabel(m.month), v: monthVal(m) }))
      .filter((p) => p.v > 0);
    if (!pts.length) return null;
    let max = pts[0], min = pts[0];
    let sum = 0;
    for (const p of pts) {
      sum += p.v;
      if (p.v > max.v) max = p;
      if (p.v < min.v) min = p;
    }
    return { avg: sum / pts.length, max, min, n: pts.length };
  }, [data, trainer, earnMode, kotva, okno]); // eslint-disable-line react-hooks/exhaustive-deps

  const sixMPhases = useMemo(() => {
    const f = sixM.filter((c) => matchT(c.primaryTrainer));
    const n = (p: string) => f.filter((c) => c.phase === p).length;
    return { total: f.length, data: [
      { label: "Obnova (1–6)", value: n("Obnova"), color: C.green },
      { label: "Integrácia (7–18)", value: n("Integrácia"), color: C.orange },
      { label: "Udržateľnosť (19+)", value: n("Udržateľnosť"), color: C.bark },
    ] };
  }, [sixM, trainer]);

  // Register sa riadi prepínačom trénera. Predtým ukazoval všetkých 33
  // upozornení bez ohľadu na to, koho si vybral — pri dvoch tréneroch to
  // znamená, že polovica z toho nie je tvoja starosť.
  //
  // Položka bez klienta (kapacita, zápisy) zostáva vždy: kapacita jedného
  // trénera sa týka oboch a pripomienka zápisu tiež.
  const register = registerVsetky.filter((r) => patriTrenerovi(r, clients, trainer));
  const open = register.filter((r) => !r.acked);
  const acked = register.filter((r) => r.acked);
  // Triáž. Register mal 25 rozbalených položiek cez celú šírku obrazovky a
  // z toho 14 bolo „X dní bez tréningu" — čo je dôležité raz, nie
  // štrnásťkrát. Červené sú veci, kde sa niečo pokazí, ak sa nič nespraví;
  // zvyšok je pracovný zoznam a ten nemá byť prvé, čo človek na dashboarde
  // uvidí. Bez triáže bol panel presne to, čomu sa v kabíne hovorí zahltenie
  // výstrahami: keď svieti všetko, nesvieti nič.
  const kriticke = open.filter((r) => r.tone === "red");
  const bezne = open.filter((r) => r.tone !== "red");
  // "Ukázať skryté" swaps to the hidden/accepted items only (so it's obvious they appeared).

  // Click-through helpers: focus one week in Tréningy → Prehľad / one month in Financie → Zárobky.
  const openWeek = (weekLabelStr: string) => onNavigate("treningy", "prehled", { week: weekLabelStr, trainer, nonce: Date.now() });
  const openMonth = (monthKey: string) => onNavigate("vzas", "trzby", { month: monthKey, trainer, nonce: Date.now() });

  // Widget bodies, keyed by id — rendered in the user's saved order below.
  // Končiace PLATNOSTI členstiev — druhá polovica karty „koniec balíčka".
  //
  // Prvú polovicu (dochádzajúce hodiny) počíta zoznam z Kalendára: ten vie, čo
  // je objednané, a to je pravdivejšie než momentka z posledného exportu.
  // Platnosť ale kalendár nevie a končí nezávisle od hodín: klient s piatimi
  // hodinami a desiatimi dňami ich nestihne minúť a o tri príde. Preto tu.
  /**
   * Kedy naposledy dorazil report s balíčkami. Karta „Balíček dojde" tým
   * datuje svoj potvrdený pohľad — číslo z účtovníctva bez dátumu nehovorí,
   * či je z dnešného rána alebo spred dvoch týždňov.
   */
  const poslednyReportBalickov = useMemo(() => {
    const r = (data.uploadLog || [])
      .filter((u) => u.type === "packages")
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0];
    return r ? { date: r.date, filename: r.filename } : null;
  }, [data.uploadLog]);

  /**
   * NEZAPLATENÉ — jedno pravidlo „zaplatený" (`data.dlhy`, 5. 10. 2026).
   * Dovtedy si karta skladala poplatky a balíčky z Kokpitu sama a ten istý
   * predaj odstraňovala z opačnej strany a v inom okne dní (±14) než karta
   * dlžníkov (±3). Filtruje sa podľa prepínača trénera rovnako ako zvyšok
   * karty — inak by Terezka videla Jerryho dlžníkov a naopak.
   */
  const nezaplateneNaKarte = useMemo(() => {
    // TÁ ISTÁ funkcia ako krok 3 vo Workspace a Jarvisov `dlznici`: jeden klient,
    // jeden riadok. Do 1. 11. 2026 tu boli položky — Branislav Široký stál
    // dvakrát (7 790 + 100) a Dnes hlásil 7 tam, kde krok 3 šesť dlžníkov.
    const treneri: Record<string, string> = {};
    for (const [meno, c] of Object.entries(clients)) treneri[meno] = c.primaryTrainer || "";
    return dlznici(data.dlhy, treneri, undefined, platiteliaZOverridov(data.clientOverrides))
      .filter((d) => !clients[d.meno] || matchT(d.trener));
  }, [data.dlhy, data.clientOverrides, clients, matchT]);

  const platnostKonci = useMemo(() => {
    const dnes = dnesPraha();
    const dni = (d: string) => Math.round((Date.parse(d) - Date.parse(dnes)) / 86400000);
    const ack = data.anomalyAck || {};
    // Zostatok po hodinách, ktoré už prebehli, ale export ich ešte nevidel —
    // ten istý helper ako Balíčky. Kadličková mala v Balíčkoch 2/6 a tu 3/6:
    // dve čísla pre tú istú klientku na jednej obrazovke.
    const odtren = odtrenovaneMimoExportu(kalendar, data.sessions);
    return Object.values(clients)
      .filter((c) => c.status !== "Neaktívny" && c.status !== "Pauza" && matchT(c.primaryTrainer))
      .filter((c) => !c.ukonceny)
      .filter((c) => !ack[`balicek|${c.name}`])
      // Klient, ktorý má v exporte len doplnky k paušálnemu členstvu, tu nemá
      // čo robiť — jeho „0 z 3" nie je dochodený balíček, ale dokúpená hodina
      // spred roka. Toto samo o sebe brali 40 zo 73 klientov.
      .filter((c) => !c.lenDoplnky)
      .map((c) => {
        const doKonca = c.packageValidTo ? dni(c.packageValidTo) : null;
        // Frekvencia z POSLEDNÝCH 8 TÝŽDŇOV, nie za celý život klienta: v
        // celoživotnom priemere sú Vianoce, dovolenka aj rozbeh, a ten potom
        // hlási stratu hodín tam, kde žiadna nebude.
        const odkedy = Date.parse(dnes) - 8 * 7 * 86400000;
        const nedavne = c.sessions.filter((x) => Date.parse(x.date) >= odkedy).length;
        const tyzdnov = c.firstSession && c.lastSession
          ? Math.max(1, (Date.parse(c.lastSession) - Date.parse(c.firstSession)) / 604800000)
          : 1;
        // Klient s krátkou históriou nemá dosť nedávnych dát — vtedy platí celoživotný priemer.
        const frekvencia = tyzdnov >= 8 ? nedavne / 8 : c.sessionCount / tyzdnov;
        // Platnosť sa hlási len vtedy, keď z nej niečo VYPLÝVA. Kto zostávajúce
        // hodiny do konca členstva stihne minúť, nemá o čom vedieť; tolerancia
        // jednej hodiny, lebo prísť o pol hodiny nie je dôvod na upozornenie.
        // Posledný týždeň sa hlási vždy: koniec členstva je sám o sebe moment,
        // kedy sa rieši ďalší balíček.
        const tyzdnovDoKonca = doKonca !== null ? doKonca / 7 : 0;
        // Bez orezania: mínus je pravda o tom, koľko tréningov nemá krytie.
        const zostava = c.packageRemaining - (odtren[c.name] || 0);
        const stihneMinut = frekvencia > 0
          ? frekvencia * tyzdnovDoKonca >= zostava - 1
          : false;
        const konci =
          doKonca !== null && doKonca > -60 &&
          (doKonca <= 7 || (doKonca <= 21 && !stihneMinut));
        return { c, doKonca, frekvencia, konci, zostava };
      })
      .filter((x) => x.konci)
      .sort((a, b) => (a.doKonca ?? 21) - (b.doKonca ?? 21) || a.c.name.localeCompare(b.c.name));
  }, [clients, trainer, data.anomalyAck, kalendar, data.sessions]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mená, ktoré si niekto odložil — aby sa dali vrátiť jedným klikom.
  const odlozene = Object.keys(data.anomalyAck || {})
    .filter((k) => k.startsWith("balicek|"))
    .map((k) => k.slice("balicek|".length));

  // Grafy z knižnice — kreslia sa v DashGrafy.tsx a dáta z API si ťahajú len
  // tie, ktoré sú práve zapnuté.
  const aktivne = useMemo(
    () => new Set(WIDGETS.map((w) => w.id).filter((id) => !layout.hidden.includes(id))),
    [layout.hidden],
  );
  // Vyťaženie počíta Dashboard (potrebuje ho aj pre prístroje) a zlúčená karta
  // ho dostáva ako vstup — počítať to dvakrát znamená dve pravdy o tom istom.
  const vytazenieVstup = useMemo(() => ({
    graf: weeklyHours.data.length
      ? <ZoneBars data={weeklyHours.data} series={weeklyHours.series} zone={{ lo: ZONE_LO, hi: ZONE_HI }} height={150} alignEnd />
      : <Empty>Nahraj Payroll by Session.</Empty>,
    zonaPct: zones.total ? Math.round((zones.zdrava / zones.total) * 100) : null,
    tyzdnov: zones.total,
    priemerH: weekStats ? weekStats.avg : null,
    // Jedna definícia pre celú appku (compute.ts). Priemer utilizácií dával
    // iné číslo než karta Kapacita o kus nižšie a tretie u Jarvisa.
    kapacitaPct: vytazenieSpolu(capacity),
    zvladneEste: capacity.length ? capacity.reduce((a, c) => a + c.canTake, 0) : null,
  }), [weeklyHours, zones, weekStats, capacity]);
  const extraNodes = useExtraGrafy({ data, clients, aktivne, onNavigate, kpiSkryte: layout.kpiSkryte, obdobie, vytazenie: vytazenieVstup, trainer, kalZmeny });

  /**
   * NEZAPLATENÉ — blok karty balíčkov. V bete stojí úplne navrchu a nesie aj
   * balíčky z Kokpitu bez platby (Jerry, 4. 10. 2026: „hodiny bez balíčka by
   * nemali existovať, nový balíček vzniká prvou hodinou — skôr hodiny bez
   * platby; celé sa to môže zrušiť a nezaplatené dať úplne navrch").
   */
  const menaDlznikov = useMemo(() => nezaplateneNaKarte.map((p) => p.meno), [nezaplateneNaKarte]);
  const nezaplateneBlok = (hodinyDlznikov: Map<string, string>) => (
    <>
        {/* NEZAPLATENÉ — poplatky, ktoré v PTminderi stále stoja otvorené.
            V PTminderi sa poplatok po zaplatení zmaže, takže tu netreba nič
            párovať: čo je v exporte, to je otvorené (Jerry, 31. 8. 2026).
            Sedí to pod balíčkami zámerne — sú to tí istí ľudia o krok ďalej:
            balíček majú, zaplatený ho nemajú. */}
        {nezaplateneNaKarte.length > 0 && (
          <div style={{ marginTop: 18 }}>
            {/* Nadpis nesie H3, rovnako ako „Balíček dojde po objednaných
                hodinách" nad ním. Malý sivý popisok (ako „Končí platnosť
                členstva") hovorí „toto je podčasť predošlého zoznamu" — lenže
                nezaplatené nie sú podčasť balíčkov, je to samostatné číslo
                o peniazoch. Jerry, 31. 8. 2026. */}
            <H3 style={{ marginBottom: 8 }}>
              <Info
                text="Predané balíčky a úvodné tréningy, ku ktorým zatiaľ neprišla platba — jedno pravidlo „zaplatený“ pre celý Kokpit. Počet sú ľudia; jeden človek môže dlžiť za viac položiek. Keď klient zaplatí a platba sa priradí (banka, zošit, bitcoin), z prehľadu zmizne sama. Kto dlží, nie je zároveň v Balíček dojde: nezaplatený balíček hodiny nedáva, takže „minuté hodiny“ tu neznamenajú ďalší predaj. Stav hodín je v riadku."
                /* Suma červeno, tou istou farbou ako odznaky pri menách nižšie.
                   Nadpis a zoznam tak hovoria jednou farbou o jednej veci —
                   inak nadpis vyzeral ako neutrálny popisok a červené pilulky
                   pod ním ako niečo iné. Nie je to pilulka, len text: pilulka
                   vo veľkosti H3 by nadpis roztiahla a prebila by odznaky,
                   ktoré nesú konkrétne čísla. */
                label={<>Nezaplatené · {Sk.ludia(nezaplateneNaKarte.length)} · <span style={{ color: C.red }}>{fmtCZK(nezaplateneNaKarte.reduce((a, p) => a + p.spolu, 0))}</span></>}
              />
            </H3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 8 }}>
              {nezaplateneNaKarte.map((p) => (
                <div key={p.meno} style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 10px", background: mix(C.text, 4), border: `1px solid ${C.border}`, borderRadius: 9, width: "100%", minWidth: 0 }}>
                  <span style={{ ...badge("red"), fontSize: 10, flexShrink: 0, whiteSpace: "nowrap" }}>{fmtCZK(p.spolu)}</span>
                  <button
                    onClick={() => onNavigate("klienti", undefined, { client: p.meno, nonce: Date.now() })}
                    title={p.polozky.map((x) => `${fmtDMY(x.datum)} · ${x.popis} · ${fmtCZK(x.suma)}`).join("\n")}
                    style={{ flex: 1, minWidth: 0, background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer" }}
                  >
                    <span style={{ fontSize: 13, color: C.text, fontWeight: 500, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.meno}</span>
                    {/* Viac nezaplatených = rozpis v riadku, nie druhý riadok s tým istým menom. */}
                    <span style={{ fontSize: 11, color: C.textDim, display: "block", lineHeight: 1.35 }}>
                      {p.polozky.length === 1
                        ? `${fmtDMY(p.polozky[0].datum)} · ${p.polozky[0].popis.split(" - from ")[0] || "poplatok"}`
                        : `${p.polozky.map((x) => fmtCZK(x.suma)).join(" + ")} · od ${fmtDMY(p.najstarsi)}`}
                      {p.platiZaNeho ? ` · platí ${p.platiZaNeho}` : ""}
                      {((c) => <span style={{ color: c.dlhsie ? C.orange : undefined }}> · {c.text}</span>)(vetaCakania(data.uhradyBalickov, p.meno, p.najstarsi, dnesPraha()))}
                      {hodinyDlznikov.has(normName(p.meno)) ? ` · ${hodinyDlznikov.get(normName(p.meno))}` : ""}
                    </span>
                  </button>
                  {/* Jerry, 1. 10. 2026: „Danielka je v mínuse 9 400, ale
                      neviem, kde by som mohol kliknúť na to, aby som jej
                      poslal SMS?" Dlaždica vedela povedať, kto dlží, a tým
                      skončila — ďalší krok bol cez stôl klienta a späť.
                      Správa neupomína, posiela odkaz na prehľad hodin
                      a QR; dátum poplatku v nej hovorí, za ktorý balíček
                      to je. Sumu nesie QR, nie text. */}
                  {/* SMS sa od 5. 10. 2026 posielajú z Workspace, krok
                      „SMS pre klientov" — jedno miesto (Jerry). */}
                </div>
              ))}
            </div>
          </div>
        )}
    </>
  );

  const nodes: Record<string, ReactNode> = {
    ...extraNodes,
    hodiny: (
      <Card style={{ marginBottom: 0, height: "100%" }}>
        <H3>
          <Info text="Odtrénované hodiny za týždeň. Otvára sa na najnovšom týždni — posúvaj doľava do minulosti. Zelené pásmo 24–34h je zdravá zóna na jedného trénera." label="Odrobené hodiny / týždeň" />
        </H3>
        {weeklyHours.data.length ? (
          <div onClick={() => onNavigate("treningy", "prehled")} style={{ cursor: "pointer" }} title="Otvoriť Tréningy → Prehľad">
            <Zbalitelny telefon={telefon} popis={`${Sk.tyzdne(weeklyHours.data.length)}`}>
              <ZoneBars data={weeklyHours.data} series={weeklyHours.series} zone={{ lo: ZONE_LO, hi: ZONE_HI }} height={116} alignEnd />
            </Zbalitelny>
          </div>
        ) : (
          <Empty>Nahraj Payroll by Session.</Empty>
        )}
        {weeklyHours.odhadov > 0 && (
          <div style={{ fontSize: 11, color: C.blue, marginTop: 6, lineHeight: 1.5 }}>
            Posledný stĺpec (⌁) je tento týždeň podľa Google Kalendára — čo je objednané, nie čo sa
            odtrénovalo. Do priemeru, maxima ani minima sa nepočíta.
          </div>
        )}
        {poslednyTyzdenNeuplny && weeklyHours.data.length > 0 && (
          <div style={{ fontSize: 11, color: C.orange, marginTop: 6, lineHeight: 1.5 }}>
            Posledný stĺpec je rozrobený týždeň — dáta končia {fmtDMY(kotva.den)}. Do priemeru ani do
            najľahšieho týždňa sa nepočíta.
          </div>
        )}
        {weekStats && (
          // Pri „Obaja" hovorí max a min o štúdiu ako celku a nedá sa s tým nič
          // spraviť — užitočnejšie je, ako sa tá práca delí medzi dvoch ľudí.
          // Keď je vybraný jeden tréner, delenie nemá zmysel a vracia sa max/min,
          // lebo vtedy je to jeho vlastný najťažší a najľahší týždeň.
          <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8, marginTop: 10 }}>
            <MiniStat label={`Ø / týždeň (${weekStats.n})`} value={`${weekStats.avg.toFixed(1).replace(".", ",")}h`} onClick={() => onNavigate("treningy", "prehled")} />
            {trainer === "all" ? (
              <>
                <MiniStat label="Jerry · Ø / týždeň" value={`${podlaTrenera.Jerry.toFixed(1).replace(".", ",")}h`} color={C.accent} onClick={() => setTrainerLocal("Jerry")} />
                <MiniStat label="Terezka · Ø / týždeň" value={`${podlaTrenera.Terezka.toFixed(1).replace(".", ",")}h`} color={C.accentLight} onClick={() => setTrainerLocal("Terezka")} />
              </>
            ) : (
              <>
                <MiniStat label={`Max · ${weekStats.max.label}`} value={`${weekStats.max.h.toFixed(0)}h`} color={C.orange} onClick={() => openWeek(weekStats.max.label)} />
                <MiniStat label={`Min · ${weekStats.min.label}`} value={`${weekStats.min.h.toFixed(0)}h`} color={C.blue} onClick={() => openWeek(weekStats.min.label)} />
              </>
            )}
          </div>
          {/* Zóny rovno pod priemermi (Jerry, 10. 8.) — dovtedy to bol
              samostatný koláč vedľa. Otázka „koľko robíme" a „bolo to zdravé"
              je jedna otázka a odpoveď na ňu má byť na jednom mieste. */}
          {zones.total > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8, marginTop: 8 }}>
              <MiniStat label="V zdravej zóne" value={`${zones.zdrava} · ${Math.round((zones.zdrava / zones.total) * 100)} %`} color={C.green} />
              <MiniStat label="Pod zónou" value={`${zones.pod} · ${Math.round((zones.pod / zones.total) * 100)} %`} color={C.red} />
              <MiniStat label="Nad zónou" value={`${zones.nad} · ${Math.round((zones.nad / zones.total) * 100)} %`} color={C.orange} />
            </div>
          )}
          </>
        )}
      </Card>
    ),
    zony: (
      <Card style={{ marginBottom: 0, height: "100%", display: "flex", flexDirection: "column" }}>
        <H3>
          <Info text="Koľko trénerských týždňov padlo do zdravej zóny (24–34h), pod ňu alebo nad ňu. Rešpektuje filter obdobia nad grafmi — pri „Celé obdobie“ je to celá história." label="Týždne v zdravej zóne" />
        </H3>
        <div
          style={{ ...centerBody, cursor: zones.total ? "pointer" : "default" }}
          onClick={() => zones.total && onNavigate("treningy", "prehled")}
          title="Otvoriť Tréningy → Prehľad"
        >
          {zones.total ? (
            <Donut
              size={140}
              centerLabel={`${Math.round((zones.zdrava / zones.total) * 100)}%`}
              data={[
                { label: "Zdravá zóna", value: zones.zdrava, color: C.green },
                { label: "Pod zónou", value: zones.pod, color: C.red },
                { label: "Nad zónou", value: zones.nad, color: C.orange },
              ]}
            />
          ) : (
            <Empty>Nahraj Payroll by Session.</Empty>
          )}
        </div>
      </Card>
    ),
    kapacita: <CapacityCard capacity={capacity} trainer={trainer} onNavigate={onNavigate} />,
    "6m": (
      <Card style={{ marginBottom: 0, height: "100%", display: "flex", flexDirection: "column" }}>
        <H3>
          <Info text="Rozdelenie 6M klientov podľa fázy procesu: Obnova (1.–6. mesiac), Integrácia (7.–18.), Udržateľnosť (19+). Mení sa podľa prepínača trénera hore." label="6M klienti podľa fázy" />
        </H3>
        <div
          style={{ ...centerBody, cursor: sixMPhases.total ? "pointer" : "default" }}
          onClick={() => sixMPhases.total && onNavigate("klienti", "6m")}
          title="Otvoriť Klienti → 6M proces"
        >
          {sixMPhases.total ? (
            <Donut size={140} centerLabel={String(sixMPhases.total)} data={sixMPhases.data} />
          ) : (
            <Empty>{trainer === "all" ? "Žiadni 6M klienti." : `${trainer} nemá 6M klientov.`}</Empty>
          )}
        </div>
      </Card>
    ),
    zarobky: (
      <Card style={{ marginBottom: 0, height: "100%" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <H3>
            <Info
              text={earnMode === "vyfakturovane"
                ? "VYFAKTUROVANÉ = hodnota odtrénovaných sedení za mesiac (Payroll by Session) — koľko si reálne odpracoval. Posledné 2 svetlé stĺpce (⌁) sú odhad. Priemer/max/min bez odhadu. POZOR: sú v tom aj Sofiine hodiny (barter proti Jarkovmu dlhu, ~2 600 Kč/mes), ktoré nie sú tržba — v „Prijaté“ správne nie sú. A posledné dni mesiaca bývajú neúplné: uzávierka je až od 1. dňa nasledujúceho mesiaca."
                : "PRIJATÉ PLATBY (tržby) = peniaze reálne prijaté za mesiac — to, čo je v knihe platieb (do 9/2026 archív, od 10/2026 Kokpit). Skáče, keď si niekto kúpi väčší balíček dopredu. Za celé štúdio (nedelí sa na trénera)."}
              label={earnMode === "prijate" ? "Mesačné tržby (prijaté)" : trainer === "all" ? "Mesačné zárobky + odhad" : `Mesačné zárobky — ${trainer}`}
            />
          </H3>
          <div style={{ display: "flex", gap: 3 }}>
            {([["vyfakturovane", "Vyfakturované"], ["prijate", "Prijaté (tržby)"]] as const).map(([id, lbl]) => (
              <button key={id} onClick={() => setEarnMode(id)} style={{ padding: "4px 9px", borderRadius: 7, border: `1px solid ${earnMode === id ? C.accent : C.border}`, background: earnMode === id ? C.accentBg : "transparent", color: earnMode === id ? C.accentLight : C.textMuted, fontSize: 10.5, cursor: "pointer", whiteSpace: "nowrap" }}>{lbl}</button>
            ))}
          </div>
        </div>
        {earnings.length ? (
          // Mierilo na Financie → Cashflow — podzáložku, ktorá nikdy
          // neexistovala; klik prepol obrazovku a nechal prázdny obsah.
          <div onClick={() => onNavigate("vzas", "trzby")} style={{ cursor: "pointer" }} title="Otvoriť Peniaze → Tržby">
            <Zbalitelny telefon={telefon} popis={`${Sk.mesiace(earnings.length)}`}>
              <ValueBars data={earnings} color={earnMode === "prijate" ? C.blue : C.accent} forecastColor={C.blue} fmt={(n) => `${Math.round(n / 1000)}k`} height={180} alignEnd />
            </Zbalitelny>
          </div>
        ) : <Empty>Nahraj Payroll.</Empty>}
        {earningStats && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8, marginTop: 10 }}>
            <MiniStat label={`Ø / mes. (${earningStats.n})`} value={`${Math.round(earningStats.avg / 1000)}k`} />
            <MiniStat label={`Max · ${earningStats.max.label}`} value={`${Math.round(earningStats.max.v / 1000)}k`} color={C.green} onClick={() => openMonth(earningStats.max.key)} />
            <MiniStat label={`Min · ${earningStats.min.label}`} value={`${Math.round(earningStats.min.v / 1000)}k`} color={C.orange} onClick={() => openMonth(earningStats.min.key)} />
          </div>
        )}
      </Card>
    ),
    rastStrata: (
      <Card style={{ marginBottom: 0, height: "100%", display: "flex", flexDirection: "column" }}>
        <H3>
          <Info
            text="Prišiel = prvé sedenie v mesiaci, odišiel = posledné sedenie a odvtedy ticho. Posledné ~2 mesiace odchod ešte „nedozrel“ — namiesto čísla je „?“, nula by klamala. Klik otvorí plnú verziu s menami."
            label="Fluktuácia klientov"
          />
        </H3>
        <div style={{ ...centerBody, cursor: "pointer" }} onClick={() => onNavigate("klienti", "rast")} title="Otvoriť Klienti → Fluktuácia">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8 }}>
            <MiniStat label="Prišlo Ø / mes." value={`+${toky.prisloMes.toFixed(1).replace(".", ",")}`} color={C.green} />
            <MiniStat label="Odišlo Ø / mes." value={`−${toky.odisloMes.toFixed(1).replace(".", ",")}`} color={C.red} />
            <MiniStat
              label="Čistý rast / mes."
              value={`${toky.prisloMes - toky.odisloMes >= 0 ? "+" : ""}${(toky.prisloMes - toky.odisloMes).toFixed(1).replace(".", ",")}`}
              color={toky.prisloMes - toky.odisloMes >= 0 ? C.green : C.red}
            />
          </div>
          <div style={{ marginTop: 10 }}>
            {toky.posledne.map((r) => (
              <div key={r.mk} style={{ display: "flex", alignItems: "baseline", gap: 10, padding: "5px 2px", borderBottom: `1px solid ${mix(C.border, 40)}`, fontSize: 12 }}>
                <span style={{ color: C.textMuted, flex: 1 }}>{monthLabel(r.mk)}</span>
                <span style={{ color: C.green, fontVariantNumeric: "tabular-nums" }}>+{r.prislo}</span>
                <span style={{ color: r.odislo == null ? C.textDim : C.red, fontVariantNumeric: "tabular-nums", minWidth: 26, textAlign: "right" }}>
                  {r.odislo == null ? "?" : `−${r.odislo}`}
                </span>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 11, color: C.textDim, marginTop: 8 }}>Mená a detail → Klienti → Fluktuácia</div>
        </div>
      </Card>
    ),
    lievik: (
      <Card style={{ marginBottom: 0, height: "100%", display: "flex", flexDirection: "column" }}>
        <H3>
          <Info
            text="Prílev za posledný UZAVRETÝ mesiac: koľko dopytov prišlo, koľko ľudí bolo na úvodnom a koľko sa stalo klientmi (prvé sedenie v tom mesiaci). Zámerne uzavretý mesiac — rozrobený sa nedá s ničím porovnať a v prvých dňoch ukazuje samé nuly. Priebeh bežiaceho mesiaca je pod číslami, keď už v ňom niečo je. Zadanie z fluktuácie: ~6,3 nových mesačne = rast +3 klienti/rok. Klik otvorí plný lievik s konverziami a zdrojmi."
            label={`Lievik — ${monthLabel(lievikMes.mes)}`}
          />
        </H3>
        <div style={{ ...centerBody, cursor: "pointer" }} onClick={() => onNavigate("marketing", "lievik")} title="Otvoriť Marketing → Lievik">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8 }}>
            <MiniStat label="Dopyty" value={String(lievikMes.dopyty)} color={C.blue} />
            <MiniStat label="Úvodné" value={lievikMes.bezDat ? "—" : String(lievikMes.uvodne)} color={C.accentLight} />
            <MiniStat label="Noví klienti" value={lievikMes.bezDat ? "—" : String(lievikMes.novi)} color={!lievikMes.bezDat && lievikMes.novi >= 6 ? C.green : undefined} />
          </div>
          {lievikMes.bezDat && (
            <div style={{ fontSize: 11, color: C.orange, marginTop: 8, lineHeight: 1.5 }}>
              Zatiaľ nie je uzavretý žiadny mesiac s dátami. Dopyty sú zapísané ručne, tie platia.
            </div>
          )}
          {/* Bežiaci mesiac ako priebeh, nie ako výsledok — vizuálne slabší,
              nech sa nepletie s uzavretým číslom nad ním. */}
          {lievikMes.priebeh && (
            <div style={{ fontSize: 11, color: C.textDim, marginTop: 8, lineHeight: 1.5 }}>
              Zatiaľ v {monthLabel(lievikMes.priebeh.mes)}: {Sk.dopyty(lievikMes.priebeh.dopyty)} ·{" "}
              {Sk.uvodne(lievikMes.priebeh.uvodne)} · {Sk.novi(lievikMes.priebeh.novi)} — mesiac ešte beží.
            </div>
          )}
          {lievikMes.zdroje.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 10 }}>
              {lievikMes.zdroje.map(([z, n]) => (
                <span key={z} style={{ fontSize: 11, color: C.textMuted, background: C.track, borderRadius: 12, padding: "3px 9px" }}>{z} {n}</span>
              ))}
            </div>
          )}
          <div style={{ fontSize: 11, color: C.textDim, marginTop: 8, lineHeight: 1.5 }}>
            Zadanie ~6,3 nových / mes. pre rast +3 za rok · uzavretý mesiac
            {lievikMes.kotva && <> · dáta do {fmtDMY(lievikMes.kotva)}</>}
          </div>
        </div>
      </Card>
    ),
    // Zoznam sa presunul z Kalendára sem: rozhoduje ZOSTATOK PO OBJEDNANÝCH
    // hodinách, nie momentka z posledného exportu. Pod ním zostáva druhá,
    // menšia sekcia — končiace platnosti členstiev. Tie kalendár nevie: klient
    // s tromi hodinami a členstvom do budúceho týždňa o hodiny príde, aj keď
    // mu podľa zostatku nič nedochádza.
    koniecBalicka: (
      <Balicky
        udalosti={kalendar.filter((u) => matchT(u.trener))}
        buduce={buduceTreningy}
        clients={clients}
        sedenia={data.sessions}
        onObnov={actions.obnovKalendar}
        matchTrener={matchT}
        poslednyReport={poslednyReportBalickov}
        style={{ marginBottom: 0, height: "100%" }}
        onKlient={(meno) => onNavigate("klienti", undefined, { client: meno, nonce: Date.now() })}
        // Bez „napísať" — správy idú z Workspace, krok SMS; klik na meno
        // otvorí profil (Jerry, 4. 10. 2026).
        hore={nezaplateneBlok}
        dlznici={menaDlznikov}
      >
        {(uzVZozname) => {
        // Klient je na karte raz: kto je v zozname vyššie, ten tam má platnosť
        // napísanú v riadku a druhý raz sa neopakuje.
        const lenPlatnost = platnostKonci.filter((x) => !uzVZozname.has(x.c.name));
        return (lenPlatnost.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.8, textTransform: "uppercase", color: C.textDim, margin: "2px 0 6px" }}>
                <Info text="Členstvo má vlastnú platnosť a tá vyprší nezávisle od toho, koľko hodín zostalo. Klient s piatimi hodinami a desiatimi dňami ich nestihne minúť a o tri príde — o tom treba vedieť. Posledný týždeň sa hlási vždy, dlhšie okno len vtedy, keď hodiny podľa tempa nestihne minúť." label={`Končí platnosť členstva (${lenPlatnost.length})`} />
              </div>
              {odlozene.length > 0 && (
                <button
                  onClick={() => odlozene.forEach((n) => actions.ackAnomaly(`balicek|${n}`, "", false))}
                  style={{ background: "none", border: "none", color: C.textDim, fontSize: 11.5, cursor: "pointer" }}
                >
                  Vrátiť odložené ({odlozene.length})
                </button>
              )}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 8 }}>
              {lenPlatnost.map(({ c, doKonca, frekvencia, zostava }) => (
                <div key={c.name} style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 10px", background: mix(C.text, 4), border: `1px solid ${C.border}`, borderRadius: 9, width: "100%", minWidth: 0 }}>
                  <span style={{ ...badge(doKonca !== null && doKonca <= 7 ? "red" : "orange"), fontSize: 10, flexShrink: 0, whiteSpace: "nowrap" }}>
                    {c.packageTotal > 0 ? textZostatku({ zostava, spolu: c.packageTotal, odvodene: c.packageOdvodeny }) : "—"}
                  </span>
                  <button
                    onClick={() => onNavigate("klienti", undefined, { client: c.name, nonce: Date.now() })}
                    title={`${c.name} — ${nazovProduktu(c.membership) || "—"} · ${c.primaryTrainer} · chodí ${frekvencia.toFixed(1).replace(".", ",")}× týždenne`}
                    style={{ flex: 1, minWidth: 0, background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer" }}
                  >
                    <span style={{ fontSize: 13, color: C.text, fontWeight: 500, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</span>
                    <span style={{ fontSize: 11, color: C.textDim, display: "block", lineHeight: 1.35 }}>
                      {doKonca === null ? (zostava < 0 ? textZostatku({ zostava }) : `${textZostatku({ zostava, spolu: c.packageTotal })} hodín`)
                        : doKonca < 0 ? `platnosť vypršala ${fmtDMY(c.packageValidTo)}`
                        : doKonca === 0 ? "platnosť končí dnes"
                        : `platnosť do ${fmtDMY(c.packageValidTo)} · ${Sk.dni(doKonca)} · hodiny sa nestihnú minúť`}
                    </span>
                  </button>
                  {/* Odložiť, nie zmazať: keď si kúpi ďalšie členstvo, karta sa mu vráti sama. */}
                  <button
                    onClick={() => actions.ackAnomaly(`balicek|${c.name}`, "odložené z karty")}
                    title="Odložiť — už to riešim alebo má pauzu"
                    style={{ background: "none", border: "none", color: C.textDim, fontSize: 15, cursor: "pointer", padding: "0 2px", flexShrink: 0 }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>
        ));
        }}

        {/* „Hodiny bez balíčka" tu od 5. 10. 2026 nie sú: balíček vzniká sám
            prvým tréningom, takže hodina bez balíčka nevznikne — je nanajvýš
            nezaplatená, a tie sú navrchu karty (Jerry: „celé sa to môže
            zrušiť a nezaplatené dať úplne navrch"). */}
      </Balicky>
    ),
  };

  // Výstražný panel. Pripnutý nad všetkým a mimo mriežky widgetov: toto je
  // jediná vec na obrazovke, ktorá si pýta akciu, a nemá sa dať odsunúť na
  // koniec ani skryť.
  //
  // Keď je prázdny, nie je to karta s nadpisom a vetou — je to tenký tmavý pás
  // so zeleným bodom. Pokoj má vyzerať ako pokoj: v kokpite zhasnutá kontrolka
  // nezaberá pol palubovky.
  // Register podľa leteckého ECAM: tri úrovne, prísne poradie, a čo nevyžaduje
  // zásah, nesmie ísť tým istým kanálom ako to, čo ho vyžaduje. Predtým tu
  // bolo 25 rovnako vyzerajúcich riadkov, z toho 14× „X dní bez tréningu" a
  // 6× pripomienka zľavy za odporúčanie — a to sa človek naučí ignorovať ako
  // celok, vrátane tej jednej veci, čo naozaj horela.
  //
  // Normy pre správu výstrah (EEMUA 191 / ISA-18.2) hovoria o rozdelení
  // ~80 % nízka / 15 % stredná / 5 % vysoká priorita. Preto sa červené
  // ukazujú vždy, zvyšok je za jedným klikom.
  const VIDITELNYCH = 5;
  // Je panel telom otvoreného pásu, alebo stojí sám? Keď nič nevyžaduje
  // pozornosť, pás sa nekreslí a panel je samostatná karta.
  const telo = (registerOtvoreny || showAcked) && !(open.length === 0 && !showAcked);
  const otvoreneTelo: CSSProperties = telo
    ? { marginBottom: 12, borderRadius: "0 0 10px 10px", borderTop: "none", marginTop: 0 }
    : { marginBottom: 12 };

  const registerPanel = showAcked ? (
    <Card style={{ marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
        <H3><Info text="Skryté položky. Vrátiť sa dajú tlačidlom pri každej." label={`Skryté (${acked.length})`} /></H3>
        <button onClick={() => setShowAcked(false)} style={{ background: "none", border: "none", color: C.accentLight, fontSize: 12, cursor: "pointer" }}>← Späť na aktívne</button>
      </div>
      {acked.length
        ? acked.map((r) => <RegisterRow key={r.key} item={r} actions={actions} onNavigate={onNavigate} chat={assistantChat} clients={clients} kalendar={kalendar} />)
        : <div style={{ fontSize: 12.5, color: C.textMuted }}>Žiadne skryté položky.</div>}
    </Card>
  ) : open.length === 0 ? (
    // Nič nevyžaduje pozornosť → panel nerenderuje NIČ. Zelený pás „všetko je
    // v poriadku" je rozsvietená kontrolka normálneho stavu; stavový riadok
    // nad prístrojmi to už povedal jednou vetou drobným písmom.
    acked.length ? (
      <button onClick={() => setShowAcked(true)} style={{ background: "none", border: "none", color: C.textDim, fontSize: 11.5, cursor: "pointer", padding: 0 }}>
        Ukázať skryté ({acked.length})
      </button>
    ) : null
  ) : (
    <Card style={otvoreneTelo}>
      {/* Nadpis tu nie je zámerne (Jerry, 13. 8.). Pás nad panelom už povedal
          „Na čo sa pozrieť · 3 vyžaduje akciu · 19 ďalších vecí"; zopakovať to
          o riadok nižšie znamená prečítať to isté dvakrát a k položkám sa
          dostať o kus neskôr. Ostáva len to, čo pás nemá — skryté položky. */}
      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 12, marginBottom: 6 }}>
        {acked.length > 0 && (
          <button onClick={() => setShowAcked(true)} style={{ background: "none", border: "none", color: C.textDim, fontSize: 12, cursor: "pointer" }}>
            Skryté ({acked.length})
          </button>
        )}
        <Info text="Zoznam vecí na akciu. Červené sú tie, kde sa niečo pokazí, ak sa nič nespraví — tie stoja hore a sú vidieť vždy. Bežný zoznam je pod nimi za jedným klikom, aby dôležité veci nezanikli v množstve ostatných; keď nič naliehavé nie je, ukáže sa rovno. Debatovať o ktorejkoľvek položke vieš aj s Jarvisom cez „Odpovedať“." />
      </div>

      {kriticke.slice(0, VIDITELNYCH).map((r) => (
        <RegisterRow key={r.key} item={r} actions={actions} onNavigate={onNavigate} chat={assistantChat} clients={clients} kalendar={kalendar} />
      ))}
      {kriticke.length > VIDITELNYCH && !registerExpanded && (
        <div style={{ fontSize: 11.5, color: C.orange, padding: "4px 2px" }}>
          …a ďalších {kriticke.length - VIDITELNYCH} naliehavých
        </div>
      )}

      {/* Druhý klik má zmysel len vtedy, keď je nad čím — teda keď hore stoja
          veci vyžadujúce akciu a bežný zoznam by ich prevalcoval. Keď žiadne
          nie sú, schovávať bežné za ďalší klik znamená, že Jerry klikne dvakrát
          a nič sa nedozvie. */}
      {(registerExpanded || kriticke.length === 0) && (
        <>
          {kriticke.slice(VIDITELNYCH).map((r) => (
            <RegisterRow key={r.key} item={r} actions={actions} onNavigate={onNavigate} chat={assistantChat} clients={clients} kalendar={kalendar} />
          ))}
          {bezne.length > 0 && kriticke.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "12px 0 6px" }}>
              <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.1, textTransform: "uppercase", color: C.textDim }}>Bežný zoznam</span>
              <div style={{ flex: 1, height: 1, background: mix(C.border, 50) }} />
            </div>
          )}
          {bezne.map((r) => (
            <RegisterRow key={r.key} item={r} actions={actions} onNavigate={onNavigate} chat={assistantChat} clients={clients} kalendar={kalendar} />
          ))}
        </>
      )}

      {kriticke.length > 0 && (bezne.length > 0 || kriticke.length > VIDITELNYCH) && (
        <button
          onClick={() => setRegisterExpanded((v) => !v)}
          style={{ marginTop: 6, background: "none", border: "none", color: C.accentLight, fontSize: 12, cursor: "pointer", padding: "2px 0", fontWeight: 500 }}
        >
          {registerExpanded ? "Zbaliť" : `Zobraziť aj bežný zoznam (${bezne.length + Math.max(0, kriticke.length - VIDITELNYCH)})`}
        </button>
      )}
    </Card>
  );

  /**
   * Register je zabalený za pásom (Jerry, 12. 8.).
   *
   * Pás NIE JE nemý nadpis. Zoznam výstrah schovaný za klik, ktorý o sebe nedá
   * vedieť, je horší než žiadny — človek ho prestane otvárať práve vtedy, keď
   * je v ňom niečo naliehavé. Preto pás nesie bodku vo farbe najhoršej položky
   * a počty; text sa dá prečítať bez kliknutia a klik je len na podrobnosti.
   *
   * Pri prezeraní skrytých položiek sa otvára sám — inak by klik na „Skryté"
   * neukázal nič.
   */
  const registerPas = (open.length === 0 && !showAcked) ? registerPanel : (
    <div style={{ marginBottom: 12 }}>
      <button
        onClick={() => setRegisterOtvoreny(!registerOtvoreny)}
        style={{
          display: "flex", alignItems: "center", gap: 10, width: "100%",
          padding: "10px 13px", cursor: "pointer",
          // Otvorený pás je hlavička jedného panelu, nie samostatné okno nad
          // druhým. Jerry, 13. 8.: „nemôže sa to rovno rozbaliť, musia to byť
          // dve okná?" Nemusia — spodok sa nezaobli a rám pokračuje do tela.
          borderRadius: telo ? "10px 10px 0 0" : 10,
          border: `1px solid ${kriticke.length ? mix(C.red, 40) : C.border}`,
          borderBottom: telo ? "none" : undefined,
          background: kriticke.length ? mix(C.red, 8) : mix(C.accent, 5),
          color: C.text, fontFamily: "inherit", textAlign: "left",
        }}>
        <span style={{
          width: 9, height: 9, borderRadius: "50%", flexShrink: 0,
          background: kriticke.length ? C.red : C.accent,
          boxShadow: `0 0 8px ${kriticke.length ? C.red : C.accent}`,
        }} />
        <span style={{ fontSize: 13.5, fontWeight: 700 }}>Notifikácie</span>
        <span style={{ fontSize: 12, color: C.textMuted }}>
          {kriticke.length > 0 && (
            <b style={{ color: C.red }}>{kriticke.length} vyžaduje akciu</b>
          )}
          {kriticke.length > 0 && bezne.length > 0 && " · "}
          {bezne.length > 0 && `${bezne.length} ${bezne.length === 1 ? "ďalšia vec" : bezne.length < 5 ? "ďalšie veci" : "ďalších vecí"}`}
        </span>
        <span style={{ marginLeft: "auto", fontSize: 10, color: C.textDim, transform: registerOtvoreny ? "rotate(90deg)" : "none", transition: "transform .12s" }}>▶</span>
      </button>
      {telo && registerPanel}
    </div>
  );

  /**
   * Zmeny v kalendári pod notifikáciami — tiché číslo, nie položky registra.
   *
   * Jerry, 21. 8. 2026: „dať to na dashboard pod notifikácie ako tlačidlo,
   * alebo do notifikácií?" Do notifikácií nie: za týždeň je zmien 5–15 a
   * register by ich do týždňa prestal čítať. Preto jeden riadok s počtom
   * NEVYSVETLENÝCH zmien (po vysvetlení zhasne), bez farby, s preklikom na
   * tabuľku v Kalendári — a s tým istým trénerom, aký je zvolený tu.
   * Jediná zmena, ktorá si notifikáciu zaslúži, je vzor (2× zrušené za 30
   * dní) a tú robí register sám.
   */
  const kalNev = kalNevysvetlene.filter((z) => matchT(z.trener));
  const kalRiadok = kalNev.length > 0 ? (() => {
    const druhy: Record<string, number> = {};
    for (const z of kalNev) druhy[z.druh] = (druhy[z.druh] || 0) + 1;
    const meno: Record<string, string> = { zrusene: "zrušené", posunute: "posunuté", pridane: "pridané", premenovane: "premenované" };
    const casti = Object.entries(druhy).map(([d, n]) => `${n} ${meno[d] || d}`).join(" · ");
    const n = kalNev.length;
    const slovo = n === 1 ? "nevysvetlená zmena" : n < 5 ? "nevysvetlené zmeny" : "nevysvetlených zmien";
    return (
      <button
        onClick={() => onNavigate("kalendar", undefined, { trainer, nonce: Date.now() })}
        title="Otvorí Kalendár s týmto trénerom a zroluje na tabuľku zmien"
        style={{ ...btn("ghost"), fontSize: 12, padding: "6px 10px", marginBottom: 12, color: C.textMuted, display: "flex", gap: 6, alignItems: "center" }}
      >
        <span>📅 Kalendár: <b style={{ color: C.text }}>{n} {slovo}</b> — {casti}</span>
        <span style={{ color: C.accentLight }}>→</span>
      </button>
    );
  })() : null;

  const shown = arranging ? layout.order : layout.order.filter((id) => !layout.hidden.includes(id));

  return (
    <>
      <PrehladPanel
        kotva={pristroje.kotva}
        vysledok={pristroje.vysledok}
        varovne={pristroje.varovne}
        zmeny={zmeny}
        zmenyTs={odMinule?.ts ?? null}
        vyzaduju={{ kritickych: kriticke.length }}
        uzavrety={pristroje.uzavrety}
        onUzavrety={() => onNavigate("vzas", "pnl")}
        registerPanel={jarvisVedla ? (
          <DveOkna kluc="psb-dnes-okna" menoVlavo="Notifikácie" menoVpravo="Jarvis" farbaVlavo={kriticke.length ? C.red : undefined}
            vlavo={<>{registerPas}{kalRiadok}</>}
            vpravo={<JarvisDnes trainer={trainer} onTrainer={onTrainer} kalendar={kalendar} register={registerVsetky} clients={clients} chat={assistantChat} onClientClick={onClientClick} onNavigate={onNavigate} />} />
        ) : <>{registerPas}{kalRiadok}</>}
        /* Koniec balíčka zostal POD prístrojmi, hoci register sa presunul nad
           ne. Je to jediná karta, ktorá hovorí o peniazoch, čo sa dajú získať
           zajtra — v mriežke sa dala presunúť, skryť aj prepnúť preč, a tým
           prehliadnuť práve vtedy, keď na nej najviac záležalo. Hore ju dať
           nemôžem: je to celá karta a odtlačila by prístroje pod okraj. */
        spodok={nodes.koniecBalicka}
        cerstvost={cerstvost}
        vpravo={<TrainerPills value={trainer} onChange={onTrainer} />}
      />

      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {arranging && (
            <button onClick={layout.reset} style={{ ...btn("ghost"), fontSize: 12, padding: "6px 12px" }}>Obnoviť rozloženie</button>
          )}
          <button
            onClick={() => setKniznica(true)}
            title="Všetky grafy z celej appky — zapni si, čo chceš mať na ploche"
            style={{ ...btn("outline"), fontSize: 12, padding: "6px 14px" }}
          >
            ▦ Grafy <span style={{ color: C.textDim }}>{aktivne.size}/{WIDGETS.length}</span>
          </button>
          <button
            onClick={() => setArranging((v) => !v)}
            style={{
              ...btn(arranging ? "accent" : "outline"),
              fontSize: 12,
              padding: "6px 14px",
            }}
          >
            {arranging ? "Hotovo" : "⠿ Usporiadať"}
          </button>
        </div>
      </div>

      {/* Prepínač sekcií. Pri usporadúvaní sa vypína — presúvať karty medzi
          sekciami, z ktorých je vidieť len jedna, sa nedá. */}
      {!arranging && (
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
          {sekcieSKartami.map((sk) => {
            const pocet = WIDGETS.filter((w) => w.sekcia === sk.id && !layout.hidden.includes(w.id)).length;
            const aktivna = sekcia === sk.id;
            return (
              <button
                key={sk.id}
                onClick={() => zvolSekciu(sk.id)}
                title={sk.popis}
                style={{
                  padding: "6px 14px", borderRadius: 18, fontSize: 12.5, cursor: "pointer",
                  border: `1px solid ${aktivna ? C.accent : C.border}`,
                  background: aktivna ? C.accentBg : "transparent",
                  color: aktivna ? C.accentLight : pocet ? C.textMuted : C.textDim,
                  fontWeight: aktivna ? 600 : 400,
                }}
              >
                {sk.label} <span style={{ color: aktivna ? mix(C.accentLight, 70) : C.textDim, fontSize: 11 }}>{pocet}</span>
              </button>
            );
          })}
          <div style={{ marginLeft: "auto", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, color: C.textDim }}>Obdobie grafov:</span>
            <Select
              value={obdobie.startsWith("custom") ? "custom" : obdobie}
              onChange={zvolObdobie}
              options={OBDOBIA_DASH}
            />
            {obdobie.startsWith("custom") && (
              <>
                <input type="month" value={obdobie.slice(7).split("|")[0] || ""}
                  onChange={(e) => zvolObdobie(`custom:${e.target.value}|${obdobie.slice(7).split("|")[1] || ""}`)}
                  style={{ padding: "5px 8px", borderRadius: 7, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12, colorScheme: "dark" }} />
                <span style={{ color: C.textDim }}>–</span>
                <input type="month" value={obdobie.slice(7).split("|")[1] || ""}
                  onChange={(e) => zvolObdobie(`custom:${obdobie.slice(7).split("|")[0] || ""}|${e.target.value}`)}
                  style={{ padding: "5px 8px", borderRadius: 7, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12, colorScheme: "dark" }} />
              </>
            )}
          </div>
        </div>
      )}

      {kniznica && (
        <GrafyKniznica
          hidden={layout.hidden}
          onToggle={layout.toggleHide}
          onSekciaVsetko={layout.sekciaVsetko}
          onReset={layout.reset}
          onClose={() => setKniznica(false)}
          kpiSkryte={layout.kpiSkryte}
          onKpi={layout.toggleKpi}
        />
      )}

      {arranging && (
        <div style={{ marginBottom: 12, padding: "9px 12px", borderRadius: 8, background: C.accentBg, border: `1px solid ${mix(C.accent, 33)}`, fontSize: 12, color: C.textMuted, lineHeight: 1.5 }}>
          Ťahaj karty myšou alebo použi šípky <strong style={{ color: C.text }}>↑ ↓</strong>. Tlačidlom <strong style={{ color: C.text }}>▭ / ▭▭</strong> prepneš šírku karty (1 alebo 2 stĺpce) — široký graf zúž a vedľa neho daj malý. <strong style={{ color: C.text }}>👁</strong> kartu skryje. Karty v riadku sa výškovo zarovnajú a obsah vycentruje. Uloží sa v tomto prehliadači.
        </div>
      )}


      {sekcieSKartami.filter((s) => arranging || s.id === sekcia).map((s) => {
        const ids = shown.filter((id) => WIDGETS.find((w) => w.id === id)?.sekcia === s.id);
        if (!ids.length) {
          // Prázdna sekcia by po prepnutí nechala bielu plochu bez vysvetlenia.
          return arranging ? null : (
            <div key={s.id} style={{ padding: "18px 14px", borderRadius: 10, border: `1px dashed ${mix(C.border, 80)}`, color: C.textMuted, fontSize: 12.5 }}>
              V tejto sekcii nemáš zapnutý žiadny graf. Zapni si ich cez <strong style={{ color: C.text }}>▦ Grafy</strong>.
            </div>
          );
        }
        return (
          // scrollMarginTop nechá pri zrolovaní hlavičku sekcie pod lepiacim headerom.
          <div key={s.id} id={`sekcia-${s.id}`} style={{ scrollMarginTop: 64, marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "2px 0 8px" }}>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: 1.4, textTransform: "uppercase", color: C.textDim }}>{s.label}</span>
              <div style={{ flex: 1, height: 1, background: mix(C.border, 55) }} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))`, gridAutoFlow: "row dense", gap: 12, alignItems: "stretch" }}>
              {ids.map((id, i) => {
                const meta = WIDGETS.find((w) => w.id === id);
                if (!meta) return null;
                // Čiara medzi zapnutými a vypnutými kartami. Bez nej vyzerá
                // zoznam v režime Usporiadať ako jedna kopa a nie je vidieť,
                // kde končí to, čo je naozaj na ploche.
                const prvyVypnuty = arranging && layout.hidden.includes(id) && (i === 0 || !layout.hidden.includes(ids[i - 1]));
                return (
                  <Fragment key={id}>
                    {prvyVypnuty && (
                      <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: 10, margin: "6px 0 2px" }}>
                        <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 1, textTransform: "uppercase", color: C.textDim }}>
                          vypnuté — nie sú na ploche
                        </span>
                        <div style={{ flex: 1, height: 1, borderTop: `1px dashed ${mix(C.border, 90)}` }} />
                      </div>
                    )}
                    <WidgetShell meta={meta} cols={cols} arranging={arranging} isHidden={layout.hidden.includes(id)} layout={layout}>
                      {nodes[id]}
                    </WidgetShell>
                  </Fragment>
                );
              })}
            </div>
          </div>
        );
      })}

    </>
  );
}

function CapacityCard({ capacity, trainer, onNavigate }: { capacity: CapacityRow[]; trainer: string; onNavigate: (t: string, sub?: string) => void }) {
  const jerry = capacity.find((c) => c.trainer === "Jerry");
  const terezka = capacity.find((c) => c.trainer === "Terezka");

  // Follows the trainer pill: Obaja = Spolu PSB, else the selected trainer.
  const BUSY = ZONE_HI; // 34h
  let name: string, clients: number, avg: number, busy: number, canTake: number, util: number;
  if (trainer === "all") {
    name = "Spolu (PSB)";
    clients = (jerry?.clients || 0) + (terezka?.clients || 0);
    avg = (jerry?.recentWeekly || 0) + (terezka?.recentWeekly || 0);
    busy = (jerry?.busyWeekly || 0) + (terezka?.busyWeekly || 0);
    canTake = (jerry?.canTake || 0) + (terezka?.canTake || 0);
    util = vytazenieSpolu([jerry, terezka].filter(Boolean) as CapacityRow[]) ?? 0;
  } else {
    const c = trainer === "Jerry" ? jerry : terezka;
    name = trainer;
    clients = c?.clients || 0;
    avg = c?.recentWeekly || 0;
    busy = c?.busyWeekly || 0;
    canTake = c?.canTake || 0;
    util = c?.util || 0;
  }
  const color = util <= 100 ? C.green : util <= 113 ? C.orange : C.red;

  return (
    <Card style={{ marginBottom: 0, height: "100%", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <H3>
          <Info
            text={`Vyťaženie z REÁLNYCH hodín – „dvojitý strop". Rastie sa, kým buď typický týždeň (priemer) nedosiahne ideál ${TARGET_H}h, ALEBO rušný týždeň (80. percentil, nie jednorazová špička) nenarazí na strop ${BUSY}h – čo príde skôr. 100 % = jeden z týchto stropov je naplnený. „Zvládne ešte N" = koľko priemerných klientov pridať do tohto stropu. Mení sa podľa prepínača trénera.`}
            label={`Kapacita & vyťaženie — ${name}`}
          />
        </H3>
        <button onClick={() => onNavigate("klienti", "klienti")} style={{ ...linkBtn, fontSize: 12 }}>Detail →</button>
      </div>
      <div style={{ display: "flex", gap: 20, alignItems: "center", flex: 1, marginTop: 8, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 40, fontWeight: 800, color, lineHeight: 1 }}>{util.toFixed(0)}%</div>
          <div style={{ fontSize: 11, color: C.textMuted }}>vyťaženie (ideál {trainer === "all" ? TARGET_H * 2 : TARGET_H}h)</div>
        </div>
        <div style={{ flex: 1, minWidth: 170 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: C.textMuted, marginBottom: 4 }}>
            <span>Klienti</span>
            <strong style={{ color: C.text }}>{clients}</strong>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: C.textMuted, marginBottom: 4 }}>
            <span>Typický / rušný týždeň</span>
            <strong style={{ color: C.text }}>{avg.toFixed(0)}h / {busy.toFixed(0)}h</strong>
          </div>
          <div style={{ fontSize: 14, fontWeight: 600, color: util >= 100 ? C.orange : C.accentLight }}>
            {util >= 100 ? "Na strope kapacity" : `Zvládne ešte ~${Sk.klienti(canTake)}`}
          </div>
        </div>
      </div>
    </Card>
  );
}

const linkBtn = { background: "none", border: "none", color: C.accentLight, cursor: "pointer", fontSize: 12, padding: 0 } as const;

/**
 * Meno človeka v notifikácii tučným.
 *
 * Jerry, 17. 8. 2026: „meno by malo byť aspoň hrubé." V zozname dvadsiatich
 * riadkov je meno to jediné, podľa čoho sa vyberá, čo čítať ďalej — a dovtedy
 * splývalo s vetou. Robí sa to tu, nad `detail`, aby to platilo pre VŠETKY
 * druhy notifikácií naraz; písať tučné meno do každého textu zvlášť by
 * znamenalo, že na polovicu sa zabudne.
 */
function sMenomTucne(item: RegisterItem) {
  const meno = item.oKom || (item.client && !item.client.includes("|") ? item.client : "");
  const i = meno ? item.detail.indexOf(meno) : -1;
  if (!meno) return item.detail;
  // Jerry, 8. 12. 2026 (hodiny nesedia): „nemá to žiadnu výpovednú hodnotu,
  // pretože neviem, o koho sa jedná." Riadok ukazuje len detail a ten meno
  // niesol len v titulku. Keď v texte chýba, dá sa pred neho — pre všetky
  // druhy naraz, nie po jednom.
  if (i < 0) return <><strong style={{ fontWeight: 700 }}>{meno}</strong>: {item.detail}</>;
  return (
    <>
      {item.detail.slice(0, i)}
      <strong style={{ fontWeight: 700 }}>{meno}</strong>
      {item.detail.slice(i + meno.length)}
    </>
  );
}

export function RegisterRow({ item, actions, onNavigate, chat, clients, kalendar }: { item: RegisterItem; actions: Actions; onNavigate: (tab: string, sub?: string, focus?: NavFocus) => void; chat?: AssistantChat; clients?: Record<string, ClientAgg>; kalendar?: KalUdalost[] }) {
  /** Otvorené okienko odpovede pre túto položku. */
  const [odpoved, setOdpoved] = useState(false);
  const [text, setText] = useState("");
  const [odlozit, setOdlozit] = useState(false);
  /** Menu „⋯" — menej časté možnosti s vetou, čo spravia. Len vzhľad, ack ostáva ten istý. */
  const [viac, setViac] = useState(false);

  const odloz = (dni: number) => {
    const d = dnesPraha(new Date(Date.now() + dni * 86400000));
    actions.ackAnomaly(item.key, `odlozene|${d}|`, true);
    setOdlozit(false);
  };
  const jump = item.category === "6M" ? "6m" : item.category === "Kapacita" ? "treningy" : "klienti";
  const jeRozhodnutie = item.category === "Rozhodnutie";
  // Niektoré položky nemajú klienta, majú miesto, kam sa ide pozrieť —
  // nesú ho v `client` ako „tab|podzáložka". Rozhoduje o tom prítomnosť
  // zvislej čiary, nie kategória: chýbajúci nájom je anomália rovnako ako
  // mlčiaci klient, ale otvoriť treba VZAS, nie kartu klienta.
  const zapisCiel = (item.client || "").includes("|") ? item.client!.split("|") : null;
  // Tretí diel cieľa je mesiac: „vysledky|mesacne|2026-07" otvorí obrazovku
  // AJ rozroluje otázky toho mesiaca. Doviesť človeka k tabuľke a nechať ho
  // hľadať riadok je polovičná práca — pripomienka má viesť až k písaniu.
  const openItem = () =>
    zapisCiel
      ? onNavigate(
          zapisCiel[0],
          zapisCiel[1] || undefined,
          // Tretie pole je buď mesiac, alebo týždeň (predpona „t:"). Bez neho
          // klik dopadol na zoznam a človek si riadok hľadal sám.
          // Štvrté pole je kategória v P&L — s ňou sa otvorí konkrétny riadok
          // a nie tabuľka, v ktorej ho treba hľadať (revízia 18. 8. 2026).
          // Týždeň sa posiela ako PONDELOK (RRRR-MM-DD), nie ako štítok riadku:
          // Tréningy podľa tvaru rozlišujú „zvýrazni riadok" od „ROZBAĽ ho".
          // So štítkom sa tabuľka len prefiltrovala a políčko na náročnosť
          // zostalo zabalené — Terezka 29. 8. 2026 nemala kam písať.
          zapisCiel[2]?.startsWith("t:")
            ? { week: zapisCiel[2].slice(2), nonce: Date.now() }
            : zapisCiel[2]?.startsWith("f:")
            ? { filter: zapisCiel[2].slice(2), nonce: Date.now() }
            // „k:Meno|uvodny" — človek AJ prepínač (Kalendár → Termíny pri
            // naplánovanej ponuke úvodnej lekcie, 26. 11. 2026).
            : zapisCiel[2]?.startsWith("k:")
            ? { ponuka: { klient: zapisCiel[2].slice(2), uvodny: zapisCiel[3] === "uvodny" }, nonce: Date.now() }
            : /^\d{4}-\d{2}$/.test(zapisCiel[2] || "")
              ? { month: zapisCiel[2], kategoria: zapisCiel[3] || undefined, nonce: Date.now() }
              // Tretí diel nemusí byť dátum — pri „marketing|dopyty|Meno" je to
              // človek, ktorého má cieľová obrazovka predvyplniť.
              : zapisCiel[2]
                ? { client: zapisCiel[2], nonce: Date.now() }
                // Prázdny focus s nonce = „vyčisti, čo tam zostalo". Bez toho
                // klik na „Tereza Pehalova (nový klient)" ukázal profil
                // NAPOSLEDY fokusovaného klienta a rámček Čakajú na
                // potvrdenie sa vôbec nevykreslil (revízia 19. 8. 2026).
                : { nonce: Date.now() },
        )
      : onNavigate(jump, undefined, item.client ? { client: item.client, nonce: Date.now() } : undefined);
  // Otázka „je toto duch?" sa dá zodpovedať rovno tu. Odpoveď sa uloží ku
  // klientovi, takže sa už nepýta znova — a duchov konečne vieme spočítať.
  // Sľuby dané človeku majú jedno tlačidlo, ktoré ich vybaví — nie „skryť".
  // Rozdiel je v tom, že po odklepnutí zostane pri položke napísané, ČO sa
  // stalo: „SMS poslaná" je záznam, „skryté" je zametenie.
  // Mesačná kontrola nesie so sebou celý prompt pre Clauda. Bez tlačidla by
  // pripomienka povedala „skontroluj peniaze" a ja by som hľadal, kde bol ten
  // dokument — a kontrola by sa nespravila. Text žije v kontrolnePrompty.ts,
  // nie tu: dve kópie promptu by po prvej zmene prestali sedieť.
  const kontrolaId = item.key.match(/^zapis\|kontrola-([a-z]+)-/)?.[1] || "";
  const promptKontrolyText = kontrolaId ? promptKontroly(kontrolaId) : null;
  const [promptStav, setPromptStav] = useState<"" | "ok" | "chyba">("");
  const skopirujPrompt = async () => {
    if (!promptKontrolyText) return;
    const ok = await doSchranky(promptKontrolyText);
    setPromptStav(ok ? "ok" : "chyba");
    setTimeout(() => setPromptStav(""), 2500);
  };

  const jeSms = item.key.startsWith("sms|");
  // Téma je čistá inšpirácia — niet kam „Otvoriť". Bez tohto klik padal na
  // Klienti (default jump) a viedol nikam (Jerry, 4. 9. 2026).
  const jeTema = item.key.startsWith("tema|");
  const jeOdmena = item.key.startsWith("referral|");
  const vybav = (poznamka: string) => actions.ackAnomaly(item.key, poznamka, true);

  // Návrh na priradenie názvu z kalendára — jeden klik namiesto otvárania
  // Kalendára (Jerry, 3. 9. 2026).
  const [navrhStav, setNavrhStav] = useState<"" | "uklada" | "chyba">("");
  /** Ktorá možnosť sa práve zapisuje; `chyba:<popis>` = tá neprešla. */
  const [akciaStav, setAkciaStav] = useState("");
  /**
   * „VYBAVENÉ" PRI OTÁZKE S MOŽNOSŤAMI SA PÝTA AKO (Jerry, 20. 10. 2026).
   * Pri končiacej platnosti padlo 1. 10. holé „vybavené" — ani doplnenie, ani
   * prepadnutie — a o hodinách Svetopluka a Kateřiny nebolo rozhodnuté nič.
   * Keď notifikácia nesie možnosti (`akcie`), klik na Vybavené ich ukáže
   * v okne s otázkou namiesto tichého odklepnutia.
   */
  const [pytaSaAko, setPytaSaAko] = useState(false);
  /**
   * Jedna možnosť z notifikácie. Keď nesie balíček, hodiny sa najprv zapíšu
   * a až potom sa odpovie — inak by zlyhaný zápis zostal umlčaný upozornením
   * a hodiny by nikde neboli.
   */
  const spravAkciu = async (a: NonNullable<RegisterItem["akcie"]>[number]) => {
    setAkciaStav(a.popis);
    if (a.balicek) {
      const ok = await actions.dopisHodiny(
        a.balicek.klient, a.balicek.nazov, a.balicek.hodiny, a.balicek.platnostOd, a.poznamka,
      ).catch(() => false);
      if (!ok) { setAkciaStav(`chyba:${a.popis}`); return; }
    }
    actions.ackAnomaly(item.key, a.poznamka, true);
    setAkciaStav("");
  };
  const potvrdNavrh = async () => {
    if (!item.navrh) return;
    setNavrhStav("uklada");
    try {
      await actions.mapujKalendar(item.navrh.nazov, item.navrh.trener, item.navrh.typ, item.navrh.klient);
      // Notifikácia sa uzavrie — po ďalšom načítaní kalendára už názov appka
      // pozná a nevráti sa, ale ack drží zmiznutie okamžite.
      actions.ackAnomaly(item.key, `priradené: ${item.navrh.klient}`, true);
    } catch {
      setNavrhStav("chyba");
    }
  };

  /**
   * Úvodný bez dopytu — zapíš ho rovno tu.
   *
   * Dopyt NEVZNIKÁ automaticky zámerne: appka pozná meno z názvu udalosti
   * v kalendári, ale nevie ZDROJ, a dopyt bez zdroja je presne to, čo kazí
   * lievik (68 klientov s neznámym pôvodom je dnes najväčšia diera v
   * marketingových číslach). Chýbal len ten jeden krok medzi „appka vie, že
   * chýba" a „je zapísaný" — Terezka 22. 8. 2026 skončila pri notifikácii,
   * ktorá ju poslala inam. Zdroj je jediné, čo treba doplniť; meno aj dátum
   * appka už má.
   */
  const jeBezDopytu = item.key.startsWith("bezdopytu|");
  const [dopytOtvoreny, setDopytOtvoreny] = useState(false);
  const [dopytZdroj, setDopytZdroj] = useState("");
  const [dopytOdKoho, setDopytOdKoho] = useState("");
  const [dopytBusy, setDopytBusy] = useState(false);
  const [dopytChyba, setDopytChyba] = useState("");
  const zapisDopyt = async () => {
    const meno = item.oKom || "";
    const datum = item.key.split("|")[1] || dnesPraha();
    if (!meno || !dopytZdroj || dopytBusy) return;
    setDopytBusy(true);
    setDopytChyba("");
    // saveLead vracia id, alebo null pri zlyhaní — položku smieme uzavrieť
    // LEN pri id. Tiché „hotovo" nad nezapísaným dopytom by bola tá istá
    // chyba, ktorá 9. 8. zjedla odpoveď o Danovi Kouřilovi.
    const id = await saveLead({
      date: datum, name: meno, source: dopytZdroj as never, status: "dohodnuty",
      referrer: dopytZdroj === "referencia" ? dopytOdKoho.trim() : "",
      note: "dopísané z notifikácie o úvodnom",
    }).catch(() => null);
    setDopytBusy(false);
    if (!id) { setDopytChyba("Dopyt sa NEULOŽIL — skús znova."); return; }
    setDopytOtvoreny(false);
    const zdrojLabel = SOURCES.find((x) => x.value === dopytZdroj)?.label || dopytZdroj;
    // Uzavretie položky prekreslí register a dopyt sa hneď objaví aj
    // v Marketingu a v Dopytoch. Dovtedy tu stálo „objaví sa pri najbližšom
    // načítaní dát" — appka na to má cestu, tak ju použi (kontrola 24. 9.).
    oznam("klienti");
    vybav(`dopyt dopísaný: ${zdrojLabel}${dopytZdroj === "referencia" && dopytOdKoho.trim() ? ` — od ${dopytOdKoho.trim()}` : ""}`);
  };
  /**
   * ÚVODNÝ DOHODNUTÝ — termín, prípadná zľava, odkaz a SMS na jednom mieste.
   *
   * Jerry, 1. 10. 2026: „po úvodnom telefonáte, kde Terezka dohodne termín,
   * posielam SMS klientovi — musím si uložiť číslo, skopírovať text, upraviť
   * ho podľa rodu a doplniť dátum a čas." Celý ten postup je tu: dátum, čas,
   * kto povedie úvodný a za koľko. Appka z toho vyrobí odkaz na stránku
   * `/u/<token>` a pripraví správu.
   *
   * SPRÁVA SA NEPOŠLE SAMA. Je v políčku, dá sa prepísať, a odošle sa až
   * klikom — to je to isté pravidlo ako pri SMS po tréningu: jedna správa,
   * ktorú niekto pred odoslaním videl. Ide von k cudziemu človeku a späť sa
   * vziať nedá.
   */
  /**
   * To isté tlačidlo pri DVOCH notifikáciách:
   *   • „Nový dopyt" (Terezkina) → stránka PRED úvodným,
   *   • „SMS po úvodnom" (toho, kto ho viedol) → stránka PO ňom.
   *
   * Je to tá istá práca — termín, odkaz, správa — len v inom bode cyklu,
   * takže je to jedna obsluha a jeden formulár. Dve kópie by sa rozišli.
   */
  const jeNovyDopyt = item.key.startsWith("odpoved|");
  const jePoUvodnom = item.key.startsWith("sms|");
  /** Úvodný v kalendári, SMS pred ním neodišla (24. 11. 2026) — termín je z kalendára. */
  const jeUvodnyBezSms = item.key.startsWith("uvodny-sms|");
  const uvDruh: "pred" | "po" = jePoUvodnom ? "po" : "pred";
  const [uvOtvoreny, setUvOtvoreny] = useState(false);
  /** Okno SMS pri notifikácii „posledná hodina / mínus" (9. 10. 2026). */
  const [smsOtvorene, setSmsOtvorene] = useState(false);
  const [uvDatum, setUvDatum] = useState(jeUvodnyBezSms && item.dalsiTrening ? item.dalsiTrening.slice(0, 10) : "");
  const [uvCas, setUvCas] = useState(jeUvodnyBezSms && item.dalsiTrening ? item.dalsiTrening.slice(11, 16) : "10:00");
  const [uvTrener, setUvTrener] = useState(item.trener === "Jerry" ? "Jerry" : "Terezka");
  const [uvCena, setUvCena] = useState("1100");
  const [uvText, setUvText] = useState("");
  const [uvOdkaz, setUvOdkaz] = useState("");
  const [uvBusy, setUvBusy] = useState(false);
  const [uvChyba, setUvChyba] = useState("");
  /**
   * Telefón: dopyt si ho nesie sám, klient po úvodnom je už vo fakturačných
   * kontaktoch — ten istý zdroj, z akého ho berie SMS po tréningu.
   */
  const [uvTelefon, setUvTelefon] = useState(item.telefon || "");
  useEffect(() => {
    if ((!jePoUvodnom && !jeUvodnyBezSms) || !item.oKom || uvTelefon) return;
    void fetch("/api/vydane-faktury", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((j: { udaje?: { klient: string; telefon?: string }[] }) => {
        setUvTelefon(String((j.udaje || []).find((u) => u.klient === item.oKom)?.telefon || ""));
      })
      .catch(() => setUvTelefon(""));
  }, [jePoUvodnom, jeUvodnyBezSms, item.oKom, uvTelefon]);
  const uvCislo = cisloPreBranu(uvTelefon);
  /**
   * Doplniť telefón priamo v notifikácii (Jerry, 24. 11. 2026: „keď tam neni
   * telefónne číslo vyplnené, tak dať možnosť doplniť"). Ukladá sa do profilu
   * tým istým zápisom ako v okne SMS (`/api/vydane-faktury` akcia `udaje`),
   * takže ho má aj karta klienta a ďalšie SMS. Bez uloženia by SMS odišla,
   * ale číslo by sa pri ďalšej stratilo.
   */
  const [noveCislo, setNoveCislo] = useState("");
  const [ukladamCislo, setUkladamCislo] = useState(false);
  const ulozCisloUvodneho = async () => {
    const nove = noveCislo.trim();
    if (!item.oKom || !cisloPreBranu(nove) || ukladamCislo) return;
    setUkladamCislo(true); setUvChyba("");
    const r = await fetch("/api/vydane-faktury", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "udaje", klient: item.oKom, telefon: nove }),
    }).then((x) => x.json() as Promise<{ ok?: boolean; error?: string }>).catch(() => ({ ok: false, error: "spojenie zlyhalo" }));
    setUkladamCislo(false);
    if (!r?.ok) { setUvChyba(r?.error || "Číslo sa neuložilo — skús znova."); return; }
    setUvTelefon(nove);
    setNoveCislo("");
    oznam("klienti");
  };

  const pripravUvodny = async () => {
    if (!item.oKom || !uvDatum || !uvCas || uvBusy) return;
    setUvBusy(true);
    setUvChyba("");
    try {
      const r = await fetch("/api/uvodny", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          akcia: "odkaz", klient: item.oKom, druh: uvDruh,
          trener: uvTrener, kedy: `${uvDatum}T${uvCas}`,
          // Cena patrí k úvodnému; po ňom sa už platí za balíček.
          cena: uvDruh === "po" || uvCena.trim() === "" ? null : Number(uvCena),
        }),
      }).then((x) => x.json() as Promise<{ ok?: boolean; odkaz?: string; error?: string }>);
      if (!r.ok || !r.odkaz) { setUvChyba(r.error || "Odkaz sa nepodarilo vyrobiť."); return; }
      setUvOdkaz(r.odkaz);
      // Bez diakritiky: s mäkčeňmi má SMS limit 70 znakov namiesto 160
      // a z jednej správy by boli tri.
      setUvText(uvDruh === "po" ? textSmsPoUvodnom(item.oKom || "", r.odkaz) : textSmsPredUvodnym(item.oKom || "", r.odkaz));
    } catch {
      setUvChyba("Odkaz sa nepodarilo vyrobiť — skús znova.");
    } finally {
      setUvBusy(false);
    }
  };

  const posliUvodnuSms = async () => {
    if (!uvCislo || !uvText.trim() || uvBusy) return;
    setUvBusy(true);
    setUvChyba("");
    try {
      const r = await fetch("/api/sms", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ klient: item.oKom, telefon: uvTelefon, text: uvText.trim(), druh: "uvodny" }),
      }).then((x) => x.json() as Promise<{ ok?: boolean; error?: string }>);
      if (!r.ok) { setUvChyba(r.error || "SMS neodišla."); return; }
      setUvOtvoreny(false);
      vybav(uvDruh === "po"
        ? `SMS po úvodnom odoslaná · ďalší tréning ${uvDatum} ${uvCas}`
        : `úvodný dohodnutý ${uvDatum} ${uvCas} · ${uvTrener} · SMS odoslaná`);
    } catch {
      setUvChyba("SMS neodišla — skús znova.");
    } finally {
      setUvBusy(false);
    }
  };

  /**
   * Dôvod odchodu na jeden klik.
   *
   * Jerry, 17. 8. 2026. Pole `precoNeprisiel` existovalo, ale bolo v Marketingu
   * a nikto tam nechodí — z trinástich ľudí, čo po úvodnom neprišli, ho malo
   * vyplnené sedem, a všetkých sedem musel Jerry vylovoiť z hlavy pri debate.
   * Otázka musí prísť tam, kde sa aj tak pozerá, a odpoveď musí trvať dve
   * sekundy. Preto chipy, nie textové pole.
   *
   * Sú aj pri otázke „je toto duch?" — mesiac ticha a nevrátenie sa po úvodnom
   * je tá istá otázka položená v inom čase.
   */
  const [dovodOtvoreny, setDovodOtvoreny] = useState(false);
  /**
   * Neúspešný zápis sa povie nahlas.
   *
   * Chipy robili optimistický zápis a návratovú hodnotu `setOverride`
   * zahadzovali — položka sa zavrela, karta klienta sa prekreslila a po
   * reloade bolo prázdno. Je to presne tá chyba, kvôli ktorej Jerry raz celý
   * večer vypisoval dôvody do niečoho, čo len vyzeralo funkčne (13. 8.).
   */
  const [chybaZapisu, setChybaZapisu] = useState<string | null>(null);
  const zapis = (p: Promise<boolean>, co: string) => {
    setChybaZapisu(null);
    return p.then((ok) => {
      if (!ok) setChybaZapisu(`${co} sa NEZAPÍSALO — skús znova.`);
      return ok;
    });
  };
  /**
   * „Ozval som sa" — pečiatka času jedným klikom.
   *
   * Jerry, 24. 9. 2026. Čas odpovede sa dal zapísať len na obrazovke Dopyty,
   * kam nikto nechodí v tej chvíli, keď sa ozýva — a tak zostalo 46 zo 47
   * dopytov bez neho. Notifikácia je jediné miesto, kde človek v tej chvíli
   * je, tak sa zapisuje odtiaľto.
   *
   * Poradie je ako pri dôvode: najprv zápis, až potom uzavretie položky.
   * Obrátene by otázka zmizla aj vtedy, keď sa pečiatka nikam nezapísala.
   */
  // Kľúč je `odpoved|<id>`. Do 25. 9. 2026 to bol vlastný `ozvatsa|<id>`,
  // lenže to bola druhá položka o tom istom dopyte — Terezke sa každé ráno
  // hlásil každý neodpovedaný dopyt dvakrát.
  const jeOzvatSa = item.key.startsWith("odpoved|");
  const [ozyvamSa, setOzyvamSa] = useState(false);
  const zapisOzvanie = () => {
    const id = item.key.split("|")[1];
    if (!id) return;
    setOzyvamSa(true);
    void ozvalSomSa(id)
      .then((ok) => {
        setOzyvamSa(false);
        if (!ok) return;
        actions.ackAnomaly(item.key, "ozvané", true);
        // Rýchlosť odpovede počíta obrazovka Dopyty z `data.leads` — bez
        // obnovenia by tam číslo zostalo staré.
        void actions.refresh();
      })
      .catch(() => setOzyvamSa(false));
  };

  const jeOtazkaDovodu = item.key.startsWith("dovod|") && !!item.client;
  const zapisDovod = (dovod: string) => {
    if (!item.client) return;
    // Zapíše sa ku KLIENTOVI (tam ho číta lievik aj Jarvis) a AŽ POTOM sa
    // položka uzavrie — inak by otázka zmizla aj vtedy, keď sa odpoveď
    // nikam nezapísala, a druhýkrát by sa už nikto nespýtal.
    void zapis(actions.setOverride(item.client, "precoNeprisiel" as never, dovod), "Dôvod").then((ok) => {
      if (!ok) return;
      actions.ackAnomaly(item.key, dovod, true);
      setDovodOtvoreny(false);
    });
  };
  /**
   * Nezhoda kalendára s exportom má dve odpovede a každá znamená niečo iné.
   *
   * „Netrénoval" nie je odškrtnutie — zapíše sa do Kalendára ako zrušený
   * tréning, takže ho appka prestane počítať ako dôkaz, že klient chodí.
   * Bez toho by kalendár mlčky kryl človeka, ktorý prestal chodiť.
   *
   * „Trénoval, chýba v exporte" je opačný prípad: odrobená hodina, ktorá nie
   * je vyfakturovaná. Odpoveď zostáva pri položke a v pamäti odpovedí.
   */
  const jeNepotvrdeny = item.key.startsWith("nepotvrdene|");
  const nepotvrdenyDatum = jeNepotvrdeny ? item.key.split("|")[1] : "";
  const odpovedzNetrenoval = () => {
    if (!item.client || !nepotvrdenyDatum) return;
    // „zapísané do Kalendára" sa smie tvrdiť až po zapísaní — zapisZrusenie
    // pri neúspechu hádže a položka vtedy zostane otvorená.
    void actions.zapisZrusenie(item.client, nepotvrdenyDatum, "netrénoval — potvrdené z notifikácie")
      .then(() => vybav("netrénoval — zapísané do Kalendára ako zrušený"))
      .catch(() => {});
  };

  const jeOtazkaDuch = item.key.startsWith("duch|") && !!item.client;
  // Dve odpovede, lebo mesiac ticha má v praxi presne dva významy: buď klient
  // zmizol (duch), alebo je to dohodnutá prestávka. „Pauza" nastaví stav
  // klienta, čím sa stíšia aj ostatné upozornenia — nie je to len odškrtnutie.
  const odpovedzDuch = () => {
    if (!item.client) return;
    // Dátum v odpovedi viaže odpoveď na TÚTO epizódu ticha — keď sa klient
    // vráti a o rok znova stíchne, otázka sa položí znova.
    void zapis(actions.setOverride(item.client, "duch" as never, `ano|${dnesPraha()}`), "Odpoveď o duchovi")
      .then((ok) => ok && actions.setOverride(item.client!, "status" as never, "Neaktívny"))
      .then((ok) => { if (ok === false) setChybaZapisu("Stav klienta sa NEZAPÍSAL — skús znova."); });
    // A odpoveď spraví aj to, čo z nej vyplýva. Doteraz sa len zapísala: klient
    // zostal medzi aktívnymi, počítal sa do počtu klientov a jeho neminuté
    // hodiny visel v appke ako záväzok, ktorý nikto nevyužije. Potvrdiť ducha
    // a nechať ho v tabuľke aktívnych je to isté ako nepotvrdiť ho.
    //
    // Vrátiť sa to dá vždy — v karte klienta (Klienti → ✎) je na to tlačidlo a
    // zruší oboje naraz.
  };
  const odpovedzPauza = () => {
    if (item.client) void zapis(actions.setOverride(item.client, "status" as never, "Pauza"), "Pauza");
  };

  // Odpoveď ide Jarvisovi aj s položkou, ktorej sa týka. Bez toho by musel
  // Jerry prepisovať kontext, ktorý appka už pozná — a práve to je dôvod,
  // prečo sa takéto veci nikdy nezapíšu.
  /**
   * Kto je čí klient sa zapíše rovno, nie ako návrh (Jerry, 17. 8. 2026).
   *
   * Podľa primárneho trénera sa filtruje celý register. Kým veta „to je
   * klientka Terezky" končila iba ako poznámka, Jerry dostával upozornenia na
   * klientov, ktorých netrénuje — a to je presne to, na čo sa 12. 8. sťažoval.
   *
   * Zapisuje sa len vtedy, keď je isté OBOJE: koho sa veta týka (položka má
   * meno a to meno appka pozná) a koho menuje (jeden tréner, nie obaja).
   * Falošný zápis by klienta prehodil cudziemu trénerovi a nikto by si toho
   * nevšimol.
   */
  const zapisTrenera = (veta: string): string | null => {
    const meno = item.oKom || item.client;
    if (!meno || meno.includes("|") || !clients?.[meno]) return null;
    const trener = trenerZOdpovede(veta);
    if (!trener || clients[meno].primaryTrainer === trener) return null;
    void zapis(actions.setOverride(meno, "primaryTrainer" as never, trener), "Priradenie trénera");
    return `${meno} → tréner ${trener}`;
  };

  /**
   * Odošle odpoveď k položke a uzavrie ju.
   *
   * `vlastnyText` je pre tlačidlá, ktoré odpoveď POZNAJÚ — „Vybavené“ je to
   * isté, ako keby Jerry napísal „vybavené“ a odoslal. Bez parametra by sa
   * musel volať `setText` a hneď za ním odoslanie, čo nefunguje: stav sa
   * v Reacte nastaví až do ďalšieho vykreslenia.
   */
  const posliJarvisovi = (vlastnyText?: string, otvorOkno = true) => {
    const t = (vlastnyText ?? text).trim();
    if (!chat || !t) return;
    // Odpoveď sa zapíše HNEĎ, deterministicky — nie až Jarvisovou akciou.
    //
    // 9. 8. sa presne tu stratila odpoveď o Danovi Kouřilovi: Jerry ju
    // odoslal, stream sa nedokončil, ack nevznikol a položka ticho zostala
    // otvorená. Zápis odpovede je účtovníctvo a účtovníctvo nesmie závisieť
    // od toho, či dobehne odpoveď jazykového modelu. Položka sa uzavrie
    // s odpoveďou ako poznámkou; keby sa ukázalo, že sa uzavrieť nemala,
    // „Vrátiť" ju otvorí späť a poznámka zostáva.
    const zapisane = zapisTrenera(t);
    // Vysvetlenie zrušeného tréningu si Kalendár vyzdvihne sám — buď hneď, ak
    // už zmenu vidí, alebo pri najbližšej synchronizácii. Bez toho sa tá istá
    // veta písala dvakrát a druhýkrát už nikto nevedel, že to bola včela.
    const meno = item.oKom || item.client;
    const preKalendar = meno && !meno.includes("|") && clients?.[meno] && znieAkoZrusenie(t);
    if (preKalendar) {
      // Keď ten človek DNES v kalendári tréning má, zápis ide rovno tam ako
      // zrušenie — jeden zápis, o ktorom vedia obe strany. Notifikácie o ňom
      // stíchnu okamžite (chip v + Zápis, dnešná hodina, SMS po úvodnom)
      // a Kalendár má záznam aj dôvod, takže sa nespýta druhýkrát.
      const dnes = dnesPraha();
      const maDnesTrening = (kalendar || []).some(
        (u) => u.klient && normName(u.klient) === normName(meno!) && u.zaciatok.slice(0, 10) === dnes
          && (u.typ === "trening" || u.typ === "uvodny"),
      );
      if (maDnesTrening) void actions.zapisZrusenie(meno!, dnes, t);
      // Inak veta počká: zrušenie sa v kalendári objaví až po synchronizácii.
      else actions.ackAnomaly(`kalvysv|${normName(meno!)}|${dnes}`, t, true);
    }
    actions.ackAnomaly(item.key, `odpoveď: ${t}${zapisane ? ` · zapísané: ${zapisane}` : ""}`, true);
    // Okno sa otvára len tam, kde Jerry odpoveď NAPÍSAL a čaká na reakciu.
    // Pri „Vybavené“ je to jeden klik na uzavretie veci — otvorený chat je
    // pri ňom rušivý (Jerry, 31. 8. 2026). Správa Jarvisovi ide aj tak, len
    // potichu: uloží sa do rozhovoru a on o výsledku vie.
    if (otvorOkno) chat.setFloatingOpen(true);
    void chat.ask(
      `Toto je odpoveď na notifikáciu z Kokpitu (v dátach: naCoSaPozriet).\n\n` +
      `key: ${item.key}\n` +
      `Položka (${item.category}): ${item.title}\n` +
      `Detail: ${item.detail}\n\n` +
      `Moja odpoveď: ${t}\n\n` +
      (zapisane ? `Appka z tejto vety už sama zapísala do dát: ${zapisane}. Nenavrhuj to znova, len to jednou vetou potvrď.\n\n` : "") +
      `Odpoveď je už zapísaná k položke a položka je uzavretá — NEZAPISUJ ju znova ` +
      `a neposielaj ack-anomaly. Tvoja práca je nadstavba: ak z odpovede vyplýva ` +
      `pripomienka do budúcnosti, zapíš záver (zapis-zaver s termínom overenia); ` +
      `ak vyplýva úprava dát, navrhni ju; ak nevyplýva nič, len krátko potvrď. ` +
      `Ak ti chýba informácia, spýtaj sa — nehádaj.`,
    );
    setText("");
    setOdpoved(false);
  };

  return (
    <div style={{ padding: "9px 11px", marginBottom: 5, borderRadius: 8, background: item.acked ? C.track : item.tone === "red" ? C.redBg : item.tone === "blue" ? C.blueBg : C.orangeBg, opacity: item.acked ? 0.6 : 1 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, flexWrap: "wrap" }}>
        <span style={badge(catTone(item.category))}>{item.category}</span>
        <span style={{ color: C.text }}>{sMenomTucne(item)}</span>
        <div className="psb-akcie-polozky" style={{ marginLeft: "auto", display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "flex-end", whiteSpace: "nowrap" }}>
          {(jeOtazkaDovodu || jeOtazkaDuch) && !item.acked && (
            <button onClick={() => setDovodOtvoreny((o) => !o)} style={{ ...linkBtn, color: dovodOtvoreny ? C.accentLight : C.accent }}>
              {dovodOtvoreny ? "Zavrieť" : "Prečo?"}
            </button>
          )}
          {promptKontrolyText && (
            <button onClick={() => void skopirujPrompt()} style={{ ...linkBtn, color: promptStav === "ok" ? C.green : promptStav === "chyba" ? C.red : C.blue }}>
              {promptStav === "ok" ? "Skopírované" : promptStav === "chyba" ? "Schránka odmietla" : "Prompt pre Clauda"}
            </button>
          )}
          {jeOzvatSa && !item.acked && (
            <button onClick={zapisOzvanie} disabled={ozyvamSa} style={{ ...linkBtn, color: C.green }}>
              {ozyvamSa ? "zapisujem…" : "Ozvali sme sa"}
            </button>
          )}
          {item.sms && !item.acked && (
            <button onClick={() => setSmsOtvorene((o) => !o)} style={{ ...linkBtn, color: smsOtvorene ? C.accentLight : C.green }}>
              {smsOtvorene ? "Zavrieť" : "Poslať SMS"}
            </button>
          )}
          {item.sms?.naDalsi && !item.acked && (
            <button onClick={() => actions.fakturaNaDalsi(item.sms!.meno)} style={{ ...linkBtn, color: C.green }}>Na ďalší balíček</button>
          )}
          {jeSms && !item.acked && (
            <button onClick={() => setUvOtvoreny((o) => !o)} style={{ ...linkBtn, color: uvOtvoreny ? C.accentLight : C.green }}>
              {uvOtvoreny ? "Zavrieť" : "Poslať SMS po úvodnom"}
            </button>
          )}
          {jeSms && !item.acked && (
            <button onClick={() => vybav("SMS poslaná")} style={{ ...linkBtn, color: C.textMuted }}>Poslané ručne</button>
          )}
          {jeOdmena && !item.acked && (
            <button onClick={() => vybav("zľava 10 % daná")} style={{ ...linkBtn, color: C.green }}>Zľava daná</button>
          )}
          {jeOtazkaDuch && !item.acked && (
            <>
              <button onClick={odpovedzDuch} style={{ ...linkBtn, color: C.red }}>Áno, duch</button>
              <button onClick={odpovedzPauza} style={{ ...linkBtn, color: C.blue }}>Pauza</button>
            </>
          )}
          {jeNepotvrdeny && !item.acked && (
            <>
              <button onClick={odpovedzNetrenoval} style={{ ...linkBtn, color: C.red }}>Netrénoval</button>
              <button onClick={() => vybav("trénoval")} style={{ ...linkBtn, color: C.green }}>Trénoval</button>
            </>
          )}
          {jeBezDopytu && !item.acked && (
            <button onClick={() => setDopytOtvoreny((o) => !o)} style={{ ...linkBtn, color: dopytOtvoreny ? C.accentLight : C.green }}>
              {dopytOtvoreny ? "Zavrieť" : "Zapísať dopyt"}
            </button>
          )}
          {(jeNovyDopyt || jeUvodnyBezSms) && !item.acked && (
            <button onClick={() => setUvOtvoreny((o) => !o)} style={{ ...linkBtn, color: uvOtvoreny ? C.accentLight : C.green }}>
              {uvOtvoreny ? "Zavrieť" : jeUvodnyBezSms ? "Poslať SMS pred úvodným" : "Úvodný dohodnutý"}
            </button>
          )}
          {item.navrh && !item.acked && (
            <button onClick={() => void potvrdNavrh()} disabled={navrhStav === "uklada"} style={{ ...linkBtn, color: navrhStav === "chyba" ? C.red : C.green }}>
              {navrhStav === "uklada" ? "Priradzujem…" : navrhStav === "chyba" ? "Skús znova" : `Áno, ${item.navrh.klient.split(" ")[0]}`}
            </button>
          )}
          {/* MOŽNOSTI PRIAMO TU, NIE V TEXTE.
              Jerry, 28. 9. 2026: „daj do notifikácií rovno možnosť namiesto
              pýtania sa." Upozornenie, ktoré vymenuje, čo sa dá urobiť, a
              potom pošle človeka urobiť to inam, je polovičná odpoveď. */}
          {!item.acked && (item.akcie || []).map((a) => (
            <button
              key={a.popis}
              onClick={() => void spravAkciu(a)}
              disabled={akciaStav === a.popis}
              style={{ ...linkBtn, color: akciaStav === `chyba:${a.popis}` ? C.red : a.balicek ? C.green : C.textMuted }}
            >
              {akciaStav === a.popis ? "…" : akciaStav === `chyba:${a.popis}` ? "skús znova" : a.popis}
            </button>
          ))}
          {!item.acked && !jeRozhodnutie && !jeTema && <button onClick={openItem} style={linkBtn}>{item.navrh ? "Nie, otvoriť" : "Otvoriť →"}</button>}
          {/* Téma nemá „Otvoriť" — namiesto toho pošle dnešnú tému Jarvisovi
              a nechá ho napísať konkrétny hook a záver v PSB štýle (Jerry,
              7. 9. 2026). Appka dáva TVAR viet, Jarvis konkrétne slová —
              natvrdo napísané by zneli genericky. */}
          {jeTema && chat && !item.acked && (
            <button
              onClick={() => {
                const t = item.detail.split(/ 🎬 | · zdroj:/)[0].trim();
                chat.newChat("marketing");
                chat.setFloatingOpen(true);
                void chat.ask(`Na dnešné hovorené video (do 60 s) mi napíš PRVÚ vetu (hook) a POSLEDNÚ vetu (záver) v našom štýle — vecne, konkrétne, bez klišé a bez hype. Stred nepíš, ten poviem voľne. Daj mi 2 varianty.\n\nTéma: ${t}`);
              }}
              style={{ ...linkBtn, color: C.accentLight }}
              title="Jarvis ti napíše prvú a poslednú vetu k tejto téme"
            >
              ✍️ Napíš hook a záver
            </button>
          )}
          {/* „Otvoriť" ťa prepne na miesto, ale odpoveď na otázku typu „prečo
              chýba nájom" tam nikde nezapíšeš. Odpovedať sa dá rovno tu —
              text ide Jarvisovi aj s tým, čoho sa týka, takže nemusíš
              vysvetľovať kontext, ktorý appka už pozná. */}
          {/* „Vybavené" — viem o tom a je to vyriešené.
              Chýbal krok medzi „Skryť" (nevybavené, len preč) a napísanou
              odpoveďou. Jerry, 30. 8. 2026: pri Jarvisovej pripomienke typu
              „Ozvať sa Michalovi po návrate. Zabralo to?" nechce písať vetu —
              chce povedať, že to je hotové. Robí presne to, čo napísaná
              odpoveď „vybavené": zapíše ju k položke, uzavrie ju a pošle to
              Jarvisovi, aby vedel, ako jeho záver dopadol. */}
          {!item.acked && (
            <button
              onClick={() => ((item.akcie || []).length
                ? setPytaSaAko((v) => !v)
                : chat ? posliJarvisovi("vybavené", false) : actions.ackAnomaly(item.key, "vybavené", true))}
              style={{ ...linkBtn, color: C.green }}
              title={(item.akcie || []).length ? "Vybavené — ako? Vyber, čo sa stalo" : "Viem o tom a je to vyriešené"}
            >
              Vybavené
            </button>
          )}
          {!item.acked && pytaSaAko && (item.akcie || []).length > 0 && (
            <div style={{ flexBasis: "100%", marginTop: 6, padding: "10px 12px", borderRadius: 9, border: `1px solid ${mix(C.green, 45)}`, background: C.surface, display: "flex", flexDirection: "column", gap: 8, whiteSpace: "normal" }}>
              <div style={{ fontSize: 12.5, color: C.text, fontWeight: 600 }}>Ako je to vybavené?</div>
              <div style={{ fontSize: 11.5, color: C.textMuted }}>Bez výberu by o hodinách nebolo rozhodnuté nič — appka by ich ďalej počítala, akoby platili.</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {(item.akcie || []).map((a) => (
                  <button
                    key={a.popis}
                    onClick={() => void spravAkciu(a).then(() => setPytaSaAko(false))}
                    disabled={akciaStav === a.popis}
                    style={{ padding: "6px 12px", borderRadius: 8, fontSize: 12, fontWeight: 600, fontFamily: "inherit", cursor: "pointer", border: `1px solid ${mix(C.green, 50)}`, background: mix(C.green, 12), color: akciaStav === `chyba:${a.popis}` ? C.red : C.green }}
                  >
                    {akciaStav === a.popis ? "…" : akciaStav === `chyba:${a.popis}` ? "skús znova" : a.popis}
                  </button>
                ))}
                <button onClick={() => setPytaSaAko(false)} style={{ ...linkBtn, color: C.textMuted }}>zrušiť</button>
              </div>
            </div>
          )}
          {/* Odpovedať, Odložiť, Skryť a Nehlásiť sú pod „⋯" (1. 11. 2026): šesť
              rovnocenných slov v riadku sa nedalo prečítať a rozdiel medzi Skryť,
              Odložiť a Nehlásiť z nápisu nebolo poznať. Každá možnosť robí presne
              to isté čo predtým, len hovorí, čo spraví. */}
          {!item.acked && (
            <button
              onClick={() => setViac((o) => !o)}
              aria-expanded={viac}
              title="Ďalšie možnosti: odpovedať, odložiť, skryť, nehlásiť"
              style={{ ...linkBtn, color: viac ? C.accentLight : C.textMuted, fontWeight: 700, padding: "0 4px" }}
            >
              ⋯
            </button>
          )}
          {/* „Nehlásiť" umlčí CELÝ druh upozornenia, nie jeden dátum.
              Skryť rieši jednu položku — lenže kľúč nesie dátum („dnes|
              2026-08-09|Jan Kral"), takže tá istá vec bola zajtra späť
              a Skryť vyzeralo, že nefunguje. Toto je odpoveď na „niektoré
              sú irelevantné": povieš to raz a je ticho. Vrátiť sa dá
              v Skrytých. Od 10. 8. ho majú VŠETKY položky (Jerry: „nehlásiť
              mi daj na všetky udalosti") — položka bez rodiny sa umlčí podľa
              vlastného kľúča. */}
          {item.acked && (
            <button onClick={() => { actions.ackAnomaly(item.key, "", false); if (item.rodina) actions.ackAnomaly(`mute|${item.rodina}`, "", false); }} style={linkBtn}>Vrátiť</button>
          )}
          {!item.acked && viac && (
            <div style={{ flexBasis: "100%", marginTop: 6, padding: "4px 10px", borderRadius: 9, border: `1px solid ${C.border}`, background: C.surface, display: "flex", flexDirection: "column" }}>
              {[
                ...(chat ? [{
                  popis: odpoved ? "Zavrieť odpoveď" : "Odpovedať", co: "Napíšeš vetu; zapíše sa k tejto položke a dostane ju aj Jarvis.",
                  klik: () => setOdpoved((o) => !o),
                }] : []),
                {
                  popis: odlozit ? "Zavrieť odloženie" : "Odložiť", co: "Zmizne a sama sa vráti v deň, ktorý vyberieš.",
                  klik: () => setOdlozit((o) => !o),
                },
                {
                  popis: "Skryť", co: "Schová len túto položku, nevybavenú. Nájdeš ju v Skrytých.",
                  klik: () => actions.ackAnomaly(item.key, "skryté"),
                },
                {
                  popis: "Nehlásiť", co: "Tento druh upozornenia už nehlási vôbec. Vrátiť sa dá v Skrytých.",
                  klik: () => actions.ackAnomaly(`mute|${item.rodina || item.key}`, "nehlásiť tento druh"),
                },
              ].map((m) => (
                <button
                  key={m.popis}
                  onClick={() => { setViac(false); m.klik(); }}
                  style={{ ...linkBtn, display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap", padding: "6px 0", textAlign: "left", color: C.text, borderBottom: `1px solid ${mix(C.border, 40)}` }}
                >
                  <span style={{ fontWeight: 600, minWidth: 70 }}>{m.popis}</span>
                  <span style={{ color: C.textMuted, fontWeight: 400, flex: "1 1 200px", whiteSpace: "normal" }}>{m.co}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Čo si na to odpovedal.
          Odpoveď sa ukladala od začiatku, ale nikde sa nezobrazovala — riadok
          len zošedol. Sedemnásteho augusta bolo v databáze dvadsať viet, ktoré
          appka vedela a nevedela povedať: „Radek dal júl zadarmo", „Iva je
          klientka Terezky". Kto odpovedá do prázdna, prestane odpovedať. */}
      {item.note && (
        <div style={{ marginTop: 6, fontSize: 12, color: C.textMuted, display: "flex", gap: 6 }}>
          <span style={{ color: C.textDim, flexShrink: 0 }}>↳</span>
          <span>
            {item.note}
            {/* Meno len keď ho appka naozaj vie. Odpovede spred 24. 8. 2026
                autora nemajú a dopísať ho spätne by bola domnienka. */}
            {item.kto && <span style={{ color: C.textDim }}> — {item.kto}</span>}
          </span>
        </div>
      )}

      {/* Čo sa na to isté odpovedalo naposledy.
          Denné pripomienky nesú v kľúči dátum, takže zajtra prídu ako nová
          položka a včerajšia odpoveď sa k nim neviaže — Terezka odpovedala
          „poviem jej to dneska" a na druhý deň dostala tú istú vetu, akoby sa
          nič nestalo. Vec sa vracať MÁ, kým platí; len má pri sebe niesť, čo
          už raz zaznelo, nech nikto neodpovedá naslepo dvakrát. */}
      {!item.note && item.predchadzajuca && (
        <div style={{ marginTop: 6, fontSize: 12, color: C.textDim, display: "flex", gap: 6 }}>
          <span style={{ flexShrink: 0 }}>↺</span>
          <span>
            {/* Bez oslovenia: appka nevie, kto odpovedal — v anomaly_ack
                nie je autor. Tvrdiť „ty si odpovedal" by bola domnienka. */}
            {/* Bez slovesa: rod sa z mena hádať nedá. Konto Terezky sa volá
                „Terka" a podmienka na meno „Terezka" by napísala „odpovedal
                Terka". Dvojbodka povie to isté a nemôže sa mýliť. */}
            {item.predchadzajuca.kto
              ? `${kedyStrucne(item.predchadzajuca.kedy)} · ${item.predchadzajuca.kto}: `
              : `${kedyStrucne(item.predchadzajuca.kedy)} sa na to odpovedalo: `}
            <span style={{ color: C.textMuted }}>{item.predchadzajuca.text.replace(/^odpoveď:\s*/, "")}</span>
          </span>
        </div>
      )}

      {chybaZapisu && (
        <div style={{ marginTop: 6, fontSize: 12, color: C.red }}>{chybaZapisu}</div>
      )}

      {dovodOtvoreny && (
        <div style={{ marginTop: 9, paddingTop: 9, borderTop: `1px solid ${mix(C.border, 70)}`, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, color: C.textMuted }}>Dôvod:</span>
          {DOVODY_ODCHODU.map((d) => (
            <button key={d} onClick={() => zapisDovod(d)}
              style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 7, padding: "4px 11px", color: C.accentLight, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
              {d}
            </button>
          ))}
          {/* „Nevieme" je plnohodnotná odpoveď — je rozdiel medzi tým, že sme
              sa nepýtali, a tým, že to nechcel povedať. */}
          <button onClick={() => zapisDovod("nevieme — dôvod neznámy")}
            style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 7, padding: "4px 11px", color: C.textMuted, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
            nevieme
          </button>
        </div>
      )}

      {dopytOtvoreny && (
        <div style={{ marginTop: 9, paddingTop: 9, borderTop: `1px solid ${mix(C.border, 70)}`, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, color: C.textMuted }}>Zdroj:</span>
          {SOURCES.map((z) => (
            <button key={z.value} onClick={() => setDopytZdroj(z.value)}
              style={{ background: dopytZdroj === z.value ? mix(C.accent, 16) : "none", border: `1px solid ${dopytZdroj === z.value ? C.accent : C.border}`, borderRadius: 7, padding: "4px 11px", color: dopytZdroj === z.value ? C.accentLight : C.textMuted, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
              {z.label}
            </button>
          ))}
          {dopytZdroj === "referencia" && (
            <input value={dopytOdKoho} onChange={(e) => setDopytOdKoho(e.target.value)} placeholder="od koho? (meno)"
              style={{ padding: "5px 9px", borderRadius: 7, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12, width: 170 }} />
          )}
          <button onClick={() => void zapisDopyt()} disabled={!dopytZdroj || dopytBusy}
            style={{ padding: "5px 13px", borderRadius: 7, border: `1px solid ${mix(C.green, 50)}`, background: mix(C.green, 12), color: C.green, fontSize: 12, fontWeight: 600, cursor: !dopytZdroj || dopytBusy ? "default" : "pointer", opacity: !dopytZdroj || dopytBusy ? 0.45 : 1, fontFamily: "inherit" }}>
            {dopytBusy ? "Zapisujem…" : "Zapísať dopyt"}
          </button>
          {dopytChyba && <span style={{ fontSize: 12, color: C.red }}>{dopytChyba}</span>}
        </div>
      )}

      {/* Dozor reklám: rozhodnutie priamo tu, nie „choď to vybaviť inam". */}
      {item.reklama && !item.acked && (
        <ReklamaRozhodnutie item={item} onHotovo={(poznamka) => actions.ackAnomaly(item.key, poznamka, true)} onNavigate={onNavigate} />
      )}

      {smsOtvorene && item.sms && !item.acked && (
        <div style={{ marginTop: 9, paddingTop: 9, borderTop: `1px solid ${mix(C.border, 70)}` }}>
          {/* To isté okno ako v kroku 2 · SMS: text s odkazom, počet znakov,
              odošle sa až klikom. Po odoslaní sa notifikácia uzavrie
              („SMS poslaná") a vráti sa pri ďalšej zmene stavu. */}
          <SmsKlientovi
            vlozene
            meno={item.sms.meno}
            trener={item.sms.trener}
            zostatok={item.sms.zostatok}
            onOdoslane={() => { actions.ackAnomaly(item.key, "SMS poslaná", true); setSmsOtvorene(false); }}
          />
        </div>
      )}

      {/* SMS po úvodnom má jedno okno pre notifikáciu aj profil (28. 10. 2026). */}
      {uvOtvoreny && jePoUvodnom && item.oKom && (
        <div style={{ marginTop: 9, paddingTop: 9, borderTop: `1px solid ${mix(C.border, 70)}` }}>
          <SmsPoUvodnom meno={item.oKom} trener={item.trener} dalsiTrening={item.dalsiTrening} klucNotifikacie={item.key}
            onOdoslane={(p) => { setUvOtvoreny(false); vybav(p); }} />
        </div>
      )}
      {uvOtvoreny && !jePoUvodnom && (
        <div style={{ marginTop: 9, paddingTop: 9, borderTop: `1px solid ${mix(C.border, 70)}`, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 12, color: C.textMuted }}>{uvDruh === "po" ? "Ďalší tréning:" : "Termín:"}</span>
            <input type="date" value={uvDatum} onChange={(e) => setUvDatum(e.target.value)}
              style={{ padding: "5px 9px", borderRadius: 7, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12, colorScheme: "dark" }} />
            <input type="time" value={uvCas} onChange={(e) => setUvCas(e.target.value)}
              style={{ padding: "5px 9px", borderRadius: 7, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12, colorScheme: "dark" }} />
            <span style={{ fontSize: 12, color: C.textMuted, marginLeft: 4 }}>vedie:</span>
            {["Jerry", "Terezka"].map((t) => (
              <button key={t} onClick={() => setUvTrener(t)}
                style={{ background: uvTrener === t ? mix(C.accent, 16) : "none", border: `1px solid ${uvTrener === t ? C.accent : C.border}`, borderRadius: 7, padding: "4px 11px", color: uvTrener === t ? C.accentLight : C.textMuted, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
                {t}
              </button>
            ))}
            {uvDruh === "pred" && (
              <>
                <span style={{ fontSize: 12, color: C.textMuted, marginLeft: 4 }}>cena:</span>
                <input value={uvCena} onChange={(e) => setUvCena(e.target.value.replace(/[^\d]/g, ""))} inputMode="numeric"
                  style={{ padding: "5px 9px", borderRadius: 7, border: `1px solid ${uvCena !== "1100" ? C.green : C.border}`, background: C.bg, color: C.text, fontSize: 12, width: 72 }} />
                <span style={{ fontSize: 11.5, color: C.textDim }}>Kč{uvCena !== "1100" ? " · zľava sa ukáže aj na stránke" : ""}</span>
              </>
            )}
          </div>

          {!uvCislo && (jeUvodnyBezSms || jeNovyDopyt) && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, color: C.orange }}>{item.oKom} nemá v Kokpite telefón:</span>
              <input value={noveCislo} onChange={(e) => setNoveCislo(e.target.value)} inputMode="tel" placeholder="+420 …"
                name="psb-telefon" autoComplete="off" autoCorrect="off" spellCheck={false}
                onKeyDown={(e) => { if (e.key === "Enter") void ulozCisloUvodneho(); }}
                style={{ padding: "5px 9px", borderRadius: 7, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12, width: 150 }} />
              <button onClick={() => void ulozCisloUvodneho()} disabled={!cisloPreBranu(noveCislo.trim()) || ukladamCislo}
                style={{ padding: "5px 13px", borderRadius: 7, border: `1px solid ${mix(C.green, 50)}`, background: mix(C.green, 12), color: C.green, fontSize: 12, fontWeight: 600, cursor: "pointer", opacity: !cisloPreBranu(noveCislo.trim()) || ukladamCislo ? 0.45 : 1, fontFamily: "inherit" }}>
                {ukladamCislo ? "Ukladám…" : "Uložiť číslo"}
              </button>
              <span style={{ fontSize: 11.5, color: C.textDim }}>uloží sa aj do profilu</span>
            </div>
          )}
          {!uvOdkaz ? (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <button onClick={() => void pripravUvodny()} disabled={!uvDatum || !uvCas || uvBusy}
                style={{ padding: "5px 13px", borderRadius: 7, border: `1px solid ${mix(C.green, 50)}`, background: mix(C.green, 12), color: C.green, fontSize: 12, fontWeight: 600, cursor: !uvDatum || uvBusy ? "default" : "pointer", opacity: !uvDatum || uvBusy ? 0.45 : 1, fontFamily: "inherit" }}>
                {uvBusy ? "Pripravujem…" : "Pripraviť odkaz a SMS"}
              </button>
              {!uvCislo && !jeUvodnyBezSms && <span style={{ fontSize: 12, color: C.orange }}>{uvDruh === "po" ? "Klient nemá v Kokpite telefón" : "Dopyt nemá telefón"} — odkaz vyrobím, poslať ho budeš musieť ručne.</span>}
            </div>
          ) : (
            <>
              <div style={{ fontSize: 11.5, color: C.textDim, wordBreak: "break-all" }}>{uvOdkaz}</div>
              {/\/u\/([A-Za-z0-9]+)/.test(uvOdkaz) && (
                <a href={`/u/${/\/u\/([A-Za-z0-9]+)/.exec(uvOdkaz)![1]}?nahlad=1`} target="_blank" rel="noreferrer"
                  onClick={(e) => otvorNahlad(e, `/u/${/\/u\/([A-Za-z0-9]+)/.exec(uvOdkaz)![1]}?nahlad=1`)}
                  style={{ fontSize: 12, color: C.accentLight }}>👁 pozrieť, čo klient uvidí</a>
              )}
              <textarea value={uvText} onChange={(e) => setUvText(e.target.value)} rows={3}
                style={{ width: "100%", padding: "7px 9px", borderRadius: 7, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12.5, fontFamily: "inherit", resize: "vertical" }} />
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ fontSize: 11.5, color: dlzkaSpravy(uvText).sprav > 1 ? C.orange : C.textDim }}>
                  {dlzkaSpravy(uvText).znakov} znakov · {dlzkaSpravy(uvText).sprav} SMS
                </span>
                <button onClick={() => void posliUvodnuSms()} disabled={!uvCislo || !uvText.trim() || uvBusy}
                  style={{ padding: "5px 13px", borderRadius: 7, border: `1px solid ${mix(C.green, 50)}`, background: mix(C.green, 12), color: C.green, fontSize: 12, fontWeight: 600, cursor: !uvCislo || uvBusy ? "default" : "pointer", opacity: !uvCislo || uvBusy ? 0.45 : 1, fontFamily: "inherit" }}>
                  {uvBusy ? "Posielam…" : `Odoslať na ${uvCislo || "—"}`}
                </button>
                <button onClick={() => { void doSchranky(uvText); }} style={{ ...linkBtn, color: C.textMuted }}>Kopírovať text</button>
              </div>
            </>
          )}
          {uvChyba && <span style={{ fontSize: 12, color: C.red }}>{uvChyba}</span>}
        </div>
      )}

      {odlozit && (
        <div style={{ marginTop: 9, paddingTop: 9, borderTop: `1px solid ${mix(C.border, 70)}`, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, color: C.textMuted }}>Pripomenúť o:</span>
          {[["3 dni", 3], ["týždeň", 7], ["2 týždne", 14], ["mesiac", 30]].map(([lbl, dni]) => (
            <button key={String(lbl)} onClick={() => odloz(Number(dni))}
              style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 7, padding: "4px 11px", color: C.accentLight, fontSize: 12, cursor: "pointer" }}>
              {lbl}
            </button>
          ))}
        </div>
      )}

      {odpoved && chat && (
        <div style={{ marginTop: 9, paddingTop: 9, borderTop: `1px solid ${mix(C.border, 70)}` }}>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); posliJarvisovi(); }
              if (e.key === "Escape") setOdpoved(false);
            }}
            autoFocus
            rows={3}
            placeholder="Napíš, ako to je — napr. „nájom sa platil v hotovosti 28.7., dopíš ho do júla“."
            style={{ width: "100%", padding: "7px 9px", borderRadius: 7, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12.5, fontFamily: "inherit", resize: "vertical" }}
          />
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6, flexWrap: "wrap" }}>
            <button
              onClick={() => posliJarvisovi()}
              disabled={!text.trim()}
              style={{ background: text.trim() ? C.accentBg : "transparent", border: `1px solid ${text.trim() ? C.accent : C.border}`, borderRadius: 7, padding: "5px 13px", color: text.trim() ? C.accentLight : C.textDim, fontSize: 12, cursor: text.trim() ? "pointer" : "default" }}
            >
              Poslať Jarvisovi
            </button>
            <span style={{ fontSize: 11, color: C.textDim }}>
              Jarvis dostane aj to, čoho sa to týka — kontext písať nemusíš. Enter odošle, Shift+Enter urobí nový riadok.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

