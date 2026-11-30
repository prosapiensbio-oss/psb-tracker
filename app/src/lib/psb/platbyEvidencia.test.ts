// Platby z výpisu banky — posledná tretina odchodu od PTmindera.
import { describe, expect, it } from "bun:test";

import { chybaZoznamuMien, fakturyZIdokladu, klientiKontaktu, klientPodlaFaktury, klientPodlaFirmy, najdiKlientaVTexte, nepriradene, porovnajPlatby, smieSaZapamatat, textPlatby, vzorPlatby, type FioRiadok, type Platba, vyzeraNaKlienta, parujPodlaSumy, volnePtPlatby, poplatkyPoOdrataniPlatieb, navrhZFaktury } from "./platbyEvidencia";

const MENA = [
  "Natalia Peckova", "Josef Šnirych", "Natalia Krivdova", "Barbora Vankova",
  "Tomaš Dvořak", "Petra Rupova", "Eva Doležalova", "Richard Matl", "Katerina Matlova",
  "Jan Kral",
];
const r = (o: Partial<FioRiadok> & { id: string }): FioRiadok => ({
  id: o.id, date: o.date ?? "2026-09-16T00:00:00.000Z", amount_czk: o.amount_czk ?? 6990,
  counterparty: o.counterparty ?? null, note: o.note ?? null, typ: o.typ ?? "Okamžitá příchozí platba",
});

describe("najdiKlientaVTexte — skutočné riadky z Fio", () => {
  it("klient je odosielateľ", () => {
    expect(najdiKlientaVTexte("Prosapiens 18h · Natália Pecková", MENA)).toEqual(["Natalia Peckova"]);
  });

  it("klient je v SPRÁVE, platí niekto iný", () => {
    // Josefovi platí Filip Stráňavský — a v správe je „snyrich" s ypsilonom.
    expect(najdiKlientaVTexte("Josef snyrich · Filip Stráňavský", MENA)).toEqual(["Josef Šnirych"]);
  });

  it("manžel platí za manželku", () => {
    expect(najdiKlientaVTexte("Krivdova - 6 hodín s viazanosťou · Tomáš Krivda", MENA)).toEqual(["Natalia Krivdova"]);
  });

  it("naša faktúra v správe neprekáža", () => {
    expect(najdiKlientaVTexte("20260035 MGR. FILIP STRANAVSKY · Ing. BARBORA VANKOVÁ", MENA)).toEqual(["Barbora Vankova"]);
  });

  it("prechýlené priezvisko odosielateľky trafí klienta", () => {
    expect(najdiKlientaVTexte("Fyzio Tomas Dvorak · Ing. Silvie Dvořákov", MENA)).toEqual(["Tomaš Dvořak"]);
  });

  it("vklad do bankomatu nie je nikoho platba", () => {
    expect(najdiKlientaVTexte("Vklad do bankomatu: FIO BANKA, JOŠTOVA 4, BRNO", MENA)).toEqual([]);
  });

  it("samotné priezvisko na dvoch klientov = nevyberie sa nikto", () => {
    // Richard Matl a Katerina Matlová. Zle priradená platba pokazí tržbu
    // aj históriu a nikto to nezbadá — súčet v banke sedí.
    expect(najdiKlientaVTexte("ProSapiens balíček · MATLOVA", MENA).length).toBe(2);
  });

  it("celé meno kolíziu rozsekne", () => {
    // Jerry, 28. 9. 2026: „9. 6. Marketa Resnerova" — keď je v texte aj
    // krstné, je to o jednu zhodu viac a nemá zmysel pýtať sa človeka.
    expect(najdiKlientaVTexte("Platba · Katerina Matlova", MENA)).toEqual(["Katerina Matlova"]);
    expect(najdiKlientaVTexte("Richard Matl zo zošita", MENA)).toEqual(["Richard Matl"]);
  });

  it("mužský tvar nájde prechýlené priezvisko", () => {
    // Platí manžel: „6 hodín s viazanosťou · Tomáš Krivda" a klientka je
    // Natália Krivdová. Bežné pravidlo ju nenašlo — „Krivda" je KRATŠIE.
    expect(najdiKlientaVTexte("6 hodín s viazanosťou · Tomáš Krivda", MENA)).toEqual(["Natalia Krivdova"]);
  });

  it("podobné korene sa nezlejú", () => {
    // „Nováková" a „Novák" sú dvaja ľudia; koreň musí sedieť celý.
    expect(najdiKlientaVTexte("Platba · Peckov", MENA)).toEqual([]);
  });

  it("krátke priezvisko sa nehľadá — sedelo by na pol výpisu", () => {
    expect(najdiKlientaVTexte("Kralovopolska strojirna", MENA)).toEqual([]);
  });
});

describe("vzorPlatby", () => {
  it("berie odosielateľa, nie správu s číslom faktúry", () => {
    expect(vzorPlatby(r({ id: "1", counterparty: "ProSapiens 6hodin vazanost 09/2026/2 · EVA DOLEŽALOVÁ" }))).toBe("eva dolezalova");
  });
  it("bez oddeľovača berie celý text", () => {
    expect(vzorPlatby(r({ id: "1", counterparty: "Petra Rupova" }))).toBe("petra rupova");
  });
  it("textPlatby spája správu aj poznámku", () => {
    expect(textPlatby(r({ id: "1", counterparty: "A", note: "B" }))).toBe("A B");
  });
});

