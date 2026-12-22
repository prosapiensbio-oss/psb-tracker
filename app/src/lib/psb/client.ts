// Client-side API helpers (browser only — called from effects/handlers).
import type { ClientOverride, Lead, PSBData } from "./types";
import { EMPTY_DATA } from "./types";
import type { IngestResult } from "./db.server";
import type { RolaKonta } from "./kontaPrava";
import { zapniZdielanie, zdielanaFunkcia } from "./spolocnyDopyt";

// Rovnaké súbežné čítania idú na server raz (viď `spolocnyDopyt.ts`).
zapniZdielanie();

async function post(url: string, body: unknown, signal?: AbortSignal) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  return r;
}

export type Session = { authed: boolean; user: string | null; pouzivatelia: { login: string; name: string }[] };

export async function checkSession(): Promise<Session> {
  try {
    const r = await fetch("/api/session");
    const j = (await r.json()) as Partial<Session>;
    return { authed: !!j.authed, user: j.user ?? null, pouzivatelia: j.pouzivatelia ?? [] };
  } catch {
    return { authed: false, user: null, pouzivatelia: [] };
  }
}

/** `sprava` nesie dôvod, keď nejde o zlé heslo (limit pokusov, výpadok). */
export async function login(password: string, meno = ""): Promise<{ ok: boolean; sprava?: string }> {
  const r = await post("/api/login", { password, login: meno });
  if (r.ok) return { ok: true };
  const j = (await r.json().catch(() => ({}))) as { sprava?: string };
  return { ok: false, sprava: j.sprava };
}

export type Konto = { login: string; name: string; active: boolean; lastLogin?: string };

export async function fetchKonta(): Promise<{ ja: string | null; jaLogin: string | null; rola: RolaKonta; users: Konto[] }> {
  try {
    const r = await fetch("/api/users", { credentials: "same-origin" });
    const j = (await r.json()) as { ja?: string; jaLogin?: string | null; rola?: RolaKonta; users?: Konto[] };
    return { ja: j.ja ?? null, jaLogin: j.jaLogin ?? null, rola: j.rola ?? "cudzi", users: j.users ?? [] };
  } catch {
    return { ja: null, jaLogin: null, rola: "cudzi", users: [] };
  }
}

export async function ulozKonto(k: { login: string; name?: string; password?: string; active?: boolean }): Promise<{ ok: boolean; error?: string }> {
  const r = await post("/api/users", k);
  const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  return { ok: !!j.ok, error: j.error };
}

export async function odhlasVsade(login: string): Promise<{ ok: boolean; error?: string }> {
  const r = await post("/api/users", { login, akcia: "odhlas-vsade" });
  const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  return { ok: !!j.ok, error: j.error };
}

export async function logout(): Promise<void> {
  await post("/api/logout", {});
}

/**
 * Hlavné dáta. Pri neúspechu SKÚSI ZNOVA, kým sa vzdá.
 *
 * `/api/data` je najťažšia požiadavka v appke (~930 kB) a keď súbežne beží
 * ďalšia ťažká, worker vráti 500. Prvá verzia vtedy vrátila EMPTY_DATA a
 * appka sa tvárila, že Jerry nemá ani jedného klienta — 1. 9. 2026 to tak
 * vyzeralo aj v Kokpite: nula klientov, „dáta len k — —", a nikde ani slovo
 * o tom, že požiadavka zlyhala. Ticho je tu horšie než chyba: prázdna appka
 * sa nedá odlíšiť od appky bez dát.
 *
 * Dva pokusy navyše s odstupom stačia — ide o súbeh, nie o výpadok servera.
 */
