/**
 * PLATBA BEZ BALÍČKA (Jerry, 2. 12. 2026: „podľa mňa by to malo sedieť").
 *
 * Opačný smer — balíček bez platby — je dlh (`dlhyKlientov`). Platba, ktorá
 * nemá na čo ísť, sa dovtedy tvárila ako „vopred" a nikto sa na ňu nepýtal
 * (Miřejovský: 6 590 Kč bez zapísaného balíčka).
 *
 * Nový výpočet peňazí sa nezavádza: zvyšok po rozdelení platieb na balíčky je
 * ten istý (`nezaplateneZKokpitu`). Počíta sa dvakrát, k 30. 11. a dnes, a hlási
 * sa len to, o koľko NARÁSTOL — starší stav sa prijal tak, ako bol. Platba má
 * 14 dní, aby k nej balíček vznikol prvým tréningom. Bitcoin s kurzovým
 * rozdielom do 10 % minie balíček celý, takže zvyšok nenechá.
 */
import { nezaplateneZKokpitu, type BalicekDlh, type PlatbaDlh } from "./dlhKlienta";
import { normName } from "./format";

export const PLATBY_OD = "2026-12-01";
const DEN_PRED = "2026-11-30";
export const DNI_NA_BALICEK = 14;
/** Menší rozdiel je zaokrúhlenie, nie platba. */
const MIN_KC = 50;

export type PlatbaBezBalicka = { klient: string; suma: number; datum: string };

const den = (s: string) => String(s || "").slice(0, 10);

export function platbyBezBalicka(
  balicky: (BalicekDlh & { klient: string })[],
  platby: (PlatbaDlh & { klient: string })[],
  dnes: string,
  viazane?: Map<string, string>,
): PlatbaBezBalicka[] {
  const hranica = new Date(Date.parse(`${dnes}T00:00:00Z`) - DNI_NA_BALICEK * 86400000).toISOString().slice(0, 10);
  if (hranica < PLATBY_OD) return [];
  const out: PlatbaBezBalicka[] = [];
  const kluce = new Set(platby.filter((p) => !p.zruseneAt && p.suma > 0 && den(p.datum) >= PLATBY_OD && den(p.datum) <= hranica).map((p) => normName(p.klient)));
  for (const k of kluce) {
    const pl = platby.filter((p) => normName(p.klient) === k && !p.zruseneAt && den(p.datum) <= hranica);
    const ba = balicky.filter((b) => normName(b.klient) === k && !b.zruseneAt && den(b.platnostOd) <= dnes);
    const zvysok = (b: typeof ba, p: typeof pl): number => {
      const z = { kc: 0 };
      nezaplateneZKokpitu(b, p, undefined, z, viazane);
      return z.kc;
    };
    const nove = pl.filter((p) => den(p.datum) >= PLATBY_OD);
    // Kto v Kokpite nemá ani jeden balíček, tomu nie je čo rozdeliť — celá nová platba visí.
    const maBalicek = ba.some((b) => (b.cena || 0) > 0);
    const noveKc = nove.reduce((a, p) => a + p.suma, 0);
    const navyse = maBalicek
      ? zvysok(ba, pl) - zvysok(ba.filter((b) => den(b.platnostOd) <= DEN_PRED), pl.filter((p) => den(p.datum) <= DEN_PRED))
      : noveKc;
    const suma = Math.round(Math.min(navyse, noveKc));
    if (suma < MIN_KC) continue;
    const posledna = [...nove].sort((a, b) => den(b.datum).localeCompare(den(a.datum)))[0];
    out.push({ klient: posledna.klient, suma, datum: den(posledna.datum) });
  }
  return out;
}
