import { useState } from "react";
import { C, mix } from "../../lib/psb/theme";

/**
 * VŠETKO NARAZ — jeden súbor s celou databázou pre rozbor s AI (Jerry,
 * 30. 11. 2026). Server vydáva tabuľky po kúskoch (`/api/export-ai`), súbor
 * sa skladá tu a stiahne sa bez toho, aby ho worker držal celý v pamäti.
 *
 * Nie je to záloha: tá je v Uzávierke (`/api/export`) a nesie aj súbory
 * v base64 na obnovu. Tento súbor je na čítanie — so schémou a bez kľúčov.
 * Zlyhaná tabuľka sa NEZAMLČÍ: súbor ju nesie s chybou a obrazovka ju vymenuje.
 */
type Zoznam = { ok?: boolean; error?: string; uvod?: string; schema?: string; vynechane?: string[]; tabulky?: { nazov: string; riadkov: number }[] };
type Kus = { ok?: boolean; error?: string; riadky?: Record<string, unknown>[]; koniec?: boolean };

const den = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Prague" });

export function ExportVsetko() {
  const [bezi, setBezi] = useState(false);
  const [stav, setStav] = useState("");
  const [chyba, setChyba] = useState("");

  const stiahni = async () => {
    setBezi(true); setChyba(""); setStav("Zisťujem, čo je v databáze…");
    try {
      const z = (await fetch("/api/export-ai", { credentials: "same-origin", cache: "no-store" }).then((r) => r.json())) as Zoznam;
      if (!z.ok || !z.tabulky) throw new Error(z.error || "Zoznam tabuliek sa nenačítal.");
      const spolu = z.tabulky.reduce((n, t) => n + t.riadkov, 0);
      const tabulky: Record<string, { riadkov: number; stlpce: string[]; riadky: Record<string, unknown>[]; chyba?: string }> = {};
      const zlyhali: string[] = [];
      let hotovo = 0;
      for (const t of z.tabulky) {
        const riadky: Record<string, unknown>[] = [];
        let od = 0, chybaTab = "";
        for (;;) {
          setStav(`${t.nazov} · ${hotovo.toLocaleString("cs-CZ")} z ${spolu.toLocaleString("cs-CZ")} riadkov`);
          const k = (await fetch(`/api/export-ai?tabulka=${encodeURIComponent(t.nazov)}&od=${od}`, { credentials: "same-origin", cache: "no-store" })
            .then((r) => r.json()).catch(() => ({ ok: false, error: "spojenie zlyhalo" }))) as Kus;
          if (!k.ok) { chybaTab = k.error || "nenačítala sa"; break; }
          riadky.push(...(k.riadky || []));
          hotovo += (k.riadky || []).length;
          od += (k.riadky || []).length;
          if (k.koniec || !(k.riadky || []).length) break;
        }
        if (chybaTab) zlyhali.push(`${t.nazov} (${chybaTab})`);
        tabulky[t.nazov] = { riadkov: riadky.length, stlpce: riadky[0] ? Object.keys(riadky[0]) : [], riadky, ...(chybaTab ? { chyba: chybaTab } : {}) };
      }
      const subor = { uvod: z.uvod, vytvorene: new Date().toISOString(), vynechane_tabulky: z.vynechane, zlyhali, schema: z.schema, tabulky };
      const blob = new Blob([JSON.stringify(subor)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `kokpit-vsetko-${den()}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      setStav(`Stiahnuté: ${Object.keys(tabulky).length} tabuliek, ${hotovo.toLocaleString("cs-CZ")} riadkov, ${(blob.size / 1_048_576).toFixed(1)} MB.`);
      if (zlyhali.length) setChyba(`Nenačítalo sa: ${zlyhali.join(", ")}. V súbore sú označené, skús to znova.`);
    } catch (e) {
      setStav("");
      setChyba(`Export sa nepodaril: ${String(e instanceof Error ? e.message : e)}`);
    } finally {
      setBezi(false);
    }
  };

  return (
    <div style={{ padding: "12px 14px", borderRadius: 11, border: `1px solid ${mix(C.accent, 40)}`, background: mix(C.accent, 6), margin: "0 0 14px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: C.text }}>Všetko naraz — export pre AI</div>
        <button onClick={() => void stiahni()} disabled={bezi}
          style={{ padding: "7px 14px", borderRadius: 8, border: `1px solid ${mix(C.accent, 55)}`, background: mix(C.accent, 14), color: C.accentLight, fontSize: 12.5, fontWeight: 700, cursor: bezi ? "default" : "pointer", fontFamily: "inherit" }}>
          {bezi ? "Sťahujem…" : "⬇ Stiahnuť všetko"}
        </button>
      </div>
      <div style={{ fontSize: 12, color: C.textMuted, marginTop: 6, lineHeight: 1.55 }}>
        Celá databáza Kokpitu v jednom súbore — každá tabuľka, každý riadok, s popisom, ako ju čítať.
        Nahraj ho do Clauda a pýtaj sa. Bez hesiel, tokenov a súborov v base64; anamnézy a fotky sú šifrované.
        Sú v ňom osobné a zdravotné údaje klientov — nezdieľaj ho.
      </div>
      {stav && <div style={{ fontSize: 12, color: bezi ? C.textMuted : C.green, marginTop: 6 }}>{stav}</div>}
      {chyba && <div style={{ fontSize: 12, color: C.red, marginTop: 6 }}>{chyba}</div>}
    </div>
  );
}
