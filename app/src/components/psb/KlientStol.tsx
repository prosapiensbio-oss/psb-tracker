import { oznam, pocuvaj } from "../../lib/psb/obnovaSignal";
import { PoukazyKarta, UplatnitPoukazom } from "./PoukazyKarta";
import { popisPoukazu } from "../../lib/psb/poukazy";
import { jePredplatne } from "../../lib/psb/nazvyProduktov";
import { mesiacZavazku, poplatokUkoncenia } from "../../lib/psb/ukonceniePredplatneho";
import { DOVODY_ZMRAZENIA, posunDniZmrazenia } from "../../lib/psb/zmrazenie";
import { chybaUkoncenia, navrhUkoncenia } from "../../lib/psb/ukoncenieBalicka";
import { potvrdDruhyBalicek } from "../../lib/psb/duplicitaBalicka";
import { nazovProduktu } from "../../lib/psb/nazvyProduktov";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { dlhyKlienta } from "../../lib/psb/zaplatene";
import { VypisHodinPanel } from "./VypisHodinPanel";
import { AnamnezaZhrnutie } from "./AnamnezaZhrnutie";
import { cas24, hod, prepadnuteRad, priebehBalickov, type StavRiadku } from "../../lib/psb/vypisHodin";
import { vetaPrevzatych } from "../../lib/psb/mailKlientovi";
import { normName, fmtCZK, fmtDMY, denVTyzdni } from "../../lib/psb/format";
import { jeBeta } from "../../lib/psb/beta";
import { KalendarKlienta } from "./KalendarKlienta";
import { adresyMailu } from "../../lib/psb/mime";
import { menoKluc } from "../../lib/psb/compute";
import { satsNaCzk } from "../../lib/psb/btcKontrola";
import { CENNIK, platnostDo } from "../../lib/psb/cennik";
import { UVODNY } from "../../lib/psb/uvodnaStranka";
import { KALENDAR_TRENERA } from "../../lib/psb/nahodTrening";
import { osCasuKlienta, treningyVBalicku } from "../../lib/psb/klientOsCasu";
import { treningyDoplneni } from "../../lib/psb/doplnenieTreningy";
import { citajDohodu, vetaDohody } from "../../lib/psb/dohodaBalicka";
import { mesiacovVztahu, priemerDochadzky, sedeniaPoMesiacoch, skupinaKlienta, tempoMesacne, type SkupinaZoznamu } from "../../lib/psb/profil";
import { odhadVycerpania } from "../../lib/psb/odhadVycerpania";
import { Premenovanie } from "./Klienti";
import { SmsKlientovi } from "./SmsKlientovi";
import { VyberMena } from "./VyberMena";
import { chybaDielov, menaPlatiZa } from "../../lib/psb/platiZa";
import { dlhJednehoKlienta } from "../../lib/psb/dlznici";
import { hodinyKratko, textZostatku, vetaZostatku } from "../../lib/psb/zostatokText";
import { PosuvnyRad } from "./PosuvnyRad";
import { jeZrusenieKlientom } from "../../lib/psb/kalendarZmeny";
import { zdravieKlienta } from "../../lib/psb/klientZdravie";
import type { ClientAgg } from "../../lib/psb/compute";
import type { PSBData } from "../../lib/psb/types";
import { C, mix } from "../../lib/psb/theme";
import { Dennik } from "./Dennik";
import { Info } from "./ui";
import { KalendarVMobile } from "./KalendarVMobile";
import { SmsPoUvodnom } from "./SmsPoUvodnom";
import { dalsiTreningPoUvodnom, poslednyUvodny } from "../../lib/psb/smsPoUvodnom";
import { KartotekaFotiek } from "./KartotekaFotiek";
import { useUzke } from "./useUzke";
import { zhrnutiePocitov, type Rad } from "../../lib/psb/pocitovka";
import { dnesPraha, terazPraha } from "../../lib/psb/cas";
import { dniDoNarodenin, trvanieText, zaciatokSpoluprace } from "../../lib/psb/spolupraca";
import { fakturaZBalicka } from "../../lib/psb/fakturaZBalicka";
import { historiaBalickov, historiaPlatieb } from "../../lib/psb/profilHistoria";
import { podlaRodu } from "../../lib/psb/rodKlienta";
import * as Sk from "../../lib/psb/sklonovanie";

/**
 * Pracovný stôl jedného klienta — vyhľadaj a rob na ňom.
 *
 * Jerry, 23. 9. 2026: „chcel by som tam mať vyhľadávanie, vybrať klienta,
 * ukázal by sa mi jeho profil a mal by som tam možnosť robiť… aj listy:
 * tréningy (kedy bol + kedy bude), financie (všetky platby) a balíky —
 * miesto, kde ich nahadzujem."
 *
 * A jedna vec navyše, ktorú si vypýtal menovite: **s nahodením balíka má
 * vzniknúť mínus, ktorý zmizne, keď klient zaplatí.**
 *
 * MÍNUS SA NEVYMÝŠĽA
 *
 * Počíta sa z toho, čo je v appke úplné: predané balíčky z vlastnej
 * evidencie proti platbám z PTmindera (tie sú dnes jediný úplný zdroj —
 * vlastná kniha platieb má zatiaľ len banku od januára a hotovosť v nej
 * nie je). Obe sumy sú vidieť vedľa rozdielu, aby sa dalo overiť, z čoho
 * to číslo je. Keď sa súbežný chod dokončí a platby budú kompletné
 * v Kokpite, zdroj sa prepne — dovtedy by tichý odhad klamal.
 */

type Balicek = {
  id: string; klient: string; nazov: string; hodiny: number | null;
  platnost_od: string; platnost_do: string | null; cena_czk: number | null;
  zdroj: string; poznamka: string | null; zrusene_at: string | null;
};

type Platba = {
  id: string; klient: string; datum: string; suma_czk: number;
  sposob: string; fio_id: string | null; poznamka: string | null; zrusene_at: string | null;
  /** Zaplatené vopred na balíček, ktorý ešte nevznikol (migrácia 0097). */
  vopred?: number | null;
};

const dnesISO = () => dnesPraha();

