import { hlaskaKreditu } from "../../lib/psb/chybaKreditu";
import { oznam } from "../../lib/psb/obnovaSignal";
import { doSchranky } from "../../lib/psb/kopirovanie";
import { type CSSProperties, Fragment, useEffect, useMemo, useRef, useState } from "react";
import { fmtDMY, jeMesiac } from "../../lib/psb/format";
import { navrhZTokenu } from "../../lib/psb/kampanPlan";
import type { NavrhKampane } from "./KampanForm";
import { jePlatnyCiel, jeVonkajsiOdkaz, mdOdkaz, menoOdkazu, naPlnuAdresu } from "../../lib/psb/odkazy";

import type { AiContext } from "../../lib/psb/aiContext";
import {
  deleteJarvisChat, fetchJarvisMemory, nacitajRano, novaRannaSprava, zapisDoDennika, fetchMonthNotes, fetchPeriods, fetchVzasSettings, saveJarvisChat, saveMonthNote,
  saveVzasSetting, saveZaver, sendChat, vyhodnotZaver,
} from "../../lib/psb/client";
import { C, mix } from "../../lib/psb/theme";
import { MailNavrh } from "./MailNavrh";
import { FakturaNavrhKarta } from "./FakturaNavrhKarta";
import { fakturaNavrhZBloku, type FakturaNavrh } from "../../lib/psb/fakturaNavrh";
import { HlasTlacidlo } from "./HlasTlacidlo";
import { JARVIS_RANO_NAOSTRO, RANO, bezVymyslenehoPotvrdenia, jeMenovany, klientInfo } from "../../lib/psb/jarvisRano";
import type { Actions } from "./App";
import { nastavPnlBunku, pnlOverridesNaUlozenie } from "../../lib/psb/vzas";
import { ZABER_MAPA } from "../../lib/psb/zabery";
import { dnesPraha } from "../../lib/psb/cas";
import * as Sk from "../../lib/psb/sklonovanie";
import { kampanCelaZBloku, kontrolaKampane, popisKampane, zalozCeluKampan, type KampanCela } from "../../lib/psb/kampanCela";

type ParsedAction = {
  type: "ack-anomaly" | "unack-anomaly" | "set-override" | "zapis-zaver" | "vyhodnot-zaver" | "novy-ciel" | "kronika" | "odloz-anomaliu" | "uprav-pnl" | "zarad-pohyby" | "mkt-znacka" | "spusti-kampan" | "zastav-kampan" | "naplanuj-obsah" | "uloz-plan" | "reklama-rozpocet" | "reklama-cielenie" | "reklama-nova" | "reklama-stav" | "prompt-claude" | "kampan-cela" | "mail-odpoved" | "mail-moznosti" | "klient-info" | "faktura-navrh" | "rano-znova";
  label: string;
  done?: boolean;
  key?: string;
  note?: string;
  name?: string;
  field?: string;
  value?: unknown;
  // zapis-zaver / vyhodnot-zaver / novy-ciel
  data?: Record<string, unknown>;
  /** klient-info: ručný stav pred zápisom — na „vrátiť“. */
  predtym?: string;
  vratene?: boolean;
  chyba?: string;
};
type Msg = {
  role: "user" | "assistant"; text: string; actions?: ParsedAction[]; images?: string[]; systemova?: boolean;
  /**
   * Čo sa má v rozhovore UKÁZAŤ namiesto `text`.
   *
   * Tlačidlá typu „Vysvetli mi to" posielajú Jarvisovi celý výrez obrazovky —
   * tabuľku, filter, kontext — a Jerry potom v rozhovore videl tridsať riadkov
   * čísel, ktoré si sám neposlal a nechcel čítať. Model ich vidieť MUSÍ (aj pri
   * doplňujúcej otázke), používateľ nie. Preto sa posiela `text` a zobrazuje
   * `zobrazit`.
   */
  zobrazit?: string;
};
type SavedChat = { id: string; title: string; messages: Msg[]; updatedAt: number; archived?: boolean; kategoria?: string; vetva?: boolean };

const CHATS_KEY = "psb-ai-chats";
const newId = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2, 6));
const chatTitle = (msgs: Msg[]) => {
  const first = msgs.find((m) => m.role === "user")?.text?.trim();
  return first ? (first.length > 44 ? first.slice(0, 44) + "…" : first) : "Nový chat";
};
const relTime = (ts: number) => {
  const d = new Date(ts), now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  return `${d.getDate()}.${d.getMonth() + 1}.`;
};

/**
 * Nedokončená odpoveď sa prizná, nie zamlčí.
 *
 * ask() vloží prázdnu asistentovu správu a autosave ju o sekundu a pol uloží.
 * Keď sa stream nedokončí (prerušené spojenie, zavretie appky uprostred),
 * prázdna správa zostane v histórii navždy — a s ňou sa stratí aj akcia,
 * ktorú mal Jarvis vykonať. Presne takto sa 9. 8. stratila odpoveď na
 * položku registra o Danovi Kouřilovi: Jerry odpovedal, odpoveď zmizla,
 * ack sa nezapísal a položka ticho zostala otvorená. Chyba, ktorá nič
 * nepovie, je horšia než tá, čo spadne — tak nech niečo povie.
 */
const opravStratene = (msgs: Msg[]): Msg[] =>
  msgs.map((m, i) =>
    m.role === "assistant" && !m.text?.trim() && !m.actions?.length && i === msgs.length - 1
      ? { ...m, text: "⚠ Táto odpoveď sa nedokončila — spojenie sa prerušilo skôr, než dorazila. Ak z nej mal vzniknúť zápis (ack, záver…), nevznikol. Pošli otázku alebo odpoveď znova." }
      : m,
  );

/** Je to príloha, ktorá nie je obrázok? Podľa toho sa kreslí náhľad. */
const jeDokument = (u: string) => u.startsWith("psbdoc:") || !/^data:image\//i.test(u);
/**
 * Meno prílohy. Dokument je v rozhovore uložený ako `psbdoc:<id>|<meno>` —
 * obsah leží v databáze, tu je len odkaz.
 */
const menoPrilohy = (u: string) => {
  if (u.startsWith("psbdoc:")) return u.split("|")[1] || "dokument";
  const m = /^data:[^;]+;name=([^;]*);base64,/i.exec(u);
  return m ? decodeURIComponent(m[1]) : "dokument";
};
/**
 * Do histórie sa ukladajú ODKAZY na dokumenty, nie ich obsah.
 *
 * Obsah leží v tabuľke `jarvis_dokumenty` a v rozhovore je `psbdoc:<id>|<meno>`.
 * Keby tam bolo base64, prepisovalo by sa do databázy pri každej ďalšej otázke
 * v tej debate. Takto rozhovor prežije načítanie stránky aj s dokumentom —
 * obsah drží 30 dní, potom zostane meno.
 *
 * Ak by sa uloženie do databázy nepodarilo, príloha zostane ako `data:` URL.
 * Tú do histórie nepúšťame: radšej meno v texte než pol megabajtu v každom
 * zápise.
 */
const bezDokumentov = (zoznam: Msg[]): Msg[] =>
  zoznam.map((m) => (m.images?.some((u) => jeDokument(u) && !u.startsWith("psbdoc:"))
    ? { ...m, images: m.images.filter((u) => !jeDokument(u) || u.startsWith("psbdoc:")),
        text: m.text + m.images.filter((u) => jeDokument(u) && !u.startsWith("psbdoc:")).map((u) => `\n[priložený dokument: ${menoPrilohy(u)}]`).join("") }
    : m));

function fileToDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(f);
  });
}

// Client fields the assistant is allowed to edit (must match /api/override ALLOWED).
const OVERRIDE_FIELDS = new Set(["status", "specialRate", "specialRateNote", "trainerNote", "contractSigned", "primaryTrainer", "bitcoin"]);

/**
 * Návrh mailu žije v kartičke, nie v texte bubliny. Bez tohto by Jarvis pri
 * „skráť to“ nevidel ani svoj návrh, ani čo v ňom človek medzitým prepísal.
 */
const sNavrhomMailu = (m: Msg): string => [m.text, ...(m.actions || [])
  .filter((a) => a.type === "mail-moznosti" && a.data && !a.done)
  .map((a) => `[appka] Na výber k mailu id ${a.data?.id} (${a.data?.od}): ${((a.data?.volby as Volba[]) || []).map((v) => `„${v.nazov}“: ${v.text}`).join(" | ")}`), ...(m.actions || [])
  .filter((a) => a.type === "klient-info" && a.done)
  .map((a) => `[appka] ${a.vratene ? "Vrátené späť" : "Zapísané"}: ${a.label}`), ...(m.actions || [])
  .filter((a) => a.type === "mail-odpoved" && a.data)
  .map((a) => "```psb-action\n" + JSON.stringify({ type: a.type, id: a.data?.id, text: a.data?.text, label: a.label }) + "\n```")].join("\n\n");

type Volba = { nazov: string; text: string };

// Pull ```psb-action {json}``` blocks out of the reply; return clean text + actions.
function parseActions(raw: string): { text: string; actions: ParsedAction[] } {
  const actions: ParsedAction[] = [];
  const text = raw
    .replace(/```psb-action\s*([\s\S]*?)```/g, (_m, body) => {
      try {
        const o = JSON.parse(String(body).trim());
        const label = typeof o?.label === "string" ? o.label : "Vykonať akciu";
        if ((o?.type === "ack-anomaly" || o?.type === "unack-anomaly") && typeof o.key === "string") {
          actions.push({ type: o.type, key: o.key, note: typeof o.note === "string" ? o.note : "", label });
        } else if (o?.type === "set-override" && typeof o.name === "string" && OVERRIDE_FIELDS.has(o.field)) {
          actions.push({ type: "set-override", name: o.name, field: o.field, value: o.value, label });
        } else if (o?.type === "zapis-zaver" && typeof o.zaver === "string") {
          actions.push({ type: "zapis-zaver", label, data: o });
        } else if (o?.type === "vyhodnot-zaver" && typeof o.id === "string") {
          actions.push({ type: "vyhodnot-zaver", label, data: o });
        } else if (o?.type === "novy-ciel" && typeof o.nazov === "string") {
          actions.push({ type: "novy-ciel", label, data: o });
        } else if (o?.type === "kronika" && typeof o.fakt === "string" && jeMesiac(o.mesiac)) {
          actions.push({ type: "kronika", label, data: o });
        } else if (o?.type === "odloz-anomaliu" && typeof o.key === "string" && /^\d{4}-\d{2}-\d{2}$/.test(String(o.do))) {
          actions.push({ type: "odloz-anomaliu", key: o.key, label, data: o });
        // `suma: null` je ZRUŠENIE opravy, nie chyba. Bez toho vedel Jarvis
        // opravu iba zapísať: na „vráť to späť" poslal pôvodné číslo ako nový
        // prekryv, takže bunka zostala navždy označená ako opravená a držala
        // by tú hodnotu aj po novom importe z banky. Nález z ostrého testu
        // akcie 12. 8.
        } else if (o?.type === "uprav-pnl" && typeof o.kategoria === "string" && jeMesiac(o.mesiac) && (o.suma === null || Number.isFinite(Number(o.suma)))) {
          actions.push({ type: "uprav-pnl", label, data: o });
        } else if (o?.type === "zarad-pohyby" && Array.isArray(o.zmeny) && o.zmeny.length) {
          actions.push({ type: "zarad-pohyby", label, data: o });
        } else if (o?.type === "uloz-plan"
                   && String(o.nazov || "").trim().length > 1
                   && /^\d{4}-(0[1-9]|1[0-2])$/.test(String(o.od))
                   && /^\d{4}-(0[1-9]|1[0-2])$/.test(String(o.do))
                   && String(o.ciel || "").trim().length > 2) {
          actions.push({ type: "uloz-plan", label, data: o });
        } else if (o?.type === "naplanuj-obsah"
                   && jeMesiac(o.mesiac)
                   && Number(o.faza) >= 1 && Number(o.faza) <= 5
                   && String(o.koncept || "").trim().length > 2) {
          actions.push({ type: "naplanuj-obsah", label, data: o });
        } else if ((o?.type === "spusti-kampan" || o?.type === "zastav-kampan") && /^[0-9]{5,}$/.test(String(o.kampanId))) {
          actions.push({ type: o.type, data: { kampanId: String(o.kampanId) }, label });
        // Reklamný agent (10. 10. 2026) — zásahy do bežiacich reklám. Server
        // ich ešte raz overí (účet ProSapiens, limity rozpočtu).
        } else if (o?.type === "reklama-rozpocet" && /^[0-9]{5,}$/.test(String(o.kampanId)) && Number(o.novyDenny) >= 22) {
          actions.push({ type: "reklama-rozpocet", label, data: o });
        } else if (o?.type === "reklama-cielenie" && /^[0-9]{5,}$/.test(String(o.sadaId))) {
          actions.push({ type: "reklama-cielenie", label, data: o });
        // Zdroj média: ID reklamy, videa, alebo príspevku „stránka_príspevok“
        // (od 19. 10. 2026 — boostnutý príspevok je zdroj ako každý iný).
        } else if (o?.type === "reklama-nova" && /^[0-9]{5,}$/.test(String(o.sadaId)) && /^[0-9]{5,}(_[0-9]{5,})?$/.test(String(o.mediaZReklamy)) && String(o.text || "").trim().length >= 20) {
          actions.push({ type: "reklama-nova", label, data: o });
        // Kampaň celá jedným klikom (12. 11. 2026) — kampaň, sada s mestom,
        // reklama s textom a médiom, prípadne spustenie. Neúplný návrh
        // tlačidlo nedostane.
        } else if (o?.type === "kampan-cela") {
          const v = kampanCelaZBloku(o as Record<string, unknown>);
          if (v.ok) actions.push({ type: "kampan-cela", label: popisKampane(v.k), data: v.k as unknown as Record<string, unknown> });
        } else if (o?.type === "reklama-stav" && /^[0-9]{5,}$/.test(String(o.objektId)) && (o.stav === "ACTIVE" || o.stav === "PAUSED")) {
          actions.push({ type: "reklama-stav", label, data: o });
        // Zadanie pre Claude Code — veci, ktoré Kokpit sám nespraví (kód,
        // WordPress, prehliadač). Klik ho len skopíruje; nič sa nevykoná.
        } else if (o?.type === "prompt-claude" && String(o.text || "").trim().length >= 20) {
          actions.push({ type: "prompt-claude", label: label || "Skopírovať zadanie pre Claude Code", data: o });
        } else if (o?.type === "mail-odpoved" && typeof o.id === "string" && o.id && String(o.text || "").trim().length > 2) {
          actions.push({ type: "mail-odpoved", label, data: { id: o.id, text: String(o.text) } });
        // Návrh faktúry z mailu (13. 12. 2026) — len vyplní formulár, nevystaví.
        } else if (o?.type === "faktura-navrh") {
          const v = fakturaNavrhZBloku(o as Record<string, unknown>);
          if (v.ok) actions.push({ type: "faktura-navrh", label: label || `Faktúra: ${v.n.klient}`, data: v.n as unknown as Record<string, unknown> });
        } else if (o?.type === "mail-moznosti" && typeof o.id === "string" && o.id && Array.isArray(o.volby)) {
          const volby = (o.volby as Partial<Volba>[]).filter((v) => String(v?.text || "").trim().length > 2 && v?.nazov)
            .slice(0, 3).map((v) => ({ nazov: String(v.nazov).slice(0, 60), text: String(v.text) }));
          if (volby.length) actions.push({ type: "mail-moznosti", label, data: { id: o.id, od: String(o.od || ""), volby } });
        // Nová ranná správa (17. 12. 2026) — appka ju spustí sama, kalendár stiahne nanovo.
        } else if (o?.type === "rano-znova") {
          actions.push({ type: "rano-znova", label: label || "Nová ranná správa z aktuálneho kalendára" });
        } else if (o?.type === "klient-info") {
          const k = klientInfo(o, dnesPraha());
          if (k) actions.push({ type: "klient-info", label, name: k.name, data: k });
        } else if (o?.type === "mkt-znacka" && typeof o.text === "string" && /^\d{4}-\d{2}-\d{2}$/.test(String(o.datum))) {
          actions.push({ type: "mkt-znacka", label, data: o });
        }
      } catch {
        /* ignore malformed */
      }
      return "";
    })
    .trim();
  return { text, actions };
}

