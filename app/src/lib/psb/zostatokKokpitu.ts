/**
 * ZOSTATOK HODÍN Z BALÍČKOV V KOKPITE — OD 1. 10. 2026 JE TO ČÍSLO NA KARTE.
 *
 * Druhá tretina odchodu z PTmindera (prvá je dochádzka z kalendára). Karta
 * klienta dovtedy brala zostatok z exportu PTmindera, a to má dve chyby,
 * ktoré sa odchodom nedajú obísť:
 *
 *  • Balíček zapísaný len v Kokpite karta nevidí. Vítězslav Papiež dostal
 *    29. 9. 2026 „Předplatné 6 h" v Kokpite — os času ukazovala 5 h,
 *    karta 0 h.
 *  • Pri členstvách PTminder zostatok v exporte vôbec nedá (je za ikonou),
 *    takže karta ho aj tak dopočítavala sama — len z cudzích balíčkov.
 *
 * Pravidlo je to isté ako v meradle súbežného chodu (`porovnajBalicky`):
 * hodiny aktívnych balíčkov mínus odtrénované od začiatku najstaršieho
 * z nich. Pri prekryve sa nedá povedať, ktorému balíčku hodina patrí, ale
 * súčet je jednoznačný. Tréningy sa berú z dochádzky appky (od 1. 10.
 * z kalendára), takže 90-minútový tréning je 1,5 h a tréning zadarmo sa
 * neodpočíta.
 *
 * KOTVA. Balíček naliaty z PTmindera bez dátumu nesie zostatok ku dňu
 * naliatia („zostatok prevzatý z PTmindera k 2026-09-20"). Tréning z toho
 * dňa sa neodpočítava — PTminder ho v tom čísle už má. Rovnaké pravidlo
 * platí pre ručnú kotvu na karte klienta.
 *
 * NEZAPLATENÝ BALÍČEK JE NULA. Jerry, 3. 10. 2026: „nezaplatený balík je 0."
 * Balíček, na ktorom v PTminderi visí otvorený poplatok, hodiny nedáva, kým
 * nepríde platba — inak klient, ktorý dlží, vidí na karte aj na stránke plus.
 * Lukáš Hanus mal 3. 10. zaplatené členstvo 6 h od 9. 9., sedem tréningov
 * od vtedy a druhé členstvo od 2. 10. s otvoreným poplatkom 6 990 Kč: karta
 * hovorila +5 h (12 − 7), pravda je −1 h. To isté Daniela Šašinková (+5
 * namiesto −3) a Martin Vaško. Nezaplatený balíček zostáva „aktívny" — určuje
 * názov členstva aj odkedy sa počíta — len jeho hodiny sú nula.
 *
 * ZOSTATOK MÁ ZNAMIENKO. Mínus nie je dlh, je to značka, že klient trénuje
 * nad rámec; ďalší zaplatený balíček ju prepíše na hodiny. Karta, stránka
 * klienta a register preto ukazujú to isté záporné číslo, nie nulu.
 */
import { normName } from "./format";
import { jeBeta } from "./beta";
import { posunDen } from "./cas";

export type BalicekPreZostatok = {
  klient: string;
  nazov: string;
  /** `null` = paušál, hodiny sa nepočítajú. */
  hodiny: number | null;
  platnostOd: string;
  platnostDo: string | null;
  zruseneAt?: string | null;
  /** `true` = hodiny sú zostatok k `platnostOd`, nie celý balíček. */
  kotva?: boolean;
  /**
   * Ukončený s vrátením peňazí (`ukoncenieBalicka.ts`). Nevyčerpané hodiny
   * dostal klient späť v peniazoch, takže zostáva NULA — nech hovorí
   * čokoľvek iný, formálne ešte platný balíček.
   */
  ukonceny?: boolean;
  /** Cena balíčka v Kokpite (barter Sofie, `barterovePredaje`). */
  cena?: number | null;
  /** „rucne" / „ptminder" — os podľa toho rozlišuje staršie riadky. */
  zdroj?: string;
  /** Hodiny prenesené z predošlého (zaplateného) balíčka — `preneseneZPoznamky`. */
  prenesene?: number;
};