describe("nepriradene", () => {
  const fio = [
    r({ id: "a", counterparty: "Doplatek · PETRA RUPOVÁ", amount_czk: 700 }),
    r({ id: "b", counterparty: "Vklad do bankomatu: FIO BANKA", amount_czk: 23000 }),
    r({ id: "c", counterparty: "Najem", amount_czk: -15000 }),
    r({ id: "d", counterparty: "Prosapiens 18h · Natália Pecková", amount_czk: 21150 }),
  ];

  it("výdavky, vklady hotovosti a už priradené sa nepýtajú", () => {
    const platby: Platba[] = [{ id: "p1", klient: "Natalia Peckova", datum: "2026-09-16", sumaCzk: 21150, sposob: "banka", fioId: "d", zruseneAt: null }];
    const v = nepriradene(fio, platby, {}, new Set(), MENA);
    expect(v.map((x) => x.fioId)).toEqual(["a"]);
    expect(v[0].kandidati).toEqual(["Petra Rupova"]);
  });

  it("označené „nie je to platba klienta“ sa už nepýtajú", () => {
    const v = nepriradene(fio, [], {}, new Set(["a"]), MENA);
    expect(v.map((x) => x.fioId)).toEqual(["d"]);
  });

  it("naučené priradenie prebije hľadanie v texte", () => {
    const v = nepriradene([r({ id: "x", counterparty: "cokolvek · Firma s.r.o." })], [], { "firma s.r.o.": "Jan Kral" }, new Set(), MENA);
    expect(v[0].kandidati).toEqual(["Jan Kral"]);
  });
});

describe("porovnajPlatby", () => {
  const p = (datum: string, suma: number, sposob = "banka"): Platba => ({ id: datum + suma, klient: "X", datum, sumaCzk: suma, sposob, fioId: null, zruseneAt: null });

  it("mesiac, ktorý sedí, má rozdiel nula", () => {
    const v = porovnajPlatby(
      [p("2026-09-05", 6990), p("2026-09-10", 1100, "hotovost")],
      [{ klient: "X", datum: "2026-09-05", suma: 6990, metoda: "bank" }, { klient: "X", datum: "2026-09-10", suma: 1100, metoda: "cash" }],
      "2026-09-20",
    );
    expect(v.rozdiel).toBe(0);
    expect(v.mesiace[0].kokpitHotovost).toBe(1100);
    expect(v.mesiace[0].kokpitBanka).toBe(6990);
  });

  it("rozpad na banku, hotovosť a iné dá dokopy celok", () => {
    // Keď pribudol „prevod" a „bitcoin", pôvodný rozpad ich nezaradil nikam
    // a stĺpce v tabuľke prestali dávať dokopy súčet — ticho, bez chyby.
    const v = porovnajPlatby(
      [p("2026-09-01", 1000, "banka"), p("2026-09-02", 2000, "prevod"), p("2026-09-03", 300, "hotovost"), p("2026-09-04", 40, "bitcoin"), p("2026-09-05", 5, "ine")],
      [], "2026-09-30",
    );
    const m = v.mesiace[0];
    expect(m.kokpitBanka).toBe(3000);
    expect(m.kokpitHotovost).toBe(300);
    expect(m.kokpitIne).toBe(45);
    expect(m.kokpitBanka + m.kokpitHotovost + m.kokpitIne).toBe(m.kokpit);
  });

  it("platba po konci exportu sa neporovnáva", () => {
    const v = porovnajPlatby([p("2026-09-05", 6990), p("2026-09-22", 5000)], [{ klient: "X", datum: "2026-09-05", suma: 6990, metoda: "bank" }], "2026-09-20");
    expect(v.rozdiel).toBe(0);
    expect(v.kokpit).toBe(6990);
  });

  it("zrušená platba sa nepočíta", () => {
    const zrusena: Platba = { ...p("2026-09-05", 6990), zruseneAt: "2026-09-06" };
    expect(porovnajPlatby([zrusena], [], "2026-09-20").kokpit).toBe(0);
  });

  it("chýbajúca platba v Kokpite je záporný rozdiel", () => {
    const v = porovnajPlatby([], [{ klient: "X", datum: "2026-09-05", suma: 6990, metoda: "bank" }], "2026-09-20");
    expect(v.mesiace[0].rozdiel).toBe(-6990);
  });
});

describe("smieSaZapamatat", () => {
  it("odosielateľ, ktorý JE klient, sa zapamätá", () => {
    expect(smieSaZapamatat("eva dolezalova", "Eva Doležalova")).toBe(true);
  });

  it("rodinný príslušník s tým istým priezviskom tiež", () => {
    expect(smieSaZapamatat("tomas krivda", "Tomaš Krivda")).toBe(true);
  });

  it("sprostredkovateľ sa NEzapamätá", () => {
    // „Josef snyrich · Filip Stráňavský" — Jerry poslal prevod za Josefa.
    // Keby sa to naučilo, každý jeho ďalší prevod by appka ponúkala ako
    // platbu Josefa Šnirycha.
    expect(smieSaZapamatat("filip stranavsky", "Josef Šnirych")).toBe(false);
  });
});

