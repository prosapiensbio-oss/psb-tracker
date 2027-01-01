// Kedy sa appka začne pýtať na mesačnú uzávierku.
//
// Jerry, 1. 1. 2027: „nech sa pri uzávierke na nový mesiac pýta od 1. dňa
// v mesiaci." Nahradilo to prvý víkend z 1. 9. 2026.
import { describe, expect, it } from "bun:test";

import { ritualy } from "./rituals";

describe("mesačná uzávierka v registri", () => {
  const mesacny = (dnes: Date) => ritualy(dnes, {}, {}, { chybaju: [] }).find((r) => r.druh === "mesiac");

  it("1. januára 2027 (piatok) sa pýta na december — Jerryho, Terezky aj na hotovosť", () => {
    const r = ritualy(new Date("2027-01-01T09:00:00Z"), {}, {}, { chybaju: [] }).filter((x) => x.druh === "mesiac");
    expect(r.map((x) => [x.id, x.splatne])).toEqual([["mesiac-2026-12", true], ["mesiac-2026-12-terezka", true], ["hotovost-2026-12", true]]);
  });

  it("posledný deň mesiaca sa na bežiaci mesiac ešte nepýta", () => {
    expect(mesacny(new Date("2026-12-31T09:00:00Z"))?.id).toBe("mesiac-2026-11");
  });

  it("po víkende NEZHASÍNA — kým nie je zapísané, pýta sa ďalej", () => {
    // Toto je staršia lekcia: 4. 8. 2026 odznak zmizol, hoci júl bol prázdny.
    expect(mesacny(new Date("2026-09-20T09:00:00Z"))?.splatne).toBe(true);
    expect(mesacny(new Date("2026-09-30T09:00:00Z"))?.splatne).toBe(true);
  });

  it("zapísaný mesiac sa nepýta ani po víkende", () => {
    const zapisane = { "2026-08": { note: "hotovo" } };
    const r = ritualy(new Date("2026-09-10T09:00:00Z"), {}, zapisane, { chybaju: [] }).find((x) => x.druh === "mesiac");
    expect(r?.splatne).toBe(false);
    expect(r?.hotove).toBe(true);
  });
});

// Jerry, 1. 9. 2026: „napísalo mi, že nie je zapísaná únava za minulý týždeň —
// ale je zapísaná." Nebola to chyba pravidla: `weeks` bolo ešte prázdne, lebo
// panel sa otvoril skôr, než dobehol fetch.
describe("kým dáta nedobehli, pripomienka mlčí", () => {
  const DNES = new Date("2026-09-01T19:00:00Z");
  // presne to, čo v ten deň stálo v databáze
  const SKUTOCNOST = {
    "2026-08-24": { jerry_score: "7", terezka_score: "4" },
  } as Record<string, Record<string, string>>;

  it("s načítanými dátami je minulý týždeň HOTOVÝ, nie chýbajúci", () => {
    const r = ritualy(DNES, SKUTOCNOST, {}, { chybaju: [] }, { nacitane: true })
      .filter((x) => x.id.startsWith("tyzden-2026-08-24"));
    expect(r.length).toBe(2);
    expect(r.every((x) => x.hotove && !x.splatne)).toBe(true);
  });

  it("s NENAČÍTANÝMI dátami nič nevyskočí — z prázdna sa netvrdí „chýba“", () => {
    const r = ritualy(DNES, {}, {}, { chybaju: [] }, { nacitane: false });
    expect(r.filter((x) => x.druh === "tyzden").some((x) => x.splatne)).toBe(false);
    expect(r.filter((x) => x.druh === "mesiac").some((x) => x.splatne)).toBe(false);
  });

  it("prázdne dáta OZNAČENÉ ako načítané sa hlásia — vtedy je to pravda", () => {
    const r = ritualy(new Date("2026-09-05T09:00:00Z"), {}, {}, { chybaju: [] }, { nacitane: true });
    expect(r.filter((x) => x.druh === "mesiac").some((x) => x.splatne)).toBe(true);
  });
});

describe("pripomienka na stav hotovosti", () => {
  const hotovost = (dnes: Date, stavDatum?: string) =>
    ritualy(dnes, {}, {}, { chybaju: [] }, { nacitane: true, stavDatum }).find((r) => r.id.startsWith("hotovost-"));

  it("bez zapísaného stavu sa v okne uzávierky pýta (a patrí Jerrymu)", () => {
    const r = hotovost(new Date("2026-09-06T09:00:00Z"));
    expect(r?.splatne).toBe(true);
    expect(r?.trener).toBe("Jerry");
  });

  it("stav zo stredu uzatváraného mesiaca NESTAČÍ — pýta sa ďalej", () => {
    // zatvára sa august (mk 2026-08); stav z 8. 8. je spred uzávierky
    expect(hotovost(new Date("2026-09-06T09:00:00Z"), "2026-08-08")?.splatne).toBe(true);
  });

  it("stav zapísaný v septembri (po konci augusta) = hotové, nepýta sa", () => {
    const r = hotovost(new Date("2026-09-06T09:00:00Z"), "2026-09-06");
    expect(r?.splatne).toBe(false);
    expect(r?.hotove).toBe(true);
  });
});

// Otázky mesiaca má každý svoje (`stalo__jerry`, `stalo__terezka`). Jedna
// spoločná pripomienka zhasla Terezke v momente, keď odpovedal Jerry.
describe("mesačná uzávierka je po osobách", () => {
  const DEN = new Date("2026-09-10T09:00:00Z");
  const mesiac = (zapis: Parameters<typeof ritualy>[2]) => ritualy(DEN, {}, zapis, { chybaju: [] }).filter((r) => r.druh === "mesiac" && r.nadpis === "Mesačná uzávierka");
  const komu = (zapis: Parameters<typeof ritualy>[2], kto: string) => mesiac(zapis).find((r) => r.trener === kto)!;

  it("každý má vlastný riadok, id a trénera; Jerryho id ostáva kvôli starým odpovediam", () => {
    const r = mesiac({});
    expect(r.map((x) => x.trener)).toEqual(["Jerry", "Terezka"]);
    expect(r.map((x) => x.id)).toEqual(["mesiac-2026-08", "mesiac-2026-08-terezka"]);
    expect(r.every((x) => x.splatne)).toBe(true);
  });
  it("Jerryho odpoveď nezhasne Terezke", () => {
    const zapis = { "2026-08": { answers: { stalo__jerry: "dobrý mesiac" } } };
    expect(komu(zapis, "Jerry").splatne).toBe(false);
    expect(komu(zapis, "Terezka").splatne).toBe(true);
  });
  it("Terezkina odpoveď nezhasne Jerrymu", () => {
    const zapis = { "2026-08": { answers: { stalo__terezka: "stabilný" } } };
    expect(komu(zapis, "Terezka").hotove).toBe(true);
    expect(komu(zapis, "Jerry").splatne).toBe(true);
  });
  it("prázdna odpoveď sa nepočíta; poznámka a staré odpovede bez mena patria Jerrymu", () => {
    expect(komu({ "2026-08": { answers: { stalo__terezka: "  " } } }, "Terezka").splatne).toBe(true);
    expect(komu({ "2026-08": { note: "hotovo" } }, "Jerry").hotove).toBe(true);
    expect(komu({ "2026-08": { note: "hotovo" } }, "Terezka").splatne).toBe(true);
    expect(komu({ "2026-08": { answers: { stalo: "staré" } } }, "Jerry").hotove).toBe(true);
  });
});
