/**
 * ZRUŠENÉ TRÉNINGY ZA MESIAC (Jerry, 4. 12. 2026: „do prezentácie aj do
 * vyhodnotenia mesiaca by som pridal aj počet zrušených tréningov").
 *
 * Zdroj je `kal_zmeny` (druh `zrusene`): tréning, ktorý z Google kalendára
 * zmizol. Rozhoduje deň PÔVODNÉHO termínu (`pred`), nie deň, keď to appka
 * zbadala — zrušenie 3. 12. ohlásené 26. 11. patrí decembru.
 *
 * Zrušenie nie je každý zmiznutý termín. Nepočíta sa:
 *  - „presunuli sme…" — hodina sa odtrénovala inokedy, nič sa nestratilo,
 *  - „chyba v zápise" — v kalendári bolo niečo, čo tréning nebol,
 *  - „Starý záznam…" — nespárované presuny spred 1. 10. 2026, uzavreté s Jerrym.
 * Zmiznutý termín bez vysvetlenia sa počíta: kým nikto nepovie inak, hodina sa
 * nekonala.
 *
 * Sleduje sa od 31. 7. 2026 (pripojenie kalendárov), preto prvý celý mesiac
 * je august. Skôr odpoveď NEEXISTUJE — nie je to nula a do priemeru nepatrí.
 */
export const ZRUSENE_OD = "2026-08";

export function jeZrusenyTrening(poznamka: string | null | undefined): boolean {
  const p = String(poznamka || "").trim().toLowerCase();
  return !(p.startsWith("presunuli") || p.startsWith("chyba v zápise") || p.startsWith("starý záznam"));
}

/** Počet zrušených tréningov po mesiacoch pôvodného termínu (od `ZRUSENE_OD`). */
export function zruseneMesacne(rows: { pred: string | null; uid: string; poznamka: string | null }[]): Record<string, number> {
  const videne = new Map<string, Set<string>>();
  for (const r of rows) {
    const den = String(r.pred || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(den) || den.slice(0, 7) < ZRUSENE_OD || !jeZrusenyTrening(r.poznamka)) continue;
    // Ten istý termín ohlásený dvakrát je jedno zrušenie.
    const m = den.slice(0, 7);
    (videne.get(m) || videne.set(m, new Set()).get(m)!).add(`${r.uid}|${den}`);
  }
  return Object.fromEntries([...videne].map(([m, s]) => [m, s.size]));
}

/** Hodnota do reportu: počet, nula pri sledovanom mesiaci bez zrušení, inak bez údaja. */
export function zruseneZaMesiac(mapa: Record<string, number> | undefined, mesiac: string): number | undefined {
  if (!mapa || mesiac < ZRUSENE_OD) return undefined;
  return mapa[mesiac] ?? 0;
}
