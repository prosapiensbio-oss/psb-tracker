import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";

import { GSC_ZAPIS, gscHranica } from "./google";

const DNES = new Date("2027-01-02T04:35:00Z");

function po(mesiac: string, predtym: [number, number] | null, nove: [number, number]) {
  const db = new Database(":memory:");
  db.run("CREATE TABLE gsc_mesiace (mesiac TEXT PRIMARY KEY, kliky INTEGER, zobrazenia INTEGER, updated_at TEXT)");
  const zapis = (k: number, z: number) => db.query(GSC_ZAPIS).run(mesiac, k, z, "t", gscHranica(DNES));
  if (predtym) zapis(...predtym);
  zapis(...nove);
  const r = db.query("SELECT kliky, zobrazenia FROM gsc_mesiace").get() as { kliky: number; zobrazenia: number };
  return [r.kliky, r.zobrazenia];
}

describe("zápis mesiaca zo Search Console", () => {
  it("torzo z kraja okna Googlu neprepíše celý mesiac", () => {
    // Skutočný prípad: z augusta 2025 (96 klikov) ostalo 2. 1. 2027 v tabuľke 46.
    expect(po("2025-08", [96, 3092], [46, 1199])).toEqual([96, 3092]);
  });
  it("starý mesiac sa smie doplniť na vyššie číslo", () => {
    expect(po("2025-08", [46, 1199], [96, 3092])).toEqual([96, 3092]);
  });
  it("mesiac, ktorý v tabuľke nie je, sa zapíše", () => {
    expect(po("2025-08", null, [46, 1199])).toEqual([46, 1199]);
  });
  it("posledné tri mesiace sa prepíšu aj nadol", () => {
    expect(gscHranica(DNES)).toBe("2026-11");
    expect(po("2026-11", [185, 10410], [184, 10400])).toEqual([184, 10400]);
    expect(po("2026-10", [225, 9733], [224, 9700])).toEqual([225, 9733]);
  });
});
