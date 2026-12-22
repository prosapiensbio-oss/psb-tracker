import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { jeBeta } from "../../lib/psb/beta";
import { dnesPraha } from "../../lib/psb/cas";
import { nacitajRano } from "../../lib/psb/client";
import type { ClientAgg, RegisterItem } from "../../lib/psb/compute";
import { RANO, RANO_TEREZKA_NAOSTRO } from "../../lib/psb/jarvisRano";
import { pockaSlovom, suhrnStudia, treningov, type RiadokSuhrnu } from "../../lib/psb/suhrnStudia";
import { C, mix } from "../../lib/psb/theme";
import { ChatConversation, TextJarvisa, type AssistantChat } from "./Assistant";
import type { KalUdalost } from "./Kalendar";

const KLUC = "psb-jarvis-dnes-zbaleny";

/** Terezkina správa a súhrn pre Obaja (naostro od 22. 12. 2026). */
export const terezkinoRano = () => RANO_TEREZKA_NAOSTRO || jeBeta();

type Klik = { onClientClick?: (name: string) => void; onNavigate?: (tab: string, sub?: string) => void };
type Data = { kalendar: KalUdalost[]; register: RegisterItem[]; clients: Record<string, ClientAgg> };

/** Terezkina ranná správa na čítanie. Prvé otvorenie dňa ju napíše, trvá to aj minútu. */
function SpravaTerezky({ chat, onClientClick, onNavigate }: { chat: AssistantChat } & Klik) {
  const [stav, setStav] = useState<{ text: string; kedy: string } | "nacitavam" | "chyba">("nacitavam");
  const [pokus, setPokus] = useState(0);
  useEffect(() => {
    let zivy = true;
    setStav("nacitavam");
    void nacitajRano("Terezka").then((r) => {
      if (!zivy) return;
      const text = r.ok ? ((r.messages || []) as { role?: string; text?: string }[]).filter((m) => m.role === "assistant").map((m) => m.text || "").pop() : "";
      if (!text) console.error("Terezkina ranná správa:", r.error);
      setStav(text ? { text, kedy: r.kedy || "" } : "chyba");
    });
    return () => { zivy = false; };
  }, [pokus]);
  if (stav === "nacitavam") return <div role="status" style={{ color: C.textMuted, fontSize: 13 }}>Jarvis číta Terezkin kalendár…</div>;
  if (stav === "chyba") return (
    <div role="alert" style={{ color: C.red, fontSize: 13 }}>
      Terezkina správa teraz neprišla. <button type="button" onClick={() => setPokus((x) => x + 1)} style={odkaz}>Skúsiť znova</button>
    </div>
  );
  const cas = stav.kedy ? new Date(stav.kedy).toLocaleTimeString("sk-SK", { timeZone: "Europe/Prague", hour: "numeric", minute: "2-digit" }) : "";
  return (
    <div style={{ fontSize: 13.5, lineHeight: 1.55, overflowWrap: "anywhere" }}>
      <TextJarvisa text={stav.text} jeKlient={chat.jeKlient} onClientClick={onClientClick} onNavigate={onNavigate} />
      {cas && <div style={{ marginTop: 10, fontSize: 12, color: C.textMuted }}>Napísané o {cas}</div>}
    </div>
  );
}

function Hori({ r }: { r: Pick<RiadokSuhrnu, "hori" | "pocka"> }) {
  return (
    <>
      {r.hori.slice(0, 3).map((x) => (
        <div key={x.key} style={{ display: "flex", gap: 8, marginTop: 4 }}>
          <span aria-hidden style={{ width: 7, height: 7, borderRadius: "50%", background: C.red, flexShrink: 0, marginTop: 7 }} />
          <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{x.title}</span>
        </div>
      ))}
      <div style={{ marginTop: 4, color: C.textMuted }}>
        {[r.hori.length > 3 ? `ešte ${r.hori.length - 3} horí` : r.hori.length ? "" : "nič nehorí", r.pocka ? pockaSlovom(r.pocka) : ""].filter(Boolean).join(", ")}
      </div>
    </>
  );
}

/** Kto má dnes koľko tréningov a čo u koho horí. `len` = iba jeden tréner. */
function Suhrn({ data, onTrainer, len }: { data: Data; onTrainer: (t: string) => void; len?: string }) {
  const den = dnesPraha();
  const s = useMemo(() => suhrnStudia(data.kalendar, data.register, data.clients, den), [data.kalendar, data.register, data.clients, den]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, fontSize: 13.5, lineHeight: 1.5 }}>
      {s.treneri.filter((t) => !len || t.kto === len).map((t) => (
        <div key={t.kto}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 8px" }}>
            <span style={{ fontWeight: 700 }}>{t.kto}</span>
            <span>dnes {treningov(t.dnes)}{t.dnes ? (t.dnes > 1 ? ` (prvý ${t.od}, posledný ${t.do})` : ` o ${t.od}`) : ""}, zajtra {t.zajtra ? t.zajtra : "nič"}</span>
            {!len && <button type="button" onClick={() => onTrainer(t.kto)} style={{ ...odkaz, marginLeft: "auto" }}>{t.kto === "Jerry" ? "Jerryho" : "Terezkin"} deň →</button>}
          </div>
          <Hori r={t} />
        </div>
      ))}
      {!len && (s.spolocne.hori.length > 0 || s.spolocne.pocka > 0) && (
        <div><span style={{ fontWeight: 700 }}>Spoločné</span><Hori r={s.spolocne} /></div>
      )}
    </div>
  );
}

