import { describe, expect, it, test } from "bun:test";

import {
  deriveAnomalies,
  stavPolozkyRegistra,
  cenaZaSedenie,
  doPlnehoMesiaca,
  kotvaDat,
  menoKluc,
  najdiKlienta,
  ziskavanieKlientov,
  rodinaZKluca,
  predictCash,
  deriveClients,
  deriveRegister,
  maTermin,
  nastavObjednaneZKalendara,
  nezapisaneDoRegistra,
  patriTrenerovi,
  periodInfo,
  vytazenieSpolu,
  pocetUvodnych,
  zaverZodpovedanyTreningom,
} from "./compute";
import { EMPTY_DATA } from "./types";
import type { Lead } from "./types";
import type { PSBData, PaymentRow, SessionRow } from "./types";

/**
 * TESTY SÚ ZÁPISOM CHÝB, KTORÉ NÁS UŽ STÁLI ČAS.
 *
 * Nie sú tu preto, aby bolo pokrytie — sú tu preto, že každý jeden z nich
 * zodpovedá konkrétnemu nálezu z augusta 2026, keď sa zlé číslo objavilo na
 * obrazovke a Jerry ho musel nájsť očami. Typecheck ani build ani jednu z tých
 * chýb nechytili; všetky boli „kód sa preložil, len počítal inú vec".
 *
 * Preto sa testuje ARITMETIKA A PRAVIDLÁ, nie React. Komponenty sa overujú
 * preklikom na nasadenej verzii (to je vec, ktorú test nenahradí), ale
 * výpočet, ktorý sa dotýka koruny, má mať zápis, čo je správne.
 *
 * Spustenie: `bun test` v priečinku app/.
 */

// ── pomocníci na stavbu vzoriek ──────────────────────────────────────────────
const sedenie = (client: string, date: string, price: number, extra: Partial<SessionRow> = {}): SessionRow => ({
  date,
  time: "10:00",
  client,
  sessionTrainer: "Jerry",
  sessionName: "OFFLINE",
  sessionType: "OFFLINE",
  duration: 60,
  price,
  ...extra,
});

const platba = (client: string, date: string, amount: number, method = "bank"): PaymentRow => ({
  date,
  client,
  amount,
  method,
});

const data = (s: SessionRow[], p: PaymentRow[] = []): PSBData => ({ ...EMPTY_DATA, sessions: s, payments: p });

// ── Ø cena za sedenie ────────────────────────────────────────────────────────
describe("cenaZaSedenie", () => {
  // Nález 11. 8.: appka ju rátala štyrmi spôsobmi a ukazovala 1046 / 844 /
  // 1015 / 844. Príčina: 19,4 % sedení má v PTminderi cenu 0, lebo platba visí
  // na balíčku. Jediná definícia, čo o tú pätinu nepríde, sú PRIJATÉ PENIAZE
  // delené SEDENIAMI.
  test("ráta z prijatých peňazí, nie z ceny zapísanej pri sedení", () => {
    const d = data(
      [sedenie("Anna", "2026-01-05", 0), sedenie("Anna", "2026-01-12", 0)],
      [platba("Anna", "2026-01-02", 12000)],
    );
    // Dve sedenia kryté balíčkom (cena 0) + jedna platba 12 000 = 6 000 / sedenie.
    // Priemer z ceny pri sedení by dal 0 — a presne to bola tá chyba.
    expect(cenaZaSedenie(d, () => true).czk).toBe(6000);
  });

  test("váži sa súčtami, nie priemerom mesačných pomerov", () => {
    // Mesiac s jedným sedením a mesiac so stovkou nesmú vážiť rovnako.
    const s: SessionRow[] = [sedenie("A", "2026-01-10", 0)];
    for (let i = 1; i <= 99; i++) s.push(sedenie("B", `2026-02-${String((i % 28) + 1).padStart(2, "0")}`, 0));
    const d = data(s, [platba("A", "2026-01-10", 10000), platba("B", "2026-02-10", 99000)]);
    // Vážene: 109 000 / 100 = 1 090. Nevážene by to bolo (10 000 + 1 000) / 2 = 5 500.
    expect(Math.round(cenaZaSedenie(d, () => true).czk)).toBe(1090);
  });

  test("okno filtruje sedenia aj platby rovnako", () => {
    const d = data(
      [sedenie("A", "2025-12-10", 0), sedenie("A", "2026-01-10", 0)],
      [platba("A", "2025-12-01", 5000), platba("A", "2026-01-01", 3000)],
    );
    expect(cenaZaSedenie(d, (mk) => mk.startsWith("2026")).czk).toBe(3000);
    expect(cenaZaSedenie(d, (mk) => mk.startsWith("2025")).czk).toBe(5000);
  });

  test("platba bez klienta je súhrnný riadok reportu, nie tržba", () => {
    // monthlyFinance to ignoruje rovnako — inak by súčtový riadok z PTmindera
    // zdvojnásobil tržby.
    const d = data([sedenie("A", "2026-01-10", 0)], [platba("A", "2026-01-01", 1000), platba("", "2026-01-31", 999999)]);
    expect(cenaZaSedenie(d, () => true).czk).toBe(1000);
  });

  test("bez sedení nedelí nulou", () => {
    expect(cenaZaSedenie(data([], [platba("A", "2026-01-01", 5000)]), () => true).czk).toBe(0);
  });

  test("obmedzenie na skupinu klientov berie ich sedenia aj ich platby", () => {
    const d = data(
      [sedenie("Anna", "2026-01-05", 0), sedenie("Bob", "2026-01-06", 0)],
      [platba("Anna", "2026-01-02", 4000), platba("Bob", "2026-01-02", 10000)],
    );
    expect(cenaZaSedenie(d, () => true, new Set(["anna"])).czk).toBe(4000);
  });
});

// ── párovanie mien medzi dvoma zápismi ───────────────────────────────────────
describe("najdiKlienta", () => {
  // Nález 11. 8.: „Matěj Procházka" v BTC knihe a dopytoch vs „Matej
  // Prochadzka" v PTminderi. Prežilo to normName (dz vs z) a konverzia dopytov
  // toho človeka nevidela.
  const klienti = ["Matej Prochadzka", "Lucie Kafkova", "Anna Kadličkova"];

  test("presná zhoda vyhráva", () => {
    expect(najdiKlienta(klienti, "Anna Kadličkova")).toBe("Anna Kadličkova");
  });

  test("zhoda bez diakritiky", () => {
    expect(najdiKlienta(klienti, "anna kadlickova")).toBe("Anna Kadličkova");
  });

  test("fuzzy prežije iný prepis priezviska", () => {
    expect(najdiKlienta(klienti, "Matěj Procházka")).toBe("Matej Prochadzka");
    expect(najdiKlienta(klienti, "Lucia Kafková")).toBe("Lucie Kafkova");
  });

  test("presná zhoda vyhráva aj vtedy, keď je kľúč nejednoznačný", () => {
    // Pozor na poradie: „Jan Novák" je po odstránení diakritiky PRESNE
    // „Jan Novak", takže sa nájde hneď a fuzzy sa vôbec nespustí — hoci kľúč
    // zdieľa s Janou Novakovou. (Prvá verzia tohto testu čakala null a bola
    // to chyba v teste, nie v kóde.)
    const dvaja = ["Jan Novak", "Jana Novakova"];
    expect(menoKluc("Jan Novak")).toBe(menoKluc("Jana Novakova"));
    expect(najdiKlienta(dvaja, "Jan Novák")).toBe("Jan Novak");
  });

  test("pri KOLÍZII bez presnej zhody radšej nič — falošná zhoda je horšia než diera", () => {
    // Podľa výsledku sa zapisuje zdroj do overrides; označkovať cudzieho
    // klienta je horšie než nechať pole prázdne.
    const dvaja = ["Jan Novak", "Jana Novakova"];
    expect(najdiKlienta(dvaja, "Jano Novakovic")).toBeNull();
  });

  test("prázdne meno nikoho nenájde", () => {
    expect(najdiKlienta(klienti, "")).toBeNull();
  });

  test("neznáme meno nikoho nenájde", () => {
    expect(najdiKlienta(klienti, "Karel Zeman")).toBeNull();
  });
});

