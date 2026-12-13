/**
 * NÁVRH FAKTÚRY OD JARVISA (Jerry, 13. 12. 2026: „poprípade môžem Jarvisovi
 * povedať, aby mi takúto faktúru nachystal — pozri, písala nám tá a tá do
 * mailu, chcem, aby si jej vystavil faktúru").
 *
 * Jarvis mail prečíta (`citaj_mail`) a pošle blok `faktura-navrh`. Appka
 * z neho NEVYSTAVÍ nič — otvorí formulár Faktúry vyplnený, s náhľadom
 * dokladu, a vystavuje človek. Faktúra je číslovaný doklad a ide cudziemu
 * človeku; to, čo model vyčítal z mailu, musí niekto vidieť skôr, než to
 * dostane číslo.
 *
 * Tu je len kontrola tvaru: čo neprejde, kartička nedostane tlačidlo.
 */
import { BALICKY_NA_DALSI } from "./fakturaNaDalsi";

export type PolozkaNavrhu = { popis: string; ks: number; cena: number };

export type FakturaNavrh = {
  klient: string;
  /** Kam faktúra pôjde — z hlavičky mailu. */
  email?: string;
  /** IČ firmy, ktorá platí. Formulár ho dohľadá medzi firmami, na ktoré PSB už fakturuje. */
  ico?: string;
  /** Názov firmy, keď ju Kokpit ešte nepozná (len na ukážku v kartičke a do poľa Firma). */
  firma?: string;
  polozky: PolozkaNavrhu[];
  /** Balíček, ktorý vznikne až prvým tréningom (platba vopred). Musí byť z cenníka. */
  naDalsi?: string;
  splatnostDni?: number;
  poznamka?: string;
};

const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Blok z Jarvisovej odpovede → návrh, alebo dôvod, prečo z neho tlačidlo nebude. */
export function fakturaNavrhZBloku(o: Record<string, unknown>): { ok: true; n: FakturaNavrh } | { ok: false; dovod: string } {
  const klient = text(o.klient, 120);
  if (klient.length < 3) return { ok: false, dovod: "chýba meno klienta" };
  const surove = Array.isArray(o.polozky) ? o.polozky : [];
  const polozky: PolozkaNavrhu[] = [];
  for (const p of surove.slice(0, 6) as Record<string, unknown>[]) {
    const popis = text(p?.popis, 200);
    const ks = Math.round(Number(p?.ks ?? 1));
    const cena = Math.round(Number(p?.cena) * 100) / 100;
    if (popis.length < 3 || !(ks >= 1 && ks <= 99) || !(cena > 0 && cena < 1_000_000)) {
      return { ok: false, dovod: `položka „${popis || "?"}" nemá popis, počet alebo kladnú cenu` };
    }
    polozky.push({ popis, ks, cena });
  }
  if (!polozky.length) return { ok: false, dovod: "návrh nemá ani jednu položku" };
  const n: FakturaNavrh = { klient, polozky };
  const email = text(o.email, 160).toLowerCase();
  if (email && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) n.email = email;
  const ico = text(o.ico, 12).replace(/\s/g, "");
  if (/^\d{6,10}$/.test(ico)) n.ico = ico;
  const firma = text(o.firma, 160);
  if (firma.length >= 2) n.firma = firma;
  const naDalsi = text(o.naDalsi, 60);
  if (naDalsi) {
    // Balíček mimo cenníka by formulár nevedel vybrať a faktúra by sa k ničomu nepripojila.
    if (!BALICKY_NA_DALSI.some((b) => b.nazov === naDalsi)) return { ok: false, dovod: `balíček „${naDalsi}" nie je v cenníku` };
    n.naDalsi = naDalsi;
  }
  const sd = Math.round(Number(o.splatnostDni));
  if (sd >= 1 && sd <= 60) n.splatnostDni = sd;
  const poznamka = text(o.poznamka, 300);
  if (poznamka) n.poznamka = poznamka;
  return { ok: true, n };
}

/**
 * Ktorá položka je hlavná. Pri platbe vopred je to riadok balíčka — k nemu
 * sa faktúra viaže („na ďalší balíček"); ostatné idú ako ďalšie položky
 * toho istého klienta. Inak prvá v poradí.
 */
export function rozdelPolozky(n: FakturaNavrh): { hlavna: PolozkaNavrhu; dalsie: PolozkaNavrhu[] } {
  const i = n.naDalsi ? Math.max(0, n.polozky.findIndex((p) => p.popis.toLowerCase().includes(n.naDalsi!.toLowerCase()) || BALICKY_NA_DALSI.some((b) => b.nazov === n.naDalsi && b.cena === p.cena))) : 0;
  return { hlavna: n.polozky[i], dalsie: n.polozky.filter((_, j) => j !== i) };
}

export const spoluNavrhu = (n: FakturaNavrh) => n.polozky.reduce((a, p) => a + p.ks * p.cena, 0);

/** Udalosť, ktorou kartička v Jarvisovi pošle návrh do Faktúr (Jarvis o Workspace nevie). */
export const UDALOST_NAVRHU = "psb-faktura-navrh";
