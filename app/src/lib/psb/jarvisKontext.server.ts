/**
 * JARVISOV KONTEXT ZO SERVERA (14. 12. 2026).
 *
 * Do 14. 12. skladal kontext prehliadač: App načítal ~20 adries, naplnil
 * sklady (vzas.ts, marketing.ts) a `buildAiContext` poslal do `/api/chat`.
 * Jarvis tak videl len to, čo stihla načítať otvorená karta — a ranný beh
 * bez prehliadača nevidel nič z toho.
 *
 * Tu sa robí to isté na serveri a TÝM ISTÝM kódom:
 * - údaje idú z tých istých GET obslúh (`Route.options.server.handlers.GET`),
 *   volaných priamo vo workeri s cookie toho, kto sa pýta — žiadna druhá
 *   kópia dopytov, žiadne iné oprávnenia;
 * - register, uzávierka a fronty sú funkcie zo `stavAppky.ts`, ktoré volá aj App;
 * - kontext skladá `aiKontextZ` — jedno volanie `buildAiContext` pre obe strany.
 *
 * Sklady vo vzas.ts a marketing.ts sú globálne pre celý izolát. Plnia sa preto
 * až po všetkých `await` a hneď za nimi sa skladá kontext — synchrónne, takže
 * súbežná požiadavka sa medzi plnenie a čítanie dostať nemôže.
 */
import { Route as RData } from "../../routes/api/data";
import { Route as RKalendar } from "../../routes/api/kalendar";
import { Route as RBalicky } from "../../routes/api/balicky";
import { Route as RPlatby } from "../../routes/api/platby";
import { Route as RDochadzka } from "../../routes/api/moja-dochadzka";
import { Route as RSms } from "../../routes/api/sms";
import { Route as RPeriods } from "../../routes/api/periods";
import { Route as RTema } from "../../routes/api/tema";
import { Route as RWeeks } from "../../routes/api/vzas-weeks";
import { Route as RNotes } from "../../routes/api/vzas-notes";
import { Route as RZosit } from "../../routes/api/zosit";
import { Route as RWebObsah } from "../../routes/api/web-obsah";
import { Route as RMeta } from "../../routes/api/meta";
import { Route as RMarketing } from "../../routes/api/marketing";
import { Route as RSettings } from "../../routes/api/vzas-settings";
import { Route as RFio } from "../../routes/api/fio";
import { Route as RFaktury } from "../../routes/api/faktury";
import { Route as RBtc } from "../../routes/api/btc-reserve";

import { bindings } from "../bindings.server";
import { capacityByTrainer, deriveClients, deriveSixM, monthlyFinance, nastavObjednaneZKalendara, type BtcKnihaPlatba } from "./compute";
import type { PSBData } from "./types";
import type { BtcNakup, BtcReserve } from "./client";
import { mzdoveHodiny } from "./mzdoveHodiny";
import { mzdaZaskoku } from "./zaskok";
import { barterovePredaje } from "./barter";
import { dnesPraha } from "./cas";
import { nastavRozpis } from "./rozpis";
import {
  nastavBtcVyplaty, nastavHodinyNavyse, nastavHodinyZTrackera, nastavJarekZTrackera, nastavMatyasZTrackera,
  nastavNakladyZFio, nastavPnlOverrides, nastavPrijmyZTrackera, nastavRucnePrijmy, nastavVyplaty, nastavZmenyKategorii,
} from "./vzas";
import {
  nastavAdsZImportu, nastavIgPrispevky, nastavKanaly, nastavMarketingZImportu, nastavWebRychlost, nastavWebStranky, nastavWebZImportu,
} from "./marketing";
import { citajUkoncene, UKONCENE_KLUC } from "./kontrolaNakladov";
import { spocitajPeniazeZFio, type FaPol, type FioOdpoved } from "./peniazeZFio";
import type { PohybSplits } from "./pohybSplit";
import {
  aiKontextZ, chybajuceDokladyZ, dovodyZ, frontyZ, hodinyPolozkyZ, kontrolaBankyZ, kontrolaWebuZ, krokyZamkuZ,
  nezapisaneZ, pripomienkyZ, prekazkyZamkuZ, registerAllZ, registerZ, ritualsZ, uzavierkaPreAiZ, zmenyMetrikZ,
  type BalicekRiadok, type BtcKniha, type StavAppky,
} from "./stavAppky";

