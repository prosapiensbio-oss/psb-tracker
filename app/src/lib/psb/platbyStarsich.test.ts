import { describe, expect, it } from "bun:test";

import { bezPlatiebStarsich, dlhyKlientov } from "./zaplatene";

// Tvar skutočného prípadu (1. 1. 2027), vymyslené mená.
const K = "Jana Vzorová";
const pl = (id: string, datum: string, suma: number) => ({ id, klient: K, datum, suma });
const ba = (id: string, platnostOd: string, cena: number) => ({ id, klient: K, nazov: "6h Předplatné", cena, platnostOd, zdroj: "rucne" });
const historia = [
  { klient: K, od: "2026-06-02", cena: 6990 },
  { klient: K, od: "2026-07-13", cena: 6990 },
  { klient: K, od: "2026-08-18", cena: 6990 },
];
const platby = [
  pl("jun", "2026-06-24", 6990), pl("jul", "2026-08-13", 6990), pl("aug", "2026-09-14", 6291),
  pl("sep", "2026-10-29", 6990), pl("okt", "2026-12-18", 6990),
];
const balicky = [ba("a", "2026-08-18", 6990), ba("s", "2026-09-24", 6990), ba("o", "2026-10-24", 6291)];
const beh = (bs: typeof balicky, ps = platby, h: typeof historia = historia) =>
  dlhyKlientov({ poplatky: [], platby: ps, balicky: bs, ptPlatby: [], ptHistoria: h, viazane: [{ balicekId: "s", platbaId: "sep" }] });

describe("platba za staršie členstvo neplatí novšie", () => {
  it("zaplatené balíčky nerobia falošnú platbu vopred", () => {
    const r = beh(balicky);
    expect(r.polozky).toEqual([]);
    expect(r.naDalsiZaplatene).toEqual([]);
  });

  it("ďalšie předplatné je dlh v plnej cene", () => {
    const r = beh([...balicky, ba("n", "2027-01-05", 6990)]);
    expect(r.polozky.map((x) => [x.den, x.doplatit])).toEqual([["2027-01-05", 6990]]);
  });

  it("keď zaň príde platba, dlh zmizne", () => {
    expect(beh([...balicky, ba("n", "2027-01-05", 6990)], [...platby, pl("jan", "2027-01-06", 6990)]).polozky).toEqual([]);
  });

  it("platba vopred na prvý balíček ostáva jemu, keď staršie členstvo má svoju", () => {
    const zive = bezPlatiebStarsich(
      [pl("m", "2026-05-27", 7790), pl("j", "2026-07-08", 7790), pl("a", "2026-08-23", 7790)],
      [ba("x", "2026-08-27", 7790)],
      [{ od: "2026-05-26", cena: 7790 }, { od: "2026-07-06", cena: 7790 }], []);
    expect(zive.map((p) => p.id)).toContain("a");
  });

  it("nesiahne na platbu s faktúrou, platbu od 1. 10. ani na členstvo zaplatené len v PTminderi", () => {
    const h = [{ od: "2026-08-03", cena: 6990 }];
    const b = [ba("x", "2026-09-10", 6990)];
    expect(bezPlatiebStarsich([pl("z", "2026-07-01", 100), pl("f", "2026-09-04", 6990)], b, h, [], new Set(["f"]))).toHaveLength(2);
    expect(bezPlatiebStarsich([pl("z", "2026-07-01", 100), pl("o", "2026-10-06", 6990)], b, h, [])).toHaveLength(2);
    expect(bezPlatiebStarsich([pl("z", "2026-07-01", 100), pl("s", "2026-09-04", 6990)], b, h, [{ datum: "2026-08-04", suma: 6990 }])).toHaveLength(2);
  });

  it("dve platby, ktoré sa na cenu zložia, patria staršiemu obe", () => {
    const zive = bezPlatiebStarsich([pl("z", "2026-07-01", 100), pl("1", "2026-09-04", 6290), pl("2", "2026-09-11", 700)],
      [ba("x", "2026-09-10", 6990)], [{ od: "2026-08-03", cena: 6990 }], []);
    expect(zive.map((p) => p.id)).toEqual(["z"]);
  });
});
