// 6M proces sa počíta z počtu předplatných (Jerry, 21. 10. 2026 — Vaško).
import { describe, expect, it } from "bun:test";

import { EMPTY_DATA } from "./types";
import { sixMClientSet, zaciatkyPredplatneho } from "./compute";

const data = (x: object) => ({ ...EMPTY_DATA, ...x }) as never;

describe("6M z předplatného", () => {
  it("mesiac = počet předplatných, nie kalendár; ten istý predaj v oboch zdrojoch je jeden", () => {
    const d = data({
      services: [
        { client: "Martin Vaško", date: "2026-02-17", description: "OFF - 6h BEZ viazanosti", is6m: false },
        { client: "Martin Vaško", date: "2026-04-01", description: "OFF - 6h S viazanostou", is6m: true },
        { client: "Martin Vaško", date: "2026-05-19", description: "OFF - 6h S viazanostou", is6m: true },
        { client: "Martin Vaško", date: "2026-07-13", description: "OFF - 6h S viazanostou", is6m: true },
      ],
      historiaBalickov: [{ client: "Martin Vaško", package: "OFF - 6h S viazanostou", validFrom: "2026-07-13" }],
      balickyKokpit: [{ klient: "Martin Vaško", nazov: "6h Předplatné", hodiny: 6, platnostOd: "2026-08-17", platnostDo: "2026-09-16" }],
    });
    // Balíček z februára sa nepočíta; 13. 7. je v oboch zdrojoch raz.
    expect(zaciatkyPredplatneho(d).get("Martin Vaško")).toEqual(["2026-04-01", "2026-05-19", "2026-07-13", "2026-08-17"]);
  });
  it("kto nemá předplatné dva mesiace, v procese nie je", () => {
    const d = data({ balickyKokpit: [{ klient: "X", nazov: "6h Předplatné", hodiny: 6, platnostOd: "2026-01-05", platnostDo: "2026-02-04" }] });
    expect(sixMClientSet(d).has("X")).toBe(false);
  });
  it("predĺžené předplatné (freeze 8 týždňov) drží klienta v procese", () => {
    const dnes = new Date().toISOString().slice(0, 10);
    const pred = (n: number) => new Date(Date.parse(`${dnes}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
    const d = data({ balickyKokpit: [{ klient: "Y", nazov: "6h Předplatné", hodiny: 6, platnostOd: pred(80), platnostDo: pred(-6) }] });
    expect(sixMClientSet(d).has("Y")).toBe(true);
  });
});

describe("předplatné zaplatené vopred (Robin Martinek, 21. 10. 2026)", () => {
  it("platba na předplatné po skončení posledného sa počíta ako ďalší mesiac", () => {
    const d = data({
      balickyKokpit: [
        { klient: "Robin Martinek", nazov: "OFF - 6h S viazanostou", hodiny: 6, platnostOd: "2026-08-03", platnostDo: "2026-09-02" },
        { klient: "Robin Martinek", nazov: "OFF - 6h S viazanostou", hodiny: 8, platnostOd: "2026-09-21", platnostDo: "2026-10-20" },
      ],
      platbyKokpit: [
        { klient: "Robin Martinek", datum: "2026-09-21", suma: 6990 },
        { klient: "Robin Martinek", datum: "2026-10-16", suma: 6990 },
      ],
    });
    expect(zaciatkyPredplatneho(d).get("Robin Martinek")).toEqual(["2026-08-03", "2026-09-21", "2026-10-16"]);
  });
});