describe("vyzeraNaKlienta", () => {
  const r = (counterparty: string, typ = "Okamžitá platba", note = "") => ({ counterparty, note, typ });

  it("prevod od človeka s poznámkou o balíčku je platba klienta", () => {
    expect(vyzeraNaKlienta(r("6 hodín s viazanosťou · PETRA RUPOVÁ"))).toBe(true);
    expect(vyzeraNaKlienta(r("ProSapiens Úvodní trénink · Dvořák"))).toBe(true);
  });

  it("vrátka z e-shopu nie je platba klienta", () => {
    // Do kopy chodila každý deň a Jerry nad ňou zakaždým zastal.
    expect(vyzeraNaKlienta(r("Eshop · ALZA.CZ A.S.", "Bezhotovostní platba"))).toBe(false);
    expect(vyzeraNaKlienta(r("Kredit: Alza.cz, Prague, CZ", "Karetní transakce"))).toBe(false);
  });

  it("vklad do bankomatu a dobropis na kartu nie sú platby klienta", () => {
    expect(vyzeraNaKlienta(r("Vklad do bankomatu: FIO BANKA", "Karetní transakce"))).toBe(false);
    expect(vyzeraNaKlienta(r("Kavarna a pekarna PANE, Brno-sever", "Karetní transakce"))).toBe(false);
  });

  it("titul pred menom firmu nerobí", () => {
    // „Ing." a „MGR." sú ľudia; pravidlo hľadá a.s., s.r.o., spol., z.ú.
    expect(vyzeraNaKlienta(r("Fyzio Tomas Dvorak · Ing. Silvie Dvořáková"))).toBe(true);
    expect(vyzeraNaKlienta(r("20260037 MGR. FILIP STRANAVSKY"))).toBe(true);
  });

  it("firma medzi odosielateľmi sa vylúči", () => {
    expect(vyzeraNaKlienta(r("PROSAPIENS BIOMECHANIC S.R.O."))).toBe(false);
  });
});

describe("faktúra prebíja firmu", () => {
  it("firemný účet platiaci našu faktúru je klient", () => {
    // „HBH PROJEKT SPOL. S · 20260016" — klientovi platí zamestnávateľ.
    // Bez tejto výnimky by riadok z kopy vypadol ako vrátka z obchodu.
    expect(vyzeraNaKlienta({ counterparty: "HBH PROJEKT SPOL. S · 20260016", note: "", typ: "Okamžitá platba" })).toBe(true);
  });

  it("dlhé číslo objednávky faktúrou nie je", () => {
    expect(vyzeraNaKlienta({ counterparty: "ALZA.CZ A.S. · 1053853034", note: "", typ: "Bezhotovostní platba" })).toBe(false);
  });
});

describe("párovanie podľa sumy a dňa", () => {
  const pt = [
    { klient: "Jan Kral", datum: "2026-09-16", suma: 6990, metoda: "bank" },
    { klient: "Eva Doležalova", datum: "2026-09-09", suma: 6990, metoda: "bank" },
    { klient: "Janka Malinova", datum: "2026-08-17", suma: 1100, metoda: "cash" },
  ];

  it("suma a deň nájdu človeka, ktorého meno v texte nie je", () => {
    // „20260037 MGR. FILIP STRANAVSKY" je číslo faktúry a meno PRÍJEMCU.
    // PTminder o tej istej platbe vie, kto ju poslal.
    expect(parujPodlaSumy({ date: "2026-09-16", amount_czk: 6990 }, pt)).toEqual(["Jan Kral"]);
  });

  it("na hotovosť sa nepáruje — cez účet neprešla", () => {
    expect(parujPodlaSumy({ date: "2026-08-17", amount_czk: 1100 }, pt)).toEqual([]);
  });

  it("mimo okna sa nepáruje", () => {
    expect(parujPodlaSumy({ date: "2026-09-25", amount_czk: 6990 }, pt)).toEqual([]);
  });

  it("dvaja s rovnakou sumou v okne = nevyberie sa nikto sám", () => {
    const v = parujPodlaSumy({ date: "2026-09-16", amount_czk: 6990 }, [
      ...pt, { klient: "Iný Človek", datum: "2026-09-15", suma: 6990, metoda: "bank" },
    ]);
    expect(v.length).toBe(2);
  });
});

describe("krstné meno ako druhý pokus", () => {
  const mena = ["Richard Matl", "Roman Pavlik", "Jan Kral"];

  it("priezvisko má prednosť", () => {
    expect(najdiKlientaVTexte("platba · Pavlik", mena)).toEqual(["Roman Pavlik"]);
  });

  it("keď priezvisko nesedí, skúsi sa krstné", () => {
    // „ProSapiens Balíček 6h Richard" — priezvisko tam nie je.
    expect(najdiKlientaVTexte("ProSapiens Balíček 6h Richard", mena)).toEqual(["Richard Matl"]);
  });

  it("vrátka nie je platba klienta", () => {
    expect(vyzeraNaKlienta({ counterparty: "Vraciam za potraviny · Terézia Zaťková", note: "", typ: "Okamžitá platba" })).toBe(false);
    expect(vyzeraNaKlienta({ counterparty: "vratka kauce · KATEŘINA KONVIČKOVÁ", note: "", typ: "Okamžitá platba" })).toBe(false);
  });
});

