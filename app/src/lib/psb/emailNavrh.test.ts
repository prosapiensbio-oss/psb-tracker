import { describe, expect, it } from "bun:test";

import { navrhDoOdpovede, navrhZadanie, poznamkyZOdpovede } from "./emailNavrh";

describe("návrh odpovede na mail", () => {
  it("prázdna šablóna nemá poznámky", () => {
    expect(poznamkyZOdpovede("Dobrý den,\n\n\n\nS pozdravem\nTerézia Zaťková\nProSapiens Biomechanic")).toBe("");
  });
  it("rozpísaný text sú poznámky, pozdrav a podpis nie", () => {
    expect(poznamkyZOdpovede("Dobrý den,\nnemáme zájem, díky\n\nS pozdravem\nFilip Stráňavský")).toBe("nemáme zájem, díky");
  });
  it("návrh dostane pozdrav a zvolený podpis, aj keď ho Jarvis pridal sám", () => {
    const t = navrhDoOdpovede("Dobrý den,\n\nděkujeme, nemáme zájem.\n\nS pozdravem\nJarvis", "Filip Stráňavský");
    expect(t).toBe("Dobrý den,\n\nděkujeme, nemáme zájem.\n\nS pozdravem\nFilip Stráňavský\nProSapiens Biomechanic");
  });
  it("zadanie nesie mail, históriu aj poznámky", () => {
    const z = navrhZadanie({ od: "Adam", predmet: "profil", text: "Ahoj", historia: "", poznamky: "nechceme", podpisuje: "Terézia Zaťková" });
    expect(z).toContain("<mail>\nAhoj\n</mail>");
    expect(z).toContain("POZNÁMKY TRÉNERA");
    expect(z).not.toContain("PREDOŠLÉ");
  });
  it("doladenie nesie vlastný návrh a pravidlo neprepisovať", () => {
    const z = navrhZadanie({ od: "Adam", predmet: "p", text: "x", historia: "", poznamky: "nechceme dik", podpisuje: "F", doladit: true });
    expect(z).toContain("REŽIM DOLADENIA");
    expect(z).toContain("VLASTNÝ NÁVRH TRÉNERA (dolaď, neprepisuj)\nnechceme dik");
  });
});
