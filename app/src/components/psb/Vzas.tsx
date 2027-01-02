import { chybajuOdpovede, faktMesiaca, NIC, NOVE_OTAZKY_OD, otazkyPre, predoslyMesiac, STAVY_SPLNENIA } from "../../lib/psb/otazkyMesiaca";
import { NAVYSE } from "../../lib/psb/hodinyNavyse";
import { PeniazePrehlad } from "./PeniazePrehlad";
import { DotaznikVysledky } from "./DotaznikVysledky";
import { BODY, kohortyKlientov, priemernePrezitie } from "../../lib/psb/kohorty";
import { oznam } from "../../lib/psb/obnovaSignal";
import { zlucZoznam } from "../../lib/psb/zlucZoznam";
import { Fragment, useContext, useEffect, useMemo, useState, type ReactNode, useRef } from "react";

import { PlatobneKanaly } from "./PlatobneKanaly";
import { fetchBtcReserve, fetchMonthNotes, fetchVzasSettings, fetchWeekEntries, saveMonthNoteSDovodom, saveVzasSetting, type BtcReserve, type MonthNote, type WeekEntry } from "../../lib/psb/client";
import { FinancieObsah } from "./Financie";
import { objednaneVerzia, monthlyFinance, predictCash, ZONE_HI, type CapacityRow, type ClientAgg, type RegisterItem, type SixMRow } from "../../lib/psb/compute";
import { fmtCZK, fmtDMY, mesiacCely, monthLabel } from "../../lib/psb/format";
import { ObdobieCtx } from "../../lib/psb/obdobie";
import { PRVY_MESIAC_Z_FIO, nastavPnlBunku, nastavPnlOverrides, nastavZmenyKategorii, vzasVerzia, premenujKategoriu, presunKategoriu, pridajKategoriu, skupinyPnl, zmenyKategoriiNaUlozenie, nastavPrijmyZTrackera, nastavVyplaty, pnlHodnotaOpravy, pnlJeOpravena, pnlOverridesNaUlozenie, pnlPovodnaHodnota, poslednyMesiacSDatami, vyplatyNaUlozenie } from "../../lib/psb/vzas";
import { rozpisPre, type PohybZaBunku } from "../../lib/psb/rozpis";
import { SADZBA_ZASKOK_KC, ZASKOK, ZASKOK_DO, ZASKOK_OD } from "../../lib/psb/zaskok";
import { CIEL_MESIACOV, breakEvenRad, chybaDoCiela } from "../../lib/psb/rezerva";
import { stavRezervnehoUctu } from "../../lib/psb/rezervaOdlozenie";
import { useRezerva } from "./useRezerva";
import { C, mix, S } from "../../lib/psb/theme";
import type { PSBData } from "../../lib/psb/types";
import type { NavFocus } from "./App";
import {
  CURRENT_ERA,
  DEBT_CHECKPOINT_2026,
  ZMIERNENE_DLHY,
  stavDlhu,
  JAREK_SPLATKY,
  JAREK_VKLADY,
  MATYAS,
  PNL,
  PRIJMY,
  PRIJMY_INE,
  PRIJMY_PTMINDER,
  QUARTERS,
  SALARY,
  SALARY_ERAS,
  SPOLOCNE,
  SEED_ANSWERS,
  NOVE_CIELE,
  SEED_CIELE,
  GOAL_STAV_LABEL,
  GOAL_PRIORITA_LABEL,
  SEED_NOTES,
  YEAR_IDX,
  answerKey,
  eraAt,
  itemNote,
  VZAS_MONTHS,
  VZAS_MONTH_LABELS,
  VZAS_TARGETS,
  KPI_GROUP_LABELS,
  byCommitment,
  computeKpis,
  kpiSlider,
  commitmentTotal,
  jarekCalc,
  monthDeviations,
  monthKeyOf,
  pnlCalc,
  salaryCalc,
  tempoDlhu,
  spolocneHalf,
  spolocneTotal,
  sumItems,
  sumSection,
  vSum,
  yearOf,
  type KpiActual,
  type KpiGroup,
  type KpiOverrides,
  type Goal,
  type GoalStav,
  type GoalPriorita,
  type PersonKey,
  type Vals,
} from "../../lib/psb/vzas";
import { Card, Empty, H3, Info, LineChart, Select, StatCard, SubTabs, useScrollEnd, ValueBars } from "./ui";
import { tokyKlientov } from "./Fluktuacia";
import { BankaUlozene } from "./BankaUlozene";
import type { PohybSplits, SplitCiast } from "../../lib/psb/pohybSplit";
import { Nakupy } from "./Nakupy";
import { Report } from "./Report";
import { dnesPraha } from "../../lib/psb/cas";
import * as Sk from "../../lib/psb/sklonovanie";

const MONTHS = VZAS_MONTH_LABELS;
const money = (n: number) => (n === 0 ? "—" : fmtCZK(n).replace(" CZK", ""));
const signColor = (n: number) => (n > 0 ? C.green : n < 0 ? C.red : C.textMuted);
const avg = (a: Vals) => (a.length ? vSum(a) / a.length : 0);
const pct = (cur: number, prev: number) => (prev !== 0 ? ((cur - prev) / Math.abs(prev)) * 100 : null);
const pctStr = (v: number | null) => (v == null ? "—" : `${v > 0 ? "▲" : v < 0 ? "▼" : "►"} ${v.toFixed(1).replace(".", ",")} %`);

// ── period filter shared by the tabs ─────────────────────────────────────────
const ALL_IDX = MONTHS.map((_, i) => i);
// Štandard rodiny P (peniaze, jednotka mesiac) — rovnaké možnosti v celej
// rodine, odsúhlasené Jerrym 2026-08-07.
const RANGES = [
  { value: "all", label: "Celé obdobie" },
  { value: "2025", label: "2025" },
  { value: "2026", label: "2026" },
  { value: "last6", label: "Posledných 6 mes." },
  { value: "last3", label: "Posledné 3 mes." },
  { value: "last1", label: "Posledný mesiac" },
  { value: "custom", label: "Vlastné" },
];

function useRange(initial = "2026") {
  const zdielane = useContext(ObdobieCtx);
  const [localWin, setLocalWin] = useState(initial);
  // Obdobie je spoločné pre celú appku (viď lib/psb/obdobie.ts); hranice pri
  // „Vlastné" zostávajú lokálne — patria ku konkrétnej tabuľke.
  const win = zdielane ? zdielane.obdobie : localWin;
  const setWin = zdielane ? zdielane.setObdobie : setLocalWin;
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(MONTHS.length - 1);
  const idx = useMemo(() => {
    // Mesiace rastú dopredu, aby mali nové dáta kam pristáť — ale prázdny
    // mesiac sa nezobrazuje. Hlavička karty mzdy potom ukazovala „Hodín Aug 26:
    // 0" namiesto júla, ktorý je posledný, o ktorom appka niečo vie.
    const posledny = poslednyMesiacSDatami();
    const orez = (a: number[]) => {
      const bez = a.filter((i) => i <= posledny);
      return bez.length ? bez : a;
    };
    if (YEAR_IDX[win]) return orez(YEAR_IDX[win]);
    if (win === "last6") return orez(ALL_IDX).slice(-6);
    if (win === "last3") return orez(ALL_IDX).slice(-3);
    if (win === "last1") return orez(ALL_IDX).slice(-1);
    if (win === "last12") return orez(ALL_IDX).slice(-12); // legacy uložené hodnoty
    if (win === "custom") {
      const lo = Math.min(from, to);
      const hi = Math.max(from, to);
      return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
    }
    return orez(ALL_IDX);
      // vzasVerzia(): poslednyMesiacSDatami číta model, ktorý plnia importy
    // mimo Reactu — bez verzie sa okno nerozšírilo o nový mesiac do reloadu.
  }, [win, from, to, vzasVerzia()]); // eslint-disable-line react-hooks/exhaustive-deps
  return { win, setWin, from, setFrom, to, setTo, idx };
}
type Range = ReturnType<typeof useRange>;

const pick = (v: Vals, idx: number[]) => idx.map((i) => v[i]);

function RangeBar({ r, extra }: { r: Range; extra?: ReactNode }) {
  const opts = MONTHS.map((m, i) => ({ value: String(i), label: m }));
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <Select value={r.win} onChange={r.setWin} options={RANGES} />
      {r.win === "custom" && (
        <>
          <Select value={String(r.from)} onChange={(v) => r.setFrom(Number(v))} options={opts} />
          <span style={{ color: C.textDim }}>–</span>
          <Select value={String(r.to)} onChange={(v) => r.setTo(Number(v))} options={opts} />
        </>
      )}
      {extra}
    </div>
  );
}

// ── table primitives ─────────────────────────────────────────────────────────
// With 18 columns the label column scrolls out of sight, and a row of numbers
// with no name is useless — so the first column is pinned. mix() is
// transparent-based, so a pinned cell needs an opaque base under the tint.
//
// C.surface, nie C.card (Jerry, 11. 8.): pod sklenenými paletami je karta
// priesvitná a rolujúce čísla podliezali pod názvy položiek — „Prevádzka"
// sedelo cez „56 275" a nedalo sa prečítať ani jedno. Pripnutá bunka je
// plocha, POD ktorou sa nemá čítať; priesvitná byť nesmie.
const sticky = (tint?: string) => ({
  position: "sticky" as const,
  left: 0,
  zIndex: 1,
  backgroundColor: C.surface,
  ...(tint ? { backgroundImage: `linear-gradient(${tint}, ${tint})` } : {}),
});

function MonthHead({ idx, first = "Položka", showAvg = true }: { idx: number[]; first?: string; showAvg?: boolean }) {
  const th = (extra?: object) => ({ textAlign: "right" as const, padding: "8px 10px", fontSize: 11, color: C.textMuted, fontWeight: 600, whiteSpace: "nowrap" as const, ...extra });
  return (
    <tr style={{ borderBottom: `2px solid ${mix(C.accent, 35)}` }}>
      <th style={{ ...th(), textAlign: "left", minWidth: 190, ...sticky(), zIndex: 2 }}>{first}</th>
      {idx.map((i) => <th key={i} style={th()}>{MONTHS[i]}</th>)}
      <th style={th({ borderLeft: `1px solid ${C.border}` })}>Celkom</th>
      {showAvg && <th style={th()}>Ø / mes.</th>}
    </tr>
  );
}

function Row({ label, values, depth = 0, bold = false, color, children, showAvg = true, noteFor, bunka, onZmena, kat, otvor = false, zvyraznit = false }: {
  label: ReactNode; values: Vals; depth?: number; bold?: boolean; color?: string; children?: ReactNode; showAvg?: boolean;
  // Per-cell hover text (what that purchase actually was), by column position.
  noteFor?: (col: number) => string | undefined;
  // Identita bunky: bez nej je číslo len číslo. S ňou sa dá rozkliknúť na
  // pohyby, ktoré ho tvoria, a opraviť ho.
  bunka?: (col: number) => { kat: string; mesiac: string } | undefined;
  onZmena?: () => void;
  /** Kľúč kategórie — kvôli preklikom z registra na konkrétny riadok. */
  kat?: string;
  /** Rozbaľ skupinu (klik z registra mieri na položku vnútri). */
  otvor?: boolean;
  /** Zvýrazni riadok — na chvíľu, aby oko našlo, kam ho klik doviedol. */
  zvyraznit?: boolean;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (otvor) setOpen(true); }, [otvor]);
  /** Ktorý stĺpec má práve rozbalenú poznámku. */
  const [poznamka, setPoznamka] = useState<number | null>(null);
  /** Ktorý stĺpec má rozkliknutý rozpis. */
  const [rozklik, setRozklik] = useState<number | null>(null);
  const hasKids = !!children;
  const fs = depth === 0 ? 13 : 12;
  const cell = { textAlign: "right" as const, padding: "6px 10px", fontSize: fs, fontWeight: bold ? 600 : 400, fontVariantNumeric: "tabular-nums" as const, borderBottom: `1px solid ${mix(C.border, 55)}`, whiteSpace: "nowrap" as const };
  return (
    <>
      <tr id={kat ? `pnl-${kat}` : undefined} onClick={() => hasKids && setOpen(!open)}
        style={{ background: zvyraznit ? mix(C.accent, 26) : depth === 0 ? mix(C.accent, 7) : "transparent", cursor: hasKids ? "pointer" : "default", transition: "background .4s" }}>
        <td style={{ padding: "6px 10px", paddingLeft: depth * 16 + 10, fontSize: fs, fontWeight: bold ? 600 : 400, color: C.text, whiteSpace: "nowrap", borderBottom: `1px solid ${mix(C.border, 55)}`, ...sticky(depth === 0 ? mix(C.accent, 7) : undefined) }}>
          <span style={{ display: "inline-block", width: 15, color: C.textDim, fontSize: 9 }}>{hasKids ? (open ? "▼" : "▶") : ""}</span>
          {label}
        </td>
        {values.map((v, i) => {
          const n = noteFor?.(i);
          const b = bunka?.(i);
          const opravena = !!b && pnlJeOpravena(b.kat, b.mesiac);
          return (
            // Poznámka visela na natívnom `title`. Kurzor sa zmenil na otáznik,
            // ale text sa neukázal — natívny tooltip má oneskorenie a v tabuľke
            // s desiatkami buniek sa naň nedá spoľahnúť. Teraz sa gulička dá
            // kliknúť a poznámka sa rozbalí pod číslom.
            <td key={i} style={{ ...cell, color: color || (v < 0 ? C.red : C.textMuted), position: "relative" }}>
              {b ? (
                <span
                  onClick={(e) => { e.stopPropagation(); setRozklik(rozklik === i ? null : i); }}
                  title="Rozkliknúť — čo je za týmto číslom"
                  style={{
                    cursor: "pointer",
                    borderBottom: `1px dotted ${opravena ? C.orange : mix(C.accent, 55)}`,
                    color: opravena ? C.orange : undefined,
                  }}
                >
                  {money(v)}
                </span>
              ) : money(v)}
              {n && (
                <span
                  onClick={(e) => { e.stopPropagation(); setPoznamka(poznamka === i ? null : i); }}
                  title="Ukázať poznámku"
                  style={{ color: poznamka === i ? C.accentLight : C.accent, fontSize: 10, verticalAlign: "super", marginLeft: 3, cursor: "pointer" }}
                >
                  ●
                </span>
              )}
            </td>
          );
        })}
        <td style={{ ...cell, color: color || (vSum(values) < 0 ? C.red : C.text), borderLeft: `1px solid ${C.border}`, fontWeight: 600 }}>{money(vSum(values))}</td>
        {showAvg && <td style={{ ...cell, color: C.textMuted }}>{money(avg(values))}</td>}
      </tr>
      {poznamka !== null && noteFor?.(poznamka) && (
        <tr>
          <td colSpan={values.length + (showAvg ? 3 : 2)} style={{ padding: "7px 12px 9px", background: mix(C.accent, 6), borderBottom: `1px solid ${mix(C.border, 55)}` }}>
            {/* Bez názvu mesiaca zámerne: `poznamka` je pozícia stĺpca v
                zobrazenom rozsahu, nie index mesiaca — pri zapnutom filtri
                obdobia by tu bol nesprávny mesiac. Ktorý stĺpec to je, je
                vidieť z rozsvietenej guličky. */}
            <span style={{ fontSize: 11.5, color: C.textMuted, lineHeight: 1.5 }}>
              {noteFor(poznamka)}
              <button onClick={() => setPoznamka(null)} style={{ marginLeft: 8, background: "none", border: "none", color: C.textDim, fontSize: 11, cursor: "pointer" }}>zavrieť</button>
            </span>
          </td>
        </tr>
      )}
      {rozklik !== null && bunka?.(rozklik) && (
        <tr>
          <td colSpan={values.length + (showAvg ? 3 : 2)} style={{ padding: 0, background: mix(C.accent, 5), borderBottom: `1px solid ${mix(C.border, 55)}` }}>
            <BunkaDetail
              {...bunka(rozklik)!}
              hodnota={values[rozklik]}
              onZavri={() => setRozklik(null)}
              onZmena={onZmena}
            />
          </td>
        </tr>
      )}
      {open && children}
    </>
  );
}

// Čo je za číslom — a možnosť ho opraviť.
//
// Dve otázky, ktoré tabuľka doteraz nevedela zodpovedať, majú spoločnú
// odpoveď na jednom mieste: „z čoho to je" (pohyby z banky alebo položky
// faktúry) a „a čo keď je to zle" (oprava, ktorá prežije import).
function BunkaDetail({ kat, mesiac, hodnota, onZavri, onZmena }: {
  kat: string; mesiac: string; hodnota: number; onZavri: () => void; onZmena?: () => void;
}) {
  const pohyby = rozpisPre(mesiac, kat);
  const povodna = pnlPovodnaHodnota(kat, mesiac);
  const opravena = pnlJeOpravena(kat, mesiac);
  const [uprava, setUprava] = useState(false);
  const [text, setText] = useState(String(Math.round(hodnota)));
  const [uklada, setUklada] = useState(false);

  const [chyba, setChyba] = useState(false);
  const uloz = async (nova: number | null) => {
    setUklada(true);
    setChyba(false);
    const predtym = pnlJeOpravena(kat, mesiac) ? pnlHodnotaOpravy(kat, mesiac) : null;
    nastavPnlBunku(kat, mesiac, nova);
    const ok = await saveVzasSetting("pnl_overrides", pnlOverridesNaUlozenie());
    setUklada(false);
    if (!ok) {
      // Opravená bunka v P&L je ručne prepísané číslo — keď sa neuloží,
      // obrazovka ho aj tak ukazuje a pri ďalšom otvorení je preč. Model sa
      // vráti do stavu pred klikom a editor zostane otvorený.
      nastavPnlBunku(kat, mesiac, predtym);
      setChyba(true);
      onZmena?.();
      return;
    }
    setUprava(false);
    onZmena?.();
  };

  const sucet = pohyby.reduce((a: number, p: PohybZaBunku) => a + p.suma, 0);
  const zExcelu = mesiac < PRVY_MESIAC_Z_FIO;
  const rozdielSBankou = Math.round(Math.abs(Math.abs(hodnota) - sucet));
  return (
    <div style={{ padding: "10px 14px 12px", fontSize: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
        <span style={{ color: C.textMuted }}>
          <b style={{ color: C.text }}>{monthLabel(mesiac)}</b> · {kat.split(".").pop()} ·{" "}
          <b style={{ color: C.text }}>{fmtCZK(hodnota)}</b>
          {opravena && povodna !== undefined && (
            <span style={{ color: C.orange }}> · ručne opravené (z Excelu {fmtCZK(povodna)})</span>
          )}
        </span>
        <span style={{ display: "flex", gap: 8 }}>
          {!uprava && (
            <button onClick={() => { setText(String(Math.round(hodnota))); setUprava(true); }}
              style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 6, padding: "3px 9px", color: C.accentLight, fontSize: 11.5, cursor: "pointer" }}>
              Opraviť sumu
            </button>
          )}
          {opravena && !uprava && (
            <button onClick={() => void uloz(null)} disabled={uklada}
              style={{ background: "none", border: `1px solid ${mix(C.orange, 45)}`, borderRadius: 6, padding: "3px 9px", color: C.orange, fontSize: 11.5, cursor: "pointer" }}>
              Vrátiť pôvodné
            </button>
          )}
          <button onClick={onZavri} style={{ background: "none", border: "none", color: C.textDim, fontSize: 11.5, cursor: "pointer" }}>zavrieť</button>
        </span>
      </div>

      {uprava && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10, flexWrap: "wrap" }}>
          <input
            value={text}
            onChange={(e) => setText(e.target.value.replace(/[^\d-]/g, ""))}
            onKeyDown={(e) => { if (e.key === "Enter") void uloz(Number(text) || 0); if (e.key === "Escape") setUprava(false); }}
            autoFocus
            style={{ width: 130, padding: "5px 8px", borderRadius: 6, border: `1px solid ${C.accent}`, background: C.bg, color: C.text, fontSize: 12.5, fontVariantNumeric: "tabular-nums" }}
          />
          <span style={{ color: C.textDim, fontSize: 11.5 }}>Kč</span>
          <button onClick={() => void uloz(Number(text) || 0)} disabled={uklada}
            style={{ background: C.accentBg, border: `1px solid ${C.accent}`, borderRadius: 6, padding: "4px 12px", color: C.accentLight, fontSize: 11.5, cursor: "pointer" }}>
            {uklada ? "Ukladám…" : "Uložiť"}
          </button>
          <button onClick={() => setUprava(false)} style={{ background: "none", border: "none", color: C.textDim, fontSize: 11.5, cursor: "pointer" }}>zrušiť</button>
          {chyba && <span style={{ color: C.red, fontSize: 11.5 }}>nezapísalo sa — číslo je späť, skús znova</span>}
        </div>
      )}

      {/* Mesiace do jún 2026 berú číslo z Excelu, hoci pohyby z banky appka
          MÁ — tak sme sa dohodli, aby sa dali oboje porovnať. Zatajiť ich a
          napísať „appka ich nemá" bola lož; ukázať ich vedľa excelového čísla
          je presne tá kontrola, kvôli ktorej sa tie mesiace nahrávali. */}
      {zExcelu && pohyby.length > 0 && (
        <div style={{ background: mix(C.orange, 9), border: `1px solid ${mix(C.orange, 30)}`, borderRadius: 8, padding: "8px 10px", marginBottom: 9, fontSize: 11.5, lineHeight: 1.55 }}>
          <b style={{ color: C.text }}>Toto číslo je z Excelu, nie z banky.</b> Mesiace do jún 2026 sa z importu zámerne
          neprepisujú, aby sa dali porovnať. Dole {pohyby.length === 1 ? "je" : "sú"} {pohyby.length}{" "}
          {pohyby.length === 1 ? "pohyb zaradený" : pohyby.length < 5 ? "pohyby zaradené" : "pohybov zaradených"} z banky
          do tejto kategórie — do čísla nad nimi sa nepočítajú.
          <div style={{ marginTop: 5, color: rozdielSBankou === 0 ? C.green : C.orange }}>
            Excel {fmtCZK(Math.abs(hodnota))} · banka {fmtCZK(sucet)} ·{" "}
            {rozdielSBankou === 0 ? "sedí do koruny" : <b>rozdiel {fmtCZK(rozdielSBankou)}</b>}
          </div>
        </div>
      )}

      {pohyby.length ? (
        <>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <tbody>
              {pohyby.map((pb: PohybZaBunku, k: number) => (
                <tr key={k} style={{ borderTop: `1px solid ${mix(C.border, 45)}` }}>
                  <td style={{ padding: "4px 8px 4px 0", color: C.textDim, fontSize: 11.5, whiteSpace: "nowrap", width: 84 }}>{fmtDMY(pb.datum)}</td>
                  <td style={{ padding: "4px 8px", color: C.text, fontSize: 11.5 }}>
                    {pb.popis}
                    {pb.zdroj === "faktura" && (
                      <span style={{ color: C.accentLight, fontSize: 10.5, marginLeft: 6 }}>faktúra {pb.doklad}</span>
                    )}
                  </td>
                  <td style={{ padding: "4px 0 4px 8px", textAlign: "right", color: C.text, fontSize: 11.5, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{fmtCZK(pb.suma)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {/* Keď sa rozpis nerovná číslu nad ním, je to buď ručná oprava, alebo
              chyba v párovaní faktúr — a jedno aj druhé treba vidieť hneď. */}
          {!zExcelu && Math.abs(sucet - hodnota) > 1 && (
            <div style={{ fontSize: 11.5, color: C.orange, marginTop: 7 }}>
              Rozpis dáva {fmtCZK(sucet)}, v tabuľke je {fmtCZK(hodnota)}
              {opravena ? " — číslo je ručne opravené." : ` — rozdiel ${fmtCZK(Math.abs(sucet - hodnota))} nesedí, pozri Údaje → Zapísané pohyby.`}
            </div>
          )}
        </>
      ) : (
        <div style={{ fontSize: 11.5, color: C.textDim, lineHeight: 1.5 }}>
          {zExcelu
            ? "Číslo je z Excelu. Bankové pohyby za tento mesiac appka má, ale do tejto kategórie z nich nie je zaradený ani jeden — buď sa platilo v hotovosti, alebo pohyb sedí inde. Pozri Údaje → Zapísané pohyby."
            : "Za týmto číslom nie je žiadny zapísaný pohyb z banky."}
        </div>
      )}
    </div>
  );
}

function Divider({ label, span }: { label: string; span: number }) {
  return (
    <tr>
      <td colSpan={span} style={{ padding: "14px 10px 5px", fontSize: 11, fontWeight: 700, color: C.accent, textTransform: "uppercase", letterSpacing: 1, borderBottom: `1px solid ${mix(C.accent, 30)}` }}>
        <span style={{ position: "sticky", left: 10, display: "inline-block" }}>{label}</span>
      </td>
    </tr>
  );
}

function TotalRow({ label, values, color, big = false, showAvg = true, onClick, open, signPerCell = false }: {
  label: string; values: Vals; color: string; big?: boolean; showAvg?: boolean; onClick?: () => void; open?: boolean;
  /** Každá bunka sa farbí podľa VLASTNÉHO znamienka (zelená +, červená −).
   *  Bez toho dostal celý riadok jednu farbu zo súčtu obdobia a záporný mesiac
   *  svietil zeleno pri kladnom súčte (Jerry, 6. 9. 2026 — hrubý zisk). */
  signPerCell?: boolean;
}) {
  const cell = { textAlign: "right" as const, padding: big ? "10px" : "8px 10px", fontWeight: 700, fontSize: big ? 14 : 13, color, fontVariantNumeric: "tabular-nums" as const, whiteSpace: "nowrap" as const };
  const farba = (v: number) => (signPerCell ? signColor(v) : color);
  return (
    <tr onClick={onClick} style={{ background: big ? mix(C.accent, 12) : "transparent", borderTop: `2px solid ${mix(C.accent, 45)}`, cursor: onClick ? "pointer" : "default" }}>
      <td style={{ padding: big ? "10px" : "8px 10px", fontWeight: 700, fontSize: big ? 14 : 13, color: C.text, whiteSpace: "nowrap", ...sticky(big ? mix(C.accent, 12) : undefined) }}>
        {onClick && <span style={{ display: "inline-block", width: 15, color: C.textDim, fontSize: 9 }}>{open ? "▼" : "▶"}</span>}
        {label}
      </td>
      {values.map((v, i) => <td key={i} style={{ ...cell, color: farba(v) }}>{money(v)}</td>)}
      <td style={{ ...cell, color: farba(vSum(values)), borderLeft: `1px solid ${C.border}` }}>{money(vSum(values))}</td>
      {showAvg && <td style={{ ...cell, color: farba(avg(values)) }}>{money(avg(values))}</td>}
    </tr>
  );
}

// 18 columns rarely fit, so a table opens at the newest month on the right and
// scrolls left into the history — the same rule the charts follow.
const ScrollX = ({ children, dep }: { children: ReactNode; dep?: unknown }) => {
  const ref = useScrollEnd<HTMLDivElement>(true, dep);
  return <div ref={ref} style={{ overflowX: "auto" }}>{children}</div>;
};
const tableStyle = { width: "100%", borderCollapse: "collapse" as const, minWidth: 760 };

// Bar chart with a zero baseline — the shared ValueBars clamps negatives to
// zero height, which would hide loss months entirely.
function SignedBars({ data, fmt, height = 190, posColor = C.accent, negColor = C.red }: {
  data: { label: string; value: number }[];
  fmt: (n: number) => string;
  height?: number;
  posColor?: string;
  negColor?: string;
}) {
  const plotH = height - 46;
  const max = Math.max(0, ...data.map((d) => d.value));
  const min = Math.min(0, ...data.map((d) => d.value));
  const range = max - min || 1;
  const posH = (max / range) * plotH;
  const negH = (-min / range) * plotH;
  // Open scrolled to the newest month on the right; scroll left for history.
  const scrollRef = useScrollEnd<HTMLDivElement>(true, data.length);
  return (
    <div ref={scrollRef} style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4 }}>
      {data.map((d, i) => {
        const up = d.value >= 0;
        return (
          <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: "0 0 54px" }}>
            <div style={{ height: posH, display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", width: "100%" }}>
              {up && <div style={{ fontSize: 10.5, color: C.textMuted, marginBottom: 3, whiteSpace: "nowrap" }}>{fmt(d.value)}</div>}
              {up && (
                <div title={`${d.label}: ${fmt(d.value)}`} style={{ width: "78%", maxWidth: 46, height: Math.max(2, (d.value / range) * plotH), background: posColor, borderRadius: "4px 4px 0 0" }} />
              )}
            </div>
            <div style={{ width: "100%", height: 1, background: mix(C.border, 90) }} />
            <div style={{ height: negH, display: "flex", flexDirection: "column", alignItems: "center", width: "100%" }}>
              {!up && (
                <div title={`${d.label}: ${fmt(d.value)}`} style={{ width: "78%", maxWidth: 46, height: Math.max(2, (-d.value / range) * plotH), background: negColor, borderRadius: "0 0 4px 4px" }} />
              )}
              {!up && <div style={{ fontSize: 10.5, color: negColor, marginTop: 3, whiteSpace: "nowrap" }}>{fmt(d.value)}</div>}
            </div>
            <div style={{ fontSize: 10, color: C.textDim, marginTop: 5, whiteSpace: "nowrap" }}>{d.label}</div>
          </div>
        );
      })}
    </div>
  );
}

// ── Break-even & štruktúra nákladov ──────────────────────────────────────────
// Break-even uses NÁROK, not Poslané: what the firm must earn is what the
// founders are owed. Anything drawn above that is a loan, not a cost.
function HealthCard({ idx }: { idx: number[] }) {
  const [open, setOpen] = useState(true);
  const p = pnlCalc();
  const j = salaryCalc("jerry");
  const t = salaryCalc("terezka");
  // Vzorec žije v rezerva.ts — jedna definícia (do 18. 8. štyri kópie).
  const breakEven = breakEvenRad();
  const beSel = pick(breakEven, idx);
  const prijmySel = pick(p.prijmy, idx);
  const beAvg = avg(beSel);
  const prijmyAvg = avg(prijmySel);
  const rezerva = beAvg > 0 ? ((prijmyAvg - beAvg) / beAvg) * 100 : 0;
  const podBE = idx.filter((i) => p.prijmy[i] < breakEven[i]).length;

  const mzdy = vSum(idx.map((i) => j.narok[i] + t.narok[i] + p.matyas[i]));
  const trzby = vSum(prijmySel);
  const mzdyPct = trzby > 0 ? (mzdy / trzby) * 100 : 0;

  // "How much could I stop paying?" beats fix/variable — several "fixed" rows
  // (ads, AI tools) are fully discretionary, and two aren't operating costs.
  const bk = byCommitment();
  const volitelne = vSum(pick(commitmentTotal(bk.volitelne), idx));
  const zavazne = vSum(pick(commitmentTotal(bk.zavazne), idx));
  const skrtPct = zavazne + volitelne > 0 ? (volitelne / (zavazne + volitelne)) * 100 : 0;

  return (
    <Card>
      <H3 onClick={() => setOpen(!open)}>
        <span style={{ display: "inline-block", width: 15, color: C.textDim, fontSize: 9 }}>{open ? "▼" : "▶"}</span>
        <Info text="Tri čísla, ktoré hovoria, ako pevne firma stojí. Break-even ráta s NÁROKOM trénerov (Fix + variabil), nie s tým, čo si reálne vzali — to, čo si niekto vezme navyše, je pôžička, nie náklad." label="Break-even & zdravie firmy" />
      </H3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, margin: "12px 0 4px" }}>
        <StatCard value={fmtCZK(beAvg)} label={<Info text="Koľko musíte mesačne zarobiť, aby ste pokryli prevádzku aj nároky na výplaty. Pod týmto číslom je mesiac stratový." label="Break-even / mesiac" />} color={C.orange} />
        <StatCard value={`${rezerva > 0 ? "+" : ""}${rezerva.toFixed(1).replace(".", ",")} %`} label={<Info text="O koľko % sú priemerné tržby nad break-even. Malá rezerva = jeden slabý mesiac stačí na stratu." label="Rezerva nad break-even" />} color={rezerva >= 20 ? C.green : rezerva >= 0 ? C.orange : C.red} />
        <StatCard value={`${mzdyPct.toFixed(1).replace(".", ",")} %`} label={<Info text="Podiel mzdových nákladov (nárok oboch trénerov + zamestnanci) na tržbách. Pri službách je to hlavná nákladová položka — čím vyššie, tým menej zostáva na maržu." label="Mzdy z tržieb" />} color={mzdyPct <= 50 ? C.green : mzdyPct <= 60 ? C.orange : C.red} />
        <StatCard value={`${fmtCZK(volitelne / idx.length)} · ${skrtPct.toFixed(0)} %`} label={<Info text="Koľko z prevádzkových nákladov (bez výplat) je voliteľných — reklama, kreatívne nástroje, vybavenie, pohostenie. To sú peniaze, ktoré vieš v zlom mesiaci prestať míňať bez zastavenia štúdia. Zvyšok sú záväzné: nájom, štát, poistenie a systémy, na ktorých prevádzka stojí." label="Viem škrtnúť / mes." />} color={skrtPct >= 30 ? C.green : skrtPct >= 15 ? C.orange : C.red} />
      </div>
      {open && (<>
      <div style={{ fontSize: 11.5, color: C.textMuted, margin: "8px 0 14px", lineHeight: 1.5 }}>
        Prevádzka bez výplat {fmtCZK(avg(pick(p.bezVyplat, idx)))} + nároky na výplaty {fmtCZK(avg(idx.map((i) => j.narok[i] + t.narok[i] + p.matyas[i])))} = <b>{fmtCZK(beAvg)}</b> mesačne.
        {podBE > 0 && <> Za zvolené obdobie bolo <b style={{ color: C.red }}>{podBE} z {idx.length}</b> mesiacov pod break-even.</>}
      </div>
      <LineChart
        data={idx.map((i) => ({ label: MONTHS[i], values: [p.prijmy[i], breakEven[i]] }))}
        series={[{ name: "Tržby", color: C.green }, { name: "Break-even", color: C.orange }]}
        height={200}
        fmt={(n) => `${Math.round(n / 1000)}k`}
        autoY
        alignEnd
      />
      <div style={{ fontSize: 11, color: C.textDim, marginTop: 6 }}>Kde je zelená pod oranžovou, mesiac nezarobil ani na vlastnú prevádzku a výplaty.</div>
      </>)}
    </Card>
  );
}