// ── kotva dát: rozrobený mesiac nie je hotový mesiac ──────────────────────────
describe("kotvaDat", () => {
  // Rodina chýb, čo sa vracala trikrát: zisk 34 155 Kč z desiatich dní augusta,
  // Zdravie firmy priemerujúce rozrobený mesiac, break-even −11k z dvoch
  // dobropisov. Kód, ktorý predpokladá, že dáta siahajú tam, kam kalendár.
  test("neúplný mesiac sa neráta ako plný", () => {
    const k = kotvaDat({ sessions: [{ date: "2026-08-11T00:00:00.000Z" }] });
    expect(k.mesiac).toBe("2026-08");
    expect(k.ciastocny).toBe(true);
    expect(k.plny).toBe("2026-07");
  });

  test("dáta do posledného dňa mesiaca = mesiac je plný", () => {
    const k = kotvaDat({ sessions: [{ date: "2026-07-31T00:00:00.000Z" }] });
    expect(k.ciastocny).toBe(false);
    expect(k.plny).toBe("2026-07");
  });

  test("prelom roka ide na december", () => {
    const k = kotvaDat({ sessions: [{ date: "2026-01-05T00:00:00.000Z" }] });
    expect(k.plny).toBe("2025-12");
  });

  test("kotvu posúva aj platba, nielen sedenie", () => {
    const k = kotvaDat({
      sessions: [{ date: "2026-06-30T00:00:00.000Z" }],
      payments: [{ date: "2026-07-31T00:00:00.000Z" }],
    });
    expect(k.plny).toBe("2026-07");
  });

  test("bez dát nehádže, len povie že nevie", () => {
    expect(kotvaDat({ sessions: [] }).plny).toBe("");
  });

  test("doPlnehoMesiaca odreže rozrobený mesiac", () => {
    const k = kotvaDat({ sessions: [{ date: "2026-08-11T00:00:00.000Z" }] });
    const rows = [{ m: "2026-06" }, { m: "2026-07" }, { m: "2026-08" }];
    expect(doPlnehoMesiaca(rows, k, (r) => r.m).map((r) => r.m)).toEqual(["2026-06", "2026-07"]);
  });
});

// ── rodina upozornenia (tlačidlo „Nehlásiť") ─────────────────────────────────
describe("rodinaZKluca", () => {
  // „Nehlásiť" musí umlčať DRUH upozornenia, nie jeden jeho výskyt — inak bola
  // tá istá vec zajtra späť a tlačidlo vyzeralo, že nefunguje.
  test("dátum aj holé číslo vypadnú z kľúča", () => {
    expect(rodinaZKluca("odmlcany|2026-08-09|Jan Kral")).toBe("odmlcany|Jan Kral");
    expect(rodinaZKluca("balicek|3|Anna")).toBe("balicek|Anna");
  });

  test("kľúč bez dátumu zostáva sám sebou", () => {
    expect(rodinaZKluca("chyba-najom")).toBe("chyba-najom");
  });

  test("kľúč zložený len z dátumu sa nezmaže na prázdno", () => {
    // Prázdna rodina by umlčala všetko — radšej nech je kľúčom sám seba.
    expect(rodinaZKluca("2026-08-09")).toBe("2026-08-09");
  });
});

// ── Deravé vedro ─────────────────────────────────────────────────────────────
//
// Jerryho námietka z 11. 8.: „18 potrebujem teraz, ale skutočne potrebujem 30."
// Voľné miesta sú statické číslo, klientela je prietok — kým zapĺňaš, tečie.
//
// Toky (príchod/odchod) sem prídu ZVONKU z `tokyKlientov`. Prvá verzia si ich
// rátala po svojom a dashboard hneď ukazoval dve rôzne čísla pre tú istú vec:
// dlaždica „+0,4 / mes." a karta pod ňou „+0,75". Testuje sa preto projekcia,
// nie meranie tokov.
describe("ziskavanieKlientov", () => {
  const toky = (prisloMes: number, odisloMes: number) => ({ prisloMes, odisloMes, aktivnych: 60 });

  test("treba získať VIAC než je voľných miest — to je celý zmysel", () => {
    const z = ziskavanieKlientov(toky(2.6, 1.8), 18);
    expect(z.trebaZiskat(6)).toBe(29);   // 18 + 1,8 × 6 = 28,8
    expect(z.trebaZiskat(12)).toBe(40);  // 18 + 21,6 = 39,6
  });

  test("bez odchodu je potrebné číslo presne počet voľných miest", () => {
    const z = ziskavanieKlientov(toky(2.6, 0), 18);
    expect(z.trebaZiskat(6)).toBe(18);
    expect(z.trebaZiskat(12)).toBe(18);
  });

  test("horizont nula = koľko chýba dnes", () => {
    expect(ziskavanieKlientov(toky(2.6, 1.8), 18).trebaZiskat(0)).toBe(18);
  });

  test("čas na zaplnenie ráta z ČISTÉHO prírastku, nie z príchodu", () => {
    const z = ziskavanieKlientov(toky(2.6, 1.8), 18);
    expect(z.cistyMes).toBeCloseTo(0.8, 2);
    // 18 / 0,8 = 22,5 → 23 mesiacov. Z príchodu 2,6 by vyšlo 7 a bola by to lož.
    expect(z.mesiacovNaZaplnenie).toBe(23);
  });

  test("pri nulovom alebo zápornom prírastku sa nezaplní nikdy", () => {
    expect(ziskavanieKlientov(toky(1.8, 1.8), 18).mesiacovNaZaplnenie).toBeNull();
    expect(ziskavanieKlientov(toky(1.0, 1.8), 18).mesiacovNaZaplnenie).toBeNull();
  });
});

// ── Návrat po pauze nie je nový klient ───────────────────────────────────────
//
// Kateřina Stoklásková: úvodný 14. 11. 2022, vrátila sa 19. 2. 2026. Dáta
// z PTmindera siahajú do januára 2025, takže ju appka videla ako nového
// klienta. V bežných číslach je to jedno — ale od septembra 2026 sa podľa
// počtu nových klientov meria, čo priniesla reklama, a návrat po pauze
// reklama nepriniesla.
describe("ziskavanieKlientov — vrátenie sa neráta ako príchod", () => {
  test("príchod je o jedného nižší, keď je klient označený ako návrat", () => {
    const beznavratu = ziskavanieKlientov({ prisloMes: 2, odisloMes: 1, aktivnych: 50 }, 10);
    const snavratom = ziskavanieKlientov({ prisloMes: 1.92, odisloMes: 1, aktivnych: 50 }, 10);
    expect(beznavratu.cistyMes).toBeGreaterThan(snavratom.cistyMes);
    // A hlavne: potrebné získanie sa tým NEZMENŠÍ — voľné miesta ostávajú.
    expect(snavratom.trebaZiskat(6)).toBe(beznavratu.trebaZiskat(6));
  });
});

