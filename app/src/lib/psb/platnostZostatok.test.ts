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
