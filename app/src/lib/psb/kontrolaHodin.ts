/**
 * ZAPLATENÉ HODINY = ODTRÉNOVANÉ HODINY (od 1. 12. 2026).
 *
 * Jerry, 1. 12. 2026: „zahrajme sa, že všetko sedí… ale odteraz to budeme
 * úpenlivo sledovať." Pozadie: Martin Vaško mal od februára 7 tréningov, za
 * ktoré nikto nezaplatil, a nevidela to žiadna kontrola. Každá sa pýtala
 * „sedí zostatok v tomto balíčku?" a karta klienta pri novom balíčku začína
 * na jeho hodinách — tréning z medzery medzi balíčkami sa tak nikam
 * nezapočíta. Kniha hodín sa nevynuluje nikdy.
 *
 * KNIHA HODÍN: zostatok z karty k 30. 11. 2026 (to je dohoda „všetko
 * sedí") + hodiny ZAPLATENÝCH balíčkov, ktoré začali od 1. 12. − odtrénované
 * hodiny od 1. 12. (bez tréningov zdarma). Doplnenie a prenesené hodiny sa
 * nepripočítavajú: sú to nevyčerpané hodiny, ktoré v knihe už sú — inak by
 * vzniklo presne to, čo Vaškovi v máji (doplnenie 6 h namiesto 1).
 *
 * NÁLEZ: karta tvrdí viac hodín, než ukazuje kniha. Opačný smer (kniha viac
 * než karta) je bežný a nehlási sa — hodiny prepadli s platnosťou, alebo bol
 * balíček ukončený s vrátením peňazí.
 */
import { zostatokKokpitu, type BalicekPreZostatok, type SedeniePreZostatok } from "./zostatokKokpitu";
import { normName } from "./format";

/** Deň, od ktorého sa kniha vedie. Dovtedy platí to, čo ukazovala karta. */
export const KNIHA_HODIN_OD = "2026-12-01";
const DEN_PRED = "2026-11-30";

export type KontrolaHodin = {
  /** Zostatok z karty k 30. 11. 2026 — východisko, ktoré sme prijali. */
  vychodzi: number;
  /** Hodiny zaplatených balíčkov, ktoré začali od 1. 12. */
  kupene: number;
  /** Odtrénované hodiny od 1. 12. (bez tréningov zdarma). */
  odtrenovane: number;
  /** vychodzi + kupene − odtrenovane */
  kniha: number;
  /** Čo dnes ukazuje karta klienta. */
  karta: number;
  /** karta − kniha; kladné = karta tvrdí viac, než bolo zaplatené. */
  rozdiel: number;
};

const den = (s: string) => String(s || "").slice(0, 10);
const jeDoplnenie = (b: BalicekPreZostatok) => /^\s*(doplnenie|prenesen)/i.test(b.nazov || "") || !!b.kotva;

/**
 * NEVYČERPANÉ HODINY Z BALÍČKA, KTORÝ SKONČIL TESNE PRED KNIHOU (2. 12. 2026,
 * Vítězslav Papiež): predplatné mu skončilo 27. 11. s 3 h, od 1. 12. sa 2 z nich
 * preniesli. K 30. 11. aktívny balíček nemal, takže východisko bolo 0 a kniha
 * hlásila 2 h navyše. Uzná sa, čo sa od 1. 12. naozaj prenieslo alebo doplnilo,
 * najviac však toľko, koľko mu z toho balíčka ostalo — doplnenie 6 h z jednej
 * ostávajúcej (Vaško) je ďalej nález.
 */
function prenosSpredKnihy(
  balicky: BalicekPreZostatok[], klient: string, sedenia: SedeniePreZostatok[], dnes: string, zadarmo: Set<string>, nezaplatene: Set<string>,
): number {
  const k = normName(klient);
  const moje = balicky.filter((b) => normName(b.klient) === k && !b.zruseneAt);
  const riadne = moje.filter((b) => !jeDoplnenie(b) && den(b.platnostOd) <= DEN_PRED);
  if (riadne.some((b) => !b.platnostDo || den(b.platnostDo) >= DEN_PRED)) return 0; // aktívny k 30. 11. — je vo východisku
  const koniec = riadne.filter((b) => !b.ukonceny).map((b) => den(b.platnostDo as string)).sort().pop();
  if (!koniec) return 0;
  const ostalo = Math.max(0, zostatokKokpitu(balicky, klient, sedenia, koniec, zadarmo, nezaplatene)?.zostatok ?? 0);
  const hodinyPrenosu = (b: BalicekPreZostatok) => jeDoplnenie(b) ? b.hodiny || 0 : b.prenesene || 0;
  const sucet = (od: (d: string) => boolean) => moje.filter((b) => od(den(b.platnostOd))).reduce((n, b) => n + hodinyPrenosu(b), 0);
  const uzPrenesene = sucet((d) => d >= koniec && d <= DEN_PRED);
  return Math.min(Math.max(0, ostalo - uzPrenesene), sucet((d) => d >= KNIHA_HODIN_OD && d <= dnes));
}

export function kontrolaHodin(
  balicky: BalicekPreZostatok[],
  klient: string,
  sedenia: SedeniePreZostatok[],
  dnes: string,
  zadarmo: Set<string> = new Set(),
  nezaplatene: Set<string> = new Set(),
): KontrolaHodin | null {
  if (dnes < KNIHA_HODIN_OD) return null;
  const k = normName(klient);
  const teraz = zostatokKokpitu(balicky, klient, sedenia, dnes, zadarmo, nezaplatene);
  if (!teraz || teraz.pausal) return null;
  const predtym = zostatokKokpitu(balicky, klient, sedenia, DEN_PRED, zadarmo, nezaplatene);
  let vychodzi = predtym && !predtym.pausal ? predtym.zostatok : 0;
  vychodzi += prenosSpredKnihy(balicky, klient, sedenia, dnes, zadarmo, nezaplatene);
  let kupene = 0;
  for (const b of balicky) {
    if (normName(b.klient) !== k || b.zruseneAt || jeDoplnenie(b)) continue;
    const od = den(b.platnostOd);
    if (od < KNIHA_HODIN_OD || od > dnes) continue;
    if (nezaplatene.has(`${k}|${od}`)) continue;
    kupene += Math.max(0, (b.hodiny || 0) - (b.prenesene || 0));
  }
  let odtrenovane = 0;
  for (const s of sedenia) {
    const d = den(s.date);
    if (normName(s.client) !== k || d < KNIHA_HODIN_OD || d > dnes || zadarmo.has(`${k}|${d}`)) continue;
    odtrenovane += (s.duration || 60) / 60;
  }
  const kniha = vychodzi + kupene - odtrenovane;
  return { vychodzi, kupene, odtrenovane, kniha, karta: teraz.zostatok, rozdiel: Math.round((teraz.zostatok - kniha) * 10) / 10 };
}

/** Má sa to hlásiť? Pol hodiny je zaokrúhlenie, nie nález. */
export const nesedia = (k: KontrolaHodin | null | undefined): boolean => !!k && k.rozdiel >= 1;