/**
 * PRENESENÉ HODINY SÚ ZAPLATENÉ (Jerry, 24. 11. 2026, Martin Vaško).
 *
 * Předplatné od 24. 11. vzniklo s 8 h — 6 h nových a 2 h prenesené
 * z októbrového, ktorý zaplatil. Pravidlo „nezaplatený balíček je nula"
 * vynulovalo všetkých osem a dnešný tréning svietil ako „1 h nad rámec",
 * hoci ho kryla zaplatená prenesená hodina. Nezaplatený balíček preto dáva
 * aspoň svoje prenesené hodiny. Počet stojí v poznámke, ktorú píše
 * `zapisBalicek` („+2 h prenesené z balíčka do …").
 */
export function preneseneZPoznamky(poznamka: string | null | undefined): number {
  const m = /\+(\d+(?:[.,]\d+)?) h prenesen/i.exec(poznamka || "");
  return m ? Number(m[1].replace(",", ".")) || 0 : 0;
}

export type SedeniePreZostatok = { client: string; date: string; duration?: number };

export type ZostatokKokpitu = {
  /** Koľko hodín zostáva. Záporné = odtrénované nad rámec zaplatených. */
  zostatok: number;
  /** Koľko hodín je odtrénovaných nad rámec balíčkov (kladná časť mínusu). */
  nadRamec: number;
  /** Hodín v aktívnych ZAPLATENÝCH balíčkoch spolu. */
  spolu: number;
  /** Hodín v aktívnych balíčkoch, ktoré ešte nie sú zaplatené — tie sa nepočítajú. */
  nezaplateneHodin: number;
  minute: number;
  od: string;
  /** Najnovší aktívny balíček — ten sa ukazuje ako „členstvo". */
  nazov: string;
  platnostDo: string | null;
  pausal: boolean;
};

const den = (s: string) => String(s || "").slice(0, 10);

export const jeAktivnyBalicek = (b: BalicekPreZostatok, dnes: string): boolean =>
  !b.zruseneAt && den(b.platnostOd) <= dnes && (!b.platnostDo || den(b.platnostDo) >= dnes);

/**
 * `null` = klient nemá v Kokpite žiadny aktívny balíček. To nie je nula —
 * appka o ňom nevie a karta to má povedať, nie tváriť sa, že hodiny minul.
 */
/** Kľúč nezaplateného balíčka: `normName(klient)|platnostOd` — deň otvoreného poplatku. */
export const klucNezaplateneho = (klient: string, den: string): string => `${normName(klient)}|${String(den || "").slice(0, 10)}`;

/**
 * ODPOČET PO BALÍČKOCH — ako to robí človek s kartičkou (22. 10. 2026).
 *
 * Do 22. 10. 2026 platilo „hodiny aktívnych balíčkov mínus tréningy od
 * začiatku najstaršieho z nich". Kým žiadny balíček neskončí, je to to isté.
 * Keď ale skončí platnosť balíčka, ktorý sa prekrýval s ďalším, pravidlo
 * zahodilo jeho hodiny a tréningy, ktoré z neho odišli, nechalo visieť na
 * ostatných. Nezávislá kontrola (Fable) to overila na ostrých dátach: Martin
 * Vaško mal 22. 10. správne −1, ale 26. 10., keď mu skončí členstvo, by
 * ukázal −7 — doplnenie bez konca platnosti (kotva k 20. 9.) držalo začiatok
 * odpočtu a šesť tréningov skončeného členstva by sa odpočítalo druhýkrát.
 * To isté hrozilo Lozias, Sofii a každému s prekrývajúcimi sa balíčkami.
 *
 * Odteraz každý tréning minie hodinu z najstaršieho platného balíčka, ktorý
 * ešte hodiny má. Čo balíček nevyčerpal do konca platnosti, prepadne (ako
 * doteraz). Tréning, na ktorý hodina nezostala, je mínus a prvý ďalší
 * zaplatený balíček ho prepíše na hodiny („mínus je dočasná značka").
 *
 * KOTVA (zostatok prevzatý z PTmindera) je otváracia položka: PTminder v nej
 * má všetko do toho dňa, takže mínus spred nej sa ruší a tréning z toho dňa
 * sa neodpočíta.
 *
 * DOPLNENIE A PRENESENÉ HODINY sú zvyšok balíčka, ktorý práve skončil. Keď
 * začnú, balíčky končiace najneskôr v ten deň už nič nedávajú — inak by sa
 * zvyšok rátal dvakrát (raz v starom balíčku, raz v doplnení).
 *
 * Vráti zostatok: hodiny platných balíčkov mínus nepokrytý mínus.
 */
