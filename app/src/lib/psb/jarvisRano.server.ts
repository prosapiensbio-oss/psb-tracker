import type { D1Database } from "@cloudflare/workers-types";

import { dnesPraha, posunDen as posun, terazPraha } from "./cas";
import { deriveClients } from "./compute";
import { citajGmail } from "./gmail.server";
import { citajMail } from "./jarvisMail.server";
import { preTrenera } from "./registerServer";
import type { rannyRegister } from "./rannyRegister.server";
import { otlacokPolozky, riadokStaleCaka, spomenuteVSprave, treningKluc, uzSpomenute, type DenSpomenutych } from "./jarvisProaktivny";
import { RANO, ranoSystem, denSlovom, ranoId, terminKlienta, ranoZadanie, zvyknutyCas, type PodkladyRana } from "./jarvisRano";

type Rano = Awaited<ReturnType<typeof rannyRegister>>;
type Tela = Parameters<typeof citajMail>[2];
// Jedna správa denne (pár centov) a číta sa ako prvá vec ráno — preto silnejší model.
const MODEL = "claude-opus-5";

/**
 * Pamäť „čo už správa spomenula“ má každý tréner svoju. Jerryho ostáva pod
 * pôvodným menom; Terezkina má vlastné, lebo ostrý Kokpit číta tú istú
 * databázu a jej správa z bety by inak menila Jerryho „Stále čaká“.
 */
const spomenulAkcia = (trener: string) => (trener === "Jerry" ? "jarvis-rano-spomenul" : "jarvis-rano-spomenul-terezka");

/**
 * `simuluj` = skúška nanečisto (beta): história sa nahradí tvrdením, že každá
 * vec s klientom padla v dvoch skorších správach bez zmeny. Nikdy nie naostro.
 */
