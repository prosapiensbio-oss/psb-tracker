import { jeUcetRezervy, REZERVA_PROTISTRANA } from "./rezervaOdlozenie";
import { komuVyplata } from "./filtrePohybov";
// Import bankového výpisu.
//
// Zámerne tolerantný parser a zámerne s NÁHĽADOM pred zápisom. Fio dáva výpis
// v dvoch úplne odlišných podobách a formát sa časom mení — keby import
// zapisoval rovno, zlý odhad stĺpcov by ticho pokazil P&L. Takto sa najprv
// ukáže, čo appka pochopila, a zapisuje sa až po potvrdení.
//
// Podporované sú obe podoby:
//   • CSV „Výpis pohybů" — stĺpce Datum / Objem / Protiúčet / Zpráva…
//   • TEXT z internetbankingu (aj skopírovaný z PDF) — riadky v tvare
//     "30.06.2026 -604,12 CZK … Nákup: ANTHROPIC, …". Tam nie je hlavička ani
//     stĺpce; pohyby sa hľadajú podľa dvojice dátum + suma a popis je všetko
//     po ďalší dátum.
//
// POZOR na jednu vec, ktorá sa ukázala až na skutočnom výpise: **na účte sú
// aj súkromné výdavky** (potraviny, Bolt, Apple) a výplaty zakladateľov. Nie
// je to teda firemný výpis, z ktorého by sa dal P&L urobiť automaticky — časť
// riadkov do P&L nepatrí vôbec a musí ísť do koša „mimo".
//
// Podľa pravidla z prevadzka.md sa z banky sledujú hlavne VÝDAVKY. Príchodzie
// platby sa importujú tiež, ale slúžia len na kontrolu proti PTminderu —
// tržby sa z nich nikdy nepočítajú.

export type FioRiadok = {
  /** „ID operace" z výpisu — jediný spoľahlivý identifikátor pohybu.
   *  Prázdne pri exportoch, ktoré ho nemajú (Vyhledané pohyby, textový výpis). */
  id: string;
  datum: string;        // ISO
  suma: number;         // záporná = výdavok
  protistrana: string;  // názov protiúčtu alebo účet
  poznamka: string;     // správa pre príjemcu / poznámka / VS
  typ: string;
  /** Odhad kategórie v P&L, napr. "fixne.apps.adobe". Prázdne = netuším. */
  kategoria: string;
  /** Poradie medzi rovnakými pohybmi BEZ ID (rovnaký deň, suma, protistrana).
   *  Prvý výskyt ho nemá, druhý má 2, tretí 3… Viď `ocislujDuplicity`. */
  poradie?: number;
};

/**
 * Deduplikačný kľúč pohybu — JEDINÁ definícia (server `api/fio.ts` aj klient
 * `pohybSplit.pohybKluc`). S ID je to `fio:<id>`, bez ID `dátum|suma|protistrana`
 * a pri druhom a ďalšom rovnakom pohybe v súbore `#<poradie>`.
 *
 * Prvý výskyt má kľúč PRESNE ako pred 13. 9. 2026 — v databáze je 22 takých
 * riadkov a zmenou tvaru by sa pri ďalšom importe naimportovali druhýkrát.
 */
export function fioKluc(r: { id?: string; datum: string; suma: number; protistrana?: string; poradie?: number }): string {
  if (r.id) return `fio:${r.id}`;
  const zaklad = `${r.datum}|${r.suma}|${(r.protistrana || "").slice(0, 40)}`;
  return r.poradie && r.poradie > 1 ? `${zaklad}#${r.poradie}` : zaklad;
}

