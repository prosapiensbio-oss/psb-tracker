import { describe, expect, it } from "bun:test";

import { jeZmena, menaVTexte, otlacokPolozky, riadokStaleCaka, spomenuteVSprave, treningKluc, uzSpomenute, zmenaDna, zmenaTextom } from "./jarvisProaktivny";
import { odpovedeZRegistra } from "./compute";
import { naTelefon, ranoZadanie, type PodkladyRana } from "./jarvisRano";

describe("B: neopakuje to isté", () => {
  const kral = { kluc: "sixm|Jan Kral|Obnova|5", otlacok: otlacokPolozky("Jan Kral — 5. mesiac, hodnotiaci rozhovor", " [ďalší termín po dnešku: nemá]") };

  it("Kral spomenutý 12. a 13. 12. bez zmeny sa 14. 12. nerozpisuje", () => {
    const h = [{ den: "2026-12-12", polozky: [kral] }, { den: "2026-12-13", polozky: [kral] }];
    expect(uzSpomenute([kral], h, "2026-12-14").has(kral.kluc)).toBe(true);
  });

  it("raz spomenuté nestačí, dnešok sa nepočíta", () => {
    expect(uzSpomenute([kral], [{ den: "2026-12-13", polozky: [kral] }], "2026-12-14").size).toBe(0);
    // Nová správa na prosbu v ten istý deň smie zopakovať rannú.
    expect(uzSpomenute([kral], [{ den: "2026-12-13", polozky: [kral] }, { den: "2026-12-14", polozky: [kral] }], "2026-12-14").size).toBe(0);
  });

  it("nový termín alebo nová suma je zmena a vec sa rozpíše znova", () => {
    const h = [{ den: "2026-12-12", polozky: [kral] }, { den: "2026-12-13", polozky: [kral] }];
    const sTerminom = { ...kral, otlacok: otlacokPolozky("Jan Kral — 5. mesiac, hodnotiaci rozhovor", " [ďalší termín po dnešku: piatok 18. 12. 15:00]") };
    expect(uzSpomenute([sTerminom], h, "2026-12-14").size).toBe(0);
  });

  it("vek položky v detaile odtlačok nemení", () => {
    expect(otlacokPolozky("Martin Spok — nechodí", "")).toBe(otlacokPolozky("Martin Spok — nechodí ", ""));
  });

  it("spomenuté sa čítajú z «» aj s pádom vľavo", () => {
    const text = "«Robin Martinek» je na piatom mesiaci. Písala «Tereza Mikšíková|Tereza Mikšíkova».";
    expect(menaVTexte(text).size).toBe(2);
    const polozky = [
      { kluc: "a", klient: "Robin Martinek", otlacok: "x" },
      { kluc: "b", klient: "Tereza Mikšíkova", otlacok: "y" },
      { kluc: "c", klient: "Jan Kral", otlacok: "z" },
      { kluc: "d", otlacok: "reklama" },
    ];
    expect(spomenuteVSprave(text, polozky).map((x) => x.kluc)).toEqual(["a", "b"]);
  });

  it("riadok Stále čaká nesie presný kľúč a odklad o týždeň", () => {
    const r = riadokStaleCaka([{ kluc: "sixm|Robin Martinek|Obnova|5", klient: "Robin Martinek", nadpis: "Robin Martinek — 5. mesiac, hodnotiaci rozhovor" }], "2026-12-18");
    expect(r).toContain("Stále čaká");
    expect(r).toContain("«Robin Martinek» — 5. mesiac, hodnotiaci rozhovor");
    const blok = JSON.parse(r.split("```psb-action\n")[1].split("\n```")[0]);
    expect(blok).toMatchObject({ type: "odloz-anomaliu", key: "sixm|Robin Martinek|Obnova|5", do: "2026-12-25", label: "Robin Martinek: pripomenúť 25. 12." });
    // Na zamknutej obrazovke ostane veta, blok nie.
    expect(naTelefon(r)).not.toContain("odloz-anomaliu");
    expect(riadokStaleCaka([], "2026-12-18")).toBe("");
  });

  it("model dostane Stále čaká s pokynom nerozpisovať", () => {
    const p: PodkladyRana = {
      den: "2026-12-18", treningy: [], zajtra: [], register: [], uvolnene: [], zvykne: [], pauzy: [], dennik: [],
      maily: "", pocetMailov: 0, vcera: "", tema: "x",
      staleCaka: [{ kluc: "k", klient: "Robin Martinek", nadpis: "Robin Martinek — hodnotiaci rozhovor" }],
    };
    expect(ranoZadanie(p)).toContain("STÁLE ČAKÁ — už si to spomínal dvakrát");
    // Matl 17. 12.: v „Stále čaká“ aj ako otázka z denníka — meno musí byť v zákaze.
    expect(ranoZadanie(p)).toContain("NEPÍŠ VÔBEC, ani otázku, ani z denníka či predošlej správy: Robin Martinek");
  });
});

