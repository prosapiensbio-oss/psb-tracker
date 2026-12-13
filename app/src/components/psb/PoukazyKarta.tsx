import { useState, type CSSProperties } from "react";
import { CENNIK } from "../../lib/psb/cennik";
import { dnesPraha } from "../../lib/psb/cas";
import { fmtCZK, fmtDMY } from "../../lib/psb/format";
import { oznam } from "../../lib/psb/obnovaSignal";
import { C, mix } from "../../lib/psb/theme";
import { CENA_UVODNEHO } from "../../lib/psb/sedeniaZKalendara";
import { NAZOV_UVODNEHO } from "../../lib/psb/workspaceKroky";
import {
  koncia, NA_SUMU, NAZOV_SPOSOBU, otvorene, platiHned, platnostPoukazu, popisPoukazu, SPOSOBY_POUKAZU,
  type PoukazSoStavom, type SposobPoukazu,
} from "../../lib/psb/poukazy";
import { VyberMena } from "./VyberMena";
import { NadpisSekcie } from "./WorkspaceKroky";

/**
 * POUKAZY v kroku Platby a balíčky (návrh A, Jerry 13. 12. 2026: „vyhráva A,
 * postav to naostro a k platbám pridaj ešte faktúra").
 *
 * Predaj sa zapisuje tu; platba z banky sa poukazu priradí v riadku príjmu
 * (tlačidlo „Priradiť k poukazu"); uplatnenie je tu aj pri dlžníkovi.
 * Všetko ide cez `/api/poukazy` a po zápise sa dáta načítajú znova.
 */

/** Na čo sa dá poukaz predať — úvodný, cenník bez „Doplnenia", alebo suma. */
const MOZNOSTI = [
  { nazov: NAZOV_UVODNEHO, cena: CENA_UVODNEHO },
  ...CENNIK.filter((s) => s.cena && s.hodiny).map((s) => ({ nazov: s.nazov, cena: s.cena as number })),
  { nazov: NA_SUMU, cena: 0 },
];