describe("platba od firmy patrí klientovi", () => {
  /**
   * Jerry, 26. 9. 2026: „tá platba patrí Kráľovi, ktorý to fakturuje na
   * svoju firmu… vnímaj to skôr tak, že k menu sa priraďuje IČO, a nie
   * názov." Klient je človek; firma je jeho fakturačný údaj.
   */
  const firmy = [
    { klient: "Jan Kral", firma: "FSH Devices s.r.o.", ico: "11642629" },
    { klient: "Katarína Tchuřová", firma: "Heidelberg Materials Digital Hub Brno, s.r.o.", ico: "06025811" },
  ];

  it("nájde klienta podľa mena firmy aj bez právnej formy", () => {
    expect(klientPodlaFirmy("FSH Devices platba", firmy)).toEqual(["Jan Kral"]);
    expect(klientPodlaFirmy("FSH DEVICES S.R.O. · faktura", firmy)).toEqual(["Jan Kral"]);
  });

  it("nájde klienta podľa IČO", () => {
    expect(klientPodlaFirmy("prevod 11642629 uhrada", firmy)).toEqual(["Jan Kral"]);
  });

  it("cudziu firmu nepriradí", () => {
    expect(klientPodlaFirmy("Alza.cz a.s. vratka", firmy)).toEqual([]);
  });

  it("variabilný symbol trafí klienta cez faktúru", () => {
    // Najtvrdší dôkaz: číslo faktúry je v príkaze ako VS.
    const faktury = [{ cislo: "20261001", klient: "Anna Nová" }];
    expect(klientPodlaFaktury("20261001 MGR. FILIP STRANAVSKY", faktury)).toEqual(["Anna Nová"]);
    expect(klientPodlaFaktury("bez cisla", faktury)).toEqual([]);
    expect(klientPodlaFaktury("20269999 ine cislo", faktury)).toEqual([]);
  });

  it("faktúra prebíja meno v texte aj sumu", () => {
    const fio = [{ id: "f1", date: "2026-09-16", amount_czk: 6990, counterparty: "20261001 MGR. FILIP STRANAVSKY", note: "", typ: "" }];
    const r = nepriradene(fio, [], {}, new Set(), ["Filip Stranavsky"], [], [{ cislo: "20261001", klient: "Anna Nová" }], firmy);
    expect(r[0].kandidati).toEqual(["Anna Nová"]);
    expect(r[0].zdrojNavrhu).toBe("faktura");
  });

  it("firma prebíja odhad zo sumy", () => {
    const fio = [{ id: "f2", date: "2026-09-16", amount_czk: 6990, counterparty: "FSH Devices s.r.o.", note: "", typ: "" }];
    const r = nepriradene(fio, [], {}, new Set(), [], [{ client: "Niekto Iny", date: "2026-09-16", amount: 6990 }] as never, [], firmy);
    expect(r[0].kandidati).toEqual(["Jan Kral"]);
    expect(r[0].zdrojNavrhu).toBe("firma");
  });
});

describe("keď meno nestačí, rozhodne PTminder", () => {
  // Jerry, 28. 9. 2026: „28. 7. 7 790 Kč, neviem či je Roman Pavlík alebo
  // Roman Jakubiček — podľa PTmindera by sa dalo zistiť."
  const fio = [{ id: "f1", date: "2026-07-28", amount_czk: 7790, counterparty: "Roman · Filip Stráňavský", note: "", typ: "prijem" }];
  const mena = ["Roman Jakubiček", "Roman Pavlik"];

  it("prienik mena a sumy dá jedno meno", () => {
    const pt = [{ klient: "Roman Jakubiček", datum: "2026-07-28", suma: 7790, metoda: "bank" }];
    const out = nepriradene(fio as never, [], {}, new Set(), mena, pt);
    expect(out[0]).toMatchObject({ kandidati: ["Roman Jakubiček"], zdrojNavrhu: "meno+suma" });
  });

  it("keď PTminder ukáže na oboch, nerozhodne sa", () => {
    const pt = [
      { klient: "Roman Jakubiček", datum: "2026-07-28", suma: 7790, metoda: "bank" },
      { klient: "Roman Pavlik", datum: "2026-07-28", suma: 7790, metoda: "bank" },
    ];
    expect(nepriradene(fio as never, [], {}, new Set(), mena, pt)[0].kandidati).toHaveLength(2);
  });

  it("keď PTminder ukáže na niekoho mimo textu, pôvodná dvojica ostáva", () => {
    // Zhoda čísel nie je dôkaz — Katarína Cvičelová v texte platby nie je.
    const pt = [{ klient: "Katarina Cvičelova", datum: "2026-07-28", suma: 7790, metoda: "bank" }];
    const out = nepriradene(fio as never, [], {}, new Set(), mena, pt);
    expect(out[0]).toMatchObject({ kandidati: mena, zdrojNavrhu: "meno" });
  });
});

