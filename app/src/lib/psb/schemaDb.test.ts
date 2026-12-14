import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SCHEMA_DB } from "./schemaDb";

/**
 * Každá tabuľka z migrácií musí byť v Jarvisovej schéme.
 *
 * SCHEMA_DB je ručná kópia a 14. 12. 2026 v nej chýbalo 10 zo 113 tabuliek
 * (naučení platitelia, „nie je klient“, stav kalendárov, odoslané push…).
 * Jarvis o nich nevedel, takže na otázku povedal „nevidím“ alebo hádal.
 * Nová migrácia s tabuľkou bez riadku v schéme odteraz zhodí testy.
 */
const VYNIMKY: Record<string, string> = {
  jarvis_dokument_casti: "kúsky base64 vloženého PDF — obsah dokumentu Jarvis dostáva inou cestou",
  napad_obrazky: "obrázky ako data URI, nič na čítanie",
  login_pokusy: "počítadlo neúspešných prihlásení, bezpečnosť — v dopyte je zatienená",
  kal_mapovanie_nove: "dočasná tabuľka migrácie, premenovaná na kal_mapovanie",
  mail_kontakty: "zrušená tabuľka (DROP TABLE)",
  d1_migrations: "technická tabuľka wranglera",
};

function tabulkyZMigracii(): string[] {
  const dir = join(import.meta.dir, "../../../migrations");
  const mena = new Set<string>();
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(dir, f), "utf8").replace(/--[^\n]*/g, "");
    for (const m of sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?["`]?([a-z_0-9]+)/gi)) mena.add(m[1].toLowerCase());
  }
  return [...mena].sort();
}

describe("Jarvisova schéma", () => {
  test("každá tabuľka z migrácií je v SCHEMA_DB alebo vo výnimkách s dôvodom", () => {
    const chyba = tabulkyZMigracii().filter((t) => !VYNIMKY[t] && !new RegExp(`\\b${t}\\b`).test(SCHEMA_DB));
    expect(chyba).toEqual([]);
  });
  test("migrácie sa naozaj čítajú", () => {
    expect(tabulkyZMigracii().length).toBeGreaterThan(100);
  });
});
