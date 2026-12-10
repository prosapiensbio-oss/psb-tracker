import { normName } from "./format";
/**
 * Mená z kalendára a klienti — ktoré je ktoré.
 *
 * PREČO TO NIE JE TRIVIÁLNE
 *
 * V kalendári stoja krstné mená a prezývky („Marketa", „Barborka", „Lucia"),
 * v Trackeri celé mená. Mapovanie `nazov → klient` to riešilo jedno k jednému
 * — a 22. 9. 2026 sa ukázalo, čo to robí, keď to isté meno majú dvaja:
 *
 *   „Marketa" 8:30  = Marketa Resnerová
 *   „Marketa" 11:00 = Marketa Lozias
 *
 * Mapovanie poznalo len jednu, takže šesť Resnerovej tréningov skončilo
 * u Lozias — aj s tempom, dochádzkou a zostatkom balíčka. Krstných mien,
 * ktoré má v PSB viac klientov, je osemnásť (Tomáš štyria, Martin a Jakub
 * traja…), takže to nie je výnimka, ale vzor.
 *
 * Preto: mapovanie smie mať ČAS a appka vie povedať, ktoré meno je
 * nejednoznačné — namiesto toho, aby si ticho vybrala.
 */

export type Mapa = { nazov: string; trener: string; cas: string; klient: string | null; typ: string };

const norm = (s: string) => String(s || "").trim().toLowerCase();

/** Čas udalosti ako 'HH:MM' — z ISO začiatku. */
export function casUdalosti(zaciatok: string): string {
  const m = /T(\d{2}:\d{2})/.exec(String(zaciatok || ""));
  return m ? m[1] : "";
}

/**
 * Ktoré mapovanie platí pre udalosť.
 *
 * Presný čas vyhráva nad všeobecným — inak by „Marketa 8:30 = Resnerová"
 * neprebilo staré „Marketa = Lozias" a oprava by sa nikdy neprejavila.
 */
export function vyberMapu(mapy: Mapa[], nazov: string, trener: string, cas: string): Mapa | null {
  const zhoda = mapy.filter((m) => m.nazov === nazov && m.trener === trener);
  return zhoda.find((m) => m.cas && m.cas === cas) || zhoda.find((m) => !m.cas) || null;
}

/**
 * Mená, ktoré sedia na viacerých klientov.
 *
 * Porovnáva sa krstné meno (prvé slovo názvu) s krstnými menami klientov.
 * „Marketa" nájde Resnerovú aj Lozias; „Marketa R" nenájde nič navyše, lebo
 * druhé slovo už rozlišuje — a presne tak to Terezka niekedy píše.
 */
export function nejednoznacneMena(
  nazvy: string[],
  menaKlientov: string[],
): { nazov: string; kandidati: string[] }[] {
  const podlaKrstneho = new Map<string, string[]>();
  for (const meno of menaKlientov) {
    const krstne = norm(meno).split(/\s+/)[0];
    if (!krstne) continue;
    podlaKrstneho.set(krstne, [...(podlaKrstneho.get(krstne) || []), meno]);
  }
  const von: { nazov: string; kandidati: string[] }[] = [];
  for (const nazov of [...new Set(nazvy)]) {
    const slova = norm(nazov).split(/\s+/).filter(Boolean);
    if (slova.length !== 1) continue;          // „Marketa R" už rozlišuje
    const kandidati = podlaKrstneho.get(slova[0]) || [];
    if (kandidati.length > 1) von.push({ nazov, kandidati });
  }
  return von;
}

/** Odstráni z názvu udalosti značku druhu tréningu (online/offline) ako celé slovo. */
export function bezZnackyDruhu(nazov: string): string {
  return (nazov || "")
    // „Zadarmo Matej Prochazka“ (10. 12. 2026) — slovo pred menom obišlo
    // stráž celého mena a udalosť sa potvrdila na nového klienta „Matej“.
    // Platí kdekoľvek v názve, nielen na začiatku (Jerry, 10. 12. 2026).
    .replace(/(^|[\s\-–—(,/])(on-?line|off-?line|zadarmo|zdarma)(?=$|[\s\-–—):,/])/giu, " ")
    .replace(/[()]/gu, " ")
    .replace(/[\s\-–—(),/]+$/u, "")
    .replace(/^[\s\-–—(),/]+/u, "")
    .trim();
}

/**
 * ISTÁ ZHODA: názov udalosti je CELÉ MENO práve jedného klienta (6. 10. 2026).
 *
 * Terezka odkedy píše do kalendára celé mená („Jarek Heinrich", „Naďa
 * Khamaziuk") a každé nové sa aj tak muselo potvrdzovať jedným klikom —
 * 18 kliknutí týždenne na to, čo appka vedela s istotou. Jerryho zásada:
 * istá zhoda smie ísť sama, slabá je len návrh. Celé meno (aspoň dve slová,
 * bez ohľadu na diakritiku a veľké písmená) na jediného klienta je istá;
 * krstné meno, prezývka („Barborka") alebo preklep ostávajú na potvrdenie.
 */
export function klientPodlaCelehoMena(nazov: string, menaKlientov: string[]): string | null {
  // Dovetok „online/offline“ (21. 10. 2026: „Veronika Stoklásková-online“ sa
  // nikomu nepripísal a tréning sa nepočítal) nie je časť mena.
  const n = normName(bezZnackyDruhu(nazov));
  if (n.split(" ").length < 2) return null;
  const zhody = [...new Set(menaKlientov.filter((m) => normName(m) === n))];
  return zhody.length === 1 ? zhody[0] : null;
}

/**
 * TVAR MENA ZNÁMEHO KLIENTA (Jerry, 28. 10. 2026: „prečo je Branislav Široký
 * 2 profily?"). Pravidlo mena „Branislav Široky" (bez dĺžňa) ukazovalo na
 * klienta „Branislav Široky" — pre appku iného človeka než „Branislav Široký"
 * s balíčkom, platbami a fakturačnými údajmi. Klient, ktorého dá pravidlo,
 * sa preto prepíše na tvar známeho klienta s tým istým celým menom.
 *
 * `menaKlientov` musí byť zlúčený zoznam (`znamiKlienti`) — v ňom má každé
 * meno jeden tvar a prednosť majú sedenia, PTminder a balíčky pred pravidlami.
 * Krstné meno alebo prezývka sa neprepisuje (`klientPodlaCelehoMena` chce
 * aspoň dve slová).
 */
export function tvarZnamehoKlienta(klient: string | null, menaKlientov: string[]): string | null {
  if (!klient) return klient;
  return klientPodlaCelehoMena(klient, menaKlientov) ?? klient;
}

/**
 * DOVETOK Z NÁZVU UDALOSTI NIE JE ČASŤ MENA (rozbor Kokpitu, 1. 11. 2026).
 *
 * „Romana Prochádzková- diagnostika" je zvyšok názvu „Romana Prochádzková-
 * uvodná diagnostika", ktorý prešiel ako meno klienta. Odrezáva len známe
 * slová na konci, takže dvojité priezvisko („Nováková-Svobodová") ostáva.
 */
const DOVETOK_MENA = /[\s\p{Pd}]+(?:[úu]vodn\S*\s*)?(?:diagnostik\S*|tr[éeě]n[ií]\S*|lekc\S*|konzultac\S*|on-?line|off-?line)(?:\s+\S+)?\s*$|[\s\p{Pd}]+[úu]vodn\S*\s*$/iu;

export function bezDovetkuMena(meno: string): string {
  return (meno || "").replace(DOVETOK_MENA, "").trim();
}
