import type { D1Database } from "@cloudflare/workers-types";

import { dnesPraha, posunDen as posun, terazPraha } from "./cas";
import { deriveClients } from "./compute";
import { citajGmail } from "./gmail.server";
import { citajMail } from "./jarvisMail.server";
import { preTrenera } from "./registerServer";
import type { rannyRegister } from "./rannyRegister.server";
import { RANO, RANO_SYSTEM, denSlovom, ranoId, terminKlienta, ranoZadanie, zvyknutyCas, type PodkladyRana } from "./jarvisRano";

type Rano = Awaited<ReturnType<typeof rannyRegister>>;
type Tela = Parameters<typeof citajMail>[2];
// Jedna správa denne (pár centov) a číta sa ako prvá vec ráno — preto silnejší model.
const MODEL = "claude-opus-5";

export async function podkladyRana(DB: D1Database, r: Rano, trener: string, tela: Tela, den = dnesPraha()): Promise<PodkladyRana> {
  const kto = trener.toLowerCase();
  const [ud, zm, dn, ml, vc] = await DB.batch([
    DB.prepare("SELECT zaciatok, klient, typ, nazov FROM kal_udalosti WHERE trener = ?1 AND zmizla_at IS NULL AND zaciatok >= ?2 AND zaciatok < ?3 ORDER BY zaciatok")
      .bind(trener, posun(den, -90), posun(den, 15)),
    DB.prepare("SELECT klient, nazov, pred FROM kal_zmeny WHERE trener = ?1 AND druh IN ('zrusene','posunute') AND pred > ?2 AND pred < ?3 ORDER BY pred")
      .bind(trener, den === dnesPraha() ? terazPraha() : den, posun(den, 8)),
    DB.prepare("SELECT client_name, note, created_at FROM client_notes WHERE created_at >= ?1 ORDER BY created_at DESC LIMIT 25").bind(posun(den, -7)),
    DB.prepare("SELECT id FROM email_spravy WHERE stav NOT IN ('vybavene','odstranene') AND kategoria <> 'ostatne' AND odpovedane_at IS NULL AND datum >= ?1 ORDER BY datum DESC LIMIT 5").bind(posun(den, -5)),
    DB.prepare("SELECT messages FROM jarvis_chats WHERE id LIKE ?1 AND id < ?2 ORDER BY id DESC LIMIT 1").bind(`rano-${kto}-%`, ranoId(kto, den)),
  ]);
  const udalosti = ud.results as unknown as { zaciatok: string; klient: string | null; typ: string | null; nazov: string }[];
  const treningy = udalosti.filter((u) => u.typ === "trening" || u.typ === "uvodny");
  const vDen = (d: string) => treningy.filter((u) => u.zaciatok.startsWith(d)).map((u) => ({ cas: u.zaciatok.slice(11, 16), klient: u.klient || u.nazov, typ: u.typ || "" }));
  const klienti = Object.values(deriveClients(r.data));
  // Hodinový tréning: termín je voľný, len keď do hodiny pred ním ani po ňom nič nezačína.
  const cas = (x: string) => Date.parse(`${x.slice(0, 16)}:00Z`);
  const volne = (kedy: string) => !udalosti.some((u) => Math.abs(cas(u.zaciatok) - cas(kedy)) < 3600000);
  const videne = new Set<string>();
  const moje = preTrenera(r.register, r.data, trener);
  const maBuduci = new Set(treningy.filter((u) => u.zaciatok.slice(0, 10) > den).map((u) => u.klient));
  const spomenuti = klienti.filter((c) => !maBuduci.has(c.name) && moje.some((m) => m.client === c.name || `${m.title} ${m.detail}`.includes(c.name)));

  /** Ďalší termín toho, koho sa riadok týka — bez neho by Jarvis radil ozvať sa niekomu, kto o tri dni príde. */
  const termin = (x: { client?: string; title: string; detail?: string }) => {
    const c = klienti.find((k) => k.name === x.client || `${x.title} ${x.detail || ""}`.includes(k.name));
    if (!c) return "";
    return terminKlienta(treningy, c.name, den);
  };

  const ids = (ml.results as unknown as { id: string }[]).map((x) => x.id);
  let maily = "";
  if (ids.length) {
    try { maily = await citajMail(DB, { ids }, tela); } catch (e) { maily = `Maily sa nepodarilo prečítať: ${String(e).slice(0, 150)}`; }
  }
  let fakturyPisucich: string[] = [];
  if (ids.length) {
    try {
      const f = await DB.prepare(
        `SELECT DISTINCT e.od_meno, v.cislo, v.celkom_czk, v.vystavene, v.splatnost, v.odoslane_at, v.uhradene_at
         FROM email_spravy e JOIN vydane_faktury v
           ON v.storno_at IS NULL AND v.vystavene >= ?2 AND (lower(v.odb_email) = lower(e.od_mail) OR (e.klient IS NOT NULL AND v.klient = e.klient))
         WHERE e.id IN (SELECT value FROM json_each(?1)) ORDER BY v.vystavene`,
      ).bind(JSON.stringify(ids), posun(den, -45)).all();
      fakturyPisucich = (f.results as unknown as { od_meno: string; cislo: string; celkom_czk: number; vystavene: string; splatnost: string; odoslane_at: string | null; uhradene_at: string | null }[])
        .map((x) => `${x.od_meno}: faktúra ${x.cislo} na ${Math.round(x.celkom_czk)} Kč vystavená ${denSlovom(x.vystavene)}, splatnosť ${denSlovom(x.splatnost)}; `
          + (x.uhradene_at ? `uhradená ${x.uhradene_at.slice(0, 10)}` : x.odoslane_at ? `Kokpit ju poslal mailom ${x.odoslane_at.slice(0, 10)}` : "Kokpit ju mailom neposlal (mohla ísť inou cestou)"));
    } catch { /* faktúry nesmú zastaviť ráno */ }
  }
  const gmail = await citajGmail(2);
  let vcera = "";
  try {
    const m = JSON.parse(String((vc.results as unknown as { messages: string }[])[0]?.messages || "[]")) as { role: string; text: string }[];
    vcera = m.map((x) => `${x.role === "user" ? "Jerry" : "Jarvis"}: ${String(x.text || "").replace(/```psb-action[\s\S]*?```/g, "").trim()}`).filter((x) => x.length > 8).join("\n").slice(-4000);
  } catch { /* poškodený rozhovor nesmie zastaviť ráno */ }

  return {
    den,
    treningy: vDen(den),
    zajtra: vDen(posun(den, 1)),
    register: moje.slice(0, 15).map((x) => ({ nadpis: x.title, detail: String(x.detail || "").slice(0, 400) + termin(x) })),
    uvolnene: (zm.results as unknown as { klient: string | null; nazov: string; pred: string }[])
      .map((z) => ({ kedy: z.pred.slice(0, 16), po: z.klient || z.nazov }))
      .filter((z) => volne(z.kedy) && !videne.has(z.kedy) && !!videne.add(z.kedy)),
    zvykne: spomenuti.map((c) => ({ klient: c.name, kedy: zvyknutyCas(treningy.filter((u) => u.klient === c.name && u.zaciatok.slice(0, 10) < den).map((u) => u.zaciatok)) })).filter((x) => x.kedy),
    pauzy: klienti.filter((c) => c.status === "Pauza").map((c) => ({ klient: c.name, do: c.pauseUntil || "" })),
    dennik: (dn.results as unknown as { client_name: string; note: string; created_at: string }[]).map((x) => ({ kedy: x.created_at, klient: x.client_name, zapis: x.note.slice(0, 300) })),
    maily, pocetMailov: ids.length, fakturyPisucich, gmail, vcera,
    tema: r.tema.tema,
  };
}

