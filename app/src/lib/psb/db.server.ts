// Server-only D1 access for the PSB Tracker. All reads/writes hit env.DB.
import { jePoukazKlient, stavPoukazov } from "./poukazy";
import { nacitajPoukazyZoznam } from "./poukazy.server";
import { zruseneMesacne } from "./zruseneTreningy";
import { nacitajPlanovane } from "./planovanaPonuka.server";
import { hodinyNavysePoMesiacoch } from "./hodinyNavyse";
import { REZERVA_CISLO } from "./rezervaOdlozenie";
import { zjednotOverrides } from "./zjednotOverrides";
import type { D1Database } from "@cloudflare/workers-types";

import { audit, jeZamknuty, zamknuteMesiace } from "./audit.server";
import { nahradenieObdobia, type RiadokVKokpite } from "./nahradenieObdobia";
import { buduceHodiny, doplnHodinySpolu, KOKPIT_OD, sedeniaZKalendara, spojDochadzku, type UdalostKalendara } from "./sedeniaZKalendara";
import { hodinZNazvuBalicka } from "./klientOsCasu";
import { normName } from "./format";
import { zapisPlatiZa } from "./platiZa";
import { dlhyKlientov, bezHodinZDlhov, DOPYT_VIAZANYCH_PLATIEB, viazaneZRiadkov } from "./zaplatene";
import { jeUkonceny } from "./ukoncenieBalicka";
import { parseAnamneza, parseCennik, parseGa4, parseGsc, parseKanaly, parseMetricool, parsePoplatky } from "./parse";
import {
  detectCSVType,
  parsePackages,
  parsePayments,
  parseServices,
  parseSessions,
  paymentKey,
  jeIkonaMiestoCisla,
  parseClientList,
  parseIdoklad,
  serviceKey,
  sessionKey,
} from "./parse";
import type { ClientOverride, PSBData, SessionRow } from "./types";
import { EMPTY_DATA } from "./types";
import { oblastiZJson } from "./pocitovka";
import { dnesPraha } from "./cas";
import { PENIAZE_KLUC, spojPlatby } from "./peniazeZKokpitu";

import { nacitajDozor } from "./reklamaDozor.server";
import { nacitajFotkyKlientov } from "./fotkyOdkazy.server";
import { nedavnoPodpisane, podpisaneKlientov } from "./zmluvy.server";
import { znamiKlienti } from "./nahodTrening.server";
import { FAKTURA_OKNO_DNI } from "./fakturaKlienta";
import { klientiSCakajucouFakturou } from "./fakturaNaDalsi.server";
import { citajDohodu } from "./dohodaBalicka";
import { preneseneZPoznamky } from "./zostatokKokpitu";
import { platbyBezBalicka } from "./platbyBezBalicka";
import { chybajucePlatby, dvePlatbyVDen, porovnanieKlientov } from "./kontrolaPlatieb";

const uid = () => crypto.randomUUID();

/**
 * BEZ TICHÝCH `.catch` NA PENIAZE A HODINY (21. 10. 2026).
 *
 * Platby, balíčky, kalendár od KOKPIT_OD, poplatky, druh tréningu, tréningy
 * zdarma, doplnenia hodín a mesiac prechodu na peniaze z Kokpitu mali
 * `.catch(() => ({ results: [] }))`. Jeden prechodný výpadok D1 tak urobil
 * z prázdneho zoznamu platieb dlžníka z každého klienta a z prázdnych
 * balíčkov nulu hodín — a obrazovka to ukázala ako pravdu. Teraz loadData
 * spadne nahlas a /api/data vráti chybu; ticho zostáva len na voliteľných
 * tabuľkách (leads, Jarvis, merania, kontroly webu), kde prázdno nikoho
 * nevyrobí dlžníkom.
 */