describe("B: odklad platí aj pre veľký chat", () => {
  const ack = {
    "sixm|Robin Martinek|Obnova|5": { note: "odlozene|2026-12-25|Odložené z rannej správy (Stále čaká).", ackedAt: "2026-12-18T07:00:00Z" },
    "reklama|stare": { note: "odlozene|2026-12-01|", ackedAt: "2026-11-20T07:00:00Z" },
  };
  it("budúce odloženie je v pamäti s dátumom, uplynulé nie", () => {
    const p = odpovedeZRegistra(ack, 80, "2026-12-18");
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ key: "sixm|Robin Martinek|Obnova|5", odlozeneDo: "2026-12-25" });
  });
  it("bez dňa sa správa ako predtým", () => {
    expect(odpovedeZRegistra(ack)).toHaveLength(0);
  });
});

describe("A: zmena dňa", () => {
  const p = [
    treningKluc("2026-12-17T07:00", "Eva Doležalova"),
    treningKluc("2026-12-17T09:30", "Lucie Podolova"),
    treningKluc("2026-12-17T16:00", "Branislav Široký"),
    treningKluc("2026-12-18T08:00", "Jan Kral"),
  ];

  it("vypadnutý, pribudnutý a posunutý tréning", () => {
    const t = [
      treningKluc("2026-12-17T07:00", "Eva Doležalova"),
      treningKluc("2026-12-17T17:00", "Branislav Široký"),
      treningKluc("2026-12-18T08:00", "Jan Kral"),
      treningKluc("2026-12-18T10:00", "Robin Martinek"),
    ];
    const z = zmenaDna(p, t, "2026-12-17T06:30");
    expect(z.vypadli).toEqual([{ kedy: "2026-12-17T09:30", klient: "Lucie Podolova" }]);
    expect(z.pribudli).toEqual([{ kedy: "2026-12-18T10:00", klient: "Robin Martinek" }]);
    expect(z.posunuli).toEqual([{ klient: "Branislav Široký", z: "2026-12-17T16:00", na: "2026-12-17T17:00" }]);
    const veta = zmenaTextom(z, "2026-12-17");
    expect(veta).toContain("VYPADOL: Lucie Podolova (dnes 09:30)");
    expect(veta).toContain("PRIBUDOL: Robin Martinek (zajtra 10:00)");
    expect(veta).toContain("POSUNUL SA: Branislav Široký z dnes 16:00 na dnes 17:00");
  });

  it("odohraný tréning, ktorý zmizol z kalendára, nie je správa", () => {
    const t = p.filter((x) => !x.includes("Eva"));
    expect(jeZmena(zmenaDna(p, t, "2026-12-17T10:42"))).toBe(false);
    expect(jeZmena(zmenaDna(p, t, "2026-12-17T06:30"))).toBe(true);
  });

  it("bez zmeny ticho", () => {
    expect(jeZmena(zmenaDna(p, [...p].reverse(), "2026-12-17T06:30"))).toBe(false);
  });
});
