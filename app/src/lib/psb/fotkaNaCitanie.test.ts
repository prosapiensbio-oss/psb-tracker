import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { bajtyDataUri, jeFotka, jeHeic, rozmerNaCitanie } from "./fotkaNaCitanie";

describe("fotka zošita na čítanie", () => {
  it("HEIC spozná podľa typu aj podľa prípony (Chrome dáva niekedy prázdny typ)", () => {
    expect(jeHeic({ type: "image/heic", name: "IMG_1.HEIC" })).toBe(true);
    expect(jeHeic({ type: "", name: "IMG_1.HEIC" })).toBe(true);
    expect(jeHeic({ type: "image/heif", name: "a" })).toBe(true);
    expect(jeHeic({ type: "image/jpeg", name: "a.jpg" })).toBe(false);
  });
  it("fotka je image/* alebo známa prípona; PDF nie", () => {
    expect(jeFotka({ type: "", name: "strana.heic" })).toBe(true);
    expect(jeFotka({ type: "image/png", name: "x" })).toBe(true);
    expect(jeFotka({ type: "application/pdf", name: "x.pdf" })).toBe(false);
  });
  it("zmenší dlhšiu stranu na 2400 px, pomer drží, malú nezväčší", () => {
    expect(rozmerNaCitanie(4032, 3024)).toEqual({ w: 2400, h: 1800 });
    expect(rozmerNaCitanie(3024, 4032)).toEqual({ w: 1800, h: 2400 });
    expect(rozmerNaCitanie(800, 600)).toEqual({ w: 800, h: 600 });
  });
  it("počíta bajty z data URI", () => {
    expect(bajtyDataUri("data:image/jpeg;base64,QUJD")).toBe(3);
  });
  it("karta Zošit posiela fotky cez prevod, nie surové", () => {
    const zdroj = readFileSync(new URL("../../components/psb/Zosit.tsx", import.meta.url).pathname, "utf8");
    expect(zdroj).toContain("map(fotkaNaCitanie)");
    expect(zdroj).not.toContain("readAsDataURL");
    expect(zdroj).toContain(".heic");
  });
});