export async function fetchData(): Promise<PSBData> {
  for (let pokus = 0; pokus < 3; pokus++) {
    try {
      const r = await fetch("/api/data");
      if (r.ok) return (await r.json()) as PSBData;
      // 4xx sa opakovaním nespraví — neprihlásenie ani zlá požiadavka.
      if (r.status < 500) return EMPTY_DATA;
    } catch {
      // sieťová chyba — skúsi sa znova
    }
    if (pokus < 2) await new Promise((ok) => setTimeout(ok, 600 * (pokus + 1)));
  }
  // Posledná inštancia: nech je to aspoň v konzole, keď už to obrazovka
  // nevie povedať. Bez tohto riadku je jediná stopa prázdna appka.
  console.error("Kokpit: /api/data zlyhalo trikrát — appka beží bez dát.");
  return EMPTY_DATA;
}

export async function ingestFiles(
  files: { filename: string; text: string }[],
): Promise<IngestResult[]> {
  const r = await post("/api/ingest", { files });
  const j = (await r.json()) as { results?: IngestResult[] };
  return j.results ?? [];
}

/**
 * Vráti, či zápis naozaj prešiel.
 *
 * Doteraz vracala `void` a chyba sa strácala. 13. 8. to stálo celý večer
 * vypisovania dôvodov: stĺpec v databáze neexistoval, API vracalo `bad_field`,
 * obrazovka aj tak ukázala novú hodnotu (optimistický zápis) a po načítaní
 * stránky bola preč. Tichý neúspech je horší než hlasitá chyba.
 */
/**
 * Vracia aj to, čo server naozaj zapísal.
 *
 * Pri zostatku balíčka dopisuje server druhé pole (dátum kotvy) a obrazovka
 * o ňom nevedela, takže sa zmena do obnovenia stránky neprejavila. Namiesto
 * zrkadlenia serverovej logiky v prehliadači — čo je presne tá chyba „dve
 * miesta, jedno pravidlo" — si appka vypýta výsledok.
 */
export async function saveOverride(
  name: string,
  key: keyof ClientOverride,
  value: unknown,
): Promise<{ ok: boolean; zapisane?: Record<string, unknown> }> {
  const r = await post("/api/override", { name, key, value }) as { ok: boolean; zapisane?: Record<string, unknown> };
  return { ok: r.ok, zapisane: r.zapisane };
}

/**
 * Vracia úspech — rovnako ako saveOverride a z rovnakého dôvodu.
 *
 * Revízia 18. 8. 2026: `void` tu znamenal, že odpoveď napísaná k notifikácii
 * zmizla z obrazovky aj vtedy, keď sa zápis nepodaril — položka sa optimisticky
 * zavrela a po reloade bola späť, ale text bol preč. saveOverride bol na
 * boolean opravený 13. 8.; tento sused sa vtedy zabudol.
 */
export async function saveAnomaly(key: string, note: string, ack = true): Promise<boolean> {
  try {
    const r = await post("/api/anomaly", { key, note, ack });
    return r.ok;
  } catch {
    return false;
  }
}

export type MonthNote = { month: string; note: string; answers: Record<string, string>; updatedAt?: string };

export async function fetchMonthNotes(): Promise<Record<string, MonthNote>> {
  try {
    const r = await fetch("/api/vzas-notes");
    if (!r.ok) return {};
    const j = (await r.json()) as { notes?: Record<string, MonthNote> };
    return j.notes ?? {};
  } catch {
    return {};
  }
}

export async function saveMonthNote(
  month: string,
  note: string,
  answers: Record<string, string>,
  actor?: string,
): Promise<boolean> {
  return (await saveMonthNoteSDovodom(month, note, answers, actor)).ok;
}

/**
 * To isté s DÔVODOM neúspechu (7. 12. 2026: „prečo sa moje odpovede pri
 * uzávierke neukladajú?"). Pri `false` obrazovka nepovedala nič a človek
 * nevedel, či sa uložilo. Nehádže — výpadok spojenia je tiež dôvod.
 */