export function KlientStol({ clients, mena, data, kalUdalosti, btcSats, btc, onOverride, otvorKlienta, onOtvoreny, onFaktura, menoZvonku, setMenoZvonku , otvorVypis, onVypisOtvoreny, otvorAnamnezu, onAnamnezaOtvorena, onOtvorAnamnezu}: {
  clients: Record<string, ClientAgg>;
  mena: string[];
  data: PSBData;
  kalUdalosti?: { uid?: string; trener?: string; zaciatok: string; klient: string | null; typ: string | null }[];
  /** Koľko satoshi klient celkovo zaplatil (z appky PSB Bitcoin). */
  btcSats?: Record<string, number>;
  /** Jednotlivé bitcoinové platby a aktuálny kurz — na záložku ₿. */
  btc?: { platby: { klient: string | null; datum: string; sats?: number; czk: number | null }[]; kurz: number | null; kedy: string | null };
  /**
   * Zápis ručnej opravy klienta CESTOU APPKY, nie vlastným fetchom.
   *
   * Jerry, 23. 9. 2026: „skúsil som cez workspace dať Romana Jakubička ako
   * neaktívneho, ale v Klienti ostal stále na pauze." Zápis do databázy
   * prebehol správne — lenže tento stôl si ho posielal sám a zvyšok appky
   * o ňom nevedel, takže ostatné obrazovky ukazovali starú hodnotu až do
   * obnovenia stránky. Appka na to má jedno miesto (`actions.setOverride`):
   * hodnotu hneď premietne všade, pri neúspechu ju vráti späť a povie to
   * nahlas. Vlastný fetch z toho vynechal všetky tri veci.
   */
  onOverride?: (meno: string, kluc: string, hodnota: unknown) => Promise<boolean>;
  /**
   * Koho otvoriť rovno — klik na klienta v tabuľke, v hľadaní alebo
   * v registri vedie sem (24. 9. 2026). Profil klienta je odteraz jeden.
   */
  otvorKlienta?: string | null;
  /** Zavolá sa, keď je otvorený — aby sa ten istý klik neopakoval. */
  onOtvoreny?: () => void;
  /**
   * Otvorený klient ŽIJE MIMO tejto karty.
   *
   * Jerry, 27. 9. 2026: „keď som v profile klienta a posuniem doľava, vrátim
   * sa a som znovu v celom zozname a musím znovu nahadzovať ten profil."
   * Karta sa pri prepnutí odmontuje, takže vlastný `useState` by sa zakaždým
   * stratil. Drží ho Workspace — ten prepínanie kariet prežije a odmontuje sa
   * až pri odchode zo záložky, kde už Jerry celý zoznam chce.
   */
  menoZvonku?: string;
  setMenoZvonku?: (v: string) => void;
  /**
   * Vystaviť faktúru na balíček.
   *
   * Jerry, 26. 9. 2026: „testoval som nahodenie balíčka a ani sa nespýtalo,
   * či chcem vytvoriť faktúru." Ponuka bola len v Prechode — lenže balíčky
   * sa nahadzujú TU, na karte klienta.
   */
  onFaktura?: (p: { klient: string; popis: string; cena: number; balicekId?: string }) => void;
  /** Meno z karty „Balíček dojde" — stôl sa otvorí s rozbaleným výpisom. */
  otvorVypis?: string | null;
  onVypisOtvoreny?: () => void;
  /** Otvoriť tohto klienta rovno na záložke anamnéza (z kopy kariet). */
  otvorAnamnezu?: string | null;
  onAnamnezaOtvorena?: () => void;
  /** Preklik zo zhrnutia do karty Anamnézy. */
  onOtvorAnamnezu?: (meno: string) => void;
}) {
  const [hladam, setHladam] = useState("");
  const [novy, setNovy] = useState(false);
  const [stav, setStav] = useState<SkupinaZoznamu>("aktivni");
  const [menoVnutri, setMenoVnutri] = useState("");
  const meno = menoZvonku ?? menoVnutri;
  const setMeno = setMenoZvonku ?? setMenoVnutri;
  const [filter, setFilter] = useState<"zdravie" | "vsetko" | "peniaze" | "balicky" | "anamneza" | "fotky" | "poznamky">("zdravie");
  /**
   * „Všetko" ako zoznam alebo kalendár (Jerry, 26. 11. 2026, návrh B; naostro
   * v ten istý deň). Voľba sa pamätá na zariadení; zlyhaná pamäť znamená len zoznam.
   */
  const [pohladVsetko, setPohladVsetko] = useState<"zoznam" | "kalendar">(() => {
    try { return localStorage.getItem("psb-profil-pohlad") === "kalendar" ? "kalendar" : "zoznam"; } catch { return "zoznam"; }
  });
  const zmenPohlad = (v: "zoznam" | "kalendar") => {
    setPohladVsetko(v);
    try { localStorage.setItem("psb-profil-pohlad", v); } catch { /* pamäť nie je povinná */ }
  };
  const [detaily, setDetaily] = useState(false);
  const [pisemPlatbu, setPisemPlatbu] = useState(false);
  /** Deň, ktorého tréning sa práve označuje ako zdarma (píše sa k nemu dôvod). */
  /** Rozbalený balíček na osi — ukáže tréningy, ktoré sa naň vybrali. */
  const [rozbalenyBalicek, setRozbalenyBalicek] = useState("");
  const [zdarmaDen, setZdarmaDen] = useState("");
  const [zdarmaDovod, setZdarmaDovod] = useState("");
  const [pl, setPl] = useState({ datum: dnesISO(), suma: "", sposob: "hotovost", poznamka: "" });
  const [balicky, setBalicky] = useState<Balicek[]>([]);
  /**
   * /api/balicky zlyhalo (21. 10. 2026). Dovtedy sa chyba prehltla a karta
   * počítala hodiny bez balíčkov z Kokpitu — klient vyzeral v mínuse a nič
   * nenaznačilo, že číslo je neúplné.
   */
  const [balickyChyba, setBalickyChyba] = useState(false);
  const [vlastnePlatby, setVlastnePlatby] = useState<Platba[]>([]);
  /** Príjmy z výpisu, ktoré ešte nemajú klienta — na návrh „nie je to jeho?". */
  const [cakajuce, setCakajuce] = useState<{ fioId: string; datum: string; suma: number; text: string; kandidati: string[]; zdrojNavrhu?: string }[]>([]);
  const [mazem, setMazem] = useState(false);
  /** Meno prepísané rukou — poistka proti omylu, viď `zmazKlienta`. */
  const [potvrdMazanie, setPotvrdMazanie] = useState("");
  const [mazemOtvorene, setMazemOtvorene] = useState(false);
  /** Čo sa práve upravuje — id riadku, alebo prázdno. */
  const [upravaPlatby, setUpravaPlatby] = useState("");
  /** Ktorú platbu práve delí medzi klientov (id riadku). */
  const [delimPlatbu, setDelimPlatbu] = useState("");
  const [presunPlatbu, setPresunPlatbu] = useState("");
  const [upravaBalicka, setUpravaBalicka] = useState("");
  /** Balíček, ktorý sa práve ukončuje s vrátením peňazí (13. 10. 2026, Radek Baláž). */
  const [ukoncenie, setUkoncenie] = useState<{ id: string; odtrenovane: number } | null>(null);
  /** Balíček, pri ktorom je otvorené predĺženie (freeze, 30. 11. 2026). */
  const [predlzenie, setPredlzenie] = useState("");
  /** Předplatné, pri ktorom je otvorené predčasné ukončenie (čl. 4.9–4.10). */
  const [ukonceniePr, setUkonceniePr] = useState<{ id: string; nevycerpane: number } | null>(null);
  const [penazSub, setPenazSub] = useState<"platby" | "bitcoin">("platby");
  const [pisem, setPisem] = useState(false);
  const [f, setF] = useState({ nazov: "", hodiny: "", platnostOd: dnesISO(), platnostDo: "", cenaCzk: "", poznamka: "", zlava: "" });
  /** Nahodenie tréningu rovno do Google kalendára trénera (Jerry, 29. 9. 2026). */
  const [pisemTrening, setPisemTrening] = useState(false);
  const [tr, setTr] = useState({ den: dnesISO(), cas: "", minut: "60", trener: "" });
  const [pracujem, setPracujem] = useState(false);
  const [chyba, setChyba] = useState("");
  /** Práve nahodený balíček — kvôli ponuke faktúry hneď pod formulárom. */
  const [ponukniFakturu, setPonukniFakturu] = useState<{ nazov: string; cena: number; id?: string } | null>(null);
  /** Je posledná hláška dobrá správa? Červená veta o úspechu mätie. */
  const [chybaJeDobra, setChybaJeDobra] = useState(false);
  /**
   * Hláška patrí tomu, pri kom vznikla.
   *
   * Jerry, 24. 9. 2026: „prečo mi pri Kadličkovej ukazuje, že sa vymazal
   * test?" Lebo hláška o zmazaní `__test__` zostala v stave a prežila
   * otvorenie iného klienta. Veta o cudzom človeku na cudzej karte je
   * horšia než žiadna — vyzerá ako niečo, čo sa práve stalo tomuto.
   */
  useEffect(() => { if (meno) setChyba(""); }, [meno]);

  /**
   * Príchod z karty Anamnéza v kope — otvor rovno tú záložku.
   * Bez toho by človek pristál na zdraví a musel prepínať sám.
   */
  useEffect(() => {
    if (!otvorAnamnezu || normName(otvorAnamnezu) !== normName(meno)) return;
    setFilter("anamneza");
    onAnamnezaOtvorena?.();
  }, [otvorAnamnezu, meno, onAnamnezaOtvorena]);

  /**
   * Kam bol zoznam odrolovaný, keď z neho človek odišiel do profilu.
   *
   * Jerry, 23. 9. 2026: „keď si vyberiem Dominiku a dám späť, nech sa to vráti
   * tam, kde som bol." Zoznam má sedemdesiat mien; vrátiť sa na začiatok
   * znamená hľadať znova to isté miesto — a pri prechádzaní klientov po sebe
   * je to zakaždým.
   */
  const zoznamEl = useRef<HTMLDivElement | null>(null);
  const pozicia = useRef(0);
  useLayoutEffect(() => {
    if (!meno && zoznamEl.current) zoznamEl.current.scrollTop = pozicia.current;
  }, [meno]);

  useEffect(() => {
    if (!otvorKlienta) return;
    // Meno z odkazu nemusí sedieť na znak (register aj Jarvis píšu po svojom);
    // hľadá sa preto tolerantne, rovnako ako všade inde v appke.
    const presne = Object.keys(clients).find((x) => normName(x) === normName(otvorKlienta));
    setMeno(presne || otvorKlienta);
    setFilter("zdravie");
    onOtvoreny?.();
  }, [otvorKlienta]); // eslint-disable-line react-hooks/exhaustive-deps

  const nacitajBalicky = useCallback(async () => {
    const r = await fetch("/api/balicky", { credentials: "same-origin" }).then((x) => x.json()).catch(() => null);
    if (r?.ok) { setBalicky(r.balicky || []); setBalickyChyba(false); } else setBalickyChyba(true);
  }, []);
  const nacitajPlatby = useCallback(async () => {
    const r = await fetch("/api/platby?klient=1", { credentials: "same-origin" }).then((x) => x.json()).catch(() => null);
    if (r?.ok) setVlastnePlatby(r.platby || []);
  }, []);

  /**
   * Nepriradené príjmy z banky — celý zoznam, filtruje sa až pri klientovi.
   *
   * Jerry, 24. 9. 2026: „keď kliknem na platbu, mohla by sa tam ukázať už
   * pravdepodobná platba a ja by som ju vedel pridať priamo z profilu."
   * Doteraz sa príjmy priraďovali len v kope alebo v Platbách z banky —
   * teda na inom mieste, než kde človek rieši konkrétneho človeka.
   */
  const nacitajCakajuce = useCallback(async () => {
    const r = await fetch("/api/platby", { credentials: "same-origin" }).then((x) => x.json()).catch(() => null);
    if (r?.ok) setCakajuce(r.nepriradene || []);
  }, []);
  useEffect(() => { void nacitajBalicky(); void nacitajPlatby(); void nacitajCakajuce(); }, [nacitajBalicky, nacitajPlatby, nacitajCakajuce]);

  const c = meno ? clients[meno] : undefined;
  /** Podpísaná zmluva 6M (Kokpit alebo DocuSeal) — hlavička aj os „všetko“. */
  const zmluvaKlienta = useMemo(
    () => (data.zmluvyKlientov || []).find((z) => normName(z.klient) === normName(meno)) || null,
    [data.zmluvyKlientov, meno],
  );
  const os = useMemo(
    () => (meno ? osCasuKlienta(meno, {
      sessions: data.sessions as never,
      payments: data.payments as never,
      packages: (data.packages || []) as never,
      // Export služieb je kniha predajov od 1/2025 — bez neho stojí na osi
      // jediný balíček a odpočet nemá kde začať.
      services: (data.services || []) as never,
      // Skutočné hodiny minulých členstiev z PTmindera — nie z názvu.
      historia: (data.historiaBalickov || []) as never,
      poplatky: (data.poplatky || []) as never,
      nezaplateneKokpit: data.nezaplateneKokpit || [],
      bezHodin: data.bezHodin, platbyKokpit: data.platbyKokpit,
      treningyZdarma: (data.treningyZdarma || []) as never,
      // Odpovede „koľko hodín pridalo doplnenie" — bez nich appka v tom
      // období nepočíta dlh (viď migráciu 0085).
      doplneniaHodiny: data.doplneniaHodiny || {},
      // Ručne určený druh tréningu (úvodný ↔ bežný) — Jerry, 8. 10. 2026.
      druhyTreningov: data.druhyTreningov || {},
      // Odpovede o konci platnosti — prepadnuté hodiny sú na osi značkou.
      acks: data.anomalyAck,
      // Vlastná evidencia balíčkov: bez nej by sa po nahodení nového balíčka
      // na osi nezmenilo nič a odpočet by ostal stáť na vyčerpanom členstve.
      balicky: balicky as never,
      kalUdalosti,
      // Po TERAZ, nie po celý deň — karta ráta len tréningy, ktoré už začali,
      // a os s ňou musí sedieť aj ráno pred večerným tréningom (6. 10. 2026).
    }, terazPraha()) : []),
    [meno, data.sessions, data.payments, data.packages, data.services, data.poplatky, data.nezaplateneKokpit, data.bezHodin, data.platbyKokpit, data.treningyZdarma, balicky, kalUdalosti, data.anomalyAck, data.historiaBalickov, data.doplneniaHodiny, data.druhyTreningov],
  );
  /**
   * „Označiť ako úvodný" len pri prvých dvoch dňoch s tréningom (Jerry,
   * 17. 11. 2026: „potom je to zbytočné"). Tréning, ktorý už úvodný JE,
   * prepínač nechá — inak by sa omyl nedal vrátiť.
   */
  const prveDniTreningu = useMemo(
    () => new Set([...new Set(os.filter((x) => x.druh === "trening").map((x) => x.den))].sort().slice(0, 2)),
    [os],
  );

  /**
   * Stav hodín pri každom riadku osi.
   *
   * Kľúčom je sama udalosť, nie index: os sa pri filtroch („peniaze",
   * „balíčky") preosieva a index by po prvom filtri ukazoval inde.
   */
  /** Mail klienta z fakturačných údajov — predvyplní sa do výpisu. */
  const [kontaktMail, setKontaktMail] = useState("");
  /** Telefón z fakturačných údajov — predvyplní sa do SMS. */
  const [kontaktTelefon, setKontaktTelefon] = useState("");
  /**
   * Kontakt sa načíta znova aj vtedy, keď ho niekto zmení inde — číslo
   * opravené v okne SMS (Jerry, 4. 10. 2026: „profil a SMS majú mať to isté
   * číslo") oznámi „klienti" a profil ho hneď ukáže.
   */
  const [kontaktVerzia, setKontaktVerzia] = useState(0);
  /**
   * FAKTÚRY, NA KTORÝCH JE KLIENT S NIEKÝM ĎALŠÍM (Jerry, 29. 10. 2026:
   * „pre Lindu sa to stratí, aj keď za ňu platí on"). Väzba žije na faktúre,
   * nie pri klientovi — profil ju preto číta odtiaľ: za koho platí, kto
   * platí zaňho a či je faktúra zaplatená.
   */
  const [spolocneFaktury, setSpolocneFaktury] = useState<SpolocnaFaktura[]>([]);
  useEffect(() => pocuvaj("klienti", () => setKontaktVerzia((v) => v + 1)), []);
  useEffect(() => {
    let zive = true;
    void fetch("/api/vydane-faktury", { credentials: "same-origin", cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!zive) return;
        const u = (j?.udaje || []).find((x: { klient: string; email?: string; dalsie_maily?: string; telefon?: string }) => x.klient === meno);
        // Keď má klient dva maily, výpis odíde na oba — nevieme, ktorý číta.
        setKontaktMail(adresyMailu([u?.email || "", u?.dalsie_maily || ""].join(",")).adresy.join(", "));
        setKontaktTelefon(String(u?.telefon || ""));
        setSpolocneFaktury(spolocneFakturyKlienta(meno, j?.faktury || []));
      })
      .catch(() => null);
    return () => { zive = false; };
  }, [meno, kontaktVerzia]);

  // Číslo z karty klienta je jediná pravda o zostatku (export / ručná kotva
   // / dopočet z názvu). Os času sa od neho odvíja, nie naopak.
  const zostatokTeraz = c && c.packageTotal > 0 ? c.packageRemaining : null;

  /**
   * Dve čísla k riadku osi: odpočet v členstve a dlh, keď sa nezaplatilo.
   * Pravidlá sú v `priebehBalickov`.
   */
  const { stavy } = useMemo(() => priebehBalickov(os, zostatokTeraz), [os, zostatokTeraz]);

  /**
   * Tréningy podľa členstva, na ktoré sa vybrali.
   *
   * Jerry, 28. 9. 2026: „keď v profile klienta kliknem na balíček, chcem
   * vidieť všetky tréningy, kedy bol, v rámci toho členstva." Obdobia už
   * počíta `priebehBalickov` kvôli odpočtu — toto ich len zoskupí, aby
   * nevznikla druhá definícia toho, čo do balíčka patrí.
   */
  const treningyBalicka = useMemo(() => {
    const m = new Map<string, (typeof os)[number][]>();
    for (const u of os) {
      if (u.druh !== "trening") continue;
      const usek = stavy.get(u)?.usek;
      if (!usek) continue;
      (m.get(usek) || m.set(usek, []).get(usek)!).push(u);
    }
    /**
     * Doplnenie z PTmindera nemá úsek — jeho tréningy prezradí cena 0 Kč
     * v exporte (`treningyDoplneni`, Jerry 8. 11. 2026). Len keď mu os nedala
     * žiadne vlastné.
     */
    const k = normName(meno);
    const doplnenia = os.filter((u) => u.druh === "balicekOd" && u.doplnenie && !m.get(u.den)?.length)
      .map((u) => ({
        den: u.den,
        hodin: (data.historiaBalickov || []).find((h) => normName(h.client) === k && /doplnenie/i.test(h.package)
          && String(h.added || "").slice(0, 10) === u.den)?.total ?? null,
      }));
    if (doplnenia.length) {
      const sedenia = (data.sessions || []).filter((x) => normName(x.client) === k)
        .map((x) => ({ den: String(x.date).slice(0, 10), cena: Number(x.price) || 0, uvodny: /uvodn/i.test(x.sessionName || "") || undefined }));
      const treningPodlaDna = new Map(os.filter((u) => u.druh === "trening" && !u.zKalendara).map((u) => [u.den, u]));
      for (const [den, xs] of treningyDoplneni(doplnenia, sedenia)) {
        const riadky = xs.map((x) => treningPodlaDna.get(x.den)).filter((u): u is (typeof os)[number] => !!u);
        if (riadky.length) m.set(den, riadky);
      }
    }
    return m;
  }, [os, stavy, meno, data.historiaBalickov, data.sessions]);

  const mojePoukazy = useMemo(
    () => (data.poukazy || []).filter((p) => normName(p.kupujuci) === normName(meno) || normName(p.uplatnene?.klient || "") === normName(meno))
      .sort((a, b) => b.predane.localeCompare(a.predane)),
    [data.poukazy, meno],
  );
  const mojeBalicky = useMemo(
    () => balicky.filter((b) => normName(b.klient) === normName(meno) && !b.zrusene_at).sort((a, b) => b.platnost_od.localeCompare(a.platnost_od)),
    [balicky, meno],
  );

  /**
   * ČO KLIENT DLŽÍ — jeho položky v `data.dlhy` (jedno pravidlo „zaplatený",
   * 5. 10. 2026). Dovtedy profil sčítal poplatky z PTmindera s dlhom za
   * balíčky z Kokpitu bez toho, aby odstránil ten istý predaj zapísaný
   * v oboch — Vaškovi tak ukazoval dvojnásobok, kým karta dlžníkov nie.
   */
  const mojeDlhy = useMemo(() => dlhyKlienta(data.dlhy, meno), [data.dlhy, meno]);
  /**
   * Dlh tých, ZA KOHO tento klient platí (`plati_za`, 21. 10. 2026). Jeho
   * odkaz `/v/` pýta súčet, tak podľa súčtu musí ísť aj to, či sa dá poslať
   * SMS — inak tlačidlo chýba práve u človeka, ktorý má zaplatiť najviac.
   */
  const dlhZaKoho = useMemo(
    () => menaPlatiZa(c?.platiZa).reduce((a, m) => a + dlhJednehoKlienta(data.dlhy, m).dlzi, 0),
    [c?.platiZa, data.dlhy],
  );
  /** Za balíčky z Kokpitu — rozpis „balíček za X, zaplatené Y". */
  const dlh = useMemo(() => {
    const kokpit = mojeDlhy.filter((d) => d.zdroj === "kokpit");
    const zaBalicky = kokpit.reduce((a, d) => a + d.cena, 0);
    const dlzi = kokpit.reduce((a, d) => a + d.doplatit, 0);
    return { dlzi, pocet: kokpit.length, zaBalicky, zaplatene: zaBalicky - dlzi, od: kokpit[0]?.den || "" };
  }, [mojeDlhy]);

  const mojePlatby = useMemo(
    () => vlastnePlatby.filter((x) => normName(x.klient) === normName(meno) && !x.zrusene_at).sort((a, b) => b.datum.localeCompare(a.datum)),
    [vlastnePlatby, meno],
  );
  /**
   * Pod evidenciou len to, čo v nej nie je (Jerry, 28. 10. 2026: „prečo to
   * tam musí byť 2×?"). Len zobrazenie — os ani čísla sa nemenia.
   */
  const historiaB = useMemo(() => historiaBalickov(os, mojeBalicky), [os, mojeBalicky]);
  const historiaP = useMemo(() => historiaPlatieb(os, mojePlatby), [os, mojePlatby]);

  /**
   * Príjmy z výpisu, ktoré appka navrhuje práve tomuto klientovi.
   *
   * Nič sa nepriraďuje samo — je to návrh na jeden klik. Preto sa berú aj
   * riadky, kde sedí viac ľudí: tu už je jasné, o koho ide, takže z dvoch
   * možností je to rozhodnuté.
   */
  const jehoCakajuce = useMemo(() => {
    if (!meno) return [];
    const k = normName(meno);
    return cakajuce.filter((x) => (x.kandidati || []).some((c) => normName(c) === k));
  }, [cakajuce, meno]);

  /** Bitcoinové platby tohto klienta. Kľúč je fuzzy — BTC kniha píše mená inak. */
  const mojeBtc = useMemo(() => {
    if (!btc?.platby?.length || !meno) return [];
    const k = menoKluc(meno);
    return btc.platby
      .filter((x) => x.klient && menoKluc(x.klient) === k)
      .map((x) => ({
        datum: String(x.datum).slice(0, 10),
        sats: x.sats || 0,
        vtedy: Math.round(x.czk || 0),
        dnes: satsNaCzk(x.sats || 0, btc.kurz ?? null),
      }))
      .sort((a, b) => b.datum.localeCompare(a.datum));
  }, [btc, meno]);

  /**
   * Tréningy, ktoré sa odtrénovali, ale v exporte z PTmindera ešte nie sú.
   *
   * Bez nich hovoril profil („≈2 h zostáva") niečo iné než karta „Balíček
   * dojde" (0/6) o tom istom klientovi v tú istú chvíľu — Jerry, 29. 9.
   * 2026 nad Lukášom Hanusom. Dve obrazovky, dve čísla; obe „správne" podľa
   * svojej definície a človek nemá ako vedieť, ktorej veriť.
   *
   * Číslo z karty klienta platí ku dňu exportu. Profil preto ukazuje to isté
   * číslo po odčítaní toho, čo medzitým prebehlo, a POVIE, že to tak robí.
   */
  const mimoExportu = useMemo(() => {
    const d = dnesISO();
    const dniZExportu = new Set(
      (data.sessions || []).filter((x) => normName(x.client) === normName(meno)).map((x) => String(x.date).slice(0, 10)),
    );
    // Len tréning, ktorý sa UŽ ZAČAL. Od 1. 10. 2026 sú tréningy z kalendára
    // v `data.sessions` hneď, ako sa začnú, takže jediné, čo sem padalo, bol
    // dnešný tréning, ktorý len príde — profil o 17:59 písal „1 hodina sa
    // odtrénovala" pred tréningom o 18:00 (Richard Matl, 5. 10. 2026).
    const teraz = terazPraha();
    return (kalUdalosti || []).filter((u) =>
      u.klient && normName(u.klient) === normName(meno)
      && (u.typ === "trening" || u.typ === "uvodny")
      && u.zaciatok.slice(0, 10) <= d
      && u.zaciatok.slice(0, 16) <= teraz
      && !dniZExportu.has(u.zaciatok.slice(0, 10))).length;
  }, [kalUdalosti, data.sessions, meno]);

  const buduce = useMemo(() => {
    // Podľa času, nie dňa (24. 11. 2026): dnešný tréning, ktorý už začal, je na
    // osi ako odtrénovaný — v „objednaných" by stál druhýkrát (Martin Vaško).
    const teraz = terazPraha();
    return (kalUdalosti || [])
      .filter((u) => u.klient && normName(u.klient) === normName(meno) && (u.typ === "trening" || u.typ === "uvodny") && u.zaciatok.slice(0, 16) > teraz)
      .map((u) => u.zaciatok)
      .sort();
  }, [kalUdalosti, meno]);

  const platby = useMemo(
    () => (data.payments || []).filter((p) => normName(p.client) === normName(meno)).sort((a, b) => b.date.localeCompare(a.date)),
    [data.payments, meno],
  );

  /** Dopyt, z ktorého klient vznikol — odkiaľ prišiel a za čo sme ho kúpili. */
  const dopyt = useMemo(
    () => (data.leads || []).find((l) => normName(l.name || "") === normName(meno)) || null,
    [data.leads, meno],
  );

  /** Koho priviedol — klienti, ktorí ho uviedli ako odporúčateľa. */
  const priviedol = useMemo(
    () => Object.values(clients).filter((x) => x.zdrojKto && normName(x.zdrojKto) === normName(meno)).map((x) => x.name),
    [clients, meno],
  );

  /** Nezaplatené poplatky z PTmindera — tie, čo nie sú ten istý predaj ako balíček z Kokpitu. */
  const poplatkyKlienta = useMemo(
    () => mojeDlhy.filter((d) => d.zdroj === "ptminder")
      .map((d) => ({ klient: d.klient, datum: d.den, popis: d.nazov, suma: d.doplatit })),
    [mojeDlhy],
  );

  /** Závery z debát s Jarvisom, ktoré sa týkajú tohto klienta. */
  const zavery = useMemo(
    /**
     * Závery z debát sa ku klientovi neviažu stĺpcom — tabuľka `jarvis_zavery`
     * žiadneho klienta nemá. Doteraz sa filtrovalo podľa `z.klient`, ktoré
     * neexistuje, takže sa tu nezobrazil NIKDY žiadny záver. Hľadá sa preto
     * v texte; je to odhad, ale odhad, ktorý niečo nájde.
     */
    () => (data.zavery || []).filter((z) => {
      const kde = normName(`${z.tema || ""} ${z.zaver || ""}`);
      return !!meno && kde.includes(normName(meno));
    }),
    [data.zavery, meno],
  );

  /**
   * Ručne nastavený stav, ktorý dáta už neplatia — koľko tréningov odvtedy.
   *
   * Override sa zapisuje raz a platí navždy; nikto ho nechodí rušiť. Preto
   * sa pýta appka.
   */
  const zabudnutaPauza = useMemo(() => {
    const ov = (data.clientOverrides || {})[meno];
    const [stav, doDna] = (ov?.status || "").split("|");
    if (!c || (stav !== "Pauza" && stav !== "Neaktívny")) return 0;
    // „Pauza|2026-08-27" hovorí, dokedy pauza trvá — po tom dni už tréning
    // nie je rozpor. Pri holej „Pauze" je hranicou deň, keď sa zapísala.
    const od = (doDna || (ov?.updatedAt || "").slice(0, 10));
    if (!od) return 0;
    return c.sessions.filter((x) => x.date.slice(0, 10) > od).length;
  }, [data.clientOverrides, meno, c]);

  const uzke = useUzke();

  /**
   * Čo si klient sám klepol na svojej stránke (1–10). Berie sa z `loadData`,
   * nie z vlastného fetchu — to isté číslo číta Jarvis a dve cesty k jednému
   * číslu sa raz rozídu.
   */
  const pocity = useMemo(
    () => zhrnutiePocitov((data.merania || [])
      .filter((x) => x.klient === meno && x.zdroj === "klient")
      .map((x) => ({ datum: x.datum, oblasti: x.oblasti, posun: x.posun, poznamka: x.poznamka }))),
    [data.merania, meno],
  );

  /** Zrušené tréningy za 90 dní — z histórie zmien v kalendári. */
  const [zruseneKal, setZruseneKal] = useState<{ klient: string | null; druh: string; kedy: string; poznamka?: string | null }[]>([]);
  useEffect(() => {
    void fetch("/api/kalendar", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((j: { zmenyHistoria?: { klient: string | null; druh: string; kedy: string; poznamka?: string | null }[] }) => setZruseneKal(j.zmenyHistoria || []))
      .catch(() => setZruseneKal([]));
  }, []);

  /**
   * Zdravie vzťahu — štyri signály s mierkou (Jerryho výber: návrh 3 + 5).
   * Výpočet žije v `lib/psb/klientZdravie.ts`, aby ho mohla použiť aj
   * notifikácia a Jarvis, keď na to príde — dve kópie by sa raz rozišli.
   */
  const dni = useCallback((n: number) => dnesPraha(new Date(Date.now() - n * 86400000)), []);

  /**
   * Priemery klientely — RAZ nad všetkými, nie odvodené od otvoreného klienta.
   * Prvá verzia delila sedenia ostatných mesiacmi tohto klienta, takže sa
   * „priemer" menil podľa toho, koho si človek otvoril.
   */
  const priemery = useMemo(() => {
    const ostatni = Object.values(clients);
    const tempa = ostatni.map((x) => x.sessions.filter((y) => y.date.slice(0, 10) > dni(90)).length / 3).filter((x) => x > 0);
    const tempo = tempa.length ? tempa.reduce((a, b) => a + b, 0) / tempa.length : 0;

    const zruseneVsetky = zruseneKal.filter((z) => jeZrusenieKlientom(z) && z.kedy.slice(0, 10) > dni(90));
    const aktivnych = Math.max(1, ostatni.filter((x) => x.sessions.some((y) => y.date.slice(0, 10) > dni(90))).length);
    const zrusene = zruseneVsetky.length / aktivnych;

    // Jedna funkcia s profilom aj Firmou → Klienti. Do 1. 11. 2026 sa tu delilo
    // všetkými, čo kedy trénovali — „priemer aktívnych" potom hlásil 33 % proti 71 %.
    const dochadzka = priemerDochadzky(ostatni).podiel;

    const dlzky = ostatni.filter((x) => x.firstSession)
      .map((x) => (Date.now() - Date.parse(x.firstSession)) / (86400000 * 30.44));
    const vztah = dlzky.length ? dlzky.reduce((a, b) => a + b, 0) / dlzky.length : 0;

    // Len zo zaplateného od 1. 10. (`vynosHodiny`): starý údaj s nulovými cenami ťahal priemer dole.
    const ceny = ostatni.map((x) => x.vynosHodiny ?? 0).filter((x) => x > 0);
    const hodinovka = ceny.length ? ceny.reduce((a, b) => a + b, 0) / ceny.length : 0;

    return { tempo, zrusene, dochadzka, vztah, hodinovka };
  }, [clients, zruseneKal, dni]);

  /**
   * Kedy bol naposledy a či to je u NEHO dlho.
   *
   * Mierkou je jeho vlastný medián odstupov, nie priemer klientely: kto chodí
   * raz za dva týždne, nemešká, keď je desať dní preč. Medián a nie priemer
   * preto, že jedna dovolenka by priemer vytiahla natoľko, že by potom
   * nemeškal nikto.
   */
  const rytmus = useMemo(() => {
    const prazdny = { dni: null as number | null, obvykle: null as number | null, odstupy: [] as number[], farba: C.textMuted };
    if (!c) return prazdny;
    const dniS = c.sessions.map((x) => x.date.slice(0, 10)).sort();
    const posledny = dniS[dniS.length - 1];
    if (!posledny) return prazdny;
    const odKedy = Math.floor((Date.now() - Date.parse(posledny)) / 86400000);
    const odstupy: number[] = [];
    for (let i = 1; i < dniS.length; i++) odstupy.push((Date.parse(dniS[i]) - Date.parse(dniS[i - 1])) / 86400000);
    odstupy.sort((a, b) => a - b);
    const obvykle = odstupy.length >= 4 ? Math.round(odstupy[Math.floor(odstupy.length / 2)]) : null;
    const pomer = obvykle && obvykle > 0 ? odKedy / obvykle : 0;
    return {
      dni: odKedy,
      obvykle,
      /** Tie isté medzery použije odhad vyčerpania balíčka — nech sa nepočítajú dvakrát. */
      odstupy,
      farba: !obvykle ? C.textMuted : pomer >= 2.5 ? C.red : pomer >= 1.5 ? C.orange : C.green,
    };
  }, [c]);

  /**
   * Kedy balíček dôjde. Zostatok sám o sebe nepovie, kedy treba zavolať —
   * štyri hodiny sú pri dvoch tréningoch týždenne dva týždne a pri jednom
   * za tri týždne tri mesiace (Jerry, 1. 10. 2026).
   */
  const odhadDojde = useMemo(() => {
    if (!c || c.packageTotal <= 0) return null;
    const zostava = c.packageRemaining - mimoExportu;
    // Koľko hodín ukrojí JEHO tréning — 90-minútové míňajú balíček rýchlejšie.
    const trvania = c.sessions.map((x) => x.duration || 60).filter((x) => x > 0);
    const hodinNaTrening = trvania.length
      ? Math.round((trvania.reduce((a, b) => a + b, 0) / trvania.length / 60) * 100) / 100
      : 1;
    return odhadVycerpania({ zostava, odstupy: rytmus.odstupy, buduce, dnes: dnesISO(), hodinNaTrening });
  }, [c, mimoExportu, rytmus.odstupy, buduce]);

  /** Rytmus klienta po mesiacoch — do záložky „všetko". */
  const poMesiacoch = useMemo(() => (c ? sedeniaPoMesiacoch(c) : []), [c]);

  const zdravie = useMemo(() => {
    if (!c) return null;
    const vokne = (od: string, doD: string) => c.sessions.filter((x) => x.date.slice(0, 10) > od && x.date.slice(0, 10) <= doD).length;
    return zdravieKlienta(c, {
      tempoTeraz: vokne(dni(90), dni(0)) / 3,
      tempoPredtym: vokne(dni(180), dni(90)) / 3,
      zrusene: zruseneKal.filter((z) => jeZrusenieKlientom(z) && z.klient && normName(z.klient) === normName(meno) && z.kedy.slice(0, 10) > dni(90)).length,
      priemery,
    });
  }, [c, meno, zruseneKal, priemery, dni]);

  /**
   * Odkedy je klientom a ako dlho spolupracujeme (Jerry, 19. 10. 2026:
   * „1r 3m 16d"). Kokpit má sedenia od 2025 — skorší začiatok je z Client
   * Listu PTmindera (spolupraca.ts). Pri neaktívnom sa ráta po posledný tréning.
   */
  const spolu = useMemo(() => {
    if (!c) return null;
    const pk = data.ptminderKlienti || {};
    const pt = pk[meno] || Object.entries(pk).find(([k]) => normName(k) === normName(meno))?.[1];
    const dnes = dnesPraha();
    const z = zaciatokSpoluprace({ prvyTrening: c.firstSession, prvyTreningArchiv: pt?.prvyTrening, registracia: pt?.registracia, vytvoreny: pt?.vytvoreny }, dnes);
    // Lekcie spolu = sedenia v Kokpite (od 3. 1. 2025) + archív PTmindera pred nimi.
    const lekciePred = pt?.lekciePred || 0;
    const lekcie = c.sessionCount + lekciePred;
    if (!z) return lekcie ? { od: "", zdroj: "kokpit", text: "", skoncila: false, koniec: dnes, lekcie, lekciePred } : null;
    const skoncila = c.status === "Neaktívny";
    const koniec = skoncila ? ((c.lastSession || "").slice(0, 10) || pt?.neaktivnyOd || dnes) : dnes;
    return { od: z.den, zdroj: z.zdroj, text: trvanieText(z.den, koniec), skoncila, koniec, lekcie, lekciePred };
  }, [c, data.ptminderKlienti, meno]);

  /** Koľko údajov je pod tlačidlom „ďalších N" — aby číslo nebolo vymyslené. */
  const dalsichUdajov = useMemo(
    () => (c ? stitky(c, dopyt, priviedol, poplatkyKlienta, btcSats?.[meno], spolu, zmluvaKlienta).length : 0),
    [c, dopyt, priviedol, poplatkyKlienta, btcSats, meno, spolu],
  );

  const zaplatene = platby.reduce((a, p) => a + p.amount, 0);
  /** Čo klient naozaj dlhuje — otvorené poplatky z PTmindera, nie odhad. */
  const dlzi = Math.round(poplatkyKlienta.reduce((a, x) => a + (x.suma || 0), 0));

  /**
   * Dátum, ktorý ide do SMS — „za balíček z 9. 9.".
   *
   * Najnovší z toho, čo je otvorené: poplatok z PTmindera alebo balíček
   * nahodený v Kokpite. Keď je otvorených viac, správa hovorí o tom
   * poslednom; Jerry ju pred odoslaním vidí a vie ju prepísať.
   */
  const datumDlhu = useMemo(() => {
    // Deň predaja, ktorý je nezaplatený — nie najnovší balíček klienta vôbec.
    const dni = mojeDlhy.map((d) => d.den).filter(Boolean).sort();
    return dni.length ? fmtDMY(dni[dni.length - 1]) : undefined;
  }, [mojeDlhy]);

  const pridajPlatbu = async () => {
    setPracujem(true); setChyba("");
    const r = await fetch("/api/platby", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "hotovost", klient: meno, ...pl }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie" }));
    setPracujem(false);
    if (!r.ok) { setChyba(r.error || "nepodarilo sa uložiť"); return; }
    setPl({ datum: dnesISO(), suma: "", sposob: "hotovost", poznamka: "" });
    setPisemPlatbu(false);
    // Bez tohto sa práve zapísaná platba v zozname „V KOKPITE" neobjavila —
    // jediný z piatich zápisov do tej istej tabuľky, ktorý si zoznam nenačítal
    // (kontrola 24. 9. 2026). `oznam` k tomu prepočíta P&L a Prechod.
    await nacitajPlatby();
    oznam("peniaze");
  };

  /**
   * Kto s klientom trénuje. Zoznam z DÁT, nie napevno — Matyáš skončil
   * 20. 9. 2026 a natvrdo napísané meno by v appke zostalo navždy, zatiaľ
   * čo nový tréner by v nej nebol vôbec.
   */
  const treneri = useMemo(() => {
    // Len tí, čo za posledného pol roka niekoho trénovali — plus ten, kto je
    // už niekomu ručne nastavený, aby sa jeho meno z ponuky nestratilo.
    // Matyáš tak vypadol sám (naposledy 13. 3. 2026) a nový tréner sa objaví
    // bez zásahu do kódu; napísať zoznam napevno by znamenalo oboje naopak.
    const hranica = dni(183);
    const zo = new Set<string>();
    for (const s2 of data.sessions) if (s2.sessionTrainer && s2.date.slice(0, 10) >= hranica) zo.add(s2.sessionTrainer);
    for (const x of Object.values(clients)) if (x.primaryTrainerOverride && x.primaryTrainer) zo.add(x.primaryTrainer);
    zo.delete("—");
    return [...zo].sort((a, b) => a.localeCompare(b, "sk"));
  }, [clients, data.sessions, dni]);

  const nastavTrenera = (novy: string) => zapisOverride("primaryTrainer", novy);

  /**
   * Jedna cesta pre všetky ručné opravy klienta.
   *
   * Keď ju appka podá zhora (`onOverride`), zmena sa premietne do všetkých
   * obrazoviek naraz. Vlastný fetch je len záchranná brzda pre prípad, že by
   * sa stôl niekedy použil mimo appky — a vtedy sa aj otvorene povie, že
   * ostatné obrazovky treba obnoviť.
   */
  const zapisPre = useCallback(async (kohoMeno: string, kluc: string, hodnota: unknown): Promise<boolean> => {
    if (onOverride) return onOverride(kohoMeno, kluc, hodnota);
    const r = await fetch("/api/override", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: kohoMeno, key: kluc, value: hodnota }),
    }).then((x) => x.json()).catch(() => ({ ok: false }));
    return !!r.ok;
  }, [onOverride]);

  const zapisOverride = async (kluc: string, hodnota: unknown) => {
    setPracujem(true); setChyba(""); setChybaJeDobra(false);
    const ok = await zapisPre(meno, kluc, hodnota);
    setPracujem(false);
    if (!ok) setChyba("Nepodarilo sa uložiť — hodnota je späť.");
    else if (!onOverride) { setChybaJeDobra(true); setChyba("Uložené. Obnov stránku, aby sa to prepočítalo všade."); }
  };

  /**
   * Zmazanie klienta zo VŠETKÝCH tabuliek.
   *
   * Jerry, 24. 9. 2026: „je tam _test_ a toho nemôžem vymazať." Appka to
   * vedela celý čas (/api/client-delete), len sa to nedalo odnikiaľ stlačiť.
   * Je to oprava dát, nie bežná operácia — preto je schované pod detailmi,
   * pýta si napísanie mena a hovorí, čo presne zmizne.
   */
  /**
   * Potvrdenie je V APPKE, nie v `prompt()`.
   *
   * 24. 9. 2026: Jerry napísal, že `__test__` zmazal a že to funguje — v
   * databáze pritom riadok zostal a v audite nepribudlo nič. Okno `prompt()`
   * vie prehliadač potichu zablokovať („nepovoliť ďalšie dialógy"); vtedy
   * vráti `null`, kód sa ticho vráti a NIČ sa nestane ani nepovie. Človek
   * klikne, nevidí chybu a myslí si, že má hotovo.
   *
   * Je to tá istá chyba, akú má appka napísanú v pravidlách: tichý neúspech
   * je horší než hlasitá chyba. Preto sa potvrdzuje v poli na obrazovke a
   * výsledok sa vypíše — vrátane toho, koľko riadkov naozaj zmizlo.
   */
  const zmazKlienta = async () => {
    setChybaJeDobra(false);
    if (potvrdMazanie.trim() !== meno) {
      setChyba(`Napíš do políčka presne „${meno}" — bez toho nemažem nič.`);
      return;
    }
    setMazem(true); setChyba("");
    const r = await fetch("/api/client-delete", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: meno, reason: "zmazané z pracovného stola" }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie" }));
    setMazem(false);
    if (!r.ok) { setChyba(r.error || "nepodarilo sa zmazať"); return; }
    const kolko = Object.entries(r.zmazane || {}).filter(([, n]) => Number(n) > 0).map(([t, n]) => `${t}: ${n}`).join(", ");
    setPotvrdMazanie(""); setMazemOtvorene(false);
    naZoznam();
    // Appka na to má cestu — netreba posielať človeka obnovovať stránku.
    oznam("klienti"); oznam("kalendar"); oznam("peniaze");
    setChybaJeDobra(!!kolko);
    setChyba(`${meno}: zmazané — ${kolko || "NIČ sa nezmazalo, riadky tam neboli"}.`);
  };

  const naZoznam = () => { setMeno(""); setFilter("zdravie"); setPisem(false); setPisemPlatbu(false); };

  /** Zmena kategórie klienta — ručný stav prebije automatický. */
  const nastavStav = (novy: string) => zapisOverride("status", novy);

  const pridaj = async () => {
    setPracujem(true); setChyba("");
    const zapis = (ajTak = false) => fetch("/api/balicky", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "pridaj", klient: meno, ...f, ...cenaPoZlave(f), ajTak }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie" }));
    let r = await zapis();
    // Druhý balíček k tomu istému — server sa pýta, človek rozhodne.
    if (!r.ok && potvrdDruhyBalicek(r)) r = await zapis(true);
    setPracujem(false);
    if (!r.ok) { setChyba(r.error || "nepodarilo sa uložiť"); return; }
    setPonukniFakturu({ nazov: f.nazov, cena: Number(cenaPoZlave(f).cenaCzk) || 0, id: typeof r.id === "string" ? r.id : undefined });
    setF({ nazov: "", hodiny: "", platnostOd: dnesISO(), platnostDo: "", cenaCzk: "", poznamka: "", zlava: "" });
    setPisem(false);
    await nacitajBalicky();
    // Zostatok hodín, dlh aj P&L žijú mimo tejto obrazovky (`/api/data`
    // a peňažné kópie v App). Bez oznámenia by karta vľavo po zmene
    // 6 h na 18 h ďalej hlásila „−3 h zostáva · 6h Balíček" až do obnovenia
    // stránky — pravidlo z obnovaSignal.ts: kto zapísal, oznámi oblasť.
    oznam("peniaze"); oznam("klienti");
  };

  /**
   * Tréning z Kokpitu rovno do Google kalendára. Zapisuje ho SERVER cez
   * servisný účet a v tej istej chvíli aj do kal_udalosti — preto stačí
   * oznam("kalendar") a termín sa objaví medzi objednanými hneď, nie až
   * po najbližšej snímke. Chyba z Googlu sa ukáže doslovne: hovorí presne,
   * čo treba spraviť (najčastejšie zdieľať kalendár servisnému účtu).
   */
  const nahodTrening = async () => {
    setPracujem(true); setChyba(""); setChybaJeDobra(false);
    const r = await fetch("/api/kalendar", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "trening-nahod", klient: meno, den: tr.den, cas: tr.cas, minut: Number(tr.minut) || 60, trener: tr.trener }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie zlyhalo — tréning sa nezapísal" }));
    setPracujem(false);
    if (!r.ok) { setChyba(r.error || "nepodarilo sa zapísať do kalendára"); return; }
    setChybaJeDobra(true);
    setChyba(`Tréning ${fmtDMY(tr.den)} o ${tr.cas} je v kalendári (${tr.trener}).`);
    setPisemTrening(false);
    setTr({ den: dnesISO(), cas: "", minut: "60", trener: "" });
    oznam("kalendar");
  };

  /**
   * Oprava a zrušenie — pre to, čo appka vie, že napísal človek.
   *
   * Riadky z banky a z PTmindera sa tu neupravujú: ich pravdou je výpis,
   * respektíve export. Keby sa prepísali tu, najbližší import by ich
   * prepísal späť a nikto by nevedel, ktorá suma platí.
   *
   * Zrušenie NEMAŽE riadok, len ho odloží — platba je záznam v knihe.
   */
  const upravPlatbu = async (id: string) => {
    setPracujem(true); setChyba("");
    const r = await fetch("/api/platby", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "uprav", id, ...pl }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie" }));
    setPracujem(false);
    if (!r.ok) { setChyba(r.error || "nepodarilo sa uložiť"); return; }
    setUpravaPlatby(""); setPl({ datum: dnesISO(), suma: "", sposob: "hotovost", poznamka: "" });
    await nacitajPlatby();
  };

  /**
   * Tréning zadarmo — hodina sa odtrénovala, z členstva sa nestrhne.
   *
   * Jerry, 27. 9. 2026: „v PTminderi dávame recoil tréningov, tu ale nič také
   * nie je." V exporte sa to poznať nedá, je to rozhodnutie trénera.
   */
  const oznacZdarma = async (den: string, zrus: boolean) => {
    setPracujem(true); setChyba("");
    const r = await fetch("/api/trening-zdarma", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ klient: meno, den, dovod: zrus ? "" : zdarmaDovod.trim(), zrus }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie" }));
    setPracujem(false);
    if (!r.ok) { setChyba(r.error || "nepodarilo sa uložiť"); return; }
    setZdarmaDen(""); setZdarmaDovod("");
    // Zostatok hodín drží App mimo /api/data — bez signálu by karta klienta
    // ďalej tvrdila starý počet.
    oznam("klienti");
  };

  /**
   * KATEGÓRIA TRÉNINGU — bežný alebo úvodný.
   *
   * Jerry, 7. 10. 2026: „chýba mi možnosť kliknúť na to a upraviť tú
   * udalosť, teda jeho kategóriu." Druh rozhoduje, či sa hodina strhne
   * z balíčka a za čo sa fakturuje, takže to nie je názov, ale rozhodnutie.
   * Appka si ho poznačí ako ručný a ďalšie sťahovanie kalendára ho neprepíše.
   */
  const zmenDruh = async (den: string, uvodny: boolean) => {
    setPracujem(true); setChyba("");
    const r = await fetch("/api/kalendar", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "trening-druh", klient: meno, den, typ: uvodny ? "uvodny" : "trening" }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie" }));
    setPracujem(false);
    if (!r.ok) { setChyba(r.error || "nepodarilo sa zmeniť"); return; }
    // Dochádzka aj zostatok hodín visia na druhu — bez signálu by karta
    // ďalej tvrdila staré číslo a kalendár starý druh.
    oznam("klienti");
    oznam("kalendar");
  };

  /** Príjem z výpisu patrí tomuto klientovi — jedným klikom, aj s naučením. */
  const priradPrijem = async (fioId: string) => {
    setPracujem(true); setChyba("");
    const r = await fetch("/api/platby", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "priradz", fioId, klient: meno, zapamataj: true }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie" }));
    setPracujem(false);
    if (!r.ok) { setChyba(r.error || "nepodarilo sa priradiť"); return; }
    await Promise.all([nacitajPlatby(), nacitajCakajuce()]);
    oznam("peniaze");
  };

  const zrusPlatbu = async (id: string) => {
    setPracujem(true); setChyba("");
    const r = await fetch("/api/platby", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "zrus", id }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie" }));
    setPracujem(false);
    if (!r.ok) { setChyba(r.error || "nepodarilo sa zrušiť"); return; }
    await nacitajPlatby();
  };

  const upravBalicek = async (id: string) => {
    setPracujem(true); setChyba("");
    const r = await fetch("/api/balicky", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "uprav", id, klient: meno, ...f, ...cenaPoZlave(f) }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie" }));
    setPracujem(false);
    if (!r.ok) { setChyba(r.error || "nepodarilo sa uložiť"); return; }
    setUpravaBalicka(""); setF({ nazov: "", hodiny: "", platnostOd: dnesISO(), platnostDo: "", cenaCzk: "", poznamka: "", zlava: "" });
    await nacitajBalicky();
    // Zostatok hodín, dlh aj P&L žijú mimo tejto obrazovky (`/api/data`
    // a peňažné kópie v App). Bez oznámenia by karta vľavo po zmene
    // 6 h na 18 h ďalej hlásila „−3 h zostáva · 6h Balíček" až do obnovenia
    // stránky — pravidlo z obnovaSignal.ts: kto zapísal, oznámi oblasť.
    oznam("peniaze"); oznam("klienti");
  };

  /** Ukončiť balíček a zapísať vrátenie. Vracia vetu chyby alebo `null`. */
  const ukonciBalicek = async (v: { id: string; den: string; odtrenovane: number; vratit: number; sposob: string; neaktivny: boolean }): Promise<string | null> => {
    setPracujem(true); setChyba("");
    const r = await fetch("/api/balicky", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "ukonci", id: v.id, den: v.den, odtrenovane: v.odtrenovane, vratit: v.vratit, sposob: v.sposob }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie zlyhalo" }));
    setPracujem(false);
    if (!r?.ok) return r?.error || "nepodarilo sa uložiť";
    setUkoncenie(null);
    await nacitajBalicky();
    // Koniec vzťahu je rozhodnutie, nie odhad z dochádzky — a „Neaktívny"
    // tréning nezruší (pravidlo z 23. 9. 2026), takže sa nevráti sám.
    if (v.neaktivny) await nastavStav("Neaktívny");
    oznam("peniaze"); oznam("klienti");
    return null;
  };

  /** Predčasne ukončiť předplatné — poplatok 30 % alebo prevod hodín. */
  const ukonciPredplatne = async (v: { id: string; den: string; mesiac: number; poplatok: number; prevodNa: string; prevedeneHodin: number; neaktivny: boolean }): Promise<string | null> => {
    setPracujem(true); setChyba("");
    const r = await fetch("/api/balicky", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "ukonci-predplatne", id: v.id, den: v.den, mesiac: v.mesiac, poplatok: v.poplatok, prevodNa: v.prevodNa || undefined, prevedeneHodin: v.prevedeneHodin }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie zlyhalo" }));
    setPracujem(false);
    if (!r?.ok) return r?.error || "nepodarilo sa uložiť";
    setUkonceniePr(null);
    await nacitajBalicky();
    if (v.neaktivny) await nastavStav("Neaktívny");
    oznam("peniaze"); oznam("klienti");
    return null;
  };

  /** Predĺžiť členstvo (freeze). Vracia vetu chyby alebo `null`. */
  const predlzBalicek = async (id: string, dni: number, dovod: string): Promise<string | null> => {
    setPracujem(true); setChyba("");
    const r = await fetch("/api/balicky", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "predlz", id, dni, dovod }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie zlyhalo" }));
    setPracujem(false);
    if (!r?.ok) return r?.error || "nepodarilo sa uložiť";
    setPredlzenie("");
    await nacitajBalicky();
    oznam("klienti");
    return null;
  };

  const zrusBalicek = async (id: string) => {
    setPracujem(true); setChyba("");
    const r = await fetch("/api/balicky", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "zrus", id }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie" }));
    setPracujem(false);
    if (!r.ok) { setChyba(r.error || "nepodarilo sa zrušiť"); return; }
    await nacitajBalicky();
    // Zostatok hodín, dlh aj P&L žijú mimo tejto obrazovky (`/api/data`
    // a peňažné kópie v App). Bez oznámenia by karta vľavo po zmene
    // 6 h na 18 h ďalej hlásila „−3 h zostáva · 6h Balíček" až do obnovenia
    // stránky — pravidlo z obnovaSignal.ts: kto zapísal, oznámi oblasť.
    oznam("peniaze"); oznam("klienti");
  };

  if (!meno) {
    /**
     * Zoznam všetkých klientov — pod sebou, po abecede, s hlavičkou písmena.
     *
     * Prvá verzia ich sypala vedľa seba ako štítky; pri sedemdesiatich menách
     * z toho bola stena, v ktorej sa nedalo nič nájsť. Jerry, 23. 9. 2026:
     * „daj ich ako zoznam, nie vedľa seba, rozdeľ na A a všetci na A, B
     * a všetci na B, a nech je to rolovacie."
     *
     * Predvolene AKTÍVNI. Neaktívnych je viac než aktívnych a kto otvára
     * stôl, ide skoro vždy za niekým, kto chodí. Kto ešte netrénoval (dopyt,
     * dohodnutý úvodný), je v treťom filtri — viď `skupinaKlienta`.
     */
    /**
     * Mená z exportu plus tí, čo majú zatiaľ len ručný zápis (nový klient,
     * override od Jarvisa). Zlučuje sa po normName, nie po znakoch: Dominika
     * Križová bola v zozname dvakrát, lebo Jarvis jej zápis uložil pod meno
     * z kalendára bez mäkčeňa. Meno z exportu vyhráva — to vidí zvyšok appky.
     */
    const podlaKluca = new Map<string, string>();
    for (const m of mena) if (!podlaKluca.has(normName(m))) podlaKluca.set(normName(m), m);
    for (const m of Object.keys(data.clientOverrides || {})) if (!podlaKluca.has(normName(m))) podlaKluca.set(normName(m), m);
    const vsetci = [...podlaKluca.values()];
    const pocty: Record<SkupinaZoznamu, number> = { aktivni: 0, neaktivni: 0, cakaju: 0 };
    for (const m of vsetci) pocty[skupinaKlienta(clients[m])]++;
    const podlaStavu = vsetci.filter((m) => skupinaKlienta(clients[m]) === stav);
    // Najbližší termín — kto má úvodný zajtra, nesmie sa stratiť medzi dopytmi,
    // preto ide vo filtri „čakajú" navrch a v riadku má dátum.
    const dnesStol = dnesISO();
    const terminPodlaMena = new Map<string, string>();
    for (const u of kalUdalosti || []) {
      if (!u.klient || (u.typ !== "trening" && u.typ !== "uvodny")) continue;
      const d = u.zaciatok.slice(0, 10);
      if (d < dnesStol) continue;
      const k = normName(u.klient);
      const b = terminPodlaMena.get(k);
      if (!b || d < b) terminPodlaMena.set(k, d);
    }
    const terminKlienta = (m: string) => terminPodlaMena.get(normName(m)) || "";
    const q = normName(hladam);
    // Hľadá sa cez OBE skupiny — kto píše meno, chce toho človeka nájsť,
    // nie sa dozvedieť, že je v druhej záložke.
    const zdrojHladania = q ? vsetci : podlaStavu;
    const vidno = (q ? zdrojHladania.filter((m) => normName(m).includes(q)) : podlaStavu)
      .sort((a, b) => a.localeCompare(b, "sk"));

    const skupiny: { pismeno: string; mena: string[] }[] = [];
    const sTerminom = !q && stav === "cakaju" ? vidno.filter((m) => terminKlienta(m)).sort((a, b) => terminKlienta(a).localeCompare(terminKlienta(b))) : [];
    if (sTerminom.length) skupiny.push({ pismeno: "S termínom", mena: sTerminom });
    for (const m of vidno) {
      if (sTerminom.includes(m)) continue;
      const p = (m.trim()[0] || "?").toLocaleUpperCase("sk");
      const posledna = skupiny[skupiny.length - 1];
      if (posledna && posledna.pismeno === p) posledna.mena.push(m);
      else skupiny.push({ pismeno: p, mena: [m] });
    }

    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", flexShrink: 0 }}>
          <input
            value={hladam}
            onChange={(e) => setHladam(e.target.value)}
            placeholder="hľadať klienta…"
            autoFocus
            style={{ flex: "1 1 240px", minWidth: 190, padding: "9px 12px", borderRadius: 10, fontSize: 13.5, background: C.bg, border: `1px solid ${C.border}`, color: C.text }}
          />
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
            <button onClick={() => setStav("aktivni")} style={prepinac(stav === "aktivni")}>Aktívni ({pocty.aktivni})</button>
            <button onClick={() => setStav("neaktivni")} style={prepinac(stav === "neaktivni")}>Neaktívni ({pocty.neaktivni})</button>
            <button onClick={() => setStav("cakaju")} title="Ľudia bez jediného tréningu: dopyty a dohodnuté úvodné" style={prepinac(stav === "cakaju")}>Dopyty / čakajú ({pocty.cakaju})</button>
          </div>
          <button onClick={() => setNovy(true)} style={{ ...navrhTlacidlo, borderColor: mix(C.green, 45), color: C.green, fontWeight: 600 }}>
            + Nový klient
          </button>
          <span style={{ fontSize: 11.5, color: C.textDim }}>{vidno.length}</span>
        </div>

        {novy && <NovyKlient zapis={zapisPre} onHotovo={(m: string | null) => { setNovy(false); if (m) setMeno(m); }} />}

        <div
          ref={zoznamEl}
          onScroll={(e) => { pozicia.current = (e.target as HTMLDivElement).scrollTop; }}
          style={{ flexGrow: 1, minHeight: 0, overflowY: "auto", marginTop: 12 }}
        >
          {skupiny.map((sk) => (
            <div key={sk.pismeno}>
              <div style={{
                position: "sticky", top: 0, background: C.card, zIndex: 1,
                fontSize: 11, fontWeight: 800, color: C.accentLight, letterSpacing: 0.6,
                padding: "6px 2px 4px", borderBottom: `1px solid ${mix(C.border, 60)}`,
              }}>
                {sk.pismeno}
              </div>
              {sk.mena.map((m) => {
                const c2 = clients[m];
                return (
                  <button key={m} onClick={() => { setMeno(m); setHladam(""); }} style={{
                    display: "flex", width: "100%", gap: 10, alignItems: "baseline", textAlign: "left",
                    padding: "7px 4px", border: "none", borderBottom: `1px solid ${mix(C.border, 35)}`,
                    background: "transparent", color: C.text, fontSize: 13, cursor: "pointer",
                  }}>
                    <span style={{ flex: 1 }}>{m}</span>
                    {c2 && c2.sessionCount > 0 ? (
                      <span style={{ fontSize: 11, color: C.textDim }}>
                        {c2.primaryTrainer}
                        {c2.lastSession ? ` · naposledy ${fmtDMY(c2.lastSession)}` : ""}
                      </span>
                    ) : (
                      <span style={{ fontSize: 11, color: terminKlienta(m) ? C.accentLight : C.textDim }}>
                        {terminKlienta(m) ? `termín ${fmtDMY(terminKlienta(m))}` : "čaká na prvý tréning"}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
          {!vidno.length && <Prazdne>Nikto taký. Skús menej písmen, alebo ho založ tlačidlom vyššie.</Prazdne>}
        </div>
      </div>
    );
  }

  return (
    /**
     * Profil podľa návrhu C (Jerry si ho vybral 23. 9. 2026): vľavo úzky
     * stĺpec s tým podstatným, vpravo celá história v čase s filtrami.
     *
     * Predtým to bolo dvadsať štítkov vedľa seba — Jerry: „vyzerá to extrémne
     * zle a som v tom mega stratený." Mal pravdu a je to tá istá chyba, pred
     * ktorou appka inde sama varuje: keď svieti všetko, nesvieti nič.
     * Naľavo je preto len to, na čo sa človek pýta zakaždým; zvyšok je pod
     * jedným tlačidlom a nekričí.
     */
    <div style={{
      display: "flex", flexDirection: uzke ? "column" : "row",
      gap: uzke ? 14 : 20, height: uzke ? "auto" : "100%", minHeight: 0,
    }}>

      {/*
        Na telefóne idú oba stĺpce POD SEBA. Vedľa seba zostávalo na históriu
        sto pixelov a filtre aj os času boli odrezané za okrajom karty
        (Jerry, 30. 9. 2026: „veľa vecí sa mi nezobrazuje… vrátane profilu“).
        Vlastné rolovanie stĺpca sa tam tiež vypína — dve rolovacie plochy
        v sebe sa na dotyk ovládať nedajú.
      */}
      <div style={{
        width: uzke ? "100%" : 250, flexShrink: 0, display: "flex", flexDirection: "column", gap: 10,
        overflowY: uzke ? "visible" : "auto", minHeight: 0,
      }}>
        <div>
          {/* Krok späť patrí hore vľavo (Jerry, 23. 9. 2026) — dole na konci
              stĺpca ho pri dlhom profile nebolo vidno bez rolovania. */}
          <button onClick={naZoznam} title="späť na zoznam" style={{
            border: "none", background: "transparent", color: C.textMuted,
            fontSize: 16, cursor: "pointer", padding: "0 6px 4px 0", lineHeight: 1,
          }}>←</button>
          <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.2 }}>{meno}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
            {/* Rozbaľovačka, nie riadok tlačidiel (Jerry, 23. 9. 2026).
                Prázdna hodnota vráti rozhodovanie appke — ručný zápis, na
                ktorý sa zabudne, je horší než žiadny. */}
            <select value={c?.statusOverride ? c.status : ""} disabled={!c || pracujem}
              onChange={(e) => void nastavStav(e.target.value)} style={{
                padding: "3px 7px", borderRadius: 7, fontSize: 11.5, cursor: "pointer",
                border: `1px solid ${zabudnutaPauza ? C.orange : C.border}`,
                background: zabudnutaPauza ? mix(C.orange, 15) : C.card,
                color: zabudnutaPauza ? C.orange : C.textMuted,
              }}>
              {/* „Neaktívny" je pri človeku pred prvým tréningom nepravda:
                  nie je to niekto, kto prestal chodiť, ale niekto, kto ešte
                  nezačal. Appka ho pozná len preto, že má v kalendári
                  dohodnutý úvodný (Jerry, 1. 10. 2026). */}
              <option value="">{
                c?.objednanyUvodny && !c.sessionCount
                  ? `úvodný ${fmtDMY(c.objednanyUvodny)} — ešte netrénoval`
                  : c ? `${c.status} (počíta appka)` : "čaká na prvý tréning"
              }</option>
              {["Aktívny", "Pauza", "Neaktívny"].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            {/* Tréner sa dá prepnúť (Jerry, 23. 9. 2026). Appka ho počíta
                z posledných šiestich mesiacov sedení a to je dobré pravidlo,
                ale klient prechádza medzi trénermi skôr, než sa to stihne
                prejaviť v exporte. Prázdna hodnota vráti výpočet appke. */}
            <select value={c?.primaryTrainerOverride ? (c.primaryTrainer || "") : ""} disabled={!c || pracujem}
              onChange={(e) => void nastavTrenera(e.target.value)} style={{
                padding: "3px 7px", borderRadius: 7, fontSize: 11.5, cursor: "pointer",
                border: `1px solid ${C.border}`, background: C.card, color: C.textDim,
              }}>
              <option value="">{c?.primaryTrainer ? `${c.primaryTrainer} (počíta appka)` : "bez trénera"}</option>
              {treneri.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>

          {/* Pauzu ruší tréning sám (compute.ts) — tu sa to len POVIE, aby sa
              človek nedivil, prečo tam stav, ktorý zapísal, nie je. */}
          {c?.pauzaZrusenaTreningom && (
            <div style={{ fontSize: 11, color: C.textDim, marginTop: 6, lineHeight: 1.5 }}>
              Ručná pauza padla — odvtedy prebehol tréning. Appka stav počíta znova sama.
            </div>
          )}
          {c?.neaktivnyZrusenyTreningom && (
            <div style={{ fontSize: 11, color: C.textDim, marginTop: 6, lineHeight: 1.5 }}>
              Bol ručne Neaktívny — odvtedy prebehol tréning, tak je znova aktívny. Appka stav počíta sama.
            </div>
          )}
          {/* Iný ručný stav sa tréningom nemení — appka sa len spýta. */}
          {zabudnutaPauza > 0 && !c?.pauzaZrusenaTreningom && !c?.neaktivnyZrusenyTreningom && (
            <div style={{ fontSize: 11, color: C.orange, marginTop: 6, lineHeight: 1.5 }}>
              Ručne nastavené „{c?.status}", ale odvtedy {zabudnutaPauza} {zabudnutaPauza === 1 ? "tréning" : zabudnutaPauza < 5 ? "tréningy" : "tréningov"}. Platí to ešte?
            </div>
          )}

          {/* PREHĽAD TRÉNINGOV KEDYKOĽVEK (Jerry, 30. 11. 2026: „aby to tam
              bolo defaultne vždy, aby som to mohol poslať kedykoľvek"). Ostatné
              SMS tlačidlá v profile sa kreslia len pri dlhu alebo balíčku; toto
              stojí vždy. Je to tá istá správa a ten istý odkaz /v/ — QR v nej
              sľúbi, len keď ho stránka naozaj nakreslí (rozhoduje server). */}
          <div style={{ marginTop: 8 }}>
            <SmsKlientovi
              meno={meno}
              zostatok={c?.packageRemaining ?? 0}
              trener={c?.primaryTrainer || ""}
              odvodene={!!c?.packageOdvodeny}
              nazovTlacidla="📨 SMS · prehľad tréningov"
              maly
            />
          </div>

        </div>

        {/* NEZAPLATENÉ, nie vymyslený rozdiel.
            Prvá verzia odčítavala „predané balíčky" od „zaplatené celkovo"
            a Anetke z toho vyšlo „predplatené 60 240 Kč" — porovnávala
            platby za celý život s balíčkami, ktoré sú v Kokpite od 2026.
            Číslo, ktoré nikomu nič nehovorí, je horšie než žiadne.
            Toto je priamy zdroj: nezaplatené poplatky z PTmindera.

            A PRETO AJ „PODĽA PTMINDERA" V POPISKE (Jerry, 24. 9. 2026).
            Obe čísla tu — dlh aj zaplatené — stoja LEN na exporte. Platby
            zapísané v Kokpite (hotovosť zo zošita, prevod priradený z Fia)
            žijú vo vlastnej tabuľke a do nich nevstupujú. Kontrola zápisov
            to našla v praktickej podobe: klientovi svieti „nezaplatené
            2 600 Kč", človek mu zapíše 2 600 Kč hotovosti, platba je vidieť
            o pätnásť centimetrov nižšie — a dlaždica hlási nezaplatené ďalej,
            kým nepríde nový export.

            Dáta sú v poriadku, klamalo slovo „celkom". Sčítať oba zdroje sa
            počas súbežného chodu NESMIE: tá istá platba môže prísť raz z Fia
            a raz z exportu a započítala by sa dvakrát. Až keď sa PTminder
            vypne, nahradia tieto dve čísla dve vedľa seba — Kokpit a export —
            aby bolo vidieť, kde sa rozchádzajú. Dovtedy nech aspoň povie,
            odkiaľ je. */}
        {/* DVA ZDROJE DLHU, JEDNA DLAŽDICA.
            Obe čísla sú z `data.dlhy` (jedno pravidlo „zaplatený"):
            `dlzi` sú nezaplatené poplatky z PTmindera; `dlh.dlzi` je balíček
            nahodený v Kokpite, za ktorý ešte neprišla platba. Jerry, 26. 9.
            2026: „vytvoril som balíček, ale nevznikol dlh" — karta mu vtedy
            hlásila „nič nedlhuje", hoci klient dlžil 9 400. */}
        <div style={{ padding: "11px 13px", borderRadius: 11, background: mix(dlzi + dlh.dlzi > 0 ? C.red : C.green, 10), border: `1px solid ${mix(dlzi + dlh.dlzi > 0 ? C.red : C.green, 40)}` }}>
          <div style={{ fontSize: 17, fontWeight: 800, color: dlzi + dlh.dlzi > 0 ? C.red : C.green }}>
            {dlzi + dlh.dlzi > 0 ? `nezaplatené ${fmtCZK(dlzi + dlh.dlzi)}` : "nič nedlhuje"}
          </div>
          <div style={{ fontSize: 11, color: C.textMuted, marginTop: 3 }}>
            {dlh.dlzi > 0
              ? `${dlh.pocet === 1 ? "balíček" : `${dlh.pocet} balíčky`} za ${fmtCZK(dlh.zaBalicky)}${dlh.zaplatene ? `, zaplatené ${fmtCZK(dlh.zaplatene)}` : ", zatiaľ bez platby"}`
              : dlzi > 0
                ? `${poplatkyKlienta.length} ${poplatkyKlienta.length === 1 ? "starý poplatok" : poplatkyKlienta.length < 5 ? "staré poplatky" : "starých poplatkov"}`
                : `zaplatené spolu ${fmtCZK(zaplatene)}`}
            {dlh.dlzi > 0 && dlzi > 0 ? ` · a ${fmtCZK(dlzi)} starý poplatok` : ""}
          </div>
          {/* „+ X zapísané v Kokpite" je od 28. 10. 2026 preč: `zaplatene` je už
              CELÁ kniha (do 9/2026 archív PTmindera, od 10/2026 Kokpit —
              `spojPlatby`), takže riadok pripočítaval platby Kokpitu druhýkrát. */}
          {/* SMS rovno odtiaľto (Jerry, 1. 10. 2026: „strašne mi chýba
              možnosť poslať SMS priamo v profile"). Doteraz sa to dalo len
              z dlaždice na dashboarde — teda z inej obrazovky, než na ktorej
              človek dlh číta.

              Tlačidlo sa kreslí LEN keď je na stránke čo zaplatiť — QR na
              nulu je výzva na omyl, to isté pravidlo, podľa ktorého platobný
              blok chýba aj na stránke klienta.

              21. 10. 2026 k vlastnému dlhu pribudol dlh tých, ZA KTORÝCH
              klient platí (`plati_za`): Jakub Kaňovský sám nedlžil nič,
              takže tlačidlo tu nebolo — a pritom jeho odkaz pýtal 14 802 Kč
              za seba aj za Annu. Suma v texte sa nepíše, ale podľa nej sa
              rozhoduje, či sa SMS vôbec dá poslať. */}
          {dlzi + dlh.dlzi + dlhZaKoho > 0 && (
            <div style={{ marginTop: 9, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <SmsKlientovi
                meno={meno}
                trener={c?.primaryTrainer || ""}
                platba={{ suma: dlzi + dlh.dlzi + dlhZaKoho, datum: datumDlhu }}
                maly
              />
              {/* Faktúra rovno z dlhu (Jerry, 23. 10. 2026: „mal by som mať
                  možnosť vystaviť mu faktúru alebo poslať SMS"). Na najnovší
                  nezaplatený balíček a na sumu, ktorá na ňom chýba. */}
              {onFaktura && (() => {
                const posledny = mojeDlhy.filter((d) => d.zdroj === "kokpit" && d.id).sort((a, b) => b.den.localeCompare(a.den))[0];
                if (!posledny) return null;
                return (
                  <button
                    onClick={() => onFaktura(fakturaZBalicka(meno, { id: posledny.id, nazov: posledny.nazov, cena: posledny.cena, platnostOd: posledny.den }, data.dlhy))}
                    title={`Faktúra na ${nazovProduktu(posledny.nazov)} z ${fmtDMY(posledny.den)} — ${fmtCZK(posledny.doplatit)}`}
                    style={{ padding: "4px 10px", borderRadius: 7, fontSize: 11.5, cursor: "pointer", border: `1px solid ${C.border}`, background: "none", color: C.text, fontFamily: "inherit" }}
                  >
                    faktúra · {fmtCZK(posledny.doplatit)}
                  </button>
                );
              })()}
            </div>
          )}
        </div>

        {balickyChyba && (
          <div role="alert" style={{ padding: "9px 12px", borderRadius: 10, background: mix(C.orange, 14), border: `1px solid ${mix(C.orange, 55)}`, color: C.text, fontSize: 12, lineHeight: 1.5 }}>
            <b>Balíčky z Kokpitu sa nenačítali</b> — hodiny môžu byť zlé.{" "}
            <button onClick={() => void nacitajBalicky()} style={{ ...navrhTlacidlo, marginLeft: 4 }}>Skúsiť znova</button>
          </div>
        )}

        {c && c.packageTotal > 0 && (
          <div style={{ padding: "11px 13px", borderRadius: 11, background: mix(C.accent, 10), border: `1px solid ${mix(C.accent, 40)}` }}>
            <div style={{ fontSize: 17, fontWeight: 800, color: C.accentLight }}>
              {vetaZostatku(c.packageRemaining - mimoExportu, c.packageOdvodeny || mimoExportu > 0)}
            </div>
            <div style={{ fontSize: 11, color: C.textMuted, marginTop: 3 }}>
              {nazovProduktu(c.membership) || `z ${c.packageTotal}`}
              {c.packageValidTo ? ` · do ${fmtDMY(c.packageValidTo)}` : ""}
            </div>
            {/* Kedy dôjde. Pri objednaných termínoch je to dátum, nie odhad —
                a karta to rozlišuje slovom, lebo podľa toho sa volá klientovi. */}
            {odhadDojde && (
              <div style={{ fontSize: 11.5, color: C.text, marginTop: 6, lineHeight: 1.5 }}>
                {odhadDojde.iste ? (
                  <>
                    <span style={{ color: C.textDim }}>vyčerpá objednanými termínmi</span>{" "}
                    <b>{fmtDMY(odhadDojde.od)}</b>
                    <span style={{ color: C.textDim }}> ({tyzdne(odhadDojde.tyzdneOd)})</span>
                  </>
                ) : (
                  <>
                    <span style={{ color: C.textDim }}>približne dôjde</span>{" "}
                    <b>{fmtDMY(odhadDojde.od)} – {fmtDMY(odhadDojde.do)}</b>
                    <span style={{ color: C.textDim }}>
                      {" "}({odhadDojde.tyzdneOd === odhadDojde.tyzdneDo
                        ? tyzdne(odhadDojde.tyzdneOd)
                        : `${odhadDojde.tyzdneOd}–${odhadDojde.tyzdneDo} ${slovoTyzden(odhadDojde.tyzdneDo)}`})
                    </span>
                  </>
                )}
                {/* Platnosť, ktorá skončí skôr, odhad popiera — povedz to rovno,
                    inak karta sľubuje hodiny, ktoré klient nestihne vyčerpať. */}
                {c.packageValidTo && c.packageValidTo.slice(0, 10) < odhadDojde.od && (
                  <div style={{ color: C.orange, fontSize: 10.5, marginTop: 2 }}>
                    platnosť ale končí skôr — {fmtDMY(c.packageValidTo)}
                  </div>
                )}
              </div>
            )}
            {mimoExportu > 0 && (
              <div style={{ fontSize: 10.5, color: C.textDim, marginTop: 4, lineHeight: 1.45 }}>
                Zostatok {hodinyKratko(c.packageRemaining)} ešte nezahŕňa {mimoExportu} {mimoExportu === 1 ? "tréning" : mimoExportu < 5 ? "tréningy" : "tréningov"} z kalendára, ktoré sa práve odtrénovali.
              </div>
            )}
            {/* SMS O HODINÁCH — aj odtiaľto, nielen z Kalendára.
                Jerry, 2. 10. 2026: „počas balíčka po tréningu — kde nájdem
                možnosť, aby som mu tú SMS poslal?" Nenašiel, lebo tlačidlo
                bolo len v karte „Balíček dojde" v Kalendári, teda na inej
                obrazovke, než na ktorej sa na zostatok pozerá. Text sa skladá
                sám podľa zostatku — zostávajú hodiny, dochodený, nad rámec. */}
            <div style={{ marginTop: 9 }}>
              <SmsKlientovi
                meno={meno}
                zostatok={c.packageRemaining - mimoExportu}
                trener={c.primaryTrainer}
                odvodene={c.packageOdvodeny}
                maly
              />
            </div>
          </div>
        )}

        {/*
          AKO SA CÍTI — jediné miesto v appke, ktoré meria ZMENU STAVU.
          Tržby a dochádzka hovoria o vernosti, nie o výsledku. Odpovedá si
          klient sám na svojej stránke (viď pocitovka.ts), preto to Jerryho
          nestojí ani klik — to bol jediný dôvod, prečo sa meranie 24. 9.
          2026 zrušilo. Pýta sa na TIE ISTÉ oblasti, ktoré si označil
          v anamnéze, takže graf má odkiaľ začať.
        */}
        {!!pocity.pocet && (
          <div style={{ padding: "10px 12px", borderRadius: 10, border: `1px solid ${mix(C.border, 110)}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
              <div style={{ fontSize: 11, letterSpacing: 0.7, textTransform: "uppercase", color: C.textDim }}>Ako sa cíti</div>
              <div style={{ fontSize: 10.5, color: C.textDim }}>
                {fmtDMY(pocity.posledne?.datum || "")}{pocity.pocet > 1 ? ` · ${pocity.pocet}×` : ""}
              </div>
            </div>

            <GrafPocitov rady={pocity.rady} />

            {pocity.rady.map((r, i) => {
              const farba = !r.body.length || r.body.length < 2 || r.lepsieO === 0
                ? C.textMuted : r.lepsieO > 0 ? C.green : C.orange;
              return (
                <div key={r.kluc} style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 5 }}>
                  <span style={{ width: 9, height: 9, borderRadius: 2, background: FARBY_POCITOV[i % FARBY_POCITOV.length], flexShrink: 0 }} />
                  <span style={{ flexGrow: 1, minWidth: 0, fontSize: 12, color: C.textMuted }}>{r.nazov}</span>
                  <span style={{ fontSize: 14, fontWeight: 700, color: C.text, fontVariantNumeric: "tabular-nums" }}>{r.posledna}</span>
                  <span style={{ fontSize: 10.5, color: farba, minWidth: 40, textAlign: "right" }}>
                    {r.body.length < 2 ? "prvé" : r.lepsieO === 0 ? "=" : `${r.lepsieO > 0 ? "▼" : "▲"} ${Math.abs(r.lepsieO)}`}
                  </span>
                </div>
              );
            })}

            {pocity.posun && (
              <div style={{ fontSize: 12, color: C.textMuted, marginTop: 8 }}>
                Zmenu k lepšiemu cíti: <b style={{ color: C.text }}>{pocity.posun.text}</b>
                <span style={{ color: C.textDim }}> · {fmtDMY(pocity.posun.datum)}</span>
              </div>
            )}

            {/* Vlastnými slovami — to je to, čo z čísel nevyčítaš. */}
            {pocity.odkazy.slice(0, 3).map((o) => (
              <div key={o.datum} style={{ marginTop: 7, paddingLeft: 9, borderLeft: `2px solid ${mix(C.accent, 55)}` }}>
                <div style={{ fontSize: 12, color: C.text, lineHeight: 1.5 }}>„{o.text}“</div>
                <div style={{ fontSize: 10, color: C.textDim }}>{fmtDMY(o.datum)}</div>
              </div>
            ))}

            <div style={{ fontSize: 10.5, color: C.textDim, marginTop: 8, lineHeight: 1.5 }}>
              {pocity.rady.every((r) => r.body.length < 2)
                ? "Prvé hodnotenie — porovnávať sa zatiaľ nemá s čím."
                : "Nižšie číslo je lepšie; šípka porovnáva s prvou odpoveďou."}
            </div>
          </div>
        )}

        {c && (
          <div style={{ fontSize: 12, color: C.textMuted, lineHeight: 1.95 }}>
            {/* Narodeniny s odpočtom namiesto „chodí od" (Jerry, 23. 9.):
                deň, kedy začal chodiť, sa nedá použiť na nič — narodeniny áno. */}
            {c.narodeniny ? (
              <div>
                <span style={{ color: C.textDim }}>narodeniny</span> {fmtDMY(c.narodeniny)}
                {doNarodenin(c.narodeniny) != null && (
                  <span style={{ color: doNarodenin(c.narodeniny)! <= 14 ? C.accentLight : C.textDim }}>
                    {" "}· {doNarodenin(c.narodeniny) === 0 ? "dnes!" : `o ${Sk.dni(doNarodenin(c.narodeniny))}`}
                  </span>
                )}
              </div>
            ) : (
              <div style={{ color: C.textDim }}>narodeniny nezapísané</div>
            )}
            {spolu && spolu.text && (
              <div title={spolu.zdroj === "ptminder" ? "Začiatok z registrácie (archív) — Kokpit má tréningy od roku 2025." : "Od prvého tréningu v Kokpite."}>
                <span style={{ color: C.textDim }}>{spolu.skoncila ? "spolupráca trvala" : "spolupracujeme"}</span> {spolu.text}
                <span style={{ color: C.textDim }}> · od {fmtDMY(spolu.od)}{spolu.skoncila ? ` do ${fmtDMY(spolu.koniec)}` : ""}</span>
              </div>
            )}
            {spolu && spolu.lekcie > 0 && (
              <div title={spolu.lekciePred ? `${spolu.lekciePred} z nich pred rokom 2025 — z archívu; Kokpit má tréningy od 3. 1. 2025.` : "Tréningy v Kokpite."}>
                <span style={{ color: C.textDim }}>lekcií spolu</span> {spolu.lekcie}
                {spolu.lekciePred > 0 && <span style={{ color: C.textDim }}> · z toho {spolu.lekciePred} pred rokom 2025</span>}
              </div>
            )}
            {/* Dni od posledného tréningu sem z tabuľky zdravia (Jerry,
                23. 9. 2026). Je to prvé, na čo sa človek pozerá, a v tabuľke
                to bolo až štvrté. Dochádzka a hodinovka išli opačným smerom —
                do tabuľky, kde majú vedľa seba priemer klientely. */}
            {rytmus.dni != null && (
              <div>
                <span style={{ color: C.textDim }}>naposledy</span>{" "}
                <span style={{ color: rytmus.farba, fontWeight: 600 }}>
                  {rytmus.dni === 0 ? "dnes" : `pred ${rytmus.dni} dňami`}
                </span>
                {rytmus.obvykle != null && (
                  <span style={{ color: C.textDim }}> · chodí každých {rytmus.obvykle} dní</span>
                )}
              </div>
            )}
            {c.zdrojKto && <div><span style={{ color: C.textDim }}>{podlaRodu(c.zdrojKto, { m: "priviedol", z: "priviedla", neutralne: "odporúčanie od" })}</span> {c.zdrojKto}</div>}
            {/* ZMLUVA 6M (Jerry, 10. 11. 2026: „stačilo by pridať len do
                profilu") — deň podpisu a odkaz; v 6M bez zmluvy to povie. */}
            {zmluvaKlienta ? (
              <div>
                <span style={{ color: C.textDim }}>zmluva 6M</span>{" "}
                <span style={{ color: C.green }}>podpísaná {fmtDMY(zmluvaKlienta.at.slice(0, 10))}</span>
                <span style={{ color: C.textDim }}> · </span>
                <a href={`/z/${zmluvaKlienta.token}`} target="_blank" rel="noreferrer" style={{ color: C.accentLight }}>{zmluvaKlienta.zdroj === "docuseal" ? "PDF" : "otvoriť"}</a>
              </div>
            ) : c.is6m ? (
              <div><span style={{ color: C.textDim }}>zmluva 6M</span> <span style={{ color: c.contractSigned ? C.green : C.orange }}>{c.contractSigned ? "podpísaná (mimo Kokpitu)" : "nepodpísaná — Workspace → Zmluvy"}</span></div>
            ) : null}
            <UpravitProfil
              meno={meno}
              c={c}
              email={kontaktMail}
              telefon={kontaktTelefon}
              zapis={zapisOverride}
              onUlozene={() => { oznam("klienti"); oznam("peniaze"); }}
              onPremenovane={(nove) => { setMeno(nove); oznam("klienti"); oznam("peniaze"); oznam("kalendar"); }}
              dohoda={data.clientOverrides?.[meno]?.dohodaBalicka || ""}
            />
          </div>
        )}

        {/* KONTAKT PATRÍ K MENU, NIE DO POZNÁMOK.
            Jerry, 28. 9. 2026: „potrebujem v profile klienta nájsť niečo ako
            upraviť profil, pretože Martin Vaško má zlý mail." Úprava
            existovala — v záložke poznámky, kam sa pri tejto otázke nikto
            nepozrie. Mail je pritom to, na čo odchádza faktúra aj výpis
            hodín; keď je zlý, klient nedostane nič a appka o tom nevie. */}
        <KontaktKlienta meno={meno} />

        {/* Kalendár v mobile (7. 10. 2026) — klient odoberá LEN svoje tréningy. */}
        <KalendarVMobile meno={meno} trener={c?.primaryTrainer || ""} />

        {/* SMS po úvodnom aj z profilu (Jerry, 28. 10. 2026: „včera bola na
            úvodnom Linda Muth — na profile potrebujem možnosť poslať SMS po
            úvodnom tréningu"). To isté okno ako v notifikácii; po odoslaní sa
            zavrie aj ona. */}
        <SmsPoUvodnomDlazdica meno={meno} kalUdalosti={kalUdalosti || []} acks={data.anomalyAck || {}} />

        <button onClick={() => setDetaily(!detaily)} style={{ ...navrhTlacidlo, textAlign: "left" }}>
          {detaily ? "Skryť detaily ▴" : `Ďalších ${dalsichUdajov} údajov ▾`}
        </button>
        {detaily && c && (
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
            {stitky(c, dopyt, priviedol, poplatkyKlienta, btcSats?.[meno], spolu, zmluvaKlienta).map((x) => (
              <span key={x.k} title={x.info} style={{
                fontSize: 10.5, padding: "3px 7px", borderRadius: 6,
                background: mix(x.farba || C.border, 20), color: x.farba || C.textMuted,
                border: `1px solid ${mix(x.farba || C.border, 50)}`,
              }}>
                <span style={{ opacity: 0.7 }}>{x.k}</span> {x.v}
              </span>
            ))}
          </div>
        )}

        <div style={{ flexGrow: 1 }} />
        {/* MAZANIE JE VIDIEŤ.
            Prvá verzia ho schovala pod „Ďalších N údajov" — a Jerry ho
            nenašiel (24. 9. 2026), lebo pri klientovi bez údajov tam stálo
            „Ďalších 0 údajov" a nič nenaznačovalo, že je za tým ešte niečo.
            Schovaná akcia, ktorú človek potrebuje, je to isté ako žiadna.
            Je na konci stĺpca, oddelené od bežných odkazov a červené, aby sa
            nedalo pomýliť s nimi — a pýta si napísanie mena, takže omylom sa
            stlačiť nedá. */}
        {!mazemOtvorene ? (
          <div style={{ marginTop: 18, paddingTop: 12, borderTop: `1px solid ${mix(C.border, 60)}` }}>
            <button
              onClick={() => { setMazemOtvorene(true); setChyba(""); }}
              style={{
                padding: "5px 9px", borderRadius: 8, fontSize: 11,
                cursor: "pointer", textAlign: "left", fontFamily: "inherit",
                border: `1px solid ${mix(C.red, 40)}`, background: "transparent", color: C.red,
              }}
            >
              Zmazať klienta
            </button>
          </div>
        ) : (
          <div style={{ marginTop: 10, padding: "9px 10px", borderRadius: 9, border: `1px solid ${mix(C.red, 45)}`, background: mix(C.red, 8) }}>
            <div style={{ fontSize: 11, color: C.textMuted, lineHeight: 1.5 }}>
              Zmaže <b style={{ color: C.text }}>{meno}</b> zo všetkých tabuliek — tréningy, platby,
              balíčky, poznámky aj merania. <b style={{ color: C.red }}>Nedá sa vrátiť.</b>
            </div>
            <input
              value={potvrdMazanie}
              onChange={(e) => setPotvrdMazanie(e.target.value)}
              placeholder={`napíš ${meno}`}
              style={{ width: "100%", marginTop: 7, padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text }}
            />
            <div style={{ display: "flex", gap: 6, marginTop: 7 }}>
              <button onClick={() => void zmazKlienta()} disabled={mazem || potvrdMazanie.trim() !== meno} style={{
                padding: "5px 11px", borderRadius: 7, fontSize: 11.5, fontWeight: 700,
                cursor: potvrdMazanie.trim() === meno && !mazem ? "pointer" : "not-allowed",
                border: `1px solid ${mix(C.red, 55)}`,
                background: potvrdMazanie.trim() === meno ? mix(C.red, 16) : "transparent",
                color: potvrdMazanie.trim() === meno ? C.red : C.textDim,
              }}>{mazem ? "mažem…" : "Zmazať naozaj"}</button>
              <button onClick={() => { setMazemOtvorene(false); setPotvrdMazanie(""); }} style={{
                padding: "5px 11px", borderRadius: 7, fontSize: 11.5, cursor: "pointer",
                border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted,
              }}>Nechať tak</button>
            </div>
          </div>
        )}

      </div>

      <div style={{ flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0, borderTop: uzke ? `1px solid ${mix(C.border, 60)}` : undefined, paddingTop: uzke ? 12 : undefined }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", flexShrink: 0 }}>
          {!uzke && <div style={{ fontSize: 11, fontWeight: 700, color: C.textDim, letterSpacing: 0.5 }}>VŠETKO V ČASE</div>}
          {!uzke && <div style={{ flexGrow: 1 }} />}
          {/* Na telefóne jeden riadok, ktorý sa roluje: dva riadky zaberali 48 px nad osou času. */}
          <PrepinacFiltra uzke={uzke} zmena={filter}>
            {/* „Tréningy" a „Odkiaľ prišiel" sú preč (Jerry, 23. 9. 2026):
                prvé bolo to isté, čo „všetko" bez dvoch riadkov, druhé sa
                pozerá raz za život a kradlo miesto tomu, čo sa rieši denne. */}
            {([["zdravie", "zdravie"], ["vsetko", "všetko"], ["peniaze", "platby"], ["balicky", "balíčky"], ["anamneza", "anamnéza"], ["fotky", "fotky"], ["poznamky", "poznámky"]] as const).map(([id, l]) => (
              <button key={id} data-aktivna={filter === id ? "1" : undefined} onClick={() => setFilter(id)} style={{ ...prepinac(filter === id), flex: "none" }}>{l}</button>
            ))}
          </PrepinacFiltra>
          {filter === "vsetko" && (
            <div style={{ display: "inline-flex", border: `1px solid ${C.border}`, borderRadius: 9, overflow: "hidden", flex: "none", marginLeft: uzke ? "auto" : undefined }}>
              {([["zoznam", "☰ zoznam"], ["kalendar", "▦ kalendár"]] as const).map(([v, l]) => (
                <button key={v} type="button" onClick={() => zmenPohlad(v)} aria-pressed={pohladVsetko === v}
                  style={{ padding: "4px 9px", fontSize: 12, fontFamily: "inherit", border: "none", cursor: "pointer", background: pohladVsetko === v ? mix(C.text, 18) : "transparent", color: pohladVsetko === v ? C.text : C.textMuted, fontWeight: pohladVsetko === v ? 700 : 400 }}>{l}</button>
              ))}
            </div>
          )}
        </div>

        {/* Pridávanie patrí k svojej záložke (Jerry, 23. 9. 2026). Tlačidlo
            „nahodiť balíček" pri zozname tréningov je ponuka na vec, ktorú
            človek v tej chvíli nerieši — a pri piatich takých tlačidlách sa
            prestanú čítať všetky. */}
        {/* Nahodenie tréningu patrí k záložke „všetko" — tam sú termíny.
            Tréner sa predvyplní podľa toho, čí klient to je; zapísať sa dá
            len tomu, koho kalendár appka pozná (KALENDAR_TRENERA). */}
        {filter === "vsetko" && (
          <button
            onClick={() => {
              const bude = !pisemTrening;
              setPisemTrening(bude);
              if (bude) setTr({ den: dnesISO(), cas: "", minut: "60", trener: c?.primaryTrainer && KALENDAR_TRENERA[c.primaryTrainer] ? c.primaryTrainer : "Jerry" });
            }}
            style={{ ...navrhTlacidlo, marginTop: 10, alignSelf: "flex-start", borderColor: mix(C.green, 45), color: C.green, fontWeight: 600 }}
          >
            {pisemTrening ? "Zavrieť" : "+ Nahodiť tréning do kalendára"}
          </button>
        )}
        {filter === "balicky" && (
          <button onClick={() => setPisem(!pisem)} style={{ ...navrhTlacidlo, marginTop: 10, alignSelf: "flex-start", borderColor: mix(C.green, 45), color: C.green, fontWeight: 600 }}>
            {pisem ? "Zavrieť" : "+ Nahodiť balíček alebo členstvo"}
          </button>
        )}
        {/* ÚPRAVA BALÍČKA SA DÁ NÁJSŤ LEN VTEDY, KEĎ JE NA ŇU VIDIEŤ.
            Jerry, 12. 10. 2026 nad Dominikou: „nakoniec si zoberie 18 h
            a v profile všetko ani v Balíčkoch sa to nedá zmeniť." Dalo —
            ale len pod záložkou „balíčky", kde ju nehľadal. Odkaz vedie
            priamo tam a hovorí, koľko balíčkov tam na neho čaká. */}
        {filter === "vsetko" && !!mojeBalicky.length && (
          <button onClick={() => setFilter("balicky")} style={{ ...navrhTlacidlo, marginTop: 10, alignSelf: "flex-start" }}>
            {mojeBalicky.length === 1 ? "1 balíček" : `${mojeBalicky.length} balíčky`} · zmeniť veľkosť, cenu alebo platnosť →
          </button>
        )}
        {/* Bitcoin je pod Peniazmi vlastná záložka (Jerry, 23. 9. 2026).
            Do zoznamu platieb sa miešať nedá: v knihe je to satoshi, nie
            koruny, a jedna suma tam má dve hodnoty — vtedajšiu a dnešnú. */}
        {filter === "peniaze" && (
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10 }}>
            {([["platby", "všetky platby"], ["bitcoin", "₿ bitcoin"]] as const).map(([id, l]) => (
              <button key={id} onClick={() => setPenazSub(id)} style={prepinac(penazSub === id)}>{l}</button>
            ))}
            {penazSub === "platby" && (
              <button onClick={() => { setPisemPlatbu(!pisemPlatbu); setUpravaPlatby(""); }} style={{ ...navrhTlacidlo, borderColor: mix(C.green, 45), color: C.green, fontWeight: 600 }}>
                {pisemPlatbu ? "Zavrieť" : "+ Pridať platbu"}
              </button>
            )}
          </div>
        )}
        {filter === "peniaze" && spolocneFaktury.length > 0 && (
          <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 4 }}>
            {spolocneFaktury.map((x) => (
              <div key={x.cislo} style={{ fontSize: 12, color: C.textMuted, padding: "6px 9px", borderRadius: 8, border: `1px solid ${x.otvorena ? mix(C.accent, 35) : C.border}` }}>
                <b style={{ color: C.text }}>Faktúra {x.cislo}</b>
                {" · "}{x.platitel === meno ? `platí aj za ${x.ostatni.join(", ")}` : `platí ${x.platitel}`}
                {" · "}diel <b style={{ color: C.text }}>{x.diel.toLocaleString("cs-CZ")} Kč</b>
                {" · "}{x.storno ? "stornovaná" : x.otvorena ? `čaká na úhradu, splatná ${Number(x.splatnost.slice(8, 10))}. ${Number(x.splatnost.slice(5, 7))}.` : `uhradená${x.uhradene ? ` ${Number(x.uhradene.slice(8, 10))}. ${Number(x.uhradene.slice(5, 7))}.` : ""}`}
              </div>
            ))}
          </div>
        )}
        {filter === "peniaze" && (
          <PlatiZa meno={meno} mena={mena} hodnota={c?.platiZa || ""} zapis={zapisOverride} />
        )}
        {filter === "vsetko" && pisemTrening && <FormularTreningu t={tr} setT={setTr} pracujem={pracujem} onUloz={() => void nahodTrening()} />}
        {filter === "balicky" && pisem && <FormularBalicka f={f} setF={setF} pracujem={pracujem} onUloz={() => void pridaj()} />}
        {filter === "peniaze" && penazSub === "platby" && pisemPlatbu && !upravaPlatby && (
          <FormularPlatby
            p={pl}
            setP={setPl}
            pracujem={pracujem}
            onUloz={() => void pridajPlatbu()}
          />
        )}
        {chyba && <div style={{ fontSize: 12, color: chybaJeDobra ? C.green : C.red, marginTop: 8 }}>{chyba}</div>}

        {/* Na telefóne roluje CELÁ karta, nie os času vnútri nej — vnorené
            rolovanie sa prstom trafiť nedá a spodok profilu zostal
            nedostupný (Jerry, 30. 9. 2026: „v profile klienta sa mi nedá
            scrolovať"). */}
        <div style={{ flexGrow: 1, minHeight: 0, overflowY: uzke ? "visible" : "auto", marginTop: 10 }}>
          {filter === "zdravie" && zdravie && (
            <div style={{ display: "flex", flexDirection: "column", gap: 13 }}>
              {/* DVA PÁSY POD SEBOU — klient a priemer.
                  Jerry, 24. 9. 2026: „tá grafika porovnania s priemerom je
                  veľmi mätúca, sprav to rovnako ako v profile v Klientoch."
                  Mal pravdu a dôvod je konkrétny: jeden pás so sivou značkou
                  núti človeka odhadovať vzdialenosť značky od konca výplne,
                  a pri zrušených tréningoch sa navyše obracal, takže dlhší
                  pás raz znamenal viac a raz menej. Dva pásy pod sebou sa
                  čítajú bez počítania — vidno, ktorý je dlhší. */}
              {zdravie.signaly.map((sig) => {
                const pas = (meno: string, sirka: number, text: string, farba: string, hrubsi: boolean) => (
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ width: 62, fontSize: 10.5, color: C.textDim, textAlign: "right" }}>{meno}</span>
                    <div style={{ flex: 1, height: hrubsi ? 14 : 10, background: mix(C.border, 90), borderRadius: 7, overflow: "hidden" }}>
                      <div style={{ width: `${Math.max(2, sirka * 100)}%`, height: "100%", background: farba, borderRadius: 7 }} />
                    </div>
                    <span style={{
                      width: 92, fontSize: 11.5, textAlign: "right", fontVariantNumeric: "tabular-nums",
                      color: hrubsi ? C.text : C.textMuted, fontWeight: hrubsi ? 600 : 400,
                    }}>{text}</span>
                  </div>
                );
                const maPorovnanie = sig.tón !== "nevieme" && !!sig.priemerHodnota;
                return (
                  <div key={sig.id}>
                    <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 4 }}>{sig.nazov}</div>
                    {maPorovnanie ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        {pas("klient", sig.podiel, sig.hodnota, TON[sig.tón], true)}
                        {pas("Ø ostatní", sig.priemer, sig.priemerHodnota, mix(C.accent, 55), false)}
                      </div>
                    ) : (
                      <div style={{ fontSize: 13, color: C.textMuted }}>{sig.hodnota}</div>
                    )}
                    {!!sig.detail && (
                      <div style={{ fontSize: 10.5, color: C.textDim, marginTop: 5 }}>{sig.detail}</div>
                    )}
                  </div>
                );
              })}
              <div style={{ padding: "11px 13px", borderRadius: 10, background: mix(TON[zdravie.tón], 12), border: `1px solid ${mix(TON[zdravie.tón], 45)}`, fontSize: 12.5, color: C.textMuted, lineHeight: 1.55 }}>
                <b style={{ color: TON[zdravie.tón] }}>{zdravie.zaver}</b>
                <div style={{ fontSize: 11, color: C.textDim, marginTop: 5 }}>
                  Sivá značka na páse je to, s čím sa klient porovnáva — pri tempe a zrušeniach priemer klientely, pri medzere jeho vlastný rytmus. Appka nepredpovedá odchod, hovorí, čo sa zmenilo.
                </div>
              </div>
            </div>
          )}

          {/* RYTMUS PO MESIACOCH (Jerry, 24. 9. 2026).
              Tempo za 90 dní a dátum posledného tréningu nepovedia, či klient
              postupne spomaľuje, alebo mal jeden hluchý mesiac a vrátil sa.
              Mesiac bez tréningu je nula, nie vynechaný stĺpec — medzera je
              to jediné, čo je na takom klientovi zaujímavé. */}
          {filter === "vsetko" && pohladVsetko === "kalendar" && (
            <KalendarKlienta os={os} objednane={buduce} dnes={dnesPraha()} uzke={uzke} />
          )}
          {filter === "vsetko" && pohladVsetko !== "kalendar" && poMesiacoch.length > 1 && (
            <div style={{ marginBottom: 16 }}>
              <div style={hlavicka}>SEDENIA PO MESIACOCH</div>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: 72, marginTop: 8 }}>
                {poMesiacoch.map((m) => {
                  const max = Math.max(1, ...poMesiacoch.map((x) => x.pocet));
                  return (
                    <div key={m.mesiac} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3, minWidth: 0 }}>
                      <div style={{ fontSize: 10, color: m.pocet ? C.textMuted : C.textDim, fontVariantNumeric: "tabular-nums" }}>{m.pocet || ""}</div>
                      <div
                        title={`${m.mesiac}: ${m.pocet} ${m.pocet === 1 ? "tréning" : m.pocet < 5 ? "tréningy" : "tréningov"}`}
                        style={{
                          width: "100%", height: `${Math.max(2, (m.pocet / max) * 46)}px`,
                          background: m.pocet ? C.accent : mix(C.border, 120),
                          borderRadius: 3,
                        }}
                      />
                      <div style={{ fontSize: 9.5, color: C.textDim, whiteSpace: "nowrap" }}>{m.mesiac.slice(5)}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {filter === "vsetko" && pohladVsetko !== "kalendar" && buduce.map((z) => (
            <div key={z} style={{ ...riadok, color: C.blue }}>
              <span style={stlpecDen}>{fmtDMY(z.slice(0, 10))}</span>
              <span style={{ flex: 1 }}>objednané {z.slice(11, 16)} · z kalendára</span>
            </div>
          ))}

          {/* VLASTNÁ EVIDENCIA — to, čo Jerry nahodil v Kokpite.
              Doteraz sa nahodený balíček nikde nezobrazoval: zapísal sa do
              databázy a z obrazovky zmizol. Len tieto riadky sa dajú upraviť
              a zrušiť; PTminder pod nimi je export, nie zápisník. */}
          {/* POUKAZY V PROFILE (Jerry, 13. 12. 2026: „chcem, aby si mi predaný
              poukaz vložil aj do profilov do balíčkov"). Kupujúci vidí, čo
              kúpil a kto ho uplatnil; obdarovaný, od koho jeho balíček je.
              A kto prišiel s poukazom, tu ho aj uplatní. */}
          {filter === "balicky" && (
            <div style={{ marginBottom: 14 }}>
              {/* Predaj priamo z profilu kupujúceho (Jerry, 13. 12. 2026,
                  pri Ive Stoklaskovej: „ja to tu nevidím"). */}
              <PoukazyKarta key={`poukaz-${meno}`} poukazy={data.poukazy || []} mena={Object.keys(clients)} kupujuciPevny={meno} lenPredaj
                onZmena={() => { void nacitajBalicky(); }} onFaktura={onFaktura ? (f) => onFaktura(f) : undefined} />
              {mojePoukazy.length > 0 && <div style={hlavicka}>POUKAZY</div>}
              {mojePoukazy.map((p) => {
                const kupil = normName(p.kupujuci) === normName(meno);
                const farba = p.stav === "zaplateny" ? C.green : p.stav === "caka" ? C.orange : p.stav === "uplatneny" ? C.blue : C.textDim;
                const stav = p.stav === "zaplateny" ? "zaplatený, čaká na uplatnenie"
                  : p.stav === "caka" ? (p.sposob === "faktura" ? "čaká na úhradu faktúry" : "čaká na platbu z banky")
                  : p.stav === "uplatneny" ? (kupil ? `uplatnil(a) ${p.uplatnene?.klient} ${fmtDMY(p.uplatnene?.den || "")}` : `uplatnený ${fmtDMY(p.uplatnene?.den || "")}`)
                  : p.stav === "prepadol" ? "prepadol" : "zrušený";
                return (
                  <div key={p.cislo} style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap", padding: "7px 0", borderBottom: `1px solid ${mix(C.border, 35)}`, fontSize: 12.5 }}>
                    <span style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 11.5, color: C.accentLight, background: mix(C.accent, 14), borderRadius: 6, padding: "1px 6px" }}>{p.cislo}</span>
                    <span style={{ fontWeight: 600 }}>{popisPoukazu(p)}</span>
                    <span style={{ color: C.textMuted, fontSize: 11.5, flex: "1 1 200px" }}>
                      {kupil ? `kúpil(a) ${fmtDMY(p.predane)} za ${fmtCZK(p.cena)}` : `darček od ${p.kupujuci} (${fmtDMY(p.predane)})`}
                      {p.stav !== "uplatneny" && p.stav !== "zruseny" ? ` · platí do ${fmtDMY(p.platiDo)}` : ""}
                      {p.poznamka ? ` · ${p.poznamka}` : ""}
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: farba }}>{stav}</span>
                  </div>
                );
              })}
              <UplatnitPoukazom klient={meno} poukazy={(data.poukazy || []).filter((p) => normName(p.kupujuci) !== normName(meno))} onZmena={() => { void nacitajBalicky(); oznam("peniaze"); }} />
            </div>
          )}

          {filter === "balicky" && !!mojeBalicky.length && (
            <div style={{ marginBottom: 14 }}>
              {dlh.dlzi > 0 && (
                <div style={{ margin: "0 0 10px", padding: "9px 11px", borderRadius: 9, border: `1px solid ${mix(C.orange, 45)}`, background: mix(C.orange, 8) }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: C.orange }}>Dlží {fmtCZK(dlh.dlzi)}</span>
                  <span style={{ fontSize: 11.5, color: C.textMuted }}>
                    {" "}— {dlh.pocet === 1 ? "balíček" : `${dlh.pocet} balíčky`} za {fmtCZK(dlh.zaBalicky)}
                    {dlh.zaplatene ? `, zaplatené ${fmtCZK(dlh.zaplatene)}` : ", zatiaľ bez platby"}
                    {" "}(od {fmtDMY(dlh.od)})
                  </span>
                </div>
              )}
              {/* FAKTÚRA NA ČOKOĽVEK, NIELEN NA NAHODENÝ BALÍČEK.
                  Jerry, 7. 10. 2026 nad Petrom Baťom: „nedá sa vystaviť
                  faktúra na úvodný tréning, niekde v profile a ešte nevieme
                  kde by mala byť tá možnosť." Patrí sem, k peniazom klienta:
                  tu sa nahadzujú balíčky aj vidí dlh. Úvodný má vlastné
                  tlačidlo, lebo je to najčastejší prípad; druhé otvorí
                  prázdny formulár na čokoľvek iné. */}
              {onFaktura && (
                <div style={{ margin: "0 0 10px", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ fontSize: 11.5, color: C.textDim }}>Vystaviť faktúru:</span>
                  <button
                    onClick={() => onFaktura({ klient: meno, popis: "Úvodní trénink", cena: UVODNY.cenaCzk })}
                    style={{ padding: "5px 11px", borderRadius: 7, fontSize: 11.5, fontWeight: 600, cursor: "pointer", border: `1px solid ${C.border}`, background: "none", color: C.text, fontFamily: "inherit" }}
                  >
                    úvodný tréning · {fmtCZK(UVODNY.cenaCzk)}
                  </button>
                  <button
                    onClick={() => onFaktura({ klient: meno, popis: "", cena: 0 })}
                    style={{ padding: "5px 11px", borderRadius: 7, fontSize: 11.5, cursor: "pointer", border: `1px solid ${C.border}`, background: "none", color: C.textMuted, fontFamily: "inherit" }}
                  >
                    iné…
                  </button>
                </div>
              )}
              {ponukniFakturu && onFaktura && (
                <div style={{ margin: "0 0 10px", padding: "9px 11px", borderRadius: 9, border: `1px solid ${mix(C.accentLight, 40)}`, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12.5, color: C.text }}>
                    Nahodený <b>{nazovProduktu(ponukniFakturu.nazov)}</b>{ponukniFakturu.cena ? ` za ${fmtCZK(ponukniFakturu.cena)}` : ""}. Chceš naň faktúru?
                  </span>
                  <button
                    onClick={() => { onFaktura(fakturaZBalicka(meno, { id: ponukniFakturu.id, nazov: ponukniFakturu.nazov, cena: ponukniFakturu.cena }, data.dlhy)); setPonukniFakturu(null); }}
                    style={{ padding: "6px 12px", borderRadius: 8, fontSize: 12.5, fontWeight: 600, cursor: "pointer", border: `1px solid ${mix(C.accent, 45)}`, background: mix(C.accent, 12), color: C.accentLight, fontFamily: "inherit" }}
                  >
                    Vystaviť faktúru
                  </button>
                  <button
                    onClick={() => setPonukniFakturu(null)}
                    style={{ background: "none", border: "none", color: C.textDim, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}
                  >
                    netreba
                  </button>
                </div>
              )}
              {/* ZDROJ SA PRI RIADKU NEPÍŠE. Skúsil som to 12. 10. 2026
                  („· z PTmindera") a Jerry si to prečítal ako „toto je
                  export, nesiahaj naň" — hoci je to presne ten riadok,
                  ktorý sa upravuje. Odkiaľ balíček prišiel, je otázka na
                  kartu Balíčky v Prechode, nie na profil. */}
              <div style={hlavicka}>BALÍČKY KLIENTA — TU SA UPRAVUJÚ</div>
              {mojeBalicky.map((b, iB) => {
                /**
                 * Tréningy nahodeného balíčka. Na osi času nestojí — tá číta
                 * PTminder — takže sa berú podľa jeho vlastnej platnosti.
                 * Keď koniec zapísaný nie je, obdobie končí začiatkom
                 * nasledujúceho balíčka (zoznam je zoradený od najnovšieho,
                 * takže ten „nasledujúci" je o index nižšie).
                 */
                const doDna = b.platnost_do || (iB > 0 ? mojeBalicky[iB - 1].platnost_od : "");
                const tre = treningyVBalicku(os, b.platnost_od, doDna || undefined);
                const otvorene = rozbalenyBalicek === `kokpit-${b.id}`;
                return (
                <div key={b.id}>
                  <div style={riadok}>
                    <span style={stlpecDen}>{denVTyzdni(b.platnost_od)} {fmtDMY(b.platnost_od)}</span>
                    <span style={{ flex: 1 }}>
                      {nazovProduktu(b.nazov)}
                      <span style={{ color: C.textDim }}>
                        {b.hodiny ? ` · ${b.hodiny} h` : ""}
                        {b.platnost_do ? ` · do ${fmtDMY(b.platnost_do)}` : ""}
                        {b.poznamka ? ` · ${b.poznamka}` : ""}
                      </span>
                    </span>
                    {!!b.cena_czk && <span style={{ color: C.textMuted }}>{fmtCZK(b.cena_czk)}</span>}
                    {!!tre.length && (
                      <button
                        onClick={() => setRozbalenyBalicek((s) => (s === `kokpit-${b.id}` ? "" : `kokpit-${b.id}`))}
                        title="Tréningy v rámci tohto balíčka"
                        style={{ background: "none", border: "none", padding: 0, color: C.accentLight, fontFamily: "inherit", fontSize: 11, cursor: "pointer", whiteSpace: "nowrap" }}
                      >
                        {otvorene ? "▾" : "▸"} {tre.length}× tréning
                      </button>
                    )}
                    {onFaktura && (
                      <button
                        onClick={() => onFaktura(fakturaZBalicka(meno, { id: b.id, nazov: b.nazov, cena: b.cena_czk, platnostOd: b.platnost_od }, data.dlhy))}
                        title="Vystaviť faktúru na tento balíček"
                        style={{ background: "none", border: "none", padding: 0, color: C.accentLight, fontFamily: "inherit", fontSize: 11.5, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 2 }}
                      >
                        faktúra
                      </button>
                    )}
                    {!!b.hodiny && !!b.cena_czk && !(b.poznamka || "").includes("ukončené") && jePredplatne(b.nazov) && (
                      <button
                        onClick={() => { setUkoncenie(null); setPredlzenie(""); setUkonceniePr((u) => (u?.id === b.id ? null : { id: b.id, nevycerpane: Math.max(0, Number(b.hodiny) - tre.filter((t) => t.den <= dnesISO()).length) })); }}
                        title="Klient končí pred koncom 6 mesiacov — poplatok 30 % alebo prevod hodín na inú osobu (zmluva čl. 4.9–4.10)"
                        style={{ background: "none", border: "none", padding: 0, color: C.orange, fontFamily: "inherit", fontSize: 11.5, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 2, whiteSpace: "nowrap" }}
                      >
                        ukončiť predčasne
                      </button>
                    )}
                    {!!b.hodiny && !!b.cena_czk && !(b.poznamka || "").includes("ukončené") && !jePredplatne(b.nazov) && (
                      <button
                        onClick={() => setUkoncenie((u) => {
                          if (u?.id === b.id) return null;
                          /**
                           * ODTRÉNOVANÉ BERIEM Z KARTY, NIE Z DÁTUMOV BALÍČKA.
                           * Radek Baláž, 13. 10. 2026: tréningy medzi 15. 9. a dneškom
                           * boli štyri, ale balíček prevzal aj 10. 9. z vyčerpaného
                           * predošlého — karta hovorila 13 h, formulár by ponúkol 14.
                           * Pri najnovšom balíčku platí číslo z karty; staršie nemajú
                           * vlastný zostatok, tam zostáva počet podľa dátumov.
                           */
                          const zKarty = iB === 0 && c && Number.isFinite(c.packageRemaining) ? b.hodiny! - (c.packageRemaining - mimoExportu) : null;
                          const odtrenovane = zKarty != null ? Math.max(0, Math.min(b.hodiny!, zKarty)) : tre.filter((t) => t.den <= dnesISO()).length;
                          return { id: b.id, odtrenovane };
                        })}
                        title="Klient končí — balíček sa uzavrie a nevyčerpané hodiny sa vrátia"
                        style={{ background: "none", border: "none", padding: 0, color: C.orange, fontFamily: "inherit", fontSize: 11.5, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 2, whiteSpace: "nowrap" }}
                      >
                        ukončiť a vrátiť
                      </button>
                    )}
                    {!!b.platnost_do && !(b.poznamka || "").includes("ukončené") && (
                      <button
                        onClick={() => { setUkoncenie(null); setPredlzenie((x) => (x === b.id ? "" : b.id)); }}
                        title="Freeze — zranenie, choroba (do 8 týždňov) alebo dovolenka (raz, do 7 dní). Posunie koniec platnosti."
                        style={{ background: "none", border: "none", padding: 0, color: C.accentLight, fontFamily: "inherit", fontSize: 11.5, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 2, whiteSpace: "nowrap" }}
                      >
                        predĺžiť
                      </button>
                    )}
                    <Upravit
                      naUpravu={() => {
                        setUkoncenie(null);
                        setUpravaBalicka(b.id); setPisem(false);
                        setF({
                          nazov: b.nazov, hodiny: b.hodiny == null ? "" : String(b.hodiny),
                          platnostOd: b.platnost_od, platnostDo: b.platnost_do || "",
                          cenaCzk: b.cena_czk == null ? "" : String(b.cena_czk), poznamka: b.poznamka || "", zlava: "",
                        });
                      }}
                      naZrusenie={() => void zrusBalicek(b.id)}
                      pracujem={pracujem}
                      comu="balíček"
                      slovom="zmeniť"
                    />
                  </div>
                  {otvorene && (
                    <div style={{ margin: "2px 0 8px", paddingLeft: 12, borderLeft: `2px solid ${mix(C.accent, 30)}` }}>
                      {tre.map((t, i) => (
                        <div key={i} style={{ display: "flex", gap: 8, fontSize: 11.5, color: C.textMuted, padding: "2px 0" }}>
                          <span style={{ minWidth: 92, color: C.textDim, fontVariantNumeric: "tabular-nums" }}>{denVTyzdni(t.den)} {fmtDMY(t.den)}</span>
                          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {t.druh === "trening" ? `${t.cas ? cas24(t.cas) : "tréning"}${t.trener ? ` · ${t.trener}` : ""}${t.zdarma !== undefined ? " · zdarma" : ""}` : ""}
                          </span>
                          {t.druh === "trening" && t.zKalendara && <span style={{ fontSize: 10.5, color: C.blue }}>z kalendára</span>}
                        </div>
                      ))}
                    </div>
                  )}
                  {upravaBalicka === b.id && (
                    <FormularBalicka f={f} setF={setF} pracujem={pracujem} onUloz={() => void upravBalicek(b.id)} popis="Uložiť zmenu" />
                  )}
                  {ukonceniePr?.id === b.id && (
                    <FormularUkonceniaPredplatneho
                      meno={meno} mena={mena} cena={Number(b.cena_czk)} platnostOd={b.platnost_od}
                      mesiac={mesiacZavazku([
                        ...mojeBalicky.filter((x) => jePredplatne(x.nazov) && x.platnost_do).map((x) => ({ od: x.platnost_od, do: x.platnost_do! })),
                        ...(data.historiaBalickov || []).filter((h) => normName(h.client) === normName(meno) && jePredplatne(h.package) && h.validFrom && h.validTo).map((h) => ({ od: h.validFrom!, do: h.validTo! })),
                      ], b.platnost_od)}
                      nevycerpane={ukonceniePr.nevycerpane} pracujem={pracujem}
                      onZrus={() => setUkonceniePr(null)}
                      onUloz={(v) => ukonciPredplatne({ id: b.id, ...v })}
                    />
                  )}
                  {predlzenie === b.id && b.platnost_do && (
                    <FormularPredlzenia
                      platnostDo={b.platnost_do} pracujem={pracujem}
                      onZrus={() => setPredlzenie("")}
                      onUloz={(dni, dovod) => predlzBalicek(b.id, dni, dovod)}
                    />
                  )}
                  {ukoncenie?.id === b.id && (
                    <FormularUkoncenia
                      hodiny={Number(b.hodiny)} cena={Number(b.cena_czk)} platnostOd={b.platnost_od}
                      odtrenovane={ukoncenie.odtrenovane} pracujem={pracujem}
                      onZrus={() => setUkoncenie(null)}
                      onUloz={(v) => ukonciBalicek({ id: b.id, ...v })}
                    />
                  )}
                </div>
                );
              })}
              {!!historiaB.length && <div style={hlavicka}>STARŠIA HISTÓRIA</div>}
            </div>
          )}

          {/* ČO MU APPKA PONÚKA Z VÝPISU.
              Príjem, ktorý ešte nemá klienta a podľa mena alebo podľa sumy
              a dňa vyzerá na tohto človeka. Priradiť sa dá odtiaľto — doteraz
              sa to dalo len v kope alebo v Platbách z banky, teda inde, než
              kde človek rieši konkrétneho klienta (Jerry, 24. 9. 2026). */}
          {filter === "peniaze" && penazSub === "platby" && !!jehoCakajuce.length && (
            <div style={{ marginBottom: 14, padding: "10px 12px", borderRadius: 10, background: mix(C.accent, 8), border: `1px solid ${mix(C.accent, 35)}` }}>
              <div style={{ ...hlavicka, borderBottom: "none", padding: "0 0 6px", color: C.accentLight }}>
                Z VÝPISU — NEPRIRADENÉ, VYZERÁ TO NA NEHO
              </div>
              {jehoCakajuce.map((x) => (
                <div key={x.fioId} style={riadok}>
                  <span style={stlpecDen}>{fmtDMY(x.datum)}</span>
                  <span style={{ flex: 1, color: C.textMuted, fontSize: 11.5 }}>
                    {x.text.slice(0, 70)}
                    <span style={{ color: C.textDim }}>
                      {" · "}{x.zdrojNavrhu === "suma" ? "podľa sumy a dňa" : x.zdrojNavrhu === "naucene" ? "naučené" : x.zdrojNavrhu === "rucne" ? "už zapísaná ručne" : "podľa mena"}
                      {x.kandidati.length > 1 ? ` · ${x.kandidati.length} možností` : ""}
                    </span>
                  </span>
                  <span style={{ color: C.green, fontWeight: 700 }}>{fmtCZK(x.suma)}</span>
                  <button onClick={() => void priradPrijem(x.fioId)} disabled={pracujem} style={{
                    padding: "5px 11px", borderRadius: 8, fontSize: 11.5, fontWeight: 700,
                    cursor: pracujem ? "not-allowed" : "pointer",
                    border: `1px solid ${mix(C.green, 50)}`, background: mix(C.green, 12), color: C.green,
                  }}>
                    Je to jeho
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* VLASTNÉ PLATBY — banka z výpisu a hotovosť zo zošita.
              Hotovosť sa dá opraviť aj zrušiť, riadok z banky nie: jeho
              pravdou je výpis a najbližší import by opravu aj tak prepísal. */}
          {filter === "peniaze" && penazSub === "platby" && !!mojePlatby.length && (
            <div style={{ marginBottom: 14 }}>
              <div style={hlavicka}>V KOKPITE</div>
              {mojePlatby.map((x) => (
                <div key={x.id}>
                  <div style={riadok}>
                    <span style={stlpecDen}>{fmtDMY(x.datum)}</span>
                    <span style={{ flex: 1, color: C.green }}>
                      {SPOSOB[x.sposob] || x.sposob}
                      {x.fio_id ? <span style={{ color: C.textDim }}> · z výpisu</span> : ""}
                      {x.poznamka ? <span style={{ color: C.textDim }}> · {x.poznamka}</span> : ""}
                    </span>
                    <span style={{ color: C.green, fontWeight: 700 }}>{fmtCZK(x.suma_czk)}</span>
                    {/* ROZDELIŤ MEDZI KLIENTOV (Jerry, 21. 10. 2026: „som
                        schopný to rozdeliť aj v Kokpite?"). Bankový pohyb sa
                        delí nad výpisom, ale bitcoinová platba žiadny riadok
                        výpisu nemá — a tá je práve tá, pri ktorej jeden platí
                        za dvoch. */}
                    <button
                      onClick={() => { setDelimPlatbu(delimPlatbu === x.id ? "" : x.id); setUpravaPlatby(""); setPisemPlatbu(false); }}
                      title="Rozdeliť túto platbu medzi viacerých klientov"
                      style={{ ...navrhTlacidlo, fontSize: 11 }}
                    >
                      {delimPlatbu === x.id ? "zavrieť" : "rozdeliť"}
                    </button>
                    <button
                      onClick={() => { setPresunPlatbu(presunPlatbu === x.id ? "" : x.id); setDelimPlatbu(""); setUpravaPlatby(""); setPisemPlatbu(false); }}
                      title="Platba je priradená zlému klientovi — presunúť ju správnemu"
                      style={{ ...navrhTlacidlo, fontSize: 11 }}
                    >
                      {presunPlatbu === x.id ? "zavrieť" : "patrí inému"}
                    </button>
                    {x.fio_id ? <span style={{ width: 46 }} /> : (
                      <Upravit
                        naUpravu={() => {
                          setUpravaPlatby(x.id); setPisemPlatbu(false); setDelimPlatbu("");
                          setPl({ datum: x.datum.slice(0, 10), suma: String(x.suma_czk), sposob: x.sposob, poznamka: x.poznamka || "" });
                        }}
                        naZrusenie={() => void zrusPlatbu(x.id)}
                        pracujem={pracujem}
                        comu="platbu"
                      />
                    )}
                  </div>
                  {delimPlatbu === x.id && (
                    <RozdelitPlatbu
                      id={x.id}
                      platitel={meno}
                      suma={Math.round(x.suma_czk)}
                      mena={mena}
                      zaKoho={menaPlatiZa(c?.platiZa).map((m) => ({ klient: m, dlzi: dlhJednehoKlienta(data.dlhy, m).dlzi }))}
                      onHotovo={() => { setDelimPlatbu(""); void nacitajPlatby(); oznam("peniaze"); }}
                    />
                  )}
                  {presunPlatbu === x.id && (
                    <PreraditPlatbu
                      id={x.id}
                      suma={Math.round(x.suma_czk)}
                      mena={mena.filter((m) => normName(m) !== normName(meno))}
                      onHotovo={() => { setPresunPlatbu(""); void nacitajPlatby(); oznam("peniaze"); }}
                    />
                  )}
                  {upravaPlatby === x.id && (
                    <FormularPlatby p={pl} setP={setPl} pracujem={pracujem} onUloz={() => void upravPlatbu(x.id)} popis="Uložiť zmenu" />
                  )}
                </div>
              ))}
              {!!historiaP.length && <div style={hlavicka}>STARŠIA HISTÓRIA</div>}
            </div>
          )}

          {/* BITCOIN — tá istá tabuľka ako v BTC appke, len pre jedného človeka.
              „Vtedy" je suma, za ktorú sa tréning predal; „dnes" je, čo tie
              satoshi stoja teraz. Bez kurzu sa druhý stĺpec netvrdí. */}
          {filter === "peniaze" && penazSub === "bitcoin" && (
            mojeBtc.length ? (
              <div>
                {(() => {
                  const sats = mojeBtc.reduce((a, x) => a + x.sats, 0);
                  const vtedy = mojeBtc.reduce((a, x) => a + x.vtedy, 0);
                  const dnes = satsNaCzk(sats, btc?.kurz ?? null);
                  const rozdiel = dnes === null ? null : dnes - vtedy;
                  return (
                    <div style={{ padding: "12px 14px", borderRadius: 11, background: mix(C.orange, 10), border: `1px solid ${mix(C.orange, 40)}`, marginBottom: 12 }}>
                      <div style={{ fontSize: 18, fontWeight: 800, color: C.orange }}>{sats.toLocaleString("cs-CZ")} sats</div>
                      <div style={{ fontSize: 12, color: C.textMuted, marginTop: 4 }}>
                        zaplatené {fmtCZK(vtedy)}
                        {dnes !== null && <> · dnes {fmtCZK(dnes)}</>}
                        {rozdiel !== null && vtedy > 0 && (
                          <span style={{ color: rozdiel >= 0 ? C.green : C.red, fontWeight: 700 }}>
                            {" "}({rozdiel >= 0 ? "+" : ""}{Math.round((rozdiel / vtedy) * 1000) / 10} %)
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 10.5, color: C.textDim, marginTop: 5 }}>
                        {mojeBtc.length} {mojeBtc.length === 1 ? "platba" : mojeBtc.length < 5 ? "platby" : "platieb"}
                        {btc?.kedy ? ` · kurz z ${fmtDMY(String(btc.kedy).slice(0, 10))}` : " · kurz nepoznáme, dnešná hodnota sa netvrdí"}
                      </div>
                    </div>
                  );
                })()}
                {mojeBtc.map((x, i) => (
                  <div key={i} style={riadok}>
                    <span style={stlpecDen}>{fmtDMY(x.datum)}</span>
                    <span style={{ flex: 1, color: C.orange }}>{x.sats.toLocaleString("cs-CZ")} sats</span>
                    <span style={{ color: C.textMuted }}>{fmtCZK(x.vtedy)}</span>
                    {x.dnes !== null && (
                      <span style={{ width: 96, textAlign: "right", color: x.dnes >= x.vtedy ? C.green : C.red, fontWeight: 700 }}>
                        → {fmtCZK(x.dnes)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <Prazdne>
                {btc?.platby?.length
                  ? "Tento klient v bitcoine neplatil. Platby sú v appke PSB Bitcoin."
                  : jeBeta()
                    ? "V bete bitcoin nie je. Beta je samostatný worker a nemá tajomstvo, ktorým sa Kokpit pýta BTC appky — v ostrom Kokpite sa načíta."
                    : "Bitcoinová kniha sa nenačítala."}
              </Prazdne>
            )
          )}

          {filter !== "poznamky" && filter !== "zdravie" && !(filter === "peniaze" && penazSub === "bitcoin") && (filter === "vsetko" ? (pohladVsetko === "kalendar" ? [] : os) : filter === "peniaze" ? historiaP : filter === "balicky" ? historiaB : [])
            .map((x, i, vsetky) => (
              <Fragment key={i}>
              {/* Podpis zmluvy 6M stojí na osi na svojom dni (Jerry, 10. 11. 2026). */}
              {filter === "vsetko" && zmluvaKlienta && naOsiPred(vsetky, i, zmluvaKlienta.at.slice(0, 10)) && <RiadokZmluvy z={zmluvaKlienta} />}
              <RiadokOsi
                key={i}
                u={x}
                stav={stavy.get(x)}
                treningy={x.druh === "balicekOd" ? treningyBalicka.get(x.den) : undefined}
                rozbalene={x.druh === "balicekOd" && rozbalenyBalicek === x.den}
                onRozbal={() => setRozbalenyBalicek((s) => (s === x.den ? "" : x.den))}
                pisemZdarma={zdarmaDen === x.den}
                dovod={zdarmaDovod}
                setDovod={setZdarmaDovod}
                pracujem={pracujem}
                onZdarma={(zrus) => (zrus || zdarmaDen === x.den ? void oznacZdarma(x.den, zrus) : (setZdarmaDen(x.den), setZdarmaDovod("")))}
                onZrusZapis={() => { setZdarmaDen(""); setZdarmaDovod(""); }}
                onDruh={x.druh === "trening" && (x.uvodny || prveDniTreningu.has(x.den)) ? (uvodny) => void zmenDruh(x.den, uvodny) : undefined}
              />
              {filter === "vsetko" && zmluvaKlienta && i === vsetky.length - 1 && naOsiPred(vsetky, vsetky.length, zmluvaKlienta.at.slice(0, 10)) && <RiadokZmluvy z={zmluvaKlienta} />}
              </Fragment>
            ))}

          {/* Výpis na poslanie klientovi — pod zoznamom, nie nad ním: najprv
              sa človek pozrie, potom sa rozhodne posielať. */}
          {filter === "vsetko" && os.length > 0 && (
            <VypisHodinPanel
              meno={meno} os={os} email={kontaktMail} zostatokTeraz={zostatokTeraz}
              trener={c?.primaryTrainer || ""}
              otvorHned={!!otvorVypis && normName(otvorVypis) === normName(meno)}
              onOtvorene={onVypisOtvoreny}
              mesiacov={c ? Math.round(mesiacovVztahu(c)) : 0}
              hodinSpolu={Math.round(c?.totalHours || 0)}
              tempo={c ? tempoMesacne(c) : 0}
              telefon={kontaktTelefon}
              dalsi={buduce[0] || ""}
              odkedy={(c?.firstSession || "").slice(0, 10)}
              // Cena posledného balíčka — predvyplní sa do QR, keď ju Jerry chce.
              cenaBalicka={[...mojeBalicky].find((b) => (b.cena_czk || 0) > 0)?.cena_czk || 0}
            />
          )}

          {filter === "anamneza" && <AnamnezaZhrnutie meno={meno} onOtvor={(m) => onOtvorAnamnezu?.(m)} />}

          {/* Fotky držania tela aj v profile (Jerry, 6. 10. 2026) — ďalšie
              fotenie sa nahrá tu, nemusí sa kvôli nemu otvárať anamnéza. */}
          {filter === "fotky" && <KartotekaFotiek meno={meno} uzke={uzke} trener={c?.primaryTrainer || ""} />}

          {filter === "poznamky" && (
            <>
              {/* ČO SA O KLIENTOVI VIE — a dá sa to sem napísať.
                  Jerry, 23. 9. 2026: „do profilu klienta by som potreboval
                  mať možnosť presne ako Dominika Križová." To, čo o nej
                  vtedy napísal Jarvisovi — prvá klientka PSB od 2022, pauza
                  kvôli tehotenstvu, doživotná 15% zľava — sa dá zapísať len
                  cez debatu s Jarvisom. Toto je to isté rovno v profile,
                  takže to nezávisí od toho, či sa Jarvisa niekto opýta. */}
              <ZapisOKlientovi
                zapis={zapisOverride}
                pociatocne={{
                  trainerNote: c?.trainerNote || "",
                  specialRate: !!c?.specialRate,
                  specialRateNote: c?.specialRateNote || "",
                  narodeniny: c?.narodeniny || "",
                }}
              />
              {c?.trainerNote && <Blok nadpis="Poznámka trénera">{c.trainerNote}</Blok>}
              {c?.precoNeprisiel && <Blok nadpis="Dôvod odchodu po úvodnom">{c.precoNeprisiel}</Blok>}
              {c?.duch && <Blok nadpis="Odchod">{c.duch}</Blok>}
              {c?.specialRateNote && <Blok nadpis="Špeciálna sadzba">{c.specialRateNote}</Blok>}
              {zavery.map((z, i) => (
                <Blok key={i} nadpis={`Záver z debaty · ${fmtDMY(z.datum)}`}>{z.zaver}</Blok>
              ))}
              <Dennik meno={meno} limit={12} />
            </>
          )}

        </div>
      </div>
    </div>
  );
}

/** Koľko dní do najbližších narodenín. null = dátum nedáva zmysel. */
/**
 * „1 týždeň / 2 týždne / 5 týždňov". Pri ROZPÄTÍ sa slovo riadi DRUHÝM
 * číslom — hovorí sa „2–3 týždne", nie „2–3 týždňov".
 */
function slovoTyzden(n: number): string {
  if (n === 1) return "týždeň";
  if (n >= 2 && n <= 4) return "týždne";
  return "týždňov";
}

function tyzdne(n: number): string {
  if (n <= 0) return "tento týždeň";
  return `${n} ${slovoTyzden(n)}`;
}

/**
 * ÚPRAVA PROFILU KLIENTA.
 *
 * Jerry, 1. 10. 2026: „v profile klienta mi chýba upravovanie profilu — čo
 * keď chcem niekomu prepísať narodeniny alebo meno, mailovú adresu? Viem
 * meniť fakturačné údaje, ale žiadne iné."
 *
 * Mal pravdu: založiť klienta s týmito poliami sa dalo (NovyKlient), opraviť
 * ich už nie. Údaje pritom nežijú na jednom mieste a formulár to rešpektuje:
 *
 *  • narodeniny, odkiaľ prišiel a kto ho priviedol sú ručné opravy
 *    (`client_overrides`) a idú cestou appky, nie vlastným fetchom — inak by
 *    ostatné obrazovky držali starú hodnotu (pravidlo z 23. 9. 2026),
 *  • e-mail a telefón patria do tabuľky, z ktorej sa berie aj faktúra;
 *    vedľajšia kópia by znamenala dve adresy toho istého človeka,
 *  • MENO sa tu nemení. Je v siedmich tabuľkách a v troch z nich v kľúči
 *    importu — preto na to appka má vlastnú cestu s náhľadom dopadu a tá sa
 *    sem len pripája. Mlčky premenovať klienta spolu s narodeninami by
 *    znamenalo nevratnú operáciu schovanú v bežnom uložení.
 */
function UpravitProfil({ meno, c, email, telefon, zapis, onUlozene, onPremenovane, dohoda }: {
  meno: string;
  c: { narodeniny?: string; zdroj?: string; zdrojKto?: string } | null;
  email: string;
  telefon: string;
  zapis: (kluc: string, hodnota: unknown) => Promise<void>;
  onUlozene: () => void;
  /** Po premenovaní ostane profil otvorený — pod novým menom. */
  onPremenovane?: (nove: string) => void;
  /** Dočasná dohoda o balíčku (JSON z `client_overrides.dohoda_balicka`). */
  dohoda?: string;
}) {
  const [otvorene, setOtvorene] = useState(false);
  const [f, setF] = useState({ email: "", telefon: "", narodeniny: "", zdroj: "", zdrojKto: "" });
  const [pracujem, setPracujem] = useState(false);
  const [hlaska, setHlaska] = useState("");

  const otvor = () => {
    setF({
      email, telefon,
      narodeniny: c?.narodeniny || "",
      zdroj: c?.zdroj || "",
      zdrojKto: c?.zdrojKto || "",
    });
    setHlaska("");
    setOtvorene(true);
  };

  const uloz = async () => {
    setPracujem(true); setHlaska("");
    // Posielajú sa LEN zmenené polia. Prepisovať nezmenené by zbytočne
    // prepísalo `updated_at` a v histórii by to vyzeralo ako zásah.
    if ((c?.narodeniny || "") !== f.narodeniny.trim()) await zapis("narodeniny", f.narodeniny.trim());
    if ((c?.zdroj || "") !== f.zdroj.trim()) await zapis("zdroj", f.zdroj.trim());
    if ((c?.zdrojKto || "") !== f.zdrojKto.trim()) await zapis("zdrojKto", f.zdrojKto.trim());
    if (email !== f.email.trim() || telefon !== f.telefon.trim()) {
      // Klient môže mať viac adries. Prvá je hlavná, zvyšok ide do
      // `dalsieMaily` — poslať ich spojené čiarkou by neprešlo overením
      // formátu a zápis by ticho spadol na 400.
      const adresy = adresyMailu(f.email).adresy;
      const odpoved = await fetch("/api/vydane-faktury", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          akcia: "udaje", klient: meno,
          email: adresy[0] || "",
          dalsieMaily: adresy.slice(1).join("\n"),
          telefon: f.telefon.trim(),
        }),
      }).then((r) => r.json()).catch(() => ({ ok: false, error: "spojenie zlyhalo" }));
      if (!odpoved?.ok) {
        setPracujem(false);
        setHlaska(odpoved?.error || "Kontakt sa nepodarilo uložiť.");
        return;
      }
    }
    setPracujem(false);
    setHlaska("Uložené.");
    onUlozene();
  };

  if (!otvorene) {
    return (
      <button onClick={otvor} style={{
        marginTop: 8, padding: "5px 11px", borderRadius: 7, fontSize: 11.5, cursor: "pointer",
        fontFamily: "inherit", border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted,
      }}>Upraviť profil</button>
    );
  }

  /**
   * Narodeniny sú `type="date"`, nie textové pole. Jerry, 1. 10. 2026:
   * „keď chcem upraviť dátum narodenia, potrebujem, aby mi vyskočil
   * kalendár a ja som to mohol len vyťukať — a nedávaj mi americký, ale
   * európsky formát."
   *
   * Prehliadač kreslí kalendár sám a poradie dňa a mesiaca berie z jazyka
   * zariadenia; Jerryho Chrome je `sk-SK`, takže ukazuje `dd.mm.rrrr`
   * (overené v jeho prehliadači, nie odhadnuté). Do databázy ide tak či tak
   * `RRRR-MM-DD` — `value` dátumového poľa je vždy ISO, nech sa zobrazuje
   * akokoľvek. Preto sa nemusí nič prekladať ani parsovať.
   */
  const polia = [
    { k: "email" as const, l: "e-mail", w: 210, typ: "email" },
    { k: "telefon" as const, l: "telefón", w: 150, typ: "tel" },
    { k: "narodeniny" as const, l: "narodeniny", w: 150, typ: "date" },
    { k: "zdroj" as const, l: "zdroj", w: 150, typ: "text" },
    { k: "zdrojKto" as const, l: "kto odporučil", w: 170, typ: "text" },
  ];

  return (
    <div style={{ marginTop: 10, padding: "12px 13px", borderRadius: 10, border: `1px solid ${mix(C.accent, 32)}`, background: mix(C.accent, 7) }}>
      <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8, color: C.text }}>Upraviť profil</div>
      {/* Meno ide prvé, ale s vlastným uložením: mení sa vo všetkých tabuľkách
          naraz (`/api/premenuj`) a pred zápisom ukáže, koľko riadkov sa dotkne. */}
      <div style={{ fontSize: 11, color: C.textDim, marginBottom: 3 }}>meno</div>
      <Premenovanie vzdy meno={meno} onHotovo={(nove) => { setOtvorene(false); onUlozene(); onPremenovane?.(nove); }} />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
        {polia.map((x) => (
          <label key={x.k} style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
            {x.l}
            <input
              type={x.typ}
              value={f[x.k]}
              onChange={(e) => setF({ ...f, [x.k]: e.target.value })}
              style={{
                width: x.w, padding: "7px 9px", borderRadius: 8, fontSize: 12.5,
                border: `1px solid ${C.border}`, background: C.bg, color: C.text,
                // Bez toho nakreslí prehliadač kalendár v svetlom — v tmavej
                // appke oslepujúci biely obdĺžnik.
                colorScheme: "dark",
              }}
            />
          </label>
        ))}
        <button onClick={() => void uloz()} disabled={pracujem} style={{
          padding: "8px 15px", borderRadius: 9, fontSize: 12.5, fontWeight: 700, cursor: pracujem ? "default" : "pointer",
          fontFamily: "inherit", border: `1px solid ${mix(C.accent, 55)}`, background: mix(C.accent, 16), color: C.accentLight,
        }}>{pracujem ? "…" : "Uložiť"}</button>
        <button onClick={() => setOtvorene(false)} style={{
          padding: "8px 12px", borderRadius: 9, fontSize: 12, cursor: "pointer", fontFamily: "inherit",
          border: "none", background: "transparent", color: C.textDim,
        }}>zavrieť</button>
      </div>
      {hlaska && <div style={{ fontSize: 11.5, color: hlaska === "Uložené." ? C.green : C.orange, marginTop: 7 }}>{hlaska}</div>}
      <DohodaBalickaPole dohoda={dohoda || ""} zapis={zapis} onUlozene={onUlozene} />
    </div>
  );
}

/** Pražský deň, nie UTC — medzi polnocou a 2:00 by inak hlásilo včerajšok. */
function doNarodenin(narodeniny: string): number | null {
  return dniDoNarodenin(narodeniny, dnesPraha());
}

/**
 * Stav hodín pri riadku.
 *
 * Jerry, 26. 9. 2026: „chcem vedľa tréningov vidieť aj počty hodín." Os času
 * hovorí, ČO sa stalo; toto k tomu pripisuje jediné číslo, ktoré pri spore
 * chýba — koľko hodín po tom riadku zostalo.
 */
/**
 * Dve čísla vpravo od riadku.
 *
 * Vľavo −1, −2, −3: koľký tréning si klient vybral na členstve, ktoré ešte
 * nebolo zaplatené. Svieti len vtedy, keď sa naozaj nezaplatilo — inak je
 * tam prázdno. Vpravo odpočet hodín v členstve (6, 5, 4…).
 */
function StavHodin({ stav }: { stav?: StavRiadku }) {
  if (stav?.vyrovnane) {
    return <span style={{ minWidth: 104, textAlign: "right", fontSize: 11.5, color: C.textDim }} title="staré obdobie (archív) — tréning nad rámec sa nepočíta ani do mínusu, ani do plusu">—</span>;
  }
  if (!stav || (stav.zostatok === null && !stav.dlh)) return null;
  return (
    <span style={{ minWidth: 104, textAlign: "right", fontSize: 11.5, fontVariantNumeric: "tabular-nums", color: C.textDim }}>
      {stav.dlh ? <b style={{ color: C.orange }} title="tréning na nezaplatenom členstve">−{stav.dlh}</b> : null}
      {stav.zostatok !== null ? (
        <span style={{ marginLeft: stav.dlh ? 8 : 0, color: stav.zostatok <= 1 && !stav.zDoplnenia ? C.orange : C.textDim }} title={stav.zDoplnenia ? "doplnenie členstva — zvyšok hodín po konci platnosti" : undefined}>{hod(stav.zostatok)} h{stav.zDoplnenia ? " · doplnenie" : ""}</span>
      ) : stav.buduca != null ? (
        // Tá istá hodina, akú vidí klient za odkazom: čím sa tréning stane po zaplatení.
        <span style={{ marginLeft: 8, color: C.textDim }} title="hodina z ďalšieho balíčka, keď ho zaplatí">{hod(stav.buduca)} h</span>
      ) : null}
    </span>
  );
}

/**
 * Kam na os patrí podpis zmluvy: pred prvý riadok staršieho dňa. Os je od
 * najnovšieho; `i === dlzka` znamená „za posledný riadok“ (starší než všetko).
 * Riadok sa vloží práve raz — pri prvom i, kde to platí.
 */
function naOsiPred(os: { den: string }[], i: number, den: string): boolean {
  const prvy = os.findIndex((x) => x.den < den);
  return (prvy === -1 ? os.length : prvy) === i;
}

function RiadokZmluvy({ z }: { z: { at: string; token: string; zdroj: string } }) {
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "baseline", padding: "6px 0", borderBottom: `1px solid ${mix(C.border, 40)}`, fontSize: 12.5 }}>
      <span style={{ minWidth: 92, color: C.textDim, fontVariantNumeric: "tabular-nums" }}>{denVTyzdni(z.at.slice(0, 10))} {fmtDMY(z.at.slice(0, 10))}</span>
      <span style={{ flex: 1, color: C.green }}><b>Zmluva 6M podpísaná</b>{z.zdroj === "docuseal" ? <span style={{ color: C.textMuted }}> · DocuSeal</span> : null}</span>
      <a href={`/z/${z.token}`} target="_blank" rel="noreferrer" style={{ fontSize: 11.5, color: C.accentLight, whiteSpace: "nowrap" }}>{z.zdroj === "docuseal" ? "otvoriť PDF" : "otvoriť"}</a>
    </div>
  );
}

function RiadokOsi({ u, stav, treningy, rozbalene, onRozbal, pisemZdarma, dovod, setDovod, pracujem, onZdarma, onZrusZapis, onDruh }: {
  u: ReturnType<typeof osCasuKlienta>[number];
  stav?: StavRiadku;
  /** Tréningy, ktoré sa vybrali na tento balíček — rozbaľujú sa klikom. */
  treningy?: ReturnType<typeof osCasuKlienta>;
  rozbalene?: boolean;
  onRozbal?: () => void;
  pisemZdarma?: boolean;
  dovod?: string;
  setDovod?: (v: string) => void;
  pracujem?: boolean;
  onZdarma?: (zrus: boolean) => void;
  onZrusZapis?: () => void;
  /**
   * Prepnúť tréning na úvodný a späť. Je to kategória, nie kozmetika:
   * úvodný sa platí sám za seba a fakturuje sa inak než hodina z balíčka.
   */
  onDruh?: (uvodny: boolean) => void;
}) {
  if (u.druh === "balicekOd") {
    const pocet = treningy?.length || 0;
    return (
      <div style={{ background: mix(C.accent, 10), borderRadius: 7, padding: "8px 9px", marginTop: 4 }}>
      <div style={{ ...riadok, border: "none", padding: 0, cursor: pocet ? "pointer" : "default" }} onClick={pocet ? onRozbal : undefined}>
        <span style={stlpecDen}>{denVTyzdni(u.den)} {fmtDMY(u.den)}</span>
        <span style={{ flex: 1 }}>
          <b>{u.nazov}</b>
          {u.nezaplatene && <span style={{ marginLeft: 7, fontSize: 11, fontWeight: 700, color: C.orange }}>nezaplatené</span>}
          <span style={{ color: C.textMuted }}>
            {" "}· {u.hodin ? `${u.odvodene ? "≈" : ""}${u.hodin} h` : u.doplnenie ? "dokúpené hodiny" : "paušál"}{u.doDna ? ` · do ${fmtDMY(u.doDna)}` : ""}
            {u.zaplatene ? ` · ${fmtCZK(u.zaplatene)}` : ""}
          </span>
          {/* PREČO PRVÝ TRÉNING NEZAČÍNA NA PLNOM POČTE.
              Jerry, 2. 10. 2026 nad Lukášom Hanusom: „prečo tam chýba 5 h?"
              Balíček mal 6 h a prvý tréning ukázal 4, lebo dve hodiny
              zaplatili tréningy z 25. 8. a 3. 9., ktoré predošlý balíček
              nepokryl. Appka to robí tak, ako si to Jerry 28. 9. vypýtal
              — len to nehovorila nahlas a vyzeralo to ako preskočené číslo. */}
          {!!stav?.prevzate && (
            <span style={{ marginLeft: 7, fontSize: 11, color: C.orange }}>
              {vetaPrevzatych(stav, "h").replace("padly na tréninky", "padlo na tréningy").replace("padla na tréninky", "padla na tréning")}
            </span>
          )}
        </span>
        {/* Koľko hodín sa naň naozaj vybralo — a klikom ktoré. */}
        {pocet > 0 && (
          <span style={{ fontSize: 11, color: C.accentLight, whiteSpace: "nowrap" }}>
            {rozbalene ? "▾" : "▸"} {pocet}× tréning
          </span>
        )}
        <StavHodin stav={stav} />
      </div>
      {rozbalene && !!treningy?.length && (
        <div style={{ marginTop: 6, paddingTop: 6, borderTop: `1px solid ${mix(C.text, 10)}` }}>
          {u.doplnenie && !u.zKokpitu && (
            <div style={{ fontSize: 11, color: C.textDim, marginBottom: 3 }}>
              Podľa PTmindera: tréningy, ktoré v exporte stoja 0 Kč — tak PTminder zapisuje hodinu z doplnenia.
            </div>
          )}
          {treningy.map((t, i) => (
            <div key={i} style={{ display: "flex", gap: 8, fontSize: 11.5, color: C.textMuted, padding: "2px 0" }}>
              <span style={{ minWidth: 92, color: C.textDim, fontVariantNumeric: "tabular-nums" }}>{denVTyzdni(t.den)} {fmtDMY(t.den)}</span>
              <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {t.druh === "trening" ? `${t.cas ? cas24(t.cas) : "tréning"}${t.trener ? ` · ${t.trener}` : ""}${t.zdarma !== undefined ? " · zdarma" : ""}` : ""}
              </span>
              {t.druh === "trening" && t.zKalendara && <span style={{ fontSize: 10.5, color: C.blue }}>z kalendára</span>}
            </div>
          ))}
        </div>
      )}
      </div>
    );
  }
  if (u.druh === "balicekDo" && u.prepadlo) {
    return <div style={{ ...riadok, color: C.textDim }}><span style={stlpecDen}>{denVTyzdni(u.den)} {fmtDMY(u.den)}</span><span style={{ flex: 1 }}>skončila platnosť</span><span style={{ minWidth: 104, textAlign: "right", fontSize: 11.5 }} title="zvyšok hodín po konci platnosti prepadol — bez tréningu">{prepadnuteRad(u.prepadlo)} · prepadlo</span></div>;
  }
  if (u.druh === "balicekDo") {
    return <div style={{ ...riadok, color: C.textDim }}><span style={stlpecDen}>{denVTyzdni(u.den)} {fmtDMY(u.den)}</span><span style={{ flex: 1 }}>skončila platnosť — {u.nazov}</span></div>;
  }
  if (u.druh === "platba") {
    return (
      <div style={riadok}>
        <span style={stlpecDen}>{denVTyzdni(u.den)} {fmtDMY(u.den)}</span>
        <span style={{ flex: 1, color: u.suma < 0 ? C.orange : C.green }}>{u.suma < 0 ? "vrátené" : "zaplatené"} {u.metoda === "bank" ? "prevodom" : u.metoda === "cash" ? "hotovosť" : "iné"}</span>
        <span style={{ color: u.suma < 0 ? C.orange : C.green, fontWeight: 700 }}>{fmtCZK(u.suma)}</span>
        <StavHodin stav={stav} />
      </div>
    );
  }
  const zdarma = u.zdarma !== undefined;
  return (
    <div style={{ ...riadok, flexWrap: "wrap" }}>
      <span style={stlpecDen}>{denVTyzdni(u.den)} {fmtDMY(u.den)}</span>
      <span style={{ flex: 1, color: C.textMuted }}>
        {u.uvodny ? <b style={{ color: C.text }}>úvodný tréning</b> : "tréning"}{u.cas ? ` ${cas24(u.cas)}` : ""}{u.trener ? ` · ${u.trener}` : ""}
        {zdarma && (
          <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: C.green }}>
            zdarma{u.zdarma ? ` · ${u.zdarma}` : ""}
          </span>
        )}
      </span>
      {u.zKalendara && <span style={{ fontSize: 11, color: C.blue }}>z kalendára</span>}
      {/* KATEGÓRIU TRÉNINGU PREPÍNA ČLOVEK (Jerry, 7. 10. 2026).
          Druh sa inak určuje z názvu udalosti a z naučeného mapovania; keď
          sa Jerry v kalendári preklikne alebo udalosť pomenuje inak, nemal
          odkiaľ to opraviť. Len pri udalostiach z kalendára — sedenie
          z PTmindera appka prepísať nevie. */}
      {onDruh && (
        <button
          onClick={() => onDruh(!u.uvodny)}
          disabled={pracujem}
          title={u.uvodny ? "Je to bežný tréning, nie úvodný" : "Je to úvodný tréning — platí sa sám za seba"}
          style={{ background: "none", border: "none", cursor: "pointer", fontSize: 10.5, color: C.textMuted, padding: "2px 4px" }}
        >
          {u.uvodny ? "je to bežný tréning" : "označiť ako úvodný"}
        </button>
      )}
      {onZdarma && (
        <button
          onClick={() => onZdarma(zdarma)}
          disabled={pracujem}
          title={zdarma ? "Zrušiť — hodina sa bude z členstva odpočítavať" : "Hodinu z členstva neodpočítať"}
          style={{ background: "none", border: "none", cursor: "pointer", fontSize: 10.5, color: zdarma ? C.textDim : C.textMuted, padding: "2px 4px" }}
        >
          {/* Je to AKCIA, nie stav. Holé „zdarma" pri každom riadku Jerry
              3. 10. 2026 čítal ako údaj („zdarma pri každom tréningu") —
              sloveso to rozlíši. Stav sa kreslí zelenou vyššie. */}
          {zdarma ? "zrušiť zdarma" : "označiť zdarma"}
        </button>
      )}
      <StavHodin stav={stav} />
      {pisemZdarma && (
        <div style={{ flexBasis: "100%", display: "flex", gap: 7, marginTop: 5, paddingLeft: 92 }}>
          <input
            autoFocus
            value={dovod || ""}
            onChange={(e) => setDovod?.(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") onZdarma?.(false); if (e.key === "Escape") onZrusZapis?.(); }}
            placeholder="prečo zdarma (napr. kompenzácia za zrušený tréning)"
            style={{ flex: "1 1 240px", padding: "5px 8px", borderRadius: 7, fontSize: 11.5, border: `1px solid ${C.border}`, background: C.bg, color: C.text }}
          />
          <button onClick={() => onZdarma?.(false)} disabled={pracujem} style={{ padding: "5px 11px", borderRadius: 7, fontSize: 11.5, fontWeight: 700, border: "none", background: C.accent, color: "#fff", cursor: "pointer" }}>
            {pracujem ? "…" : "Označiť"}
          </button>
          <button onClick={onZrusZapis} style={{ padding: "5px 9px", borderRadius: 7, fontSize: 11.5, border: `1px solid ${C.border}`, background: "none", color: C.textMuted, cursor: "pointer" }}>
            späť
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Nahodenie tréningu — deň, čas, dĺžka, tréner. Nič viac: meno udalosti je
 * plné meno klienta (tak ju spozná snímka aj mapovanie) a všetko ostatné
 * overí server v `pripravTrening`, aby obrazovka a API nemali dve pravdy
 * o tom, čo je platný termín.
 */
function FormularTreningu({ t, setT, pracujem, onUloz }: {
  t: { den: string; cas: string; minut: string; trener: string };
  setT: (v: { den: string; cas: string; minut: string; trener: string }) => void;
  pracujem: boolean;
  onUloz: () => void;
}) {
  const vyplnene = !!t.den && !!t.cas && !!t.trener;
  return (
    <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", padding: "11px 12px", borderRadius: 10, background: mix(C.border, 40) }}>
      {([
        { k: "den" as const, l: "deň", w: 145, typ: "date" },
        { k: "cas" as const, l: "čas", w: 105, typ: "time" },
        { k: "minut" as const, l: "minút", w: 70, typ: "number" },
      ]).map((x) => (
        <label key={x.k} style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
          {x.l}
          <input
            type={x.typ}
            value={t[x.k]}
            onChange={(e) => setT({ ...t, [x.k]: e.target.value })}
            style={{ width: x.w, padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text, colorScheme: "dark" }}
          />
        </label>
      ))}
      <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
        tréner
        <select
          value={t.trener}
          onChange={(e) => setT({ ...t, trener: e.target.value })}
          style={{ width: 110, padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text }}
        >
          {Object.keys(KALENDAR_TRENERA).map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </label>
      <button
        onClick={onUloz}
        disabled={pracujem || !vyplnene}
        style={{
          padding: "7px 14px", borderRadius: 7, fontSize: 12, fontWeight: 700,
          cursor: pracujem || !vyplnene ? "not-allowed" : "pointer",
          border: `1px solid ${mix(C.green, 55)}`,
          background: vyplnene ? mix(C.green, 14) : "transparent",
          color: vyplnene ? C.green : C.textDim,
        }}
      >{pracujem ? "zapisujem…" : "Nahodiť do kalendára"}</button>
      <div style={{ flexBasis: "100%", fontSize: 10.5, color: C.textDim, lineHeight: 1.5 }}>
        Zapíše sa rovno do Google kalendára trénera a hneď aj medzi objednané termíny tu.
      </div>
    </div>
  );
}

/**
 * UKONČIŤ BALÍČEK A VRÁTIŤ PEŇAZE (13. 10. 2026).
 *
 * Predvyplní sa všetko, čo sa dá spočítať — odtrénované z osi, hodinovka
 * z ceny balíčka, suma na vrátenie — a všetko sa dá prepísať. Zapisuje sa
 * až na DRUHÝ klik so sumou v otázke: sú to peniaze, ktoré odchádzajú.
 */
function FormularUkoncenia({ hodiny, cena, platnostOd, odtrenovane, pracujem, onZrus, onUloz }: {
  hodiny: number; cena: number; platnostOd: string; odtrenovane: number; pracujem: boolean;
  onZrus: () => void;
  onUloz: (v: { den: string; odtrenovane: number; vratit: number; sposob: string; neaktivny: boolean }) => Promise<string | null>;
}) {
  const [den, setDen] = useState(dnesISO());
  const [odtr, setOdtr] = useState(String(Math.min(hodiny, odtrenovane)));
  const [vratitRucne, setVratitRucne] = useState("");
  const [sposob, setSposob] = useState("hotovost");
  const [neaktivny, setNeaktivny] = useState(true);
  const [pyta, setPyta] = useState(false);
  const [chyba, setChyba] = useState("");

  const n = navrhUkoncenia({ hodiny, cena, odtrenovane: Number(odtr) || 0 });
  const vratit = vratitRucne !== "" ? Math.round(Number(vratitRucne) || 0) : (n?.vratit || 0);
  const novaCena = Math.round((cena - vratit) * 100) / 100;
  const problem = chybaUkoncenia({ hodiny, cena, odtrenovane: Number(odtr), vratit, den, platnostOd });

  const pole = { padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text, colorScheme: "dark" as const };
  const stitok = { display: "flex", flexDirection: "column" as const, gap: 3, fontSize: 10.5, color: C.textDim };

  return (
    <div style={{ marginTop: 8, marginBottom: 10, padding: "12px 14px", borderRadius: 10, border: `1px solid ${mix(C.orange, 45)}`, background: mix(C.orange, 7) }}>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: C.orange, marginBottom: 8 }}>Ukončiť balíček a vrátiť nevyčerpané hodiny</div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label style={stitok}>ukončiť ku dňu
          <input type="date" value={den} onChange={(e) => { setDen(e.target.value); setPyta(false); }} style={{ ...pole, width: 140 }} />
        </label>
        <label style={stitok}>odtrénované (z {hodiny} h)
          <input type="number" min={0} max={hodiny} value={odtr} onChange={(e) => { setOdtr(e.target.value); setVratitRucne(""); setPyta(false); }} style={{ ...pole, width: 90 }} />
        </label>
        <label style={stitok}>vrátiť Kč
          <input type="number" min={0} value={vratitRucne !== "" ? vratitRucne : String(n?.vratit || 0)} onChange={(e) => { setVratitRucne(e.target.value); setPyta(false); }} style={{ ...pole, width: 110 }} />
        </label>
        <div style={stitok}>ako
          <div style={{ display: "flex", gap: 4 }}>
            {([["hotovost", "hotovosť"], ["prevod", "prevodom"]] as const).map(([k, l]) => (
              <button key={k} onClick={() => setSposob(k)} style={{
                padding: "6px 9px", borderRadius: 7, fontSize: 11.5, cursor: "pointer", fontFamily: "inherit",
                border: `1px solid ${sposob === k ? C.accent : C.border}`, background: sposob === k ? C.accentBg : "transparent",
                color: sposob === k ? C.accentLight : C.textMuted,
              }}>{l}</button>
            ))}
          </div>
        </div>
      </div>

      {n && (
        <div style={{ fontSize: 12, color: C.text, lineHeight: 1.6, marginTop: 10 }}>
          {n.nevycerpane} nevyčerpaných h × {fmtCZK(Math.round(n.hodinovka))} = <b>{fmtCZK(n.vratit)}</b>
          {vratitRucne !== "" && vratit !== n.vratit && <span style={{ color: C.orange }}> · vrátiš {fmtCZK(vratit)} (prepísané)</span>}
          <br />
          <span style={{ color: C.textMuted }}>
            Balíček {hodiny} h · {fmtCZK(cena)} → {Number(odtr) || 0} h · {fmtCZK(novaCena)}, platí do {fmtDMY(den)}. Vrátenie sa zapíše ako platba −{fmtCZK(vratit)} ({sposob === "hotovost" ? "hotovosť" : "prevod"}) a zníži tržby mesiaca.
          </span>
        </div>
      )}
      {sposob === "hotovost" && (
        <div style={{ fontSize: 11.5, color: C.textDim, marginTop: 6 }}>Do zošita to už nepíš — vrátenie je zapísané tu.</div>
      )}
      {sposob === "prevod" && (
        <div style={{ fontSize: 11.5, color: C.orange, marginTop: 6 }}>Odchádzajúci prevod vo výpise z Fio potom zaraď ako „mimo" — inak by bolo vrátenie v P&L dvakrát (raz tu, raz ako výdavok).</div>
      )}
      <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, color: C.textMuted, marginTop: 8, cursor: "pointer" }}>
        <input type="checkbox" checked={neaktivny} onChange={(e) => setNeaktivny(e.target.checked)} />
        klienta označiť ako neaktívneho (končí s tréningami)
      </label>

      {problem && <div style={{ fontSize: 12, color: C.red, marginTop: 8 }}>{problem}</div>}
      {chyba && <div style={{ fontSize: 12, color: C.red, marginTop: 8 }}>{chyba}</div>}

      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
        {!pyta ? (
          <button onClick={() => setPyta(true)} disabled={!!problem || pracujem} style={{
            padding: "7px 14px", borderRadius: 8, fontSize: 12, fontWeight: 700, fontFamily: "inherit",
            cursor: problem ? "not-allowed" : "pointer", border: `1px solid ${mix(C.orange, 55)}`,
            background: problem ? "transparent" : mix(C.orange, 14), color: problem ? C.textDim : C.orange,
          }}>Ukončiť a vrátiť {fmtCZK(vratit)}</button>
        ) : (
          <>
            <span style={{ fontSize: 12, color: C.text }}>Naozaj ukončiť balíček a zapísať vrátenie <b>{fmtCZK(vratit)}</b>?</span>
            <button onClick={async () => { const e = await onUloz({ den, odtrenovane: Number(odtr), vratit, sposob, neaktivny }); if (e) { setChyba(e); setPyta(false); } }} disabled={pracujem} style={{
              padding: "6px 12px", borderRadius: 8, fontSize: 12, fontWeight: 700, fontFamily: "inherit", cursor: "pointer",
              border: `1px solid ${mix(C.orange, 55)}`, background: mix(C.orange, 18), color: C.orange,
            }}>{pracujem ? "…" : "áno, zapísať"}</button>
            <button onClick={() => setPyta(false)} style={{ background: "none", border: "none", color: C.textDim, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>nie</button>
          </>
        )}
        <button onClick={onZrus} style={{ marginLeft: "auto", background: "none", border: "none", color: C.textDim, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>zavrieť</button>
      </div>
    </div>
  );
}

function FormularBalicka({ f, setF, pracujem, onUloz, popis = "Nahodiť" }: {
  f: Record<string, string> & { cenaCzk: string; zlava?: string };
  setF: (v: never) => void;
  pracujem: boolean;
  onUloz: () => void;
  /** Ten istý formulár slúži na nahodenie aj na opravu. */
  popis?: string;
}) {
  /**
   * Zo šablóny sa predvyplní VŠETKO, čo sa dá — a dá sa to prepísať.
   *
   * PSB má pevné formáty (prevadzka.md, oddiel 1), takže písať názov rukou
   * znamená len šancu na preklep: iný názov = iný „typ" balíčka a porovnanie
   * s PTminderom by ho hlásilo ako rozdiel navždy. Ceny sú katalógové, lebo
   * zľavy (Jarek, barter, bitcoin) sú v PSB bežné — predvyplnenie je pomoc,
   * nie tvrdenie.
   */
  const zoSablony = (nazov: string) => {
    const sab = CENNIK.find((x) => x.nazov === nazov);
    if (!sab) { setF({ ...f, nazov } as never); return; }
    setF({
      ...f,
      nazov: sab.nazov,
      hodiny: sab.hodiny == null ? "" : String(sab.hodiny),
      cenaCzk: sab.cena == null ? "" : String(sab.cena),
      platnostDo: platnostDo(f.platnostOd, sab.tyzdnov, sab.mesiacov),
    } as never);
  };

  /**
   * Zmena začiatku musí posunúť aj koniec.
   *
   * Prvá verzia počítala „platí do" LEN pri výbere šablóny, takže keď Jerry
   * potom prepísal „platí od", koniec zostal starý a ticho nesedel. To je tá
   * istá chyba ako formulár, ktorý sa nakreslí skôr, než dorazia dáta:
   * obrazovka ukazuje niečo, čo už neplatí, a nič o tom nepovie.
   */
  const zmenOd = (od: string) => {
    const sab = CENNIK.find((x) => x.nazov === f.nazov);
    setF({ ...f, platnostOd: od, platnostDo: sab ? platnostDo(od, sab.tyzdnov, sab.mesiacov) : f.platnostDo } as never);
  };

  const skupiny = ["Offline", "Online", "Špeciálne"] as const;

  return (
    <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", padding: "11px 12px", borderRadius: 10, background: mix(C.border, 40) }}>
      <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
        balíček alebo členstvo
        <select
          value={CENNIK.some((x) => x.nazov === f.nazov) ? f.nazov : ""}
          onChange={(e) => zoSablony(e.target.value)}
          style={{ width: 226, padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text }}
        >
          <option value="">— vyber zo zoznamu —</option>
          {skupiny.map((sk) => (
            <optgroup key={sk} label={sk}>
              {CENNIK.filter((x) => x.skupina === sk).map((x) => (
                <option key={x.nazov} value={x.nazov}>
                  {x.nazov}{x.cena ? ` · ${x.cena.toLocaleString("sk-SK")} Kč` : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>

      {([
        { k: "hodiny", l: "hodín", w: 70, typ: "text" },
        { k: "platnostOd", l: "platí od", w: 145, typ: "date", vlastne: true },
        { k: "platnostDo", l: "platí do", w: 145, typ: "date" },
        { k: "cenaCzk", l: "cena Kč", w: 95, typ: "text" },
        { k: "poznamka", l: "poznámka", w: 150, typ: "text" },
      ]).map((x) => (
        <label key={x.k} style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
          {x.l}
          <input
            type={x.typ}
            value={f[x.k]}
            onChange={(e) => ((x as { vlastne?: boolean }).vlastne ? zmenOd(e.target.value) : setF({ ...f, [x.k]: e.target.value } as never))}
            style={{ width: x.w, padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text, colorScheme: "dark" }}
          />
        </label>
      ))}

      {/* Zľavy v PSB sú bežné (Jarek, barter, doživotné percentá ako Dominikino
          DC15) a doteraz sa počítali v hlave. Klik prepočíta cenu a zapíše,
          z čoho — bez toho by o mesiac nikto nevedel, prečo je tam 6 622
          a nie 7 790. */}
      <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
        zľava
        <div style={{ display: "flex", gap: 3 }}>
          {ZLAVY.map((z) => {
            const vybrate = Number(f.zlava) === z;
            return (
              <button key={z} onClick={() => setF({ ...f, zlava: vybrate ? "" : String(z) } as never)} style={{
                padding: "6px 7px", borderRadius: 7, fontSize: 11.5, cursor: "pointer",
                border: `1px solid ${vybrate ? C.accent : C.border}`,
                background: vybrate ? C.accentBg : "transparent",
                color: vybrate ? C.accentLight : C.textMuted,
              }}>{z} %</button>
            );
          })}
        </div>
      </label>

      {!!Number(f.zlava) && !!Number(f.cenaCzk) && (
        <div style={{ fontSize: 11.5, color: C.textMuted, alignSelf: "flex-end", paddingBottom: 7 }}>
          zaplatí <b style={{ color: C.green, fontSize: 14 }}>{fmtCZK(Number(cenaPoZlave(f).cenaCzk))}</b>
        </div>
      )}

      {/* Názov mimo cenníka je dovolený (výnimky sa dejú), ale je vidieť. */}
      {f.nazov && !CENNIK.some((x) => x.nazov === f.nazov) && (
        <input
          value={f.nazov}
          onChange={(e) => setF({ ...f, nazov: e.target.value } as never)}
          placeholder="vlastný názov"
          style={{ width: 190, padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.orange}`, background: C.bg, color: C.text }}
        />
      )}

      <button onClick={onUloz} disabled={pracujem || !f.nazov.trim()} style={{
        padding: "7px 14px", borderRadius: 8, fontSize: 12, fontWeight: 700,
        cursor: f.nazov.trim() ? "pointer" : "not-allowed",
        border: `1px solid ${mix(C.green, 50)}`,
        background: f.nazov.trim() ? mix(C.green, 12) : "transparent",
        color: f.nazov.trim() ? C.green : C.textDim,
      }}>
        {pracujem ? "…" : popis}
      </button>
    </div>
  );
}

/**
 * Ručná platba — hotovosť zo zošita, barter, čokoľvek, čo nejde cez banku.
 *
 * Bankové platby sa priraďujú vo vlastnej karte z výpisu; sem sa píše to,
 * čo v banke nikdy nebude. Preto je predvolená „hotovosť" a nie prevod —
 * prevod, ktorý by sa sem zapísal ručne, by sa raz spároval z výpisu ešte
 * raz a klient by mal zaplatené dvakrát.
 */
/**
 * Suma, ktorá sa naozaj zapíše.
 *
 * Do políčka s cenou sa píše CENNÍKOVÁ cena, zľava je percento vedľa. Keby
 * tlačidlo zľavy prepísalo priamo cenu, druhý klik by zľavnil už zľavnené
 * a z 15 % by bolo 27,75 % — a nikto by nevedel, z čoho to číslo vzniklo.
 * Takto je základ stále vidieť a poznámka si zapamätá, z čoho sa zľavovalo.
 */
export function poZlave(p: { suma: string; zlava?: string; poznamka?: string }): { suma: string; poznamka: string } {
  const zaklad = Number(p.suma) || 0;
  const z = Number(p.zlava) || 0;
  if (!zaklad || !z) return { suma: p.suma, poznamka: p.poznamka || "" };
  const konecna = Math.round(zaklad * (1 - z / 100));
  const stopa = `${z} % zľava z ${zaklad.toLocaleString("cs-CZ")} Kč`;
  return { suma: String(konecna), poznamka: p.poznamka ? `${p.poznamka} · ${stopa}` : stopa };
}

/**
 * To isté pre balíček — zľava patrí k CENE, nie k platbe (Jerry, 23. 9. 2026).
 *
 * Dáva to zmysel aj v číslach: zľava je vlastnosť predaja, nie úhrady. Keď ju
 * má balíček, sedí aj vtedy, keď ho klient zaplatí na dvakrát alebo z inej
 * kapsy — a presne to sa v PSB deje. Pri platbe by sa musela zadávať znova
 * pri každej splátke a súčet by sedel len náhodou.
 */
export function cenaPoZlave(f: { cenaCzk: string; zlava?: string; poznamka?: string }): { cenaCzk: string; poznamka: string } {
  const v = poZlave({ suma: f.cenaCzk, zlava: f.zlava, poznamka: f.poznamka });
  return { cenaCzk: v.suma, poznamka: v.poznamka };
}

const ZLAVY = [5, 10, 15, 20, 30];

function FormularPlatby({ p, setP, pracujem, onUloz, popis = "Uložiť platbu" }: {
  p: { datum: string; suma: string; sposob: string; poznamka: string };
  setP: (v: never) => void;
  pracujem: boolean;
  onUloz: () => void;
  popis?: string;
}) {
  // Záporná suma je vrátenie klientovi; či sa smie, povie server (Radek Baláž, 2. 11. 2026).
  const platne = Number(p.suma) !== 0 && /^\d{4}-\d{2}-\d{2}$/.test(p.datum);
  return (
    <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", padding: "11px 12px", borderRadius: 10, background: mix(C.border, 40) }}>
      <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
        dátum platby
        <input type="date" value={p.datum} onChange={(e) => setP({ ...p, datum: e.target.value } as never)}
          style={{ width: 145, padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text, colorScheme: "dark" }} />
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
        suma Kč
        <input value={p.suma} onChange={(e) => setP({ ...p, suma: e.target.value } as never)}
          style={{ width: 100, padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text }} />
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
        ako
        <select value={p.sposob} onChange={(e) => setP({ ...p, sposob: e.target.value } as never)}
          style={{ width: 130, padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text }}>
          <option value="hotovost">hotovosť</option>
          <option value="prevod">bankový prevod</option>
          <option value="bitcoin">bitcoin</option>
          <option value="ine">iné (barter)</option>
        </select>
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
        poznámka
        <input value={p.poznamka} onChange={(e) => setP({ ...p, poznamka: e.target.value } as never)}
          style={{ width: 180, padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text }} />
      </label>
      <button onClick={onUloz} disabled={pracujem || !platne} style={{
        padding: "7px 14px", borderRadius: 8, fontSize: 12, fontWeight: 700,
        cursor: platne ? "pointer" : "not-allowed",
        border: `1px solid ${mix(C.green, 50)}`,
        background: platne ? mix(C.green, 12) : "transparent",
        color: platne ? C.green : C.textDim,
      }}>
        {pracujem ? "…" : popis}
      </button>
      <div style={{ fontSize: 11, color: p.sposob === "prevod" ? C.orange : C.textDim, flexBasis: "100%", lineHeight: 1.5 }}>
        {p.sposob === "prevod"
          ? "Pozor: prevod z účtu sa sem dostane sám z výpisu Fio. Ručne ho píš len vtedy, keď vo výpise nie je (cudzí účet, Revolut) — inak bude klient zaplatený dvakrát."
          : "Bankové platby sem nepíš — tie sa priraďujú z výpisu v kroku „3 · Platby a balíčky“ vo Workspace, inak by sa započítali dvakrát."}
      </div>
    </div>
  );
}

/**
 * Štítky s tým, čo o klientovi appka vie. Prázdne polia sa NEUKAZUJÚ —
 * dvadsať prázdnych štítkov by z hlavičky spravilo tapetu a to, čo tam
 * naozaj je, by sa v nich stratilo.
 */
function stitky(
  c: ClientAgg,
  dopyt: { source?: string } | null,
  priviedol: string[],
  poplatky: unknown[],
  satoshi?: number,
  spolu?: { od: string; zdroj: string; text: string; skoncila: boolean; lekcie?: number } | null,
  zmluva?: { at: string; zdroj: string } | null,
): { k: string; v: string; farba?: string; info?: string }[] {
  const out: { k: string; v: string; farba?: string; info?: string }[] = [];
  const pridaj = (k: string, v: string | number | undefined | null | false, farba?: string, info?: string) => {
    if (v === undefined || v === null || v === "" || v === false) return;
    out.push({ k, v: String(v), farba, info });
  };

  pridaj("klient od", spolu?.od ? fmtDMY(spolu.od) : c.firstSession ? fmtDMY(c.firstSession) : "", undefined,
    spolu?.zdroj === "ptminder" ? "prvý tréning z archívu (Kokpit má tréningy od roku 2025)" : "prvý tréning v Kokpite");
  pridaj("lekcií spolu", spolu?.lekcie || "");
  pridaj(spolu?.skoncila ? "spolupráca trvala" : "spolupracujeme", spolu?.text);
  pridaj("naposledy", c.lastSession ? fmtDMY(c.lastSession) : "");
  pridaj("segment", c.segment);
  pridaj("dochádzka", c.attendance ? `${Math.round(c.attendance * 100)} %` : "");
  pridaj("hodín", c.totalHours ? c.totalHours.toFixed(0) : "");
  pridaj("Ø hodina", c.avgPrice ? fmtCZK(Math.round(c.avgPrice)) : "");
  const doNar = c.narodeniny ? dniDoNarodenin(c.narodeniny, dnesPraha()) : null;
  pridaj("narodeniny", c.narodeniny ? `${fmtDMY(c.narodeniny)}${doNar == null ? "" : doNar === 0 ? " · dnes!" : ` · o ${Sk.dni(doNar)}`}` : "", C.accentLight);
  pridaj("členstvo", c.membership);
  if (c.packageTotal) {
    pridaj("balíček", textZostatku({ zostava: c.packageRemaining, spolu: c.packageTotal, odvodene: c.packageOdvodeny }),
      c.packageRemaining <= 1 ? C.orange : undefined,
      c.packageOdkial || "zostatok z archívu");
  }
  pridaj("platí do", c.packageValidTo ? fmtDMY(c.packageValidTo) : "");
  pridaj("zdroj", c.zdroj || dopyt?.source);
  pridaj("odporúčanie od", c.zdrojKto);
  if (priviedol.length) pridaj(podlaRodu(c.name, { m: "priviedol", z: "priviedla", neutralne: "počet odporúčaní" }), `${priviedol.length}`, C.green);
  pridaj("6M", c.is6m ? "áno" : "", C.accentLight);
  pridaj("zmluva", c.contractSigned || zmluva ? `podpísaná${zmluva ? ` ${fmtDMY(zmluva.at.slice(0, 10))}` : ""}` : "", C.green,
    zmluva ? (zmluva.zdroj === "docuseal" ? "podpísaná v DocuSeal — PDF je v osi „všetko“" : "podpísaná cez odkaz z Kokpitu — otvoríš ju v osi „všetko“") : undefined);
  pridaj("sadzba", c.specialRate ? "špeciálna" : "", C.orange, c.specialRateNote);
  pridaj("bitcoin", c.bitcoin ? (satoshi ? `${satoshi.toLocaleString("sk-SK")} sat` : "áno") : "", C.accentLight);
  pridaj("modalita", c.modality);
  pridaj("zastupoval", c.substituteCount ? `${c.substituteCount}×` : "");
  if (poplatky.length) pridaj("nezaplatené", `${poplatky.length}`, C.red, "staré poplatky");
  pridaj("pauza do", c.pauseUntil ? fmtDMY(c.pauseUntil) : "", C.orange);
  pridaj("odchod", c.duch ? "áno" : "", C.red, c.duch);
  return out;
}

const Blok = ({ nadpis, children }: { nadpis: string; children: React.ReactNode }) => (
  <div style={{ padding: "8px 10px", borderRadius: 8, background: mix(C.border, 40), marginBottom: 8 }}>
    <div style={{ fontSize: 10.5, fontWeight: 700, color: C.textDim, letterSpacing: 0.4 }}>{nadpis.toUpperCase()}</div>
    <div style={{ fontSize: 12.5, color: C.text, marginTop: 4, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{children}</div>
  </div>
);

/**
 * Nový klient — založený v Kokpite skôr, než o ňom vie PTminder.
 *
 * Jerry, 23. 9. 2026: „potrebujem aj vytvoriť nového klienta."
 *
 * Zakladá sa riadok v `client_overrides`, takže človek existuje hneď —
 * dá sa mu zapísať balíček, poznámka aj narodeniny. Sedenia a platby
 * pribudnú samy, keď dorazí export.
 *
 * PRETO JE MENO NAJDÔLEŽITEJŠIE POLE. Spája sa podľa neho: keď sa tu napíše
 * inak než v PTminderi, vzniknú dvaja ľudia a všetko sa rozdelí na polovicu.
 * Karta to hovorí nahlas — nie je to detail, ktorý si niekto domyslí.
 */
function NovyKlient({ zapis, onHotovo }: {
  /** Tá istá cesta ako ostatné zápisy — bez nej by appka nového klienta nevidela. */
  zapis: (meno: string, kluc: string, hodnota: unknown) => Promise<boolean>;
  onHotovo: (meno: string | null) => void;
}) {
  const [f, setF] = useState({ meno: "", email: "", telefon: "", narodeniny: "", zdroj: "", zdrojKto: "", poznamka: "" });
  const [pracujem, setPracujem] = useState(false);
  const [chyba, setChyba] = useState("");

  const zaloz = async () => {
    const meno = f.meno.trim();
    if (meno.length < 3) { setChyba("Meno je príliš krátke."); return; }
    setPracujem(true); setChyba("");
    // Prvé pole zakladá riadok, ostatné ho dopĺňajú. Keď prvé zlyhá, ďalšie
    // sa neposielajú — inak by sa polia zapisovali do neexistujúceho človeka.
    const polia: [string, string][] = [
      ["zdroj", f.zdroj.trim() || "ine"],
      ["narodeniny", f.narodeniny.trim()],
      ["zdrojKto", f.zdrojKto.trim()],
      ["trainerNote", f.poznamka.trim()],
    ];
    for (const [key, value] of polia) {
      if (!value) continue;
      if (!(await zapis(meno, key, value))) { setPracujem(false); setChyba("nepodarilo sa založiť"); return; }
    }
    // Kontakt ide do tabuľky, z ktorej sa berie aj faktúra — nie vedľa nej.
    // Bez tohto by sa mail musel dopisovať až pri prvej faktúre (Jerry,
    // 26. 9. 2026: „pri tvorbe nového klienta mi chýba vyplnenie profilu").
    //
    // Odpoveď sa číta (21. 10. 2026). Predtým sa zahodila: server pri zlom
    // e-maile vráti 400, kontakt sa neuložil a karta aj tak hlásila
    // „založený“ — mail sa zistil chýbať až pri prvej faktúre. Klient už
    // existuje (polia vyššie prešli), takže formulár ostáva otvorený
    // s chybou: oprava a nové „Založiť“ zapíše polia znova rovnako
    // a pošle len opravený kontakt.
    if (f.email.trim() || f.telefon.trim()) {
      const odp = await fetch("/api/vydane-faktury", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ akcia: "udaje", klient: meno, email: f.email.trim(), telefon: f.telefon.trim() }),
      })
        .then(async (r) => {
          const text = await r.text();
          let j: { ok?: boolean; error?: string } | null = null;
          try { j = JSON.parse(text) as { ok?: boolean; error?: string }; } catch { j = null; }
          if (r.ok && j?.ok) return "";
          return j?.error || `HTTP ${r.status}: ${text.slice(0, 300)}`;
        })
        .catch((e: unknown) => `spojenie zlyhalo (${String(e).slice(0, 200)})`);
      if (odp) {
        setPracujem(false);
        setChyba(`Klient je založený, ale kontakt sa neuložil: ${odp}. Oprav e-mail alebo telefón a klikni Založiť znova.`);
        return;
      }
    }
    setPracujem(false);
    onHotovo(meno);
  };

  return (
    <div style={{ marginTop: 12, padding: "12px 14px", borderRadius: 10, border: `1px solid ${mix(C.green, 40)}`, background: mix(C.green, 8) }}>
      <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>Nový klient</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
        {([
          { k: "meno" as const, l: "meno a priezvisko", w: 220, typ: "text" },
          { k: "email" as const, l: "e-mail", w: 210, typ: "email" },
          { k: "telefon" as const, l: "telefón", w: 150, typ: "tel" },
          { k: "narodeniny" as const, l: "narodeniny", w: 150, typ: "date" },
          { k: "zdroj" as const, l: "zdroj", w: 150, typ: "text" },
          { k: "zdrojKto" as const, l: "kto odporučil", w: 170, typ: "text" },
          { k: "poznamka" as const, l: "poznámka", w: 200, typ: "text" },
        ]).map((x) => (
          <label key={x.k} style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
            {x.l}
            <input
              type={x.typ}
              value={f[x.k]}
              onChange={(e) => setF({ ...f, [x.k]: e.target.value })}
              style={{
                width: x.w, padding: "7px 9px", borderRadius: 8, fontSize: 12.5,
                border: `1px solid ${C.border}`, background: C.bg, color: C.text, colorScheme: "dark",
              }}
            />
          </label>
        ))}
        <button onClick={() => void zaloz()} disabled={pracujem || f.meno.trim().length < 3} style={{
          padding: "8px 15px", borderRadius: 9, fontSize: 12.5, fontWeight: 700,
          cursor: f.meno.trim().length >= 3 ? "pointer" : "not-allowed",
          border: `1px solid ${mix(C.green, 50)}`,
          background: f.meno.trim().length >= 3 ? mix(C.green, 14) : "transparent",
          color: f.meno.trim().length >= 3 ? C.green : C.textDim,
        }}>
          {pracujem ? "…" : "Založiť"}
        </button>
        <button onClick={() => onHotovo(null)} style={navrhTlacidlo}>Zrušiť</button>
      </div>
      <div style={{ fontSize: 11.5, color: C.orange, marginTop: 9, lineHeight: 1.5 }}>
        Meno napíš PRESNE — celé meno a priezvisko s diakritikou, tak ako bude v kalendári. Podľa neho
        sa to spojí — pri inom zápise vzniknú dvaja ľudia a sedenia aj platby sa rozdelia medzi nich.
      </div>
      {chyba && <div style={{ fontSize: 12, color: C.red, marginTop: 8 }}>{chyba}</div>}
    </div>
  );
}

const Prazdne = ({ children }: { children: React.ReactNode }) => (
  <div style={{ fontSize: 12, color: C.textDim, padding: "10px 2px" }}>{children}</div>
);

const riadok = {
  display: "flex", gap: 10, alignItems: "baseline",
  padding: "6px 2px", borderBottom: `1px solid ${mix(C.border, 40)}`, fontSize: 12,
};
const stlpecDen = { color: C.textDim, minWidth: 92, fontVariantNumeric: "tabular-nums" as const };

/** Farba podľa tónu signálu — jedno miesto, nech sa pásy a záver nerozídu. */
/**
 * Stále veci o klientovi — poznámka, špeciálna sadzba, narodeniny.
 *
 * Každé políčko sa ukladá zvlášť, hneď po opustení (onBlur), a appka povie,
 * čo uložila. Jedno veľké tlačidlo „Uložiť" by znamenalo, že kto ho nestlačí,
 * o zápis príde — a presne to sa tu stať nesmie: sú to veci, ktoré si človek
 * pamätá raz za rok.
 *
 * Stará poznámka sa pri prepise odkladá do denníka (rieši /api/override),
 * takže história klienta sa prepisom nestratí.
 */
function ZapisOKlientovi({ pociatocne, zapis }: {
  pociatocne: { trainerNote: string; specialRate: boolean; specialRateNote: string; narodeniny: string };
  /** Tá istá cesta ako pri stave a trénerovi — inak by ostatné obrazovky ukazovali staré. */
  zapis: (kluc: string, hodnota: unknown) => Promise<void>;
}) {
  const [v, setV] = useState(pociatocne);
  const [pisem, setPisem] = useState(false);
  useEffect(() => { setV(pociatocne); /* eslint-disable-line react-hooks/exhaustive-deps */ }, [pociatocne.trainerNote, pociatocne.narodeniny]);

  const uloz = zapis;

  if (!pisem) {
    return (
      <button onClick={() => setPisem(true)} style={{ ...navrhTlacidlo, marginBottom: 12, alignSelf: "flex-start" }}>
        ✎ Zapísať, čo o ňom vieš
      </button>
    );
  }

  return (
    <div style={{ marginBottom: 14, padding: "12px 13px", borderRadius: 10, background: mix(C.border, 40), display: "flex", flexDirection: "column", gap: 9 }}>
      <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
        stála poznámka — história, zdravie, čo treba vedieť pred tréningom
        <textarea
          value={v.trainerNote}
          onChange={(e) => setV({ ...v, trainerNote: e.target.value })}
          onBlur={() => v.trainerNote !== pociatocne.trainerNote && void uloz("trainerNote", v.trainerNote)}
          rows={3}
          style={{ padding: "7px 9px", borderRadius: 7, fontSize: 12.5, border: `1px solid ${C.border}`, background: C.bg, color: C.text, resize: "vertical", fontFamily: "inherit" }}
        />
      </label>

      <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, color: C.textMuted, cursor: "pointer" }}>
          <input type="checkbox" checked={v.specialRate}
            onChange={(e) => { setV({ ...v, specialRate: e.target.checked }); void uloz("specialRate", e.target.checked); }} />
          špeciálna sadzba
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim, flex: "1 1 260px" }}>
          aká a prečo
          <input
            value={v.specialRateNote}
            onChange={(e) => setV({ ...v, specialRateNote: e.target.value })}
            onBlur={() => v.specialRateNote !== pociatocne.specialRateNote && void uloz("specialRateNote", v.specialRateNote)}
            placeholder="napr. DC15 — 15 % doživotne, prvá klientka PSB"
            style={{ padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text }}
          />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
          narodeniny
          <input type="date" value={v.narodeniny}
            onChange={(e) => { setV({ ...v, narodeniny: e.target.value }); void uloz("narodeniny", e.target.value); }}
            style={{ width: 145, padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text, colorScheme: "dark" }} />
        </label>
      </div>
      <div style={{ fontSize: 10.5, color: C.textDim }}>
        Ukladá sa hneď, ako z políčka odídeš. Predošlá poznámka sa odloží do denníka nižšie — prepisom sa história nestratí.
      </div>
    </div>
  );
}

/**
 * KONTAKT A FAKTURAČNÉ ÚDAJE KLIENTA.
 *
 * Jerry, 26. 9. 2026: „pri tvorbe nového klienta mi chýba vyplnenie profilu,
 * kde by som napísal ešte mail a telefónne číslo, a priamo v profile mi chýba
 * možnosť upraviť profil."
 *
 * Je to tá istá tabuľka, z ktorej sa berú údaje na faktúru — jedno miesto,
 * nie dve. Appka inde kontakt na klienta nemá: v `leads` sú maily z dopytov,
 * nie od klientov.
 */
const PRAZDNY_KONTAKT = {
  stat: "Česká republika", firma: "", ico: "", dic: "", ulica: "", psc: "", mesto: "",
  email: "", dalsie_maily: "", telefon: "", os_meno: "", os_priezvisko: "",
};

function KontaktKlienta({ meno }: { meno: string }) {
  const PRAZDNE = PRAZDNY_KONTAKT;
  const [v, setV] = useState(PRAZDNE);
  const [je, setJe] = useState(false);
  const [pisem, setPisem] = useState(false);
  const [stav, setStav] = useState("");

  const nacitaj = useCallback(async () => {
    const j = await fetch("/api/vydane-faktury", { credentials: "same-origin" }).then((r) => r.json()).catch(() => null);
    const u = (j?.udaje || []).find((x: { klient: string }) => x.klient === meno);
    setJe(!!u);
    setV(u ? { ...PRAZDNY_KONTAKT, ...u } : PRAZDNY_KONTAKT);
  }, [meno]);
  useEffect(() => { void nacitaj(); }, [nacitaj]);

  const uloz = async () => {
    setStav("ukladám…");
    const j = await fetch("/api/vydane-faktury", {
      method: "POST", credentials: "same-origin",
      headers: { "content-type": "application/json" },
      // `dalsieMaily` musí ísť vždy: server berie telo ako celý záznam a čo
      // nepríde, to prepíše prázdnym — druhý mail by po uložení profilu zmizol.
      body: JSON.stringify({
        akcia: "udaje", klient: meno, ...v,
        dalsieMaily: v.dalsie_maily, osMeno: v.os_meno, osPriezvisko: v.os_priezvisko,
      }),
    }).then((r) => r.json()).catch(() => ({ ok: false, error: "spojenie" }));
    setStav(j?.ok ? "uložené" : (j?.error || "nepodarilo sa uložiť"));
    if (j?.ok) { setJe(true); setPisem(false); await nacitaj(); }
  };

  const pole = (k: keyof typeof PRAZDNE, l: string, w: number, typ = "text") => (
    <label key={k} style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5, color: C.textDim }}>
      {l}
      <input
        type={typ}
        value={v[k]}
        onChange={(e) => setV({ ...v, [k]: e.target.value })}
        style={{ width: w, padding: "6px 8px", borderRadius: 7, fontSize: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text }}
      />
    </label>
  );

  if (!pisem) {
    return (
      <div style={{ marginBottom: 12 }}>
        {je && (v.email || v.telefon) ? (
          <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 4 }}>
            {v.email && <span style={{ marginRight: 12 }}>✉ {v.email}</span>}
            {v.dalsie_maily && <span style={{ marginRight: 12 }}>✉ {v.dalsie_maily.split(/[\n,;]/)[0]}</span>}
            {v.telefon && <span style={{ marginRight: 12 }}>☎ {v.telefon}</span>}
            {v.firma && v.firma !== meno && <span style={{ color: C.textDim }}>fakturuje sa na {v.firma}</span>}
          </div>
        ) : null}
        <button onClick={() => setPisem(true)} style={navrhTlacidlo}>
          {je ? "✎ Upraviť kontakt a fakturáciu" : "✎ Doplniť mail, telefón a fakturáciu"}
        </button>
      </div>
    );
  }

  return (
    <div style={{ marginBottom: 14, padding: "12px 13px", borderRadius: 10, background: mix(C.border, 40), display: "flex", flexDirection: "column", gap: 9 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: C.text }}>Kontakt a fakturácia</div>
      <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
        {pole("email", "e-mail", 230, "email")}
        {pole("dalsie_maily", "druhý e-mail", 230)}
        {pole("telefon", "telefón", 150)}
      </div>
      <div style={{ fontSize: 10.5, color: C.textDim, marginTop: -4 }}>
        Druhý mail vyplň, keď nevieš, ktorú adresu klient číta — faktúra aj výpis hodín potom odídu na obe.
      </div>
      <div style={{ fontSize: 10.5, color: C.textDim, marginTop: 2 }}>
        Na faktúru — vyplň len vtedy, keď ju klient chce. Firmu nechaj prázdnu, keď sa fakturuje priamo jemu.
      </div>
      <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
        {pole("firma", "firma / meno na faktúre", 240)}
        {pole("ico", "IČ", 110)}
        {pole("dic", "DIČ", 120)}
      </div>
      <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
        {pole("ulica", "ulica", 200)}
        {pole("psc", "PSČ", 90)}
        {pole("mesto", "mesto", 150)}
        {pole("stat", "štát", 150)}
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button onClick={() => void uloz()} style={{
          padding: "7px 14px", borderRadius: 8, fontSize: 12.5, fontWeight: 600, cursor: "pointer",
          border: `1px solid ${mix(C.green, 45)}`, background: mix(C.green, 12), color: C.green,
        }}>Uložiť</button>
        <button onClick={() => { setPisem(false); void nacitaj(); }} style={navrhTlacidlo}>Zrušiť</button>
        {stav && <span style={{ fontSize: 11.5, color: stav === "uložené" ? C.green : C.textMuted }}>{stav}</span>}
      </div>
    </div>
  );
}