describe("platba z PTmindera sa použije raz", () => {
  // Jerry, 28. 9. 2026: „veľa platieb 6990, 7790 alebo 1100 — porovnaj ich
  // s dátumami z PTmindera." PTminder o nich vie, len ponúkal viacerých
  // naraz; tí, ktorých pohyb je už priradený, medzi kandidátov nepatria.
  const ptPlatby = [
    { klient: "Katerina Matlova", datum: "2026-05-26", suma: 7790, metoda: "bank" },
    { klient: "Katarina Tchuřova", datum: "2026-05-26", suma: 7790, metoda: "bank" },
  ];
  const riadok = { id: "f9", date: "2026-05-26", amount_czk: 7790, counterparty: "ProSapiens 6h balíček", note: "", typ: "prijem" };

  it("bez priradených pohybov ponúkne oboch", () => {
    expect(nepriradene([riadok] as never, [], {}, new Set(), MENA, ptPlatby)[0].kandidati).toHaveLength(2);
  });

  it("keď má jeden z nich svoj pohyb, zostane druhý", () => {
    const uz: Platba[] = [{ id: "p1", klient: "Katarina Tchuřova", datum: "2026-05-24", sumaCzk: 7790, sposob: "banka", fioId: "ine", zruseneAt: null }];
    const out = nepriradene([riadok] as never, uz, {}, new Set(), MENA, ptPlatby);
    expect(out[0]).toMatchObject({ kandidati: ["Katerina Matlova"], zdrojNavrhu: "suma" });
  });

  it("zrušená platba pohyb nevysvetľuje", () => {
    const zrusena: Platba[] = [{ id: "p1", klient: "Katarina Tchuřova", datum: "2026-05-24", sumaCzk: 7790, sposob: "banka", fioId: "ine", zruseneAt: "2026-05-25" }];
    expect(nepriradene([riadok] as never, zrusena, {}, new Set(), MENA, ptPlatby)[0].kandidati).toHaveLength(2);
  });

  it("hotovosť z PTmindera sa cez účet nevysvetľuje", () => {
    const hotovost = [{ klient: "Katerina Matlova", datum: "2026-05-26", suma: 7790, metoda: "cash" }];
    expect(volnePtPlatby(hotovost, [{ id: "p1", klient: "Katerina Matlova", datum: "2026-05-26", sumaCzk: 7790, sposob: "banka", fioId: "x", zruseneAt: null }])).toHaveLength(1);
  });
});

describe("poplatok, ktorý už vysvetľuje platba v Kokpite", () => {
  // Jerry, 28. 9. 2026: „Kalva má platbu 27. 9., to isté aj Kouřil."
  const pl = (klient: string, datum: string, sumaCzk: number): Platba =>
    ({ id: datum + klient, klient, datum, sumaCzk, sposob: "banka", fioId: "x", zruseneAt: null });
  const po = (klient: string, datum: string, suma: number) => ({ klient, datum, suma });

  it("platba po poplatku ho zavrie", () => {
    const v = poplatkyPoOdrataniPlatieb([po("Jaroslav Kalva", "2026-09-17", 6990)], [pl("Jaroslav Kalva", "2026-09-27", 6990)]);
    expect(v.otvorene).toHaveLength(0);
    expect(v.kryte[0].zaplatene).toBe("2026-09-27");
  });

  it("dva rovnaké poplatky a jedna platba — zavrie sa STARŠÍ", () => {
    // Lucie Podolová: 7. 8. a 31. 8. po 6 990, platba jedna.
    const v = poplatkyPoOdrataniPlatieb(
      [po("Lucie Podolova", "2026-08-31", 6990), po("Lucie Podolova", "2026-08-07", 6990)],
      [pl("Lucie Podolova", "2026-09-21", 6990)],
    );
    expect(v.kryte.map((x) => x.poplatok.datum)).toEqual(["2026-08-07"]);
    expect(v.otvorene.map((x) => x.datum)).toEqual(["2026-08-31"]);
  });

  it("platba PÄŤ DNÍ PRED poplatkom ho tiež zavrie", () => {
    // Barbora Vanková to tak robí; „platba až po poplatku" neplatí.
    expect(poplatkyPoOdrataniPlatieb([po("Barbora Vankova", "2026-09-10", 6990)], [pl("Barbora Vankova", "2026-09-05", 6990)]).otvorene).toHaveLength(0);
  });

  it("iná suma poplatok nezavrie — predpis nie je odhad", () => {
    expect(poplatkyPoOdrataniPlatieb([po("Jan Kral", "2026-09-17", 6990)], [pl("Jan Kral", "2026-09-20", 6000)]).otvorene).toHaveLength(1);
  });

  it("zrušená platba nezavrie nič", () => {
    const zrusena = { ...pl("Jan Kral", "2026-09-20", 6990), zruseneAt: "2026-09-21" };
    expect(poplatkyPoOdrataniPlatieb([po("Jan Kral", "2026-09-17", 6990)], [zrusena]).otvorene).toHaveLength(1);
  });

  it("platba o pol roka neskôr je už iný obchod", () => {
    expect(poplatkyPoOdrataniPlatieb([po("Jan Kral", "2026-01-17", 6990)], [pl("Jan Kral", "2026-09-20", 6990)]).otvorene).toHaveLength(1);
  });
});

