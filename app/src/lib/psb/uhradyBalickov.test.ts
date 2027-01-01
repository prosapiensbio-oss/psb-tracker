import { describe, expect, it } from "bun:test";
import { suhrnUhrad, vetaCakania } from "./uhradyBalickov";
import { dlhyKlientov } from "./zaplatene";

const u = (klient: string, od: string, zaplatene: string, cena = 7790) => ({ klient, od, zaplatene, cena });

describe("ako dlho klienti platia", () => {
  it("vopred je 0 dní, úvodný a posunuté staré platby sa nerátajú", () => {
    expect(suhrnUhrad([u("A", "2026-11-10", "2026-11-05"), u("B", "2026-11-10", "2026-11-20"), u("C", "2026-11-10", "2026-11-30", 1100), u("D", "2026-11-20", "2026-06-04")]))
      .toEqual({ pocet: 2, priemer: 5, vcas: 1, priemerNeskorych: 10, najdlhsie: 10 });
    expect(suhrnUhrad([])).toBeNull();
  });
  it("čaká dlhšie než zvyčajne", () => {
    const xs = [u("Nada", "2026-10-21", "2026-10-28")];
    expect(vetaCakania(xs, "Nada", "2026-12-29", "2027-01-01")).toEqual({ text: "čaká 3 dni, minule platba po 7 dňoch", dlhsie: false });
    expect(vetaCakania(xs, "Nada", "2026-12-20", "2027-01-01").dlhsie).toBe(true);
    expect(vetaCakania(xs, "Iny", "2026-12-20", "2027-01-01")).toEqual({ text: "čaká 12 dní", dlhsie: false });
  });
  it("deň úhrady je deň platby, ktorá balíček dorovnala", () => {
    const r = dlhyKlientov({
      poplatky: [], ptPlatby: [], ptHistoria: [],
      balicky: [{ id: "1", klient: "A", nazov: "6h", cena: 7790, platnostOd: "2026-11-01", zdroj: "rucne" }, { id: "2", klient: "A", nazov: "6h", cena: 7790, platnostOd: "2026-12-10", zdroj: "rucne" }],
      platby: [{ id: "a", klient: "A", datum: "2026-11-03", suma: 3000 }, { id: "b", klient: "A", datum: "2026-11-15", suma: 4790 }],
    });
    expect(r.uhrady).toEqual([{ klient: "A", od: "2026-11-01", zaplatene: "2026-11-15", cena: 7790 }]);
    expect(r.polozky.map((p) => p.den)).toEqual(["2026-12-10"]);
  });
});
