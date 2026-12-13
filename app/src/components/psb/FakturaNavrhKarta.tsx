import { spoluNavrhu, UDALOST_NAVRHU, type FakturaNavrh } from "../../lib/psb/fakturaNavrh";
import { C, mix } from "../../lib/psb/theme";

const kc = (n: number) => `${Math.round(n).toLocaleString("cs-CZ")} Kč`;

/**
 * Kartička návrhu faktúry v Jarvisovi (13. 12. 2026). Neukladá a nevystavuje
 * nič: klik pošle návrh do Faktúr, kde sa formulár vyplní a vedľa neho je
 * náhľad dokladu. Vystaví človek.
 */
export function FakturaNavrhKarta({ n, onOtvorene }: { n: FakturaNavrh; onOtvorene: () => void }) {
  return (
    <div style={{ marginTop: 6, padding: "10px 12px", borderRadius: 11, border: `1px solid ${mix(C.accent, 50)}`, background: mix(C.accent, 8) }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: C.accentLight, letterSpacing: 0.4, textTransform: "uppercase", marginBottom: 6 }}>Návrh faktúry</div>
      <div style={{ fontSize: 13, color: C.text, fontWeight: 600 }}>
        {n.firma ? `${n.firma} · ` : ""}{n.klient}
      </div>
      <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 6 }}>
        {[n.ico ? `IČ ${n.ico}` : "", n.email || "bez e-mailu", n.splatnostDni ? `splatnosť ${n.splatnostDni} dní` : ""].filter(Boolean).join(" · ")}
      </div>
      {n.polozky.map((p, i) => (
        <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5, color: C.text, padding: "2px 0" }}>
          <span>{p.ks > 1 ? `${p.ks}× ` : ""}{p.popis}</span><span>{kc(p.ks * p.cena)}</span>
        </div>
      ))}
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 700, color: C.text, borderTop: `1px solid ${C.border}`, marginTop: 4, paddingTop: 4 }}>
        <span>spolu</span><span>{kc(spoluNavrhu(n))}</span>
      </div>
      {n.naDalsi && <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 4 }}>{n.naDalsi} vznikne až prvým tréningom — faktúra sa k nemu pripojí sama.</div>}
      <button type="button"
        onClick={() => { window.dispatchEvent(new CustomEvent(UDALOST_NAVRHU, { detail: n })); onOtvorene(); }}
        style={{ marginTop: 9, padding: "7px 13px", borderRadius: 9, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${C.accent}`, background: mix(C.accent, 16), color: C.accentLight }}>
        Otvoriť vo Faktúrach
      </button>
      <span style={{ fontSize: 11.5, color: C.textDim, marginLeft: 8 }}>vystavíš tam ty, nič sa neposiela</span>
    </div>
  );
}