describe("text platby sa nepíše dvakrát", () => {
  // Fio dá niekedy do správy aj odosielateľa to isté a na obrazovke z toho
  // bolo „J. Miřejovský · MIŘEJOVSKÝ JIŘÍ J. Miřejovský · MIŘEJOVSKÝ JIŘÍ"
  // (Jerry, 8. 10. 2026).
  const r = (counterparty: string | null, note: string | null) =>
    ({ id: "x", date: "2026-01-07", amount_czk: 752, counterparty, note, typ: null });

  it("rovnaká správa a odosielateľ sa napíšu raz", () => {
    expect(textPlatby(r("J. Miřejovský · MIŘEJOVSKÝ JIŘÍ", "J. Miřejovský · MIŘEJOVSKÝ JIŘÍ")))
      .toBe("J. Miřejovský · MIŘEJOVSKÝ JIŘÍ");
  });

  it("rôzne polia zostávajú obe — na párovaní sa nič nemení", () => {
    expect(textPlatby(r("Prosapiens 18h", "Natália Pecková"))).toBe("Prosapiens 18h Natália Pecková");
  });

  it("prázdna správa nenechá medzeru", () => {
    expect(textPlatby(r("MIŘEJOVSKÝ JIŘÍ", null))).toBe("MIŘEJOVSKÝ JIŘÍ");
  });
});

describe("spôsob platby z typu pohybu", () => {
  it("Bezhotovostní příjem je banka, nie hotovosť (Vaško, 9. 10. 2026)", async () => {
    const { sposobZRiadku } = await import("./platbyEvidencia");
    expect(sposobZRiadku({ typ: "Bezhotovostní příjem" })).toBe("banka");
    expect(sposobZRiadku({ typ: "Okamžitá příchozí platba" })).toBe("banka");
    expect(sposobZRiadku({ typ: "hotovosť" })).toBe("hotovost");
    expect(sposobZRiadku({ typ: "Vklad hotovosti" })).toBe("hotovost");
  });
});

describe("fakturačný kontakt pre viacerých klientov (21. 10. 2026)", () => {
  // `fakturacne_kontakty.klient` = zoznam mien oddelený čiarkou; párovanie ho
  // bralo ako jedno meno a z troch ľudí vyrobilo neexistujúceho klienta.
  const ZOZNAM = "Lenka Prinosilova, Anetka Přinosilová, Maty Přínosil";
  const TRIJA = ["Lenka Prinosilova", "Anetka Přinosilová", "Maty Přínosil"];

  it("zoznam sa rozloží na mená, jedno meno ostane jedno", () => {
    expect(klientiKontaktu(ZOZNAM)).toEqual(TRIJA);
    expect(klientiKontaktu("Jan Kral")).toEqual(["Jan Kral"]);
    expect(klientiKontaktu(" Jan Kral ,, jan král ")).toEqual(["Jan Kral"]);
    expect(klientiKontaktu("")).toEqual([]);
    expect(klientiKontaktu(null)).toEqual([]);
  });

  it("faktúra z iDokladu: jeden klient → jeden riadok, ako doteraz", () => {
    expect(fakturyZIdokladu([{ cislo: "20260035", nazov: "FSH Devices s.r.o." }], [{ firma: "FSH Devices s.r.o.", klient: "Jan Kral" }], []))
      .toEqual([{ cislo: "20260035", klient: "Jan Kral" }]);
  });

  it("faktúra z iDokladu: kontakt s tromi klientmi → traja kandidáti, žiadny zlepenec", () => {
    const f = fakturyZIdokladu([{ cislo: "20260041", nazov: "Lenka Přinosilová" }], [{ firma: "Lenka Přinosilová", klient: ZOZNAM }], []);
    expect(f.map((x) => x.klient)).toEqual(TRIJA);
    expect(f.every((x) => x.cislo === "20260041" && !x.klient.includes(","))).toBe(true);
  });

  it("dva kontakty s tou istou firmou sa zjednotia, neprepíšu", () => {
    const f = fakturyZIdokladu([{ cislo: "20260050", nazov: "Benefit Management" }], [
      { firma: "Benefit Management", klient: "Bohdan Klimek" },
      { firma: "BENEFIT MANAGEMENT", klient: "Panagiotis Tsiolis" },
    ], []);
    expect(f.map((x) => x.klient)).toEqual(["Bohdan Klimek", "Panagiotis Tsiolis"]);
  });

  it("bez kontaktu sa faktúra páruje na klienta podľa mena", () => {
    expect(fakturyZIdokladu([{ cislo: "20260060", nazov: "BARBORA VANKOVÁ" }], [], MENA))
      .toEqual([{ cislo: "20260060", klient: "Barbora Vankova" }]);
    expect(fakturyZIdokladu([{ cislo: "20260061", nazov: "Neznáma Firma" }], [], MENA)).toEqual([]);
  });

  const fio = [{ id: "f9", date: "2026-09-16", amount_czk: 7790, counterparty: "20260041 MGR. FILIP STRANAVSKY · Lenka Přinosilová", note: "", typ: "" }];
  const faktury = fakturyZIdokladu([{ cislo: "20260041", nazov: "Lenka Přinosilová" }], [{ firma: "Lenka Přinosilová", klient: ZOZNAM }], []);

  it("platba na takú faktúru je na výber, nie jeden návrh", () => {
    const out = nepriradene(fio as never, [], {}, new Set(), [], [], faktury);
    expect(out[0].kandidati).toEqual(TRIJA);
    expect(out[0].kandidati.some((k) => k.includes(","))).toBe(false);
  });

  it("PTminder ju zúži, len keď zostane práve jeden", () => {
    const jeden = [{ klient: "Anetka Přinosilová", datum: "2026-09-16", suma: 7790, metoda: "bank" }];
    expect(nepriradene(fio as never, [], {}, new Set(), [], jeden, faktury)[0].kandidati).toEqual(["Anetka Přinosilová"]);
    const dvaja = [...jeden, { klient: "Maty Přínosil", datum: "2026-09-16", suma: 7790, metoda: "bank" }];
    expect(nepriradene(fio as never, [], {}, new Set(), [], dvaja, faktury)[0].kandidati).toEqual(TRIJA);
  });

  it("pravidlo naučené na zoznam sa ako „naučené“ neponúkne", () => {
    const vzor = vzorPlatby(fio[0] as never);
    const out = nepriradene(fio as never, [], { [vzor]: ZOZNAM }, new Set(), [], [], faktury);
    expect(out[0].zdrojNavrhu).toBe("faktura");
    expect(out[0].kandidati).toEqual(TRIJA);
  });

  it("pravidlo na jedného klienta platí ďalej", () => {
    const vzor = vzorPlatby(fio[0] as never);
    const out = nepriradene(fio as never, [], { [vzor]: "Anetka Přinosilová" }, new Set(), [], [], faktury);
    expect(out[0]).toMatchObject({ kandidati: ["Anetka Přinosilová"], zdrojNavrhu: "naucene" });
  });

  it("server odmietne zápis na zoznam mien, ktorý nie je známy klient", () => {
    expect(chybaZoznamuMien("Jan Kral", MENA)).toBeNull();
    expect(chybaZoznamuMien(ZOZNAM, TRIJA)).toContain("nie je jeden klient");
    expect(chybaZoznamuMien(ZOZNAM, TRIJA)).toContain("3 mien");
    // Keby niekto naozaj mal čiarku v mene, a je to známy klient, prejde.
    expect(chybaZoznamuMien("Novák, ml.", ["Novák, ml."])).toBeNull();
  });
});

