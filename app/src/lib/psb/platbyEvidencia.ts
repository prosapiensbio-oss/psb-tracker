/**
 * Vlastná evidencia platieb — posledná tretina odchodu od PTmindera.
 *
 * Jerry, 22. 9. 2026: „platby by ťahal z výpisu banky a hotovosť stále zo
 * zošita, tam sa nič nemení."
 *
 * KOMU PLATBA PATRÍ SA NEDÁ ČÍTAŤ Z JEDNÉHO POĽA
 *
 * Fio dáva v `counterparty` zlepenec „správa · odosielateľ" a klient môže byť
 * v ktorejkoľvek polovici — alebo v oboch, alebo v žiadnej:
 *
 *   „Prosapiens 18h · Natália Pecková"          klient je odosielateľ
 *   „Josef snyrich · Filip Stráňavský"          klient je v SPRÁVE, platí kto iný
 *   „Krivdova - 6 hodín · Tomáš Krivda"         klientka je v správe, platí manžel
 *   „20260035 MGR. FILIP STRANAVSKY · Ing. BARBORA VANKOVÁ"   naša faktúra + klientka
 *   „Vklad do bankomatu: FIO BANKA…"            nie je to platba klienta vôbec
 *
 * Preto sa hľadá PRIEZVISKO kdekoľvek v celom texte. Je to jediná časť mena,
 * ktorá v bankovom zápise prežije skratky, veľké písmená aj poradie.
 *
 * A PRETO SA NEHÁDA
 *
 * Keď priezvisko sedí na dvoch klientov (Richard Matl a Katerina Matlová),
 * vrátia sa obaja a nevyberie sa ani jeden. Zle priradená platba je horšia
 * než nepriradená: pokazí tržbu klienta aj jeho históriu, a nikto to
 * nezbadá, lebo súčet v banke sedí.
 */

import { jePrevodRezervy } from "./rezervaOdlozenie";
import { normName } from "./format";

/** Y a I sú v českých priezviskách to isté písmeno („snyrich"/„šnirych"). */
const bezY = (s: string) => s.replace(/y/g, "i");

const tokeny = (s: string) =>
  bezY(normName(s)).split(/[^\p{L}\d]+/u).filter(Boolean);

/**
 * Klienti, ktorých priezvisko v texte platby stojí.
 *
 * Token sedí, keď je priezviskom presne — alebo keď ním ZAČÍNA a je najviac
 * o tri písmená dlhší. To pokrýva skloňovanie a prechyľovanie („Dvořák" →
 * „Dvořákové"). Zároveň to vyrába aj kolízie („Matl" verzus „Matlová"), a to
 * je zámer: pri kolízii sa nevyberie nikto.
 *
 * Priezviská kratšie než štyri písmená sa nehľadajú — „Kral" by sedel na pol
 * výpisu.
 */
export function najdiKlientaVTexte(text: string, menaKlientov: string[]): string[] {
  const t = tokeny(text);
  if (!t.length) return [];
  const sedi = (cast: string) =>
    t.some((x) => x === cast || (x.startsWith(cast) && x.length - cast.length <= 3));
  const podlaPriezviska = menaKlientov.filter((m) => sediPriezviskom(t, m));
  /**
   * CELÉ MENO PREBÍJA SAMOTNÉ PRIEZVISKO.
   *
   * Jerry, 28. 9. 2026: „9. 6. Marketa Resnerova" — v texte stojí celé meno,
   * ale appka ponúkla všetky tri Resnerové, lebo krstné použila až vtedy, keď
   * priezvisko nesedelo na nikoho. Keď je v texte aj krstné, je to o jednu
   * zhodu viac a rozhoduje ono.
   */
  if (podlaPriezviska.length > 1) {
    const ajKrstne = podlaPriezviska.filter((m) => {
      const krstne = bezY(normName(m)).split(/\s+/).filter(Boolean)[0] || "";
      return krstne.length >= 4 && sedi(krstne);
    });
    if (ajKrstne.length === 1) return ajKrstne;
  }
  if (podlaPriezviska.length) return podlaPriezviska;

  /**
   * Až keď priezvisko nesedí na nikoho, skúsi sa KRSTNÉ.
   *
   * „ProSapiens Balíček 6h Richard" alebo „Roman · …" priezvisko nemá, ale
   * krstné meno tam je a človek z neho vie. Appka z neho vedieť nemá — osem
   * krstných mien má v PSB viac než jedného klienta — preto je to až druhý
   * pokus a výsledok je NÁVRH na potvrdenie, nie priradenie. Keď sedí
   * viac ľudí, ukážu sa všetci; vybrať musí človek.
   *
   * Prečo vôbec: bez tohto zostalo 75 zo 108 príjmov úplne bez návrhu
   * a Jerry k nim meno písal rukou (23. 9. 2026).
   */
  return menaKlientov.filter((m) => {
    const krstne = bezY(normName(m)).split(/\s+/).filter(Boolean)[0] || "";
    return krstne.length >= 4 && sedi(krstne);
  });
}

/**
 * MUŽSKÝ TVAR ŽENSKÉHO PRIEZVISKA.
 *
 * Jerry, 28. 9. 2026: „20. 6. Tomáš Krivda." Platí manžel a klientka je
 * Natália Krivdová — lenže „Krivda" je KRATŠIE než „Krivdová", takže bežné
 * pravidlo (token začína priezviskom a je najviac o tri písmená dlhší) ho
 * nenašlo. Appka potom spadla na krstné a ponúkla šesť Tomášov.
 *
 * Porovnávajú sa preto aj korene bez prechyľovacej koncovky. Zámerne sa
 * žiada ZHODA koreňov, nie začiatok: „Novák" a „Nová" majú rôzne korene a
 * zliať sa nesmú. A koreň musí mať aspoň päť písmen — pri kratších (Matl /
 * Matlová) by to len vyrobilo ďalšie kolízie.
 */
const koren = (s: string) => s.replace(/(ova|ová)$/i, "").replace(/a$/i, "");

function sediMuzskyTvar(priezvisko: string, tokeny: string[]): boolean {
  const k = koren(priezvisko);
  return k.length >= 5 && tokeny.some((x) => koren(x) === k);
}

/**
 * KTO ZAPLATIL, KEĎ V TEXTE MENO NIE JE.
 *
 * Jerry, 23. 9. 2026: „v poznámkach je vo väčšine prípadov meno alebo aspoň
 * niečo, podľa čoho by sa dalo usúdiť, komu to patrí — skús tam vytvoriť
 * párovací systém."
 *
 * Časť príjmov meno naozaj nenesie: „20260037 MGR. FILIP STRANAVSKY" je číslo
 * faktúry a meno PRÍJEMCU, nie odosielateľa. Zato PTminder o tej istej platbe
 * vie všetko — kto, koľko a kedy. Bankový prevod chodí na korunu presne, takže
 * dvojica (suma, deň) je silný kľúč: 6 990 Kč zo 16. 9. sa v PTminderi viaže
 * na Jana Krála a na nikoho iného.
 *
 * Preto sa páruje LEN na `bank` platby: hotovosť z PTmindera cez účet neprešla
 * a zhoda s ňou by bola náhoda. A preto sa vracia ZOZNAM — keď v okne sedí
 * viac ľudí s rovnakou sumou, nevyberie sa nikto a rozhodne človek. To je tá
 * istá poistka ako pri menách: falošná zhoda je horšia než diera, lebo podľa
 * nej sa ZAPISUJE.
 */