// P&L regrouped by commitment. Same rows, same totals — different question:
// not "is it fixed?" but "in a bad month, can I stop paying it?".
function CommitmentTable({ idx }: { idx: number[] }) {
  const p = pnlCalc();
  const b = byCommitment();
  const zav = commitmentTotal(b.zavazne);
  const vol = commitmentTotal(b.volitelne);
  const nep = commitmentTotal(b.neprevadzkove);
  const prevadzkoveNaklady = MONTHS.map((_, i) => zav[i] + vol[i] + p.vyplatySpolu[i]);
  const prevadzkovyZisk = MONTHS.map((_, i) => p.prijmy[i] - prevadzkoveNaklady[i]);
  const span = idx.length + 3;
  // Zero rows only add noise in this view.
  const rows = (key: "zavazne" | "volitelne" | "neprevadzkove") =>
    b[key].items.filter((it) => vSum(it.values) !== 0).map((it) => (
      <Row key={it.path} depth={1} values={pick(it.values, idx)}
        noteFor={(col) => itemNote(it.path, idx[col])}
        label={<>{it.label} <span style={{ color: C.textDim, fontSize: 11 }}>· {it.group}</span></>} />
    ));

  return (
    <>
      <ScrollX dep={idx.length}>
        <table style={tableStyle}>
          <thead><MonthHead idx={idx} /></thead>
          <tbody>
            <Divider label="Náklady — podľa toho, či sa dajú zastaviť" span={span} />
            <Row label="Záväzné — musíš platiť" values={pick(zav, idx)} bold color={C.red}>
              {rows("zavazne")}
            </Row>
            <Row label="Voliteľné — vieš zastaviť" values={pick(vol, idx)} bold color={C.orange}>
              {rows("volitelne")}
            </Row>
            <Row label="Výplaty" values={pick(p.vyplatySpolu, idx)} bold color={C.red}>
              <Row label="Jerry (Poslané)" values={pick(p.poslaneJerry, idx)} depth={1} />
              <Row label="Terezka (Poslané)" values={pick(p.poslaneTerezka, idx)} depth={1} />
              <Row label="Matyáš" values={pick(p.matyas, idx)} depth={1} />
            </Row>

            <TotalRow label="Prevádzkové náklady" values={pick(prevadzkoveNaklady, idx)} color={C.red} />

            <Divider label="Tržby" span={span} />
            <Row label="Celkové príjmy" values={pick(p.prijmy, idx)} bold color={C.green} />

            <TotalRow label="Prevádzkový zisk" values={pick(prevadzkovyZisk, idx)} color={signColor(vSum(pick(prevadzkovyZisk, idx)))} big />

            <Divider label="Neprevádzkové — nie je to náklad prevádzky" span={span} />
            <Row label="Neprevádzkové spolu" values={pick(nep, idx)} bold color={C.blue}>
              {rows("neprevadzkove")}
            </Row>

            <TotalRow label="Výsledok po neprevádzkových" values={pick(p.hrubyZisk, idx)} color={signColor(vSum(pick(p.hrubyZisk, idx)))} big signPerCell />
          </tbody>
        </table>
      </ScrollX>
      <div style={{ marginTop: 12, padding: "10px 14px", borderRadius: 10, background: mix(C.blue, 10), border: `1px solid ${mix(C.blue, 30)}`, fontSize: 12.5, color: C.text, lineHeight: 1.55 }}>
        <b>Rozdiel oproti pôvodnému pohľadu:</b> „Splátka Jarek“ a „Fond na náradie“ sú vyňaté z prevádzky —
        splátka je umorovanie istiny (financovanie) a fond je presun do/z rezervy, nie výdavok. Preto vidíš dva
        výsledky: <b>prevádzkový zisk</b> (ako si na tom samotné štúdio) a <b>výsledok po neprevádzkových</b>,
        ktorý sedí na hrubý zisk v pôvodnom pohľade.
      </div>
    </>
  );
}

