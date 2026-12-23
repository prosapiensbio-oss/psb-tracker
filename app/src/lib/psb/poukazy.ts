/**
 * POUKAZY (Jerry, 13. 12. 2026: „predali sme pár vianočných poukazov…
 * a čo keď Iva Stoklasková chce kúpiť balíček pre niekoho, koho ešte
 * nepoznáme"). Vyhral návrh A: všetko v kroku Platby a balíčky.
 *
 * Rozhodnuté: platnosť 6 mesiacov od predaja, tržba v mesiaci PREDAJA,
 * klient patrí tomu, kto s ním má prvý tréning (to rieši appka sama —
 * primárny tréner sa ráta zo sedení).
 *
 * KDE ŽIJÚ PENIAZE. Platba za poukaz je obyčajný riadok v `platby`, len
 * namiesto klienta nesie `Poukaz P-2026-03` (`klientPoukazu`). Tak:
 * - je v tržbách mesiaca predaja (`data.payments`, P&L), bez novej cesty;
 * - banka sa priraďuje tým istým tlačidlom ako klientovi;
 * - pri uplatnení sa riadok len PREPÍŠE na obdarovaného (vopred = 1), dátum
 *   ostáva → tržba sa neráta druhýkrát a v januári nevznikne nová.
 * Kým nie je uplatnený, do dlhov, „platby bez balíčka" ani „platby bez
 * sedení" nevstupuje (`jePoukazKlient`) — nie je to klient.
 *
 * Zoznam poukazov je v `vzas_settings` pod `poukazy` (bez migrácie, vzor
 * `planovane_ponuky`). Každá zmena ide aj do `vzas_audit`.
 */
import { normName } from "./format";

export const KLUC_POUKAZOV = "poukazy";
export const PREDPONA_POUKAZU = "Poukaz ";
export const MESIACOV_PLATNOSTI = 6;
/** Notifikácia „nikto ho neuplatnil" príde mesiac pred koncom. */
export const DNI_PRED_KONCOM = 30;
/** … a drží sa ešte dva týždne po konci, kým sa nerozhodne „prepadol". */
const DNI_PO_KONCI = 14;

export const SPOSOBY_POUKAZU = ["hotovost", "prevod", "faktura", "bitcoin"] as const;
export type SposobPoukazu = (typeof SPOSOBY_POUKAZU)[number];
export const NAZOV_SPOSOBU: Record<SposobPoukazu, string> = {
  hotovost: "hotovosť", prevod: "prevod", faktura: "faktúra", bitcoin: "bitcoin",
};
/** Hotovosť a bitcoin sú zaplatené hneď pri predaji; prevod a faktúra čakajú na banku. */
export const platiHned = (s: SposobPoukazu) => s === "hotovost" || s === "bitcoin";

/** „Na čo" poukaz je: názov z cenníka, alebo len suma. */
export const NA_SUMU = "suma";

export type Poukaz = {
  cislo: string;
  kupujuci: string;
  /** Názov z cenníka (`6h Balíček`, `Úvodní trénink`) alebo `suma`. */
  naCo: string;
  hodiny: number | null;
  cena: number;
  sposob: SposobPoukazu;
  /** Číslo faktúry, keď sa platí faktúrou (VS v banke). */
  faktura?: string;
  /** `YYYY-MM-DD` */
  predane: string;
  /** `YYYY-MM-DD` — predaj + 6 mesiacov. */
  platiDo: string;
  poznamka?: string;
  kto?: string;
  vytvorene: string;
  uplatnene?: { klient: string; den: string; balicekId?: string; platby: string[]; zrusene?: string[]; kto?: string; kedy: string };
  prepadol?: { kto?: string; kedy: string };
  zruseny?: { kto?: string; kedy: string };
};

export type StavPoukazu = "caka" | "zaplateny" | "uplatneny" | "prepadol" | "zruseny";
export type PoukazSoStavom = Poukaz & { zaplatene: number; stav: StavPoukazu };

export const klientPoukazu = (cislo: string) => `${PREDPONA_POUKAZU}${cislo}`;
export const jePoukazKlient = (meno: string | null | undefined) => /^poukaz p-\d{4}-\d+$/i.test(String(meno || "").trim());
export const cisloZKlienta = (meno: string) => String(meno || "").trim().slice(PREDPONA_POUKAZU.length).toUpperCase();

export function citajPoukazy(json: string | null | undefined): Poukaz[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((p) => p && typeof p.cislo === "string") : [];
  } catch {
    return [];
  }
}

/** P-2026-01, P-2026-02… číslovanie po rokoch predaja. */
export function dalsieCislo(poukazy: Poukaz[], predane: string): string {
  const rok = predane.slice(0, 4);
  const max = poukazy
    .map((p) => p.cislo.match(/^P-(\d{4})-(\d+)$/))
    .filter((m): m is RegExpMatchArray => !!m && m[1] === rok)
    .reduce((a, m) => Math.max(a, Number(m[2])), 0);
  return `P-${rok}-${String(max + 1).padStart(2, "0")}`;
}

