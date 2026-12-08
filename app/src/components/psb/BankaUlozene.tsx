import { oznam } from "../../lib/psb/obnovaSignal";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { fmtCZK, fmtDMY, mesiacCely } from "../../lib/psb/format";
import { denVTyzdniPraha, dnesPraha, posunDen } from "../../lib/psb/cas";
import { nazovKategorie } from "../../lib/psb/vzas";
import { C, mix, S } from "../../lib/psb/theme";
import { kategorieZoznam } from "./Banka";
import { jeZaradenyPrijem, KATEGORIE_PRIJMU_BANKA } from "../../lib/psb/kategoriePrijmov";
import { cakaNaPotvrdenie, jePotvrdeny, patriDoFiltra, stavPrijmu, type FilterPohybov } from "../../lib/psb/filtrePohybov";
import { platnySplit, rozdelPohyb, type PohybSplits, type SplitCiast } from "../../lib/psb/pohybSplit";
import { suhrnPodlaKategorie, vydavkySoZnamymPravidlom } from "../../lib/psb/vydavkySPravidlom";
import { FioStiahnutie } from "./FioStiahnutie";
import { VyberKategorie } from "./VyberKategorie";
import { Card, Empty, H3, Info, TableWrap } from "./ui";
import * as Sk from "../../lib/psb/sklonovanie";

// Čo je už zapísané — a možnosť to prehodiť.
//
// Náhľad pred zápisom bol dôkladný, ale po zápise sa kategória nedala zmeniť.
// Jeden nesprávny klik bol trvalý, a to má nepríjemný dôsledok: človek sa
// potom bojí zapísať čokoľvek, čím si nie je istý, a radšej nechá riadok
// prázdny. Nástroj, ktorý trestá omyl, si vychová opatrnosť namiesto poriadku.
//
// Druhá polovica obrazovky sú naučené pravidlá. Zle zaradené pravidlo sa
// tichým opakovaním zavlečie do každého ďalšieho mesiaca — preto musí byť
// vidieť a musí sa dať zmazať.

type Pohyb = {
  datum: string; suma: number; protistrana: string; poznamka: string; typ: string; kategoria: string; kluc: string;
  /** Pri príjme: komu ho krok Platby a balíčky priradil / že nie je klient. */
  klienti?: string; nieKlient?: boolean;
  /** Výdavok: Jerry potvrdil kategóriu (inak je to len návrh Kokpitu). */
  potvrdene?: boolean;
  /** Vlastná poznámka — text z banky (`poznamka`) ostáva nedotknutý. */
  mojaPoznamka?: string;
};
type Pravidlo = { vzor: string; kategoria: string };

/** Jeden krok späť: pôvodný stav riadkov pred akciou. */
type KrokSpat = { popis: string; stav: { kluc: string; kategoria: string; potvrdene: boolean }[] };
/**
 * Koľko krokov späť. Jerry chcel „aspoň 5/10". Jeden krok je jeden klik,
 * aj keď potvrdil 59 riadkov naraz — desať klikov dozadu pokryje každý
 * zbrklý ťah, a staršie chyby sa aj tak opravia priamo v riadku.
 */
const KROKOV_SPAT = 10;
const SPAT_KLUC = "psb-banka-spat";

