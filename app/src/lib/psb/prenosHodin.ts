/**
 * KOĽKO HODÍN SA NAOZAJ PRENESIE (13. 12. 2026).
 *
 * Presun sa odklikáva TRI DNI PRED koncom platnosti, s hodinami, ktoré klient
 * mal v tej chvíli. Jan Kral mal 8. 12. ráno 2 h, Jerry klikol „2 h presunuté“
 * a večer o 18:00 ešte trénoval — zostala mu jedna. Do decembra sa aj tak
 * preniesli dve, jedna hodina sa zarátala dvakrát a karta s odkazom sa rozišli
 * (−1 h verzus 1 h).
 *
 * Preto sa pri zakladaní ďalšieho balíčka presun zreže na to, čo klientovi
 * na konci platnosti NAOZAJ zostalo. Strop `null` = zvyšok nepoznáme (nový
 * balíček po prestávke) a platí to, čo človek odklikol.
 */
export function prenosSoStropom(odkliknute: number, zostaloNaKonci: number | null): { prenesene: number; zrezane: number } {
  const chcel = Math.max(0, odkliknute);
  if (zostaloNaKonci == null || !Number.isFinite(zostaloNaKonci)) return { prenesene: chcel, zrezane: 0 };
  const prenesene = Math.min(chcel, Math.max(0, zostaloNaKonci));
  return { prenesene, zrezane: chcel - prenesene };
}