function odpocetPoBalickoch(
  balickyKlienta: BalicekPreZostatok[],
  k: string,
  sedenia: SedeniePreZostatok[],
  dnes: string,
  zadarmo: Set<string>,
  jeNezaplateny: (b: BalicekPreZostatok) => boolean,
): number {
  const { zvysok, minus } = prebehOdpoctu(balickyKlienta, k, sedenia, dnes, zadarmo, jeNezaplateny);
  let spolu = 0;
  for (const [b, r] of zvysok) if (jeAktivnyBalicek(b, dnes)) spolu += r;
  return Math.round((spolu - minus) * 100) / 100;
}

/**
 * Koľko hodín balíčku zostalo v posledný deň platnosti — to isté pravidlo
 * ako karta. Z toho sa berie prenos do ďalšieho mesiaca předplatného.
 */
export function zvysokNaKonci(
  balicky: BalicekPreZostatok[],
  klient: string,
  sedenia: SedeniePreZostatok[],
  balicek: BalicekPreZostatok,
  zadarmo: Set<string> = new Set(),
  nezaplatene: Set<string> = new Set(),
): number {
  const k = normName(klient);
  const koniecDna = den(balicek.platnostDo || "");
  if (!koniecDna) return 0;
  const { zvysok } = prebehOdpoctu(balicky.filter((b) => normName(b.klient) === k), k, sedenia, koniecDna, zadarmo,
    (b) => nezaplatene.has(klucNezaplateneho(b.klient, b.platnostOd)));
  return Math.round((zvysok.get(balicek) || 0) * 100) / 100;
}