export async function saveMonthNoteSDovodom(
  month: string,
  note: string,
  answers: Record<string, string>,
  actor?: string,
): Promise<{ ok: boolean; chyba?: string }> {
  try {
    const r = await post("/api/vzas-notes", { month, note, answers, actor });
    if (r.ok) return { ok: true };
    const text = await r.text().catch(() => "");
    let chyba = "";
    try { chyba = String((JSON.parse(text) as { error?: string }).error || ""); } catch { chyba = text.slice(0, 300); }
    if (r.status === 401) chyba = "Prihlásenie vypršalo — obnov stránku a prihlás sa znova. Rozpísané odpovede ostanú.";
    return { ok: false, chyba: `HTTP ${r.status}${chyba ? ` — ${chyba}` : ""}` };
  } catch (e) {
    return { ok: false, chyba: `Spojenie zlyhalo (${String(e instanceof Error ? e.message : e).slice(0, 120)}). Rozpísané odpovede ostanú, skús Uložiť znova.` };
  }
}

export type KpiOverrides = Record<string, Record<string, { lo?: number; hi?: number }>>;

export async function fetchVzasSettings(): Promise<Record<string, unknown>> {
  try {
    const r = await fetch("/api/vzas-settings");
    if (!r.ok) return {};
    const j = (await r.json()) as { settings?: Record<string, unknown> };
    return j.settings ?? {};
  } catch {
    return {};
  }
}

/** Ktoré tajomstvá sú uložené. Hodnoty sa do prehliadača neposielajú. Null = nepodarilo sa zistiť. */
export async function fetchVzasNastavene(): Promise<Record<string, boolean> | null> {
  try {
    const r = await fetch("/api/vzas-settings");
    if (!r.ok) return null;
    const j = (await r.json()) as { ok?: boolean; nastavene?: Record<string, boolean> };
    return j.ok && j.nastavene ? j.nastavene : null;
  } catch {
    return null;
  }
}

export async function saveVzasSetting(key: string, value: unknown): Promise<boolean> {
  const r = await post("/api/vzas-settings", { key, value });
  return r.ok;
}

export type BtcPlatba = { klient: string | null; datum: string; sats: number; czk: number | null };

/** Výplata zakladateľa vyplatená v bitcoine — z appky PSB Bitcoin. */
export type BtcVyplata = { datum: string; sats: number; czk: number | null; poznamka: string; kto: "jerry" | "terezka" | "" };

export type BtcReserve = {
  sats: number;
  czk: number | null;
  rateCzkPerBtc: number | null;
  rateUpdatedAt: string | null;
  goalSats: number | null;
  generatedAt: string;
  /** Nákupný základ drženého BTC (vážený priemer) — ráta ho BTC appka. */
  nakupnaHodnota?: number | null;
  /**
   * Zhodnotenie CELÉHO PORTFÓLIA, presne to číslo, aké svieti v bitcoinovej
   * appke ako „Zhodnocení (lifetime)". Kokpit si ho zámerne NEráta sám: keď
   * si ho rátal (z toho, čo klienti kedy zaplatili), vyšlo −8,5 % tam, kde
   * BTC appka hlásila −3,76 % — dve čísla s jedným menom.
   */
  zhodnotenieCzk?: number | null;
  zhodnoteniePct?: number | null;
  platby?: BtcPlatba[];
  vyplaty?: BtcVyplata[];
  nakupy?: BtcNakup[];
};

/** Nákup zaplatený bitcoinom — prevádzkový náklad, ktorý neprejde cez účet. */
export type BtcNakup = {
  /** Id z knihy BTC appky — stabilný kľúč, prežije zmenu poznámky. */
  id: number;
  datum: string;
  sats: number;
  czk: number | null;
  poznamka: string;
};

// Two hops on purpose: our server signs a short-lived URL (it holds the shared
// token), the browser then calls the Bitcoin app directly. Worker-to-worker
// calls inside the platform time out, so this is the path that works.
//
// Pýta sa vždy na všetko a súbežné volania sa zdieľajú (1. 11. 2026): načítanie
// robilo štyri rôzne dopyty z tej istej knihy podľa toho, čo ktorá obrazovka
// číta, a kto si `platby` nevypýtal, ich jednoducho nečíta.
const stiahniBtcReserve = zdielanaFunkcia<BtcReserve>(async () => {
  try {
    const r = await fetch("/api/btc-reserve?platby=1&vyplaty=1&nakupy=1");
    if (!r.ok) return null;
    const j = (await r.json()) as { ok?: boolean; url?: string };
    if (!j.ok || !j.url) return null;
    const s = await fetch(j.url);
    if (!s.ok) return null;
    const data = (await s.json()) as BtcReserve & { ok?: boolean };
    return data.ok === false ? null : data;
  } catch {
    return null;
  }
});