/** Spôsob platby ľudsky. `prevod` píše Jerry ručne, `bank` prišlo z exportu. */
const SPOSOB: Record<string, string> = {
  hotovost: "hotovosť", prevod: "bankový prevod", bitcoin: "bitcoin", ine: "iné",
  cash: "hotovosť", bank: "prevodom",
};

const hlavicka: React.CSSProperties = {
  fontSize: 10, fontWeight: 700, color: C.textDim, letterSpacing: 0.6,
  padding: "8px 0 4px", borderBottom: `1px solid ${mix(C.border, 60)}`, marginBottom: 2,
};

/**
 * Ceruzka a krížik. Sú malé a sivé zámerne — pri každom riadku svieti
 * tlačidlo „zmazať" len dovtedy, kým ho niekto nestlačí omylom.
 */
/**
 * Ceruzka a krížik — a potvrdenie V RIADKU, nie v okne prehliadača.
 *
 * Krížik sa najprv opýta priamo tu: „zrušiť? áno · nie". Prehliadač vie
 * `confirm()` potichu zablokovať a vtedy vráti „nie" — tlačidlo potom
 * nerobí NIČ a človek nemá ako zistiť prečo. Jerry to 24. 9. 2026 zažil
 * pri mazaní klienta, kde to bolo horšie (`prompt()` tváril, že zadal zlé
 * meno). Appka má to pravidlo napísané vo vlastnom kóde — Banka.tsx má pri
 * svojom potvrdení „vlastné potvrdenie, nie confirm()" — a toto miesto ho
 * porušovalo.
 *
 * Otázka žije TU, nie v rodičovi: dve miesta, ktoré to používajú, tak
 * dostanú to isté správanie a netreba im pridávať stav.
 */