/** Ranná správa prichádza zo servera ako čistý text — bloky sa z nej vyberú až tu. */
const rozbal = (msgs: Msg[]): Msg[] => msgs.map((m) => {
  if (m.role !== "assistant" || m.actions || !m.text?.includes("```psb-action")) return m;
  const { text, actions } = parseActions(m.text);
  return { ...m, text, actions: actions.length ? actions : undefined };
});

/**
 * Podfarbí hľadaný výraz vnútri obyčajného textu.
 *
 * Rámček okolo bubliny povie, KTORÁ správa to je; v odseku na desať riadkov
 * sa slovo aj tak hľadá očami. Preto sa značí samotná pasáž.
 */
function oznac(text: string, hladat: string, key: number) {
  const h = hladat.trim();
  if (!h) return <Fragment key={key}>{text}</Fragment>;
  const re = new RegExp(`(${h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
  const casti = text.split(re);
  if (casti.length < 2) return <Fragment key={key}>{text}</Fragment>;
  return (
    <Fragment key={key}>
      {casti.map((c, k) =>
        k % 2 === 1
          ? <mark key={k} style={{ background: mix(C.accent, 42), color: "inherit", borderRadius: 3, padding: "0 2px" }}>{c}</mark>
          : <Fragment key={k}>{c}</Fragment>,
      )}
    </Fragment>
  );
}

// Minimal formatter: **bold**, `code`, «clickable client name», and newlines.
function fmt(text: string, onClientClick?: (name: string) => void, onNavigate?: (tab: string, sub?: string) => void, hladat?: string, jeKlient?: (meno: string) => boolean, onKampan?: (n: NavrhKampane) => void) {
  return text.split("\n").map((line, i) => {
    const parts = line.split(/(\*\*\[[^\]]+\]\([^\s)]+\)\*\*|\[[^\]]+\]\([^\s)]+\)|\*\*[^*]+\*\*|`[^`]+`|«[^»]+»|⟦[^⟧]+⟧|(?:https?:\/\/|(?:www\.)?(?:prosapiens\.cz|instagram\.com)\/)[^\s)»"]+)/g).map((p, j) => {
      // [text](adresa) — Jarvis v reklamnej debate píše odkazy po markdownovsky
      // a na obrazovke z toho ostávali hranaté zátvorky a surová adresa, tučné
      // **[text](adresa)** bez možnosti kliknúť vôbec (rozbor, 1. 11. 2026).
      const md = mdOdkaz(p);
      if (md) {
        const a = <a key={j} href={md.url} target="_blank" rel="noreferrer" style={{ color: C.accentLight, textDecoration: "underline", fontWeight: 600, wordBreak: "break-word" }}>{md.text} ↗</a>;
        return md.tucne ? <strong key={j}>{a}</strong> : a;
      }
      // ⟦text|tab|podzáložka⟧ — odkaz na miesto v appke. „Kde to nájdem"
      // je najčastejšia otázka a popis cesty slovami ju nerieši: človek si
      // aj tak musí naklikať štyri obrazovky.
      if (p.startsWith("⟦") && p.endsWith("⟧")) {
        // ⟦kampan|cieľ|adresa|rozpočet|názov⟧ — návrh kampane z rozhovoru.
        // Debata o tom, čo pustiť, a formulár na to boli dve obrazovky;
        // toto je tlačidlo medzi nimi. Vyplní, nezakladá — zakladá sa až
        // v paneli, a aj tam pozastavenú.
        const navrh = navrhZTokenu(p.slice(1, -1));
        if (navrh) {
          return onKampan
            ? <button key={j} onClick={() => onKampan(navrh)}
                style={{ background: mix(C.accent, 14), border: `1px solid ${mix(C.accent, 45)}`, borderRadius: 6, padding: "1px 7px", margin: "0 1px", color: C.accentLight, fontWeight: 600, cursor: "pointer", fontSize: "inherit", fontFamily: "inherit" }}>
                pripraviť kampaň: {navrh.nazov} →
              </button>
            : <strong key={j}>{navrh.nazov}</strong>;
        }
        const [txt, tab, sub, kotva] = p.slice(1, -1).split("|");
        // Jarvis sem 16. 8. napísal adresu instagramového príspevku namiesto
        // názvu záložky. Tlačidlo sa vykreslilo a klik viedol na neexistujúcu
        // obrazovku. Adresa je čitateľný úmysel — otvor ju, nehádaj sa s ním.
        if (jeVonkajsiOdkaz(tab || "")) {
          return (
            <a key={j} href={tab} target="_blank" rel="noreferrer"
               style={{ background: mix(C.accent, 14), border: `1px solid ${mix(C.accent, 45)}`, borderRadius: 6, padding: "1px 7px", margin: "0 1px", color: C.accentLight, fontWeight: 600, textDecoration: "none", display: "inline-block" }}>
              {txt} ↗
            </a>
          );
        }
        // Štvrtá časť je kotva na konkrétnu kartu. Doviesť človeka na
        // obrazovku a nechať ho hľadať tabuľku medzi desiatimi kartami je
        // polovičná práca — presne to Jerry vytkol pri tempe klienta.
        const chod = () => {
          onNavigate!(tab, sub || undefined);
          if (!kotva) return;
          let pokus = 0;
          const trafit = () => {
            const el = document.getElementById(kotva);
            if (el) { el.scrollIntoView({ block: "start", behavior: "smooth" }); return; }
            if (pokus++ < 20) requestAnimationFrame(trafit);
          };
          requestAnimationFrame(trafit);
        };
        // Mŕtve tlačidlo je horšie než žiadne: kto naň klikne a nič sa
        // nestane, prestane veriť aj tým, ktoré fungujú.
        if (!jePlatnyCiel(tab || "")) return <strong key={j}>{txt}</strong>;
        return onNavigate && tab
          ? <button key={j} onClick={chod} style={{ background: mix(C.accent, 14), border: `1px solid ${mix(C.accent, 45)}`, borderRadius: 6, padding: "1px 7px", margin: "0 1px", color: C.accentLight, fontWeight: 600, cursor: "pointer", fontSize: "inherit", fontFamily: "inherit" }}>{txt} →</button>
          : <strong key={j}>{txt}</strong>;
      }
      // Adresa stránky sa stane odkazom. Jerry 16. 8. klikol na názov článku
      // v odpovedi a čakal, že sa článok otvorí — čakanie je namieste, len to
      // dovtedy nemalo kam viesť.
      const plna = naPlnuAdresu(p);
      if (plna) {
        // Popis odkazu: holá adresa instagramového príspevku je nečitateľný
        // kód, adresa článku aspoň niečo hovorí. Preto sa IG pomenuje slovom.
        const ig = /instagram\.com\/(p|reel|reels)\//.test(plna);
        // Šípka je aj pri článku, nielen pri Instagrame. Bez nej vyzerá
        // „prosapiens.cz/arm-lines" uprostred vety ako obyčajný text a Jerry
        // 17. 8. hlásil, že prekliky chýbajú — pritom tam boli.
        const popis = ig
          ? "otvoriť na Instagrame ↗"
          // Parametre (`?utm_source=…`) sa nečítajú a robili z odkazu dva riadky.
          : `${plna.replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "")} ↗`;
        return <a key={j} href={plna} target="_blank" rel="noreferrer" style={{ color: C.accentLight, textDecoration: "underline", fontWeight: 600, wordBreak: "break-word" }}>{popis}</a>;
      }
      if (p.startsWith("**") && p.endsWith("**")) {
        const vnutri = naPlnuAdresu(p.slice(2, -2));
        if (vnutri) return <strong key={j}><a href={vnutri} target="_blank" rel="noreferrer" style={{ color: C.accentLight, textDecoration: "underline", wordBreak: "break-word" }}>{vnutri.replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "")} ↗</a></strong>;
        return <strong key={j}>{p.slice(2, -2)}</strong>;
      }
      if (p.startsWith("`") && p.endsWith("`")) return <code key={j} style={{ background: mix(C.accent, 14), padding: "1px 4px", borderRadius: 4, fontSize: 12 }}>{p.slice(1, -1)}</code>;
      if (p.startsWith("«") && p.endsWith("»")) {
        // Tvar «Richardom Matlom|Richard Matl»: vľavo to, čo sa ZOBRAZÍ,
        // vpravo presné meno, na ktoré odkaz vedie.
        //
        // Bez toho musel Jarvis písať meno vždy v prvom páde a vychádzalo
        // z toho „tréning s Richard Matl" — v každej vete, kde sa spomenie
        // klient (18. 8. 2026). Skloňovať to za neho nevieme: slovenské
        // priezviská sa ohýbajú rôzne a zlé skloňovanie je horšie než žiadne.
        // Kto pád nepotrebuje, píše ako doteraz — jedna časť, žiadna zvislica.
        const { text, meno: name } = menoOdkazu(p.slice(1, -1));
        // Bez zoznamu klientov sa správame ako doteraz; keď ho máme a meno
        // v ňom nie je, zostane z toho obyčajný zvýraznený text.
        if (jeKlient && !jeKlient(name)) return <strong key={j}>{text}</strong>;
        return onClientClick
          ? <button key={j} onClick={() => onClientClick(name)} style={{ background: "none", border: "none", padding: 0, margin: 0, color: C.accentLight, fontWeight: 600, cursor: "pointer", textDecoration: "underline", fontSize: "inherit", fontFamily: "inherit" }}>{text}</button>
          : <strong key={j}>{text}</strong>;
      }
      return hladat ? oznac(p, hladat, j) : <Fragment key={j}>{p}</Fragment>;
    });
    return <div key={i} style={{ minHeight: line.trim() ? undefined : 6 }}>{parts}</div>;
  });
}

/** Text od Jarvisa na čítanie (bez tlačidiel akcií) — mená klientov ostávajú odkazmi. */
export function TextJarvisa({ text, jeKlient, onClientClick, onNavigate }: { text: string; jeKlient?: (meno: string) => boolean; onClientClick?: (name: string) => void; onNavigate?: (tab: string, sub?: string) => void }) {
  return <>{fmt(text.replace(/```psb-action[\s\S]*?(```|$)/g, "").trim(), onClientClick, onNavigate, undefined, jeKlient)}</>;
}

// ── Shared chat brain — instantiate ONCE (in App) so the floating panel and the
// inline dashboard widget share the same conversation. ─────────────────────────
export type AssistantChat = ReturnType<typeof useAssistantChat>;