export async function fetchBtcReserve(_sPlatbami = false, _sVyplatami = false, _sNakupmi = false): Promise<BtcReserve | null> {
  return stiahniBtcReserve();
}

/**
 * Zapíše, že sme sa dopytu ozvali. Úzka akcia zámerne — `saveLead` je úplný
 * upsert a poslať mu len pečiatku by dopytu zmazalo meno aj kontakt.
 */
export async function ozvalSomSa(id: string): Promise<boolean> {
  try { return (await post("/api/leads", { id, akcia: "ozval-som-sa" })).ok; } catch { return false; }
}

export async function saveLead(lead: Partial<Lead> & { id?: string; remove?: boolean }): Promise<string | null> {
  const r = await post("/api/leads", lead);
  if (!r.ok) return null;
  const j = (await r.json()) as { id?: string };
  return j.id ?? null;
}

export type WeekEntry = Record<string, string>;

export async function fetchWeekEntries(): Promise<Record<string, WeekEntry>> {
  try {
    const r = await fetch("/api/vzas-weeks");
    if (!r.ok) return {};
    const j = (await r.json()) as { weeks?: Record<string, WeekEntry> };
    return j.weeks ?? {};
  } catch {
    return {};
  }
}

export async function saveWeekEntry(week: string, data: WeekEntry): Promise<boolean> {
  const r = await post("/api/vzas-weeks", { week, data });
  return r.ok;
}

export type ChatResult =
  | { ok: true; reply: string }
  | { ok: false; error: string; status?: number; detail?: string };

export async function sendChat(
  messages: { role: "user" | "assistant"; content: string; images?: string[] }[],
  context: unknown,
  onDelta?: (fullText: string) => void,
  deep?: boolean,
  // Čo práve robí — "Pozerám do dát…", dôvod dopytu, "Otváram knihu…".
  // Prázdny reťazec = hotovo, skry.
  onStatus?: (stav: string) => void,
  // Zameranie rozhovoru (marketing | peniaze | klienti | prázdne = všetko).
  // Nezužuje dáta — mení, čo Jarvis čita prvé a aké pravidlá preň platia.
  kategoria?: string,
  // Zastavenie odpovede. Rozpísaný text zostáva — je to prerušenie, nie
  // zahodenie: často je práve prvá veta to, na čo sa Jerry pýtal.
  signal?: AbortSignal,
  /** Obrazovka vie zapísať, čo jej človek povedal o klientovi — pravidlá na to dostane Jarvis len vtedy. */
  zapisuj?: boolean,
): Promise<ChatResult> {
  try {
    const r = await post("/api/chat", { messages, context, deep: !!deep, kategoria: kategoria || "", zapisuj: !!zapisuj }, signal);
    // Errors (no_key, api_error…) come back as JSON; a successful answer streams as
    // Server-Sent Events (text/event-stream) — `data: {"t":"…"}` frames, then `[DONE]`.
    if ((r.headers.get("content-type") || "").includes("application/json")) {
      // Stav si nesieme so sebou: 401 (vypršaná session) vyzerá v tele
      // odpovede ako hociktorá iná chyba, ale pre človeka je to úplne iná
      // situácia — nemá čakať na AI, má sa prihlásiť.
      const j = (await r.json()) as ChatResult;
      return j.ok ? j : { ...j, status: r.status };
    }
    // Neúspešná odpoveď BEZ JSON tela (Worker spadol, proxy vrátila HTML).
    // Bez tejto vetvy sa z nej stal „network" a skutočný stav sa stratil.
    if (!r.ok) return { ok: false, error: "http", status: r.status, detail: (await r.text().catch(() => "")).slice(0, 200) };
    if (!r.body) return { ok: false, error: "network" };
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let full = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const frame = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        for (const line of frame.split("\n")) {
          const t = line.trim();
          if (!t.startsWith("data:")) continue; // skip ": open" comments
          const payload = t.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const j = JSON.parse(payload) as { t?: string; s?: string; e?: string; r?: number };
            if (typeof j.t === "string") {
              full += j.t;
              onStatus?.("");
              onDelta?.(full);
            } else if (j.r) {
              // Predbežná úvaha pred nástrojom — finálne kolo ju napíše znova.
              full = "";
              onDelta?.("");
            } else if (typeof j.s === "string") {
              onStatus?.(j.s);
            } else if (typeof j.e === "string" && !full) {
              return { ok: false, error: "api_error", detail: j.e };
            }
          } catch {
            /* ignore partial/malformed frame */
          }
        }
      }
    }
    return { ok: true, reply: full };
  } catch (e) {
    // Prerušenie používateľom nie je porucha siete. Rozpísaná odpoveď je už
    // v správach (písal ju onDelta), takže stačí povedať, že sa zastavila —
    // často je práve prvá veta to, na čo sa Jerry pýtal.
    if ((e as { name?: string })?.name === "AbortError") return { ok: false, error: "zastavene" };
    return { ok: false, error: "network", detail: String(e) };
  }
}