const Upravit = ({ naUpravu, naZrusenie, pracujem, comu = "toto", slovom = "" }: {
  naUpravu: () => void;
  naZrusenie: () => void;
  pracujem: boolean;
  /** Čo sa ruší — do otázky, aby bolo jasné, čoho sa klik týka. */
  comu?: string;
  /**
   * Namiesto ceruzky napísané slovo.
   *
   * Jerry, 12. 10. 2026: priniesol som mu odkaz na záložku balíčkov aj
   * poctivý nadpis a napísal „ja tam tu zmenu nevidím" — stál nad riadkom,
   * kde úprava bola, lenže ako bledé `✎` v `textDim`. Ceruzka je v hustej
   * tabuľke v poriadku; na riadku, kde je jediná vec, ktorú tam človek
   * prišiel urobiť, musí byť napísané, čo robí.
   */
  slovom?: string;
}) => {
  const [pyta, setPyta] = useState(false);

  if (pyta) {
    return (
      <span style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 11, whiteSpace: "nowrap" }}>
        <span style={{ color: C.textMuted }}>zrušiť {comu}?</span>
        <button onClick={() => { setPyta(false); naZrusenie(); }} disabled={pracujem} style={{
          border: `1px solid ${mix(C.red, 50)}`, background: mix(C.red, 14), color: C.red,
          fontSize: 11, fontWeight: 700, borderRadius: 6, padding: "2px 8px",
          cursor: pracujem ? "not-allowed" : "pointer",
        }}>áno</button>
        <button onClick={() => setPyta(false)} style={{
          border: "none", background: "transparent", color: C.textDim,
          fontSize: 11, cursor: "pointer", padding: "2px 4px",
        }}>nie</button>
      </span>
    );
  }

  return (
    <span style={{ display: "flex", gap: slovom ? 8 : 4, width: slovom ? undefined : 46, justifyContent: "flex-end", alignItems: "center" }}>
      <button onClick={naUpravu} disabled={pracujem} title="upraviť" style={{
        border: "none", background: "transparent", padding: slovom ? 0 : "0 2px", lineHeight: 1, fontFamily: "inherit",
        color: slovom ? C.accentLight : C.textDim, fontSize: slovom ? 11.5 : 12,
        textDecoration: slovom ? "underline" : "none", textUnderlineOffset: 2,
        cursor: pracujem ? "not-allowed" : "pointer", whiteSpace: "nowrap",
      }}>{slovom || "✎"}</button>
      <button onClick={() => setPyta(true)} disabled={pracujem} title="zrušiť" style={{
        border: "none", background: "transparent", color: C.textDim,
        fontSize: 12, cursor: pracujem ? "not-allowed" : "pointer", padding: "0 2px", lineHeight: 1,
      }}>✕</button>
    </span>
  );
};