export function useAssistantChat(
  context: AiContext,
  actions: Actions,
  /** Ohlási, že Jarvis práve založil príspevok — aby bolo kam sa vrátiť. */
  onNaplanovane?: (mesiac: string, faza: number, id?: string) => void,
  /**
   * Pevná konverzácia (reklamný agent, 10. 10. 2026): jedno stále vlákno
   * s vlastným zameraním, ktoré sa otvára vždy to isté. Druhá inštancia
   * hooku nesmie siahať na spoločné nastavenia hlavného Jarvisa
   * (localStorage panela, hĺbky ani zoznamu rozhovorov).
   */
  pevny?: { id: string; kategoria: string; nazov: string },
  /** Prihlásené konto — rannú správu, hlasovku a zápis bez kliku má zatiaľ len Jerry. */
  kto?: string | null,
) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ filename: string; text: string }[] | null>(null);
  const [attach, setAttach] = useState<string[]>([]);
  // "Hlboká debata" — sends the turn to Opus instead of Sonnet. Off by default
  // (Opus is slower); on for strategy talks, where the thinking is the point.
  const [deep, setDeep] = useState(!!pevny);
  // Čo práve robí — "Pozerám do dát…", dôvod dopytu, "Otváram knihu…".
  // Bez toho vyzerá nástrojové kolo ako zamrznutá appka.
  const [stav, setStav] = useState("");
  /** Zápis bez kliku, hlasovka a ranná správa. */
  const asistent = JARVIS_RANO_NAOSTRO && !pevny && kto?.toLowerCase() === "jerry";
  /** Ranná správa: „" = nič, „nacitavam", inak veta, prečo neprišla. */
  const [ranoStav, setRanoStav] = useState("");
  useEffect(() => {
    if (pevny) return;
    try { if (localStorage.getItem("psb-ai-deep") === "1") setDeep(true); } catch { /* ignore */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (pevny) return;
    try { localStorage.setItem("psb-ai-deep", deep ? "1" : "0"); } catch { /* ignore */ }
  }, [deep]); // eslint-disable-line react-hooks/exhaustive-deps
  // Whether the floating bottom-right panel is open (shared so a client-name click
  // from the inline widget can pop it open on the next tab). Persisted.
  const [floatingOpen, setFloatingOpen] = useState(false);
  /**
   * Zameranie rozhovoru — marketing | peniaze | klienti | "" (všetko).
   *
   * Drží sa tu a nie vo veľkom okne, lebo je to vlastnosť KONVERZÁCIE, nie
   * obrazovky: keď sa vrátiš k starej debate o peniazoch, má sa otvoriť ako
   * debata o peniazoch. Preto sa ukládá spolu so správami.
   */
  const [kategoria, setKategoria] = useState(pevny?.kategoria || "");
  /**
   * Prerušenie rozpísanej odpovede.
   *
   * Drží sa v ref a nie v state, lebo `ask` ho musí prepísať a prečítať v tom
   * istom priebehu — cez state by čítal starú hodnotu a zastavovalo by sa
   * predošlé volanie.
   */
  const abortRef = useRef<AbortController | null>(null);
  /** História práve načítaná z databázy — tá sa späť neukladá. */
  const uzVDatabaze = useRef<unknown>(null);
  // Vetva sa pozná až pri prvom uložení nového rozhovoru — preto ref, nie state:
  // state by sa do efektu dostal až o render neskôr a prvý zápis by ju minul.
  const vetvaRef = useRef(false);
  /**
   * „Neotváraj prázdny rozhovor, nesiem ti hotový."
   *
   * Jarvisovo okno pri otvorení VŽDY začína načisto — pri kliku na záložku
   * je to správne. Lenže 17. 8. 2026 dostala karta „Čo publikovať ďalej"
   * tlačidlo, ktoré položí otázku a prepne do okna; okno sa medzitým otvorilo
   * a otázku zmazalo. Kto ju posiela, si tým vypýta výnimku.
   */
  const zachovajRef = useRef(false);
  const zachovajOkno = () => { zachovajRef.current = true; };
  const spotrebujZachovaj = () => { const b = zachovajRef.current; zachovajRef.current = false; return b; };
  /**
   * Je to naozaj meno klienta?
   *
   * 16. 8. Jarvis obalil do «» názov článku a appka z neho spravila odkaz na
   * klienta — klik prehodil Jerryho na Klientov, na nikoho. Odkaz, ktorý vedie
   * inam než sľubuje, je horší než obyčajný text, tak sa kreslí len vtedy,
   * keď to meno v dátach naozaj je.
   */
  const jeKlient = useMemo(() => {
    const mena = new Set(
      ((context as { klientiDetail?: { meno?: string }[] }).klientiDetail || [])
        .map((k) => (k.meno || "").trim().toLowerCase())
        .filter(Boolean),
    );
    return (meno: string) => mena.has(meno.trim().toLowerCase());
  }, [context]);
  /**
   * Výraz, ktorý sa má v otvorenom rozhovore vyznačiť.
   *
   * Nájsť rozhovor je len polovica práce — v debate na sto správ sa pasáž
   * hľadá očami rovnako dlho ako predtým. Preto sa výraz nesie z hľadania
   * až sem a správa, v ktorej je, sa podfarbí a odroluje na seba.
   */
  const [zvyraznit, setZvyraznit] = useState("");
  useEffect(() => {
    if (pevny) return;
    try { if (localStorage.getItem("psb-ai-open") === "1") setFloatingOpen(true); } catch { /* ignore */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (pevny) return;
    try { localStorage.setItem("psb-ai-open", floatingOpen ? "1" : "0"); } catch { /* ignore */ }
  }, [floatingOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Chat history (saved in localStorage; archive/delete) ──
  const [chats, setChats] = useState<SavedChat[]>([]);
  /** Pevná konverzácia: história z databázy je načítaná (inak by prvá otázka prepísala vlákno). */
  const [pripraveny, setPripraveny] = useState(!pevny);
  const [chatId, setChatId] = useState<string>(() => pevny?.id || newId());
  // Najprv localStorage (história je hneď po ruke), potom D1 (pravda naprieč
  // zariadeniami). Databáza vyhráva — je to jediná kópia, ktorú vidí aj mobil.
  //
  // Načítava sa LEN ZOZNAM do histórie, nie posledná konverzácia. Kokpit ju
  // predtým po štarte otvoril a panel ukazoval odpoveď spred dní — dnes ráno
  // to bola rezerva s vtedajším kurzom bitcoinu, ktorá si protirečila
  // s dlaždicou. Jarvis má pri otvorení začínať načisto (Jerry, 28. 8. 2026);
  // starý rozhovor je na jeden klik v histórii a nič sa nestráca.
  useEffect(() => {
    let zivy = true;
    if (!pevny) {
      try {
        const raw = JSON.parse(localStorage.getItem(CHATS_KEY) || "null");
        if (Array.isArray(raw) && raw.length) setChats(raw);
      } catch { /* ignore */ }
    }
    void fetchJarvisMemory().then(({ chats: db }) => {
      if (zivy && pevny) setPripraveny(true);
      if (!zivy || !Array.isArray(db) || !db.length) return;
      const zoz = db as SavedChat[];
      setChats(zoz);
      // Pevná konverzácia sa otvára so svojou históriou — to je jej zmysel.
      // Len keď sa do nej medzitým nezačalo písať.
      if (pevny) {
        const c = zoz.find((x) => x.id === pevny.id);
        if (c?.messages?.length) setMsgs((m) => {
          if (m.length) return m;
          const nacitane = opravStratene(c.messages);
          uzVDatabaze.current = nacitane;
          return nacitane;
        });
        return;
      }
      try { localStorage.setItem(CHATS_KEY, JSON.stringify(zoz.slice(0, 50))); } catch { /* ignore */ }
    }).catch(() => { if (zivy) setPripraveny(true); });
    return () => { zivy = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Auto-save: localStorage okamžite, databáza s odstupom. Počas streamovania
  // sa msgs mení niekoľkokrát za sekundu — ukladať do D1 pri každej delte by
  // znamenalo POST s celou históriou (vrátane base64 obrázkov) desiatky ráz na
  // jednu odpoveď. Sekunda a pol po poslednej zmene bohato stačí; localStorage
  // medzitým drží aktuálny stav pre prípad zavretia okna.
  useEffect(() => {
    if (!msgs.length) return;
    // Práve načítaná história pevnej debaty (Reklama · Jarvis) sa neukladá späť:
    // každé otvorenie appky posielalo celú debatu POSTom a menilo jej dátum,
    // hoci sa v nej nič nestalo (rozbor, 1. 11. 2026).
    if (msgs === uzVDatabaze.current) return;
    let zaznam: SavedChat | null = null;
    setChats((prev) => {
      const existing = prev.find((c) => c.id === chatId);
      zaznam = { id: chatId, title: pevny && chatId === pevny.id ? pevny.nazov : kategoria === RANO && existing ? existing.title : chatTitle(msgs), messages: msgs, updatedAt: Date.now(), archived: existing?.archived, kategoria, vetva: existing?.vetva ?? vetvaRef.current };
      vetvaRef.current = false;
      const next = [zaznam, ...prev.filter((c) => c.id !== chatId)];
      if (!pevny) { try { localStorage.setItem(CHATS_KEY, JSON.stringify(next.slice(0, 50))); } catch { /* ignore */ } }
      return next;
    });
    const t = setTimeout(() => {
      if (zaznam) void saveJarvisChat({ id: zaznam.id, title: zaznam.title, messages: msgs, archived: !!zaznam.archived, kategoria: zaznam.kategoria || "" });
    }, 1500);
    return () => clearTimeout(t);
  }, [msgs, chatId]);

  const persistChats = (next: SavedChat[]) => {
    setChats(next);
    if (pevny) return;
    try { localStorage.setItem(CHATS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
    /**
   * Nový rozhovor si zameranie PONECHÁ.
   *
   * Kto práve dokončil debatu o peniazoch a klikne „nový", chce takmer vždy
   * ďalšiu debatu o peniazoch. Vynulovanie na „všetko" by ho nútilo
   * prepínať pri každej otázke.
   */
  const newChat = (nova?: string) => {
    setChatId(newId()); setMsgs([]); setInput(""); setAttach([]);
    if (typeof nova === "string") setKategoria(nova);
  };
  /**
   * Otvor panel s prázdnym oknom.
   *
   * Pre tlačidlá, ktorými Jarvisa otvára ČLOVEK — bublina vpravo dole. Kto
   * otvára panel preto, že mu nesie hotovú otázku (register, karty obsahu,
   * uzávierky), volá `setFloatingOpen` priamo a rozhovor si nezmaže.
   *
   * Rozpísaná odpoveď sa najprv zastaví: keby dobiehala do starých msgs,
   * dopísala by sa do práve otvoreného prázdneho okna. Čo z nej stihlo prísť,
   * zostáva uložené pod pôvodným rozhovorom.
   */
  const otvorPrazdny = () => { abortRef.current?.abort(); newChat(); setFloatingOpen(true); };
  /**
   * Oprava už odoslanej otázky.
   *
   * Všetko za ňou sa zahodí a otázka odíde znova. Nie je to cenzúra histórie —
   * je to jediný spôsob, ako sa dá preklep opraviť bez toho, aby Jarvis videl
   * pôvodnú aj opravenú verziu a odpovedal na zmes. Jerry o to požiadal spolu
   * s cmd+Z: keď sa pri zápise sekne, nemá ako cúvnuť.
   */
  /** Zastaví rozpísanú odpoveď. Text, ktorý už prišiel, zostáva. */
  const zastav = () => abortRef.current?.abort();

  /**
   * Vetva rozhovoru od konkrétnej otázky.
   *
   * PREČO TO NIE JE TO ISTÉ ČO „UPRAVIŤ"
   *
   * „Upraviť" prepíše otázku a všetko za ňou ZAHODÍ — to je správne pri
   * preklepe, ale zlé, keď sa chce Jerry vrátiť o desať správ a spýtať sa
   * inak, pričom pôvodná niť má zostať. Doteraz mal na výber len mazať.
   *
   * Vetva založí NOVÝ rozhovor s históriou po tú otázku (bez nej) a text
   * otázky vloží do políčka, aby sa dal prepísať. Pôvodný rozhovor sa
   * nedotkne — leží v zozname vedľa.
   */
  const vetvi = (index: number) => {
    if (busy) return;
    const zaklad = msgs.slice(0, index);
    const text = msgs[index]?.zobrazit ?? msgs[index]?.text ?? "";
    vetvaRef.current = true;
    setChatId(newId());
    setMsgs(zaklad);
    setAttach([]);
    setInput(text);
  };

  const upravSpravu = (index: number, text: string) => {
    if (busy) return;
    const t = text.trim();
    if (!t) return;
    void ask(t, undefined, msgs.slice(0, index));
  };

  /**
   * Presun konverzácie do iného zamerania.
   *
   * Mení sa ULOŽENÝ záznam, nie len otvorený rozhovor — inak by sa presun
   * pri zavretí okna stratil. Keď je presúvaná konverzácia práve otvorená,
   * prepne sa aj jej živé zameranie, aby obrazovka a záznam nehovorili
   * rôzne veci.
   */
  const presunChat = (id: string, nova: string) => {
    const c = chats.find((x) => x.id === id);
    if (!c) return;
    persistChats(chats.map((x) => (x.id === id ? { ...x, kategoria: nova, updatedAt: Date.now() } : x)));
    void saveJarvisChat({ id: c.id, title: c.title, messages: c.messages, archived: !!c.archived, kategoria: nova });
    if (id === chatId) setKategoria(nova);
  };

  const openChat = (id: string, vyraz?: string) => { const c = chats.find((x) => x.id === id); if (c) { setChatId(id); setMsgs(opravStratene(rozbal(c.messages || []))); setKategoria(c.kategoria || ""); setZvyraznit(vyraz || ""); } };
  /**
   * Otvorí Jarvisovu rannú správu. Je to obyčajný rozhovor, ktorý začal on —
   * píše a hovorí sa doňho rovnako ako do každého iného.
   */
  const otvorRano = async () => {
    if (ranoStav === "nacitavam") return;
    abortRef.current?.abort();
    setRanoStav("nacitavam");
    const r = await nacitajRano();
    if (!r.ok || !r.id || !r.messages) {
      setRanoStav(r.error === "no_key"
        ? "Chýba kľúč k AI, preto Jarvis nevie rannú správu napísať."
        : "Ranná správa teraz neprišla. Skús to o chvíľu znova.");
      console.error("ranná správa:", r.error);
      return;
    }
    const nacitane = rozbal(r.messages as Msg[]);
    uzVDatabaze.current = nacitane;
    setRanoStav("");
    setChatId(r.id); setAttach([]); setKategoria(RANO); setMsgs(nacitane);
    setChats((prev) => [{ id: r.id as string, title: r.title || "Ráno", messages: nacitane, updatedAt: Date.now(), kategoria: RANO }, ...prev.filter((c) => c.id !== r.id)]);
  };
  const deleteChat = (id: string) => { persistChats(chats.filter((c) => c.id !== id)); void deleteJarvisChat(id); if (id === chatId) newChat(); };
  const archiveChat = (id: string) => {
    const next = chats.map((c) => (c.id === id ? { ...c, archived: !c.archived } : c));
    persistChats(next);
    const c = next.find((x) => x.id === id);
    if (c) void saveJarvisChat({ id: c.id, title: c.title, messages: c.messages, archived: !!c.archived, kategoria: c.kategoria || "" });
    if (id === chatId) newChat();
  };

  async function handleIncoming(list: FileList | File[] | null) {
    const arr = [...(list || [])];
    const csv = arr.filter((f) => f.name.toLowerCase().endsWith(".csv"));
    const imgs = arr.filter((f) => f.type.startsWith("image/"));
    // PDF a textové súbory. CSV má vlastnú cestu (import do tabuliek), preto tu nie je.
    const dokumenty = arr.filter((f) => !f.type.startsWith("image/") && !f.name.toLowerCase().endsWith(".csv")
      && (f.type === "application/pdf" || f.type.startsWith("text/") || f.type === "application/json"
          || /\.(pdf|txt|md|json)$/i.test(f.name)));
    if (csv.length) {
      const read = await Promise.all(csv.map(async (f) => ({ filename: f.name, text: await f.text() })));
      setPending(read);
    }
    if (imgs.length) {
      const urls = await Promise.all(imgs.slice(0, 4).map(fileToDataUrl));
      setAttach((a) => [...a, ...urls].slice(0, 4));
    }
    if (dokumenty.length) {
      // Nad ~5 MB Worker požiadavku nedotiahne. Radšej to povedať hneď, než
      // nechať človeka čakať na odpoveď, ktorá nepríde.
      const velke = dokumenty.filter((f) => f.size > 5_000_000).map((f) => f.name);
      const dobre = dokumenty.filter((f) => f.size <= 5_000_000).slice(0, 3);
      const urls = await Promise.all(dobre.map(async (f) => {
        const raw = await fileToDataUrl(f);
        const m = /^data:([^;]+);base64,(.*)$/.exec(raw);
        // Uložiť rovno pri priložení. Do rozhovoru ide len odkaz — obsah drží
        // databáza 30 dní. Keď uloženie zlyhá, pošle sa aspoň data URL:
        // odpoveď dostane, len sa dokument po načítaní stránky stratí.
        if (m) {
          try {
            const r = await fetch("/api/jarvis-dokument", {
              method: "POST", credentials: "same-origin",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ meno: f.name, typ: m[1], data: m[2], chatId }),
            }).then((x) => x.json());
            if (r?.ok && r.id) return `psbdoc:${r.id}|${f.name}`;
          } catch { /* nižšie záložná cesta */ }
        }
        return raw.replace(/^data:([^;]+);base64,/, (_x, typ) => `data:${typ};name=${encodeURIComponent(f.name)};base64,`);
      }));
      if (urls.length) setAttach((a) => [...a, ...urls].slice(0, 4));
      if (velke.length) setMsgs((m) => [...m, { role: "assistant", text: `Súbor ${velke.join(", ")} je väčší než 5 MB a neprešiel by. Skús ho rozdeliť alebo poslať len tú časť, o ktorú ide.`, systemova: true }]);
    }
  }

  /**
   * `zaklad` = z akej histórie sa má vychádzať. Bez neho z aktuálnej.
   *
   * Potrebné na opravu odoslanej správy: prepísaná otázka musí odísť
   * s históriou PRED ňou, nie za pôvodnou verziou. Inak by Jarvis videl obe
   * a odpovedal na zmes.
   */
  /**
   * @param obrazky Prílohy pripojené PROGRAMOVO (data URI), keď ich nevkladal
   *   človek cez sponku. Cez `setAttach` to nejde: stav sa prejaví až v ďalšom
   *   vykreslení a `ask` volané hneď za ním by videlo starú hodnotu.
   */
  async function ask(question: string, zobrazit?: string, zaklad?: Msg[], obrazky?: string[]) {
    const q = question.trim();
    if ((!q && !attach.length && !obrazky?.length) || busy) return;
    const imgs = obrazky?.length ? obrazky : attach.length ? attach : undefined;
    const history: Msg[] = [...(zaklad ?? msgs), { role: "user", text: q || "Pozri tento obrázok.", images: imgs, zobrazit }];
    // Add the user message + an empty assistant placeholder that fills as the answer streams.
    setMsgs([...history, { role: "assistant", text: "" }]);
    setInput("");
    setAttach([]);
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const setLast = (patch: Msg) => setMsgs((m) => { const n = m.slice(); n[n.length - 1] = patch; return n; });
    const res = await sendChat(
      history.map((m) => ({ role: m.role, content: sNavrhomMailu(m), images: m.images })),
      context,
      // Live update — strip any (possibly partial) action block from the visible text.
      (full) => setLast({ role: "assistant", text: full.replace(/```psb-action[\s\S]*$/, "").trimEnd() }),
      deep,
      setStav,
      kategoria,
      ctrl.signal,
      asistent,
    );
    abortRef.current = null;
    setBusy(false);
    setStav("");
    if (res.ok) {
      const { text: surovy, actions: acts } = parseActions(res.reply);
      // „[appka] Zapísané…“ smie písať len appka (17. 12. 2026: Jarvis si ho vymyslel bez bloku).
      const { text: bezVymysleneho, vymyslene } = bezVymyslenehoPotvrdenia(surovy);
      const text = vymyslene && !acts.some((a) => a.type === "klient-info")
        ? `${bezVymysleneho}\n\n⚠ Jarvis napísal, že je to zapísané, ale zápis neposlal — v Kokpite sa nič nezapísalo. Napíš mu to ešte raz.`
        : bezVymysleneho;
      // Pri novej rannej správe model občas pošle len blok — prázdna bublina „…“ by vyzerala ako chyba.
      const vypln = acts.some((a) => a.type === "rano-znova") ? "Sťahujem kalendár a píšem novú rannú správu." : "…";
      setLast({ role: "assistant", text: text || vypln, actions: acts.length ? acts : undefined });
      // Čo človek sám povedal o klientovi, zapíše sa hneď. Keď to meno v jeho
      // vete nepadlo (omyl, alebo to Jarvis vyčítal inde), ostane tlačidlo.
      // „Sprav nový ranný report“ — Jerry to práve povedal, tak sa nepýta druhýkrát klikom.
      const znova = asistent ? acts.findIndex((a) => a.type === "rano-znova") : -1;
      if (znova >= 0) await novaRanna(history.length, znova);
      if (asistent) for (const [ai, a] of acts.entries()) {
        if (a.type !== "klient-info") continue;
        if (jeMenovany(a.name || "", q)) await zapisKlienta(history.length, ai, a);
        else upravAkciu(history.length, ai, { chyba: "Ešte nezapísané: toto meno v tvojej správe nepadlo, tak to radšej potvrď." });
      }
    } else if (res.error === "zastavene") {
      // Rozpísaný text NEPREPISUJEME — je to prerušenie, nie zahodenie.
      // Prázdnu odpoveď by ale bublina nechala visieť naprázdno.
      setMsgs((m) => {
        const n = m.slice();
        const p = n[n.length - 1];
        n[n.length - 1] = { role: "assistant", text: p?.text ? `${p.text}\n\n— zastavené —` : "— zastavené —" };
        return n;
      });
    } else {
      setLast({ role: "assistant", text: errorText(res.error, res.detail, res.status) });
    }
  }

  // Čo sa po kliknutí naozaj stalo — späť do rozhovoru.
  //
  // Jarvis navrhol zápis, Jerry klikol, a Jarvis o tom nemal tušenie. Na
  // otázku „a je to zapísané?" nevedel odpovedať a v ďalšom kole ponúkal to
  // isté znova. Správa ide do histórie, takže ju v ďalšom kole vidí — a Jerry
  // vidí potvrdenie, že klik niečo urobil.
  const oznamVysledok = (text: string) =>
    setMsgs((m) => [...m, { role: "user", text: `[appka] ${text}`, systemova: true }]);

  const upravAkciu = (mi: number, ai: number, zmena: Partial<ParsedAction>) =>
    setMsgs((prev) => prev.map((m, i) => (i === mi && m.actions ? { ...m, actions: m.actions.map((a, j) => (j === ai ? { ...a, ...zmena } : a)) } : m)));

  /** Pauza (keď je dátum) a veta do denníka. Pri chybe ostane tlačidlo, nič sa netvári ako zapísané. */
  async function zapisKlienta(mi: number, ai: number, a: ParsedAction) {
    const d = a.data as { do?: string; poznamka?: string };
    const k = actions.stavKlienta(a.name || "");
    if (!k) { upravAkciu(mi, ai, { chyba: `Klienta „${a.name}“ v Kokpite nepoznám.` }); return; }
    if (d.do && !(await actions.setOverride(k.meno, "status", `Pauza|${d.do}`))) { upravAkciu(mi, ai, { chyba: "Pauza sa nezapísala." }); return; }
    const dovod = await zapisDoDennika(k.meno, `${d.poznamka}${d.do ? ` (pauza do ${fmtDMY(d.do)})` : ""}`);
    if (dovod) {
      // Pauza bez dôvodu by o pol roka nikomu nič nepovedala — radšej nič než polovica.
      if (d.do) await actions.setOverride(k.meno, "status", k.status);
      upravAkciu(mi, ai, { chyba: `Zápis do denníka neprešiel: ${dovod}` });
      return;
    }
    upravAkciu(mi, ai, { done: true, predtym: k.status, chyba: undefined, name: k.meno });
  }
  async function vratKlienta(mi: number, ai: number, a: ParsedAction) {
    const d = a.data as { do?: string };
    if (d.do && !(await actions.setOverride(a.name || "", "status", a.predtym || ""))) { upravAkciu(mi, ai, { chyba: "Vrátenie neprešlo." }); return; }
    // Denník sa nemaže, oprava sa doň dopíše.
    const dovod = await zapisDoDennika(a.name || "", "Predošlý zápis od Jarvisa neplatí, vrátené späť.");
    upravAkciu(mi, ai, { vratene: true, chyba: dovod ? `V denníku oprava chýba: ${dovod}` : undefined });
  }

  /**
   * Nová ranná správa z čerstvého kalendára. Server ju pripíše do dnešného
   * ranného rozhovoru a appka ju ukáže aj v tom, kde padla prosba. Pri chybe
   * ostane tlačidlo „skúsiť znova“.
   */
  async function novaRanna(mi: number, ai: number) {
    setBusy(true);
    const r = await novaRannaSprava(setStav);
    setBusy(false);
    setStav("");
    if (!r.ok || !r.id || !r.messages) {
      upravAkciu(mi, ai, { chyba: r.error === "no_key" ? "Chýba kľúč k AI, novú správu nenapíšem." : `Nová správa neprišla: ${String(r.error || "bez dôvodu").slice(0, 200)}` });
      return;
    }
    upravAkciu(mi, ai, { done: true, chyba: undefined });
    // Ukáže sa tam, kde sa Jerry pýtal. Prepnúť rozhovor by zahodilo jeho
    // ešte neuložený koniec (ukladá sa s odstupom); v rannom rozhovore už je.
    const { text, actions: acts } = parseActions(r.nova || "");
    if (text) setMsgs((m) => [...m, { role: "assistant", text, actions: acts.length ? acts : undefined }]);
  }

  function runAction(mi: number, ai: number) {
    const prva = msgs[mi]?.actions?.[ai];
    if (prva?.type === "rano-znova") { if (!prva.done && !busy) void novaRanna(mi, ai); return; }
    if (prva?.type === "klient-info") { if (!prva.done) void zapisKlienta(mi, ai, prva); return; }
    setMsgs((prev) => {
      const next = prev.map((m) => ({ ...m, actions: m.actions ? m.actions.map((a) => ({ ...a })) : undefined }));
      const a = next[mi]?.actions?.[ai];
      if (!a || a.done) return prev;
      if (a.type === "ack-anomaly") actions.ackAnomaly(a.key || "", a.note || "", true);
      else if (a.type === "unack-anomaly") actions.ackAnomaly(a.key || "", "", false);
      else if (a.type === "set-override" && a.name && a.field) {
        void actions.setOverride(a.name, a.field as never, a.value)
          .then((ok) => { if (!ok) oznamVysledok(`Zápis pre ${a.name} NEPREŠIEL — skús znova.`); });
      }
      else if (a.type === "zapis-zaver" && a.data) {
        void saveZaver(a.data).then((ok) => {
          if (!ok) { oznamVysledok("Záver sa NEZAPÍSAL — skús znova."); return; }
          // Závery sú v /api/data a idú do registra aj do stola klienta.
          void actions.refresh();
        });
      }
      else if (a.type === "vyhodnot-zaver" && a.data) {
        void vyhodnotZaver(String(a.data.id || ""), String(a.data.stav || "otvoreny"), String(a.data.vysledok || ""))
          .then((ok) => {
            if (!ok) { oznamVysledok("Vyhodnotenie sa NEZAPÍSALO — skús znova."); return; }
            void actions.refresh();
          });
      } else if (a.type === "zarad-pohyby" && a.data) {
        // Zaradenie bankových pohybov do kategórií. Toto je najväčšia ručná
        // práca v celej appke — 174 nezaradených riadkov po prvom importe — a
        // zároveň jediná, ktorú Jarvis vie spraviť naraz: kľúče si vytiahne
        // dopytom, kategórie vie a rozhodnutie vidí Jerry pred kliknutím.
        const zmeny = (a.data.zmeny as { kluc: string; kategoria: string }[]) || [];
        void fetch("/api/fio", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          // Jarvisovo zaradenie je návrh — oranžová fajka v uzávierke ostáva.
          body: JSON.stringify({ akcia: "kategoria", zmeny, potvrd: false }),
        })
          .then((r) => r.json())
          .then((j: { ok?: boolean; zmenene?: number; zamknute?: number }) => {
            oznamVysledok(j.ok
              ? `Zaradené: ${Sk.pohyby(j.zmenene ?? 0)}${j.zamknute ? `, ${j.zamknute} preskočených (zamknutý mesiac)` : ""}.`
              : "Zaradenie pohybov zlyhalo.");
            void actions.refresh();
            // Kategórie pohybov žijú v /api/fio, nie v /api/data — refresh
            // sám by P&L nepohol (kontrola 24. 9. 2026).
            oznam("peniaze");
          })
          .catch(() => oznamVysledok("Zaradenie pohybov zlyhalo — spojenie."));
      } else if ((a.type === "spusti-kampan" || a.type === "zastav-kampan") && a.data) {
        // Spustenie kampane z chatu — Jarvis navrhne, Jerry klikne, server
        // prejde kontrolórom (skontrolujPredSpustenim) a zapne alebo vypne
        // všetky tri úrovne naraz. Vzniklo 20. 8. 2026 po teste doručovania,
        // ktorý musel spúšťať Claude ručne cez API.
        const smer = a.type;
        void fetch("/api/meta", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ akcia: smer, kampanId: String(a.data.kampanId || "") }),
        })
          .then((r) => r.json())
          .then((j: { ok?: boolean; stav?: string; nazov?: string; odkaz?: string; kontrola?: string[]; error?: string }) => {
            if (j.ok) oznamVysledok(smer === "spusti-kampan"
              ? `Kampaň „${j.nazov}" SPUSTENÁ (kampaň + sada + reklama). Meta ju ešte schvaľuje. Kontrola očami: ${j.odkaz}`
              : `Kampaň „${j.nazov}" vypnutá — všetky tri úrovne POZASTAVENÉ.`);
            else if (j.kontrola?.length) oznamVysledok(`Kontrolór kampaň NEPUSTIL: ${j.kontrola.join(" · ")}`);
            else oznamVysledok(`Prepnutie kampane neprešlo: ${j.error || "bez dôvodu"}`);
          })
          .catch(() => oznamVysledok("Prepnutie kampane zlyhalo — spojenie."));
      } else if (a.type === "prompt-claude" && a.data) {
        void doSchranky(String(a.data.text)).then((ok) => oznamVysledok(ok
          ? "Zadanie pre Claude Code je v schránke — vlož ho do Clauda."
          : "Schránka odmietla — zadanie je v bloku vyššie, označ ho a skopíruj ručne."));
      } else if (a.type === "kampan-cela" && a.data) {
        oznamVysledok("Zakladám kampaň v Mete — kampaň, sada, reklama…");
        const volaj = (telo: Record<string, unknown>) => fetch("/api/meta", {
          method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(telo),
        }).then(async (r) => { const t = await r.text(); try { return JSON.parse(t) as Record<string, unknown>; } catch { return { ok: false, error: `HTTP ${r.status}: ${t.slice(0, 200)}` }; } });
        void zalozCeluKampan(a.data as unknown as KampanCela, volaj)
          .then((v) => { oznamVysledok(v.veta); oznam("reklama"); })
          .catch(() => oznamVysledok("Založenie kampane zlyhalo — spojenie. Pozri v Dozore reklám, čo v Mete vzniklo."));
      } else if ((a.type === "reklama-rozpocet" || a.type === "reklama-cielenie" || a.type === "reklama-nova" || a.type === "reklama-stav") && a.data) {
        // Reklamný agent: klik = jeden zásah do Mety. Výsledok ide späť do
        // rozhovoru, aby Jarvis vedel, čo sa naozaj stalo.
        const d = a.data;
        const telo: Record<string, unknown> = a.type === "reklama-rozpocet"
          ? { akcia: "rozhodni-kampan", kampanId: String(d.kampanId), rozhodnutie: "rozpocet", novyDenny: Number(d.novyDenny), poznamka: "z rozhovoru s Jarvisom" }
          : { ...d, akcia: a.type };
        delete telo.type; delete telo.label;
        void fetch("/api/meta", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(telo),
        })
          .then(async (r) => { const t = await r.text(); try { return JSON.parse(t) as { ok?: boolean; veta?: string; error?: string }; } catch { return { ok: false, error: `HTTP ${r.status}: ${t.slice(0, 200)}` }; } })
          .then((j) => {
            if (j.ok) { oznamVysledok(`Hotovo v Mete: ${j.veta || a.label}`); oznam("reklama"); }
            else oznamVysledok(`V Mete to NEPREŠLO: ${j.error || "bez dôvodu"}`);
          })
          .catch(() => oznamVysledok("Zásah do Mety zlyhal — spojenie."));
      } else if (a.type === "uloz-plan" && a.data) {
        // Zápis dohody z rozhovoru do plánu. Ide do TEJ ISTEJ tabuľky, ktorú
        // píše obrazovka — plán z debaty a plán z formulára musia byť jedna vec.
        // Keď je v bloku id, je to ÚPRAVA existujúceho plánu; bez neho nový.
        const d = a.data;
        const telo: Record<string, unknown> = {
          nazov: String(d.nazov), od: String(d.od), do: String(d.do),
          ciel: String(d.ciel || ""), preco: String(d.preco || ""),
          pristup: String(d.pristup || ""), rozpocet: Number(d.rozpocet) || 0,
        };
        if (d.id) telo.id = String(d.id);
        if (Array.isArray(d.metriky)) telo.metriky = d.metriky;
        if (typeof d.stav === "string") telo.stav = d.stav;
        void fetch("/api/plany", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(telo),
        })
          .then((r) => r.json())
          .then((j: { ok?: boolean; error?: string }) => {
            if (j.ok) oznam("marketing");
            oznamVysledok(j.ok
              ? `Plán zapísaný: ${String(d.nazov)} (${String(d.od)} – ${String(d.do)}). Otvor si ho v Marketing → Čo publikovať.`
              : `Plán sa NEZAPÍSAL: ${j.error || "bez dôvodu"}`);
          })
          .catch(() => oznamVysledok("Zápis plánu zlyhal — spojenie."));
      } else if (a.type === "naplanuj-obsah" && a.data) {
        // Jarvisov návrh sa zapíše do TEJ ISTEJ tabuľky, do ktorej píše mapa
        // cyklu — nie do vlastného skladu. Dva zoznamy plánu by sa rozišli
        // a Jerry by nevedel, do ktorého sa pozerá.
        const d = a.data;
        void fetch("/api/napady", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            text: String(d.koncept).slice(0, 300),
            zdroj: "jarvis", faza: Number(d.faza), planovaneNa: String(d.mesiac),
            kto: String(d.kto || ""), koncept: String(d.koncept),
            // Neznáme id sa ZAHODÍ, nezhodí celý zápis. Server ho odmieta
            // s chybou a prepadol by aj koncept — a ten je to cenné.
            // Nie je to tichá strata: v editore bude svietiť „zatiaľ neviem".
            zaber: ZABER_MAPA.has(String(d.zaber || "")) ? String(d.zaber) : "",
          }),
        })
          .then((r) => r.json())
          .then((j: { ok?: boolean; error?: string; id?: string }) => {
            if (j.ok) {
              // Návrat sa spresní na PRÁVE ZALOŽENÝ príspevok. Bez toho by
              // tlačidlo otvorilo prázdny slot tej bunky a Jerry by si v nej
              // svoj nový návrh musel nájsť sám.
              onNaplanovane?.(String(d.mesiac), Number(d.faza), j.id);
              // Mapa cyklu aj karta Nápady si nápady ťahajú samy a len pri
              // otvorení — z plávajúceho panela by sa nový slot neobjavil,
              // kým sa stránka nenačíta znova (kontrola 24. 9. 2026).
              oznam("marketing");
            }
            oznamVysledok(j.ok
              ? `Naplánované na ${String(d.mesiac)}: ${String(d.koncept).slice(0, 70)}`
                + (d.zaber && !ZABER_MAPA.has(String(d.zaber)) ? " (záber sa nerozpoznal — vyber ho v mape)" : "")
              : `Nenaplánovalo sa: ${j.error || "bez dôvodu"}`);
          })
          .catch(() => oznamVysledok("Naplánovanie zlyhalo — spojenie."));
      } else if (a.type === "mkt-znacka" && a.data) {
        // Značka do marketingových grafov — „tu bežala kampaň". Rovnaký sklad
        // ako pri cieľoch: jeden JSON kľúč, žiadna vlastná tabuľka.
        const d = a.data;
        void fetchVzasSettings().then((st) => {
          const zoz = Array.isArray(st["mkt_znacky"]) ? (st["mkt_znacky"] as Record<string, unknown>[]) : [];
          zoz.push({ id: `z${Date.now().toString(36)}`, datum: String(d.datum), text: String(d.text).slice(0, 160) });
          void saveVzasSetting("mkt_znacky", zoz).then((ok) => {
            oznamVysledok(ok ? `Značka zapísaná: ${String(d.text).slice(0, 60)}` : "Značka sa NEZAPÍSALA — skús znova.");
            if (ok) oznam("marketing");
          });
        });
      } else if (a.type === "uprav-pnl" && a.data) {
        // Rovnaká cesta, akou opravu zapíše človek klikom na číslo v tabuľke —
        // prekrytie, nie prepis pôvodného radu, takže sa dá vrátiť a prežije
        // import z banky.
        //
        // Zámok mesiaca sa kontroluje TU (nález z testu Jarvisa 11. 8.):
        // import z banky aj zaradenie pohybov zamknutý mesiac odmietnu na
        // serveri, ale P&L override išiel do `vzas_settings` — kľúč-hodnota,
        // ktorá o mesiacoch nič nevie. Jarvis tak vedel prepísať zisk už
        // uzavretého mesiaca a uzávierka o tom nevedela.
        const d = a.data;
        const mes = String(d.mesiac);
        void fetchPeriods().then(({ periods }) => {
          if (periods.some((p) => p.month === mes && p.locked)) {
            oznamVysledok(`${mes} je uzavretý mesiac — oprava P&L sa nezapísala. Najprv ho odomkni vo Firma → Peniaze (zámok mesiaca).`);
            return;
          }
          const zrusenie = d.suma === null;
          if (nastavPnlBunku(String(d.kategoria), mes, zrusenie ? null : Number(d.suma))) {
            void saveVzasSetting("pnl_overrides", pnlOverridesNaUlozenie())
              .then((ok) => oznamVysledok(
                !ok ? "Oprava P&L sa neuložila."
                  : zrusenie ? `P&L ${mes}: oprava ${String(d.kategoria)} zrušená, platí pôvodná hodnota.`
                  : `P&L ${mes} opravené: ${String(d.kategoria)} → ${Number(d.suma)} Kč.`));
          }
        });
      } else if (a.type === "odloz-anomaliu" && a.data) {
        // Odloženie sa ukladá ako akceptácia s poznámkou „odlozene|DÁTUM|…".
        // Register ju do toho dátumu skrýva a potom vráti späť medzi živé.
        actions.ackAnomaly(a.key || "", `odlozene|${String(a.data.do)}|${String(a.data.note || "")}`, true);
      } else if (a.type === "kronika" && a.data) {
        // Fakt o vývoji PSB sa PRIPÍSAVA k poznámke mesiaca, neprepisuje ju.
        // Poznámka mesiaca je jediné miesto, ktoré appka drží v čase — o rok
        // sa dá odpovedať „kedy sa Radek stal majiteľom priestoru" len vtedy,
        // keď to niekde má dátum. Rozhovor s Jarvisom taký dátum nemá.
        const d = a.data;
        const mes = String(d.mesiac || "");
        const fakt = String(d.fakt || "").trim();
        if (mes && fakt) {
          void fetchMonthNotes().then((n) => {
            const stara = n[mes]?.note || "";
            const dnes = dnesPraha();
            const riadok = `• ${fakt} (zapísal Jarvis ${dnes})`;
            if (stara.includes(fakt)) return; // to isté dvakrát nie
            void saveMonthNote(mes, [stara, riadok].filter(Boolean).join("\n"), n[mes]?.answers || {}, "jarvis")
              // Kronika ide do podkladov pre správu mesiaca. Bez oznámenia
              // by Jarvis o minútu neskôr ten istý fakt napísal druhýkrát.
              .then(() => oznam("zapisy"));
          });
        }
      } else if (a.type === "novy-ciel" && a.data) {
        // Ciele žijú v jednom JSON kľúči — načítaj, pridaj, ulož späť.
        const d = a.data;
        void fetchVzasSettings().then((st) => {
          const zoz = Array.isArray(st["ciele"]) ? (st["ciele"] as Record<string, unknown>[]) : [];
          zoz.unshift({
            id: `c${Date.now().toString(36)}`, nazov: String(d.nazov || "Nový cieľ"), preco: String(d.preco || ""),
            typ: "projekt", stav: "nezacate", priorita: String(d.priorita || "stredna"),
            dalsiKrok: String(d.dalsiKrok || ""), termin: d.termin ? String(d.termin) : undefined,
            poznamka: "Navrhol Jarvis",
          });
          void saveVzasSetting("ciele", zoz);
        });
      }
      a.done = true;
      // Oznam sa posiela mimo tejto aktualizácie stavu — vnorené setMsgs by
      // sa počas prebiehajúcej aktualizácie stratilo.
      setTimeout(() => oznamVysledok(`Vykonané: ${a.label}`), 0);
      return next;
    });
  }

  async function confirmImport() {
    if (!pending) return;
    setBusy(true);
    const results = await actions.ingest(pending);
    setBusy(false);
    setPending(null);
    const summary = results.map((r) => (r.error ? `• ${r.filename}: ${r.error}` : `• ${r.filename}: +${Sk.riadky(r.added)}${r.skipped ? `, ${r.skipped} preskočených` : ""}`)).join("\n");
    setMsgs((m) => [...m, { role: "assistant", text: `**Import hotový.**\n${summary}\n\nDáta som obnovil — spýtaj sa ma na čokoľvek z nových čísel.` }]);
  }

  /**
   * Zápis z denníka klienta spracuje Jarvis NA POZADÍ — bez otvárania chatu.
   *
   * Jerry (9. 8.): „keď do denníka napíšem, že niekto niekam ide a chcem
   * pripomienku, nemusím to ešte špecificky písať Jarvisovi." Denník je
   * miesto, kde sa taká veta píše prirodzene; nútiť človeka povedať ju
   * druhýkrát inde je presne tá práca, ktorú má appka robiť za neho.
   *
   * Automaticky sa vykoná LEN zapis-zaver (pripomienka s termínom overenia
   * do registra) — nič, čo by menilo dáta klienta. Čokoľvek iné model
   * navrhne, sa ticho ignoruje; kto chce viac, otvorí chat.
   */
  async function spracujDennik(meno: string, zapis: string): Promise<string | null> {
    const dnes = dnesPraha();
    const res = await sendChat(
      [{
        role: "user",
        content:
          `Zápis z denníka klienta «${meno}» (${dnes}):\n„${zapis}“\n\n` +
          `Ak zo zápisu vyplýva úloha alebo pripomienka do budúcnosti (napr. „o dva týždne sa mu ozvať", ` +
          `„v septembri rieši predĺženie"), pridaj psb-action blok zapis-zaver: tema = meno klienta a vec, ` +
          `zaver = čo sa deje, overit = čo treba spraviť, overitDo = konkrétny dátum odvodený zo zápisu.\n` +
          `Keď zápis hovorí „pripomeň mi" a deň alebo dátum, overitDo je PRESNE ten deň a overit začni slovom „Pripomeň:".\n\n` +
          `A ak zo zápisu vyplýva, že klient nejaký čas NEPRÍDE — operácia, dovolenka, ` +
          `„príde až v septembri", zranenie, sťahovanie — pridaj NAVYŠE blok set-override ` +
          `s field "status" a value "Pauza|YYYY-MM-DD", kde dátum je koniec tej neprítomnosti. ` +
          `Pri rozsahu („vráti sa o 1 až 2 týždne") ber ten NESKORŠÍ koniec: predčasne ukončená ` +
          `pauza sa sama pripomenie, priskoro zrátaný klient ticho nafúkne odhad tržieb. ` +
          `Bez tohto zostane informácia len v texte a odhad počíta s peniazmi od človeka, ` +
          `o ktorom vieme, že nepríde.\n\n` +
          `Ak zo zápisu nevyplýva ani jedno, nepridávaj nič. ` +
          `Mimo action blokov odpovedz najviac jednou krátkou vetou.`,
      }],
      context,
      undefined,
      false,
    );
    if (!res.ok) return null;
    const { actions: acts } = parseActions(res.reply);
    const zavery = acts.filter((a) => a.type === "zapis-zaver" && a.data);
    // Neúspech sa NESMIE prehltnúť: záver („o 2 týždne sa ozvať") je jediná
    // stopa, ktorú si Jarvis zo zápisu berie — keď sa neuloží a nikto to
    // nepovie, vyzerá to ako úspech a pripomienka nikdy nepríde (19. 8. 2026).
    let zaverovZlyhalo = 0;
    // „Pripomeň mi" v zápise je výslovná pripomienka (Jerry, 9. 10. 2026) —
    // pôvodná veta ide k záveru, aby ju appka spoznala aj vtedy, keď Jarvis
    // vec preformuluje. Taká pripomienka príde v ten deň VŽDY, kalendár ju
    // neumlčí (`zaverUzMaTermin`).
    const vyslovna = /pripom/i.test(zapis);
    for (const a of zavery) {
      const d = a.data as Record<string, unknown>;
      if (vyslovna && !/pripom/i.test(`${d.zaver || ""} ${d.preco || ""} ${d.overit || ""}`)) {
        d.preco = `${String(d.preco || "").trim()}${d.preco ? " · " : ""}zápis: „${zapis.trim().slice(0, 300)}“`;
      }
      const ok = await saveZaver(d as never).catch(() => false);
      if (!ok) zaverovZlyhalo++;
    }

    // Pauza sa zapisuje BEZ potvrdenia, na rozdiel od bežných návrhov Jarvisa.
    //
    // Je to jediná akcia z denníka, ktorú si Jerry práve vypýtal vetou v texte
    // („príde až v septembri") — pýtať sa naňho druhýkrát cez tlačidlo by
    // znamenalo to isté povedať dvakrát. A cena omylu je malá: pauza sa dá
    // zrušiť jedným klikom v karte klienta a po termíne sa sama pripomenie.
    const pauzy = acts.filter((a) => {
      const d = (a.data || {}) as Record<string, unknown>;
      return a.type === "set-override" && d.field === "status" && String(d.value || "").startsWith("Pauza");
    });
    for (const a of pauzy) {
      const d = a.data as Record<string, unknown>;
      try { actions.setOverride(String(d.name || meno), "status", String(d.value)); } catch { /* nech to nezhodí zápis */ }
    }

    if (!zavery.length && !pauzy.length) return null;
    return [
      ...(zaverovZlyhalo ? [`⚠ ${zaverovZlyhalo === 1 ? "Pripomienka sa NEULOŽILA" : `${zaverovZlyhalo} pripomienky sa NEULOŽILI`} — zapíš si ju inde alebo skús zápis znova.`] : []),
      ...pauzy.map((a) => {
        const d = a.data as Record<string, unknown>;
        const do_ = String(d.value || "").split("|")[1];
        return `Zapnutá pauza${do_ ? ` do ${fmtDMY(do_)}` : ""} — do odhadu tržieb sa dovtedy nepočíta.`;
      }),
      ...zavery.map((a) => {
        const d = a.data as Record<string, unknown>;
        return `Jarvis si zapísal pripomienku: ${String(d.overit || d.zaver || "").slice(0, 120)}${d.overitDo ? ` (${fmtDMY(String(d.overitDo))})` : ""}`;
      }),
    ].join(" · ");
  }

  return { asistent, ranoStav, otvorRano, vratKlienta, pripraveny, msgs, setMsgs, input, setInput, busy, stav, deep, setDeep, pending, setPending, attach, setAttach, ask, runAction, upravAkciu, oznamVysledok, confirmImport, handleIncoming, floatingOpen, setFloatingOpen, otvorPrazdny, kategoria, setKategoria, chats, chatId, newChat, upravSpravu, vetvi, presunChat, zastav, openChat, zvyraznit, setZvyraznit, jeKlient, zachovajOkno, spotrebujZachovaj, deleteChat, archiveChat, spracujDennik };
}

