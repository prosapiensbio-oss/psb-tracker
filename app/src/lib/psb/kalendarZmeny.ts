import { normName } from "./format";
import { prahaNaUtc } from "./notifikaciaHodin";

/**
 * KTORÚ ZMENU V KALENDÁRI OHLÁSIŤ.
 *
 * Pôvodné pravidlo znelo „pýtame sa len na to, čo už prebehlo" a bolo napísané
 * pre PRIDANÉ tréningy: dohodnutý termín na budúci štvrtok naozaj nie je
 * udalosť na vysvetlenie, Jerry si ho práve dohodol.
 *
 * Lenže platilo na všetko — a tým prehltlo presne to, čo Jerry vidieť chce.
 * Michal Knapčok mal stredu 12. 8. o 15:00, zrušil ju, synchronizácia
 * v pondelok o 17:23 to VIDELA (`zmizla_at` sa zapísalo), ale záznam sa
 * zahodil, lebo streda bola v budúcnosti. A keďže udalosť je odvtedy označená
 * ako zmiznutá, rozdiel ju už nikdy znova nevyrobí — ticho je trvalé.
 *
 * Zrušená budúca hodina je pritom to najdrahšie, čo kalendár vie povedať:
 * je to voľné okno a nezarobené peniaze, a čím skôr sa o ňom vie, tým väčšia
 * šanca ho zaplniť. Preto:
 *
 *   • zrušené a posunuté — hlásiť VŽDY, minulé aj budúce,
 *   • pridané a premenované — len keď sa to týka minulosti (nová rezervácia
 *     do budúcna je plán, nie otázka; premenovanie budúcej udalosti je šum).
 *
 * POSUN NA TEN ISTÝ ČAS NIE JE POSUN
 *
 * Jerry, 23. 9. 2026: „som v kalendári a sú tu štyri Lenky, prečo?" Všetky
 * štyri hlásili „presun z Št 1. 10. 15:00 na Št 1. 10. 15:00" — z toho istého
 * času na ten istý čas.
 *
 * Vzniká to takto: keď sa upraví opakovaná udalosť, Google jej budúce výskyty
 * NEPOSUNIE, ale zruší a vytvorí nanovo s iným uid. Appka párovanie zrušenej
 * a pridanej udalosti toho istého človeka v ten istý deň správne považuje za
 * posun — len sa nikdy nepýtala, či sa čas naozaj zmenil. Lenke sa 22. 9.
 * o 15:01 takto prerobili štyri termíny naraz a appka chcela ku každému dôvod,
 * hoci sa v jej kalendári nestalo nič.
 *
 * Udalosť s novým uid a rovnakým časom je tá istá hodina. Nehlási sa.
 *
 * SÚKROMNÉ A NETRÉNINGOVÉ SA NEHLÁSIA VÔBEC
 *
 * O zmazanom plávaní sa nikto pýtať nechce — to pravidlo appka mala, ale len
 * pre zmiznuté udalosti. Pridané, posunuté a premenované ho nemali, takže keď
 * si Jerry zapísal do kalendára „Poslat veronika QR" alebo „Napisat lenke",
 * appka chcela vedieť, prečo to pribudlo. Kontrola 23. 9. 2026 našla štyri
 * také otázky visieť v registri. Pravidlo je odteraz na jednom mieste
 * a platí na všetky druhy zmien.
 */
export function ohlasitZmenu(
  druh: string,
  /** Pôvodný termín (zrušenie, posun) — tvar `YYYY-MM-DDTHH:MM`. */
  pred: string | null,
  /** Nový termín (pridanie, posun). */
  po: string | null,
  /** Dnešný deň `YYYY-MM-DD`. */
  dnesDen: string,
  /** Typ udalosti (`trening`, `uvodny`, `sukromne`, `netrening`, `guillermo`). */
  typ?: string | null,
): boolean {
  if (typ === "sukromne" || typ === "netrening") return false;
  if (druh === "posunute" && pred && po && pred === po) return false;
  if (druh === "zrusene" || druh === "posunute") return true;
  const kedy = (pred || po || "").slice(0, 10);
  return !!kedy && kedy <= dnesDen;
}

