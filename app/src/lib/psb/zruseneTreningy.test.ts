import { describe, expect, it } from "bun:test";
import { jeZrusenyTrening, zruseneMesacne, zruseneZaMesiac } from "./zruseneTreningy";

describe("zrušené tréningy za mesiac", () => {
  it("presun, chyba v zápise a starý záznam nie sú zrušenie; bez dôvodu áno", () => {
    expect(jeZrusenyTrening("presunuli sme na st 2. 12. o 08:00")).toBe(false);
    expect(jeZrusenyTrening("chyba v zápise")).toBe(false);
    expect(jeZrusenyTrening("Starý záznam (pred 1. 10.): presun alebo zrušenie…")).toBe(false);
    expect(jeZrusenyTrening("práca")).toBe(true);
    expect(jeZrusenyTrening("sviatok")).toBe(true);
    expect(jeZrusenyTrening(null)).toBe(true);
  });
  it("mesiac podľa pôvodného termínu, dvojité ohlásenie raz, júl sa nesleduje", () => {
    const m = zruseneMesacne([
      { pred: "2026-12-03T10:00", uid: "a", poznamka: "choroba" },
      { pred: "2026-12-03T10:00", uid: "a", poznamka: "choroba" },
      { pred: "2026-12-03T11:00", uid: "b", poznamka: "presunuli sme" },
      { pred: "2026-11-28T09:00", uid: "c", poznamka: null },
      { pred: "2026-07-31T09:00", uid: "d", poznamka: "práca" },
    ]);
    expect(m).toEqual({ "2026-12": 1, "2026-11": 1 });
  });
  it("pred augustom 2026 údaj neexistuje, v sledovanom mesiaci bez zrušení je nula", () => {
    expect(zruseneZaMesiac({ "2026-11": 4 }, "2026-11")).toBe(4);
    expect(zruseneZaMesiac({ "2026-11": 4 }, "2026-10")).toBe(0);
    expect(zruseneZaMesiac({ "2026-11": 4 }, "2026-07")).toBeUndefined();
    expect(zruseneZaMesiac(undefined, "2026-11")).toBeUndefined();
  });
});

import { postavReport, type MesiacReportu } from "./mesacnyReport";
import { postavPrezentaciuA, type SlajdOtazka } from "./prezentacia";

describe("zrušené tréningy v reporte a prezentácii (4. 12. 2026)", () => {
  const m = (mm: string, o: Partial<MesiacReportu> = {}): MesiacReportu => ({ m: mm, hodiny: 200, aktivni: 55, novi: 5, dopyty: 6, prijmy: 200000, naklady: 150000, zisk: 50000, ...o });
  // Pred augustom sa zrušenia nesledovali — do priemeru ide len august až október.
  const mesiace = [m("2026-05"), m("2026-06"), m("2026-07"), m("2026-08", { zrusene: 59 }), m("2026-09", { zrusene: 74 }), m("2026-10", { zrusene: 39 }), m("2026-11", { zrusene: 46 })];
  const extra = { odmlcani: 0, zositChyba: false };
  it("riadok hneď pod hodinami, priemer len zo sledovaných mesiacov, menej je lepšie", () => {
    const r = postavReport(mesiace, "2026-11", "mesiac", extra);
    const d = r.otazky.find((o) => o.id === "praca")!.detail;
    expect(d[1]).toMatchObject({ metrika: "Zrušené tréningy", hodnota: "46", priemer: "57", smer: "dole", dobre: true });
  });
  it("je na slajde práce v prezentácii", () => {
    const s = postavPrezentaciuA(postavReport(mesiace, "2026-11", "mesiac", extra));
    const praca = s.find((x) => x.druh === "otazka" && (x as SlajdOtazka).id === "praca") as SlajdOtazka;
    expect(praca.detail.map((x) => x.metrika)).toContain("Zrušené tréningy");
  });
  it("kvartál sčíta mesiace", () => {
    const r = postavReport([...mesiace, m("2026-12", { zrusene: 10 })], "2026-12", "kvartal", extra);
    expect(r.otazky.find((o) => o.id === "praca")!.detail.find((x) => x.metrika === "Zrušené tréningy")?.hodnota).toBe("95");
  });
});
