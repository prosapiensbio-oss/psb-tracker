/**
 * PLATBY A HODINY PRED ZAMKNUTÍM MESIACA (Jerry, 26. 12. 2026: „pridaj do
 * kontroly pred zamknutím mesiaca platby aj viac hodín, než ostalo, ale aj
 * opak: menej hodín, ako ostáva").
 *
 * Štyri otázky za mesiac: balíček bez platby, platba bez balíčka, doplnenie
 * väčšie, než z balíčka ostalo, a hodiny, ktoré ostali a nikam sa nezapísali.
 * Ku každej stačí oprava alebo klik „Viem o tom", inak by jeden dlžník držal
 * mesiac otvorený navždy.
 */
import { fmtCZK, fmtDMY, normName } from "./format";
import { vetaChybajucej, type ChybajucaPlatba, type DvePlatby } from "./kontrolaPlatieb";
import type { PlatbaBezBalicka } from "./platbyBezBalicka";
import type { DlhPolozka } from "./zaplatene";
import { nesedia, type KontrolaHodin } from "./kontrolaHodin";
import { zvysokNaKonci, type BalicekPreZostatok, type SedeniePreZostatok } from "./zostatokKokpitu";

/** Prvý kontrolovaný mesiac: stav k 30. 11. 2026 sa prijal ako správny. */
export const KONTROLA_MESIACA_OD = "2026-12";

export type KoniecBalicka = { nazov: string; koniec: string; ostalo: number; doplnene: number; prenesene: number };

const den = (s: string | null | undefined) => String(s || "").slice(0, 10);
const jeZvysok = (b: BalicekPreZostatok) => !b.kotva && /doplnenie|prenesen/i.test(b.nazov || "");
/** Automatický balíček s prenesenými hodinami začne prvým tréningom, nie hneď. */
const DNI_PRENOSU = 60;

/** Balíčky, ktorým od 1. 12. 2026 skončila platnosť: koľko ostalo a koľko sa z toho zapísalo ďalej. */
export function konceBalickov(
  balicky: BalicekPreZostatok[], klient: string, sedenia: SedeniePreZostatok[], dnes: string,
  zadarmo: Set<string> = new Set(), nezaplatene: Set<string> = new Set(),
): KoniecBalicka[] {
  const k = normName(klient);
  const moje = balicky.filter((b) => normName(b.klient) === k && !b.zruseneAt);
  return moje
    .filter((b) => b.hodiny != null && !b.kotva && !b.ukonceny && !jeZvysok(b)
      && den(b.platnostDo) >= `${KONTROLA_MESIACA_OD}-01` && den(b.platnostDo) < dnes)
    .map((b) => {
      const koniec = den(b.platnostDo);
      const strop = new Date(Date.parse(`${koniec}T00:00:00Z`) + DNI_PRENOSU * 86400000).toISOString().slice(0, 10);
      const poKonci = (x: BalicekPreZostatok) => den(x.platnostOd) >= koniec && den(x.platnostOd) <= strop;
      // Doplnenie začína v deň konca a zvyšok by vynulovalo — počíta sa bez neho.
      const ostalo = Math.max(0, zvysokNaKonci(moje.filter((x) => !(jeZvysok(x) && poKonci(x))), klient, sedenia, b, zadarmo, nezaplatene));
      const dalsie = moje.filter((x) => x !== b && poKonci(x));
      const hodin = (xs: BalicekPreZostatok[]) => xs.reduce((n, x) => n + (x.hodiny || 0), 0);
      return {
        nazov: b.nazov, koniec, ostalo,
        doplnene: hodin(dalsie.filter((x) => /doplnenie/i.test(x.nazov))),
        prenesene: hodin(dalsie.filter((x) => /prenesen/i.test(x.nazov))) + dalsie.filter((x) => !jeZvysok(x)).reduce((n, x) => n + (x.prenesene || 0), 0),
      };
    });
}

