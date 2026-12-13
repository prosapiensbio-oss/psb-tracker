import { describe, expect, test } from "bun:test";
import { jePlatneIco, udajeZAres } from "./ares";

describe("ares", () => {
  test("Heidelberg z ostrej odpovede", () => {
    const u = udajeZAres({ ico: "06025811", obchodniJmeno: "Heidelberg Materials Digital Hub Brno, s.r.o.", dic: "CZ06025811",
      sidlo: { nazevUlice: "Škrobárenská", cisloDomovni: 511, cisloOrientacni: 3, psc: 61700, nazevObce: "Brno", nazevStatu: "Česká republika" } });
    expect(u).toEqual({ firma: "Heidelberg Materials Digital Hub Brno, s.r.o.", ico: "06025811", dic: "CZ06025811", ulica: "Škrobárenská 511/3", psc: "617 00", mesto: "Brno", stat: "Česká republika" });
  });
  test("obec bez ulíc a bez DIČ", () => {
    const u = udajeZAres({ ico: "1", obchodniJmeno: "X  s.r.o.", sidlo: { nazevCastiObce: "Lelekovice", cisloDomovni: 12, psc: 66431, nazevObce: "Lelekovice" } });
    expect(u?.ulica).toBe("Lelekovice 12");
    expect(u?.firma).toBe("X s.r.o.");
    expect(u?.dic).toBe("");
  });
  test("chyba registra = nič", () => {
    expect(udajeZAres({ kod: "NENALEZENO" } as never)).toBeNull();
  });
  test("kontrolná číslica", () => {
    expect(jePlatneIco("06025811")).toBe(true);
    expect(jePlatneIco("19126841")).toBe(true);
    expect(jePlatneIco("06025812")).toBe(false);
    expect(jePlatneIco("123")).toBe(false);
  });
});
