import { VyberMena } from "./VyberMena";
import { CENA_UVODNEHO } from "../../lib/psb/sedeniaZKalendara";
import { rozdelPolozky, type FakturaNavrh } from "../../lib/psb/fakturaNavrh";
import { NahladFaktury } from "./NahladFaktury";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { oznam } from "../../lib/psb/obnovaSignal";
import { C, mix } from "../../lib/psb/theme";
import { vytlacFakturu } from "../../lib/psb/fakturaHtml";
import { adresyMailu } from "../../lib/psb/mime";
import { mailFaktury } from "../../lib/psb/mailFaktury";
import {
  DODAVATEL, POPISY, SPLATNOST_DNI, den, poSplatnosti, splatnostZ, stavFaktury, suma, type Faktura, type PolozkaFaktury,
} from "../../lib/psb/vydanaFaktura";
import { Card, Info } from "./ui";
import { SmsKlientovi } from "./SmsKlientovi";
import { dlhyNaFakturu } from "../../lib/psb/fakturaDlhy";
import { BALICKY_NA_DALSI, terminSlovom } from "../../lib/psb/fakturaNaDalsi";
import type { DlhPolozka } from "../../lib/psb/zaplatene";
import { dnesPraha } from "../../lib/psb/cas";
import { fmtCZK } from "../../lib/psb/format";

/**
 * VYDANÉ FAKTÚRY.
 *
 * Jerry fakturoval v iDokladi — 84 faktúr od 2023, z toho 37 za rok 2026.
 * Nikto iný ich od neho nepotrebuje, takže celý doklad môže vzniknúť tu:
 * pri balíčku, ktorým pohľadávka vzniká.
 *
 * ČO TU ZÁMERNE NIE JE: mazanie. Faktúra sa stornuje a číslo v rade zostane
 * obsadené. Diera v číslovaní je vec, ktorú po roku nikto nevysvetlí.
 */

type Riadok = {
  id: string; cislo: string; klient: string; balicek_id: string | null;
  na_dalsi_balicek?: number; dalsi_nazov?: string | null;
  vystavene: string; splatnost: string; popis: string; ks: number;
  cena_czk: number; celkom_czk: number;
  odb_firma: string; odb_ico: string; odb_dic: string; odb_ulica: string;
  odb_psc: string; odb_mesto: string; odb_stat: string; odb_email: string;
  poznamka: string; odoslane_at: string | null; odoslane_komu: string;
  uhradene_at: string | null; storno_at: string | null; storno_dovod: string;
  /** Položky za ďalších klientov na tej istej faktúre. */
  dalsie?: PolozkaFaktury[];
  /** Kedy faktúra naposledy odišla SMS (z auditu `sms-faktura`). */
  sms_at?: string;
};

/**
 * Rozpísaná položka za ďalšieho klienta — čísla ako text, kým sa píšu.
 * `naDoklade` — meno klienta sa ukáže pri jeho položke na doklade (predvolene nie).
 */
type DalsiaPolozka = { klient: string; popis: string; ks: string; cena: string; naDoklade: boolean; balicekId?: string | null };

type Odberatel = { id: string; klient: string; firma: string; ico: string; dic: string; ulica: string; psc: string; mesto: string; stat: string };

type Udaje = {
  klient: string; stat: string; firma: string; ico: string; dic: string;
  ulica: string; psc: string; mesto: string; email: string; dalsie_maily: string;
  telefon: string; web: string; os_titul: string; os_meno: string;
  os_priezvisko: string; os_mobil: string;
};

/** `dlh`: suma je to, čo klient na balíček dlží (`fakturaZBalicka`), nie jeho cena. */
export type FakturaPredvolba = { klient: string; popis: string; cena: number; balicekId?: string; dlh?: boolean; naDalsi?: boolean; navrh?: FakturaNavrh };

const PRAZDNE_UDAJE: Omit<Udaje, "klient"> = {
  stat: "Česká republika", firma: "", ico: "", dic: "", ulica: "", psc: "", mesto: "",
  email: "", dalsie_maily: "", telefon: "", web: "",
  os_titul: "", os_meno: "", os_priezvisko: "", os_mobil: "",
};

const dnes = () => dnesPraha();

const naFakturu = (r: Riadok): Faktura => ({
  cislo: r.cislo, klient: r.klient, vystavene: r.vystavene, splatnost: r.splatnost,
  popis: r.popis, ks: r.ks, cena: r.cena_czk, celkom: r.celkom_czk,
  poznamka: r.poznamka, stornoAt: r.storno_at, uhradeneAt: r.uhradene_at,
  ...(r.dalsie?.length ? { dalsie: r.dalsie } : {}),
  odberatel: {
    firma: r.odb_firma, ico: r.odb_ico, dic: r.odb_dic, ulica: r.odb_ulica,
    psc: r.odb_psc, mesto: r.odb_mesto, stat: r.odb_stat, email: r.odb_email,
  },
});

const poleStyl: React.CSSProperties = {
  padding: "7px 9px", borderRadius: 8, border: `1px solid ${C.border}`,
  background: C.bg, color: C.text, fontFamily: "inherit", fontSize: 12.5, width: "100%",
  boxSizing: "border-box",
};
const popisStyl: React.CSSProperties = { fontSize: 11, color: C.textDim, marginBottom: 3, display: "block" };
const nadpisSekcie: React.CSSProperties = { fontSize: 11, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: C.accentLight, margin: "14px 0 6px" };
const chipStyl: React.CSSProperties = { display: "inline-flex", gap: 5, alignItems: "center", padding: "5px 10px", borderRadius: 99, border: `1px solid ${C.border}`, fontSize: 12, color: C.textMuted, background: "transparent", cursor: "pointer", fontFamily: "inherit" };
const chipOn: React.CSSProperties = { borderColor: C.accent, background: mix(C.accent, 16), color: C.accentLight };
const tdStyl: React.CSSProperties = { padding: "4px 6px", verticalAlign: "middle" };
const poleMaleStyl: React.CSSProperties = { ...poleStyl, padding: "6px 8px" };
const malyTl: React.CSSProperties = { height: 34, borderRadius: 8, border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted, cursor: "pointer", fontFamily: "inherit", fontSize: 12 };
const rychlyTl: React.CSSProperties = { padding: "6px 11px", borderRadius: 999, fontSize: 12, cursor: "pointer", border: `1px dashed ${C.border}`, background: "transparent", color: C.textMuted, fontFamily: "inherit" };

function Pole({ label, hodnota, nastav, sirka = 1, typ = "text", placeholder = "" }: {
  label: string; hodnota: string; nastav: (v: string) => void; sirka?: number; typ?: string; placeholder?: string;
}) {
  return (
    <div style={{ flex: `${sirka} 1 ${sirka * 110}px`, minWidth: 110 }}>
      <span style={popisStyl}>{label}</span>
      <input type={typ} value={hodnota} placeholder={placeholder} onChange={(e) => nastav(e.target.value)} style={poleStyl} />
    </div>
  );
}