export type SurovaZmena = {
  druh: string;
  u: string;
  nazov: string;
  klient: string | null;
  pred: string | null;
  po: string | null;
  typ: string;
};

/**
 * Je to ten istý človek? (na párovanie zrušenia s pridaním)
 *
 * Porovnávať `klient || nazov` cez `===` nestačí a 24. 9. 2026 to zlyhalo
 * naostro. Google prerobil Annin opakovaný termín na 7. 10. 19:00: starý
 * výskyt mal v databáze `klient` „Anna Kadličkova", nový prišiel ako nová
 * udalosť s názvom „Anna Kadlickova" a bez priradeného klienta (čaká
 * v Nových názvoch). Dva reťazce sa nerovnali, párovanie neprebehlo — a Jerry
 * dostal „zmizol tréning 7. 10.", hoci sa nezmizlo nič. Otázku, na ktorú sa
 * nedá odpovedať: „čo tam mám napísať?"
 *
 * Preto sa porovnáva bez diakritiky a malými písmenami; a keď je jedna strana
 * len PRIEZVISKO („Kadlickova" proti „Anna Kadličkova"), sedí to na posledné
 * slovo tej druhej. Krstné meno samo nestačí — „Jakub" majú v PSB traja
 * a zle spárovaný presun by ticho schoval zrušenú hodinu.
 */
export function tenIstyClovek(a: string, b: string): boolean {
  const x = normName(a), y = normName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const tx = x.split(" ").filter(Boolean), ty = y.split(" ").filter(Boolean);
  const jednoSlovo = (kratke: string[], dlhe: string[]) =>
    kratke.length === 1 && kratke[0].length >= 4 && dlhe.length > 1 && dlhe[dlhe.length - 1] === kratke[0];
  return jednoSlovo(tx, ty) || jednoSlovo(ty, tx);
}

/**
 * Dve zmeny, ktoré sú v skutočnosti jedna.
 *
 * Keď sa upraví opakovaná udalosť, Google jej budúce výskyty neposunie, ale
 * ZRUŠÍ a vytvorí nanovo s iným uid. Bez párovania to vyzerá ako „zmizol
 * tréning" a hneď vedľa „pridaný tréning" toho istého človeka v ten istý deň.
 * Ten istý človek + ten istý DEŇ = posun, nie dve udalosti. Či sa aj čas
 * naozaj zmenil, rieši potom `ohlasitZmenu` (posun na ten istý čas nie je
 * posun a nehlási sa vôbec).
 */
export function sparujZmeny(surove: SurovaZmena[]): SurovaZmena[] {
  const von: SurovaZmena[] = [];
  const pouzite = new Set<number>();
  const den = (x: string | null) => (x || "").slice(0, 10);
  surove.forEach((a, i) => {
    if (pouzite.has(i) || a.druh !== "zrusene") return;
    const j = surove.findIndex((b, k) =>
      !pouzite.has(k) && b.druh === "pridane" &&
      tenIstyClovek(b.klient || b.nazov, a.klient || a.nazov) &&
      den(b.po) === den(a.pred));
    if (j < 0) return;
    pouzite.add(i); pouzite.add(j);
    // Typ berieme zo STARÉHO záznamu: nová udalosť ešte nemusí byť
    // rozpoznaná (`typ` NULL) a posun tréningu by sa tak stratil.
    von.push({ ...a, druh: "posunute", po: surove[j].po });
  });
  surove.forEach((x, i) => { if (!pouzite.has(i)) von.push(x); });
  return von;
}

