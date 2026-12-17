/**
 * JARVIS SA OZVE SÁM A NEOPAKUJE SA (Jerry, 17. 12. 2026: vybral A a B
 * z `navrhy-kokpitu/jarvis-proaktivny.html`, research v `docs/proaktivni-agenti.md`).
 *
 * B — NEOPAKUJE TO ISTÉ. Jana Krala Jarvis rozpisoval 12., 13., 14., 16. aj
 * 17. 12. bez toho, aby sa na veci niečo zmenilo. Appka si preto pri každej
 * rannej správe zapíše, ktoré položky registra v nej padli (`vzas_audit`
 * action `jarvis-rano-spomenul`), a vec spomenutá aspoň v dvoch skorších
 * dňoch s rovnakým odtlačkom sa nerozpisuje. Stojí len v riadku „Stále čaká“
 * s tlačidlom „pripomenúť…“ (blok odloz-anomaliu = to isté odloženie ako
 * v Notifikáciách, takže ho vidí aj veľký chat a telefón).
 *
 * A — OZVE SA PRI ZMENE DŇA. Pri každej rannej aj zmenovej správe sa zapíše
 * snímka dnešných a zajtrajších tréningov (`jarvis-dnes-snimka`). Plánovač
 * cez deň porovná kalendár so snímkou; čo pribudlo, vypadlo alebo sa posunulo
 * (a ešte len príde), Jarvis pripíše do ranného rozhovoru a pošle na telefón.
 *
 * Čistá časť bez siete — server je v `jarvisZmenaDna.server.ts`.
 */
import { normMeno } from "./emailTriedenie";

// ── B: neopakovanie ─────────────────────────────────────────────────────────

export type SpomenutaPolozka = { kluc: string; otlacok: string };
export type DenSpomenutych = { den: string; polozky: SpomenutaPolozka[] };

/** Odkedy sa vec rozpisuje len raz: toľko skorších dní s rovnakým odtlačkom. */
export const DNI_KYM_STACI = 2;

/**
 * Čo musí ostať rovnaké, aby to bola „tá istá vec“: nadpis položky (nesie
 * sumu, počet hodín, mesiac 6M) a termín klienta (nový termín = zmena).
 * Vek položky („pred 10 dňami“) je v detaile a rastie každý deň — keby sa
 * rátal, nič by sa nikdy neopakovalo.
 */
export const otlacokPolozky = (nadpis: string, termin: string) => `${nadpis.trim()}${termin.trim()}`;

/**
 * Ktoré kľúče sa už spomenuli v aspoň `DNI_KYM_STACI` skorších dňoch s tým
 * istým odtlačkom. Dnešný deň sa nepočíta: nová správa na prosbu (rano-znova)
 * smie zopakovať, čo bolo v ráno.
 */
export function uzSpomenute(teraz: SpomenutaPolozka[], historia: DenSpomenutych[], den: string): Set<string> {
  const dni = new Map<string, Set<string>>();
  for (const h of historia) {
    if (h.den >= den) continue;
    for (const p of h.polozky) {
      const k = `${p.kluc}\u0000${p.otlacok}`;
      if (!dni.has(k)) dni.set(k, new Set());
      dni.get(k)!.add(h.den);
    }
  }
  return new Set(teraz.filter((p) => (dni.get(`${p.kluc}\u0000${p.otlacok}`)?.size || 0) >= DNI_KYM_STACI).map((p) => p.kluc));
}

/** Mená klientov, ktoré v texte stoja v «» — pravá strana zvislice je meno z dát. */
export function menaVTexte(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/«([^|»]+)(?:\|([^»]*))?»/g)) out.add(normMeno((m[2] || m[1]).trim()));
  return out;
}

/** Položky registra, ktorých klient v správe padol. Položka bez klienta sa nepočíta. */
export function spomenuteVSprave<T extends { kluc: string; klient?: string; otlacok: string }>(text: string, polozky: T[]): SpomenutaPolozka[] {
  const mena = menaVTexte(text);
  return polozky.filter((p) => p.klient && mena.has(normMeno(p.klient))).map((p) => ({ kluc: p.kluc, otlacok: p.otlacok }));
}

export type StaleCaka = { kluc: string; klient: string; nadpis: string };

const posunDni = (iso: string, dni: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + dni * 86400000).toISOString().slice(0, 10);
const kratkyDatum = (iso: string) => `${Number(iso.slice(8, 10))}. ${Number(iso.slice(5, 7))}.`;

/** Za koľko dní sa „Stále čaká“ vráti po kliknutí na „pripomenúť“. */
export const PRIPOMENUT_O_DNI = 7;

/**
 * Riadok na koniec rannej správy a tlačidlá k nemu. Skladá ho appka, nie
 * model: tlačidlo musí niesť presný kľúč registra, inak by odloženie
 * nezabralo. Najviac tri tlačidlá — viac vecí sa nečíta.
 */
export function riadokStaleCaka(polozky: StaleCaka[], den: string): string {
  if (!polozky.length) return "";
  const kedy = posunDni(den, PRIPOMENUT_O_DNI);
  const veta = `Stále čaká (bez zmeny, už som to spomínal): ${polozky.map((p) => `«${p.klient}» — ${p.nadpis.replace(new RegExp(`^${p.klient.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[—:-]\\s*`), "")}`).join(" · ")}`;
  const bloky = polozky.slice(0, 3).map((p) => "```psb-action\n" + JSON.stringify({
    type: "odloz-anomaliu", key: p.kluc, do: kedy,
    note: "Odložené z rannej správy (Stále čaká).",
    label: `${p.klient}: pripomenúť ${kratkyDatum(kedy)}`,
  }) + "\n```");
  return `${veta}\n\n${bloky.join("\n")}`;
}