export function VydaneFaktury({ mena, treneri, predvolba, onPredvolbaSpracovana, lenTrenera, dlhy, acks }: {
  mena: string[];
  /** Odpovede „nie" pri dlhu mimo faktúry (`faktura-dlh-nie|…`). */
  acks?: Record<string, unknown>;
  /** Dlhy klientov (`data.dlhy`) — formulár ponúkne pridať na faktúru, čo na nej nie je. */
  dlhy?: DlhPolozka[];
  /** Kto klienta vedie — podľa toho sa mail podpíše. */
  treneri?: Record<string, string>;
  /**
   * Len faktúry klientov tohto trénera (beta, Jerry 5. 10. 2026: „platby,
   * balíčky aj faktúry si každý rieši svojich klientov"). Prázdne = všetky.
   */
  lenTrenera?: string | null;
  predvolba?: FakturaPredvolba | null;
  onPredvolbaSpracovana?: () => void;
}) {
  const [riadky, setRiadky] = useState<Riadok[] | null>(null);
  /** Filter zoznamu podľa toho, či je faktúra zaplatená (Jerry, 1. 11. 2026). */
  const [ukazat, setUkazat] = useState<"vsetky" | "nezaplatene" | "zaplatene">("vsetky");
  const [udaje, setUdaje] = useState<Udaje[]>([]);
  /**
   * ĎALŠIE FIRMY KLIENTA (Jerry, 20. 10. 2026: „ulož obidva a daj mi možnosť
   * to zmeniť, predvolene nechaj 19806710"). Predvolená je v `udaje`; tu sú
   * ostatné. Výber platí pre jednu faktúru, „nastaviť ako predvolenú" natrvalo.
   */
  const [odberatelia, setOdberatelia] = useState<Odberatel[]>([]);
  const [odberatelId, setOdberatelId] = useState("");
  const [chyba, setChyba] = useState("");
  const [hlaska, setHlaska] = useState("");
  const [pracujem, setPracujem] = useState("");
  const [otvorenaNova, setOtvorenaNova] = useState(false);
  /** Pod menom klienta stoja štyri firmy; zvyšok na klik (návrh B, 13. 12. 2026). */
  const [vsetkyFirmy, setVsetkyFirmy] = useState(false);
  /** Pri ktorom riadku je otvorený výber popisu z minulých faktúr (−1 = hlavný). */
  const [popisyPre, setPopisyPre] = useState<number | null>(null);
  /** Čo povedal register ARES na zadané IČ (13. 12. 2026). */
  const [aresStav, setAresStav] = useState<{ ok: boolean; text: string } | null>(null);
  const posledneIco = useRef("");
  /** Faktúra, ku ktorej je otvorené okno SMS (id). */
  const [smsK, setSmsK] = useState<string | null>(null);
  /**
   * AKO POSLAŤ — MAILOM, SMS ALEBO OBOJE (Jerry, 29. 10. 2026: „nech vznikne
   * od Kokpitu otázka: chceš FA poslať mailom, SMS alebo oboje?").
   * `vyber` = faktúra, pri ktorej sa práve pýta; `smsPoMaile` = po úspešnom
   * maile sa otvorí okno SMS. Každá správa sa aj tak odosiela vlastným
   * klikom — mail aj SMS idú k cudziemu človeku a späť sa vziať nedajú.
   */
  const [vyberPoslania, setVyberPoslania] = useState<string | null>(null);
  /** Riadok s otvoreným „⋯" (storno, zmazať). */
  const [menuRiadku, setMenuRiadku] = useState<string | null>(null);
  const [smsPoMaile, setSmsPoMaile] = useState<string | null>(null);
  const [upravujemUdaje, setUpravujemUdaje] = useState(false);
  const [f, setF] = useState({
    klient: "", popis: "", ks: "1", cena: "", vystavene: dnes(),
    splatnostDni: String(SPLATNOST_DNI), poznamka: "", balicekId: "",
  });
  /**
   * Cena balíčka, z ktorého faktúra vznikla.
   *
   * Jerry, 8. 10. 2026: „QR na 6 990 pre Martina Vaška, a keď som mu poslal
   * faktúru, prišla na 7 790 — pritom má předplatné a Kokpit u neho ukazuje
   * 6 990." Doklad 20261001 to naozaj hovorí. Stalo sa to tak, že klik na
   * hotový popis prepísal AJ sumu: ponuka popisov nesie svoju obvyklú cenu
   * a tá je pri balíčku 7 790. Cena balíčka je tvrdý údaj, popis je text —
   * text sa odteraz mení sám, suma len keď ju nikto nenastavil.
   */
  const [cenaBalicka, setCenaBalicka] = useState<number | null>(null);
  /**
   * Faktúra na ďalší balíček (Jerry, 4. 11. 2026): balíček vznikne až prvým
   * tréningom, faktúra čaká a on si ju pri vzniku priradí (`fakturaNaDalsi.ts`).
   */
  const [naDalsi, setNaDalsi] = useState<{ nazov: string; prvyTrening: string | null; uzCaka: string | null } | null>(null);
  // Suma predvoľby je dlh, nie cena balíčka — upozornenie potom hovorí „zostáva doplatiť".
  const [cenaZDlhu, setCenaZDlhu] = useState(false);
  const [u, setU] = useState<Omit<Udaje, "klient">>(PRAZDNE_UDAJE);
  /**
   * Ďalší klienti na tej istej faktúre. Jerry, 4. 10. 2026: „Dan a Monika
   * platia na jednu faktúru" — firma dostane jeden doklad, ale každý z nich
   * má svoje členstvo a svoju platbu.
   */
  const [dalsie, setDalsie] = useState<DalsiaPolozka[]>([]);
  /**
   * Rozpísaný mail pred odoslaním.
   *
   * Jerry, 26. 9. 2026: „nech na mňa ešte raz vyskočí adresa, kam sa posiela,
   * s textom a možnosťou úpravy, prípadne s prepnutím na vykanie." Doklad ide
   * cudziemu človeku — posledný pohľad pred odoslaním je lacnejší než
   * ospravedlnenie.
   */
  const [mail, setMail] = useState<{ id: string; cislo: string; komu: string; predmet: string; telo: string; uvod: string; trener: string; vykanie: boolean; znova: boolean } | null>(null);

  const nacitaj = useCallback(async () => {
    const j = await fetch("/api/vydane-faktury", { credentials: "same-origin" })
      .then((r) => r.json()).catch(() => ({ ok: false }));
    if (!j?.ok) { setChyba(j?.error || "Faktúry sa nenačítali."); return; }
    setRiadky(j.faktury || []);
    setUdaje(j.udaje || []);
    setOdberatelia(j.odberatelia || []);
  }, []);
  useEffect(() => { void nacitaj(); }, [nacitaj]);

  // Príchod z balíčka: formulár sa otvorí predvyplnený. Jerry, 26. 9. 2026:
  // „pri vytvorení balíčka vznikne možnosť vytvoriť faktúru, pre ktorú keď sa
  // rozhodnem, tak sa automaticky všetko vyplní."
  const zapniNaDalsi = useCallback(async (klient: string) => {
    setPracujem("na-dalsi"); setChyba(""); setHlaska("");
    const j = await fetch("/api/vydane-faktury", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "navrh-na-dalsi", klient }),
    }).then((r) => r.json()).catch(() => ({ ok: false, error: "Návrh sa nenačítal — skús znova." })) as
      { ok?: boolean; error?: string; nazov?: string; cena?: number | null; popis?: string; prvyTrening?: string | null; uzCaka?: string | null };
    setPracujem("");
    if (!j.ok) { setChyba(j.error || "Návrh sa nenačítal — skús znova."); return; }
    setNaDalsi({ nazov: j.nazov || "", prvyTrening: j.prvyTrening ?? null, uzCaka: j.uzCaka ?? null });
    setF((s) => ({ ...s, popis: j.popis || "", ks: "1", cena: j.cena ? String(Math.round(j.cena)) : "", balicekId: "" }));
    setCenaBalicka(j.cena ? Math.round(j.cena) : null);
    setCenaZDlhu(false);
  }, []);
  const vyberBalicekNaDalsi = (nazov: string) => {
    const s = BALICKY_NA_DALSI.find((x) => x.nazov === nazov);
    // Vlastný text pre firmu ostáva, názov predošlého balíčka sa vymení.
    setF((x) => ({ ...x, cena: String(s?.cena ?? ""), popis: !x.popis || BALICKY_NA_DALSI.some((y) => y.nazov === x.popis) ? nazov : x.popis }));
    setCenaBalicka(s?.cena ?? null);
    setNaDalsi((n) => n && { ...n, nazov });
  };

  /** Firma a e-mail z Jarvisovho návrhu — nalejú sa, až keď formulár načíta údaje klienta. */
  const navrhUdajov = useRef<FakturaNavrh | null>(null);
  useEffect(() => {
    const n = predvolba?.navrh;
    if (!n) return;
    const { hlavna, dalsie: ine } = rozdelPolozky(n);
    navrhUdajov.current = n;
    setNaDalsi(null);
    setF((s) => ({
      ...s, klient: n.klient, popis: hlavna.popis, ks: String(hlavna.ks), cena: String(hlavna.cena),
      vystavene: dnes(), balicekId: "", poznamka: n.poznamka || "",
      splatnostDni: String(n.splatnostDni || SPLATNOST_DNI),
    }));
    setDalsie(ine.map((p) => ({ klient: n.klient, popis: p.popis, ks: String(p.ks), cena: String(p.cena), naDoklade: false })));
    setCenaBalicka(null); setCenaZDlhu(false);
    setOtvorenaNova(true);
    onPredvolbaSpracovana?.();
    if (n.naDalsi) void (async () => {
      await zapniNaDalsi(n.klient);
      // Server navrhne balíček podľa histórie; platí ten, ktorý vyčítal Jarvis z mailu.
      setNaDalsi((x) => x && { ...x, nazov: n.naDalsi! });
      setCenaBalicka(BALICKY_NA_DALSI.find((b) => b.nazov === n.naDalsi)?.cena ?? null);
      setF((s) => ({ ...s, popis: hlavna.popis, ks: String(hlavna.ks), cena: String(hlavna.cena) }));
    })();
  }, [predvolba, onPredvolbaSpracovana, zapniNaDalsi]);

  useEffect(() => {
    if (!predvolba || predvolba.navrh) return;
    setNaDalsi(null);
    setF((s) => ({
      ...s, klient: predvolba.klient, popis: predvolba.popis,
      cena: predvolba.cena ? String(Math.round(predvolba.cena)) : "",
      vystavene: dnes(), balicekId: predvolba.balicekId || "",
    }));
    setCenaBalicka(predvolba.balicekId && predvolba.cena > 0 ? Math.round(predvolba.cena) : null);
    setCenaZDlhu(!!predvolba.dlh);
    setOtvorenaNova(true);
    if (predvolba.naDalsi) void zapniNaDalsi(predvolba.klient);
    onPredvolbaSpracovana?.();
  }, [predvolba, onPredvolbaSpracovana, zapniNaDalsi]);

  // Fakturačné údaje vybraného klienta sa nalejú do formulára údajov.
  const udajeKlienta = useMemo(() => udaje.find((x) => x.klient === f.klient), [udaje, f.klient]);
  /**
   * Keď klient fakturačné údaje NEMÁ, formulár sa otvorí sám a karta zožltne.
   * Jerry, 8. 10. 2026: „vidím, že Petr Baťa môže vystaviť faktúru, ale
   * súčasne vidím, že nemám fakturačné údaje — to by malo na mňa vyskočiť."
   * Dovtedy to bol tlmený odkaz „doplniť" na pravom okraji riadku.
   */
  const dalsieFirmy = useMemo(() => odberatelia.filter((o) => o.klient === f.klient), [odberatelia, f.klient]);
  const jeNovyKlient = !!f.klient.trim() && !mena.includes(f.klient.trim());
  /**
   * FIRMY, NA KTORÉ UŽ PSB FAKTUROVALO — jedna podľa IČ. Kolegovia z jednej
   * firmy si dávajú preplatiť rovnako (Tereza Mikšíková ako Katarína
   * Tchuřová, 13. 12. 2026); údaje sa nemusia prepisovať z obrázka.
   */
  const znameFirmy = useMemo(() => {
    const out = new Map<string, { firma: string; ico: string; dic: string; ulica: string; psc: string; mesto: string; stat: string; od: string }>();
    for (const x of [...udaje, ...odberatelia]) {
      const ico = (x.ico || "").trim();
      if (!ico || !x.firma || out.has(ico) || x.klient === f.klient) continue;
      out.set(ico, { firma: x.firma, ico, dic: x.dic || "", ulica: x.ulica || "", psc: x.psc || "", mesto: x.mesto || "", stat: x.stat || "", od: x.klient });
    }
    return [...out.values()].sort((a, b) => a.firma.localeCompare(b.firma, "cs"));
  }, [udaje, odberatelia, f.klient]);
  const uzMaUvodnu = dalsie.some((d) => d.klient.trim() === f.klient.trim() && /úvod/i.test(d.popis));
  /** Dlhy, ktoré „nie" odmietol — pre túto faktúru sa už neponúknu. */
  const [odmietnuteDlhy, setOdmietnuteDlhy] = useState<string[]>([]);
  const ponukaDlhov = useMemo(
    // Balíček z inej živej faktúry sa neponúka: tá ho už pýta (faktúra na ďalší balíček).
    () => dlhyNaFakturu(dlhy, [f.klient, ...dalsie.map((d) => d.klient)], [f.balicekId, ...dalsie.map((d) => d.balicekId), ...(riadky || []).filter((r) => !r.storno_at).flatMap((r) => [r.balicek_id, ...(r.dalsie || []).map((d) => d.balicekId)])])
      .filter((d) => !odmietnuteDlhy.includes(d.kluc)),
    [dlhy, f.klient, f.balicekId, dalsie, odmietnuteDlhy, riadky],
  );
  const pridajDlhy = (co: typeof ponukaDlhov) => setDalsie((s) => [
    ...s,
    ...co.map((d) => ({ klient: d.klient, popis: d.popis, ks: "1", cena: String(d.suma), naDoklade: false, balicekId: d.balicekId })),
  ]);
  /** Za koho tento klient platil na svojich starších faktúrach (nie stornovaných). */
  const zaKohoMinule = useMemo(() => {
    const out: string[] = [];
    for (const r of riadky || []) {
      if (r.storno_at || r.klient !== f.klient.trim()) continue;
      for (const d of r.dalsie || []) if (d.klient !== r.klient && !out.includes(d.klient)) out.push(d.klient);
    }
    return out;
  }, [riadky, f.klient]);
  const vybrana = dalsieFirmy.find((o) => o.id === odberatelId) || null;
  useEffect(() => { setOdberatelId(""); setNaDalsi(null); }, [f.klient]);
  useEffect(() => {
    const zaklad = udajeKlienta ? { ...PRAZDNE_UDAJE, ...udajeKlienta } : PRAZDNE_UDAJE;
    const n = navrhUdajov.current;
    if (n && n.klient === f.klient) {
      navrhUdajov.current = null;
      const firma = n.ico ? znameFirmy.find((x) => x.ico === n.ico) : undefined;
      const zNavrhu = {
        ...zaklad,
        ...(n.email && !zaklad.email ? { email: n.email } : {}),
        ...(firma ? { firma: firma.firma, ico: firma.ico, dic: firma.dic, ulica: firma.ulica, psc: firma.psc, mesto: firma.mesto, stat: firma.stat || zaklad.stat }
          : n.ico && !zaklad.ico ? { ico: n.ico, firma: n.firma || zaklad.firma } : {}),
      };
      setU(zNavrhu);
      // Čo prišlo z návrhu, treba vidieť a uložiť — formulár údajov sa otvorí.
      setUpravujemUdaje(JSON.stringify(zNavrhu) !== JSON.stringify(zaklad) || !udajeKlienta);
      return;
    }
    setU(zaklad);
    setUpravujemUdaje(!udajeKlienta && !!f.klient);
    // znameFirmy sa mení s klientom; návrh sa číta len raz.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [udajeKlienta, f.klient]);

  const posli = async (telo: Record<string, unknown>, znacka: string) => {
    setPracujem(znacka); setChyba(""); setHlaska("");
    const j = await fetch("/api/vydane-faktury", {
      method: "POST", credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(telo),
    }).then((r) => r.json()).catch(() => ({ ok: false, error: "spojenie" }));
    setPracujem("");
    if (!j?.ok) {
      // Duplicita sa nehlási ako chyba — volajúci sa spýta a pošle znova.
      if (j?.duplicita) return { ok: false as const, duplicita: String(j.duplicita), error: String(j.error || "") };
      setChyba(j?.error || "Nepodarilo sa uložiť."); return null;
    }
    await nacitaj();
    oznam("peniaze");
    return j as { ok: true; cislo?: string; id?: string; duplicita?: undefined };
  };

  /**
   * PDF SA STIAHNE ZO SERVERA (11. 10. 2026).
   *
   * Tlačidlo dovtedy otváralo tlač zo skrytého rámu. Na iPade Safari pri
   * tlači pridá vlastné okraje a presnú A4 posunie — Danova faktúra s dvoma
   * klientmi tak vyšla s druhou, prázdnou stranou a stiahnuť sa nedala.
   * Server sádže tú istú šablónu cez prehliadač na presnú A4 (ako prílohu
   * mailu) a súbor sa stiahne. Tlač ostáva len ako záloha.
   */
  const [pdfBezi, setPdfBezi] = useState("");
  const stiahniPdf = async (r: Riadok) => {
    setPdfBezi(r.id); setChyba("");
    try {
      const res = await fetch("/api/vydane-faktury", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ akcia: "pdf", id: r.id }),
      });
      if (!res.ok || !(res.headers.get("content-type") || "").includes("pdf")) {
        const t = await res.text().catch(() => "");
        throw new Error(`HTTP ${res.status}${t ? `: ${t.slice(0, 160)}` : ""}`);
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url; a.download = `Faktura ${r.cislo}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setChyba(`PDF zo servera nevyšlo (${String((e as Error).message || e).slice(0, 180)}) — otváram tlač.`);
      vytlacFakturu(naFakturu(r));
    } finally {
      setPdfBezi("");
    }
  };

  /** Odoslať sa dá, keď je aspoň jeden adresát a ani jeden pokazený. */
  const adresati = useMemo(() => adresyMailu(mail?.komu || ""), [mail]);
  const mozeOdist = adresati.adresy.length > 0 && adresati.zle.length === 0;

  /**
   * Kým sa faktúry načítavajú, karta je prázdna — ale keď sa načítať NEDAJÚ,
   * musí to povedať. Prvá verzia vracala `null` aj pri chybe, takže sa
   * chybová hláška nemala kde vykresliť a karta ostala biela. „Nič sa
   * nedeje" je najhoršia možná odpoveď: človek klikne znova a znova.
   */
  if (!riadky) {
    return chyba
      ? <div style={{ fontSize: 12.5, color: C.red }}>{chyba}</div>
      : <div style={{ fontSize: 12.5, color: C.textDim }}>načítavam faktúry…</div>;
  }

  // Faktúry klientov iného trénera sa neukazujú; klient bez trénera ostáva
  // Jerrymu (peniaze firmy sú jeho).
  const mojeRiadky = lenTrenera ? riadky.filter((r) => (treneri?.[r.klient] || "Jerry") === lenTrenera) : riadky;
  const zive = mojeRiadky.filter((r) => !r.storno_at);
  const nezaplatene = zive.filter((r) => !r.uhradene_at);
  const meskajuce = nezaplatene.filter((r) => poSplatnosti(naFakturu(r), dnes()));
  const zaplatene = zive.filter((r) => r.uhradene_at);
  const videne = ukazat === "nezaplatene" ? nezaplatene : ukazat === "zaplatene" ? zaplatene : mojeRiadky;
  const tentoRok = zive.filter((r) => r.vystavene.startsWith(String(new Date().getFullYear())));
  const celkomRok = tentoRok.reduce((a, r) => a + r.celkom_czk, 0);

  /** Rozpísané fakturačné údaje sa pred vystavením uložia — inak by doklad vyšiel bez firmy, ktorú náhľad ukazoval. */
  const udajeRozpisane = upravujemUdaje && !!f.klient.trim()
    && JSON.stringify(u) !== JSON.stringify(udajeKlienta ? { ...PRAZDNE_UDAJE, ...udajeKlienta } : PRAZDNE_UDAJE)
    && !!(u.firma.trim() || u.ico.trim() || u.email.trim() || u.ulica.trim());
  const vystav = async (potvrdDuplicitu = false) => {
    if (udajeRozpisane && !potvrdDuplicitu) {
      const ok = await posli({
        akcia: "udaje", klient: f.klient, ...u, dalsieMaily: u.dalsie_maily,
        osTitul: u.os_titul, osMeno: u.os_meno, osPriezvisko: u.os_priezvisko, osMobil: u.os_mobil,
      }, "vystav");
      if (!ok) return;
      setUpravujemUdaje(false);
    }
    const j = await posli({
      potvrdDuplicitu,
      akcia: "vystav", klient: f.klient, popis: f.popis, ks: Number(f.ks) || 1,
      cena: Number(f.cena) || 0, vystavene: f.vystavene,
      splatnostDni: Number(f.splatnostDni) || SPLATNOST_DNI,
      poznamka: f.poznamka, balicekId: f.balicekId || undefined,
      naDalsi: naDalsi?.nazov || undefined,
      odberatelId: vybrana?.id || undefined,
      dalsie: dalsie.map((d) => ({ klient: d.klient.trim(), popis: d.popis, ks: Number(d.ks) || 1, cena: Number(d.cena) || 0, naDoklade: d.naDoklade, balicekId: d.balicekId || undefined })),
    }, "vystav");
    if (!j) return;
    if (!j.ok) {
      if (window.confirm(`${j.error}\n\nVystaviť aj tak druhú?`)) await vystav(true);
      else setChyba(`Nevystavené — ${j.duplicita} už existuje. Nájdeš ju v zozname nižšie.`);
      return;
    }
    setDalsie([]);
    setOdmietnuteDlhy([]);
    setHlaska(naDalsi
      ? `Vystavená faktúra ${j.cislo}. Balíček vznikne prvým tréningom a faktúra sa k nemu pripojí sama.`
      : `Vystavená faktúra ${j.cislo}. Otvor ju a ulož ako PDF.`);
    setNaDalsi(null);
    setOtvorenaNova(false);
    setF((s) => ({ ...s, popis: "", cena: "", poznamka: "", balicekId: "" }));
    setCenaBalicka(null);
    setCenaZDlhu(false);
  };

  /** Otvorí náhľad mailu — text sa zloží tu a dá sa prepísať. */
  const otvorMail = (r: Riadok) => {
    /**
     * DVA MAILY = DVAJA ADRESÁTI.
     *
     * Bohdan Klímek, Panagiotis Tsiolis a Tomáš Krčmár majú firemnú aj
     * súkromnú adresu a nevieme, ktorú čítajú. Doklad preto odchádza na obe
     * naraz. Pole sa dá prepísať — keď Jerry vie, ktorá platí, druhú zmaže.
     */
    const u = udaje.find((x) => x.klient === r.klient);
    const komu = adresyMailu([r.odb_email || u?.email || "", u?.dalsie_maily || ""].join(",")).adresy.join(", ");
    if (!komu) { setChyba(`${r.klient} nemá e-mail — doplň ho vo fakturačných údajoch nižšie.`); return; }
    const t = mailFaktury(naFakturu(r), { trener: treneri?.[r.klient] });
    setChyba("");
    setMail({ id: r.id, cislo: r.cislo, komu, predmet: t.predmet, telo: t.telo, uvod: "", trener: treneri?.[r.klient] || "", vykanie: t.vykanie, znova: !!r.odoslane_at });
  };

  /** Prepnutie tykania/vykania prepíše text — ale len ten nezmenený. */
  const prepniOslovenie = (vykanie: boolean) => {
    if (!mail) return;
    const r = riadky.find((x) => x.id === mail.id);
    if (!r) return;
    const stary = mailFaktury(naFakturu(r), { trener: treneri?.[r.klient], vykanie: mail.vykanie });
    const novy = mailFaktury(naFakturu(r), { trener: treneri?.[r.klient], vykanie });
    // Keď si Jerry text prepísal, prepnutie mu ho neprepíše — vyrobí sa nový
    // len vtedy, keď v poli stojí presne to, čo appka napísala.
    setMail({ ...mail, vykanie, telo: mail.telo === stary.telo ? novy.telo : mail.telo });
  };

  const posliMailTeraz = async () => {
    if (!mail) return;
    const j = await posli({ akcia: "posli-mail", id: mail.id, komu: mail.komu, predmet: mail.predmet, telo: mail.telo, uvod: mail.uvod, vykanie: mail.vykanie, trener: mail.trener }, mail.id);
    if (j) {
      const dalejSms = smsPoMaile === mail.id;
      setHlaska(dalejSms
        ? `Faktúra ${mail.cislo} odišla na ${mail.komu}. Teraz skontroluj SMS pod faktúrou a pošli ju.`
        : `Faktúra ${mail.cislo} odišla na ${mail.komu}.`);
      if (dalejSms) setSmsK(mail.id);
      setSmsPoMaile(null);
      setMail(null);
    }
  };

  /** Firma z tých, na ktoré už PSB fakturuje — doplní a hneď uloží údaje klienta. */
  const vyberFirmu = async (x: (typeof znameFirmy)[number]) => {
    const nove = { ...u, firma: x.firma, ico: x.ico, dic: x.dic, ulica: x.ulica, psc: x.psc, mesto: x.mesto, stat: x.stat || u.stat };
    setU(nove);
    const j = await posli({
      akcia: "udaje", klient: f.klient, ...nove, dalsieMaily: nove.dalsie_maily,
      osTitul: nove.os_titul, osMeno: nove.os_meno, osPriezvisko: nove.os_priezvisko, osMobil: nove.os_mobil,
    }, "udaje");
    if (j) setHlaska(`Platí ${x.firma} — údaje uložené k ${f.klient}.${u.email ? "" : " Doplň ešte e-mail, kam faktúra pôjde."}`);
    if (j && !u.email) setUpravujemUdaje(true);
  };
  /** IČ s ôsmimi číslicami → firma, DIČ a adresa z ARES. Prepíše len to, čo register vie. */
  const nacitajAres = async (vstup: string) => {
    const ico = vstup.replace(/\s/g, "");
    if (ico.length !== 8 || ico === posledneIco.current) { if (ico.length !== 8) setAresStav(null); return; }
    posledneIco.current = ico;
    setAresStav({ ok: true, text: "hľadám v registri ARES…" });
    const j = await fetch("/api/vydane-faktury", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "ares", ico }),
    }).then((r) => r.json()).catch(() => ({ ok: false, error: "ARES sa nedá zavolať — skús znova." })) as { ok?: boolean; error?: string; udaje?: { firma: string; ico: string; dic: string; ulica: string; psc: string; mesto: string; stat: string } };
    if (!j.ok || !j.udaje) { posledneIco.current = ""; setAresStav({ ok: false, text: j.error || "ARES nevrátil nič." }); return; }
    const a = j.udaje;
    setU((x) => (x.ico.replace(/\s/g, "") !== ico ? x : { ...x, firma: a.firma, ico: a.ico, dic: a.dic, ulica: a.ulica, psc: a.psc, mesto: a.mesto, stat: a.stat }));
    setAresStav({ ok: true, text: `Z registra ARES: ${a.firma}, ${[a.ulica, a.psc, a.mesto].filter(Boolean).join(", ")}` });
  };
  /** Tlačidlo bez klienta nesmie byť ticho (Jerry, 13. 12. 2026: „tlačidlá, ktoré nereagujú"). */
  const bezKlienta = () => {
    if (f.klient.trim()) return false;
    setChyba("Najprv napíš meno klienta — hore v políčku Klient.");
    document.querySelector<HTMLInputElement>('input[placeholder^="meno klienta"]')?.focus();
    return true;
  };
  const precoNie = [
    !f.klient.trim() ? "meno klienta" : "",
    naDalsi && !naDalsi.nazov ? "vyber balíček v stĺpci Väzba" : "",
    f.popis.trim().length < 3 ? "popis prvého riadku" : "",
    !(Number(f.cena) > 0) ? "cena prvého riadku" : "",
  ].filter(Boolean).join(", ");
  const otvorInuFirmu = () => {
    setU((x) => ({ ...x, firma: "", ico: "", dic: "", ulica: "", psc: "", mesto: "" }));
    setUpravujemUdaje(true);
    setTimeout(() => document.getElementById("faktura-udaje")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };
  const polozkyNahladu = [
    { popis: f.popis, ks: Number(f.ks) || 0, cena: Number(f.cena) || 0, meno: "" },
    ...dalsie.map((d) => ({ popis: d.popis || f.popis, ks: Number(d.ks) || 0, cena: Number(d.cena) || 0, meno: d.naDoklade && d.klient.trim() !== f.klient.trim() ? d.klient.trim() : "" })),
  ];

  const ulozUdaje = async () => {
    const j = await posli({
      akcia: "udaje", klient: f.klient, ...u, dalsieMaily: u.dalsie_maily,
      osTitul: u.os_titul, osMeno: u.os_meno, osPriezvisko: u.os_priezvisko, osMobil: u.os_mobil,
    }, "udaje");
    if (j) { setHlaska("Fakturačné údaje uložené."); setUpravujemUdaje(false); }
  };

  /** Fakturačné údaje: pri otvorenej faktúre stoja hneď pod klientom (Jerry, 13. 12. 2026: „kde mám možnosť pridať nového klienta"), inak pod zoznamom. */
  const blokUdajov = f.klient ? (
        <div id="faktura-udaje" style={{
          padding: 12, borderRadius: 11, marginBottom: 14,
          border: `1px solid ${udajeKlienta ? C.border : mix(C.orange, 55)}`,
          background: udajeKlienta ? undefined : C.orangeBg,
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: upravujemUdaje ? 10 : 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: udajeKlienta ? C.text : C.orange }}>
              {udajeKlienta ? `Fakturačné údaje — ${f.klient}` : `Chýbajú fakturačné údaje — ${f.klient}`}
            </div>
            <button
              type="button"
              onClick={() => setUpravujemUdaje((x) => !x)}
              style={udajeKlienta
                ? { background: "none", border: "none", color: C.textMuted, fontFamily: "inherit", fontSize: 12, cursor: "pointer" }
                : { padding: "5px 11px", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${mix(C.orange, 60)}`, background: mix(C.orange, 16), color: C.orange }}
            >
              {upravujemUdaje ? "skryť" : udajeKlienta ? "upraviť" : "doplniť teraz"}
            </button>
          </div>
          {!udajeKlienta && (
            <div style={{ fontSize: 11.5, color: C.textMuted, marginBottom: upravujemUdaje ? 10 : 0 }}>
              Faktúra sa vystaviť dá aj bez nich — na doklade potom bude len meno klienta, bez adresy a bez e-mailu, na ktorý sa dá poslať.
            </div>
          )}
          {upravujemUdaje && (
            <>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
                <Pole label="Štát" hodnota={u.stat} nastav={(v) => setU({ ...u, stat: v })} sirka={1.4} />
                <Pole label="Firma / meno na faktúre" hodnota={u.firma} nastav={(v) => setU({ ...u, firma: v })} sirka={2.6} placeholder={f.klient} />
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
                <Pole label="IČ" hodnota={u.ico} nastav={(v) => setU({ ...u, ico: v })} />
                <Pole label="DIČ" hodnota={u.dic} nastav={(v) => setU({ ...u, dic: v })} />
                <Pole label="Ulica" hodnota={u.ulica} nastav={(v) => setU({ ...u, ulica: v })} sirka={2} />
                <Pole label="PSČ" hodnota={u.psc} nastav={(v) => setU({ ...u, psc: v })} />
                <Pole label="Mesto" hodnota={u.mesto} nastav={(v) => setU({ ...u, mesto: v })} sirka={1.5} />
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
                <Pole label="E-mail" hodnota={u.email} nastav={(v) => setU({ ...u, email: v })} sirka={2} typ="email" />
                <Pole label="Telefón" hodnota={u.telefon} nastav={(v) => setU({ ...u, telefon: v })} />
                <Pole label="Web" hodnota={u.web} nastav={(v) => setU({ ...u, web: v })} />
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                <Pole label="Kontaktná osoba — titul" hodnota={u.os_titul} nastav={(v) => setU({ ...u, os_titul: v })} />
                <Pole label="Meno" hodnota={u.os_meno} nastav={(v) => setU({ ...u, os_meno: v })} />
                <Pole label="Priezvisko" hodnota={u.os_priezvisko} nastav={(v) => setU({ ...u, os_priezvisko: v })} />
                <Pole label="Mobil" hodnota={u.os_mobil} nastav={(v) => setU({ ...u, os_mobil: v })} />
              </div>
              <button
                type="button"
                onClick={() => void ulozUdaje()}
                disabled={pracujem === "udaje"}
                style={{
                  padding: "7px 13px", borderRadius: 8, fontSize: 12.5, fontWeight: 600, cursor: "pointer",
                  border: `1px solid ${mix(C.green, 45)}`, background: mix(C.green, 12), color: C.green,
                }}
              >
                {pracujem === "udaje" ? "ukladám…" : "Uložiť údaje"}
              </button>
            </>
          )}
        </div>
  ) : null;

  return (
    <Card>
      {/* Nadpis „Faktúry" nesie karta Workspace; druhý by bol ten istý nápis pod ním. */}
      <div style={{ float: "right" }}>
        <Info text="Doklady, ktoré PSB vystavilo. Číselná rada RRRR1NNN je vlastná — nemôže sa stretnúť so starými faktúrami z iDokladu (RRRR0NNN). PSB nie je platca DPH, takže na doklade žiadne DPH nie je. Odoslaná faktúra sa stornuje, zmazať sa má len skúšobná." />
      </div>

      <div style={{ display: "flex", gap: 20, flexWrap: "wrap", margin: "6px 0 14px" }}>
        <div>
          <div style={{ fontSize: 26, fontWeight: 800, lineHeight: 1.1, color: C.text }}>{tentoRok.length}</div>
          <div style={{ fontSize: 11.5, color: C.textMuted }}>faktúr tento rok<br /><span style={{ color: C.textDim }}>{suma(celkomRok)} Kč</span></div>
        </div>
        <div>
          <div style={{ fontSize: 26, fontWeight: 800, lineHeight: 1.1, color: nezaplatene.length ? C.orange : C.green }}>{nezaplatene.length}</div>
          <div style={{ fontSize: 11.5, color: C.textMuted }}>čaká na zaplatenie<br /><span style={{ color: C.textDim }}>{suma(nezaplatene.reduce((a, r) => a + r.celkom_czk, 0))} Kč</span></div>
        </div>
        <div>
          <div style={{ fontSize: 26, fontWeight: 800, lineHeight: 1.1, color: meskajuce.length ? C.red : C.green }}>{meskajuce.length}</div>
          <div style={{ fontSize: 11.5, color: C.textMuted }}>po splatnosti<br /><span style={{ color: C.textDim }}>{meskajuce.length ? "ozvi sa" : "nič nemešká"}</span></div>
        </div>
      </div>

      {chyba && <div style={{ fontSize: 12.5, color: C.red, marginBottom: 8 }}>{chyba}</div>}
      {hlaska && <div style={{ fontSize: 12.5, color: C.green, marginBottom: 8 }}>{hlaska}</div>}

      <button
        type="button"
        onClick={() => setOtvorenaNova((x) => !x)}
        style={{
          padding: "8px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer",
          border: `1px solid ${mix(C.accent, 45)}`, background: mix(C.accent, 12), color: C.accentLight,
          marginBottom: otvorenaNova ? 12 : 0,
        }}
      >
        {otvorenaNova ? "zavrieť" : "+ Nová faktúra"}
      </button>

      {/* B — doklad naživo vedľa formulára (Jerry, 13. 12. 2026: „vyhráva B"). Naostro od 13. 12. 2026. */}
      <div style={otvorenaNova ? { display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" } : undefined}>
      <div style={otvorenaNova ? { flex: "1 1 480px", minWidth: 0 } : undefined}>
      {otvorenaNova && (
        <div style={{ padding: "14px 16px", borderRadius: 16, border: `1px solid ${C.border}`, background: C.surface, marginBottom: 14 }}>
          <div style={{ ...nadpisSekcie, marginTop: 0 }}>Odberateľ</div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
            <div style={{ flex: "2 1 200px" }}>
              <span style={popisStyl}>Klient</span>
              {/* Vlastná roleta, nie <datalist> — ten si prehliadač kreslí sám
                  a pri druhom klientovi sa neotvoril vôbec (11. 10. 2026). */}
              <VyberMena hodnota={f.klient} mena={mena} onZmen={(v) => { setF((s) => ({ ...s, klient: v })); if (chyba.startsWith("Najprv napíš meno")) setChyba(""); }} placeholder="meno klienta — aj nový" style={poleStyl} varovanie={false} />
            </div>
            <Pole label="Vystavené" hodnota={f.vystavene} nastav={(v) => setF((s) => ({ ...s, vystavene: v }))} typ="date" />
            <div style={{ flex: "1 1 130px", minWidth: 0 }}>
              <span style={popisStyl}>Splatnosť</span>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input value={f.splatnostDni} onChange={(e) => setF((s) => ({ ...s, splatnostDni: e.target.value }))} type="number" min={1} style={{ ...poleStyl, width: 60 }} />
                <span style={{ fontSize: 12, color: C.textMuted, whiteSpace: "nowrap" }}>dní · {den(splatnostZ(f.vystavene, Number(f.splatnostDni) || SPLATNOST_DNI)).replace(/\s?\d{4}$/, "")}</span>
              </div>
            </div>
          </div>
          {/* NOVÝ KLIENT NIE JE CHYBA (Jerry, 13. 12. 2026, Tereza Mikšíková):
              platila vopred, začne až vo februári a v Kokpite ešte nebola —
              oranžové pole vyzeralo, že faktúru vystaviť nejde. */}
          {f.klient.trim() && (
            <div style={{ margin: "0 0 4px" }}>
              <span style={popisStyl}>Platí</span>
              <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                <span style={{ padding: "5px 10px", borderRadius: 999, fontSize: 11.5, border: `1px solid ${!u.ico.trim() ? C.accent : C.border}`, background: !u.ico.trim() ? mix(C.accent, 14) : "transparent", color: !u.ico.trim() ? C.accentLight : C.textDim }}
                  title="Bez IČ — na doklade bude meno klienta">{u.ico.trim() ? "sám / sama" : `${f.klient.trim().split(" ")[0]} sám / sama`}</span>
                {u.ico.trim() && !znameFirmy.some((x) => x.ico === u.ico.trim()) && (
                  <span style={{ padding: "5px 10px", borderRadius: 999, fontSize: 11.5, border: `1px solid ${C.accent}`, background: mix(C.accent, 14), color: C.accentLight }}>{u.firma || "firma"} · IČ {u.ico}</span>
                )}
                {znameFirmy.filter((x, i) => vsetkyFirmy || i < 4 || u.ico.trim() === x.ico).map((x) => {
                  const on = u.ico.trim() === x.ico;
                  return (
                    <button key={x.ico} type="button" disabled={pracujem === "udaje" || on} onClick={() => void vyberFirmu(x)}
                      title={`${x.firma} · IČ ${x.ico} · ${[x.ulica, x.psc, x.mesto].filter(Boolean).join(", ")} — ako pri ${x.od}`}
                      style={{ padding: "5px 10px", borderRadius: 999, fontSize: 11.5, cursor: on ? "default" : "pointer", fontFamily: "inherit", border: `1px solid ${on ? C.accent : C.border}`, background: on ? mix(C.accent, 14) : "transparent", color: on ? C.accentLight : C.textMuted }}>
                      {x.firma.length > 34 ? `${x.firma.slice(0, 32)}…` : x.firma} <span style={{ color: C.textDim }}>· ako {x.od}</span>
                    </button>
                  );
                })}
                {!vsetkyFirmy && znameFirmy.length > 4 && (
                  <button type="button" onClick={() => setVsetkyFirmy(true)}
                    style={{ padding: "5px 10px", borderRadius: 999, fontSize: 11.5, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted }}>
                    ďalšie firmy ({znameFirmy.length - 4})
                  </button>
                )}
                <button type="button" onClick={otvorInuFirmu}
                  style={{ padding: "5px 10px", borderRadius: 999, fontSize: 11.5, cursor: "pointer", fontFamily: "inherit", border: `1px dashed ${C.border}`, background: "transparent", color: C.textMuted }}>
                  iná firma…
                </button>
                {!upravujemUdaje && (
                  <button type="button" onClick={() => setUpravujemUdaje(true)} style={{ ...chipStyl, borderStyle: "dashed" }}>{udajeKlienta ? "upraviť údaje" : "doplniť údaje"}</button>
                )}
              </div>
            </div>
          )}
          {f.klient.trim() && upravujemUdaje && (
            <div id="faktura-udaje" style={{ marginTop: 8, padding: "10px 12px", borderRadius: 12, border: `1px solid ${C.border}`, background: mix(C.card, 40) }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 12, color: C.textMuted }}>
                  {udajeKlienta ? `Fakturačné údaje — ${f.klient.trim()}` : `${f.klient.trim()} je nový — údaje sa uložia spolu s faktúrou`}
                </span>
                <button type="button" onClick={() => setUpravujemUdaje(false)} style={{ ...odkazStyl, color: C.textDim }}>skryť</button>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "120px minmax(0,1fr)", gap: 8, marginBottom: 8 }}>
                <div>
                  <span style={popisStyl}>IČ</span>
                  <input value={u.ico} inputMode="numeric" placeholder="8 číslic" onChange={(e) => { const v = e.target.value; setU((x) => ({ ...x, ico: v })); void nacitajAres(v); }} style={poleStyl} />
                </div>
                <div>
                  <span style={popisStyl}>Firma / meno na faktúre</span>
                  <input value={u.firma} placeholder={f.klient.trim()} onChange={(e) => setU((x) => ({ ...x, firma: e.target.value }))} style={poleStyl} />
                </div>
              </div>
              {aresStav && <div style={{ fontSize: 11.5, color: aresStav.ok ? C.green : C.orange, margin: "-2px 0 8px" }}>{aresStav.text}</div>}
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0,2fr) 90px minmax(0,1.3fr)", gap: 8, marginBottom: 8 }}>
                <div><span style={popisStyl}>Ulica</span><input value={u.ulica} onChange={(e) => setU((x) => ({ ...x, ulica: e.target.value }))} style={poleStyl} /></div>
                <div><span style={popisStyl}>PSČ</span><input value={u.psc} onChange={(e) => setU((x) => ({ ...x, psc: e.target.value }))} style={poleStyl} /></div>
                <div><span style={popisStyl}>Mesto</span><input value={u.mesto} onChange={(e) => setU((x) => ({ ...x, mesto: e.target.value }))} style={poleStyl} /></div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "120px minmax(0,1fr)", gap: 8 }}>
                <div><span style={popisStyl}>DIČ</span><input value={u.dic} onChange={(e) => setU((x) => ({ ...x, dic: e.target.value }))} style={poleStyl} /></div>
                <div><span style={popisStyl}>E-mail — kam faktúra pôjde</span><input value={u.email} type="email" onChange={(e) => setU((x) => ({ ...x, email: e.target.value }))} style={poleStyl} /></div>
              </div>
            </div>
          )}
          {!f.klient.trim() && (
            <div style={{ fontSize: 12, color: C.textDim, marginTop: 2 }}>Nový klient? Napíš meno — hneď pod ním sa otvoria údaje firmy. IČ doplní adresu samo.</div>
          )}

          <div style={nadpisSekcie}>Položky</div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr>
                {[["Popis", "52%"], ["Ks", "64px"], ["Cena", "100px"], ["Väzba", "auto"], ["", "26px"]].map(([t, w]) => (
                  <th key={t || "x"} style={{ textAlign: "left", fontSize: 11, color: C.textDim, fontWeight: 600, padding: "0 6px 5px", width: w }}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={tdStyl}><input value={f.popis} onChange={(e) => setF((s) => ({ ...s, popis: e.target.value }))} placeholder="napr. 6h Balíček" style={poleMaleStyl} /></td>
                <td style={tdStyl}><input value={f.ks} onChange={(e) => setF((s) => ({ ...s, ks: e.target.value }))} type="number" min={1} style={poleMaleStyl} /></td>
                <td style={tdStyl}><input value={f.cena} onChange={(e) => setF((s) => ({ ...s, cena: e.target.value }))} type="number" style={poleMaleStyl} /></td>
                <td style={tdStyl}>
                  {naDalsi ? (
                    <select value={naDalsi.nazov} onChange={(e) => (e.target.value ? vyberBalicekNaDalsi(e.target.value) : setNaDalsi(null))}
                      title="Balíček vznikne prvým tréningom a faktúra sa k nemu pripojí sama"
                      style={{ ...chipStyl, ...chipOn, fontSize: 11, colorScheme: "dark", maxWidth: 130 }}>
                      {!naDalsi.nazov && <option value="">na ďalší — vyber</option>}
                      {BALICKY_NA_DALSI.map((b) => <option key={b.nazov} value={b.nazov}>na ďalší · {b.nazov}</option>)}
                      <option value="">— zrušiť väzbu</option>
                    </select>
                  ) : f.balicekId ? <span style={{ ...chipStyl, ...chipOn, fontSize: 11 }}>k balíčku</span>
                    : /úvod/i.test(f.popis) ? <span style={{ ...chipStyl, fontSize: 11 }}>úvodný</span>
                    : <span style={{ color: C.textDim, fontSize: 12 }}>—</span>}
                </td>
                <td style={tdStyl} />
              </tr>
              {dalsie.map((d, i) => (d.klient.trim() && d.klient.trim() === f.klient.trim() ? (
                <tr key={i}>
                  <td style={tdStyl}><input value={d.popis} onChange={(e) => setDalsie((s) => s.map((x, j) => (j === i ? { ...x, popis: e.target.value } : x)))} placeholder="popis" style={poleMaleStyl} /></td>
                  <td style={tdStyl}><input value={d.ks} onChange={(e) => setDalsie((s) => s.map((x, j) => (j === i ? { ...x, ks: e.target.value } : x)))} type="number" min={1} style={poleMaleStyl} /></td>
                  <td style={tdStyl}><input value={d.cena} onChange={(e) => setDalsie((s) => s.map((x, j) => (j === i ? { ...x, cena: e.target.value } : x)))} type="number" style={poleMaleStyl} /></td>
                  <td style={tdStyl}>{/úvod/i.test(d.popis) ? <span style={{ ...chipStyl, fontSize: 11 }}>úvodný</span> : <span style={{ color: C.textDim, fontSize: 12 }}>—</span>}</td>
                  <td style={{ ...tdStyl, textAlign: "center" }}>
                    <button type="button" onClick={() => setDalsie((s) => s.filter((_, j) => j !== i))} title="odobrať riadok"
                      style={{ background: "none", border: "none", color: C.textDim, cursor: "pointer", fontSize: 13, fontFamily: "inherit" }}>✕</button>
                  </td>
                </tr>
              ) : null))}
            </tbody>
          </table>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0 2px" }}>
            <button type="button" onClick={() => { if (!bezKlienta()) setDalsie((s) => [...s, { klient: f.klient.trim(), popis: "", ks: "1", cena: "", naDoklade: false }]); }} style={chipStyl}>+ riadok</button>
            {!uzMaUvodnu && (
              <button type="button"
                onClick={() => {
                  if (bezKlienta()) return;
                  // Prázdny prvý riadok sa vyplní — inak by „Vystaviť" ostalo sivé (13. 12. 2026).
                  if (!f.popis.trim() && !(Number(f.cena) > 0) && !naDalsi) setF((s) => ({ ...s, popis: "Úvodní trénink", ks: "1", cena: String(CENA_UVODNEHO) }));
                  else setDalsie((s) => [...s, { klient: f.klient.trim(), popis: "Úvodní trénink", ks: "1", cena: String(CENA_UVODNEHO), naDoklade: false }]);
                }}
                style={chipStyl}>+ úvodná {CENA_UVODNEHO.toLocaleString("cs-CZ")}</button>
            )}
            {!f.balicekId && !naDalsi && (
              <button type="button" disabled={pracujem === "na-dalsi"} onClick={() => { if (!bezKlienta()) void zapniNaDalsi(f.klient.trim()); }}
                title="Platí vopred — balíček vznikne prvým tréningom a faktúra sa k nemu pripojí sama" style={chipStyl}>
                {pracujem === "na-dalsi" ? "pripravujem…" : "+ balíček ▾"}
              </button>
            )}
            <button type="button"
              // Počet a cena z prvej položky (Dan a Monika: ten istý balíček). Popis nie — kto platí za druhého, jeho meno na doklade nechce (28. 10. 2026).
              onClick={() => setDalsie((s) => [...s, { klient: "", popis: "", ks: f.ks || "1", cena: f.cena, naDoklade: false }])}
              style={chipStyl}>+ za iného klienta</button>
            {zaKohoMinule.filter((m) => !dalsie.some((d) => d.klient.trim() === m)).map((m) => (
              <button key={m} type="button" title={`${f.klient}: platba za ${m} na staršej faktúre`}
                onClick={() => setDalsie((s) => [...s, { klient: m, popis: "", ks: f.ks || "1", cena: f.cena, naDoklade: false }])}
                style={{ ...chipStyl, ...chipOn }}>+ aj za {m}</button>
            ))}
            <button type="button" onClick={() => setPopisyPre((x) => (x === -1 ? null : -1))} style={{ ...chipStyl, ...(popisyPre === -1 ? chipOn : {}) }}>z minulých faktúr ▾</button>
          </div>
          {popisyPre === -1 && (
            <div style={{ display: "flex", gap: 5, flexWrap: "wrap", margin: "6px 0 0" }}>
              {POPISY.map((p) => (
                <button key={p.id} type="button" title={`${p.text} — ${fmtCZK(p.cena)}`}
                  onClick={() => { setF((s) => ({ ...s, popis: p.text, cena: cenaBalicka != null ? s.cena : String(p.cena) })); setPopisyPre(null); }}
                  style={{ ...chipStyl, fontSize: 11.5 }}>
                  {p.text.length > 42 ? `${p.text.slice(0, 40)}…` : p.text}
                </button>
              ))}
            </div>
          )}
          <div style={{ marginTop: 8 }} />
          {/* Faktúra, ktorá nesedí s balíčkom, musí byť VIDNO pred vystavením.
              Martinovi Vaškovi odišla na 7 790 Kč, hoci jeho předplatné stojí
              6 990 — a nikde to nebolo napísané (Jerry, 8. 10. 2026). */}
          {cenaBalicka != null && (Number(f.ks) || 0) * (Number(f.cena) || 0) !== cenaBalicka && (
            <div style={{
              display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10,
              padding: "8px 11px", borderRadius: 9, border: `1px solid ${mix(C.orange, 55)}`, background: C.orangeBg,
              fontSize: 12, color: C.orange,
            }}>
              <span>{cenaZDlhu ? "Na balíček, z ktorého faktúra vznikla, zostáva doplatiť" : "Balíček, z ktorého faktúra vznikla, stojí"} <b>{suma(cenaBalicka)} Kč</b> — faktúra je na {suma((Number(f.ks) || 0) * (Number(f.cena) || 0))} Kč.</span>
              <button
                type="button"
                onClick={() => setF((s) => ({ ...s, ks: "1", cena: String(cenaBalicka) }))}
                style={{ padding: "4px 10px", borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${mix(C.orange, 60)}`, background: mix(C.orange, 16), color: C.orange }}
              >
                Dať {suma(cenaBalicka)} Kč
              </button>
            </div>
          )}

          {dalsie.map((d, i) => {
            const nastav = (zmena: Partial<DalsiaPolozka>) => setDalsie((s) => s.map((x, j) => (j === i ? { ...x, ...zmena } : x)));
            if (d.klient.trim() && d.klient.trim() === f.klient.trim()) return null;
            return (
              <div key={i} style={{ padding: "8px 10px", borderRadius: 9, border: `1px dashed ${C.border}`, marginBottom: 8 }}>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
                  <div style={{ flex: "2 1 200px" }}>
                    <span style={popisStyl}>{d.klient.trim() && d.klient.trim() === f.klient.trim() ? `Ďalšia položka — ${d.klient.trim()}` : "Ďalší klient na tejto faktúre"}</span>
                    <VyberMena hodnota={d.klient} mena={mena} onZmen={(v) => nastav({ klient: v })} placeholder="meno klienta" style={poleStyl} varovanie={!!d.klient && !mena.includes(d.klient.trim())} />
                  </div>
                  <Pole label="Počet m. j." hodnota={d.ks} nastav={(v) => nastav({ ks: v })} typ="number" />
                  <Pole label="Cena za m. j. (Kč)" hodnota={d.cena} nastav={(v) => nastav({ cena: v })} typ="number" />
                  <button type="button" onClick={() => setDalsie((s) => s.filter((_, j) => j !== i))} style={{ alignSelf: "flex-end", padding: "7px 10px", borderRadius: 8, border: `1px solid ${C.border}`, background: "transparent", color: C.textDim, cursor: "pointer", fontSize: 12 }}>odobrať</button>
                </div>
                {!(d.klient.trim() && d.klient.trim() === f.klient.trim()) && <label style={{ display: "flex", gap: 7, alignItems: "flex-start", fontSize: 12.5, color: C.textMuted, margin: "2px 0 8px", cursor: "pointer" }}>
                  <input type="checkbox" checked={d.naDoklade} onChange={(e) => nastav({ naDoklade: e.target.checked })} style={{ marginTop: 2 }} />
                  <span>
                    Meno {d.klient || "tohto klienta"} uviesť na faktúre
                    <span style={{ display: "block", fontSize: 11.5, color: C.textDim }}>
                      {d.naDoklade
                        ? "Pri jeho položke bude na doklade aj meno."
                        : "Na doklade bude len položka, bez mena. Kokpit aj tak vie, že je za neho: platbu mu pripíše a v profile uvidí, na ktorej faktúre je."}
                    </span>
                  </span>
                </label>}
                <span style={popisStyl}>Popis položky — nepovinné, prázdne = rovnaký ako hlavná položka</span>
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginBottom: 6 }}>
                  {POPISY.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => nastav({ popis: p.text, cena: d.cena || String(p.cena) })}
                      title={`${p.text} — ${fmtCZK(p.cena)}`}
                      style={{
                        padding: "5px 9px", borderRadius: 999, fontSize: 11.5, cursor: "pointer",
                        border: `1px solid ${d.popis === p.text ? C.accent : C.border}`,
                        background: d.popis === p.text ? mix(C.accent, 14) : "transparent",
                        color: d.popis === p.text ? C.accentLight : C.textMuted, fontFamily: "inherit",
                      }}
                    >
                      {p.text.length > 42 ? `${p.text.slice(0, 40)}…` : p.text}
                    </button>
                  ))}
                </div>
                <textarea value={d.popis} onChange={(e) => nastav({ popis: e.target.value })} rows={2} placeholder="prázdne = popis hlavnej položky" style={{ ...poleStyl, resize: "vertical" }} />
                {d.popis && (
                  <button type="button" onClick={() => nastav({ popis: "" })}
                    style={{ marginTop: 4, background: "none", border: "none", padding: 0, color: C.textMuted, fontSize: 11.5, cursor: "pointer", fontFamily: "inherit", textDecoration: "underline" }}>
                    rovnaký popis ako hlavná položka
                  </button>
                )}
              </div>
            );
          })}
          {/* DLH, KTORÝ NA FAKTÚRE NIE JE (Jerry, 29. 10. 2026: „faktúra by
              mi mala sama navrhnúť, že je tam dlh 100 Kč, a spýtať sa").
              Pýta sa za všetkých klientov na faktúre — pridaním Lindy pribudne
              aj jej dlh. Samo sa nepridá nič. */}
          {f.klient.trim() && ponukaDlhov.length > 0 && (
            <div style={{ padding: "9px 11px", borderRadius: 9, border: `1px solid ${mix(C.orange, 50)}`, background: C.orangeBg, marginBottom: 10 }}>
              <div style={{ fontSize: 12.5, color: C.text, marginBottom: 6 }}>
                Na faktúre ešte nie je dlh <b>{suma(ponukaDlhov.reduce((n, d) => n + d.suma, 0))} Kč</b> — pridať ho na faktúru?
              </div>
              {ponukaDlhov.map((d) => (
                <div key={d.kluc} style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap", fontSize: 12, color: C.textMuted, padding: "2px 0" }}>
                  <span style={{ flex: "1 1 220px" }}><b style={{ color: C.text }}>{d.klient}</b> · {d.popis}</span>
                  <b style={{ color: C.text, fontVariantNumeric: "tabular-nums" }}>{suma(d.suma)} Kč</b>
                  <button type="button" onClick={() => pridajDlhy([d])} style={{ ...odkazStyl, color: C.green }}>pridať</button>
                  <button type="button" onClick={() => setOdmietnuteDlhy((x) => [...x, d.kluc])} style={{ ...odkazStyl, color: C.textDim }}>nie</button>
                </div>
              ))}
              {ponukaDlhov.length > 1 && (
                <button type="button" onClick={() => pridajDlhy(ponukaDlhov)} style={{ ...odkazStyl, color: C.green, marginTop: 4 }}>pridať všetko</button>
              )}
            </div>
          )}

          <div style={nadpisSekcie}>Pod položky (nepovinné)</div>
          <input value={f.poznamka} onChange={(e) => setF((s) => ({ ...s, poznamka: e.target.value }))} placeholder="napr. „Úhrada vopred, tréningy od února 2027“" style={poleStyl} />

          {dalsieFirmy.length > 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
              <span style={{ fontSize: 11.5, color: C.textMuted }}>Faktúra na:</span>
              {[{ id: "", firma: udajeKlienta?.firma || f.klient, ico: udajeKlienta?.ico || "", predvolena: true }, ...dalsieFirmy.map((o) => ({ ...o, predvolena: false }))].map((o) => {
                const on = (o.id || "") === (vybrana?.id || "");
                return (
                  <button key={o.id || "predvolena"} type="button" onClick={() => setOdberatelId(o.id)}
                    style={{ padding: "4px 10px", borderRadius: 999, fontSize: 12, cursor: "pointer", fontFamily: "inherit",
                      border: `1px solid ${on ? C.accent : C.border}`, background: on ? mix(C.accent, 16) : "transparent", color: on ? C.accentLight : C.textMuted }}>
                    {o.firma}{o.ico ? ` · ${o.ico}` : ""}{o.predvolena ? " (predvolená)" : ""}
                  </button>
                );
              })}
              {vybrana && (
                <button type="button" disabled={pracujem === "predvolena"}
                  onClick={() => void (async () => {
                    const j = await posli({ akcia: "odberatel-predvoleny", klient: f.klient, id: vybrana.id }, "predvolena");
                    if (j?.ok) { setOdberatelId(""); setHlaska(`Predvolená firma pre ${f.klient}: ${vybrana.firma}. Doterajšia ostala uložená.`); }
                  })()}
                  style={{ background: "none", border: "none", color: C.textMuted, fontSize: 11.5, cursor: "pointer", fontFamily: "inherit", textDecoration: "underline" }}>
                  nastaviť ako predvolenú
                </button>
              )}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 14, gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 12, color: C.textMuted, flex: "1 1 220px" }}>
              {[
                naDalsi ? (naDalsi.prvyTrening ? `Balíček vznikne prvým tréningom (${terminSlovom(naDalsi.prvyTrening)})` : "Balíček vznikne prvým tréningom") : "",
                u.email.trim() ? `e-mail ${u.email.trim()}` : f.klient.trim() ? "bez e-mailu" : "",
              ].filter(Boolean).join(" · ")}
              {naDalsi?.uzCaka && <span style={{ display: "block", color: C.orange }}>Na ďalší balíček už čaká faktúra {naDalsi.uzCaka} — táto by čakala na balíček po ňom.</span>}
            </span>
            <button
              type="button"
              onClick={() => void vystav()}
              disabled={pracujem === "vystav" || !f.klient || f.popis.trim().length < 3 || !(Number(f.cena) > 0) || (!!naDalsi && !naDalsi.nazov)}
              style={{
                padding: "9px 16px", borderRadius: 10, fontSize: 13.5, fontWeight: 700, fontFamily: "inherit",
                cursor: pracujem === "vystav" ? "default" : "pointer",
                border: `1px solid ${C.accent}`, background: mix(C.accent, 20), color: C.accentLight,
                opacity: !f.klient || f.popis.trim().length < 3 || !(Number(f.cena) > 0) ? 0.5 : 1,
              }}
            >
              {pracujem === "vystav" ? "vystavujem…" : `Vystaviť ${suma(polozkyNahladu.reduce((a, p) => a + p.ks * p.cena, 0))} Kč`}
            </button>
          </div>
          {!chyba && !hlaska && precoNie && pracujem !== "vystav" && (
            <div style={{ marginTop: 8, fontSize: 12.5, color: C.orange, textAlign: "right" }}>Na vystavenie chýba: {precoNie}</div>
          )}
          {(chyba || hlaska) && (
            <div style={{ marginTop: 8, fontSize: 12.5, color: chyba ? C.red : C.green }}>{chyba || hlaska}</div>
          )}
        </div>
      )}

      {!otvorenaNova && blokUdajov}
      </div>
      {otvorenaNova && (
        <div style={{ flex: "1 1 360px", minWidth: 0, position: "sticky", top: 8 }}>
          <NahladFaktury
            klient={f.klient.trim()}
            odberatel={vybrana ? { firma: vybrana.firma, ico: vybrana.ico, dic: vybrana.dic, ulica: vybrana.ulica, psc: vybrana.psc, mesto: vybrana.mesto, stat: vybrana.stat, email: u.email }
              : { firma: u.firma, ico: u.ico, dic: u.dic, ulica: u.ulica, psc: u.psc, mesto: u.mesto, stat: u.stat, email: u.email }}
            vystavene={f.vystavene}
            splatnost={splatnostZ(f.vystavene, Number(f.splatnostDni) || SPLATNOST_DNI)}
            polozky={polozkyNahladu}
            poznamka={f.poznamka}
            naDalsi={naDalsi?.nazov || ""}
            cenaBalicka={cenaBalicka}
            neulozene={udajeRozpisane}
          />
        </div>
      )}
      </div>

      {mail && (
        <div style={{ padding: 12, borderRadius: 11, border: `1px solid ${mix(C.green, 45)}`, background: mix(C.green, 6), marginBottom: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: C.text }}>
              Odoslanie faktúry {mail.cislo}
              {mail.znova ? <span style={{ color: C.orange, fontWeight: 400 }}> — už raz odišla</span> : null}
            </div>
            <div style={{ display: "flex", gap: 4 }}>
              {[{ v: false, l: "tykanie" }, { v: true, l: "vykanie" }].map((x) => (
                <button
                  key={x.l}
                  type="button"
                  onClick={() => prepniOslovenie(x.v)}
                  style={{
                    padding: "5px 11px", borderRadius: 999, fontSize: 11.5, cursor: "pointer", fontFamily: "inherit",
                    border: `1px solid ${mail.vykanie === x.v ? C.accent : C.border}`,
                    background: mail.vykanie === x.v ? mix(C.accent, 14) : "transparent",
                    color: mail.vykanie === x.v ? C.accentLight : C.textMuted,
                  }}
                >
                  {x.l}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
            <Pole label="Komu" hodnota={mail.komu} nastav={(v) => setMail({ ...mail, komu: v })} sirka={2} />
            <Pole label="Predmet" hodnota={mail.predmet} nastav={(v) => setMail({ ...mail, predmet: v })} sirka={3} />
          </div>
          {adresati.zle.length > 0 ? (
            <div style={{ fontSize: 11.5, color: C.red, marginBottom: 8 }}>
              Toto nie je e-mailová adresa: {adresati.zle.join(", ")}
            </div>
          ) : adresati.adresy.length > 1 ? (
            <div style={{ fontSize: 11.5, color: C.textDim, marginBottom: 8 }}>
              Odíde na {adresati.adresy.length} adresy naraz — klient má v Kokpite dva maily.
            </div>
          ) : null}
          {/* Mail odchádza v šate výpisového mailu (Jerry, 29. 9. 2026:
              „nech sú rovnaké"): značka, dlaždice, QR. Prvá veta je jediné,
              čo sa doň píše rukou — zvyšok skladá appka z faktúry. */}
          <span style={popisStyl}>Osobná veta na začiatok — nechaj prázdne a appka použije vlastnú</span>
          <input
            value={mail.uvod}
            onChange={(e) => setMail({ ...mail, uvod: e.target.value })}
            placeholder={mail.vykanie ? "posílám fakturu č. … — PDF je v příloze…" : "posílám fakturu — PDF je v příloze…"}
            style={{ ...poleStyl, marginBottom: 10 }}
          />
          <span style={popisStyl}>Textová podoba pre staré čítačky — čo prepíšeš, to odíde v texte</span>
          <textarea
            value={mail.telo}
            onChange={(e) => setMail({ ...mail, telo: e.target.value })}
            rows={12}
            style={{ ...poleStyl, resize: "vertical", lineHeight: 1.55, marginBottom: 10 }}
          />
          <div style={{ fontSize: 11.5, color: C.textDim, marginBottom: 10 }}>
            Príloha: <b style={{ color: C.textMuted }}>Faktura {mail.cislo}.pdf</b> — vyrobí sa pri odoslaní.
            Kópia do info@ nechodí; že doklad odišiel, je vidieť pri faktúre.
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button
              type="button"
              onClick={() => void posliMailTeraz()}
              disabled={pracujem === mail.id || !mozeOdist}
              style={{
                padding: "9px 16px", borderRadius: 9, fontSize: 13.5, fontWeight: 600,
                cursor: pracujem === mail.id ? "default" : "pointer",
                border: `1px solid ${mix(C.green, 55)}`, background: mix(C.green, 14), color: C.green,
                opacity: mozeOdist ? 1 : 0.5,
              }}
            >
              {pracujem === mail.id ? "posielam…" : "Odoslať"}
            </button>
            <button type="button" onClick={() => setMail(null)} style={{ background: "none", border: "none", color: C.textDim, fontFamily: "inherit", fontSize: 12.5, cursor: "pointer" }}>
              zrušiť
            </button>
          </div>
        </div>
      )}

      {mojeRiadky.length === 0 ? (
        <div style={{ fontSize: 12.5, color: C.textMuted, lineHeight: 1.55 }}>
          Zatiaľ žiadna faktúra. Prvá dostane číslo {new Date().getFullYear()}1001 — stará rada
          z iDokladu (…0038) zostáva nedotknutá.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 4 }}>
            {([["vsetky", "Všetky", mojeRiadky.length], ["nezaplatene", "Nezaplatené", nezaplatene.length], ["zaplatene", "Zaplatené", zaplatene.length]] as const).map(([id, nazov, pocet]) => (
              <button key={id} type="button" aria-pressed={ukazat === id} onClick={() => setUkazat(id)}
                style={{ padding: "5px 12px", borderRadius: 8, fontSize: 12, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${ukazat === id ? C.accent : C.border}`, background: ukazat === id ? mix(C.accent, 12) : "transparent", color: ukazat === id ? C.accentLight : C.textMuted }}>
                {nazov} ({pocet})
              </button>
            ))}
          </div>
          {videne.length === 0 && (
            <div style={{ fontSize: 12.5, color: C.textMuted, padding: "6px 2px" }}>{ukazat === "nezaplatene" ? "Všetky faktúry sú zaplatené." : "Zatiaľ žiadna zaplatená faktúra."}</div>
          )}
          {videne.map((r) => {
            const mesk = poSplatnosti(naFakturu(r), dnes());
            const stav = stavFaktury(naFakturu(r), dnes());
            const farbaStavu = stav === "zaplatena" ? C.green : stav === "po-splatnosti" ? C.red : stav === "nezaplatena" ? C.orange : C.textDim;
            return (
              <div key={r.id}>
              <div
                style={{
                  display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap",
                  padding: "8px 10px", borderRadius: 9,
                  border: `1px solid ${mesk ? mix(C.red, 50) : C.border}`,
                  borderLeft: `3px solid ${farbaStavu}`,
                  opacity: r.storno_at ? 0.55 : 1,
                }}
              >
                <b style={{ fontSize: 12.5, color: C.text, fontVariantNumeric: "tabular-nums" }}>{r.cislo}</b>
                <span style={{ fontSize: 12.5, color: C.text, flex: "1 1 160px" }}>
                  {r.odb_firma && r.odb_firma !== r.klient ? `${r.odb_firma} · ${r.klient}` : r.klient}
                  {!!r.dalsie?.length && <span style={{ color: C.accentLight }}> + {[...new Set(r.dalsie.map((d) => d.klient))].join(", ")}</span>}
                  {!!r.na_dalsi_balicek && !r.balicek_id && !r.storno_at && <span style={{ color: C.accentLight }}> · na ďalší balíček ({r.dalsi_nazov}), čaká na prvý tréning</span>}
                  <span style={{ color: C.textDim }}> — {r.popis.length > 46 ? `${r.popis.slice(0, 44)}…` : r.popis}</span>
                </span>
                {/* Pevná šírka a zarovnanie vpravo: sumy pod sebou sa dajú porovnať očami. */}
                <span style={{ fontSize: 12.5, color: C.text, fontVariantNumeric: "tabular-nums", minWidth: 78, textAlign: "right" }}>{suma(r.celkom_czk)} Kč</span>
                <span style={{ fontSize: 11.5, color: C.textDim, flex: "0 1 290px" }}>
                  <b style={{ color: farbaStavu, fontWeight: 700 }}>
                    {stav === "storno" ? `storno — ${r.storno_dovod}`
                      : stav === "zaplatena" ? `✓ zaplatená ${den(r.uhradene_at!.slice(0, 10))}`
                        : stav === "po-splatnosti" ? `nezaplatená · po splatnosti od ${den(r.splatnost)}` : `nezaplatená · splatná ${den(r.splatnost)}`}
                  </b>
                  {/* Odkedy nechodí skrytá kópia do info@, je toto jediné
                      miesto, kde je vidieť, že doklad odišiel — a komu. */}
                  {r.odoslane_at && !r.storno_at
                    ? <span title={r.odoslane_komu ? `odišla na ${r.odoslane_komu}` : undefined}>
                      {` · odoslaná ${den(r.odoslane_at.slice(0, 10))}`}
                      {r.odoslane_komu ? ` na ${r.odoslane_komu}` : ""}
                    </span>
                    : null}
                  {r.sms_at && !r.storno_at ? ` · SMS ${den(r.sms_at.slice(0, 10))}` : ""}
                </span>
                {/* Pevná šírka akcií drží sumy pod sebou, aj keď ich má riadok menej. */}
                <span style={{ display: "inline-flex", gap: 10, alignItems: "baseline", flexWrap: "wrap", justifyContent: "flex-end", flex: "0 0 auto", minWidth: 230, marginLeft: "auto" }}>
                <button type="button" onClick={() => void stiahniPdf(r)} disabled={pdfBezi === r.id} style={odkazStyl}>{pdfBezi === r.id ? "pripravujem PDF…" : "PDF"}</button>
                {!r.storno_at && (
                  <button
                    type="button"
                    disabled={pracujem === r.id}
                    onClick={() => setVyberPoslania((x) => (x === r.id ? null : r.id))}
                    style={{ ...odkazStyl, color: r.odoslane_at || r.sms_at ? C.textDim : C.green }}
                  >
                    {pracujem === r.id ? "posielam…" : r.odoslane_at || r.sms_at ? "poslať znova" : "poslať"}
                  </button>
                )}
                {!r.storno_at && !r.uhradene_at && (
                  <button type="button" onClick={() => void posli({ akcia: "uhradena", id: r.id }, r.id)} style={odkazStyl}>označiť zaplatenú</button>
                )}
                {!r.storno_at && r.uhradene_at && (
                  <button type="button" title="Faktúra sa znova označí ako neuhradená" onClick={() => void posli({ akcia: "neuhradena", id: r.id }, r.id)} style={odkazStyl}>zrušiť zaplatenie</button>
                )}
                {/* Storno a mazanie za „⋯", oddelene od bežných akcií: vyzerali
                    rovnako ako „uhradená" a stáli hneď vedľa nej. */}
                <button type="button" aria-expanded={menuRiadku === r.id} title="Storno a zmazanie"
                  onClick={() => setMenuRiadku((x) => (x === r.id ? null : r.id))}
                  style={{ ...odkazStyl, color: C.textMuted, textDecoration: "none", fontWeight: 700, padding: "0 4px" }}>⋯</button>
                {menuRiadku === r.id && (
                  <span style={{ display: "inline-flex", gap: 10, alignItems: "baseline", paddingLeft: 10, borderLeft: `1px solid ${C.border}` }}>
                    {!r.storno_at && (
                      <button
                        type="button"
                        onClick={() => {
                          const dovod = window.prompt(`Prečo sa faktúra ${r.cislo} stornuje? Číslo v rade zostane obsadené.`);
                          if (dovod && dovod.trim()) void posli({ akcia: "storno", id: r.id, dovod: dovod.trim() }, r.id);
                        }}
                        style={{ ...odkazStyl, color: C.textMuted }}
                      >
                        storno
                      </button>
                    )}
                    {/* Mazanie vedľa storna, nie namiesto neho. Storno je pre
                        doklad, ktorý niekomu odišiel — má byť vidieť, že bol
                        a prečo padol. Mazanie je pre skúšobné a omylom založené
                        faktúry (Jerry, 26. 9. 2026). */}
                    <button
                      type="button"
                      onClick={() => {
                        const posledna = r.cislo === riadky[0]?.cislo;
                        const otazka = r.odoslane_at
                          ? `Faktúra ${r.cislo} už bola odoslaná klientovi. Naozaj ju zmazať? Po zmazaní po nej zostane len riadok v audite.`
                          : posledna
                            ? `Zmazať faktúru ${r.cislo}? Číslo sa uvoľní a dostane ho ďalšia faktúra.`
                            : `Zmazať faktúru ${r.cislo}? V číselnej rade po nej zostane diera — ak doklad niekomu odišiel, správne je storno.`;
                        if (window.confirm(otazka)) void posli({ akcia: "zmaz", id: r.id }, r.id);
                      }}
                      style={{ ...odkazStyl, color: C.red }}
                    >
                      zmazať
                    </button>
                  </span>
                )}
                </span>
              </div>
              {vyberPoslania === r.id && !r.storno_at && (
                <div style={{ margin: "4px 0 2px 12px", padding: "8px 10px", borderRadius: 8, border: `1px solid ${C.border}`, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 12.5 }}>
                  <span style={{ color: C.text }}>Ako poslať faktúru {r.cislo}?</span>
                  {([
                    ["mail", "mailom"],
                    ...(r.uhradene_at ? [] : [["sms", "SMS"], ["oboje", "mailom aj SMS"]]),
                  ] as [string, string][]).map(([ako, nazov]) => (
                    <button
                      key={ako} type="button"
                      onClick={() => {
                        setVyberPoslania(null);
                        if (ako === "sms") { setSmsK(r.id); return; }
                        setSmsPoMaile(ako === "oboje" ? r.id : null);
                        otvorMail(r);
                      }}
                      style={{ padding: "5px 11px", borderRadius: 999, fontSize: 12, cursor: "pointer", border: `1px solid ${C.accent}`, background: ako === "oboje" ? mix(C.accent, 14) : "transparent", color: C.accentLight, fontFamily: "inherit" }}
                    >
                      {nazov}
                    </button>
                  ))}
                  <span style={{ fontSize: 11.5, color: C.textDim }}>
                    SMS nesie odkaz na stránku s faktúrou, PDF a QR. {r.odoslane_at ? `Mailom odišla ${den(r.odoslane_at.slice(0, 10))}. ` : ""}{r.sms_at ? `SMS odišla ${den(r.sms_at.slice(0, 10))}.` : ""}
                  </span>
                </div>
              )}
              {!r.storno_at && !r.uhradene_at && !r.odoslane_at && !r.sms_at && (
                <DlhMimoFaktury
                  r={r} dlhy={dlhy} acks={acks} pracujem={pracujem === r.id}
                  onPridaj={(co) => void posli({
                    akcia: "pridaj-polozky", id: r.id,
                    polozky: co.map((d) => ({ klient: d.klient, popis: d.popis, cena: d.suma, balicekId: d.balicekId || undefined })),
                  }, r.id).then((j) => { if (j?.ok) setHlaska(`Faktúra ${r.cislo} doplnená — otvor PDF a skontroluj ju pred odoslaním.`); })}
                />
              )}
              {smsK === r.id && (
                <div style={{ margin: "6px 0 4px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontSize: 12, color: C.textMuted, marginBottom: 4 }}>
                    <span>SMS k faktúre {r.cislo}</span>
                    <button type="button" onClick={() => setSmsK(null)} style={{ ...odkazStyl, color: C.textDim }}>zavrieť</button>
                  </div>
                  <SmsKlientovi
                    vlozene
                    meno={r.klient}
                    trener={treneri?.[r.klient] || "Jerry"}
                    faktura={{ id: r.id, cislo: r.cislo, suma: Number(r.celkom_czk) || 0, splatnost: r.splatnost.slice(0, 10) }}
                    druhAuditu="faktura"
                    onOdoslane={() => { setSmsK(null); void nacitaj(); }}
                  />
                </div>
              )}
              </div>
            );
          })}
        </div>
      )}

      <div style={{ fontSize: 11, color: C.textDim, marginTop: 12, lineHeight: 1.5 }}>
        Doklad vystavuje {DODAVATEL.meno}, IČ {DODAVATEL.ico}, {DODAVATEL.dph}. Platí sa na
        {" "}{DODAVATEL.ucet}, variabilný symbol je číslo faktúry a na doklade je QR platba.
      </div>
    </Card>
  );
}

