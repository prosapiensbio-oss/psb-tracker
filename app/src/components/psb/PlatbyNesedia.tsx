import { useState, type CSSProperties } from "react";
import { dnesPraha } from "../../lib/psb/cas";
import { fmtCZK, fmtDMY } from "../../lib/psb/format";
import { oznam } from "../../lib/psb/obnovaSignal";
import { nazovProduktu } from "../../lib/psb/nazvyProduktov";
import { C, mix } from "../../lib/psb/theme";
import { ODPOVED, vetaChybajucej, type ChybajucaPlatba, type DvePlatby, type RiadokPorovnania } from "../../lib/psb/kontrolaPlatieb";
import { NAZOV_NALEZU, type NalezMesiaca } from "../../lib/psb/kontrolaMesiaca";
import { suhrnUhrad, vetaCakania, vetaSuhrnu, type UhradaBalicka } from "../../lib/psb/uhradyBalickov";
import { MenoKlienta, NadpisSekcie } from "./WorkspaceKroky";

/**
 * OTÁZKY NAD PLATBAMI (Jerry, 26. 12. 2026: „notifikácia ma prepne do platieb
 * a členstva a tam sa to vysvetlí"). Klientovi chýba platba, alebo má
 * v jeden deň dve. Odpoveď sa zapíše a otázka sa nevráti.
 */
async function posli(url: string, telo: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch(url, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(telo) });
    const t = await r.text();
    try { return JSON.parse(t); } catch { return { ok: false, error: `Server neodpovedal (${r.status}): ${t.slice(0, 300)}` }; }
  } catch (e) {
    return { ok: false, error: `Spojenie zlyhalo: ${e instanceof Error ? e.message : String(e)}` };
  }
}

