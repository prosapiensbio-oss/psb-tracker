import { useEffect, useRef, useState } from "react";

import { C, mix } from "../../lib/psb/theme";
import { prepisHlas, zacniNahravat, type Nahravanie } from "../../lib/psb/nahravanie";

const STROP_S = 300;

/**
 * Hlasovka pre Jarvisa (Jerry, 12. 12. 2026). Ťuknutie začne, druhé ukončí
 * a odošle; ✕ nahrávku zahodí. Prepis sa ukáže ako bežná správa, takže je
 * vidno, čomu Jarvis rozumel, a dá sa cez „upraviť“ opraviť.
 */
export function HlasTlacidlo({ mena, zakazane, onText, onChyba, onStav }: {
  mena: () => string[]; zakazane?: boolean;
  onText: (t: string) => void; onChyba: (t: string) => void;
  /** Kým sa nahráva, políčko na písanie ustúpi. */
  onStav: (s: "nic" | "nahrava" | "prepisuje") => void;
}) {
  const [stav, setStav] = useState<"nic" | "nahrava" | "prepisuje">("nic");
  const [s, setS] = useState(0);
  const rec = useRef<Nahravanie | null>(null);
  const zije = useRef(true);
  const zmen = (x: typeof stav) => { setStav(x); onStav(x); };
  useEffect(() => { zije.current = true; return () => { zije.current = false; rec.current?.zrus(); }; }, []);

  async function zacni() {
    try {
      const n = await zacniNahravat();
      if (!zije.current) { n.zrus(); return; }
      rec.current = n; setS(0); zmen("nahrava");
    } catch (e) {
      onChyba((e as Error)?.name === "NotAllowedError"
        ? "Mikrofón je zakázaný. Povoľ ho pre Kokpit v nastaveniach prehliadača a skús znova."
        : "Mikrofón sa nepodarilo zapnúť.");
    }
  }
  async function hotovo() {
    const n = rec.current;
    rec.current = null;
    if (!n) return;
    zmen("prepisuje");
    let v: Awaited<ReturnType<typeof prepisHlas>>;
    try { v = await prepisHlas(await n.stop(), mena()); } catch { v = { ok: false, error: "nahrávka sa nedala spracovať" }; }
    if (!zije.current) return;
    zmen("nic");
    if (v.ok && v.text) onText(v.text);
    else onChyba(v.ok ? "V nahrávke som nezachytil žiadne slovo. Skús to znova bližšie k mikrofónu." : `Hlasovku sa nepodarilo prepísať: ${v.error || "bez dôvodu"}.`);
  }
  const hotovoRef = useRef(hotovo);
  hotovoRef.current = hotovo;
  useEffect(() => {
    if (stav !== "nahrava") return;
    const od = Date.now();
    const t = setInterval(() => {
      const x = Math.floor((Date.now() - od) / 1000);
      setS(x);
      if (x >= STROP_S) void hotovoRef.current();
    }, 500);
    return () => clearInterval(t);
  }, [stav]);

  const kruh = { width: 38, height: 38, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, padding: 0, cursor: "pointer", fontFamily: "inherit" } as const;
  if (stav === "nic") return (
    <button type="button" onClick={() => void zacni()} disabled={zakazane} title="Nahrať hlasovku" aria-label="Nahrať hlasovku"
      style={{ ...kruh, border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted, opacity: zakazane ? 0.45 : 1 }}>
      <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4" /></svg>
    </button>
  );
  return (
    <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
      {stav === "nahrava" && (
        <button type="button" onClick={() => { rec.current?.zrus(); rec.current = null; zmen("nic"); }} title="Zahodiť nahrávku" aria-label="Zahodiť nahrávku"
          style={{ ...kruh, border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted }}>✕</button>
      )}
      <div role="status" style={{ flex: 1, height: 40, display: "flex", alignItems: "center", gap: 9, padding: "0 12px", borderRadius: 10, border: `1px solid ${mix(C.red, 45)}`, background: mix(C.red, 8), color: C.text, fontSize: 13 }}>
        {stav === "nahrava" ? <><span style={{ width: 9, height: 9, borderRadius: 9, background: C.red }} />Hovor… {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</> : "Prepisujem…"}
      </div>
      {stav === "nahrava" && (
        <button type="button" onClick={() => void hotovo()} title="Poslať hlasovku" aria-label="Poslať hlasovku"
          style={{ ...kruh, border: "none", background: C.accent, color: C.onAccent }}>
          <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" /></svg>
        </button>
      )}
    </div>
  );
}