// Správa kategórií P&L.
//
// Štruktúra pochádza z Excelu a osemnásť mesiacov histórie na nej stojí, takže
// nová služba alebo preklep v názve doteraz znamenali zmenu zdrojáku. Zmeny sa
// ukladajú ako vrstva nad kódom: kľúč položky sa nemení, takže historické
// čísla ostávajú aj po premenovaní či presune.
function SpravaKategorii({ onZmena }: { onZmena: () => void }) {
  const [otvorene, setOtvorene] = useState(false);
  const [novy, setNovy] = useState({ skupina: "", label: "" });
  // vzasVerzia(): štruktúru P&L menia pridané/presunuté kategórie za behu.
  const skupiny = useMemo(() => skupinyPnl(), [vzasVerzia()]); // eslint-disable-line react-hooks/exhaustive-deps

  const [chybaKat, setChybaKat] = useState(false);
  const uloz = async () => {
    const ok = await saveVzasSetting("pnl_kategorie", zmenyKategoriiNaUlozenie());
    setChybaKat(!ok);
    onZmena();
  };

  const polozky = useMemo(() => {
    const out: { kat: string; label: string; skupina: string }[] = [];
    for (const [sekK, sek] of Object.entries(PNL)) {
      for (const [subK, sub] of Object.entries(sek.subcategories)) {
        for (const [itemK, it] of Object.entries(sub.items)) {
          out.push({ kat: `${sekK}.${subK}.${itemK}`, label: it.label, skupina: `${sekK}.${subK}` });
        }
      }
    }
    return out;
  }, [vzasVerzia()]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card>
      <H3 onClick={() => setOtvorene(!otvorene)}>
        <span style={{ display: "inline-block", width: 15, color: C.textDim, fontSize: 9 }}>{otvorene ? "\u25bc" : "\u25b6"}</span>
        <Info
          label="Správa kategórií"
          text="Premenovanie, presun medzi skupinami a pridanie novej položky. Kľúč položky sa nemení, takže historické čísla ostávajú — premenovaná položka si nesie svojich osemnásť mesiacov so sebou. Zmeny sú vrstva nad pôvodnou štruktúrou; premenovanie sa vráti prepísaním názvu naspäť."
        />
      </H3>

      {otvorene && (
        <>
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap", padding: "10px 0 14px", borderBottom: `1px solid ${mix(C.border, 60)}`, marginBottom: 10 }}>
            <label style={{ fontSize: 11.5, color: C.textDim, display: "flex", flexDirection: "column", gap: 3 }}>
              Nová položka — kam
              <Select value={novy.skupina || skupiny[0]?.hodnota || ""} onChange={(v) => setNovy((n) => ({ ...n, skupina: v }))}
                options={skupiny.map((x) => ({ value: x.hodnota, label: x.label }))} />
            </label>
            <label style={{ fontSize: 11.5, color: C.textDim, display: "flex", flexDirection: "column", gap: 3 }}>
              Názov
              <input value={novy.label} onChange={(e) => setNovy((n) => ({ ...n, label: e.target.value }))}
                placeholder="napr. Účtovníčka"
                style={{ width: 190, padding: "5px 8px", borderRadius: 6, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12.5 }} />
            </label>
            <button
              onClick={() => {
                const [sek, sub] = (novy.skupina || skupiny[0]?.hodnota || "").split(".");
                if (pridajKategoriu(sek, sub, novy.label)) { setNovy({ skupina: novy.skupina, label: "" }); void uloz(); }
              }}
              disabled={!novy.label.trim()}
              style={{ background: novy.label.trim() ? C.accentBg : "transparent", border: `1px solid ${novy.label.trim() ? C.accent : C.border}`, borderRadius: 7, padding: "6px 14px", color: novy.label.trim() ? C.accentLight : C.textDim, fontSize: 12.5, cursor: novy.label.trim() ? "pointer" : "default" }}
            >
              Pridať
            </button>
            <span style={{ fontSize: 11, color: chybaKat ? C.red : C.textDim, flex: 1, minWidth: 210, lineHeight: 1.5 }}>
              {chybaKat
                ? "Zmena kategórií sa NEZAPÍSALA — po načítaní stránky bude preč. Skús znova."
                : "Nová položka začína na nule vo všetkých mesiacoch. Naplní sa importom z banky (keď jej priradíš pohyby) alebo klikom na číslo v tabuľke."}
            </span>
          </div>

          <ScrollX>
            <table style={{ ...tableStyle, minWidth: 560 }}>
              <thead>
                <tr style={{ borderBottom: `2px solid ${mix(C.accent, 35)}` }}>
                  {["Názov", "Skupina"].map((h) => (
                    <th key={h} style={{ textAlign: "left", padding: "7px 9px", fontSize: 11, color: C.textMuted, fontWeight: 600 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {polozky.map((x) => (
                  <tr key={x.kat} style={{ borderBottom: `1px solid ${mix(C.border, 50)}` }}>
                    <td style={{ padding: "4px 9px" }}>
                      <input
                        defaultValue={x.label}
                        onBlur={(e) => { if (e.target.value.trim() !== x.label) { premenujKategoriu(x.kat, e.target.value); void uloz(); } }}
                        style={{ width: 200, padding: "4px 7px", borderRadius: 5, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12.5 }}
                      />
                    </td>
                    <td style={{ padding: "4px 9px" }}>
                      <Select value={x.skupina} onChange={(v) => { if (v !== x.skupina) { presunKategoriu(x.kat, v); void uloz(); } }}
                        options={skupiny.map((g) => ({ value: g.hodnota, label: g.label }))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollX>
          <div style={{ fontSize: 11, color: C.textDim, marginTop: 9, lineHeight: 1.5 }}>
            Kľúč vpravo sa nemení nikdy — podľa neho sa priraďujú pohyby z banky a podľa neho sedia historické čísla.
            Mazanie tu zámerne nie je: položka s osemnástimi mesiacmi histórie by ním prišla o čísla, ktoré sedia na Excel.
            Nepoužívanú nechaj na nule, v tabuľke sa ukáže ako pomlčka.
          </div>
        </>
      )}
    </Card>
  );
}

// ── VZAS 2026 (P&L) ──────────────────────────────────────────────────────────
function PnlTab({ focus }: { focus?: { month?: string; kategoria?: string; nonce?: number } | null }) {
  // Opravy jednotlivých buniek žijú v databáze a zapisujú sa priamo do modelu.
  // `tik` je len na prekreslenie — čísla sedia v module, ktorý číta desať miest.
  const [, tik] = useState(0);
  useEffect(() => {
    void fetchVzasSettings().then((n) => {
      const ulozene = n["pnl_overrides"];
      if (ulozene && typeof ulozene === "object") {
        if (nastavPnlOverrides(ulozene as never)) tik((x) => x + 1);
      }
      const kat = n["pnl_kategorie"];
      if (kat && typeof kat === "object") {
        if (nastavZmenyKategorii(kat as never)) tik((x) => x + 1);
      }
    }).catch(() => {});
  }, []);
  const p = pnlCalc();
  const r = useRange();
  /**
   * Preklik z notifikácie na KONKRÉTNY riadok.
   *
   * „Za júl nedorazil nájom" doviedol na P&L so štyridsiatimi riadkami a
   * štrnástimi stĺpcami — správna obrazovka, ale hľadanie od začiatku.
   * Kategória sa teraz rozbalí, zvýrazní a odroluje k nej (revízia 18. 8.).
   */
  const [zvyraznene, setZvyraznene] = useState<string | null>(null);
  useEffect(() => {
    if (!focus?.kategoria) return;
    setZvyraznene(focus.kategoria);
    // Mesiac musí byť vo zvolenom okne, inak je riadok síce nájdený, ale
    // stĺpec s číslom nie je vidieť.
    if (focus.month) {
      const rok = focus.month.slice(0, 4);
      if (r.win !== rok && YEAR_IDX[rok]) r.setWin(rok);
    }
    const t = setTimeout(() => {
      document.getElementById(`pnl-${focus.kategoria}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 120);
    const z = setTimeout(() => setZvyraznene(null), 4000);
    return () => { clearTimeout(t); clearTimeout(z); };
  }, [focus?.kategoria, focus?.month, focus?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState<"avg" | "sum">("avg"); // default: priemer
  const [lens, setLens] = useState<"fixvar" | "zavaznost">("fixvar");
  const i = r.idx;
  const sel = {
    prijmy: pick(p.prijmy, i),
    naklady: pick(p.celkoveNaklady, i),
    zisk: pick(p.hrubyZisk, i),
  };
  const agg = (v: Vals) => (mode === "avg" ? avg(v) : vSum(v));
  const marza = vSum(sel.prijmy) > 0 ? (vSum(sel.zisk) / vSum(sel.prijmy)) * 100 : 0;
  const suffix = mode === "avg" ? "Ø / mesiac" : `spolu · ${i.length} mes.`;

  return (
    <>
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <RangeBar r={r} />
          <div style={{ display: "flex", gap: 4 }}>
            {(["avg", "sum"] as const).map((m) => (
              <button key={m} onClick={() => setMode(m)}
                style={{ padding: "5px 12px", borderRadius: 7, border: `1px solid ${mode === m ? C.accent : C.border}`, background: mode === m ? C.accentBg : "transparent", color: mode === m ? C.accentLight : C.textMuted, fontSize: 12, cursor: "pointer" }}>
                {m === "avg" ? "Priemer" : "Súčet"}
              </button>
            ))}
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
          <StatCard value={fmtCZK(agg(sel.prijmy))} label={`Príjmy · ${suffix}`} color={C.green} />
          <StatCard value={fmtCZK(agg(sel.naklady))} label={`Náklady · ${suffix}`} color={C.red} />
          <StatCard value={fmtCZK(agg(sel.zisk))} label={`Hrubý zisk · ${suffix}`} color={signColor(agg(sel.zisk))} />
          <StatCard value={`${marza.toFixed(1).replace(".", ",")} %`} label={<Info text={`Marža za zvolené obdobie. Cieľ 12–15 % (medzikrok), dlhodobo 20 %.`} label="Marža" />} color={marza >= VZAS_TARGETS.marzaPct ? C.green : marza >= 0 ? C.orange : C.red} />
        </div>
      </Card>

      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
          <H3><Info text="P&L je skratka z anglického Profit and Loss — po našom výkaz ziskov a strát, alebo jednoducho: čo prišlo, čo odišlo a čo z toho zostalo. Jeden stĺpec = jeden mesiac. Klikni na kategóriu pre rozklad na položky, na samotné číslo pre pohyby, z ktorých vzniklo. Hrubý zisk = Celkové príjmy − Celkové náklady (vrátane výplat). Riadky, ktoré existovali len v jednom roku (MultiBox, Freelo, Bonus na Finančák… v 2025; Štát, Telefón… v 2026), sú samostatné — zlúčením by sa stratilo, že sa zmenila samotná nákladová základňa." label="Zisky a straty po mesiacoch (P&L)" /></H3>
          <div style={{ display: "flex", gap: 4 }}>
            {([["fixvar", "Fix / Variabilné"], ["zavaznost", "Záväzné / Voliteľné"]] as const).map(([id, lbl]) => (
              <button key={id} onClick={() => setLens(id)}
                style={{ padding: "5px 12px", borderRadius: 7, border: `1px solid ${lens === id ? C.accent : C.border}`, background: lens === id ? C.accentBg : "transparent", color: lens === id ? C.accentLight : C.textMuted, fontSize: 12, cursor: "pointer" }}>
                {lbl}
              </button>
            ))}
          </div>
        </div>
        {lens === "zavaznost" ? <CommitmentTable idx={i} /> : (
        <ScrollX dep={i.length}>
          <table style={tableStyle}>
            <thead><MonthHead idx={i} /></thead>
            <tbody>
              <Divider label="Fixné náklady" span={i.length + 3} />
              {Object.entries(PNL.fixne.subcategories).map(([k, g]) => (
                <Row key={k} label={g.label} values={pick(sumItems(g.items), i)}
                  otvor={!!zvyraznene && zvyraznene.startsWith(`fixne.${k}.`)}>
                  {Object.entries(g.items).map(([ik, it]) => (
                    <Row key={ik} label={it.label} values={pick(it.values, i)} depth={1}
                      kat={`fixne.${k}.${ik}`}
                      zvyraznit={zvyraznene === `fixne.${k}.${ik}`}
                      noteFor={(col) => itemNote(`fixne.${k}.${ik}`, i[col])}
                      bunka={(col) => ({ kat: `fixne.${k}.${ik}`, mesiac: VZAS_MONTHS[i[col]] })}
                      onZmena={() => tik((x) => x + 1)} />
                  ))}
                </Row>
              ))}
              <Row label="Fixné náklady spolu" values={pick(sumSection(PNL.fixne), i)} bold color={C.red} />

              <Divider label="Variabilné náklady" span={i.length + 3} />
              {Object.entries(PNL.variabilne.subcategories).map(([k, g]) => (
                <Row key={k} label={g.label} values={pick(sumItems(g.items), i)}
                  otvor={!!zvyraznene && zvyraznene.startsWith(`variabilne.${k}.`)}>
                  {Object.entries(g.items).map(([ik, it]) => (
                    <Row key={ik} label={it.label} values={pick(it.values, i)} depth={1}
                      kat={`variabilne.${k}.${ik}`}
                      zvyraznit={zvyraznene === `variabilne.${k}.${ik}`}
                      noteFor={(col) => itemNote(`variabilne.${k}.${ik}`, i[col])}
                      bunka={(col) => ({ kat: `variabilne.${k}.${ik}`, mesiac: VZAS_MONTHS[i[col]] })}
                      onZmena={() => tik((x) => x + 1)} />
                  ))}
                </Row>
              ))}
              <Row label="Variabilné náklady spolu" values={pick(sumSection(PNL.variabilne), i)} bold color={C.red} />

              <Divider label="Bez výplat" span={i.length + 3} />
              <Row label="Fix + Var bez výplat" values={pick(p.bezVyplat, i)} bold />

              <Divider label="Výplaty" span={i.length + 3} />
              <Row label="Jerry (Poslané)" values={pick(p.poslaneJerry, i)} />
              <Row label="Terezka (Poslané)" values={pick(p.poslaneTerezka, i)} />
              <Row label={<Info text="Matyáš je zamestnanec (DPP) — nemá nárokovo-dlhovú logiku zakladateľov, len mzdový náklad. 2025 až jún 2026 z Excelu; od júla 2026 sa počíta sám: jeho odtrénované hodiny × 370 Kč (záskok za Jerryho a Terezku, úvodný ako hodina)." label="Matyáš" />} values={pick(p.matyas, i)} />
              <Row label="Výplaty spolu" values={pick(p.vyplatySpolu, i)} bold color={C.red} />

              <TotalRow label="Celkové náklady" values={pick(p.celkoveNaklady, i)} color={C.red} />

              <Divider label="Tržby & Príjmy" span={i.length + 3} />
              <Row label="Celkové príjmy" values={pick(p.prijmy, i)} bold color={C.green}>
                <Row label="Tržby" values={pick(PRIJMY_PTMINDER, i)} depth={1} />
                <Row label={<Info text="Príjmy mimo tréningov — v jan/feb 2025 Jarkov preplatok za kurz a bitcoin. Excel ich v hárku „Mesačné výsledky“ nezobrazoval pri tržbách, ale zisk z nich počítal — preto tam tie dva mesiace nesedeli." label="Iné príjmy" />} values={pick(PRIJMY_INE, i)} depth={1} />
              </Row>

              <TotalRow label="Hrubý zisk" values={pick(p.hrubyZisk, i)} color={signColor(vSum(sel.zisk))} big signPerCell />
              <tr>
                <td style={{ padding: "5px 10px", fontSize: 11, color: C.textMuted }}>Marža %</td>
                {i.map((mi) => (
                  <td key={mi} style={{ textAlign: "right", padding: "5px 10px", fontSize: 11, fontVariantNumeric: "tabular-nums", color: p.marza[mi] >= VZAS_TARGETS.marzaPct ? C.green : p.marza[mi] >= 0 ? C.orange : C.red }}>{p.marza[mi].toFixed(1).replace(".", ",")}%</td>
                ))}
                <td style={{ textAlign: "right", padding: "5px 10px", fontSize: 11, color: C.textMuted, borderLeft: `1px solid ${C.border}`, fontVariantNumeric: "tabular-nums" }}>{marza.toFixed(1).replace(".", ",")}%</td>
                <td style={{ textAlign: "right", padding: "5px 10px", fontSize: 11, color: C.textMuted, fontVariantNumeric: "tabular-nums" }}>{(avg(i.map((mi) => p.marza[mi]))).toFixed(1).replace(".", ",")}%</td>
              </tr>
            </tbody>
          </table>
        </ScrollX>
        )}
        <div style={{ fontSize: 11, color: C.textDim, marginTop: 10 }}>
          Klikni na podčiarknuté číslo — ukáže pohyby, z ktorých vzniklo, a dá sa opraviť. Oprava prežije import z banky
          a dá sa kedykoľvek vrátiť na pôvodné.{" "}
          Náklady do jún 2026 sú z Excelu; od júla 2026 z importu Fio. Pohyby z banky za jan–jún appka má tiež, ale do
          čísel ich zámerne nezapočítava — po rozkliknutí sú vidieť vedľa excelového čísla, aby sa dali porovnať.
        </div>
      </Card>

      <SpravaKategorii onZmena={() => tik((x) => x + 1)} />
    </>
  );
}

// ── J&T Výplaty ──────────────────────────────────────────────────────────────
function PersonCard({ pk, idx, onZmena }: { pk: PersonKey; idx: number[]; onZmena?: () => void }) {
  const [open, setOpen] = useState(false);
  const [narokOpen, setNarokOpen] = useState(false);
  const [poslaneOpen, setPoslaneOpen] = useState(false);
  // Úprava výplatných kategórií. Mení sa priamo v modeli (SALARY[pk].personal),
  // takže nárok, rozdiel aj dlh sa prepočítajú okamžite — až potom sa ukladá.
  const [uprava, setUprava] = useState(false);
  const [ukladam, setUkladam] = useState(false);
  const s = SALARY[pk];
  const c = salaryCalc(pk);

  const premenuj = (stary: string, novy: string) => {
    const meno = novy.trim().slice(0, 40);
    if (!meno || meno === stary || s.personal[meno]) return;
    // Poradie riadkov sa zachová — prepísanie kľúča v objekte by ho hodilo na koniec.
    const dvojice = Object.entries(s.personal).map(([k, v]) => [k === stary ? meno : k, v] as const);
    for (const k of Object.keys(s.personal)) delete s.personal[k];
    for (const [k, v] of dvojice) s.personal[k] = v;
    onZmena?.();
  };
  const nastavHodnotu = (kat: string, i: number, v: number) => {
    if (!s.personal[kat]) return;
    s.personal[kat][i] = Number.isFinite(v) ? v : 0;
    onZmena?.();
  };
  const pridaj = () => {
    let meno = "Nová položka";
    let n = 2;
    while (s.personal[meno]) meno = `Nová položka ${n++}`;
    s.personal[meno] = Array.from({ length: MONTHS.length }, () => 0);
    setUprava(true);
    onZmena?.();
  };
  const zmaz = (kat: string) => {
    delete s.personal[kat];
    onZmena?.();
  };
  const [chybaVyplat, setChybaVyplat] = useState(false);
  const uloz = async () => {
    setUkladam(true);
    const ok = await saveVzasSetting("salary_personal", vyplatyNaUlozenie());
    setUkladam(false);
    setChybaVyplat(!ok);
    // Editor zostáva otvorený, kým zápis neprejde — výplaty určujú nárok
    // aj dlh, takže „uložené" na neuloženom čísle je drahá lož.
    if (ok) setUprava(false);
  };
  const vratPovodne = async () => {
    setUkladam(true);
    nastavVyplaty(undefined);
    const ok = await saveVzasSetting("salary_personal", null);
    setUkladam(false);
    setChybaVyplat(!ok);
    if (ok) setUprava(false);
    onZmena?.();
  };
  const konecny = c.cumDebt[c.cumDebt.length - 1];
  /** Posledný ZOBRAZENÝ mesiac s reálnou výplatou — hlavička hovorí o ňom.
      Bežiaci mesiac má odrobené hodiny (trénuje sa), ale mzda zaň sa vypláca
      a importuje až neskôr, takže `idx[posledný]` ukázal „Výplata sep: 0".
      Jerry, 7. 9. 2026: chce v hlavičke poslednú UZAVRETÚ výplatu aj s jej
      mesiacom (aug), nie prázdny bežiaci september. Kráčaj od konca po prvý
      mesiac, kde je Poslané > 0. */
  const posledny = (() => {
    for (let k = idx.length - 1; k >= 0; k--) if (c.poslane[idx[k]] > 0) return idx[k];
    return idx.length ? idx[idx.length - 1] : MONTHS.length - 1;
  })();
  const cell = { textAlign: "right" as const, padding: "5px 8px", fontSize: 12, fontVariantNumeric: "tabular-nums" as const, whiteSpace: "nowrap" as const };
  const lbl = { ...S.td, fontSize: 12, color: C.textMuted, ...sticky() } as const;
  const detailBtn = (on: boolean, fn: () => void) => (
    <button onClick={(e) => { e.stopPropagation(); fn(); }}
      style={{ marginLeft: 8, padding: "1px 8px", borderRadius: 6, border: `1px solid ${on ? C.accent : C.border}`, background: on ? C.accentBg : "transparent", color: on ? C.accentLight : C.textDim, fontSize: 10, cursor: "pointer", whiteSpace: "nowrap" }}>
      {on ? "▼ detail" : "▶ detail"}
    </button>
  );
  const money2 = (v: Vals) => idx.map((i) => v[i]);

  return (
    <Card>
      <div onClick={() => setOpen(!open)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, cursor: "pointer", flexWrap: "wrap" }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>
          <span style={{ display: "inline-block", width: 15, color: C.textDim, fontSize: 9 }}>{open ? "▼" : "▶"}</span>
          {s.label}
        </div>
        {/* V hlavičke stál priemer hodín za osemnásť mesiacov a kumulovaný dlh.
            Priemer nehovorí o tom, ako sa robí teraz, a dlh sa mesiac po
            mesiaci takmer nehýbe — obe patria do tabuľky nižšie, nie na prvý
            pohľad. Posledný uzavretý mesiac je to, čo človek hľadá: koľko
            odrobil a koľko si vzal. */}
        <div style={{ display: "flex", gap: 20, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 11, color: C.textMuted }}>Hodín {MONTHS[posledny]}</div>
            <div style={{ fontSize: 15, fontWeight: 600, color: C.text, fontVariantNumeric: "tabular-nums" }}>{s.hours[posledny].toFixed(1).replace(".", ",")} h</div>
          </div>
          {/* NÁROK VEDĽA VÝPLATY (Jerry, 30. 11. 2026: „k týmto číslam ešte nárok,
              koľko vychádza vrátane hodín navyše"). To isté číslo ako riadok
              Nárok v tabuľke — fix + (h − prah) × sadzba + hodiny navyše. Pred
              modelom nárok neexistoval (rovnal sa výplate), vtedy sa nekreslí. */}
          {c.hasModel[posledny] && (
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 11, color: C.textMuted }}>Nárok {MONTHS[posledny]}</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: C.green, fontVariantNumeric: "tabular-nums" }}>{fmtCZK(c.narok[posledny])}</div>
              {c.navyse[posledny] > 0 && (
                <div style={{ fontSize: 10.5, color: C.textDim }}>z toho hodiny navyše {fmtCZK(c.navyse[posledny])}</div>
              )}
            </div>
          )}
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 11, color: C.textMuted }}>Výplata {MONTHS[posledny]}</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: C.text, fontVariantNumeric: "tabular-nums" }}>{fmtCZK(c.poslane[posledny])}</div>
          </div>
        </div>
      </div>

      {open && (
        <ScrollX dep={idx.length}>
          <table style={{ ...tableStyle, marginTop: 12, minWidth: 700 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                <th style={{ textAlign: "left", padding: "6px 8px", fontSize: 11, color: C.textMuted, minWidth: 170, ...sticky(), zIndex: 2 }} />
                {idx.map((i) => <th key={i} style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600 }}>{MONTHS[i]}</th>)}
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderLeft: `1px solid ${C.border}` }}>Ø</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ ...lbl, fontSize: 11 }}>
                  <Info text="Mzdový model sa v 2025 dvakrát menil. Do júla platilo 70/30 (70 % z klientovej platby trénerovi), august bol prechodný mesiac konsolidácie a od septembra 2025 platí Fix + variabil." label="Model" />
                </td>
                {idx.map((i) => {
                  const e = eraAt(i);
                  return <td key={i} style={{ ...cell, fontSize: 10, color: e.kind === "fixvar" ? C.accentLight : C.orange }}>{e.kind === "fixvar" ? "fix+var" : e.kind === "prechod" ? "prechod" : "70/30"}</td>;
                })}
                <td style={{ ...cell, borderLeft: `1px solid ${C.border}` }} />
              </tr>
              <tr>
                <td style={lbl}>Hodiny{detailBtn(narokOpen, () => setNarokOpen(!narokOpen))}</td>
                {idx.map((i) => <td key={i} style={{ ...cell, color: C.text }}>{s.hours[i]}</td>)}
                <td style={{ ...cell, color: C.textMuted, borderLeft: `1px solid ${C.border}` }}>{avg(money2(s.hours)).toFixed(0)}</td>
              </tr>
              {narokOpen && (
                <>
                  <tr>
                    <td style={{ ...lbl, paddingLeft: 24, fontSize: 11 }}>Fix</td>
                    {idx.map((i) => <td key={i} style={{ ...cell, fontSize: 11, color: C.textDim }}>{c.hasModel[i] ? money(eraAt(i).fix) : "—"}</td>)}
                    <td style={{ ...cell, fontSize: 11, color: C.textDim, borderLeft: `1px solid ${C.border}` }}>{money(s.fix)}</td>
                  </tr>
                  <tr>
                    <td style={{ ...lbl, paddingLeft: 24, fontSize: 11 }}>Variabil (nad {s.hoursThreshold}h)</td>
                    {idx.map((i) => <td key={i} style={{ ...cell, fontSize: 11, color: C.textDim }}>{c.hasModel[i] ? money(c.variabil[i]) : "—"}</td>)}
                    <td style={{ ...cell, fontSize: 11, color: C.textDim, borderLeft: `1px solid ${C.border}` }}>{money(avg(idx.filter((i) => c.hasModel[i]).map((i) => c.variabil[i])))}</td>
                  </tr>
                  {/* Model A od 10/2026: hodiny navyše zo zápisov týždennej únavy, 450 Kč, max 40 h. */}
                  {idx.some((i) => c.navyse[i]) && (
                    <tr>
                      <td style={{ ...lbl, paddingLeft: 24, fontSize: 11 }}>Hodiny navyše (× {NAVYSE.sadzba})</td>
                      {idx.map((i) => <td key={i} style={{ ...cell, fontSize: 11, color: C.textDim }}>{c.navyse[i] ? money(c.navyse[i]) : "—"}</td>)}
                      <td style={{ ...cell, fontSize: 11, color: C.textDim, borderLeft: `1px solid ${C.border}` }}>{money(avg(idx.filter((i) => c.navyse[i]).map((i) => c.navyse[i])))}</td>
                    </tr>
                  )}
                </>
              )}
              <tr style={{ borderTop: `1px solid ${C.border}` }}>
                <td style={{ ...lbl, fontWeight: 600, color: C.text }}>
                  <Info text="Od sep 2025: Fix + (hodiny − 60) × 850; od okt 2026 aj hodiny navyše × 450 (max 40 h, spolu s druhým trénerom najviac 25 000 Kč). Pred tým nárok neexistoval — pri modeli 70/30 bolo nárokom presne to, čo klient zaplatil, preto sú tie mesiace zobrazené šedo a rovnajú sa Poslanému." label="Nárok" />
                </td>
                {idx.map((i) => <td key={i} style={{ ...cell, color: c.hasModel[i] ? C.green : C.textDim, fontWeight: c.hasModel[i] ? 600 : 400, fontStyle: c.hasModel[i] ? "normal" : "italic" }}>{money(c.narok[i])}</td>)}
                <td style={{ ...cell, color: C.green, fontWeight: 600, borderLeft: `1px solid ${C.border}` }}>{money(avg(money2(c.narok)))}</td>
              </tr>

              <tr>
                <td style={{ ...lbl, fontWeight: 600, color: C.text }}>
                  Poslané spolu{detailBtn(poslaneOpen, () => setPoslaneOpen(!poslaneOpen))}
                  {poslaneOpen && (
                    <button
                      onClick={() => setUprava((v) => !v)}
                      title="Pridať, premenovať alebo prepísať výplatné kategórie"
                      style={{ marginLeft: 8, background: "none", border: `1px solid ${uprava ? C.accent : C.border}`, borderRadius: 6, color: uprava ? C.accentLight : C.textDim, fontSize: 10.5, padding: "2px 7px", cursor: "pointer" }}
                    >
                      {uprava ? "hotovo" : "upraviť"}
                    </button>
                  )}
                </td>
                {idx.map((i) => <td key={i} style={{ ...cell, color: C.red, fontWeight: 600 }}>{money(c.poslane[i])}</td>)}
                <td style={{ ...cell, color: C.red, fontWeight: 600, borderLeft: `1px solid ${C.border}` }}>{money(avg(money2(c.poslane)))}</td>
              </tr>
              {poslaneOpen && (
                <>
                  {Object.entries(s.personal)
                    // Riadok bez pohybu v zobrazenom období sa nekreslí — dáta
                    // zostávajú (držia rok 2025), len neprekážajú v tabuľke za
                    // 2026. V režime úprav sa ukáže všetko, inak by sa nedalo
                    // upraviť to, čo je práve skryté.
                    .filter(([, vals]) => uprava || idx.some((i) => vals[i] !== 0))
                    .map(([k, vals]) => (
                    <tr key={k}>
                      <td style={{ ...lbl, paddingLeft: uprava ? 8 : 24, fontSize: 11 }}>
                        {uprava ? (
                          <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                            <button onClick={() => zmaz(k)} title="Zmazať kategóriu"
                              style={{ background: "none", border: "none", color: C.red, fontSize: 13, cursor: "pointer", padding: "0 2px", flexShrink: 0 }}>×</button>
                            <input
                              defaultValue={k}
                              onBlur={(e) => premenuj(k, e.target.value)}
                              style={{ width: 118, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 5, color: C.text, fontSize: 11, padding: "2px 5px" }}
                            />
                          </span>
                        ) : k}
                      </td>
                      {idx.map((i) => (
                        <td key={i} style={{ ...cell, fontSize: 11, color: vals[i] > 0 ? C.textMuted : C.textDim, padding: uprava ? "2px 3px" : cell.padding }}>
                          {uprava ? (
                            <input
                              type="number"
                              defaultValue={vals[i] || 0}
                              onBlur={(e) => nastavHodnotu(k, i, Number(e.target.value))}
                              style={{ width: 66, textAlign: "right", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 5, color: C.text, fontSize: 11, padding: "2px 4px", fontVariantNumeric: "tabular-nums" }}
                            />
                          ) : money(vals[i])}
                        </td>
                      ))}
                      <td style={{ ...cell, fontSize: 11, color: C.textDim, borderLeft: `1px solid ${C.border}` }}>{money(avg(money2(vals)))}</td>
                    </tr>
                  ))}
                  {uprava && (
                    <tr>
                      <td colSpan={idx.length + 2} style={{ ...lbl, paddingLeft: 8, paddingTop: 8 }}>
                        <span style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          <button onClick={pridaj} style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 7, color: C.accentLight, fontSize: 11.5, padding: "4px 11px", cursor: "pointer" }}>+ kategória</button>
                          <button onClick={() => void uloz()} disabled={ukladam}
                            style={{ border: "none", borderRadius: 7, background: C.accent, color: C.onAccent, fontSize: 11.5, fontWeight: 600, padding: "5px 13px", cursor: ukladam ? "default" : "pointer", opacity: ukladam ? 0.5 : 1 }}>
                            {ukladam ? "ukladám…" : "Uložiť"}
                          </button>
                          {chybaVyplat && <span style={{ color: C.red, fontSize: 11 }}>nezapísalo sa</span>}
                          <button onClick={() => void vratPovodne()} disabled={ukladam}
                            style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 7, color: C.textDim, fontSize: 11.5, padding: "4px 11px", cursor: "pointer" }}>
                            Vrátiť pôvodné z Excelu
                          </button>
                          <span style={{ fontSize: 11, color: C.textDim, lineHeight: 1.5 }}>
                            Zmeny sa prepočítajú hneď (nárok, rozdiel, dlh), ale uložia sa až tlačidlom.
                          </span>
                        </span>
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td style={{ ...lbl, paddingLeft: 24, fontSize: 11, color: C.orange, fontStyle: "italic" }}>+ Spoločné / 2</td>
                    {idx.map((i) => <td key={i} style={{ ...cell, fontSize: 11, color: C.orange }}>{money(c.spolocneHalf[i])}</td>)}
                    <td style={{ ...cell, fontSize: 11, color: C.orange, borderLeft: `1px solid ${C.border}` }}>{money(avg(money2(c.spolocneHalf)))}</td>
                  </tr>
                </>
              )}

              <tr style={{ background: mix(C.accent, 10), borderTop: `2px solid ${mix(C.accent, 40)}` }}>
                <td style={{ ...lbl, fontWeight: 700, color: C.text, ...sticky(mix(C.accent, 10)) }}>
                  <Info text="Od sep 2025: Rozdiel = Nárok − Poslané. Kladný = firma dlží trénerovi (dlh klesá), záporný = tréner si vzal viac než nárok (dlh rastie). V ére 70/30 nárok neexistoval, takže rozdielom je priamo zapísaná pôžička alebo splátka voči firme." label="Rozdiel" />
                </td>
                {idx.map((i) => <td key={i} style={{ ...cell, color: signColor(c.rozdiel[i]), fontWeight: 700 }}>{money(c.rozdiel[i])}</td>)}
                <td style={{ ...cell, color: signColor(avg(money2(c.rozdiel))), fontWeight: 700, borderLeft: `1px solid ${C.border}` }}>{money(avg(money2(c.rozdiel)))}</td>
              </tr>
              {idx.some((i) => c.zmiernene[i]) && (
                <tr>
                  <td style={lbl}>
                    <Info text={ZMIERNENE_DLHY.filter((o) => o.kto === pk).map((o) => `${o.dovod}: ${fmtCZK(o.suma)}.`).join(" ") + " Nie je to výplata ani náklad firmy, znižuje len dlh."} label="Zmiernenie dlhu" />
                  </td>
                  {idx.map((i) => <td key={i} style={{ ...cell, color: c.zmiernene[i] ? C.green : C.textDim }}>{c.zmiernene[i] ? money(c.zmiernene[i]) : "—"}</td>)}
                  <td style={{ ...cell, color: C.textDim, borderLeft: `1px solid ${C.border}` }}>—</td>
                </tr>
              )}
              <tr>
                <td style={{ ...lbl, fontWeight: 600, color: C.text }}>
                  <Info text={`Kumulovaný dlh(N) = dlh(N−1) + Rozdiel(N) + zmiernenie, od nuly k 1.1.2025. Kontrolný bod z briefu k 1.1.2026: ${fmtCZK(DEBT_CHECKPOINT_2026[pk])} — vypočítaná reťaz naň sadá (rozdiel do 1 Kč je zaokrúhľovanie v Exceli).`} label="Kumulovaný dlh" />
                </td>
                {idx.map((i) => <td key={i} style={{ ...cell, color: signColor(c.cumDebt[i]), fontWeight: 600 }}>{money(c.cumDebt[i])}</td>)}
                <td style={{ ...cell, color: C.textDim, borderLeft: `1px solid ${C.border}` }}>—</td>
              </tr>
            </tbody>
          </table>
        </ScrollX>
      )}
    </Card>
  );
}

type DebtPerson = {
  k: PersonKey; label: string; slope: number; dlh: number; narokAvg: number; poslaneAvg: number;
  months: number | null; over: number;
  /** Ø odrobených hodín za mesiac pod dnešným modelom. */
  hodinyTeraz: number;
  /** Koľko hodín mesačne by bolo treba, aby bol dlh nula do N mesiacov. */
  hodinyNa: (mesiacov: number) => number;
};

// Hodiny za mesiac sa zle predstavujú. Týždeň je jednotka, v ktorej si človek
// plánuje prácu, a zdravá zóna (24–34 h) je definovaná týždenne — až po
// prepočte je vidieť, či je cieľ vôbec ľudsky možný.
// „O 14 mesiacov" si nikto nevie predstaviť; „okolo okt 27" áno.
function mesiacOdTeraz(zaMesiacov: number): string {
  const i = poslednyMesiacSDatami() + zaMesiacov;
  if (i < MONTHS.length) return MONTHS[i];
  // Za koncom tabuľky sa mesiac dopočíta z posledného známeho.
  const posl = VZAS_MONTHS[VZAS_MONTHS.length - 1];
  const [r, m] = posl.split("-").map(Number);
  const d = new Date(Date.UTC(r, m - 1 + (i - (VZAS_MONTHS.length - 1)), 1));
  return `${["jan","feb","mar","apr","máj","jún","júl","aug","sep","okt","nov","dec"][d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
}

const TYZDNOV = 52 / 12;
const naTyzden = (h: number) => h / TYZDNOV;

// Collapsed to the headline (name + balance + direction); the "what it would
// take" sentence is one click away.
function DebtBox({ p }: { p: DebtPerson }) {
  const [open, setOpen] = useState(false);
  const rastie = p.slope < 0;
  // Rozdiel = Nárok − Poslané. ZÁPORNÝ dlh = tréner si vybral viac, než mal
  // nárok, a dlží firme. KLADNÝ = vybral si menej a firma dlží jemu — vtedy
  // nemá zmysel pýtať sa na hodiny.
  const dlzi = p.dlh < 0;
  const h12 = p.hodinyNa(12);
  const nadZonou = naTyzden(h12) > ZONE_HI;
  return (
    <div style={{ background: C.card, border: `1px solid ${rastie ? mix(C.red, 45) : mix(C.green, 40)}`, borderRadius: 12, padding: "12px 14px" }}>
      <div onClick={() => setOpen(!open)} style={{ cursor: "pointer" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: C.text }}>
            <span style={{ display: "inline-block", width: 14, color: C.textDim, fontSize: 9 }}>{open ? "▼" : "▶"}</span>
            {p.label}
          </span>
          <span style={{ fontSize: 17, fontWeight: 700, color: signColor(p.dlh), fontVariantNumeric: "tabular-nums" }}>{fmtCZK(p.dlh)}</span>
        </div>
        <div style={{ fontSize: 12.5, color: rastie ? C.red : C.green, marginTop: 5, fontWeight: 600, marginLeft: 14 }}>
          {rastie ? "▼ dlh rastie" : "▲ dlh klesá"} o {fmtCZK(Math.abs(p.slope))} / mes.
        </div>
        {/* Zmiernenie je v zostatku, ale riadok v tabuľke vidno len pri období
            s daným mesiacom — bez tejto vety by karta a tabuľka za rok 2026
            ukazovali dve rôzne čísla bez vysvetlenia. */}
        {ZMIERNENE_DLHY.filter((o) => o.kto === p.k).map((o) => (
          <div key={o.mesiac} style={{ fontSize: 11.5, color: C.textMuted, marginTop: 6, marginLeft: 14, lineHeight: 1.5 }}>
            Od {MONTHS[VZAS_MONTHS.indexOf(o.mesiac)] || o.mesiac} zmiernený o <b style={{ color: C.text }}>{fmtCZK(o.suma)}</b>. {o.dovod}.
          </div>
        ))}
        {/* Číslo, kvôli ktorému sa na túto kartu človek pozerá: koľko hodín.
            Bolo schované v tabuľke pod dvoma rozbaľovačmi naraz, takže ho v
            praxi nikto nevidel. Zostatok bez tohto čísla je len konštatovanie. */}
        {dlzi && (
          <div style={{ marginTop: 9, marginLeft: 14, paddingTop: 8, borderTop: `1px solid ${mix(C.border, 60)}` }}>
            <div style={{ fontSize: 12.5, color: C.text, lineHeight: 1.5 }}>
              Splatiť do roka: <b style={{ color: nadZonou ? C.orange : C.accentLight }}>{h12.toFixed(0)} h / mes.</b>{" "}
              <span style={{ color: C.textDim }}>({naTyzden(h12).toFixed(1).replace(".", ",")} h/týž.)</span>
            </div>
            <div style={{ fontSize: 11.5, color: C.textDim, marginTop: 3, lineHeight: 1.5 }}>
              Teraz {p.hodinyTeraz.toFixed(0)} h / mes. ({naTyzden(p.hodinyTeraz).toFixed(1).replace(".", ",")} h/týž.) ·{" "}
              {h12 > p.hodinyTeraz
                ? <>treba <b style={{ color: C.text }}>+{(h12 - p.hodinyTeraz).toFixed(0)} h</b> mesačne</>
                : <span style={{ color: C.green }}>súčasné tempo stačí</span>}
            </div>
            {nadZonou && (
              <div style={{ fontSize: 11.5, color: C.orange, marginTop: 4, lineHeight: 1.5 }}>
                To je nad zdravou zónou (24–34 h/týž.) — samotnými hodinami sa to za rok splatiť nedá.
                Druhá páka je nižší výber: −{fmtCZK((h12 - p.hodinyTeraz) * SALARY[p.k].hourlyRate)} mesačne.
              </div>
            )}
          </div>
        )}
        {/* Opačné znamienko: tréner si vybral menej, než mal nárok. Otázka
            „koľko hodín" tu nedáva zmysel — dlh je na druhej strane. */}
        {!dlzi && p.dlh !== 0 && (
          <div style={{ marginTop: 9, marginLeft: 14, paddingTop: 8, borderTop: `1px solid ${mix(C.border, 60)}`, fontSize: 11.5, color: C.textDim, lineHeight: 1.5 }}>
            Vybraté je o {fmtCZK(Math.abs(p.dlh))} menej, než bol nárok — dlh je na opačnej strane: firma dlží trénerovi.
            Doplatí sa pri niektorej ďalšej výplate (3. v mesiaci) alebo pri uzávierke roka.
          </div>
        )}
      </div>
      {open && (
        <div style={{ fontSize: 12, color: C.textMuted, marginTop: 8, marginLeft: 14, lineHeight: 1.5 }}>
          {rastie ? (
            <>Pri tomto tempe sa <b style={{ color: C.red }}>nesplatí nikdy</b>. Aby prestal rásť, mesačný výber musí klesnúť
              na <b>{fmtCZK(p.narokAvg)}</b> — teraz je o <b style={{ color: C.red }}>{fmtCZK(p.over)}</b> vyšší.</>
          ) : (
            <>Pri tomto tempe splatené o <b style={{ color: C.green }}>~{Sk.mesiace(p.months)}</b>
              {p.months != null && <> — teda okolo <b style={{ color: C.green }}>{mesiacOdTeraz(p.months)}</b></>}. Výber sa drží
              pod nárokom ({fmtCZK(p.poslaneAvg)} vs {fmtCZK(p.narokAvg)}).</>
          )}
        </div>
      )}
    </div>
  );
}

// The debt screens showed a balance but never its direction. A balance alone
// can't tell you whether things are getting better — the slope can.
function DebtTrendCard({ idx }: { idx: number[] }) {
  const [open, setOpen] = useState(false);
  // Only months under the current model can say anything about the direction:
  // a 2025 loan was a decision, not the output of a formula.
  const modelIdx = idx.filter((i) => i >= CURRENT_ERA.from);
  const people = (["jerry", "terezka"] as const).map((k) => {
    const c = salaryCalc(k);
    const use = modelIdx.length ? modelIdx : idx;
    // Jedna definícia tempa (vzas.ts) — Jarvis číta to isté cez rovnaké okno.
    const slope = tempoDlhu(k, idx).tempo; // + = debt shrinking, − = growing
    const dlh = c.cumDebt[c.cumDebt.length - 1];
    const narokAvg = avg(pick(c.narok, use));
    const poslaneAvg = avg(pick(c.poslane, use));
    const months = slope > 0 ? Math.ceil(Math.abs(dlh) / slope) : null;
    const s = SALARY[k];
    const hodinyTeraz = avg(pick(s.hours, use));
    // Potrebný nárok = súčasný výber + mesačná splátka. Z neho späť na hodiny
    // cez ten istý vzorec, akým sa nárok počíta v tabuľke mzdy.
    const hodinyNa = (mesiacov: number) => {
      const splatka = mesiacov > 0 ? Math.abs(Math.min(0, dlh)) / mesiacov : 0;
      return s.hoursThreshold + Math.max(0, poslaneAvg + splatka - s.fix) / s.hourlyRate;
    };
    return { k, label: s.label, c, slope, dlh, narokAvg, poslaneAvg, months, over: poslaneAvg - narokAvg, hodinyTeraz, hodinyNa };
  });
  return (
    <Card>
      <H3 onClick={() => setOpen(!open)}>
        <span style={{ display: "inline-block", width: 15, color: C.textDim, fontSize: 9 }}>{open ? "▼" : "▶"}</span>
        <Info text="Zostatok dlhu sám o sebe nestačí — dôležitý je smer, a hlavne odpoveď na otázku KOĽKO HODÍN. Pod menom každého trénera je hodinový cieľ na splatenie do roka, prepočítaný aj na týždeň. Nárok = Fix 27 000 + (hodiny − 60) × 850, takže z požadovanej splátky sa dá spočítať späť počet hodín. Ø rozdiel za mesiac je sklon: kladný = dlh sa spláca, záporný = rastie. Strop je suma, pod ktorou musí mesačný výber zostať, aby dlh prestal rásť (= priemerný nárok). Smer aj scenáre sa rátajú len z mesiacov pod dnešným modelom (od sep 2025) — pôžička z éry 70/30 bola rozhodnutie, nie výstup vzorca." label="Kam smeruje dlh" />
      </H3>
      {open && (
      <LineChart
        data={idx.map((i) => ({ label: MONTHS[i], values: [salaryCalc("jerry").cumDebt[i], salaryCalc("terezka").cumDebt[i]] }))}
        series={[{ name: "Jerry", color: C.accent }, { name: "Terezka", color: C.blue }]}
        height={200}
        fmt={(n) => `${Math.round(n / 1000)}k`}
        refLine={{ value: 0, label: "bez dlhu", color: C.textDim }}
        autoY
        alignEnd
      />
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12, marginTop: 14 }}>
        {people.map((p) => <DebtBox key={p.k} p={p} />)}
      </div>

      {open && (
      <div style={{ marginTop: 18 }}>
        <H3><Info text="Dlh sa dá otočiť dvoma pákami: odrobiť viac hodín (rastie nárok) alebo si posielať menej (klesá výber). Tabuľka ukazuje prvú páku — koľko hodín mesačne by bolo treba pri nezmenenom výbere. V zátvorke je druhá páka: o koľko si menej poslať, ak hodiny ostanú rovnaké." label="Čo by to chcelo" /></H3>
        <ScrollX>
          <table style={{ ...tableStyle, minWidth: 560 }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${mix(C.accent, 35)}` }}>
                <th style={{ textAlign: "left", padding: "8px 10px", fontSize: 11, color: C.textMuted, fontWeight: 600, minWidth: 200 }}>Cieľ</th>
                {people.map((p) => <th key={p.k} style={{ textAlign: "right", padding: "8px 10px", fontSize: 11, color: C.textMuted, fontWeight: 600 }}>{p.label}</th>)}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ ...S.td, fontSize: 12.5, color: C.textMuted }}>Teraz odrobí</td>
                {people.map((p) => (
                  <td key={p.k} style={{ ...S.td, textAlign: "right", fontSize: 12.5, color: C.text, fontVariantNumeric: "tabular-nums" }}>
                    {avg(pick(SALARY[p.k].hours, modelIdx.length ? modelIdx : idx)).toFixed(1).replace(".", ",")} h
                  </td>
                ))}
              </tr>
              {[
                { label: "Zastaviť rast dlhu", extra: 0 },
                { label: "Splatiť celý dlh do 24 mes.", extra: 24 },
                { label: "Splatiť celý dlh do 12 mes.", extra: 12 },
                { label: "Splatiť celý dlh do 6 mes.", extra: 6 },
              ].map((sc) => (
                <tr key={sc.label}>
                  <td style={{ ...S.td, fontSize: 12.5, color: C.text }}>{sc.label}</td>
                  {people.map((p) => {
                    const s = SALARY[p.k];
                    const nowH = avg(pick(s.hours, modelIdx.length ? modelIdx : idx));
                    // Required entitlement = current draw + monthly repayment.
                    const repay = sc.extra > 0 ? Math.abs(Math.min(0, p.dlh)) / sc.extra : 0;
                    const needNarok = p.poslaneAvg + repay;
                    const needH = s.hoursThreshold + Math.max(0, needNarok - s.fix) / s.hourlyRate;
                    const dH = needH - nowH;
                    const done = dH <= 0;
                    // Nad zdravou zónou to už nie je plán, je to prianie —
                    // treba to povedať, nie to len zafarbiť na červeno.
                    const nemozne = naTyzden(needH) > ZONE_HI;
                    return (
                      <td key={p.k} style={{ ...S.td, textAlign: "right", fontSize: 12.5, fontVariantNumeric: "tabular-nums", color: done ? C.green : nemozne ? C.red : dH <= 10 ? C.orange : C.orange }}>
                        {done ? "✓ už spĺňa" : (
                          <>
                            {needH.toFixed(0)} h <span style={{ color: C.textDim, fontSize: 11 }}>({naTyzden(needH).toFixed(1).replace(".", ",")} h/týž.)</span>
                            <div style={{ color: C.textDim, fontSize: 11, fontWeight: 400 }}>
                              +{dH.toFixed(0)} h alebo −{fmtCZK(dH * s.hourlyRate)} / mes.
                              {nemozne && <div style={{ color: C.red }}>nad zdravou zónou</div>}
                            </div>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
        <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 8, lineHeight: 1.5 }}>
          Hodina nad prahom {SALARY.jerry.hoursThreshold} h pridá k nároku {fmtCZK(SALARY.jerry.hourlyRate)}, takže „+9 h“ a „posielať si o 7 650 Kč menej“
          majú na dlh rovnaký účinok — dá sa to aj kombinovať.
        </div>
      </div>
      )}
    </Card>
  );
}

// The single most consequential thing in these 18 months: the model that pays
// the founders changed. Showing the eras as data (with what each one did to the
// margin) is the difference between "výplaty kolíšu" and "vymenili sme model,
// ktorý firmu nemohol uživiť".
function EraCard() {
  const [open, setOpen] = useState(false);
  const p = pnlCalc();
  const span = (from: number, to: number) => {
    const ix = Array.from({ length: to - from + 1 }, (_, k) => from + k);
    const trzby = vSum(pick(p.prijmy, ix));
    const zisk = vSum(pick(p.hrubyZisk, ix));
    const vypl = vSum(pick(p.vyplatySpolu, ix));
    return { ix, trzby, zisk, marza: trzby > 0 ? (zisk / trzby) * 100 : 0, vyplPct: trzby > 0 ? (vypl / trzby) * 100 : 0 };
  };
  const pred = span(0, 6);   // jan–júl 2025, 70/30
  const po = span(8, 17);    // sep 2025 – jún 2026, fix + variabil
  const cell = { textAlign: "right" as const, padding: "7px 10px", fontSize: 13, fontVariantNumeric: "tabular-nums" as const, whiteSpace: "nowrap" as const };

  return (
    <Card>
      <div onClick={() => setOpen(!open)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, cursor: "pointer", flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>
            <span style={{ display: "inline-block", width: 15, color: C.textDim, fontSize: 9 }}>{open ? "▼" : "▶"}</span>
            Mzdový model sa v 2025 zmenil
          </div>
          <div style={{ fontSize: 11.5, color: C.textMuted, marginLeft: 15 }}>70/30 → konsolidácia (aug 25) → Fix + variabil (od sep 25)</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 11, color: C.textMuted }}>Marža pred → po</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: C.green, fontVariantNumeric: "tabular-nums" }}>
            {pred.marza.toFixed(1).replace(".", ",")} % → {po.marza.toFixed(1).replace(".", ",")} %
          </div>
        </div>
      </div>
      {open && (
        <>
          <div style={{ display: "grid", gap: 10, marginTop: 14 }}>
            {SALARY_ERAS.map((e, k) => {
              const to = k + 1 < SALARY_ERAS.length ? SALARY_ERAS[k + 1].from - 1 : MONTHS.length - 1;
              const now = k === SALARY_ERAS.length - 1;
              return (
                <div key={e.label} style={{ background: mix(now ? C.accent : C.orange, 8), border: `1px solid ${mix(now ? C.accent : C.orange, 30)}`, borderRadius: 10, padding: "10px 13px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <b style={{ fontSize: 13, color: C.text }}>{e.label}</b>
                    <span style={{ fontSize: 12, color: C.textMuted }}>{MONTHS[e.from]} – {now ? "dnes" : MONTHS[to]}</span>
                  </div>
                  <div style={{ fontSize: 12, color: C.textMuted, marginTop: 5, lineHeight: 1.5 }}>{e.note}</div>
                </div>
              );
            })}
          </div>
          <ScrollX>
            <table style={{ ...tableStyle, minWidth: 460, marginTop: 14 }}>
              <thead>
                <tr style={{ borderBottom: `2px solid ${mix(C.accent, 35)}` }}>
                  <th style={{ textAlign: "left", padding: "8px 10px", fontSize: 11, color: C.textMuted, fontWeight: 600 }}>Ø / mesiac</th>
                  <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600 }}>70/30 (jan–júl 25)</th>
                  <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600 }}>Fix + variabil (sep 25 – jún 26)</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { l: "Tržby", a: pred.trzby / pred.ix.length, b: po.trzby / po.ix.length, money: true },
                  { l: "Zisk", a: pred.zisk / pred.ix.length, b: po.zisk / po.ix.length, money: true },
                  { l: "Marža", a: pred.marza, b: po.marza, money: false },
                  { l: "Výplaty z tržieb", a: pred.vyplPct, b: po.vyplPct, money: false },
                ].map((row) => (
                  <tr key={row.l}>
                    <td style={{ ...S.td, fontSize: 12.5, color: C.text }}>{row.l}</td>
                    <td style={{ ...cell, color: C.textMuted }}>{row.money ? money(row.a) : `${row.a.toFixed(1).replace(".", ",")} %`}</td>
                    <td style={{ ...cell, color: row.b >= row.a ? C.green : C.orange, fontWeight: 600 }}>{row.money ? money(row.b) : `${row.b.toFixed(1).replace(".", ",")} %`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollX>
          <div style={{ marginTop: 12, padding: "10px 14px", borderRadius: 10, background: mix(C.blue, 10), border: `1px solid ${mix(C.blue, 30)}`, fontSize: 12.5, color: C.text, lineHeight: 1.55 }}>
            Pri 70/30 zostávalo firme z tržieb ~49 000 Kč mesačne, ale samotná réžia stála ~66 000 Kč — <b>model matematicky nemohol vyjsť</b>, nech sa odrobilo koľkokoľvek.
            Preto bolo 5 z 12 mesiacov roku 2025 stratových. Zmena v auguste nebola kozmetika, ale oprava štrukturálnej chyby.
            Dnešný model je teda nastavený tesne — pri úvahách o jeho zmene (sploštenie sadzby, podiel na zisku) to treba mať na pamäti.
          </div>
        </>
      )}
    </Card>
  );
}

/**
 * Matyáš na obrazovke výplat.
 *
 * Jerry, 14. 9. 2026: „ja tu Matyáša nevidím". Jeho mzda žila len ako riadok
 * v Zisky → P&L, hoci „Dlhy & výplaty" je miesto, kde sa na výplaty pozerá.
 * Nemá nárok ani dlh (zamestnanec, DPP), preto nie PersonCard — len hodiny,
 * mzda a odkiaľ sa vzala. Mzda je TEN ISTÝ rad MATYAS, ktorý ide do P&L.
 */
function MatyasCard({ idx, sessions }: { idx: number[]; sessions: PSBData["sessions"] }) {
  const [open, setOpen] = useState(false);
  const hodiny = useMemo(() => {
    const h: Record<string, number> = {};
    for (const s of sessions) {
      if (s.sessionTrainer !== ZASKOK) continue;
      const mk = s.date.slice(0, 7);
      h[mk] = (h[mk] || 0) + s.duration / 60;
    }
    return h;
  }, [sessions]);
  const hod = (i: number) => hodiny[VZAS_MONTHS[i]] || 0;
  const posledny = (() => {
    for (let k = idx.length - 1; k >= 0; k--) if (MATYAS[idx[k]] > 0 || hod(idx[k]) > 0) return idx[k];
    return -1;
  })();
  const cell = { textAlign: "right" as const, padding: "5px 8px", fontSize: 12, fontVariantNumeric: "tabular-nums" as const, whiteSpace: "nowrap" as const };
  const zdroj = (i: number) => (VZAS_MONTHS[i] >= PRVY_MESIAC_Z_FIO ? `${hod(i).toFixed(1).replace(".", ",")} h × ${SADZBA_ZASKOK_KC}` : "Excel");

  return (
    <Card>
      <div onClick={() => setOpen(!open)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, cursor: "pointer", flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>
            <span style={{ display: "inline-block", width: 15, color: C.textDim, fontSize: 9 }}>{open ? "▼" : "▶"}</span>
            Matyáš
          </div>
          <div style={{ fontSize: 11, color: C.textMuted, marginLeft: 15 }}>
            {/* Do 1. 11. 2026 tu stálo „Záskok od 1.9.2026" a vedľa „mar 26 · 10 h": dátum
                bol rozhodnutie o budúcnosti, ktoré sa nenaplnilo (20. 9. skončil, od apríla
                nemá sedenie), a mesiac vpravo nebol pomenovaný ako posledný. */}
            Skončil {fmtDMY(ZASKOK_DO)} · záskok {fmtDMY(ZASKOK_OD)} – {fmtDMY(ZASKOK_DO)} bez odtrénovanej hodiny · DPP · {SADZBA_ZASKOK_KC} Kč/h. Mzdový náklad — žiadny nárok ani dlh.
          </div>
        </div>
        {posledny >= 0 ? (
          <div style={{ display: "flex", gap: 20 }}>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 11, color: C.textMuted }}>Naposledy trénoval {MONTHS[posledny]}</div>
              <div style={{ fontSize: 15, fontWeight: 600, color: C.text, fontVariantNumeric: "tabular-nums" }}>{hod(posledny).toFixed(1).replace(".", ",")} h</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 11, color: C.textMuted }}>Mzda za {MONTHS[posledny]}</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: C.text, fontVariantNumeric: "tabular-nums" }}>{fmtCZK(MATYAS[posledny])}</div>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 12, color: C.textDim }}>v zvolenom období bez odtrénovaných hodín</div>
        )}
      </div>
      {open && (
        <ScrollX dep={idx.length}>
          <table style={{ ...tableStyle, marginTop: 12, minWidth: 660 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                <th style={{ textAlign: "left", padding: "6px 8px", fontSize: 11, color: C.textMuted, minWidth: 150, ...sticky(), zIndex: 2 }} />
                {idx.map((i) => <th key={i} style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600 }}>{MONTHS[i]}</th>)}
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderLeft: `1px solid ${C.border}` }}>Ø</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ ...S.td, fontSize: 12, color: C.textMuted, ...sticky() }}>Hodiny</td>
                {idx.map((i) => <td key={i} style={{ ...cell, color: hod(i) > 0 ? C.text : C.textDim }}>{hod(i) > 0 ? hod(i).toFixed(1).replace(".", ",") : "—"}</td>)}
                <td style={{ ...cell, color: C.textDim, borderLeft: `1px solid ${C.border}` }}>{avg(idx.map(hod)).toFixed(1).replace(".", ",")}</td>
              </tr>
              <tr style={{ borderTop: `1px solid ${C.border}` }}>
                <td style={{ ...S.td, fontSize: 12, fontWeight: 600, color: C.text, ...sticky() }}>Mzda</td>
                {idx.map((i) => <td key={i} style={{ ...cell, fontWeight: 600, color: MATYAS[i] > 0 ? C.text : C.textDim }}>{money(MATYAS[i])}</td>)}
                <td style={{ ...cell, fontWeight: 600, color: C.textDim, borderLeft: `1px solid ${C.border}` }}>{money(avg(idx.map((i) => MATYAS[i])))}</td>
              </tr>
              <tr>
                <td style={{ ...S.td, fontSize: 12, color: C.textDim, fontStyle: "italic", ...sticky() }}>odkiaľ</td>
                {idx.map((i) => <td key={i} style={{ ...cell, color: C.textDim, fontStyle: "italic", fontSize: 11 }}>{zdroj(i)}</td>)}
                <td style={{ ...cell, borderLeft: `1px solid ${C.border}` }} />
              </tr>
            </tbody>
          </table>
        </ScrollX>
      )}
    </Card>
  );
}

function SalaryTab({ sessions }: { sessions: PSBData["sessions"] }) {
  const r = useRange();
  const idx = r.idx;
  // Upravené výplatné kategórie žijú v databáze; načítajú sa raz a zapíšu sa
  // priamo do modelu, takže nárok aj dlh sa počítajú z nich. `tik` je len na
  // prekreslenie — samotné čísla sedia v module, ktorý číta desať miest.
  const [, tik] = useState(0);
  useEffect(() => {
    void fetchVzasSettings().then((nastavenia) => {
      const ulozene = nastavenia["salary_personal"];
      if (ulozene && typeof ulozene === "object") {
        if (nastavVyplaty(ulozene as never)) tik((x) => x + 1);
      }
    }).catch(() => {});
  }, []);
  const [showJ, setShowJ] = useState(true);
  const [showT, setShowT] = useState(true);
  const [showAvg, setShowAvg] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const [spolOpen, setSpolOpen] = useState(false);
  // Celá obrazovka, nielen karta dlhu: bez výplat sú zlé aj priemery a výplata
  // mesiaca, a úprava kategórií nad polovičným modelom by sa uložila.
  const stav = stavDlhu();
  if (stav !== "ok") return (
    <Card>
      {stav === "caka" ? <Empty>Načítavam výplaty z banky a bitcoinovej knihy…</Empty> : (
        <div role="alert" style={{ fontSize: 13, color: C.text, lineHeight: 1.55 }}>
          <b>Výplaty a dlh sa nedajú spočítať</b> — nenačítali sa pohyby z banky alebo tréningy. Obnov stránku.
        </div>
      )}
    </Card>
  );
  const j = salaryCalc("jerry");
  const t = salaryCalc("terezka");
  const total = spolocneTotal();
  const half = spolocneHalf();
  const cell = { textAlign: "right" as const, padding: "5px 8px", fontSize: 12, fontVariantNumeric: "tabular-nums" as const, whiteSpace: "nowrap" as const };

  const series: { name: string; color: string }[] = [];
  if (showJ) series.push({ name: "Jerry", color: C.accent });
  if (showT) series.push({ name: "Terezka", color: C.blue });
  if (showAvg) series.push({ name: "Priemer", color: C.orange });
  const chart = idx.map((i) => {
    const vals: number[] = [];
    if (showJ) vals.push(j.poslane[i]);
    if (showT) vals.push(t.poslane[i]);
    if (showAvg) vals.push((j.poslane[i] + t.poslane[i]) / 2);
    return { label: MONTHS[i], values: vals };
  });
  const toggle = (on: boolean, set: (v: boolean) => void, label: string, color: string) => (
    <button onClick={() => set(!on)} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px", borderRadius: 7, border: `1px solid ${on ? color : C.border}`, background: on ? mix(color, 15) : "transparent", color: on ? C.text : C.textDim, fontSize: 12, cursor: "pointer" }}>
      <span style={{ width: 8, height: 8, borderRadius: 2, background: on ? color : C.textDim }} /> {label}
    </button>
  );

  return (
    <>
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div onClick={() => setChartOpen(!chartOpen)} style={{ fontSize: 15, fontWeight: 700, color: C.text, cursor: "pointer" }}>
            <span style={{ display: "inline-block", width: 15, color: C.textDim, fontSize: 9 }}>{chartOpen ? "▼" : "▶"}</span>
            Vývoj výplat v čase
          </div>
          {/* The filter drives the whole tab, so it stays reachable even with
              the chart rolled up. */}
          <RangeBar r={r} />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginTop: 12 }}>
          <StatCard value={fmtCZK(avg(idx.map((i) => j.poslane[i])))} label="Ø Jerry / mes." color={C.accent} />
          <StatCard value={fmtCZK(avg(idx.map((i) => t.poslane[i])))} label="Ø Terezka / mes." color={C.blue} />
          <StatCard value={fmtCZK(avg(idx.map((i) => MATYAS[i])))} label="Ø Matyáš / mes." color={C.textMuted} />
          {/* Spolu = to isté ako „Výplaty spolu" v P&L (Jerry + Terezka + Matyáš).
              Do 14. 9. 2026 tu Matyáš chýbal a dve obrazovky dávali dve čísla. */}
          <StatCard value={fmtCZK(avg(idx.map((i) => j.poslane[i] + t.poslane[i] + MATYAS[i])))} label="Ø výplaty spolu / mes." color={C.red} />
        </div>

        {chartOpen && (
          <>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "14px 0 12px" }}>
              {toggle(showJ, setShowJ, "Jerry", C.accent)}
              {toggle(showT, setShowT, "Terezka", C.blue)}
              {toggle(showAvg, setShowAvg, "Priemer", C.orange)}
            </div>
            {series.length ? (
              <LineChart data={chart} series={series} height={220} fmt={(n) => `${Math.round(n / 1000)}k`} autoY alignEnd />
            ) : <Empty>Zapni aspoň jednu sériu.</Empty>}
          </>
        )}
      </Card>

      <PersonCard pk="jerry" idx={idx} onZmena={() => tik((x) => x + 1)} />
      <PersonCard pk="terezka" idx={idx} onZmena={() => tik((x) => x + 1)} />
      <MatyasCard idx={idx} sessions={sessions} />

      <Card>
        <div onClick={() => setSpolOpen(!spolOpen)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, cursor: "pointer", flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>
              <span style={{ display: "inline-block", width: 15, color: C.textDim, fontSize: 9 }}>{spolOpen ? "▼" : "▶"}</span>
              Spoločné výdavky
            </div>
            <div style={{ fontSize: 11, color: C.textMuted, marginLeft: 15 }}>Sčítajú sa a delia /2 — polovica Jerrymu, polovica Terezke. Evidujú sa až od 2026; v 2025 táto kategória neexistovala, preto sú tie mesiace nulové.</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 11, color: C.textMuted }}>Ø spolu / mes.</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: C.orange, fontVariantNumeric: "tabular-nums" }}>{fmtCZK(avg(idx.map((i) => total[i])))}</div>
          </div>
        </div>
        {spolOpen && (
          <ScrollX>
            <table style={{ ...tableStyle, marginTop: 12, minWidth: 660 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                  <th style={{ textAlign: "left", padding: "6px 8px", fontSize: 11, color: C.textMuted, minWidth: 150, ...sticky(), zIndex: 2 }} />
                  {idx.map((i) => <th key={i} style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600 }}>{MONTHS[i]}</th>)}
                  <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderLeft: `1px solid ${C.border}` }}>Ø</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(SPOLOCNE).map(([k, vals]) => (
                  <tr key={k}>
                    <td style={{ ...S.td, fontSize: 12, color: C.textMuted, ...sticky() }}>{k}</td>
                    {idx.map((i) => <td key={i} style={{ ...cell, color: vals[i] > 0 ? C.text : C.textDim }}>{money(vals[i])}</td>)}
                    <td style={{ ...cell, color: C.textDim, borderLeft: `1px solid ${C.border}` }}>{money(avg(idx.map((i) => vals[i])))}</td>
                  </tr>
                ))}
                <tr style={{ borderTop: `1px solid ${C.border}` }}>
                  <td style={{ ...S.td, fontSize: 12, fontWeight: 600, color: C.orange, ...sticky() }}>Spolu</td>
                  {idx.map((i) => <td key={i} style={{ ...cell, color: C.orange, fontWeight: 600 }}>{money(total[i])}</td>)}
                  <td style={{ ...cell, color: C.orange, fontWeight: 600, borderLeft: `1px solid ${C.border}` }}>{money(avg(idx.map((i) => total[i])))}</td>
                </tr>
                <tr>
                  <td style={{ ...S.td, fontSize: 12, color: C.orange, fontStyle: "italic", ...sticky() }}>→ na osobu (/2)</td>
                  {idx.map((i) => <td key={i} style={{ ...cell, color: C.orange, fontStyle: "italic" }}>{money(half[i])}</td>)}
                  <td style={{ ...cell, color: C.orange, fontStyle: "italic", borderLeft: `1px solid ${C.border}` }}>{money(avg(idx.map((i) => half[i])))}</td>
                </tr>
              </tbody>
            </table>
          </ScrollX>
        )}
      </Card>

      {/* Guillermo až za spoločnými výdavkami: je to Jerryho osobné čerpanie,
          nie prvá vec, ktorú chce na tejto obrazovke vidieť. */}

      <DebtTrendCard idx={idx} />

      {/* Dead last on purpose: how the model changed in 2025 is history, and
          nothing on the payouts screen is decided by it. */}
      <EraCard />
    </>
  );
}

// ── Cashflow ─────────────────────────────────────────────────────────────────
// The Tracker's old "Cashflow" compared vyfakturované vs prijaté — two views of
// the SAME side. Real cashflow needs the outgoing side too, which only VZAS has.
// Non-cash lines are excluded: "Fond na náradie" is a transfer to/from a
// reserve, not money leaving the business.
function CashflowTab({ data }: { data: PSBData }) {
  const p = pnlCalc();
  const r = useRange();
  const idx = r.idx;
  const fond = PNL.fixne.subcategories.prevadzka.items.fondNaradie.values;
  const out = MONTHS.map((_, i) => p.celkoveNaklady[i] - fond[i]); // fond isn't cash out
  const net = MONTHS.map((_, i) => p.prijmy[i] - out[i]);
  const cum: number[] = [];
  net.forEach((v, i) => cum.push((i === 0 ? 0 : cum[i - 1]) + v));

  const inSel = pick(p.prijmy, idx);
  const outSel = pick(out, idx);
  const netSel = pick(net, idx);
  const cell = { textAlign: "right" as const, padding: "7px 10px", fontSize: 12.5, fontVariantNumeric: "tabular-nums" as const, whiteSpace: "nowrap" as const, borderBottom: `1px solid ${mix(C.border, 55)}` };

  return (
    <>
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <H3><Info text="Peniaze dnu vs peniaze von. Zatiaľ z Excelu (cash pohľad — PSB nie je platca DPH, takže náklad = výdavok). „Fond na náradie“ je vyňatý, lebo je to presun do rezervy, nie odliv. Po importe z banky sa to nahradí reálnymi bankovými pohybmi." label="Cashflow" /></H3>
          <RangeBar r={r} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
          <StatCard value={fmtCZK(vSum(inSel))} label={`Prišlo · ${idx.length} mes.`} color={C.green} />
          <StatCard value={fmtCZK(vSum(outSel))} label="Odišlo" color={C.red} />
          <StatCard value={fmtCZK(vSum(netSel))} label="Čistý tok" color={signColor(vSum(netSel))} />
          <StatCard value={fmtCZK(avg(netSel))} label="Ø čistý tok / mes." color={signColor(avg(netSel))} />
        </div>
      </Card>

      <ReserveCard data={data} />

      <Card>
        <H3>
          <Info text="Súčet mesačných tokov od januára 2025. NIE je to zostatok na účte — je to prevádzkový prebytok, ktorý medzitým odišiel inam (pôžičky zakladateľom, bitcoin). Rozdiel rozpisuje tabuľka nižšie." label="Kumulovaný prevádzkový prebytok" />
        </H3>
        <LineChart
          data={idx.map((i) => ({ label: MONTHS[i], values: [cum[i]] }))}
          series={[{ name: "Kumulatívne", color: C.accent }]}
          height={200}
          fmt={(n) => `${Math.round(n / 1000)}k`}
          refLine={{ value: 0, label: "nula", color: C.textDim }}
          autoY
          alignEnd
        />
        <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 8 }}>
          Koľko firma za obdobie zarobila nad rámec toho, čo minula — vrátane výplat. Rastúca krivka znamená, že sa tvorí hodnota; nehovorí, kde tá hodnota leží.
        </div>
      </Card>

      <KamOdisliCard rezervnyUcet={stavRezervnehoUctu(data.rezervaPrevody || [])} />

      <Card>
        <H3>Mesačný tok</H3>
        <SignedBars data={idx.map((i) => ({ label: MONTHS[i], value: net[i] }))} fmt={(n) => `${Math.round(n / 1000)}k`} height={200} />
        <ScrollX>
          <table style={{ ...tableStyle, minWidth: 560, marginTop: 12 }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${mix(C.accent, 35)}` }}>
                <th style={{ textAlign: "left", padding: "8px 10px", fontSize: 11, color: C.textMuted, fontWeight: 600 }}>Mesiac</th>
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderBottom: "none" }}>Prišlo</th>
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderBottom: "none" }}>Odišlo</th>
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderBottom: "none" }}>Čistý tok</th>
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderBottom: "none", borderLeft: `1px solid ${C.border}` }}>Kumulatívne</th>
              </tr>
            </thead>
            <tbody>
              {/* Najnovší mesiac hore. Kumulatívny stĺpec zostáva počítaný
                  chronologicky — je to súčet od začiatku, nie od vrchu tabuľky. */}
              {[...idx].reverse().map((i) => (
                <tr key={i}>
                  <td style={{ padding: "7px 10px", fontSize: 12.5, color: C.text, borderBottom: `1px solid ${mix(C.border, 55)}` }}>{MONTHS[i]}</td>
                  <td style={{ ...cell, color: C.green }}>{money(p.prijmy[i])}</td>
                  <td style={{ ...cell, color: C.red }}>{money(out[i])}</td>
                  <td style={{ ...cell, color: signColor(net[i]), fontWeight: 600 }}>{money(net[i])}</td>
                  <td style={{ ...cell, color: signColor(cum[i]), borderLeft: `1px solid ${C.border}` }}>{money(cum[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      </Card>
    </>
  );
}

/** Skutočný stav peňazí. Účet z výpisu, hotovosť ručne, bitcoin z druhej appky. */
type StavPenazi = { hotovost: number; datum: string };
type FioZostatok = { suma: number; datum: string; rucne?: boolean };

/**
 * Koľko firma má. Nie koľko by teoreticky mohla mať.
 *
 * Táto karta pôvodne skladala „malo by zostať" z prevádzkového prebytku, vkladu
 * od Jarka a pôžičiek zakladateľom. Jerry to zhrnul presne: čo Jarek vložil vo
 * februári 2025, už neexistuje, a prevádzkový prebytok neexistuje tiež — to
 * nie sú peniaze, to je súčet minulých tokov. Číslo vyzeralo ako zostatok,
 * a zostatok to nebol; vypočítať si teoretické peniaze a potom hádať, prečo
 * nesedia so skutočnými, nie je evidencia.
 *
 * Zostali tri skutočné čísla:
 *   • účet — konečný zostatok z NAJNOVŠIEHO výpisu z Fia (číslo od banky),
 *   • hotovosť — koľko je fyzicky v obálke; opisuje sa pri uzávierke,
 *   • bitcoin — prepočítaný kurzom z druhej appky.
 * Od 2. 11. 2026 aj rezervný účet, ak na ňom niečo je: bez neho „Firma má spolu"
 * nesedelo s dlaždicou Rezerva o to, čo sa už odložilo.
 */
export function KamOdisliCard({ rezervnyUcet = 0 }: { rezervnyUcet?: number }) {
  const [res, setRes] = useState<BtcReserve | null>(null);
  const [fio, setFio] = useState<FioZostatok | null>(null);
  const [stav, setStav] = useState<StavPenazi | null>(null);
  const [uprava, setUprava] = useState<"" | "hotovost" | "ucet">("");
  /** Sťahovanie zostatku z Fia — „pracujem" a prípadná hláška od banky. */
  const [tahamUcet, setTahamUcet] = useState(false);
  const [chybaUctu, setChybaUctu] = useState("");
  const [hotTxt, setHotTxt] = useState("");
  /**
   * Ku ktorému dňu hotovosť platí (Jerry, 8. 10. 2026: „tu by zas mala byť
   * možnosť nastaviť dátum, ku ktorému evidujeme tú hotovosť").
   *
   * Predvolene dnešok — obálka sa počíta v ten deň, keď sa do nej pozrieš.
   * Lenže uzávierka sa robí od 1. dňa nového mesiaca a vtedy to číslo
   * patrí ku koncu MINULÉHO mesiaca; bez dátumu by sa september zapísal
   * ako októbrový stav.
   */
  const [hotDatum, setHotDatum] = useState(dnesPraha());
  const [fioTxt, setFioTxt] = useState("");
  const [fioDatum, setFioDatum] = useState("");

  useEffect(() => { fetchBtcReserve().then(setRes); }, []);
  useEffect(() => {
    void fetchVzasSettings().then((st) => {
      const f = st["fio_zostatok"] as FioZostatok | undefined;
      if (f && typeof f.suma === "number") { setFio(f); setFioTxt(String(f.suma)); setFioDatum(f.datum); }
      else {
        // Prvá verzia karty ukladala účet spolu s hotovosťou do `stav_penazi`.
        // Kto si ho vtedy zapísal, nemá oň prísť len preto, že sa presťahoval
        // do vlastného kľúča.
        const stary = st["stav_penazi"] as { fio?: number; datum?: string } | undefined;
        if (stary && typeof stary.fio === "number" && stary.fio > 0) {
          const v: FioZostatok = { suma: stary.fio, datum: stary.datum || dnesPraha(), rucne: true };
          setFio(v); setFioTxt(String(v.suma)); setFioDatum(v.datum);
        }
      }
      const v = st["stav_penazi"] as StavPenazi | undefined;
      if (v && typeof v.hotovost === "number") { setStav(v); setHotTxt(String(v.hotovost)); }
    });
  }, []);

  const cislo = (t: string) => Math.round(Number(t.replace(/\s/g, "").replace(",", ".")) || 0);

  // Z týchto dvoch čísel žije rezerva — dlaždica na Kokpite aj Jarvis. Tichý
  // neúspech tu znamená, že runway sa počíta zo starého zostatku a nikto to
  // nevie; preto sa výsledok číta a neúspech vracia obrazovku späť.
  const ulozHotovost = async () => {
    // Stav hotovosti zhasína krok uzávierky aj dlaždicu Rezerva — obe si ho
    // čítali raz pri štarte (kontrola 24. 9. 2026).
    const predtym = stav;
    const v: StavPenazi = { hotovost: cislo(hotTxt), datum: hotDatum || dnesPraha() };
    setStav(v);
    setUprava("");
    const ok = await saveVzasSetting("stav_penazi", v);
    oznam("peniaze");
    if (!ok) { setStav(predtym); setUprava("hotovost"); }
  };

  // Účet sa dopĺňa sám z hlavičky výpisu, ale len pri BUDÚCICH importoch —
  // staršie výpisy sa nahrali ešte pred tým, než to appka vedela čítať. Aby
  // človek nemusel čakať na ďalší mesiac, dá sa zostatok opísať aj ručne;
  // najbližší import ho prepíše číslom od banky.
  const ulozUcet = async () => {
    const predtym = fio;
    const v: FioZostatok = {
      suma: cislo(fioTxt),
      datum: fioDatum || dnesPraha(),
      rucne: true,
    };
    setFio(v);
    setUprava("");
    const ok = await saveVzasSetting("fio_zostatok", v);
    if (!ok) { setFio(predtym); setUprava("ucet"); }
  };

  /**
   * ÚČET SA STIAHNE Z FIA, NEOPISUJE SA (Jerry, 8. 10. 2026: „pri stave
   * hotovosti by malo «prepísať účet» nahradiť «stiahnuť z Fia»").
   *
   * Dovtedy sa číslo opisovalo z internetbankingu a inak čakalo na
   * najbližší import výpisu — teda na koniec mesiaca. Banka ho vie povedať
   * kedykoľvek; ručné prepísanie zostáva ako záloha, keď API nejde.
   */
  const stiahniUcet = async () => {
    setTahamUcet(true); setChybaUctu("");
    const j = await fetch("/api/fio", {
      method: "POST", credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "zostatok" }),
    }).then((r) => r.json()).catch(() => ({ ok: false, chyba: "Na banku sa nepodarilo pripojiť." }));
    setTahamUcet(false);
    if (!j?.ok) { setChybaUctu(String(j?.chyba || "Zostatok sa nepodarilo stiahnuť.")); return; }
    const v: FioZostatok = { suma: Number(j.suma) || 0, datum: String(j.datum), rucne: false };
    setFio(v); setFioTxt(String(v.suma)); setFioDatum(v.datum);
    oznam("peniaze");
  };

  const btc = res?.czk ?? 0;
  const naUcte = fio?.suma ?? 0;
  const hotovost = stav?.hotovost ?? 0;
  const spolu = naUcte + hotovost + btc + rezervnyUcet;
  const staryFio = fio ? (Date.now() - Date.parse(fio.datum)) / 86400000 : 0;
  const staraHotovost = stav ? (Date.now() - Date.parse(stav.datum)) / 86400000 : 0;

  const riadok = (label: string, val: number, farba: string, info: string, poznamka?: string) => (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "9px 0", borderBottom: `1px solid ${mix(C.border, 55)}` }}>
      <span style={{ fontSize: 12.5, color: C.textMuted }}>
        <Info text={info} label={label} />
        {poznamka && <span style={{ color: C.textDim, fontSize: 11, marginLeft: 6 }}>{poznamka}</span>}
      </span>
      <b style={{ fontSize: 14, color: farba, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{fmtCZK(val)}</b>
    </div>
  );

  return (
    <Card>
      <H3>
        <Info
          text="Skutočné čísla, nič dopočítané. Účet je konečný zostatok z najnovšieho výpisu z Fia — číslo od banky, nie súčet pohybov. Hotovosť sa opisuje z obálky pri uzávierke. Bitcoin sa prepočítava kurzom sám. Predtým tu bol teoretický rozklad („prevádzkový prebytok“, „vklad od Jarka“), ktorý vyzeral ako zostatok, ale zostatok to nebol — tie peniaze dávno nie sú."
          label="Kde tie peniaze sú"
        />
      </H3>

      <div style={{ marginTop: 4 }}>
        {riadok(
          "Na účte Fio", naUcte, fio ? C.text : C.textDim,
          "Konečný zostatok podľa banky. Tlačidlo „Stiahnuť z Fia“ sa jej naň spýta rovno (cez obdobie, takže to neposúva zarážku pre import pohybov); doplní sa aj sám pri importe výpisu.",
          fio ? `k ${fmtDMY(fio.datum)}${fio.rucne ? " · ručne" : " · z výpisu"}` : "zatiaľ nezapísané",
        )}
        {riadok(
          "Hotovosť", hotovost, stav ? C.text : C.textDim,
          "Koľko je fyzicky v obálke. Zošit hovorí, čo cez ňu pretieklo; toto hovorí, čo v nej zostalo. Zapisuje sa raz za mesiac pri uzávierke.",
          stav ? `k ${fmtDMY(stav.datum)}` : "zatiaľ nezapísané",
        )}
        {riadok(
          "V bitcoine", btc, C.orange,
          "Hodnota bitcoinovej rezervy podľa aktuálneho kurzu, načítaná z BTC appky. Prepočítava sa sama.",
          "aktuálny kurz",
        )}
        {rezervnyUcet > 0 && riadok(
          "Rezervný účet", rezervnyUcet, C.text,
          "Súčet prevodov z hlavného účtu na rezervný účet PSB (5 % z platieb klientov).",
          "súčet prevodov",
        )}
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "12px 0 2px", borderTop: `2px solid ${mix(C.accent, 45)}`, marginTop: 4 }}>
        <span style={{ fontSize: 13.5, fontWeight: 700, color: C.text }}>Firma má spolu</span>
        <b style={{ fontSize: 19, color: C.accentLight, fontVariantNumeric: "tabular-nums" }}>{fmtCZK(spolu)}</b>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12, flexWrap: "wrap" }}>
        {uprava === "hotovost" ? (
          <>
            <label style={{ fontSize: 11.5, color: C.textMuted }}>
              Hotovosť v obálke (Kč)
              <input value={hotTxt} onChange={(e) => setHotTxt(e.target.value)} inputMode="numeric"
                style={{ ...S.input, display: "block", marginTop: 4, width: 130 }} />
            </label>
            <label style={{ fontSize: 11.5, color: C.textMuted }}>
              Ku dňu
              <input type="date" value={hotDatum} onChange={(e) => setHotDatum(e.target.value)} max={dnesPraha()}
                style={{ ...S.input, display: "block", marginTop: 4, width: 150, colorScheme: "dark" }} />
            </label>
            <button onClick={() => void ulozHotovost()} style={{ padding: "7px 15px", borderRadius: 8, fontSize: 12.5, fontWeight: 600, cursor: "pointer", border: `1px solid ${mix(C.green, 55)}`, background: mix(C.green, 13), color: C.green }}>
              Uložiť
            </button>
            <button onClick={() => setUprava("")} style={{ background: "none", border: "none", color: C.textDim, fontSize: 12, cursor: "pointer" }}>Zrušiť</button>
          </>
        ) : uprava === "ucet" ? (
          <>
            <label style={{ fontSize: 11.5, color: C.textMuted }}>
              Zostatok na účte (Kč)
              <input value={fioTxt} onChange={(e) => setFioTxt(e.target.value)} inputMode="numeric"
                style={{ ...S.input, display: "block", marginTop: 4, width: 140 }} />
            </label>
            <label style={{ fontSize: 11.5, color: C.textMuted }}>
              Ku dňu
              <input type="date" value={fioDatum} onChange={(e) => setFioDatum(e.target.value)}
                style={{ ...S.input, display: "block", marginTop: 4, width: 150, colorScheme: "dark" }} />
            </label>
            <button onClick={() => void ulozUcet()} style={{ padding: "7px 15px", borderRadius: 8, fontSize: 12.5, fontWeight: 600, cursor: "pointer", border: `1px solid ${mix(C.green, 55)}`, background: mix(C.green, 13), color: C.green }}>
              Uložiť
            </button>
            <button onClick={() => setUprava("")} style={{ background: "none", border: "none", color: C.textDim, fontSize: 12, cursor: "pointer" }}>Zrušiť</button>
          </>
        ) : (
          <>
            <button onClick={() => void stiahniUcet()} disabled={tahamUcet}
              title="Spýta sa banky na dnešný zostatok a zapíše ho k dnešnému dňu"
              style={{ background: mix(C.accent, 12), border: `1px solid ${mix(C.accent, 50)}`, borderRadius: 7, padding: "4px 12px", color: C.accentLight, fontSize: 12, cursor: tahamUcet ? "default" : "pointer", fontFamily: "inherit" }}>
              {tahamUcet ? "sťahujem…" : "Stiahnuť z Fia"}
            </button>
            <button onClick={() => { setHotDatum(dnesPraha()); setUprava("hotovost"); }}
              title="Číslo z obálky a deň, ku ktorému platí"
              style={{ background: "none", border: `1px solid ${mix(C.accent, 40)}`, borderRadius: 7, padding: "4px 12px", color: C.accentLight, fontSize: 12, cursor: "pointer" }}>
              {stav ? "Prepísať hotovosť" : "Zapísať hotovosť"}
            </button>
            <button onClick={() => setUprava("ucet")}
              title="Keď banka nejde — číslo z internetbankingu"
              style={{ background: "none", border: "none", color: C.textDim, fontSize: 11.5, cursor: "pointer", fontFamily: "inherit", textDecoration: "underline" }}>
              účet ručne
            </button>
          </>
        )}
        {/* Zastarané číslo je horšie než chýbajúce: tvári sa ako stav a nie je ním. */}
        {fio && staryFio > 40 && (
          <span style={{ fontSize: 11.5, color: C.orange }}>Výpis z Fia je starší než mesiac — nahraj nový.</span>
        )}
        {stav && staraHotovost > 40 && (
          <span style={{ fontSize: 11.5, color: C.orange }}>Hotovosť je zapísaná pred viac než mesiacom.</span>
        )}
        {chybaUctu && <span style={{ fontSize: 11.5, color: C.red, flexBasis: "100%" }}>{chybaUctu}</span>}
        <span style={{ fontSize: 11.5, color: C.textDim, flex: 1, minWidth: 200 }}>
          Účet si appka vypýta od banky; pri hotovosti si vyberieš deň, ku ktorému platí.
        </span>
      </div>
    </Card>
  );
}

// ── Rezerva ──────────────────────────────────────────────────────────────────
// Rozklik dlaždice Rezerva: to isté číslo a pod ním, z čoho je. Do 2. 11. 2026
// tu bol len bitcoin delený break-evenom zvoleného obdobia (1,6 mes. proti 1,8).
// Filter obdobia sa rezervy netýka: je to stav dnes, nie súčet za obdobie.
function ReserveCard({ data }: { data: PSBData }) {
  const { rezerva, btc: res, btcStav: stav, ucet, hotovost, rezervnyUcet } = useRezerva(data.rezervaPrevody);
  const mesiace = rezerva.mesiace;
  const chyba = chybaDoCiela(rezerva);
  const goalPct = res?.goalSats ? (res.sats / res.goalSats) * 100 : null;
  const zlozky = [
    ucet ? `účet ${fmtCZK(ucet.suma)}` : "",
    hotovost ? `hotovosť ${fmtCZK(hotovost.suma)}` : "",
    res ? `bitcoin ${fmtCZK(res.czk ?? 0)}` : "",
    rezervnyUcet > 0 ? `rezervný účet ${fmtCZK(rezervnyUcet)}` : "",
  ].filter(Boolean).join(" + ");

  return (
    <Card>
      <H3><Info text="Koľko mesiacov by firma ustála bez jedinej tržby. To isté číslo ako dlaždica Rezerva a Jarvis: všetko, čo firma má, delené priemerným break-evenom za posledných 6 uzavretých mesiacov (vrátane nárokov na výplaty). Filter obdobia ho nemení, je to stav dnes. Nie je to príjem ani náklad, preto nie je v P&L." label="Rezerva" /></H3>
      {stav === "load" && <div style={{ fontSize: 12.5, color: C.textDim }}>Načítavam z BTC appky…</div>}
      {stav === "err" && <Empty>BTC appka je nedostupná — skús to o chvíľu.</Empty>}
      {stav === "ok" && res && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
            <StatCard value={mesiace === null ? "—" : `${mesiace.toFixed(1).replace(".", ",")} mes.`} label={<Info text={`Pri priemernom break-evene ${fmtCZK(rezerva.bePriem ?? 0)}/mes. Väčšina je v bitcoine, takže pri poklese kurzu číslo klesne.`} label="Mesiacov prevádzky" />} color={mesiace !== null && mesiace >= CIEL_MESIACOV ? C.green : mesiace !== null && mesiace >= 1 ? C.orange : C.red} />
            <StatCard value={fmtCZK(rezerva.majetok ?? 0)} label={<Info text="Účet, hotovosť, bitcoin a rezervný účet spolu." label="Hodnota rezervy" />} color={C.orange} />
            {chyba !== null && chyba > 0 && <StatCard value={fmtCZK(chyba)} label={`Chýba do ${CIEL_MESIACOV} mesiacov`} color={C.textMuted} />}
            {goalPct != null && (
              <StatCard value={`${Math.round(goalPct)} %`} label={<Info text={`Cieľ z BTC appky: ${(res.goalSats ?? 0).toLocaleString("sk-SK")} sats. Máš ${res.sats.toLocaleString("sk-SK")} sats pri kurze ${fmtCZK(res.rateCzkPerBtc ?? 0)} / BTC.`} label="Cieľ v satoshi" />} color={C.blue} />
            )}
          </div>
          <div style={{ fontSize: 11, color: C.textDim, marginTop: 8 }}>
            {zlozky} · delené break-evenom {fmtCZK(rezerva.bePriem ?? 0)} / mes. (Ø 6 uzavretých mesiacov)
          </div>
          <div style={{ fontSize: 11, color: C.textDim, marginTop: 3 }}>
            Kurz aktualizovaný {res.rateUpdatedAt ? new Date(res.rateUpdatedAt).toLocaleString("sk-SK") : "—"} · zdroj: appka PSB Bitcoin
          </div>
        </>
      )}
    </Card>
  );
}

function JarekTab() {
  const [kanalyOpen, setKanalyOpen] = useState(false);
  const jk = jarekCalc();
  const stav = jk.stav;
  const last = stav[stav.length - 1];
  // Payoff estimate at the current pace = average monthly repayment across the
  // tracked months (months with no payment count as 0 — that IS the real pace).
  // The yearly 20 % discount is part of the ledger, so this already carries it.
  const pace = avg(jk.splatkySpolu);
  // Three honest paces: the whole period, the last 3 months, and cash only —
  // almost half of "repayment" is Sofia's forgone revenue, which is never money.
  const cashVals = (JAREK_SPLATKY as Record<string, Vals>)["Fix splátka (P&L náklad)"] ?? [];
  const sofiaVals = (JAREK_SPLATKY as Record<string, Vals>)["Sofia (vzdaná tržba)"] ?? [];
  const zlavaVals = (JAREK_SPLATKY as Record<string, Vals>)["20 % zľava ročné"] ?? [];
  const nonCash = vSum(jk.splatkySpolu) - vSum(cashVals);
  const paceRecent = avg(jk.splatkySpolu.slice(-3));
  const paceCash = avg(cashVals);
  const paceSofia = avg(sofiaVals);
  // The 20 % discount repeats every year when Jarek renews, so it belongs in a
  // forward-looking pace — but spread over twelve months, not left sitting in
  // whichever month it happened to land in.
  const vkladySpolu = vSum(jk.vklady);
  const MN = ["jan", "feb", "mar", "apr", "máj", "jún", "júl", "aug", "sep", "okt", "nov", "dec"];
  const monthName = (add: number) => {
    const d = new Date(2026, 5, 1);
    d.setMonth(d.getMonth() + add);
    return `${MN[d.getMonth()]} ${d.getFullYear()}`;
  };
  const mesiacovOpak = pace > 0 ? Math.ceil(Math.abs(last) / pace) : null;
  const scenarios = [
    { label: "Tempo, ktoré sa opakuje", p: pace },
    { label: "Posledné 3 mesiace", p: paceRecent },
    { label: "Bez ročných zliav (len hotovosť a Sofia)", p: avg(jk.splatkySpolu.map((v, i) => v - zlavaVals[i])) },
  ].map((s) => ({ ...s, m: s.p > 0 ? Math.ceil(Math.abs(last) / s.p) : null }));
  const cell = { textAlign: "right" as const, padding: "5px 8px", fontSize: 12, fontVariantNumeric: "tabular-nums" as const, whiteSpace: "nowrap" as const };

  return (
    <>
      <Card>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
          <StatCard value={fmtCZK(last)} label="Stav dlhu k jún 26" color={C.red} />
          <StatCard value={fmtCZK(vkladySpolu)} label={<Info text="Koľko do firmy vložil. Prvá suma (jan 2025) je zostatok prenesený z roku 2024, druhá (300 000 Kč, feb 2025) je reálny druhý vklad." label="Vklady spolu" />} color={C.orange} />
          <StatCard value={fmtCZK(pace)} label={<Info text={`Skladba: ${fmtCZK(paceCash)}/mes v hotovosti + ${fmtCZK(paceSofia)}/mes cez Sofiu (odtrénované, nefakturované) + 20 % zľava pri každoročnej obnove členstva. Nehotovostná časť je ${fmtCZK(nonCash)} za obdobie (${((nonCash / vSum(jk.splatkySpolu)) * 100).toFixed(0)} %) — dlh reálne klesá, len z toho nepríde hotovosť.`} label="Ø splátka / mes." />} color={C.green} />
          <StatCard
            value={mesiacovOpak != null ? `${monthName(mesiacovOpak)} · ${mesiacovOpak} mes.` : "—"}
            label={<Info text="Odhadované splatenie pri doterajšom tempe, vrátane mesiacov bez splátky aj ročnej zľavy pri obnove. Nezohľadňuje nové vklady ani zmenu splátky." label="Predpokladané splatenie" />}
            color={C.blue}
          />
        </div>
        <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 10 }}>
          {scenarios.map((s) => (
            <div key={s.label} style={{ background: mix(C.blue, 8), border: `1px solid ${C.border}`, borderRadius: 10, padding: "10px 13px" }}>
              <div style={{ fontSize: 11, color: C.textMuted }}>{s.label}</div>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: C.text, marginTop: 3, fontVariantNumeric: "tabular-nums" }}>
                {s.m != null ? `${monthName(s.m)} · ${s.m} mes.` : "nespláca sa"}
              </div>
              <div style={{ fontSize: 11, color: C.textDim, marginTop: 2 }}>{fmtCZK(s.p)} / mes.</div>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <H3><Info text="Zostatok dlhu voči externému investorovi. Krivka klesá, ako sa dlh spláca — čím nižšie, tým lepšie." label="Vývoj dlhu v čase" /></H3>
        <LineChart
          data={MONTHS.map((m, i) => ({ label: m, values: [Math.abs(stav[i])] }))}
          series={[{ name: "Zostatok dlhu", color: C.red }]}
          height={220}
          fmt={(n) => `${Math.round(n / 1000)}k`}
          autoY
          alignEnd
        />
        <div style={{ fontSize: 11, color: C.textDim, marginTop: 6 }}>
          Od nuly k 1.1.2025: vklady {fmtCZK(vkladySpolu)} (z toho {fmtCZK(jk.vklady[0])} je zostatok z 2024) · splatené {fmtCZK(vSum(jk.splatkySpolu))} · k 1.1.2026 kontrolný bod {fmtCZK(DEBT_CHECKPOINT_2026.jarek)}, sedí.
        </div>
      </Card>

      <Card>
        <H3><Info text="Fix splátka je zároveň náklad v P&L aj zníženie dlhu. „Sofia“ a 20 % zľava z ročného nie sú bankové platby — sú to len dlhové operácie (vzdaná tržba). Vklad dlh naopak zvyšuje." label="Kanály splácania" /></H3>
        <ScrollX>
          <table style={{ ...tableStyle, minWidth: 660 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                <th style={{ textAlign: "left", padding: "6px 8px", fontSize: 11, color: C.textMuted, minWidth: 180, ...sticky(), zIndex: 2 }} />
                {MONTHS.map((m) => <th key={m} style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600 }}>{m}</th>)}
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderLeft: `1px solid ${C.border}` }}>Spolu</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ ...S.td, fontSize: 12, fontWeight: 600, color: C.text, ...sticky() }}>
                  Splátka spolu
                  <button onClick={() => setKanalyOpen(!kanalyOpen)}
                    style={{ marginLeft: 8, padding: "1px 8px", borderRadius: 6, border: `1px solid ${kanalyOpen ? C.accent : C.border}`, background: kanalyOpen ? C.accentBg : "transparent", color: kanalyOpen ? C.accentLight : C.textDim, fontSize: 10, cursor: "pointer", whiteSpace: "nowrap" }}>
                    {kanalyOpen ? "▼ detail" : "▶ detail"}
                  </button>
                </td>
                {jk.splatkySpolu.map((v, i) => <td key={i} style={{ ...cell, color: C.green, fontWeight: 600 }}>{money(v)}</td>)}
                <td style={{ ...cell, color: C.green, fontWeight: 600, borderLeft: `1px solid ${C.border}` }}>{money(vSum(jk.splatkySpolu))}</td>
              </tr>
              {kanalyOpen && Object.entries(JAREK_SPLATKY).map(([k, vals]) => (
                <tr key={k}>
                  <td style={{ ...S.td, fontSize: 11, color: C.textMuted, paddingLeft: 26, ...sticky() }}>{k}</td>
                  {vals.map((v, i) => <td key={i} style={{ ...cell, fontSize: 11, color: v > 0 ? C.textMuted : C.textDim }}>{money(v)}</td>)}
                  <td style={{ ...cell, fontSize: 11, color: C.textDim, borderLeft: `1px solid ${C.border}` }}>{money(vSum(vals))}</td>
                </tr>
              ))}
              <tr>
                <td style={{ ...S.td, fontSize: 12, color: C.orange, ...sticky() }}>Vklad (zvyšuje dlh)</td>
                {jk.vklady.map((v, i) => <td key={i} style={{ ...cell, color: v > 0 ? C.orange : C.textDim }}>{money(v)}</td>)}
                <td style={{ ...cell, color: C.orange, borderLeft: `1px solid ${C.border}` }}>{money(vkladySpolu)}</td>
              </tr>
              <tr style={{ background: mix(C.accent, 10) }}>
                <td style={{ ...S.td, fontSize: 12, fontWeight: 700, color: C.text, ...sticky(mix(C.accent, 10)) }}>Stav dlhu</td>
                {stav.map((v, i) => <td key={i} style={{ ...cell, color: C.red, fontWeight: 700 }}>{money(v)}</td>)}
                <td style={{ ...cell, borderLeft: `1px solid ${C.border}` }} />
              </tr>
            </tbody>
          </table>
        </ScrollX>
      </Card>
    </>
  );
}

// ── Kvartálne výsledky ───────────────────────────────────────────────────────
function KvartalneTab({ data, clients }: { data: PSBData; clients: Record<string, ClientAgg> }) {
  const p = pnlCalc();
  const [openQ, setOpenQ] = useState<string | null>(null);
  const quarters = QUARTERS;
  const agg = (idx: number[]) => {
    const prijmy = vSum(pick(p.prijmy, idx));
    const fix = vSum(pick(p.fixneTotal, idx));
    const varN = vSum(pick(p.varTotal, idx));
    const vypl = vSum(pick(p.vyplatySpolu, idx));
    const naklady = fix + varN + vypl;
    const zisk = prijmy - naklady;
    return { prijmy, fix, varN, vypl, naklady, zisk, marza: prijmy > 0 ? (zisk / prijmy) * 100 : 0 };
  };
  // Prevádzkové čísla ku kvartálom — hodiny, sedenia, noví klienti. P&L
  // hovorí o peniazoch, ale kvartál sa nedá vyhodnotiť bez toho, koľko práce
  // za ním stálo a či rástla základňa (Jerryho požiadavka 2026-08-07).
  const prevadzka = (idx: number[]) => {
    const mesiaceQ = new Set(idx.map((i) => VZAS_MONTHS[i]));
    let hodiny = 0, hodinyJ = 0, hodinyT = 0, sedenia = 0;
    for (const sx of data.sessions) {
      if (!mesiaceQ.has(sx.date.slice(0, 7))) continue;
      const h = sx.duration / 60;
      hodiny += h; sedenia++;
      if (sx.sessionTrainer === "Jerry") hodinyJ += h;
      else if (sx.sessionTrainer === "Terezka") hodinyT += h;
    }
    const novi = Object.values(clients).filter((c) => c.firstSession && mesiaceQ.has(c.firstSession.slice(0, 7))).length;
    return { hodiny, hodinyJ, hodinyT, sedenia, novi };
  };
  const a = quarters.map((q) => ({ ...q, ...agg(q.idx), ...prevadzka(q.idx) }));

  // Neúplný kvartál sa v grafoch označí — tri stĺpce, z ktorých jeden má za
  // sebou len mesiac, nie sú porovnanie ale pasca (kotva-dat pravidlo).
  const poslednyIdx = poslednyMesiacSDatami();
  const qLabel = (q: (typeof a)[0]) => q.idx[q.idx.length - 1] > poslednyIdx ? `${q.label} *` : q.label;
  const cur = a[a.length - 1];
  const prev = a[a.length - 2];
  const d = { prijmy: pct(cur.prijmy, prev.prijmy), naklady: pct(cur.naklady, prev.naklady), zisk: pct(cur.zisk, prev.zisk), marza: cur.marza - prev.marza };
  // Like for like: the same six months a year apart, plus the full 2025 for context.
  // POZOR: YEAR_IDX["2026"] rastie s kalendárom — keď júl dostal dáta z Fia,
  // "H1" by ticho zhltol siedmy mesiac a porovnanie by klamalo. Preto natvrdo
  // prvých šesť mesiacov roka, nie celý ročný index.
  const h1_25 = agg([0, 1, 2, 3, 4, 5]);
  const h1_26 = agg(YEAR_IDX["2026"].slice(0, 6));
  const rok25 = agg(YEAR_IDX["2025"]);
  const cell = { textAlign: "right" as const, padding: "8px 10px", fontSize: 13, fontVariantNumeric: "tabular-nums" as const, whiteSpace: "nowrap" as const };
  const sub = { ...cell, fontSize: 11, color: C.textDim, padding: "4px 10px" };

  const grafy: { nazov: string; farba: string; hodnota: (q: (typeof a)[0]) => number; fmt: (n: number) => string; info: string }[] = [
    { nazov: "Tržby", farba: C.green, hodnota: (q) => q.prijmy, fmt: (n: number) => `${Math.round(n / 1000)}k`, info: "Príjmy za kvartál. Sezónnosť, ktorú mesačný graf rozdrobí — leto a Vianoce vidno tu." },
    { nazov: "Hrubý zisk", farba: C.accent, hodnota: (q) => q.zisk, fmt: (n: number) => `${Math.round(n / 1000)}k`, info: "Čo z kvartálu zostalo po všetkých nákladoch vrátane výplat. Tržby bez tohto riadku nehovoria nič." },
    { nazov: "Odrobené hodiny", farba: C.blue, hodnota: (q) => q.hodiny, fmt: (n) => `${Math.round(n)}h`, info: "Koľko práce za kvartálom stálo. Zisk, ktorý rastie rýchlejšie než hodiny, je zdravý rast; zisk rastúci len s hodinami je len viac driny." },
    { nazov: "Noví klienti", farba: C.orange, hodnota: (q) => q.novi, fmt: (n) => String(Math.round(n)), info: "Kto mal v kvartáli prvé sedenie. Základňa, z ktorej budú tržby o kvartál-dva." },
  ];

  return (
    <>
      {/* Kvartál v grafoch — štyri pohľady vedľa seba. Číslo v tabuľke povie
          stav, stĺpce vedľa seba povedia príbeh. */}
      <Card>
        <H3><Info text="Kvartálne trendy. Hviezdička = kvartál ešte nie je celý (obsahuje len uzavreté mesiace) — neporovnávaj ho s hotovými." label="Kvartály v grafoch" /></H3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16, marginTop: 8 }}>
          {grafy.map((g) => (
            <div key={g.nazov}>
              <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 5 }}>
                <Info text={g.info} label={g.nazov} />
              </div>
              <ValueBars data={a.map((q) => ({ label: qLabel(q), value: g.hodnota(q) }))} color={g.farba} fmt={g.fmt} height={130} alignEnd />
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 10, fontSize: 11.5, color: C.textMuted }}>
          <span>Bežiaci kvartál: <b style={{ color: C.text }}>{Math.round(cur.hodiny)} h</b> (Jerry {Math.round(cur.hodinyJ)} · Terezka {Math.round(cur.hodinyT)})</span>
          <span><b style={{ color: C.text }}>{cur.sedenia}</b> sedení</span>
          <span><b style={{ color: C.text }}>{cur.novi}</b> {Sk.tvar(cur.novi, "nový klient", "noví klienti", "nových klientov")}</span>
          <span>tržba na hodinu: <b style={{ color: C.text }}>{cur.hodiny > 0 ? fmtCZK(Math.round(cur.prijmy / cur.hodiny)) : "—"}</b></span>
        </div>
      </Card>

      <Card>
        <H3><Info text="Rovnakých šesť mesiacov o rok neskôr — jediné poctivé porovnanie, keď z 2026 zatiaľ existuje len polrok. Celý rok 2025 je vedľa pre kontext." label="H1 2025 vs H1 2026" /></H3>
        <ScrollX>
          <table style={{ ...tableStyle, minWidth: 520 }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${mix(C.accent, 35)}` }}>
                <th style={{ textAlign: "left", padding: "8px 10px", fontSize: 11, color: C.textMuted, fontWeight: 600, minWidth: 150 }}>Položka</th>
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600 }}>H1 2025</th>
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600 }}>H1 2026</th>
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderLeft: `1px solid ${C.border}` }}>Zmena</th>
                <th style={{ ...cell, fontSize: 11, color: C.textDim, fontWeight: 600, borderLeft: `1px solid ${C.border}` }}>Celý 2025</th>
              </tr>
            </thead>
            <tbody>
              {([
                { l: "Tržby", k: "prijmy" as const, col: C.green },
                { l: "Náklady", k: "naklady" as const, col: C.red },
                { l: "Zisk", k: "zisk" as const, col: undefined },
              ]).map((row) => {
                const ch = pct(h1_26[row.k], h1_25[row.k]);
                return (
                  <tr key={row.l}>
                    <td style={{ ...S.td, fontSize: 13, color: C.text, fontWeight: row.k === "zisk" ? 700 : 400 }}>{row.l}</td>
                    <td style={{ ...cell, color: row.col ?? signColor(h1_25[row.k]) }}>{money(h1_25[row.k])}</td>
                    <td style={{ ...cell, color: row.col ?? signColor(h1_26[row.k]), fontWeight: row.k === "zisk" ? 700 : 400 }}>{money(h1_26[row.k])}</td>
                    <td style={{ ...cell, color: signColor((ch ?? 0) * (row.k === "naklady" ? -1 : 1)), borderLeft: `1px solid ${C.border}` }}>{pctStr(ch)}</td>
                    <td style={{ ...cell, fontSize: 12, color: C.textDim, borderLeft: `1px solid ${C.border}` }}>{money(rok25[row.k])}</td>
                  </tr>
                );
              })}
              <tr>
                <td style={{ ...S.td, fontSize: 12, color: C.textMuted }}>Marža</td>
                <td style={{ ...cell, fontSize: 12, color: h1_25.marza >= 0 ? C.orange : C.red }}>{h1_25.marza.toFixed(1).replace(".", ",")} %</td>
                <td style={{ ...cell, fontSize: 12, color: h1_26.marza >= VZAS_TARGETS.marzaPct ? C.green : h1_26.marza >= 0 ? C.orange : C.red }}>{h1_26.marza.toFixed(1).replace(".", ",")} %</td>
                <td style={{ ...cell, fontSize: 12, color: signColor(h1_26.marza - h1_25.marza), borderLeft: `1px solid ${C.border}` }}>
                  {h1_26.marza > h1_25.marza ? "▲" : "▼"} {Math.abs(h1_26.marza - h1_25.marza).toFixed(1).replace(".", ",")} b.p.
                </td>
                <td style={{ ...cell, fontSize: 12, color: C.textDim, borderLeft: `1px solid ${C.border}` }}>{rok25.marza.toFixed(1).replace(".", ",")} %</td>
              </tr>
            </tbody>
          </table>
        </ScrollX>
        <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 10, lineHeight: 1.55 }}>
          Za celý rok 2025 firma zarobila {money(rok25.zisk)}. Za prvý polrok 2026 je to {money(h1_26.zisk)} —
          <b> za polovicu času viac než za celý predchádzajúci rok</b>. Zdroj rozdielu nie sú tržby (tie rástli o {pctStr(pct(h1_26.prijmy, h1_25.prijmy))}), ale mzdový model.
        </div>
      </Card>

      <Card>
        <H3><Info text="Klikni na riadok Náklady — rozbalí sa na fixné, variabilné a výplaty. Stĺpec Zmena porovnáva posledný kvartál s predchádzajúcim." label="Kvartálne porovnanie" /></H3>
        <ScrollX>
          <table style={{ ...tableStyle, minWidth: 520 }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${mix(C.accent, 35)}` }}>
                <th style={{ textAlign: "left", padding: "8px 10px", fontSize: 11, color: C.textMuted, fontWeight: 600, minWidth: 150 }}>Položka</th>
                {/* qLabel — hviezdička na neúplnom kvartáli platí aj tu, nie len v grafoch. */}
                {a.map((q) => <th key={q.id} style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600 }}>{qLabel(q)}</th>)}
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderLeft: `1px solid ${C.border}` }}>Zmena</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ ...S.td, fontSize: 13, color: C.text }}>Tržby</td>
                {a.map((q) => <td key={q.id} style={{ ...cell, color: C.green }}>{money(q.prijmy)}</td>)}
                <td style={{ ...cell, color: signColor(d.prijmy ?? 0), borderLeft: `1px solid ${C.border}` }}>{pctStr(d.prijmy)}</td>
              </tr>
              <tr onClick={() => setOpenQ(openQ === "n" ? null : "n")} style={{ cursor: "pointer", background: mix(C.accent, 6) }}>
                <td style={{ ...S.td, fontSize: 13, color: C.text }}>
                  <span style={{ display: "inline-block", width: 15, color: C.textDim, fontSize: 9 }}>{openQ === "n" ? "▼" : "▶"}</span>Náklady
                </td>
                {a.map((q) => <td key={q.id} style={{ ...cell, color: C.red }}>{money(q.naklady)}</td>)}
                <td style={{ ...cell, color: signColor(-(d.naklady ?? 0)), borderLeft: `1px solid ${C.border}` }}>{pctStr(d.naklady)}</td>
              </tr>
              {openQ === "n" && (["fix", "varN", "vypl"] as const).map((k) => (
                <tr key={k}>
                  <td style={{ ...S.td, fontSize: 11, color: C.textDim, paddingLeft: 34 }}>{k === "fix" ? "Fixné náklady" : k === "varN" ? "Variabilné náklady" : "Výplaty"}</td>
                  {a.map((q) => <td key={q.id} style={sub}>{money(q[k])}</td>)}
                  <td style={{ ...sub, borderLeft: `1px solid ${C.border}` }}>{pctStr(pct(cur[k], prev[k]))}</td>
                </tr>
              ))}
              <tr style={{ background: mix(C.accent, 12), borderTop: `2px solid ${mix(C.accent, 45)}` }}>
                <td style={{ ...S.td, fontSize: 14, fontWeight: 700, color: C.text }}>Zisk</td>
                {a.map((q) => <td key={q.id} style={{ ...cell, fontWeight: 700, color: signColor(q.zisk) }}>{money(q.zisk)}</td>)}
                <td style={{ ...cell, fontWeight: 700, color: signColor(d.zisk ?? 0), borderLeft: `1px solid ${C.border}` }}>{pctStr(d.zisk)}</td>
              </tr>
              <tr>
                <td style={{ ...S.td, fontSize: 12, color: C.textMuted }}>Marža</td>
                {a.map((q) => <td key={q.id} style={{ ...cell, fontSize: 12, color: q.marza >= VZAS_TARGETS.marzaPct ? C.green : q.marza >= 0 ? C.orange : C.red }}>{q.marza.toFixed(1).replace(".", ",")} %</td>)}
                <td style={{ ...cell, fontSize: 12, color: signColor(d.marza), borderLeft: `1px solid ${C.border}` }}>{d.marza > 0 ? "▲" : d.marza < 0 ? "▼" : "►"} {Math.abs(d.marza).toFixed(1).replace(".", ",")} b.p.</td>
              </tr>
            </tbody>
          </table>
        </ScrollX>
      </Card>

    </>
  );
}