async function posli(telo: Record<string, unknown>): Promise<{ ok: boolean; error?: string; cislo?: string; zrusene?: string[]; balicek?: boolean }> {
  try {
    const r = await fetch("/api/poukazy", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(telo) });
    const t = await r.text();
    try { return JSON.parse(t); } catch { return { ok: false, error: `Server neodpovedal (${r.status}): ${t.slice(0, 300)}` }; }
  } catch (e) {
    return { ok: false, error: `Spojenie zlyhalo: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export function PoukazyKarta({ poukazy, mena, onZmena, onFaktura, uzke, kupujuciPevny, lenPredaj }: {
  poukazy: PoukazSoStavom[];
  mena: string[];
  onZmena: () => void;
  /** Otvorí kartu Faktúry s predvyplnenou položkou; chýba, keď ju prihlásený nemá. */
  onFaktura?: (p: { klient: string; popis: string; cena: number }) => void;
  uzke?: boolean;
  /** Profil klienta: kupujúci je ten, koho profil je otvorený. */
  kupujuciPevny?: string;
  /** Profil klienta: len tlačidlo a formulár predaja, bez zoznamu (ten má profil svoj). */
  lenPredaj?: boolean;
}) {
  const [formular, setFormular] = useState(false);
  const [kupujuci, setKupujuci] = useState(kupujuciPevny || "");
  const [naCo, setNaCo] = useState(MOZNOSTI[0].nazov);
  const [cena, setCena] = useState(String(MOZNOSTI[0].cena));
  const [sposob, setSposob] = useState<SposobPoukazu>("hotovost");
  const [faktura, setFaktura] = useState("");
  const [predane, setPredane] = useState(dnesPraha());
  const [poznamka, setPoznamka] = useState("");
  const [pracujem, setPracujem] = useState("");
  const [chyba, setChyba] = useState("");
  const [hlaska, setHlaska] = useState("");
  const [poslednyPredaj, setPoslednyPredaj] = useState<{ cislo: string; kupujuci: string; popis: string; cena: number; sposob: SposobPoukazu } | null>(null);
  const [uplatnit, setUplatnit] = useState("");
  const [komu, setKomu] = useState("");
  const [viac, setViac] = useState("");
  const [archiv, setArchiv] = useState(false);

  const otv = otvorene(poukazy);
  const ostatne = poukazy.filter((p) => !otv.includes(p)).sort((a, b) => b.predane.localeCompare(a.predane));
  const konciace = new Map(koncia(poukazy, dnesPraha()).map((k) => [k.cislo, k.dni]));

  const predaj = async () => {
    setChyba(""); setHlaska(""); setPracujem("predaj");
    const j = await posli({ akcia: "predaj", kupujuci, naCo, cena: Number(cena) || 0, sposob, faktura, predane, poznamka });
    setPracujem("");
    if (!j.ok || !j.cislo) { setChyba(j.error || "Nepodarilo sa uložiť."); return; }
    const popis = popisPoukazu({ naCo, cena: Number(cena) || 0 });
    setPoslednyPredaj({ cislo: j.cislo, kupujuci, popis, cena: Number(cena) || 0, sposob });
    setFormular(false); setKupujuci(kupujuciPevny || ""); setFaktura(""); setPoznamka(""); setPredane(dnesPraha());
    oznam("peniaze"); onZmena();
  };

  const akcia = async (kluc: string, telo: Record<string, unknown>, ok: (j: Awaited<ReturnType<typeof posli>>) => string) => {
    setChyba(""); setHlaska(""); setPracujem(kluc);
    const j = await posli(telo);
    setPracujem("");
    if (!j.ok) { setChyba(j.error || "Nepodarilo sa uložiť."); return; }
    setHlaska(ok(j)); setUplatnit(""); setKomu(""); setViac("");
    oznam("peniaze"); onZmena();
  };

  const stitok = (p: PoukazSoStavom) => {
    const [text, farba] = p.stav === "zaplateny" ? ["zaplatené", C.green]
      : p.stav === "caka" ? [p.sposob === "faktura" ? "čaká na faktúru" : "čaká na banku", C.orange]
      : p.stav === "uplatneny" ? [`uplatnil(a) ${p.uplatnene?.klient || ""}`, C.blue]
      : p.stav === "prepadol" ? ["prepadol", C.textDim] : ["zrušený", C.textDim];
    return <span style={{ fontSize: 10.5, fontWeight: 600, borderRadius: 99, padding: "1px 8px", color: farba, background: mix(farba, 16), whiteSpace: "nowrap" }}>{text}</span>;
  };

  const chip = (on: boolean): CSSProperties => ({
    fontSize: 12, borderRadius: 99, padding: "4px 11px", cursor: "pointer", fontFamily: "inherit",
    border: `1px solid ${on ? C.accent : C.border}`, color: on ? C.accentLight : C.textMuted, background: on ? mix(C.accent, 16) : "transparent",
  });
  const pole: CSSProperties = { padding: "6px 9px", borderRadius: 8, fontSize: 13, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontFamily: "inherit", minWidth: 0 };
  const tlacidlo = (hl: boolean): CSSProperties => ({
    padding: "6px 12px", borderRadius: 9, fontSize: 12.5, fontWeight: hl ? 600 : 500, cursor: "pointer", fontFamily: "inherit",
    border: `1px solid ${hl ? mix(C.green, 55) : C.border}`, background: hl ? mix(C.green, 14) : "transparent", color: hl ? C.green : C.textMuted,
  });
  const riadok: CSSProperties = { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "7px 0", borderBottom: `1px solid ${mix(C.border, 35)}`, fontSize: 12.5 };
  const kod: CSSProperties = { fontFamily: "ui-monospace, Menlo, monospace", fontSize: 11.5, color: C.accentLight, background: mix(C.accent, 14), borderRadius: 6, padding: "1px 6px" };
  const stitokPola: CSSProperties = { fontSize: 12, color: C.textMuted, width: uzke ? "100%" : 96, flexShrink: 0 };
  const radPola: CSSProperties = { display: "flex", gap: uzke ? 4 : 10, alignItems: "center", flexWrap: "wrap", marginBottom: 8 };

  return (
    <div style={{ margin: "6px 0 14px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        {lenPredaj ? <span /> : <NadpisSekcie pocet={otv.length}>Poukazy</NadpisSekcie>}
        {!formular && <button onClick={() => { setFormular(true); setPoslednyPredaj(null); setHlaska(""); }} style={{ ...tlacidlo(false), color: C.accentLight, borderColor: mix(C.accent, 55), background: mix(C.accent, 16), fontWeight: 600 }}>+ Predaný poukaz</button>}
      </div>

      {formular && (
        <div style={{ padding: "10px 12px", borderRadius: 10, border: `1px solid ${mix(C.accent, 45)}`, background: mix(C.accent, 5), margin: "6px 0 10px" }}>
          <div style={radPola}>
            <span style={stitokPola}>Kúpil(a)</span>
            <div style={{ flex: "1 1 220px", minWidth: 0 }}><VyberMena hodnota={kupujuci} mena={mena} onZmen={setKupujuci} placeholder="meno kupujúceho (nemusí byť klient)" style={{ ...pole, width: "100%" }} /></div>
          </div>
          <div style={radPola}>
            <span style={stitokPola}>Na čo</span>
            <select value={naCo} onChange={(e) => { const m = MOZNOSTI.find((x) => x.nazov === e.target.value); setNaCo(e.target.value); setCena(m && m.cena ? String(m.cena) : ""); }} style={{ ...pole, flex: "1 1 220px" }}>
              {MOZNOSTI.map((m) => <option key={m.nazov} value={m.nazov}>{m.nazov === NA_SUMU ? "suma v Kč (poukaz na peniaze)" : `${m.nazov} · ${fmtCZK(m.cena)}`}</option>)}
            </select>
          </div>
          <div style={radPola}>
            <span style={stitokPola}>Cena</span>
            <input value={cena} inputMode="numeric" onChange={(e) => setCena(e.target.value.replace(/[^\d]/g, ""))} style={{ ...pole, width: 110, textAlign: "right" }} />
            <span style={{ fontSize: 11.5, color: C.textDim }}>Kč — prepíš pri zľave</span>
          </div>
          <div style={radPola}>
            <span style={stitokPola}>Zaplatené</span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {SPOSOBY_POUKAZU.map((s) => <button key={s} onClick={() => setSposob(s)} style={chip(sposob === s)}>{s === "prevod" ? "prevod (čakám na banku)" : NAZOV_SPOSOBU[s]}</button>)}
            </div>
          </div>
          {sposob === "faktura" && (
            <div style={radPola}>
              <span style={stitokPola}>Číslo faktúry</span>
              <input value={faktura} onChange={(e) => setFaktura(e.target.value)} placeholder="ak už je vystavená" style={{ ...pole, width: 150 }} />
              <span style={{ fontSize: 11.5, color: C.textDim }}>Faktúru vystavíš po uložení. Platba z banky sa k poukazu ponúkne podľa faktúry alebo sumy.</span>
            </div>
          )}
          <div style={radPola}>
            <span style={stitokPola}>Predané</span>
            <input type="date" value={predane} onChange={(e) => setPredane(e.target.value)} style={{ ...pole, width: 150 }} />
            <span style={{ fontSize: 11.5, color: C.textDim }}>platí do {fmtDMY(platnostPoukazu(predane || dnesPraha()))} — 6 mesiacov</span>
          </div>
          <div style={radPola}>
            <span style={stitokPola}>Poznámka</span>
            <input value={poznamka} onChange={(e) => setPoznamka(e.target.value)} placeholder="napr. pre manžela" style={{ ...pole, flex: "1 1 220px" }} />
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button onClick={() => void predaj()} disabled={pracujem === "predaj" || kupujuci.trim().length < 3 || !(Number(cena) > 0)} style={{ ...tlacidlo(true), opacity: kupujuci.trim().length >= 3 && Number(cena) > 0 ? 1 : 0.5 }}>
              {pracujem === "predaj" ? "ukladám…" : "Uložiť poukaz"}
            </button>
            <button onClick={() => setFormular(false)} style={tlacidlo(false)}>Zrušiť</button>
            <span style={{ fontSize: 11.5, color: C.textDim }}>
              {platiHned(sposob) ? "Tržba sa zapíše hneď, v mesiaci predaja." : "Tržba sa zapíše, keď poukazu priradíš platbu z banky."}
            </span>
          </div>
        </div>
      )}

      {poslednyPredaj && (
        <div style={{ fontSize: 12.5, color: C.green, margin: "4px 0 8px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span>✓ Uložené ako <span style={kod}>{poslednyPredaj.cislo}</span> — toto číslo napíš na poukaz.</span>
          {poslednyPredaj.sposob === "faktura" && onFaktura && (
            <button onClick={() => onFaktura({ klient: poslednyPredaj.kupujuci, popis: `Dárkový poukaz ${poslednyPredaj.cislo} — ${poslednyPredaj.popis}`, cena: poslednyPredaj.cena })} style={tlacidlo(true)}>
              Vystaviť faktúru
            </button>
          )}
        </div>
      )}
      {chyba && <div style={{ fontSize: 12.5, color: C.red, margin: "4px 0 8px" }}>{chyba}</div>}
      {hlaska && <div style={{ fontSize: 12.5, color: C.green, margin: "4px 0 8px" }}>{hlaska}</div>}

      {!lenPredaj && otv.map((p) => {
        const dni = konciace.get(p.cislo);
        return (
          <div key={p.cislo} style={riadok}>
            <span style={kod}>{p.cislo}</span>
            <span style={{ fontWeight: 600, minWidth: uzke ? 0 : 140 }}>{p.kupujuci}</span>
            <span style={{ flex: "1 1 180px", color: C.textMuted, fontSize: 11.5 }}>
              {popisPoukazu(p)} · {fmtCZK(p.cena)} · {NAZOV_SPOSOBU[p.sposob]}{p.faktura ? ` ${p.faktura}` : ""} {fmtDMY(p.predane)}
              {p.poznamka ? ` · ${p.poznamka}` : ""}
              {p.stav === "caka" && p.zaplatene > 0 ? ` · prišlo ${fmtCZK(p.zaplatene)}` : ""}
            </span>
            {stitok(p)}
            <span style={{ fontSize: 11.5, color: dni != null ? (dni < 0 ? C.orange : C.accentLight) : C.textDim, minWidth: 70, textAlign: "right" }}>
              {dni != null && dni < 0 ? `skončil ${fmtDMY(p.platiDo)}` : `do ${fmtDMY(p.platiDo)}`}
            </span>
            {p.stav === "zaplateny" && <button onClick={() => { setUplatnit(uplatnit === p.cislo ? "" : p.cislo); setKomu(""); }} style={tlacidlo(true)}>uplatniť</button>}
            <button onClick={() => setViac(viac === p.cislo ? "" : p.cislo)} aria-label="Ďalšie možnosti" style={{ ...tlacidlo(false), padding: "6px 9px" }}>⋯</button>
            {uplatnit === p.cislo && (
              <div style={{ flexBasis: "100%", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "4px 0 2px" }}>
                <span style={{ fontSize: 12, color: C.textMuted }}>Kto prišiel s poukazom:</span>
                <div style={{ flex: "1 1 220px", minWidth: 0 }}><VyberMena hodnota={komu} mena={mena} onZmen={setKomu} placeholder="meno obdarovaného" style={{ ...pole, width: "100%" }} autoFocus /></div>
                <button disabled={komu.trim().length < 3 || pracujem === p.cislo} onClick={() => void akcia(p.cislo, { akcia: "uplatni", cislo: p.cislo, klient: komu.trim() }, (j) =>
                  `Poukaz ${p.cislo} uplatnený — ${komu.trim()}${j.balicek ? ` má ${p.naCo}` : " má peniaze z poukazu"} a nič nedlží.${j.zrusene?.length ? ` Nahradený: ${j.zrusene.join(", ")}.` : ""}`)}
                  style={{ ...tlacidlo(true), opacity: komu.trim().length >= 3 ? 1 : 0.5 }}>
                  {pracujem === p.cislo ? "…" : "Uplatniť"}
                </button>
                <span style={{ flexBasis: "100%", fontSize: 11, color: C.textDim }}>
                  {p.naCo === NA_SUMU || p.naCo === NAZOV_UVODNEHO
                    ? "Platba z poukazu sa presunie na neho a pokryje jeho balíček. Tržba ostane v mesiaci predaja."
                    : `Vznikne mu ${p.naCo} od prvého tréningu po predaji, zaplatený poukazom. Automatický balíček (napr. úvodný), ktorý mu medzitým vznikol, sa zruší. Tržba ostane v mesiaci predaja.`}
                </span>
              </div>
            )}
            {viac === p.cislo && (
              <div style={{ flexBasis: "100%", display: "flex", gap: 8, flexWrap: "wrap", padding: "4px 0 2px" }}>
                <button onClick={() => void akcia(p.cislo, { akcia: "prepadol", cislo: p.cislo }, () => `Poukaz ${p.cislo} prepadol — peniaze ostávajú v tržbách.`)} style={tlacidlo(false)}>
                  prepadol — nikto neprišiel, peniaze ostávajú
                </button>
                <button onClick={() => void akcia(p.cislo, { akcia: "zrus", cislo: p.cislo }, () => `Poukaz ${p.cislo} zrušený${p.zaplatene > 0 ? " aj s ručne zapísanou platbou" : ""}.`)} style={{ ...tlacidlo(false), color: C.red }}>
                  zrušiť — zapísaný omylom
                </button>
              </div>
            )}
          </div>
        );
      })}
      {!lenPredaj && !otv.length && !formular && <div style={{ fontSize: 12, color: C.textDim, padding: "4px 0" }}>Žiadny neuplatnený poukaz.</div>}

      {!lenPredaj && ostatne.length > 0 && (
        <div style={{ marginTop: 6 }}>
          <button onClick={() => setArchiv((v) => !v)} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 12, color: C.textMuted }}>
            {archiv ? "▾" : "▸"} Uplatnené, prepadnuté a zrušené ({ostatne.length})
          </button>
          {archiv && ostatne.map((p) => (
            <div key={p.cislo} style={{ ...riadok, opacity: 0.8 }}>
              <span style={kod}>{p.cislo}</span>
              <span style={{ minWidth: uzke ? 0 : 140 }}>{p.kupujuci}</span>
              <span style={{ flex: "1 1 180px", color: C.textMuted, fontSize: 11.5 }}>{popisPoukazu(p)} · {fmtCZK(p.cena)} · {fmtDMY(p.predane)}</span>
              {stitok(p)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Tlačidlo pri dlžníkovi: „Zaplatil(a) poukazom" s výberom zaplateného poukazu. */
export function UplatnitPoukazom({ klient, poukazy, onZmena }: { klient: string; poukazy: PoukazSoStavom[]; onZmena: () => void }) {
  const [otvorene, setOtvorene] = useState(false);
  const [pracujem, setPracujem] = useState("");
  const [chyba, setChyba] = useState("");
  const zaplatene = poukazy.filter((p) => p.stav === "zaplateny");
  if (!zaplatene.length) return null;
  return (
    <div style={{ flexBasis: "100%", margin: "2px 0 4px" }}>
      <button onClick={() => setOtvorene((v) => !v)} style={{ padding: "5px 11px", borderRadius: 9, fontSize: 12, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${mix(C.green, 55)}`, background: mix(C.green, 12), color: C.green, fontWeight: 600 }}>
        Zaplatil(a) poukazom {otvorene ? "▴" : "▾"}
      </button>
      {otvorene && (
        <div style={{ marginTop: 6, border: `1px solid ${mix(C.accent, 45)}`, borderRadius: 10, overflow: "hidden", background: C.surface }}>
          {zaplatene.map((p) => (
            <button key={p.cislo} disabled={!!pracujem} onClick={() => void (async () => {
              setPracujem(p.cislo); setChyba("");
              const j = await posli({ akcia: "uplatni", cislo: p.cislo, klient });
              setPracujem("");
              if (!j.ok) { setChyba(j.error || "Nepodarilo sa uložiť."); return; }
              setOtvorene(false); oznam("peniaze"); onZmena();
            })()}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "8px 10px", border: "none", borderBottom: `1px solid ${mix(C.border, 35)}`, background: "transparent", color: C.text, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}>
              <span style={{ fontFamily: "ui-monospace, Menlo, monospace", color: C.accentLight }}>{p.cislo}</span> · {popisPoukazu(p)} · od {p.kupujuci} · {fmtCZK(p.cena)}
              {pracujem === p.cislo ? " …" : ""}
            </button>
          ))}
        </div>
      )}
      {chyba && <div style={{ fontSize: 12, color: C.red, marginTop: 4 }}>{chyba}</div>}
    </div>
  );
}
