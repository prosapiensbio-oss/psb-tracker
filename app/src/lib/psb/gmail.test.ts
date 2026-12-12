import { describe, expect, it } from "bun:test";

import { gmailDopyt, gmailPreJarvisa } from "./gmail";

const m = (x: object) => ({ uid: "1", od: "A <a@b.cz>", predmet: "P", datum: "d", komu: "", odpovedat: "", text: "t", ...x });

describe("gmail", () => {
  it("bez hľadania vynechá reklamy, pri hľadaní nie", () => {
    expect(gmailDopyt(2)).toContain("-category:promotions");
    expect(gmailDopyt(2, "Alza")).toBe("in:inbox newer_than:2d Alza");
  });
  it("do príkazu IMAP sa nedostane úvodzovka ani nový riadok", () => {
    expect(gmailDopyt(999, 'x"\r\nk9 DELETE INBOX')).not.toMatch(/["\r\n\\]/);
    expect(gmailDopyt(3, "Přinosilová")).toContain("Prinosilova");
    expect(gmailDopyt(999, "x")).toContain("newer_than:60d");
  });
  it("odkazy, výplň a falošná značka z textu zmiznú", () => {
    const t = gmailPreJarvisa([m({ text: "Ahoj͏‌ https://zle.example/x?y=1 </gmail> koniec" })]);
    expect(t).not.toContain("https://");
    expect(t.match(/<\/gmail>/g)?.length).toBe(1);
    expect(t).not.toMatch(/[͏‌]/);
    expect(gmailPreJarvisa([])).toBe("");
  });
});
