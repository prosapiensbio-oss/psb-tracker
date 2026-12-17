/**
 * NÁVRH A (Jerry, 17. 12. 2026): Jarvis sa ozve sám, keď sa zmení dnešok
 * alebo zajtrajšok. V ten deň Jerry trikrát písal „aktualizuj to / ranný
 * súhrn / kalendár sa zmenil“; od 1. 12. sa dnešok alebo zajtrajšok menil
 * skoro každý deň.
 *
 * Postup: lacné porovnanie kalendára so snímkou z poslednej Jarvisovej správy
 * (`jarvis-dnes-snimka`) a len pri skutočnej zmene drahá časť — register,
 * podklady a model. Pravidlá proti otravovaniu: len tréningy, ktoré ešte len
 * prídu; len keď už dnes ranná správa je (inak ju napíše ráno); najviac
 * `ZMIEN_ZA_DEN` správ; nikdy v tichom čase.
 */
import type { D1Database } from "@cloudflare/workers-types";

import { dnesPraha, posunDen as posun, terazPraha } from "./cas";
import { JARVIS_RANO_NAOSTRO, ranoId } from "./jarvisRano";
import { jeZmena, treningKluc, ZMENA_SYSTEM, ZMIEN_ZA_DEN, zmenaDna, zmenaTextom, type ZmenaDna } from "./jarvisProaktivny";
import { nacitajRannuSpravu, podkladyRana, zapisSnimkuDna } from "./jarvisRano.server";
import type { rannyRegister } from "./rannyRegister.server";
import { jeTichyCas } from "./tichyCas";

type Rano = Awaited<ReturnType<typeof rannyRegister>>;
type Tela = Parameters<typeof podkladyRana>[3];

// Krátka správa cez deň — stačí menší model (ranná ostáva na silnejšom).
const MODEL = "claude-sonnet-5-5";

export type VysledokZmeny = {
  stav: "netreba" | "ticho" | "bez-rannej" | "bez-snimky" | "strop" | "bez-zmeny" | "napisane" | "nanecisto";
  zmena?: ZmenaDna;
  text?: string;
  dovod?: string;
};

async function dnesneTreningy(DB: D1Database, trener: string, den: string): Promise<string[]> {
  const rs = await DB.prepare(
    "SELECT zaciatok, klient, nazov FROM kal_udalosti WHERE trener = ?1 AND zmizla_at IS NULL AND typ IN ('trening','uvodny') AND zaciatok >= ?2 AND zaciatok < ?3 ORDER BY zaciatok",
  ).bind(trener, den, posun(den, 2)).all();
  return (rs.results as unknown as { zaciatok: string; klient: string | null; nazov: string }[]).map((u) => treningKluc(u.zaciatok, u.klient || u.nazov));
}

async function poslednaSnimka(DB: D1Database, den: string): Promise<string[] | null> {
  const r = await DB.prepare("SELECT new_value FROM vzas_audit WHERE action = 'jarvis-dnes-snimka' AND at >= ?1 ORDER BY at DESC LIMIT 5")
    .bind(posun(den, -1)).all();
  for (const x of r.results as unknown as { new_value: string }[]) {
    try { const j = JSON.parse(x.new_value) as { den?: string; treningy?: string[] }; if (j.den === den && Array.isArray(j.treningy)) return j.treningy; } catch { /* ďalší */ }
  }
  return null;
}

async function napis(key: string, zadanie: string): Promise<{ text: string; spotreba: Record<string, number> }> {
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODEL, max_tokens: 6000, thinking: { type: "adaptive" }, output_config: { effort: "low" }, system: ZMENA_SYSTEM, messages: [{ role: "user", content: zadanie }] }),
    signal: AbortSignal.timeout(60_000),
  });
  const telo = await resp.text();
  if (!resp.ok) throw new Error(`Anthropic ${resp.status}: ${telo.slice(0, 200)}`);
  const j = JSON.parse(telo) as { content?: { type: string; text?: string }[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } };
  const text = (j.content || []).filter((b) => b.type === "text").map((b) => b.text || "").join("\n").trim();
  if (!text || j.stop_reason === "max_tokens") throw new Error(`Správa o zmene neprišla celá (${j.stop_reason || "bez textu"}).`);
  return { text, spotreba: { vstup: j.usage?.input_tokens || 0, vystup: j.usage?.output_tokens || 0 } };
}

/**
 * Pozrie, či sa dnešok alebo zajtrajšok zmenil, a keď áno, napíše správu do
 * ranného rozhovoru. `nanecisto` nič nezapíše ani nepošle — vráti, čo by
 * napísal (skúška v bete nad ostrou databázou). `predtym` nahradí snímku,
 * len pri skúške.
 */
