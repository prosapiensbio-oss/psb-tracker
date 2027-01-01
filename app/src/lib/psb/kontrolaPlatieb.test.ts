import { describe, expect, it } from "bun:test";
import { chybajucePlatby, dvePlatbyVDen, ODPOVED, porovnanieKlientov, type VstupPorovnania } from "./kontrolaPlatieb";
import { konceBalickov, nalezyMesiaca } from "./kontrolaMesiaca";
import type { BalicekPreZostatok } from "./zostatokKokpitu";

const K = "Jana Nova";
const B = (cena: number, od: string, x = {}) => ({ klient: K, nazov: "6h Předplatné", cena, platnostOd: od, ...x });
const P = (suma: number, datum: string, x = {}) => ({ id: `${datum}-${suma}`, klient: K, datum, suma, sposob: "hotovost", ...x });
const V = (x: Partial<VstupPorovnania>): VstupPorovnania => ({ balicky: [], platby: [], ptPlatby: [], historia: [], dlhy: [], ...x });

describe("chýbajúca platba", () => {
  const dva = V({ balicky: [B(6990, "2026-10-08"), B(6990, "2026-11-09")], platby: [P(6990, "2026-10-06")] });
  it("balíček navyše oproti platbám je otázka", () => expect(chybajucePlatby(dva)[0]).toMatchObject({ klient: K, chyba: 6990, vDlhu: 0 }));
  it("čo už je v dlhu, sa nehlási druhýkrát", () => expect(chybajucePlatby({ ...dva, dlhy: [{ klient: K, doplatit: 6990 }] })).toEqual([]));
  it("tá istá platba v Kokpite aj PTminderi je raz", () => {
    expect(porovnanieKlientov({ ...dva, ptPlatby: [{ klient: K, datum: "2026-10-07", suma: 6990 }] })[0].rozdiel).toBe(6990);
  });
  it("predaj z PTmindera od 1. 10. sa neráta, starší áno", () => {
    const h = (od: string) => ({ klient: K, nazov: "OFF - 6h", od, cena: 6990 });
    const plny = V({ balicky: [B(6990, "2026-10-08")], platby: [P(6990, "2026-10-06")] });
    expect(chybajucePlatby({ ...plny, historia: [h("2026-10-20")] })).toEqual([]);
    expect(chybajucePlatby({ ...plny, historia: [h("2026-08-20")] })).toHaveLength(1);
  });
  it("úvodný bez balíčka nezakryje chýbajúcu platbu a zľava nie je nález", () => {
    expect(chybajucePlatby({ ...dva, platby: [...dva.platby, P(1100, "2026-07-01")] })[0].chyba).toBe(6990);
    expect(chybajucePlatby(V({ balicky: [B(7790, "2026-10-08")], platby: [P(6990, "2026-10-06")] }))).toEqual([]);
  });
  it("odpoveď zavrie otázku, „Vybavené“ na notifikácii nie, ďalší balíček ju vráti", () => {
    const acks = { [`chybaplatba|${K}|6990`]: { note: `${ODPOVED}odpustené` } };
    expect(chybajucePlatby(dva, acks)).toEqual([]);
    expect(chybajucePlatby(dva, { [`chybaplatba|${K}|6990`]: { note: "" } })).toHaveLength(1);
    expect(chybajucePlatby({ ...dva, balicky: [...dva.balicky, B(6990, "2026-12-09")] }, acks)[0].chyba).toBe(13980);
  });
});

describe("dve platby v jeden deň", () => {
  const dve = [P(9400, "2026-12-07"), P(5500, "2026-12-07", { id: "z", fioId: "f" })];
  it("ručná a zo zošita je otázka, po odpovedi ticho", () => {
    const [x] = dvePlatbyVDen(dve, []);
    expect(x).toMatchObject({ klient: K, rucna: { suma: 9400 }, zosit: { suma: 5500 } });
    expect(dvePlatbyVDen(dve, [], { [x.kluc]: { note: `${ODPOVED}spolu 9400 Kč` } })).toEqual([]);
  });
  it("rozdelená platba za jeden balíček otázka nie je", () => expect(dvePlatbyVDen(dve, [B(14900, "2026-12-07")])).toEqual([]));
});

describe("hodiny pred zamknutím mesiaca", () => {
  const b = (x: Partial<BalicekPreZostatok>): BalicekPreZostatok => ({ klient: K, nazov: "6h Balíček", hodiny: 6, platnostOd: "2026-11-01", platnostDo: "2026-12-10", ...x });
  const s = [1, 2, 3, 4].map((d) => ({ client: K, date: `2026-12-0${d}`, duration: 60 }));
  const nalezy = (bal: BalicekPreZostatok[], acks = {}) =>
    nalezyMesiaca("2026-12", { clients: { [K]: { name: K, konceBalickov: konceBalickov(bal, K, s, "2026-12-26") } }, acks }).map((n) => n.druh);
  const doplnenie = (hodiny: number) => b({ nazov: "Doplnenie členstva", hodiny, platnostOd: "2026-12-10", platnostDo: null });
  it("ostali 2 h a nikto nerozhodol", () => expect(nalezy([b({})])).toEqual(["menej-hodin"]));
  it("doplnené presne to, čo ostalo", () => expect(nalezy([b({}), doplnenie(2)])).toEqual([]));
  it("doplnené viac, než ostalo", () => expect(nalezy([b({}), doplnenie(3)])).toEqual(["viac-hodin"]));
  it("rozhodnuté, že prepadli", () => expect(nalezy([b({})], { [`platnost|${K}|2026-12-10`]: { note: "2 h prepadlo" } })).toEqual([]));
  it("sľúbené doplnenie, ktoré sa nezapísalo", () => {
    expect(nalezy([b({})], { [`platnost|${K}|2026-12-10`]: { note: "doplnenie 2 h — platnosť do 2026-12-10" } })).toEqual(["menej-hodin"]);
  });
  it("starší dlh ostáva v zozname a odklik platí len pre jednu uzávierku", () => {
    const d = { klient: K, den: "2026-11-05", nazov: "6h", cena: 7790, doplatit: 7790, zdroj: "kokpit" as const };
    const [n] = nalezyMesiaca("2026-12", { clients: {}, dlhy: [d, { ...d, den: "2027-01-02" }], acks: {} });
    expect(n.preco).toContain("staršieho mesiaca");
    const acks = { [n.kluc]: { note: `${ODPOVED}viem o tom` } };
    expect(nalezyMesiaca("2026-12", { clients: {}, dlhy: [d], acks })).toEqual([]);
    expect(nalezyMesiaca("2027-01", { clients: {}, dlhy: [d], acks })).toHaveLength(1);
  });
  it("november sa nesúdi", () => expect(nalezyMesiaca("2026-11", { clients: {}, dlhy: [{ klient: K, den: "2026-11-05", nazov: "x", cena: 1, doplatit: 1, zdroj: "kokpit" }], acks: {} })).toEqual([]));
});

describe("preklik z notifikácie", () => {
  it("položka s cieľom vo Workspace nie je „Rozhodnutie“ — tá tlačidlo Otvoriť nekreslí", async () => {
    const kod = await Bun.file(new URL("./compute.ts", import.meta.url)).text();
    const volania = kod.split(/\n\s+add\(/).slice(1).map((x) => x.slice(0, x.indexOf(");\n")));
    const doWorkspace = volania.filter((x) => x.includes('"workspace|platby"'));
    expect(doWorkspace.length).toBeGreaterThanOrEqual(3);
    expect(doWorkspace.filter((x) => x.includes('"Rozhodnutie"'))).toEqual([]);
  });
});