const TON: Record<string, string> = { dobre: C.green, vsimnut: C.orange, zle: C.red, nevieme: C.textDim };

function PrepinacFiltra({ uzke, zmena, children }: { uzke: boolean; zmena: string; children: React.ReactNode }) {
  if (uzke) return <PosuvnyRad gap={5} zmena={zmena} style={{ flex: "1 1 100%" }}>{children}</PosuvnyRad>;
  return <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>{children}</div>;
}

const prepinac = (on: boolean) => ({
  padding: "6px 11px", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" as const,
  border: `1px solid ${on ? C.accent : C.border}`,
  background: on ? C.accentBg : "transparent",
  color: on ? C.accentLight : C.textMuted,
});

const navrhTlacidlo = {
  padding: "6px 11px", borderRadius: 8, fontSize: 12, cursor: "pointer",
  border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted,
};

const podzalozka = (on: boolean) => ({
  padding: "6px 12px", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer",
  border: `1px solid ${on ? C.accent : C.border}`,
  background: on ? C.accentBg : "transparent",
  color: on ? C.accentLight : C.textMuted,
});


/** Farby radov v grafe pocitovky — v poradí, v akom rady prichádzajú. */
const FARBY_POCITOV = [C.accent, C.blue, C.green, C.orange, C.red, C.textMuted];

