/**
 * CHÝBAJÚCA PLATBA A DVE PLATBY V JEDEN DEŇ (Jerry, 26. 12. 2026).
 *
 * Dlh (`dlhyKlientov`) odpúšťa balíčky, ktoré PTminder viedol ako zaplatené,
 * a tým aj platbu, ktorá naozaj neprišla: Vanková, Podolová, Rupová a Tomáš
 * Dvořák mali o jeden balíček viac než platieb a nikto to nepovedal. Tu sa
 * preto porovná celok: všetko, čo si klient od 1. 6. 2026 kúpil, proti
 * všetkému, čo zaplatil. O čom už hovorí dlh, to sa odráta, takže sa jedna
 * suma nehlási dvakrát.
 *
 * Je to OTÁZKA, nie dlh: do súm, QR ani SMS nevstupuje.
 */
import { BARTER_KLIENTI } from "./barter";
import { normName } from "./format";
import { KOKPIT_OD } from "./sedeniaZKalendara";

/** Začiatok porovnania. Staršie balíčky história nesie neúplne. */
export const POROVNANIE_OD = "2026-06-01";
/** Pod touto sumou je to zľava alebo zaokrúhlenie (Matlová 779, Hrůzová), nie balíček. */
export const MIN_CHYBA_KC = 2000;
/** Dve platby v jeden deň sa sledujú odvtedy, čo beží kniha platieb. */
export const DVE_PLATBY_OD = "2026-12-01";
/** Úvodný tréning sa platil aj bez zapísaného balíčka. */
const UVODNY_KC = 1100;

const den = (s: string | null | undefined) => String(s || "").slice(0, 10);
const dni = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000;
const suc = (xs: { suma: number }[]) => xs.reduce((n, x) => n + x.suma, 0);

export type PlatbaPorovnania = { id?: string; klient: string; datum: string; suma: number; zruseneAt?: string | null; sposob?: string; fioId?: string | null };
export type BalicekPorovnania = { klient: string; nazov: string; cena: number | null; platnostOd: string; zruseneAt?: string | null; poznamka?: string | null };
export type RiadokPorovnania = { den: string; suma: number; popis: string };
export type ChybajucaPlatba = {
  kluc: string; klient: string;
  /** Koľko chýba okrem toho, čo už appka vedie ako dlh. */
  chyba: number;
  /** Koľko z rozdielu už stojí v zozname Dlhujú. */
  vDlhu: number;
  balicky: RiadokPorovnania[];
  platby: RiadokPorovnania[];
};
export type VstupPorovnania = {
  balicky: BalicekPorovnania[];
  platby: PlatbaPorovnania[];
  ptPlatby: { klient: string; datum: string; suma: number }[];
  historia: { klient: string; nazov: string; od: string; cena: number | null }[];
  dlhy: { klient: string; doplatit: number }[];
};

const PREDPONA = "chybaplatba|";
/**
 * Začiatok odpovede z Platieb a balíčkov. „Vybavené" na notifikácii ju skryje,
 * ale otázku nezodpovie — ostáva v karte aj v kontrole mesiaca.
 */
export const ODPOVED = "odpoveď: ";
const jeOdpoved = (a: { note?: string } | undefined) => String(a?.note || "").startsWith(ODPOVED);

/** Platby z Kokpitu a PTmindera; tá istá platba v oboch je raz. */
function spojene(platby: PlatbaPorovnania[], pt: VstupPorovnania["ptPlatby"]): RiadokPorovnania[] {
  const out = platby.filter((p) => !p.zruseneAt && p.suma > 0).map((p) => ({ den: den(p.datum), suma: p.suma, popis: p.sposob || "" }));
  const pouzite = new Set<number>();
  const kokpit = out.length;
  for (const p of [...pt].filter((x) => x.suma > 0).sort((a, b) => den(a.datum).localeCompare(den(b.datum)))) {
    let naj = -1;
    for (let i = 0; i < kokpit; i++) {
      if (pouzite.has(i) || Math.abs(out[i].suma - p.suma) > Math.max(60, out[i].suma * 0.06) || dni(out[i].den, den(p.datum)) > 25) continue;
      if (naj < 0 || dni(out[i].den, den(p.datum)) < dni(out[naj].den, den(p.datum))) naj = i;
    }
    if (naj >= 0) pouzite.add(naj);
    else out.push({ den: den(p.datum), suma: p.suma, popis: "PTminder" });
  }
  return out;
}