/**
 * ZMIZNUTÁ HODINA, KTORÁ SA INDE OBJAVILA — to nie je zrušenie, to je presun.
 *
 * Jerry, 8. 10. 2026: „prečo sú klienti, ktorí sa presunuli, ako zrušenie?
 * Veď ak sme presunuli, musíš mať záznam o tom, že je na nejakom inom čase
 * v kalendári — tým pádom sa ma môže tak max spýtať na presun."
 *
 * `sparujZmeny` vyššie spojí zrušenie s pridaním, ale len v TEN ISTÝ DEŇ
 * a len keď obe prídu z jednej synchronizácie. Presun na budúci týždeň ani
 * presun, ktorého nový termín appka videla už skôr, tým neprejde — a zostane
 * z neho „zrušené". Zmerané 8. 10. 2026 na ostrých dátach: z 46 nevysvetlených
 * zrušení ich takto vyzerá 19.
 *
 * Dôkaz je v tom, KEDY sa nová udalosť prvý raz objavila. Klient, ktorý chodí
 * každý týždeň, má v kalendári ďalší tréning vždy — to samo o sebe nehovorí
 * nič. Ale udalosť, ktorá pribudla v tej istej chvíli, keď iná zmizla, je tá
 * istá hodina na novom čase.
 *
 * Nie je to dôkaz, je to NÁVRH. Pri viacerých kandidátoch sa vyberie ten
 * najbližší v čase objavenia a appka sa pýta — nerozhoduje.
 */
export type MoznyPresun = { zaciatok: string; uid: string; kandidatov: number };

export function najdiPresun(
  zmena: { druh: string; klient: string | null; nazov: string | null; pred: string | null; kedy: string },
  udalosti: { uid: string; klient: string | null; nazov: string; zaciatok: string; prvyRaz?: string | null }[],
  /** Koľko dní okolo pôvodného termínu hľadať nový. */
  dni = 14,
  /** Koľko hodín od zmeny sa nová udalosť smie objaviť. */
  hodin = 36,
): MoznyPresun | null {
  if (zmena.druh !== "zrusene" || !zmena.pred) return null;
  const kto = zmena.klient || zmena.nazov || "";
  if (!kto) return null;
  const kedy = Date.parse(zmena.kedy);
  const pred = Date.parse(`${zmena.pred.slice(0, 16)}:00Z`);
  if (!Number.isFinite(kedy) || !Number.isFinite(pred)) return null;

  const kandidati: { odstup: number; u: (typeof udalosti)[number] }[] = [];
  for (const u of udalosti) {
    if (!u.prvyRaz) continue;
    if (u.zaciatok.slice(0, 16) === zmena.pred.slice(0, 16)) continue;
    if (!tenIstyClovek(u.klient || u.nazov, kto)) continue;
    const zac = Date.parse(`${u.zaciatok.slice(0, 16)}:00Z`);
    const prvy = Date.parse(u.prvyRaz);
    if (!Number.isFinite(zac) || !Number.isFinite(prvy)) continue;
    if (Math.abs(zac - pred) > dni * 86400000) continue;
    const odstup = Math.abs(prvy - kedy);
    if (odstup > hodin * 3600000) continue;
    kandidati.push({ odstup, u });
  }
  if (!kandidati.length) return null;
  kandidati.sort((a, b) => a.odstup - b.odstup || a.u.zaciatok.localeCompare(b.u.zaciatok));
  return { zaciatok: kandidati[0].u.zaciatok, uid: kandidati[0].u.uid, kandidatov: kandidati.length };
}

