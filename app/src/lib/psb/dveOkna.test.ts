import { expect, it } from "bun:test";

import { POMER, dalsiaZastavka, pomerZPamati, pomerZTahu } from "./dveOkna";

it("ťah: kraj zbalí, stred drží čitateľnú šírku", () => {
  expect(pomerZTahu(0.05)).toBe(0);
  expect(pomerZTahu(0.2)).toBe(0.3);
  expect(pomerZTahu(0.5)).toBe(0.5);
  expect(pomerZTahu(0.8)).toBe(0.7);
  expect(pomerZTahu(0.95)).toBe(1);
});
it("šípky prejdú všetky zastávky a na kraji zostanú", () => {
  let p = 0; const cesta = [p];
  for (let i = 0; i < 5; i++) { p = dalsiaZastavka(p, 1); cesta.push(p); }
  expect(cesta).toEqual([0, 0.3, POMER, 0.7, 1, 1]);
  expect(dalsiaZastavka(0.62, -1)).toBe(POMER);
  expect(dalsiaZastavka(0, -1)).toBe(0);
});
it("pokazená pamäť dá východzí pomer", () => {
  expect(pomerZPamati(null)).toBe(POMER);
  expect(pomerZPamati("abc")).toBe(POMER);
  expect(pomerZPamati("0")).toBe(0);
});
