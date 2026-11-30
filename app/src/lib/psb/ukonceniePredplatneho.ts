/**
 * PREDČASNÉ UKONČENIE PŘEDPLATNÉHO (Jerry, 30. 11. 2026: „upraviť Kokpit podľa
 * zmluvy"). Podmienky spolupráce 6M, čl. 4.9–4.10: pri predčasnom ukončení
 * klient uhradí poplatok 30 % z hodnoty neodcvičených hodín, alebo môže
 * zvyšné hodiny bezplatne previesť na inú osobu.
 *
 * Výklad, ktorý Kokpit počíta (napísaný, aby sa dal zmeniť na jednom mieste):
 *  - neodcvičené hodiny = mesiace, ktoré do konca 6-mesačného záväzku ešte
 *    neboli (bežiaci mesiac je zaplatený celý, čl. 4.8 — jeho zvyšok prepadá
 *    alebo sa prevedie),
 *  - hodnota = počet zostávajúcich mesiacov × cena mesiaca,
 *  - poplatok = 30 % z nej, zaokrúhlené na koruny. Suma sa dá pred zápisom
 *    prepísať — rozhoduje dohoda s klientom.
 * Vracanie peňazí (`ukoncenieBalicka.ts`, Baláž) ostáva pre Balíček.
 */
export const POPLATOK_UKONCENIA = 0.3;
/** Názov položky s poplatkom — nie je to balíček s hodinami. */
export const NAZOV_POPLATKU_UKONCENIA = "Poplatok — predčasné ukončenie předplatného";
export const ZAVAZOK_MESIACOV = 6;
/** Předplatné s medzerou do mesiaca sú jeden záväzok — ako `pokracovaniePredplatneho`. */
const MEDZERA_DNI = 31;
const posun = (d: string, n: number) => new Date(Date.parse(`${d.slice(0, 10)}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Koľký mesiac 6-mesačného záväzku je obdobie začínajúce `od` (1–6). */
export function mesiacZavazku(obdobia: { od: string; do: string }[], od: string): number {
  const xs = [...obdobia].map((o) => ({ od: o.od.slice(0, 10), do: o.do.slice(0, 10) })).sort((a, b) => a.od.localeCompare(b.od));
  let zaciatok = od.slice(0, 10);
  for (let zmena = true; zmena;) {
    zmena = false;
    for (const o of xs) if (o.od < zaciatok && o.do >= posun(zaciatok, -MEDZERA_DNI)) { zaciatok = o.od; zmena = true; }
  }
  const poradie = new Set(xs.filter((o) => o.od >= zaciatok && o.od <= od.slice(0, 10)).map((o) => o.od)).size || 1;
  return ((poradie - 1) % ZAVAZOK_MESIACOV) + 1;
}

export function poplatokUkoncenia(v: { mesiac: number; cenaMesiaca: number }): { zostavaMesiacov: number; hodnota: number; poplatok: number } {
  const zostavaMesiacov = Math.max(0, ZAVAZOK_MESIACOV - Math.min(ZAVAZOK_MESIACOV, Math.max(1, Math.round(v.mesiac))));
  const hodnota = Math.round(zostavaMesiacov * Math.max(0, Number(v.cenaMesiaca) || 0));
  return { zostavaMesiacov, hodnota, poplatok: Math.round(hodnota * POPLATOK_UKONCENIA) };
}

const datumSk = (iso: string) => { const [r, m, d] = iso.slice(0, 10).split("-").map(Number); return `${d}. ${m}. ${r}`; };
const kc = (n: number) => Math.round(n).toLocaleString("sk-SK").replace(/[\s ]/g, " ");

/** Poznámka k ukončenému předplatnému — začína „ukončené <dátum>" kvôli `jeUkonceny`. */
export function poznamkaUkonceniaPredplatneho(v: { den: string; mesiac: number; poplatok: number; prevodNa?: string; prevedeneHodin?: number }): string {
  const zaklad = `ukončené ${datumSk(v.den)} predčasne v ${v.mesiac}. mesiaci zo ${ZAVAZOK_MESIACOV}`;
  if (v.prevodNa) return `${zaklad} — ${v.prevedeneHodin ?? 0} h prevedené na ${v.prevodNa} (čl. 4.10), bez poplatku`;
  return `${zaklad} — poplatok ${kc(v.poplatok)} Kč (30 %, čl. 4.9)`;
}