/**
 * Odhad očakávaných tržieb — dva nálezy z 13. 8. 2026.
 *
 * Jerry klikol na „Tržby tento mesiac · Očakávané" a v zozname pätnástich ľudí
 * našiel jedného, kto tam nepatril, a nenašiel jedného, kto tam patriť mal.
 */
describe("predictCash", () => {
  const sedenie = (client: string, date: string, sessionType: SessionRow["sessionType"], price = 1150): SessionRow =>
    ({ date, time: "09:00", client, sessionTrainer: "Jerry", sessionName: "Tréning", sessionType, duration: 60, price });
  const platba = (client: string, date: string, amount: number): PaymentRow =>
    ({ date, client, amount, method: "bank" });
  const pred = (d: Partial<PSBData>) => {
    const data: PSBData = { ...EMPTY_DATA, ...d };
    return predictCash(data, deriveClients(data), 3);
  };
  const dniDozadu = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  /**
   * Horizont predpovede sa odvíja od POSLEDNEJ platby v dátach. Vzorka, kde je
   * najnovšia platba spred pol roka, by mala celé okno v minulosti a nikto by
   * do nej nespadol — preto do každej pribudne jedna dnešná platba.
   */
  const dnesnaPlatba = [platba("Kotva", dniDozadu(0), 9200)];
  const kotvaSedenia = Array.from({ length: 8 }, (_, i) => sedenie("Kotva", dniDozadu(56 - i * 7), "OFFLINE"));

  test("kto bol len na úvodnom, medzi očakávanými platbami nie je", () => {
    // Roman Pavlík: úvodný 5. 8., jedno sedenie, jedna platba 1 100 Kč za ten
    // úvodný. Stará podmienka ho pustila ďalej, lebo vylučovala malú platbu
    // len vtedy, keď ich bolo VIAC než jedna.
    const v = pred({
      sessions: [sedenie("Roman", dniDozadu(8), "UVODNE", 1100), ...kotvaSedenia],
      payments: [platba("Roman", dniDozadu(8), 1100), ...dnesnaPlatba],
    });
    expect(v.perClient.some((x) => x.name === "Roman")).toBe(false);
  });

  test("kto po úvodnom pokračoval, medzi očakávanými zostáva", () => {
    const v = pred({
      sessions: [
        sedenie("Petra", dniDozadu(70), "UVODNE"),
        ...Array.from({ length: 8 }, (_, i) => sedenie("Petra", dniDozadu(60 - i * 7), "OFFLINE")),
        ...kotvaSedenia,
      ],
      payments: [platba("Petra", dniDozadu(70), 9200), ...dnesnaPlatba],
    });
    expect(v.perClient.some((x) => x.name === "Petra")).toBe(true);
  });

  test("nulový zostatok pri starej platbe znamená obnovu TERAZ, nie o dva mesiace", () => {
    // Panagiotis Tsiolis: zaplatil v novembri, odvtedy odchodil všetko, export
    // hlási nula hodín — a model ho aj tak posielal na obnovu až do októbra,
    // lebo si z ceny balíčka dopočítal zostatok, ktorý už neexistuje.
    const v = pred({
      sessions: [
        ...Array.from({ length: 6 }, (_, i) => sedenie("Panagiotis", dniDozadu(45 - i * 7), "OFFLINE", 0)),
        ...kotvaSedenia,
      ],
      payments: [platba("Panagiotis", dniDozadu(260), 20550), ...dnesnaPlatba],
    });
    const x = v.perClient.find((p) => p.name === "Panagiotis");
    expect(x).toBeDefined();
    expect(x!.tyzdnov).toBeLessThan(1);
  });

  test("klient na dohodnutej pauze sa do odhadu neráta", () => {
    // Dan Kouřil ide 14. 8. na operáciu, Martin Špok príde až v septembri.
    // Obaja to majú napísané v denníku — a odhad s ich peniazmi aj tak počítal,
    // lebo pauzu nikto nezapol a predpoveď ju ani nepozerala.
    const zaklad = {
      sessions: [
        ...Array.from({ length: 8 }, (_, i) => sedenie("Dan", dniDozadu(60 - i * 7), "OFFLINE")),
        ...kotvaSedenia,
      ],
      payments: [platba("Dan", dniDozadu(70), 9200), ...dnesnaPlatba],
    };
    expect(pred(zaklad).perClient.some((x) => x.name === "Dan")).toBe(true);

    const naPauze = pred({
      ...zaklad,
      clientOverrides: { Dan: { status: `Pauza|${new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10)}` } },
    });
    expect(naPauze.perClient.some((x) => x.name === "Dan")).toBe(false);
  });

  test("po skončení pauzy sa počíta ďalej", () => {
    const v = pred({
      sessions: [
        ...Array.from({ length: 8 }, (_, i) => sedenie("Dan", dniDozadu(60 - i * 7), "OFFLINE")),
        ...kotvaSedenia,
      ],
      payments: [platba("Dan", dniDozadu(70), 9200), ...dnesnaPlatba],
      clientOverrides: { Dan: { status: `Pauza|${dniDozadu(5)}` } },
    });
    expect(v.perClient.some((x) => x.name === "Dan")).toBe(true);
  });

  test("kto má obnovu ešte tento mesiac, v zozname JE", () => {
    // Graf mesiacov zámerne začína budúcim mesiacom. Zoznam ľudí sa z neho
    // plnil, takže obnova splatná dnes nemala kam spadnúť — a dashboard sa
    // pritom pýtal práve na tento mesiac.
    const v = pred({
      sessions: [
        ...Array.from({ length: 6 }, (_, i) => sedenie("Panagiotis", dniDozadu(45 - i * 7), "OFFLINE", 0)),
        ...kotvaSedenia,
      ],
      payments: [platba("Panagiotis", dniDozadu(260), 20550), ...dnesnaPlatba],
    });
    const teraz = new Date().toISOString().slice(0, 7);
    expect(v.perClient.find((x) => x.name === "Panagiotis")?.kedy).toBe(teraz);
    // Graf sa nemení: mesiace v ňom začínajú až za aktuálnym.
    expect(v.months.every((m) => m.month > teraz)).toBe(true);
  });
});

/**
 * Dopyt s dohodnutým termínom nie je stratený dopyt.
 *
 * Jerry, 14. 8.: „a ak majú dohodnutý úvodný tréning, mám ich tiež vymazať?"
 * Appka sa nesmie spoliehať, že si to bude pamätať — filter „len nevyriešené"
 * inak láka uzavrieť človeka, ktorý príde zajtra.
 */
describe("maTermin", () => {
  test("bez kalendára nikto termín nemá", () => {
    nastavObjednaneZKalendara({});
    expect(maTermin("Jana Antonická")).toBe(false);
  });

  test("kto je v kalendári, termín má", () => {
    nastavObjednaneZKalendara({ "Jana Antonická": 1 });
    expect(maTermin("Jana Antonická")).toBe(true);
  });

  test("diakritika ani preklep termín nestratia", () => {
    // Dopyt sa píše z hlavy, kalendár nesie meno z Google — rozchádzajú sa bežne.
    nastavObjednaneZKalendara({ "Jana Antonická": 1 });
    expect(maTermin("jana antonicka")).toBe(true);
  });

  test("prázdne meno nespáruje kohokoľvek", () => {
    nastavObjednaneZKalendara({ "Jana Antonická": 1 });
    expect(maTermin("  ")).toBe(false);
  });
});

/**
 * Nezapísané veci na jednom mieste.
 *
 * Jerry, 14. 8.: zápisy sú rozsypané po troch obrazovkách a dashboard o nich
 * mlčí. Dopyty patria Terezke — prvý kontakt je jej práca.
 */