/**
 * VYSTAVENÁ, EŠTE NEODOSLANÁ FAKTÚRA A DLH, KTORÝ NA NEJ NIE JE.
 *
 * Jerry, 29. 10. 2026: „chcem, aby sa ma Kokpit spýtal, či to tam chcem
 * pridať." Formulár sa pýta pri vystavovaní; toto je tá istá otázka pre
 * faktúru, ktorá už existuje. „Nie" sa pamätá pri faktúre a dlhu — keď dlh
 * pribudne nový, spýta sa znova. Od 29. 10. 2026 na serveri (`anomaly_ack`),
 * nielen v prehliadači: Terezka na inom zariadení sa inak pýtala znova.
 */
function DlhMimoFaktury({ r, dlhy, acks, pracujem, onPridaj }: {
  r: Riadok;
  dlhy?: DlhPolozka[];
  acks?: Record<string, unknown>;
  pracujem: boolean;
  onPridaj: (co: ReturnType<typeof dlhyNaFakturu>) => void;
}) {
  const kluc = (k: string) => `psb-faktura-dlh-nie|${r.cislo}|${k}`;
  const [nie, setNie] = useState<string[]>(() => {
    try { return Object.keys(localStorage).filter((k) => k.startsWith(`psb-faktura-dlh-nie|${r.cislo}|`)).map((k) => k.split("|").slice(2).join("|")); } catch { return []; }
  });
  const ponuka = dlhyNaFakturu(dlhy, [r.klient, ...(r.dalsie || []).map((d) => d.klient)], [r.balicek_id, ...(r.dalsie || []).map((d) => d.balicekId)])
    .filter((d) => !nie.includes(d.kluc) && !acks?.[`faktura-dlh-nie|${r.cislo}|${d.kluc}`]);
  const [chybaNie, setChybaNie] = useState("");
  if (!ponuka.length) return null;
  const odmietni = async (d: (typeof ponuka)[number]) => {
    setChybaNie("");
    const j = await fetch("/api/anomaly", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: `faktura-dlh-nie|${r.cislo}|${d.kluc}`, ack: true, note: `dlh ${d.suma} Kč (${d.klient}) na faktúru ${r.cislo} nepridávať` }),
    }).then((x) => x.json()).catch(() => null) as { ok?: boolean; error?: string } | null;
    if (!j?.ok) { setChybaNie(j?.error || "Odpoveď sa neuložila."); return; }
    try { localStorage.setItem(kluc(d.kluc), "1"); } catch { /* server už vie */ }
    setNie((x) => [...x, d.kluc]);
  };
  return (
    <div style={{ margin: "4px 0 2px 12px", padding: "7px 10px", borderRadius: 8, border: `1px solid ${mix(C.orange, 50)}`, background: C.orangeBg, fontSize: 12, color: C.textMuted }}>
      <div style={{ color: C.text, marginBottom: 3 }}>
        Na faktúre {r.cislo} nie je dlh <b>{suma(ponuka.reduce((n, d) => n + d.suma, 0))} Kč</b> — pridať ho tam?
      </div>
      {ponuka.map((d) => (
        <div key={d.kluc} style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap", padding: "1px 0" }}>
          <span style={{ flex: "1 1 220px" }}><b style={{ color: C.text }}>{d.klient}</b> · {d.popis}</span>
          <b style={{ color: C.text, fontVariantNumeric: "tabular-nums" }}>{suma(d.suma)} Kč</b>
          <button type="button" disabled={pracujem} onClick={() => onPridaj([d])} style={{ ...odkazStyl, color: C.green }}>{pracujem ? "pridávam…" : "pridať"}</button>
          <button type="button" onClick={() => void odmietni(d)} style={{ ...odkazStyl, color: C.textDim }}>nie</button>
        </div>
      ))}
      {ponuka.length > 1 && (
        <button type="button" disabled={pracujem} onClick={() => onPridaj(ponuka)} style={{ ...odkazStyl, color: C.green, marginTop: 3 }}>pridať všetko</button>
      )}
      {chybaNie && <div style={{ color: C.red, marginTop: 3 }}>{chybaNie}</div>}
    </div>
  );
}

const odkazStyl: React.CSSProperties = {
  background: "none", border: "none", padding: 0, color: C.accentLight,
  fontFamily: "inherit", fontSize: 11.5, cursor: "pointer", textDecoration: "underline",
  textUnderlineOffset: 2,
};
