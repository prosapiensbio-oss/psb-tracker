import { describe, expect, it } from "bun:test";
import { chybajuOdpovede, faktMesiaca, NIC, otazkyPre, predoslyMesiac, slubyNaOverenie, sluboval, trenerSlubu } from "./otazkyMesiaca";

const okt = { buduci__terezka: "tvorba contentu na sociálne siete" };
const hotove = { preco__jerry: "a", skoda__jerry: NIC, slub__jerry: "zavolať DK", slubDo__jerry: "2026-12-20", slubPodla__jerry: "vrátené 7 790" };

describe("otázky mesiaca od 11/2026", () => {
  it("staré mesiace majú staré otázky", () => expect(otazkyPre("2026-10", "jerry").map((q) => q.id)).toEqual(["stalo", "jednorazove", "rozhodnutia", "buduci"]));
  it("minulý sľub sa pýta len toho, kto niečo sľúbil", () => {
    expect(otazkyPre("2026-11", "jerry", okt).map((q) => q.id)).toEqual(["preco", "skoda", "slub"]);
    expect(otazkyPre("2026-11", "terezka", okt).map((q) => q.id)).toEqual(["preco", "splnene", "klient", "slub"]);
  });
  it("nič je odpoveď, sľub bez dátumu alebo znaku nie je", () => {
    expect(chybajuOdpovede("2026-11", "jerry", hotove, okt)).toEqual([]);
    expect(chybajuOdpovede("2026-11", "jerry", { ...hotove, slubDo__jerry: "" }, okt)).toHaveLength(1);
    expect(chybajuOdpovede("2026-11", "jerry", { ...hotove, slub__jerry: NIC, slubDo__jerry: "", slubPodla__jerry: "" }, okt)).toEqual([]);
    expect(chybajuOdpovede("2026-11", "terezka", hotove, okt)).toHaveLength(4);
  });
  it("povie, čo pri sľube chýba (Terezka 6. 12. 2026: bez dátumu)", () => {
    expect(chybajuOdpovede("2026-11", "jerry", { ...hotove, slubDo__jerry: "", slubPodla__jerry: "" }, okt))
      .toEqual(["Jedna vec do ďalšieho mesiaca „zavolať DK“: chýba do kedy (dátum), podľa čoho spoznáme, že vyšla"]);
    expect(chybajuOdpovede("2026-11", "terezka", { preco__terezka: NIC, klient__terezka: "x", slub__terezka: NIC, splneneStav__terezka: "Áno" }, okt))
      .toEqual(["Minulý sľub: napíš, čo to prinieslo"]);
  });
  it("sľub sa v ďalšom mesiaci vráti aj s dátumom", () => {
    expect(sluboval(hotove, "jerry")).toBe("zavolať DK (do 20. 12.) — spoznáme podľa: vrátené 7 790");
    expect(sluboval({ slub__jerry: NIC }, "jerry")).toBe("");
    expect(predoslyMesiac("2027-01")).toBe("2026-12");
  });
  it("sľub ide na overenie svojmu človeku, nič ho zruší", () => {
    expect(slubyNaOverenie("2026-11", hotove)[0]).toEqual({ id: "slub-2026-11-jerry", slub: { zaver: "zavolať DK", overit: "vrátené 7 790", overitDo: "2026-12-20" } });
    expect(slubyNaOverenie("2026-11", { slub__terezka: NIC })).toEqual([{ id: "slub-2026-11-terezka", slub: null }]);
    expect(slubyNaOverenie("2026-10", hotove)).toEqual([]);
    expect(trenerSlubu("slub-2026-11-terezka")).toBe("Terezka");
    expect(trenerSlubu("z123")).toBeNull();
  });
  it("fakt ukáže rozdiel", () => expect(faktMesiaca({ prijmy: [234193, 275222], zisk: [10, 20], hodiny: [214, 235] })).toContain("(−41 029 Kč)"));
});