// ── Jarvisova pamäť (D1) ─────────────────────────────────────────────────────
// Chaty žili v localStorage jedného prehliadača; na telefóne boli prázdne.
// Teraz sú v databáze — localStorage zostáva len ako okamžitá vyrovnávacia
// pamäť, aby sa panel otvoril bez čakania na sieť.
export type ZaverRec = {
  id: string; datum: string; tema: string; zaver: string;
  preco?: string; overit?: string; overitDo?: string; vysledok?: string; stav: string;
};

export async function fetchJarvisMemory(): Promise<{ chats: unknown[]; zavery: ZaverRec[] }> {
  try {
    const r = await fetch("/api/jarvis-memory", { credentials: "same-origin" });
    const j = (await r.json()) as { chats?: unknown[]; zavery?: ZaverRec[] };
    return { chats: j.chats || [], zavery: j.zavery || [] };
  } catch {
    return { chats: [], zavery: [] };
  }
}

export async function saveJarvisChat(chat: { id: string; title: string; messages: unknown[]; archived?: boolean; kategoria?: string }): Promise<boolean> {
  try {
    return (await post("/api/jarvis-memory", { akcia: "chat", ...chat })).ok;
  } catch {
    // Offline — localStorage kópia ostáva, takže sa rozhovor nestratí.
    // Návratová hodnota to aj tak hovorí: volajúci sa smie rozhodnúť.
    return false;
  }
}

/** Dnešná ranná správa od Jarvisa; keď ešte nie je, server ju napíše (trvá to aj minútu). */
export async function nacitajRano(trener: "Jerry" | "Terezka" = "Jerry"): Promise<{ ok: boolean; kedy?: string; id?: string; title?: string; messages?: unknown[]; error?: string }> {
  try {
    const r = await post("/api/jarvis-rano", { trener });
    const t = await r.text();
    try { return JSON.parse(t) as { ok: boolean; error?: string }; } catch { return { ok: false, error: `HTTP ${r.status}` }; }
  } catch { return { ok: false, error: "spojenie zlyhalo" }; }
}

/**
 * NOVÁ RANNÁ SPRÁVA Z AKTUÁLNEHO KALENDÁRA (Jerry, 17. 12. 2026).
 * Dva kroky v dvoch požiadavkách: najprv sa stiahne Jerryho kalendár (iCal
 * je ťažká práca, s registrom v jednej požiadavke by worker padol na CPU),
 * až potom server napíše správu. Keď stiahnutie zlyhá, správa vznikne aj tak
 * a povie, z ktorej hodiny je kalendár.
 */
