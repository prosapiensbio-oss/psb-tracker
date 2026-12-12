import type { D1Database } from "@cloudflare/workers-types";

import { emailPodlaId } from "./email.server";
import type { EmailRiadok } from "./email.server";
import { normMeno } from "./emailTriedenie";
import { mailyPreJarvisa } from "./jarvisMail";
import type { NasaOdpoved } from "./jarvisMail";

type Tela = (DB: D1Database, riadky: { uid: number; validity: string }[], maxZnakov?: number) => Promise<Map<number, { text: string }>>;

/**
 * Nástroj `citaj_mail`: id konkrétnych mailov, alebo `kto` (meno, adresa, kus
 * predmetu), alebo nič = najnovšie nevybavené. Len číta — mail neoznačí ako
 * prečítaný, aby z karty Email nezmizol ako nový, kým ho nevidel človek.
 */
export async function citajMail(DB: D1Database, input: Record<string, unknown>, tela: Tela): Promise<string> {
  const pocet = Math.min(5, Math.max(1, Math.round(Number(input.pocet) || 3)));
  const ids = (Array.isArray(input.ids) ? input.ids : []).map((x) => String(x)).filter(Boolean).slice(0, 5);
  const kto = String(input.kto || "").trim();
  let riadky: EmailRiadok[] = [];
  if (ids.length) {
    riadky = (await Promise.all(ids.map((id) => emailPodlaId(DB, id)))).filter((x): x is EmailRiadok => !!x && x.stav !== "odstranene");
    if (!riadky.length) return "Mail s týmto id v Kokpite nie je. Nájdi ho podľa mena cez `kto`.";
  } else {
    // Diakritiku SQLite nezloží, preto sa porovnáva tu; 400 hlavičiek je málo.
    const r = await DB.prepare(
      `SELECT id, od_meno, od_mail, predmet, klient FROM email_spravy
        WHERE stav <> 'odstranene' ${kto ? "" : "AND stav <> 'vybavene' AND kategoria <> 'ostatne'"} ORDER BY datum DESC LIMIT 400`,
    ).all<{ id: string; od_meno: string; od_mail: string; predmet: string; klient: string | null }>();
    const slova = normMeno(kto).split(" ").filter(Boolean);
    const sedi = (r.results || []).filter((x) => {
      if (!kto) return true;
      if (kto.includes("@")) return x.od_mail.toLowerCase().includes(kto.toLowerCase());
      const v = normMeno(`${x.od_meno} ${x.klient || ""} ${x.od_mail} ${x.predmet}`);
      return slova.length > 0 && slova.every((s) => v.includes(s));
    });
    if (!sedi.length) return kto ? `Od „${kto}“ v Kokpite žiadny mail nie je. Keď mal prísť pred chvíľou, schránka sa dá načítať v karte Email.` : "Žiadny nevybavený mail.";
    riadky = (await Promise.all(sedi.slice(0, pocet).map((x) => emailPodlaId(DB, x.id)))).filter((x): x is EmailRiadok => !!x);
  }
  let texty: Map<number, { text: string }>;
  try { texty = await tela(DB, riadky, 12000); } catch (e) {
    return `Schránka neodpovedala: ${String((e as Error)?.message || e).slice(0, 200)}. Server občas odmietne aj správne heslo — o chvíľu to skús znova. Obsah mailu si nedomýšľaj.`;
  }
  const adresy = [...new Set(riadky.flatMap((x) => [x.odMail, x.odpovedatMail]).filter(Boolean))];
  const nase = adresy.length
    ? ((await DB.prepare(
      `SELECT kedy, komu, predmet, text, kto FROM email_odoslane WHERE komu IN (${adresy.map(() => "?").join(",")}) ORDER BY kedy DESC LIMIT 4`,
    ).bind(...adresy).all<NasaOdpoved>()).results || [])
    : [];
  return mailyPreJarvisa(riadky.map((x) => ({ ...x, text: texty.get(x.uid)?.text ?? null })), nase);
}
