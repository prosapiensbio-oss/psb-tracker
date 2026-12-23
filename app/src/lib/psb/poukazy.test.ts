import { describe, expect, test } from "bun:test";
import { cisloZKlienta, dalsieCislo, jePoukazKlient, klientPoukazu, koncia, platnostPoukazu, poukazPrePlatbu, poukazyNaVyber, spominaPoukaz, stavPoukazov, type Poukaz } from "./poukazy";

const zaklad: Poukaz = {
  cislo: "P-2026-01", kupujuci: "Iva Stoklasková", naCo: "6h Balíček", hodiny: 6, cena: 7790,
  sposob: "prevod", predane: "2026-12-13", platiDo: "2027-06-13", vytvorene: "2026-12-13T10:00:00Z",
};

describe("poukazy", () => {
  test("číslo poukazu je po rokoch a klient poukazu sa pozná", () => {
    expect(dalsieCislo([], "2026-12-13")).toBe("P-2026-01");
    expect(dalsieCislo([zaklad, { ...zaklad, cislo: "P-2026-07" }], "2026-12-20")).toBe("P-2026-08");
    expect(dalsieCislo([zaklad], "2027-01-02")).toBe("P-2027-01");
    expect(jePoukazKlient(klientPoukazu("P-2026-03"))).toBe(true);
    expect(jePoukazKlient("Iva Stoklasková")).toBe(false);
    expect(jePoukazKlient("Poukaz na nohy")).toBe(false);
    expect(cisloZKlienta("Poukaz P-2026-03")).toBe("P-2026-03");
  });

  test("platnosť 6 mesiacov, aj z konca mesiaca", () => {
    expect(platnostPoukazu("2026-12-13")).toBe("2027-06-13");
    expect(platnostPoukazu("2026-08-31")).toBe("2027-02-28");
  });

  test("stav: čaká na banku → zaplatený → uplatnený; zrušená platba sa neráta", () => {
    expect(stavPoukazov([zaklad], [])[0].stav).toBe("caka");
    expect(stavPoukazov([zaklad], [{ klient: "Poukaz P-2026-01", suma: 7790, zruseneAt: "x" }])[0].stav).toBe("caka");
    const z = stavPoukazov([zaklad], [{ klient: "Poukaz P-2026-01", suma: 7790 }])[0];
    expect([z.stav, z.zaplatene]).toEqual(["zaplateny", 7790]);
    const u = stavPoukazov([{ ...zaklad, uplatnene: { klient: "Karolína Nová", den: "2027-01-08", platby: ["a"], kedy: "x" } }], [])[0];
    expect(u.stav).toBe("uplatneny");
  });

  test("platba z banky: faktúra vyhráva, inak suma + priezvisko kupujúcej", () => {
    const s = stavPoukazov([zaklad, { ...zaklad, cislo: "P-2026-02", kupujuci: "Jan Kral", faktura: "20260041" }], []);
    expect(poukazPrePlatbu(s, { suma: 7790, text: "Vánoční dárek · STOKLASKOVA IVA" })?.cislo).toBe("P-2026-01");
    expect(poukazPrePlatbu(s, { suma: 7790, text: "20260041 MGR. FILIP STRANAVSKY" })?.cislo).toBe("P-2026-02");
    expect(poukazPrePlatbu(s, { suma: 7000, text: "Stoklaskova" })).toBeUndefined();
    const f = stavPoukazov([{ ...zaklad, cislo: "P-2026-05", sposob: "faktura" }], []);
    expect(poukazPrePlatbu(f, { suma: 7790, text: "20260050 MGR. FILIP STRANAVSKY", faktura: "20260050", fakturaKlient: "Iva Stoklaskova" })?.cislo).toBe("P-2026-05");
    expect(poukazPrePlatbu(s, { suma: 7790, text: "Někdo jiný" })).toBeUndefined();
  });

  test("platba spomína poukaz bez priezviska: jediný čakajúci na tú sumu sa ponúkne", () => {
    const akis = { ...zaklad, cislo: "P-2026-03", kupujuci: "Panagiotis Tsiolis", naCo: "suma", hodiny: null, cena: 3000, predane: "2026-12-22" } as Poukaz;
    const text = "Akis darkvy poukaz · Filip Stráňavský";
    expect(spominaPoukaz(text)).toBe(true);
    expect(poukazPrePlatbu(stavPoukazov([zaklad, akis], []), { suma: 3000, text })?.cislo).toBe("P-2026-03");
    // iná suma, dva rovnaké poukazy alebo text bez poukazu: nehádať
    expect(poukazPrePlatbu(stavPoukazov([akis], []), { suma: 2500, text })).toBeUndefined();
    expect(poukazPrePlatbu(stavPoukazov([akis, { ...akis, cislo: "P-2026-04" }], []), { suma: 3000, text })).toBeUndefined();
    expect(poukazPrePlatbu(stavPoukazov([akis], []), { suma: 3000, text: "Akis" })).toBeUndefined();
  });

  test("ručný výber: len čakajúce poukazy, zhodná suma prvá", () => {
    const s = stavPoukazov([
      { ...zaklad, predane: "2026-12-20" },
      { ...zaklad, cislo: "P-2026-02", cena: 3000 },
      { ...zaklad, cislo: "P-2026-03", cena: 4000 },
    ], [{ klient: "Poukaz P-2026-03", suma: 4000 }]);
    expect(poukazyNaVyber(s, 3000).map((x) => [x.poukaz.cislo, x.sumaSedi])).toEqual([["P-2026-02", true], ["P-2026-01", false]]);
  });

  test("pripomienka mesiac pred koncom a dva týždne po ňom, uplatnený mlčí", () => {
    const s = stavPoukazov([zaklad], [{ klient: "Poukaz P-2026-01", suma: 7790 }]);
    expect(koncia(s, "2027-05-13")).toEqual([]);
    expect(koncia(s, "2027-05-14")[0]).toMatchObject({ kluc: "poukaz-konci|P-2026-01", dni: 30 });
    expect(koncia(s, "2027-06-27")[0].dni).toBe(-14);
    expect(koncia(s, "2027-06-28")).toEqual([]);
    const u = stavPoukazov([{ ...zaklad, uplatnene: { klient: "K", den: "2027-01-08", platby: [], kedy: "x" } }], []);
    expect(koncia(u, "2027-06-01")).toEqual([]);
  });
});
