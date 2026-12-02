// Rituály — kedy sa čo zapisuje a čo z toho ešte chýba.
//
// Jerryho odpoveď na otázku, prečo sú týždenné zápisy prázdne, nebola „je to
// zbytočné", ale „je to úplne nový zvyk". Appka teda nemá pridať ďalšie
// políčko, má pripomenúť — a pripomenúť vtedy, kedy sa to naozaj robí:
//
//   • týždenný zápis — cez víkend (piatok až nedeľa)
//   • mesačný — prvý víkend nasledujúceho mesiaca (viď prevadzka.md)
//   • kvartálny — v prvých dňoch po skončení kvartálu
//
// Zámerne to NIE je „každý deň, kým to nevyplníš". Pripomienka, ktorá svieti
// stále, prestane byť pripomienkou a stane sa tapetou; presne tak zomrel
// pôvodný zámer týždenných zápisov.

import { chybajuOdpovede, NOVE_OTAZKY_OD, predoslyMesiac } from "./otazkyMesiaca";
import { mesiacCely, weekKey, weekLabel } from "./format";
import { denVTyzdniPraha, dnesPraha, mesiacPraha } from "./cas";

export type Ritual = {
  id: string;
  /** "tyzden" | "mesiac" | "kvartal" | "kontrola" */
  druh: "tyzden" | "mesiac" | "kvartal" | "kontrola";
  nadpis: string;
  detail: string;
  /** Kam to zapísať — dvojica pre navigáciu. */
  ciel: { tab: string; sub?: string; mesiac?: string; tyzden?: string };
  /**
   * Komu pripomienka patrí. Bez toho by ju filter trénera ukazoval obom —
   * a týždenná únava je zápis jedného človeka o sebe, nie spoločná úloha.
   */
  trener?: string;
  /**
   * Keď je hotová, zmizne aj zo zoznamu „Čo chceš zapísať".
   *
   * Platí pre dobiehanie minulého týždňa: jeho jediný zmysel je povedať
   * „niečo ti ušlo". Dobehnutý riadok s nadpisom „Chýba…" a telom „máte
   * zapísané" si protirečí a len predlžuje zoznam.
   */
  tichyKedHotovy?: boolean;
  /** true = práve teraz je čas to spraviť a nie je to spravené */
  splatne: boolean;
  /** true = už je to za dané obdobie vyplnené */
  hotove: boolean;
};

const PEOPLE = ["jerry", "terezka"] as const;


/**
 * Prvý deň, keď má zmysel pýtať si mesačnú uzávierku.
 *
 * Jerry, 1. 9. 2026: „dnes je 1. 9. a vyskočili mi všetky notifikácie typu
 * treba zapísať platba… potreboval by som, aby mi to vyskakovali prvý víkend
 * v novom mesiaci." Dovtedy pripomienka svietila od prvého dňa — v utorok,
 * keď ešte nie sú nahraté doklady a uzávierka sa fyzicky nedá spraviť.
 *
 * Pravidlo je z `prevadzka.md` oddiel 13: uzávierka je prvý víkend
 * nasledujúceho mesiaca, a **keď prvý padne na piatok alebo víkend, je to až
 * ten ďalší** — inak by uzávierka pripadla na deň, keď mesiac práve skončil
 * a PTminder ešte nemá zaúčtované.
 *
 * Vracia PIATOK, lebo víkend sa v Kokpite počíta od piatka (rovnako ako pri
 * týždennom zápise).
 */
export function prvyVikendMesiaca(rok: number, mesiacOd0: number): Date {
  const prvy = new Date(Date.UTC(rok, mesiacOd0, 1));
  const den = prvy.getUTCDay() || 7;          // pondelok 1 … nedeľa 7
  // Do najbližšieho piatku; keď 1. padne na pi/so/ne, preskakuje sa o týždeň.
  const doPiatku = den <= 4 ? 5 - den : 12 - den;
  return new Date(Date.UTC(rok, mesiacOd0, 1 + doPiatku));
}

