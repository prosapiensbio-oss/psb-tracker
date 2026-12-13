import { describe, expect, it } from "bun:test";

import { prenosSoStropom } from "./prenosHodin";

describe("prenos hodín do ďalšieho balíčka", () => {
  it("Jan Kral: odklikol 2 h, po poslednom tréningu zostala 1 h", () => {
    expect(prenosSoStropom(2, 1)).toEqual({ prenesene: 1, zrezane: 1 });
  });
  it("keď zostalo dosť, prenesie sa odkliknuté", () => {
    expect(prenosSoStropom(2, 3)).toEqual({ prenesene: 2, zrezane: 0 });
  });
  it("všetko minul — nič sa neprenesie", () => {
    expect(prenosSoStropom(2, 0)).toEqual({ prenesene: 0, zrezane: 2 });
    expect(prenosSoStropom(1, -1)).toEqual({ prenesene: 0, zrezane: 1 });
  });
  it("zvyšok nepoznáme — platí odkliknuté", () => {
    expect(prenosSoStropom(2, null)).toEqual({ prenesene: 2, zrezane: 0 });
  });
});
