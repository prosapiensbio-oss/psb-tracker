import { dnesPraha, terazPraha } from "./cas";
import { normName } from "./format";
import { jePredplatne } from "./nazvyProduktov";

/** Hodiny prenesené zo skončeného předplatného (najviac 2) — nie je to predaj. */
export const NAZOV_PRENESENYCH = "Prenesené hodiny";
/**
 * PLATNOSŤ SKONČILA, HODINY ZOSTALI.
 *
 * Jerry, 28. 9. 2026: „keď niekomu skončí platnosť členstva, ale ostane mu
 * tam nejako hodiny, chcem, aby ma notifikácie na to upozornili."
 *
 * Doteraz sa to nedozvedel od nikoho. Karta „Balíček dojde" hovorí o tom,
 * komu hodiny DOCHÁDZAJÚ, a klienta po platnosti zámerne neťahá dopredu —
 * lenže práve on je ten prípad, kde treba rozhodnúť, a to v deň, keď sa to
 * stane. O mesiac sa to už nedá: klient medzitým buď chodil, alebo nie.
 *
 * TRI MOŽNOSTI, KTORÉ Z TOHO PLYNÚ (Jerryho slovami)
 *
 *  1. **Prepadlo** — hodiny zaniknú. Nič sa nedopisuje.
 *  2. **Doplnenie členstva** — „má ako keby tréning zdarma, ale vlastne
 *     nemá, len ho odtrénuje nad rámec platnosti". Hodiny sa zapíšu ako
 *     doplnenie, takže ich appka ďalej odpočítava.
 *  3. **Pri predplatnom** to isté, alebo **presun do ďalšieho balíčka —
 *     najviac dve hodiny**. Zvyšok nad dve hodiny prepadá aj tu; preniesť
 *     celé nedočerpané členstvo by znamenalo, že platnosť neznamená nič.
 *
 * Appka nerozhoduje, ktorá z nich platí — to je vec dohody s klientom.
 * Ponúkne ich a zapíše, na čom sa Jerry rozhodol.
 */

export const PRESUN_MAX_HODIN = 2;

/** Koľko dní pred koncom platnosti sa začne upozorňovať. */
export const VOPRED_DNI = 3;

export type KlientPlatnost = {
  name: string;
  status: string;
  primaryTrainer: string;
  membership: string;
  packageRemaining: number;
  packageValidTo: string;
  clientType: string;
};

export type ZostavaPoPlatnosti = {
  meno: string;
  trener: string;
  membership: string;
  hodin: number;
  platnostDo: string;
  /** Záporné = koľko dní ešte zostáva; 0 a viac = koľko dní je po platnosti. */
  dni: number;
  /** Predplatné má navyše možnosť presunu do ďalšieho balíčka. */
  predplatne: boolean;
  /** Koľko hodín sa smie preniesť; 0 pri balíčku (presun sa neponúka). */
  presunHodin: number;
  /** Hodiny, ktoré si do konca platnosti ešte odtrénuje podľa kalendára — v `hodin` už nie sú. */
  objednane: number;
};

/** Udalosť z kalendára; polia navyše nesie len plné okno udalostí. */
export type ObjednanyTrening = {
  klient: string | null;
  zaciatok: string;
  koniec?: string | null;
  typ?: string | null;
  zmizlaAt?: string | null;
  zmizla_at?: string | null;
};

const den = (s: string) => (s || "").slice(0, 10);
const dniMedzi = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/**
 * KOĽKO HODÍN SI EŠTE ODTRÉNUJE DO KONCA PLATNOSTI.
 *
 * Tomáš Vopalenský, 20. 12. 2026: v balíčku mal 1 h, platnosť do 23. 12.
 * a tréning objednaný na 22. 12. Upozornenie o termíne nevedelo a ponúklo
 * hodinu doplniť — na druhý deň ju odtrénoval z balíčka a doplnenie mu
 * ostalo navyše. To isté Lenka Divinová a Albert Matl.
 *
 * Tréning, ktorý už začal, má karta klienta odpočítaný, preto sa berú len
 * termíny po tejto chvíli. Ten istý termín príde aj z okna udalostí, aj
 * z radu objednaných — ráta sa raz.
 */
function objednaneHodiny(meno: string, doDna: string, planovane: ObjednanyTrening[], teraz: string): number {
  const k = normName(meno);
  const hodiny = new Map<string, number>();
  for (const u of planovane) {
    if (!u.klient || u.zmizlaAt || u.zmizla_at) continue;
    if (u.typ && u.typ !== "trening" && u.typ !== "uvodny") continue;
    const kedy = u.zaciatok.slice(0, 16);
    if (kedy <= teraz || den(kedy) > doDna || normName(u.klient) !== k) continue;
    const min = u.koniec ? (Date.parse(u.koniec) - Date.parse(u.zaciatok)) / 60000 : 60;
    hodiny.set(kedy, Math.max(hodiny.get(kedy) || 0, min > 0 && min <= 240 ? min / 60 : 1));
  }
  return [...hodiny.values()].reduce((a, h) => a + h, 0);
}

/**
 * Komu skončila (alebo do pár dní skončí) platnosť a ešte mu zostávajú hodiny.
 *
 * Neaktívny klient sa nehlási: jeho hodiny sú vec, ktorú netreba riešiť dnes.
 *
 * `planovane` = termíny z kalendára; hlási sa len zvyšok po nich. Prázdny
 * zoznam znamená, že kalendár ešte nedobehol — vtedy sa pred koncom platnosti
 * mlčí, lebo číslo by mohlo byť o objednaný tréning vyššie.
 */