/** Predaj + 6 mesiacov; 31. 8. → 28. 2. (koniec kratšieho mesiaca). */
export function platnostPoukazu(predane: string, mesiacov = MESIACOV_PLATNOSTI): string {
  const [r, m, d] = predane.split("-").map(Number);
  const cielM = m - 1 + mesiacov;
  const rok = r + Math.floor(cielM / 12);
  const mes = cielM % 12;
  const posledny = new Date(Date.UTC(rok, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(rok, mes, Math.min(d, posledny))).toISOString().slice(0, 10);
}

type PlatbaPreStav = { klient: string; suma: number; zruseneAt?: string | null };

/** Koľko na poukaz prišlo a v akom je stave. Uplatnený nesie sumu z čias uplatnenia. */
export function stavPoukazov(poukazy: Poukaz[], platby: PlatbaPreStav[]): PoukazSoStavom[] {
  const naPoukaz = new Map<string, number>();
  for (const p of platby) {
    if (p.zruseneAt || !jePoukazKlient(p.klient)) continue;
    const c = cisloZKlienta(p.klient);
    naPoukaz.set(c, (naPoukaz.get(c) || 0) + (Number(p.suma) || 0));
  }
  return poukazy.map((p) => {
    const zaplatene = p.uplatnene ? p.cena : naPoukaz.get(p.cislo.toUpperCase()) || 0;
    const stav: StavPoukazu = p.zruseny ? "zruseny" : p.uplatnene ? "uplatneny" : p.prepadol ? "prepadol"
      : zaplatene >= p.cena - 1 ? "zaplateny" : "caka";
    return { ...p, zaplatene, stav };
  });
}

/** Neuplatnené (čaká na banku alebo zaplatené) — tie sa ponúkajú pri platbách a dlžníkoch. */
export const otvorene = (p: PoukazSoStavom[]) => p.filter((x) => x.stav === "caka" || x.stav === "zaplateny");

/**
 * Platba z banky, ktorá sedí na poukaz čakajúci na peniaze: číslo faktúry
 * v texte (najistejšie), alebo suma na korunu a priezvisko kupujúceho v texte.
 */
export function poukazPrePlatbu(
  poukazy: PoukazSoStavom[],
  platba: { suma: number; text: string; faktura?: string | null; fakturaKlient?: string | null },
): PoukazSoStavom | undefined {
  const cakaju = poukazy.filter((p) => p.stav === "caka");
  const text = normName(platba.text || "");
  const sumaSedi = (p: PoukazSoStavom) => Math.abs(p.cena - p.zaplatene - platba.suma) < 1;
  const zFaktury = cakaju.filter((p) => p.faktura && (platba.faktura === p.faktura || text.includes(normName(p.faktura))));
  if (zFaktury.length === 1) return zFaktury[0];
  // Faktúra vystavená kupujúcemu (číslo poukaz pri predaji ešte nepoznal):
  // VS ukáže na kupujúceho a suma sedí na jeho čakajúci poukaz.
  if (platba.fakturaKlient) {
    const naMeno = cakaju.filter((p) => p.sposob === "faktura" && normName(p.kupujuci) === normName(platba.fakturaKlient || "") && sumaSedi(p));
    if (naMeno.length === 1) return naMeno[0];
  }
  const priezvisko = (p: Poukaz) => normName(p.kupujuci).split(" ").filter(Boolean).pop() || "";
  const zhoda = cakaju.filter((p) => sumaSedi(p) && priezvisko(p).length >= 4 && text.includes(priezvisko(p).slice(0, -1)));
  if (zhoda.length) return zhoda.length === 1 ? zhoda[0] : undefined;
  // Text hovorí o poukaze, ale priezvisko v ňom nie je („Akis darkvy poukaz · Filip Stráňavský“,
  // 23. 12. 2026 — platba skončila na klientovi). Stačí, keď na tú sumu čaká práve jeden poukaz.
  if (!spominaPoukaz(platba.text)) return undefined;
  const naSumu = cakaju.filter(sumaSedi);
  return naSumu.length === 1 ? naSumu[0] : undefined;
}

/** Text platby spomína poukaz — taká platba nesmie ísť klientovi hromadne, bez pohľadu človeka. */
export const spominaPoukaz = (text: string) => /poukaz|voucher/.test(normName(text || ""));

/** Poukazy čakajúce na peniaze pre ručný výber pri platbe; tie, na ktoré sedí suma, sú prvé. */
export function poukazyNaVyber(poukazy: PoukazSoStavom[], suma: number): { poukaz: PoukazSoStavom; sumaSedi: boolean }[] {
  return poukazy.filter((p) => p.stav === "caka")
    .map((poukaz) => ({ poukaz, sumaSedi: Math.abs(poukaz.cena - poukaz.zaplatene - suma) < 1 }))
    .sort((a, b) => Number(b.sumaSedi) - Number(a.sumaSedi) || b.poukaz.predane.localeCompare(a.poukaz.predane));
}

export type KoniecPoukazu = { kluc: string; cislo: string; kupujuci: string; naCo: string; cena: number; platiDo: string; dni: number };

/** Neuplatnený poukaz mesiac pred koncom a dva týždne po ňom — na pripomienku kupujúcemu. */
export function koncia(poukazy: PoukazSoStavom[], dnes: string): KoniecPoukazu[] {
  const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
  return poukazy
    .filter((p) => p.stav === "zaplateny" || p.stav === "caka")
    .map((p) => ({ p, dni: Math.round((ms(p.platiDo) - ms(dnes)) / 86400000) }))
    .filter(({ dni }) => dni <= DNI_PRED_KONCOM && dni >= -DNI_PO_KONCI)
    .map(({ p, dni }) => ({ kluc: `poukaz-konci|${p.cislo}`, cislo: p.cislo, kupujuci: p.kupujuci, naCo: p.naCo, cena: p.cena, platiDo: p.platiDo, dni }));
}

/** „6h Balíček", „Úvodní trénink", „poukaz na 2 000 Kč". */
export const popisPoukazu = (p: Pick<Poukaz, "naCo" | "cena">) =>
  p.naCo === NA_SUMU ? `na ${Math.round(p.cena).toLocaleString("cs-CZ")} Kč` : p.naCo;