describe("nezapisaneDoRegistra", () => {
  const dopyt = (name: string, date: string, dovod = "", status: Lead["status"] = "novy") =>
    ({ id: `l-${name}`, name, date, dovod, status, odpovedaneAt: "", createdAt: `${date}T09:00:00.000Z`, druh: "dopyt" as const });
  const DNES = "2027-08-14";

  test("dopyty bez dôvodu idú Terezke, nie obom", () => {
    nastavObjednaneZKalendara({});
    const v = nezapisaneDoRegistra({
      leads: [dopyt("Jana Antonická", "2027-07-27"), dopyt("Karolína Frk", "2027-02-07")],
      menaKlientov: [], zmeny: [], dnes: DNES,
    });
    const d = v.find((x) => x.key === "dopyt|nevyriesene")!;
    expect(d.trener).toBe("Terezka");
    expect(d.title).toContain("(2)");
    expect(d.detail).toContain("Karolína Frk");   // najstarší
  });

  test("kto sa stal klientom alebo má termín, sa nepočíta", () => {
    nastavObjednaneZKalendara({ "Terezie Pehalová": 1 });
    const v = nezapisaneDoRegistra({
      leads: [
        dopyt("Lucie Podolová", "2027-08-04"),      // klient
        dopyt("Terezie Pehalová", "2027-07-27"),    // má termín
        dopyt("Jana Antonická", "2027-07-27"),      // naozaj otvorený
      ],
      menaKlientov: ["Lucie Podolova"],             // bez diakritiky, ako v PTminderi
      zmeny: [], dnes: DNES,
    });
    expect(v.find((x) => x.key === "dopyt|nevyriesene")!.title).toContain("(1)");
  });

  test("vyplnený dôvod položku zavrie", () => {
    nastavObjednaneZKalendara({});
    const v = nezapisaneDoRegistra({
      leads: [dopyt("Jana Antonická", "2027-07-27", "nezdvíhala telefón")],
      menaKlientov: [], zmeny: [], dnes: DNES,
    });
    expect(v.some((x) => x.key === "dopyt|nevyriesene")).toBe(false);
  });

  test("zmeny v kalendári sa delia podľa trénera", () => {
    const v = nezapisaneDoRegistra({
      leads: [], menaKlientov: [], dnes: DNES,
      zmeny: [
        { druh: "zrusene", trener: "Terezka" },
        { druh: "pridane", trener: "Terezka" },
        { druh: "pridane", trener: "Terezka" },
        { druh: "zrusene", trener: "Jerry" },
      ],
    });
    const t = v.find((x) => x.key === "kalendar|zmeny|Terezka")!;
    const j = v.find((x) => x.key === "kalendar|zmeny|Jerry")!;
    expect(t.trener).toBe("Terezka");
    expect(t.title).toContain("(3)");
    expect(t.detail).toContain("2× pridané");
    expect(j.title).toContain("(1)");
  });

  test("zmena bez trénera zostáva obom", () => {
    const v = nezapisaneDoRegistra({
      leads: [], menaKlientov: [], dnes: DNES, zmeny: [{ druh: "zrusene", trener: "" }],
    });
    expect(v[0].trener).toBeUndefined();
  });

  test("keď nie je čo zapísať, register sa nezaťaží", () => {
    expect(nezapisaneDoRegistra({ leads: [], menaKlientov: [], zmeny: [], dnes: DNES })).toEqual([]);
  });
});

describe("patriTrenerovi — priame priradenie", () => {
  const bez = {} as Record<string, { primaryTrainer: string }>;

  test("položka s trénerom patrí len jemu", () => {
    const r = { category: "Zápis" as const, title: "Dopyty", trener: "Terezka" };
    expect(patriTrenerovi(r, bez, "Terezka")).toBe(true);
    expect(patriTrenerovi(r, bez, "Jerry")).toBe(false);
  });

  test("pri pohlade na oboch trenerov sa nefiltruje nic", () => {
    const r = { category: "Zápis" as const, title: "Dopyty", trener: "Terezka" };
    expect(patriTrenerovi(r, bez, "all")).toBe(true);
  });

  test("bez trénera rozhoduje klient, ako doteraz", () => {
    const clients = { "Eva Doležalova": { primaryTrainer: "Jerry" } };
    const r = { category: "Anomália" as const, title: "x", client: "Eva Doležalova" };
    expect(patriTrenerovi(r, clients, "Jerry")).toBe(true);
    expect(patriTrenerovi(r, clients, "Terezka")).toBe(false);
  });
});

describe("dohodnutý úvodný sa nerieši otázkou prečo", () => {
  const DNES2 = "2027-08-14";
  const d = (name: string, date: string, status: Lead["status"]) =>
    ({ id: `l-${name}`, name, date, dovod: "", status, odpovedaneAt: "", createdAt: `${date}T09:00:00.000Z`, druh: "dopyt" as const });

  test("čerstvo dohodnutý dopyt v zozname nie je — ešte sa rieši", () => {
    nastavObjednaneZKalendara({});
    const v = nezapisaneDoRegistra({
      leads: [d("Terezie Pehalová", "2027-08-01", "dohodnuty")],
      menaKlientov: [], zmeny: [], dnes: DNES2,
    });
    expect(v.some((x) => x.key === "dopyt|nevyriesene")).toBe(false);
  });

  test("dohodnutý spred mesiacov je strata so zabudnutým stavom", () => {
    // Jaromír čanda: dohodnutý 10. 3., nikdy neprišiel. Stav hovorí o budúcnosti,
    // ktorá už bola — a to je práve to, čo treba zapísať.
    nastavObjednaneZKalendara({});
    const v = nezapisaneDoRegistra({
      leads: [d("Jaromír čanda", "2027-03-10", "dohodnuty")],
      menaKlientov: [], zmeny: [], dnes: DNES2,
    });
    expect(v.find((x) => x.key === "dopyt|nevyriesene")!.title).toContain("(1)");
  });

  test("nový dopyt sa počíta bez ohľadu na vek", () => {
    nastavObjednaneZKalendara({});
    const v = nezapisaneDoRegistra({
      leads: [d("Karolína Frk", "2027-08-13", "novy")],
      menaKlientov: [], zmeny: [], dnes: DNES2,
    });
    expect(v.find((x) => x.key === "dopyt|nevyriesene")!.title).toContain("(1)");
  });
});

describe("staré dopyty sa na dôvod nepýtajú (Jerry, 6. 10. 2026)", () => {
  test("dopyt spred DOVOD_DOPYTU_OD v registri nesvieti, nový áno", () => {
    nastavObjednaneZKalendara({});
    const d = (name: string, date: string) =>
      ({ id: `l-${name}`, name, date, dovod: "", status: "novy" as const, odpovedaneAt: "", createdAt: `${date}T09:00:00.000Z`, druh: "dopyt" as const });
    const v = nezapisaneDoRegistra({
      leads: [d("Starý Dopyt", "2026-10-05"), d("Nový Dopyt", "2026-10-06")],
      menaKlientov: [], zmeny: [], dnes: "2026-10-20",
    });
    const p = v.find((x) => x.key === "dopyt|nevyriesene")!;
    expect(p.title).toContain("(1)");
    expect(p.detail).toContain("Nový Dopyt");
  });
});