function prebehOdpoctu(
  balickyKlienta: BalicekPreZostatok[],
  k: string,
  sedenia: SedeniePreZostatok[],
  dnes: string,
  zadarmo: Set<string>,
  jeNezaplateny: (b: BalicekPreZostatok) => boolean,
): { zvysok: Map<BalicekPreZostatok, number>; minus: number } {
  const moje = balickyKlienta.filter((b) => !b.zruseneAt && den(b.platnostOd) <= dnes && b.hodiny != null);
  const koniec = (b: BalicekPreZostatok) => (b.platnostDo ? den(b.platnostDo) : "9999-12-31");
  // Reťaz: platné balíčky a všetko, čo sa s nimi prekrýva (aj už skončené) —
  // skončený balíček minul tréningy, ktoré sa nesmú pripísať ďalším.
  let start = moje.filter((b) => jeAktivnyBalicek(b, dnes)).reduce((a, b) => (den(b.platnostOd) < a ? den(b.platnostOd) : a), dnes);
  for (let zmena = true; zmena;) {
    zmena = false;
    for (const b of moje) {
      if (den(b.platnostOd) < start && koniec(b) >= start) { start = den(b.platnostOd); zmena = true; }
    }
  }
  const retaz = moje.filter((b) => koniec(b) >= start)
    .sort((a, b) => den(a.platnostOd).localeCompare(den(b.platnostOd)) || koniec(a).localeCompare(koniec(b)));
  const zvysok = new Map<BalicekPreZostatok, number>();
  const jeZvysok = (b: BalicekPreZostatok) => !b.kotva && /doplnenie|prenesen/i.test(b.nazov);
  const dniKotvy = new Set(retaz.filter((b) => b.kotva).map((b) => den(b.platnostOd)));

  const treningy = sedenia
    .filter((s) => normName(s.client) === k)
    .map((s) => ({ d: den(s.date), h: (s.duration || 60) / 60 }))
    .filter((t) => t.d >= start && t.d <= dnes && !zadarmo.has(`${k}|${t.d}`) && !dniKotvy.has(t.d))
    .sort((a, b) => a.d.localeCompare(b.d));

  let minus = 0;
  let i = 0;
  const zacni = (b: BalicekPreZostatok) => {
    const d = den(b.platnostOd);
    if (b.kotva) minus = 0;
    // Čo zo skončených balíčkov naozaj zostalo — prenesené hodiny viac byť nemôžu.
    let zdroj = 0, zdrojov = 0;
    if (jeZvysok(b)) for (const [x, r] of zvysok) if (koniec(x) <= d) { zdroj += Math.max(0, r); zdrojov++; zvysok.set(x, 0); }
    // Ukončený prevzatý zostatok Jerry uzavrel („v PTminderi už nie je") —
    // nedáva nič (Jitka Heinrichová: inak by mala 5 h namiesto 4).
    // Nezaplatený dáva len hodiny prenesené zo zaplateného (Martin Vaško, 24. 11. 2026).
    let h = jeNezaplateny(b) ? Math.min(b.hodiny || 0, b.prenesene || 0) : b.kotva && b.ukonceny ? 0 : b.hodiny || 0;
    /**
     * PRENESENÉ HODINY NIE SÚ VIAC, NEŽ ZOSTALO (Jaroslav Kalva, 23. 10. 2026).
     * Presun sa zapisuje tri dni pred koncom s vtedajším zostatkom: Kalvovi
     * 13. 10. zostávali 2 h, 15. 10. jednu ešte odtrénoval a prenieslo sa 2.
     * Doplnenie sa nestrihá — to môže byť aj hodina navyše z dobrej vôle.
     */
    if (/prenesen/i.test(b.nazov) && zdrojov > 0) h = Math.min(h, zdroj);
    const vezmi = Math.min(h, minus);
    h -= vezmi; minus -= vezmi;
    zvysok.set(b, h);
  };
  for (const t of treningy) {
    while (i < retaz.length && den(retaz[i].platnostOd) <= t.d) zacni(retaz[i++]);
    let h = t.h;
    for (const [b, r] of zvysok) {
      if (h <= 0) break;
      if (r <= 0 || koniec(b) < t.d) continue;
      const vezmi = Math.min(r, h);
      zvysok.set(b, r - vezmi); h -= vezmi;
    }
    minus += h;
  }
  while (i < retaz.length) zacni(retaz[i++]);
  return { zvysok, minus };
}

/**
 * Zvyšok hodín bez dátumu konca — nie je to predaj, „platí", kým má hodiny.
 * Podľa názvu, nie podľa `kotva`: prevzatý zostatok pod menom produktu (Josef
 * Šnirych, SPECIAL 3) je jeho členstvo a karta sa o ňom má dozvedieť dátumom.
 */
const jeZvysokBezKonca = (b: BalicekPreZostatok): boolean =>
  !b.platnostDo && b.hodiny != null && /doplnenie|prenesen/i.test(b.nazov);

/**
 * Posledný skutočný balíček klienta ukončený s vrátením peňazí — ak si odvtedy
 * nekúpil nový (inak `null`). Kto ho má, s PSB skončil: nula hodín na jeho karte
 * nie je „treba predať ďalší balíček" (Radek Baláž, ukončený 13. 10. 2026, visel
 * v „Balíček dojde" ešte 1. 11.).
 */
export function ukoncenyBalicekKlienta(balicky: BalicekPreZostatok[], klient: string, dnes: string): BalicekPreZostatok | null {
  const k = normName(klient);
  const ukonceny = balicky
    .filter((b) => normName(b.klient) === k && !b.zruseneAt && b.ukonceny && !b.kotva && den(b.platnostOd) <= dnes)
    .sort((a, b) => den(b.platnostOd).localeCompare(den(a.platnostOd)))[0];
  if (!ukonceny) return null;
  const novsi = balicky.some((b) => normName(b.klient) === k && !b.zruseneAt && !b.ukonceny && den(b.platnostOd) > den(ukonceny.platnostOd));
  return novsi ? null : ukonceny;
}

