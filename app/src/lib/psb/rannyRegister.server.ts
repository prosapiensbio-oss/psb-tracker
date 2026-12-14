import { SQL_NAPAD_PSB } from "./mapaCyklu";
import type { D1Database } from "@cloudflare/workers-types";

import { bindings } from "../bindings.server";
import { loadData } from "./db.server";
import { temaDna } from "./temaDna";
import { registerZoServera } from "./registerServer";
import { polozkaZastaranaBanka, polozkyBtcNesedi } from "./penazneNotifikacie";
import { stavPolozkyRegistra } from "./compute";
import { polozkyDochadzky, rucneAkoUdalosti, sNazvamiKontaktov } from "./mojaDochadzka";
import { nacitajSukromne } from "./sukromneKontakty.server";
import { doplnPlatbyDochadzky, nacitajDochadzku, udalostiDochadzky } from "./mojaDochadzka.server";
import { terazPraha } from "./cas";

/**
 * Všetko, čo ráno potrebuje vedieť telefón — jedným výpočtom pre rannú správu
 * (`/api/push-rano`) aj pre Jarvisov ranný súhrn (`/api/jarvis-rano`). Do
 * 12. 12. 2026 to žilo vnútri push-rano; dve kópie by sa rozišli a Jarvis by
 * písal iné než notifikácia.
 */

/**
 * Bitcoinové platby z druhej appky — podpísané tak isto ako v `/api/btc-reserve`.
 *
 * Prehliadač si tam chodí cez podpísanú adresu; worker si ju vie podpísať sám,
 * takže na ranný beh netreba nikoho otvoreného. Keď to zlyhá, vráti prázdno a
 * bitcoinová kontrola sa ticho preskočí — chýbajúce upozornenie je lepšie než
 * ranná správa, ktorá nepríde vôbec.
 */
async function btcPlatby(): Promise<{ klient: string | null; datum: string; czk: number | null; sats?: number }[]> {
  try {
    const token = (bindings() as { BTC_RESERVE_TOKEN?: string }).BTC_RESERVE_TOKEN;
    if (!token) return [];
    const exp = Date.now() + 60_000;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(token), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`exp=${exp}`)))]
      .map((b) => b.toString(16).padStart(2, "0")).join("");
    // Väzbou BTC, nie verejnou adresou — worker → worker cez workers.dev
    // vracia 404 a kontrola sa tak do 14. 12. 2026 ticho preskakovala.
    const url = `https://btc.prosapiensbio.workers.dev/api/reserve?exp=${exp}&sig=${sig}&platby=1`;
    const env = bindings() as { BTC?: { fetch: (req: Request) => Promise<Response> } };
    const r = env.BTC ? await env.BTC.fetch(new Request(url)) : await fetch(url);
    if (!r.ok) return [];
    const j = (await r.json()) as { platby?: { klient: string | null; datum: string; czk: number | null; sats?: number }[] };
    return j.platby || [];
  } catch {
    return [];
  }
}

