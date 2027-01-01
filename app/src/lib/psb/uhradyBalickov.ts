/**
 * AKO DLHO KLIENTI PLATIA (Jerry, 1. 1. 2027: „koľko v priemere trvá medzi
 * založením balíčka / prvou hodinou z nového a platbou").
 *
 * Meria sa od začiatku balíčka (prvý tréning z neho) po deň, keď naň prišli
 * celé peniaze. Ktorá platba patrí ktorému balíčku, rozhoduje jediné pravidlo
 * `dlhyKlientov`; tu sa nič nepáruje. Kto zaplatil vopred, čakal 0 dní.
 * Otvorené dlhy v priemere nie sú, lebo ich koniec nikto nepozná.
 */
import { normName } from "./format";

export type UhradaBalicka = { klient: string; od: string; zaplatene: string; cena: number };

/** Platba o viac než 45 dní staršia než balíček je posun v starých platbách, nie platba vopred (Gerich −200 dní). */
const NAJVIAC_VOPRED = 45;
/** Úvodný tréning nie je balíček; platí sa na mieste alebo s prvým balíčkom. */
const UVODNY_KC = 1100;

/** Banka a zošit prídu do Kokpitu s oneskorením; o tri dni dlhšie ešte nie je výnimka. */
const REZERVA = 3;
/** Kto ešte žiadny balíček nezaplatil, na toho upozorní po dvoch týždňoch. */
const BEZ_ZVYKU = 14;

const rozdiel = (od: string, po: string) => Math.round((Date.parse(`${po.slice(0, 10)}T00:00:00Z`) - Date.parse(`${od.slice(0, 10)}T00:00:00Z`)) / 86400000);
const cakanie = (uhrady: UhradaBalicka[] | undefined) => (uhrady || [])
  .filter((u) => u.cena > UVODNY_KC)
  .map((u) => ({ klient: u.klient, dni: rozdiel(u.od, u.zaplatene) }))
  .filter((x) => Number.isFinite(x.dni) && x.dni >= -NAJVIAC_VOPRED)
  .map((x) => ({ ...x, dni: Math.max(0, x.dni) }));
const priemer = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
/** „1 deň, 3 dni, 7 dní" */
export const dniText = (n: number) => `${n} ${n === 1 ? "deň" : n >= 2 && n <= 4 ? "dni" : "dní"}`;

export type SuhrnUhrad = { pocet: number; priemer: number; vcas: number; priemerNeskorych: number; najdlhsie: number };

export function suhrnUhrad(uhrady: UhradaBalicka[] | undefined): SuhrnUhrad | null {
  const xs = cakanie(uhrady).map((x) => x.dni);
  if (!xs.length) return null;
  const neskore = xs.filter((d) => d > 0);
  return {
    pocet: xs.length, priemer: priemer(xs), vcas: xs.length - neskore.length,
    priemerNeskorych: neskore.length ? priemer(neskore) : 0, najdlhsie: Math.max(...xs),
  };
}

/** Jedna veta o všetkých klientoch. */
export function vetaSuhrnu(s: SuhrnUhrad): string {
  return `Od 1. 10. 2026 prišla platba v priemere ${dniText(s.priemer)} po začiatku balíčka (${s.pocet} zaplatených). `
    + `Vopred alebo v deň začiatku: ${s.vcas}. Ostatné v priemere po ${s.priemerNeskorych} dňoch, najdlhšie ${dniText(s.najdlhsie)}.`;
}

/** Ako platí tento klient; null, keď ešte žiadny balíček nezaplatil. */
export function zvykKlienta(uhrady: UhradaBalicka[] | undefined, klient: string): { pocet: number; priemer: number; najdlhsie: number } | null {
  const k = normName(klient);
  const xs = cakanie(uhrady).filter((x) => normName(x.klient) === k).map((x) => x.dni);
  return xs.length ? { pocet: xs.length, priemer: priemer(xs), najdlhsie: Math.max(...xs) } : null;
}

/** „čaká 3 dni, minule zaplatil po 7 dňoch" — či je to u neho bežné, alebo sa treba ozvať. */
export function vetaCakania(uhrady: UhradaBalicka[] | undefined, klient: string, od: string, dnes: string): { text: string; dlhsie: boolean } {
  const caka = Math.max(0, rozdiel(od, dnes));
  const z = zvykKlienta(uhrady, klient);
  const zaciatok = `čaká ${dniText(caka)}`;
  if (!z) return { text: zaciatok, dlhsie: caka > BEZ_ZVYKU };
  const po = (n: number) => `po ${n} ${n === 1 ? "dni" : "dňoch"}`;
  const zvyk = z.najdlhsie === 0 ? "doteraz platba vopred alebo v deň začiatku"
    : z.pocet === 1 ? `minule platba ${po(z.priemer)}`
      : z.priemer === 0 ? `doteraz platba najneskôr ${po(z.najdlhsie)}` : `doteraz platba v priemere ${po(z.priemer)}`;
  return { text: `${zaciatok}, ${zvyk}`, dlhsie: caka > z.najdlhsie + REZERVA };
}
