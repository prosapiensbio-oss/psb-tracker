import { describe, expect, it } from "bun:test";
import { blokyMailu, dosadOslovenie, kontrolaTextu, mailHtml, mailText, utrzokListka } from "./mailSablona";
import { NAZVY_DRUHOV } from "./mailTemy";

const V = { druh: "bolest", nadpis: "Kolena ti utíkají dovnitř?", telo: "Ahoj {oslovení},\nděkuji.", odhlasitUrl: "https://k.cz/m/oabc", dovodVMaili: "kvůli tréninku u nás" };

describe("šablóna mailu", () => {
  it("oslovuje v 5. páde a bez mena nenechá dieru", () => {
    expect(dosadOslovenie("Ahoj {oslovení},", "Michal Novák")).toBe("Ahoj Michale,");
    expect(dosadOslovenie("Ahoj {oslovení},", "")).toBe("Ahoj,");
    expect(dosadOslovenie("Ahoj {osloveni},", "Jana")).toBe("Ahoj Jano,");
  });

  it("označenie a odhlásenie sú navrchu aj v päte", () => {
    const h = mailHtml(V);
    expect(h.match(/Odhlásit se jedním klikem/g)?.length).toBe(2);
    expect(h.match(/href="https:\/\/k\.cz\/m\/oabc"/g)?.length).toBe(2);
    expect(h.indexOf("Obchodní sdělení")).toBeLessThan(h.lastIndexOf("Kolena ti"));
    expect(h).toContain("kvůli tréninku u nás");
    expect(mailText(V)).toContain("Obchodní sdělení");
    expect(mailText(V)).toContain("https://k.cz/m/oabc");
  });

  it("nie je to text na bielom: kréma a zelená hlavička", () => {
    const h = mailHtml(V);
    expect(h).toContain("#F6F3EA");
    expect(h).toContain("#1A2E24");
    expect(h).toContain("PROČ TĚ TO BOLÍ");
  });

  it("rozozná bloky", () => {
    const b = blokyMailu("Text\n\n> Koleno je posel.\n\n## Jak poznáš\n- jedna\n- dve\n\n[Přečíst](https://x.cz/a)\n\n![foto](https://x.cz/a.jpg)");
    expect(b.map((x) => x.typ)).toEqual(["odsek", "veta", "box", "tlacidlo", "obrazok"]);
  });

  it("nepustí HTML ani cudzí protokol", () => {
    const h = mailHtml({ ...V, telo: "<script>alert(1)</script>\n\n[klik](javascript:alert(1))" });
    expect(h).not.toContain("<script>");
    expect(h).not.toContain('href="javascript');
    expect(kontrolaTextu({ predmet: "a", nadpis: "b", telo: "[x](ftp://y)" }).length).toBe(1);
    expect(kontrolaTextu({ predmet: "a", nadpis: "b", telo: "{meno}" }).length).toBe(1);
    expect(kontrolaTextu({ predmet: "a", nadpis: "b", telo: "Ahoj {oslovení}" })).toEqual([]);
  });

  it("potvrdzovací mail nie je obchodné oznámenie", () => {
    const h = mailHtml({ ...V, bezOznacenia: true, pataText: "Pokud jsi o to nežádal(a), nic nedělej." });
    expect(h).not.toContain("Obchodní sdělení");
    expect(h).not.toContain("Odhlásit");
    expect(h).toContain("nic nedělej");
  });

  it("vianočný vzhľad zapína len druh vanoce: záveje, vločky a lístok s útržkom", () => {
    const telo = "Ahoj {oslovení},\n\n## Vánoční poukaz\n- Vstupní diagnostika – 1 000 Kč\n- Každá hodina navíc – 1 000 Kč\n- Platí 6 měsíců, uplatní ho ten, kdo s ním přijde";
    const h = mailHtml({ ...V, druh: "vanoce", telo, zaklad: "https://k.cz" });
    expect(h).toContain("https://k.cz/mail/vanoce-zaveje.png");
    expect(h).toContain("https://k.cz/mail/vanoce-vlocky.png");
    expect(h).toContain("VESELÉ VÁNOCE");
    expect(h).toContain("6 měsíců");
    expect(h).toContain("uplatní ho ten, kdo s ním přijde");
    expect(h).not.toContain("✓"); // lístok, nie box s fajkami
    expect(h.match(/Odhlásit se jedním klikem/g)?.length).toBe(2);
    const bezny = mailHtml({ ...V, druh: "darcek", telo });
    expect(bezny).not.toContain("vanoce-");
    expect(bezny).toContain("✓");
  });

  it("útržok lístka vezme len položku „Platí …“", () => {
    expect(utrzokListka("Platí 6 měsíců, uplatní ho ten, kdo s ním přijde")).toEqual({ velke: "6 měsíců", male: "uplatní ho ten, kdo s ním přijde" });
    expect(utrzokListka("Platí půl roku")).toEqual({ velke: "půl roku", male: "" });
    expect(utrzokListka("Vstupní diagnostika – 1 000 Kč")).toBeNull();
  });

  it("každý druh z ponuky má nadpis v šablóne (inak by výber druhu ticho prepol mail)", () => {
    for (const k of ["darcek", "vanoce"]) expect(NAZVY_DRUHOV[k]).toBeTruthy();
  });
});