const tlacidlo = (hl: boolean): CSSProperties => ({
  padding: "6px 12px", borderRadius: 9, fontSize: 12.5, fontWeight: hl ? 600 : 500, cursor: "pointer", fontFamily: "inherit",
  border: `1px solid ${hl ? mix(C.green, 55) : C.border}`, background: hl ? mix(C.green, 14) : "transparent", color: hl ? C.green : C.textMuted,
});
const pole: CSSProperties = { padding: "6px 9px", borderRadius: 8, fontSize: 13, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontFamily: "inherit", minWidth: 0 };
const blok: CSSProperties = { padding: "10px 0", borderBottom: `1px solid ${mix(C.border, 55)}`, display: "flex", flexDirection: "column", gap: 8 };
const rad: CSSProperties = { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" };

function Stlpec({ nadpis, riadky }: { nadpis: string; riadky: RiadokPorovnania[] }) {
  return (
    <div style={{ flex: "1 1 240px", minWidth: 0 }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: C.textMuted, marginBottom: 4 }}>{nadpis}</div>
      {riadky.map((r, i) => (
        <div key={i} style={{ display: "flex", gap: 8, fontSize: 12.5, color: C.text, padding: "2px 0" }}>
          <span style={{ width: 78, color: C.textMuted, flexShrink: 0 }}>{fmtDMY(r.den)}</span>
          <span style={{ width: 74, textAlign: "right", flexShrink: 0 }}>{fmtCZK(r.suma)}</span>
          <span style={{ color: C.textDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nazovProduktu(r.popis)}</span>
        </div>
      ))}
    </div>
  );
}

function Chybajuca({ x, onFaktura, onKlient, onHotovo }: {
  x: ChybajucaPlatba; onFaktura?: (f: { klient: string; popis: string; cena: number }) => void; onKlient?: (m: string) => void; onHotovo: () => void;
}) {
  const [otvorene, setOtvorene] = useState<"" | "platba" | "dovod">("");
  const [suma, setSuma] = useState(String(x.chyba));
  const [datum, setDatum] = useState(dnesPraha());
  const [dovod, setDovod] = useState("");
  const [bezi, setBezi] = useState(false);
  const [chyba, setChyba] = useState("");

  const zapis = async (url: string, telo: Record<string, unknown>) => {
    setBezi(true); setChyba("");
    const j = await posli(url, telo);
    setBezi(false);
    if (!j.ok) { setChyba(j.error || "Nepodarilo sa uložiť."); return; }
    setOtvorene("");
    oznam("peniaze"); onHotovo();
  };
  const najblizsi = [...x.balicky].sort((a, b) => Math.abs(a.suma - x.chyba) - Math.abs(b.suma - x.chyba) || b.den.localeCompare(a.den))[0];

  return (
    <div style={blok}>
      <div style={{ ...rad, gap: 10 }}>
        <MenoKlienta meno={x.klient} onKlient={onKlient} style={{ fontSize: 13.5, fontWeight: 600, color: C.text }} />
        <span style={{ fontSize: 13, fontWeight: 700, color: C.orange }}>chýba {fmtCZK(x.chyba)}</span>
      </div>
      <div style={{ fontSize: 12.5, color: C.text, lineHeight: 1.5 }}>
        {vetaChybajucej(x).replace(/^od/, "Od")}. Prišli peniaze a nie sú zapísané, alebo klient ešte nezaplatil?
      </div>
      <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
        <Stlpec nadpis={`Balíčky (${x.balicky.length})`} riadky={x.balicky} />
        <Stlpec nadpis={`Platby (${x.platby.length})`} riadky={x.platby} />
      </div>
      <div style={rad}>
        <button disabled={bezi} style={tlacidlo(true)} onClick={() => setOtvorene((v) => (v === "platba" ? "" : "platba"))}>Zaplatené v hotovosti</button>
        {onFaktura && <button disabled={bezi} style={tlacidlo(false)} onClick={() => onFaktura({ klient: x.klient, popis: najblizsi ? nazovProduktu(najblizsi.popis) : "", cena: x.chyba })}>Nezaplatené, vystaviť faktúru</button>}
        <button disabled={bezi} style={tlacidlo(false)} onClick={() => setOtvorene((v) => (v === "dovod" ? "" : "dovod"))}>Nechýba nič</button>
      </div>
      {otvorene === "platba" && (
        <div style={rad}>
          <input type="number" min={1} value={suma} onChange={(e) => setSuma(e.target.value)} aria-label="Suma v Kč" style={{ ...pole, width: 96 }} />
          <input type="date" value={datum} onChange={(e) => setDatum(e.target.value)} aria-label="Kedy zaplatil" style={pole} />
          <button disabled={bezi || !(Number(suma) > 0) || !datum} style={tlacidlo(true)}
            onClick={() => void zapis("/api/platby", { akcia: "hotovost", klient: x.klient, datum, suma: Number(suma), sposob: "hotovost", poznamka: "doplnená chýbajúca platba" })}>
            {bezi ? "Ukladám…" : "Zapísať platbu"}
          </button>
          <span style={{ fontSize: 11.5, color: C.textMuted }}>Platba sa započíta do mesiaca, ktorý vyberieš.</span>
        </div>
      )}
      {otvorene === "dovod" && (
        <div style={rad}>
          <input value={dovod} onChange={(e) => setDovod(e.target.value)} placeholder="prečo, napr. dohodnutá zľava, odpustené" aria-label="Prečo nič nechýba" style={{ ...pole, flex: "1 1 240px" }} />
          <button disabled={bezi || !dovod.trim()} style={tlacidlo(true)}
            onClick={() => void zapis("/api/anomaly", { key: x.kluc, ack: true, note: `${ODPOVED}${dovod.trim()}` })}>
            {bezi ? "Ukladám…" : "Uložiť"}
          </button>
        </div>
      )}
      {chyba && <div style={{ fontSize: 12, color: C.red }}>{chyba}</div>}
    </div>
  );
}

function DvePlatbyRiadok({ x, onKlient, onHotovo }: { x: DvePlatby; onKlient?: (m: string) => void; onHotovo: () => void }) {
  const [bezi, setBezi] = useState(false);
  const [chyba, setChyba] = useState("");
  const [vyssia, nizsia] = [Math.max(x.rucna.suma, x.zosit.suma), Math.min(x.rucna.suma, x.zosit.suma)];

  /**
   * Riadok zošita ostáva, upravuje sa ručná platba: súčet oboch potom dá
   * sumu, ktorú klient naozaj dal, a v zošite nevznikne príjem bez klienta.
   */
  const odpovedz = async (spolu: number) => {
    setBezi(true); setChyba("");
    const rucne = spolu - x.zosit.suma;
    let j: { ok: boolean; error?: string } = { ok: true };
    if (rucne <= 0) j = await posli("/api/platby", { akcia: "zrus", id: x.rucna.id });
    else if (rucne !== x.rucna.suma) {
      j = await posli("/api/platby", { akcia: "uprav", id: x.rucna.id, datum: x.datum, suma: rucne, sposob: "hotovost", poznamka: `spolu so zošitom ${spolu} Kč` });
    }
    if (j.ok) j = await posli("/api/anomaly", { key: x.kluc, ack: true, note: `${ODPOVED}spolu ${spolu} Kč` });
    setBezi(false);
    if (!j.ok) { setChyba(j.error || "Nepodarilo sa uložiť."); return; }
    oznam("peniaze"); onHotovo();
  };
  // Keď je vyššia suma v zošite, ručná platba je tá istá platba s preklepom — ruší sa.
  const moznosti = [vyssia, nizsia, vyssia + nizsia].filter((s) => s >= x.zosit.suma);

  return (
    <div style={blok}>
      <MenoKlienta meno={x.klient} onKlient={onKlient} style={{ fontSize: 13.5, fontWeight: 600, color: C.text }} />
      <div style={{ fontSize: 12.5, color: C.text, lineHeight: 1.5 }}>
        {fmtDMY(x.datum)} sú zapísané dve platby v hotovosti: ručne {fmtCZK(x.rucna.suma)} a zo zošita {fmtCZK(x.zosit.suma)}. Koľko dal klient v ten deň spolu?
      </div>
      <div style={rad}>
        {moznosti.map((s) => (
          <button key={s} disabled={bezi} style={tlacidlo(false)} onClick={() => void odpovedz(s)}>
            {fmtCZK(s)}{s === vyssia + nizsia ? " (obe platia)" : ""}
          </button>
        ))}
      </div>
      {chyba && <div style={{ fontSize: 12, color: C.red }}>{chyba}</div>}
    </div>
  );
}

export function PlatbyNesedia({ chybajuce, dve, onFaktura, onKlient, onHotovo }: {
  chybajuce: ChybajucaPlatba[]; dve: DvePlatby[];
  onFaktura?: (f: { klient: string; popis: string; cena: number }) => void;
  onKlient?: (meno: string) => void; onHotovo: () => void;
}) {
  return (
    <>
      {dve.length > 0 && <NadpisSekcie pocet={dve.length}>Dve platby v jeden deň</NadpisSekcie>}
      {dve.map((x) => <DvePlatbyRiadok key={x.kluc} x={x} onKlient={onKlient} onHotovo={onHotovo} />)}
      {chybajuce.length > 0 && <NadpisSekcie pocet={chybajuce.length}>Klientovi chýba platba</NadpisSekcie>}
      {chybajuce.map((x) => <Chybajuca key={x.kluc} x={x} onFaktura={onFaktura} onKlient={onKlient} onHotovo={onHotovo} />)}
    </>
  );
}

/**
 * Krok uzávierky „Platby a hodiny" — nálezy mesiaca, každý s cestou k oprave.
 *
 * Odklik ide cez `ackAnomaly`: riadok zmizne hneď a pri neúspechu sa vráti.
 * Do 1. 1. 2027 čakal na načítanie celého Kokpitu (Jerry: „dlho trvá, kým sa
 * to potvrdí").
 */
export function NalezyMesiacaZoznam({ nalezy, vieOTom, uhrady, onPlatby, onKlient, onAck }: {
  nalezy: NalezMesiaca[];
  /** Nezaplatené balíčky mesiaca, ktoré sú odkliknuté, ale platba stále neprišla. */
  vieOTom: { klient: string; od: string; doplatit: number; kluc: string }[];
  uhrady?: UhradaBalicka[];
  onPlatby?: () => void; onKlient?: (meno: string) => void;
  onAck?: (key: string, note: string, ack?: boolean) => void;
}) {
  const dnes = dnesPraha();
  const suhrn = suhrnUhrad(uhrady);
  const maly: CSSProperties = { fontSize: 12, color: C.textMuted, lineHeight: 1.5, paddingTop: 8 };
  return (
    <>
      {!nalezy.length && <div style={{ fontSize: 12, color: C.green }}>{vieOTom.length ? "Nič ďalšie nečaká na odpoveď." : "Každý balíček má platbu, každá platba balíček a hodiny sedia."}</div>}
      {nalezy.map((n) => {
        const caka = n.od ? vetaCakania(uhrady, n.klient, n.od, dnes) : null;
        return (
          <div key={n.kluc} style={{ ...rad, gap: 10, padding: "7px 0", borderBottom: `1px solid ${mix(C.border, 45)}` }}>
            <div style={{ flex: "1 1 260px", minWidth: 0 }}>
              <MenoKlienta meno={n.klient} onKlient={onKlient} style={{ fontSize: 13, fontWeight: 600, color: C.text }} />
              <span style={{ fontSize: 11.5, color: C.orange, marginLeft: 8 }}>{NAZOV_NALEZU[n.druh]}</span>
              <div style={{ fontSize: 12.5, color: C.textMuted, lineHeight: 1.45, marginTop: 2 }}>
                {n.text}
                {caka && <span style={{ color: caka.dlhsie ? C.orange : undefined }}> {caka.text.replace(/^č/, "Č")}.</span>}
              </div>
              <div style={{ fontSize: 12, color: C.textMuted, lineHeight: 1.45, marginTop: 2 }}><b style={{ color: C.text, fontWeight: 600 }}>Prečo je tu:</b> {n.preco}</div>
            </div>
            {n.otazka
              ? onPlatby && <button style={tlacidlo(true)} onClick={onPlatby}>Vyriešiť</button>
              : onAck && <button style={tlacidlo(false)} onClick={() => onAck(n.kluc, `${ODPOVED}viem o tom`, true)}>Viem o tom</button>}
          </div>
        );
      })}
      {vieOTom.length > 0 && (
        <div style={maly}>
          Vieš o nich, platba ešte neprišla. Uzávierku nebrzdia, na Dnes ostávajú v Nezaplatených, kým nezaplatia:
          {vieOTom.map((x) => (
            <div key={x.kluc} style={{ ...rad, gap: 8 }}>
              <span>{x.klient} · {fmtCZK(x.doplatit)} · {vetaCakania(uhrady, x.klient, x.od, dnes).text}</span>
              {onAck && <button style={{ border: "none", background: "none", padding: "4px 2px", color: C.accentLight, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }} onClick={() => onAck(x.kluc, "", false)}>vrátiť</button>}
            </div>
          ))}
        </div>
      )}
      {suhrn && <div style={maly}>{vetaSuhrnu(suhrn)}</div>}
    </>
  );
}
