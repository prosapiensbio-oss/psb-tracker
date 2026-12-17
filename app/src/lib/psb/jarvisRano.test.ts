import { describe, expect, it } from "bun:test";

import { ZAPISUJ_PRAVIDLA, bezVymyslenehoPotvrdenia, jeMenovany, klientInfo, naTelefon, ranoZadanie, zvyknutyCas } from "./jarvisRano";
import { wavBase64 } from "./nahravanie";

describe("zápis bez kliku", () => {
  it("pozná klienta v skloňovanej vete aj bez diakritiky", () => {
    expect(jeMenovany("Richard Matl", "Matl je na dovolenke, príde")).toBe(true);
    expect(jeMenovany("Richard Matl", "s Matlom sa dohodnem v stredu")).toBe(true);
    expect(jeMenovany("Lenka Prinosilova", "Přinosilová je chorá do konca roka")).toBe(true);
    expect(jeMenovany("Tomaš Dvořak", "Dvorzak má po operácii")).toBe(true);
    expect(jeMenovany("Luky Križ", "Kriz je v zahraničí")).toBe(true);
  });
  it("nemenovaného klienta nezapíše sám", () => {
    expect(jeMenovany("Richard Matl", "čo mi písali do mailu?")).toBe(false);
    expect(jeMenovany("Jan Kral", "Lenka je chorá do konca roka")).toBe(false);
    expect(jeMenovany("Richard Matl", "")).toBe(false);
  });
  it("odmietne dátum v minulosti, nezmysel a zápis bez dôvodu", () => {
    const d = "2026-12-12";
    expect(klientInfo({ name: "A", do: "2026-12-31", poznamka: "chorá" }, d)?.do).toBe("2026-12-31");
    expect(klientInfo({ name: "A", poznamka: "bude platiť firmou" }, d)?.do).toBe("");
    expect(klientInfo({ name: "A", do: "2025-12-31", poznamka: "chorá" }, d)).toBeNull();
    expect(klientInfo({ name: "A", do: "koniec roka", poznamka: "chorá" }, d)).toBeNull();
    expect(klientInfo({ name: "A", do: "2029-01-01", poznamka: "chorá" }, d)).toBeNull();
    expect(klientInfo({ name: "A", do: "2026-12-31" }, d)).toBeNull();
  });
});

describe("ranná správa", () => {
  it("na telefón ide bez blokov a značiek", () => {
    expect(naTelefon('S «Danom Kouřilom|Dan Kouřil» to **dohodni**.\n\n```psb-action\n{"type":"mail-moznosti"}\n```')).toBe("S Danom Kouřilom to dohodni.");
    expect(naTelefon("slovo ".repeat(200)).length).toBeLessThanOrEqual(421);
  });
  it("zvyčajný čas hlási až od troch rovnakých", () => {
    expect(zvyknutyCas(["2026-12-02T16:00", "2026-11-25T16:00"])).toBe("");
    expect(zvyknutyCas(["2026-12-02T16:00", "2026-11-25T16:00", "2026-11-18T16:00"])).toContain("streda 16:00");
  });
  it("prázdny deň nespadne", () => {
    const t = ranoZadanie({ den: "2026-12-13", treningy: [], zajtra: [], register: [], uvolnene: [], zvykne: [], pauzy: [], dennik: [], maily: "", pocetMailov: 0, vcera: "", tema: "x" });
    expect(t).toContain("nedeľa 13. 12. 2026");
  });
  it("nová správa v ten istý deň dostane predošlú verziu a stav kalendára", () => {
    const zaklad = { den: "2026-12-17", treningy: [{ cas: "16:00", klient: "Branislav Široký", typ: "trening" }], zajtra: [], register: [], uvolnene: [], zvykne: [], pauzy: [], dennik: [], maily: "", pocetMailov: 0, vcera: "", tema: "x" };
    const prva = ranoZadanie(zaklad);
    expect(prva).toContain("Napíš rannú správu.");
    expect(prva).not.toContain("DNEŠNÁ PREDOŠLÁ SPRÁVA");
    const nova = ranoZadanie({ ...zaklad, dnesPredtym: "Jarvis: Štvrtok so siedmimi ľuďmi…\nJerry: aktualizuj to", kalendar: "Stiahnutý práve teraz (17. 12. 9:40)." });
    expect(nova).toContain("DNEŠNÁ PREDOŠLÁ SPRÁVA A ROZHOVOR POD ŇOU");
    expect(nova).toContain("Jerry: aktualizuj to");
    expect(nova).toContain("Stiahnutý práve teraz");
    expect(nova).toContain("NOVÚ rannú správu");
    expect(nova).not.toContain("Napíš rannú správu.");
  });
  it("Jarvis v chate pozná prosbu o novú rannú správu", () => {
    expect(ZAPISUJ_PRAVIDLA).toContain('{"type":"rano-znova"');
    expect(ZAPISUJ_PRAVIDLA).toContain("kalendár sa zmenil");
  });
  it("zrušenie bez dňa sa hľadá v kalendári, nie v tom, čo Jarvis práve písal", () => {
    expect(ZAPISUJ_PRAVIDLA).toContain("kalendar.zmeny");
    expect(ZAPISUJ_PRAVIDLA).toContain("STÁLE JE");
  });
  it("vymyslené potvrdenie appky z odpovede zmizne", () => {
    const r = bezVymyslenehoPotvrdenia("Zapisujem zrušenie.\n\n[appka] Zapísané: Robin Martinek: tréning zrušený\n\nĎalej termín.");
    expect(r.vymyslene).toBe(true);
    expect(r.text).toBe("Zapisujem zrušenie.\n\nĎalej termín.");
    expect(bezVymyslenehoPotvrdenia("Bez potvrdenia.").vymyslene).toBe(false);
  });
});

it("WAV má hlavičku a správnu dĺžku", () => {
  const b = atob(wavBase64(new Float32Array(160), 16000));
  expect(b.slice(0, 4) + b.slice(8, 12)).toBe("RIFFWAVE");
  expect(b.length).toBe(44 + 320);
});

import { terminKlienta } from "./jarvisRano";
describe("terminKlienta (Gažo, 14. 12. 2026)", () => {
  const t = [
    { zaciatok: "2026-12-14T08:00", klient: "Peter Gažo" },
    { zaciatok: "2026-12-18T08:00", klient: "Peter Gažo" },
    { zaciatok: "2026-12-15T09:00", klient: "Iný" },
  ];
  it("dnešný tréning nie je ďalší termín", () => {
    expect(terminKlienta(t, "Peter Gažo", "2026-12-14")).toBe(" [dnes tréning 08:00; ďalší termín po dnešku: piatok 18. 12. 08:00]");
  });
  it("nemá, len keď po dnešku naozaj nič nie je", () => {
    expect(terminKlienta(t.slice(0, 1), "Peter Gažo", "2026-12-14")).toBe(" [dnes tréning 08:00; ďalší termín po dnešku: nemá]");
  });
});