describe("prebiehajúci týždeň má riadok aj bez sedení", () => {
  test("periodInfo dá tomu istému týždňu ten istý kľúč", () => {
    // Riadok pre prázdny týždeň sa páruje na existujúci podľa `label` —
    // keby sa kľúč rozišiel, vznikol by týždeň dvakrát.
    const a = periodInfo("2026-08-10T08:00:00.000Z", "week");
    const b = periodInfo("2026-08-14T19:00:00.000Z", "week");
    expect(a.label).toBe(b.label);
  });

  test("iný týždeň má iný kľúč", () => {
    const a = periodInfo("2026-08-10T08:00:00.000Z", "week");
    const c = periodInfo("2026-08-17T08:00:00.000Z", "week");
    expect(a.label).not.toBe(c.label);
  });
});

describe("vytazenieSpolu — jedno číslo pre celé štúdio", () => {
  // Revízia 18. 8. 2026: dlaždica rátala priemer utilizácií, karta Kapacita
  // dvojitý strop nad súčtom a Jarvis to isté s inou konštantou. Tri čísla
  // na tú istú otázku; priemer(max(...)) sa nerovná max(súčet).
  const t = (recentWeekly: number, busyWeekly: number) => ({ recentWeekly, busyWeekly });

  it("ideál oboch trénerov je 100 %", () => {
    expect(vytazenieSpolu([t(29, 29), t(29, 29)])).toBe(100);
  });

  it("rozhoduje ten strop, ktorý sa naplní skôr", () => {
    // Typický týždeň je nízko, ale rušné týždne už narážajú na 34 h.
    expect(vytazenieSpolu([t(20, 34), t(20, 34)])).toBe(100);
    // Opačne: rušné týždne pokojné, typický už na ideáli.
    expect(vytazenieSpolu([t(29, 29), t(29, 29)])).toBe(100);
  });

  it("nerovnomerné zaťaženie sa počíta zo SÚČTU, nie ako priemer percent", () => {
    // Jerry 40 h, Terezka 10 h: priemer utilizácií by tvrdil niečo iné než
    // spoločný strop 58 h. Spolu je to 50 h zo 58 → 86 %.
    expect(vytazenieSpolu([t(40, 40), t(10, 10)])).toBe(86);
  });

  it("prázdna kapacita nevracia nulu, ale nič", () => {
    expect(vytazenieSpolu([])).toBe(null);
  });

  it("zvládne aj jedného trénera — strop je jeho vlastný", () => {
    expect(vytazenieSpolu([t(29, 29)])).toBe(100);
  });
});

// ── pocetUvodnych ────────────────────────────────────────────────────────────
describe("pocetUvodnych — jedna definícia počtu ľudí na úvodnom", () => {
  // Revízia 19. 8. 2026: tri obrazovky, tri zápisy (sedenia / mená /
  // meno+dátum). Na ostrých dátach 62 = 62 = 62, ale stačí jeden človek,
  // ktorý príde na úvodný druhýkrát, a čísla sa rozídu. Lievik meria ĽUDÍ.
  test("ten istý človek na úvodnom dvakrát je v lieviku raz", () => {
    expect(pocetUvodnych([
      { client: "Anna", sessionType: "UVODNE" },
      { client: "Anna", sessionType: "UVODNE" },
      { client: "Boris", sessionType: "UVODNE" },
    ])).toBe(2);
  });
  test("bežné tréningy sa nerátajú, aj keď je ich veľa", () => {
    expect(pocetUvodnych([
      { client: "Anna", sessionType: "OFFLINE" },
      { client: "Anna", sessionType: "ONLINE" },
    ])).toBe(0);
  });
  test("obdobie rieši volajúci — funkcia berie už vybraný zoznam", () => {
    expect(pocetUvodnych([])).toBe(0);
  });
});

describe("duch| sa nepýta, keď je odchod už vysvetlený pod strata|", () => {
  const zaklad = (ack: Record<string, { note?: string; ackedAt?: string }>) => {
    const data = {
      sessions: [], services: [], payments: [], packages: [],
      clientOverrides: {}, anomalyAck: ack as never, uploadLog: [], leads: [], zavery: [], vedomosti: [],
    } as never;
    const clients = {
      "Leonora Test": {
        name: "Leonora Test", status: "Aktívny", segment: "Stabilný",
        lastSession: "2026-06-01", packageRemaining: 0, packageTotal: 6,
      },
    } as never;
    return deriveAnomalies(data, clients);
  };
  // daysBetween(2026-06-01, dnes) je pri behu testu vždy > 30 — klientka mlčí mesiace.
  test("bez odpovede sa duch| pýta", () => {
    expect(zaklad({}).some((a) => a.key === "duch|Leonora Test")).toBe(true);
  });
  test("so zodpovedaným strata| sa duch| nepýta — vysvetlená vec nie je otázka", () => {
    expect(zaklad({ "strata|Leonora Test": { note: "finančné dôvody" } }).some((a) => a.key === "duch|Leonora Test")).toBe(false);
  });
});


describe("primárny tréner podľa nedávnych sedení", () => {
  const den = (posun: number) => new Date(Date.now() + posun * 86400000).toISOString().slice(0, 10);
  const ses = (client: string, trainer: string, date: string) => ({
    id: `${client}-${trainer}-${date}`, date, time: "10:00", client, sessionTrainer: trainer,
    sessionName: "x", sessionType: "1:1", durationMin: 60, price: 1000,
  });

  const postav = (sedenia: ReturnType<typeof ses>[]) =>
    deriveClients({
      sessions: sedenia, payments: [], packages: [], services: [], leads: [],
      clientOverrides: {}, anomalyAck: {},
    } as never);

  it("klient, ktorý prešiel k inému trénerovi, patrí tomu novému", () => {
    // Starý tréner má viac sedení celkovo, ale všetky dávno.
    const sedenia = [
      ...Array.from({ length: 20 }, (_, i) => ses("Klient", "Matyáš", den(-400 - i))),
      ...Array.from({ length: 5 }, (_, i) => ses("Klient", "Jerry", den(-10 - i))),
    ];
    expect(postav(sedenia)["Klient"].primaryTrainer).toBe("Jerry");
  });

  it("keď za pol roka nikto netrénoval, platí celoživotný pomer", () => {
    const sedenia = [
      ...Array.from({ length: 9 }, (_, i) => ses("Spiaci", "Terezka", den(-400 - i))),
      ...Array.from({ length: 2 }, (_, i) => ses("Spiaci", "Jerry", den(-500 - i))),
    ];
    expect(postav(sedenia)["Spiaci"].primaryTrainer).toBe("Terezka");
  });

  // Od 14. 9. 2026 Matyáš vlastných klientov nevedie (záskok, zaskok.ts).
  // Do vtedy tu bolo „9× Matyáš + 2× Jerry → Matyáš" — ostrý prípad Daniel
  // Karasek (23× Matyáš, 2× Jerry, neaktívny od 9/2025) teraz patrí Jerrymu.
  it("starý Matyášov klient s hodinami u zakladateľa patrí zakladateľovi", () => {
    const sedenia = [
      ...Array.from({ length: 9 }, (_, i) => ses("Spiaci", "Matyáš", den(-400 - i))),
      ...Array.from({ length: 2 }, (_, i) => ses("Spiaci", "Jerry", den(-500 - i))),
    ];
    expect(postav(sedenia)["Spiaci"].primaryTrainer).toBe("Jerry");
  });

  it("záskok za pol roka nemení vlastníka", () => {
    const sedenia = [
      ...Array.from({ length: 3 }, (_, i) => ses("Zaskok", "Jerry", den(-60 - i))),
      ...Array.from({ length: 6 }, (_, i) => ses("Zaskok", "Matyáš", den(-5 - i))),
    ];
    expect(postav(sedenia)["Zaskok"].primaryTrainer).toBe("Jerry");
  });

  it("jeden zástup nedávno neprebije toho, kto klienta vedie", () => {
    const sedenia = [
      ...Array.from({ length: 12 }, (_, i) => ses("Vedeny", "Terezka", den(-20 - i * 5))),
      ses("Vedeny", "Jerry", den(-3)),
    ];
    expect(postav(sedenia)["Vedeny"].primaryTrainer).toBe("Terezka");
  });
});

