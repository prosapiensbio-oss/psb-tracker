import { describe, expect, it } from "bun:test";
import { uzJeV, zhodaZoZapisanych } from "./fioZhoda";

const api = (id: string, datum: string, suma: number, protistrana = "") => ({ id, datum, suma, protistrana });

describe("uzJeV — čo z banky už máme", () => {
  it("dvaja klienti s rovnakou sumou v jeden deň: druhý sa nestratí (Martinek, 20. 12. 2026)", () => {
    const db = [{ dedup_key: "fio:1", date: "2026-12-20", amount_czk: 6990, typ: "Příjem převodem uvnitř banky" }];
    const kral = api("1", "2026-12-20", 6990, "FSH Devices s.r.o.");
    const martinek = api("2", "2026-12-20", 6990, "MARTINEK ROBIN");
    for (const poradie of [[kral, martinek], [martinek, kral]]) {
      const e = zhodaZoZapisanych(db);
      expect(poradie.filter((r) => !uzJeV(e, r))).toEqual([martinek]);
    }
  });

  it("hotovosť zo zošita nezhltne bankový pohyb s tou istou sumou (15. 12. 2026)", () => {
    const e = zhodaZoZapisanych([{ dedup_key: "2026-12-15|-2000|Jarek", date: "2026-12-15", amount_czk: -2000, typ: "hotovosť" }]);
    expect(uzJeV(e, api("3", "2026-12-15", -2000, "2323438014/3030"))).toBe(false);
  });

  it("riadok z CSV bez ID sa spáruje po kusoch", () => {
    const e = zhodaZoZapisanych([
      { dedup_key: "2026-09-01|-1500|Jerry vyplata", date: "2026-09-01", amount_czk: -1500, typ: "Bezhotovostní platba" },
      { dedup_key: "2026-09-01|-1500|Jerry vyplata#2", date: "2026-09-01", amount_czk: -1500, typ: "Bezhotovostní platba" },
    ]);
    const tri = ["4", "5", "6"].map((id) => uzJeV(e, api(id, "2026-09-01", -1500, "Jerry vyplata")));
    expect(tri).toEqual([true, true, false]);
  });
});