export async function loadData(DB: D1Database): Promise<PSBData> {
  /**
   * Voliteľná sekcia smie byť prázdna, nie NEMÁ. Chýbajúci stĺpec by ju inak
   * potichu vyprázdnil na týždne (rozbor Kokpitu, 1. 11. 2026): chyba ide do
   * logu workera a meno sekcie do `data.chybySekcii` → Zdravie Kokpitu.
   */
  const chybySekcii: string[] = [];
  const volitelna = (sekcia: string) => (e: unknown) => {
    console.error(`loadData: sekcia ${sekcia} sa nenačítala`, e);
    chybySekcii.push(sekcia);
    return { results: [] as unknown[] };
  };
  const [sessions, services, payments, packages, overrides, acks, log, leads, zavery, vedomosti, poplatky, zdarma, vlastnePlatby, doplneniaH, druhy, kalOd, balickyK, merania, webKontroly, viazanePl, novaPostaR] = await Promise.all([
    DB.prepare("SELECT * FROM sessions").all(),
    DB.prepare("SELECT * FROM services").all(),
    DB.prepare("SELECT * FROM payments").all(),
    DB.prepare("SELECT * FROM packages").all(),
    DB.prepare("SELECT * FROM client_overrides").all(),
    DB.prepare("SELECT * FROM anomaly_ack").all(),
    DB.prepare("SELECT * FROM upload_log ORDER BY date DESC LIMIT 40").all(),
    DB.prepare("SELECT * FROM leads ORDER BY date DESC").all().catch(volitelna("dopyty (leads)")),
    // Otvorené závery z debát — do registra sa dostanú tie, ktorým prešiel
    // termín overenia. Bez toho by rozhodnutie žilo len v Jarvisovom prompte
    // a nikto by sa k nemu nevrátil, kým sa naň sám nespýta.
    DB.prepare("SELECT id, datum, tema, zaver, preco, overit, overit_do, stav FROM jarvis_zavery WHERE stav = 'otvoreny'")
      .all().catch(volitelna("závery Jarvisa")),
    // Text sa zámerne NEČÍTA — rešerš má 8 000 znakov a do kontextu každej
    // správy nepatrí. Jarvis dostane prehľad a text si vytiahne SQL dopytom,
    // keď ho naozaj potrebuje.
    DB.prepare(
      "SELECT id, nazov, o_com, zdroj, obnovovat_po_dnoch, overene_at, LENGTH(text) AS znakov FROM jarvis_vedomosti",
    ).all().catch(volitelna("vedomosti Jarvisa")),
    // Nezaplatené poplatky z PTminderu. Tabuľka je zrkadlo exportu: čo v nej
    // je, to je otvorené (viď migráciu 0063).
    DB.prepare("SELECT id, datum, client_name, popis, suma_czk FROM poplatky ORDER BY datum DESC")
      .all(),
    // Tréningy, ktoré sa z členstva neodpočítavajú — viď migráciu 0081.
    DB.prepare("SELECT id, client_name, den, dovod, kto FROM treningy_zdarma ORDER BY den DESC")
      .all(),
    // Vlastná evidencia platieb — potrebná na to, aby sa z otvorených
    // poplatkov odrátali tie, ktoré už niekto zaplatil (viď nižšie).
    DB.prepare("SELECT id, klient, datum, suma_czk, sposob, fio_id, zrusene_at, vopred FROM platby")
      .all(),
    // Koľko hodín pridalo „Doplnenie členstva" — viď migráciu 0085.
    DB.prepare("SELECT klient, den, hodiny FROM doplnenia_hodiny").all(),
    // Ručne určený druh tréningu (úvodný ↔ bežný) — platí na oba zdroje.
    DB.prepare("SELECT klient, den, druh FROM trening_druh").all(),
    // Dochádzka z kalendára od KOKPIT_OD (viď sedeniaZKalendara.ts). Zmiznutá
    // udalosť sa berie len vtedy, keď o nej Jerry povedal „bol tam".
    DB.prepare(
      `SELECT u.uid, u.klient, u.trener, u.zaciatok, u.koniec, u.nazov, u.typ
         FROM kal_udalosti u
         LEFT JOIN kal_konanie k ON k.uid = u.uid AND k.trener = u.trener
        WHERE u.klient IS NOT NULL AND u.typ IN ('trening','uvodny')
          AND (u.zmizla_at IS NULL OR k.konal = 1)
          AND u.zaciatok >= ?1`,
    ).bind(KOKPIT_OD).all(),
    // Balíčky v Kokpite — z nich cena tréningu z kalendára.
    DB.prepare("SELECT id, klient, nazov, zdroj, platnost_od, platnost_do, hodiny, hodiny_spolu, cena_czk, zrusene_at, poznamka FROM balicky")
      .all(),
    /**
     * Pocitovka — tri otázky 1–10, ktoré si klepne klient sám na svojej
     * verejnej stránke. Ide to cez `loadData`, lebo to isté číslo číta
     * profil klienta aj Jarvisov kontext; dve cesty k jednému číslu sa
     * skôr či neskôr rozídu.
     */
    DB.prepare("SELECT klient, datum, oblasti_json, posun, poznamka, zdroj FROM klient_merania ORDER BY datum")
      .all().catch(volitelna("pocitovka (klient_merania)")),
    // Nočná kontrola webu (migrácia 0102): POSLEDNÝ STAV KAŽDEJ KONTROLY,
    // nie posledný beh. Časti bežia každá vo vlastnom čase, takže „posledný
    // beh" by do registra pustil len tú, ktorá bežala naposledy, a rozbitý
    // formulár by z neho zmizol, len čo dobehne kontrola reklám.
    DB.prepare(
      `SELECT w.kluc, w.nazov, w.stav, w.detail, w.beh
         FROM web_kontroly w
         JOIN (SELECT kluc, MAX(beh) beh FROM web_kontroly GROUP BY kluc) p
           ON p.kluc = w.kluc AND p.beh = w.beh
        ORDER BY w.kluc`,
    ).all().catch(volitelna("kontroly webu")),
    // Platba priradená k faktúre patrí balíčku na faktúre (`viazane`).
    DB.prepare(DOPYT_VIAZANYCH_PLATIEB).all().catch(volitelna("väzby faktúr na platby")),
    // Nové maily v schránke info@ — hlavičky na notifikáciu Terezke. „ostatne"
    // je zbalený kôš obchodných ponúk, do upozornení nepatrí. Len z DB
    // (`email_spravy`), žiadne IMAP — telo mailu sa načíta až v karte Email.
    DB.prepare(
      "SELECT id, od_meno, od_mail, predmet, datum, kategoria FROM email_spravy WHERE stav = 'nove' AND kategoria != 'ostatne' ORDER BY datum DESC LIMIT 50",
    ).all().catch(volitelna("nová pošta (email_spravy)")),
  ]);

  const sessionsPtminder: SessionRow[] = (sessions.results as any[]).map((r) => ({
    date: r.date,
    time: r.time,
    client: r.client_name,
    sessionTrainer: r.session_trainer,
    sessionName: r.session_name,
    sessionType: r.session_type,
    duration: r.duration_min,
    price: r.price_czk,
  }));
  const data: PSBData = {
    ...EMPTY_DATA,
    clientOverrides: {},
    anomalyAck: {},
    // Zatiaľ PTminder celý; od KOKPIT_OD ho na konci nahradí kalendár.
    sessions: sessionsPtminder,
    services: (services.results as any[]).map((r) => ({
      date: r.date,
      client: r.client_name,
      serviceType: r.service_type,
      description: r.service_description,
      price: r.price_czk,
      is6m: !!r.is_6m,
      trainer: r.trainer,
    })),
    payments: (payments.results as any[]).map((r) => ({
      date: r.date,
      client: r.client_name,
      amount: r.amount_czk,
      method: r.payment_method,
      note: r.note || "",
    })),
    packages: (packages.results as any[]).map((r) => ({
      client: r.client_name,
      status: r.client_status,
      package: r.package_name,
      remaining: r.sessions_remaining,
      total: r.sessions_total,
      added: r.added || "",
      validFrom: r.valid_from || "",
      validTo: r.valid_to || "",
      payment: r.payment_czk ?? undefined,
      kind: r.kind || "",
      naObdobie: Number(r.na_obdobie) || 0,
    })),
    vedomosti: (vedomosti.results as any[]).map((r) => ({
      id: r.id, nazov: r.nazov, oCom: r.o_com || "", zdroj: r.zdroj || "",
      obnovovatPoDnoch: Number(r.obnovovat_po_dnoch) || 0,
      overeneAt: r.overene_at || "", znakov: Number(r.znakov) || 0,
    })),
    zavery: (zavery.results as any[]).map((r) => ({
      id: r.id, datum: r.datum, tema: r.tema, zaver: r.zaver, preco: r.preco || undefined,
      overit: r.overit, overitDo: r.overit_do, stav: r.stav,
    })),
    /**
     * OTVORENÉ POPLATKY MÍNUS TO, ČO UŽ VIDÍ KOKPIT.
     *
     * Jerry, 28. 9. 2026: „Kalva má platbu 27. 9., to isté aj Kouřil."
     * `poplatky` je zrkadlo PTmindera a platilo, že čo v ňom je, je otvorené.
     * Počas súbežného chodu je ale Kokpit napred: peniaze vidí vo výpise
     * z banky hneď, kým v PTminderi ich Jerry zapíše neskôr alebo vôbec.
     * Zo štrnástich poplatkov tak štyri viseli zaplatené.
     *
     * Odratáva sa TU, nie v komponente — na „nezaplatené" sa pozerá karta na
     * Dnes, Prehľad peňazí aj Jarvis, a tri kópie toho istého pravidla by sa
     * rozišli.
     */
    // Surové poplatky; očistené o platby z Kokpitu ich nižšie prepíše
    // `dlhyKlientov` (jedno pravidlo „zaplatený").
    poplatky: (poplatky.results as any[]).map((r) => ({
      id: r.id, datum: r.datum, klient: r.client_name, popis: r.popis || "", suma: Number(r.suma_czk) || 0,
    })),
    /**
     * Odpovede na „koľko hodín pridalo doplnenie" — kľúč `klient|deň`.
     *
     * Ide to cez `loadData`, lebo os času klienta stavia päť obrazoviek
     * a každá by si to inak musela doťahovať sama. Jedno miesto, jeden
     * zdroj (viď „nové pole = celá reťaz" v CLAUDE.md).
     */
    doplneniaHodiny: Object.fromEntries(
      (doplneniaH.results as any[]).map((r) => [`${r.klient}|${String(r.den).slice(0, 10)}`, Number(r.hodiny) || 0]),
    ),
    /**
     * Kľúč `klient|deň` v DVOCH tvaroch (21. 10. 2026): surové meno, ako je
     * zapísané, aj `normName(klient)|deň`. Os času hľadá podľa normName,
     * staršie miesta podľa surového mena — s jedným tvarom sa ručne
     * prepnutý úvodný pri inom zápise mena („Stigut“ / „Štigut“) stratil
     * a tréning sa odpísal z balíčka ako bežný.
     */
    druhyTreningov: Object.fromEntries(
      (druhy.results as any[]).flatMap((r) => {
        const den = String(r.den).slice(0, 10);
        const druh = String(r.druh || "");
        const surovy = `${r.klient}|${den}`;
        const norm = `${normName(String(r.klient || ""))}|${den}`;
        return norm === surovy ? [[surovy, druh]] : [[norm, druh], [surovy, druh]];
      }),
    ),
    webKontroly: (webKontroly.results as any[]).map((r) => ({
      kluc: String(r.kluc), nazov: String(r.nazov), stav: String(r.stav) as "ok" | "varovanie" | "chyba",
      detail: String(r.detail || ""), beh: String(r.beh),
    })),
    treningyZdarma: (zdarma.results as any[]).map((r) => ({
      id: r.id, klient: r.client_name, den: String(r.den).slice(0, 10), dovod: r.dovod || "", kto: r.kto || "",
    })),
    merania: (merania.results as any[]).map((r) => ({
      klient: String(r.klient), datum: String(r.datum).slice(0, 10),
      oblasti: oblastiZJson(r.oblasti_json),
      posun: r.posun == null ? null : Number(r.posun),
      poznamka: String(r.poznamka || ""),
      zdroj: String(r.zdroj || "trener"),
    })),
    /**
     * V `leads` sú LEN dopyty na úvodný tréning.
     *
     * Jerry, 24. 9. 2026: „keď má lead magnet, to nie je úplne dopyt."
     * Mal pravdu a je to dôležitejšie, než to znie: stiahnutý protokol
     * a veta „trpím na hexenšus" sú dve rôzne veci a v jednom počte skazia
     * cenu za dopyt, konverziu aj lievik. Delí sa to TU, na jednom mieste —
     * inak by sa musel doplniť filter do pätnástich výpočtov a na šestnásty
     * by sa zabudlo. Magnety sa nestrácajú, sú vedľa v `magnety`.
     */
    leads: (leads.results as any[]).filter((r) => {
      const d = r.druh || "dopyt";
      // `kontrola` je syntetický riadok nočnej kontroly webu. Nikdy sa nesmie
      // dostať do Dopytov — inak by ráno vyzeral ako človek, ktorý napísal.
      return d !== "magnet" && d !== "kontrola";
    }).map((r) => ({
      id: r.id,
      date: r.date,
      name: r.name || "",
      source: r.source,
      referrer: r.referrer || "",
      status: r.status,
      note: r.note || "",
      email: r.email || "",
      telefon: r.telefon || "",
      kampan: r.kampan || "",
      utm: r.utm || "",
      stranka: r.stranka || "",
      odpovedaneAt: r.odpovedane_at || "",
      dovod: r.dovod || "",
      druh: r.druh || "dopyt",
      createdAt: r.created_at || "",
    })),
    magnety: (leads.results as any[]).filter((r) => (r.druh || "dopyt") === "magnet").map((r) => ({
      id: r.id, date: r.date, name: r.name || "", email: r.email || "",
      stranka: r.stranka || "", kampan: r.kampan || "", source: r.source,
    })),
    novaPosta: (novaPostaR.results as any[]).map((r) => ({
      id: String(r.id),
      od: (r.od_meno || r.od_mail || "").toString().trim() || "(bez odosielateľa)",
      predmet: (r.predmet || "").toString().trim(),
      datum: r.datum || "",
      kategoria: r.kategoria || "ostatne",
    })),
    uploadLog: (log.results as any[]).map((r) => ({
      date: r.date,
      filename: r.filename,
      type: r.type,
      added: r.added,
      skipped: r.skipped,
    })),
  };

  const overrideRiadky: { meno: string; ov: any }[] = [];
  for (const r of overrides.results as any[]) {
    overrideRiadky.push({ meno: r.name, ov: {
      status: r.status,
      specialRate: !!r.special_rate,
      specialRateNote: r.special_rate_note || "",
      trainerNote: r.trainer_note || "",
      contractSigned: !!r.contract_signed,
      primaryTrainer: r.primary_trainer,
      bitcoin: !!r.bitcoin,
      btcZlava: r.btc_zlava == null ? null : Number(r.btc_zlava),
      platiZa: String(r.plati_za || ""),
      duch: String(r.duch || ""),
      zdroj: String(r.zdroj || ""),
      zdrojKto: String(r.zdroj_kto || ""),
      dohodaBalicka: String(r.dohoda_balicka || ""),
      narodeniny: String(r.narodeniny || ""),
      prvyKontakt: String(r.prvy_kontakt || ""),
      v6m: String(r.v6m || ""),
      precoNeprisiel: String(r.preco_neprisiel || ""),
      balicekZostatok: r.balicek_zostatok == null ? null : Number(r.balicek_zostatok),
      balicekKDatumu: String(r.balicek_k_datumu || ""),
      // Kedy sa override naposledy zapísal. Bez toho sa nedá povedať, či
      // ručná „Pauza" ešte platí — a 23. 9. 2026 ju malo trinásť klientov,
      // ktorí odvtedy trénovali. Ručný zápis je snímka, ktorá nevyprší;
      // aspoň nech je vidieť, kedy vznikla.
      updatedAt: String(r.updated_at || ""),
    } });
  }
  // Prekľúčovanie na meno z exportu. Bez neho má človek napísaný na dva
  // spôsoby dva profily a svoj zápis nevidí ani v jednom z nich.
  data.clientOverrides = zjednotOverrides(overrideRiadky, data.sessions.map((s) => s.client));

  for (const r of acks.results as any[]) {
    data.anomalyAck[r.anomaly_key] = { note: r.note || "", ackedAt: r.acked_at, actor: r.actor || "" };
  }
  /**
   * DOCHÁDZKA: PRED KOKPIT_OD PTMINDER, OD NEHO KALENDÁR.
   *
   * Jedno miesto pre celú appku — zostatky, karty, dlh, mail, tržby podľa
   * trénera aj Jarvis čítajú `data.sessions`. Tréningy z PTmindera za obdobie
   * od KOKPIT_OD sú v `sessionsPtminder` a slúžia len na kontrolu.
   */
  {
    const terazPraha = new Date().toLocaleString("sv-SE", { timeZone: "Europe/Prague" }).replace(" ", "T").slice(0, 16);
    const balicky = doplnHodinySpolu(
      (balickyK.results as any[]).map((r) => ({
        klient: r.klient, nazov: r.nazov, zdroj: r.zdroj, platnost_od: String(r.platnost_od || ""),
        platnost_do: r.platnost_do || null, hodiny: r.hodiny ?? null, cena_czk: r.cena_czk ?? null, zrusene_at: r.zrusene_at || null,
        hodinySpoluUlozene: r.hodiny_spolu ?? null,
      })),
      data.packages.map((p) => ({ client: p.client, package: p.package, total: p.total, naObdobie: p.naObdobie })),
      hodinZNazvuBalicka,
    );
    const zKalendara = sedeniaZKalendara((kalOd.results as any[]) as UdalostKalendara[], balicky, terazPraha);
    /**
     * Úvodné, ktoré ešte len budú. Ten istý zoznam udalostí, z ktorého sa
     * rátajú sedenia — len opačný koniec: `sedeniaZKalendara` budúce
     * preskakuje (tréning sa ešte nekonal), a práve tie tu treba.
     */
    data.objednaneUvodne = ((kalOd.results as any[]) as UdalostKalendara[])
      .filter((u) => u.typ === "uvodny" && !!u.klient && String(u.zaciatok || "").slice(0, 16) > terazPraha)
      .map((u) => ({ klient: String(u.klient), den: String(u.zaciatok || "").slice(0, 10), trener: String(u.trener || "") }));
    data.buduceHodiny = buduceHodiny((kalOd.results as any[]) as UdalostKalendara[], terazPraha);
    const { sessions: spojene, kontrola } = spojDochadzku(sessionsPtminder, zKalendara);
    data.sessions = spojene;
    data.sessionsPtminder = kontrola;
    // Balíčky v Kokpite pre zostatok na karte. Kotva = zostatok prevzatý
    // z PTmindera k dňu naliatia (poznámka to hovorí doslova).
    /**
     * HISTÓRIA BALÍČKOV Z PTMINDERA (`ptminder_historia`, migrácia 0095).
     * Os času z nej berie skutočné hodiny minulých členstiev — kniha predajov
     * nesie len názov a „6h" v názve neznamená šesť hodín (Hanus, júl: 8).
     * Pred migráciou tabuľka nie je; prázdna história = os sa správa ako
     * doteraz (hodiny z názvu), nič sa nerozbije.
     */
    // Odkedy je klient klientom — Client List z PTmindera (migrácia 0119).
    // Bez tabuľky je mapa prázdna a profil berie prvé sedenie v Kokpite.
    // lekcie_pred / prvy_trening (migrácia 0121) = súhrn archívu sedení
    // PTmindera pred 3. 1. 2025; bez stĺpcov padne dopyt na starý tvar.
    const ptk = await DB.prepare("SELECT meno, vytvoreny, registracia, neaktivny_od, lekcie_pred, prvy_trening FROM ptminder_klienti")
      .all().catch(() => DB.prepare("SELECT meno, vytvoreny, registracia, neaktivny_od FROM ptminder_klienti").all())
      .catch(volitelna("klienti z PTmindera"));
    data.ptminderKlienti = Object.fromEntries((ptk.results as any[]).map((r) => [String(r.meno), {
      vytvoreny: r.vytvoreny || "", registracia: r.registracia || "", neaktivnyOd: r.neaktivny_od || "",
      lekciePred: Number(r.lekcie_pred) || 0, prvyTrening: r.prvy_trening || "",
    }]));
    const hist = await DB.prepare(
      "SELECT klient, nazov, druh, stav, hodiny, zostatok, od, do, pridane, platba FROM ptminder_historia",
    ).all().catch(volitelna("história balíčkov z PTmindera"));
    data.historiaBalickov = (hist.results as any[]).map((r) => ({
      client: r.klient, status: "", package: r.nazov,
      remaining: Number(r.zostatok) || 0,
      total: r.druh === "package" ? Number(r.hodiny) || 0 : 0,
      naObdobie: r.druh === "membership" ? Number(r.hodiny) || 0 : 0,
      added: r.pridane || "", validFrom: r.od || "", validTo: r.do || "",
      payment: r.platba ?? undefined, kind: r.druh, stav: r.stav || undefined,
    }));
    /**
     * ČO JE NEZAPLATENÉ — jedno pravidlo (`dlhyKlientov` v `zaplatene.ts`,
     * Jerry 5. 10. 2026). Počíta sa TU, raz: hodiny na karte aj na osi, dlh,
     * karta dlžníkov, Dnes, Prehľad peňazí, stránka za odkazom aj Jarvis
     * čítajú ten istý zoznam `data.dlhy`.
     */
    /**
     * POUKAZY (13. 12. 2026): platba za poukaz nesie klienta `Poukaz P-…`.
     * Do tržieb ide (`data.payments` nižšie berie všetky platby), do dlhov,
     * osi klienta a „platby bez balíčka" nie — nie je to klient, kým ho niekto
     * neuplatní (vtedy sa riadok prepíše na obdarovaného).
     */
    const platbyKlientov = (vlastnePlatby.results as any[]).filter((r) => !jePoukazKlient(r.klient));
    data.poukazy = stavPoukazov(await nacitajPoukazyZoznam(DB), (vlastnePlatby.results as any[])
      .map((r) => ({ klient: String(r.klient || ""), suma: Number(r.suma_czk) || 0, zruseneAt: r.zrusene_at || null })));
    {
      const { polozky, otvorenePoplatky, dvojcata, rozporyPtminder, naDalsiZaplatene, uhrady } = dlhyKlientov({
        poplatky: (poplatky.results as any[]).map((r) => ({
          id: r.id, datum: r.datum, klient: r.client_name, popis: r.popis || "", suma: Number(r.suma_czk) || 0,
        })),
        platby: platbyKlientov.map((r) => ({
          id: r.id, klient: r.klient, datum: String(r.datum || "").slice(0, 10), suma: Number(r.suma_czk) || 0,
          zruseneAt: r.zrusene_at || null, vopred: !!r.vopred, sposob: r.sposob, fioId: r.fio_id,
        })),
        balicky: (balickyK.results as any[]).map((r) => ({
          id: r.id, klient: r.klient, nazov: r.nazov, cena: r.cena_czk == null ? null : Number(r.cena_czk),
          platnostOd: String(r.platnost_od || "").slice(0, 10), zdroj: r.zdroj, zruseneAt: r.zrusene_at || null,
          poznamka: r.poznamka || null,
        })),
        ptPlatby: (payments.results as any[]).map((r) => ({ klient: String(r.client_name || ""), datum: String(r.date || "").slice(0, 10), suma: Number(r.amount_czk) || 0 })),
        ptHistoria: (data.historiaBalickov || []).map((h) => ({ klient: h.client, od: String(h.validFrom || "").slice(0, 10), cena: h.payment ?? null })),
        viazane: viazaneZRiadkov(viazanePl.results || []),
      });
      data.poplatky = otvorenePoplatky as PSBData["poplatky"];
      // Platby zapísané v Kokpite (banka, zošit) — na os času klienta a do
      // mailu s históriou (`osCasuKlienta` ich zlúči s platbami z PTmindera).
      data.platbyKokpit = platbyKlientov
        .filter((r) => !r.zrusene_at)
        .map((r) => ({ klient: String(r.klient), datum: String(r.datum || "").slice(0, 10), suma: Number(r.suma_czk) || 0, sposob: String(r.sposob || "") }));
      data.dlhy = polozky;
      data.naDalsiZaplatene = naDalsiZaplatene;
      data.uhradyBalickov = uhrady;
      data.platbyBezBalicka = platbyBezBalicka(
        (balickyK.results as any[]).map((r) => ({
          id: r.id, klient: String(r.klient), nazov: r.nazov, cena: r.cena_czk == null ? null : Number(r.cena_czk),
          platnostOd: String(r.platnost_od || "").slice(0, 10), zdroj: r.zdroj, zruseneAt: r.zrusene_at || null, poznamka: r.poznamka || null,
        })),
        platbyKlientov.map((r) => ({
          id: r.id, klient: String(r.klient), datum: String(r.datum || "").slice(0, 10), suma: Number(r.suma_czk) || 0,
          zruseneAt: r.zrusene_at || null, vopred: !!r.vopred, sposob: r.sposob,
        })),
        dnesPraha(),
        new Map(viazaneZRiadkov(viazanePl.results || []).filter((x) => x.balicekId && x.platbaId).map((x) => [x.balicekId, x.platbaId] as const)),
      );
      {
        const porovnanie = {
          balicky: (balickyK.results as any[]).map((r) => ({
            klient: String(r.klient), nazov: String(r.nazov || ""), cena: r.cena_czk == null ? null : Number(r.cena_czk),
            platnostOd: String(r.platnost_od || ""), zruseneAt: r.zrusene_at || null, poznamka: r.poznamka || null,
          })),
          platby: platbyKlientov.map((r) => ({
            id: String(r.id || ""), klient: String(r.klient), datum: String(r.datum || ""), suma: Number(r.suma_czk) || 0,
            zruseneAt: r.zrusene_at || null, sposob: String(r.sposob || ""), fioId: r.fio_id || null,
          })),
          ptPlatby: (payments.results as any[]).map((r) => ({ klient: String(r.client_name || ""), datum: String(r.date || ""), suma: Number(r.amount_czk) || 0 })),
          historia: (data.historiaBalickov || []).map((h) => ({ klient: h.client, nazov: h.package, od: h.validFrom || "", cena: h.payment ?? null })),
          dlhy: polozky,
        };
        data.chybajucePlatby = chybajucePlatby(porovnanie, data.anomalyAck);
        data.dvePlatby = dvePlatbyVDen(porovnanie.platby, porovnanie.balicky, data.anomalyAck);
        // Dopísaná chýbajúca platba patrí staršiemu balíčku, ktorý dlh už odpustil:
        // kto spolu nezaplatil viac, než kúpil, platbu navyše nemá.
        const vyrovnani = new Set(porovnanieKlientov(porovnanie).filter((x) => x.rozdiel >= 0).map((x) => normName(x.klient)));
        // Dve platby v jeden deň majú vlastnú otázku; tá istá suma sa nehlási dvakrát.
        for (const x of data.dvePlatby) vyrovnani.add(normName(x.klient));
        data.platbyBezBalicka = data.platbyBezBalicka.filter((p) => !vyrovnani.has(normName(p.klient)));
      }
      data.rozporyPtminder = rozporyPtminder;
      /**
       * PENIAZE: PRED ZVOLENÝM MESIACOM PTMINDER, OD NEHO KOKPIT.
       *
       * Ten istý vzor ako dochádzka (`spojDochadzku`). Tržby, grafy aj príjem
       * v P&L čítajú `data.payments`; export PTmindera ostáva celý
       * v `paymentsPtminder` na kontrolu. Mesiac sa volí v Prechode až keď
       * sedí (`mozePrepnut`) — bez neho sa nemení nič.
       */
      const peniazeOd = String(
        // Bez `.catch` (21. 10. 2026): výpadok by tu ticho vrátil peniaze
        // na PTminder a P&L by ukázal iné tržby, než aké platia.
        (await DB.prepare("SELECT value FROM vzas_settings WHERE key = ?1").bind(PENIAZE_KLUC).first<{ value: string }>())?.value || "",
      ).replace(/"/g, "");
      data.peniazeOd = /^\d{4}-\d{2}$/.test(peniazeOd) ? peniazeOd : "";
      data.paymentsPtminder = data.payments;
      data.payments = spojPlatby(data.payments, (vlastnePlatby.results as any[]).map((r) => ({
        klient: String(r.klient || ""), datum: String(r.datum || ""), suma: Number(r.suma_czk) || 0,
        sposob: String(r.sposob || ""), zruseneAt: r.zrusene_at || null,
      })), data.peniazeOd);
      // Dni balíčkov, ktoré hodiny nedávajú: nezaplatené predaje a dvojča
      // predaja z Kokpitu v PTminderi (viď `dvojcata`).
      // Dvojča (poplatok PTmindera, ktorý ustúpil balíčku z Kokpitu) blokuje
      // hodiny LEN riadku z PTmindera — balíček z Kokpitu v ten deň je ten
      // istý predaj a o jeho zaplatení rozhoduje dlh (Gažo, Dominika, Gerich
      // 15. 10. 2026: zaplatené balíčky nedávali hodiny).
      // Hodiny nedáva len balíček, na ktorý neprišlo NIČ. Čiastočne zaplatený
      // (splátky — Markéta Lozias, Jerry 17. 10. 2026) hodiny dáva a zvyšok
      // ostáva v `dlhy` ako dlh. Jedno miesto: `bezHodinZDlhov`.
      data.bezHodin = bezHodinZDlhov(polozky, dvojcata);
      // Odvodený pohľad na ten istý zoznam (párovanie platieb vo Workspace).
      data.nezaplateneKokpit = polozky.filter((d) => d.zdroj === "kokpit")
        .map((d) => ({ klient: d.klient, den: d.den, cena: d.cena, nazov: d.nazov, doplatit: d.doplatit }));
    }
    /**
     * VÝPLATNÝ MODEL A (26. 10. 2026): hodiny navyše zo zápisov týždennej
     * únavy a prevody na rezervný účet PSB. Číta ich salaryCalc (cez App),
     * strážca výberov, most do Peniaze manažéra aj register — jedno miesto.
     */
    {
      const tyzdne: Record<string, Record<string, unknown>> = {};
      for (const r of ((await DB.prepare("SELECT week, data FROM vzas_week_notes").all()).results || []) as { week: string; data: string | null }[]) {
        try { tyzdne[r.week] = r.data ? JSON.parse(r.data) : {}; } catch { /* poškodený zápis týždňa — preskočí sa */ }
      }
      data.hodinyNavyse = hodinyNavysePoMesiacoch(tyzdne);
      data.rezervaPrevody = (((await DB.prepare(
        "SELECT date, amount_czk FROM fio_transactions WHERE counterparty LIKE ?1 ORDER BY date",
      ).bind(`%${REZERVA_CISLO}%`).all()).results || []) as { date: string; amount_czk: number }[])
        .map((r) => ({ date: String(r.date).slice(0, 10), amount: Number(r.amount_czk) || 0 }));
      // PLATBY MESIACA (30. 10. 2026): nájmy, štát, Jarek — čo sa platí ručne.
      // Stačí predošlý a bežný mesiac; register sa na starší nepýta.
      const odMesiaca = (() => {
        const [r, m] = dnesPraha().slice(0, 7).split("-").map(Number);
        return m === 1 ? `${r - 1}-12-01` : `${r}-${String(m - 1).padStart(2, "0")}-01`;
      })();
      data.platbyPohyby = (((await DB.prepare(
        "SELECT date, amount_czk, category, counterparty, note FROM fio_transactions WHERE amount_czk < 0 AND date >= ?1",
      ).bind(odMesiaca).all()).results || []) as { date: string; amount_czk: number; category: string | null; counterparty: string | null; note: string | null }[])
        .map((r) => ({
          datum: String(r.date).slice(0, 10), suma: Number(r.amount_czk) || 0,
          kategoria: r.category || "", text: `${r.counterparty || ""} ${r.note || ""}`,
        }));
    }
    data.balickyKokpit = (balickyK.results as any[]).map((r) => ({
      klient: r.klient, nazov: r.nazov, hodiny: r.hodiny ?? null, zdroj: r.zdroj || "",
      platnostOd: String(r.platnost_od || "").slice(0, 10), platnostDo: r.platnost_do ? String(r.platnost_do).slice(0, 10) : null,
      zruseneAt: r.zrusene_at || null,
      kotva: /^zostatok prevzatý/i.test(String(r.poznamka || "")),
      ukonceny: jeUkonceny(r),
      cena: r.cena_czk == null ? null : Number(r.cena_czk),
      prenesene: preneseneZPoznamky(r.poznamka) || undefined,
    }));
  }

  // Dozor nad reklamou (10. 10. 2026) — vstup pre register, kartu aj Jarvisa.
  data.reklamaDozor = await nacitajDozor(DB);
  // Odpovede klientov na odkaz s fotkami → notifikácia trénerovi (fotkyOdkazy.ts).
  data.fotkyKlientov = await nacitajFotkyKlientov(DB);
  // Zmluvy 6M podpísané klientom → notifikácia (zmluvyNotifikacie.ts). Bez tabuľky ticho prázdne.
  data.zmluvyPodpisane = await nedavnoPodpisane(DB).catch(() => { chybySekcii.push("zmluvy"); return []; });
  data.zmluvyKlientov = await podpisaneKlientov(DB).catch(() => []);
  // Fakturačné údaje vyplnené klientom na odkaze po úvodnom → notifikácia (fakturaKlienta.ts).
  const odHranice = new Date(Date.now() - FAKTURA_OKNO_DNI * 86400_000).toISOString();
  data.fakturyOdKlientov = ((await DB.prepare(
    `SELECT a.payment_id AS klient, MAX(a.at) AS at, f.firma, f.ico, f.dic, f.ulica, f.psc, f.mesto, f.email
       FROM vzas_audit a JOIN klient_fakturacia f ON f.klient = a.payment_id
      WHERE a.action = 'fakturacne-udaje' AND a.actor LIKE 'klient%' AND a.at >= ?1
      GROUP BY a.payment_id`,
  ).bind(odHranice).all().catch(volitelna("fakturačné údaje od klientov"))).results as any[]).map((r) => ({
    klient: String(r.klient || ""), at: String(r.at || ""),
    firma: String(r.firma || ""), ico: String(r.ico || ""), dic: String(r.dic || ""),
    ulica: String(r.ulica || ""), psc: String(r.psc || ""), mesto: String(r.mesto || ""), email: String(r.email || ""),
  }));

  data.fakturyNaDalsi = await klientiSCakajucouFakturou(DB).catch((e) => { volitelna("faktúry na ďalší balíček")(e); return []; });

  // Nočná kontrola dát (16. 11. 2026, `nocnaKontrola.ts`) — posledný beh, z ktorého register robí položky.
  const nocna = await DB.prepare("SELECT value FROM vzas_settings WHERE key = 'kontrola_dat'")
    .first<{ value: string }>().catch((e) => { volitelna("nočná kontrola dát")(e); return null; });
  if (nocna?.value) {
    try { data.nocnaKontrola = JSON.parse(nocna.value) as PSBData["nocnaKontrola"]; }
    catch { chybySekcii.push("nočná kontrola dát (poškodený zápis)"); }
  }

  // SMS pred úvodným (24. 11. 2026, `uvodnyBezSms.ts`): komu už odišla — bez toho by notifikácia svietila aj po odoslaní.
  data.uvodnaSmsOdisla = ((await DB.prepare(
    `SELECT payment_id AS m FROM vzas_audit WHERE action IN ('sms-uvodny', 'sms-ponuka') AND at >= datetime('now', '-60 days')
     UNION SELECT klient AS m FROM uvodne_odkazy WHERE druh = 'pred' AND otvorene > 0`,
  ).all().catch((e) => { volitelna("SMS pred úvodným")(e); return { results: [] }; })).results as { m: string | null }[])
    .map((r) => String(r.m || "").split(" · ")[0].trim()).filter(Boolean);

  // Naplánované ponuky úvodnej lekcie (26. 11. 2026, `planovanaPonuka.ts`): hotová je tá,
  // od ktorej naplánovania vznikla ponuka úvodného na to meno alebo telefón.
  const planovane = await nacitajPlanovane(DB).catch((e) => { volitelna("naplánované ponuky")(e); return []; });
  if (planovane.length) data.planovanePonuky = planovane;

  // Zrušené tréningy po mesiacoch (4. 12. 2026) — report, prezentácia aj Jarvis z jedného miesta.
  const zrusRows = await DB.prepare("SELECT pred, uid, poznamka FROM kal_zmeny WHERE druh = 'zrusene' AND pred >= '2026-08'").all()
    .then((r) => (r.results || []) as { pred: string | null; uid: string; poznamka: string | null }[])
    .catch((e) => { volitelna("zrušené tréningy")(e); return null; });
  if (zrusRows) data.zruseneMesacne = zruseneMesacne(zrusRows);

  if (chybySekcii.length) data.chybySekcii = chybySekcii;
  return data;
}

export type IngestResult = {
  filename: string; type: string | null; added: number; skipped: number; error?: string;
  /** Koľko riadkov import odmietol, lebo patria do uzavretého mesiaca. */
  zamknute?: number;
  /**
   * Koľko riadkov prišlo bez zostatku, lebo PTminder namiesto čísla
   * vyexportoval ikonu. Viď `jeIkonaMiestoCisla`.
   */
  bezZostatku?: number;
  /**
   * Dvojice, kde appka a zdroj hovoria iné — import ich nechal tak.
   * Pracovný mail z faktúry a súkromný z PTmindera sú obe správne; appka
   * nemá rozhodovať, ktorý platí.
   */
  rozdiely?: string[];
  /**
   * Klienti, ktorí sú podľa PTminderu aktívni, ale v nahranom súbore nie sú.
   * Import ich nechá tak, ako boli — čo je správne, ale ticho. Preto sa mená
   * vracajú von: čiastočný export vyzerá presne ako úplný.
   */
  chybaju?: string[];
  /** Tréningy, ktoré import zmazal (PTminder ich za obdobie súboru už nemá). */
  odstranene?: string[];
  /** Nastavené, keď poistka mazanie zastavila. */
  nahradenieZastavene?: string;
  /** `true` = chýbajúcim sa vyčerpaný balíček vynuloval (pohľad `package`). */
  vynulovane?: boolean;
};

export async function ingest(DB: D1Database, filename: string, text: string, actor?: string): Promise<IngestResult> {
  const type = detectCSVType(text);
  if (!type) return { filename, type: null, added: 0, skipped: 0, error: "Nerozpoznaný typ CSV" };

  let added = 0;
  let skipped = 0;
  let chybaju: string[] = [];
  /** Tréningy, ktoré import Sessions zmazal, lebo ich PTminder za to obdobie už nemá. */
  let odstraneneSedenia: string[] = [];
  /** Keď poistka mazanie zastavila — dôvod. */
  let nahradenieZastavene = "";
  /** Pri pohľade `package` sa chýbajúcim zostatok vynuluje — hláška to povie. */
  let vynulovane = false;
  let bezZostatku = 0;
  /** Údaje, ktoré sa v appke a v zdroji líšia — import ich NEPREPÍŠE. */
  const rozdiely: string[] = [];
  // Uzavretý mesiac sa neprepisuje. Nie varovaním — odmietnutím. Import je
  // jediná cesta, ktorou sa do appky dostávajú tréningy a platby, takže stačí
  // strážiť ju; riadky z uzamknutých mesiacov sa preskočia a povie sa o tom.
  const zamky = await zamknuteMesiace(DB);
  let zamknutych = 0;
  const zamknuty = (isoDatum: string | null | undefined) => {
    if (!jeZamknuty(zamky, isoDatum)) return false;
    zamknutych++;
    return true;
  };

  if (type === "sessions") {
    const rows = parseSessions(text);
    const existing = new Set(
      (await DB.prepare("SELECT dedup_key FROM sessions").all()).results.map((r: any) => r.dedup_key),
    );
    const stmts = [];
    for (const r of rows) {
      if (zamknuty(r.date)) continue;
      const key = sessionKey(r);
      if (existing.has(key)) { skipped++; continue; }
      existing.add(key);
      stmts.push(
        DB.prepare(
          "INSERT OR IGNORE INTO sessions (id,date,time,client_name,session_trainer,session_name,session_type,duration_min,price_czk,dedup_key) VALUES (?,?,?,?,?,?,?,?,?,?)",
        ).bind(uid(), r.date, r.time, r.client, r.sessionTrainer, r.sessionName, r.sessionType, r.duration, r.price, key),
      );
      added++;
    }
    if (stmts.length) await DB.batch(stmts);

    /**
     * Nahradenie obdobia — čo v súbore za to isté obdobie nie je, zmizne.
     * Pravidlá a poistky sú v `nahradenieObdobia`; tu sa len načíta, čo
     * v rozsahu je, a zmaže. Jeden dopyt na rozsah (nie celú tabuľku) —
     * limit D1 sme už raz minuli.
     */
    if (rows.length) {
      const dni = rows.map((r) => String(r.date).slice(0, 10)).filter(Boolean).sort();
      const vRozsahu = (await DB.prepare(
        "SELECT id, date, time, client_name, session_trainer, dedup_key FROM sessions WHERE substr(date,1,10) BETWEEN ?1 AND ?2",
      ).bind(dni[0], dni[dni.length - 1]).all()).results as unknown as RiadokVKokpite[];
      const n = nahradenieObdobia(
        rows.map((r) => ({ date: r.date, sessionTrainer: r.sessionTrainer, kluc: sessionKey(r) })),
        vRozsahu,
        (d) => jeZamknuty(zamky, d),
      );
      odstraneneSedenia = n.odstranit.map((r) => `${String(r.date).slice(0, 10)} ${r.time} ${r.client_name} (${r.session_trainer})`);
      nahradenieZastavene = n.zastavene || "";
      for (let i = 0; i < n.odstranit.length; i += 50) {
        await DB.batch(n.odstranit.slice(i, i + 50).map((r) => DB.prepare("DELETE FROM sessions WHERE id = ?1").bind(r.id)));
      }
    }
  } else if (type === "services") {
    const rows = parseServices(text);
    const existing = new Set(
      (await DB.prepare("SELECT dedup_key FROM services").all()).results.map((r: any) => r.dedup_key),
    );
    const stmts = [];
    for (const r of rows) {
      if (zamknuty(r.date)) continue;
      const key = serviceKey(r);
      if (existing.has(key)) { skipped++; continue; }
      existing.add(key);
      stmts.push(
        DB.prepare(
          "INSERT OR IGNORE INTO services (id,date,client_name,service_type,service_description,price_czk,is_6m,trainer,dedup_key) VALUES (?,?,?,?,?,?,?,?,?)",
        ).bind(uid(), r.date, r.client, r.serviceType, r.description, r.price, r.is6m ? 1 : 0, r.trainer, key),
      );
      added++;
    }
    if (stmts.length) await DB.batch(stmts);

    /**
     * NAHRADENIE OBDOBIA AJ PRI SLUŽBÁCH (6. 10. 2026).
     *
     * Do toho dňa import služby len pridával. Kľúč je deň + klient + popis,
     * takže predaj OPRAVENÝ v PTminderi (iný popis, iný deň) prišiel ako nový
     * riadok a pôvodný ostal — v knihe predajov bol dvakrát a os času klienta
     * mu otvárala dve členstvá. Export služieb je úplný obraz svojho obdobia,
     * rovnako ako export tréningov: čo v ňom za tie dni (a toho trénera) nie
     * je, zmizne. Poistky sú tie isté — uzamknutý mesiac sa nedotkne, cudzí
     * tréner tiež a pri podozrivo veľkom mazaní sa nezmaže nič.
     */
    if (rows.length) {
      const dni = rows.map((r) => String(r.date).slice(0, 10)).filter(Boolean).sort();
      const vRozsahu = ((await DB.prepare(
        "SELECT id, date, client_name, COALESCE(trainer, '') trainer, service_description, dedup_key FROM services WHERE substr(date,1,10) BETWEEN ?1 AND ?2",
      ).bind(dni[0], dni[dni.length - 1]).all()).results as unknown as { id: string; date: string; client_name: string; trainer: string; service_description: string; dedup_key: string }[])
        .map((x) => ({ id: x.id, date: x.date, time: "", client_name: x.client_name, session_trainer: x.trainer, dedup_key: x.dedup_key, popis: x.service_description }));
      const n = nahradenieObdobia(
        rows.map((r) => ({ date: r.date, sessionTrainer: r.trainer || "", kluc: serviceKey(r) })),
        vRozsahu,
        (d) => jeZamknuty(zamky, d),
        "služieb",
      );
      odstraneneSedenia = n.odstranit.map((r) => `${String(r.date).slice(0, 10)} ${r.client_name} — ${(r as { popis?: string }).popis || ""}`);
      nahradenieZastavene = n.zastavene || "";
      for (let i = 0; i < n.odstranit.length; i += 50) {
        await DB.batch(n.odstranit.slice(i, i + 50).map((r) => DB.prepare("DELETE FROM services WHERE id = ?1").bind(r.id)));
      }
    }
  } else if (type === "payments") {
    const rows = parsePayments(text);
    const existing = new Set(
      (await DB.prepare("SELECT dedup_key FROM payments").all()).results.map((r: any) => r.dedup_key),
    );
    const stmts = [];
    for (const r of rows) {
      if (zamknuty(r.date)) continue;
      const key = paymentKey(r);
      if (existing.has(key)) { skipped++; continue; }
      existing.add(key);
      stmts.push(
        DB.prepare(
          "INSERT OR IGNORE INTO payments (id,date,client_name,amount_czk,payment_method,note,dedup_key) VALUES (?,?,?,?,?,?,?)",
        ).bind(uid(), r.date, r.client, r.amount, r.method, r.note || "", key),
      );
      added++;
    }
    if (stmts.length) await DB.batch(stmts);
  } else if (type === "metricool" || type === "ga4" || type === "gsc") {
    // Metricool sa už aj spracúva: jeden riadok = jeden príspevok. Mesačné súčty
    // sa počítajú z nich, nie naopak — z uloženého agregátu sa už nedá zistiť,
    // ktorý reel to ťahal.
    //
    // Surová kópia sa ukladá aj tak. Formát exportu sa mení a keď sa raz ukáže,
    // že sa niečo parsovalo zle, pôvodný súbor je jediné, z čoho sa to dá
    // opraviť — a Metricool ho po čase už nevydá.
    if (type === "metricool") {
      const prispevky = parseMetricool(text);
      if (prispevky.length) {
        const now = new Date().toISOString();
        const stmts = prispevky.map((x) =>
          DB.prepare(
            `INSERT INTO mkt_prispevky (id, druh, datum, mesiac, url, hook, views, dosah, ulozenia, zdielania, komentare, lajky, spend, view_rate, watch_time, updated_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)
             ON CONFLICT(id) DO UPDATE SET druh=?2, datum=?3, mesiac=?4, url=?5, hook=?6, views=?7, dosah=?8,
               ulozenia=?9, zdielania=?10, komentare=?11, lajky=?12, spend=?13, view_rate=?14, watch_time=?15, updated_at=?16`,
          ).bind(x.id, x.druh, x.datum, x.mesiac, x.url, x.hook, x.views, x.dosah, x.ulozenia, x.zdielania, x.komentare, x.lajky, x.spend, x.viewRate, x.watchTime, now),
        );
        for (let i = 0; i < stmts.length; i += 40) await DB.batch(stmts.slice(i, i + 40));
        added = prispevky.length;
      }
    }
    if (type === "ga4") {
      const g = parseGa4(text);
      if (g) {
        await DB.prepare(
          `INSERT INTO ga4_mesiace (mesiac, novi, organic_search, paid_social, organic_social, direct, referral, udalosti, updated_at)
           VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
           ON CONFLICT(mesiac) DO UPDATE SET novi=?2, organic_search=?3, paid_social=?4, organic_social=?5,
             direct=?6, referral=?7, udalosti=?8, updated_at=?9`,
        ).bind(g.mesiac, g.novi, g.organicSearch, g.paidSocial, g.organicSocial, g.direct, g.referral, g.udalosti, new Date().toISOString()).run();
        added = 1;
      }
    }
    if (type === "gsc") {
      const v = parseGsc(text);
      const now = new Date().toISOString();
      if (v && v.druh === "graf") {
        for (const m of v.mesiace) {
          await DB.prepare(
            `INSERT INTO gsc_mesiace (mesiac, kliky, zobrazenia, updated_at) VALUES (?1,?2,?3,?4)
             ON CONFLICT(mesiac) DO UPDATE SET kliky=?2, zobrazenia=?3, updated_at=?4`,
          ).bind(m.mesiac, Math.round(m.kliky), Math.round(m.zobrazenia), now).run();
        }
        added = v.mesiace.length;
      } else if (v && (v.druh === "dopyty" || v.druh === "strany")) {
        // Rebríček je snímka za obdobie, nie časový rad — starý sa zahodí celý.
        // Miešať dva rebríčky z rôznych období nejde: pozícia je priemer.
        const tab = v.druh === "dopyty" ? "gsc_dopyty" : "gsc_strany";
        const stlpec = v.druh === "dopyty" ? "dopyt" : "url";
        await DB.prepare(`DELETE FROM ${tab}`).run();
        const stmts = v.riadky.slice(0, 500).map((r) =>
          DB.prepare(`INSERT OR REPLACE INTO ${tab} (${stlpec}, kliky, zobrazenia, ctr, pozicia, updated_at) VALUES (?1,?2,?3,?4,?5,?6)`)
            .bind(r.kluc, Math.round(r.kliky), Math.round(r.zobrazenia), r.ctr, r.pozicia, now),
        );
        for (let i = 0; i < stmts.length; i += 40) await DB.batch(stmts.slice(i, i + 40));
        added = stmts.length;
      }
    }
    const kluc = `${type}|${filename}|${text.length}`;
    const uz = await DB.prepare("SELECT id FROM raw_uploads WHERE dedup_key = ?1").bind(kluc).first();
    if (uz) skipped += 1;
    else {
      await DB.prepare(
        "INSERT INTO raw_uploads (id, filename, kind, content, bytes, dedup_key, uploaded_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
      ).bind(uid(), filename, type, text.slice(0, 4_000_000), text.length, kluc, new Date().toISOString()).run();
      if (type !== "metricool" && type !== "ga4" && type !== "gsc") added = 1;
    }
  } else if (type === "kanaly") {
    // Mesačná zostava zo všetkých kanálov. Nahratie toho istého mesiaca prepíše
    // predošlé — je to snímka, nie prírastok.
    const riadky = parseKanaly(text);
    if (riadky.length) {
      const now = new Date().toISOString();
      const stmts = riadky.map((r) =>
        DB.prepare(
          `INSERT INTO kanaly_mesiace (mesiac, kanal, metrika, hodnota, zmena, poznamka, updated_at)
           VALUES (?1,?2,?3,?4,?5,?6,?7)
           ON CONFLICT(mesiac, kanal, metrika) DO UPDATE SET hodnota=?4, zmena=?5, poznamka=?6, updated_at=?7`,
        ).bind(r.mesiac, r.kanal, r.metrika, r.hodnota, r.zmena, r.poznamka, now),
      );
      for (let i = 0; i < stmts.length; i += 40) await DB.batch(stmts.slice(i, i + 40));
      added = riadky.length;
    }
  } else if (type === "anamneza") {
    // Z anamnézy sa berie jediná vec: odkiaľ sa klient o PSB dozvedel. Zdravotná
    // časť sa neukladá — nie je na ňu v appke dôvod a bola by to najcitlivejšia
    // vec v celej databáze.
    //
    // Mená vo formulári si ľudia píšu sami, takže sa nezhodujú s PTminderom na
    // znak („Kaňunsky" vs „Kaňovský"). Preto sa páruje bez diakritiky a keď to
    // nesedí celé, skúsi sa priezvisko — a riadok, ktorý sa nespáruje, sa
    // zaráta ako preskočený, nie ako úspech.
    const riadky = parseAnamneza(text);
    // Známi klienti, nie len export PTmindera — nový klient by sa nespároval (28. 10. 2026).
    const menaDb = await znamiKlienti(DB);
    const podlaNorm = new Map<string, string>();
    const podlaPriezviska = new Map<string, string[]>();
    for (const m of menaDb) {
      podlaNorm.set(normName(m), m);
      const p = normName(m).split(" ").filter(Boolean).pop() || "";
      if (p.length >= 4) podlaPriezviska.set(p, [...(podlaPriezviska.get(p) || []), m]);
    }
    let pridaneNarodeniny = 0;
    const maNarodeniny = new Set(
      (await DB.prepare("SELECT name FROM client_overrides WHERE narodeniny IS NOT NULL AND narodeniny <> ''").all())
        .results.map((r: any) => String(r.name)),
    );
    // Čo je už vyplnené, sa neprepisuje: ručný zápis vie viac než formulár.
    const uzMa = new Set(
      (await DB.prepare("SELECT name FROM client_overrides WHERE zdroj IS NOT NULL AND zdroj <> ''").all())
        .results.map((r: any) => String(r.name)),
    );
    for (const r of riadky) {
      const n = normName(r.meno);
      let meno = podlaNorm.get(n);
      if (!meno) {
        const p = n.split(" ").filter(Boolean).pop() || "";
        const kand = podlaPriezviska.get(p) || [];
        if (kand.length === 1) meno = kand[0];
      }
      if (!meno) { skipped++; continue; }
      // Narodeniny sa dopĺňajú aj klientovi, ktorý už zdroj má — sú to dve
      // nezávislé polia a PTminder dátum narodenia neexportuje vôbec, takže
      // formulár je jediný zdroj. Ručne vyplnené sa neprepisuje.
      if (r.narodeniny && !maNarodeniny.has(meno)) {
        await setOverride(DB, meno, "narodeniny", r.narodeniny);
        maNarodeniny.add(meno);
        pridaneNarodeniny++;
      }
      if (uzMa.has(meno) || !r.zdroj) { skipped++; continue; }
      await setOverride(DB, meno, "zdroj", r.zdroj);
      if (r.zdrojKto) await setOverride(DB, meno, "zdrojKto", r.zdrojKto);
      uzMa.add(meno);
      added++;
    }
    added += pridaneNarodeniny;
  } else if (type === "cennik") {
    // Cenník nie sú pohyby — je to zoznam šablón. Ukladá sa ako nastavenie,
    // aby Jarvis aj karty vedeli aktuálne ceny bez toho, aby ich niekto
    // prepisoval ručne do znalostí.
    const riadky = parseCennik(text);
    if (riadky.length) {
      const stare = await DB.prepare("SELECT value FROM vzas_settings WHERE key = 'cennik'").first<{ value: string }>();
      const spolu: Record<string, unknown> = stare ? JSON.parse(stare.value || "{}") : {};
      for (const r of riadky) spolu[r.nazov] = r;
      await DB.prepare(
        "INSERT INTO vzas_settings (key, value, updated_at) VALUES ('cennik', ?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?1, updated_at = ?2",
      ).bind(JSON.stringify(spolu), new Date().toISOString()).run();
      added = riadky.length;
    }
  } else if (type === "transakcie") {
    /**
     * Poplatky sa NEPRIDÁVAJÚ, tabuľka sa PREPÍŠE.
     *
     * V PTminderi sa poplatok po zaplatení zmaže, takže export je vždy úplný
     * zoznam otvorených položiek — nie prírastok. Keby sa importovalo cez
     * INSERT OR IGNORE, zaplatené poplatky by v Kokpite zostali navždy
     * a appka by pýtala peniaze, ktoré už prišli.
     */
    const rows = parsePoplatky(text);
    const stmts = [
      DB.prepare("DELETE FROM poplatky"),
      ...rows.map((r) =>
        DB.prepare("INSERT INTO poplatky (id,datum,client_name,popis,suma_czk,dedup_key) VALUES (?,?,?,?,?,?)")
          .bind(uid(), r.datum, r.klient, r.popis, r.suma, `${r.datum}|${r.klient}|${r.suma}`),
      ),
    ];
    await DB.batch(stmts);
    added = rows.length;
  } else if (type === "klienti") {
    /**
     * ZOZNAM KLIENTOV — DOPLNÍ, NEPREPÍŠE.
     *
     * Jerry, 28. 9. 2026: „skús podoplňať do profilov klientov všetko, čo tam
     * chýba." Doplní sa to, čo v appke NIE JE; kde už hodnota stojí a líši sa,
     * import ju nechá a vráti dvojicu von (`rozdiely`). Pracovný mail z faktúr
     * a súkromný z PTmindera sú obe správne odpovede na inú otázku a appka
     * nemá rozhodovať, ktorá platí.
     *
     * Jerry, 28. 9. 2026: „kľudne k tým ľuďom daj dva maily." Odlišný mail sa
     * preto neodhodí — uloží sa ako druhý a faktúra aj výpis hodín potom
     * odídu na obe adresy. Martinovi Vaškovi doklad mesiac odchádzal na
     * adresu s jedným preklepom a nikomu to nedalo vedieť.
     *
     * Narodeniny majú vlastnú stráž: `datumNarodenia` odmietne nezrozumiteľný
     * tvar a rok mimo rozumného rozsahu — Naďa Khamaziuk má v PTminderi 2036
     * a appka ju kvôli tomu kedysi viedla ako dieťa.
     */
    const rows = parseClientList(text);
    const kf = new Map(
      ((await DB.prepare("SELECT klient, email, dalsie_maily, telefon FROM klient_fakturacia").all()).results as any[])
        .map((r) => [String(r.klient), {
          email: String(r.email || ""), dalsie: String(r.dalsie_maily || ""), telefon: String(r.telefon || ""),
        }]),
    );
    const nar = new Map(
      ((await DB.prepare("SELECT name, narodeniny FROM client_overrides").all()).results as any[])
        .map((r) => [String(r.name), String(r.narodeniny || "")]),
    );
    const stmts = [];
    for (const r of rows) {
      const uz = kf.get(r.meno);
      const mail = r.email && (!uz?.email ? r.email : "");
      const tel = r.telefon && (!uz?.telefon ? r.telefon : "");
      const iny = !!uz?.email && !!r.email && uz.email.trim().toLowerCase() !== r.email.trim().toLowerCase();
      // Druhý mail sa dopĺňa len do prázdna — ručne zapísanú adresu import neprepíše.
      const druhy = iny && !uz?.dalsie ? r.email : "";
      if (iny) {
        rozdiely.push(druhy
          ? `${r.meno}: v appke ${uz!.email}, v PTminderi ${r.email} — uložené ako druhý mail, pôjde na obe`
          : `${r.meno}: v appke ${uz!.email}, v PTminderi ${r.email}`);
      }
      if (mail || tel || druhy) {
        stmts.push(
          uz
            ? DB.prepare(
              `UPDATE klient_fakturacia SET email = CASE WHEN email = '' THEN ?2 ELSE email END,
                 telefon = CASE WHEN telefon = '' THEN ?3 ELSE telefon END,
                 dalsie_maily = CASE WHEN dalsie_maily = '' THEN ?5 ELSE dalsie_maily END,
                 updated_at = ?4 WHERE klient = ?1`,
            ).bind(r.meno, mail, tel, new Date().toISOString(), druhy)
            : DB.prepare(
              // `dalsie_maily` patrí aj sem. Bez neho klient, ktorý v tabuľke
              // ešte nebol, druhý mail pri prvom zápise ticho stratil.
              "INSERT INTO klient_fakturacia (klient, firma, email, telefon, dalsie_maily, updated_at) VALUES (?1, ?1, ?2, ?3, ?5, ?4)",
            ).bind(r.meno, mail, tel, new Date().toISOString(), druhy),
        );
        added++;
      }
      if (r.narodeniny && !nar.get(r.meno)) {
        stmts.push(DB.prepare(
          "INSERT INTO client_overrides (name, narodeniny, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(name) DO UPDATE SET narodeniny = ?2, updated_at = ?3 WHERE narodeniny = ''",
        ).bind(r.meno, r.narodeniny, new Date().toISOString()));
      }
    }
    // Zrkadlo Client Listu (migrácia 0119) — odkiaľ Kokpit vie, odkedy je
    // človek klientom aj spred roku 2025 (spolupraca.ts). Prepisuje sa celé.
    const teraz = new Date().toISOString();
    for (const r of rows) {
      stmts.push(DB.prepare(
        `INSERT INTO ptminder_klienti (meno, email, telefon, stav, trener, narodeniny, vytvoreny, registracia, neaktivny_od, importovane)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(meno) DO UPDATE SET email = ?2, telefon = ?3, stav = ?4, trener = ?5, narodeniny = ?6,
           vytvoreny = ?7, registracia = ?8, neaktivny_od = ?9, importovane = ?10`,
      ).bind(r.meno, r.email || null, r.telefon || null, r.stav || null, r.trener || null, r.narodeniny || null,
        r.vytvoreny || null, r.registracia || null, r.neaktivnyOd || null, teraz));
    }
    if (stmts.length) await DB.batch(stmts);
  } else if (type === "idoklad") {
    /**
     * Faktúry z iDokladu sú ZRKADLO exportu: `INSERT OR REPLACE` podľa čísla
     * dokladu. Stav úhrady sa mení a riadok sa má aktualizovať, nie zdvojiť;
     * faktúra, ktorá v novšom exporte nie je, sa ale nemaže — export býva za
     * obdobie a staršie doklady sú stále platný variabilný symbol.
     */
    const rows = parseIdoklad(text);
    const stmts = rows.map((r) =>
      DB.prepare(
        "INSERT OR REPLACE INTO idoklad_faktury (cislo,nazov,popis,suma_czk,vystaveno,splatnost,stav,updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'))",
      ).bind(r.cislo, r.nazov, r.popis, r.suma, r.vystaveno, r.splatnost, r.stav),
    );
    added = rows.length;
    if (stmts.length) await DB.batch(stmts);
  } else if (type === "packages") {
    // Per-client MERGE, not a wholesale replace: refresh package rows only for the
    // clients present in THIS file, and leave every other client's packages intact.
    // PTminder exports are often partial (one package type / filtered view), so a
    // wholesale replace would wipe clients missing from the file. This way uploads
    // accumulate safely by client, and a client's rows are always the latest snapshot.
    const rows = parsePackages(text);
    /**
     * KAŽDÝ EXPORT IDE AJ DO HISTÓRIE (`ptminder_historia`).
     *
     * Export so stavom Finished (všetky riadky `expired`) ide LEN tam: snímka
     * `packages` je stav Active a import ju po klientoch NAHRÁDZA — Finished
     * by tak klientom zmazal ich živé balíčky. Toto je presne pasca, pre
     * ktorú história do 4. 10. 2026 v appke nebola vôbec.
     */
    const jeHistoria = rows.length > 0 && rows.every((r) => r.stav === "expired");
    const teraz = new Date().toISOString();
    const historia = rows.map((r) => {
      const hodiny = r.kind === "membership" ? (r.naObdobie || 0) : (r.total || 0);
      const kluc = [r.kind, r.client, r.package, r.validFrom || "", r.added || "", hodiny].join("|");
      return DB.prepare(
        `INSERT INTO ptminder_historia (id, klient, nazov, druh, stav, hodiny, zostatok, od, do, pridane, platba, dedup_key, importovane)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(dedup_key) DO UPDATE SET stav = excluded.stav, zostatok = excluded.zostatok, do = excluded.do,
           platba = excluded.platba, importovane = excluded.importovane`,
      ).bind(uid(), r.client, r.package, r.kind || "", r.stav || null, hodiny || null,
        r.kind === "package" ? r.remaining : null, r.validFrom || null, r.validTo || null,
        r.added || null, r.payment ?? null, kluc, teraz);
    });
    for (let i = 0; i < historia.length; i += 50) await DB.batch(historia.slice(i, i + 50));
    if (jeHistoria) {
      added = rows.length;
    } else {
    // Ticho by to prešlo ako „0 left from 0" — a karta klienta by odvtedy
    // ukazovala dopočítané číslo namiesto toho z PTminderu.
    bezZostatku = text.split(/\r?\n/).slice(1).filter((r) => r.trim() && jeIkonaMiestoCisla(r)).length;
    const clientsInFile = [...new Set(rows.map((r) => r.client))];
    // Mazať sa smie len ten POHĽAD, ktorý súbor nesie. Report má štyri pohľady
    // a klient môže byť v dvoch naraz (dochodí starý balíček A má nové
    // členstvo) — keby súbor s členstvami zmazal klientovi aj riadky balíčkov,
    // druhý upload by ticho zahodil dáta prvého.
    const kindInFile = rows[0]?.kind || "";
    // ── kontrola úplnosti ────────────────────────────────────────────────
    //
    // 19. 8. 2026: Natália Pečková mala v appke 0 hodín, v PTminderi 5. Import
    // z 14. 8. prebehol bez chyby a ohlásil „+20 riadkov" — lenže tých riadkov
    // malo byť 77. Bol to export za 14 dní a ona v tom okne nemala pohyb.
    //
    // Merge nižšie je zámerný a správny (klient mimo súboru sa nesmie zmazať),
    // ale má vedľajší účinok: čiastočný export vyzerá presne ako úplný. Preto
    // sa PRED zápisom odloží, kto je podľa PTminderu aktívny, a po porovnaní
    // so súborom sa chýbajúci vrátia von. Appka nevie, či je to chyba — vie len
    // povedať, že sa niekto stratil, a to stačí na to, aby sa človek pozrel.
    //
    // Kritérium je `client_status` z PTminderu, nie zostatok hodín. Pôvodne sa
    // hľadal „živý balíček" (zostatok > 0 alebo platnosť do budúcna) a to bolo
    // málo: Natália mala v starých dátach len dočerpané riadky bez dátumov,
    // takže by práve ona — jediný známy prípad — prepadla. Kto je aktívny
    // klient, ten do úplného exportu balíčkov patrí, nech má hodín koľkokoľvek.
    //
    // Porovnáva sa LEN v rámci toho istého pohľadu (`kind`), a riadky starého
    // formátu bez typu (`kind = ''`) sa do porovnania neberú vôbec. Report má
    // pohľadov viac a klient býva len v jednom — pri prvom ostrom spustení
    // 19. 8. tak `package` súbor ohlásil šesť „chýbajúcich", ktorí boli všetci
    // paušáloví („Doplnenie členstva") a do package exportu ani nepatria.
    // Cena za to je, že prvý import každého pohľadu nemá s čím porovnávať —
    // to je správne, radšej ticho než falošný poplach.
    // KAŽDÝ POHĽAD MÁ INÉ PRAVIDLO, koho doň PTminder vôbec dá — a kontrola
    // musí poznať oboje, inak háda. Zmerané na ostrých dátach 19. 8. 2026:
    //
    //  • `package`    — 21 riadkov, z toho NULA s nulovým zostatkom. Dochodený
    //                   balíček v tomto exporte jednoducho nie je.
    //  • `membership` — 45 riadkov, z toho 7 s nulovým zostatkom. Paušál stojí
    //                   na 0/N navždy, takže tu nula nič neznamená; rozhoduje
    //                   platnosť.
    //
    // Bez tohto rozlíšenia hlásil package súbor šesticu ľudí s dočerpanými
    // doplnkami (Anna Nová, Jakub Štigut, Janka Šnirychová, Jarek Heinrich,
    // Klára Holubová, Patrik Lutonský), ktorí doň nikdy patriť nemali, a
    // membership súbor troch, ktorým dobehla platnosť.
    const dnesISO = dnesPraha();
    // Dosadené parametre sa musia zhodovať s tým, čo dopyt naozaj obsahuje —
    // preto sa spolu s podmienkou skladá aj ich zoznam.
    const [patriDoExportu, param] = kindInFile === "package"
      ? ["sessions_remaining > 0", [kindInFile]]
      : ["(valid_to = '' OR valid_to >= ?)", [kindInFile, dnesISO]];
    const aktivni = kindInFile
      ? (
        await DB.prepare(
          `SELECT DISTINCT client_name FROM packages
            WHERE kind = ? AND client_status = 'Active Client' AND ${patriDoExportu}`,
        ).bind(...param).all()
      ).results.map((r: any) => String(r.client_name))
      : [];
    const vSubore = new Set(clientsInFile);
    chybaju = aktivni.filter((meno) => !vSubore.has(meno)).sort();
    /**
     * KTO Z EXPORTU BALÍČKOV ZMIZOL, TEN UŽ HODINY NEMÁ.
     *
     * Export balíčkov nesie len riadky so zostatkom — vyčerpaný balíček v ňom
     * jednoducho nie je (zmerané 19. 8. 2026: z 21 riadkov nula s nulovým
     * zostatkom). Doteraz sa to len hlásilo („N aktívnych klientov v súbore
     * chýba") a starý riadok zostal so zostatkom, ktorý už neplatil. 29. 9.
     * 2026 tak Kokpit považoval za živé doplnenia Martina Vaška, Veroniky
     * Stoklaskovej či Petry Bambúškovej, hoci ich PTminder mal minuté —
     * a súhrn toho istého exportu (5 doplnení, 2 ONE YEAR, 1 SPECIAL 3)
     * sedel presne na riadky v súbore.
     *
     * Riadok sa NEMAŽE, len sa mu zostatok nastaví na nulu: história, že
     * balíček bol, zostáva. Týka sa to LEN pohľadu `package` — pri členstvách
     * rozhoduje platnosť a tú riadok nesie sám.
     */
    const vycerpane = kindInFile === "package" ? chybaju : [];
    vynulovane = vycerpane.length > 0;
    const stmts = [
      ...vycerpane.map((name) =>
        DB.prepare("UPDATE packages SET sessions_remaining = 0 WHERE client_name = ? AND kind = 'package' AND sessions_remaining > 0").bind(name),
      ),
      ...clientsInFile.map((name) =>
        DB.prepare("DELETE FROM packages WHERE client_name = ? AND (kind = ? OR kind = '')").bind(name, kindInFile),
      ),
      ...rows.map((r) =>
        DB.prepare(
          "INSERT INTO packages (id,client_name,client_status,package_name,sessions_remaining,sessions_total,added,valid_from,valid_to,payment_czk,kind,na_obdobie) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        ).bind(uid(), r.client, r.status, r.package, r.remaining, r.total,
          r.added || "", r.validFrom || "", r.validTo || "", r.payment ?? null, r.kind || "", r.naObdobie || 0),
      ),
    ];
    if (stmts.length) await DB.batch(stmts);
    added = rows.length;
    }
  }

  await DB.prepare(
    "INSERT INTO upload_log (id,date,filename,type,added,skipped) VALUES (?,?,?,?,?,?)",
  ).bind(uid(), new Date().toISOString(), filename, type, added, skipped).run();

  await audit(DB, {
    action: "import",
    predmet: filename,
    neu: `${type}: +${added} riadkov, ${skipped} duplicít${odstraneneSedenia.length ? `, ${odstraneneSedenia.length} zmazaných (v PTminderi opravené): ${odstraneneSedenia.join("; ")}` : ""}${nahradenieZastavene ? ` — ${nahradenieZastavene}` : ""}${zamknutych ? `, ${zamknutych} odmietnutých (uzavretý mesiac)` : ""}${chybaju.length ? (vynulovane ? `, ${chybaju.length} klientom vyčerpaný balíček (v exporte už nie sú)` : `, ${chybaju.length} aktívnych klientov v súbore chýba`) : ""}`,
    actor,
  });

  return { filename, type, added, skipped, zamknute: zamknutych, chybaju, vynulovane, odstranene: odstraneneSedenia, nahradenieZastavene, bezZostatku, rozdiely };
}

// Zapíše JEDEN stĺpec. Nie celý riadok — a to je oprava skutočnej chyby.
//
// Predtým sa riadok najprv načítal, v pamäti sa mu prepísalo jedno pole a
// zapísal sa celý späť. Keď prišli dve zmeny tesne po sebe (a to sa deje: „Áno,
// duch" nastavuje naraz odpoveď aj stav klienta), obe si prečítali ten istý
// starý riadok a druhá prepísala prvú. Zmena ticho zmizla — bez chyby, bez
// stopy, len sa neuložila.
//
// Názov stĺpca sa do SQL vkladá textom, ale len z pevnej mapy nižšie; hodnota
// ide cez parameter. Kľúč mimo mapy sa zahodí ešte predtým.
/**
 * Zapíše JEDEN stĺpec klienta.
 *
 * Vracia `true` len keď D1 potvrdí zápis. Do 19. 8. 2026 vracala `void`
 * a API nad ňou odpovedalo `ok: true` vždy — aj keby D1 padla, aj pri
 * neznámom poli (to sa ticho preskočilo). Presne tvar, ktorý pravidlo
 * „ticho zlyhávajúci zápis je horší než hlasitá chyba" zakazuje. Dnes padne
 * len pri výpadku D1, ale obrazovka by vtedy ukázala „uložené" nad ničím.
 */
export async function setOverride(
  DB: D1Database,
  name: string,
  key: keyof ClientOverride,
  value: unknown,
): Promise<boolean> {
  const colMap: Record<string, string> = {
    status: "status",
    specialRate: "special_rate",
    specialRateNote: "special_rate_note",
    trainerNote: "trainer_note",
    contractSigned: "contract_signed",
    primaryTrainer: "primary_trainer",
    bitcoin: "bitcoin",
    btcZlava: "btc_zlava",
    platiZa: "plati_za",
    duch: "duch",
    zdroj: "zdroj",
    zdrojKto: "zdroj_kto",
    dohodaBalicka: "dohoda_balicka",
    narodeniny: "narodeniny",
    prvyKontakt: "prvy_kontakt",
    v6m: "v6m",
    precoNeprisiel: "preco_neprisiel",
    balicekZostatok: "balicek_zostatok",
    balicekKDatumu: "balicek_k_datumu",
  };
  const col = colMap[key as string];
  if (!col) return false;

  let v: unknown = value;
  if (col === "special_rate" || col === "contract_signed" || col === "bitcoin") v = value ? 1 : 0;
  if ((col === "status" || col === "primary_trainer") && (value === "" || value == null)) v = null;
  // Zľava je číslo 0–100; prázdno znamená „žiadna dohoda", nie nulu.
  if (col === "btc_zlava") v = value === "" || value == null ? null : Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  // „Platí za" príde z obrazovky ako pole mien; v stĺpci je jeden reťazec.
  if (col === "plati_za") v = zapisPlatiZa(value);
  // Dohoda sa ukladá len celá a platná; prázdno ju zruší.
  if (col === "dohoda_balicka") {
    const d = citajDohodu(typeof value === "string" ? value : value == null ? "" : JSON.stringify(value));
    v = d ? JSON.stringify(d) : null;
  }

  const r = await DB.prepare(
    `INSERT INTO client_overrides (name, ${col}, updated_at) VALUES (?1, ?2, ?3)
     ON CONFLICT(name) DO UPDATE SET ${col} = ?2, updated_at = ?3`,
  )
    .bind(name, v as never, new Date().toISOString())
    .run()
    .catch(() => null);
  // D1 pri zlyhaní hádže výnimku (tú chytá catch → null); `success` má typ
  // `true`, takže stačí, že výsledok existuje.
  return r !== null;
}

export async function ackAnomaly(DB: D1Database, key: string, note: string, actor = ""): Promise<void> {
  await DB.prepare(
    "INSERT INTO anomaly_ack (anomaly_key,note,acked_at,actor) VALUES (?,?,?,?) "
    + "ON CONFLICT(anomaly_key) DO UPDATE SET note=excluded.note, acked_at=excluded.acked_at, actor=excluded.actor",
  )
    .bind(key, note, new Date().toISOString(), actor)
    .run();
}

export async function unackAnomaly(DB: D1Database, key: string): Promise<void> {
  await DB.prepare("DELETE FROM anomaly_ack WHERE anomaly_key = ?").bind(key).run();
}

