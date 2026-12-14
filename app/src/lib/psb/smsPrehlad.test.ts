import { describe, expect, test } from "bun:test";
import { textSmsPrehladu } from "./smsPrehlad";

describe("prehľad SMS pre Jarvisa", () => {
  test("Gažo 14. 12.: SMS o hodinách je v zozname s pražským časom", () => {
    const t = textSmsPrehladu([
      { at: "2026-12-14T08:00:40.387Z", action: "sms-odoslana", predmet: "Peter Gažo · +421904226421", actor: "Jerry", neu: "1 správa · 8d53", chyba: null },
      { at: "2026-12-13T17:25:57.115Z", action: "sms-faktura", predmet: "Tereza Mikšíková · +420700000000 · faktúra 20261025", actor: "Jerry", neu: "1 správa · pre: mama", chyba: null },
      { at: "2026-12-12T10:00:00.000Z", action: "sms-zlyhala", predmet: "Jan Kral · +420711111111", actor: "Terezka", neu: null, chyba: "401 bad key" },
      { at: "2026-12-12T09:00:00.000Z", action: "sms-brana-nastavena", predmet: "smsmanager", actor: "Jerry", neu: null, chyba: null },
    ]);
    expect(t).toContain("- 2026-12-14 09:00 · Peter Gažo · +421904226421 · o hodinách / balíčku (odkaz /v/) · poslal Jerry");
    expect(t).toContain("Tereza Mikšíková · +420700000000 · faktúra (faktúra 20261025) · pre: mama · poslal Jerry");
    expect(t).toContain("NEODIŠLA — chyba brány (401 bad key)");
    expect(t).not.toContain("smsmanager");
  });
  test("prázdny zoznam to povie", () => {
    expect(textSmsPrehladu([])).toContain("(žiadna SMS)");
  });
});