// Two bars per month plus the gap between them as a percentage — the number
// that actually matters is not either bar, but how far apart they are.
function GroupedBars({ data, height = 250 }: { data: { label: string; prijmy: number; naklady: number }[]; height?: number }) {
  const plotH = height - 72;
  const max = Math.max(1, ...data.flatMap((d) => [d.prijmy, d.naklady]));
  const scrollRef = useScrollEnd<HTMLDivElement>(true, data.length);
  return (
    <>
      <div ref={scrollRef} style={{ display: "flex", gap: 10, overflowX: "auto", paddingBottom: 4 }}>
        {data.map((d, i) => {
          // How much revenue exceeded cost (or fell short of it), relative to cost.
          const diff = d.naklady !== 0 ? ((d.prijmy - d.naklady) / d.naklady) * 100 : 0;
          const good = diff >= 0;
          return (
            <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: "0 0 78px" }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: good ? C.green : C.red, marginBottom: 4, whiteSpace: "nowrap" }}>
                {good ? "+" : ""}{diff.toFixed(0)} %
              </div>
              <div style={{ height: plotH, display: "flex", alignItems: "flex-end", gap: 4, width: "100%", justifyContent: "center" }}>
                {([["prijmy", C.green], ["naklady", C.red]] as const).map(([k, col]) => (
                  <div key={k} style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: "0 0 30px" }}>
                    <div style={{ fontSize: 9.5, color: C.textDim, marginBottom: 2, whiteSpace: "nowrap" }}>{Math.round(d[k] / 1000)}k</div>
                    <div title={`${d.label} · ${k === "prijmy" ? "príjmy" : "náklady"}: ${money(d[k])}`}
                      style={{ width: "100%", height: Math.max(2, (d[k] / max) * (plotH - 18)), background: col, borderRadius: "4px 4px 0 0" }} />
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 10, color: C.textDim, marginTop: 5, whiteSpace: "nowrap" }}>{d.label}</div>
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: 16, marginTop: 8, fontSize: 11.5, color: C.textMuted }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: C.green }} /> Príjmy</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: C.red }} /> Náklady</span>
        <span style={{ color: C.textDim }}>% = o koľko boli príjmy vyššie (zelené) alebo nižšie (červené) než náklady</span>
      </div>
    </>
  );
}