describe("vrátená pripomienka nesie predchádzajúcu odpoveď", () => {
  const ack = {
    "dnes|2026-08-23|Petra Rupova": { note: "odpoveď: poviem jej to dneska", ackedAt: "2026-08-23T11:00:00Z" },
    "dnes|2026-08-22|Petra Rupova": { note: "odpoveď: staršia", ackedAt: "2026-08-22T09:00:00Z" },
    "dnes|2026-08-23|Iny Klient": { note: "odpoveď: iného sa to netýka", ackedAt: "2026-08-23T12:00:00Z" },
  };

  it("nájde najnovšiu odpoveď z tej istej rodiny", () => {
    const s = stavPolozkyRegistra("dnes|2026-08-24|Petra Rupova", ack);
    expect(s.acked).toBe(false);
    expect(s.predchadzajuca?.text).toBe("odpoveď: poviem jej to dneska");
  });

  it("odpoveď o inom klientovi si nepožičia", () => {
    expect(stavPolozkyRegistra("dnes|2026-08-24|Tretia Osoba", ack).predchadzajuca).toBeUndefined();
  });

  it("odloženie nie je odpoveď", () => {
    const s = stavPolozkyRegistra("dnes|2026-08-24|X", {
      "dnes|2026-08-20|X": { note: "odlozene|2026-08-25|", ackedAt: "2026-08-20T10:00:00Z" },
    });
    expect(s.predchadzajuca).toBeUndefined();
  });

  it("na zodpovedanej položke sa predchádzajúca neukazuje — má vlastnú", () => {
    const s = stavPolozkyRegistra("dnes|2026-08-23|Petra Rupova", ack);
    expect(s.acked).toBe(true);
    expect(s.predchadzajuca).toBeUndefined();
  });

  it("umlčaná rodina prebíja aj toto", () => {
    const s = stavPolozkyRegistra("dnes|2026-08-24|Petra Rupova", {
      ...ack, "mute|dnes|Petra Rupova": { note: "nehlásiť tento druh" },
    });
    expect(s.acked).toBe(true);
    expect(s.predchadzajuca).toBeUndefined();
  });
});

describe("kto na notifikáciu odpovedal", () => {
  it("autora nesie zodpovedaná položka", () => {
    const s = stavPolozkyRegistra("x|1", { "x|1": { note: "hotovo", ackedAt: "2026-08-24T10:00:00Z", actor: "Terezka" } });
    expect(s.acked).toBe(true);
    expect(s.kto).toBe("Terezka");
  });

  it("autora nesie aj predchádzajúca odpoveď pri vrátenej pripomienke", () => {
    const s = stavPolozkyRegistra("dnes|2026-08-24|Ana", {
      "dnes|2026-08-23|Ana": { note: "odpoveď: vybavím", ackedAt: "2026-08-23T10:00:00Z", actor: "Jerry" },
    });
    expect(s.predchadzajuca?.kto).toBe("Jerry");
  });

  it("stará odpoveď bez autora zostáva bez mena — nedopĺňa sa domnienka", () => {
    const s = stavPolozkyRegistra("x|1", { "x|1": { note: "hotovo", ackedAt: "2026-08-01T10:00:00Z" } });
    expect(s.acked).toBe(true);
    expect(s.kto).toBeUndefined();
  });
});

/**
 * Jerry, 21. 9. 2026: „Gažo mi ukazuje 0 a pritom má 5 hodín ešte."
 *
 * Jeho „OFF - 18 hodín offline" je v PTminderi ČLENSTVO a v exporte stojí na
 * `0 left from 0` — rovnako ako paušál GOLD. Lenže počet hodín je priamo
 * v názve, takže nula nie je pravda o produkte, je to chýbajúci údaj — a
 * appka podľa nej hlásila „došiel balíček" človeku, ktorý hodiny zaplatené má.
 */
describe("zostatok balíčka, keď ho export nedal", () => {
  const den = (posun: number) => new Date(Date.now() + posun * 86400000).toISOString().slice(0, 10);
  const ses = (date: string) => ({
    id: `s-${date}`, date, time: "10:00", client: "Peter Gažo", sessionTrainer: "Jerry",
    sessionName: "Functional Patterns - 60min", sessionType: "OFFLINE", durationMin: 60, price: 1116.25,
  });
  const postav = (balik: Record<string, unknown>, kolkoSedeni: number) =>
    deriveClients({
      sessions: Array.from({ length: kolkoSedeni }, (_, i) => ses(den(-i - 1))),
      payments: [], services: [], leads: [], clientOverrides: {}, anomalyAck: {},
      packages: [{
        client: "Peter Gažo", status: "Active Client", remaining: 0, total: 0,
        added: den(-60), validFrom: den(-60), validTo: den(120), kind: "membership", ...balik,
      }],
    } as never)["Peter Gažo"];

  it("dopočíta sa z názvu mínus odtrénované hodiny", () => {
    const c = postav({ package: "OFF - 18 hodín offline" }, 14);
    expect(c.packageTotal).toBe(18);
    expect(c.packageRemaining).toBe(4);
    expect(c.packageOdvodeny).toBe(true);
  });

  it("dopočítaný zostatok nejde pod nulu", () => {
    expect(postav({ package: "OFF - 18 hodín offline" }, 25).packageRemaining).toBe(0);
  });

  it("tréningy spred platnosti balíčka sa neodpočítavajú", () => {
    const c = deriveClients({
      sessions: [ses(den(-200)), ses(den(-190)), ses(den(-3))],
      payments: [], services: [], leads: [], clientOverrides: {}, anomalyAck: {},
      packages: [{
        client: "Peter Gažo", status: "Active Client", package: "OFF - 18 hodín offline",
        remaining: 0, total: 0, added: den(-60), validFrom: den(-60), validTo: den(120), kind: "membership",
      }],
    } as never)["Peter Gažo"];
    expect(c.packageRemaining).toBe(17);
  });

  it("keď export zostatok DAL, appka si ho nevymýšľa", () => {
    const c = postav({ package: "OFF - 18 hodín offline", remaining: 7, total: 18 }, 14);
    expect(c.packageRemaining).toBe(7);
    expect(c.packageOdvodeny).toBe(false);
  });

  it("paušálne členstvo bez hodín v názve zostáva bez zostatku", () => {
    const c = postav({ package: "GOLD členství" }, 14);
    expect(c.packageOdvodeny).toBe(false);
    expect(c.packageRemaining).toBe(0);
  });
});


/**
 * Jerryho vysvetlenie (21. 9. 2026): „platí 18 h na 6 mesiacov, ale minie ich
 * skôr, takže má akoby dve členstvá — na jednom 0, na druhom 5." V deň, keď
 * sa prekrývajú, sa z exportu nedá zistiť, ktorému PTminder hodinu strhol.
 * Preto kotva: raz sa odpíše, čo PTminder ukazuje, a appka od toho ďalej
 * odpočítava.
 */
