import { describe, expect, test } from "bun:test";
import { fakturaNavrhZBloku, rozdelPolozky, spoluNavrhu } from "./fakturaNavrh";

const tereza = {
  type: "faktura-navrh", klient: "Tereza Mikšíková", email: "Tereza.Miksikova@gmail.com", ico: "060 25811",
  polozky: [{ popis: "Úvodní trénink", ks: 1, cena: 1100 }, { popis: "6h Balíček", ks: 1, cena: 7790 }],
  naDalsi: "6h Balíček", splatnostDni: 14,
};

describe("fakturaNavrhZBloku", () => {
  test("Tereza: platba vopred s úvodnou hodinou", () => {
    const v = fakturaNavrhZBloku(tereza);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.n.email).toBe("tereza.miksikova@gmail.com");
    expect(v.n.ico).toBe("06025811");
    expect(spoluNavrhu(v.n)).toBe(8890);
    const r = rozdelPolozky(v.n);
    expect(r.hlavna.popis).toBe("6h Balíček");
    expect(r.dalsie.map((p) => p.popis)).toEqual(["Úvodní trénink"]);
  });
  test("balíček mimo cenníka tlačidlo nedostane", () => {
    expect(fakturaNavrhZBloku({ ...tereza, naDalsi: "7h Zázrak" }).ok).toBe(false);
  });
  test("položka bez ceny tlačidlo nedostane", () => {
    expect(fakturaNavrhZBloku({ ...tereza, polozky: [{ popis: "6h Balíček", ks: 1, cena: 0 }] }).ok).toBe(false);
  });
  test("bez mena a bez položiek nie", () => {
    expect(fakturaNavrhZBloku({ ...tereza, klient: "" }).ok).toBe(false);
    expect(fakturaNavrhZBloku({ ...tereza, polozky: [] }).ok).toBe(false);
  });
  test("zlý mail ani IČ sa nepreberú, návrh ostane", () => {
    const v = fakturaNavrhZBloku({ ...tereza, email: "nie-je-mail", ico: "abc" });
    expect(v.ok && v.n.email).toBeFalsy();
    expect(v.ok && v.n.ico).toBeFalsy();
  });
  test("bez platby vopred je hlavná prvá položka", () => {
    const v = fakturaNavrhZBloku({ ...tereza, naDalsi: undefined });
    expect(v.ok && rozdelPolozky(v.n).hlavna.popis).toBe("Úvodní trénink");
  });
});
