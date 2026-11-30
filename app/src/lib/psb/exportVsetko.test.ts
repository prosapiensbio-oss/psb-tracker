import { describe, expect, it } from "bun:test";
import { platnaTabulka, STROP, upravRiadok } from "./exportVsetko";

describe("export Všetko naraz", () => {
  it("skryje heslá, tokeny a tajné nastavenia, údaje nechá", () => {
    expect(upravRiadok("users", { name: "Jerry", pass_hash: "x", pass_salt: "y" })).toEqual({ name: "Jerry", pass_hash: "[skryté]", pass_salt: "[skryté]" });
    expect(upravRiadok("klient_odkazy", { klient: "A", token: "abc" }).token).toBe("[skryté]");
    expect(upravRiadok("vzas_settings", { key: "mail_heslo", value: "tajne" }).value).toBe("[skryté]");
    expect(upravRiadok("vzas_settings", { key: "platby_od", value: "2026-10" }).value).toBe("2026-10");
    expect(upravRiadok("platby", { klient: "Radek", suma_czk: 21150 })).toEqual({ klient: "Radek", suma_czk: 21150 });
  });
  it("dlhý obsah nahradí vetou o dĺžke", () => {
    const v = upravRiadok("jarvis_dokument_casti", { obsah: "a".repeat(STROP + 1) }).obsah;
    expect(String(v)).toContain("vynechané");
  });
  it("technické tabuľky a nebezpečné mená nevydá", () => {
    expect(platnaTabulka("platby")).toBe(true);
    expect(platnaTabulka("login_pokusy")).toBe(false);
    expect(platnaTabulka("platby; DROP")).toBe(false);
  });
});