export function zostatokKokpitu(
  balicky: BalicekPreZostatok[],
  klient: string,
  sedenia: SedeniePreZostatok[],
  dnes: string,
  zadarmo: Set<string> = new Set(),
  /**
   * Balíčky s otvoreným poplatkom (kľúč `klucNezaplateneho`). Tá istá
   * definícia ako na osi klienta (`klientOsCasu`: poplatok s dátumom dňa,
   * keď balíček začal) — jedno pravidlo, nie dve.
   */
  nezaplatene: Set<string> = new Set(),
): ZostatokKokpitu | null {
  const k = normName(klient);
  /**
   * UKONČENÝ BALÍČEK JE KONIEC (Radek Baláž, 14. 10. 2026).
   *
   * Po ukončení 13. 10. ukazoval profil −5: ukončený balíček už dnes
   * neplatil, ale starší, dávno vyčerpaný, platil v PTminderi do 20. 10.
   * Karta vzala len ten a pripísala mu všetky tréningy od jeho začiatku
   * (18 h − 23). Kto má balíček ukončený a vrátené peniaze, má nula —
   * kým si nekúpi nový (vtedy rozhoduje bežné pravidlo nižšie).
   *
   * Tréning PO ukončení (Radek má v kalendári termíny od 17. 11.) je mínus
   * ako po konci každého členstva, to isté ukáže os a nové hodiny ho prepíšu.
   * Nerobí to −5 zo starého balíčka: počítajú sa len dni za koncom ukončeného.
   */
  // Len skutočný balíček. Ukončený PREVZATÝ ZOSTATOK z PTmindera (kotva —
  // „Doplnenie členstva“ k 20. 9.) je upratanie, nie koniec spolupráce
  // (22. 10. 2026: Panagiotis Tsiolis mal 18 h od 10. 9. a karta ukázala
  // 0 h, lebo jeho doplnenie bolo „ukončené 29. 9. — v PTminderi už nie je“).
  const ukonceny = ukoncenyBalicekKlienta(balicky, klient, dnes);
  if (ukonceny) {
    const hod = ukonceny.hodiny || 0;
    const koniecUkonceneho = den(ukonceny.platnostDo || "") || den(ukonceny.platnostOd);
    let poUkonceni = 0;
    for (const s of sedenia) {
      if (normName(s.client) !== k) continue;
      const d = den(s.date);
      if (d > koniecUkonceneho && d <= dnes && !zadarmo.has(`${k}|${d}`)) poUkonceni += (s.duration || 60) / 60;
    }
    poUkonceni = Math.round(poUkonceni * 100) / 100;
    return {
      zostatok: poUkonceni ? -poUkonceni : 0, nadRamec: poUkonceni, spolu: hod, nezaplateneHodin: 0, minute: hod + poUkonceni, od: den(ukonceny.platnostOd),
      nazov: ukonceny.nazov, platnostDo: ukonceny.platnostDo || null, pausal: false,
    };
  }
  const aktivne = balicky
    .filter((b) => normName(b.klient) === k && jeAktivnyBalicek(b, dnes))
    .sort((a, b) => den(b.platnostOd).localeCompare(den(a.platnostOd)));
  if (!aktivne.length) return null;

  /**
   * VYČERPANÉ DOPLNENIE BEZ KONCA NEDRŽÍ ČLENSTVO (rozbor, 1. 11. 2026).
   *
   * Prevzatý zostatok, doplnenie a prenesené hodiny často nemajú dátum konca,
   * takže „platia" navždy. Po skončení riadneho balíčka ukazovala karta
   * „Doplnenie členstva 0/1" a klient nespadol do „Bez balíčka" (Vaško, Sofia
   * Resnerová, Markéta Lozias). Keď nič iné neplatí a z týchto hodín nič
   * nezostalo, je to ako žiadny balíček. Zápis v dátach sa nemení.
   */
  if (aktivne.every(jeZvysokBezKonca)) {
    const { zvysok } = prebehOdpoctu(balicky.filter((b) => normName(b.klient) === k), k, sedenia, dnes, zadarmo,
      (b) => nezaplatene.has(klucNezaplateneho(b.klient, b.platnostOd)));
    if (aktivne.every((b) => (zvysok.get(b) || 0) <= 0)) return null;
  }

  const najnovsi = aktivne[0];
  const pausal = aktivne.some((b) => b.hodiny == null);
  const od = aktivne.reduce((a, b) => (den(b.platnostOd) < a ? den(b.platnostOd) : a), den(aktivne[0].platnostOd));
  // Deň kotvy sa vynechá, len keď je kotvou práve ten najstarší balíček —
  // inak by sa vynechal deň, ktorý iný aktívny balíček normálne pokrýva.
  const odVylucne = aktivne.some((b) => b.kotva && den(b.platnostOd) === od);
  const jeNezaplateny = (b: BalicekPreZostatok) => nezaplatene.has(klucNezaplateneho(b.klient, b.platnostOd));
  // Nezaplatený balíček dáva len hodiny prenesené zo zaplateného (24. 11. 2026).
  const prenesene = (b: BalicekPreZostatok) => Math.min(b.hodiny || 0, b.prenesene || 0);
  /**
   * MINUTÝ STARŠÍ BALÍČEK SA DO „Z KOĽKÝCH" NEPOČÍTA (Jerry, 13. 12. 2026,
   * nad Gažom a Knapčokom: „ak klientovi došli už 18 hodín zo starého,
   * nezapočítavaj to tam"). Dve 18h cez seba dávali „1/36" — klient má
   * 1 hodinu z nového balíčka, starý je dávno minutý. Zostatok sa nemení,
   * mení sa len menovateľ (a minuté). Najnovší balíček ostáva vždy.
   */
  const { zvysok: zvysokBalicka } = pausal ? { zvysok: new Map<BalicekPreZostatok, number>() }
    : prebehOdpoctu(balicky.filter((b) => normName(b.klient) === k), k, sedenia, dnes, zadarmo, jeNezaplateny);
  const doMenovatela = aktivne.filter((b) => b === najnovsi || b.hodiny == null || (zvysokBalicka.get(b) ?? 1) > 0);
  const hodinZ = (xs: BalicekPreZostatok[]) => xs.reduce((a, b) => a + (jeNezaplateny(b) ? prenesene(b) : (b.hodiny || 0)), 0);
  // Nový balíček ešte nezaplatený (dáva 0 h) → menovateľ drží starý, inak „−1 z 0" (Hanus).
  const spolu = pausal ? 0 : (hodinZ(doMenovatela) > 0 ? hodinZ(doMenovatela) : hodinZ(aktivne));
  const nezaplateneHodin = pausal ? 0 : aktivne.filter(jeNezaplateny).reduce((a, b) => a + (b.hodiny || 0) - prenesene(b), 0);

  let minute = 0;
  for (const s of sedenia) {
    if (normName(s.client) !== k) continue;
    const d = den(s.date);
    if (d > dnes || d < od || (odVylucne && d === od) || zadarmo.has(`${k}|${d}`)) continue;
    minute += (s.duration || 60) / 60;
  }
  minute = Math.round(minute * 100) / 100;

  // Paušál hodiny nepočíta; inak rozhoduje odpočet po balíčkoch.
  const rozdiel = pausal ? Math.round((spolu - minute) * 100) / 100
    : odpocetPoBalickoch(balicky.filter((b) => normName(b.klient) === k), k, sedenia, dnes, zadarmo, jeNezaplateny);
  if (!pausal) minute = Math.round((spolu - rozdiel) * 100) / 100;
  return {
    zostatok: pausal ? 0 : rozdiel,
    nadRamec: pausal ? 0 : Math.max(0, -rozdiel),
    spolu, nezaplateneHodin, minute, od,
    nazov: najnovsi.nazov,
    platnostDo: najnovsi.platnostDo || null,
    pausal,
  };
}

