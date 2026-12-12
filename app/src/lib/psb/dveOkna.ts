/**
 * Pomer dvoch okien vedľa seba: 0 = ľavé zbalené na pásik, 1 = pravé
 * zbalené, inak podiel ľavého. Pod tretinu šírky sa už nedá čítať, preto
 * medzi „zbalené“ a najužším oknom nič nie je.
 */
export const POMER = 0.55;
const MIN = 0.3;
const MAX = 0.7;
const ZASTAVKY = [0, MIN, POMER, MAX, 1];

export function pomerZTahu(x: number): number {
  if (!Number.isFinite(x)) return POMER;
  if (x < MIN / 2) return 0;
  if (x > (1 + MAX) / 2) return 1;
  return Math.min(MAX, Math.max(MIN, x));
}

/** Šípka: najbližšia zastávka daným smerom. */
export function dalsiaZastavka(p: number, smer: -1 | 1): number {
  const dalsie = smer > 0 ? ZASTAVKY.filter((z) => z > p + 0.02) : ZASTAVKY.filter((z) => z < p - 0.02).reverse();
  return dalsie[0] ?? p;
}

export const pomerZPamati = (s: string | null): number => (s === null || s === "" ? POMER : pomerZTahu(Number(s)));