/**
 * DÔVODY ZRUŠENIA — ponuka v okne po zmazaní tréningu z Kokpitu
 * (Jerry, 30. 10. 2026: „chorý, pracovné záležitosti, rodinné… aké možnosti
 * by si navrhoval ty?"). Zapisuje sa holý štítok do `kal_zmeny.poznamka`,
 * teda rovnaké miesto ako odpoveď z karty Zmeny v kalendári — denník klienta
 * aj Jarvis ho čítajú bez úprav.
 *
 * „presunuli sme" a „chyba v zápise" sú doslova tie isté slová ako v karte
 * Zmeny, aby sa dali spočítať spolu. Bolesť je zvlášť od choroby: pri
 * biomechanike je to iný signál (klient sa môže vrátiť s problémom, nie
 * zdravý). „neprišiel bez ozvania" a „zrušil tréner" nie sú klientova
 * výhovorka — tie dve treba vedieť oddeliť skôr, než sa začne zrušenia
 * počítať.
 */
export const DOVODY_ZRUSENIA = [
  "choroba",
  "práca",
  "rodina",
  "dovolenka / cesta",
  "bolesť / zranenie",
  "zrušil na poslednú chvíľu / meškal",
  "neprišiel bez ozvania",
  "zrušil tréner",
  // Sviatok (Jerry, 14. 11. 2026) — štátny sviatok, zatvorené; nie je to
  // klientova výhovorka, preto sa do zrušení klientom nepočíta.
  "sviatok",
  "presunuli sme",
  "chyba v zápise",
] as const;

/**
 * Zrušil tréning KLIENT? Rozhoduje dôvod, ktorý zapísal človek.
 *
 * „Zrušené tréningy" v zdraví klienta rátali každý riadok `zrusene`: Albert Matl
 * mal 1. 11. 2026 „4 za 90 dní" pri dochádzke 100 %, hoci tri z nich mali
 * odpoveď „chyba v zápise". Bez odpovede sa riadok počíta — appka nevie, a karta
 * Zmeny sa na to pýta.
 */
const NIE_JE_ZRUSENIE_KLIENTOM = /^\s*(chyba v zápise|presunuli sme|zrušil tréner|sviatok)/i;
export function jeZrusenieKlientom(z: { druh: string; poznamka?: string | null }): boolean {
  return z.druh === "zrusene" && !NIE_JE_ZRUSENIE_KLIENTOM.test(z.poznamka || "");
}

/**
 * Pri týchto dôvodoch sa okno spýta, či hodinu započítať do dochádzky
 * (Jerry, 30. 10. 2026: „zrušil na poslednú chvíľu — a keď to dám, nech sa
 * ma spýta, či započítať hodinu"). Neprišiel bez ozvania je ten istý prípad:
 * termín prepadol bez možnosti ho zaplniť. Odpoveď ide do `kal_konanie` —
 * konal = 1 znamená, že sa zmazaná hodina počíta, akoby klient prišiel.
 */
export const DOVODY_S_DOCHADZKOU: ReadonlySet<string> = new Set(["zrušil na poslednú chvíľu / meškal", "neprišiel bez ozvania"]);

/**
 * ZMIZLA UDALOSŤ AŽ PO TOM, ČO SA SKONČILA?
 *
 * `zmizla_at` je UTC ISO zo stroja, `koniec` pražský nástenný čas. Priame
 * porovnanie reťazcov (`u.zmizla_at > u.koniec` v SQL) bolo o 1–2 hodiny mimo:
 * tréning do 10:00, ktorý zmizol o 11:00 v Prahe (v lete 09:00 UTC), vyšiel
 * ako „zmizol pred koncom" a Kokpit sa naň nikdy nespýtal.
 */
export function zmizlaPoKonci(zmizlaAt: string | null | undefined, koniec: string | null | undefined): boolean {
  if (!zmizlaAt || !koniec) return false;
  const utc = prahaNaUtc(koniec);
  return !!utc && Date.parse(zmizlaAt) > Date.parse(utc);
}

