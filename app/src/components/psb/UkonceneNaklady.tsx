import { useMemo, useState, type CSSProperties } from "react";

import { type UkoncenyNaklad } from "../../lib/psb/kontrolaNakladov";
import { monthLabel } from "../../lib/psb/format";
import { C, mix } from "../../lib/psb/theme";
import { nazovKategorie } from "../../lib/psb/vzas";
import { kategorieZoznam } from "./Banka";
import { Select } from "./ui";

const maly: CSSProperties = { fontSize: 12, color: C.textMuted, lineHeight: 1.5 };
const odkaz: CSSProperties = { border: "none", background: "none", padding: "4px 2px", color: C.accentLight, fontSize: 12, cursor: "pointer", fontFamily: "inherit" };

/**
 * UŽ SA NEPLATÍ — zoznam nákladov, ktoré skončili zámerne (1. 1. 2027).
 *
 * PTminder je zrušený a Kokpit sa na jeho decembrovú platbu aj tak pýtal:
 * poznal stav (platba neprišla), nie rozhodnutie. Tu sa rozhodnutie zapíše.
 */
export function UkonceneNaklady({ zoznam, chybaju, mesiac, onZmena }: {
  zoznam: UkoncenyNaklad[];
  /** Kategórie, na ktoré sa kontrola práve pýta — ponúknu sa prvé. */
  chybaju: string[];
  /** Mesiac, ktorý sa kontroluje (RRRR-MM). */
  mesiac: string;
  onZmena: (z: UkoncenyNaklad[]) => Promise<boolean>;
}) {
  const [otvorene, setOtvorene] = useState(false);
  const [kategoria, setKategoria] = useState("");
  const [od, setOd] = useState(mesiac);
  const [dovod, setDovod] = useState("");
  const [bezi, setBezi] = useState(false);
  const [chyba, setChyba] = useState("");
  const moznosti = useMemo(() => {
    const uz = new Set(zoznam.map((z) => z.kategoria));
    const vsetky = kategorieZoznam().map((k) => k.value).filter((k) => k.startsWith("fixne."));
    return [...new Set([...chybaju, ...vsetky])].filter((k) => !uz.has(k)).map((k) => ({ value: k, label: nazovKategorie(k) }));
  }, [zoznam, chybaju]);

  const uloz = async (z: UkoncenyNaklad[]) => {
    setBezi(true); setChyba("");
    const ok = await onZmena(z);
    setBezi(false);
    if (!ok) { setChyba("Nezapísalo sa, skús znova."); return; }
    setOtvorene(false); setKategoria(""); setDovod("");
  };

  return (
    <div style={{ marginTop: 8, marginBottom: 8 }}>
      {zoznam.map((z) => (
        <div key={z.kategoria} style={{ ...maly, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <span>{nazovKategorie(z.kategoria)}: od {monthLabel(z.ukonceneOd)} sa neplatí{z.dovod ? ` · ${z.dovod}` : ""}</span>
          <button disabled={bezi} style={odkaz} onClick={() => void uloz(zoznam.filter((x) => x.kategoria !== z.kategoria))}>vrátiť</button>
        </div>
      ))}
      {!otvorene
        ? <button style={odkaz} onClick={() => { setOtvorene(true); setKategoria(chybaju[0] || ""); setOd(mesiac); }}>+ Náklad, ktorý sa už neplatí</button>
        : (
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "8px 0" }}>
            <Select value={kategoria} onChange={setKategoria} options={[{ value: "", label: "Vyber náklad" }, ...moznosti]} />
            <label style={maly}>od mesiaca{" "}
              <input type="month" value={od} onChange={(e) => setOd(e.target.value)} style={{ padding: "5px 7px", borderRadius: 6, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12.5, fontFamily: "inherit" }} />
            </label>
            <input value={dovod} onChange={(e) => setDovod(e.target.value)} placeholder="Dôvod (nemusí byť)" style={{ flex: "1 1 160px", minWidth: 0, padding: "6px 8px", borderRadius: 6, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12.5, fontFamily: "inherit" }} />
            <button
              disabled={bezi || !kategoria || !/^\d{4}-\d{2}$/.test(od)}
              style={{ padding: "6px 12px", borderRadius: 7, border: `1px solid ${C.accent}`, background: mix(C.accent, 16), color: C.accentLight, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit", opacity: bezi || !kategoria ? 0.5 : 1 }}
              onClick={() => void uloz([...zoznam, { kategoria, ukonceneOd: od, ...(dovod.trim() ? { dovod: dovod.trim() } : {}) }])}
            >{bezi ? "Ukladám…" : "Uložiť"}</button>
            <button style={odkaz} onClick={() => setOtvorene(false)}>zrušiť</button>
          </div>
        )}
      {chyba && <div style={{ fontSize: 12, color: C.red }}>{chyba}</div>}
    </div>
  );
}
