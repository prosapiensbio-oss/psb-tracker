import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { POMER, dalsiaZastavka, pomerZPamati, pomerZTahu } from "../../lib/psb/dveOkna";
import { C, mix } from "../../lib/psb/theme";

const SIRKA = 880;
const PASIK = 40;

/**
 * Dve okná vedľa seba s posuvnou čiarou (Jerry, 12. 12. 2026: „minimalizovanie
 * aj doprava a doľava“). Čiara sa ťahá alebo posúva šípkami; na kraji sa okno
 * zbalí na pásik. Obsah ostáva stále načítaný — rozpísaná správa sa nestratí.
 * Na úzkej obrazovke idú okná pod seba, pravé prvé.
 */
export function DveOkna({ kluc, vlavo, vpravo, menoVlavo, menoVpravo, farbaVlavo }: {
  kluc: string; vlavo: ReactNode; vpravo: ReactNode; menoVlavo: string; menoVpravo: string; farbaVlavo?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [siroke, setSiroke] = useState(() => typeof window !== "undefined" && window.innerWidth >= 1000);
  const [pomer, setPomer] = useState(() => { try { return pomerZPamati(localStorage.getItem(kluc)); } catch { return POMER; } });
  const [taha, setTaha] = useState(false);
  const uloz = (p: number) => { setPomer(p); try { localStorage.setItem(kluc, String(p)); } catch { /* bez pamäte */ } };

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { if (el.clientWidth) setSiroke(el.clientWidth >= SIRKA); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const podiel = (x: number) => {
    const r = ref.current?.getBoundingClientRect();
    return r?.width ? pomerZTahu((x - r.left) / r.width) : pomer;
  };
  const bezVlavo = siroke && pomer === 0;
  const bezVpravo = siroke && pomer === 1;
  const okno = (zbalene: boolean, podielOkna: number, poradie: number) => ({
    display: zbalene ? "none" : "block", minWidth: 0, order: siroke ? undefined : poradie,
    flex: !siroke ? "1 1 100%" : bezVlavo || bezVpravo ? "1 1 0" : `${podielOkna} 1 0`,
  } as const);
  const pasik = (meno: string, farba: string) => (
    <button type="button" onClick={() => uloz(POMER)} title={`Rozbaliť: ${meno}`} aria-label={`Rozbaliť: ${meno}`}
      style={{ width: PASIK, flexShrink: 0, alignSelf: "stretch", minHeight: 180, marginBottom: 12, display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "14px 0", borderRadius: 10, border: `1px solid ${C.border}`, background: mix(C.accent, 5), color: C.text, fontFamily: "inherit", cursor: "pointer" }}>
      <span style={{ width: 9, height: 9, borderRadius: "50%", background: farba, boxShadow: `0 0 8px ${farba}` }} />
      <span style={{ writingMode: "vertical-rl", fontSize: 13.5, fontWeight: 700 }}>{meno}</span>
    </button>
  );
  const sipka = (smer: -1 | 1) => {
    const ciel = dalsiaZastavka(pomer, smer);
    const popis = smer < 0 ? `Zmenšiť ${menoVlavo}, zväčšiť ${menoVpravo}` : `Zväčšiť ${menoVlavo}, zmenšiť ${menoVpravo}`;
    return (
      <button type="button" onClick={() => uloz(ciel)} onPointerDown={(e) => e.stopPropagation()} disabled={ciel === pomer} title={popis} aria-label={popis}
        style={{ width: 22, height: 26, padding: 0, borderRadius: 7, border: `1px solid ${C.border}`, background: C.card, color: C.textMuted, fontSize: 11, lineHeight: 1, cursor: ciel === pomer ? "default" : "pointer", opacity: ciel === pomer ? 0.3 : 1, fontFamily: "inherit" }}>{smer < 0 ? "◀" : "▶"}</button>
    );
  };

  return (
    <div ref={ref} style={{ display: "flex", flexWrap: siroke ? "nowrap" : "wrap", alignItems: "flex-start", userSelect: taha ? "none" : undefined }}>
      {bezVlavo && pasik(menoVlavo, farbaVlavo || C.accent)}
      <div style={okno(bezVlavo, pomer, 2)}>{vlavo}</div>
      {siroke && (
        <div role="separator" aria-orientation="vertical" aria-label={`Šírka okien ${menoVlavo} a ${menoVpravo}`} title="Potiahni do strany · dvojklik vráti pôvodnú šírku"
          onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); setTaha(true); }}
          onPointerMove={(e) => { if (taha) setPomer(podiel(e.clientX)); }}
          onPointerUp={(e) => { if (taha) { setTaha(false); uloz(podiel(e.clientX)); } }}
          onPointerCancel={() => setTaha(false)}
          onDoubleClick={() => uloz(POMER)}
          style={{ width: 30, flexShrink: 0, alignSelf: "stretch", marginBottom: 12, display: "flex", flexDirection: "column", alignItems: "center", gap: 5, paddingTop: 8, cursor: "col-resize", touchAction: "none" }}>
          {sipka(-1)}{sipka(1)}
          <span style={{ flex: 1, width: taha ? 4 : 2, borderRadius: 2, background: taha ? C.accent : C.border }} />
        </div>
      )}
      <div style={okno(bezVpravo, 1 - pomer, 1)}>{vpravo}</div>
      {bezVpravo && pasik(menoVpravo, C.accent)}
    </div>
  );
}
