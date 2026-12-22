import { describe, expect, it } from "bun:test";

import { RANO_SYSTEM, RANO_SYSTEM_TEREZKA, ranoZadanie, smieCitatRano } from "./jarvisRano";
import { jeBetaPoziadavka } from "./beta";
import { pockaSlovom, suhrnStudia, treningov } from "./suhrnStudia";

const p = (key: string, x: object) => ({ key, category: "Klient", title: key, tone: "orange", priority: 5, ...x }) as never;

describe("súhrn štúdia (Obaja)", () => {
  const clients = { Anna: { primaryTrainer: "Terezka" }, Boris: { primaryTrainer: "Jerry" }, Cyril: { primaryTrainer: "Matyáš" } } as never;
  const s = suhrnStudia([
    { trener: "Jerry", zaciatok: "2026-12-22T08:00", typ: "trening" },
    { trener: "Jerry", zaciatok: "2026-12-22T17:00", typ: "uvodny" },
    { trener: "Jerry", zaciatok: "2026-12-23T09:00", typ: "trening" },
    { trener: "Terezka", zaciatok: "2026-12-22T10:00", typ: "sukromne" },
  ], [
    p("a", { client: "Anna", tone: "red", priority: 2 }), p("a1", { client: "Anna", tone: "red", priority: 1 }),
    p("b", { client: "Boris" }), p("c", { client: "Cyril", tone: "red" }), p("d", {}), p("e", { client: "Boris", tone: "red", acked: true }),
  ], clients, "2026-12-22");
  it("tréningy počíta zvlášť a súkromné udalosti vynechá", () => {
    expect(s.treneri[0]).toMatchObject({ kto: "Jerry", dnes: 2, od: "08:00", do: "17:00", zajtra: 1 });
    expect(s.treneri[1]).toMatchObject({ kto: "Terezka", dnes: 0, zajtra: 0 });
  });
  it("vec patrí jednému, spoločná sa neráta dvakrát a odložená vôbec", () => {
    expect(s.treneri[0]).toMatchObject({ hori: [], pocka: 1 });
    expect(s.treneri[1].hori.map((x) => x.key)).toEqual(["a1", "a"]);
    expect(s.spolocne.hori.map((x) => x.key)).toEqual(["c"]);
    expect(s.spolocne.pocka).toBe(1);
  });
  it("slová sedia s číslom", () => {
    expect([0, 1, 3, 5].map(treningov)).toEqual(["žiadny tréning", "1 tréning", "3 tréningy", "5 tréningov"]);
    expect([1, 2, 5].map(pockaSlovom)).toEqual(["1 vec počká", "2 veci počkajú", "5 vecí počká"]);
  });
});

describe("Terezkina ranná správa", () => {
  it("Jerryho správu (maily) nečíta nikto iný", () => {
    expect(smieCitatRano("jerry", "Jerry", false)).toBe(true);
    expect(smieCitatRano("terezka", "Jerry", true)).toBe(false);
    expect(smieCitatRano("test-zmazat", "Terezka", true)).toBe(false);
  });
  it("Terezkinu čítajú obaja, ale len keď je zapnutá", () => {
    expect(smieCitatRano("terezka", "Terezka", true)).toBe(true);
    expect(smieCitatRano("jerry", "Terezka", true)).toBe(true);
    expect(smieCitatRano("terezka", "Terezka", false)).toBe(false);
  });
  it("betu pozná podľa adresy", () => {
    expect(jeBetaPoziadavka(new Request("https://kokpit-beta.prosapiensbio.workers.dev/api/x"))).toBe(true);
    expect(jeBetaPoziadavka(new Request("https://kokpit.prosapiensbio.workers.dev/api/x?a=kokpit-beta"))).toBe(false);
  });
  it("v zadaní nie sú maily ani námet na video", () => {
    const zaklad = { den: "2026-12-22", treningy: [], zajtra: [], register: [], uvolnene: [], zvykne: [], pauzy: [], dennik: [], maily: "tajný mail", pocetMailov: 1, vcera: "", tema: "námet" };
    const t = ranoZadanie({ ...zaklad, bezMailov: true });
    expect(t).not.toContain("tajný mail");
    expect(t).not.toContain("námet");
    expect(ranoZadanie(zaklad)).toContain("tajný mail");
  });
  it("má vlastné zadanie", () => {
    expect(RANO_SYSTEM_TEREZKA).toContain("Terezke");
    expect(RANO_SYSTEM_TEREZKA).not.toContain("mail-moznosti");
    expect(RANO_SYSTEM).toContain("mail-moznosti");
  });
});