// ── The conversation UI (messages + input) — used by both the floating panel and
// the inline widget. Each instance has its own scroll/refs/drag state. ──────────
const NAVRHY_OTAZOK = [
  "Čo mám dnes vyriešiť ako prvé?",
  "Kto dlží peniaze a odkedy?",
  "Komu tento týždeň dôjde balíček?",
];

export function ChatConversation({ chat, autoFocus, onClientClick, onNavigate, onKampan }: { chat: AssistantChat; autoFocus?: boolean; onClientClick?: (name: string) => void; onNavigate?: (tab: string, sub?: string) => void; onKampan?: (n: NavrhKampane) => void }) {
  const { asistent, ranoStav, otvorRano, vratKlienta, msgs, input, setInput, busy, stav, deep, setDeep, pending, setPending, attach, setAttach, ask, runAction, upravAkciu, oznamVysledok, confirmImport, handleIncoming, upravSpravu, vetvi, zastav, zvyraznit, setZvyraznit, jeKlient } = chat;
  // Ktorá odoslaná otázka sa práve prepisuje. Zámerne len jedna — dve
  // rozpísané opravy naraz by sa navzájom prepísali pri odoslaní.
  const [upravujem, setUpravujem] = useState<number | null>(null);
  /** Kampaň, ktorej kontrola je otvorená — prvý klik ukáže, druhý zakladá (12. 11. 2026). */
  const [kontrolaKampanePre, setKontrolaKampanePre] = useState<string | null>(null);
  const [skopirovane, setSkopirovane] = useState<number | null>(null);
  const [navrh, setNavrh] = useState("");
  /**
   * Ktorá správa obsahuje hľadaný výraz. Podfarbí sa a okno na ňu odroluje.
   * Zvýraznenie po chvíli zhasne — po prečítaní by len rušilo.
   */
  const najdena = useMemo(() => {
    const h = (zvyraznit || "").trim().toLowerCase();
    if (!h) return -1;
    return msgs.findIndex((m) => (m.zobrazit ?? m.text ?? "").toLowerCase().includes(h));
  }, [msgs, zvyraznit]);
  const najdenaRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (najdena < 0) return;
    najdenaRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    const t = setTimeout(() => setZvyraznit(""), 6000);
    return () => clearTimeout(t);
  }, [najdena, zvyraznit]);
  const [drag, setDrag] = useState(false);
  const [hlas, setHlas] = useState<"nic" | "nahrava" | "prepisuje">("nic");
  const [hlasChyba, setHlasChyba] = useState("");
  /** Mená pre prepis hlasu: najprv tie, o ktorých je práve reč. */
  const menaPreHlas = () => [...new Set(msgs.flatMap((m) => [...(m.text || "").matchAll(/«(?:[^|»]+\|)?([^»]+)»/g)].map((x) => x[1].trim())))].slice(-25);
  // Autoscroll drží odpoveď na očiach LEN vtedy, keď je človek dole. Keď si
  // odroluje hore a číta začiatok, streamovanie ho tam už nesmie ťahať späť —
  // dovtedy, kým sa sám nevráti dole (alebo neklikne na šípku).
  //
  // Posúva sa naschvál skokovo (behavior "auto"), nie plynulo: pri streamovaní
  // sa efekt spúšťa niekoľkokrát za sekundu a animovaný posun by generoval
  // scroll udalosti z medzipolôh ďaleko od konca — tie by vyzerali ako "človek
  // odrolo­val hore" a autoscroll by sa sám vypol.
  const [drzatDole, setDrzatDole] = useState(true);
  const drzatRef = useRef(true);
  const lenOdJarvisa = msgs.length === 1 && msgs[0].role === "assistant" && !busy;
  const lenOdJarvisaRef = useRef(lenOdJarvisa);
  lenOdJarvisaRef.current = lenOdJarvisa;
  const setDrzat = (v: boolean) => { drzatRef.current = v; setDrzatDole(v); };
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Vlastná nová správa vždy vezme rozhovor na koniec — odpoveď na ňu by
  // inak po čítaní rannej správy ostala pod okrajom.
  const mojich = msgs.filter((m) => m.role === "user").length;
  const mojichRef = useRef(mojich);
  useEffect(() => {
    if (mojich > mojichRef.current) setDrzat(true);
    mojichRef.current = mojich;
    const el = scrollRef.current;
    if (!el || !drzatRef.current) return;
    // Správa, ktorou začal Jarvis, sa číta od začiatku, nie od konca.
    el.scrollTop = lenOdJarvisa ? 0 : el.scrollHeight;
  }, [msgs, busy, pending]); // eslint-disable-line react-hooks/exhaustive-deps
  /**
   * NA KONIEC AJ PO ZOBRAZENÍ (Jerry, 12. 11. 2026: „zakaždým keď kliknem na
   * Dozor reklám, mám chat na začiatku“). Karty Workspace ostávajú načítané
   * a schované; v schovanej karte má rozhovor nulovú výšku a posun vyššie
   * nespraví nič. Keď sa plocha ukáže (zmení sa jej veľkosť), posunie sa na
   * koniec — pokiaľ človek sám neodroloval hore.
   */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (drzatRef.current && el.clientHeight > 0 && !lenOdJarvisaRef.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const naKoniec = () => {
    const el = scrollRef.current;
    if (!el) return;
    setDrzat(true);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };
  const poslednyTop = useRef(0);
  const priScrollovani = () => {
    const el = scrollRef.current;
    if (!el) return;
    const dole = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    // Pustiť sa smie, len keď človek NAOZAJ ide hore. Keď odpoveď narastie skôr,
    // než dobehne udalosť z vlastného posunu, „nie je dole“ platí tiež — a
    // odpoveď potom ostala pod okrajom (12. 12. 2026).
    const hore = el.scrollTop < poslednyTop.current - 2;
    poslednyTop.current = el.scrollTop;
    if (dole ? !drzatRef.current : hore && drzatRef.current) setDrzat(dole);
  };
  useEffect(() => {
    if (autoFocus) setTimeout(() => inputRef.current?.focus(), 60);
  }, [autoFocus]);
  // Rastúce políčko: textarea sa zväčšuje s dĺžkou správy (Jerry, 7. 9. 2026),
  // po strop, potom scrolluje. Bez toho zostávalo na jednom riadku a dlhšia
  // otázka sa písala do úzkeho okienka.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [input]);

  return (
    <div
      style={{ position: "relative", flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); void handleIncoming(e.dataTransfer.files); }}
    >
      <div ref={scrollRef} onScroll={priScrollovani} style={{ flex: 1, overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
        {/* Prázdny rozhovor: tri návrhy, klik len vloží text — pošle ho až človek. */}
        {asistent && !msgs.length && !busy && (
          <div style={{ marginBottom: 6 }}>
            <button type="button" onClick={() => void otvorRano()} disabled={ranoStav === "nacitavam"}
              style={{ padding: "9px 14px", borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${C.accent}`, background: mix(C.accent, 14), color: C.accentLight }}>
              {ranoStav === "nacitavam" ? "Jarvis číta kalendár a maily…" : "☀️ Dnešná správa od Jarvisa"}
            </button>
            {ranoStav && ranoStav !== "nacitavam" && <div role="alert" style={{ marginTop: 6, fontSize: 12.5, color: C.red, lineHeight: 1.45 }}>{ranoStav}</div>}
          </div>
        )}
        {!msgs.length && !busy && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-start" }}>
            <div style={{ fontSize: 12, color: C.textDim }}>Napríklad:</div>
            {NAVRHY_OTAZOK.map((n) => (
              <button key={n} type="button" onClick={() => { setInput(n); inputRef.current?.focus(); }}
                style={{ padding: "6px 11px", borderRadius: 14, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit", textAlign: "left", border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted }}>
                {n}
              </button>
            ))}
          </div>
        )}
        {msgs.map((m, mi) => (
          // Skip the empty assistant placeholder before the first streamed token ("Rozmýšľam…" covers it).
          m.role === "assistant" && !m.text && !m.images && !m.actions?.length ? null : (
          <div
            key={mi}
            ref={mi === najdena ? najdenaRef : undefined}
            style={{
              alignSelf: m.systemova ? "center" : m.role === "user" ? "flex-end" : "flex-start",
              maxWidth: m.systemova ? "100%" : "88%",
              // Nájdená pasáž: rámček okolo celej bubliny, nie farba textu —
              // ten musí zostať čitateľný.
              ...(mi === najdena ? { outline: `2px solid ${C.accent}`, outlineOffset: 3, borderRadius: 14 } : {}),
            }}
          >
            {/* Oznam appky nie je ničia replika — nesmie vyzerať ako Jerryho
                správa, ale musí byť v histórii, aby ho Jarvis videl. */}
            <div style={m.systemova
              ? { background: "transparent", color: C.textDim, padding: "2px 0", fontSize: 11.5, textAlign: "center" as const, fontStyle: "italic" as const }
              : { background: m.role === "user" ? C.accent : mix(C.text, 7), color: m.role === "user" ? C.onAccent : C.text, padding: "9px 12px", borderRadius: 12, fontSize: 13, lineHeight: 1.5, whiteSpace: "pre-wrap" as const }}>
              {m.images?.length ? (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: m.text ? 8 : 0 }}>
                  {m.images.map((src, k) => <img key={k} src={src} alt="" style={{ maxWidth: 150, maxHeight: 150, borderRadius: 8, display: "block" }} />)}
                </div>
              ) : null}
              {upravujem === mi ? (
                /*
                  Prepisovanie odoslanej otázky. Enter odošle, Esc zruší —
                  rovnaké ovládanie ako v hlavnom políčku, aby sa to nemuselo
                  učiť druhýkrát.
                */
                <div>
                  <textarea
                    value={navrh}
                    onChange={(e) => setNavrh(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") { setUpravujem(null); return; }
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        setUpravujem(null);
                        upravSpravu(mi, navrh);
                      }
                    }}
                    autoFocus
                    rows={2}
                    style={{ width: "100%", minWidth: 220, resize: "vertical", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "6px 8px", color: C.text, fontSize: 13, fontFamily: "inherit", lineHeight: 1.45, outline: "none" }}
                  />
                  <div style={{ display: "flex", gap: 8, marginTop: 5, justifyContent: "flex-end" }}>
                    <button onClick={() => setUpravujem(null)} style={{ background: "none", border: "none", padding: 0, color: C.onAccent, opacity: 0.75, fontSize: 11, cursor: "pointer", fontFamily: "inherit" }}>zrušiť</button>
                    <button onClick={() => { setUpravujem(null); upravSpravu(mi, navrh); }} style={{ background: "none", border: "none", padding: 0, color: C.onAccent, fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>odoslať znova</button>
                  </div>
                </div>
              ) : (
                fmt(m.zobrazit ?? m.text, m.role === "assistant" ? onClientClick : undefined, m.role === "assistant" ? onNavigate : undefined, mi === najdena ? zvyraznit : undefined, jeKlient, m.role === "assistant" ? onKampan : undefined)
              )}
            </div>
            {/*
              Opraviť sa dá len vlastná otázka a len keď Jarvis nepíše.
              Všetko za opravenou otázkou sa zahodí — preto to musí byť
              vedomý klik a nie omylom trafené miesto v bubline.
            */}
            {m.role === "user" && !m.systemova && upravujem !== mi && !busy && (
              <button
                onClick={() => { setUpravujem(mi); setNavrh(m.zobrazit ?? m.text); }}
                title="Prepísať túto otázku a poslať znova. Odpovede za ňou sa zahodia."
                style={{ display: "block", marginLeft: "auto", marginTop: 3, background: "none", border: "none", padding: 0, color: C.textDim, fontSize: 10.5, cursor: "pointer", fontFamily: "inherit" }}
              >
                upraviť
              </button>
            )}
            {/*
              Vetva NEMAŽE. „Upraviť" všetko za otázkou zahodí, vetva otvorí
              druhú niť a pôvodnú nechá ležať vedľa — na to, keď sa chce Jerry
              vrátiť o desať správ a spýtať sa inak, ale prvú odpoveď si chce
              nechať.
            */}
            {m.role === "user" && !m.systemova && upravujem !== mi && !busy && (
              <button
                onClick={() => vetvi(mi)}
                title="Odbočiť odtiaľto do nového rozhovoru. Pôvodný zostane nedotknutý."
                style={{ display: "block", marginLeft: "auto", marginTop: 2, background: "none", border: "none", padding: 0, color: C.textDim, fontSize: 10.5, cursor: "pointer", fontFamily: "inherit" }}
              >
                ⑂ vetva
              </button>
            )}
            {/*
              Dve veci, ktoré Jerry robí s odpoveďou najčastejšie: presunie ju
              inam a chce k nej viac. Predtým musel prvé označovať myšou
              a druhé písať vetou.

              „Rozviň" zámerne NIE JE prepínač dlhá/krátka. Prepínač je
              rozhodnutie pred tým, než je odpoveď vidieť — a človek ho zabudne
              vrátiť. Takto sa rozhoduje až podľa toho, čo prišlo.
            */}
            {m.role === "assistant" && !m.systemova && m.text && !busy && (
              <div style={{ display: "flex", gap: 12, marginTop: 4, alignItems: "center" }}>
                <button
                  onClick={() => { void navigator.clipboard.writeText(m.zobrazit ?? m.text); setSkopirovane(mi); setTimeout(() => setSkopirovane((x) => (x === mi ? null : x)), 1600); }}
                  title="Skopírovať odpoveď do schránky"
                  style={{ background: "none", border: "none", padding: 0, color: skopirovane === mi ? C.accentLight : C.textDim, fontSize: 10.5, cursor: "pointer", fontFamily: "inherit" }}
                >
                  {skopirovane === mi ? "✓ skopírované" : "kopírovať"}
                </button>
                <button
                  onClick={() => ask("Rozveď poslednú odpoveď: doplň kontext, čísla, z ktorých vychádza, a čo z toho plynie. Nezačínaj odznova, nadviaž.")}
                  title="Nechať Jarvisa rozviesť túto odpoveď — kontext, čísla, čo z toho plynie"
                  style={{ background: "none", border: "none", padding: 0, color: C.textDim, fontSize: 10.5, cursor: "pointer", fontFamily: "inherit" }}
                >
                  rozviň
                </button>
              </div>
            )}
            {m.actions?.map((a, ai) => a.type === "klient-info" ? (
              <div key={ai} style={{ marginTop: 6, padding: "8px 11px", borderRadius: 9, border: `1px solid ${a.done && !a.vratene ? mix(C.green, 40) : C.border}`, background: a.done && !a.vratene ? mix(C.green, 8) : "transparent", fontSize: 12.5, lineHeight: 1.45, color: C.text }}>
                <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
                  <span style={{ flex: 1, fontWeight: 600, ...(a.vratene ? { textDecoration: "line-through", color: C.textDim } : {}) }}>{a.done && !a.vratene ? "✓ " : ""}{a.label}</span>
                  {a.vratene ? <span style={{ color: C.textDim }}>vrátené</span>
                    : <button type="button" onClick={() => (a.done ? void vratKlienta(mi, ai, a) : runAction(mi, ai))}
                        style={{ background: "none", border: "none", padding: "4px 2px", margin: "-4px 0", color: C.accentLight, cursor: "pointer", font: "inherit", textDecoration: "underline" }}>{a.done ? "vrátiť" : "zapísať"}</button>}
                </div>
                {!a.vratene && <div style={{ color: C.textMuted }}>{String(a.data?.poznamka || "")}</div>}
                {a.chyba && <div role="alert" style={{ color: C.red }}>{a.chyba}</div>}
              </div>
            ) : a.type === "rano-znova" ? (
              <div key={ai} style={{ marginTop: 6, padding: "8px 11px", borderRadius: 9, border: `1px solid ${a.done ? mix(C.green, 40) : C.border}`, background: a.done ? mix(C.green, 8) : "transparent", fontSize: 12.5, lineHeight: 1.45, color: C.text }}>
                <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
                  <span style={{ flex: 1, fontWeight: 600 }}>{a.done ? "✓ " : ""}{a.done ? "Nová ranná správa je napísaná" : a.label}</span>
                  {!a.done && !busy && <button type="button" onClick={() => runAction(mi, ai)}
                    style={{ background: "none", border: "none", padding: "4px 2px", margin: "-4px 0", color: C.accentLight, cursor: "pointer", font: "inherit", textDecoration: "underline" }}>{a.chyba ? "skúsiť znova" : "napísať"}</button>}
                </div>
                {a.chyba && <div role="alert" style={{ color: C.red }}>{a.chyba}</div>}
              </div>
            ) : a.type === "mail-moznosti" ? (
              <div key={ai} style={{ marginTop: 8 }}>
                <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 5 }}>Čo odpísať: {String(a.data?.od || "")}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {((a.data?.volby as Volba[]) || []).map((v) => (
                    <button key={v.nazov} type="button" title={v.text}
                      onClick={() => upravAkciu(mi, ai, { type: "mail-odpoved", data: { id: a.data?.id, text: v.text } })}
                      style={{ padding: "8px 12px", borderRadius: 9, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${C.accent}`, background: mix(C.accent, 14), color: C.accentLight }}>{v.nazov}</button>
                  ))}
                  <button type="button" onClick={() => { setInput(`Odpíš (${String(a.data?.od || "mail")}): `); inputRef.current?.focus(); }}
                    style={{ padding: "8px 12px", borderRadius: 9, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted }}>Inak, poviem ti</button>
                </div>
              </div>
            ) : a.type === "mail-odpoved" && !a.done && a.data ? (
              <MailNavrh key={ai} id={String(a.data.id)} text={String(a.data.text)}
                onText={(t) => upravAkciu(mi, ai, { data: { ...a.data, text: t } })}
                onOdoslane={(komu, predmet) => {
                  upravAkciu(mi, ai, { done: true });
                  oznamVysledok(`Mail odišiel na ${komu} · ${predmet}`);
                  oznam("email");
                }} />
            ) : a.type === "faktura-navrh" && a.data ? (
              <FakturaNavrhKarta key={ai} n={a.data as unknown as FakturaNavrh} onOtvorene={() => upravAkciu(mi, ai, { done: true })} />
            ) : a.type === "kampan-cela" && !a.done && a.data ? (
              <div key={ai} style={{ marginTop: 6 }}>
                <button onClick={() => setKontrolaKampanePre((x) => (x === `${mi}-${ai}` ? null : `${mi}-${ai}`))}
                  style={{ display: "block", width: "100%", textAlign: "left", padding: "8px 11px", borderRadius: 9, cursor: "pointer", fontSize: 12.5, fontWeight: 600, border: `1px solid ${C.accent}`, background: mix(C.accent, 14), color: C.accentLight }}>
                  🔍 Skontrolovať: {a.label}
                </button>
                {kontrolaKampanePre === `${mi}-${ai}` && (
                  <div style={{ marginTop: 6, padding: "10px 12px", borderRadius: 9, border: `1px solid ${C.border}`, background: C.surface, fontSize: 12.5, lineHeight: 1.5 }}>
                    {kontrolaKampane(a.data as unknown as KampanCela).map(([k, v]) => (
                      <div key={k} style={{ display: "grid", gridTemplateColumns: "96px minmax(0, 1fr)", gap: 8, padding: "2px 0" }}>
                        <span style={{ color: C.textDim }}>{k}</span>
                        <span style={{ color: C.text, whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontWeight: k === "Po kliku" || k === "Peniaze" ? 700 : 400 }}>{v}</span>
                      </div>
                    ))}
                    <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                      <button onClick={() => { setKontrolaKampanePre(null); runAction(mi, ai); }}
                        style={{ padding: "7px 14px", borderRadius: 8, cursor: "pointer", fontSize: 12.5, fontWeight: 700, border: `1px solid ${C.accent}`, background: C.accent, color: C.onAccent, fontFamily: "inherit" }}>
                        ⚡ Sedí — {(a.data as unknown as KampanCela).spustit ? "založiť a spustiť" : "založiť pozastavenú"}
                      </button>
                      <button onClick={() => setKontrolaKampanePre(null)}
                        style={{ padding: "7px 14px", borderRadius: 8, cursor: "pointer", fontSize: 12.5, border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted, fontFamily: "inherit" }}>
                        Zrušiť
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button key={ai} disabled={a.done} onClick={() => runAction(mi, ai)} style={{ marginTop: 6, display: "block", width: "100%", textAlign: "left", padding: "8px 11px", borderRadius: 9, cursor: a.done ? "default" : "pointer", fontSize: 12.5, fontWeight: 600, border: `1px solid ${a.done ? C.border : C.accent}`, background: a.done ? "transparent" : mix(C.accent, 14), color: a.done ? C.textDim : C.accentLight }}>
                {a.done ? `✓ Hotovo — ${a.label}` : `⚡ ${a.label}`}
              </button>
            ))}
          </div>
          )
        ))}
        {busy && (!msgs.length || !msgs[msgs.length - 1].text) && (
          <div style={{ alignSelf: "flex-start", color: C.textDim, fontSize: 13, fontStyle: "italic" }}>
            {stav || (deep ? "Rozmýšľam poriadne… (chvíľu to potrvá)" : "Rozmýšľam…")}
          </div>
        )}
        {busy && stav && !!msgs.length && !!msgs[msgs.length - 1].text && (
          // Nástroj v polovici odpovede — nech je vidieť, že sa niečo deje.
          <div style={{ alignSelf: "flex-start", color: C.accentLight, fontSize: 12, fontStyle: "italic", opacity: 0.85 }}>⚙ {stav}</div>
        )}
        {pending && (
          <div style={{ alignSelf: "stretch", border: `1px solid ${C.accent}`, background: mix(C.accent, 10), borderRadius: 10, padding: 12 }}>
            <div style={{ fontSize: 13, color: C.text, marginBottom: 8 }}>Naimportovať {pending.length} CSV do databázy?</div>
            <div style={{ fontSize: 11.5, color: C.textMuted, marginBottom: 10 }}>{pending.map((f) => f.filename).join(", ")}</div>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={confirmImport} style={{ ...actBtn, background: C.accent, color: C.onAccent }}>Importovať</button>
              <button onClick={() => setPending(null)} style={{ ...actBtn, background: "transparent", color: C.textMuted, border: `1px solid ${C.border}` }}>Zrušiť</button>
            </div>
          </div>
        )}
      </div>

      {!drzatDole && (
        <button
          onClick={naKoniec}
          title="Skočiť na koniec odpovede"
          style={{ position: "absolute", right: 14, bottom: 74, zIndex: 3, height: 30, padding: "0 12px", borderRadius: 999, border: `1px solid ${C.border}`, background: C.surface, color: C.textMuted, fontSize: 12, cursor: "pointer", boxShadow: "0 3px 10px rgba(0,0,0,.28)", display: "flex", alignItems: "center", gap: 6 }}
        >
          ↓ {busy ? "Píše sa" : "Na koniec"}
        </button>
      )}

      {drag && (
        <div style={{ position: "absolute", inset: 0, background: mix(C.accent, 22), border: `2px dashed ${C.accent}`, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", color: C.accentLight, fontWeight: 600, fontSize: 15, pointerEvents: "none" }}>
          Pusti CSV alebo obrázok sem
        </div>
      )}

      {attach.length > 0 && (
        <div style={{ borderTop: `1px solid ${C.border}`, padding: "8px 10px 0", display: "flex", gap: 6, flexWrap: "wrap" }}>
          {attach.map((src, k) => (
            <div key={k} style={{ position: "relative" }}>
              {/* Dokument nemá čo ukázať ako náhľad — meno súboru povie viac než sivý štvorec. */}
              {jeDokument(src) ? (
                <div title={menoPrilohy(src)} style={{ height: 46, maxWidth: 168, display: "flex", alignItems: "center", gap: 6, padding: "0 10px", borderRadius: 6, border: `1px solid ${C.border}`, background: mix(C.text, 5), color: C.text, fontSize: 11.5 }}>
                  <span style={{ fontSize: 14 }}>📄</span>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{menoPrilohy(src)}</span>
                </div>
              ) : (
              <img src={src} alt="" style={{ width: 46, height: 46, objectFit: "cover", borderRadius: 6, display: "block", border: `1px solid ${C.border}` }} />
              )}
              <button onClick={() => setAttach((a) => a.filter((_, j) => j !== k))} title="Odobrať" style={{ position: "absolute", top: -6, right: -6, width: 18, height: 18, borderRadius: 9, border: "none", background: C.red, color: "#fff", fontSize: 11, cursor: "pointer", lineHeight: "18px", padding: 0 }}>✕</button>
            </div>
          ))}
        </div>
      )}
      <div style={{ borderTop: attach.length ? "none" : `1px solid ${C.border}`, padding: 10, display: "flex", gap: 8, alignItems: "flex-end" }}>
        {hlas === "nic" && <>
        <input ref={fileRef} type="file" accept=".csv,text/csv,image/*,.pdf,application/pdf,.txt,.md,.json,text/plain,text/markdown" multiple style={{ display: "none" }} onChange={(e) => { void handleIncoming(e.target.files); e.target.value = ""; }} />
        <button onClick={() => fileRef.current?.click()} title="Nahrať CSV alebo obrázok" style={{ width: 38, height: 38, borderRadius: 10, border: `1px solid ${C.border}`, cursor: "pointer", background: "transparent", color: C.textMuted, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }} aria-label="Nahrať CSV alebo obrázok">
          <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21.4 11.05 12.25 20.2a5 5 0 0 1-7.07-7.07l9.19-9.19a3 3 0 0 1 4.24 4.24l-8.49 8.49a1 1 0 0 1-1.41-1.41l7.78-7.78" /></svg>
        </button>
        <button
          onClick={() => setDeep(!deep)}
          title={deep ? "Hlboká debata je zapnutá — odpovedá silnejší model, trvá to dlhšie. Klikni pre vypnutie." : "Hlboká debata: zapni pre strategické otázky (marketing, positioning, rozhodnutia). Odpovedá silnejší model, ale pomalšie."}
          style={{ width: 38, height: 38, borderRadius: 10, border: `1px solid ${deep ? C.accent : C.border}`, cursor: "pointer", background: deep ? mix(C.accent, 16) : "transparent", color: deep ? C.accentLight : C.textMuted, fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, padding: 0 }}
          aria-pressed={deep}
          aria-label="Hlboká debata"
        >🧠</button>
        </>}
        {asistent && (
          <HlasTlacidlo mena={menaPreHlas} zakazane={busy} onStav={(s) => { setHlas(s); if (s === "nahrava") setHlasChyba(""); }}
            onChyba={setHlasChyba} onText={(t) => void ask([input.trim(), t].filter(Boolean).join(" "))} />
        )}
        {hlas === "nic" && <>
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(input); } }}
          placeholder={asistent ? "Napíš…" : "Napíš otázku… (Enter odošle)"}
          rows={1}
          style={{ flex: 1, resize: "none", height: 40, maxHeight: 200, overflowY: "auto", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: "9px 11px", color: C.text, fontSize: 13, outline: "none", fontFamily: "inherit", lineHeight: 1.4 }}
        />
        {/*
          Počas písania odpovede je z tlačidla STOP.
          Zvláštne tlačidlo vedľa by bolo dve veci na jednom mieste a jedna
          z nich by bola vždy vypnutá; takto je tam vždy tá, ktorá má zmysel.
        */}
        {busy ? (
          <button
            onClick={zastav}
            title="Zastaviť odpoveď. To, čo už napísal, zostane."
            style={{ width: 38, height: 38, borderRadius: 10, border: `1px solid ${C.border}`, cursor: "pointer", background: mix(C.text, 8), color: C.text, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, padding: 0 }}
            aria-label="Zastaviť"
          >
            <span style={{ width: 11, height: 11, borderRadius: 2, background: C.text, display: "block" }} />
          </button>
        ) : (
          <button onClick={() => ask(input)} disabled={!input.trim() && !attach.length} style={{ width: 38, height: 38, borderRadius: 10, border: "none", cursor: !input.trim() && !attach.length ? "default" : "pointer", background: input.trim() || attach.length ? C.accent : C.border, color: C.onAccent, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }} aria-label="Odoslať">
            <Send />
          </button>
        )}
        </>}
      </div>
      {hlasChyba && <div role="alert" style={{ padding: "0 12px 10px", fontSize: 12.5, color: C.red }}>{hlasChyba}</div>}
    </div>
  );
}