/**
 * Graf zmeny — čiara na rad, os y je stupnica 0–10 a DOLE je lepšie.
 *
 * Nula je dole a desiatka hore, takže klesajúca čiara = úľava. Obrátiť os
 * „aby zlepšenie stúpalo" by znamenalo, že klient aj tréner pozerajú na ten
 * istý údaj v opačnom smere než na stránke, kde ho klient klepol.
 */
function GrafPocitov({ rady }: { rady: Rad[] }) {
  const body = rady.flatMap((r) => r.body);
  if (body.length < 2) return null;

  const cas = (d: string) => Date.parse(`${d}T00:00:00Z`);
  const od = Math.min(...body.map((b) => cas(b.datum)));
  const doK = Math.max(...body.map((b) => cas(b.datum)));
  const S = 300, V = 86, OKRAJ = 6;
  // Jediný deň v osi x by delil nulou — vtedy sa kreslí len bodka.
  const x = (d: string) => (doK === od ? S / 2 : OKRAJ + ((cas(d) - od) / (doK - od)) * (S - 2 * OKRAJ));
  const y = (h: number) => OKRAJ + ((10 - h) / 10) * (V - 2 * OKRAJ);

  return (
    <svg viewBox={`0 0 ${S} ${V}`} width="100%" height={V} style={{ display: "block", marginTop: 8 }} aria-hidden="true">
      {[0, 5, 10].map((h) => (
        <line key={h} x1={0} x2={S} y1={y(h)} y2={y(h)} stroke={mix(C.border, 70)} strokeWidth={1} />
      ))}
      {rady.map((r, i) => {
        const f = FARBY_POCITOV[i % FARBY_POCITOV.length];
        return (
          <g key={r.kluc}>
            {r.body.length > 1 && (
              <polyline
                points={r.body.map((b) => `${x(b.datum)},${y(b.hodnota)}`).join(" ")}
                fill="none" stroke={f} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round"
              />
            )}
            {r.body.map((b) => <circle key={b.datum} cx={x(b.datum)} cy={y(b.hodnota)} r={2.6} fill={f} />)}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * KTO PLATÍ ZA KOHO (Jerry, 21. 10. 2026: „Jakub Kaňovský platí aj za
 * Kadličkovú v BTC — ako mu pošlem odkaz s QR?").
 *
 * Zápis pri klientovi, nie dedukcia z histórie: QR a lightningová faktúra
 * idú klientovi PRED platbou a musia sedieť napoprvé. Odkaz `/v/` tohto
 * klienta potom pýta súčet dlhov a prijatá platba sa rozdelí späť na toľko
 * platieb, koľko je ľudí (`lib/psb/platiZa.ts`).
 */
type SpolocnaFaktura = {
  cislo: string; platitel: string; ostatni: string[]; diel: number;
  splatnost: string; uhradene: string | null; otvorena: boolean; storno: boolean;
};

/** Faktúry s položkami za viacerých, na ktorých je `meno` — ako platiteľ alebo ako ďalší klient. */
function spolocneFakturyKlienta(meno: string, faktury: {
  cislo: string; klient: string; ks: number; cena_czk: number; splatnost: string;
  uhradene_at: string | null; storno_at: string | null; dalsie?: { klient: string; celkom: number }[];
}[]): SpolocnaFaktura[] {
  const ja = normName(meno);
  const out: SpolocnaFaktura[] = [];
  for (const f of faktury) {
    const dalsie = f.dalsie || [];
    const vsetci = [f.klient, ...dalsie.map((d) => d.klient)];
    if (new Set(vsetci.map(normName)).size < 2 || !vsetci.some((k) => normName(k) === ja)) continue;
    const diel = (normName(f.klient) === ja ? (Number(f.ks) || 1) * (Number(f.cena_czk) || 0) : 0)
      + dalsie.filter((d) => normName(d.klient) === ja).reduce((n, d) => n + (Number(d.celkom) || 0), 0);
    out.push({
      cislo: f.cislo, platitel: normName(f.klient) === ja ? meno : f.klient,
      ostatni: [...new Set(vsetci.filter((k) => normName(k) !== ja))], diel: Math.round(diel),
      splatnost: String(f.splatnost).slice(0, 10), uhradene: f.uhradene_at ? String(f.uhradene_at).slice(0, 10) : null,
      otvorena: !f.uhradene_at && !f.storno_at, storno: !!f.storno_at,
    });
  }
  return out.filter((x) => !x.storno).slice(0, 6);
}

function PlatiZa({ meno, mena, hodnota, zapis }: {
  meno: string;
  mena: string[];
  hodnota: string;
  zapis: (kluc: string, hodnota: unknown) => Promise<void>;
}) {
  const [zoznam, setZoznam] = useState<string[]>(() => menaPlatiZa(hodnota));
  const [pridavam, setPridavam] = useState("");
  const [otvorene, setOtvorene] = useState(false);
  // Dáta zhora prebijú lokálnu kópiu — zápis sa premieta cez celú appku
  // (`actions.setOverride`) a vráti sa sem; bez toho by karta držala staré.
  useEffect(() => { setZoznam(menaPlatiZa(hodnota)); }, [hodnota]);

  const uloz = (novy: string[]) => { setZoznam(novy); void zapis("platiZa", novy); };
  const ini = { fontSize: 12, color: C.textMuted };

  if (!zoznam.length && !otvorene) {
    return (
      <div style={{ marginTop: 8 }}>
        <button onClick={() => setOtvorene(true)} style={{ ...ini, background: "none", border: "none", padding: 0, cursor: "pointer", textDecoration: "underline" }}>
          + platí aj za niekoho ďalšieho
        </button>
      </div>
    );
  }
  return (
    <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <span style={ini}>Platí aj za</span>
      {zoznam.map((m) => (
        <span key={m} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: C.accent, background: mix(C.accent, 12), border: `1px solid ${mix(C.accent, 35)}`, borderRadius: 999, padding: "3px 9px" }}>
          {m}
          <button onClick={() => uloz(zoznam.filter((x) => x !== m))} title="Odobrať" style={{ background: "none", border: "none", color: C.textMuted, cursor: "pointer", padding: 0, fontSize: 13 }}>×</button>
        </span>
      ))}
      <div style={{ width: 200 }}>
        <VyberMena
          hodnota={pridavam}
          mena={mena.filter((m) => normName(m) !== normName(meno) && !zoznam.some((x) => normName(x) === normName(m)))}
          onZmen={(v) => {
            setPridavam(v);
            // Zapisuje sa až meno, ktoré sedí na klienta — polovica mena by
            // vyrobila dlh človeka, ktorý neexistuje.
            const sedi = mena.find((m) => normName(m) === normName(v));
            if (sedi) { uloz([...zoznam, sedi]); setPridavam(""); }
          }}
          placeholder="meno klienta…"
          style={{ fontSize: 12, padding: "5px 8px" }}
        />
      </div>
      <span style={{ fontSize: 11, color: C.textDim }}>
        Jeho odkaz `/v/` potom pýta súčet dlhov a prijatá platba sa rozdelí. Pri faktúre to netreba — kto je na nej, za toho platí.
      </span>
    </div>
  );
}

/**
 * ROZDELENIE JEDNEJ PLATBY MEDZI KLIENTOV.
 *
 * Jerry, 21. 10. 2026: „som schopný to nastaviť aj v Kokpite — takto
 * rozdeliť tú BTC platbu?" Automatické rozdelenie podľa `plati_za` zaberie
 * len vtedy, keď súčet očakávaných sedí (inak by appka roztrhla platbu, čo
 * klient poslal len za seba). Toto je to isté rukou.
 *
 * Diely sa musia zložiť PRESNE na sumu platby — rozdelením sa nesmie zmeniť,
 * koľko peňazí prišlo. Preto je tlačidlo neaktívne, kým súčet nesedí, a
 * zvyšok je vidieť pri každom písmene.
 */
/**
 * PLATBA PATRÍ INÉMU (Jerry, 23. 10. 2026). Presunie celú platbu (alebo
 * tento diel rozdelenej) správnemu klientovi; server zruší starú, zapíše
 * novú s tým istým pohybom z banky a opraví naučené pravidlo platiteľa.
 */
function PreraditPlatbu({ id, suma, mena, onHotovo }: { id: string; suma: number; mena: string[]; onHotovo: () => void }) {
  const [klient, setKlient] = useState("");
  const [pracujem, setPracujem] = useState(false);
  const [chyba, setChyba] = useState("");
  const znamy = mena.some((m) => normName(m) === normName(klient));
  const presun = async () => {
    setPracujem(true); setChyba("");
    const r = await fetch("/api/platby", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "prerad", id, klient: klient.trim() }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie" }));
    setPracujem(false);
    if (!r.ok) { setChyba(r.error || "nepodarilo sa presunúť"); return; }
    onHotovo();
  };
  return (
    <div style={{ margin: "6px 0 10px", padding: "10px 12px", borderRadius: 11, background: mix(C.accent, 8), border: `1px solid ${mix(C.accent, 30)}` }}>
      <div style={{ fontSize: 11, color: C.textMuted, marginBottom: 7 }}>
        Komu patrí {fmtCZK(suma)}? Tomuto klientovi sa platba zruší a zapíše sa správnemu.
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <VyberMena hodnota={klient} mena={mena} onZmen={setKlient} placeholder="meno klienta…" style={{ fontSize: 12, padding: "5px 8px" }} varovanie={!!klient && !znamy} />
        </div>
        <button
          onClick={() => void presun()}
          disabled={pracujem || !znamy}
          style={{
            padding: "6px 12px", borderRadius: 8, fontSize: 12, fontWeight: 700,
            cursor: pracujem || !znamy ? "not-allowed" : "pointer", opacity: znamy ? 1 : 0.5,
            border: `1px solid ${mix(C.green, 50)}`, background: mix(C.green, 12), color: C.green,
          }}
        >{pracujem ? "…" : "Presunúť"}</button>
      </div>
      {chyba && <div style={{ fontSize: 11.5, color: C.red, marginTop: 6 }}>{chyba}</div>}
    </div>
  );
}

export function RozdelitPlatbu({ id, platitel, suma, mena, zaKoho, onHotovo }: {
  /** Id riadku v `platby`, ktorý sa delí. */
  id: string;
  platitel: string;
  suma: number;
  mena: string[];
  /** Za koho klient platí a koľko kto dlží — predvyplnenie dielov. */
  zaKoho: { klient: string; dlzi: number }[];
  onHotovo: () => void;
}) {
  const navrh = () => {
    const cudzi = zaKoho.filter((z) => z.dlzi > 0 && z.dlzi < suma);
    const zvysok = suma - cudzi.reduce((a, z) => a + z.dlzi, 0);
    return cudzi.length && zvysok > 0
      ? [{ klient: platitel, suma: String(zvysok) }, ...cudzi.map((z) => ({ klient: z.klient, suma: String(z.dlzi) }))]
      : [{ klient: platitel, suma: String(suma) }, { klient: "", suma: "" }];
  };
  const [diely, setDiely] = useState<{ klient: string; suma: string }[]>(navrh);
  const [pracujem, setPracujem] = useState(false);
  const [chyba, setChyba] = useState("");

  const cisla = diely.map((d) => ({ klient: d.klient.trim(), suma: Math.round(Number(d.suma) || 0) }));
  const spolu = cisla.reduce((a, d) => a + d.suma, 0);
  const zvysok = suma - spolu;
  const problem = chybaDielov(suma, cisla);

  const uloz = async () => {
    setPracujem(true); setChyba("");
    const r = await fetch("/api/platby", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "rozdel-platbu", id, diely: cisla }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "spojenie" }));
    setPracujem(false);
    if (!r.ok) { setChyba(r.error || "nepodarilo sa rozdeliť"); return; }
    onHotovo();
  };

  return (
    <div style={{ margin: "6px 0 10px", padding: "10px 12px", borderRadius: 11, background: mix(C.accent, 8), border: `1px solid ${mix(C.accent, 30)}` }}>
      <div style={{ fontSize: 11, color: C.textMuted, marginBottom: 7 }}>
        Rozdeliť {fmtCZK(suma)} medzi klientov — diely musia dať presne túto sumu.
      </div>
      {diely.map((d, i) => (
        <div key={i} style={{ display: "flex", gap: 7, alignItems: "center", marginBottom: 6 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <VyberMena
              hodnota={d.klient}
              mena={mena}
              onZmen={(v) => setDiely(diely.map((y, j) => (j === i ? { ...y, klient: v } : y)))}
              placeholder="meno klienta…"
              style={{ fontSize: 12, padding: "5px 8px" }}
              varovanie={!!d.klient && !mena.some((m) => normName(m) === normName(d.klient))}
            />
          </div>
          <input
            value={d.suma}
            onChange={(e) => setDiely(diely.map((y, j) => (j === i ? { ...y, suma: e.target.value } : y)))}
            inputMode="numeric"
            placeholder="Kč"
            style={{ width: 90, fontSize: 12, padding: "5px 8px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.surface, color: C.text, textAlign: "right" }}
          />
          {diely.length > 2 && (
            <button onClick={() => setDiely(diely.filter((_, j) => j !== i))} title="Odobrať diel" style={{ ...navrhTlacidlo, fontSize: 11 }}>×</button>
          )}
        </div>
      ))}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button onClick={() => setDiely([...diely, { klient: "", suma: zvysok > 0 ? String(zvysok) : "" }])} style={{ ...navrhTlacidlo, fontSize: 11 }}>
          + ďalší klient
        </button>
        <span style={{ fontSize: 11.5, color: zvysok === 0 ? C.green : C.orange }}>
          {zvysok === 0 ? "súčet sedí" : zvysok > 0 ? `chýba ${fmtCZK(zvysok)}` : `o ${fmtCZK(-zvysok)} viac`}
        </span>
        <button
          onClick={() => void uloz()}
          disabled={pracujem || !!problem}
          style={{
            padding: "6px 12px", borderRadius: 8, fontSize: 12, fontWeight: 700, marginLeft: "auto",
            cursor: pracujem || problem ? "not-allowed" : "pointer", opacity: problem ? 0.5 : 1,
            border: `1px solid ${mix(C.green, 50)}`, background: mix(C.green, 12), color: C.green,
          }}
        >
          {pracujem ? "delím…" : "Rozdeliť"}
        </button>
      </div>
      {(chyba || problem) && (
        <div role="alert" style={{ fontSize: 11.5, color: chyba ? C.red : C.textMuted, marginTop: 6 }}>{chyba || problem}</div>
      )}
    </div>
  );
}

/** Dlaždica „SMS po úvodnom" v profile — len keď mal klient úvodný za posledných 30 dní. */
function SmsPoUvodnomDlazdica({ meno, kalUdalosti, acks }: {
  meno: string;
  kalUdalosti: { trener?: string; zaciatok: string; klient: string | null; typ: string | null }[];
  acks: Record<string, { note?: string; ackedAt?: string } | undefined>;
}) {
  const [otvorene, setOtvorene] = useState(false);
  const uv = poslednyUvodny(kalUdalosti, meno, dnesPraha());
  if (!uv) return null;
  const den = uv.zaciatok.slice(0, 10);
  const kluc = `sms|${den}|${uv.klient}`;
  const odoslane = acks[kluc];
  const dalsi = dalsiTreningPoUvodnom(kalUdalosti, meno, uv.zaciatok);
  return (
    <div style={{ padding: "9px 11px", borderRadius: 10, border: `1px solid ${odoslane ? mix(C.border, 80) : mix(C.green, 45)}`, background: odoslane ? "transparent" : mix(C.green, 6) }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: C.text }}>📨 SMS po úvodnom</span>
        <span style={{ fontSize: 11.5, color: C.textDim }}>
          úvodný {Number(den.slice(8, 10))}. {Number(den.slice(5, 7))}.{odoslane ? ` · ${odoslane.note || "odoslaná"}` : ""}
        </span>
        <button type="button" onClick={() => setOtvorene((o) => !o)}
          style={{ marginLeft: "auto", background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 600, color: otvorene ? C.textMuted : C.green }}>
          {otvorene ? "Zavrieť" : odoslane ? "Poslať znova" : "Poslať SMS po úvodnom"}
        </button>
      </div>
      {otvorene && (
        <div style={{ marginTop: 9 }}>
          <SmsPoUvodnom meno={meno} trener={uv.trener} dalsiTrening={dalsi} klucNotifikacie={kluc} />
        </div>
      )}
    </div>
  );
}

/**
 * Dočasná dohoda o balíčku (Jerry, 15. 11. 2026, Eva Doležalová: 2 mesiace
 * 4 h za 4 660 Kč). Automat podľa nej zakladá balíčky do zadaného dňa, potom
 * zase cenník. Ukladá sa až tlačidlom; „Uložené" až po odpovedi servera.
 */
function DohodaBalickaPole({ dohoda, zapis, onUlozene }: {
  dohoda: string;
  zapis: (kluc: string, hodnota: unknown) => Promise<void>;
  onUlozene: () => void;
}) {
  const d = citajDohodu(dohoda);
  const [hodiny, setHodiny] = useState(d ? String(d.hodiny) : "");
  const [cena, setCena] = useState(d ? String(d.cena) : "");
  const [doDna, setDoDna] = useState(d?.do || "");
  const [poznamka, setPoznamka] = useState(d?.poznamka || "");
  const [bezi, setBezi] = useState(false);
  const [hlaska, setHlaska] = useState("");
  const uloz = async (zrus: boolean) => {
    setBezi(true); setHlaska("");
    const nova = zrus ? "" : JSON.stringify({ hodiny: Number(hodiny), cena: Number(cena), do: doDna, poznamka: poznamka.trim() || undefined });
    if (!zrus && !citajDohodu(nova)) { setBezi(false); setHlaska("Vyplň hodiny, cenu aj dátum, do kedy dohoda platí."); return; }
    await zapis("dohodaBalicka", nova);
    setBezi(false);
    if (zrus) { setHodiny(""); setCena(""); setDoDna(""); setPoznamka(""); }
    setHlaska(zrus ? "Dohoda zrušená — ďalší balíček pôjde podľa cenníka." : "Uložené.");
    onUlozene();
  };
  const pole = (label: string, hodnota: string, nastav: (v: string) => void, w: number, typ = "text", min?: number) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: C.textDim }}>
      {label}
      <input type={typ} value={hodnota} min={min} onChange={(e) => nastav(e.target.value)}
        style={{ width: w, padding: "7px 9px", borderRadius: 8, fontSize: 12.5, border: `1px solid ${C.border}`, background: C.bg, color: C.text, colorScheme: "dark", fontFamily: "inherit" }} />
    </label>
  );
  return (
    <div style={{ marginTop: 10, paddingTop: 9, borderTop: `1px solid ${mix(C.border, 70)}` }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: C.text, marginBottom: 3 }}>Dočasná dohoda o balíčku</div>
      <div style={{ fontSize: 11.5, color: C.textDim, marginBottom: 7 }}>
        {d ? `Platí: ${vetaDohody(d).replace(/^dočasná dohoda: /, "")}. Balíčky, ktoré vzniknú do toho dňa, budú takéto; potom zase cenník.`
          : "Napr. „2 mesiace 4 h za 4 660 Kč“ — automat bude zakladať takéto balíčky do zadaného dňa, potom zase podľa cenníka."}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
        {pole("hodiny", hodiny, setHodiny, 70, "number", 1)}
        {pole("cena (Kč)", cena, setCena, 100, "number", 1)}
        {pole("platí do", doDna, setDoDna, 150, "date")}
        {pole("poznámka", poznamka, setPoznamka, 220)}
        <button onClick={() => void uloz(false)} disabled={bezi} style={{
          padding: "8px 13px", borderRadius: 9, fontSize: 12.5, fontWeight: 700, cursor: bezi ? "default" : "pointer",
          fontFamily: "inherit", border: `1px solid ${mix(C.accent, 55)}`, background: mix(C.accent, 16), color: C.accentLight,
        }}>{bezi ? "…" : d ? "Zmeniť dohodu" : "Uložiť dohodu"}</button>
        {d && <button onClick={() => void uloz(true)} disabled={bezi} style={{ background: "none", border: "none", color: C.textDim, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>zrušiť dohodu</button>}
      </div>
      {hlaska && <div style={{ fontSize: 11.5, color: hlaska === "Uložené." || hlaska.startsWith("Dohoda zrušená") ? C.green : C.orange, marginTop: 6 }}>{hlaska}</div>}
    </div>
  );
}

/**
 * Predĺženie členstva — freeze (30. 11. 2026). Pravidlá zo zmluvy 6M
 * (`zmrazenie.ts`): zranenie / choroba do 8 týždňov, dovolenka raz do 7 dní.
 */
function FormularPredlzenia({ platnostDo, pracujem, onZrus, onUloz }: {
  platnostDo: string; pracujem: boolean;
  onZrus: () => void; onUloz: (dni: number, dovod: string) => Promise<string | null>;
}) {
  const [dovod, setDovod] = useState("zranenie");
  const [tyzdne, setTyzdne] = useState(2);
  const [dniDovolenky, setDniDovolenky] = useState(7);
  const [chyba, setChyba] = useState("");
  const dni = dovod === "dovolenka" ? dniDovolenky : tyzdne * 7;
  const novy = posunDniZmrazenia(platnostDo, dni);
  const pole = { padding: "5px 8px", borderRadius: 7, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontFamily: "inherit", fontSize: 12.5 } as const;
  return (
    <div style={{ margin: "4px 0 10px", padding: 10, borderRadius: 9, border: `1px solid ${mix(C.accent, 40)}`, background: mix(C.accent, 6), display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: C.accentLight }}>Predĺžiť členstvo (freeze)</div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 12.5, color: C.textMuted }}>
        dôvod
        <select value={dovod} onChange={(e) => setDovod(e.target.value)} style={pole}>
          {DOVODY_ZMRAZENIA.map((d) => <option key={d.id} value={d.id}>{d.nazov}</option>)}
        </select>
        o
        {dovod === "dovolenka" ? (
          <select value={dniDovolenky} onChange={(e) => setDniDovolenky(Number(e.target.value))} style={pole}>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n} {n === 1 ? "deň" : n < 5 ? "dni" : "dní"}</option>)}
          </select>
        ) : (
          <select value={tyzdne} onChange={(e) => setTyzdne(Number(e.target.value))} style={pole}>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n} {n === 1 ? "týždeň" : n < 5 ? "týždne" : "týždňov"}</option>)}
          </select>
        )}
        <span>→ platí do <b style={{ color: C.text }}>{fmtDMY(novy)}</b> (teraz do {fmtDMY(platnostDo)})</span>
      </div>
      <div style={{ fontSize: 11.5, color: C.textDim, lineHeight: 1.5 }}>
        {dovod === "dovolenka" ? "Podľa zmluvy (čl. 4.7) raz za spoluprácu, najviac 7 dní." : "Podľa zmluvy (čl. 4.6) najviac 8 týždňov, s lekárskym potvrdením."} Hodiny ostávajú, ďalší mesiac vznikne až po novom konci. Platby sa nemenia.
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button type="button" disabled={pracujem} onClick={() => { setChyba(""); void onUloz(dni, dovod).then((e) => { if (e) setChyba(e); }); }}
          style={{ padding: "5px 13px", borderRadius: 7, border: `1px solid ${C.accent}`, background: mix(C.accent, 16), color: C.accentLight, fontFamily: "inherit", fontSize: 12.5, fontWeight: 700, cursor: "pointer", opacity: pracujem ? 0.5 : 1 }}>
          {pracujem ? "Ukladám…" : `Predĺžiť do ${fmtDMY(novy)}`}
        </button>
        <button type="button" onClick={onZrus} style={{ background: "none", border: "none", color: C.textDim, fontFamily: "inherit", fontSize: 12, cursor: "pointer" }}>zrušiť</button>
      </div>
      {chyba && <div style={{ fontSize: 12, color: C.red }}>{chyba}</div>}
    </div>
  );
}