// ── Výhľad ───────────────────────────────────────────────────────────────────
// Costs split by how predictable they are: záväzné barely move (contracts, the
// state), voliteľné and revenue swing — so each gets the averaging it deserves,
// and the range comes from the spread of recent months rather than a guess.
function ForecastCard({ idx }: { idx: number[] }) {
  const [open, setOpen] = useState(true);
  const p = pnlCalc();
  const b = byCommitment();
  const zav = commitmentTotal(b.zavazne);
  const vol = commitmentTotal(b.volitelne);
  const nep = commitmentTotal(b.neprevadzkove);
  // The forecast reads the LAST three months of the chosen period, and the wide
  // average over that same period — so switching to 2025 forecasts 2025's
  // trajectory instead of quietly mixing it with today's.
  const win = idx.length ? idx : [];
  const m3 = (v: Vals) => avg(win.slice(-3).map((i) => v[i]));
  const mAll = (v: Vals) => avg(win.map((i) => v[i]));

  // Záväzné + výplaty are the stable core; voliteľné and tržby are the movers.
  const zavF = m3(zav);
  const volF = m3(vol);
  const vyplF = m3(p.vyplatySpolu);
  const nepF = m3(nep);
  const nakladyF = zavF + volF + vyplF + nepF;

  const trzby3 = m3(p.prijmy);
  const trzby6 = mAll(p.prijmy);
  const trzbyLo = Math.min(trzby3, trzby6);
  const trzbyHi = Math.max(trzby3, trzby6);
  const ziskStred = trzby3 - nakladyF;
  const ziskLo = trzbyLo - nakladyF;
  const ziskHi = trzbyHi - nakladyF;

  const MN = ["jan", "feb", "mar", "apr", "máj", "jún", "júl", "aug", "sep", "okt", "nov", "dec"];
  // Forecast the months that follow the END of the chosen period.
  const lastIdx = win.length ? win[win.length - 1] : VZAS_MONTHS.length - 1;
  const [ly, lm] = VZAS_MONTHS[lastIdx].split("-").map(Number);
  const nextMonths = [1, 2, 3].map((k) => {
    const d = new Date(ly, lm - 1 + k, 1);
    return `${MN[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
  });

  return (
    <Card>
      <H3 onClick={() => setOpen(!open)}>
        <span style={{ display: "inline-block", width: 15, color: C.textDim, fontSize: 9, cursor: "pointer" }}>{open ? "▼" : "▶"}</span>
        <Info text="Výhľad z histórie, nie z prianí. Náklady sa rátajú po zložkách: záväzné a výplaty sú stabilné (priemer 3 mes.), voliteľné kolíšu. Rozpätie zisku vychádza z rozdielu medzi 3- a 6-mesačným priemerom tržieb — čím sú tržby nevyrovnanejšie, tým je pásmo širšie. Nezohľadňuje sezónnosť ani jednorazové platby (napr. ročný hosting)." label="Výhľad na ďalšie 3 mesiace" />
      </H3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, margin: "12px 0 6px" }}>
        <StatCard value={fmtCZK(trzby3)} label="Očak. tržby / mes." color={C.green} />
        <StatCard value={fmtCZK(nakladyF)} label="Očak. náklady / mes." color={C.red} />
        <StatCard value={fmtCZK(ziskStred)} label="Očak. zisk / mes." color={signColor(ziskStred)} />
        <StatCard value={`${fmtCZK(ziskLo)} – ${fmtCZK(ziskHi)}`} label="Pásmo zisku" color={C.blue} />
      </div>
      {open && (<>
      <div style={{ fontSize: 11.5, color: C.textMuted, margin: "6px 0 14px", lineHeight: 1.55 }}>
        Náklady sa skladajú zo: záväzné {fmtCZK(zavF)} + voliteľné {fmtCZK(volF)} + výplaty {fmtCZK(vyplF)}
        {nepF !== 0 && <> + neprevádzkové {fmtCZK(nepF)}</>}. Za {nextMonths.join(", ")} to spolu vychádza
        na zisk <b style={{ color: signColor(ziskStred * 3) }}>{fmtCZK(ziskStred * 3)}</b>.
      </div>
      <LineChart
        data={[
          ...win.map((i) => ({ label: MONTHS[i], values: [p.prijmy[i], p.celkoveNaklady[i]] })),
          ...nextMonths.map((m) => ({ label: `${m} ⌁`, values: [trzby3, nakladyF] })),
        ]}
        series={[{ name: "Tržby", color: C.green }, { name: "Náklady", color: C.red }]}
        height={210}
        fmt={(n) => `${Math.round(n / 1000)}k`}
        autoY
        alignEnd
      />
      <div style={{ fontSize: 11, color: C.textDim, marginTop: 6 }}>Posledné tri body (⌁) sú odhad, nie skutočnosť.</div>
      </>)}
    </Card>
  );
}

const PEOPLE: PersonKey[] = ["jerry", "terezka"];

/**
 * ČO BOLO V TOMTO MESIACI INÉ — dlaždice namiesto vety na riadok (Jerry,
 * 5. 10. 2026: „trošku krajšie graficky, aby to bolo prehľadnejšie").
 * Každá položka: suma, obvyklá suma, rozdiel a pruh, ktorý ukáže pomer
 * k obvyklému. Farba hovorí, či to firme pomohlo: viac tržieb alebo menej
 * nákladov je zelené.
 */
function CoBoloIne({ devs }: { devs: ReturnType<typeof monthDeviations> }) {
  const dobre = (d: (typeof devs)[number]) => (d.group === "Príjmy" ? d.diff > 0 : d.diff < 0);
  const spolu = devs.reduce((a, d) => a + (d.group === "Príjmy" ? d.diff : -d.diff), 0);
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 9 }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: C.accent, textTransform: "uppercase", letterSpacing: 0.8 }}>Čo bolo v tomto mesiaci iné</span>
        <span style={{ fontSize: 11.5, color: C.textDim }}>
          oproti priemeru ostatných mesiacov roka · spolu na zisku{" "}
          <b style={{ color: spolu >= 0 ? C.green : C.red }}>{spolu >= 0 ? "+" : ""}{money(Math.round(spolu))}</b>
        </span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 8 }}>
        {devs.map((d) => {
          // Výplata nie je dobrá ani zlá — nižšia znamená menej odrobeného,
          // nie úsporu. Kreslí sa neutrálne.
          const f = d.group === "Výplaty" ? C.blue : dobre(d) ? C.green : C.red;
          const max = Math.max(Math.abs(d.value), Math.abs(d.typical), 1);
          return (
            <div key={d.label} style={{ background: C.surface, border: `1px solid ${mix(f, 30)}`, borderRadius: 10, padding: "9px 11px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 6, alignItems: "baseline" }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: C.text, minWidth: 0, overflowWrap: "anywhere" }} title={d.label}>{d.label.replace(/\//g, "/\u200B")}</span>
                <span style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase", letterSpacing: 0.5, whiteSpace: "nowrap" }}>{d.group}</span>
              </div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8, margin: "4px 0 6px" }}>
                <span style={{ fontSize: 16, fontWeight: 700, color: C.text }}>{money(d.value)}</span>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: f, background: mix(f, 12), borderRadius: 999, padding: "1px 7px" }}>
                  {d.diff > 0 ? "+" : ""}{money(Math.round(d.diff))}
                </span>
              </div>
              <div style={{ position: "relative", height: 5, borderRadius: 3, background: mix(C.border, 50) }}>
                <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${(Math.abs(d.value) / max) * 100}%`, borderRadius: 3, background: f }} />
                <div title="obvykle" style={{ position: "absolute", top: -2, bottom: -2, width: 2, left: `calc(${(Math.abs(d.typical) / max) * 100}% - 1px)`, background: C.text, opacity: 0.55 }} />
              </div>
              <div style={{ fontSize: 11, color: C.textDim, marginTop: 4 }}>obvykle {money(Math.round(d.typical))}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Numbers say what happened; the note says why. Opens with an auto-computed
// "what was different" list so the answer usually doesn't have to be recalled.
function MonthNoteRow({ mi, colSpan, notes, onSaved, kotva, ja }: {
  mi: number; colSpan: number; notes: Record<string, MonthNote>; onSaved: (n: MonthNote) => void;
  /** id pre doskrolovanie z registra. */
  kotva?: string;
  /**
   * Kto odpovedá (karta Uzávierka vo Workspace): píše len do svojich polí,
   * odpoveď druhého vidí ako text. Bez toho (tabuľka vo Výsledkoch) sa dá
   * písať za oboch, ako doteraz.
   */
  ja?: PersonKey;
}) {
  const key = monthKeyOf(mi);
  const existing = notes[key];
  // Until a month is saved in the app, fall back to what Jerry already wrote in
  // the Excel so nothing has to be retyped.
  /**
   * ROZPÍSANÉ SA NESTRÁCA ODCHODOM (Jerry, 9. 10. 2026).
   *
   * „Keď to mám nahraté a pracujem s tým a odkliknem preč, tak mi to tam
   * ostane… vrátim sa a stále je to presne tak, ako som to tam nechal."
   * Odpovede mesiaca sa ukladajú až tlačidlom, takže prepnutie záložky
   * (Workspace sa odmontuje) zmazalo rozpísaný text. Teraz čaká v prehliadači,
   * kým sa neuloží — rovnako ako náhľad zošita a rozpis faktúr.
   */
  const konceptKluc = `psb-mesiac-koncept-${key}`;
  const koncept = (() => {
    try { return JSON.parse(localStorage.getItem(konceptKluc) || "null") as { note?: string; answers?: Record<string, string> } | null; }
    catch { return null; }
  })();
  const [note, setNote] = useState(koncept?.note ?? existing?.note ?? SEED_NOTES[key] ?? "");
  const [answers, setAnswers] = useState<Record<string, string>>(
    koncept?.answers && Object.keys(koncept.answers).length
      ? koncept.answers
      : existing?.answers && Object.keys(existing.answers).length ? existing.answers : (SEED_ANSWERS[key] ?? {}),
  );
  /** Kým sa nikto poľa nedotkol, koncept sa nezakladá — pravidlo z 29. 8. 2026. */
  const dotknute = useRef(false);
  useEffect(() => {
    if (!dotknute.current) return;
    try { localStorage.setItem(konceptKluc, JSON.stringify({ note, answers })); } catch { /* bez úložiska */ }
  }, [note, answers, konceptKluc]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const devs = useMemo(() => monthDeviations(mi), [mi]);
  const predosle = notes[predoslyMesiac(key)]?.answers;
  const fakt = useMemo(() => {
    if (mi < 1) return "";
    const p = pnlCalc();
    const h = (i: number) => PEOPLE.reduce((a, pk) => a + (SALARY[pk].hours[i] || 0), 0);
    return faktMesiaca({ prijmy: [p.prijmy[mi] || 0, p.prijmy[mi - 1] || 0], zisk: [p.hrubyZisk[mi] || 0, p.hrubyZisk[mi - 1] || 0], hodiny: [h(mi), h(mi - 1)] });
  }, [mi, notes]);

  // Čo ešte chýba, aby uzávierka nečakala — povie sa pri tlačidle, nie až v kroku.
  const chyba = (ja ? [ja] : PEOPLE).flatMap((pk) =>
    chybajuOdpovede(key, pk, answers, predosle).map((x) => (ja ? x : `${SALARY[pk].label}: ${x}`)));
  const ukazChybu = key >= NOVE_OTAZKY_OD && chyba.length > 0 && (dotknute.current || saved || Object.keys(answers).some((kk) => (ja ? kk.endsWith(`__${ja}`) : true) && answers[kk].trim()));

  const [chybaUlozenia, setChybaUlozenia] = useState("");
  const save = async () => {
    setSaving(true);
    setChybaUlozenia("");
    // Kto píše len za seba, posiela len svoje — inak by stará kópia prepísala novšiu odpoveď druhého.
    const moje = ja ? Object.fromEntries(Object.entries(answers).filter(([kk]) => kk.endsWith(`__${ja}`))) : answers;
    const { ok, chyba: dovod } = await saveMonthNoteSDovodom(key, note, moje);
    if (!ok) {
      setChybaUlozenia(dovod || "Neuložilo sa.");
      // Stopa pre ďalšie pátranie (7. 12. 2026 nebolo z čoho zistiť, čo sa stalo).
      void fetch("/api/chyba-prehliadaca", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ sprava: `otázky mesiaca ${key} sa neuložili: ${dovod}`, adresa: location.href, sirka: innerWidth, ua: navigator.userAgent }),
      }).catch(() => {});
    }
    if (ok) {
      oznam("zapisy");
      dotknute.current = false;
      try { localStorage.removeItem(konceptKluc); } catch { /* bez úložiska */ }
    }
    setSaving(false);
    if (ok) {
      setSaved(true);
      onSaved({ month: key, note, answers });
      setTimeout(() => setSaved(false), 2200);
    }
  };
  const field: React.CSSProperties = {
    width: "100%", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8,
    color: C.text, fontSize: 12.5, padding: "8px 10px", fontFamily: "inherit", resize: "vertical",
  };

  return (
    <tr id={kotva}>
      <td colSpan={colSpan} style={{ padding: "14px 16px", background: mix(C.accent, 5), borderBottom: `1px solid ${mix(C.border, 55)}` }}>
        {devs.length > 0 && <CoBoloIne devs={devs} />}

        <div style={{ fontSize: 11, fontWeight: 700, color: C.accent, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 9 }}>Otázky na tento mesiac</div>

        <div style={{ display: "grid", gap: 12, marginBottom: 14 }}>
          {key >= NOVE_OTAZKY_OD && mi > 0 && (
            <div style={{ fontSize: 12.5, color: C.text, lineHeight: 1.55, padding: "8px 11px", borderRadius: 8, background: mix(C.accent, 8) }}>{fakt}</div>
          )}
          {PEOPLE.map((pk) => {
            const pise = !ja || pk === ja;
            const otazky = otazkyPre(key, pk, predosle);
            const ma = Object.keys(answers).some((kk) => kk.endsWith(`__${pk}`) && answers[kk].trim());
            if (!pise && !ma) return null;
            const daj = (id: string) => answers[answerKey(id, pk)] ?? "";
            const nastav = (zmeny: Record<string, string>) => {
              dotknute.current = true;
              setAnswers((a) => ({ ...a, ...Object.fromEntries(Object.entries(zmeny).map(([id, v]) => [answerKey(id, pk), v])) }));
            };
            const chip = (on: boolean): React.CSSProperties => ({ padding: "4px 11px", borderRadius: 14, fontSize: 12, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${on ? C.accent : C.border}`, background: on ? mix(C.accent, 16) : "transparent", color: on ? C.accentLight : C.textMuted });
            // Odpovede na otázky, ktoré sa tento mesiac už nepýtajú (rozpísané v starom formulári), sa nestrácajú z očí.
            const ine = key >= NOVE_OTAZKY_OD ? ["stalo", "jednorazove", "rozhodnutia", "buduci"].filter((id) => daj(id).trim()) : [];
            return (
              <div key={pk} style={{ display: "grid", gap: 12 }}>
                {!ja && <div style={{ fontSize: 12, fontWeight: 700, color: C.text }}>{SALARY[pk].label}</div>}
                {!pise && <div style={{ fontSize: 11.5, color: C.textDim }}>{SALARY[pk].label} odpovedá:</div>}
                {otazky.map((q) => {
                  if (!pise) {
                    const v = [q.druh === "splnenie" ? daj("splneneStav") : "", daj(q.id), q.druh === "slub" && daj("slubDo") ? `do ${daj("slubDo").slice(8, 10)}. ${daj("slubDo").slice(5, 7)}.` : "", q.druh === "slub" ? daj("slubPodla") : ""].filter((x) => x.trim()).join(" · ");
                    return v ? <div key={q.id} style={{ fontSize: 12, color: C.textMuted, lineHeight: 1.5, padding: "4px 10px", borderLeft: `2px solid ${mix(C.border, 80)}` }}><span style={{ color: C.textDim }}>{q.q} </span>{v}</div> : null;
                  }
                  const nove = key >= NOVE_OTAZKY_OD;
                  const nic = daj(q.id) === NIC;
                  return (
                    <div key={q.id}>
                      {q.fakt && <div style={{ fontSize: 12, color: C.text, marginBottom: 4 }}>{q.fakt}</div>}
                      <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 5 }}>{q.q}</div>
                      {q.druh === "splnenie" && (
                        <div style={{ display: "flex", gap: 6, marginBottom: 6, flexWrap: "wrap" }}>
                          {STAVY_SPLNENIA.map((x) => <button key={x} type="button" aria-pressed={daj("splneneStav") === x} onClick={() => nastav({ splneneStav: x })} style={chip(daj("splneneStav") === x)}>{x}</button>)}
                        </div>
                      )}
                      {!nic && (
                        <textarea
                          value={daj(q.id)}
                          onChange={(e) => nastav({ [q.id]: e.target.value })}
                          rows={daj(q.id).length > 90 ? 3 : 1}
                          placeholder={q.druh === "slub" ? "Čo urobíš…" : q.druh === "splnenie" ? "Čo to prinieslo, alebo prečo nie…" : ja ? "Tvoja odpoveď…" : SALARY[pk].label}
                          style={{ ...field, padding: "6px 10px" }} />
                      )}
                      {q.druh === "slub" && !nic && (
                        <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap", alignItems: "center", fontSize: 12, color: C.textMuted }}>
                          <label>do <input type="date" value={daj("slubDo")} onChange={(e) => nastav({ slubDo: e.target.value })} style={{ ...field, width: "auto", padding: "5px 8px", ...(daj(q.id).trim() && !daj("slubDo") ? { borderColor: C.orange } : {}) }} /></label>
                          <input value={daj("slubPodla")} onChange={(e) => nastav({ slubPodla: e.target.value })} placeholder="podľa čoho spoznáme, že vyšla…" style={{ ...field, flex: "1 1 220px", width: "auto", padding: "6px 10px", ...(daj(q.id).trim() && !daj("slubPodla").trim() ? { borderColor: C.orange } : {}) }} />
                        </div>
                      )}
                      {nove && q.druh !== "splnenie" && (
                        <button type="button" aria-pressed={nic} onClick={() => nastav(q.druh === "slub" ? { slub: nic ? "" : NIC, slubDo: "", slubPodla: "" } : { [q.id]: nic ? "" : NIC })} style={{ ...chip(nic), marginTop: 6 }}>
                          {nic ? "✓ " : ""}nič, čo by stálo za zápis
                        </button>
                      )}
                    </div>
                  );
                })}
                {ine.map((id) => <div key={id} style={{ fontSize: 12, color: C.textDim, lineHeight: 1.5 }}>predtým napísané: {daj(id)}</div>)}
              </div>
            );
          })}
        </div>

        <div style={{ fontSize: 11, fontWeight: 700, color: C.accent, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 7 }}>Voľná poznámka</div>
        <textarea value={note} onChange={(e) => { dotknute.current = true; setNote(e.target.value); }} rows={3} style={field}
          placeholder="Čokoľvek, čo by si o tomto mesiaci chcel vedieť o rok…" />

        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10 }}>
          <button onClick={save} disabled={saving}
            style={{ padding: "6px 16px", borderRadius: 8, border: `1px solid ${C.accent}`, background: C.accentBg, color: C.accentLight, fontSize: 12.5, fontWeight: 600, cursor: saving ? "default" : "pointer", opacity: saving ? 0.6 : 1 }}>
            {saving ? "Ukladám…" : "Uložiť"}
          </button>
          {chybaUlozenia && <span style={{ fontSize: 12, color: C.red }}>✗ Neuložilo sa: {chybaUlozenia}</span>}
          {saved && <span style={{ fontSize: 12, color: chyba.length ? C.orange : C.green }}>✓ Uložené{chyba.length ? " — ale uzávierka ešte čaká" : ""}</span>}
          {existing?.updatedAt && !saved && (
            <span style={{ fontSize: 11, color: C.textDim }}>Naposledy {new Date(existing.updatedAt).toLocaleDateString("sk-SK")}</span>
          )}
        </div>
        {ukazChybu && (
          <div style={{ marginTop: 8, fontSize: 12, color: C.orange, lineHeight: 1.55 }}>
            Ešte chýba{chyba.map((x) => <div key={x}>· {x}</div>)}
          </div>
        )}
      </td>
    </tr>
  );
}

// Energy is logged weekly (Tréningy → Prehľad); here it is only averaged per
// month, so nobody is asked the same question twice. "Iné hodiny" is summed —
// it is the work the salary model never sees.
function EnergyTrendCard() {
  const [weeks, setWeeks] = useState<Record<string, WeekEntry>>({});
  useEffect(() => { fetchWeekEntries().then(setWeeks); }, []);
  const perMonth = useMemo(() => {
    const acc: Record<string, { scores: Record<string, number[]>; hours: Record<string, number> }> = {};
    for (const [wk, e] of Object.entries(weeks)) {
      const m = wk.slice(0, 7);
      const a = (acc[m] ||= { scores: { jerry: [], terezka: [] }, hours: { jerry: 0, terezka: 0 } });
      for (const p of ["jerry", "terezka"] as const) {
        const sc = Number(e[`${p}_score`]);
        if (sc > 0) a.scores[p].push(sc);
        const h = Number(e[`${p}_hours`]);
        if (h > 0) a.hours[p] += h;
      }
    }
    return acc;
  }, [weeks]);

  // Mesiace sa berú z toho, čo je zapísané — NIE z rozsahu VZAS. Ten končí
  // júnom 2026 (P&L má natvrdo 18 mesiacov z Excelu), takže hodnotenie za
  // júlový týždeň nemalo kam padnúť a ticho zmizlo. Energia je ale týždenné
  // sebahodnotenie a s účtovným obdobím nemá nič spoločné.
  const rows = useMemo(() => {
    const avg1 = (arr?: number[]) => (arr && arr.length ? arr.reduce((x, y) => x + y, 0) / arr.length : null);
    const nazov = (mk: string) => {
      const i = (VZAS_MONTHS as readonly string[]).indexOf(mk);
      if (i >= 0) return MONTHS[i];
      // Mesiac mimo rozsahu VZAS — pomenuj ho sám.
      const m = Number(mk.slice(5, 7));
      return `${["jan", "feb", "mar", "apr", "máj", "jún", "júl", "aug", "sep", "okt", "nov", "dec"][m - 1]} ${mk.slice(2, 4)}`;
    };
    return Object.keys(perMonth)
      .sort()
      .map((mk) => {
        const a = perMonth[mk];
        return { label: nazov(mk), i: (VZAS_MONTHS as readonly string[]).indexOf(mk), jerry: avg1(a.scores.jerry), terezka: avg1(a.scores.terezka), hJ: a.hours.jerry, hT: a.hours.terezka };
      })
      .filter((r) => r.jerry != null || r.terezka != null || r.hJ > 0 || r.hT > 0);
  }, [perMonth]);
  const any = rows.some((r) => r.jerry != null || r.terezka != null);

  return (
    <Card>
      <H3>
        <Info text="Priemer týždenných hodnotení náročnosti za mesiac: 1 = ľahký týždeň, 10 = veľmi ťažký (rovnaká logika ako RPE). NÍZKE číslo je dobré. Zapisuje sa raz týždenne vo Workspace (krok 1 Kalendár a vyťaženosť), vedľa odtrénovaných hodín. Rastúca krivka pri rastúcich hodinách je varovanie skôr, než sa to prejaví na výkone. Zobrazujú sa všetky mesiace, v ktorých je niečo zapísané — aj tie mimo rozsahu VZAS, ktorý končí júnom 2026." label="Náročnosť týždňov a vyhorenie" />
      </H3>
      {any ? (
        <>
          <LineChart
            data={rows.map((r) => ({ label: r.label, values: [r.jerry ?? 0, r.terezka ?? 0] }))}
            series={[{ name: "Jerry", color: C.accent }, { name: "Terezka", color: C.blue }]}
            height={200}
            fmt={(n) => n.toFixed(1).replace(".", ",")}
            zone={{ lo: 1, hi: 6, unit: "" }}
            alignEnd
          />
          <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 8 }}>
            Zelené pásmo 1–6 je udržateľné; mesiace nad 8 sú varovanie, aj keď sa zatiaľ nič nedeje na výkone.
            Iné hodiny mimo tréningov za obdobie: Jerry{" "}
            <b>{rows.reduce((a, r) => a + r.hJ, 0)} h</b>, Terezka <b>{rows.reduce((a, r) => a + r.hT, 0)} h</b>.
          </div>
        </>
      ) : (
        <Empty>Zatiaľ žiadne týždenné hodnotenia — zapisujú sa vo Workspace, v kroku 1 Kalendár a vyťaženosť.</Empty>
      )}
    </Card>
  );
}

// ── Mesačné výsledky ─────────────────────────────────────────────────────────
const METRICS = [
  { value: "prijmy", label: "Príjmy" },
  { value: "naklady", label: "Náklady" },
  { value: "zisk", label: "Zisk" },
  { value: "marza", label: "Marža %" },
];

// Výhľad pred spätným zrkadlom. Mesačné výsledky hovorili len o minulosti —
// pritom prvá otázka pri mesačnej uzávierke je „a čo ďalší mesiac".
function Vyhlad({ data, clients }: { data: PSBData; clients: Record<string, ClientAgg> }) {
  const v = useMemo(() => {
    const cash = predictCash(data, clients, 1);
    const toky = tokyKlientov(data, clients, 60);
    return { odhad: cash.months[0], odislo: toky.odisloMes };
    // objednaneVerzia: kalendár chodí async, bez nej by výhľad rátal bez neho.
  }, [data, clients, objednaneVerzia()]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!v.odhad) return null;
  return (
    <Card>
      <H3><Info text="Jediné dve dopredné čísla, ktoré appka vie: odhad tržieb z obnov členstiev (kto kedy dochodí hodiny a koľko naposledy zaplatil) a koľko klientov treba získať, aby počet rástol — lebo odchody bežia bez ohľadu na príchody. Detaily sú vo Financie → Predikcia a v Klienti → Rast a strata." label="Výhľad na ďalší mesiac" /></H3>
      <div style={{ display: "flex", gap: 22, flexWrap: "wrap", marginTop: 10 }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 800, color: C.green, fontVariantNumeric: "tabular-nums" }}>{fmtCZK(v.odhad.expected)}</div>
          <div style={{ fontSize: 11.5, color: C.textMuted }}>odhad tržieb · {v.odhad.month.slice(5, 7)}/{v.odhad.month.slice(0, 4)}</div>
        </div>
        <div>
          <div style={{ fontSize: 22, fontWeight: 800, color: C.accentLight, fontVariantNumeric: "tabular-nums" }}>{(v.odislo + 3).toFixed(1).replace(".", ",")}</div>
          <div style={{ fontSize: 11.5, color: C.textMuted }}>nových klientov na rast +3 (odíde ~{v.odislo.toFixed(1).replace(".", ",")})</div>
        </div>
      </div>
    </Card>
  );
}

function MesacneTab({ data, clients, focus }: { data: PSBData; clients: Record<string, ClientAgg>; focus?: { month?: string; nonce?: number } | null }) {
  const p = pnlCalc();
  const r = useRange();
  const [metric, setMetric] = useState("prijmy");
  const [openNote, setOpenNote] = useState<number | null>(null);
  const [notes, setNotes] = useState<Record<string, MonthNote>>({});
  useEffect(() => { fetchMonthNotes().then(setNotes); }, []);
  // Preklik z registra: rozroluj rovno otázky toho mesiaca a odscrolluj k nim.
  // Doviesť človeka k tabuľke a nechať ho hľadať riadok je polovičná práca.
  useEffect(() => {
    if (!focus?.month) return;
    const i = VZAS_MONTHS.indexOf(focus.month);
    if (i < 0) return;
    setOpenNote(i);
    // Riadok sa vykreslí až po prekreslení — a `requestAnimationFrame` bol
    // priskoro: rozbalený blok s otázkami vzniká až v ďalšom cykle a scroll
    // trafil prázdne miesto, takže obrazovka zostala hore. Skúša sa preto
    // niekoľkokrát a mieri na OTÁZKY, nie na riadok mesiaca — hore v tabuľke
    // je stále vidieť, o ktorý mesiac ide, dole je to, čo treba vyplniť.
    let pokus = 0;
    const trafit = () => {
      const ciel = document.getElementById(`otazky-${focus.month}`)
        || document.getElementById(`mesiac-${focus.month}`);
      if (ciel) { ciel.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
      if (pokus++ < 20) requestAnimationFrame(trafit);
    };
    requestAnimationFrame(trafit);
  }, [focus?.month, focus?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const idx = r.idx;
  const seriesFor = (k: string): Vals =>
    k === "prijmy" ? p.prijmy : k === "naklady" ? p.celkoveNaklady : k === "zisk" ? p.hrubyZisk : p.marza;
  const vals = seriesFor(metric);
  const sel = idx.map((i) => ({ i, label: MONTHS[i], v: vals[i] }));
  const isPct = metric === "marza";
  const fmtV = (n: number) => (isPct ? `${n.toFixed(1).replace(".", ",")} %` : money(n));
  // "higher is better" for everything except náklady
  const better = metric !== "naklady";
  const sorted = [...sel].sort((a, b) => b.v - a.v);
  const best = better ? sorted[0] : sorted[sorted.length - 1];
  const worst = better ? sorted[sorted.length - 1] : sorted[0];
  const cell = { textAlign: "right" as const, padding: "7px 10px", fontSize: 12.5, fontVariantNumeric: "tabular-nums" as const, whiteSpace: "nowrap" as const, borderBottom: `1px solid ${mix(C.border, 55)}` };

  return (
    <>
      <Vyhlad data={data} clients={clients} />
    <>
      {/* One filter at the top drives everything below it — break-even, výhľad,
          energiu aj tabuľku. Mať ho v polovici stránky znamenalo, že prvé dve
          karty ticho ukazovali iné obdobie než zvyšok. */}
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <H3><Info text="Vyber obdobie a ukazovateľ — prepočíta sa všetko na tejto stránke: break-even, výhľad, grafy aj tabuľka." label="Obdobie" /></H3>
          <RangeBar r={r} extra={<Select value={metric} onChange={setMetric} options={METRICS} />} />
        </div>
      </Card>

      <HealthCard idx={idx} />
      <ForecastCard idx={idx} />
      <EnergyTrendCard />

      {/* Príjmy/náklady are two sides of one comparison — show them together with
          the gap in %. Zisk/marža stand alone, so they keep the signed bars. */}
      <Card>
        {metric === "prijmy" || metric === "naklady" ? (
          <>
            <H3><Info text="Príjmy a náklady vedľa seba po mesiacoch. Percento nad dvojicou je rozdiel medzi nimi — o koľko boli príjmy vyššie než náklady. Záporné číslo znamená stratový mesiac." label="Príjmy vs. náklady po mesiacoch" /></H3>
            <GroupedBars data={sel.map((s) => ({ label: s.label, prijmy: p.prijmy[s.i], naklady: p.celkoveNaklady[s.i] }))} />
          </>
        ) : (
          <>
            <H3>{METRICS.find((m) => m.value === metric)?.label} po mesiacoch</H3>
            <SignedBars
              data={sel.map((s) => ({ label: s.label, value: s.v }))}
              posColor={metric === "zisk" ? C.accent : C.green}
              fmt={(n) => (isPct ? `${n.toFixed(1).replace(".", ",")}%` : `${Math.round(n / 1000)}k`)}
              height={220}
            />
            <div style={{ fontSize: 11, color: C.textDim, marginTop: 6 }}>Červené stĺpce pod nulou = záporná hodnota.</div>
          </>
        )}
      </Card>

      <Card>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
          <StatCard value={fmtV(avg(sel.map((s) => s.v)))} label={`Ø ${METRICS.find((m) => m.value === metric)?.label} / mes.`} color={C.accentLight} />
          <StatCard value={`${best.label} · ${fmtV(best.v)}`} label="Najlepší mesiac" color={C.green} />
          <StatCard value={`${worst.label} · ${fmtV(worst.v)}`} label="Najhorší mesiac" color={C.red} />
          <StatCard
            value={pctStr(pct(sel[sel.length - 1].v, sel[0].v))}
            label={<Info text={`Porovnáva posledný mesiac obdobia (${sel[sel.length - 1].label}) s prvým (${sel[0].label}) — o koľko % sa hodnota za obdobie posunula. Nie je to priemerný rast.`} label={`Zmena ${sel[0].label} → ${sel[sel.length - 1].label}`} />}
            color={signColor((sel[sel.length - 1].v - sel[0].v) * (better ? 1 : -1))}
          />
        </div>
      </Card>

      <Card>
        <H3>Detail po mesiacoch</H3>
        <ScrollX>
          <table style={{ ...tableStyle, minWidth: 620 }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${mix(C.accent, 35)}` }}>
                <th style={{ textAlign: "left", padding: "8px 10px", fontSize: 11, color: C.textMuted, fontWeight: 600 }}>Mesiac</th>
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderBottom: "none" }}>Príjmy</th>
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderBottom: "none" }}>Náklady</th>
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderBottom: "none" }}>Zisk</th>
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderBottom: "none" }}>Marža</th>
                <th style={{ ...cell, fontSize: 11, color: C.textMuted, fontWeight: 600, borderBottom: "none", borderLeft: `1px solid ${C.border}` }}>MoM zisk</th>
              </tr>
            </thead>
            <tbody>
              {/* Najnovší mesiac hore. Porovnanie „oproti minulému" sa pritom
                  musí brať z CHRONOLOGICKÉHO suseda, nie z riadku nad ním —
                  po otočení poradia by inak ukazovalo opačné znamienko. */}
              {[...idx].reverse().map((i) => {
                const chrono = idx.indexOf(i);
                const prev = chrono > 0 ? p.hrubyZisk[idx[chrono - 1]] : null;
                const nKey = monthKeyOf(i);
                const hasNote = !!(
                  notes[nKey]?.note ||
                  Object.values(notes[nKey]?.answers ?? {}).some(Boolean) ||
                  SEED_NOTES[nKey] ||
                  SEED_ANSWERS[nKey]
                );
                return (
                  <Fragment key={i}>
                  <tr id={`mesiac-${nKey}`}>
                    <td onClick={() => setOpenNote(openNote === i ? null : i)}
                      style={{ padding: "7px 10px", fontSize: 12.5, color: C.text, borderBottom: `1px solid ${mix(C.border, 55)}`, cursor: "pointer", whiteSpace: "nowrap" }}>
                      <span style={{ display: "inline-block", width: 14, color: C.textDim, fontSize: 9 }}>{openNote === i ? "▼" : "▶"}</span>
                      {MONTHS[i]}
                      {hasNote && <span title="má poznámku" style={{ marginLeft: 6, color: C.accent, fontSize: 11 }}>●</span>}
                    </td>
                    <td style={{ ...cell, color: C.green }}>{money(p.prijmy[i])}</td>
                    <td style={{ ...cell, color: C.red }}>{money(p.celkoveNaklady[i])}</td>
                    <td style={{ ...cell, color: signColor(p.hrubyZisk[i]), fontWeight: 600 }}>{money(p.hrubyZisk[i])}</td>
                    <td style={{ ...cell, color: p.marza[i] >= VZAS_TARGETS.marzaPct ? C.green : p.marza[i] >= 0 ? C.orange : C.red }}>{p.marza[i].toFixed(1).replace(".", ",")}%</td>
                    <td style={{ ...cell, color: prev == null ? C.textDim : signColor(p.hrubyZisk[i] - prev), borderLeft: `1px solid ${C.border}` }}>{prev == null ? "—" : pctStr(pct(p.hrubyZisk[i], prev))}</td>
                  </tr>
                  {openNote === i && (
                    <MonthNoteRow mi={i} colSpan={6} notes={notes} kotva={`otazky-${nKey}`}
                      onSaved={(nn) => setNotes((prevN) => ({ ...prevN, [nn.month]: nn }))} />
                  )}
                  </Fragment>
                );
              })}
              <tr style={{ background: mix(C.accent, 10) }}>
                <td style={{ padding: "8px 10px", fontSize: 13, fontWeight: 700, color: C.text }}>Ø / mesiac</td>
                <td style={{ ...cell, color: C.green, fontWeight: 700, borderBottom: "none" }}>{money(avg(pick(p.prijmy, idx)))}</td>
                <td style={{ ...cell, color: C.red, fontWeight: 700, borderBottom: "none" }}>{money(avg(pick(p.celkoveNaklady, idx)))}</td>
                <td style={{ ...cell, color: signColor(avg(pick(p.hrubyZisk, idx))), fontWeight: 700, borderBottom: "none" }}>{money(avg(pick(p.hrubyZisk, idx)))}</td>
                <td style={{ ...cell, color: C.textMuted, fontWeight: 700, borderBottom: "none" }}>{avg(pick(p.marza, idx)).toFixed(1).replace(".", ",")}%</td>
                <td style={{ ...cell, borderBottom: "none", borderLeft: `1px solid ${C.border}` }} />
              </tr>
            </tbody>
          </table>
        </ScrollX>
      </Card>
    </>
    </>
  );
}

