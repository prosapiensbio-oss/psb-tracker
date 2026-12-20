/**
 * PREDĹŽENIE ČLENSTVA — FREEZE (Jerry a Terezka, 30. 11. 2026: „predĺžiť
 * o 2 týždne Lucia Podolová, Barbora Vanková, Janka Malinová mali zranenia…
 * a ešte treba funkciu, že sa dajú tie členstvá predĺžiť o 8 týždňov").
 *
 * Podľa Podmienok spolupráce 6M (`zmluva6m.ts`):
 *  - čl. 4.6 — dlhodobá práceneschopnosť (choroba, zranenie): pozastavenie až
 *    na 8 týždňov s lekárskym potvrdením,
 *  - čl. 4.7 — raz za spoluprácu pozastavenie až na 7 dní (dovolenka).
 *
 * Predĺženie posunie KONIEC platnosti o daný počet dní. Hodiny ostávajú,
 * ďalší mesiac předplatného vznikne až po novom konci (zakladá ho prvý
 * tréning po konci, `pokracovaniePredplatneho`). Mesačná platba sa podľa
 * čl. 4.6 nepozastavuje — tu sa nemení nič na peniazoch.
 */
export type DovodZmrazenia = "zranenie" | "choroba" | "dovolenka" | "zatvorené štúdio";

export const DOVODY_ZMRAZENIA: { id: DovodZmrazenia; nazov: string; maxDni: number }[] = [
  { id: "zranenie", nazov: "zranenie", maxDni: 56 },
  { id: "choroba", nazov: "choroba", maxDni: 56 },
  { id: "dovolenka", nazov: "dovolenka (raz za spoluprácu, najviac 7 dní)", maxDni: 7 },
  /**
   * Zatvorené štúdio (Jerry, 20. 12. 2026: vianočná pauza 23. 12. – 3. 1.,
   * „tie tréningy nie sú zrušené, je proste zatvorené"). Dni, keď sa trénovať
   * nedalo vinou štúdia — nie je to klientov freeze z čl. 4.7, preto sa
   * nepočíta do „raz za spoluprácu" a nemá zmluvný strop 7 dní.
   */
  { id: "zatvorené štúdio", nazov: "zatvorené štúdio (sviatky, pauza)", maxDni: 31 },
];

export const posunDniZmrazenia = (den: string, n: number): string =>
  new Date(Date.parse(`${den.slice(0, 10)}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const dm = (d: string) => `${Number(d.slice(8, 10))}. ${Number(d.slice(5, 7))}.`;

/** Veta, prečo sa predĺžiť nedá; `null` = dá sa. */
export function chybaZmrazenia(v: {
  platnostOd: string;
  platnostDo: string | null;
  dni: number;
  dovod: string;
  zrusene?: boolean;
  /** Dovolenkový freeze už klient raz mal. */
  uzMalDovolenku?: boolean;
  /** Ďalšie balíčky toho istého klienta (bez doplnení), ktoré by sa s novým koncom prekryli. */
  neskorsie?: { nazov: string; od: string }[];
}): string | null {
  if (v.zrusene) return "Balíček je zrušený.";
  if (!v.platnostDo) return "Balíček nemá koniec platnosti — nie je čo predĺžiť.";
  const d = DOVODY_ZMRAZENIA.find((x) => x.id === v.dovod);
  if (!d) return "Vyber dôvod.";
  if (!Number.isInteger(v.dni) || v.dni < 1) return "Zadaj počet dní.";
  if (v.dni > d.maxDni) return d.id === "dovolenka" ? "Dovolenka je najviac 7 dní (čl. 4.7)." : d.id === "zatvorené štúdio" ? "Zatvorené štúdio najviac 31 dní naraz." : "Najviac 8 týždňov (čl. 4.6).";
  if (d.id === "dovolenka" && v.uzMalDovolenku) return "Dovolenkové pozastavenie už klient raz mal — podľa čl. 4.7 je raz za spoluprácu.";
  const novy = posunDniZmrazenia(v.platnostDo, v.dni);
  const prekryv = (v.neskorsie || []).filter((b) => b.od > v.platnostOd && b.od <= novy).sort((a, b) => a.od.localeCompare(b.od))[0];
  if (prekryv) return `Od ${dm(prekryv.od)} už beží ďalšie obdobie („${prekryv.nazov}“). Predĺž to, alebo ho najprv zruš — inak by sa dve obdobia prekryli.`;
  return null;
}

export function poznamkaZmrazenia(dni: number, dovod: string, dnes: string, staryKoniec: string): string {
  const tyzdne = dni % 7 === 0 ? `${dni / 7} ${dni / 7 === 1 ? "týždeň" : dni / 7 < 5 ? "týždne" : "týždňov"}` : `${dni} dní`;
  return `predĺžené o ${tyzdne} (${dovod}) ${dm(dnes)} — pôvodne do ${dm(staryKoniec)}`;
}