describe("ručná kotva zostatku má prednosť pred dopočtom", () => {
  const den = (posun: number) => new Date(Date.now() + posun * 86400000).toISOString().slice(0, 10);
  const ses = (date: string) => ({
    id: `k-${date}`, date, time: "10:00", client: "Peter Gažo", sessionTrainer: "Jerry",
    sessionName: "Functional Patterns - 60min", sessionType: "OFFLINE", durationMin: 60, price: 1116.25,
  });
  const postav = (over: Record<string, unknown>, dniSedeni: number[]) =>
    deriveClients({
      sessions: dniSedeni.map((d) => ses(den(d))),
      payments: [], services: [], leads: [], anomalyAck: {},
      clientOverrides: { "Peter Gažo": over },
      packages: [{
        client: "Peter Gažo", status: "Active Client", package: "OFF - 18 hodín offline",
        remaining: 0, total: 0, added: den(-60), validFrom: den(-60), validTo: den(120), kind: "membership",
      }],
    } as never)["Peter Gažo"];

  it("od kotvy sa odpočítajú len tréningy PO jej dni", () => {
    // Kotva: PTminder ukazoval 5 h pred tromi dňami; odvtedy dva tréningy.
    const c = postav({ balicekZostatok: 5, balicekKDatumu: den(-3) }, [-10, -5, -3, -2, -1]);
    expect(c.packageRemaining).toBe(3);
    expect(c.packageOdkial).toContain("podľa archívu");
  });

  it("tréning v deň kotvy sa neodpočítava — PTminder ho už má v sebe", () => {
    expect(postav({ balicekZostatok: 5, balicekKDatumu: den(-3) }, [-3]).packageRemaining).toBe(5);
  });

  it("bez dátumu je číslo bezcenné a kotva sa nepoužije", () => {
    const c = postav({ balicekZostatok: 5, balicekKDatumu: "" }, [-10, -5, -1]);
    expect(c.packageRemaining).toBe(15);
    expect(c.packageOdkial).toContain("dopočítané");
  });

  it("zmazaná kotva vráti dopočet", () => {
    expect(postav({ balicekZostatok: null, balicekKDatumu: "" }, [-2]).packageRemaining).toBe(17);
  });
});

/**
 * Jerry, 21. 9. 2026: „vedel by si vytvoriť notifikáciu pre Terezku, že
 * v schránke je nový mail od… treba odpísať?"
 *
 * Dopyt, na ktorý nikto neodpísal, je najdrahšia vec v celom lieviku — je
 * zaplatený a ešte nič nestál len preto, že o ňom nikto nevie.
 */
describe("nový dopyt čaká na odpoveď", () => {
  const den = (posun: number) => new Date(Date.now() + posun * 86400000).toISOString().slice(0, 10);
  const lead = (o: Record<string, unknown> = {}) => ({
    id: "mail-x", date: den(0), name: "Hana Marko", source: "mail", referrer: "",
    status: "novy", note: "Bolí mě krk, chtěla bych se objednat.", email: "hana@example.cz",
    telefon: "", kampan: "", utm: "", stranka: "", odpovedaneAt: "", dovod: "",
    createdAt: new Date().toISOString(), ...o,
  });
  const register = (leads: Record<string, unknown>[]) =>
    deriveRegister({ ...EMPTY_DATA, leads } as never, {}, [], []);
  const najdi = (leads: Record<string, unknown>[]) => register(leads).filter((r) => r.key.startsWith("odpoved|"));

  it("dnešný mail vyvolá oranžovú pripomienku pre Terezku", () => {
    const [x] = najdi([lead()]);
    expect(x).toBeTruthy();
    expect(x.tone).toBe("orange");
    expect(x.trener).toBe("Terezka");
    expect(x.title).toContain("Nový mail");
    expect(x.title).toContain("Hana Marko");
    expect(x.client).toBe("marketing|dopyty");
  });

  it("po dni je červená a povie, ako dlho čaká", () => {
    const [x] = najdi([lead({ date: den(-2) })]);
    expect(x.tone).toBe("red");
    expect(x.title).toContain("čaká 2 dni");
  });

  it("odpovedané zhasne pripomienku", () => {
    expect(najdi([lead({ odpovedaneAt: new Date().toISOString() })])).toHaveLength(0);
  });

  // Radka Pelánová, 30. 10. 2026: test postury s „Hovor: Ne" — neozývať sa.
  it("test postury bez hovoru: modrá veta „neozývať sa\", žiadne „čaká\" ani SMS", () => {
    const vsetko = register([lead({ date: den(-1), source: "web", name: "Radka Pelánová", telefon: "+420776843034",
      note: "TEST POSTURY | bolí: Bedro, SI kloub | hovor: Ne, stačí mi analýza e-mailem" })]);
    // Žiadne `odpoved|` — na ňom visia tlačidlá „Ozval som sa" a „Úvodný dohodnutý".
    expect(vsetko.filter((r) => r.key.startsWith("odpoved|"))).toHaveLength(0);
    const [x] = vsetko.filter((r) => r.key.startsWith("testpostury|"));
    expect(x.tone).toBe("blue");
    expect(x.title).toBe("Test postury — Radka Pelánová: neozývať sa");
    expect(x.detail).toContain("Hovor: Ne");
    expect(x.detail).toContain("Bedro, SI kloub");
    expect(x.telefon).toBeUndefined();
  });

  it("test postury bez hovoru mlčí, keď už odpoveď padla pod starým kľúčom (Klára Malíčková)", () => {
    const l = lead({ id: "k", source: "web", note: "TEST POSTURY | hovor: Ne, stačí mi analýza e-mailem" });
    const r = deriveRegister({ ...EMPTY_DATA, leads: [l], anomalyAck: { "odpoved|k": { note: "úvodný dohodnutý", acked_at: "" } } } as never, {}, [], []);
    expect(r.filter((x) => x.key.startsWith("testpostury|"))).toHaveLength(0);
  });

  it("test postury s hovorom povie, že je to test postury", () => {
    const [x] = najdi([lead({ source: "web", note: "TEST POSTURY | bolí: krk | hovor: Ano, zavolejte mi" })]);
    expect(x.tone).toBe("orange");
    expect(x.title).toContain("Test postury — Hana Marko");
  });

  it("dohodnutý dopyt sa už nepripomína", () => {
    expect(najdi([lead({ status: "dohodnuty" })])).toHaveLength(0);
  });

  it("starší než dva týždne preberá „Dopyty bez odpovede prečo“", () => {
    expect(najdi([lead({ date: den(-20) })])).toHaveLength(0);
  });

  it("dopyt z webu sa volá dopyt, nie mail", () => {
    const [x] = najdi([lead({ source: "web", id: "web-1" })]);
    expect(x.title).toContain("Nový dopyt");
    expect(x.detail).toContain("cez formulár na webe");
  });
});

