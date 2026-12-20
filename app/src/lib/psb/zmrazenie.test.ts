import { describe, expect, test } from "bun:test";
import { chybaZmrazenia, poznamkaZmrazenia, posunDniZmrazenia } from "./zmrazenie";

// Skutočné obdobia 30. 11. 2026.
const vankova = { platnostOd: "2026-10-24", platnostDo: "2026-11-23" };
const podolova = { platnostOd: "2026-10-30", platnostDo: "2026-11-26" };

describe("predĺženie členstva (freeze)", () => {
  test("zranenie o 2 týždne: nový koniec a poznámka", () => {
    expect(chybaZmrazenia({ ...vankova, dni: 14, dovod: "zranenie" })).toBeNull();
    expect(posunDniZmrazenia(vankova.platnostDo, 14)).toBe("2026-12-07");
    expect(poznamkaZmrazenia(14, "zranenie", "2026-11-30", vankova.platnostDo)).toBe("predĺžené o 2 týždne (zranenie) 30. 11. — pôvodne do 23. 11.");
  });
  test("najviac 8 týždňov; dovolenka najviac 7 dní a len raz", () => {
    expect(chybaZmrazenia({ ...vankova, dni: 56, dovod: "choroba" })).toBeNull();
    expect(chybaZmrazenia({ ...vankova, dni: 57, dovod: "choroba" })).toContain("8 týždňov");
    expect(chybaZmrazenia({ ...vankova, dni: 8, dovod: "dovolenka" })).toContain("7 dní");
    expect(chybaZmrazenia({ ...vankova, dni: 7, dovod: "dovolenka", uzMalDovolenku: true })).toContain("raz za spoluprácu");
  });
  test("ďalšie obdobie, ktoré už beží, sa neprekryje (Podolová od 29. 11.)", () => {
    const e = chybaZmrazenia({ ...podolova, dni: 14, dovod: "zranenie", neskorsie: [{ nazov: "6h Předplatné online", od: "2026-11-29" }] });
    expect(e).toContain("Od 29. 11. už beží ďalšie obdobie");
  });
  test("bez konca platnosti a zrušený sa nepredlžuje", () => {
    expect(chybaZmrazenia({ platnostOd: "2026-10-23", platnostDo: null, dni: 14, dovod: "zranenie" })).toContain("nemá koniec");
    expect(chybaZmrazenia({ ...vankova, dni: 14, dovod: "zranenie", zrusene: true })).toContain("zrušený");
  });
  test("zatvorené štúdio: 12 dní bez stropu dovolenky a bez „raz za spoluprácu“", () => {
    expect(chybaZmrazenia({ ...vankova, dni: 12, dovod: "zatvorené štúdio", uzMalDovolenku: true })).toBeNull();
    expect(chybaZmrazenia({ ...vankova, dni: 32, dovod: "zatvorené štúdio" })).toContain("31 dní");
    expect(poznamkaZmrazenia(12, "zatvorené štúdio", "2026-12-20", "2026-12-28")).toBe("predĺžené o 12 dní (zatvorené štúdio) 20. 12. — pôvodne do 28. 12.");
  });
});
