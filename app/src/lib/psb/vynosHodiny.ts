/**
 * VÝNOS NA HODINU = zaplatené Kč ÷ kúpené hodiny (Jerry, 2. 12. 2026).
 *
 * Zľava ho zníži. Prenesené a doplnené hodiny nie — klient ich zaplatil
 * v pôvodnom balíčku a len ich odchodí neskôr. Tréning zdarma pridá hodinu
 * bez koruny. Nezaplatený balíček sa neráta. Len balíčky z Kokpitu od 1. 10.
 * 2026: staršie ceny sedení majú v 19 % nulu a priemer z nich klamal.
 */
import { normName } from "./format";
import { KOKPIT_OD } from "./sedeniaZKalendara";
import type { BalicekPreZostatok } from "./zostatokKokpitu";

export function vynosHodiny(balicky: BalicekPreZostatok[], klient: string, nezaplatene: Set<string>, zdarma: Set<string>): number | null {
  const k = normName(klient);
  let kc = 0, h = 0;
  for (const b of balicky) {
    const od = String(b.platnostOd || "").slice(0, 10);
    if (normName(b.klient) !== k || b.zruseneAt || b.kotva || b.ukonceny || od < KOKPIT_OD) continue;
    if (!((b.cena || 0) > 0) || !((b.hodiny || 0) > 0) || /^\s*(doplnenie|prenesen|[uú]vodn)/i.test(b.nazov) || nezaplatene.has(`${k}|${od}`)) continue;
    kc += b.cena || 0;
    h += Math.max(0, (b.hodiny || 0) - (b.prenesene || 0));
  }
  if (!h) return null;
  for (const z of zdarma) { const i = z.lastIndexOf("|"); if (z.slice(0, i) === k && z.slice(i + 1) >= KOKPIT_OD) h += 1; }
  return kc / h;
}