export type NalezMesiaca = {
  kluc: string;
  druh: "balicek-bez-platby" | "platba-bez-balicka" | "viac-hodin" | "menej-hodin";
  klient: string; text: string;
  /** Prečo to v zozname stojí a kedy to zmizne (Jerry, 1. 1. 2027: „napíš mi tam, prečo tam je"). */
  preco: string;
  /** Začiatok nezaplateného balíčka — k nemu sa ukáže, ako dlho klient čaká a ako platí zvyčajne. */
  od?: string;
  /** Rieši sa v Platbách a balíčkoch vlastnou otázkou, „Viem o tom" tu nestačí. */
  otazka?: boolean;
};

/** „Viem o tom" pri nezaplatenom balíčku platí len pre uzávierku mesiaca; dlh ostáva. */
export const klucDlhuMesiaca = (mk: string, d: { klient: string; den: string }) => `mesiackontrola|${mk}|balicek-bez-platby|${d.klient}|${d.den}`;

export const NAZOV_NALEZU: Record<NalezMesiaca["druh"], string> = {
  "balicek-bez-platby": "Balíček bez platby",
  "platba-bez-balicka": "Platba bez balíčka",
  "viac-hodin": "Viac hodín, než ostalo",
  "menej-hodin": "Menej hodín, než ostalo",
};

type Acks = Record<string, { note?: string } | undefined>;
const zodpovedane = (acks: Acks, kluc: string) => !!acks[kluc] && !String(acks[kluc]?.note || "").startsWith("odlozene|");
const h = (n: number) => `${Math.round(n * 10) / 10} h`;

