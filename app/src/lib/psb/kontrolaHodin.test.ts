// Kniha hodín od 1. 12. 2026 — Vaškov prípad (tréningy v medzere medzi balíčkami).
import { describe, expect, it } from "bun:test";
import { kontrolaHodin, nesedia } from "./kontrolaHodin";
import type { BalicekPreZostatok } from "./zostatokKokpitu";

const K = "Test Klient";
const bal = (nazov: string, hodiny: number, od: string, doo: string | null, ine: Partial<BalicekPreZostatok> = {}): BalicekPreZostatok =>
  ({ klient: K, nazov, hodiny, platnostOd: od, platnostDo: doo, zruseneAt: null, zdroj: "rucne", cena: 6990, ...ine });
const tr = (...dni: string[]) => dni.map((d) => ({ client: K, date: `${d}T00:00:00.000Z`, duration: 60 }));

describe("kniha hodín od 1. 12. 2026", () => {
  const dec = bal("6h Předplatné", 6, "2026-12-01", "2026-12-31");
  const sest = tr("2026-12-02", "2026-12-05", "2026-12-09", "2026-12-12", "2026-12-16", "2026-12-19");

  it("bez medzery všetko sedí", () => {
    const k = kontrolaHodin([dec], K, sest, "2026-12-30");
    expect(k?.rozdiel).toBe(0);
    expect(nesedia(k)).toBe(false);
  });

  it("tréningy v medzere pred ďalším balíčkom sa nahlásia (Vaško)", () => {
    const jan = bal("6h Předplatné", 6, "2027-01-20", "2027-02-19");
    const k = kontrolaHodin([dec, jan], K, [...sest, ...tr("2027-01-05", "2027-01-12", "2027-01-21")], "2027-01-25");
    expect(k?.kupene).toBe(12);
    expect(k?.odtrenovane).toBe(9);
    expect(k?.rozdiel).toBe(2);
    expect(nesedia(k)).toBe(true);
  });

  it("doplnenie nevyčerpaných hodín sa nepripočíta a sedí", () => {
    const dopl = bal("Doplnenie členstva", 2, "2026-12-31", null, { cena: 0 });
    const k = kontrolaHodin([dec, dopl], K, tr("2026-12-02", "2026-12-09", "2026-12-16", "2026-12-23", "2027-01-03", "2027-01-08"), "2027-01-10");
    // Karta môže byť bez aktívneho balíčka (null) — vtedy sa nič nehlási.
    if (k) expect(k.kupene).toBe(6);
    expect(nesedia(k)).toBe(false);
  });

  it("prepadnuté hodiny nie sú nález", () => {
    const jan = bal("6h Předplatné", 6, "2027-01-01", "2027-01-31");
    const k = kontrolaHodin([dec, jan], K, tr("2026-12-02", "2026-12-09", "2026-12-16", "2026-12-23", "2027-01-05"), "2027-01-06");
    expect(nesedia(k)).toBe(false);
  });

  it("pred 1. 12. 2026 sa nič nepočíta", () => {
    expect(kontrolaHodin([dec], K, sest, "2026-11-30")).toBeNull();
  });

  // Papiež, 2. 12. 2026: balíček do 27. 11., 3 h ostali, 2 prenesené do nezaplateného decembra.
  const nov = bal("6h Předplatné", 6, "2026-10-28", "2026-11-27");
  const novTr = tr("2026-11-02", "2026-11-10", "2026-11-20");
  it("prenos z balíčka, ktorý skončil pred knihou, nie je nález", () => {
    const d = bal("6h Předplatné", 8, "2026-12-01", "2026-12-31", { prenesene: 2 });
    for (const nezapl of [new Set<string>(["test klient|2026-12-01"]), new Set<string>()]) {
      const k = kontrolaHodin([nov, d], K, [...novTr, ...tr("2026-12-01")], "2026-12-02", new Set(), nezapl);
      expect(k?.rozdiel).toBe(0);
    }
  });
  it("doplnenie väčšie, než ostalo, sa nahlási (Vaško v máji)", () => {
    const d = bal("Doplnenie členstva", 6, "2026-12-01", null, { cena: 0 });
    const k = kontrolaHodin([nov, d], K, novTr, "2026-12-02");
    expect(k?.karta).toBe(6);
    expect(k?.rozdiel).toBe(3);
  });
});