/**
 * Pripomienky, ktoré už NEPATRIA do registra ani do „+ Zápis".
 *
 * Jerry, 5. 10. 2026: „dáva zmysel, aby to bolo na dvoch miestach?" — nie.
 * Týždenná vyťaženosť sa sama rozbalí navrchu Workspace (krok 1) a mesačné
 * kontroly majú vlastnú kartu. Druhá pripomienka na Dnes len strašila
 * druhýkrát. Workspace ich číta z `ritualy()` priamo, preto sa filtrujú až
 * pri registri.
 */
/** Štyri mesačné kontroly — jedna oblasť na týždeň (27. 8. 2026). */
const KONTROLY: { tyzden: number; id: string; nadpis: string; detail: string; ciel: Ritual["ciel"] }[] = [
  {
    tyzden: 1, id: "peniaze", nadpis: "Mesačná kontrola: Peniaze",
    detail: "Tri otázky Jarvisovi a porovnaj s obrazovkou: tržby a zisk uzavretého mesiaca (musia sedieť na korunu s Peniaze → Zisky), rezerva a koľko chýba do cieľa (dátum stavu účtu nesmie byť starší než mesiac), dlh z výplat a jeho tempo. Keď sa dve čísla líšia, je to nález — nie zaokrúhlenie.",
    ciel: { tab: "vzas", sub: "pnl" },
  },
  {
    tyzden: 2, id: "klienti", nadpis: "Mesačná kontrola: Klienti & register",
    detail: "Prejdi otvorené notifikácie a pri každej si odpovedz: je pravdivá? Falošný poplach je chyba rovnakej váhy ako zmeškaný — nahlás ho Claudovi. Over odmlčaných proti realite a či niekto v zozname nechýba (klient, o ktorom vieš, že prestal, a appka mlčí).",
    ciel: { tab: "tracker", sub: "klienti" },
  },
  {
    tyzden: 3, id: "marketing", nadpis: "Mesačná kontrola: Marketing",
    detail: "Lievik: klikni na každé číslo a over mená (číslo bez mien sa nedá overiť). Percentá musia byť z tej istej skupiny ľudí — nič nad 100 %. V karte Čo publikovať ďalej odklepni hotové. Dopyty: každý má zdroj a dôvod, prečo z neho nebol klient.",
    ciel: { tab: "marketing", sub: "lievik" },
  },
  {
    tyzden: 4, id: "jarvis", nadpis: "Mesačná kontrola: Jarvis & dáta",
    detail: "Polož Jarvisovi tri otázky, na ktoré poznáš odpoveď z obrazovky (tržby mesiaca, posledné sedenie konkrétneho klienta, niečo z prázdnej tabuľky) — musí sedieť, a pri prázdnej tabuľke povedať „nemerali sme“, nie si vymýšľať. Over vek importov: Instagram (Metricool) nemá byť starší než dva týždne a banka sa má sťahovať každú noc (Fio).",
    ciel: { tab: "jarvis" },
  },
];

/**
 * KONTROLY UZATVÁRANÉHO MESIACA — krok uzávierky a podmienka zamknutia.
 *
 * Jerry, 9. 10. 2026: „mesačnú kontrolu mi daj ako podmienku uzamknutia
 * mesiaca — je pre mňa dosť mätúce, keď je tam uzamknutie mesiaca aj
 * kontrola, sú to dve položky, ktoré by sa dali dať do jednej." Kľúč je ten
 * istý ako pri bývalej karte (`zapis|kontrola-<oblasť>-RRRR-MM`), takže
 * odškrtnuté zostáva odškrtnuté.
 */
export function kontrolyMesiaca(mk: string): { id: string; nadpis: string; detail: string; ciel: Ritual["ciel"]; splatne: boolean }[] {
  return KONTROLY.map((k) => ({ id: `kontrola-${k.id}-${mk}`, nadpis: k.nadpis, detail: k.detail, ciel: k.ciel, splatne: false }));
}

export const mimoWorkspace = <T extends { druh: string }>(r: T): boolean => r.druh !== "tyzden" && r.druh !== "kontrola";

