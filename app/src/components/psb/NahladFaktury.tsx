import { DODAVATEL, den } from "../../lib/psb/vydanaFaktura";
import { C, mix } from "../../lib/psb/theme";

/**
 * NÁHĽAD DOKLADU VEDĽA FORMULÁRA (návrh B, Jerry 13. 12. 2026: „vyhráva B").
 *
 * Kreslí to, čo odíde klientovi, priamo z rozpísaného formulára — bez
 * servera a bez čísla (to dostane faktúra až pri vystavení). Účel je vidieť
 * chybu skôr, než dostane číslo: firma, ktorá chýba, suma, ktorá nesedí
 * s balíčkom, položka bez ceny.
 */
type Odberatel = { firma: string; ico: string; dic: string; ulica: string; psc: string; mesto: string; stat: string; email: string };
type Polozka = { popis: string; ks: number; cena: number; meno: string };

const kc = (n: number) => `${n.toLocaleString("cs-CZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Kč`;

export function NahladFaktury({ klient, odberatel: o, vystavene, splatnost, polozky, poznamka, naDalsi, cenaBalicka, neulozene }: {
  klient: string; odberatel: Odberatel; vystavene: string; splatnost: string;
  polozky: Polozka[]; poznamka: string; naDalsi: string; cenaBalicka: number | null; neulozene: boolean;
}) {
  const spolu = polozky.reduce((a, p) => a + p.ks * p.cena, 0);
  const hlavna = polozky[0];
  const nesedi = cenaBalicka != null && hlavna && hlavna.ks * hlavna.cena !== cenaBalicka;
  const chyby: string[] = [];
  if (!klient) chyby.push("chýba klient");
  if (polozky.some((p) => !p.popis.trim())) chyby.push("položka bez popisu");
  if (polozky.some((p) => !(p.ks * p.cena))) chyby.push("položka bez sumy");
  if (!o.email.trim()) chyby.push("chýba e-mail — faktúra sa nebude mať kam poslať");
  if (nesedi) chyby.push(`suma nesedí s balíčkom (${kc(cenaBalicka!)})`);
  const zlta = { background: mix(C.orange, 30), borderRadius: 3, padding: "0 3px" } as const;
  const sivy = "#5b6b63";

  return (
    <div>
      <div style={{ fontSize: 11, fontWeight: 700, color: C.textDim, letterSpacing: 0.4, textTransform: "uppercase", margin: "2px 0 6px" }}>Takto to uvidí klient</div>
      <div style={{ background: "#fbfaf6", color: "#1a2e24", borderRadius: 10, padding: "18px 18px 14px", fontSize: 12, lineHeight: 1.45, boxShadow: "0 6px 24px rgba(0,0,0,.25)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 0.5 }}>FAKTURA</div>
            <div style={{ color: sivy, fontSize: 11 }}>č. pridelí sa pri vystavení · {DODAVATEL.dph.toLowerCase()}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontWeight: 700 }}>ProSapiens Biomechanic</div>
            <div style={{ color: sivy, fontSize: 11 }}>{DODAVATEL.meno} · IČ {DODAVATEL.ico}</div>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: 12, borderTop: "1px solid #e4e1d8", paddingTop: 10, marginBottom: 10 }}>
          <div>
            <div style={{ color: sivy, fontSize: 10, fontWeight: 700, textTransform: "uppercase" }}>Odběratel</div>
            {o.firma.trim() || o.ico.trim() ? (
              <>
                <div style={{ fontWeight: 700 }}>{o.firma || <span style={zlta}>bez názvu firmy</span>}</div>
                {(o.ulica || o.mesto) && <div>{o.ulica}{o.ulica && <br />}{[o.psc, o.mesto].filter(Boolean).join(" ")}</div>}
                <div>{o.ico ? `IČ ${o.ico}` : ""}{o.dic ? ` · DIČ ${o.dic}` : ""}</div>
              </>
            ) : (
              <div style={{ fontWeight: 700 }}>{klient || <span style={zlta}>vyber klienta</span>}</div>
            )}
            <div style={{ color: sivy, fontSize: 11 }}>{o.email || <span style={zlta}>bez e-mailu</span>}</div>
            {neulozene && <div style={{ color: "#a0620b", fontSize: 10.5, marginTop: 2 }}>údaje sa uložia pri vystavení</div>}
          </div>
          <div>
            <div style={{ color: sivy, fontSize: 10, fontWeight: 700, textTransform: "uppercase" }}>Vystavení / splatnost</div>
            <div>{vystavene ? den(vystavene) : "—"}</div>
            <div style={{ fontWeight: 700 }}>{splatnost ? den(splatnost) : "—"}</div>
            {(o.firma.trim() || o.ico.trim()) && klient && (
              <>
                <div style={{ color: sivy, fontSize: 10, fontWeight: 700, textTransform: "uppercase", marginTop: 6 }}>Kontakt</div>
                <div>{klient}</div>
              </>
            )}
          </div>
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr style={{ color: sivy, fontSize: 10, textTransform: "uppercase", textAlign: "left" }}>
              <th style={{ padding: "4px 0", fontWeight: 700 }}>Položka</th>
              <th style={{ padding: "4px 6px", fontWeight: 700, textAlign: "right" }}>Ks</th>
              <th style={{ padding: "4px 0", fontWeight: 700, textAlign: "right" }}>Celkem</th>
            </tr>
          </thead>
          <tbody>
            {polozky.map((p, i) => (
              <tr key={i} style={{ borderTop: "1px solid #ece9e0" }}>
                <td style={{ padding: "5px 0" }}>
                  {p.popis.trim() || <span style={zlta}>bez popisu</span>}
                  {p.meno && <div style={{ color: sivy, fontSize: 10.5 }}>{p.meno}</div>}
                </td>
                <td style={{ padding: "5px 6px", textAlign: "right" }}>{p.ks || "—"}</td>
                <td style={{ padding: "5px 0", textAlign: "right", whiteSpace: "nowrap" }}>
                  <span style={i === 0 && nesedi ? zlta : !(p.ks * p.cena) ? zlta : undefined}>{kc(p.ks * p.cena)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderTop: "2px solid #1a2e24", marginTop: 6, paddingTop: 8 }}>
          <span style={{ fontWeight: 700 }}>K úhradě</span>
          <span style={{ fontSize: 18, fontWeight: 800 }}>{kc(spolu)}</span>
        </div>
        <div style={{ color: sivy, fontSize: 10.5, marginTop: 8 }}>
          QR platba · účet {DODAVATEL.ucet}{poznamka.trim() ? ` · ${poznamka.trim()}` : ""}
        </div>
      </div>
      <div style={{ marginTop: 8, fontSize: 11.5, color: chyby.length ? C.orange : C.green }}>
        {chyby.length ? `Pred vystavením: ${chyby.join(" · ")}` : "Doklad je úplný."}
      </div>
      {naDalsi && (
        <div style={{ marginTop: 4, fontSize: 11.5, color: C.textMuted }}>{naDalsi} vznikne prvým tréningom a faktúra sa k nemu pripojí sama.</div>
      )}
    </div>
  );
}
