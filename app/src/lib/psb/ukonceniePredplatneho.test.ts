import { describe, expect, test } from "bun:test";
import { jeUkonceny } from "./ukoncenieBalicka";
import { mesiacZavazku, poplatokUkoncenia, poznamkaUkonceniaPredplatneho } from "./ukonceniePredplatneho";

describe("predčasné ukončenie předplatného (zmluva 6M čl. 4.9)", () => {
  const rad = [
    { od: "2026-07-03", do: "2026-08-02" },
    { od: "2026-08-05", do: "2026-09-04" },
    { od: "2026-09-10", do: "2026-10-09" },
  ];
  test("mesiac záväzku: rad s medzerami do mesiaca je jeden záväzok; po prestávke začína znova", () => {
    expect(mesiacZavazku(rad, "2026-09-10")).toBe(3);
    expect(mesiacZavazku([...rad, { od: "2027-01-10", do: "2027-02-09" }], "2027-01-10")).toBe(1);
    expect(mesiacZavazku([], "2026-11-01")).toBe(1);
  });
  test("poplatok 30 % z mesiacov, ktoré do konca záväzku ostávajú", () => {
    expect(poplatokUkoncenia({ mesiac: 3, cenaMesiaca: 6990 })).toEqual({ zostavaMesiacov: 3, hodnota: 20970, poplatok: 6291 });
    expect(poplatokUkoncenia({ mesiac: 6, cenaMesiaca: 6990 }).poplatok).toBe(0);
  });
  test("poznámka sa číta ako ukončené", () => {
    const p = poznamkaUkonceniaPredplatneho({ den: "2026-11-30", mesiac: 3, poplatok: 6291 });
    expect(p).toBe("ukončené 30. 11. 2026 predčasne v 3. mesiaci zo 6 — poplatok 6 291 Kč (30 %, čl. 4.9)");
    expect(jeUkonceny({ poznamka: p })).toBe(true);
    expect(poznamkaUkonceniaPredplatneho({ den: "2026-11-30", mesiac: 3, poplatok: 0, prevodNa: "Jan Kral", prevedeneHodin: 4 })).toContain("4 h prevedené na Jan Kral");
  });
});