describe("správa prebíja odosielateľa — Kateřina Mátlová za Alberta, 29. 10. 2026", () => {
  const mena = ["Albert Matl", "Richard Matl", "Katerina Matlova"];
  const map = { "matlova, katerina": "Katerina Matlova" };
  it("správa s menom iného klienta ide do návrhu prvá, pravidlo ostane vedľa", () => {
    const v = nepriradene([r({ id: "x", counterparty: "Mátlová, Kateřina", note: "ALBERT MATL", amount_czk: 7790 })], [], map, new Set(), mena);
    expect(v[0].kandidati).toEqual(["Albert Matl", "Katerina Matlova"]);
    expect(v[0].poznamka).toContain("Albert Matl");
  });
  it("správa o nej samej nič nemení", () => {
    const v = nepriradene([r({ id: "y", counterparty: "Mátlová, Kateřina", note: "KATERINA MATLOVA", amount_czk: 7790 })], [], map, new Set(), mena);
    expect(v[0].kandidati).toEqual(["Katerina Matlova"]);
  });
  it("správa bez mena nič nemení", () => {
    const v = nepriradene([r({ id: "z", counterparty: "Mátlová, Kateřina", note: "ProSapiens 6h Balíček -10%", amount_czk: 7011 })], [], map, new Set(), mena);
    expect(v[0].kandidati).toEqual(["Katerina Matlova"]);
  });
});

