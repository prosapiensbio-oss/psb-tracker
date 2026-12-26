import { describe, expect, it } from "bun:test";

import { moznostiPlatnosti, vetaPlatnosti, zostavaPoPlatnosti, type KlientPlatnost } from "./platnostZostatok";

const DNES = "2026-09-28";

const kl = (o: Partial<KlientPlatnost> & { name: string }): KlientPlatnost => ({
  status: "Aktívny", primaryTrainer: "Jerry", membership: "OFF - 6h BEZ viazanosti",
  packageRemaining: 2, packageValidTo: "2026-09-26", clientType: "Balíček", ...o,
});

describe("zostavaPoPlatnosti", () => {
  it("vezme toho, komu platnosť skončila a hodiny zostali", () => {
    const v = zostavaPoPlatnosti([kl({ name: "Jakub Gerich" })], DNES);
    expect(v[0]).toMatchObject({ meno: "Jakub Gerich", hodin: 2, dni: 2, platnostDo: "2026-09-26" });
  });

  it("kto hodiny nemá, sa nehlási", () => {
    expect(zostavaPoPlatnosti([kl({ name: "A", packageRemaining: 0 })], DNES)).toHaveLength(0);
  });

  it("členstvo bez zapísanej platnosti sa nehlási", () => {
    expect(zostavaPoPlatnosti([kl({ name: "A", packageValidTo: "" })], DNES)).toHaveLength(0);
  });

  it("neaktívny klient sa nehlási", () => {
    expect(zostavaPoPlatnosti([kl({ name: "A", status: "Neaktívny" })], DNES)).toHaveLength(0);
  });

  it("hlási sa aj tri dni VOPRED — vtedy sa s tým ešte dá niečo spraviť", () => {
    const v = zostavaPoPlatnosti([kl({ name: "A", packageValidTo: "2026-10-01" })], DNES);
    expect(v[0].dni).toBe(-3);
  });

  it("o týždeň dopredu je ešte ticho", () => {
    expect(zostavaPoPlatnosti([kl({ name: "A", packageValidTo: "2026-10-06" })], DNES)).toHaveLength(0);
  });

  it("pri balíčku sa presun neponúka, pri predplatnom áno", () => {
    const balicek = zostavaPoPlatnosti([kl({ name: "A" })], DNES)[0];
    const predplatne = zostavaPoPlatnosti([kl({ name: "B", clientType: "6M Predplatné", packageRemaining: 3 })], DNES)[0];
    expect(balicek.presunHodin).toBe(0);
    expect(predplatne.presunHodin).toBe(2);
  });

  it("pri předplatnom sa pýta pri každom zvyšku — sám sa neprenáša nič (zmluva čl. 4.5, 4.8; 30. 11. 2026)", () => {
    expect(zostavaPoPlatnosti([kl({ name: "B", clientType: "6M Predplatné", packageRemaining: 2 })], DNES)).toHaveLength(1);
    expect(zostavaPoPlatnosti([kl({ name: "C", membership: "OFF - 6h S viazanostou", packageRemaining: 1 })], DNES)).toHaveLength(1);
    expect(zostavaPoPlatnosti([kl({ name: "D", clientType: "6M Predplatné", packageRemaining: 3 })], DNES)).toHaveLength(1);
  });

  it("preniesť sa dajú najviac dve hodiny", () => {
    // Jerry, 28. 9. 2026: „max 2 hodiny sa môžu presunúť do ďalšieho balíčka."
    // Päť nedočerpaných hodín neznamená päť prenesených — inak by platnosť
    // neznamenala nič.
    const v = zostavaPoPlatnosti([kl({ name: "A", clientType: "6M Predplatné", packageRemaining: 5 })], DNES);
    expect(v[0]).toMatchObject({ hodin: 5, presunHodin: 2 });
  });

  it("najviac hodín je hore", () => {
    const v = zostavaPoPlatnosti([
      kl({ name: "Málo", packageRemaining: 1 }),
      kl({ name: "Veľa", packageRemaining: 4 }),
    ], DNES);
    expect(v.map((x) => x.meno)).toEqual(["Veľa", "Málo"]);
  });
});

describe("vetaPlatnosti", () => {
  it("po platnosti povie, koľko dní to už visí", () => {
    const v = zostavaPoPlatnosti([kl({ name: "Jakub Gerich" })], DNES)[0];
    expect(vetaPlatnosti(v)).toContain("platnosť skončila pred 2 dňami");
    expect(vetaPlatnosti(v)).toContain("zostáva 2 h");
  });

  it("pred platnosťou hovorí, koľko času zostáva", () => {
    const v = zostavaPoPlatnosti([kl({ name: "A", packageValidTo: "2026-10-01" })], DNES)[0];
    expect(vetaPlatnosti(v)).toContain("platnosť končí o 3 dni");
  });

  it("možnosti vo vete NIE SÚ — tie patria medzi tlačidlá", () => {
    // Jerry, 28. 9. 2026: „toto sa nepýtaj a daj to dole medzi možnosti."
    const v = zostavaPoPlatnosti([kl({ name: "A" })], DNES)[0];
    expect(vetaPlatnosti(v)).not.toContain("prepadnúť");
    expect(vetaPlatnosti(v)).not.toContain("doplnenie");
  });
});

