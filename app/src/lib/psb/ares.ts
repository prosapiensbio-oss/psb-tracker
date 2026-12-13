/**
 * IČ → FIRMA A ADRESA Z ARES (Jerry, 13. 12. 2026: „je možné, aby keď zadám
 * IČO, adresa sa doplní sama?"). ARES je verejný register Ministerstva
 * financií; volá ho server (`/api/vydane-faktury`, akcia `ares`), nie
 * prehliadač. Tu je len prevod odpovede na fakturačné údaje.
 */
export type AresUdaje = { firma: string; ico: string; dic: string; ulica: string; psc: string; mesto: string; stat: string };

/** Česká kontrolná číslica IČ (mod 11) — preklep sa do registra neposiela. */
export function jePlatneIco(ico: string): boolean {
  if (!/^\d{8}$/.test(ico)) return false;
  const s = [...ico.slice(0, 7)].reduce((a, c, i) => a + Number(c) * (8 - i), 0);
  const k = (11 - (s % 11)) % 10;
  return k === Number(ico[7]);
}

type Sidlo = { nazevUlice?: string; nazevCastiObce?: string; cisloDomovni?: number; cisloOrientacni?: number; cisloOrientacniPismeno?: string; psc?: number; nazevObce?: string; nazevStatu?: string; textovaAdresa?: string };

export function udajeZAres(j: { ico?: string; obchodniJmeno?: string; dic?: string; sidlo?: Sidlo } | null | undefined): AresUdaje | null {
  if (!j?.obchodniJmeno || !j.ico) return null;
  const s = j.sidlo || {};
  const cislo = [s.cisloDomovni, s.cisloOrientacni ? `${s.cisloOrientacni}${s.cisloOrientacniPismeno || ""}` : ""].filter(Boolean).join("/");
  const ulica = [s.nazevUlice || s.nazevCastiObce || "", cislo].filter(Boolean).join(" ");
  const psc = s.psc ? String(s.psc).padStart(5, "0").replace(/^(\d{3})(\d{2})$/, "$1 $2") : "";
  return {
    firma: j.obchodniJmeno.replace(/\s+/g, " ").trim(),
    ico: j.ico, dic: j.dic || "", ulica, psc, mesto: s.nazevObce || "",
    stat: s.nazevStatu || "Česká republika",
  };
}