export function parujPodlaSumy(
  r: Pick<FioRiadok, "date" | "amount_czk">,
  ptPlatby: PtPlatba[],
  /** Koľko dní môže byť medzi bankou a zápisom v PTminderi. */
  oknoDni = 3,
): string[] {
  const den = r.date.slice(0, 10);
  const cas = Date.parse(`${den}T00:00:00Z`);
  if (!Number.isFinite(cas) || !r.amount_czk) return [];
  const najdene = new Set<string>();
  for (const p of ptPlatby) {
    if (p.metoda !== "bank") continue;
    if (Math.round(p.suma) !== Math.round(r.amount_czk)) continue;
    const c = Date.parse(`${p.datum.slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(c) || Math.abs(c - cas) > oknoDni * 86400000) continue;
    najdene.add(p.klient);
  }
  return [...najdene];
}

export type FioRiadok = { id: string; date: string; amount_czk: number; counterparty: string | null; note: string | null; typ: string | null };
export type Platba = { id: string; klient: string; datum: string; sumaCzk: number; sposob: string; fioId: string | null; zruseneAt: string | null };
export type PtPlatba = { klient: string; datum: string; suma: number; metoda: string };

/**
 * Text, podľa ktorého sa platba páruje: správa aj odosielateľ naraz.
 *
 * Keď Fio dá do oboch polí to isté, nepíše sa to dvakrát — na obrazovke
 * z toho bolo „J. Miřejovský · MIŘEJOVSKÝ JIŘÍ J. Miřejovský · MIŘEJOVSKÝ
 * JIŘÍ" (Jerry, 8. 10. 2026). Na párovanie to vplyv nemá, na čitateľnosť áno.
 */
export const textPlatby = (r: FioRiadok): string => {
  const a = (r.counterparty || "").trim(), b = (r.note || "").trim();
  return (b && b !== a ? `${a} ${b}` : a).trim();
};

/**
 * Vzor pre naučené priradenie: LEN odosielateľ (za „·"), bez správy.
 *
 * Správa nesie číslo faktúry a mesiac („ProSapiens 6hodin vazanost
 * 09/2026/2") a menila by sa pri každej platbe — naučené pravidlo by sa
 * nikdy nechytilo druhý raz. Odosielateľ je to, čo zostáva rovnaké.
 */
export function vzorPlatby(r: FioRiadok): string {
  const cely = r.counterparty || r.note || "";
  const kusy = cely.split("·");
  return normName(kusy.length > 1 ? kusy[kusy.length - 1] : cely).slice(0, 80);
}

/**
 * Smie sa odosielateľ zapamätať ako pravidlo pre tohto klienta?
 *
 * Len vtedy, keď v ňom STOJÍ priezvisko klienta. Bez toho by sa pravidlo
 * naučilo z prevodov, ktoré Jerry posiela sám za niekoho iného
 * („Josef snyrich · Filip Stráňavský"): odosielateľ je Filip Stráňavský
 * a appka by odvtedy každý jeho prevod ponúkala ako platbu Josefa Šnirycha.
 * Sprostredkovateľ nie je platiteľ.
 */
/** Sedí v texte PRIEZVISKO klienta (aj prechýlené alebo v mužskom tvare)? */
function sediPriezviskom(t: string[], m: string): boolean {
  const casti = bezY(normName(m)).split(/\s+/).filter(Boolean);
  const priezvisko = casti[casti.length - 1] || "";
  const sedi = (cast: string) =>
    t.some((x) => x === cast || (x.startsWith(cast) && x.length - cast.length <= 3));
  return (priezvisko.length >= 4 && sedi(priezvisko)) || sediMuzskyTvar(priezvisko, t);
}

/**
 * Smie sa z odosielateľa naučiť pravidlo? LEN keď v ňom stojí PRIEZVISKO.
 *
 * Do 5. 10. 2026 sa to pýtalo `najdiKlientaVTexte`, a tá pri nezhode
 * priezviska spadne na krstné meno — to je v poriadku pre NÁVRH, ktorý
 * potvrdzuje človek, nie pre pravidlo, ktoré potom priraďuje samo. Takto sa
 * zo zápisu „Jarek" v zošite (56 000 Kč od Jarka Broskvu) naučilo
 * „jarek → Jarek Heinrich" a každý ďalší Jarek by išiel Heinrichovi.
 */
export function smieSaZapamatat(vzor: string, klient: string): boolean {
  const t = tokeny(vzor);
  return t.length > 0 && sediPriezviskom(t, klient);
}

/**
 * Spôsob platby podľa riadku: zápis zo zošita hotovosti (typ „hotovosť")
 * nie je banka. Do 5. 10. 2026 sa každé priradenie zapisovalo ako „banka".
 */
/**
 * Hotovosť, alebo banka — podľa typu pohybu.
 *
 * Fio volá prevod „Bezhotovostní příjem" a holé /hotovos/ to chytilo ako
 * hotovosť: Vaškova platba z 9. 10. 2026 (faktúra, prevodom) stála v Kokpite
 * ako hotovosť a nesedela s PTminderom. „Bez-hotovostný" je banka.
 */
export const sposobZRiadku = (r: { typ?: string | null }): "hotovost" | "banka" =>
  /hotovos/i.test(r.typ || "") && !/bezhotovos/i.test(r.typ || "") ? "hotovost" : "banka";

export type NepriradenaPlatba = {
  fioId: string;
  datum: string;
  suma: number;
  text: string;
  kandidati: string[];
  /** Vyzerá to na platbu klienta? `false` = vrátka z obchodu, vklad, kaucia. */
  klientsky: boolean;
  /** Odkiaľ je návrh: aby človek vedel, čomu verí. */
  zdrojNavrhu: "naucene" | "rucne" | "faktura" | "firma" | "meno" | "meno+suma" | "suma" | "";
  /**
   * Jeden prevod za viacerých klientov — návrh, komu koľko.
   * Keď je vyplnené, platba sa NEMÁ priradiť jednému človeku celá.
   */
  rozdelenie?: Diel[];
  /** Odkiaľ je rozdelenie: faktúra s položkami, spoloční platitelia, PTminder. */
  zdrojRozdelenia?: "faktura" | "spolocne" | "ptminder";
  /** Veta pre človeka, keď sa návrh s niečím bije (PTminder hovorí inak). */
  poznamka?: string;
  /** Číslo vydanej faktúry v texte platby — viď `navrhZFaktury`. */
  faktura?: NavrhFaktury;
};

/** Diel spoločnej platby: komu a koľko. */
export type Diel = { klient: string; suma: number };

/**
 * Vystavená faktúra — na párovanie podľa variabilného symbolu.
 * `diely` má len faktúra s položkami za viacerých klientov.
 */
export type FakturaVzor = {
  cislo: string; klient: string; diely?: Diel[];
  /** Na akú sumu je faktúra; bez nej sa dá len opýtať. */
  suma?: number;
  /** Faktúra už má zapísanú konkrétnu platbu. */
  platbaId?: string | null;
};

/**
 * Čo hovorí číslo faktúry v platbe.
 * `jedna` = návrh na jeden klik; `otazka` = rozhodne človek, nič predvyplnené.
 */
export type NavrhFaktury =
  | { istota: "jedna"; cislo: string; klient: string; suma: number; dovod: string }
  | { istota: "otazka"; cislo: string; dovod: string };

/** Suma je pri faktúre len kontrola (2 %, ako pri párovaní BTC dokladov). */
export const TOLERANCIA_FAKTURY = 0.02;
const kcText = (n: number) => `${Math.round(n).toLocaleString("cs-CZ").replace(/\u00a0/g, " ")} Kč`;

/** Cena balíčka klienta — na rozdelenie spoločnej platby, keď PTminder mlčí. */
export type CenaBalicka = { klient: string; od: string; cena: number };

/**
 * Firma, na ktorú sa klientovi fakturuje.
 *
 * Jerry, 26. 9. 2026: „vnímaj to skôr tak, že k menu sa priraďuje IČO, a nie
 * názov." Klient je človek; firma a IČO sú jeho fakturačný údaj. Platba
 * z firmy teda patrí tomu človeku — nie je to cudzia platba.
 */
export type FirmaKlienta = { klient: string; firma: string; ico: string };

/**
 * JE TO PRÍJEM OD KLIENTA, ALEBO NIEČO INÉ?
 *
 * Jerry, 23. 9. 2026: „vo workspace budeme evidovať iba platby klientov;
 * Alzu vyriešime pri nahrávaní výpisu, tam sa to robí dopodrobna."
 *
 * Na účet chodia aj príjmy, ktoré s klientmi nemajú nič spoločné — vrátené
 * peniaze z e-shopu, dobropis z kaviarne, vlastný vklad do bankomatu, vratka
 * kaucie od prenajímateľa. V kope na dennú prácu sú to votrelci: človek nad
 * nimi zastane, zistí, že to nie je klient, a klikne „nie je klient". Každý
 * deň znova, kým ich niekto neodklikne.
 *
 * Dva znaky, obidva z výpisu, nie z hádania:
 *
 *   • KARETNÍ TRANSAKCE — peniaze, ktoré prišli späť na kartu (vrátený tovar,
 *     dobropis) alebo vklad v bankomate. Klient cez kartu neplatí, platí
 *     prevodom. Tento typ teda nikdy nie je príjem od klienta.
 *   • PROTISTRANA JE FIRMA — „a.s.", „s.r.o.", „spol. s r.o.", „z.ú." alebo
 *     slovo „eshop"/„kredit". Klienti sú ľudia.
 *
 * NIČ SA NESTRÁCA. Riadok sa len označí; obrazovka „Platby z banky" ho
 * ukazuje ďalej, lebo tam sa rieši celý výpis. Skryje ho iba kopa vo
 * Workspace, kde ide o dennú prácu s klientmi.
 *
 * Kde to môže zlyhať: klient, ktorému platí zamestnávateľ zo s.r.o. Stalo sa
 * to hneď pri prvej skúške — „HBH PROJEKT SPOL. S · 20260016" je faktúra PSB
 * zaplatená z firemného účtu. Preto má ČÍSLO FAKTÚRY prednosť pred všetkým
 * ostatným: kto platí našu faktúru, je náš klient, nech posiela odkiaľkoľvek.
 * A riadok sa aj tak NEZAHADZUJE — v úplnom zozname zostane a dá sa priradiť.
 */
/** Číslo faktúry PSB: rok a štyri číslice, napr. 20260037. */
const FAKTURA = /\b20\d{6}\b/;
const FIRMA = /\b(a\.\s?s\.|s\.\s?r\.\s?o\.|spol\.|z\.\s?ú\.|eshop|kredit:)/i;

/**
 * „Vrátenie", „vratka", „vraciam" — peniaze idúce SPÄŤ, nie platba za tréning.
 *
 * V PSB je to bežné: Jerry a Terézia si posielajú späť za nákupy („Vraciam za
 * potraviny", „Vratenie za zmrzku"), a prenajímateľ vracia kauciu. Klient
 * takú správu k platbe nenapíše — platí za balíček, nie vracia.
 */
const VRATKA = /\b(vr[aá]t|vraci)/i;

export function vyzeraNaKlienta(r: Pick<FioRiadok, "counterparty" | "note" | "typ">): boolean {
  const text = `${r.counterparty || ""} ${r.note || ""}`;
  if (FAKTURA.test(text)) return true;
  const typ = (r.typ || "").toLowerCase();
  if (typ.includes("karetní") || typ.includes("karetni")) return false;
  if (FIRMA.test(text)) return false;
  if (VRATKA.test(text)) return false;
  return true;
}

/**
 * Príjmy z výpisu, ktoré ešte nemajú klienta — a návrh, komu patria.
 *
 * Vynecháva sa to, čo už priradené je, čo je označené ako „nie je to platba
 * klienta", a vlastné vklady hotovosti (tie do banky prichádzajú zo zošita
 * a započítať ich druhýkrát by zdvojilo tržbu).
 */
/**
 * Klient podľa variabilného symbolu v texte platby.
 *
 * Číslo faktúry je v príkaze ako VS a banka ho dá do správy — je to najtvrdší
 * dôkaz, aký v platbe je. Silnejší než meno: firma zaplatí za zamestnanca
 * a v texte je meno firmy, nie klienta.
 */
export function klientPodlaFaktury(text: string, faktury: FakturaVzor[]): string[] {
  if (!faktury.length) return [];
  const cisla = new Set(text.match(/\d{6,10}/g) || []);
  if (!cisla.size) return [];
  const najdene = faktury.filter((f) => cisla.has(f.cislo)).map((f) => f.klient);
  return [...new Set(najdene)];
}

/**
 * FAKTÚRA JE VÄZBA (faktura-je-vazba, kokpit-sa-ma-pytat).
 *
 * Platba s VS = číslo vydanej faktúry jedného klienta a so sumou, ktorá na ňu
 * sedí, je jednoznačná a stačí na ňu jeden klik — s dôvodom na očiach. Zapisuje
 * stále človek a nič sa z toho nenaučí: odosielateľ faktúry je dôkaz o tejto
 * faktúre, nie o tom, za koho platí nabudúce.
 *
 * Všetko ostatné je otázka: viac faktúr v texte, faktúra viacerých klientov,
 * iná suma, faktúra, ktorá už platbu má.
 *
 * Faktúra za viacerých, na ktorú suma sedí, sem nepatrí — tú rieši
 * `rozdelenieZFaktury`.
 */
export const cislaVTexte = (text: string): string[] => [...new Set(text.match(/\d{6,10}/g) || [])];

export function navrhZFaktury(text: string, suma: number, faktury: FakturaVzor[]): NavrhFaktury | null {
  if (!faktury.length) return null;
  const cisla = new Set(cislaVTexte(text));
  if (!cisla.size) return null;
  const zhody = faktury.filter((f) => cisla.has(f.cislo));
  if (!zhody.length) return null;
  const roznych = [...new Set(zhody.map((f) => f.cislo))];
  if (roznych.length > 1) return { istota: "otazka", cislo: roznych[0], dovod: `V platbe sú čísla viacerých faktúr (${roznych.join(", ")}).` };
  const cislo = roznych[0];
  const klienti = [...new Set(zhody.map((f) => normName(f.klient)))];
  if (klienti.length > 1) return { istota: "otazka", cislo, dovod: `Faktúra ${cislo} patrí viacerým klientom (${[...new Set(zhody.map((f) => f.klient))].join(", ")}).` };
  const f = zhody[0];
  if (f.diely && f.diely.length >= 2) {
    const spolu = f.diely.reduce((n, d) => n + d.suma, 0);
    return Math.abs(spolu - Math.round(suma)) <= 1 ? null
      : { istota: "otazka", cislo, dovod: `Faktúra ${cislo} je za viacerých na ${kcText(spolu)}, prišlo ${kcText(suma)}.` };
  }
  if (!f.suma) return { istota: "otazka", cislo, dovod: `Faktúra ${cislo} pre ${f.klient} nemá známu sumu — over ju.` };
  if (Math.abs(f.suma - suma) > Math.max(1, f.suma * TOLERANCIA_FAKTURY)) {
    return { istota: "otazka", cislo, dovod: `Faktúra ${cislo} pre ${f.klient} je na ${kcText(f.suma)}, prišlo ${kcText(suma)}.` };
  }
  if (f.platbaId) return { istota: "otazka", cislo, dovod: `Faktúra ${cislo} pre ${f.klient} už má zapísanú platbu.` };
  return { istota: "jedna", cislo, klient: f.klient, suma: f.suma, dovod: `VS ${cislo} = faktúra pre ${f.klient} na ${kcText(f.suma)}, suma sedí.` };
}

/**
 * Klient podľa firmy alebo IČO v texte platby.
 *
 * „FSH Devices s.r.o." nie je cudzia platba — je to klient, ktorý si nechal
 * faktúru vystaviť na svoju firmu. Appka to vie z jeho fakturačných údajov.
 */
export function klientPodlaFirmy(text: string, firmy: FirmaKlienta[]): string[] {
  if (!firmy.length) return [];
  // Bodky a čiarky preč: „FSH Devices s.r.o." v banke býva ako „FSH DEVICES
  // S R O" alebo úplne bez právnej formy. Bez tohto kroku sa nenašlo nič.
  const holy = (x: string) => normName(x).replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
  const bezFormy = (x: string) => holy(x)
    .replace(/\b(s r o|sro|a s|as|spol|k s|z s|ltd|gmbh|zs|os)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const t = holy(text);
  const cisla = new Set(text.match(/\d{6,10}/g) || []);
  const najdene = firmy.filter((f) => {
    if (f.ico && cisla.has(f.ico)) return true;
    if (!f.firma) return false;
    const jadro = bezFormy(f.firma);
    return jadro.length >= 4 && t.includes(jadro);
  }).map((f) => f.klient);
  return [...new Set(najdene)];
}

/**
 * PLATBA Z PTMINDERA, KTORÚ UŽ VYSVETĽUJE PRIRADENÝ POHYB.
 *
 * Jerry, 28. 9. 2026: „vidím tu veľa platieb 6990, 7790 alebo 1100 — chcem,
 * aby si ich porovnal s dátumami platieb z PTmindera a pomohol určiť, kto sú
 * tie, ktoré majú len všeobecné názvy bez mien."
 *
 * PTminder o nich vie, len ponúkal viacerých naraz: 1 100 Kč za úvodný
 * tréning zaplatia za týždeň traja ľudia. Lenže dvaja z nich už majú svoj
 * bankový pohyb priradený — tá platba je teda vysvetlená a druhýkrát sa
 * použiť nesmie. Je to párovanie JEDNA KU JEDNEJ, nie hľadanie zhody čísla.
 *
 * Vedľajší účinok je príjemný: čím viac Jerry priradí, tým menej zostane
 * sporných. Zoznam sa čistí sám.
 *
 * Okno je desať dní, nie tri: v PTminderi platbu zapisuje človek a vie sa
 * oneskoriť. Pri hľadaní kandidáta sú tri dni správne (tam ide o dôkaz),
 * tu ide o opak — čo už je vybavené.
 */
export function volnePtPlatby(ptPlatby: PtPlatba[], platby: Platba[]): PtPlatba[] {
  const hotove = platby.filter((p) => !p.zruseneAt && p.fioId);
  if (!hotove.length) return ptPlatby;
  const den = (x: string) => String(x).slice(0, 10);
  const dni = (a: string, b: string) =>
    Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000;
  return ptPlatby.filter((p) => {
    if (p.metoda !== "bank") return true;
    return !hotove.some((h) =>
      normName(h.klient) === normName(p.klient)
      && Math.round(h.sumaCzk) === Math.round(p.suma)
      && dni(den(h.datum), den(p.datum)) <= 10);
  });
}

// Riadok bez dátumu dá NaN a každé porovnanie s ním je nepravda — nepadne nič.
const dniMedzi = (a: string, b: string) =>
  Math.abs(Date.parse(`${String(a ?? "").slice(0, 10)}T00:00:00Z`) - Date.parse(`${String(b ?? "").slice(0, 10)}T00:00:00Z`)) / 86400000;

/**
 * SPOLOČNÍ PLATITELIA — kto už raz poslal peniaze jedným prevodom s kým.
 *
 * Odvodené z rozdelených platieb (rovnaké `fio_id`, dvaja a viac klientov),
 * nie z ručného zoznamu: Dan Kouřil a Monika Schonwalderova sa tak stali
 * dvojicou 3. 4. 2026, keď Jerry rozdelil prvý spoločný prevod.
 */
export function spolocniPlatitelia(
  platby: Platba[],
  /**
   * Dvojice zapísané rukou (`client_overrides.plati_za`, 21. 10. 2026).
   * Odvodenie z histórie pozná len to, čo sa už raz rozdelilo — prvý spoločný
   * prevod novej dvojice by tak zostal bez návrhu. Keď to Jerry povie dopredu,
   * sedí hneď napoprvé.
   */
  zapisane: { platitel: string; za: string[] }[] = [],
): Map<string, Set<string>> {
  const poPohybe = new Map<string, Set<string>>();
  for (const p of platby) {
    if (p.zruseneAt || !p.fioId) continue;
    const s = poPohybe.get(p.fioId) || new Set<string>();
    s.add(p.klient);
    poPohybe.set(p.fioId, s);
  }
  for (const d of zapisane) {
    const mena = [d.platitel, ...d.za].filter(Boolean);
    if (mena.length > 1) poPohybe.set(`zapis:${normName(d.platitel)}`, new Set(mena));
  }
  const out = new Map<string, Set<string>>();
  for (const s of poPohybe.values()) {
    if (s.size < 2) continue;
    for (const a of s) {
      const k = normName(a);
      const m = out.get(k) || new Set<string>();
      for (const b of s) if (normName(b) !== k) m.add(b);
      out.set(k, m);
    }
  }
  return out;
}

/** Cena balíčka, ktorý klient začal najbližšie k dňu platby (do troch týždňov). */
function cenaOkolo(ceny: CenaBalicka[], klient: string, den: string): number | null {
  const jeho = ceny
    .filter((c) => normName(c.klient) === normName(klient) && c.cena > 0 && dniMedzi(c.od, den) <= 21)
    .sort((a, b) => dniMedzi(a.od, den) - dniMedzi(b.od, den));
  return jeho.length ? Math.round(jeho[0].cena) : null;
}

/**
 * JEDEN PREVOD, VIAC KLIENTOV — NÁVRH ROZDELENIA.
 *
 * Jerry, 4. 10. 2026: „Dan a Monika platia na jednu faktúru… v PTminderi aj
 * v Kokpite sa zapíše každému členstvo a platba za 7 790." Appka 15 580 Kč
 * z DK Consulting 15. 5. a 26. 7. ponúkla celú Danovi (variabilný symbol
 * ukazoval na jeho firmu) a v dávke 28. 9. sa tak aj zapísala. Monike tým
 * v Kokpite chýbali dve platby, Danovi dve prebývali.
 *
 * Dva dôkazy, v tomto poradí:
 *  1. SPOLOČNÍ PLATITELIA — kandidát už raz platil s niekým jedným prevodom.
 *     Diely sa berú z PTmindera (platba každého v okne troch dní), a keď
 *     PTminder už nepíše (Kokpit je pravda od 1. 10. 2026), z ceny balíčka,
 *     ktorý si každý z nich v tom čase kúpil. Bez mena v platbe (kandidát
 *     neznámy) sa ceny balíčkov nepoužijú — to by bol len súčet čísel.
 *  2. PTMINDER — kandidát má v PTminderi menšiu platbu a zvyšok sumy má
 *     v tom okne práve jeden ďalší človek. Slabší dôkaz: predzaškrtnutý nie je.
 *
 * Návrh vznikne len vtedy, keď je JEDINÝ. Dve možné dvojice = rozhodne človek.
 */
export function navrhniRozdelenie(
  r: Pick<FioRiadok, "date" | "amount_czk">,
  kandidati: string[],
  volne: PtPlatba[],
  spolocni: Map<string, Set<string>>,
  ceny: CenaBalicka[] = [],
): { diely: Diel[]; zdroj: "spolocne" | "ptminder" } | null {
  const suma = Math.round(r.amount_czk);
  const den = r.date.slice(0, 10);
  if (!suma || kandidati.length > 1) return null;
  const pt = volne.filter((p) => p.metoda === "bank" && dniMedzi(p.datum, den) <= 3);
  const sumyPt = (k: string) => [...new Set(pt.filter((p) => normName(p.klient) === normName(k)).map((p) => Math.round(p.suma)))];
  /**
   * Pri spoločných platiteľoch sa berie aj platba zapísaná inak než prevod.
   * 26. 7. 2026 PTminder zapísal Danovu polovicu ako hotovosť, hoci prišla
   * jedným prevodom s Monikinou — dôkazom je tu dvojica, nie spôsob platby.
   */
  const vOkne = volne.filter((p) => dniMedzi(p.datum, den) <= 3);
  const sumyDvojice = (k: string) => [...new Set(vOkne.filter((p) => normName(p.klient) === normName(k)).map((p) => Math.round(p.suma)))];
  const kandidat = kandidati[0];
  // PTminder pozná celú sumu pri kandidátovi → nie je čo deliť.
  if (kandidat && sumyPt(kandidat).includes(suma)) return null;

  const kluc = (d: Diel[]) => d.map((x) => `${normName(x.klient)}:${x.suma}`).sort().join("|");
  const riesenia = new Map<string, Diel[]>();
  // Bez kandidáta sa skúšajú všetky známe dvojice; každá sa nájde z oboch
  // strán, ale kľúč riešenia je zoradený, takže sa započíta raz.
  const kotvy = kandidat ? [kandidat] : [...new Set([...spolocni.values()].flatMap((s) => [...s]))];
  const moznosti = (k: string): number[] => {
    const zPt = sumyDvojice(k);
    if (zPt.length) return zPt;
    const c = kandidat ? cenaOkolo(ceny, k, den) : null;
    return c ? [c] : [];
  };
  for (const k of kotvy) {
    for (const m of spolocni.get(normName(k)) || []) {
      for (const a of moznosti(k)) for (const b of moznosti(m)) {
        if (a > 0 && b > 0 && a + b === suma) {
          const d = [{ klient: k, suma: a }, { klient: m, suma: b }];
          riesenia.set(kluc(d), d);
        }
      }
    }
  }
  if (riesenia.size === 1) return { diely: [...riesenia.values()][0], zdroj: "spolocne" };
  if (riesenia.size > 1 || !kandidat) return null;

  const partneri = new Map<string, Diel[]>();
  for (const a of sumyPt(kandidat)) {
    if (a >= suma) continue;
    for (const p of pt) {
      if (normName(p.klient) === normName(kandidat) || Math.round(p.suma) !== suma - a) continue;
      const d = [{ klient: kandidat, suma: a }, { klient: p.klient, suma: suma - a }];
      partneri.set(kluc(d), d);
    }
  }
  return partneri.size === 1 ? { diely: [...partneri.values()][0], zdroj: "ptminder" } : null;
}

/**
 * Rozdelenie podľa faktúry s položkami za viacerých klientov.
 * Platí len vtedy, keď suma pohybu sedí na celú faktúru — čiastočná úhrada
 * sa rozdeliť nedá, to musí povedať človek.
 */
export function rozdelenieZFaktury(text: string, suma: number, faktury: FakturaVzor[]): Diel[] | null {
  const cisla = new Set(text.match(/\d{6,10}/g) || []);
  for (const f of faktury) {
    if (!f.diely || f.diely.length < 2 || !cisla.has(f.cislo)) continue;
    const spolu = f.diely.reduce((n, d) => n + d.suma, 0);
    if (Math.abs(spolu - Math.round(suma)) <= 1) return f.diely;
  }
  return null;
}

/**
 * FAKTURAČNÝ KONTAKT, KTORÝ PATRÍ VIACERÝM KLIENTOM.
 *
 * 21. 10. 2026: `fakturacne_kontakty.klient` nie je vždy jedno meno. Pri
 * spárovaní sa mená PRIDÁVAJÚ (Lenka Přinosilová platí za seba aj za dve
 * deti), takže v stĺpci stojí „Lenka Prinosilova, Anetka Přinosilová, Maty
 * Přínosil“. Párovanie platieb to dovtedy bralo ako JEDNO meno — z troch
 * ľudí vznikol klient „A, B, C“, ktorý neexistuje, a ten sa ponúkol ako
 * najistejší návrh (číslo faktúry), dal sa zapísať dávkou a naučiť ako
 * pravidlo. Zoznam sa preto vždy rozloží na mená.
 */
export function klientiKontaktu(klient: string | null | undefined): string[] {
  const out: string[] = [];
  for (const kus of String(klient || "").split(",")) {
    const m = kus.trim();
    if (m && !out.some((x) => normName(x) === normName(m))) out.push(m);
  }
  return out;
}

/**
 * Faktúry z iDokladu → klienti. Meno na doklade býva firma, preto cez
 * spárované kontakty; keď je vystavená priamo na človeka, hľadá sa medzi
 * klientmi.
 *
 * Kontakt s viacerými klientmi dá faktúre VIAC riadkov s tým istým číslom —
 * `klientPodlaFaktury` potom vráti všetkých a návrh je na výber (rozhodne
 * človek, alebo ho zúži PTminder na jedného, viď `nepriradene`). Dva kontakty
 * s tou istou firmou sa zjednotia, neprepíšu: tichá výhra posledného by bola
 * ďalší spôsob, ako sa z dvoch možností stane jedna.
 */
export function fakturyZIdokladu(
  doklady: { cislo: string; nazov: string; suma_czk?: number | null }[],
  kontakty: { firma: string; klient: string }[],
  menaKlientov: string[],
): FakturaVzor[] {
  const podlaFirmy = new Map<string, string[]>();
  for (const k of kontakty) {
    const f = normName(k.firma || "");
    if (!f) continue;
    const uz = podlaFirmy.get(f) || [];
    for (const m of klientiKontaktu(k.klient)) if (!uz.some((x) => normName(x) === normName(m))) uz.push(m);
    podlaFirmy.set(f, uz);
  }
  const out: FakturaVzor[] = [];
  for (const d of doklady) {
    if (!d.cislo) continue;
    const zKontaktu = podlaFirmy.get(normName(d.nazov || "")) || [];
    const priamo = zKontaktu.length ? [] : menaKlientov.filter((m) => normName(m) === normName(d.nazov || "")).slice(0, 1);
    for (const klient of zKontaktu.length ? zKontaktu : priamo) out.push({ cislo: d.cislo, klient, ...(d.suma_czk ? { suma: Number(d.suma_czk) } : {}) });
  }
  return out;
}

/**
 * Smie sa platba zapísať (alebo pravidlo naučiť) na toto meno?
 *
 * 21. 10. 2026: mená oddelené čiarkou sú zoznam z fakturačného kontaktu, nie
 * klient. Zápis na „A, B“ by vyrobil platbu človeku, ktorý neexistuje —
 * tržba by chýbala všetkým trom a nikto by to nezbadal, lebo súčet v banke
 * sedí. Server preto také meno odmietne, pokiaľ to nie je presne meno
 * známeho klienta. Vracia vetu pre človeka, alebo `null`, keď je meno v
 * poriadku.
 */
export function chybaZoznamuMien(klient: string, znamiKlienti: string[]): string | null {
  if (!klient.includes(",")) return null;
  const k = normName(klient);
  if (znamiKlienti.some((m) => normName(m) === k)) return null;
  const mena = klientiKontaktu(klient);
  return `„${klient.slice(0, 120)}“ nie je jeden klient, ale zoznam ${mena.length} mien. Vyber jedného z nich, alebo platbu rozdeľ medzi nich.`;
}

/**
 * Ručne zapísaná platba (bez pohybu v banke), ktorú tento príjem vysvetľuje:
 * nie hotovosť, suma na korunu, do 7 dní a PRIEZVISKO klienta v texte prevodu.
 * Bez mena sa nepáruje — dve platby po 7 790 v jeden týždeň sú bežné.
 * Jedna definícia pre návrh (`nepriradene`) aj zápis (`api/platby.ts`).
 */
export function rucnaPlatbaPohybu(
  r: Pick<FioRiadok, "date" | "amount_czk">,
  text: string,
  platby: Pick<Platba, "id" | "klient" | "datum" | "sumaCzk" | "sposob" | "fioId" | "zruseneAt">[],
  obsadene: Set<string> = new Set(),
) {
  const t = tokeny(text);
  const den = r.date.slice(0, 10);
  return platby
    .filter((p) => !p.zruseneAt && !p.fioId && p.sposob !== "hotovost" && !obsadene.has(p.id)
      && Math.abs(Math.round(p.sumaCzk) - Math.round(r.amount_czk)) <= 1
      && dniMedzi(p.datum, den) <= 7 && sediPriezviskom(t, p.klient))
    .sort((a, b) => dniMedzi(a.datum, den) - dniMedzi(b.datum, den))[0] || null;
}

export function nepriradene(
  fio: FioRiadok[],
  platby: Platba[],
  mapovanie: Record<string, string>,
  nieKlient: Set<string>,
  menaKlientov: string[],
  /** Platby z PTmindera — na spárovanie podľa sumy a dňa, keď meno chýba. */
  ptPlatby: PtPlatba[] = [],
  /** Vystavené faktúry — variabilný symbol je najtvrdší dôkaz. */
  faktury: FakturaVzor[] = [],
  /** Firmy klientov — platba z firmy patrí človeku, ktorý za ňou stojí. */
  firmy: FirmaKlienta[] = [],
  /** Ceny balíčkov — na rozdelenie spoločného prevodu, keď PTminder mlčí. */
  ceny: CenaBalicka[] = [],
  /** Kto platí za koho podľa zápisu pri klientovi (`plati_za`). */
  dvojice: { platitel: string; za: string[] }[] = [],
): NepriradenaPlatba[] {
  const uz = new Set(platby.filter((p) => !p.zruseneAt && p.fioId).map((p) => p.fioId as string));
  const spolocni = spolocniPlatitelia(platby, dvojice);
  // Platba z PTmindera, ktorú už vysvetľuje priradený pohyb, nesmie byť
  // kandidátom pre druhý — viď `volnePtPlatby`.
  const volne = volnePtPlatby(ptPlatby, platby);
  const out: NepriradenaPlatba[] = [];
  const rucneObsadene = new Set<string>();
  for (const r of fio) {
    if (r.amount_czk <= 0) continue;
    if (uz.has(r.id) || nieKlient.has(r.id)) continue;
    const text = textPlatby(r);
    // Vlastný vklad hotovosti nie je príjem od klienta — tie isté peniaze
    // sú už v zošite a v banke by sa započítali druhýkrát.
    if (/vklad do bankomatu|vklad hotovosti/i.test(text)) continue;
    // Peniaze vrátené z rezervného účtu PSB nie sú platba klienta.
    if (jePrevodRezervy(r.counterparty)) continue;
    /**
     * UŽ ZAPÍSANÁ RUČNE (Jerry, 30. 11. 2026). Jarek Heinrich zaplatil
     * Terezke na osobný účet, ona platbu 29. 11. zapísala v Kokpite ručne
     * a peniaze preposlala na Fio („Platba Jaroslav Heinrich · Terézia
     * Zaťková“). Pohyb potom visel medzi nepriradenými bez návrhu — dvaja
     * Heinrichovci a „Jaroslav“ nie je „Jarek“ — a priradenie by tržbu
     * zdvojilo. Ručná platba bez pohybu, s tou istou sumou do týždňa
     * a s menom klienta v texte je návrh na SPOJENIE: rozhodne človek,
     * `zapisPriradenie` potom ručnú platbu len pripojí k pohybu.
     */
    const rucna = rucnaPlatbaPohybu(r, text, platby, rucneObsadene);
    if (rucna) {
      rucneObsadene.add(rucna.id);
      out.push({
        fioId: r.id, datum: r.date.slice(0, 10), suma: r.amount_czk, text,
        kandidati: [rucna.klient],
        poznamka: `${rucna.klient} má túto platbu zapísanú ručne ${rucna.datum.slice(8, 10).replace(/^0/, "")}. ${rucna.datum.slice(5, 7).replace(/^0/, "")}. — priradenie ju len spojí s bankou, druhá platba nevznikne.`,
        klientsky: true,
        zdrojNavrhu: "rucne",
      });
      continue;
    }
    /**
     * Naučené pravidlo platí, len keď ukazuje na JEDNÉHO človeka. Pred
     * 21. 10. 2026 sa vedelo naučiť aj zo zoznamu z fakturačného kontaktu
     * („A, B, C“, viď `klientiKontaktu`) — také pravidlo nie je rozhodnutie
     * človeka o jednom klientovi, takže sa ignoruje a rozhodnú ostatné dôkazy.
     */
    const pravidlo = klientiKontaktu(mapovanie[vzorPlatby(r)]);
    const naucene = pravidlo.length === 1 ? pravidlo[0] : "";
    /**
     * PORADIE DÔVERY, a miešať sa nesmie: čo už človek potvrdil → číslo
     * faktúry (variabilný symbol) → firma alebo IČO klienta → meno v texte →
     * suma a deň z PTmindera.
     *
     * Faktúra a firma sú vyššie než meno zámerne: keď platí firma za
     * zamestnanca, v texte je meno firmy a meno klienta tam nie je vôbec.
     * Suma zostáva posledná — je to zhoda čísla, nie dôkaz.
     */
    const podlaFaktury = naucene ? [] : klientPodlaFaktury(text, faktury);
    let faktura = navrhZFaktury(text, r.amount_czk, faktury);
    const podlaFirmy = naucene || podlaFaktury.length ? [] : klientPodlaFirmy(text, firmy);
    const podlaMena = naucene || podlaFaktury.length || podlaFirmy.length ? [] : najdiKlientaVTexte(text, menaKlientov);
    const podlaSumy = naucene || podlaFaktury.length || podlaFirmy.length || podlaMena.length ? [] : parujPodlaSumy(r, volne);
    let kandidati = naucene ? [naucene]
      : podlaFaktury.length ? podlaFaktury
        : podlaFirmy.length ? podlaFirmy
          : podlaMena.length ? podlaMena : podlaSumy;

    /**
     * KEĎ MENO NESTAČÍ, ROZHODNE PTMINDER.
     *
     * Jerry, 28. 9. 2026: „28. 7. 7 790 Kč, neviem či je Roman Pavlík alebo
     * Roman Jakubiček — podľa PTmindera by sa dalo zistiť, pochybujem že
     * zaplatili obaja v ten istý deň."
     *
     * Priezvisko vracia pri Stokláskovcoch a Tomášoch aj šesť mien naraz a
     * appka sa dovtedy nepýtala ďalej — párovanie podľa sumy a dňa bežalo len
     * vtedy, keď meno nenašlo NIC. Pritom je to presne ten druhý pohľad,
     * ktorý spor rozsekne: z 38 sporných ich takto ubudlo 24.
     *
     * Zužuje sa PRIENIKOM, nie nahradením: keď PTminder ukáže na niekoho, kto
     * v texte platby nie je, je to zhoda čísel a nie dôkaz — vtedy sa nechá
     * pôvodná dvojica a rozhodne človek.
     */
    let rozhodlaSuma = false;
    if (kandidati.length > 1) {
      const prienik = kandidati.filter((k) => parujPodlaSumy(r, volne).includes(k));
      if (prienik.length === 1) { kandidati = prienik; rozhodlaSuma = true; }
    }
    const zdrojNavrhu: NepriradenaPlatba["zdrojNavrhu"] = naucene ? "naucene"
      : podlaFaktury.length ? "faktura"
        : podlaFirmy.length ? "firma"
          : podlaMena.length ? (rozhodlaSuma ? "meno+suma" : "meno")
            : podlaSumy.length ? "suma" : "";

    /** Spoločný prevod — viď `navrhniRozdelenie` a `rozdelenieZFaktury`. */
    let rozdelenie: Diel[] | undefined;
    let zdrojRozdelenia: NepriradenaPlatba["zdrojRozdelenia"];
    // Aj keď odosielateľ má pravidlo: kto za koho platí, hovorí faktúra.
    const zFaktury = rozdelenieZFaktury(text, r.amount_czk, faktury);
    if (zFaktury) { rozdelenie = zFaktury; zdrojRozdelenia = "faktura"; }
    else if (zdrojNavrhu !== "suma") {
      const n = navrhniRozdelenie(r, kandidati, volne, spolocni, ceny);
      if (n) { rozdelenie = n.diely; zdrojRozdelenia = n.zdroj; }
    }

    /**
     * KEĎ PTMINDER HOVORÍ INÉ MENO.
     *
     * V dávke 28. 9. 2026 sa zapísali štyri platby človeku, pri ktorom ich
     * PTminder nemá — a má ich v ten deň pri niekom inom:
     *  • 12. 3. 1 100 Kč z DK Consulting (firma → Dan) — PTminder: Monika,
     *  • 23. 1. „Musilova irina" (meno → Irina Dyldina) — PTminder: Irena Muselova,
     *  • 12. 4. „…6x - novy ucet" (slovo „novy" → Ondrej Nový) — PTminder: Janka Šnirychová,
     *  • 7. 8. „Hrdina Michal" (krstné meno → Michal Knapčok) — PTminder: Hana Hrdinová.
     * Návrh sa preto nezahodí, ale prestane byť jednoznačný: obaja idú do
     * výberu a rozhodne človek.
     *
     * Platí to aj pre NAUČENÉ pravidlo. Tá istá dávka sa naučila „hrdina
     * michal" → Michal Knapčok (krstné meno v odosielateľovi stačilo na
     * `smieSaZapamatat`), takže každý ďalší prevod Michala Hrdinu by išiel
     * Knapčokovi bez otázky. Pravidlo z dávky nie je to isté ako pravidlo,
     * nad ktorým človek rozmýšľal.
     */
    let poznamka: string | undefined;
    /**
     * SPRÁVA PREBÍJA ODOSIELATEĽA.
     *
     * Kateřina Mátlová platí za seba, za Richarda aj za Alberta. 28. 10. 2026
     * poslala 7 790 Kč so správou „ALBERT MATL" a platba šla podľa pravidla
     * odosielateľa jej — Albert ostal v mínuse, hoci mal zaplatené. Jerry:
     * „bude dôležité sledovať aj poznámky pri transakciách."
     * Keď správa menuje JEDNÉHO iného klienta, ide do návrhu prvý a vedľa
     * neho ostane ten z pravidla; rozhodne človek (nikdy samé priradenie).
     */
    /**
     * FAKTÚRA PROTI PRAVIDLU ODOSIELATEĽA. Naučené pravidlo je dôkaz
     * o platiteľovi, faktúra o tom, za koho sa platí. Keď sa rozchádzajú,
     * idú do výberu obaja a rozhodne človek.
     */
    const klientFaktury = faktura?.istota === "jedna" ? faktura.klient : "";
    if (naucene && !rozdelenie && klientFaktury && normName(klientFaktury) !== normName(naucene)) {
      kandidati = [klientFaktury, naucene];
      poznamka = `Faktúra ${(faktura as NavrhFaktury).cislo} je na ${klientFaktury} — odosielateľ inak platí za ${naucene}.`;
      faktura = { istota: "otazka", cislo: (faktura as NavrhFaktury).cislo, dovod: poznamka };
    }
    if (naucene && !rozdelenie && !poznamka) {
      const kusy = (r.counterparty || "").split("·");
      const sprava = [...kusy.slice(0, -1), (r.note || "").trim() !== (r.counterparty || "").trim() ? r.note || "" : ""].join(" ").trim();
      const zoSpravy = sprava ? najdiKlientaVTexte(sprava, menaKlientov) : [];
      if (zoSpravy.length === 1 && normName(zoSpravy[0]) !== normName(naucene)) {
        kandidati = [zoSpravy[0], naucene];
        poznamka = `V správe stojí ${zoSpravy[0]} — odosielateľ inak platí za ${naucene}.`;
      }
    }
    if (!poznamka && !rozdelenie && kandidati.length === 1 && zdrojNavrhu !== "suma") {
      const k = kandidati[0];
      const den = r.date.slice(0, 10);
      const rovnaka = volne.filter((p) => p.metoda === "bank" && Math.round(p.suma) === Math.round(r.amount_czk));
      const maJu = rovnaka.some((p) => normName(p.klient) === normName(k) && dniMedzi(p.datum, den) <= 3);
      const ini = [...new Set(rovnaka.filter((p) => normName(p.klient) !== normName(k) && dniMedzi(p.datum, den) <= 1).map((p) => p.klient))];
      if (!maJu && ini.length === 1) {
        kandidati = [k, ini[0]];
        poznamka = `Archív platieb ju má pri ${ini[0]}, nie pri ${k}.`;
      }
    }

    // Istota platí, len kým sa s ňou nebije nič iné (správa, archív platieb).
    if (faktura?.istota === "jedna" && (kandidati.length !== 1 || normName(kandidati[0]) !== normName(faktura.klient))) {
      faktura = { istota: "otazka", cislo: faktura.cislo, dovod: poznamka || faktura.dovod };
    }
    out.push({
      fioId: r.id,
      datum: r.date.slice(0, 10),
      suma: r.amount_czk,
      text,
      kandidati,
      ...(rozdelenie ? { rozdelenie, zdrojRozdelenia } : {}),
      ...(poznamka ? { poznamka } : {}),
      ...(faktura && !rozdelenie ? { faktura } : {}),
      // Naučené priradenie prebíja odhad: keď už niekto raz povedal, že tento
      // odosielateľ je klient, appka to nemá spochybňovať.
      klientsky: !!naucene || vyzeraNaKlienta(r),
      zdrojNavrhu,
    });
  }
  return out.sort((a, b) => b.datum.localeCompare(a.datum));
}

export type RiadokPlatieb = {
  mesiac: string;
  kokpit: number;
  ptminder: number;
  rozdiel: number;
  kokpitHotovost: number;
  kokpitBanka: number;
  /** Bitcoin, barter — čo nie je ani účet, ani zošit. */
  kokpitIne: number;
};

/**
 * Porovnanie po MESIACOCH, nie po platbách.
 *
 * Jedna platba v banke môže v PTminderi stáť ako dve (klient poslal balíček
 * aj doplatok jedným prevodom) a naopak. Párovať kus na kus by vyrábalo
 * rozdiely, ktoré nikto neopraví; mesačný súčet je to, čo musí sedieť, a je
 * to aj to, z čoho appka počíta tržby.
 *
 * Porovnáva sa LEN po posledný deň exportu — za ním PTminder nemá nič a
 * každá platba by vyzerala ako prebytok. To isté pravidlo ako pri balíčkoch.
 */
export function porovnajPlatby(
  platby: Platba[],
  ptminder: PtPlatba[],
  poExport: string,
  odMesiaca = "",
): { mesiace: RiadokPlatieb[]; kokpit: number; ptminder: number; rozdiel: number; sediacich: number } {
  const m = new Map<string, RiadokPlatieb>();
  const riadok = (mesiac: string) => {
    let r = m.get(mesiac);
    if (!r) { r = { mesiac, kokpit: 0, ptminder: 0, rozdiel: 0, kokpitHotovost: 0, kokpitBanka: 0, kokpitIne: 0 }; m.set(mesiac, r); }
    return r;
  };
  for (const p of platby) {
    if (p.zruseneAt) continue;
    const den = p.datum.slice(0, 10);
    if (den > poExport) continue;
    const mes = den.slice(0, 7);
    if (odMesiaca && mes < odMesiaca) continue;
    const r = riadok(mes);
    r.kokpit += p.sumaCzk;
    // Rozpad musí dať dokopy `kokpit`, inak tabuľka ticho stratí riadky.
    // „prevod" je ručne zapísaný prevod z cudzieho účtu (Revolut), ktorý
    // vo Fio výpise nie je; bitcoin a barter idú do „iné".
    if (p.sposob === "banka" || p.sposob === "prevod") r.kokpitBanka += p.sumaCzk;
    else if (p.sposob === "hotovost") r.kokpitHotovost += p.sumaCzk;
    else r.kokpitIne += p.sumaCzk;
  }
  for (const p of ptminder) {
    const den = p.datum.slice(0, 10);
    if (den > poExport) continue;
    const mes = den.slice(0, 7);
    if (odMesiaca && mes < odMesiaca) continue;
    riadok(mes).ptminder += p.suma;
  }
  const mesiace = [...m.values()].map((r) => ({ ...r, rozdiel: Math.round(r.kokpit - r.ptminder) })).sort((a, b) => b.mesiac.localeCompare(a.mesiac));
  return {
    mesiace,
    kokpit: Math.round(mesiace.reduce((a, r) => a + r.kokpit, 0)),
    ptminder: Math.round(mesiace.reduce((a, r) => a + r.ptminder, 0)),
    rozdiel: Math.round(mesiace.reduce((a, r) => a + r.kokpit - r.ptminder, 0)),
    sediacich: mesiace.filter((r) => r.rozdiel === 0).length,
  };
}

/**
 * POPLATOK, KTORÝ UŽ VYSVETĽUJE PLATBA ZAPÍSANÁ V KOKPITE.
 *
 * Jerry, 28. 9. 2026: „Kalva má platbu 27. 9., to isté aj Kouřil." Mal
 * pravdu a týkalo sa to štyroch z jedenástich otvorených poplatkov.
 *
 * `poplatky` je zrkadlo PTmindera a platilo o ňom, že čo v ňom je, je
 * otvorené — PTminder poplatok po zaplatení ZMAŽE. To bola pravda, kým bol
 * PTminder jediný zdroj platieb. Počas súbežného chodu je ale Kokpit
 * o niekoľko dní NAPRED: peniaze vidí vo výpise z banky hneď, kým v PTminderi
 * ich Jerry zapíše neskôr alebo vôbec.
 *
 * Preto sa nepáruje s platbami z PTmindera (to je zakázané a nefunguje — viď
 * `parsePoplatky`), ale s vlastnou evidenciou. Pravidlá sú tie isté ako pri
 * párovaní príjmov:
 *
 * • JEDNA KU JEDNEJ — Lucie Podolová má dva otvorené poplatky po 6 990 a
 *   jednu platbu; zmizne jeden, druhý zostáva.
 * • Suma musí sedieť na korunu. Poplatok je predpis, nie odhad.
 * • Okno je −10 až +60 dní: Barbora Vanková zaplatila päť dní PRED vystavením
 *   poplatku, takže „platba až po poplatku" neplatí ani tu.
 */
export function poplatkyPoOdrataniPlatieb<T extends { klient: string; datum: string; suma: number }>(
  poplatky: T[],
  platby: Platba[],
): { otvorene: T[]; kryte: { poplatok: T; zaplatene: string }[] } {
  const dni = (a: string, b: string) =>
    Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000);
  const volne = platby.filter((p) => !p.zruseneAt).map((p) => ({ p, pouzita: false }));
  const otvorene: T[] = [];
  const kryte: { poplatok: T; zaplatene: string }[] = [];
  // Od najstaršieho: keď má klient dva rovnaké poplatky a jednu platbu,
  // zaplatený je ten skorší.
  for (const c of [...poplatky].sort((a, b) => a.datum.localeCompare(b.datum))) {
    const n = volne.find((x) =>
      !x.pouzita
      && normName(x.p.klient) === normName(c.klient)
      && Math.round(x.p.sumaCzk) === Math.round(c.suma)
      && dni(c.datum, x.p.datum) >= -10
      && dni(c.datum, x.p.datum) <= 60);
    if (n) { n.pouzita = true; kryte.push({ poplatok: c, zaplatene: n.p.datum.slice(0, 10) }); }
    else otvorene.push(c);
  }
  return { otvorene, kryte };
}