function ChatHeader({ chat, extra }: { chat: AssistantChat; extra?: React.ReactNode }) {
  const [showHistory, setShowHistory] = useState(false);
  const active = chat.chats.filter((c) => !c.archived).sort((a, b) => b.updatedAt - a.updatedAt);
  const archived = chat.chats.filter((c) => c.archived).sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 9, padding: "12px 14px 12px 16px", borderBottom: `1px solid ${C.border}`, background: mix(C.accent, 8) }}>
      <span style={{ color: C.accent }}><Spark /></span>
      <div style={{ lineHeight: 1.15 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: C.text }}>Jarvis</div>
        <div style={{ fontSize: 10.5, color: C.textDim }}>vidí tvoje reálne dáta · Claude Sonnet</div>
      </div>
      <div style={{ marginLeft: "auto", display: "flex", gap: 2 }}>
        <button onClick={() => { chat.newChat(); setShowHistory(false); }} title="Nový chat" style={iconBtn}>＋</button>
        <button onClick={() => setShowHistory((v) => !v)} title="História chatov" style={{ ...iconBtn, color: showHistory ? C.accentLight : C.textMuted }}>
          <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></svg>
        </button>
        {extra}
      </div>
      {showHistory && (
        <>
          <div onClick={() => setShowHistory(false)} style={{ position: "fixed", inset: 0, zIndex: 3 }} />
          <div style={{ position: "absolute", top: "100%", right: 8, marginTop: 4, width: 280, maxHeight: 360, overflowY: "auto", background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: "0 10px 30px rgba(0,0,0,.4)", zIndex: 4, padding: 6 }}>
            <div style={{ fontSize: 11, color: C.textDim, padding: "4px 8px 6px", fontWeight: 600 }}>Nedávne chaty</div>
            {active.length === 0 && <div style={{ fontSize: 12, color: C.textDim, padding: "4px 8px 8px" }}>Zatiaľ žiadne uložené chaty.</div>}
            {active.map((c) => (
              <ChatHistoryRow key={c.id} c={c} current={c.id === chat.chatId} onOpen={() => { chat.openChat(c.id); setShowHistory(false); }} onArchive={() => chat.archiveChat(c.id)} onDelete={() => chat.deleteChat(c.id)} archiveTitle="Archivovať" />
            ))}
            {archived.length > 0 && (
              <>
                <div style={{ fontSize: 11, color: C.textDim, padding: "8px 8px 6px", fontWeight: 600, borderTop: `1px solid ${C.border}`, marginTop: 4 }}>Archív ({archived.length})</div>
                {archived.map((c) => (
                  <ChatHistoryRow key={c.id} c={c} current={c.id === chat.chatId} onOpen={() => { chat.openChat(c.id); setShowHistory(false); }} onArchive={() => chat.archiveChat(c.id)} onDelete={() => chat.deleteChat(c.id)} archiveTitle="Vrátiť z archívu" dim />
                ))}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function ChatHistoryRow({ c, current, onOpen, onArchive, onDelete, archiveTitle, dim }: { c: SavedChat; current: boolean; onOpen: () => void; onArchive: () => void; onDelete: () => void; archiveTitle: string; dim?: boolean }) {
  const [hover, setHover] = useState(false);
  return (
    <div onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} style={{ display: "flex", alignItems: "center", gap: 4, borderRadius: 8, background: current ? mix(C.accent, 12) : "transparent", opacity: dim ? 0.6 : 1 }}>
      <button onClick={onOpen} style={{ flex: 1, minWidth: 0, textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "7px 8px" }}>
        <div style={{ fontSize: 12.5, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.title}</div>
        <div style={{ fontSize: 10.5, color: C.textDim }}>{relTime(c.updatedAt)}</div>
      </button>
      <div style={{ display: "flex", gap: 2, paddingRight: 4, visibility: hover ? "visible" : "hidden" }}>
        <button onClick={onArchive} title={archiveTitle} style={{ ...iconBtn, width: 24, height: 24, fontSize: 13 }}>
          <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4" /></svg>
        </button>
        <button onClick={onDelete} title="Vymazať" style={{ ...iconBtn, width: 24, height: 24, fontSize: 13, color: C.red }}>
          <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-14" /></svg>
        </button>
      </div>
    </div>
  );
}

// Inline version for a Dashboard widget — same conversation as the floating panel.
export function AssistantInline({ chat, onClientClick, onNavigate }: { chat: AssistantChat; onClientClick?: (name: string) => void; onNavigate?: (tab: string, sub?: string) => void }) {
  // Collapsible: expanded = fixed 460 (conversation scrolls inside, doesn't grow);
  // collapsed = just the header (one line). Persisted.
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { try { setCollapsed(localStorage.getItem("psb-ai-inline-collapsed") === "1"); } catch { /* ignore */ } }, []);
  const toggle = () => setCollapsed((v) => { const n = !v; try { localStorage.setItem("psb-ai-inline-collapsed", n ? "1" : "0"); } catch { /* ignore */ } return n; });
  const triangle = <button onClick={toggle} title={collapsed ? "Zväčšiť chat" : "Zmenšiť chat"} style={iconBtn}>{collapsed ? "▸" : "▾"}</button>;
  return (
    <div className="psb-card" style={{ marginBottom: 0, ...(collapsed ? {} : { height: 460 }), display: "flex", flexDirection: "column", overflow: "hidden", background: C.card, border: `1px solid ${C.border}`, borderRadius: 12 }}>
      <ChatHeader chat={chat} extra={triangle} />
      {!collapsed && <ChatConversation chat={chat} onClientClick={onClientClick} onNavigate={onNavigate} />}
    </div>
  );
}

// Floating bottom-right panel (resizable). Open state lives in the shared chat.
export function Assistant({ chat, onClientClick, onNavigate, bezSpustaca = false }: { chat: AssistantChat; onClientClick?: (name: string) => void; onNavigate?: (tab: string, sub?: string) => void;
  /** Telefón (návrh C): Jarvis je v lište, plávajúce tlačidlo by zakrývalo obsah. */
  bezSpustaca?: boolean }) {
  const open = chat.floatingOpen;
  const setOpen = chat.setFloatingOpen;
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 400, h: 620 });

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem("psb-ai-size") || "null");
      if (s && typeof s.w === "number" && typeof s.h === "number") setSize({ w: s.w, h: s.h });
    } catch { /* ignore */ }
  }, []);

  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const startX = e.clientX, startY = e.clientY, startW = size.w, startH = size.h;
    const maxW = window.innerWidth - 32, maxH = window.innerHeight - 40;
    const move = (ev: PointerEvent) => {
      setSize({ w: Math.max(320, Math.min(startW + (startX - ev.clientX), maxW)), h: Math.max(360, Math.min(startH + (startY - ev.clientY), maxH)) });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setSize((s) => { try { localStorage.setItem("psb-ai-size", JSON.stringify(s)); } catch { /* ignore */ } return s; });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  // Bublina vpravo dole a panel ako vyskakovacie okno nad prácou (Jerry, 2. 11. 2026:
  // „vráť mi Jarvisa aj doprava dole"). Rozbor z 1. 11. ich vzal: tlačidlo ostalo len
  // v hlavičke a panel odsúval obsah. Hlavička zostáva ako druhý vstup.
  if (!open) {
    if (bezSpustaca) return null;
    return (
      <button onClick={() => chat.otvorPrazdny()} style={{ position: "fixed", right: 20, bottom: 20, zIndex: 60, display: "flex", alignItems: "center", gap: 9, padding: "12px 18px", borderRadius: 30, border: "none", cursor: "pointer", background: C.accent, color: C.onAccent, fontSize: 14, fontWeight: 600, boxShadow: "0 8px 24px rgba(0,0,0,.4)" }} aria-label="Otvoriť Jarvisa">
        <Spark /> Jarvis
      </button>
    );
  }

  return (
    <div className="psb-card" style={{ position: "fixed", right: 20, bottom: bezSpustaca ? "calc(84px + env(safe-area-inset-bottom))" : 20, zIndex: 61, width: `min(${size.w}px, calc(100vw - 32px))`, height: `min(${size.h}px, calc(100dvh - 40px))`, background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 12px 40px rgba(0,0,0,.45)" }}>
      <div onPointerDown={startResize} title="Potiahni pre zmenu veľkosti" style={{ position: "absolute", top: 0, left: 0, width: 22, height: 22, cursor: "nwse-resize", zIndex: 2, padding: 4 }}>
        <svg width={12} height={12} viewBox="0 0 12 12" fill="none" stroke={C.textDim} strokeWidth={1.5} strokeLinecap="round" aria-hidden="true"><path d="M11 1 1 11M6.5 1 1 6.5M11 5.5 5.5 11" /></svg>
      </div>
      <ChatHeader chat={chat} extra={<>
        {onNavigate && <button onClick={() => { setOpen(false); onNavigate("jarvis"); }} title="Vo veľkom — s dokumentmi a staršími debatami" aria-label="Otvoriť Jarvisa vo veľkom" style={iconBtn}>⤢</button>}
        <button onClick={() => setOpen(false)} title="Zavrieť" style={iconBtn}>✕</button>
      </>} />
      <ChatConversation chat={chat} autoFocus={open} onClientClick={onClientClick} onNavigate={onNavigate} />
    </div>
  );
}

/**
 * Prečo zlyhanie, nie ŽE zlyhanie.
 *
 * Do 21. 8. 2026 padali všetky poruchy okrem chýbajúceho kľúča do jednej vety
 * „Nepodarilo sa spojiť s AI". Terezka na ňu narazila pri prvom použití a
 * hláška ju poslala čakať — pritom najpravdepodobnejšia príčina je vypršaná
 * session, na ktorú stačí prihlásenie. Zberná veta zostáva ako posledná
 * možnosť, ale nesie so sebou technický detail: bez neho sa príčina nedá
 * dohľadať ani spätne.
 */
function errorText(err: string, detail?: string, status?: number): string {
  if (err === "no_key") return "⚠️ AI zatiaľ nie je aktivovaná — chýba API kľúč. Keď ho vložíš do nastavení appky, začnem odpovedať.";
  const kredit = err === "api_error" ? hlaskaKreditu(detail) : null;
  if (kredit) return kredit;
  if (err === "api_error") return "⚠️ Model vrátil chybu (skontroluj kredit/kľúč na Anthropic konzole). Skús to prosím znova.";
  if (err === "unauthorized" || status === 401) return "⚠️ Prihlásenie vypršalo — appka ťa odhlásila. Načítaj stránku (⌘R) a prihlás sa znova; otázka aj rozhovor zostávajú uložené.";
  if (err === "empty" || err === "bad_request") return "⚠️ Otázka neodišla celá (prázdna alebo príliš veľká príloha). Skús ju poslať znova, prípadne bez prílohy.";
  const dovod = [status ? `HTTP ${status}` : "", (detail || "").trim()].filter(Boolean).join(" · ");
  return `⚠️ Nepodarilo sa spojiť s AI. Skús to prosím o chvíľu znova.${dovod ? `\n\n*Detail pre Filipa: ${dovod.slice(0, 200)}*` : ""}`;
}

const iconBtn: CSSProperties = { width: 28, height: 28, borderRadius: 7, border: "none", background: "transparent", color: C.textMuted, cursor: "pointer", fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center" };
const actBtn: CSSProperties = { padding: "7px 14px", borderRadius: 8, border: "none", cursor: "pointer", fontSize: 12.5, fontWeight: 600 };

function Spark() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ display: "block" }}>
      <path d="M12 2.5l1.9 5.1 5.1 1.9-5.1 1.9L12 16.5l-1.9-5.1L5 9.5l5.1-1.9zM19 15l.9 2.4 2.4.9-2.4.9L19 22l-.9-2.4-2.4-.9 2.4-.9z" />
    </svg>
  );
}
function Send() {
  return (
    <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "block" }}>
      <path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" />
    </svg>
  );
}