describe("moznostiPlatnosti", () => {
  it("balíček má dve možnosti, predplatné tri", () => {
    const b = zostavaPoPlatnosti([kl({ name: "A" })], DNES)[0];
    const p = zostavaPoPlatnosti([kl({ name: "B", clientType: "6M Predplatné", packageRemaining: 3 })], DNES)[0];
    expect(moznostiPlatnosti(b).map((x) => x.popis)).toEqual(["nechať prepadnúť", "preniesť 2 h ako doplnenie"]);
    expect(moznostiPlatnosti(p).map((x) => x.popis)).toContain("choroba / dovolenka: preniesť 2 h do ďalšieho");
  });

  it("balíček prenesie najviac 2 h, aj keď zostali 4 (Jerry, 23. 10. 2026)", () => {
    const b = zostavaPoPlatnosti([kl({ name: "A", packageRemaining: 4 })], DNES)[0];
    const m = moznostiPlatnosti(b);
    expect(m[1].balicek).toMatchObject({ nazov: "Doplnenie členstva", hodiny: 2 });
    expect(m[1].poznamka).toContain("2 h prepadlo");
  });

  it("prepadnutie nič nezapisuje, ostatné dopisujú hodiny", () => {
    const p = zostavaPoPlatnosti([kl({ name: "B", clientType: "6M Predplatné", packageRemaining: 5 })], DNES)[0];
    const m = moznostiPlatnosti(p);
    expect(m[0].balicek).toBeUndefined();
    expect(m[1].balicek).toMatchObject({ klient: "B", nazov: "Doplnenie členstva", hodiny: 5, platnostOd: "2026-09-26" });
    // Preniesť sa smú najviac dve, aj keď zostáva päť.
    expect(m[2].balicek).toMatchObject({ nazov: "Prenesené hodiny", hodiny: 2 });
  });
});

/** Tri skutočné prípady z 20. 12. 2026: hodina doplnená, hoci bola objednaná. */
describe("objednané tréningy do konca platnosti", () => {
  const TERAZ = "2026-12-20T15:30";
  const DEN = "2026-12-20";
  const vop = kl({ name: "Tomaš Vopalenský", packageRemaining: 1, packageValidTo: "2026-12-23" });
  const t = (zaciatok: string, o: object = {}) => ({ klient: "Tomáš Vopalenský", zaciatok, typ: "trening", ...o });

  it("poslednú hodinu si odtrénuje pred koncom — nehlási sa nič", () => {
    expect(zostavaPoPlatnosti([vop], DEN, [t("2026-12-22T17:00")], TERAZ)).toHaveLength(0);
  });

  it("hlási sa len zvyšok po objednaných (Divinová: 2 h, jeden termín → 1 h)", () => {
    const v = zostavaPoPlatnosti([{ ...vop, packageRemaining: 2 }], DEN, [t("2026-12-22T17:00")], TERAZ);
    expect(v[0]).toMatchObject({ hodin: 1, objednane: 1 });
    expect(vetaPlatnosti(v[0])).toContain("po objednaných tréningoch (1 h) zostane 1 h");
  });

  it("zrušený termín, cudzí klient, iný druh udalosti ani termín po platnosti sa neodráta", () => {
    const ine = [
      t("2026-12-22T17:00", { zmizlaAt: "2026-12-21" }), t("2026-12-22T18:00", { klient: "Albert Matl" }),
      t("2026-12-22T19:00", { typ: "sukromne" }), t("2026-12-24T17:00"),
    ];
    expect(zostavaPoPlatnosti([vop], DEN, ine, TERAZ)[0]).toMatchObject({ hodin: 1, objednane: 0 });
  });

  it("tréning, ktorý už začal, karta odpočítala — druhýkrát sa neodráta", () => {
    expect(zostavaPoPlatnosti([vop], DEN, [t("2026-12-20T15:00")], TERAZ)).toHaveLength(1);
  });

  it("v posledný deň platnosti sa ráta aj dnešný večerný tréning", () => {
    expect(zostavaPoPlatnosti([vop], "2026-12-23", [t("2026-12-23T18:00")], "2026-12-23T09:00")).toHaveLength(0);
  });

  it("ten istý termín z dvoch radov sa ráta raz, deväťdesiat minút je hodina a pol", () => {
    const v = zostavaPoPlatnosti([{ ...vop, packageRemaining: 3 }], DEN,
      [t("2026-12-22T17:00", { koniec: "2026-12-22T18:30" }), { klient: "Tomaš Vopalenský", zaciatok: "2026-12-22T17:00" }], TERAZ);
    expect(v[0]).toMatchObject({ hodin: 1.5, objednane: 1.5 });
  });

  it("kým kalendár nedobehol, pred koncom platnosti sa mlčí; po ňom sa hlási", () => {
    expect(zostavaPoPlatnosti([vop], DEN, [], TERAZ)).toHaveLength(0);
    expect(zostavaPoPlatnosti([vop], "2026-12-24", [], "2026-12-24T09:00")).toHaveLength(1);
  });
});