type Obsluha = (ctx: { request: Request; params: Record<string, string> }) => Promise<Response> | Response;

function obsluha(route: unknown): Obsluha | null {
  const r = route as { options?: { server?: { handlers?: { GET?: Obsluha } } } };
  return r.options?.server?.handlers?.GET ?? null;
}

/** Čo sa nepodarilo načítať — ide do kontextu, aby Jarvis vedel, čo nevidí. */
export type ChybaZdroja = { adresa: string; chyba: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

export async function jarvisKontextZoServera(request: Request): Promise<{ kontext: ReturnType<typeof aiKontextZ>; chyby: ChybaZdroja[]; ms: number }> {
  const start = Date.now();
  const chyby: ChybaZdroja[] = [];

  const zavolaj = async (route: unknown, adresa: string): Promise<Json | null> => {
    const h = obsluha(route);
    if (!h) { chyby.push({ adresa, chyba: "obsluha GET neexistuje" }); return null; }
    try {
      const req = new Request(new URL(adresa, request.url), { method: "GET", headers: request.headers });
      const r = await h({ request: req, params: {} });
      if (!r.ok) {
        const t = await r.text().catch(() => "");
        chyby.push({ adresa, chyba: `HTTP ${r.status} ${t.slice(0, 200)}` });
        return null;
      }
      return await r.json();
    } catch (e) {
      chyby.push({ adresa, chyba: String(e instanceof Error ? e.message : e).slice(0, 200) });
      return null;
    }
  };

  // Hlavné dáta najprv a SAMOSTATNE — /api/data a /api/kalendar naraz
  // zhodili worker 1. 9. 2026 (App ich preto tiež púšťa po sebe).
  const data = ((await zavolaj(RData, "/api/data")) || null) as PSBData | null;
  if (!data) throw new Error("Hlavné dáta (/api/data) sa nenačítali: " + chyby.map((c) => c.chyba).join("; "));

  const kal = await zavolaj(RKalendar, "/api/kalendar");
  const [bal, plat, doch, sms, per, tema, weeks, notes, zosit, webObsah] = await Promise.all([
    zavolaj(RBalicky, "/api/balicky"),
    zavolaj(RPlatby, "/api/platby"),
    zavolaj(RDochadzka, "/api/moja-dochadzka?vsetci=1"),
    zavolaj(RSms, "/api/sms?odoslane=1"),
    zavolaj(RPeriods, "/api/periods"),
    zavolaj(RTema, "/api/tema"),
    zavolaj(RWeeks, "/api/vzas-weeks"),
    zavolaj(RNotes, "/api/vzas-notes"),
    zavolaj(RZosit, "/api/zosit"),
    zavolaj(RWebObsah, "/api/web-obsah"),
  ]);
  const [ig, mkt, nast] = await Promise.all([
    zavolaj(RMeta, "/api/meta?co=instagram"),
    zavolaj(RMarketing, "/api/marketing"),
    zavolaj(RSettings, "/api/vzas-settings"),
  ]);
  const [fio, fakt] = await Promise.all([zavolaj(RFio, "/api/fio"), zavolaj(RFaktury, "/api/faktury")]);

  // Bitcoin: prehliadač dostane podpísanú adresu a ide si tam sám; worker
  // tú istú adresu zavolá priamo (rovnako ako ranný register).
  let btc: BtcReserve | null = null;
  const btcOdkaz = await zavolaj(RBtc, "/api/btc-reserve?platby=1&vyplaty=1&nakupy=1");
  if (btcOdkaz?.ok && btcOdkaz.url) {
    try {
      // Väzbou, nie verejnou adresou: worker → worker cez workers.dev na tom
      // istom účte vracia 404 (overené 14. 12. 2026 práve tu).
      const env = bindings() as { BTC?: { fetch: (req: Request) => Promise<Response> } };
      const s = env.BTC ? await env.BTC.fetch(new Request(btcOdkaz.url)) : await fetch(btcOdkaz.url);
      if (s.ok) {
        const j = (await s.json()) as BtcReserve & { ok?: boolean };
        btc = j.ok === false ? null : j;
      } else chyby.push({ adresa: "btc-reserve (BTC appka)", chyba: `HTTP ${s.status}` });
    } catch (e) {
      chyby.push({ adresa: "btc-reserve (BTC appka)", chyba: String(e instanceof Error ? e.message : e).slice(0, 200) });
    }
  } else if (btcOdkaz) {
    chyby.push({ adresa: "/api/btc-reserve", chyba: `bitcoin sa nenačítal (${String(btcOdkaz.error || "bez adresy")}) — rezerva v BTC, BTC výplaty a nákupy chýbajú` });
  }

  // ── Odtiaľto NIČ nečaká: plnenie skladov a skladanie kontextu je synchrónne. ──

  const settings = (nast?.settings || {}) as Record<string, unknown>;
  const btcParovanie = (settings["btc_parovanie"] && typeof settings["btc_parovanie"] === "object" ? settings["btc_parovanie"] : {}) as Record<string, string[]>;
  const pohybSplits = (settings["pohyb_splits"] && typeof settings["pohyb_splits"] === "object" ? settings["pohyb_splits"] : {}) as PohybSplits;
  const h = settings["stav_penazi"] as { hotovost: number; fio?: number; datum: string } | undefined;
  const stavHotovosti = h && typeof h.hotovost === "number" ? h : null;
  const hotovostStav = stavHotovosti ? { suma: stavHotovosti.hotovost, datum: stavHotovosti.datum } : null;
  const fz = settings["fio_zostatok"] as { suma: number; datum: string } | undefined;
  const ucetStav = fz && typeof fz.suma === "number" ? { suma: fz.suma, datum: fz.datum } : h && typeof h.fio === "number" ? { suma: h.fio, datum: h.datum } : null;

  // Sklady z PTminder/Kokpit dát (App: efekty nad data.sessions a data).
  nastavHodinyZTrackera(mzdoveHodiny(data.sessions));
  nastavHodinyNavyse(data.hodinyNavyse || {});
  nastavMatyasZTrackera(mzdaZaskoku(data.sessions));
  const cash: Record<string, number> = {};
  for (const m of monthlyFinance(data)) cash[m.month] = m.cash;
  nastavPrijmyZTrackera(cash);

  // Barter: uložené ∪ zo snímky. Server nezapisuje — to robí App.
  {
    const podlaMesiaca: Record<string, number> = {};
    for (const p of barterovePredaje(data)) {
      const mk = p.validFrom.slice(0, 7);
      podlaMesiaca[mk] = (podlaMesiaca[mk] || 0) + p.payment;
    }
    const ulozene = (settings["barter_jarek"] || {}) as Record<string, number>;
    nastavJarekZTrackera({ ...ulozene, ...podlaMesiaca });
  }

  const o = settings["pnl_overrides"];
  if (o && typeof o === "object") nastavPnlOverrides(o as never);
  const kat = settings["pnl_kategorie"];
  if (kat && typeof kat === "object") nastavZmenyKategorii(kat as never);
  const sal = settings["salary_personal"];
  if (sal && typeof sal === "object") nastavVyplaty(sal as never);

  // Bitcoin (App: efekt nad fetchBtcReserve).
  const btcCelkom = typeof btc?.czk === "number" ? btc.czk : null;
  const btcKurz = { kurz: btc?.rateCzkPerBtc ?? null, kedy: btc?.rateUpdatedAt ?? null };
  const btcKniha: BtcKniha = { vyplaty: (btc?.vyplaty || []) as never, nakupy: (btc?.nakupy || []) as never, cielSats: btc?.goalSats ?? null };
  const btcPrijmy: Record<string, number> = {};
  let btcPlatby: BtcKnihaPlatba[] = [];
  if (btc?.platby?.length) {
    for (const x of btc.platby) btcPrijmy[String(x.datum).slice(0, 7)] = (btcPrijmy[String(x.datum).slice(0, 7)] || 0) + (x.czk || 0);
    btcPlatby = btc.platby as BtcKnihaPlatba[];
  }
  const btcNakupy: Record<string, BtcNakup[]> = {};
  if (btc?.nakupy?.length) for (const x of btc.nakupy) (btcNakupy[String(x.datum).slice(0, 7)] ||= []).push(x);
  if (btc?.vyplaty?.length) {
    const podlaMesiaca: Record<string, { jerry: number; terezka: number; jerryFp: number }> = {};
    for (const v of btc.vyplaty) {
      const mk = v.datum.slice(0, 7);
      const e = (podlaMesiaca[mk] ||= { jerry: 0, terezka: 0, jerryFp: 0 });
      const czk = v.czk || 0;
      if (/fp\s*spain|(^|\s)jos[eé](\s|$)/i.test(v.poznamka)) e.jerryFp += czk;
      else if (v.kto === "terezka") e.terezka += czk;
      else if (v.kto === "jerry") e.jerry += czk;
      else { e.jerry += czk / 2; e.terezka += czk / 2; }
    }
    nastavBtcVyplaty(podlaMesiaca);
  }

  // Banka a faktúry (App: efekt nad /api/fio).
  const fa: FaPol[] = (fakt?.polozky || []) as FaPol[];
  const peniaze = fio
    ? spocitajPeniazeZFio(fio as FioOdpoved, fa, { pohybSplits, btcParovanie, btcNakupy, peniazeOd: data.peniazeOd || "" })
    : null;
  if (!fio) chyby.push({ adresa: "/api/fio", chyba: "banka sa nenačítala — kontroly banky a P&L z výpisu chýbajú" });
  if (peniaze) {
    nastavRozpis(peniaze.rozpis);
    nastavNakladyZFio(peniaze.sumy, peniaze.vyplaty);
    nastavRucnePrijmy(peniaze.rucnePrijmy);
  }

  // Kalendár (App: efekt nad /api/kalendar).
  const kalUdalosti = (kal?.ok && Array.isArray(kal.udalosti) ? kal.udalosti : []) as StavAppky["kalUdalosti"];
  if (kal?.ok && Array.isArray(kal.udalosti)) {
    const dnes = dnesPraha();
    const objednane: Record<string, number> = {};
    for (const u of kalUdalosti) {
      if ((u.typ !== "trening" && u.typ !== "uvodny") || !u.klient) continue;
      if (u.zaciatok.slice(0, 10) < dnes) continue;
      objednane[u.klient] = (objednane[u.klient] || 0) + 1;
    }
    nastavObjednaneZKalendara(objednane);
  }

  // Marketing (App: efekty nad /api/meta?co=instagram a /api/marketing).
  nastavIgPrispevky((ig?.prispevky || []) as never);
  const j = (mkt || {}) as Record<string, never[]> & { gadsValuta?: string };
  if (mkt) {
    nastavMarketingZImportu(j.mesacne || [], j.top || []);
    nastavWebZImportu(j.ga4 || [], j.gscMesacne || [], j.gscDopyty || [], j.gscStrany || [], j.ga4Strany || [], (j.gscZariadenia as never[]) || []);
    nastavAdsZImportu(j.gadsKampane || [], j.gadsDopyty || [], j.gadsValuta || "");
    nastavWebStranky(j.webStranky || []);
    nastavWebRychlost(j.webRychlost || []);
    nastavKanaly(j.kanaly || []);
  }

  const zositOtazky: Record<string, number> | null = zosit?.ok
    ? (() => {
        const m: Record<string, number> = {};
        for (const p of (zosit.podozrenia || []) as { riadok: { datum: string } }[]) { const k = String(p.riadok?.datum || "").slice(0, 7); if (k) m[k] = (m[k] || 0) + 1; }
        return m;
      })()
    : null;

  const clients = deriveClients(data);
  const sixM = deriveSixM(data, clients);
  const capacity = capacityByTrainer(clients, data.sessions);

  const s: Omit<StavAppky, "register" | "kontrolaBanky" | "zmenyMetrik" | "chybajuceDoklady" | "rituals" | "nezapisane" | "kontrolaWebu" | "dovody" | "pripomienky" | "hodinyPolozky" | "registerAll" | "krokyZamku" | "prekazkyZamku"> = {
    data, clients, sixM, capacity,
    bankaPohyby: peniaze?.pohybyPodla || {},
    bankaPrijmy: peniaze?.prijmyBanka || {},
    bankaSumy: peniaze?.sumy || {},
    bankaNaPotvrdenie: peniaze?.naPotvrdenie || {},
    bankaNaPotvrdenieKto: peniaze?.naPotvrdenieKto || {},
    btcBezDokladu: peniaze?.btcBezDokladu || [],
    btcPlatby, btcPrijmy, btcNakupy,
    btcNenacitane: !btc,
    btcParovanie,
    dochadzka: doch?.ok ? { d: { aktivity: doch.aktivity || [], nakupy: doch.nakupy || [] }, udalosti: doch.udalosti || [], teraz: doch.teraz || "" } : null,
    guillermoUdal: Array.isArray(kal?.guillermoUdalosti) ? kal.guillermoUdalosti : [],
    guillermoZazn: Array.isArray(kal?.guillermo) ? kal.guillermo : [],
    kalUdalosti,
    kalZmeny: Array.isArray(kal?.zmenyHistoria) ? kal.zmenyHistoria : [],
    kalNevysvetlene: Array.isArray(kal?.zmeny) ? kal.zmeny : [],
    sporneKonanie: Array.isArray(kal?.sporneKonanie) ? kal.sporneKonanie : [],
    buduceTreningy: Array.isArray(kal?.buduceTreningy) ? kal.buduceTreningy : [],
    pravidloNesedi: peniaze?.pravidloNesedi || [],
    ukonceneNaklady: citajUkoncene(settings[UKONCENE_KLUC]),
    zamknuteMesiace: ((per?.periods || []) as { month: string; locked: boolean }[]).filter((p) => p.locked).map((p) => p.month),
    zapisy: { weeks: weeks?.weeks ?? {}, mesiace: notes?.notes ?? {}, nacitane: true },
    webMetriky: { gsc: (j.gscMesacne as never[]) || [], ga4: (j.ga4 as never[]) || [] },
    webNaposledy: webObsah?.naposledy ?? null,
    hotovostMesiace: peniaze?.hotovostMesiace || new Set(),
    hotovostPosledny: peniaze?.hotovostPosledny || {},
    kanalyMesiace: [...new Set(((j.kanaly as { mesiac: string }[]) || []).map((k) => String(k.mesiac)))],
    stavHotovosti,
    smsOdoslane: sms?.ok ? (sms.odoslane || {}) : {},
    temaDna: tema?.ok && tema.tema ? { tema: tema.tema, odkial: tema.odkial || "", druh: tema.druh } : null,
    fakturyMesiaca: peniaze?.fakturyMesiaca || {},
    fakturyNepotvrdene: peniaze?.fakturyNepotvrdene || {},
    fakturyNezaradene: peniaze?.fakturyNezaradene || {},
    zositOtazky,
    balickyRiadky: (bal?.ok ? bal.balicky || [] : []) as BalicekRiadok[],
  };

  // Tie isté výpočty a v tom istom poradí ako useMemo v App.
  const register = registerZ(s);
  const kontrolaBanky = kontrolaBankyZ(s);
  const zmenyMetrik = zmenyMetrikZ(s);
  const chybajuceDoklady = chybajuceDokladyZ(s);
  const rituals = ritualsZ({ ...s, chybajuceDoklady });
  const nezapisane = nezapisaneZ(s);
  const kontrolaWebu = kontrolaWebuZ(s);
  const dovody = dovodyZ(s);
  const pripomienky = pripomienkyZ(s);
  const hodinyPolozky = hodinyPolozkyZ(s);
  const registerAll = registerAllZ({ ...s, register, kontrolaBanky, zmenyMetrik, rituals, nezapisane, kontrolaWebu, dovody, pripomienky, hodinyPolozky });
  const krokyZamku = krokyZamkuZ({ ...s, registerAll });
  const prekazkyZamku = prekazkyZamkuZ({ ...s, krokyZamku, registerAll });
  const uzavierkaPreAi = uzavierkaPreAiZ({ ...s, krokyZamku, prekazkyZamku });
  const fronty = frontyZ(s);

  const kontext = aiKontextZ({
    data, clients, sixM, capacity, registerAll, kalUdalosti, kalZmeny: s.kalZmeny, uzavierkaPreAi,
    btcCelkom, ucetStav, hotovostStav, btcKurz, btcPlatby, btcKniha, dochadzka: s.dochadzka,
    platbyCakaju: plat?.ok ? ((plat.nepriradene || []) as unknown[]).length : 0, fronty,
  });
  return { kontext, chyby, ms: Date.now() - start };
}