/**
 * Očísluje pohyby bez ID, ktoré by inak dostali rovnaký kľúč.
 *
 * Export „Pohyby na všech účtech" (13. 9. 2026) nemá stĺpec ID operace. Jerry si
 * posiela výplatu po častiach, takže v jeden deň býva dvakrát „Jerry vyplata
 * −1500". Oba riadky mali kľúč `2026-09-01|-1500|Jerry vyplata` a databáza
 * (`INSERT OR IGNORE` na unikátnom dedup_key) druhý TICHO ZAHODILA — v tom jednom
 * súbore by chýbalo 5 000 Kč výplat a dlh by vyšiel o toľko lepší.
 *
 * Poradie berie poradie riadkov v súbore, preto je stabilné: ten istý export
 * (aj export dlhšieho obdobia, ktoré ho prekrýva) dá tie isté kľúče a znovu
 * nahratý súbor sa neduplikuje.
 */
export function ocislujDuplicity(riadky: FioRiadok[]): FioRiadok[] {
  const videne = new Map<string, number>();
  return riadky.map((r) => {
    if (r.id) return r;
    const k = fioKluc({ ...r, poradie: undefined });
    const n = (videne.get(k) || 0) + 1;
    videne.set(k, n);
    return n > 1 ? { ...r, poradie: n } : r;
  });
}

/** Kontrolné súčty z hlavičiek výpisov — na overenie, že import nič nestratil. */
export type FioKontrola = {
  prijmy: number; vydaje: number; obdobie: string; vypisov: number;
  /** Konečný zostatok z NAJNOVŠIEHO výpisu a deň, ku ktorému platí.
   *  Fio ho dáva v hlavičke; appka ho inak nemá odkiaľ vedieť — výpis
   *  obsahuje pohyby, nie stav účtu. */
  zostatok?: number;
  zostatokKu?: string;
};

