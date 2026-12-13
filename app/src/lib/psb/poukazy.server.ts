import type { D1Database } from "@cloudflare/workers-types";
import { citajPoukazy, KLUC_POUKAZOV, stavPoukazov, type Poukaz, type PoukazSoStavom } from "./poukazy";

export async function nacitajPoukazyZoznam(DB: D1Database): Promise<Poukaz[]> {
  const r = await DB.prepare("SELECT value FROM vzas_settings WHERE key = ?1").bind(KLUC_POUKAZOV).first<{ value: string }>();
  return citajPoukazy(r?.value);
}

/** Poukazy so stavom — suma zaplateného sa číta z `platby` (klient `Poukaz P-…`). */
export async function nacitajPoukazy(DB: D1Database): Promise<PoukazSoStavom[]> {
  const zoznam = await nacitajPoukazyZoznam(DB);
  if (!zoznam.length) return [];
  const platby = ((await DB.prepare("SELECT klient, suma_czk, zrusene_at FROM platby WHERE klient LIKE 'Poukaz P-%'").all()).results || []) as
    { klient: string; suma_czk: number; zrusene_at: string | null }[];
  return stavPoukazov(zoznam, platby.map((p) => ({ klient: p.klient, suma: Number(p.suma_czk) || 0, zruseneAt: p.zrusene_at })));
}

export async function ulozPoukazy(DB: D1Database, zoznam: Poukaz[]): Promise<void> {
  await DB.prepare("INSERT INTO vzas_settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(KLUC_POUKAZOV, JSON.stringify(zoznam), new Date().toISOString()).run();
}