export function ritualy(
  dnes: Date,
  weeks: Record<string, Record<string, string>>,
  monthNotes: Record<string, { note?: string; answers?: Record<string, string> }>,
  /** Čo ešte nie je nahraté — pripomienka na zápis čaká, kým je zoznam prázdny. */
  doklady?: { chybaju: string[] },
  /**
   * Sú týždenné a mesačné zápisy už načítané zo servera?
   *
   * Jerry, 1. 9. 2026: appka mu tvrdila, že týždeň 24. 8. zostal bez
   * hodnotenia — pritom bol vyplnený oboma. Nebola to chyba pravidla:
   * `weeks` bolo ešte PRÁZDNE, lebo panel sa otvoril skôr, než dobehol fetch,
   * a z prázdna sa vyrobilo tvrdenie „chýba".
   *
   * Prázdna odpoveď nie je dôkaz. Kým dáta nie sú, pripomienka mlčí —
   * falošné „nezapísal si to" je horšie než pripomienka o sekundu neskôr,
   * lebo raz uverené sa overuje ručne.
   *
   * Predvolené `true` kvôli starším volaniam a testom, ktoré dáta dodávajú
   * priamo.
   */
  opts?: { nacitane?: boolean; stavDatum?: string },
): Ritual[] {
  const nacitane = opts?.nacitane ?? true;
  const out: Ritual[] = [];
  // Všetko podľa PRAŽSKÉHO dňa — ranná správa beží na serveri v UTC a medzi
  // polnocou a druhou by tam bol ešte včerajšok (piatok by bol štvrtok).
  const dD = dnesPraha(dnes);
  const [rokP, mesP, denP] = dD.split("-").map(Number);
  const den = denVTyzdniPraha(dnes);
  const denVMesiaci = denP;

  // ── Týždenný ────────────────────────────────────────────────────────────
  // Zapisuje sa za PREBIEHAJÚCI týždeň, cez víkend. Piatok je najskorší deň,
  // kedy má zmysel sa pýtať „aký bol týždeň" — v stredu to človek nevie.
  //
  // Pripomienka je PO OSOBÁCH, nie jedna spoločná. Do 29. 8. 2026 zhasínala,
  // len čo hodnotenie napísal ktokoľvek z dvojice — takže keď Jerry zapísal
  // svoju sedmičku, Terezke pripomienka zmizla a svoj týždeň nemala kde nájsť.
  // V dátach to bolo vidieť: týždeň 24. 8. má jerry_score 7 a od Terezky iba
  // poznámku, týždne 10. a 17. 8. nemajú od nej nič. Únava je zápis jedného
  // človeka o sebe — cudzí zápis ho nemôže odškrtnúť.
  //
  // Pýta sa na DVA týždne: prebiehajúci od piatku a minulý, kým je nezapísaný.
  // Jeden týždeň spätne je zámerná hranica (Jerry, 29. 8. 2026) — bez nej
  // týždeň, ktorý sa v nedeľu nestihol, zmizol v pondelok navždy a už sa
  // nikdy nepripomenul (tak zostal prázdny týždeň 17. 8.). S väčším rozsahom
  // by sa zas nakopil stĺpec starých riadkov, čo je presne tá tapeta, ktorej
  // sa celý modul vyhýba.
  const tw = weekKey(dD);
  // Pondelok o týždeň skôr. Počíta sa v UTC z UTC polnoci, takže sa cez
  // zmenu času neposunie o deň.
  const twMinuly = weekKey(new Date(Date.parse(`${tw}T00:00:00Z`) - 7 * 86400_000).toISOString());
  for (const p of PEOPLE) {
    const kto = p === "jerry" ? "Jerry" : "Terezka";
    const mam = (k: string) => String((weeks[k] || {})[`${p}_score`] ?? "").trim() !== "";
    const vyplneny = mam(tw);
    out.push({
      id: `tyzden-${tw}-${p}`,
      druh: "tyzden",
      nadpis: "Zapíš týždennú únavu",
      detail: vyplneny
        ? "Tento týždeň máš zapísaný."
        : "Náročnosť týždňa 1–10 (1 = ľahký, 10 = veľmi ťažký), odtrénované hodiny a poznámka — kým to máš v hlave. V pondelok si to už nikto nepamätá. Klik otvorí rovno tento týždeň.",
      // Bez týždňa dopadol klik na zoznam a človek si musel nájsť riadok sám.
      ciel: { tab: "workspace", sub: "kalendar", tyzden: tw },
      trener: kto,
      splatne: nacitane && !vyplneny && den >= 5,
      hotove: vyplneny,
    });
    const vyplnenyMinuly = mam(twMinuly);
    out.push({
      id: `tyzden-${twMinuly}-${p}`,
      druh: "tyzden",
      nadpis: "Chýba únava za minulý týždeň",
      detail: vyplnenyMinuly
        ? `Týždeň ${weekLabel(twMinuly)} máš zapísaný.`
        : `Týždeň ${weekLabel(twMinuly)} zostal bez hodnotenia. Toto je posledná pripomienka — v pondelok sa už nevráti. Klik otvorí rovno ten týždeň.`,
      ciel: { tab: "workspace", sub: "kalendar", tyzden: twMinuly },
      trener: kto,
      tichyKedHotovy: true,
      splatne: nacitane && !vyplnenyMinuly,
      hotove: vyplnenyMinuly,
    });
  }

  // ── Mesačný ─────────────────────────────────────────────────────────────
  // Uzávierka je prvý víkend nasledujúceho mesiaca — ale pripomienka NEZHASÍNA
  // kalendárom, iba zápisom. Prvá verzia zhasla po tom víkende a presne to sa
  // stalo: 4. augusta odznak zmizol, hoci júl bol stále prázdny. Pripomienka,
  // ktorá zmizne skôr než práca, je horšia než žiadna — tvári sa, že je
  // hotovo. Jeden trvalý riadok za jeden chýbajúci mesiac nie je tapeta.
  const mk = mesiacPraha(dnes, -1);
  const zapis = monthNotes[mk];
  // Mesiac je zapísaný, keď naň odpovedal ČLOVEK.
  //
  // Fakty, ktoré do poznámky zapíše Jarvis cez kroniku ("Radek Baláž sa stal
  // majiteľom priestoru"), sú užitočné, ale nie sú uzávierka — a keďže sa
  // ukladajú do toho istého poľa, jeden takýto riadok by pripomienku zhasol a
  // Jerry by otázky mesiaca nikdy nezodpovedal. Kronikové riadky sa preto
  // z kontroly vynímajú podľa podpisu, ktorý si za sebou nechávajú.
  const ludskaPoznamka = (zapis?.note || "")
    .split("\n")
    .filter((r) => !/\(zapísal Jarvis \d{4}-\d{2}-\d{2}\)\s*$/.test(r.trim()))
    .join("")
    .trim();
  //
  // PO OSOBÁCH (1. 11. 2026), tá istá chyba ako pri týždennej únave: otázky
  // mesiaca má každý svoje (`stalo__jerry`, `stalo__terezka`) a Terezka na ne
  // odpovedala za august aj september, ale pripomienka bola jedna spoločná —
  // Jerryho odpoveď ju zhasla aj jej. Poznámka nemá autora a uzávierku vedie
  // Jerry, preto ide k nemu; rovnako staré odpovede bez prípony mena.
  const odpovede = Object.entries(zapis?.answers || {}).filter(([, v]) => String(v).trim());
  // Od 11/2026 zhasne až celá sada (`chybajuOdpovede`) — to isté, čo zamyká mesiac.
  const hotovy = (kto: "jerry" | "terezka") => chybajuOdpovede(mk, kto, zapis?.answers, monthNotes[predoslyMesiac(mk)]?.answers).length === 0;
  const maMesiac = mk >= NOVE_OTAZKY_OD ? hotovy("jerry") : !!(zapis && (ludskaPoznamka || odpovede.some(([k]) => !k.endsWith("__terezka"))));
  const maMesiacTerezka = mk >= NOVE_OTAZKY_OD ? hotovy("terezka") : odpovede.some(([k]) => k.endsWith("__terezka"));
  // Odpovedať na otázky mesiaca má zmysel až nad úplnými číslami. Kým chýba
  // banka alebo PTminder, odpoveď by sa písala k neúplnému mesiacu a musela by
  // sa prepisovať — pripomienka preto čaká, kým sú doklady nahraté, a dovtedy
  // hovorí, čo chýba. Bez `doklady` (staré volania) sa správa ako predtým.
  const chybaju = doklady?.chybaju ?? [];
  const mozeZapisovat = chybaju.length === 0;
  out.push({
    id: `mesiac-${mk}`,
    druh: "mesiac",
    nadpis: "Mesačná uzávierka",
    detail: maMesiac
      ? `Mesiac ${mesiacCely(mk)} je zapísaný.`
      : mozeZapisovat
        ? `${mesiacCely(mk)}: výpis z Fio, Metricool aj zošit sú nahraté, chýbajú odpovede na otázky mesiaca. Klik otvorí rovno ne. Zvyšok (napríklad bitcoin bez faktúry) ukáže Uzávierka.`
        : `Mesiac ${mesiacCely(mk)} ešte nemá zápis. Najprv treba doplniť: ${chybaju.join(", ")}.`,
    trener: "Jerry",
    // Uzávierka sa od 5. 10. 2026 robí vo Workspace — karta Uzávierka mesiaca.
    ciel: { tab: "workspace", sub: "uzavierka" },
    // Pýta sa až od prvého víkendu — predtým sa uzávierka nedá spraviť, lebo
    // PTminder ani banka ešte nemajú mesiac zaúčtovaný.
    //
    // Ale NEZHASÍNA kalendárom, iba zápisom (viď komentár vyššie). Sú to dve
    // rôzne veci: kedy sa má začať pýtať a kedy má prestať. Prvá verzia ich
    // zliala do jedného a chýbajúci júl tak zmizol z obrazovky 4. augusta.
    splatne: nacitane && !maMesiac && dD >= prvyVikendMesiaca(rokP, mesP - 1).toISOString().slice(0, 10),
    hotove: maMesiac,
  });
  // Terezka v uzávierke odpovedá na svoje otázky a na doklady nečaká — tie sú
  // Jerryho. Rovnaký nadpis a cieľ: `zlucRitualy` z dvoch spraví jeden riadok.
  out.push({
    id: `mesiac-${mk}-terezka`,
    druh: "mesiac",
    trener: "Terezka",
    nadpis: "Mesačná uzávierka",
    detail: maMesiacTerezka
      ? `Mesiac ${mk} máš zapísaný.`
      : `Terezka: mesiac ${mk} čaká na tvoje odpovede na otázky mesiaca. Klik otvorí rovno ne.`,
    ciel: { tab: "workspace", sub: "uzavierka" },
    splatne: nacitane && !maMesiacTerezka && dD >= prvyVikendMesiaca(rokP, mesP - 1).toISOString().slice(0, 10),
    hotove: maMesiacTerezka,
  });

  // ── Stav hotovosti ku koncu mesiaca ─────────────────────────────────────
  // Jerry, 6. 9. 2026: chce na to pripomienku. Účet aj bitcoin appka doplní
  // sama; hotovosť je jediné číslo, ktoré musí opísať človek — a bez neho sa
  // nedá povedať, koľko firma naozaj má. Peniaze = Jerry.
  //
  // „Hotové" = stav ku POSLEDNÉMU DŇU mesiaca alebo neskôr — viď
  // `stavHotovostiHotovy`, jedna definícia aj pre krok uzávierky.
  const hotovostHotova = stavHotovostiHotovy(opts?.stavDatum, mk);
  out.push({
    id: `hotovost-${mk}`,
    druh: "mesiac",
    trener: "Jerry",
    nadpis: "Zapíš stav hotovosti",
    detail: hotovostHotova
      ? `Stav hotovosti ku koncu ${mesiacCely(mk)} je zapísaný.`
      : `Spočítaj obálku a zapíš stav hotovosti ku koncu ${mesiacCely(mk)} — treba to na uzávierku (účet aj bitcoin appka doplní sama).`,
    ciel: { tab: "workspace", sub: "uzavierka" },
    splatne: nacitane && !hotovostHotova && dD >= prvyVikendMesiaca(rokP, mesP - 1).toISOString().slice(0, 10),
    hotove: hotovostHotova,
  });

  // ── Kvartálny ───────────────────────────────────────────────────────────
  // Len v prvých desiatich dňoch po skončení kvartálu a s najnižšou
  // naliehavosťou — Jerry sám hovorí, že kvartál ho zaujíma najmenej.
  const mesiac = mesP - 1;
  const poKvartali = mesiac % 3 === 0 && denVMesiaci <= 10;
  const kvartal = `Q${Math.floor(((mesiac + 11) % 12) / 3) + 1}`;
  out.push({
    id: `kvartal-${rokP}-${kvartal}`,
    druh: "kvartal",
    // Bez trénera chodil aj Terezke do rannej správy (9. 10. 2026). Kvartál
    // je Jerryho pohľad na ciele, nie práca pre oboch.
    trener: "Jerry",
    nadpis: `Kvartálny pohľad ${kvartal}`,
    detail: "Prejdi ciele a KPI za kvartál — čo sa pohlo a čo sa nepohlo.",
    ciel: { tab: "vysledky", sub: "kvartalne" },
    splatne: poKvartali,
    hotove: false,
  });

  /**
   * ŠTYRI MESAČNÉ KONTROLY SÚ ZRUŠENÉ (Jerry, 11. 10. 2026).
   *
   * „Mesačná kontrola ako zoznam úloh nemá existovať vôbec." Mal pravdu:
   * prácu, na ktorú sa pýtali, robí Workspace priebežne celý mesiac (krok 1
   * „bol tam?", krok 3 priradenie príjmov), takže kontrola bola TRETIE
   * miesto na to isté — a odklepnúť sa dala bez toho, aby sa čokoľvek
   * spravilo. Odklepnutá bola aj 10. 10., keď v tom istom mesiaci čakalo
   * sedem nepriradených príjmov za 54 810 Kč.
   *
   * Čo z nich zostalo: `PROMPTY_KONTROL` v `kontrolnePrompty.ts`. Tie neboli
   * úloha pre Jerryho, ale zadanie pre Clauda — appku overiť vie len ten,
   * kto má prístup do kódu a do databázy. Visia teraz na jednom mieste
   * (karta „Zdravie Kokpitu" v kroku uzávierky) a nesú mesiac aj to, čo
   * appka našla sama. `kontrolyMesiaca()` zostáva kvôli starým kľúčom
   * `zapis|kontrola-*` v `anomaly_ack` — tie sa nemažú, je to história.
   */

  return out;
}

/**
 * JE STAV HOTOVOSTI KU KONCU MESIACA ZAPÍSANÝ?
 *
 * Jedna definícia pre pripomienku aj krok „Stav hotovosti" v uzávierke.
 * 9. 10. 2026 sa rozišli: krok bral `datum >= "2026-09"` (a 7. 9. mu stačilo
 * — zelená fajka nad stavom zo začiatku mesiaca), pripomienka chcela dátum
 * až v októbri (a stav zapísaný k 30. 9., ako ho od 8. 10. ponúka karta,
 * by ju nezhasol). Platí: dátum stavu je POSLEDNÝ DEŇ mesiaca alebo neskôr.
 */
export function stavHotovostiHotovy(datum: string | null | undefined, mk: string): boolean {
  if (!datum || !/^\d{4}-\d{2}$/.test(mk)) return false;
  const [r, m] = mk.split("-").map(Number);
  const posledny = new Date(Date.UTC(r, m, 0)).toISOString().slice(0, 10);
  return datum.slice(0, 10) >= posledny;
}