/**
 * PRESUN UDALOSTI PRIAMO V GOOGLI.
 *
 * Kľúč udalosti je `UID|začiatok`, takže jednorazová udalosť presunutá
 * v Googli príde ako nový riadok a to, čo o nej určil človek (`typ_rucne`,
 * `klient_rucne`), by ostalo na zmiznutom. Pri ďalšom sťahovaní by z prepnutého
 * úvodného bol zase bežný tréning a z Richarda zase Albert.
 *
 * Párujú sa len istoty: jeden zmiznutý a jeden nový s rovnakým UID, alebo pri
 * sérii práve jeden a jeden v ten istý deň. Inak sa neprenesie nič — zlé
 * pripísanie človeka je horšie než otázka navyše.
 *
 * `stare` = riadky v okne, `videne` = kľúče z práve stiahnutého súboru.
 * Vráti novýKľúč → riadok, z ktorého sa berú ručné polia.
 */
export const holyUid = (kluc: string): string => {
  const i = kluc.lastIndexOf("|");
  return i < 0 ? kluc : kluc.slice(0, i);
};

export function prenosRucnych<T extends { uid: string; zaciatok: string; zmizla_at: string | null; typ_rucne: number | null; klient_rucne: number | null }>(
  nove: { uid: string; zaciatok: string }[],
  stare: T[],
  videne: Set<string>,
): Map<string, T> {
  const out = new Map<string, T>();
  const zname = new Set(stare.map((s) => s.uid));
  const noveZaUid = new Map<string, { uid: string; zaciatok: string }[]>();
  for (const n of nove) {
    if (zname.has(n.uid)) continue;
    const k = holyUid(n.uid);
    noveZaUid.set(k, [...(noveZaUid.get(k) || []), n]);
  }
  if (!noveZaUid.size) return out;
  const zmizleZaUid = new Map<string, T[]>();
  for (const s of stare) {
    if (videne.has(s.uid) || s.zmizla_at) continue;
    const k = holyUid(s.uid);
    if (noveZaUid.has(k)) zmizleZaUid.set(k, [...(zmizleZaUid.get(k) || []), s]);
  }
  const den = (x: { zaciatok: string }) => x.zaciatok.slice(0, 10);
  for (const [k, noveU] of noveZaUid) {
    const zmizle = zmizleZaUid.get(k) || [];
    for (const n of noveU) {
      const zdroj = noveU.length === 1 && zmizle.length === 1
        ? zmizle[0]
        : (() => {
          const zTohoDna = zmizle.filter((s) => den(s) === den(n));
          return zTohoDna.length === 1 && noveU.filter((x) => den(x) === den(n)).length === 1 ? zTohoDna[0] : undefined;
        })();
      if (zdroj && (zdroj.typ_rucne || zdroj.klient_rucne)) out.set(n.uid, zdroj);
    }
  }
  return out;
}

/**
 * TRÉNING ZMAZANÝ AŽ PO VYPADNUTÍ Z OKNA (Matej Procházka, 11. 11. 2026).
 *
 * Snímka porovnáva len okno 21 dní dozadu. Tréning zo 14. 10. sa nekonal,
 * Jerry ho z Google zmazal až v novembri — Kokpit sa na ten deň už
 * nepozeral, udalosť ostala živá a uberala hodinu z balíčka. Appka si preto
 * myslela, že balíček je minutý, a neohlásila končiacu platnosť so zvyškom.
 *
 * Oprava nerozbaľuje opakovania v dlhšom okne (to je drahé — dvakrát už
 * Kokpit padol na limite CPU), len sa pýta, či UID udalosti v súbore
 * VÔBEC je. Súbor nesie celú históriu kalendára, takže zmazaná jednorazová
 * udalosť v ňom chýba úplne. Zmazaný jeden výskyt opakovanej série (EXDATE)
 * týmto chytiť nejde — séria v súbore ostáva.
 */
export const DOZADU_ZMIZNUTIE_DNI = 120;

/** Všetky UID v iCal texte (so spojenými zalomenými riadkami). */
export function uidyVIcale(text: string): Set<string> {
  const spojene = text.replace(/\r?\n[ \t]/g, "");
  const out = new Set<string>();
  for (const m of spojene.matchAll(/^UID:(.+?)\r?$/gm)) out.add(m[1].trim());
  return out;
}