// ── KPI ──────────────────────────────────────────────────────────────────────
export const kpiFmt = (v: number, unit: string) =>
  unit === "czk" ? fmtCZK(v) : unit === "pct" ? `${v.toFixed(1).replace(".", ",")} %` : unit === "h" ? `${Math.round(v)} h` : v.toFixed(1).replace(".", ",");

function KpiRow({ k, onTarget }: { k: KpiActual; onTarget: (id: string, lo: number | null) => void }) {
  const [open, setOpen] = useState(false);
  const col = k.status === "ok" ? C.green : k.status === "blizko" ? C.orange : k.status === "mimo" ? C.red : C.textMuted;
  const pct = k.target ? (k.value / k.target) * 100 : null;
  const sl = kpiSlider(k.def);
  const [draft, setDraft] = useState<number | null>(null);
  const lo = draft ?? k.def.lo ?? 0;

  return (
    <>
      <div onClick={() => setOpen(!open)}
        style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 12px", borderBottom: `1px solid ${mix(C.border, 55)}`, flexWrap: "wrap", cursor: "pointer" }}>
        <span style={{ width: 8, height: 8, borderRadius: 999, background: col, flex: "0 0 auto" }} />
        <div style={{ flex: "1 1 200px", minWidth: 180 }}>
          <div style={{ fontSize: 13, color: C.text }}>
            <span style={{ display: "inline-block", width: 13, color: C.textDim, fontSize: 9 }}>{open ? "▼" : "▶"}</span>
            <Info text={`${k.def.why} Merané za: ${k.window}.`} label={k.def.label} />
          </div>
          <div style={{ fontSize: 10.5, color: C.textDim, marginTop: 2, marginLeft: 13 }}>{k.extra ?? k.window}</div>
        </div>
        <div style={{ textAlign: "right", minWidth: 110, fontVariantNumeric: "tabular-nums" }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: C.text }}>{kpiFmt(k.value, k.def.unit)}</div>
          {k.target != null && (
            <div style={{ fontSize: 10.5, color: C.textMuted }}>
              cieľ {k.def.unit === "czk" && !k.def.annual ? fmtCZK(k.def.lo!) : k.targetLabel}
              {k.def.annual && <> · tempo {pct!.toFixed(0)} %</>}
            </div>
          )}
        </div>
        {k.target != null && (
          <div style={{ flex: "0 0 84px", height: 6, borderRadius: 999, background: mix(C.border, 70), overflow: "hidden" }}>
            <div style={{ width: `${Math.min(100, Math.max(3, pct!))}%`, height: "100%", background: col }} />
          </div>
        )}
      </div>

      {open && (
        <div style={{ padding: "12px 14px 16px 33px", background: mix(C.accent, 5), borderBottom: `1px solid ${mix(C.border, 55)}` }}>
          {k.def.lo != null && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: C.accent, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>Cieľ</div>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <input type="range" min={sl.min} max={sl.max} step={sl.step} value={lo}
                  onChange={(e) => setDraft(Number(e.target.value))}
                  style={{ flex: "1 1 220px", maxWidth: 340, accentColor: C.accent }} />
                <div style={{ fontSize: 15, fontWeight: 700, color: C.text, fontVariantNumeric: "tabular-nums", minWidth: 110 }}>
                  {kpiFmt(lo, k.def.unit)}{k.def.annual && <span style={{ fontSize: 11, color: C.textMuted }}> / rok</span>}
                </div>
                {draft != null && draft !== k.def.lo && (
                  <>
                    <button onClick={() => { onTarget(k.def.id, draft); setDraft(null); }}
                      style={{ padding: "5px 14px", borderRadius: 8, border: `1px solid ${C.accent}`, background: C.accentBg, color: C.accentLight, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                      Uložiť cieľ
                    </button>
                    <button onClick={() => setDraft(null)}
                      style={{ padding: "5px 10px", borderRadius: 8, border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted, fontSize: 12, cursor: "pointer" }}>
                      Späť
                    </button>
                  </>
                )}
                <button onClick={() => { onTarget(k.def.id, null); setDraft(null); }}
                  style={{ padding: "5px 10px", borderRadius: 8, border: `1px solid ${C.border}`, background: "transparent", color: C.textDim, fontSize: 11, cursor: "pointer" }}>
                  Pôvodný
                </button>
              </div>
            </div>
          )}

          {k.advice.length > 0 && (
            <>
              <div style={{ fontSize: 11, fontWeight: 700, color: C.accent, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 7 }}>Ako to posunúť</div>
              <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6 }}>
                {k.advice.map((a, i) => <li key={i} style={{ fontSize: 12.5, color: C.textMuted, lineHeight: 1.55 }}>{a}</li>)}
              </ul>
              <div style={{ fontSize: 11, color: C.textDim, marginTop: 10, fontStyle: "italic" }}>
                Zatiaľ z tvojich dát a z manuálu PSB. Keď pošleš poznámky ku knihám, doplním sem rady podľa nich.
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

function KpiTab({ data, onNavigate }: { data: PSBData; onNavigate?: (tab: string) => void }) {
  const [year, setYear] = useState("2026");
  // Targets Jerry moved himself live in the DB, so they survive a redeploy and
  // are the same on his phone and his laptop.
  const [overrides, setOverrides] = useState<KpiOverrides>({});
  const [savedAt, setSavedAt] = useState(0);
  useEffect(() => {
    fetchVzasSettings().then((s) => {
      const t = s["kpi_targets"];
      if (t && typeof t === "object") setOverrides(t as KpiOverrides);
    });
  }, []);
  const setTarget = (id: string, lo: number | null) => {
    setOverrides((prev) => {
      const forYear = { ...(prev[year] ?? {}) };
      if (lo == null) delete forYear[id];
      else forYear[id] = { ...(forYear[id] ?? {}), lo };
      const next = { ...prev, [year]: forYear };
      saveVzasSetting("kpi_targets", next).then((ok) => ok && setSavedAt(Date.now()));
      return next;
    });
  };
  const { rezerva } = useRezerva(data.rezervaPrevody);
  const kpis = useMemo(
    () => computeKpis(year, data.sessions, data.payments, overrides, rezerva.mesiace),
    [year, data.sessions, data.payments, overrides, rezerva.mesiace],
  );
  const groups: KpiGroup[] = ["peniaze", "lievik", "kapacita", "cena"];
  const mimo = kpis.filter((k) => k.status === "mimo");
  const ok = kpis.filter((k) => k.status === "ok");

  return (
    <>
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <H3><Info text="Tvoje KPI z hárku „KPI“, ale počítané z dát v Trackeri, nie prepisované ručne. Ročné ciele sa prepočítavajú na uplynulé mesiace — porovnávať polrok s celoročným cieľom by ukazovalo ~50 % a vyzeralo by to ako zaostávanie, hoci si na pláne. Pri každom riadku je napísané, za aké obdobie je meraný." label={`KPI ${year}`} /></H3>
          <div style={{ display: "flex", gap: 4 }}>
            {["2025", "2026"].map((y) => (
              <button key={y} onClick={() => setYear(y)}
                style={{ padding: "5px 12px", borderRadius: 7, border: `1px solid ${year === y ? C.accent : C.border}`, background: year === y ? C.accentBg : "transparent", color: year === y ? C.accentLight : C.textMuted, fontSize: 12, cursor: "pointer" }}>
                {y}
              </button>
            ))}
          </div>
        </div>
        <div style={{ fontSize: 12.5, color: C.textMuted, lineHeight: 1.55 }}>
          {savedAt > 0 && <span style={{ color: C.green, marginRight: 8 }}>✓ Cieľ uložený ·</span>}
          Na cieli <b style={{ color: C.green }}>{ok.length}</b> z {kpis.filter((k) => k.target != null).length}
          {mimo.length > 0 && <> · mimo cieľa <b style={{ color: C.red }}>{mimo.map((k) => k.def.label).join(", ")}</b></>}
        </div>
      </Card>

      {groups.map((g) => {
        const rows = kpis.filter((k) => k.def.group === g);
        if (!rows.length) return null;
        // Lievik a cena/mix sa vysvetľujú v Marketingu — jedno číslo má jeden
        // domov, ale môže mať viac dverí.
        const doMarketingu = (g === "lievik" || g === "cena") && onNavigate;
        return (
          <Card key={g}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <H3>{KPI_GROUP_LABELS[g]}</H3>
              {doMarketingu && (
                <button onClick={() => onNavigate("marketing")}
                  style={{ padding: "4px 11px", borderRadius: 7, border: `1px solid ${C.border}`, background: "transparent", color: C.accentLight, fontSize: 11.5, cursor: "pointer", whiteSpace: "nowrap" }}>
                  Detail v Marketingu →
                </button>
              )}
            </div>
            <div>{rows.map((k) => <KpiRow key={k.def.id} k={k} onTarget={setTarget} />)}</div>
          </Card>
        );
      })}

      {/* Placeholder „Ciele 2026, vybavenie a marketingová história“ odstránený
          30. 8. 2026: sľuboval, že ciele doplníme z Excelu, ale tie už majú
          vlastnú podzáložku Ciele. Karta, ktorá sľubuje niečo hotové, je horšia
          než žiadna. */}
    </>
  );
}

// ── Ciele ────────────────────────────────────────────────────────────────────
// A goal list is only worth having if it can be argued with: every goal says why
// it exists, measurable ones read their progress from the KPIs instead of being
// retyped, and project ones carry the single next step. Goals already covered by
// a KPI are deliberately absent — one number, one home.
function CieleTab({ data }: { data: PSBData }) {
  const [ciele, setCiele] = useState<Goal[]>(SEED_CIELE);
  const [loaded, setLoaded] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // A goal you just created has no priority or deadline yet, so the normal sort
  // would bury it somewhere in the middle — pin it to the top until reload.
  const [novyId, setNovyId] = useState<string | null>(null);
  const [filterStav, setFilterStav] = useState<"vsetky" | GoalStav>("vsetky");

  useEffect(() => {
    fetchVzasSettings().then((s) => {
      const c = s["ciele"];
      // Uložený zoznam je pravda — Jerry si ho prepisuje sám. Nové ciele z dát
      // sa k nemu len PRIDAJÚ podľa id, takže sa nezduplikujú a nič neprepíšu.
      const ulozene = Array.isArray(c) && c.length ? (c as Goal[]) : SEED_CIELE;
      // Dva "ciele" sem nikdy nepatrili: zapisovanie zdroja klienta je stĺpec
      // v Klientoch a odmena za doporučenie je prevádzkové pravidlo s
      // pripomienkou v registri. Cieľ je ambícia, nie funkcia — odstraňujú sa.
      const NEPATRI = new Set(["zdroj-klienta", "referral-odmena"]);
      const ocistene = ulozene.filter((g) => !NEPATRI.has(g.id));
      const mame = new Set(ocistene.map((g) => g.id));
      const pribudlo = NOVE_CIELE.filter((g) => !mame.has(g.id) && !NEPATRI.has(g.id));
      const spolu = pribudlo.length ? [...ocistene, ...pribudlo] : ocistene;
      setCiele(spolu);
      if (pribudlo.length || ocistene.length !== ulozene.length) void saveVzasSetting("ciele", spolu);
      setLoaded(true);
    });
  }, []);

  const [chybaCiela, setChybaCiela] = useState(false);
  /**
   * Ciele sú najväčší JSON kľúč v nastaveniach a server nad 20 kB vracia 413.
   * Tichý neúspech tu znamená stratiť celý zoznam cieľov (revízia 18. 8.).
   */
  const persist = (next: Goal[]) => {
    const predtym = ciele;
    setCiele(next);
    setChybaCiela(false);
    /**
     * Pred uložením sa pozrie, čo je na serveri TERAZ.
     *
     * Ciele píše aj Jarvis (akcia „novy-ciel") priamo do databázy. Obrazovka
     * ukladá celý kľúč zo svojho stavu, takže bez tohto kroku by Jerryho
     * ďalší klik Jarvisov cieľ nielen nezobrazil — zmazal by ho (kontrola
     * 24. 9. 2026). Zlúčenie vie rozlíšiť „pribudlo inde" od „práve som to
     * zmazal", lebo pozná aj zoznam, z ktorého obrazovka vyšla.
     */
    void (async () => {
      const st = await fetchVzasSettings().catch(() => ({}) as Record<string, unknown>);
      const naServeri = Array.isArray(st["ciele"]) ? (st["ciele"] as Goal[]) : predtym;
      const spolu = zlucZoznam(predtym, next, naServeri, (g) => g.id);
      if (spolu.length !== next.length) setCiele(spolu);
      const ok = await saveVzasSetting("ciele", spolu);
      if (!ok) { setCiele(predtym); setChybaCiela(true); }
    })();
  };
  const update = (id: string, patch: Partial<Goal>) =>
    persist(ciele.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  const pridaj = () => {
    const g: Goal = {
      id: `c${Date.now().toString(36)}`, nazov: "Nový cieľ", preco: "", typ: "projekt",
      stav: "nezacate", priorita: "stredna", dalsiKrok: "",
    };
    persist([g, ...ciele]);
    setNovyId(g.id);
    setOpenId(g.id);
    setFilterStav("vsetky");
  };
  const zmaz = (id: string) => persist(ciele.filter((g) => g.id !== id));

  // Measurable goals read their number straight from the KPI screen.
  // Rok sa berie z kalendára, nie natvrdo — inak by ciele od januára 2027
  // ticho merali vlaňajšie čísla.
  const kpis = useMemo(
    () => computeKpis(String(new Date().getFullYear()), data.sessions, data.payments),
    [data.sessions, data.payments],
  );
  const kpiVal = (id?: string) => (id ? kpis.find((k) => k.def.id === id)?.value : undefined);

  const vidiel = filterStav === "vsetky" ? ciele : ciele.filter((g) => g.stav === filterStav);
  const poradie: Record<GoalPriorita, number> = { vysoka: 0, stredna: 1, nizka: 2 };
  const zoradene = [...vidiel].sort((a, b) =>
    (b.id === novyId ? 1 : 0) - (a.id === novyId ? 1 : 0) ||
    (a.stav === "hotove" || a.stav === "zrusene" ? 1 : 0) - (b.stav === "hotove" || b.stav === "zrusene" ? 1 : 0) ||
    poradie[a.priorita] - poradie[b.priorita] ||
    (a.termin ?? "9999").localeCompare(b.termin ?? "9999"));

  const stavFarba = (s: GoalStav) => (s === "hotove" ? C.green : s === "bezi" ? C.accent : s === "zrusene" ? C.textDim : C.textMuted);
  const priorFarba = (p: GoalPriorita) => (p === "vysoka" ? C.red : p === "stredna" ? C.orange : C.textDim);
  const pole: React.CSSProperties = {
    width: "100%", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8,
    color: C.text, fontSize: 12.5, padding: "7px 10px", fontFamily: "inherit",
  };
  const label = (t: string) => <div style={{ fontSize: 10.5, color: C.textMuted, marginBottom: 3 }}>{t}</div>;

  const bezi = ciele.filter((g) => g.stav === "bezi").length;
  const hotove = ciele.filter((g) => g.stav === "hotove").length;
  const dnes = dnesPraha();
  const poTermine = ciele.filter((g) => g.termin && g.stav !== "hotove" && g.stav !== "zrusene" && g.termin < dnes).length;

  return (
    <>
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <H3><Info text="Ciele z hárku „Ciele 2026“. Merateľné ciele si progres čítajú priamo z KPI, projektové majú stav a ďalší krok. Ciele, ktoré už sleduje KPI (rezerva, online podiel), tu zámerne nie sú — jedno číslo má mať jeden domov." label="Ciele 2026" /></H3>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <Select value={filterStav} onChange={(v) => setFilterStav(v as typeof filterStav)}
              options={[{ value: "vsetky", label: "Všetky" }, ...(Object.keys(GOAL_STAV_LABEL) as GoalStav[]).map((s) => ({ value: s, label: GOAL_STAV_LABEL[s] }))]} />
            <button onClick={pridaj}
              style={{ padding: "6px 14px", borderRadius: 8, border: `1px solid ${C.accent}`, background: C.accentBg, color: C.accentLight, fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>
              + Nový cieľ
            </button>
          </div>
        </div>
        <div style={{ fontSize: 12.5, color: C.textMuted }}>
          Beží <b style={{ color: C.accent }}>{bezi}</b> · hotové <b style={{ color: C.green }}>{hotove}</b> z {ciele.length}
          {poTermine > 0 && <> · po termíne <b style={{ color: C.red }}>{poTermine}</b></>}
          {!loaded && <span style={{ color: C.textDim }}> · načítavam…</span>}
        </div>
        {chybaCiela && (
          <div style={{ marginTop: 8, fontSize: 12.5, color: C.red }}>
            Zmena sa NEZAPÍSALA — zoznam je späť v pôvodnom stave. Keď sa to opakuje, cieľov je priveľa
            na jeden zápis (server má strop 20 kB) a treba niektoré staré zavrieť.
          </div>
        )}
      </Card>

      {zoradene.map((g) => {
        const open = openId === g.id;
        const hodnota = kpiVal(g.kpiId);
        const pct = g.typ === "meratelny" && g.cielovaHodnota && hodnota != null ? (hodnota / g.cielovaHodnota) * 100 : null;
        const zoslabene = g.stav === "hotove" || g.stav === "zrusene";
        return (
          <Card key={g.id} style={{ opacity: zoslabene ? 0.62 : 1 }}>
            <div onClick={() => setOpenId(open ? null : g.id)} style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", flexWrap: "wrap" }}>
              <span style={{ width: 8, height: 8, borderRadius: 999, background: priorFarba(g.priorita), flex: "0 0 auto" }} />
              <div style={{ flex: "1 1 220px", minWidth: 200 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: C.text }}>
                  <span style={{ display: "inline-block", width: 13, color: C.textDim, fontSize: 9 }}>{open ? "▼" : "▶"}</span>
                  {g.nazov}
                </div>
                {g.dalsiKrok && !open && (
                  <div style={{ fontSize: 11.5, color: C.textMuted, marginLeft: 13, marginTop: 2 }}>→ {g.dalsiKrok}</div>
                )}
              </div>
              {pct != null && (
                <div style={{ textAlign: "right", minWidth: 90 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: pct >= 100 ? C.green : C.orange, fontVariantNumeric: "tabular-nums" }}>{pct.toFixed(0)} %</div>
                  <div style={{ fontSize: 10.5, color: C.textDim }}>{hodnota?.toFixed(1).replace(".", ",")} z {g.cielovaHodnota}</div>
                </div>
              )}
              <span style={{ fontSize: 11, padding: "2px 9px", borderRadius: 999, border: `1px solid ${mix(stavFarba(g.stav), 45)}`, color: stavFarba(g.stav), whiteSpace: "nowrap" }}>
                {GOAL_STAV_LABEL[g.stav]}
              </span>
              <span style={{ fontSize: 11.5, color: g.termin && g.termin < dnesPraha() && !zoslabene ? C.red : C.textDim, minWidth: 78, textAlign: "right" }}>
                {g.termin ? new Date(g.termin).toLocaleDateString("sk-SK") : "bez termínu"}
              </span>
            </div>

            {open && (
              <div style={{ marginTop: 14, display: "grid", gap: 10 }}>
                <div>{label("Cieľ")}<input value={g.nazov} onChange={(e) => update(g.id, { nazov: e.target.value })} style={pole} /></div>
                <div>{label("Prečo — aký problém rieši")}<textarea value={g.preco} rows={2} onChange={(e) => update(g.id, { preco: e.target.value })} style={{ ...pole, resize: "vertical" }} /></div>
                <div>{label("Ďalší krok — jedna vec, ktorá sa dá spraviť tento týždeň")}<input value={g.dalsiKrok ?? ""} onChange={(e) => update(g.id, { dalsiKrok: e.target.value })} style={pole} /></div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
                  <div>{label("Typ")}
                    <Select value={g.typ} onChange={(v) => update(g.id, { typ: v as Goal["typ"] })}
                      options={[{ value: "projekt", label: "Projektový" }, { value: "meratelny", label: "Merateľný" }]} />
                  </div>
                  <div>{label("Stav")}
                    <Select value={g.stav} onChange={(v) => update(g.id, { stav: v as GoalStav })}
                      options={(Object.keys(GOAL_STAV_LABEL) as GoalStav[]).map((s) => ({ value: s, label: GOAL_STAV_LABEL[s] }))} />
                  </div>
                  <div>{label("Priorita")}
                    <Select value={g.priorita} onChange={(v) => update(g.id, { priorita: v as GoalPriorita })}
                      options={(Object.keys(GOAL_PRIORITA_LABEL) as GoalPriorita[]).map((s) => ({ value: s, label: GOAL_PRIORITA_LABEL[s] }))} />
                  </div>
                  <div>{label("Termín")}
                    <input type="date" value={g.termin ?? ""} onChange={(e) => update(g.id, { termin: e.target.value })} style={pole} />
                  </div>
                </div>
                {g.typ === "meratelny" && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
                    <div>{label("Meria sa cez KPI")}
                      <Select value={g.kpiId ?? ""} onChange={(v) => update(g.id, { kpiId: v || undefined })}
                        options={[{ value: "", label: "— vyber KPI —" }, ...kpis.map((k) => ({ value: k.def.id, label: k.def.label }))]} />
                    </div>
                    <div>{label("Cieľová hodnota")}
                      <input type="number" value={g.cielovaHodnota ?? ""} onChange={(e) => update(g.id, { cielovaHodnota: e.target.value ? Number(e.target.value) : undefined })} style={pole} />
                    </div>
                  </div>
                )}
                <div>{label("Poznámka")}<input value={g.poznamka ?? ""} onChange={(e) => update(g.id, { poznamka: e.target.value })} style={pole} /></div>
                <div>
                  <button onClick={() => zmaz(g.id)}
                    style={{ padding: "5px 12px", borderRadius: 8, border: `1px solid ${mix(C.red, 45)}`, background: "transparent", color: C.red, fontSize: 11.5, cursor: "pointer" }}>
                    Zmazať cieľ
                  </button>
                  <span style={{ fontSize: 11, color: C.textDim, marginLeft: 10 }}>Zmeny sa ukladajú samé.</span>
                </div>
              </div>
            )}
          </Card>
        );
      })}
    </>
  );
}

// ── module shell ─────────────────────────────────────────────────────────────
// Kategorizácia Peňazí: štyri otázky, ktoré si človek kladie, v poradí
// príbehu — čo prišlo → čo z toho zostalo → komu čo dlžíme → čo kupujeme.
const SEKCIE_PENIAZE = [
  { id: "sk-trzby", label: "Tržby", listy: [
    { id: "trzby", label: "Po mesiacoch" },
    { id: "sedenia", label: "Sedenia & cena" },
    { id: "predikcia", label: "Predikcia" },
  ] },
  { id: "sk-zisky", label: "Zisky", listy: [
    { id: "pnl", label: "Zisky a straty" },
    { id: "cashflow", label: "Cashflow" },
  ] },
  { id: "sk-dlhy", label: "Dlhy & výplaty", listy: [
    { id: "vyplaty", label: "J&T Výplaty" },
    { id: "jarek", label: "Jarek dlh" },
  ] },
  { id: "sk-nakupy", label: "Nákupy", listy: [
    { id: "nakupy", label: "Nákupy" },
  ] },
];
/**
 * Prehľad ako PRVÁ sekcia Peňazí.
 *
 * Peniaze majú osem listov v štyroch sekciách a každý odpovedá na inú otázku.
 * Chýbal ten, ktorý si človek kladie ako prvý: ako to dopadlo a stačí to.
 * Preto je prvý a preto je jediný v svojej sekcii — druhý riadok pilúl by
 * pri jednom liste bol len jeho vlastné meno napísané dvakrát.
 */
const SEKCIA_PREHLAD = { id: "sk-prehlad", label: "Prehľad", listy: [{ id: "prehlad", label: "Prehľad" }] };

const sekcie = () => [SEKCIA_PREHLAD, ...SEKCIE_PENIAZE];
const sekciaPre = (list: string) =>
  (sekcie().find((x) => x.listy.some((l) => l.id === list)) || sekcie()[0]).id;

export function Vzas({ sub, onSub, data, clients, focus, onNavigate, pohybSplits, nastavPohybSplit, fakturyPohybov }: { sub: string; onSub: (s: string) => void; data: PSBData; clients: Record<string, ClientAgg>; focus?: NavFocus | null; onNavigate?: (tab: string, sub?: string, focus?: NavFocus) => void; pohybSplits?: PohybSplits; nastavPohybSplit?: (kluc: string, casti: SplitCiast[]) => void; fakturyPohybov?: Record<string, { cisla: string[]; poloziek: number }> }) {
  // Tržby do VZAS tečú živé z PTmindera — excelový prepis sa nahradí pri
  // každom otvorení. `tik` len prekreslí strom po mutácii modulových polí.
  const [, tik] = useState(0);
  useEffect(() => {
    const cash: Record<string, number> = {};
    for (const m of monthlyFinance(data)) cash[m.month] = m.cash;
    if (nastavPrijmyZTrackera(cash)) tik((x) => x + 1);
  }, [data]);
  return (
    <>
      {/* Dve úrovne namiesto ôsmich pilulí v jednom rade. Osem plochých
          položiek je stena — oko ju číta celú pri každom prepnutí. Sekcie
          hovoria Jerryho jazykom (Tržby / Zisky / Dlhy / Nákupy) a listy
          si nechávajú PÔVODNÉ id, takže každý uložený aj Jarvisov odkaz
          (vzas|pnl, vzas|predikcia…) trafí presne tam, kam mieril. */}
      <SubTabs
        tabs={sekcie().map((x) => ({ id: x.id, label: x.label }))}
        value={sekciaPre(sub)}
        onChange={(id) => onSub(sekcie().find((x) => x.id === id)!.listy[0].id)}
      />
      {(() => {
        const sekcia = sekcie().find((x) => x.id === sekciaPre(sub))!;
        // Sekcia s jediným listom druhý riadok nepotrebuje — bol by to
        // jeden osamelý pill s tým istým menom.
        return sekcia.listy.length > 1 ? (
          <SubTabs tabs={sekcia.listy} value={sub} onChange={onSub} />
        ) : null;
      })()}
      {sub === "prehlad" && <PeniazePrehlad data={data} onNavigate={onNavigate} />}
      {["trzby", "sedenia", "predikcia"].includes(sub) && (
        <FinancieObsah data={data} clients={clients} focus={focus} sub={sub} onSub={onSub} />
      )}
      {/* Čím klienti platia — patrí k tržbám, lebo hovorí o tom, akou cestou
          tie tržby prišli. Klik na výsek otvorí tých klientov v Prevádzke. */}
      {sub === "trzby" && onNavigate && (
        <PlatobneKanaly data={data} clients={clients} onNavigate={onNavigate} />
      )}
      {sub === "pnl" && (
        <>
          <div style={{ fontSize: 11.5, color: C.textDim, margin: "0 0 10px", lineHeight: 1.5 }}>
            Tržby idú živé z knihy platieb, náklady od júla 2026 z Fio — mesiace do júna zostávajú z Excelu,
            aby sa dali oboje porovnať. Jednotlivé pohyby za mesiace z banky nájdeš nižšie
            v <b style={{ color: C.textMuted }}>Zapísané pohyby</b>, kde sa dá prehodiť kategória aj dopísať poznámka.
          </div>
          <PnlTab focus={focus} />
          {/* Pohyby patria k P&L: sú to riadky, z ktorých sú tie súčty poskladané.
              V Údajoch boli schované za rozbaľovačom a nedali sa nájsť.
              Skúšali sme ich odtiaľto odobrať (beta, 24.–25. 9. 2026) — Jerry
              na tom nevidel rozdiel, takže zostávajú. */}
          <div style={{ marginTop: 14 }}>
            <BankaUlozene focus={focus} pohybSplits={pohybSplits} onSplit={nastavPohybSplit} fakturyPohybov={fakturyPohybov} onNahratFaktury={onNavigate ? () => onNavigate("udaje") : undefined} />
          </div>
        </>
      )}
      {sub === "vyplaty" && (
        <>
          <SalaryTab sessions={data.sessions} />
          {/* Aj tu: výplaty sú riadky v banke, nie abstraktné číslo. */}
          <div style={{ marginTop: 14 }}>
            <BankaUlozene focus={focus} pohybSplits={pohybSplits} onSplit={nastavPohybSplit} fakturyPohybov={fakturyPohybov} onNahratFaktury={onNavigate ? () => onNavigate("udaje") : undefined} />
          </div>
        </>
      )}
      {sub === "cashflow" && <CashflowTab data={data} />}
      {sub === "jarek" && <JarekTab />}
      {sub === "nakupy" && <Nakupy />}
    </>
  );
}

// Výsledky stojí vedľa VZAS, nie v ňom: VZAS je účtovná pravda (P&L, výplaty,
// cashflow, dlhy), kým Výsledky odpovedajú na inú otázku — ako mi to ide voči
// tomu, čo som si predsavzal. KPI a Ciele už dávno nie sú len o peniazoch.
/** Podzáložky Výsledkov. Exportované, aby ich záložka Mesiac nemusela mať
 *  vlastnú kópiu — dva zoznamy tých istých obrazoviek sa raz rozídu. */
export const VYSLEDKY_LISTY = [
  { id: "kvartalne", label: "Kvartálne" },
  { id: "mesacne", label: "Mesačné" },
  { id: "kpi", label: "KPI" },
  { id: "ciele", label: "Ciele" },
  { id: "report", label: "Report" },
  { id: "dotaznik", label: "Dotazník" },
];

/**
 * PREŽITIE KLIENTOV PO KOHORTÁCH.
 *
 * Kokpit vedel, koľko klientov má dnes a koľko ich odišlo za mesiac. Nevedel
 * povedať to podstatnejšie: koľko z ľudí, čo prišli v marci, tu je po pol
 * roku. Podľa toho sa rozhoduje, či kupovať ďalších, alebo držať tých, čo
 * sú — nový klient za 2 000 Kč je dobrý obchod len vtedy, keď vydrží.
 *
 * Prázdne políčko znamená „kohorta na ten bod ešte nedozrela", nie nulu.
 * Rozdiel je dôležitý: nula by vyzerala ako odchod a ťahala priemer dole
 * práve v najnovších mesiacoch, kde je najviac ľudí.
 */
function KohortyTab({ clients }: { clients: Record<string, ClientAgg> }) {
  const koh = useMemo(() => kohortyKlientov(Object.values(clients) as never), [clients]);
  const priemer = useMemo(() => priemernePrezitie(koh), [koh]);
  const vidno = useMemo(() => [...koh].reverse().slice(0, 18), [koh]);

  const bunka = (ziju: number | null, prislo: number) => {
    if (ziju == null) return <span style={{ color: C.textDim }}>—</span>;
    const pct = prislo ? Math.round((ziju / prislo) * 100) : 0;
    const farba = pct >= 70 ? C.green : pct >= 40 ? C.orange : C.red;
    return (
      <span style={{ display: "inline-flex", alignItems: "baseline", gap: 6 }}>
        <b style={{ color: farba, fontVariantNumeric: "tabular-nums" }}>{pct} %</b>
        <span style={{ color: C.textDim, fontSize: 11 }}>{ziju}/{prislo}</span>
      </span>
    );
  };

  if (!koh.length) return <Empty>Zatiaľ nie sú sedenia, z ktorých by sa dali kohorty postaviť.</Empty>;

  return (
    <Card>
      <H3>
        <Info
          label="Prežitie klientov"
          text="Klient patrí do mesiaca svojho PRVÉHO tréningu. Po N mesiacoch sa počíta za žijúceho vtedy, keď má tréning v okne ±1 mesiac okolo toho bodu — nie keď má hocikedy neskôr aspoň jeden, lebo to by z jedného zabudnutého tréningu po roku urobilo verného klienta. Prázdne políčko = kohorta ešte nedozrela."
        />
      </H3>
      <div style={{ display: "flex", gap: 22, flexWrap: "wrap", margin: "10px 0 16px" }}>
        {BODY.map((n) => (
          <div key={n}>
            <div style={{ fontSize: 26, fontWeight: 800, color: C.text, lineHeight: 1.1 }}>
              {priemer[n] == null ? "—" : `${Math.round((priemer[n] as number) * 100)} %`}
            </div>
            <div style={{ fontSize: 11.5, color: C.textMuted }}>chodí po {n} mesiacoch</div>
          </div>
        ))}
      </div>
      <div style={{ overflowX: "auto" }}>
      <table style={tableStyle}>
        <thead>
          <tr>
            <th style={S.th}>Prišli v</th>
            <th style={{ ...S.th, textAlign: "right" }}>Ľudí</th>
            {BODY.map((n) => <th key={n} style={{ ...S.th, textAlign: "right" }}>po {n} mes.</th>)}
          </tr>
        </thead>
        <tbody>
          {vidno.map((x) => (
            <tr key={x.mesiac}>
              <td style={S.td}>{monthLabel(x.mesiac)}</td>
              <td style={{ ...S.td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{x.prislo}</td>
              {BODY.map((n) => <td key={n} style={{ ...S.td, textAlign: "right" }}>{bunka(x.ziju[n], x.prislo)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <div style={{ fontSize: 11.5, color: C.textDim, marginTop: 10, lineHeight: 1.55 }}>
        Priemer hore je vážený počtom ľudí a berie len dozreté kohorty. Mesiace, ktoré ešte nedozreli, doň nevstupujú vôbec.
      </div>
    </Card>
  );
}

export function Vysledky({
  data, onNavigate, clients, sixM, capacity, register, sub, onSub, skryVlastneTaby, focus,
}: {
  data: PSBData;
  onNavigate?: (tab: string) => void;
  /** Preklik z registra: otvor tento mesiac aj s otázkami. */
  focus?: { month?: string; nonce?: number } | null;
  clients: Record<string, ClientAgg>;
  sixM: SixMRow[];
  capacity: CapacityRow[];
  register: RegisterItem[];
  sub: string;
  onSub: (s: string) => void;
  /** V záložke Mesiac je riadok podzáložiek spoločný — tento sa skryje. */
  skryVlastneTaby?: boolean;
}) {
  const setSub = onSub;
  return (
    <>
      {!skryVlastneTaby && <SubTabs
        tabs={[
          { id: "kvartalne", label: "Kvartálne" },
          { id: "mesacne", label: "Mesačné" },
          { id: "kpi", label: "KPI" },
          { id: "kohorty", label: "Prežitie" },
          { id: "ciele", label: "Ciele" },
          { id: "report", label: "Report" },
          { id: "dotaznik", label: "Dotazník" },
        ]}
        value={sub}
        onChange={setSub}
      />}
      {sub === "kvartalne" && <KvartalneTab data={data} clients={clients} />}
      {sub === "mesacne" && <MesacneTab data={data} clients={clients} focus={focus} />}
      {sub === "kpi" && <KpiTab data={data} onNavigate={onNavigate} />}
      {sub === "kohorty" && <KohortyTab clients={clients} />}
      {sub === "ciele" && <CieleTab data={data} />}
      {sub === "report" && <Report data={data} clients={clients} sixM={sixM} capacity={capacity} register={register} />}
      {sub === "dotaznik" && <DotaznikVysledky />}
    </>
  );
}

/**
 * OTÁZKY MESIACA mimo tabuľky Výsledkov — krok „Otázky mesiaca" v karte
 * Uzávierka mesiaca vo Workspace (Jerry, 5. 10. 2026: „uzávierku chcem robiť
 * odtiaľto"). Ten istý riadok (`MonthNoteRow`) a to isté ukladanie, len
 * obalený do vlastnej tabuľky.
 */
export function OtazkyMesiaca({ mesiac, ja }: { mesiac: string; ja?: PersonKey }) {
  const [notes, setNotes] = useState<Record<string, MonthNote> | null>(null);
  useEffect(() => { fetchMonthNotes().then(setNotes); }, []);
  const mi = VZAS_MONTHS.indexOf(mesiac);
  if (mi < 0) return <div style={{ fontSize: 12, color: C.textDim }}>Mesiac {mesiacCely(mesiac)} vo VZAS nie je.</div>;
  // Formulár sa kreslí AŽ s načítanými odpoveďami: `useState` v riadku berie
  // hodnotu len pri prvom vykreslení a prázdny formulár by po uložení
  // prepísal, čo tam už bolo (pravidlo z 29. 8. 2026).
  if (!notes) return <div style={{ fontSize: 12, color: C.textDim }}>načítavam…</div>;
  return (
    <table style={{ width: "100%", borderCollapse: "collapse" }}>
      <tbody>
        <MonthNoteRow mi={mi} colSpan={1} notes={notes} ja={ja} onSaved={(nn) => setNotes((p) => ({ ...(p || {}), [nn.month]: nn }))} />
      </tbody>
    </table>
  );
}