describe("nová pošta v schránke → notifikácia Terezke", () => {
  const mail = (o: Record<string, unknown> = {}) => ({
    id: "1234:5", od: "Jana Nováková", predmet: "Dotaz na tréning", datum: "2026-11-15T09:00", kategoria: "novy", ...o,
  });
  const posta = (novaPosta: Record<string, unknown>[]) =>
    deriveRegister({ ...EMPTY_DATA, novaPosta } as never, {}, [], []).filter((r) => r.key.startsWith("posta|"));

  it("jeden nový mail dá zoskupenú položku pre Terezku, kľúč nesie id mailu", () => {
    const [x] = posta([mail()]);
    expect(x).toBeTruthy();
    expect(x.trener).toBe("Terezka");
    expect(x.key).toBe("posta|1234:5");
    expect(x.client).toBe("workspace|email");
    expect(x.title).toContain("Nová pošta v schránke (1)");
    expect(x.detail).toContain("Jana Nováková");
    expect(x.detail).toContain("Dotaz na tréning");
  });

  it("viac mailov je JEDNA položka s počtom, kľúč nesie najnovší (prvý) mail", () => {
    const zoznam = posta([mail({ id: "a" }), mail({ id: "b" }), mail({ id: "c" })]);
    expect(zoznam).toHaveLength(1);
    expect(zoznam[0].key).toBe("posta|a");
    expect(zoznam[0].title).toContain("(3)");
  });

  it("prázdna schránka mlčí", () => {
    expect(posta([])).toHaveLength(0);
  });

  it("odloženie (ack) umlčí len daný kľúč; nový mail s iným id sa vráti", () => {
    const ack = { "posta|a": { note: "videla som", acked_at: new Date().toISOString() } };
    const sAck = deriveRegister({ ...EMPTY_DATA, novaPosta: [mail({ id: "a" })], anomalyAck: ack } as never, {}, [], [])
      .filter((r) => r.key.startsWith("posta|"));
    expect(sAck[0].acked).toBe(true);
    const novy = deriveRegister({ ...EMPTY_DATA, novaPosta: [mail({ id: "b" }), mail({ id: "a" })], anomalyAck: ack } as never, {}, [], [])
      .filter((r) => r.key.startsWith("posta|"));
    expect(novy[0].key).toBe("posta|b");
    expect(novy[0].acked).toBe(false);
  });
});

describe("profil pri dohodnutom úvodnom", () => {
  const ses = (client: string, date: string) => ({
    id: `${client}-${date}`, date, time: "10:00", client, sessionTrainer: "Jerry",
    sessionName: "x", sessionType: "1:1", durationMin: 60, price: 1000,
  });
  const postav = (objednaneUvodne: { klient: string; den: string; trener: string }[], sedenia: ReturnType<typeof ses>[] = []) =>
    deriveClients({
      sessions: sedenia, payments: [], packages: [], services: [], leads: [],
      clientOverrides: {}, anomalyAck: {}, objednaneUvodne,
    } as never);

  it("človek s úvodným zajtra má profil už dnes", () => {
    // Jerry, 1. 10. 2026: Josef Pávek mal úvodný nasledujúce ráno a v appke
    // neexistoval — profil dovtedy vznikal až zo sedenia, teda z minulosti.
    const c = postav([{ klient: "Josef Pávek", den: "2026-10-02", trener: "Terezka" }])["Josef Pávek"];
    expect(c).toBeTruthy();
    expect(c.objednanyUvodny).toBe("2026-10-02");
    expect(c.primaryTrainer).toBe("Terezka");
  });

  it("posledné sedenie je prázdne, nie deň budúceho úvodného", () => {
    // Petr Baťa, 3. 10. 2026: „naposledy 5. 10." o termíne, ktorý len príde,
    // a ticho −2 dni.
    const c = postav([{ klient: "Petr Baťa", den: "2026-10-05", trener: "Jerry" }])["Petr Baťa"];
    expect(c.lastSession).toBe("");
  });

  it("taký profil nepletie štatistiky: nula sedení, nula dochádzky, neaktívny", () => {
    const c = postav([{ klient: "Josef Pávek", den: "2026-10-02", trener: "Terezka" }])["Josef Pávek"];
    expect(c.sessionCount).toBe(0);
    expect(c.attendance).toBe(0);
    expect(c.status).toBe("Neaktívny");
    expect(c.totalPrice).toBe(0);
  });

  it("kto sedenie má, profil z neho NEPREBÍJA — ten je bohatší", () => {
    const c = postav(
      [{ klient: "Stály", den: "2026-10-02", trener: "Terezka" }],
      [ses("Stály", "2026-09-01"), ses("Stály", "2026-09-08")],
    )["Stály"];
    expect(c.sessionCount).toBe(2);
    expect(c.objednanyUvodny).toBe("");
    expect(c.primaryTrainer).toBe("Jerry");
  });

  it("bez zoznamu sa nič nepridáva", () => {
    expect(Object.keys(postav([]))).toHaveLength(0);
  });
});

describe("nočná kontrola dát v registri (16. 11. 2026)", () => {
  const nalez = { druh: "kalendar" as const, kluc: "kontrola-dat|kalendar|Terezka|Svetopluk Stoklasko", trener: "Terezka", klient: "Svatopluk Stoklásek", kandidati: ["Svatopluk Stoklásek"], text: "Tréning „Svetopluk Stoklasko“ …" };
  const zaklad = (beh: string) => {
    const data = {
      sessions: [], services: [], payments: [], packages: [],
      clientOverrides: {}, anomalyAck: {}, uploadLog: [], leads: [], zavery: [], vedomosti: [],
      nocnaKontrola: { beh, nalezy: [nalez] },
    } as never;
    const clients = {
      "Svatopluk Stoklásek": { name: "Svatopluk Stoklásek", status: "Aktívny", segment: "Stabilný", lastSession: "2026-06-01", packageRemaining: 7, packageTotal: 8 },
    } as never;
    return deriveAnomalies(data, clients);
  };
  test("nález ide trénerovi a otázka „duch“ sa pri nespárovanom tréningu nepoloží", () => {
    const a = zaklad(new Date().toISOString());
    expect(a.find((x) => x.key === nalez.kluc)).toMatchObject({ trener: "Terezka", client: "Svatopluk Stoklásek" });
    expect(a.some((x) => x.key === "duch|Svatopluk Stoklásek")).toBe(false);
  });
  test("starý beh (plánovač nebežal) sa nehlási a duch sa pýta ako predtým", () => {
    const a = zaklad("2026-01-01T00:00:00Z");
    expect(a.some((x) => x.key === nalez.kluc)).toBe(false);
    expect(a.some((x) => x.key === "duch|Svatopluk Stoklásek")).toBe(true);
  });
});

describe("zaverZodpovedanyTreningom", () => {
  const mena = ["Martin Spok", "Anna Kadličkova"];
  const spok = { datum: "2026-08-13", zaver: "Martin Spok sa ozval, že prídie až v septembri 2026.", overit: "Ozvať sa Martinovi a dohodnúť termín, ak sa neozve sám." };
  it("klient po zápise trénoval → otázka je zodpovedaná (Martin Spok, 15. 12. 2026)", () => {
    expect(zaverZodpovedanyTreningom(spok, mena, { "Martin Spok": "2026-11-20" })).toBe("2026-11-20");
  });
  it("tréning v deň zápisu alebo skôr nič nezodpovedá", () => {
    expect(zaverZodpovedanyTreningom(spok, mena, { "Martin Spok": "2026-08-13" })).toBeNull();
    expect(zaverZodpovedanyTreningom(spok, mena, {})).toBeNull();
  });
  it("otázka na obsah tréningu sa tréningom neumlčí", () => {
    const anna = { datum: "2026-08-31", zaver: "Anna Kadličkova je tehotná — tréning treba prispôsobiť", overit: "Chodí Anna stále a je tréning upravený podľa tehotenstva? Ak áno, dohodnúť, ako ďalej." };
    expect(zaverZodpovedanyTreningom(anna, mena, { "Anna Kadličkova": "2026-12-01" })).toBeNull();
  });
  it("výslovné „pripomeň mi“ sa neumlčí", () => {
    expect(zaverZodpovedanyTreningom({ ...spok, zaver: "Pripomeň mi ozvať sa Martinovi Spokovi 1. 9." , overit: "Ozvať sa Martinovi" }, mena, { "Martin Spok": "2026-11-20" })).toBeNull();
  });
});
