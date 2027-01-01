/**
 * NOVOROČNÁ SMS S ČÍSLAMI KLIENTA.
 *
 * Jerry, 1. 1. 2027: vinš klientom, „a či by sa to dalo nejako personalizovať".
 * Číslo je len také, ktoré poteší: počet tréningov a buď „ani jeden mesiac bez
 * tréningu", alebo najsilnejší mesiac. Kto má za rok menej ako 20, dostane vinš
 * bez čísla. Porovnanie s minulým rokom ani zrušené tréningy tu nie sú zámerne —
 * vo vinši by zneli ako výčitka.
 *
 * DETI vlastnú správu nemajú. Mama (`zastupcaKlienta`) dostane jednu, so súčtom
 * za seba aj deti.
 */
import { normName } from "./format";
import { krstneMeno, zastupcaKlienta } from "./narodeniny";
import { bezDiakritiky } from "./sms";
import { oslovenieDoSms } from "./smsSablony";

type Klient = { name: string; sessions: { date: string }[] };

/** Od koľkých tréningov za rok sa číslo píše. */
export const CISLO_OD = 20;

const MESIACE = ["lednu", "unoru", "breznu", "dubnu", "kvetnu", "cervnu", "cervenci", "srpnu", "zari", "rijnu", "listopadu", "prosinci"];

/** Rok, za ktorý sa vinšuje — od 15. 12. do 31. 1., inak `null` (ponuka sa skryje). */
export function rokVinsa(dnes: string): number | null {
  const [r, md] = [Number(dnes.slice(0, 4)), dnes.slice(5, 10)];
  return md >= "12-15" ? r : md <= "01-31" ? r - 1 : null;
}

const dniRoka = (c: Klient, rok: number) => c.sessions.map((s) => s.date.slice(0, 10)).filter((d) => d.startsWith(`${rok}-`));

const detiKlienta = (clients: Record<string, Klient>, meno: string, rok: number) =>
  Object.values(clients)
    .filter((c) => normName(zastupcaKlienta(c.name) || "") === normName(meno) && dniRoka(c, rok).length > 0);

/** Komu vinš patrí: trénoval od 15. 11. (sám alebo jeho dieťa) a nie je dieťa. */
export function prijemcoviaVinsa(clients: Record<string, Klient>, rok: number): string[] {
  const nedavno = (c: Klient) => dniRoka(c, rok).some((d) => d >= `${rok}-11-15`);
  return Object.values(clients)
    .filter((c) => !zastupcaKlienta(c.name) && (nedavno(c) || detiKlienta(clients, c.name, rok).some(nedavno)))
    .map((c) => c.name);
}

export function textVinsa(clients: Record<string, Klient>, meno: string, rok: number): string {
  const ahoj = `Ahoj ${oslovenieDoSms(meno)},`;
  const zaver = `Diky za duveru a do roku ${rok + 1} hlavne zdravi! Jerry a Terezka`;
  const dni = clients[meno] ? dniRoka(clients[meno], rok) : [];

  const deti = detiKlienta(clients, meno, rok);
  if (deti.length) {
    const spolu = dni.length + deti.reduce((n, d) => n + dniRoka(d, rok).length, 0);
    const mena = deti.map((d) => bezDiakritiky(krstneMeno(d.name)));
    const kto = dni.length ? ["ty", ...mena] : mena;
    const vymenovanie = kto.length > 1 ? `${kto.slice(0, -1).join(", ")} a ${kto[kto.length - 1]}` : kto[0];
    if (spolu >= CISLO_OD && kto.length > 1) return `${ahoj} ${vymenovanie} mate za rok ${rok} u nas dohromady ${spolu} treninku. ${zaver}`;
  }

  if (dni.length < CISLO_OD) return `${ahoj} prejeme ti krasny novy rok, hodne zdravi a radosti z pohybu. Diky, ze jsi s nami. Jerry a Terezka`;

  const poMesiacoch = MESIACE.map((_, i) => dni.filter((d) => Number(d.slice(5, 7)) === i + 1).length);
  const zaklad = `${ahoj} za rok ${rok} mas u nas ${dni.length} treninku`;
  if (poMesiacoch.every((n) => n > 0)) return `${zaklad} a ani jeden mesic bez treninku. ${zaver}`;
  const naj = Math.max(...poMesiacoch);
  // Dva rovnako silné mesiace: „nejvic v breznu" by nebola celá pravda.
  const jediny = poMesiacoch.filter((n) => n === naj).length === 1;
  return jediny ? `${zaklad}, nejvic v ${MESIACE[poMesiacoch.indexOf(naj)]} (${naj}). ${zaver}` : `${zaklad}. ${zaver}`;
}