export function zostavaPoPlatnosti(
  clients: KlientPlatnost[],
  dnes: string = dnesPraha(),
  planovane?: ObjednanyTrening[],
  teraz: string = terazPraha(),
): ZostavaPoPlatnosti[] {
  const out: ZostavaPoPlatnosti[] = [];
  for (const c of clients) {
    if (c.status === "Neaktívny") continue;
    const doDna = den(c.packageValidTo);
    if (!doDna || c.packageRemaining <= 0) continue;
    const dni = dniMedzi(doDna, dnes);
    if (dni < -VOPRED_DNI) continue;
    if (dni <= 0 && planovane && !planovane.length) continue;
    const objednane = dni <= 0 && planovane ? objednaneHodiny(c.name, doDna, planovane, teraz) : 0;
    const hodin = Math.round((c.packageRemaining - objednane) * 100) / 100;
    if (hodin <= 0) continue;
    const predplatne = c.clientType === "6M Predplatné" || jePredplatne(c.membership);
    // PODĽA ZMLUVY (Jerry, 30. 11. 2026): nevyčerpané hodiny předplatného
    // prepadajú, okrem schválenej výnimky (choroba, dovolenka — čl. 4.5, 4.8).
    // Od 22. 10. do 30. 11. 2026 sa 2 h prenášali samy a pýtalo sa len o zvyšku
    // nad 2 h; teraz sa Kokpit pýta pri každom zvyšku a sám neprenáša nič.
    out.push({
      meno: c.name,
      trener: c.primaryTrainer,
      membership: c.membership,
      hodin,
      platnostDo: doDna,
      dni,
      predplatne,
      presunHodin: predplatne ? Math.min(PRESUN_MAX_HODIN, hodin) : 0,
      objednane,
    });
  }
  // Najviac hodín hore — tam je najviac čo stratiť. Pri zhode ten, komu to
  // skončilo dávnejšie.
  return out.sort((a, b) => b.hodin - a.hodin || b.dni - a.dni || a.meno.localeCompare(b.meno));
}

/**
 * Veta do notifikácie — to, čo sa má dať prečítať bez otvárania appky.
 *
 * MOŽNOSTI V NEJ NIE SÚ. Jerry, 28. 9. 2026: „toto sa nepýtaj a daj to dole
 * medzi možnosti." Vymenovať v texte, čo sa dá urobiť, a potom poslať človeka
 * urobiť to inam, je polovičná odpoveď; veta hovorí STAV, tlačidlá ponúkajú
 * rozhodnutie (`moznostiPlatnosti`).
 */
export function vetaPlatnosti(x: ZostavaPoPlatnosti): string {
  const kedy = x.dni < 0
    ? `platnosť končí o ${-x.dni} ${-x.dni === 1 ? "deň" : -x.dni < 5 ? "dni" : "dní"}`
    : x.dni === 0 ? "platnosť skončila dnes" : `platnosť skončila pred ${x.dni} dňami`;
  const kolko = x.objednane
    ? `po objednaných tréningoch (${x.objednane} h) zostane ${x.hodin} h`
    : `zostáva ${x.hodin} h`;
  return `${x.meno}: ${kedy} (${x.membership}) a ${kolko}.`;
}

/**
 * Tri Jerryho východiská ako tlačidlá pod upozornením.
 *
 * „Prepadlo" iba zapíše odpoveď. Ostatné dve hodiny naozaj dopíšu ako ručný
 * balíček — inak by sa upozornenie zajtra vrátilo, lebo zostatok z PTmindera
 * sa rozhodnutím nemení.
 */
export function moznostiPlatnosti(x: ZostavaPoPlatnosti): {
  popis: string;
  poznamka: string;
  balicek?: { klient: string; nazov: string; hodiny: number; platnostOd: string };
}[] {
  const out: { popis: string; poznamka: string; balicek?: { klient: string; nazov: string; hodiny: number; platnostOd: string } }[] = [
    { popis: "nechať prepadnúť", poznamka: `${x.hodin} h prepadlo — platnosť skončila ${x.platnostDo}` },
  ];
  /**
   * Pri balíčku sa prenášajú najviac 2 h (Jerry, 23. 10. 2026: „preniesť 2 h
   * alebo prepadnúť?“) — ako doplnenie, ktoré klient odtrénuje po konci
   * platnosti. Pri předplatnom je celý zvyšok len pre chorobu alebo vopred
   * ohlásenú dovolenku; bežné 2 h sa prenesú samy s ďalším mesiacom.
   */
  if (!x.predplatne) {
    const h = Math.min(PRESUN_MAX_HODIN, x.hodin);
    out.push({
      popis: `preniesť ${h} h ako doplnenie`,
      poznamka: `${h} h doplnenie z členstva do ${x.platnostDo}${x.hodin > h ? `, ${Math.round((x.hodin - h) * 100) / 100} h prepadlo` : ""} — odtrénuje ich nad rámec platnosti`,
      balicek: { klient: x.meno, nazov: "Doplnenie členstva", hodiny: h, platnostOd: x.platnostDo },
    });
  } else {
    out.push({
      popis: `choroba / dovolenka: preniesť všetkých ${x.hodin} h`,
      poznamka: `nedočerpané hodiny z členstva do ${x.platnostDo} — choroba alebo ohlásená dovolenka`,
      balicek: { klient: x.meno, nazov: "Doplnenie členstva", hodiny: x.hodin, platnostOd: x.platnostDo },
    });
  }
  if (x.predplatne) {
    out.push({
      popis: `choroba / dovolenka: preniesť ${x.presunHodin} h do ďalšieho`,
      poznamka: `presun z členstva do ${x.platnostDo} (najviac 2 h, zvyšok prepadá)`,
      balicek: { klient: x.meno, nazov: NAZOV_PRENESENYCH, hodiny: x.presunHodin, platnostOd: x.platnostDo },
    });
  }
  return out;
}