describe("faktúra je väzba — návrh z čísla faktúry", () => {
  const VANKOVA = { cislo: "20261010", klient: "Barbora Vankova", suma: 6990, platbaId: null };
  const riadok = { id: "v", date: "2026-10-29", amount_czk: 6990, counterparty: "VANKOVA BARBORA", note: "FAKTURA 20261010 PSB · VANKOVA BARBORA · VS 20261010", typ: "" };

  it("VS presne na jednu faktúru a suma sedí = návrh na jeden klik s dôvodom (Vanková 29. 10. 2026)", () => {
    const [n] = nepriradene([riadok] as never, [], {}, new Set(), ["Barbora Vankova"], [], [VANKOVA]);
    expect(n.kandidati).toEqual(["Barbora Vankova"]);
    expect(n.zdrojNavrhu).toBe("faktura");
    expect(n.faktura?.istota).toBe("jedna");
    expect(n.faktura?.dovod).toContain("VS 20261010");
    expect(n.faktura?.dovod).toContain("6");
  });
  it("iná suma je len otázka", () => {
    const n = navrhZFaktury("VS 20261010", 7790, [VANKOVA]);
    expect(n?.istota).toBe("otazka");
    expect(n?.dovod).toContain("prišlo");
  });
  it("do 2 % ešte sedí, nad nimi nie", () => {
    expect(navrhZFaktury("20261010", 6990 - 139, [VANKOVA])?.istota).toBe("jedna");
    expect(navrhZFaktury("20261010", 6990 - 141, [VANKOVA])?.istota).toBe("otazka");
  });
  it("dve faktúry v texte sú otázka", () => {
    const n = navrhZFaktury("20261010 a 20261011", 6990, [VANKOVA, { cislo: "20261011", klient: "Iná Klientka", suma: 6990 }]);
    expect(n?.istota).toBe("otazka");
  });
  it("faktúra kontaktu s dvoma klientmi je otázka", () => {
    const n = navrhZFaktury("20261010", 6990, [VANKOVA, { cislo: "20261010", klient: "Iná Klientka", suma: 6990 }]);
    expect(n?.istota).toBe("otazka");
  });
  it("faktúra, ktorá už platbu má, je otázka — druhý prevod s tým istým VS sa nezapíše naslepo", () => {
    expect(navrhZFaktury("20261010", 6990, [{ ...VANKOVA, platbaId: "p1" }])?.istota).toBe("otazka");
  });
  it("faktúra bez známej sumy (iDoklad bez čiastky) je otázka", () => {
    expect(navrhZFaktury("20261010", 6990, [{ cislo: "20261010", klient: "Barbora Vankova" }])?.istota).toBe("otazka");
  });
  it("číslo musí sedieť celé: dlhší reťazec číslic nie je tá faktúra", () => {
    expect(navrhZFaktury("2026101055", 6990, [VANKOVA])).toBeNull();
  });
  it("bez čísla faktúry nič", () => {
    expect(navrhZFaktury("Vankova Barbora", 6990, [VANKOVA])).toBeNull();
  });
  it("faktúra za viacerých, na ktorú suma sedí, ide cez rozdelenie, nie cez jeden klik", () => {
    const f = { cislo: "20261014", klient: "Branislav Široký", suma: 15580, diely: [{ klient: "Branislav Široký", suma: 7790 }, { klient: "Linda Muth", suma: 7790 }] };
    const [n] = nepriradene([{ ...riadok, amount_czk: 15580, note: "VS 20261014", counterparty: "bobbys cz" }] as never, [], {}, new Set(), [], [], [f]);
    expect(n.faktura).toBeUndefined();
    expect(n.rozdelenie?.length).toBe(2);
  });
  it("rozdelenie z faktúry platí aj pri naučenom pravidle odosielateľa", () => {
    const f = { cislo: "20261014", klient: "Branislav Široký", suma: 15580, diely: [{ klient: "Branislav Široký", suma: 7790 }, { klient: "Linda Muth", suma: 7790 }] };
    const r = { ...riadok, amount_czk: 15580, note: "VS 20261014", counterparty: "bobbys cz" };
    const [n] = nepriradene([r] as never, [], { [vzorPlatby(r as never)]: "Branislav Široký" }, new Set(), [], [], [f]);
    expect(n.rozdelenie?.length).toBe(2);
  });
  it("faktúra proti pravidlu odosielateľa: obaja na výber a otázka, žiadny jeden klik", () => {
    const [n] = nepriradene([riadok] as never, [], { [vzorPlatby(riadok as never)]: "Jan Kral" }, new Set(), ["Barbora Vankova", "Jan Kral"], [], [VANKOVA]);
    expect(n.kandidati).toEqual(["Barbora Vankova", "Jan Kral"]);
    expect(n.faktura?.istota).toBe("otazka");
    expect(n.poznamka).toContain("20261010");
  });
  it("pravidlo a faktúra sa zhodnú: jeden klik ostáva", () => {
    const [n] = nepriradene([riadok] as never, [], { [vzorPlatby(riadok as never)]: "Barbora Vankova" }, new Set(), ["Barbora Vankova"], [], [VANKOVA]);
    expect(n.faktura?.istota).toBe("jedna");
  });
});

describe("ručne zapísaná platba a pohyb v banke (Heinrich cez Terezku, 30. 11. 2026)", () => {
  const pohyb: FioRiadok = { id: "f1", date: "2026-11-29", amount_czk: 7790, counterparty: "Terézia Zaťková", note: "Platba Jaroslav Heinrich · Terézia Zaťková", typ: "Okamžitá příchozí platba" };
  const rucna: Platba = { id: "p1", klient: "Jarek Heinrich", datum: "2026-11-29", sumaCzk: 7790, sposob: "prevod", fioId: null, zruseneAt: null };
  const mena = ["Jarek Heinrich", "Jitka Heinrichova", "Terézia Zaťková"];

  it("navrhne spojenie s ručnou platbou, nie výber z dvoch Heinrichov", () => {
    const [n] = nepriradene([pohyb], [rucna], {}, new Set(), mena);
    expect(n.kandidati).toEqual(["Jarek Heinrich"]);
    expect(n.zdrojNavrhu).toBe("rucne");
    expect(n.poznamka).toContain("29. 11.");
  });
  it("iná suma, hotovosť alebo už spojená platba návrh nedá", () => {
    for (const p of [{ ...rucna, sumaCzk: 6990 }, { ...rucna, sposob: "hotovost" }, { ...rucna, fioId: "x" }, { ...rucna, datum: "2026-11-10" }]) {
      expect(nepriradene([pohyb], [p], {}, new Set(), mena)[0]?.zdrojNavrhu).not.toBe("rucne");
    }
  });
  it("bez mena klienta v texte sa nespája", () => {
    const iny = { ...pohyb, counterparty: "Jan Novák", note: "Prosapiens 6h · Jan Novák" };
    expect(nepriradene([iny], [rucna], {}, new Set(), mena)[0]?.zdrojNavrhu).not.toBe("rucne");
  });
  it("jedna ručná platba vysvetlí len jeden pohyb", () => {
    const druhy = { ...pohyb, id: "f2" };
    const out = nepriradene([pohyb, druhy], [rucna], {}, new Set(), mena);
    expect(out.filter((x) => x.zdrojNavrhu === "rucne")).toHaveLength(1);
  });
});