async function napis(key: string, zadanie: string): Promise<{ text: string; spotreba: Record<string, number> }> {
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 8000, thinking: { type: "adaptive" }, output_config: { effort: "medium" },
      system: RANO_SYSTEM, messages: [{ role: "user", content: zadanie }],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  const telo = await resp.text();
  if (!resp.ok) throw new Error(`Anthropic ${resp.status}: ${telo.slice(0, 200)}`);
  const j = JSON.parse(telo) as { content?: { type: string; text?: string }[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } };
  const text = (j.content || []).filter((b) => b.type === "text").map((b) => b.text || "").join("\n").trim();
  if (!text || j.stop_reason === "max_tokens") throw new Error(`Ranná správa neprišla celá (${j.stop_reason || "bez textu"}).`);
  return { text, spotreba: { kola: 1, vstup: j.usage?.input_tokens || 0, zapis: 0, citanie: 0, vystup: j.usage?.output_tokens || 0 } };
}

export type RannaSprava = { id: string; title: string; messages: unknown[]; /** Text práve napísanej novej správy (len pri `znova`). */ nova?: string };
export async function nacitajRannuSpravu(DB: D1Database, id: string): Promise<RannaSprava | null> {
  const x = await DB.prepare("SELECT id, title, messages FROM jarvis_chats WHERE id = ?1").bind(id).first<{ id: string; title: string; messages: string }>();
  if (!x) return null;
  try { return { id: x.id, title: x.title, messages: JSON.parse(x.messages) as unknown[] }; } catch { return null; }
}

/** Rozhovor ako text pre model — bez blokov, posledných 4 000 znakov. */
function rozhovorTextom(messages: unknown[]): string {
  return (messages as { role?: string; text?: string }[])
    .map((x) => `${x.role === "user" ? "Jerry" : "Jarvis"}: ${String(x.text || "").replace(/```psb-action[\s\S]*?```/g, "").trim()}`)
    .filter((x) => x.length > 8).join("\n").slice(-4000);
}

