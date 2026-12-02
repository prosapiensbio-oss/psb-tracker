import { describe, expect, it } from "bun:test";
import { platbyBezBalicka } from "./platbyBezBalicka";

const B = (cena: number, od: string) => ({ klient: "Jana Nová", cena, platnostOd: od, zdroj: "rucne", zruseneAt: null, nazov: "6h Balíček" });
const P = (suma: number, datum: string, ine = {}) => ({ klient: "Jana Nova", id: datum, suma, datum, zruseneAt: null, vopred: false, sposob: "banka", ...ine });

describe("platba bez balíčka", () => {
  it("platba bez balíčka sa ohlási až po 14 dňoch", () => {
    expect(platbyBezBalicka([], [P(6590, "2026-12-02")], "2026-12-10")).toEqual([]);
    expect(platbyBezBalicka([], [P(6590, "2026-12-02")], "2026-12-17")).toEqual([{ klient: "Jana Nova", suma: 6590, datum: "2026-12-02" }]);
  });
  it("platba s balíčkom mlčí, aj keď zaplatí starý dlh z novembra", () => {
    expect(platbyBezBalicka([B(7790, "2026-12-05")], [P(7790, "2026-12-02")], "2027-01-10")).toEqual([]);
    expect(platbyBezBalicka([B(7790, "2026-11-10")], [P(7790, "2026-12-02")], "2027-01-10")).toEqual([]);
  });
  it("preplatok nad cenu po zľave sa ohlási", () => {
    expect(platbyBezBalicka([B(6291, "2026-12-01")], [P(6990, "2026-12-03")], "2027-01-10")[0]?.suma).toBe(699);
  });
  it("prebytok spred 1. 12. sa nehlási", () => {
    expect(platbyBezBalicka([B(7790, "2026-11-10"), B(7790, "2026-12-10")], [P(8890, "2026-11-12"), P(7790, "2026-12-11")], "2027-01-10")).toEqual([]);
  });
  it("bitcoin v tolerancii kurzu mlčí", () => {
    expect(platbyBezBalicka([B(8460, "2026-12-05")], [P(8800, "2026-12-06", { sposob: "bitcoin" })], "2027-01-10")).toEqual([]);
  });
});
