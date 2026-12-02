import { describe, expect, it } from "bun:test";
import { vynosHodiny } from "./vynosHodiny";
const b = (ine = {}) => ({ klient: "A B", nazov: "6h Balíček", hodiny: 6, platnostOd: "2026-11-01", platnostDo: null, cena: 7790, ...ine });
const V = (x: any[], n = new Set<string>(), z = new Set<string>()) => vynosHodiny(x, "A B", n, z);
describe("výnos na hodinu", () => {
  it("zľava ho zníži, prenos a doplnenie nie", () => {
    expect(V([b()])).toBeCloseTo(7790 / 6);
    expect(V([b({ cena: 7011 })])).toBeCloseTo(7011 / 6);
    expect(V([b({ hodiny: 8, prenesene: 2 }), b({ nazov: "Doplnenie členstva", hodiny: 3, cena: 0 })])).toBeCloseTo(7790 / 6);
  });
  it("zdarma ho zníži, nezaplatený a úvodný sa nerátajú", () => {
    expect(V([b()], new Set(), new Set(["a b|2026-11-09"]))).toBeCloseTo(7790 / 7);
    expect(V([b()], new Set(["a b|2026-11-01"]))).toBeNull();
    expect(V([b({ nazov: "Úvodní trénink", hodiny: 1, cena: 1100 })])).toBeNull();
  });
});