export async function novaRannaSprava(naKrok?: (krok: string) => void): Promise<{ ok: boolean; id?: string; title?: string; messages?: unknown[]; nova?: string; error?: string }> {
  naKrok?.("Sťahujem kalendár…");
  let kalendar: { ok: boolean; chyba?: string };
  try {
    const j = (await (await post("/api/kalendar", { akcia: "stiahni", trener: "Jerry" })).json()) as { ok?: boolean; error?: string; vysledok?: { ok?: boolean; chyba?: string } };
    kalendar = j.ok && j.vysledok?.ok ? { ok: true } : { ok: false, chyba: j.vysledok?.chyba || j.error || "bez dôvodu" };
  } catch { kalendar = { ok: false, chyba: "spojenie zlyhalo" }; }
  naKrok?.("Píšem novú rannú správu…");
  try {
    const r = await post("/api/jarvis-rano", { znova: true, kalendar });
    const t = await r.text();
    try { return JSON.parse(t) as { ok: boolean; error?: string }; } catch { return { ok: false, error: `HTTP ${r.status}: ${t.slice(0, 300)}` }; }
  } catch { return { ok: false, error: "spojenie zlyhalo" }; }
}

/** Zápis do denníka klienta. Vráti null, keď prešiel, inak dôvod. */
export async function zapisDoDennika(name: string, note: string): Promise<string | null> {
  try {
    const j = (await (await post("/api/client-notes", { name, note })).json()) as { ok?: boolean; error?: string };
    return j.ok ? null : j.error || "bez dôvodu";
  } catch { return "spojenie zlyhalo"; }
}

export async function deleteJarvisChat(id: string): Promise<boolean> {
  try { return (await post("/api/jarvis-memory", { akcia: "zmaz-chat", id })).ok; } catch { return false; }
}

export async function saveZaver(z: Record<string, unknown>): Promise<boolean> {
  try { return (await post("/api/jarvis-memory", { akcia: "zaver", ...z })).ok; } catch { return false; }
}

export async function vyhodnotZaver(id: string, stav: string, vysledok: string): Promise<boolean> {
  try { return (await post("/api/jarvis-memory", { akcia: "vyhodnot", id, stav, vysledok })).ok; } catch { return false; }
}


// ── Uzávierky a audit ────────────────────────────────────────────────────────
export type Obdobie = { month: string; locked: boolean; lockedAt?: string; note?: string };
export type AuditRiadok = { at: string; actor: string; action: string; predmet?: string; month?: string; old?: string; neu?: string; reason?: string };

export async function fetchPeriods(): Promise<{ periods: Obdobie[]; audit: AuditRiadok[] }> {
  try {
    const r = await fetch("/api/periods", { credentials: "same-origin" });
    const j = (await r.json()) as { periods?: Obdobie[]; audit?: AuditRiadok[] };
    return { periods: j.periods || [], audit: j.audit || [] };
  } catch {
    return { periods: [], audit: [] };
  }
}

export async function setPeriodLock(month: string, locked: boolean, note = ""): Promise<boolean> {
  const r = await post("/api/periods", { month, locked, note });
  return r.ok;
}


// ── Nákupný zoznam náradia ───────────────────────────────────────────────────
export type WishPolozka = { id: string; nazov: string; cena: number; link: string; kupene: boolean; kupeneAt?: string; poznamka?: string; kategoria: string };

export async function fetchWishlist(): Promise<WishPolozka[]> {
  try {
    const r = await fetch("/api/wishlist", { credentials: "same-origin" });
    const j = (await r.json()) as { polozky?: WishPolozka[] };
    return j.polozky || [];
  } catch {
    return [];
  }
}

export async function ulozWish(p: Partial<WishPolozka> & { zmazat?: boolean }): Promise<boolean> {
  const r = await post("/api/wishlist", p);
  return r.ok;
}