// ── A: ozve sa pri zmene dňa ────────────────────────────────────────────────

/** Tréning ako jeden reťazec „YYYY-MM-DDTHH:MM|klient“ — tak sa ukladá aj porovnáva. */
export const treningKluc = (zaciatok: string, klient: string) => `${zaciatok.slice(0, 16)}|${klient}`;

/** Najviac toľko správ o zmene za deň (Jerry: „najviac 3 správy cez deň“). */
export const ZMIEN_ZA_DEN = 3;

export type ZmenaDna = {
  pribudli: { kedy: string; klient: string }[];
  vypadli: { kedy: string; klient: string }[];
  posunuli: { klient: string; z: string; na: string }[];
};

/**
 * Čo sa zmenilo oproti poslednej Jarvisovej správe. Porovnáva sa LEN to, čo
 * ešte len príde (`od` = teraz): odohraný tréning, ktorý niekto po hodine
 * zmazal z kalendára, nie je správa. Ten istý klient, ktorý z jedného času
 * vypadol a v inom pribudol, je presun.
 */
export function zmenaDna(predtym: string[], teraz: string[], od: string): ZmenaDna {
  const rozober = (x: string) => { const i = x.indexOf("|"); return { kedy: x.slice(0, i), klient: x.slice(i + 1) }; };
  const buduce = (xs: string[]) => new Set(xs.filter((x) => x.slice(0, 16) >= od.slice(0, 16)));
  const p = buduce(predtym), t = buduce(teraz);
  const vypadli = [...p].filter((x) => !t.has(x)).map(rozober);
  const pribudli = [...t].filter((x) => !p.has(x)).map(rozober);
  const posunuli: ZmenaDna["posunuli"] = [];
  for (const v of [...vypadli]) {
    const i = pribudli.findIndex((x) => x.klient === v.klient);
    if (i < 0) continue;
    posunuli.push({ klient: v.klient, z: v.kedy, na: pribudli[i].kedy });
    pribudli.splice(i, 1);
    vypadli.splice(vypadli.indexOf(v), 1);
  }
  const zorad = <T extends { kedy: string }>(a: T[]) => a.sort((x, y) => x.kedy.localeCompare(y.kedy));
  return { pribudli: zorad(pribudli), vypadli: zorad(vypadli), posunuli: posunuli.sort((x, y) => x.z.localeCompare(y.z)) };
}

export const jeZmena = (z: ZmenaDna) => z.pribudli.length + z.vypadli.length + z.posunuli.length > 0;

const DNI = ["nedeľa", "pondelok", "utorok", "streda", "štvrtok", "piatok", "sobota"];
const kedySlovom = (kedy: string, den: string) => {
  const d = kedy.slice(0, 10);
  const deň = d === den ? "dnes" : d === posunDni(den, 1) ? "zajtra" : `${DNI[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${kratkyDatum(d)}`;
  return `${deň} ${kedy.slice(11, 16)}`;
};

/** Zmena ako riadky pre model (a pre test, ktorý overí, že sa nič nestratilo). */
export function zmenaTextom(z: ZmenaDna, den: string): string {
  return [
    ...z.vypadli.map((x) => `- VYPADOL: ${x.klient} (${kedySlovom(x.kedy, den)})`),
    ...z.pribudli.map((x) => `- PRIBUDOL: ${x.klient} (${kedySlovom(x.kedy, den)})`),
    ...z.posunuli.map((x) => `- POSUNUL SA: ${x.klient} z ${kedySlovom(x.z, den)} na ${kedySlovom(x.na, den)}`),
  ].join("\n");
}

export const ZMENA_SYSTEM = `Si Jarvis, osobný asistent Jerryho — trénera a majiteľa štúdia ProSapiens Biomechanic v Brne. Ráno si mu poslal rannú správu. Teraz sa mu v kalendári zmenil dnešok alebo zajtrajšok a ty mu to píšeš sám, bez toho, aby sa pýtal. Po slovensky, tykáš, pokojne a vecne.

- Najviac 70 slov. Žiadne nadpisy, odrážky ani pozdrav.
- PRVÁ VETA sa ukáže na zamknutej obrazovke: povie, čo sa zmenilo (kto vypadol, pribudol alebo sa posunul a kedy).
- Zmenu urobil Jerry alebo klient v kalendári, NIE ty. ZLE: „posunul som ti Širokého“. DOBRE: „«Branislav Široký» sa posunul z 15:00 na 16:00“.
- Potom najviac dve veci, ktoré z toho plynú a pýtajú si jeho krok: napríklad vypadol niekto, kto mal mať poslednú hodinu z balíčka alebo hodnotiaci rozhovor.
- Uvoľnený čas ponúkni niekomu LEN vtedy, keď v „KEDY ZVYKNE CHODIŤ“ stojí presne ten istý deň v týždni a hodina. Iný deň alebo iná hodina nie je návrh — vtedy o voľnom čase nič nehovor.
- Keď z toho neplynie nič, správa je LEN prvá veta. Nepíš, čo nehorí ani čo nerobíš (ZLE: „nič nehorí“, „voľný čas nikomu neponúkam“).
- Nevymenúvaj, čo sa nezmenilo. Neopakuj rannú správu.
- Čo ti Jerry pod rannou správou vysvetlil, to platí. Koho majú „Pauzy“, toho nespomínaj.
- Nerozkazuj. Povedz, čo by si spravil ty. Nič si nevymýšľaj, čísla a časy ber len z podkladov. Nepíš, že si niečo zapísal alebo poslal.
- KAŽDÉ meno klienta obal do «» v tvare «čo sa zobrazí|meno z dát», keď je tvar rovnaký, stačí «meno». Aj v prvej vete.`;
