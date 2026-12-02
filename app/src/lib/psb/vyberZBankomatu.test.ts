// Výber z bankomatu sa nezaraďuje sám (Jerry, 27. 10. 2026) — pri každom sa pýta.
import { describe, expect, it } from "bun:test";

import { jeVyberZBankomatu, kategoriaZPravidiel, odhadniKategoriu, parseFio, smieSaNaucit } from "./fio";
import { pohybyZOdpovede } from "./fioApi";
import { cakaNaPotvrdenie, patriDoFiltra } from "./filtrePohybov";
import { nesediSPravidlom } from "./kontrolaNakladov";
import { vydavkySoZnamymPravidlom } from "./vydavkySPravidlom";

const TEXT = "Výběr z bankomatu: FIO BANKA, JOŠTOVA 4, BRNO, 602 00, CZ, dne 2.12.2026, částka  5000.00 CZK";
// Aj keby boli pravidlá v databáze zapnuté, výber nimi prejsť nesmie.
const PRAVIDLA = [
  { vzor: "výběr z bankomatu: fio banka, joštova 4,", kategoria: "spolocne.Potraviny" },
  { vzor: "výběr z bankomatu: fio banka, náměstí sv", kategoria: "spolocne.Potraviny" },
  { vzor: "potraviny", kategoria: "spolocne.Potraviny" },
  { vzor: "vklad do bankomatu: fio banka, joštova 4, brno, 60", kategoria: "presun" },
];
const st = (value: string | number) => ({ value, name: "", id: 0 });
const zApi = (text: string, suma: number) => pohybyZOdpovede({ accountStatement: { transactionList: { transaction: [{
  column22: st(99), column0: st("2026-12-02+0100"), column1: st(suma), column16: st(text), column25: st(text), column8: st("Platba kartou"),
}] } } }, PRAVIDLA)[0];

describe("výber z bankomatu", () => {
  it("zo stiahnutia z Fio príde bez kategórie a čaká medzi nezaradenými", () => {
    const p = zApi(TEXT, -5000);
    expect(p.protistrana).toStartWith("Výběr z bankomatu");
    expect(p.kategoria).toBe("");
    expect(patriDoFiltra(p, "nezaradene")).toBe(true);
    expect(cakaNaPotvrdenie(p)).toBe(false);
  });
  it("z nahratého výpisu tiež", () => {
    const r = parseFio(`"ID operace";"Datum";"Objem";"Měna";"Protiúčet";"Zpráva pro příjemce";"Poznámka";"Typ"\n"1";"02.12.2026";"-5000,00";"CZK";"";"${TEXT}";"${TEXT}";"Platba kartou"`, PRAVIDLA);
    expect(r.ok && r.riadky[0].kategoria).toBe("");
  });
  it("nezaradí ho poznámka, výplata, iný bankomat ani zabudovaný odhad", () => {
    for (const t of [`${TEXT} · potraviny`, `${TEXT} Terka výplata`, `${TEXT} jerry`, "Výběr z bankomatu: KB, NÁMĚSTÍ SVOBODY", "VYBER Z BANKOMATU", "Výber z bankomatu", TEXT.normalize("NFD")]) {
      expect(jeVyberZBankomatu(t)).toBe(true);
      expect(odhadniKategoriu(t, PRAVIDLA)).toBe("");
      expect(kategoriaZPravidiel(t, PRAVIDLA)).toBe("");
    }
  });
  it("zaradením sa pravidlo nenaučí znova", () => {
    expect(smieSaNaucit("Výběr z bankomatu: FIO BANKA, JOŠTOVA 4,")).toBe(false);
    expect(smieSaNaucit("FIO BANKA", TEXT)).toBe(false);
    expect(smieSaNaucit("METRICOOL.COM", "Nákup: METRICOOL.COM")).toBe(true);
    expect(smieSaNaucit("PRO")).toBe(false);
  });
  it("hromadné potvrdenie so známym pravidlom ho nezoberie a kontrola pravidiel sa naň nepýta", () => {
    const p = { kluc: "a", datum: "2026-12-02", suma: -5000, kategoria: "spolocne.Potraviny", protistrana: "Výběr z bankomatu: FIO BANKA, JOŠTOVA 4,", poznamka: TEXT, typ: "Platba kartou" };
    expect(vydavkySoZnamymPravidlom([p], PRAVIDLA)).toEqual([]);
    const stare = [1, 2, 3].map((i) => ({ ...p, kluc: `s${i}`, datum: "2026-10-02", vlozene: "2026-10-14" }));
    const iny = { ...p, kluc: "x", kategoria: "mimo", datum: "2026-06-25", vlozene: "2026-08-04" };
    expect(nesediSPravidlom([...stare, iny], PRAVIDLA.map((r) => ({ ...r, vytvorene: "2026-09-13" })))).toEqual([]);
  });
  it("vklad do bankomatu ostáva presun a nákup potravín ide ďalej pravidlom", () => {
    expect(jeVyberZBankomatu("Vklad do bankomatu: FIO BANKA, JOŠTOVA 4")).toBe(false);
    expect(odhadniKategoriu("Vklad do bankomatu: FIO BANKA, JOŠTOVA 4, BRNO, 602 00, CZ", PRAVIDLA)).toBe("presun");
    expect(odhadniKategoriu("Vklad do bankomatu: KB", [])).toBe("presun");
    expect(odhadniKategoriu("Nákup: potraviny u rohu", PRAVIDLA)).toBe("spolocne.Potraviny");
  });
});