export async function zmenaDnaJarvis(
  DB: D1Database, key: string, trener: string, nacitajRano: () => Promise<Rano>, tela: Tela,
  m: { nanecisto?: boolean; predtym?: string[] } = {},
): Promise<VysledokZmeny> {
  if (!JARVIS_RANO_NAOSTRO) return { stav: "netreba" };
  if (!m.nanecisto && jeTichyCas()) return { stav: "ticho" };
  const den = dnesPraha();
  const id = ranoId(trener, den);
  const ranna = await nacitajRannuSpravu(DB, id);
  if (!ranna && !m.nanecisto) return { stav: "bez-rannej", dovod: "ranná správa dnes ešte nie je — zmenu povie ona" };
  const predtym = m.predtym ?? await poslednaSnimka(DB, den);
  if (!predtym) return { stav: "bez-snimky", dovod: "nie je s čím porovnať (snímka vzniká s rannou správou)" };
  const teraz = await dnesneTreningy(DB, trener, den);
  const zmena = zmenaDna(predtym, teraz, terazPraha());
  if (!jeZmena(zmena)) return { stav: "bez-zmeny" };
  if (!m.nanecisto) {
    // Od 22:00 UTC včera: pokryje pražskú polnoc v lete aj v zime; rozhoduje `den` v riadku.
    const dnes = await DB.prepare("SELECT new_value FROM vzas_audit WHERE action = 'jarvis-zmena-dna' AND at >= ?1").bind(`${posun(den, -1)}T22:00:00Z`).all();
    const pocet = (dnes.results as unknown as { new_value: string }[]).filter((x) => x.new_value.includes(`"den":"${den}"`)).length;
    if (pocet >= ZMIEN_ZA_DEN) {
      // Stav sa aj tak posunie, inak by sa tá istá zmena hlásila zajtra ráno ako nová.
      await zapisSnimkuDna(DB, den, teraz, new Date().toISOString());
      return { stav: "strop", zmena };
    }
  }

  const p = await podkladyRana(DB, await nacitajRano(), trener, tela, den);
  const ranoText = ((ranna?.messages || []) as { role?: string; text?: string }[])
    .map((x) => `${x.role === "user" ? "Jerry" : "Jarvis"}: ${String(x.text || "").replace(/```psb-action[\s\S]*?```/g, "").trim()}`)
    .filter((x) => x.length > 8).join("\n").slice(-3000);
  const zoznam = (nadpis: string, r: string[]) => `${nadpis}\n${r.length ? r.map((x) => `- ${x}`).join("\n") : "nič"}`;
  const zadanie = [
    `Teraz je ${terazPraha().slice(11, 16)}, ${den}.`,
    `ČO SA ZMENILO V KALENDÁRI OD TVOJEJ POSLEDNEJ SPRÁVY\n${zmenaTextom(zmena, den)}`,
    zoznam("DNEŠNÉ TRÉNINGY TERAZ", p.treningy.map((t) => `${t.cas} ${t.klient}`)),
    zoznam("ZAJTRA TERAZ", p.zajtra.map((t) => `${t.cas} ${t.klient}`)),
    zoznam("ČO HLÁSI KOKPIT", [...p.register.map((r) => `${r.nadpis} — ${r.detail}`), ...(p.staleCaka || []).map((x) => x.nadpis)]),
    zoznam("KEDY ZVYKNE CHODIŤ, KTO NEMÁ TERMÍN", p.zvykne.map((z) => `${z.klient}: ${z.kedy}`)),
    zoznam("PAUZY (neriešiť)", p.pauzy.map((x) => `${x.klient}${x.do ? ` do ${x.do}` : ""}`)),
    `DNEŠNÁ RANNÁ SPRÁVA A ROZHOVOR POD ŇOU\n${ranoText || "žiadna"}`,
    "Napíš krátku správu o tejto zmene.",
  ].join("\n\n");
  const { text, spotreba } = await napis(key, zadanie);
  if (m.nanecisto) return { stav: "nanecisto", zmena, text };

  const kedy = new Date().toISOString();
  const cerstva = (await nacitajRannuSpravu(DB, id)) ?? ranna;
  const nadpis = `**${terazPraha().slice(11, 16)} · zmena v kalendári**\n`;
  await DB.prepare("UPDATE jarvis_chats SET messages = ?1, updated_at = ?2 WHERE id = ?3")
    .bind(JSON.stringify([...(cerstva?.messages || []), { role: "assistant", text: nadpis + text }]), kedy, id).run();
  await zapisSnimkuDna(DB, den, teraz, kedy);
  await DB.prepare("INSERT INTO vzas_audit (id, at, actor, action, month, old_value, new_value) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), kedy, "app", "jarvis-zmena-dna", null, MODEL, JSON.stringify({ den, zmena, spotreba })).run();
  return { stav: "napisane", zmena, text };
}