/** „31.07.2026" → „2026-07-31". Vracia prázdny reťazec, keď to nie je dátum. */
function ddmmyyyy(t: string): string {
  const m = /(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/.exec(t || "");
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
}

export type FioParse =
  | { ok: true; riadky: FioRiadok[]; hlavicka: string[]; kontrola?: FioKontrola }
  | { ok: false; chyba: string; ukazka: string[] };

// Výpis z účtu má nad tabuľkou riadky „Suma příjmů", „Suma výdajů" a „Období".
// Sú to čísla od banky, teda nezávislá kontrola toho, čo parser prečítal —
// keď sa súčet riadkov s nimi nezhoduje, niečo vypadlo a je to vidieť hneď,
// nie o tri mesiace v P&L.
//
// Pri viacerých výpisoch naraz sa hlavičky SČÍTAVAJÚ. Predtým sa čítala len tá
// prvá, takže po nahratí siedmich mesiacov appka porovnávala pol roka pohybov
// proti súčtu jedného mesiaca a hlásila nezhodu, hoci boli dáta v poriadku.
function kontrolneSucty(riadky: string[]): FioKontrola | undefined {
  const cislo = (r: string) => {
    const m = r.match(/([+-]?[\d\s.,]+)\s*CZK/);
    return m ? fioSuma(m[1]) : NaN;
  };
  let prijmy = 0, vydaje = 0, vypisov = 0;
  const obdobia: string[] = [];
  // Konečný zostatok sa berie z výpisu s NAJNESKORŠÍM koncom obdobia — pri
  // nahratí siedmich mesiacov naraz platí ten posledný, nie ten prvý v poradí.
  let zostatok: number | undefined;
  let zostatokKu = "";
  let poslednyKoniec = "";
  for (const r of riadky) {
    const low = r.toLowerCase();
    if (low.includes("období") || low.includes("obdobi")) {
      const koniec = ddmmyyyy(r.split("-").pop() || "");
      if (koniec && koniec > poslednyKoniec) poslednyKoniec = koniec;
    }
    // Fio píše doslova: „Koncový stav účtu k 31.07.2026: 38222,52 CZK".
    // Prvá verzia hľadala slovo „zůstatek", ktoré tam nie je — a keďže sa nič
    // nedialo ticho, vyzeralo to, že import zlyhal. Preto široký záber na
    // koreň slova a povinné vylúčenie riadku „Počáteční stav".
    if (/koncov|konečn|konecn/.test(low) && /stav|zůstat|zustat|zostat/.test(low) && !/počáteč|pocatec|počiatoč/.test(low)) {
      const v = cislo(r);
      // Dátum je v tom istom riadku („k 31.07.2026"), takže sa nemusí
      // odvodzovať z obdobia — a je presnejší.
      const kDatum = ddmmyyyy((/\bk\s+(\d{1,2}\.\s*\d{1,2}\.\s*\d{4})/.exec(r) || [])[1] || "") || poslednyKoniec;
      if (Number.isFinite(v) && (!zostatokKu || kDatum >= zostatokKu)) {
        zostatok = v;
        zostatokKu = kDatum;
      }
    }
    if (low.includes("suma příjmů") || low.includes("suma prijmu")) {
      const v = cislo(r);
      if (Number.isFinite(v)) { prijmy += v; vypisov++; }
    } else if (low.includes("suma výdajů") || low.includes("suma vydaju")) {
      const v = cislo(r);
      if (Number.isFinite(v)) vydaje += v;
    } else if (low.includes("období") || low.includes("obdobi")) {
      const o = r.replace(/"/g, "").replace(/^[^:]*:\s*/, "").trim();
      if (o) obdobia.push(o);
    }
  }
  if (!vypisov) return undefined;
  // „01.01.2026 - 31.01.2026" × 7 → od prvého po posledný, nie zoznam siedmich.
  const prve = obdobia[0]?.split("-")[0]?.trim() || "";
  const posledne = obdobia[obdobia.length - 1]?.split("-").pop()?.trim() || "";
  return {
    prijmy, vydaje, obdobie: obdobia.length > 1 ? `${prve} – ${posledne}` : obdobia[0] || "", vypisov,
    zostatok, zostatokKu: zostatokKu || ddmmyyyy(posledne) || undefined,
  };
}

const oddelovac = (riadok: string): string => {
  const kandidati = [";", "\t", ","];
  return kandidati.sort((a, b) => riadok.split(b).length - riadok.split(a).length)[0];
};

const rozdel = (riadok: string, sep: string): string[] => {
  const out: string[] = [];
  let cur = "";
  let vUvodzovkach = false;
  for (let i = 0; i < riadok.length; i++) {
    const ch = riadok[i];
    if (ch === '"') {
      if (vUvodzovkach && riadok[i + 1] === '"') { cur += '"'; i++; }
      else vUvodzovkach = !vUvodzovkach;
    } else if (ch === sep && !vUvodzovkach) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim().replace(/^"|"$/g, ""));
};

/** "1 234,50" | "-1234.50" | "1.234,50" → číslo */
export function fioSuma(s: string): number {
  const t = (s || "").replace(/\s| /g, "");
  if (!t) return 0;
  // Ak je čiarka za bodkou, čiarka je desatinná (1.234,50); inak bodka.
  const posledna = Math.max(t.lastIndexOf(","), t.lastIndexOf("."));
  const des = posledna >= 0 && t.length - posledna <= 3 ? t[posledna] : "";
  const cistý = des === ","
    ? t.replace(/\./g, "").replace(",", ".")
    : t.replace(/,/g, "");
  const n = Number(cistý);
  return Number.isFinite(n) ? n : 0;
}

/** "12.03.2026" | "2026-03-12" | "12/03/2026" → ISO deň */
export function fioDatum(s: string): string | null {
  const t = (s || "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

// Zabudované pravidlá odvodené z položiek P&L. Nie sú to všetky prípady —
// zvyšok sa doučí z toho, čo Jerry zaradí ručne (uloží sa ako pravidlo).
/** Kategórie mimo P&L — riadky, ktoré do nákladov firmy nepatria. */
export const MIMO_PNL = "mimo";
/**
 * PRESUN HOTOVOSTI NA ÚČET — ani náklad, ani príjem.
 *
 * Jerry, 8. 10. 2026: „keď budem presúvať peniaze z hotovosti na účet,
 * potrebujem o tom mať záznam, lebo o tie peniaze neprichádzam — len nie sú
 * v hotovosti." Je to tá istá koruna na druhom mieste: v zošite odchádza
 * z obálky, vo výpise pribúda na účte. Do P&L nevstupuje ani raz (kategória
 * nemá tvar `sekcia.podsekcia.položka`, takže ju agregácia nenájde) a od
 * „Mimo P&L — súkromné" sa líši zámerne: súkromné je míňanie, toto je presun.
 */
export const PRESUN = "presun";
/**
 * REZERVA FIRMY — prevod na rezervný účet PSB a späť (Jerry, 29. 10. 2026:
 * „doplň rezerve vlastnú kategóriu"). Nie je to náklad ani príjem, rovnako
 * ako presun hotovosti, ale je to iná vec: odklad 5 % z tržieb (Profit
 * First), nie vklad z obálky. Pozná sa podľa ČÍSLA protiúčtu
 * (`jeUcetRezervy`), takže je istá a nečaká na potvrdenie.
 */
export const REZERVA_FIRMY = "rezerva";
/**
 * MOJA REZERVA (Jerry, 2. 11. 2026): „Jerry Rezerva" z Fio na jeho sporiaci účet
 * v Air Bank je jeho výplata, hoci odchádza priamo na sporenie. Účet je spoločný
 * s Terezkou a ich vklad je 3 300 — ten ostáva podľa textu. Kasička z neho počíta
 * Moju rezervu aj čerpanie, inak ho most nepošle.
 */
export const SPORIACI_UCET = "2323438022";
export function jeVkladMojejRezervy(ucet: string | null | undefined, suma: number): boolean {
  return suma < 0 && Math.abs(suma) !== 3300 && String(ucet || "").replace(/\s/g, "").split("/")[0].replace(/^0+/, "") === SPORIACI_UCET;
}
/** Výplata bez určenia človeka — zostáva kvôli starším zápisom. */
export const VYPLATY = "vyplaty";
// Výplata musí vedieť, KOMU patrí, inak sa z nej nedá počítať dlh voči
// trénerom. „Jerry vyplata" a „Terézia Zaťková vyplata" sa dajú rozoznať z
// textu; čo sa vybralo spoločne a delí sa na polovicu, má vlastnú hodnotu.
export const VYPLATY_JERRY = "vyplaty.jerry";
export const VYPLATY_TEREZKA = "vyplaty.terezka";
export const VYPLATY_DELENE = "vyplaty.delene";

const SEED: [RegExp, string][] = [
  // Výplaty zakladateľov nie sú náklad v P&L — sú to prevody, ktoré sleduje
  // modul J&T Výplaty. V tomto výpise sú najčastejšou položkou vôbec (19×).
  // Poradie je dôležité: konkrétny človek pred všeobecnou výplatou.
  // „Jerry stat" je odvod štátu za Jerryho, nie jeho výplata — má v P&L
  // vlastný riadok a bez tohto pravidla by skončil vo výplatách.
  // ŠTÁT JE VYŠŠIA KARTA NEŽ MENO. „Jerry vyplata stat" aj „Jerry vyplata
  // socialka" sú odvody štátu, nie výplata — slová sú od seba oddelené, takže
  // pôvodné pravidlo (jerry hneď vedľa stat) ich nechytilo a spadli medzi
  // výplaty. Štyri platby za 39 267 Kč. Odvod sa preto hľadá KDEKOĽVEK v texte
  // a až potom rozhoduje, o koho ide.
  [/(stat|štát|socialka|sociálka|zdravotka|zdravotná|zdravotna|opsvz|ossz).*(teré|tere|zaťkov|zatkov)|(teré|tere|zaťkov|zatkov).*(stat|štát|socialka|sociálka|zdravotka)/i, "fixne.prevadzka.statTerezka"],
  [/\b(stat|štát|socialka|sociálka|zdravotka|zdravotná|zdravotna|opsvz|ossz)\b/i, "fixne.prevadzka.statJerry"],
  [/(zaťkov|zatkov|terézia|terezia)/i, VYPLATY_TEREZKA],
  [/jerry/i, VYPLATY_JERRY],
  [/vyplata|výplata/i, VYPLATY],
  // Súkromné. Účet nie je čisto firemný a bez tohto koša by P&L nafúklo
  // o nákupy potravín a taxíky.
  [/billa|rohlik|rohlík|lidl|albert|kaufland|tesco|globus|penny|potraviny|drogerie|spajz|spajza/i, MIMO_PNL],
  [/bolt\.|uber|liftago/i, MIMO_PNL],
  // Vklad vlastnej hotovosti na účet. Pred týmto pravidlom zostával bez
  // kategórie a visel medzi nezaradenými, hoci je to len presun.
  [/vklad do bankomatu|vklad hotovosti/i, PRESUN],
  // Ahsoka (pes) nie je „súkromné" v zmysle jedného človeka — je to spoločný
  // výdavok domácnosti, ktorý sa delí na polovicu a každému zakladateľovi sa
  // započíta ako čerpaná výplata. Od júla 2026 odchádza z účtu jedným prevodom
  // s poznámkou „Ahsoka", takže stačí jedno pravidlo. Veterina a psia škola
  // sa dovtedy platili kartou priamo — tie riadky sú v starších mesiacoch.
  [/ahsoka|klinika psu|klinika psů|psi skola|psí škola|online psi/i, "spolocne.Ahsoka"],
  [/adobe/i, "fixne.apps.adobe"],
  [/canva/i, "fixne.apps.canva"],
  [/captions/i, "fixne.apps.captions"],
  [/capcut|bytedance/i, "fixne.apps.capcut"],
  [/openai|chatgpt|anthropic|claude|perplexit|higgsfield|cursor|midjourney/i, "fixne.apps.ai"],
  [/apple\.com|itunes/i, "fixne.apps.ine"],
  [/websupport|wedos|forpsi|webglobe/i, "variabilne.sluzby.web"],
  [/idoklad|i\.doklad/i, "fixne.apps.idoklad"],
  [/metricool/i, "fixne.apps.metricool"],
  [/microsoft/i, "fixne.apps.microsoft"],
  [/ptminder/i, "fixne.apps.ptminder"],
  [/truecoach/i, "fixne.apps.truecoach"],
  [/freelo/i, "fixne.apps.freelo"],
  [/facebook|facebk|meta platforms/i, "fixne.marketing.facebook"],
  [/google ads|google ireland/i, "fixne.marketing.google"],
  [/multibox|wenet/i, "fixne.marketing.multibox"],
  [/nájom|najom|nájem|najem|energie|e\.on|čez|cez a\.s/i, "fixne.prevadzka.najom"],
  [/poplatek za pojištění|poplatek/i, "variabilne.sluzby.ine"],
  [/jarek|heinrich/i, "fixne.prevadzka.splatkaJarek"],
  [/finanční úřad|financni urad|daň|dan z prijmu/i, "fixne.prevadzka.bonusFinancak"],
  [/vodafone|o2|t-mobile|telefon/i, "variabilne.sluzby.telefon"],
  [/hosting|wedos|forpsi|webglobe|doména|domena/i, "variabilne.sluzby.web"],
  [/účto|ucto|právni|pravni|advokát|advokat/i, "variabilne.sluzby.pravnicka"],
  [/školen|skolen|kurz|seminár|seminar/i, "variabilne.sluzby.skolenie"],
  [/tisk|tlač|tlac|vizitk/i, "variabilne.sluzby.tlac"],
];

/**
 * Najkratší naučený vzor, ktorý ešte smie hlasovať. Perplexity raz prišla
 * na kartu ako obchodník „PRO" → appka sa naučila „pro" = AI aplikácie a
 * ten kúsok potom sedel v každom „ProSapiens" v poznámke klientskej platby
 * (Gerich, Mátlová, Papiež… 7. 10. 2026). „bolt"/„wolt" majú 4 a sú v poriadku.
 */
export const MIN_VZOR = 4;

/**
 * VÝBER Z BANKOMATU SA NEZARAĎUJE SÁM (Jerry, 27. 10. 2026: pri každom sa má
 * appka opýtať, čo to bolo a kam patrí, bez ohľadu na sumu).
 *
 * Rozhodnutie sa dovtedy nepremietlo do ničoho: výber zaraďovali dve naučené
 * pravidlá na konkrétny bankomat, všeobecnejšie pravidlo z poznámky
 * („potraviny"), slovo výplata v poznámke aj zabudované „mimo P&L". A vypnúť
 * pravidlo nestačí — prvé ručné zaradenie ho naučí znova. Preto výber obchádza
 * odhad CELÝ a nič sa z neho neučí; ostane bez kategórie medzi nezaradenými.
 * Vklad do bankomatu je iná vec: je to presun a zaraďuje sa ďalej.
 */
export function jeVyberZBankomatu(text: string | null | undefined): boolean {
  const t = String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return /vyber\s+z\s+bankomatu/.test(t);
}

/** Smie sa z pohybu naučiť pravidlo? Vzor je protistrana, poznámka len pomáha spoznať výber. */
export function smieSaNaucit(protistrana: string | null | undefined, poznamka?: string | null): boolean {
  return String(protistrana || "").trim().length >= MIN_VZOR && !jeVyberZBankomatu(`${protistrana || ""} ${poznamka || ""}`);
}

/** Kategória z NAUČENÉHO pravidla (bez zabudovaných odhadov); prvé v poradí vyhráva. */
export function kategoriaZPravidiel(text: string, pravidla: { vzor: string; kategoria: string }[] = []): string {
  if (jeVyberZBankomatu(text)) return "";
  /**
   * POZNÁMKA „TERKA VÝPLATA" PREBIJE OBCHOD (Jerry, 24. 11. 2026). Bolt 169 Kč
   * s poznámkou „Terka Výplata" padol Jerrymu, lebo pravidlo „bolt" stálo
   * v poradí pred „terka" a vzor „terka vyplata" bez dĺžňa sa s „Výplata"
   * nestretol. Keď text výslovne hovorí výplata a jedného človeka, je to jeho
   * výplata — to isté pravidlo, podľa ktorého sa taká výplata nepotvrdzuje.
   */
  const komu = komuVyplata(text);
  if (komu) return `vyplaty.${komu}`;
  const t = text.toLowerCase();
  for (const p of pravidla) {
    if (p.vzor && p.vzor.trim().length >= MIN_VZOR && t.includes(p.vzor.toLowerCase())) return p.kategoria;
  }
  return "";
}

export function odhadniKategoriu(text: string, pravidla: { vzor: string; kategoria: string }[] = []): string {
  // Výber z bankomatu nezaradí ani pravidlo, ani zabudovaný odhad („jerry",
  // „potraviny" v poznámke) — vždy sa pýta.
  if (jeVyberZBankomatu(text)) return "";
  // Naučené pravidlá majú prednosť pred zabudovanými — Jerry vie lepšie.
  const zPravidla = kategoriaZPravidiel(text, pravidla);
  if (zPravidla) return zPravidla;
  for (const [re, kat] of SEED) if (re.test(text)) return kat;
  return "";
}

/** Z popisu vytiahne to, čo sa dá použiť ako meno protistrany. */
export function protistranaZPopisu(popis: string): string {
  const nakup = /Nákup:\s*([^,]{2,60})/i.exec(popis);
  if (nakup) return nakup[1].trim();
  const ucet = /(\d{6,}\s*\/\s*\d{4})\s*([^\d]{2,40})?/.exec(popis);
  if (ucet) return (ucet[2] || ucet[1]).trim();
  return popis.slice(0, 40).trim();
}

/**
 * Vyzerá text ako bankový výpis? Rozhoduje sa to na klientovi, aby upload vedel
 * súbor poslať tam, kam patrí: výpis z PTmindera sa dá nahrať naslepo, výpis
 * z banky nie — každý výdavok potrebuje kategóriu a na účte sú aj súkromné veci.
 */
export function jeBankovyVypis(text: string): boolean {
  const h = text.slice(0, 1500).toLowerCase();
  if (h.includes("objem") && h.includes("datum")) return true;
  if (h.includes("zpráva pro příjemce") || h.includes("protiúčet")) return true;
  // Textová podoba z internetbankingu: aspoň dva pohyby v tvare dátum + suma.
  return (text.match(/\d{1,2}\.\d{1,2}\.\d{4}\s*-?[\d\s\u00a0]+,\d{2}\s*CZK/g) || []).length >= 2;
}

export function parseFio(text: string, pravidla: { vzor: string; kategoria: string }[] = []): FioParse {
  const riadky = text.split(/\r?\n/).filter((l) => l.trim());
  if (!riadky.length) return { ok: false, chyba: "Súbor je prázdny.", ukazka: [] };

  // Hlavička je prvý riadok, ktorý obsahuje dátum aj sumu — Fio pred ňou
  // vypisuje blok s číslom účtu a obdobím, ktorý s pohybmi nesúvisí.
  const iHlavicka = riadky.findIndex((l) => {
    const low = l.toLowerCase();
    return low.includes("datum") && (low.includes("objem") || low.includes("částka") || low.includes("castka") || low.includes("suma"));
  });
  // Bez hlavičky to nie je CSV — skús textovú podobu z internetbankingu.
  if (iHlavicka < 0) return parseFioText(text, pravidla);

  const sep = oddelovac(riadky[iHlavicka]);
  const hlavicka = rozdel(riadky[iHlavicka], sep);
  const najdi = (...mena: string[]) =>
    hlavicka.findIndex((h) => mena.some((m) => h.toLowerCase().includes(m)));

  const iDatum = najdi("datum");
  const iSuma = najdi("objem", "částka", "castka", "suma");
  // V skutočnom exporte je „Protiúčet" iba ČÍSLO účtu — meno protistrany
  // v ňom nie je. Meno je v poznámke: pri karte ako „Nákup: METRICOOL.COM, …",
  // pri príchodzej platbe ako „EVA DOLEŽALOVÁ". Preto sa protistrana neberie
  // zo stĺpca, ale vyťahuje sa z textu.
  const iProti = najdi("protiúčet", "protiucet");
  const iSprava = najdi("zpráva pro příjemce", "zprava pro prijemce");
  const iPozn = najdi("poznámka", "poznamka");
  const iTyp = najdi("typ");
  const iVs = najdi("vs", "variabilní", "variabilni");
  // „ID operace" má len export Výpis z účtu — a je to jediná vec, ktorá
  // odlíši dve rovnaké platby v ten istý deň. V júni 2026 boli tri dvojice
  // „Jerry vyplata −1000" na rovnaký dátum; bez ID sa z každej dvojice
  // naimportuje jedna a 3 000 Kč výplat ticho zmizne.
  const iId = najdi("id operace", "id operácie");

  if (iDatum < 0 || iSuma < 0) {
    return { ok: false, chyba: "Hlavičku som našiel, ale nie stĺpce s dátumom a sumou.", ukazka: [riadky[iHlavicka]] };
  }

  const out: FioRiadok[] = [];
  for (const r of riadky.slice(iHlavicka + 1)) {
    const c = rozdel(r, sep);
    const datum = fioDatum(c[iDatum] || "");
    const suma = fioSuma(c[iSuma] || "");
    if (!datum || !suma) continue;
    const sprava = iSprava >= 0 ? c[iSprava] || "" : "";
    const pozn = iPozn >= 0 ? c[iPozn] || "" : "";
    // Zpráva a Poznámka bývajú identické — zdvojený text nič nepridá.
    const popis = [sprava, pozn === sprava ? "" : pozn, iVs >= 0 ? c[iVs] : ""].filter(Boolean).join(" · ");
    const typ = (iTyp >= 0 ? c[iTyp] : "") || "";
    const rezerva = iProti >= 0 && jeUcetRezervy(c[iProti]);
    const protistrana = rezerva ? REZERVA_PROTISTRANA : protistranaZPopisu(popis) || (iProti >= 0 ? c[iProti] : "") || "";
    out.push({
      id: iId >= 0 ? (c[iId] || "").trim() : "",
      datum, suma, protistrana, poznamka: popis.slice(0, 200), typ,
      kategoria: rezerva ? REZERVA_FIRMY : iProti >= 0 && jeVkladMojejRezervy(c[iProti], suma) ? VYPLATY_JERRY
        : suma < 0 ? odhadniKategoriu(`${protistrana} ${popis} ${typ}`, pravidla) : "",
    });
  }

  // Text z internetbankingu má tiež slová „Datum" a „Částka" v jednom riadku,
  // takže sem spadne — ale rozdeliť sa nedá, lebo stĺpce neexistujú. Vtedy to
  // nie je chyba súboru, len zle uhádnutý režim.
  if (!out.length) return parseFioText(text, pravidla);
  // Celý text, nie len blok pred prvou hlavičkou — pri viacerých nahratých
  // výpisoch sú ďalšie hlavičky uprostred.
  return { ok: true, riadky: ocislujDuplicity(out), hlavicka, kontrola: kontrolneSucty(riadky) };
}


// ── Textová podoba z internetbankingu ────────────────────────────────────────
// Nemá hlavičku ani stĺpce; pri kopírovaní z PDF sa navyše riadky zalamujú
// uprostred vety a popis sa opakuje dvakrát. Jediná spoľahlivá kotva je dvojica
// DÁTUM + SUMA + "CZK"; všetko medzi dvoma takými kotvami je popis jedného
// pohybu. Vyzerá to hrubo, ale na skutočnom júnovom výpise to našlo všetkých
// 73 pohybov a súčet sedel.
const POHYB = /(\d{1,2}\.\d{1,2}\.\d{4})\s*(-?[\d\s\u00a0\u202f]+,\d{2})\s*CZK/g;


function parseFioText(text: string, pravidla: { vzor: string; kategoria: string }[]): FioParse {
  const kotvy = [...text.matchAll(POHYB)];
  if (!kotvy.length) {
    return {
      ok: false,
      chyba: "Nenašiel som ani hlavičku CSV, ani riadky v tvare 30.06.2026 -604,12 CZK. Skús export Výpis pohybů v CSV alebo skopíruj pohyby z internetbankingu.",
      ukazka: text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 6),
    };
  }

  const out: FioRiadok[] = [];
  for (let i = 0; i < kotvy.length; i++) {
    const k = kotvy[i];
    const koniec = i + 1 < kotvy.length ? kotvy[i + 1].index ?? text.length : text.length;
    let popis = text.slice((k.index ?? 0) + k[0].length, koniec);
    // Meno vlastného účtu je v každom riadku a nič nehovorí.
    popis = popis.replace(/ProSapiens\s*Biomechanic\s*\([^)]*\)/gi, " ");
    popis = popis.replace(/\s+/g, " ").trim();
    // Popis je v exporte zdvojený ("Zpráva pro příjemce" = "Poznámka").
    const pol = Math.floor(popis.length / 2);
    if (popis.length > 24 && popis.slice(0, pol).trim() === popis.slice(pol).trim()) popis = popis.slice(0, pol).trim();

    const datum = fioDatum(k[1]);
    const suma = fioSuma(k[2]);
    if (!datum || !suma) continue;
    const protistrana = protistranaZPopisu(popis);
    out.push({
      id: "", // textový výpis ID operácie nenesie
      datum, suma, protistrana,
      poznamka: popis.slice(0, 200),
      typ: "",
      kategoria: suma < 0 ? odhadniKategoriu(`${protistrana} ${popis}`, pravidla) : "",
    });
  }
  if (!out.length) return { ok: false, chyba: "Kotvy som našiel, ale nedal sa z nich prečítať dátum ani suma.", ukazka: [] };
  return { ok: true, riadky: ocislujDuplicity(out), hlavicka: ["textový výpis z internetbankingu"] };
}
