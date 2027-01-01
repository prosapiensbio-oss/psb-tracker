import { describe, expect, it } from "bun:test";

import { prijemcoviaVinsa, rokVinsa, textVinsa } from "./novorocnaSms";
import { dlzkaSpravy } from "./sms";

/** `po[i]` = počet tréningov v mesiaci i+1. */
const klient = (name: string, po: number[], rok = 2026) => ({
  name,
  sessions: po.flatMap((n, i) => Array.from({ length: n }, (_, d) => ({ date: `${rok}-${String(i + 1).padStart(2, "0")}-${String(28 - d).padStart(2, "0")}T00:00:00.000Z` }))),
});
const mapa = (...k: ReturnType<typeof klient>[]) => Object.fromEntries(k.map((x) => [x.name, x]));
const KAZDY = [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3];

describe("novoročná SMS", () => {
  it("každý mesiac, najsilnejší mesiac, zhoda mesiacov a vinš bez čísla", () => {
    const c = mapa(klient("Peter Gažo", KAZDY), klient("Lukas Hanus", [0, 0, 5, 9, 4, 3, 0, 0, 0, 0, 0, 2]),
      klient("Dan Kouřil", [0, 7, 7, 3, 0, 0, 0, 0, 0, 0, 0, 4]), klient("Linda Muth", [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 4, 3]));
    expect(textVinsa(c, "Peter Gažo", 2026)).toContain("mas u nas 25 treninku a ani jeden mesic bez treninku.");
    expect(textVinsa(c, "Lukas Hanus", 2026)).toContain("23 treninku, nejvic v dubnu (9).");
    expect(textVinsa(c, "Dan Kouřil", 2026)).toContain("mas u nas 21 treninku. Diky");
    expect(textVinsa(c, "Linda Muth", 2026)).toBe("Ahoj Lindo, prejeme ti krasny novy rok, hodne zdravi a radosti z pohybu. Diky, ze jsi s nami. Jerry a Terezka");
  });

  it("mama dostane jednu správu so súčtom, deti žiadnu", () => {
    const c = mapa(klient("Lenka Prinosilova", KAZDY), klient("Maty Přínosil", KAZDY), klient("Anetka Přinosilová", KAZDY));
    expect(prijemcoviaVinsa(c, 2026)).toEqual(["Lenka Prinosilova"]);
    expect(textVinsa(c, "Lenka Prinosilova", 2026)).toContain("Ahoj Lenko, ty, Maty a Anetka mate za rok 2026 u nas dohromady 75 treninku.");
  });

  it("ráta len daný rok a vynechá toho, kto od 15. 11. netrénoval", () => {
    const c = mapa(klient("Peter Gažo", KAZDY), klient("Jan Kral", [9, 9, 9]), klient("Eva Nová", KAZDY, 2025));
    expect(prijemcoviaVinsa(c, 2026)).toEqual(["Peter Gažo"]);
  });

  it("každý variant je jedna správa bez diakritiky aj s dlhým menom", () => {
    const c = mapa(klient("Maximilián Šťastný", KAZDY), klient("Bartoloměj Nový", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 20, 3]), klient("Svatopluk Malý", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]),
      klient("Lenka Prinosilova", KAZDY.map((n) => n * 5)), klient("Maty Přínosil", KAZDY), klient("Anetka Přinosilová", KAZDY));
    for (const m of prijemcoviaVinsa(c, 2026)) {
      const d = dlzkaSpravy(textVinsa(c, m, 2026));
      expect({ m, unicode: d.unicode, sprav: d.sprav }).toEqual({ m, unicode: false, sprav: 1 });
    }
  });

  it("ponúka sa len okolo Nového roka", () => {
    expect([rokVinsa("2026-12-14"), rokVinsa("2026-12-20"), rokVinsa("2027-01-01"), rokVinsa("2027-02-01")]).toEqual([null, 2026, 2026, null]);
  });
});