export function BankaUlozene({ focus, pohybSplits, onSplit, uzavierka: uzavierkaProp, onPlatby, kontrola, fakturyPohybov, onNahratFaktury }: {
  focus?: { month?: string; kategoria?: string; nonce?: number } | null;
  /** Rozdelenia/priradenia pohybov z App (split telefónu, príjem, vrátenie). */
  pohybSplits?: PohybSplits;
  /** Uloží rozdelenie jedného pohybu; prázdny zoznam ho zruší. Bez tejto
   *  funkcie sa rozdeľovanie neponúkne (napr. keď komponent nemá kam zapísať). */
  onSplit?: (kluc: string, casti: SplitCiast[]) => void;
  /** V uzávierke mesiaca: začína na nákladoch, mesiac je daný krokom. */
  uzavierka?: boolean;
  /** Preklik na krok Platby a balíčky — tam sa príjmy priraďujú klientom. */
  onPlatby?: () => void;
  /**
   * KONTROLA PEŇAZÍ — výdavky sa potvrdzujú priebežne, nie pri uzávierke
   * (Jerry, 29. 10. 2026: „rozdeľovanie a zatrieďovanie platieb robiť na
   * týždennej báze… postav to do Kontroly peňazí a potom to odstráň
   * z uzávierky"). Správa sa ako uzávierka (potvrdené miznú, začína na
   * nákladoch), ale cez VŠETKY odomknuté mesiace — v zamknutom by sa
   * potvrdiť nedalo nič a riadok by tam visel navždy.
   */
  kontrola?: boolean;
  /**
   * ALZA A FAKTÚRA (Jerry, 24. 11. 2026). Pohyb rozpísaný podľa faktúry nesie
   * náklad v položkách, kategória riadku sa nepočíta — preto sa nepotvrdzuje
   * a pri riadku stojí „rozpísané podľa faktúry". Platba Alze bez faktúry
   * povie „chýba faktúra → nahrať".
   */
  fakturyPohybov?: Record<string, { cisla: string[]; poloziek: number }>;
  onNahratFaktury?: () => void;
} = {}) {
  const uzavierka = !!uzavierkaProp || !!kontrola;
  const [zamknute, setZamknute] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!kontrola) return;
    let zive = true;
    void fetch("/api/periods", { credentials: "same-origin", cache: "no-store" })
      .then((r) => r.json())
      .then((j: { periods?: { month: string; locked: boolean }[] }) => {
        if (zive) setZamknute(new Set((j.periods || []).filter((x) => x.locked).map((x) => x.month)));
      })
      .catch(() => {});
    return () => { zive = false; };
  }, [kontrola]);
  const [pohybyZBanky, setPohyby] = useState<Pohyb[]>([]);
  // Značka „rozpísaný podľa faktúry" sa pridá ku každému riadku — pravidlo
  // potvrdzovania (`cakaNaPotvrdenie`) ju číta, takže netreba meniť jeho volania.
  const pohyby = useMemo(
    () => (fakturyPohybov ? pohybyZBanky.map((p) => (fakturyPohybov[p.kluc] ? { ...p, rozpisanyFakturou: true } : p)) : pohybyZBanky),
    [pohybyZBanky, fakturyPohybov],
  );
  const [pravidla, setPravidla] = useState<Pravidlo[]>([]);
  const [pravidlaOtvorene, setPravidlaOtvorene] = useState(false);
  const [nacitane, setNacitane] = useState(false);
  const [otvorene, setOtvorene] = useState(false);
  const [oznacene, setOznacene] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<FilterPohybov>(uzavierka ? "naklady" : "vsetko");
  const [hladat, setHladat] = useState("");
  // Filter mesiaca. Pri sedemsto pohyboch je "ukáž mi júl" najčastejšia otázka
  // vôbec — bez neho sa musí scrollovať cez pol roka.
  const [mesiac, setMesiac] = useState("");
  /** Kategória z prekliku — „ukáž mi tie dva pohyby, ktoré sa zdvojili". */
  const [ibaKat, setIbaKat] = useState("");
  const [busy, setBusy] = useState(false);
  const [sprava, setSprava] = useState("");
  const KAT = useMemo(kategorieZoznam, []);
  // Krok späť prežije prepnutie karty aj obnovenie stránky v tej istej záložke.
  const [spat, setSpat] = useState<KrokSpat[]>(() => {
    try { return JSON.parse(sessionStorage.getItem(SPAT_KLUC) || "[]") as KrokSpat[]; } catch { return []; }
  });
  const uloz = (h: KrokSpat[]) => { try { sessionStorage.setItem(SPAT_KLUC, JSON.stringify(h)); } catch { /* bez pamäte len do obnovenia */ } };
  const zapamataj = (popis: string, kluce: string[]) => {
    const vyber = new Set(kluce);
    const stav = pohyby.filter((p) => vyber.has(p.kluc)).map((p) => ({ kluc: p.kluc, kategoria: p.kategoria || "", potvrdene: !!p.potvrdene }));
    if (!stav.length) return;
    setSpat((h) => { const n = [...h, { popis, stav }].slice(-KROKOV_SPAT); uloz(n); return n; });
  };
  const koren = useRef<HTMLDivElement>(null);
  // Rozdeľovanie pohybu: kľúč otvoreného riadku + rozpracované časti.
  const [delenyKluc, setDelenyKluc] = useState<string | null>(null);
  const [koncept, setKoncept] = useState<SplitCiast[]>([]);
  const popisCiel = (ciel: string) => KAT.find((k) => k.value === ciel)?.label || nazovKategorie(ciel) || ciel;
  const otvorDelenie = (kluc: string) => {
    const jest = pohybSplits?.[kluc];
    setKoncept(jest && jest.length ? jest.map((c) => ({ ...c })) : [{ ciel: "", pct: 50 }, { ciel: "", pct: 50 }]);
    setDelenyKluc(kluc);
  };
  const suciastPct = koncept.reduce((a, c) => a + (c.pct || 0), 0);

  const nacitaj = () => {
    void fetch("/api/fio", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((j: { pohyby?: Pohyb[]; pravidla?: Pravidlo[] }) => {
        setPohyby(j.pohyby || []);
        setPravidla(j.pravidla || []);
        setNacitane(true);
      })
      .catch(() => setNacitane(true));
  };
  useEffect(nacitaj, []);

  // V Kontrole peňazí len odomknuté mesiace; inde všetko.
  const pohybyVidno = kontrola ? pohyby.filter((p) => !zamknute.has(String(p.datum).slice(0, 7))) : pohyby;
  const mesiace = [...new Set(pohybyVidno.map((p) => String(p.datum).slice(0, 7)))].sort().reverse();
  const maSplit = (p: Pohyb) => platnySplit(pohybSplits?.[p.kluc]);
  // Počty na tlačidlách platia pre zvolený mesiac — „Všetko (912)" pri
  // septembri, z ktorého je vidieť 122, mátlo.
  const zMesiaca = mesiac ? pohybyVidno.filter((p) => String(p.datum).slice(0, 7) === mesiac) : pohybyVidno;
  // V uzávierke potvrdené výdavky z plochy miznú — vidieť ich pod
  // „Potvrdené" a „Všetko". Počty na tlačidlách hovoria, čo ešte ostáva.
  const skryPotvrdene = !!uzavierka && filter !== "potvrdene" && filter !== "vsetko";
  const pocet = (f: FilterPohybov) => zMesiaca.filter((p) => patriDoFiltra(p, f, maSplit(p))
    && !(uzavierka && f !== "potvrdene" && f !== "vsetko" && jePotvrdeny(p, maSplit(p)))).length;
  const cakaPrijmov = zMesiaca.filter((p) => p.suma > 0 && stavPrijmu(p, maSplit(p)) === "caka").length;
  // Koľko v ktorom filtri čaká na ✓. Jerry, 8. 12. 2026: odklikal Náklady,
  // zámok mesiaca hlásil ďalšie 4 výdavky a Výplaty ani Súkromné nesvietili,
  // hoci tam čakali — svietili len Nezaradené a Príjmy.
  const cakaVo = (f: FilterPohybov) => zMesiaca.filter((p) => patriDoFiltra(p, f, maSplit(p)) && cakaNaPotvrdenie(p, maSplit(p))).length;
  const viditelne = pohybyVidno.filter((p) => {
    if (mesiac && String(p.datum).slice(0, 7) !== mesiac) return false;
    if (ibaKat && p.kategoria !== ibaKat) return false;
    if (!patriDoFiltra(p, filter, maSplit(p))) return false;
    if (skryPotvrdene && jePotvrdeny(p, maSplit(p))) return false;
    if (hladat.trim()) {
      const h = hladat.trim().toLowerCase();
      if (!`${p.protistrana} ${p.poznamka} ${p.mojaPoznamka || ""}`.toLowerCase().includes(h)) return false;
    }
    return true;
  });

  // Čo ešte treba prejsť: návrhy Kokpitu aj výdavky bez kategórie.
  const naKontrolu = zMesiaca.filter((p) => cakaNaPotvrdenie(p, maSplit(p)) || patriDoFiltra(p, "nezaradene", maSplit(p))).length;
  /** Z toho za bežiaci týždeň (od pondelka) — to, kvôli čomu sa karta otvára v piatok. */
  const pondelok = (() => { const d = dnesPraha(); return posunDen(d, -((denVTyzdniPraha(new Date()) + 6) % 7)); })();
  const tentoTyzden = kontrola
    ? zMesiaca.filter((p) => String(p.datum).slice(0, 10) >= pondelok && (cakaNaPotvrdenie(p, maSplit(p)) || patriDoFiltra(p, "nezaradene", maSplit(p)))).length
    : 0;

  /**
   * POTVRDIŤ VŠETKY SO ZNÁMYM PRAVIDLOM (1. 11. 2026). 87 z 88 vecí v Kontrole
   * boli výdavky s kategóriou z naučeného pravidla — 87 klikov, kým sa človek
   * dostal k tým 3, ktoré naozaj potrebujú hlavu. Stále je to rozhodnutie
   * človeka: okno ukáže kategórie a súčty a potvrdí sa až klikom; kategóriu,
   * ktorá nesedí, sa dá odškrtnúť a ostane na ručné.
   */
  const soZnamymPravidlom = kontrola ? vydavkySoZnamymPravidlom(zMesiaca, pravidla, maSplit) : [];
  const [oknoPravidla, setOknoPravidla] = useState(false);
  const [vynechaneKat, setVynechaneKat] = useState<Set<string>>(new Set());
  const skupinyPravidla = suhrnPodlaKategorie(soZnamymPravidlom);
  const vybranePravidlom = soZnamymPravidlom.filter((p) => !vynechaneKat.has(p.kategoria));
  const potvrdPravidlom = async () => {
    const sumaVyberu = vybranePravidlom.reduce((a, p) => a + p.suma, 0);
    setOknoPravidla(false);
    await potvrd(vybranePravidlom.map((p) => p.kluc), false, `${fmtCZK(sumaVyberu)}, známe pravidlo`);
  };

  /** Bez `kluce` sa mení celý označený výber; s nimi len tie riadky. */
  const zmen = async (kategoria: string, kluce?: string[], poznamka?: string) => {
    const vyber = kluce ? new Set(kluce) : oznacene;
    const zmeny = pohyby.filter((p) => vyber.has(p.kluc))
      .map((p) => ({ kluc: p.kluc, kategoria, datum: p.datum, ...(poznamka !== undefined ? { poznamka } : {}) }));
    if (!zmeny.length) return;
    // Dopísaná poznámka nie je rozhodnutie o kategórii: nepotvrdzuje
    // a do krokov späť nejde.
    const lenPoznamka = poznamka !== undefined;
    if (!lenPoznamka) zapamataj(`zaradenie ${zmeny.length === 1 ? "1 pohybu" : `${zmeny.length} pohybov`} → ${popisCiel(kategoria) || "bez kategórie"}`, zmeny.map((z) => z.kluc));
    setBusy(true);
    const r = await fetch("/api/fio", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "kategoria", zmeny, ...(lenPoznamka ? { potvrd: false } : {}) }),
    }).then((x) => x.json()).catch(() => ({ ok: false }));
    setBusy(false);
    if (r.ok) {
      /**
       * Jeden riadok sa zaraďuje BEZ HLÁŠKY (Jerry, 24. 11. 2026: „nepotrebujem,
       * aby na mňa stále vyskakovalo, že cmd+z je krok späť"). Zmenu vidno na
       * riadku a krok späť ponúka tlačidlo „Krok späť (N)". Hláška ostáva pri
       * hromadnej zmene a pri všetkom, čo sa nepodarilo celé.
       */
      const hlasit = zmeny.length > 1 || !!r.zamknute || !!r.upozornenie;
      if (!lenPoznamka && hlasit) setSprava(`${uzavierka && kategoria ? "Zaradené a potvrdené" : "Prehodené"}: ${r.zmenene}${r.zamknute ? `, ${r.zamknute} odmietnutých (uzavretý mesiac)` : ""}.${r.upozornenie ? ` ${r.upozornenie}` : ""}`);
      else if (!lenPoznamka) setSprava("");
      if (!kluce) setOznacene(new Set());
      nacitaj();
      oznam("peniaze");
      // Upozornenie nesmie zmiznúť za 5 s (pamäť „Tichá chyba“).
      if (!r.upozornenie) setTimeout(() => setSprava(""), 5000);
    } else {
      // Server vie povedať, že kategórie sa zapísali a nepodarilo sa len
      // pravidlo (21. 10. 2026) — vtedy treba ukázať jeho vetu a načítať
      // zoznam, inak by obrazovka tvrdila, že sa nestalo nič.
      setSprava(r.error || "Zmena sa nepodarila.");
      nacitaj();
    }
  };

  /** Vlastná poznámka k pohybu — kategóriu ani potvrdenie nemení. */
  const ulozPoznamku = async (kluc: string, text: string): Promise<boolean> => {
    const r = await fetch("/api/fio", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "poznamka", kluc, text }),
    }).then((x) => x.json()).catch(() => ({ ok: false, error: "Poznámka sa neuložila — skús znova." })) as { ok?: boolean; error?: string };
    if (!r.ok) { setSprava(r.error || "Poznámka sa neuložila — skús znova."); return false; }
    setPohyby((s) => s.map((p) => (p.kluc === kluc ? { ...p, mojaPoznamka: text.trim() } : p)));
    return true;
  };

  /**
   * Potvrdí (alebo so `zrus` vráti medzi návrhy) dané výdavky.
   * `hromadne` = popis do správy pri potvrdení so známym pravidlom; tá správa
   * nezmizne sama, keď sa niečo preskočilo (pamäť „Tichá chyba").
   */
  const potvrd = async (kluce: string[], zrus = false, hromadne?: string) => {
    if (!kluce.length) return;
    zapamataj(`${zrus ? "vrátenie" : "potvrdenie"} ${kluce.length === 1 ? "1 výdavku" : `${kluce.length} výdavkov`}`, kluce);
    setBusy(true);
    const r = await fetch("/api/fio", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "potvrd", kluce, zrus, rozdelene: kluce.filter((k) => platnySplit(pohybSplits?.[k])), ...(hromadne ? { hromadnePravidlo: true } : {}) }),
    }).then((x) => x.json()).catch((e) => ({ ok: false, error: `Nepodarilo sa spojiť so serverom: ${e instanceof Error ? e.message : String(e)}` })) as { ok?: boolean; potvrdene?: number; preskocene?: number; error?: string };
    setBusy(false);
    if (r.ok) {
      // Jeden potvrdený riadok zmizne zo zoznamu a to stačí — bez hlášky (24. 11. 2026).
      if (kluce.length > 1 || hromadne || r.preskocene) setSprava(`${zrus ? "Vrátené medzi návrhy" : "Potvrdené"}: ${r.potvrdene}${hromadne ? ` (${hromadne})` : ""}${r.preskocene ? ` · ${r.preskocene} preskočených (bez kategórie alebo uzavretý mesiac)` : ""}.`);
      else setSprava("");
      setOznacene(new Set());
      nacitaj();
      oznam("peniaze");
      if (!r.preskocene) setTimeout(() => setSprava(""), hromadne ? 15000 : 6000);
    } else {
      // Časť mohla prejsť: zoznam sa načíta znova, nech obrazovka hovorí pravdu.
      setSprava(`Potvrdenie sa nepodarilo. ${r.error || ""}`.trim());
      if (r.potvrdene) { nacitaj(); oznam("peniaze"); }
    }
  };

  /** Krok späť — vráti kategóriu aj potvrdenie riadkov pred poslednou akciou. */
  const krokSpat = useCallback(async () => {
    const posledny = spat[spat.length - 1];
    if (!posledny || busy) return;
    setBusy(true);
    const r = await fetch("/api/fio", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "obnov", stav: posledny.stav }),
    }).then((x) => x.json()).catch(() => ({ ok: false }));
    setBusy(false);
    if (!r.ok) { setSprava("Krok späť sa nepodaril."); return; }
    setSpat((h) => { const n = h.slice(0, -1); uloz(n); return n; });
    setSprava(`Vrátené: ${posledny.popis}${r.zamknute ? ` (${r.zamknute} v uzavretom mesiaci ostalo)` : ""}.`);
    setTimeout(() => setSprava(""), 6000);
    nacitaj();
    oznam("peniaze");
  }, [spat, busy]);

  // ⌘Z / Ctrl+Z — len keď je táto obrazovka naozaj vidieť (karty Workspace
  // ostávajú načítané a schované) a človek práve nepíše do poľa.
  useEffect(() => {
    const naKlaves = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== "z") return;
      const el = koren.current;
      if (!el || !el.getClientRects().length || getComputedStyle(el).visibility !== "visible") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      e.preventDefault();
      void krokSpat();
    };
    window.addEventListener("keydown", naKlaves);
    return () => window.removeEventListener("keydown", naKlaves);
  }, [krokSpat]);

  const oznacRovnake = (protistrana: string) => {
    const k = protistrana.trim().toLowerCase();
    if (!k) return;
    setOznacene((p) => {
      const n = new Set(p);
      for (const x of pohyby) if (x.protistrana.trim().toLowerCase() === k) n.add(x.kluc);
      return n;
    });
  };

  /**
   * Preklik z notifikácie o dvojitom zápise alebo nezhode príjmov.
   *
   * Karta je zabalená a pri sedemsto pohyboch je „nájdi tie dva z júla"
   * práca na minútu. S cieľom sa otvorí, nafiltruje na mesiac a kategóriu
   * a človek vidí presne tie riadky, o ktorých upozornenie hovorí.
   */
  useEffect(() => {
    if (!focus?.month && !focus?.kategoria) return;
    setOtvorene(true);
    if (focus.month) setMesiac(focus.month);
    setIbaKat(focus.kategoria || "");
    // Preklik na konkrétnu kategóriu nesmie zostať schovaný za filtrom.
    if (focus.kategoria) setFilter("vsetko");
  }, [focus?.month, focus?.kategoria, focus?.nonce]);

  // Pohyb s platným rozdelením (split) je zaradený, aj keď jeho surové pole
  // `category` je prázdne — split ho v P&L kryje. Bez tohto svietil telefón
  // −8999 ako „bez kategórie", hoci má 50/50 split (Jerry, 6. 9. 2026).
  // Len výdavky: príjem kategóriu nepotrebuje (viď filtrePohybov.ts).
  const nezaradenych = pohyby.filter((p) => patriDoFiltra(p, "nezaradene", maSplit(p))).length;
  if (!nacitane || !pohyby.length) return null;

  return (
    <div ref={koren}>
    <Card>
      {/* V uzávierke lišta (nadpis, filtre, výber, krok späť) stojí navrchu
          a zoznam roluje pod ňou — Jerry, 7. 10. 2026: „aby keď si poznačujem
          viac vecí, nemusel skrolovať zase hore, aby som to potvrdil". */}
      <div style={uzavierka ? {
        position: "sticky", top: 0, zIndex: 3, background: C.surface,
        margin: "-16px -16px 0", padding: "16px 16px 2px",
        borderBottom: `1px solid ${mix(C.border, 60)}`, borderRadius: "12px 12px 0 0",
      } : undefined}>
      <div onClick={() => !uzavierka && setOtvorene((o) => !o)} style={{ display: "flex", alignItems: "center", gap: 10, cursor: uzavierka ? "default" : "pointer", flexWrap: "wrap" }}>
        {!uzavierka && <span style={{ display: "inline-block", width: 15, color: C.textDim, fontSize: 9 }}>{otvorene ? "▼" : "▶"}</span>}
        <H3><Info label={kontrola ? "Výdavky na potvrdenie" : uzavierka && mesiac ? `Pohyby za ${mesiacCely(mesiac)} (${zMesiaca.length})` : `Zapísané pohyby (${pohyby.length})`} text="Čo už je v databáze. Kategóriu sa dá prehodiť aj dodatočne — označ riadky a vyber novú. Uzavreté mesiace sa nemenia." /></H3>
        {kontrola && <FioStiahnutie onZapisane={nacitaj} />}
        {uzavierka && (
          <span style={{ fontSize: 11.5, color: naKontrolu ? C.orange : C.green }}>{naKontrolu ? `${naKontrolu} na kontrolu${kontrola && tentoTyzden ? ` · ${tentoTyzden} z tohto týždňa` : ""}` : "všetko skontrolované ✓"}</span>
        )}
        {(uzavierka ? pocet("nezaradene") : nezaradenych) > 0 && (
          <span style={{ fontSize: 11.5, color: C.orange }}>{Sk.vydavky(uzavierka ? pocet("nezaradene") : nezaradenych)} bez kategórie</span>
        )}
      </div>

      {(otvorene || uzavierka) && (
        <div style={{ marginTop: 12 }}>
          {soZnamymPravidlom.length > 0 && (
            <button disabled={busy} onClick={() => { setVynechaneKat(new Set()); setOknoPravidla(true); }}
              title="Ukáže kategórie a súčty; potvrdí sa až v okne"
              style={{ display: "block", marginBottom: 10, padding: "7px 14px", borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: busy ? "default" : "pointer", fontFamily: "inherit", border: `1px solid ${mix(C.green, 50)}`, background: mix(C.green, 14), color: C.green }}>
              ✓ Potvrdiť všetky so známym pravidlom ({soZnamymPravidlom.length})
            </button>
          )}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10, alignItems: "center" }}>
            {ibaKat && (
              <button onClick={() => setIbaKat("")}
                style={{ padding: "5px 10px", borderRadius: 7, border: `1px solid ${C.accent}`, background: C.accentBg, color: C.accentLight, fontSize: 12, cursor: "pointer" }}>
                len {nazovKategorie(ibaKat)} ✕
              </button>
            )}
            {([
              ["naklady", "Náklady", "Všetko, čo odišlo z účtu okrem výplat a súkromného — aj to, čo ešte nemá kategóriu."],
              ["nezaradene", "Nezaradené", "Výdavky bez kategórie. Bez nej sa nedostanú do P&L."],
              ...(uzavierka ? [["potvrdene", "Potvrdené", "Čo si už skontroloval — z ostatných filtrov zmizlo."] as const] : []),
              ["vyplaty", "Výplaty", "Peniaze vyplatené Jerrymu a Terezke."],
              ["sukromne", "Súkromné", "Výdavky zaradené mimo firmu — kontrola, že tam nespadlo nič firemné."],
              ["prijmy", "Príjmy", "Čo prišlo na účet. Klientom sa priraďujú v kroku Platby a balíčky; tu je len stav."],
              ["vsetko", "Všetko", ""],
            ] as const).map(([id, lbl, tip]) => {
              const n = pocet(id);
              const naPotvrdenie = id === "naklady" || id === "vyplaty" || id === "sukromne" ? cakaVo(id) : 0;
              const pozor = (id === "nezaradene" && n > 0) || (id === "prijmy" && cakaPrijmov > 0) || naPotvrdenie > 0;
              return (
                <button key={id} onClick={() => setFilter(id)} title={tip || undefined}
                  style={{ padding: "5px 12px", borderRadius: 8, fontSize: 12, cursor: "pointer",
                    border: `1px solid ${filter === id ? C.accent : C.border}`,
                    background: filter === id ? mix(C.accent, 12) : "transparent",
                    color: filter === id ? C.accentLight : pozor ? C.orange : C.textMuted }}>
                  {lbl} ({n}){id === "prijmy" && cakaPrijmov > 0 ? ` · ${cakaPrijmov} čaká` : ""}{naPotvrdenie > 0 ? ` · ${naPotvrdenie} na ✓` : ""}
                </button>
              );
            })}
            {!uzavierka && <select value={mesiac} onChange={(e) => setMesiac(e.target.value)}
              style={{ padding: "6px 9px", borderRadius: 8, border: `1px solid ${mesiac ? C.accent : C.border}`, background: C.bg, color: mesiac ? C.accentLight : C.textMuted, fontSize: 12, cursor: "pointer" }}>
              <option value="">Všetky mesiace</option>
              {mesiace.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>}
            <input value={hladat} onChange={(e) => setHladat(e.target.value)} placeholder="Hľadať v protistrane…"
              style={{ flex: "1 1 180px", minWidth: 0, padding: "6px 10px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12 }} />
          </div>

          {sprava && <div style={{ marginBottom: 10, padding: "8px 11px", borderRadius: 8, background: mix(sprava.startsWith("Potvrdenie sa nepodarilo") ? C.orange : C.green, 12), color: C.text, fontSize: 12.5 }}>{sprava}</div>}

          {oznacene.size > 0 && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10, padding: "9px 12px", borderRadius: 9, background: mix(C.accent, 10), border: `1px solid ${mix(C.accent, 32)}` }}>
              <span style={{ fontSize: 12.5, color: C.text, fontWeight: 600 }}>Označených {oznacene.size}</span>
              <select value="" disabled={busy} onChange={(e) => e.target.value && void zmen(e.target.value)}
                style={{ background: C.bg, color: C.text, border: `1px solid ${mix(C.accent, 45)}`, borderRadius: 7, fontSize: 12, padding: "5px 7px", maxWidth: 280, cursor: "pointer" }}>
                <option value="">— prehodiť na kategóriu —</option>
                {[...new Set(KAT.map((k) => k.skupina))].filter(Boolean).map((sk) => (
                  <optgroup key={sk} label={sk}>
                    {KAT.filter((k) => k.skupina === sk).map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                  </optgroup>
                ))}
              </select>
              {(() => {
                const naPotvrdenie = pohyby.filter((p) => oznacene.has(p.kluc) && cakaNaPotvrdenie(p, maSplit(p)));
                return naPotvrdenie.length > 0 && (
                  <button disabled={busy} onClick={() => void potvrd(naPotvrdenie.map((p) => p.kluc))}
                    style={{ padding: "6px 14px", borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: "pointer", border: `1px solid ${mix(C.green, 50)}`, background: mix(C.green, 16), color: C.green, fontFamily: "inherit" }}>
                    {busy ? "…" : `✓ Potvrdiť označené (${naPotvrdenie.length})`}
                  </button>
                );
              })()}
              <button onClick={() => setOznacene(new Set())} style={{ background: "none", border: "none", color: C.textDim, fontSize: 12, cursor: "pointer" }}>zrušiť výber</button>
            </div>
          )}

          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 11.5, color: C.textDim, marginBottom: 8 }}>
            <span>
              {uzavierka
                ? "✓ vpravo potvrdí riadok a ten zmizne. Viac naraz: začiarkni ich vľavo (hore vľavo všetky) a daj Potvrdiť označené."
                : "Klik na meno protistrany označí všetky jej pohyby."}
              {" "}Zobrazených {viditelne.length} z {pohyby.length}.
            </span>
            <span style={{ marginLeft: "auto" }} />
            <button disabled={!spat.length || busy} onClick={() => void krokSpat()}
              title={spat.length ? `Vráti: ${spat[spat.length - 1].popis} (⌘Z)` : "Zatiaľ nie je čo vracať"}
              style={{ padding: "5px 11px", borderRadius: 7, fontSize: 12, cursor: spat.length ? "pointer" : "default", border: `1px solid ${spat.length ? C.border : mix(C.border, 50)}`, background: "transparent", color: spat.length ? C.text : C.textDim, fontFamily: "inherit" }}>
              ↶ Krok späť{spat.length ? ` (${spat.length})` : ""}
            </button>
          </div>


        </div>
      )}
      </div>

      {(otvorene || uzavierka) && (
        <div>
          <TableWrap>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 620 }}>
              <thead>
                <tr style={{ borderBottom: `2px solid ${mix(C.accent, 35)}` }}>
                  <th style={{ ...S.th, width: 28 }}>
                    <input type="checkbox"
                      checked={viditelne.length > 0 && viditelne.every((p) => oznacene.has(p.kluc))}
                      onChange={(e) => setOznacene((prev) => {
                        const n = new Set(prev);
                        viditelne.forEach((p) => (e.target.checked ? n.add(p.kluc) : n.delete(p.kluc)));
                        return n;
                      })}
                      style={{ accentColor: C.accent, cursor: "pointer" }} />
                  </th>
                  {["Dátum", "Suma", "Protistrana", "Kategória"].map((h) => (
                    <th key={h} style={{ ...S.th, textAlign: h === "Suma" ? "right" : "left" }}>{h}</th>
                  ))}
                  <th style={{ ...S.th, width: 46, textAlign: "center" }} title="Potvrdiť">✓</th>
                </tr>
              </thead>
              <tbody>
                {viditelne.slice(0, 400).map((p) => (
                  <Fragment key={p.kluc}>
                  <tr style={{ background: oznacene.has(p.kluc) ? mix(C.accent, 7) : undefined }}>
                    <td style={{ ...S.td, textAlign: "center", padding: "3px 4px" }}>
                      <input type="checkbox" checked={oznacene.has(p.kluc)}
                        onChange={() => setOznacene((prev) => {
                          const n = new Set(prev);
                          if (n.has(p.kluc)) n.delete(p.kluc); else n.add(p.kluc);
                          return n;
                        })}
                        style={{ accentColor: C.accent, cursor: "pointer" }} />
                    </td>
                    <td style={{ ...S.td, whiteSpace: "nowrap", fontSize: 12 }}>{fmtDMY(p.datum)}</td>
                    <td style={{ ...S.td, textAlign: "right", whiteSpace: "nowrap", color: p.suma < 0 ? C.text : C.green, fontVariantNumeric: "tabular-nums" }}>{fmtCZK(p.suma)}</td>
                    <td style={{ ...S.td, fontSize: 12 }}>
                      <div onClick={() => oznacRovnake(p.protistrana)} title={`Označiť všetky pohyby „${p.protistrana}"`}
                        style={{ color: C.text, cursor: "pointer" }}>{p.protistrana || "—"}</div>
                      {/* Text z banky sa už neprepisuje (8. 11. 2026): do 8. 11. tu bolo
                          políčko, ktoré ho menilo, a nevyzeralo ako poznámka. */}
                      {p.poznamka && <div title={p.poznamka} style={{ fontSize: 11.5, color: C.textDim, maxWidth: 460, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.poznamka}</div>}
                      <MojaPoznamka text={p.mojaPoznamka || ""} onUloz={(t) => ulozPoznamku(p.kluc, t)} />
                    </td>
                    <td style={{ ...S.td, padding: "3px 6px" }}>
                      {(() => {
                        const split = pohybSplits?.[p.kluc];
                        if (platnySplit(split)) {
                          const casti = rozdelPohyb(p.suma, split);
                          return (
                            <div>
                              {casti.map((c, ci) => (
                                <div key={ci} style={{ fontSize: 11.5, color: C.text }}>
                                  <span style={{ color: C.textDim }}>{split[ci].pct}%</span> {popisCiel(c.ciel)} <span style={{ color: C.textDim, fontVariantNumeric: "tabular-nums" }}>{fmtCZK(-c.ciastka)}</span>
                                </div>
                              ))}
                              {onSplit && (
                                <button onClick={() => otvorDelenie(p.kluc)} style={{ background: "none", border: "none", color: C.accentLight, cursor: "pointer", fontSize: 11, padding: "2px 0" }}>upraviť rozdelenie</button>
                              )}
                            </div>
                          );
                        }
                        // Príjem: namiesto kategórie stav z kroku Platby a balíčky.
                        if (p.suma > 0) {
                          const st = stavPrijmu(p);
                          return (
                            <div style={{ fontSize: 11.5 }}>
                              {st === "klient" && <span style={{ color: C.green }}>✓ {p.klienti}</span>}
                              {/* Druh príjmu: platba klienta (krok 3) / predaj produktu / iný. */}
                              {st !== "klient" && (
                                <select value={jeZaradenyPrijem(p.kategoria) ? p.kategoria : ""} disabled={busy}
                                  onChange={(e) => void zmen(e.target.value, [p.kluc])}
                                  aria-label={`Druh príjmu ${p.protistrana}`}
                                  style={{ display: "block", marginBottom: 3, background: C.bg, color: C.text, border: `1px solid ${C.border}`, borderRadius: 7, fontSize: 11.5, padding: "3px 6px", cursor: "pointer", fontFamily: "inherit" }}>
                                  {KATEGORIE_PRIJMU_BANKA.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                                </select>
                              )}
                              {st === "nieKlient" && <span style={{ color: C.textMuted }}>nie je klient</span>}
                              {st === "caka" && (onPlatby
                                ? <button onClick={onPlatby} style={{ background: "none", border: "none", padding: 0, color: C.orange, cursor: "pointer", fontSize: 11.5, textAlign: "left" }}>čaká na priradenie → Platby a balíčky</button>
                                : <span style={{ color: C.orange }}>čaká na priradenie klientovi</span>)}
                              {/* Vrátenie od Alzy, vlastný vklad… — to sa rieši tu, nie v Platbách. */}
                              {onSplit && st !== "klient" && (
                                <button onClick={() => otvorDelenie(p.kluc)} title="Vrátenie nákladu alebo ručný príjem" style={{ display: "block", background: "none", border: "none", color: C.textDim, cursor: "pointer", fontSize: 11, padding: "2px 0" }}>⑂ vrátenie / príjem</button>
                              )}
                            </div>
                          );
                        }
                        const fakt = fakturyPohybov?.[p.kluc];
                        const alzaBezFaktury = !fakt && fakturyPohybov && /alza/i.test(p.protistrana) && p.suma < 0;
                        return (
                          <div>
                            {fakt && (
                              <div style={{ fontSize: 11.5, color: C.green, marginBottom: 3 }} title={`Faktúra ${fakt.cisla.join(", ")}`}>
                                ✓ rozpísané podľa faktúry ({fakt.poloziek} {fakt.poloziek === 1 ? "položka" : fakt.poloziek < 5 ? "položky" : "položiek"})
                              </div>
                            )}
                            {alzaBezFaktury && (onNahratFaktury
                              ? <button onClick={onNahratFaktury} style={{ display: "block", background: "none", border: "none", padding: 0, marginBottom: 3, color: C.orange, cursor: "pointer", fontSize: 11.5, textAlign: "left" }}>chýba faktúra → nahrať</button>
                              : <div style={{ fontSize: 11.5, color: C.orange, marginBottom: 3 }}>chýba faktúra (Workspace → Kontrola peňazí → Faktúry z Alzy)</div>)}
                            {!fakt && <VyberKategorie
                              hodnota={p.kategoria}
                              pocetOznacenych={oznacene.has(p.kluc) ? oznacene.size : 0}
                              onZmena={(kat) => void zmen(kat, oznacene.has(p.kluc) && oznacene.size > 1 ? undefined : [p.kluc])}
                            />}
                            {onSplit && !fakt && (
                              <button onClick={() => otvorDelenie(p.kluc)} title="Rozdeliť pohyb na časti / označiť ako príjem alebo vrátenie" style={{ background: "none", border: "none", color: C.textDim, cursor: "pointer", fontSize: 11, padding: "2px 0" }}>⑂ rozdeliť / priradiť</button>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                    {/* Potvrdenie úplne vpravo: zelená fajka = „videl som, sedí";
                        riadok potom z plochy uzávierky zmizne. */}
                    <td style={{ ...S.td, textAlign: "center", padding: "3px 6px", width: 46 }}>
                      {cakaNaPotvrdenie(p, maSplit(p)) && (
                        <button disabled={busy} onClick={() => void potvrd([p.kluc])}
                          title="Videl som, sedí — potvrdiť" aria-label={`Potvrdiť ${p.protistrana}`}
                          style={{ width: 28, height: 28, borderRadius: 14, padding: 0, fontSize: 14, fontWeight: 800, cursor: busy ? "default" : "pointer", fontFamily: "inherit", border: `1.5px solid ${mix(C.green, 60)}`, background: mix(C.green, 14), color: C.green }}>✓</button>
                      )}
                      {jePotvrdeny(p, maSplit(p)) && p.potvrdene && filter === "potvrdene" && (
                        <button disabled={busy} onClick={() => void potvrd([p.kluc], true)} title="Vrátiť medzi nepotvrdené"
                          style={{ background: "none", border: "none", color: C.textDim, fontSize: 11, cursor: "pointer", fontFamily: "inherit" }}>vrátiť</button>
                      )}
                    </td>
                  </tr>
                  {onSplit && delenyKluc === p.kluc && (
                    <tr>
                      <td colSpan={6} style={{ ...S.td, background: mix(C.accent, 8), padding: "10px 12px" }}>
                        <div style={{ fontSize: 12, color: C.textDim, marginBottom: 8 }}>
                          Rozdeľuješ <b style={{ color: C.text }}>{fmtCZK(p.suma)}</b> ({fmtDMY(p.datum)}, {p.protistrana || "—"}). Percentá musia dať 100 %. Cieľ „Príjem" = ručný príjem; kladný pohyb na nákladovú kategóriu ten náklad zníži (vrátenie).
                        </div>
                        {koncept.map((c, ci) => (
                          <div key={ci} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6, flexWrap: "wrap" }}>
                            <select value={c.ciel} onChange={(e) => setKoncept((k) => k.map((x, j) => (j === ci ? { ...x, ciel: e.target.value } : x)))}
                              style={{ background: C.bg, color: C.text, border: `1px solid ${mix(C.accent, 40)}`, borderRadius: 7, fontSize: 12, padding: "5px 7px", maxWidth: 300, cursor: "pointer" }}>
                              <option value="">— cieľ —</option>
                              {[...new Set(KAT.map((k) => k.skupina))].filter(Boolean).map((sk) => (
                                <optgroup key={sk} label={sk}>
                                  {KAT.filter((k) => k.skupina === sk).map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                                </optgroup>
                              ))}
                            </select>
                            <input type="number" value={c.pct} min={0} max={100} onChange={(e) => setKoncept((k) => k.map((x, j) => (j === ci ? { ...x, pct: Number(e.target.value) } : x)))}
                              style={{ width: 64, background: C.bg, color: C.text, border: `1px solid ${C.border}`, borderRadius: 7, fontSize: 12, padding: "5px 7px" }} />
                            <span style={{ fontSize: 12, color: C.textDim }}>%</span>
                            {koncept.length > 1 && (
                              <button onClick={() => setKoncept((k) => k.filter((_, j) => j !== ci))} style={{ background: "none", border: "none", color: C.textDim, cursor: "pointer", fontSize: 12 }}>✕</button>
                            )}
                          </div>
                        ))}
                        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 6 }}>
                          <button onClick={() => setKoncept((k) => [...k, { ciel: "", pct: Math.max(0, 100 - suciastPct) }])} style={{ background: "none", border: `1px dashed ${C.border}`, color: C.textMuted, borderRadius: 7, fontSize: 12, padding: "4px 10px", cursor: "pointer" }}>+ časť</button>
                          <span style={{ fontSize: 12, color: Math.abs(suciastPct - 100) < 0.01 ? C.green : C.orange }}>súčet {suciastPct} %</span>
                          <span style={{ marginLeft: "auto" }} />
                          <button disabled={!platnySplit(koncept)} onClick={() => { onSplit(p.kluc, koncept); setDelenyKluc(null); }}
                            style={{ background: platnySplit(koncept) ? mix(C.accent, 30) : C.track, color: platnySplit(koncept) ? C.text : C.textDim, border: `1px solid ${mix(C.accent, 45)}`, borderRadius: 7, fontSize: 12, padding: "5px 12px", cursor: platnySplit(koncept) ? "pointer" : "not-allowed", fontWeight: 600 }}>Uložiť rozdelenie</button>
                          {platnySplit(pohybSplits?.[p.kluc]) && (
                            <button onClick={() => { onSplit(p.kluc, []); setDelenyKluc(null); }} style={{ background: "none", border: "none", color: C.red, cursor: "pointer", fontSize: 12 }}>zrušiť rozdelenie</button>
                          )}
                          <button onClick={() => setDelenyKluc(null)} style={{ background: "none", border: "none", color: C.textDim, cursor: "pointer", fontSize: 12 }}>zavrieť</button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
                ))}
              </tbody>
            </table>
          </TableWrap>
          {viditelne.length > 400 && (
            <div style={{ fontSize: 11.5, color: C.textDim, marginTop: 8 }}>
              Zobrazených prvých 400 — zúž to filtrom alebo hľadaním.
            </div>
          )}

          {/* Naučené pravidlá — ZBALENÉ (Jerry, 10. 10. 2026: „môžeš dať tie
              naučené pravidlá schovať do zabaľovacieho okna").

              Musia byť dostupné, lebo zle zaradené pravidlo sa tichým
              opakovaním zavlečie do každého ďalšieho mesiaca. Ale sú to
              desiatky štítkov pod prácou, ktorá sa práve robí — a človek ich
              otvára len vtedy, keď niečo hľadá. Počet v nadpise stačí na to,
              aby sa nezabudlo, že existujú. */}
          <div style={{ marginTop: 18 }}>
            <button onClick={() => setPravidlaOtvorene((x) => !x)}
              style={{ border: "none", background: "transparent", padding: 0, cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ color: C.textDim, fontSize: 12 }}>{pravidlaOtvorene ? "▾" : "▸"}</span>
              <H3><Info label={`Naučené pravidlá (${pravidla.length})`} text="Čo si appka zapamätala z tvojho zaraďovania. Nasledujúci import ich použije automaticky. Zlé pravidlo prepíšeš tak, že ten istý text zaradíš inam — posledné zaradenie vyhráva." /></H3>
            </button>
            {!pravidlaOtvorene ? null : pravidla.length ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 8 }}>
                {pravidla.map((r, i) => (
                  <span key={i} style={{ fontSize: 11, color: C.textMuted, background: C.track, borderRadius: 12, padding: "3px 10px" }}>
                    {r.vzor} → <b style={{ color: C.accentLight }}>{KAT.find((k) => k.value === r.kategoria)?.label || r.kategoria}</b>
                  </span>
                ))}
              </div>
            ) : <Empty>Zatiaľ žiadne — naučia sa pri prvom zápise.</Empty>}
          </div>
        </div>
      )}
    </Card>
    {/* Portálom: karta Workspace je absolútne umiestnená a orezáva, okno by v nej uviazlo. */}
    {oknoPravidla && typeof document !== "undefined" && createPortal(
      <div onClick={() => setOknoPravidla(false)} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
        <div role="dialog" aria-modal="true" aria-label="Potvrdiť výdavky so známym pravidlom" onClick={(e) => e.stopPropagation()}
          style={{ background: C.surface, color: C.text, borderRadius: 12, border: `1px solid ${C.border}`, padding: 16, width: "min(560px, 100%)", maxHeight: "86vh", display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>Potvrdiť {vybranePravidlom.length} {vybranePravidlom.length === 1 ? "výdavok" : vybranePravidlom.length < 5 ? "výdavky" : "výdavkov"} so známym pravidlom?</div>
          <div style={{ fontSize: 12, color: C.textMuted, margin: "4px 0 10px", lineHeight: 1.5 }}>
            Kategóriu im dalo pravidlo, ktoré si už raz potvrdil. Kategóriu, ktorá nesedí, odškrtni — ostane na ručné. Výdavky bez pravidla sa nepotvrdia. ⌘Z vráti.
          </div>
          <div style={{ overflowY: "auto", minHeight: 0, flexGrow: 1 }}>
            {skupinyPravidla.map((sk) => (
              <label key={sk.kategoria} style={{ display: "flex", gap: 9, alignItems: "baseline", padding: "6px 0", borderBottom: `1px solid ${mix(C.border, 45)}`, cursor: "pointer" }}>
                <input type="checkbox" checked={!vynechaneKat.has(sk.kategoria)}
                  onChange={(e) => setVynechaneKat((v) => { const n = new Set(v); if (e.target.checked) n.delete(sk.kategoria); else n.add(sk.kategoria); return n; })}
                  style={{ accentColor: C.accent, cursor: "pointer" }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600 }}>{popisCiel(sk.kategoria)}</span>
                  <span style={{ display: "block", fontSize: 11, color: C.textDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sk.kto.slice(0, 4).join(", ")}{sk.kto.length > 4 ? ` a ďalší (${sk.kto.length - 4})` : ""}</span>
                </span>
                <span style={{ fontSize: 12, color: C.textMuted, whiteSpace: "nowrap" }}>{sk.pocet}×</span>
                <span style={{ fontSize: 12.5, minWidth: 92, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{fmtCZK(sk.suma)}</span>
              </label>
            ))}
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap", marginTop: 12 }}>
            <span style={{ fontSize: 12.5, marginRight: "auto" }}>Spolu <b style={{ fontVariantNumeric: "tabular-nums" }}>{fmtCZK(vybranePravidlom.reduce((a, p) => a + p.suma, 0))}</b></span>
            <button onClick={() => setOknoPravidla(false)} style={{ padding: "7px 13px", borderRadius: 8, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted }}>Zrušiť</button>
            <button disabled={!vybranePravidlom.length || busy} onClick={() => void potvrdPravidlom()}
              style={{ padding: "7px 14px", borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: vybranePravidlom.length ? "pointer" : "not-allowed", fontFamily: "inherit", border: `1px solid ${mix(C.green, 50)}`, background: mix(C.green, 16), color: C.green }}>
              ✓ Potvrdiť {vybranePravidlom.length}
            </button>
          </div>
        </div>
      </div>,
      document.body,
    )}
    </div>
  );
}

/**
 * Vlastná poznámka k pohybu (Jerry, 8. 11. 2026): „pri potvrdzovaní platieb by
 * som chcel mať možnosť priradiť poznámku, aby som to mohol vidieť vo VZAS".
 * Ten istý riadok je v Kontrole peňazí aj vo VZAS → Zapísané pohyby.
 * Enter alebo odchod z poľa uloží, Escape zahodí. „Uložené" až po odpovedi servera.
 */
function MojaPoznamka({ text, onUloz }: { text: string; onUloz: (t: string) => Promise<boolean> }) {
  const [pise, setPise] = useState(false);
  const [hodnota, setHodnota] = useState(text);
  const [bezi, setBezi] = useState(false);
  useEffect(() => { if (!pise) setHodnota(text); }, [text, pise]);
  const uloz = async () => {
    if (bezi) return;
    if (hodnota.trim() === text) { setPise(false); return; }
    setBezi(true);
    const ok = await onUloz(hodnota);
    setBezi(false);
    if (ok) setPise(false);
  };
  if (pise) {
    return (
      <input
        autoFocus value={hodnota} disabled={bezi} maxLength={400}
        onChange={(e) => setHodnota(e.target.value)}
        onBlur={() => void uloz()}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); void uloz(); }
          if (e.key === "Escape") { setHodnota(text); setPise(false); }
        }}
        placeholder="napr. za čo to bolo, pre koho"
        aria-label="Poznámka k pohybu"
        style={{ marginTop: 3, width: "100%", maxWidth: 460, background: C.bg, border: `1px solid ${C.accent}`, borderRadius: 6, color: C.text, fontSize: 12, padding: "3px 7px", fontFamily: "inherit", boxSizing: "border-box" }}
      />
    );
  }
  return (
    <button type="button" onClick={() => setPise(true)} title={text ? "Upraviť poznámku" : "Pridať vlastnú poznámku"}
      style={{ display: "block", marginTop: 2, background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left", fontFamily: "inherit", fontSize: 12, color: text ? C.accentLight : C.textMuted, maxWidth: 460 }}>
      {text ? `✎ ${text}` : "+ poznámka"}
    </button>
  );
}