export async function podkladyRana(DB: D1Database, r: Rano, trener: string, tela: Tela, den = dnesPraha(), simuluj = false): Promise<PodkladyRana> {
  const kto = trener.toLowerCase();
  const jeJerry = trener === "Jerry";
  const [ud, zm, dn, ml, vc, sp] = await DB.batch([
    DB.prepare("SELECT zaciatok, klient, typ, nazov FROM kal_udalosti WHERE trener = ?1 AND zmizla_at IS NULL AND zaciatok >= ?2 AND zaciatok < ?3 ORDER BY zaciatok")
      .bind(trener, posun(den, -90), posun(den, 15)),
    DB.prepare("SELECT klient, nazov, pred FROM kal_zmeny WHERE trener = ?1 AND druh IN ('zrusene','posunute') AND pred > ?2 AND pred < ?3 ORDER BY pred")
      .bind(trener, den === dnesPraha() ? terazPraha() : den, posun(den, 8)),
    DB.prepare("SELECT client_name, note, created_at FROM client_notes WHERE created_at >= ?1 ORDER BY created_at DESC LIMIT 25").bind(posun(den, -7)),
    DB.prepare("SELECT id FROM email_spravy WHERE stav NOT IN ('vybavene','odstranene') AND kategoria <> 'ostatne' AND odpovedane_at IS NULL AND datum >= ?1 ORDER BY datum DESC LIMIT 5").bind(posun(den, -5)),
    DB.prepare("SELECT messages FROM jarvis_chats WHERE id LIKE ?1 AND id < ?2 ORDER BY id DESC LIMIT 1").bind(`rano-${kto}-%`, ranoId(kto, den)),
    DB.prepare("SELECT new_value FROM vzas_audit WHERE action = ?2 AND at >= ?1").bind(posun(den, -14), spomenulAkcia(trener)),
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

  const klientPolozky = (x: { client?: string; title: string; detail?: string }) =>
    klienti.find((k) => k.name === x.client || `${x.title} ${x.detail || ""}`.includes(k.name));
  /** Ďalší termín toho, koho sa riadok týka — bez neho by Jarvis radil ozvať sa niekomu, kto o tri dni príde. */
  const termin = (x: { client?: string; title: string; detail?: string }) => {
    const c = klientPolozky(x);
    if (!c) return "";
    return terminKlienta(treningy, c.name, den);
  };

  // Návrh B (17. 12. 2026): čo už padlo v dvoch skorších ranných správach
  // a nezmenilo sa, sa nerozpisuje. Výnimka: klient dnes príde — vtedy je to
  // vec na dnešnú hodinu a patrí do správy znova.
  const registerVsetko = moje.slice(0, 15).map((x) => {
    const t = termin(x);
    return { nadpis: x.title, detail: String(x.detail || "").slice(0, 400) + t, kluc: x.key, klient: klientPolozky(x)?.name, otlacok: otlacokPolozky(x.title, t) };
  });
  const historia: DenSpomenutych[] = [];
  for (const riadok of sp.results as unknown as { new_value: string }[]) {
    try { const j = JSON.parse(riadok.new_value) as DenSpomenutych; if (j?.den && Array.isArray(j.polozky)) historia.push(j); } catch { /* poškodený riadok nesmie zastaviť ráno */ }
  }
  if (simuluj) {
    const vsetky = registerVsetko.filter((x) => x.klient).map((x) => ({ kluc: x.kluc, otlacok: x.otlacok }));
    historia.splice(0, historia.length, { den: posun(den, -2), polozky: vsetky }, { den: posun(den, -1), polozky: vsetky });
  }
  const uz = uzSpomenute(registerVsetko.filter((x) => x.klient && !x.detail.includes("dnes tréning")), historia, den);
  const vStaleCaka = new Set(registerVsetko.filter((x) => uz.has(x.kluc)).map((x) => x.klient));
  const spomenuti = klienti.filter((c) => !maBuduci.has(c.name) && !vStaleCaka.has(c.name) && moje.some((m) => m.client === c.name || `${m.title} ${m.detail}`.includes(c.name)));

  // Maily a Gmail sú Jerryho — do Terezkinej správy sa ani nečítajú.
  const ids = jeJerry ? (ml.results as unknown as { id: string }[]).map((x) => x.id) : [];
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
  const gmail = jeJerry ? await citajGmail(2) : null;
  let vcera = "";
  try {
    const m = JSON.parse(String((vc.results as unknown as { messages: string }[])[0]?.messages || "[]")) as { role: string; text: string }[];
    vcera = m.map((x) => `${x.role === "user" ? trener : "Jarvis"}: ${String(x.text || "").replace(/```psb-action[\s\S]*?```/g, "").trim()}`).filter((x) => x.length > 8).join("\n").slice(-4000);
  } catch { /* poškodený rozhovor nesmie zastaviť ráno */ }

  // Pri Terezke len jej klienti a len pomenované tréningy: zmena súkromnej
  // udalosti v jej kalendári do správy, ktorú vidí aj Jerry, nepatrí.
  const cudzi = new Set(jeJerry ? [] : klienti.filter((c) => c.primaryTrainer !== trener).map((c) => c.name));
  return {
    den,
    ...(jeJerry ? {} : { bezMailov: true }),
    treningy: vDen(den),
    zajtra: vDen(posun(den, 1)),
    register: registerVsetko.filter((x) => !uz.has(x.kluc)),
    staleCaka: registerVsetko.filter((x) => uz.has(x.kluc)).map((x) => ({ kluc: x.kluc, klient: x.klient || "", nadpis: x.nadpis })),
    otlacky: Object.fromEntries(registerVsetko.map((x) => [x.kluc, x.otlacok])),
    uvolnene: (zm.results as unknown as { klient: string | null; nazov: string; pred: string }[])
      .filter((z) => jeJerry || !!z.klient)
      .map((z) => ({ kedy: z.pred.slice(0, 16), po: z.klient || z.nazov }))
      .filter((z) => volne(z.kedy) && !videne.has(z.kedy) && !!videne.add(z.kedy)),
    zvykne: spomenuti.map((c) => ({ klient: c.name, kedy: zvyknutyCas(treningy.filter((u) => u.klient === c.name && u.zaciatok.slice(0, 10) < den).map((u) => u.zaciatok)) })).filter((x) => x.kedy),
    pauzy: klienti.filter((c) => c.status === "Pauza" && !cudzi.has(c.name)).map((c) => ({ klient: c.name, do: c.pauseUntil || "" })),
    // Kto je v „Stále čaká“, nemá ísť do správy druhou cestou (Jerry, 17. 12. 2026:
    // Matl stál v „Stále čaká“ a model sa naňho pýtal ešte raz zo zápisu v denníku).
    dennik: (dn.results as unknown as { client_name: string; note: string; created_at: string }[]).filter((x) => !vStaleCaka.has(x.client_name) && !cudzi.has(x.client_name)).map((x) => ({ kedy: x.created_at, klient: x.client_name, zapis: x.note.slice(0, 300) })),
    maily, pocetMailov: ids.length, fakturyPisucich, gmail, vcera,
    tema: r.tema.tema,
  };
}

async function napis(key: string, zadanie: string, system: string): Promise<{ text: string; spotreba: Record<string, number> }> {
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: MODEL, max_tokens: 8000, thinking: { type: "adaptive" }, output_config: { effort: "medium" },
      system, messages: [{ role: "user", content: zadanie }],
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

export type RannaSprava = { id: string; title: string; messages: unknown[]; /** Kedy sa správa naposledy zapísala (ISO). */ kedy?: string; /** Text práve napísanej novej správy (len pri `znova`). */ nova?: string; staleCaka?: PodkladyRana["staleCaka"] };
export async function nacitajRannuSpravu(DB: D1Database, id: string): Promise<RannaSprava | null> {
  const x = await DB.prepare("SELECT id, title, messages, updated_at FROM jarvis_chats WHERE id = ?1").bind(id).first<{ id: string; title: string; messages: string; updated_at: string }>();
  if (!x) return null;
  try { return { id: x.id, title: x.title, messages: JSON.parse(x.messages) as unknown[], kedy: x.updated_at }; } catch { return null; }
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

/** Dnešné a zajtrajšie tréningy z podkladov ako kľúče `treningKluc`. */
export const treningyDna = (p: PodkladyRana) => [
  ...p.treningy.map((t) => treningKluc(`${p.den}T${t.cas}`, t.klient)),
  ...p.zajtra.map((t) => treningKluc(`${posun(p.den, 1)}T${t.cas}`, t.klient)),
];

/** Snímka dňa, s ktorou plánovač cez deň porovnáva kalendár (návrh A). */
export async function zapisSnimkuDna(DB: D1Database, den: string, treningy: string[], teraz: string) {
  await DB.prepare("INSERT INTO vzas_audit (id, at, actor, action, month, old_value, new_value) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), teraz, "app", "jarvis-dnes-snimka", null, null, JSON.stringify({ den, treningy })).run();
}

/**
 * Čo správa povedala: položky registra, ktoré v nej padli (aj tie zo „Stále
 * čaká“, inak by sa o dva týždne vrátili rozpísané), a stav dňa. Zápis pamäte
 * nesmie zhodiť správu, ktorá už je napísaná — chyba ide len do logu.
 */
async function zapamatajSpravu(DB: D1Database, p: PodkladyRana, text: string, teraz: string, trener: string) {
  try {
    const polozky = [
      ...spomenuteVSprave(text, p.register.filter((x): x is typeof x & { kluc: string; otlacok: string } => !!x.kluc && !!x.otlacok)),
      ...(p.staleCaka || []).map((x) => ({ kluc: x.kluc, otlacok: p.otlacky?.[x.kluc] || "" })).filter((x) => x.otlacok),
    ];
    await DB.prepare("INSERT INTO vzas_audit (id, at, actor, action, month, old_value, new_value) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), teraz, "app", spomenulAkcia(trener), null, null, JSON.stringify({ den: p.den, polozky })).run();
    // Snímka dňa je len Jerryho: číta ju `jarvis-zmena`. Terezkin deň by mu
    // ohlásil ako zmenu v jeho kalendári.
    if (trener === "Jerry") await zapisSnimkuDna(DB, p.den, treningyDna(p), teraz);
  } catch (e) { console.error("pamäť rannej správy:", e); }
}

export type ZnovaMoznosti = { znova?: boolean; kalendar?: { ok: boolean; chyba?: string }; /** Skúška v bete: napíše, nič neuloží. */ nanecisto?: { simuluj: boolean } };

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
  if (hotova && !m.znova && !m.nanecisto) return hotova;
  const podklady = await podkladyRana(DB, await nacitajRano(), trener, tela, den, !!m.nanecisto?.simuluj);
  if (m.znova) {
    podklady.dnesPredtym = hotova ? rozhovorTextom(hotova.messages) : "";
    podklady.kalendar = await stavKalendara(DB, trener, m.kalendar);
  }
  const { text: napisane, spotreba } = await napis(key, ranoZadanie(podklady), ranoSystem(trener));
  // „Stále čaká“ pripisuje appka, nie model: tlačidlo musí niesť presný kľúč registra.
  const text = [napisane, riadokStaleCaka(podklady.staleCaka || [], den)].filter(Boolean).join("\n\n");
  if (m.nanecisto) return { id, title: "nanečisto", messages: [{ role: "assistant", text }], nova: text, staleCaka: podklady.staleCaka || [] };
  const teraz = new Date().toISOString();
  await zapamatajSpravu(DB, podklady, napisane, teraz, trener);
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
  await DB.prepare("INSERT INTO jarvis_chats (id, title, messages, archived, kategoria, updated_at) VALUES (?1, ?2, ?3, ?6, ?4, ?5) ON CONFLICT(id) DO NOTHING")
    // Terezkina správa je na čítanie, nie rozhovor — v histórii Jarvisa leží v archíve.
    .bind(id, `☀️ Ráno${trener === "Jerry" ? "" : ` ${trener}`} · ${denSlovom(den)}`, JSON.stringify([{ role: "assistant", text }]), RANO, teraz, trener === "Jerry" ? 0 : 1).run();
  await DB.prepare("INSERT INTO vzas_audit (id, at, actor, action, month, old_value, new_value) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), teraz, "app", "jarvis-spotreba", null, MODEL, JSON.stringify({ ...spotreba, vyber: trener === "Jerry" ? "rano" : `rano-${trener.toLowerCase()}`, kategoria: RANO })).run().catch(() => {});
  const ulozena = await nacitajRannuSpravu(DB, id);
  if (!ulozena) throw new Error("Ranná správa sa neuložila.");
  return m.znova ? { ...ulozena, nova: text } : ulozena;
}