/** Stav Jerryho kalendára pre novú správu: kedy sa naposledy stiahol a či teraz prešiel. */
async function stavKalendara(DB: D1Database, trener: string, stiahnute?: { ok: boolean; chyba?: string }): Promise<string> {
  const z = await DB.prepare("SELECT posledne_ok, posledna_chyba FROM kal_zdroje WHERE trener = ?1 AND aktivny = 1")
    .bind(trener).first<{ posledne_ok: string | null; posledna_chyba: string | null }>().catch(() => null);
  const kedy = z?.posledne_ok ? new Date(z.posledne_ok).toLocaleString("sk-SK", { timeZone: "Europe/Prague", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }) : "nikdy";
  if (!stiahnute) return `Pred touto správou sa kalendár nesťahoval; naposledy stiahnutý ${kedy}.`;
  return stiahnute.ok ? `Stiahnutý práve teraz (${kedy}).`
    : `Stiahnuť ho teraz NEPODARILO (${String(stiahnute.chyba || z?.posledna_chyba || "bez dôvodu").slice(0, 120)}); údaje sú z ${kedy}.`;
}

export type ZnovaMoznosti = { znova?: boolean; kalendar?: { ok: boolean; chyba?: string } };

/**
 * Napíše dnešnú správu, alebo vráti tú, ktorá už je.
 *
 * S `znova` napíše NOVÚ aj vtedy, keď dnešná už je (Jerry, 17. 12. 2026:
 * zmenil sa mu kalendár a chcel nový report). Nová sa PRIPÍŠE na koniec
 * dnešného ranného rozhovoru — prepísať riadok by zmazalo, čo už Jerry
 * pod ranú správu napísal. Kalendár sťahuje prehliadač zvlášť TESNE PRED
 * týmto volaním (`/api/kalendar` akcia `stiahni`): parsovanie iCal je ťažká
 * práca a v jednej požiadavke s registrom by worker padol na limite CPU.
 */
export async function rannaSprava(DB: D1Database, key: string, trener: string, nacitajRano: () => Promise<Rano>, tela: Tela, m: ZnovaMoznosti = {}): Promise<RannaSprava> {
  const den = dnesPraha();
  const id = ranoId(trener, den);
  const hotova = await nacitajRannuSpravu(DB, id);
  if (hotova && !m.znova) return hotova;
  const podklady = await podkladyRana(DB, await nacitajRano(), trener, tela, den);
  if (m.znova) {
    podklady.dnesPredtym = hotova ? rozhovorTextom(hotova.messages) : "";
    podklady.kalendar = await stavKalendara(DB, trener, m.kalendar);
  }
  const { text, spotreba } = await napis(key, ranoZadanie(podklady));
  const teraz = new Date().toISOString();
  if (hotova && m.znova) {
    // Číta sa znova tesne pred zápisom: medzitým mohla pribudnúť Jerryho odpoveď.
    const cerstva = (await nacitajRannuSpravu(DB, id)) ?? hotova;
    await DB.prepare("UPDATE jarvis_chats SET messages = ?1, updated_at = ?2 WHERE id = ?3")
      .bind(JSON.stringify([...cerstva.messages, { role: "assistant", text }]), teraz, id).run();
    await DB.prepare("INSERT INTO vzas_audit (id, at, actor, action, month, old_value, new_value) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), teraz, "app", "jarvis-spotreba", null, MODEL, JSON.stringify({ ...spotreba, vyber: "rano-znova", kategoria: RANO })).run().catch(() => {});
    const ulozena = await nacitajRannuSpravu(DB, id);
    if (!ulozena) throw new Error("Nová ranná správa sa neuložila.");
    return { ...ulozena, nova: text };
  }
  // DO NOTHING: keď sa dve otvorenia stretli, platí prvá správa — v druhej by zmizla odpoveď, ktorú už Jerry napísal.
  await DB.prepare("INSERT INTO jarvis_chats (id, title, messages, archived, kategoria, updated_at) VALUES (?1, ?2, ?3, 0, ?4, ?5) ON CONFLICT(id) DO NOTHING")
    .bind(id, `☀️ Ráno · ${denSlovom(den)}`, JSON.stringify([{ role: "assistant", text }]), RANO, teraz).run();
  await DB.prepare("INSERT INTO vzas_audit (id, at, actor, action, month, old_value, new_value) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), teraz, "app", "jarvis-spotreba", null, MODEL, JSON.stringify({ ...spotreba, vyber: "rano", kategoria: RANO })).run().catch(() => {});
  const ulozena = await nacitajRannuSpravu(DB, id);
  if (!ulozena) throw new Error("Ranná správa sa neuložila.");
  return m.znova ? { ...ulozena, nova: text } : ulozena;
}