/**
 * Predčasné ukončenie předplatného (30. 11. 2026, zmluva 6M čl. 4.9–4.10).
 * Výpočet poplatku je v `ukonceniePredplatneho.ts`; suma sa dá prepísať.
 */
function FormularUkonceniaPredplatneho({ meno, mena, cena, platnostOd, mesiac, nevycerpane, pracujem, onZrus, onUloz }: {
  meno: string; mena: string[]; cena: number; platnostOd: string; mesiac: number; nevycerpane: number; pracujem: boolean;
  onZrus: () => void;
  onUloz: (v: { den: string; mesiac: number; poplatok: number; prevodNa: string; prevedeneHodin: number; neaktivny: boolean }) => Promise<string | null>;
}) {
  const [den, setDen] = useState(dnesISO() < platnostOd.slice(0, 10) ? platnostOd.slice(0, 10) : dnesISO());
  const [m, setM] = useState(mesiac);
  const navrh = poplatokUkoncenia({ mesiac: m, cenaMesiaca: cena });
  const [poplatokRucne, setPoplatokRucne] = useState("");
  const [sposob, setSposob] = useState<"poplatok" | "prevod">("poplatok");
  const [komu, setKomu] = useState("");
  const [hodin, setHodin] = useState(String(nevycerpane));
  const [neaktivny, setNeaktivny] = useState(true);
  const [chyba, setChyba] = useState("");
  const poplatok = poplatokRucne.trim() === "" ? navrh.poplatok : Math.max(0, Math.round(Number(poplatokRucne) || 0));
  const pole = { padding: "5px 8px", borderRadius: 7, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontFamily: "inherit", fontSize: 12.5 } as const;
  const daSa = sposob === "poplatok" || (!!komu.trim() && komu.trim() !== meno && Number(hodin) > 0);
  return (
    <div style={{ margin: "4px 0 10px", padding: 10, borderRadius: 9, border: `1px solid ${mix(C.orange, 45)}`, background: mix(C.orange, 6), display: "flex", flexDirection: "column", gap: 8, fontSize: 12.5, color: C.textMuted }}>
      <div style={{ fontWeight: 700, color: C.orange }}>Ukončiť předplatné pred koncom 6 mesiacov</div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        deň <input type="date" value={den} min={platnostOd.slice(0, 10)} onChange={(e) => setDen(e.target.value)} style={{ ...pole, colorScheme: "dark" }} />
        mesiac záväzku
        <select value={m} onChange={(e) => setM(Number(e.target.value))} style={pole}>
          {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}. zo 6</option>)}
        </select>
      </div>
      <label style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
        <input type="radio" checked={sposob === "poplatok"} onChange={() => setSposob("poplatok")} />
        <span>
          <b style={{ color: C.text }}>Poplatok 30 %</b> (čl. 4.9): ostáva {navrh.zostavaMesiacov} {navrh.zostavaMesiacov === 1 ? "mesiac" : navrh.zostavaMesiacov < 5 ? "mesiace" : "mesiacov"} × {fmtCZK(cena)} = {fmtCZK(navrh.hodnota)} → 30 % ={" "}
          <input value={poplatokRucne === "" ? String(navrh.poplatok) : poplatokRucne} onChange={(e) => setPoplatokRucne(e.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" disabled={sposob !== "poplatok"} style={{ ...pole, width: 80 }} /> Kč
        </span>
      </label>
      <label style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <input type="radio" checked={sposob === "prevod"} onChange={() => setSposob("prevod")} />
        <b style={{ color: C.text }}>Previesť hodiny na inú osobu</b> (čl. 4.10, bez poplatku):
        <span style={{ width: 190 }}><VyberMena hodnota={komu} mena={mena.filter((x) => x !== meno)} onZmen={setKomu} placeholder="komu…" style={{ ...pole, width: "100%" }} /></span>
        <input value={hodin} onChange={(e) => setHodin(e.target.value.replace(/[^\d.,]/g, "").replace(",", "."))} inputMode="decimal" style={{ ...pole, width: 52 }} /> h
      </label>
      <div style={{ fontSize: 11.5, color: C.textDim, lineHeight: 1.5 }}>
        Bežiaci mesiac je zaplatený celý (čl. 4.8) — nič sa nevracia; obdobie skončí v deň ukončenia. {sposob === "poplatok" ? "Poplatok pribudne medzi to, čo klient dlží (karta, odkaz /v/ aj QR)." : "Prevedené hodiny dostane druhá osoba ako doplnenie."}
      </div>
      <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <input type="checkbox" checked={neaktivny} onChange={(e) => setNeaktivny(e.target.checked)} /> označiť {meno} ako neaktívneho
      </label>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button type="button" disabled={pracujem || !daSa} onClick={() => {
          setChyba("");
          void onUloz({ den, mesiac: m, poplatok: sposob === "poplatok" ? poplatok : 0, prevodNa: sposob === "prevod" ? komu.trim() : "", prevedeneHodin: sposob === "prevod" ? Number(hodin) || 0 : 0, neaktivny })
            .then((e) => { if (e) setChyba(e); });
        }} style={{ padding: "5px 13px", borderRadius: 7, border: `1px solid ${C.orange}`, background: mix(C.orange, 14), color: C.orange, fontFamily: "inherit", fontSize: 12.5, fontWeight: 700, cursor: "pointer", opacity: pracujem || !daSa ? 0.5 : 1 }}>
          {pracujem ? "Ukladám…" : sposob === "poplatok" ? `Ukončiť s poplatkom ${fmtCZK(poplatok)}` : `Ukončiť a previesť ${hodin} h`}
        </button>
        <button type="button" onClick={onZrus} style={{ background: "none", border: "none", color: C.textDim, fontFamily: "inherit", fontSize: 12, cursor: "pointer" }}>zrušiť</button>
      </div>
      {chyba && <div style={{ fontSize: 12, color: C.red }}>{chyba}</div>}
    </div>
  );
}