/** Kúpené a zaplatené od 1. 6. 2026 za každého klienta, ktorý má balíček s cenou. */
export function porovnanieKlientov(v: VstupPorovnania): { klient: string; balicky: RiadokPorovnania[]; platby: RiadokPorovnania[]; rozdiel: number }[] {
  const barter = new Set(BARTER_KLIENTI.map(normName));
  const mena = new Map<string, string>();
  for (const b of [...v.historia, ...v.balicky]) mena.set(normName(b.klient), b.klient);
  const out: ReturnType<typeof porovnanieKlientov> = [];
  for (const [k, klient] of mena) {
    if (barter.has(k)) continue;
    const balicky: RiadokPorovnania[] = v.balicky
      // Zostatok prevzatý z PTmindera je snímka, nie predaj.
      .filter((b) => normName(b.klient) === k && !b.zruseneAt && (b.cena || 0) > 0 && !/^zostatok prevzatý/i.test(b.poznamka || ""))
      .map((b) => ({ den: den(b.platnostOd), suma: b.cena || 0, popis: b.nazov }));
    for (const h of v.historia) {
      const d = den(h.od);
      // Od 1. 10. vedie predaje Kokpit; PTminder má tie isté pod iným dňom (Heinrich, Stoklásková).
      if (normName(h.klient) !== k || !d || !((h.cena || 0) > 0) || d >= KOKPIT_OD) continue;
      if (balicky.some((b) => dni(b.den, d) <= 5)) continue;
      balicky.push({ den: d, suma: h.cena || 0, popis: h.nazov });
    }
    const vOkne = (x: RiadokPorovnania) => x.den >= POROVNANIE_OD;
    const b = balicky.filter(vOkne).sort((x, y) => x.den.localeCompare(y.den));
    if (!b.length) continue;
    const maUvodny = b.some((x) => x.suma === UVODNY_KC);
    const p = spojene(v.platby.filter((x) => normName(x.klient) === k), v.ptPlatby.filter((x) => normName(x.klient) === k))
      .filter((x) => vOkne(x) && (maUvodny || x.suma !== UVODNY_KC))
      .sort((x, y) => x.den.localeCompare(y.den));
    out.push({ klient, balicky: b, platby: p, rozdiel: Math.round(suc(b) - suc(p)) });
  }
  return out;
}

export function chybajucePlatby(v: VstupPorovnania, acks: Record<string, { note?: string } | undefined> = {}): ChybajucaPlatba[] {
  const out: ChybajucaPlatba[] = [];
  for (const x of porovnanieKlientov(v)) {
    const k = normName(x.klient);
    const vDlhu = Math.round(v.dlhy.filter((d) => normName(d.klient) === k).reduce((n, d) => n + d.doplatit, 0));
    const chyba = x.rozdiel - vDlhu;
    if (chyba < MIN_CHYBA_KC) continue;
    /**
     * Odpoveď platí na sumu, ktorú človek videl: otázka sa vráti, až keď
     * k nej pribudne ďalší chýbajúci balíček.
     */
    let uzavrete = 0;
    for (const [kluc, a] of Object.entries(acks)) {
      if (!kluc.startsWith(PREDPONA) || !jeOdpoved(a)) continue;
      const [, meno, suma] = kluc.split("|");
      if (normName(meno || "") === k) uzavrete = Math.max(uzavrete, Number(suma) || 0);
    }
    if (uzavrete && chyba - uzavrete < MIN_CHYBA_KC) continue;
    out.push({ kluc: `${PREDPONA}${x.klient}|${chyba}`, klient: x.klient, chyba, vDlhu, balicky: x.balicky, platby: x.platby });
  }
  return out.sort((a, b) => b.chyba - a.chyba);
}

/** Jedna veta pre notifikáciu, kartu, uzávierku aj Jarvisa. */
export function vetaChybajucej(x: ChybajucaPlatba): string {
  const kc = (n: number) => `${Math.round(n).toLocaleString("cs-CZ").replace(/\s/g, " ")} Kč`;
  return `od 1. 6. 2026 kúpené za ${kc(suc(x.balicky))}, zaplatené ${kc(suc(x.platby))}. Chýba ${kc(x.chyba)}`
    + (x.vDlhu ? ` okrem ${kc(x.vDlhu)}, ktoré už stoja v dlhoch` : "");
}

export type DvePlatby = {
  kluc: string; klient: string; datum: string;
  /** Platba zapísaná ručne — len tá sa dá upraviť. */
  rucna: { id: string; suma: number };
  /** Platba z riadku zošita. */
  zosit: { id: string; suma: number };
};

/**
 * Tá istá hotovosť dvakrát s inou sumou (Patrik Lutonský, 7. 12. 2026: ručne
 * 9 400 Kč, zo zošita 5 500 Kč). Rozdelená platba za jeden balíček otázka nie je.
 */
export function dvePlatbyVDen(platby: PlatbaPorovnania[], balicky: BalicekPorovnania[], acks: Record<string, { note?: string } | undefined> = {}): DvePlatby[] {
  const zive = platby.filter((p) => p.id && !p.zruseneAt && p.suma > 0 && p.sposob === "hotovost" && den(p.datum) >= DVE_PLATBY_OD);
  const out: DvePlatby[] = [];
  for (const r of zive.filter((p) => !p.fioId)) {
    const z = zive.find((p) => p.fioId && normName(p.klient) === normName(r.klient) && den(p.datum) === den(r.datum));
    if (!z) continue;
    const spolu = r.suma + z.suma;
    if (balicky.some((b) => normName(b.klient) === normName(r.klient) && !b.zruseneAt && Math.abs((b.cena || 0) - spolu) <= 1)) continue;
    const kluc = `dveplatby|${r.id}`;
    if (jeOdpoved(acks[kluc])) continue;
    out.push({ kluc, klient: r.klient, datum: den(r.datum), rucna: { id: r.id as string, suma: r.suma }, zosit: { id: z.id as string, suma: z.suma } });
  }
  return out;
}