export async function rannyRegister(DB: D1Database) {
  const data = await loadData(DB);
  const od = terazPraha(new Date(Date.now() - 21 * 86400000));
  const do_ = terazPraha(new Date(Date.now() + 14 * 86400000));
  const [ud, zm] = await DB.batch([
    DB.prepare("SELECT zaciatok, klient, typ, nazov, trener, zmizla_at FROM kal_udalosti WHERE zmizla_at IS NULL AND zaciatok >= ? AND zaciatok <= ? ORDER BY zaciatok").bind(od, do_),
    DB.prepare("SELECT kedy, trener, druh, nazov, klient, pred, po, vysvetlene, poznamka FROM kal_zmeny ORDER BY kedy DESC LIMIT 300"),
  ]);

  // ── Peňažné upozornenia ────────────────────────────────────────
  //
  // Jerry, 3. 9. 2026: „doplň aj tie peňažné notifikácie." Sú jeho a sú
  // to tie, kvôli ktorým sa ráno pozerá — chýbajúci výpis znamená P&L
  // bez nákladov, nesedaci bitcoin znamená peniaze bez stopy.
  //
  // Posledný pohyb sa berie JEDNÝM dopytom (MAX), nie načítaním celej
  // tabuľky: 658 riadkov navyše by v rannom behu nebolo treba a limit
  // D1 sme už raz minuli.
  const poslednyPohyb = await DB.prepare(
    // Posledný VÝDAVOK, ako na obrazovke (`bankaPohyby` v App). Príjmy
    // sťahuje krok Platby zvlášť — s nimi by ranná správa tvrdila
    // „5 dní" tam, kde obrazovka hovorí „14" (14. 10. 2026).
    "SELECT MAX(substr(date,1,10)) d FROM fio_transactions WHERE typ <> 'hotovosť' AND amount_czk < 0",
  ).first<{ d: string | null }>();
  const penazne = [
    polozkaZastaranaBanka(poslednyPohyb?.d || "", data.anomalyAck || {}),
    ...polozkyBtcNesedi(data.payments, await btcPlatby(), data.anomalyAck || {}),
  ].filter(Boolean) as ReturnType<typeof polozkyBtcNesedi>;
  // Moja dochádzka (14. 11. 2026) — „Box — dnes posledný tréning“, patrí majiteľovi aktivity.
  try {
    // Ranná dávka beží po nočnom Fio (4:10 UTC): nová platba za box sa zapíše skôr, než príde „si v mínuse".
    const ulozene = (await doplnPlatbyDochadzky(DB, await nacitajDochadzku(DB)).catch(async () => ({ d: await nacitajDochadzku(DB) }))).d;
    const dd = { ...ulozene, aktivity: sNazvamiKontaktov(ulozene.aktivity, await nacitajSukromne(DB)) };
    if (dd.aktivity.length) {
      const ud = [...(await udalostiDochadzky(DB, dd.aktivity)), ...rucneAkoUdalosti(dd)];
      for (const p of polozkyDochadzky(dd, ud, terazPraha())) {
        penazne.push({
          key: p.key, category: "Anomália", tone: p.tone, title: p.title, detail: p.detail, priority: 30,
          client: "workspace|dochadzka", trener: p.kto, ...stavPolozkyRegistra(p.key, data.anomalyAck || {}, "dochadzka"),
        } as (typeof penazne)[number]);
      }
    }
  } catch { /* dochádzka nesmie zhodiť rannú správu */ }

  // Týždenné a mesačné zápisy — bez nich by v rannej správe chýbali
  // rituály (mesačné kontroly, týždenná únava, uzávierka). Dve malé
  // tabuľky, pár desiatok riadkov.
  const [wk, mn, sp] = await DB.batch([
    DB.prepare("SELECT week, data FROM vzas_week_notes ORDER BY week DESC LIMIT 12"),
    DB.prepare("SELECT month, note, answers FROM vzas_month_notes ORDER BY month DESC LIMIT 6"),
    DB.prepare("SELECT value FROM vzas_settings WHERE key='stav_penazi'"),
  ]);
  // Dátum posledného zapísaného stavu hotovosti — pre pripomienku na
  // uzávierku (Jerry, 6. 9. 2026). Bez neho by rituál nevedel, či je stav
  // ku koncu mesiaca už spočítaný.
  let stavDatum: string | undefined;
  try {
    const raw = (sp.results as unknown as { value: string }[])[0]?.value;
    const v = raw ? (JSON.parse(raw) as { datum?: string }) : null;
    if (v?.datum) stavDatum = v.datum;
  } catch { /* prázdne */ }
  const weeks: Record<string, Record<string, string>> = {};
  for (const r of wk.results as unknown as { week: string; data: string }[]) {
    try { weeks[r.week] = JSON.parse(r.data || "{}"); } catch { weeks[r.week] = {}; }
  }
  const mesiace: Record<string, { note?: string; answers?: Record<string, string> }> = {};
  for (const r of mn.results as unknown as { month: string; note: string; answers: string }[]) {
    let answers: Record<string, string> = {};
    try { answers = JSON.parse(r.answers || "{}"); } catch { /* prázdne */ }
    mesiace[r.month] = { note: r.note || "", answers };
  }

  // Komu kedy odišla SMS — pre „posledná hodina / mínus" (ten istý dopyt
  // ako /api/sms?odoslane=1).
  const smsRs = await DB.prepare(
    `SELECT payment_id predmet, MAX(at) kedy FROM vzas_audit
      WHERE action = 'sms-odoslana' AND at >= datetime('now', '-120 days')
      GROUP BY payment_id`,
  ).all<{ predmet: string; kedy: string }>().catch(() => ({ results: [] as { predmet: string; kedy: string }[] }));
  const smsOdoslane: Record<string, string> = {};
  for (const r of smsRs.results || []) {
    const klient = String(r.predmet || "").split(" · ")[0].trim();
    if (klient && (!smsOdoslane[klient] || r.kedy > smsOdoslane[klient])) smsOdoslane[klient] = r.kedy;
  }

  const register = penazne.concat(registerZoServera(data, {
    udalosti: (ud.results as unknown as Record<string, unknown>[]).map((u) => ({
      zaciatok: String(u.zaciatok), klient: (u.klient as string) || null, typ: (u.typ as string) || null,
      nazov: String(u.nazov || ""), trener: String(u.trener || ""), zmizlaAt: null,
    })),
    zmeny: zm.results as never,
  }, new Date(), { weeks, mesiace, stavDatum }, smsOdoslane));

  // ── Téma na dnešné hovorené video ──────────────────────────────
  //
  // Jerry, 3. 9. 2026: „chcel by som, aby mi každý deň vyskakoval nejaký
  // nápad alebo téma… keď mám čas a priestor, nemusím nič vymýšľať."
  //
  // Nie je to úloha a nesmie tak vyzerať — preto stojí NA KONCI správy,
  // za vecami, ktoré si naozaj pýtajú akciu, a nezapočítava sa do ich
  // počtu. Deň, keď Jerry video nenakrúti, nie je deň s nesplnenou úlohou.
  //
  // Zdroj sa číta jedným dopytom s LIMITom: `gads_dopyty` má 16 587
  // riadkov a načítať ich celé raz denne by bolo zbytočné míňanie
  // limitu D1 (minuli sme ho už dvakrát).
  const [hl, np] = await DB.batch([
    // BEZ `GROUP BY`. Zoskupovanie prinútilo SQLite prejsť a zoradiť
    // všetkých 16 587 riadkov a worker to spolu s načítaním klientov
    // v tej istej požiadavke neutiahol (3. 9. 2026, HTTP 500).
    // Index na `zobrazenia` robí z tohto čítanie 150 riadkov z konca.
    // Duplicitné vety nevadia — vyberá sa jedna a rovnaká veta dvakrát
    // v poradí len mierne zvýši jej šancu, čo pri najhľadanejších
    // dopytoch nie je chyba.
    DB.prepare(`SELECT dopyt, zobrazenia FROM gads_dopyty
                 WHERE LENGTH(dopyt) > 14 ORDER BY zobrazenia DESC LIMIT 150`),
    // Druh nápadu je v stĺpci `zdroj` („otázka klienta", „môj nápad",
    // „iné"), nie `druh` — na to som 3. 9. 2026 doplatil piatimi
    // stovkami: worker spadol na `no such column`, a keďže odpoveď
    // zabalí Cloudflare do svojej chybovej stránky, zvonku to vyzeralo
    // ako limit CPU. Prvý pohľad má patriť logu, nie domnienke.
    DB.prepare(`SELECT text, zdroj FROM mkt_napady
                 WHERE TRIM(COALESCE(text,'')) <> '' AND ${SQL_NAPAD_PSB} ORDER BY id DESC LIMIT 60`),
  ]);
  const tema = temaDna({
    hladania: (hl.results as unknown as { dopyt: string; zobrazenia: number }[]),
    napady: (np.results as unknown as { text: string; zdroj?: string }[])
      .map((n) => ({ text: n.text, druh: n.zdroj })),
  });

  return { data, register, tema };
}