export function nalezyMesiaca(mk: string, v: {
  clients: Record<string, { name: string; konceBalickov?: KoniecBalicka[]; kontrolaHodin?: KontrolaHodin | null }>;
  dlhy?: DlhPolozka[];
  platbyBezBalicka?: PlatbaBezBalicka[];
  chybajucePlatby?: ChybajucaPlatba[];
  dvePlatby?: DvePlatby[];
  acks: Acks;
}): NalezMesiaca[] {
  if (mk < KONTROLA_MESIACA_OD) return [];
  const out: NalezMesiaca[] = [];
  const pridaj = (druh: NalezMesiaca["druh"], klient: string, co: string, text: string, preco: string, od?: string) => {
    const kluc = `mesiackontrola|${mk}|${druh}|${klient}|${co}`;
    if (!zodpovedane(v.acks, kluc)) out.push({ kluc, druh, klient, text, preco, ...(od ? { od } : {}) });
  };
  for (const d of v.dlhy || []) {
    // Aj starší dlh: kto nezaplatil za november, chýba aj pri decembri. Kľúč nesie
    // mesiac uzávierky, takže „Viem o tom" platí raz a o mesiac sa opýta znova.
    if (d.den.slice(0, 7) > mk) continue;
    const prislo = Math.round(d.cena - d.doplatit);
    pridaj("balicek-bez-platby", d.klient, d.den, `${d.nazov} od ${fmtDMY(d.den)} za ${fmtCZK(d.cena)}, chýba ${fmtCZK(d.doplatit)}.`,
      `${d.den.slice(0, 7) < mk ? "ostalo otvorené zo staršieho mesiaca, " : ""}${prislo > 0 ? `zaplatená je len časť, ${fmtCZK(prislo)}` : "balíček začal a klient zaň nemá priradenú žiadnu platbu z banky, zo zošita ani v bitcoine"}. Zmizne samo, keď sa platba priradí.`, d.den);
  }
  for (const x of v.chybajucePlatby || []) {
    out.push({ kluc: x.kluc, druh: "balicek-bez-platby", klient: x.klient, text: `${vetaChybajucej(x).replace(/^od/, "Od")}.`, otazka: true,
      preco: "balíčkov je zapísaných viac než platieb. Buď prišla hotovosť, ktorú nikto nezapísal, alebo klient nezaplatil. Kokpit to sám nerozozná, preto treba vybrať odpoveď." });
  }
  for (const p of v.platbyBezBalicka || []) {
    if (p.datum.slice(0, 7) > mk || zodpovedane(v.acks, `platbanavyse|${p.klient}|${p.suma}`)) continue;
    pridaj("platba-bez-balicka", p.klient, p.datum, `${fmtCZK(p.suma)} z ${fmtDMY(p.datum)} nemá na čo ísť.`,
      "peniaze prišli, ale klient nemá balíček, ktorý by nimi bol zaplatený. Treba mu balíček založiť, alebo platbu priradiť inému klientovi.");
  }
  for (const x of v.dvePlatby || []) {
    if (x.datum.slice(0, 7) !== mk) continue;
    out.push({ kluc: x.kluc, druh: "platba-bez-balicka", klient: x.klient, otazka: true,
      preco: "môže to byť tá istá hotovosť zapísaná dvakrát. Treba povedať, koľko klient naozaj dal.",
      text: `${fmtDMY(x.datum)} sú zapísané dve platby: ručne ${fmtCZK(x.rucna.suma)} a zo zošita ${fmtCZK(x.zosit.suma)}.` });
  }
  for (const c of Object.values(v.clients)) {
    for (const b of c.konceBalickov || []) {
      if (b.koniec.slice(0, 7) !== mk) continue;
      if (b.doplnene - b.ostalo >= 1) {
        pridaj("viac-hodin", c.name, b.koniec, `Balíčku do ${fmtDMY(b.koniec)} ostalo ${h(b.ostalo)}, ale dopísané sú ${h(b.doplnene)}.`,
          "klient dostal ako doplnenie viac hodín, než mu z balíčka ostalo.");
      }
      const zapisane = b.doplnene + b.prenesene;
      const odpoved = v.acks[`platnost|${c.name}|${b.koniec}`];
      const rozhodnute = zodpovedane(v.acks, `platnost|${c.name}|${b.koniec}`);
      // „doplnenie 2 h, 1 h prepadlo" — sľúbené hodiny musia byť naozaj zapísané.
      const slub = rozhodnute ? /doplnenie (\d+(?:[.,]\d+)?) h|(\d+(?:[.,]\d+)?) h doplnenie/i.exec(String(odpoved?.note || "")) : null;
      // Viac, než naozaj ostalo, sa nečaká (Divinová: rozhodnuté 2 h, ostala 1).
      const slubene = slub ? Math.min(b.ostalo, Number((slub[1] || slub[2]).replace(",", "."))) : 0;
      if (!rozhodnute && b.ostalo - zapisane >= 1) {
        pridaj("menej-hodin", c.name, b.koniec, `Balíčku do ${fmtDMY(b.koniec)} ostalo ${h(b.ostalo)}, ${zapisane ? `ďalej sa zapísalo len ${h(zapisane)}` : "nikam sa nezapísali"} a nikto nerozhodol, že prepadli.`,
          "balíček skončil s neodtrénovanými hodinami. Treba ich doplniť, alebo nechať prepadnúť.");
      } else if (slubene - zapisane >= 1) {
        pridaj("menej-hodin", c.name, b.koniec, `Po balíčku do ${fmtDMY(b.koniec)} malo ostať ${h(slubene)} ako doplnenie, zapísané sú ${h(zapisane)}.`,
          "sľúbené doplnenie sa nezapísalo celé.");
      }
    }
    const kh = c.kontrolaHodin;
    if (kh && nesedia(kh) && !zodpovedane(v.acks, `hodiny|${c.name}|${kh.rozdiel}`) && !out.some((x) => x.druh === "viac-hodin" && x.klient === c.name)) {
      pridaj("viac-hodin", c.name, `kniha-${kh.rozdiel}`, `Karta ukazuje ${h(kh.karta)}, zaplatené mínus odtrénované je ${h(kh.kniha)}.`,
        "zostatok na karte klienta nesedí so zaplatenými a odtrénovanými hodinami.");
    }
  }
  return out;
}