/**
 * ZOSTATOK BEZ ZÁLOHY Z PTMINDERA (odchod z PTmindera, krok 3 — 20. 10. 2026).
 *
 * Do 19. 10. 2026 sa do PTmindera zapisovalo, takže klient bez aktívneho
 * balíčka v Kokpite dostal na karte číslo z exportu („z PTmindera — v Kokpite
 * nie je aktívny balíček"). Po poslednom exporte to číslo zamrzne: tréningy
 * v ňom už neklesajú a karta by navždy tvrdila hodiny, ktoré klient dávno
 * minul. Pravidlo odteraz: BEZ BALÍČKA V KOKPITE = BEZ BALÍČKA.
 *
 * PREPÍNAČ. Naostro sa zapína až po rozhodnutí Jerryho — overenie 20. 10.
 * 2026 našlo klientku (Kateřina Stoklásková), ktorej doplnenie 2 h z 11. 10.
 * je len v PTminderi a do Kokpitu sa nenalialo. Dovtedy beží len v bete
 * (`jeBeta()` = adresa kokpit-beta). Server (push, /v/, automatické
 * balíčky) beží vždy podľa `..._NAOSTRO` — v bete je to len náhľad obrazovky.
 *
 * O peniazoch rozhoduje `dlhyKlientov`, nie toto; poistka
 * `zaplateneVPtminderi` v ňom od 21. 10. 2026 platí len pre balíčky spred 1. 10.
 */