/**
 * Ktoré staršie živé udalosti v súbore už nie sú. Kľúč udalosti v Kokpite je
 * `UID|začiatok`; porovnáva sa UID.
 *
 * POISTKY — skrátený alebo zlý súbor nesmie pochovať históriu:
 *  • súbor s menej než 20 UID sa nesúdi vôbec,
 *  • keď by naraz zmizlo viac než 5 udalostí a zároveň viac než tretina
 *    sledovaných, nezmizne nič (`odmietnute`) — to nie je zmazanie, to je
 *    iný súbor.
 */
export function zmiznuteStarsie<T extends { uid: string }>(stare: T[], uidy: Set<string>): { zmizle: T[]; odmietnute: boolean } {
  if (uidy.size < 20 || !stare.length) return { zmizle: [], odmietnute: false };
  const zmizle = stare.filter((s) => !uidy.has(s.uid.split("|")[0]));
  if (zmizle.length > 5 && zmizle.length > stare.length / 3) return { zmizle: [], odmietnute: true };
  return { zmizle, odmietnute: false };
}

/**
 * UKONČENÝ KLIENT — BUDÚCE TERMÍNY SA NEHLÁSIA (Radek Baláž, 11. 11. 2026:
 * „prečo mi stále vyskakuje Baláž, keď vieme, že skončil?“).
 *
 * Séria jeho termínov bola v Kokpite zapísaná 26. 9. až do konca roka; po
 * ukončení (13. 10.) ju Jerry v Google skrátil, no riadky v Kokpite ostali.
 * Každý týždeň jeden vošiel do 14-dňového okna, v Google nebol, a karta
 * Zmeny sa pýtala „zmizol tréning — prečo?“. Odpoveď appka pozná: klient
 * je Neaktívny. Mlčí sa LEN o termíne, ktorý v čase zistenia ešte len mal
 * prísť — zmiznutý minulý tréning sa ohlási ďalej, ten môže hýbať hodinami.
 */
export function mlciPriUkoncenom(
  z: { druh: string; klient: string | null; pred: string | null },
  /** Kedy sa zmiznutie zistilo — pražský čas `YYYY-MM-DDTHH:MM`. */
  zistene: string,
  neaktivni: Set<string>,
  norm: (s: string) => string,
): boolean {
  return z.druh === "zrusene" && !!z.klient && neaktivni.has(norm(z.klient)) && !!z.pred && z.pred.slice(0, 16) > zistene.slice(0, 16);
}

/**
 * STARÁ SNÍMKA NIE JE ZRUŠENÝ TRÉNING (Jerry, 14. 12. 2026: „kalendár stále
 * eviduje Radka ako pravidelný termín utorok 13:30 a sem tam sa ma pýta, čo
 * sa stalo — dokonca aj po pauze").
 *
 * Beh 26. 9. 2026 zapísal budúce termíny až do 31. 12. Radkova séria o 13:30
 * v Googli medzitým skončila (chodí o 9:00), ale jej riadky v Kokpite ostali
 * a každý sa 14 dní pred dátumom dostal do okna, kde chýbal, a ohlásil sa ako
 * zrušený — dvakrát týždenne od októbra. Okno sa sťahuje niekoľkokrát denne,
 * takže živá udalosť má `naposledy` čerstvé; riadok nevidený týždeň a viac je
 * pozostatok a zmizne potichu.
 */
export const STARA_SNIMKA_DNI = 7;
export function jeStaraSnimka(naposledy: string | null | undefined, kedy: string): boolean {
  if (!naposledy) return false;
  const t = Date.parse(naposledy);
  return Number.isFinite(t) && Date.parse(kedy) - t > STARA_SNIMKA_DNI * 86400000;
}
