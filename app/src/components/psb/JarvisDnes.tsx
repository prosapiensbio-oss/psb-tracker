import { useEffect, useRef, useState } from "react";

import { RANO } from "../../lib/psb/jarvisRano";
import { C, mix } from "../../lib/psb/theme";
import { ChatConversation, type AssistantChat } from "./Assistant";

const KLUC = "psb-jarvis-dnes-zbaleny";

/**
 * Jarvis hneď vedľa Notifikácií na obrazovke Dnes (Jerry, 12. 12. 2026).
 * Ranná správa sa načíta sama a píše či hovorí sa priamo tu. Je to ten istý
 * rozhovor ako v záložke Jarvis, takže odpoveď na notifikáciu sa ukáže vedľa
 * nej a plávajúce okno sa na tejto obrazovke neotvára.
 */
export function JarvisDnes({ chat, onClientClick, onNavigate }: {
  chat: AssistantChat; onClientClick?: (name: string) => void; onNavigate?: (tab: string, sub?: string) => void;
}) {
  const [zbaleny, setZbaleny] = useState(() => { try { return localStorage.getItem(KLUC) === "1"; } catch { return false; } });
  const ref = useRef<HTMLDivElement>(null);
  const prepni = (v: boolean) => { setZbaleny(v); try { localStorage.setItem(KLUC, v ? "1" : "0"); } catch { /* bez pamäte */ } };

  // Rozrobený rozhovor sa neprepíše — správa sa otvorí sama len do prázdneho.
  const skusene = useRef(false);
  useEffect(() => {
    if (zbaleny || skusene.current || chat.msgs.length || chat.busy) return;
    skusene.current = true;
    void chat.otvorRano();
  }, [zbaleny]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!chat.floatingOpen) return;
    chat.setFloatingOpen(false);
    prepni(false);
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [chat.floatingOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const jeRano = chat.kategoria === RANO;
  return (
    <div ref={ref} style={{ display: "flex", flexDirection: "column", overflow: "hidden", marginBottom: 12, ...(zbaleny ? {} : { height: 440 }), borderRadius: 10, border: `1px solid ${C.border}`, background: C.card }}>
      <div style={{ display: "flex", alignItems: "center", background: mix(C.accent, 5), borderBottom: zbaleny ? "none" : `1px solid ${C.border}`, flexShrink: 0 }}>
        <button type="button" onClick={() => prepni(!zbaleny)} aria-expanded={!zbaleny}
          style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 10, padding: "10px 13px", background: "none", border: "none", color: C.text, fontFamily: "inherit", textAlign: "left", cursor: "pointer" }}>
          <span style={{ width: 9, height: 9, borderRadius: "50%", flexShrink: 0, background: C.accent, boxShadow: `0 0 8px ${C.accent}` }} />
          <span style={{ fontSize: 13.5, fontWeight: 700 }}>Jarvis</span>
          <span style={{ fontSize: 12, color: C.textMuted }}>{jeRano ? "dnešná správa" : chat.msgs.length ? "rozhovor" : ""}</span>
          <span style={{ marginLeft: "auto", fontSize: 10, color: C.textDim, transform: zbaleny ? "none" : "rotate(90deg)", transition: "transform .12s" }}>▶</span>
        </button>
        {!zbaleny && !jeRano && chat.msgs.length > 0 && !chat.busy && (
          <button type="button" onClick={() => void chat.otvorRano()} style={{ background: "none", border: "none", color: C.accentLight, fontSize: 12, fontFamily: "inherit", cursor: "pointer", padding: "10px 13px 10px 4px", whiteSpace: "nowrap" }}>☀️ dnešná správa</button>
        )}
      </div>
      {!zbaleny && <ChatConversation chat={chat} onClientClick={onClientClick} onNavigate={onNavigate} />}
    </div>
  );
}
