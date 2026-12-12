import { useEffect, useState } from "react";

import { maObsah } from "../../lib/psb/emailTriedenie";
import { slozOdpoved } from "../../lib/psb/jarvisMail";
import { fmtDMY } from "../../lib/psb/format";
import { C } from "../../lib/psb/theme";
import { PODPISY, ulozenyPodpis } from "./EmailKarta";

/**
 * NÁVRH ODPOVEDE OD JARVISA (12. 12. 2026). Jarvis dodá len id mailu a text;
 * komu to ide, číta karta zo servera. Nič neodíde bez kliku na „Odoslať“.
 */
type Hlavicka = { odMeno: string; odpovedatMail: string; predmet: string; odpovedaneAt: string | null };

async function api<T>(url: string, telo?: unknown): Promise<({ ok: true } & T) | { ok: false; error: string }> {
  try {
    const r = await fetch(url, telo ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(telo) } : undefined);
    const t = await r.text();
    try { return JSON.parse(t); } catch { return { ok: false, error: `server vrátil: ${t.slice(0, 200)}` }; }
  } catch (e) { return { ok: false, error: String((e as Error)?.message || e) }; }
}

const tl = { padding: "6px 12px", borderRadius: 8, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted } as const;

export function MailNavrh({ id, text, onText, onOdoslane }: {
  id: string; text: string; onText: (t: string) => void; onOdoslane: (komu: string, predmet: string) => void;
}) {
  const [h, setH] = useState<Hlavicka | null>(null);
  const [telo, setTelo] = useState(text);
  const [podpis, setPodpis] = useState<string>(ulozenyPodpis);
  const [posielam, setPosielam] = useState(false);
  const [chyba, setChyba] = useState("");

  useEffect(() => {
    let zive = true;
    void api<{ email: Hlavicka }>(`/api/email?hlavicka=${encodeURIComponent(id)}`).then((r) => {
      if (!zive) return;
      if (r.ok) setH(r.email); else setChyba(r.error);
    });
    return () => { zive = false; };
  }, [id]);

  const posli = async (vybav: boolean) => {
    if (posielam || !h) return;
    setPosielam(true); setChyba("");
    const predmet = /^re:/i.test(h.predmet) ? h.predmet : `Re: ${h.predmet}`;
    const r = await api<{ komu: string[] }>("/api/email", { akcia: "odpovedz", id, komu: h.odpovedatMail, predmet, text: slozOdpoved(telo, podpis), podpis, vybav, citujPovodny: true });
    setPosielam(false);
    if (!r.ok) { setChyba(r.error || "Mail neodišiel."); return; }
    onText(telo);
    onOdoslane(h.odpovedatMail, predmet);
  };

  const da = !!h?.odpovedatMail && !posielam && maObsah(telo);
  return (
    <div style={{ marginTop: 8, padding: "10px 12px", borderRadius: 9, border: `1px solid ${C.accent}`, background: C.surface, fontSize: 12.5 }}>
      <div style={{ color: C.textMuted, overflowWrap: "anywhere" }}>
        ✉ {h ? <>Komu: <b style={{ color: C.text }}>{h.odMeno}</b> {h.odpovedatMail || "— mail nemá adresu odosielateľa"}<br />Re: {h.predmet.replace(/^re:\s*/i, "") || "(bez predmetu)"}</> : chyba ? "Mail sa nenačítal" : "Načítavam…"}
      </div>
      {h?.odpovedaneAt && <div style={{ color: C.orange, marginTop: 4 }}>Na tento mail ste už odpísali {fmtDMY(h.odpovedaneAt.slice(0, 10))}.</div>}
      <textarea value={telo} onChange={(e) => setTelo(e.target.value)} onBlur={() => { if (telo !== text) onText(telo); }} aria-label="Text odpovede"
        rows={Math.min(16, Math.max(5, telo.split("\n").reduce((a, r) => a + 1 + Math.floor(r.length / 55), 0)))}
        style={{ width: "100%", boxSizing: "border-box", marginTop: 8, padding: 10, borderRadius: 8, border: `1px solid ${C.border}`, background: "transparent", color: C.text, fontFamily: "inherit", fontSize: 13, lineHeight: 1.45, resize: "vertical" }} />
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", color: C.textDim, fontSize: 12, marginTop: 4 }}>
        S pozdravem
        {PODPISY.map((p) => (
          <button key={p} onClick={() => setPodpis(p)} aria-pressed={p === podpis}
            style={{ ...tl, padding: "3px 9px", fontSize: 12, background: p === podpis ? C.accentBg : "transparent", color: p === podpis ? C.text : C.textMuted, fontWeight: p === podpis ? 700 : 400 }}>{p}</button>
        ))}
      </div>
      {chyba && <div style={{ color: C.red, marginTop: 6 }}>{chyba}</div>}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
        <button onClick={() => void posli(true)} disabled={!da} style={{ ...tl, background: C.accent, color: C.onAccent, border: `1px solid ${C.accent}`, fontWeight: 600, opacity: da ? 1 : 0.45 }}>{posielam ? "Posielam…" : "Odoslať a vybaviť"}</button>
        <button onClick={() => void posli(false)} disabled={!da} style={{ ...tl, opacity: da ? 1 : 0.45 }}>len odoslať</button>
      </div>
    </div>
  );
}