// ZAPNUTÉ NAOSTRO 20. 10. 2026 — Jerry: „nechaj ich odtrénovať". Obom
// Stoklasovým sa doplnenie 2 h zapísalo do Kokpitu (balicky, zdroj rucne);
// snímka pred/po nad ostrou DB: mení sa len „0 z N" → „0 z 0" u 22
// neaktívnych a jednej pauzy, nikto nedostane notifikáciu bezbalicka|.
export const ZOSTATOK_BEZ_PTMINDERA_NAOSTRO = true;
export const zostatokBezPtmindera = (): boolean => ZOSTATOK_BEZ_PTMINDERA_NAOSTRO || jeBeta();

/**
 * Dni, keď klient trénoval a v Kokpite mu v ten deň NEPLATIL žiadny balíček.
 *
 * Kryje ho akýkoľvek nezrušený balíček s platnosťou cez ten deň — aj
 * vyčerpaný (tréning nad rámec je mínus a hlási ho notifikácia hodín, nie
 * táto). Výnimka je zvyšok bez dátumu konca (`jeZvysokBezKonca`): ten kryje,
 * len kým má hodiny, inak by kryl navždy. Tréning zadarmo sa nepočíta; nič nechýba. Len od `od` (KOKPIT_OD):
 * staršie tréningy kryl PTminder a appka o nich nesúdi.
 */
export function treningyBezBalicka(
  balicky: BalicekPreZostatok[],
  klient: string,
  sedenia: SedeniePreZostatok[],
  od: string,
  dnes: string,
  zadarmo: Set<string> = new Set(),
): string[] {
  const k = normName(klient);
  const moje = balicky.filter((b) => normName(b.klient) === k && !b.zruseneAt);
  const dni = new Set<string>();
  for (const s of sedenia) {
    if (normName(s.client) !== k) continue;
    const d = den(s.date);
    if (!d || d < od || d > dnes || zadarmo.has(`${k}|${d}`)) continue;
    const kryty = moje.some((b) => !jeZvysokBezKonca(b) && den(b.platnostOd) <= d && (!b.platnostDo || d <= den(b.platnostDo)));
    if (kryty) continue;
    const zvysky = moje.filter((b) => jeZvysokBezKonca(b) && den(b.platnostOd) <= d);
    if (!zvysky.length) { dni.add(d); continue; }
    // Hodiny na konci predošlého dňa; zvyšok začínajúci dnes ich má celé.
    const { zvysok } = prebehOdpoctu(moje, k, sedenia, posunDen(d, -1), zadarmo, () => false);
    if (!zvysky.some((b) => den(b.platnostOd) === d || (zvysok.get(b) || 0) > 0)) dni.add(d);
  }
  return [...dni].sort();
}