const odkaz = { background: "none", border: "none", padding: 0, color: C.accentLight, fontSize: 12.5, fontFamily: "inherit", cursor: "pointer", whiteSpace: "nowrap" } as const;

/**
 * Jarvis hneď vedľa Notifikácií na obrazovke Dnes (Jerry, 12. 12. 2026).
 * Ranná správa sa načíta sama a píše či hovorí sa priamo tu. Je to ten istý
 * rozhovor ako v záložke Jarvis, takže odpoveď na notifikáciu sa ukáže vedľa
 * nej a plávajúce okno sa na tejto obrazovke neotvára.
 *
 * Od 22. 12. 2026 počúva prepínač Obaja / Jerry / Terezka: Terezka má
 * vlastnú správu, Obaja súhrn štúdia. Rozhovor s Jarvisom je stále len jeden
 * a len Jerryho; „písať Jarvisovi“ ho otvorí pri každom prepnutí.
 */
export function JarvisDnes({ chat, onClientClick, onNavigate, trainer, onTrainer, ...data }: {
  chat: AssistantChat; trainer: string; onTrainer: (t: string) => void;
} & Klik & Data) {
  const [zbaleny, setZbaleny] = useState(() => { try { return localStorage.getItem(KLUC) === "1"; } catch { return false; } });
  const ref = useRef<HTMLDivElement>(null);
  const prepni = (v: boolean) => { setZbaleny(v); try { localStorage.setItem(KLUC, v ? "1" : "0"); } catch { /* bez pamäte */ } };
  /** Pre ktorý filter si človek vypýtal rozhovor; prepnutie filtra ho zase zavrie. */
  const [rozhovorPri, setRozhovorPri] = useState<string | null>(null);
  const jeRozhovor = chat.asistent && (!terezkinoRano() || trainer === "Jerry" || rozhovorPri === trainer);

  // Rozrobený rozhovor sa neprepíše — správa sa otvorí sama len do prázdneho.
  const skusene = useRef(false);
  useEffect(() => {
    if (!jeRozhovor || zbaleny || skusene.current || chat.msgs.length || chat.busy) return;
    skusene.current = true;
    void chat.otvorRano();
  }, [zbaleny, jeRozhovor]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!chat.floatingOpen || !chat.asistent) return;
    chat.setFloatingOpen(false);
    prepni(false);
    setRozhovorPri(trainer);
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [chat.floatingOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const jeRano = chat.kategoria === RANO;
  const podnadpis = jeRozhovor ? (jeRano ? (terezkinoRano() ? "Jerryho správa" : "dnešná správa") : chat.msgs.length ? "rozhovor" : "")
    : trainer === "Terezka" ? "Terezkina správa" : trainer === "Jerry" ? "Jerryho deň" : "súhrn štúdia";
  const vpravo = (text: string, klik: () => void) => (
    <button type="button" onClick={klik} style={{ ...odkaz, fontSize: 12, padding: "10px 13px 10px 4px" }}>{text}</button>
  );
  let obsah: ReactNode = null;
  if (!jeRozhovor) obsah = trainer === "Terezka"
    ? <SpravaTerezky chat={chat} onClientClick={onClientClick} onNavigate={onNavigate} />
    : <Suhrn data={data} onTrainer={onTrainer} len={trainer === "Jerry" ? "Jerry" : undefined} />;
  return (
    <div ref={ref} style={{ display: "flex", flexDirection: "column", overflow: "hidden", marginBottom: 12, ...(zbaleny ? {} : jeRozhovor ? { height: 440 } : { maxHeight: 440 }), borderRadius: 10, border: `1px solid ${C.border}`, background: C.card }}>
      <div style={{ display: "flex", alignItems: "center", background: mix(C.accent, 5), borderBottom: zbaleny ? "none" : `1px solid ${C.border}`, flexShrink: 0 }}>
        <button type="button" onClick={() => prepni(!zbaleny)} aria-expanded={!zbaleny}
          style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 10, padding: "10px 13px", background: "none", border: "none", color: C.text, fontFamily: "inherit", textAlign: "left", cursor: "pointer" }}>
          <span style={{ width: 9, height: 9, borderRadius: "50%", flexShrink: 0, background: C.accent, boxShadow: `0 0 8px ${C.accent}` }} />
          <span style={{ fontSize: 13.5, fontWeight: 700 }}>Jarvis</span>
          <span style={{ fontSize: 12, color: C.textMuted }}>{podnadpis}</span>
          <span style={{ marginLeft: "auto", fontSize: 10, color: C.textDim, transform: zbaleny ? "none" : "rotate(90deg)", transition: "transform .12s" }}>▶</span>
        </button>
        {!zbaleny && !jeRozhovor && chat.asistent && vpravo("písať Jarvisovi", () => setRozhovorPri(trainer))}
        {!zbaleny && jeRozhovor && terezkinoRano() && trainer !== "Jerry" && vpravo(trainer === "Terezka" ? "← Terezkina správa" : "← súhrn štúdia", () => setRozhovorPri(null))}
        {!zbaleny && jeRozhovor && !jeRano && chat.msgs.length > 0 && !chat.busy && vpravo("☀️ dnešná správa", () => void chat.otvorRano())}
      </div>
      {!zbaleny && (jeRozhovor ? <ChatConversation chat={chat} onClientClick={onClientClick} onNavigate={onNavigate} />
        : <div style={{ padding: "12px 14px", overflowY: "auto" }}>{obsah}</div>)}
    </div>
  );
}
