import { createFileRoute } from "@tanstack/react-router";
import type { D1Database } from "@cloudflare/workers-types";

import { audit } from "../../lib/psb/audit.server";
import { currentUser, isAuthed, unauthorized } from "../../lib/psb/auth.server";
import { bindings } from "../../lib/bindings.server";
import { dalsieCislo, splatnostZ, SPLATNOST_DNI, type Faktura, type PolozkaFaktury } from "../../lib/psb/vydanaFaktura";
import { fakturaDoPdf } from "../../lib/psb/fakturaPdf.server";
import { mailFaktury, mailFakturyHtml, menoPrilohy } from "../../lib/psb/mailFaktury";
import { adresyMailu } from "../../lib/psb/mime";
import { mailKlientovi, type VypisKlienta } from "../../lib/psb/mailKlientovi";
import { qrObrazok } from "../../lib/psb/fakturaHtml";
import { DODAVATEL as DOD_FA, spayd } from "../../lib/psb/vydanaFaktura";
import { rozparsujKontakty } from "../../lib/psb/kontaktyIdokladu";
import { posliMail } from "../../lib/psb/smtp.server";
import { jeMesiac, normName } from "../../lib/psb/format";
import { dnesPraha, posunDen } from "../../lib/psb/cas";
import { faktureUhradeneBalickom, fakturyNaDalsiUhradene, fakturyUhradeneRozdelenim } from "../../lib/psb/fakturaUhradena";
import { BALICKY_NA_DALSI, popisNaDalsi, prvyTreningNovehoBalicka } from "../../lib/psb/fakturaNaDalsi";
import { loadData } from "../../lib/psb/db.server";
import { deriveClients } from "../../lib/psb/compute";
import { osKlientaZoServera } from "../../lib/psb/osKlienta.server";
import { ponukaVOdkaze } from "../../lib/psb/obsahOdkazu.server";
import { terazPraha } from "../../lib/psb/cas";
import { tokenFaktury } from "../../lib/psb/fakturaOdkaz.server";
import { verejnyOdkaz } from "../../lib/psb/verejnyOdkaz";
import { polozkyDlhovMien } from "../../lib/psb/dlhyMien.server";
import { odlozOdberatela } from "../../lib/psb/odberatelOdlozenie.server";
import { kanonickyTvarKlienta } from "../../lib/psb/nahodTrening.server";
import { jePlatneIco, udajeZAres } from "../../lib/psb/ares";

/**
 * VYDANÉ FAKTÚRY.
 *
 *   GET                                   → faktúry + fakturačné údaje klientov
 *   POST { akcia: "vystav", ... }         → nová faktúra (číslo pridelí server)
 *   POST { akcia: "uprav", id, ... }      → oprava nevystavených údajov
 *   POST { akcia: "storno", id, dovod }   → stornuje; číslo v rade zostane
 *   POST { akcia: "uhradena" | "neuhradena", id }
 *   POST { akcia: "odoslana", id, komu }  → zapíše, že doklad odišiel
 *   POST { akcia: "udaje", klient, ... }  → fakturačné údaje klienta
 *
 * ČÍSLO PRIDEĽUJE SERVER, NIE OBRAZOVKA. Dve otvorené karty by inak vystavili
 * dve faktúry s tým istým číslom a rada by prestala byť radou.
 *
 * FAKTÚRA SA NEMAŽE. Chybná sa stornuje — číslo zostane obsadené a v rade
 * nevznikne diera, ktorú po roku nikto nevysvetlí.
 */

const uid = () => crypto.randomUUID();
const teraz = () => new Date().toISOString();
const kus = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const denISO = (s: unknown) => {
  const v = String(s ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && jeMesiac(v.slice(0, 7)) ? v : "";
};

/**
 * Meno klienta v tvare, aký pozná zvyšok appky.
 *
 * Tá istá pasca ako pri prepisovaní karty klienta (25. 9. 2026): zápis pod
 * iným tvarom mena sa „uloží" a nikde sa neobjaví, lebo čítanie hľadá
 * kanonický tvar z exportu.
 */
// Zoznam známych klientov, nie export PTmindera (28. 10. 2026) — viď kanonickyTvarKlienta.
const kanonickeMeno = (DB: D1Database, meno: string): Promise<string> => kanonickyTvarKlienta(DB, meno);

/**
 * Prístup do schránky. Tie isté údaje, aké Kokpit používa na čítanie dopytov
 * — heslo zadáva Jerry v Údajoch a odtiaľto sa nikam nevypisuje.
 */
async function nastaveniaMailu(DB: D1Database): Promise<{ host: string; user: string; heslo: string }> {
  const rs = await DB.prepare(
    "SELECT key, value FROM vzas_settings WHERE key IN ('mail_host','mail_user','mail_heslo')",
  ).all();
  const m: Record<string, string> = {};
  for (const r of (rs.results as { key: string; value: string }[]) || []) {
    try { m[r.key] = String(JSON.parse(r.value)); } catch { m[r.key] = r.value; }
  }
  return { host: m.mail_host || "", user: m.mail_user || "", heslo: m.mail_heslo || "" };
}

/** Riadok z databázy na doklad. Jedno miesto, nech sa PDF a obrazovka nerozídu. */
/**
 * Ďalšie položky faktúr (za iných klientov) podľa id faktúry.
 * Chýbajúca tabuľka (migrácia ešte nebežala) = žiadne položky, nie pád.
 */
async function dalsiePolozky(DB: D1Database, idFaktury?: string): Promise<Map<string, PolozkaFaktury[]>> {
  const stlpce = "faktura_id, klient, balicek_id, popis, ks, cena_czk, celkom_czk, na_doklade";
  const rs = await (idFaktury
    ? DB.prepare(`SELECT ${stlpce} FROM vydane_faktury_polozky WHERE faktura_id = ?1 ORDER BY poradie`).bind(idFaktury)
    : DB.prepare(`SELECT ${stlpce} FROM vydane_faktury_polozky ORDER BY poradie`)
  ).all().catch(() => ({ results: [] }));
  const out = new Map<string, PolozkaFaktury[]>();
  for (const r of (rs.results || []) as Record<string, string | number | null>[]) {
    const id = String(r.faktura_id);
    out.set(id, [...(out.get(id) || []), {
      klient: String(r.klient), popis: String(r.popis), ks: Number(r.ks) || 1,
      cena: Number(r.cena_czk) || 0, celkom: Number(r.celkom_czk) || 0,
      balicekId: r.balicek_id ? String(r.balicek_id) : null,
      naDoklade: Number(r.na_doklade) === 1,
    }]);
  }
  return out;
}

const naFakturu = (r: Record<string, string | number | null>, dalsie: PolozkaFaktury[] = []): Faktura => ({
  ...(dalsie.length ? { dalsie } : {}),
  cislo: String(r.cislo), klient: String(r.klient),
  vystavene: String(r.vystavene), splatnost: String(r.splatnost),
  popis: String(r.popis), ks: Number(r.ks) || 1,
  cena: Number(r.cena_czk) || 0, celkom: Number(r.celkom_czk) || 0,
  poznamka: String(r.poznamka || ""),
  stornoAt: r.storno_at ? String(r.storno_at) : null,
  uhradeneAt: r.uhradene_at ? String(r.uhradene_at) : null,
  odberatel: {
    firma: String(r.odb_firma || ""), ico: String(r.odb_ico || ""), dic: String(r.odb_dic || ""),
    ulica: String(r.odb_ulica || ""), psc: String(r.odb_psc || ""), mesto: String(r.odb_mesto || ""),
    stat: String(r.odb_stat || ""), email: String(r.odb_email || ""),
  },
});

/** Jedna faktúra aj s ďalšími položkami — pre stránku za odkazom `/v/fa…`. */
export async function fakturaPodlaId(DB: D1Database, id: string): Promise<Faktura | null> {
  const r = await DB.prepare(
    `SELECT cislo, klient, vystavene, splatnost, popis, ks, cena_czk, celkom_czk, poznamka, storno_at, uhradene_at,
            odb_firma, odb_ico, odb_dic, odb_ulica, odb_psc, odb_mesto, odb_stat, odb_email
     FROM vydane_faktury WHERE id = ?1`,
  ).bind(id).first<Record<string, string | number | null>>();
  return r ? naFakturu(r, (await dalsiePolozky(DB, id)).get(id)) : null;
}

/** Fakturačné údaje klienta; prázdne, keď ešte žiadne nemá. */
const prazdneUdaje = {
  stat: "Česká republika", firma: "", ico: "", dic: "", ulica: "", psc: "", mesto: "",
  email: "", dalsie_maily: "", telefon: "", web: "",
  os_titul: "", os_meno: "", os_priezvisko: "", os_mobil: "",
};

export const Route = createFileRoute("/api/vydane-faktury")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!(await isAuthed(request))) return unauthorized();
        const { DB } = bindings();
        if (!DB) return Response.json({ ok: false, error: "no_db" }, { status: 500 });
        try {
          const f = await DB.prepare(
            `SELECT id, cislo, klient, balicek_id, vystavene, splatnost, popis, ks, cena_czk, celkom_czk,
                    odb_firma, odb_ico, odb_dic, odb_ulica, odb_psc, odb_mesto, odb_stat, odb_email,
                    poznamka, odoslane_at, odoslane_komu, uhradene_at, platba_id, storno_at, storno_dovod, created_at,
                    na_dalsi_balicek, dalsi_nazov
             FROM vydane_faktury ORDER BY cislo DESC`,
          ).all();
          /**
           * FAKTÚRA NA ZAPLATENÝ BALÍČEK SA ZAPÍŠE AKO UHRADENÁ (23. 10. 2026,
           * Martin Vaško) — rozhoduje jedno pravidlo „zaplatený", nie klik.
           * Zapisuje sa (nie len kreslí), aby to isté videl Jarvis aj počty
           * „čaká na zaplatenie". Chyba tu zoznam faktúr nezhodí.
           */
          try {
            type R = { id: string; klient: string; balicek_id: string | null; vystavene: string; celkom_czk: number; ks: number; cena_czk: number; uhradene_at: string | null; storno_at: string | null; platba_id: string | null; na_dalsi_balicek: number };
            const riadky = (f.results || []) as unknown as R[];
            // Faktúra s položkami za iných sa uhrádza LEN rozdeleným prevodom
            // (`fakturyUhradeneRozdelenim`) — zaplatený balíček hlavného
            // klienta by inak uhradil aj diel toho druhého.
            const sPolozkami = await dalsiePolozky(DB);
            const otvoreneVsetky = riadky.filter((r) => !r.uhradene_at && !r.storno_at);
            const otvorene = otvoreneVsetky.filter((r) => r.balicek_id && !sPolozkami.has(r.id));
            const spolocne = otvoreneVsetky.filter((r) => sPolozkami.has(r.id));
            const naDalsi = otvoreneVsetky.filter((r) => r.na_dalsi_balicek && !r.balicek_id && !sPolozkami.has(r.id));
            if (otvorene.length || spolocne.length || naDalsi.length) {
              const mena = [...new Set(otvorene.map((r) => r.klient))];
              const [zive, pl] = await DB.batch([
                DB.prepare(`SELECT id FROM balicky WHERE zrusene_at IS NULL AND id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(otvorene.map((r) => r.balicek_id))),
                DB.prepare("SELECT id, klient, datum, suma_czk, fio_id, vopred FROM platby WHERE zrusene_at IS NULL"),
              ]);
              const platby = ((pl.results || []) as { id: string; klient: string; datum: string; suma_czk: number; fio_id: string | null; vopred: number | null }[])
                .map((x) => ({ id: x.id, klient: x.klient, datum: String(x.datum).slice(0, 10), suma: Number(x.suma_czk) || 0, fioId: x.fio_id, vopred: x.vopred }));
              const uhradit = [
                ...(otvorene.length ? faktureUhradeneBalickom(
                  otvorene.map((r) => ({ id: r.id, klient: r.klient, balicekId: r.balicek_id, vystavene: String(r.vystavene).slice(0, 10), celkom: Number(r.celkom_czk) || 0, uhradeneAt: r.uhradene_at, stornoAt: r.storno_at })),
                  new Set(((zive.results || []) as { id: string }[]).map((x) => x.id)),
                  await polozkyDlhovMien(DB, mena),
                  platby,
                  dnesPraha(),
                ) : []),
                ...fakturyUhradeneRozdelenim(
                  spolocne.map((r) => {
                    const diely = new Map<string, number>();
                    const pridaj = (k: string, n: number) => diely.set(k, (diely.get(k) || 0) + n);
                    pridaj(r.klient, (Number(r.ks) || 1) * (Number(r.cena_czk) || 0));
                    for (const p of sPolozkami.get(r.id) || []) pridaj(p.klient, p.celkom);
                    return { id: r.id, klient: r.klient, vystavene: String(r.vystavene), diely: [...diely].map(([klient, suma]) => ({ klient, suma })) };
                  }),
                  platby,
                ),
                ...fakturyNaDalsiUhradene(
                  naDalsi.map((r) => ({ id: r.id, klient: r.klient, vystavene: String(r.vystavene).slice(0, 10), celkom: Number(r.celkom_czk) || 0 })),
                  platby,
                  new Set(riadky.filter((r) => !r.storno_at && r.platba_id).map((r) => String(r.platba_id))),
                ),
              ];
              for (const u of uhradit) {
                await DB.prepare("UPDATE vydane_faktury SET uhradene_at = ?2, platba_id = ?3 WHERE id = ?1 AND uhradene_at IS NULL").bind(u.id, u.den, u.platbaId).run();
                await audit(DB, { action: "faktura-uhradena-auto", predmet: u.id, neu: `uhradená ${u.den} — ${sPolozkami.has(u.id) ? "rozdelený prevod sedí na všetky položky" : naDalsi.some((r) => r.id === u.id) ? "platba vopred na ďalší balíček" : "balíček zaplatený"}` });
                const r = riadky.find((x) => x.id === u.id);
                if (r) { r.uhradene_at = u.den; r.platba_id = u.platbaId; }
              }
            }
          } catch (e) {
            console.error("faktúry: automatická úhrada zlyhala", e);
          }
          const u = await DB.prepare("SELECT * FROM klient_fakturacia").all();
          /**
           * MAIL A TELEFÓN Z DOPYTU, KÝM ICH NIKTO NEPREPÍSAL.
           *
           * Jerry, 1. 10. 2026: „keď je úvodný tréning, nech vznikne jeho
           * profil rovno, aby sa doň naimportovali informácie ako meno, mail,
           * telefónne číslo." Klient ich pri dopyte vyplnil — Josef Pávek
           * 13. 9. — a Kokpit ich mal celý čas v `leads`, len o kúsok vedľa:
           * SMS hlásila „nemá v Kokpite telefón" a mail nemal kam ísť.
           *
           * NEKOPÍRUJE SA DO DATABÁZY, DOPĹŇA SA PRI ČÍTANÍ. Dve kópie toho
           * istého čísla by sa raz rozišli a nikto by nevedel, ktorá platí.
           * Takto zostáva dopyt jediným zdrojom, kým to človek v profile
           * nezapíše sám — a jeho zápis potom prebíja (dopĺňa sa len to, čo
           * je prázdne).
           *
           * FAKTÚRA SA TÝM NEMENÍ. Doklad číta `klient_fakturacia` priamo
           * (akcia „faktura"), nie tento zoznam, takže mail z dopytu sa na
           * faktúru nedostane, kým ho niekto vedome neuloží.
           *
           * Riadok NAVYŠE dostane len ten, kto má v kalendári úvodný. Dopytov
           * je štyridsaťosem a väčšina z nich klientom nikdy nebude; vyrobiť
           * im fakturačné riadky by bol zoznam cudzích ľudí vo faktúrach.
           */
          type Kontakt = { email: string; telefon: string; meno: string };
          const zDopytu = new Map<string, Kontakt>();
          /**
           * Čísla z dopytov za pol roka pre okno SMS — keď sa meno v kalendári
           * od dopytu líši („Jolona" × „Jolana", „Prochazkova" bez krstného),
           * okno ich ponúkne na potvrdenie (`navrhyCislaZDopytu`). Samo ich
           * nepriradí nikomu.
           */
          const dopyty: { meno: string; telefon: string; datum: string }[] = [];
          const odDopytov = posunDen(dnesPraha(), -183);
          for (const r of ((await DB.prepare(
            "SELECT name, email, telefon, date FROM leads WHERE (email <> '' OR telefon <> '') ORDER BY date",
          ).all().catch(() => ({ results: [] }))).results || []) as { name: string; email: string; telefon: string; date: string }[]) {
            const meno = String(r.name || "").trim();
            if (!meno) continue;
            if (r.telefon && String(r.date || "") >= odDopytov) dopyty.push({ meno, telefon: String(r.telefon), datum: String(r.date || "").slice(0, 10) });
            // Zoradené od najstaršieho, takže novší dopyt prepíše starší.
            zDopytu.set(meno.toLowerCase(), { email: String(r.email || ""), telefon: String(r.telefon || ""), meno });
          }
          const maRiadok = new Set(((u.results || []) as { klient?: string }[])
            .map((r) => String(r.klient || "").trim().toLowerCase()));
          const uvodne = ((await DB.prepare(
            `SELECT DISTINCT klient FROM kal_udalosti
              WHERE typ = 'uvodny' AND klient IS NOT NULL AND klient <> '' AND zmizla_at IS NULL`,
          ).all().catch(() => ({ results: [] }))).results || []) as { klient: string }[];

          const udaje: Record<string, unknown>[] = ((u.results || []) as Record<string, unknown>[]).map((r) => {
            const z = zDopytu.get(String(r.klient || "").trim().toLowerCase());
            if (!z) return r;
            const email = String(r.email || "") || z.email;
            const telefon = String(r.telefon || "") || z.telefon;
            return { ...r, email, telefon, zDopytu: (!String(r.email || "") && !!z.email) || (!String(r.telefon || "") && !!z.telefon) ? 1 : 0 };
          });
          for (const { klient } of uvodne) {
            const kluc = String(klient || "").trim().toLowerCase();
            if (!kluc || maRiadok.has(kluc)) continue;
            const z = zDopytu.get(kluc);
            if (!z) continue;
            maRiadok.add(kluc);
            udaje.push({ klient, email: z.email, telefon: z.telefon, zDopytu: 1 });
          }
          // Ďalšie firmy pri klientovi (migrácia 0122) — predvolená je v udaje.
          const odberatelia = ((await DB.prepare(
            "SELECT id, klient, firma, ico, dic, ulica, psc, mesto, stat, created_at FROM klient_odberatelia ORDER BY created_at",
          ).all().catch(() => ({ results: [] }))).results || []) as Record<string, unknown>[];
          // Kontakty na spárovanie — bez klienta a neodložené.
          const k = await DB.prepare(
            "SELECT id, firma, ico, dic, email, telefon, os_meno, os_priezvisko, klient, odlozene_at FROM fakturacne_kontakty ORDER BY firma",
          ).all().catch(() => ({ results: [] }));
          // Bez keše: faktúra sa číta hneď po vystavení a stará odpoveď by
          // ukázala doklad bez čísla.
          const polozky = await dalsiePolozky(DB);
          // Kedy faktúra naposledy odišla SMS — z auditu (`sms-faktura`), stĺpec netreba.
          const smsAt = new Map<string, string>();
          for (const a of ((await DB.prepare("SELECT payment_id, at FROM vzas_audit WHERE action = 'sms-faktura' ORDER BY at")
            .all().catch(() => ({ results: [] }))).results || []) as { payment_id: string | null; at: string }[]) {
            const c = /faktúra (\d{8})/.exec(a.payment_id || "")?.[1];
            if (c) smsAt.set(c, a.at);
          }
          const faktury = ((f.results || []) as Record<string, unknown>[]).map((r) => {
            const d = polozky.get(String(r.id));
            const sms = smsAt.get(String(r.cislo));
            return { ...r, ...(d ? { dalsie: d } : {}), ...(sms ? { sms_at: sms } : {}) };
          });
          return Response.json({ ok: true, faktury, udaje, odberatelia, kontakty: k.results || [], dopyty },
            { headers: { "cache-control": "no-store" } });
        } catch (e) {
          return Response.json({ ok: false, error: String(e).slice(0, 300) }, { status: 500 });
        }
      },

      POST: async ({ request }) => {
        if (!(await isAuthed(request))) return unauthorized();
        const { DB, BROWSER, ASSETS } = bindings();
        if (!DB) return Response.json({ ok: false, error: "no_db" }, { status: 500 });
        let b: Record<string, unknown>;
        try { b = (await request.json()) as Record<string, unknown>; }
        catch { return Response.json({ ok: false, error: "bad_request" }, { status: 400 }); }
        const kto = (await currentUser(request)) || "";

        try {
          // ── fakturačné údaje klienta ─────────────────────────────────
          if (b.akcia === "udaje") {
            const klient = await kanonickeMeno(DB, kus(b.klient, 120));
            if (!klient) return Response.json({ ok: false, error: "Chýba klient." }, { status: 400 });
            /**
             * ZÁPIS ZLUČUJE, NEPREPISUJE CELÝ RIADOK.
             *
             * Dovtedy sa `UPDATE SET` nastavoval zo VŠETKÝCH polí, nech ich
             * volajúci poslal alebo nie. Formulár fakturačných údajov posiela
             * všetky, takže to roky nevadilo — ale stačilo, aby niekto poslal
             * len e-mail a telefón (presne to robí „Upraviť profil" od 1. 10.
             * 2026), a klientovi by zmizla adresa, IČO, mesto aj kontaktná
             * osoba. Tichý zápis, ktorý maže viac, než sa poslalo.
             *
             * Preto sa mení LEN to, čo v požiadavke naozaj je. Prázdny reťazec
             * je stále platná hodnota — `firma: ""` pole vyčistí, chýbajúci
             * kľúč ho nechá tak. Bez toho rozdielu by sa údaj nedal zmazať.
             */
            const bolo = await DB.prepare(
              `SELECT stat, firma, ico, dic, ulica, psc, mesto, email, dalsie_maily, telefon, telefon2, web,
                      os_titul, os_meno, os_priezvisko, os_mobil FROM klient_fakturacia WHERE klient = ?`,
            ).bind(klient).first<Record<string, string | null>>().catch(() => null);
            const je = (k: string) => Object.prototype.hasOwnProperty.call(b, k);
            const stare = (k: string) => String(bolo?.[k] ?? "");
            const v = {
              stat: je("stat") ? (kus(b.stat, 60) || "Česká republika") : (stare("stat") || "Česká republika"),
              firma: je("firma") ? kus(b.firma, 160) : stare("firma"),
              ico: je("ico") ? kus(b.ico, 20) : stare("ico"),
              dic: je("dic") ? kus(b.dic, 20) : stare("dic"),
              ulica: je("ulica") ? kus(b.ulica, 120) : stare("ulica"),
              psc: je("psc") ? kus(b.psc, 20) : stare("psc"),
              mesto: je("mesto") ? kus(b.mesto, 80) : stare("mesto"),
              email: je("email") ? kus(b.email, 160).toLowerCase() : stare("email"),
              dalsie_maily: je("dalsieMaily")
                ? String(b.dalsieMaily ?? "").split(/[\n,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean).join("\n").slice(0, 400)
                : stare("dalsie_maily"),
              telefon: je("telefon") ? kus(b.telefon, 40) : stare("telefon"),
              // Druhé číslo (rodič, partner) — z okna SMS, migrácia 0097.
              telefon2: je("telefon2") ? kus(b.telefon2, 40) : stare("telefon2"),
              web: je("web") ? kus(b.web, 120) : stare("web"),
              os_titul: je("osTitul") ? kus(b.osTitul, 30) : stare("os_titul"),
              os_meno: je("osMeno") ? kus(b.osMeno, 60) : stare("os_meno"),
              os_priezvisko: je("osPriezvisko") ? kus(b.osPriezvisko, 60) : stare("os_priezvisko"),
              os_mobil: je("osMobil") ? kus(b.osMobil, 40) : stare("os_mobil"),
            };
            if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) {
              return Response.json({ ok: false, error: "E-mail nevyzerá ako e-mail." }, { status: 400 });
            }
            const odlozene = await odlozOdberatela(DB, klient, bolo, v, kto);
            if (!odlozene.ok) return Response.json(odlozene, { status: 500 });
            await DB.prepare(
              `INSERT INTO klient_fakturacia (klient, stat, firma, ico, dic, ulica, psc, mesto, email, dalsie_maily,
                 telefon, web, os_titul, os_meno, os_priezvisko, os_mobil, updated_at, telefon2)
               VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)
               ON CONFLICT(klient) DO UPDATE SET stat=?2, firma=?3, ico=?4, dic=?5, ulica=?6, psc=?7, mesto=?8,
                 email=?9, dalsie_maily=?10, telefon=?11, web=?12, os_titul=?13, os_meno=?14, os_priezvisko=?15,
                 os_mobil=?16, updated_at=?17, telefon2=?18`,
            ).bind(klient, v.stat, v.firma, v.ico, v.dic, v.ulica, v.psc, v.mesto, v.email, v.dalsie_maily,
              v.telefon, v.web, v.os_titul, v.os_meno, v.os_priezvisko, v.os_mobil, teraz(), v.telefon2).run();
            await audit(DB, { action: "fakturacne-udaje", predmet: klient, actor: kto });
            return Response.json({ ok: true, klient });
          }

          /**
           * FAKTURAČNÉ KONTAKTY — import z iDokladu a spárovanie s klientom.
           *
           * Platba z firmy patrí človeku, ktorý za ňou stojí. Appka to vie
           * až vtedy, keď dvojicu človek ↔ firma niekto povie — a povedať ju
           * vie len Jerry.
           */
          /**
           * ĎALŠIA FIRMA SA STANE PREDVOLENOU (Jerry, 20. 10. 2026). Doterajšia
           * predvolená sa odloží medzi ďalšie — nič sa nemaže. E-mail a telefón
           * klienta sa nemenia: patria človeku, nie firme.
           */
          if (b.akcia === "odberatel-predvoleny") {
            const klient = await kanonickeMeno(DB, kus(b.klient, 120));
            const alt = await DB.prepare("SELECT * FROM klient_odberatelia WHERE id = ?1 AND klient = ?2")
              .bind(kus(b.id, 40), klient).first<Record<string, string>>();
            if (!klient || !alt) return Response.json({ ok: false, error: "Taká firma pri klientovi nie je." }, { status: 404 });
            const bolo = await DB.prepare("SELECT * FROM klient_fakturacia WHERE klient = ?1").bind(klient).first<Record<string, string | null>>();
            const nove = { firma: alt.firma, ico: alt.ico, dic: alt.dic, ulica: alt.ulica, psc: alt.psc, mesto: alt.mesto, stat: alt.stat || "Česká republika" };
            const odlozene = await odlozOdberatela(DB, klient, bolo, nove, kto);
            if (!odlozene.ok) return Response.json(odlozene, { status: 500 });
            await DB.prepare(
              `INSERT INTO klient_fakturacia (klient, stat, firma, ico, dic, ulica, psc, mesto, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
               ON CONFLICT(klient) DO UPDATE SET stat=?2, firma=?3, ico=?4, dic=?5, ulica=?6, psc=?7, mesto=?8, updated_at=?9`,
            ).bind(klient, nove.stat, nove.firma, nove.ico, nove.dic, nove.ulica, nove.psc, nove.mesto, teraz()).run();
            await audit(DB, { action: "fakturacne-udaje", predmet: klient, neu: `predvolená firma: ${nove.firma} (${nove.ico})`, actor: kto });
            return Response.json({ ok: true });
          }
          if (b.akcia === "odberatel-zmaz") {
            const r = await DB.prepare("DELETE FROM klient_odberatelia WHERE id = ?1").bind(kus(b.id, 40)).run();
            await audit(DB, { action: "fakturacne-udaje", predmet: kus(b.klient, 120), neu: "ďalšia firma zmazaná", actor: kto });
            return Response.json({ ok: (r.meta?.changes || 0) > 0 });
          }

          if (b.akcia === "kontakty-import") {
            const kontakty = rozparsujKontakty(String(b.csv || ""));
            if (!kontakty.length) return Response.json({ ok: false, error: "V súbore nie sú kontakty." }, { status: 400 });
            const kedy = teraz();
            const prikazy = kontakty.map((k) => DB.prepare(
              `INSERT INTO fakturacne_kontakty (id, firma, ico, dic, email, telefon, os_meno, os_priezvisko, klient, created_at)
               VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'',?9)
               ON CONFLICT(firma, ico) DO UPDATE SET
                 dic = CASE WHEN excluded.dic <> '' THEN excluded.dic ELSE dic END,
                 email = CASE WHEN excluded.email <> '' THEN excluded.email ELSE email END,
                 telefon = CASE WHEN excluded.telefon <> '' THEN excluded.telefon ELSE telefon END`,
            ).bind(uid(), k.firma, k.ico, k.dic, k.email, k.telefon, k.osMeno, k.osPriezvisko, kedy));
            for (let i = 0; i < prikazy.length; i += 50) await DB.batch(prikazy.slice(i, i + 50));
            await audit(DB, { action: "kontakty-import", predmet: `${kontakty.length} kontaktov`, actor: kto });
            return Response.json({ ok: true, nacitanych: kontakty.length });
          }

          if (b.akcia === "kontakt-paruj") {
            const id = kus(b.id, 40);
            const klient = await kanonickeMeno(DB, kus(b.klient, 120));
            if (!id || !klient) return Response.json({ ok: false, error: "Chýba kontakt alebo klient." }, { status: 400 });
            const k = await DB.prepare("SELECT * FROM fakturacne_kontakty WHERE id = ?1").bind(id).first<Record<string, string>>();
            if (!k) return Response.json({ ok: false, error: "Taký kontakt neexistuje." }, { status: 404 });
            /**
             * JEDEN KONTAKT MÔŽE PATRIŤ VIACERÝM KLIENTOM.
             *
             * Jerry, 26. 9. 2026: „Ani/Anetka Přinosilová je naša 8-ročná
             * klientka, ktorej faktúra bola na jej mamu Lenku, a rovnako aj
             * jej 10-ročný syn Maty." Jedna platiteľka, traja klienti. Keby
             * sa pri druhom spárovaní prvé prepísalo, appka by o deťoch
             * nevedela — preto sa mená pridávajú, nie nahrádzajú.
             */
            const uz = String(k.klient || "").split(",").map((x) => x.trim()).filter(Boolean);
            const zoznam = uz.includes(klient) ? uz : [...uz, klient];
            /**
             * MAIL Z FIREMNÉHO KONTAKTU SA NEROZDÁVA.
             *
             * Kontakt „Benefit Management" mal v iDokladi mail Bohdana
             * Klimka. Keď sa cez tú istú firmu fakturovalo aj Panagiotisovi
             * Tsiolisovi, dostal Klimkov mail — a faktúra by odišla cudziemu
             * človeku. Kontakt, cez ktorý ide viac klientov, preto mail ani
             * telefón nepodáva ďalej; tie patria jednému človeku.
             */
            const viacKlientov = zoznam.length > 1;
            const mail = viacKlientov ? "" : (k.email || "").toLowerCase();
            const tel = viacKlientov ? "" : (k.telefon || "");
            await DB.batch([
              DB.prepare("UPDATE fakturacne_kontakty SET klient = ?2, odlozene_at = NULL WHERE id = ?1").bind(id, zoznam.join(", ")),
              // Údaje idú tam, odkiaľ ich berie faktúra aj párovanie platieb.
              // Existujúce polia sa neprepisujú prázdnym — kto si už niečo
              // doplnil ručne, o to párovaním nepríde.
              DB.prepare(
                `INSERT INTO klient_fakturacia (klient, stat, firma, ico, dic, ulica, psc, mesto, email, dalsie_maily,
                   telefon, web, os_titul, os_meno, os_priezvisko, os_mobil, updated_at)
                 VALUES (?1, 'Česká republika', ?2, ?3, ?4, '', '', '', ?5, '', ?6, '', '', ?7, ?8, '', ?9)
                 ON CONFLICT(klient) DO UPDATE SET
                   firma = CASE WHEN excluded.firma <> '' THEN excluded.firma ELSE firma END,
                   ico = CASE WHEN excluded.ico <> '' THEN excluded.ico ELSE ico END,
                   dic = CASE WHEN excluded.dic <> '' THEN excluded.dic ELSE dic END,
                   email = CASE WHEN klient_fakturacia.email = '' THEN excluded.email ELSE klient_fakturacia.email END,
                   telefon = CASE WHEN klient_fakturacia.telefon = '' THEN excluded.telefon ELSE klient_fakturacia.telefon END,
                   updated_at = excluded.updated_at`,
              ).bind(klient, k.firma || "", k.ico || "", k.dic || "", mail, tel,
                k.os_meno || "", k.os_priezvisko || "", teraz()),
            ]);
            await audit(DB, { action: "kontakt-sparovany", predmet: `${k.firma} → ${klient}`, actor: kto });
            return Response.json({ ok: true, klient });
          }

          /** Zrušenie jedného spárovania — omyl sa má dať vziať späť. */
          if (b.akcia === "kontakt-odparuj") {
            const id = kus(b.id, 40);
            const klient = kus(b.klient, 120);
            if (!id) return Response.json({ ok: false, error: "Chýba kontakt." }, { status: 400 });
            const k = await DB.prepare("SELECT klient FROM fakturacne_kontakty WHERE id = ?1").bind(id).first<{ klient: string }>();
            if (!k) return Response.json({ ok: false, error: "Taký kontakt neexistuje." }, { status: 404 });
            const zvysok = String(k.klient || "").split(",").map((x) => x.trim()).filter((x) => x && x !== klient);
            await DB.prepare("UPDATE fakturacne_kontakty SET klient = ?2 WHERE id = ?1").bind(id, zvysok.join(", ")).run();
            // Fakturačné údaje klienta sa NEMAŽÚ: mohol si ich medzitým
            // doplniť ručne a odpárovanie kontaktu o ne pripraviť nemá.
            return Response.json({ ok: true });
          }

          if (b.akcia === "kontakt-odloz") {
            const id = kus(b.id, 40);
            if (!id) return Response.json({ ok: false, error: "Chýba kontakt." }, { status: 400 });
            await DB.prepare("UPDATE fakturacne_kontakty SET odlozene_at = ?2 WHERE id = ?1").bind(id, teraz()).run();
            return Response.json({ ok: true });
          }

          // IČ → firma a adresa z verejného registra ARES (13. 12. 2026).
          if (b.akcia === "ares") {
            const ico = String(b.ico || "").replace(/\s/g, "");
            if (!jePlatneIco(ico)) return Response.json({ ok: false, error: "IČ nemá 8 číslic alebo nesedí jeho kontrolná číslica." });
            try {
              const r = await fetch(`https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/${ico}`, { headers: { accept: "application/json" } });
              const t = await r.text();
              let j: unknown = null;
              try { j = JSON.parse(t); } catch { /* nižšie */ }
              const u = udajeZAres(j as Parameters<typeof udajeZAres>[0]);
              if (!u) return Response.json({ ok: false, error: r.status === 404 ? `IČ ${ico} v registri ARES nie je.` : `ARES neodpovedal (${r.status}): ${t.slice(0, 200)}` });
              return Response.json({ ok: true, udaje: u });
            } catch (e) {
              return Response.json({ ok: false, error: `ARES sa nedá zavolať: ${String((e as Error)?.message || e)}` });
            }
          }

          /**
           * Čo predvyplniť na faktúru na ďalší balíček. Tá istá ponuka ako
           * stránka za odkazom a ten istý automat, ktorý balíček založí.
           */
          if (b.akcia === "navrh-na-dalsi") {
            const klient = await kanonickeMeno(DB, kus(b.klient, 120));
            if (!klient) return Response.json({ ok: false, error: "Chýba klient." }, { status: 400 });
            const data = await loadData(DB);
            const c = deriveClients(data)[klient];
            const { os, kalUdalosti, balicky } = await osKlientaZoServera(DB, data, klient);
            const ponuka = ponukaVOdkaze(klient, os, balicky, data, dnesPraha());
            const nazov = ponuka?.nazov || "";
            const faktury = ((await DB.prepare(
              "SELECT popis, cislo, klient, na_dalsi_balicek, balicek_id FROM vydane_faktury WHERE storno_at IS NULL ORDER BY vystavene DESC, cislo DESC",
            ).all()).results || []) as { popis: string; cislo: string; klient: string; na_dalsi_balicek: number; balicek_id: string | null }[];
            const moje = faktury.filter((f) => normName(f.klient) === normName(klient));
            const teraz_ = terazPraha();
            return Response.json({
              ok: true, klient, nazov, hodiny: ponuka?.hodiny ?? null, cena: ponuka?.cena ?? null,
              popis: popisNaDalsi(moje.map((f) => String(f.popis || "")), nazov),
              prvyTrening: prvyTreningNovehoBalicka(
                kalUdalosti.filter((u) => u.typ === "trening" && String(u.zaciatok).slice(0, 16) > teraz_).map((u) => String(u.zaciatok).slice(0, 16)),
                c?.packageTotal ? c.packageRemaining : 0, c?.packageValidTo,
              ),
              uzCaka: moje.find((f) => f.na_dalsi_balicek && !f.balicek_id)?.cislo ?? null,
            });
          }

          // ── nová faktúra ─────────────────────────────────────────────
          if (b.akcia === "vystav") {
            const klient = await kanonickeMeno(DB, kus(b.klient, 120));
            const popis = String(b.popis ?? "").trim().slice(0, 600);
            const cena = Math.round((Number(b.cena) || 0) * 100) / 100;
            const ks = Math.max(0.01, Math.round((Number(b.ks) || 1) * 100) / 100);
            if (!klient) return Response.json({ ok: false, error: "Chýba klient." }, { status: 400 });
            if (popis.length < 3) return Response.json({ ok: false, error: "Popis je príliš krátky." }, { status: 400 });
            if (cena <= 0) return Response.json({ ok: false, error: "Cena musí byť kladná." }, { status: 400 });

            /**
             * ĎALŠÍ KLIENTI NA TEJ ISTEJ FAKTÚRE.
             *
             * Jerry, 4. 10. 2026: „Dan a Monika platia na jednu faktúru —
             * jedna faktúra za oboch, preto je to 15 580, ale v Kokpite sa
             * zapíše každému členstvo a platba za 7 790." Každá položka nesie
             * svojho klienta; podľa nej sa platba za faktúru rozdelí.
             */
            const dalsie: PolozkaFaktury[] = [];
            for (const x of (Array.isArray(b.dalsie) ? b.dalsie : []) as Record<string, unknown>[]) {
              const kl = await kanonickeMeno(DB, kus(x.klient, 120));
              const pp = String(x.popis ?? "").trim().slice(0, 600);
              const cc = Math.round((Number(x.cena) || 0) * 100) / 100;
              const kk = Math.max(0.01, Math.round((Number(x.ks) || 1) * 100) / 100);
              if (!kl) return Response.json({ ok: false, error: "Ďalšia položka nemá klienta." }, { status: 400 });
              // Prázdny popis je voľba, nie chyba (28. 10. 2026): položka sa na
              // doklade ukáže s popisom hlavnej. Meno na doklade rozhoduje
              // LEN `naDoklade` (29. 10. 2026), predvolene nie.
              if (pp && pp.length < 3) return Response.json({ ok: false, error: `Popis položky za ${kl} je príliš krátky — napíš aspoň 3 znaky, alebo ho nechaj prázdny.` }, { status: 400 });
              if (cc <= 0) return Response.json({ ok: false, error: `Cena položky za ${kl} musí byť kladná.` }, { status: 400 });
              dalsie.push({ klient: kl, popis: pp, ks: kk, cena: cc, celkom: Math.round(kk * cc * 100) / 100, balicekId: kus(x.balicekId, 40) || null, naDoklade: x.naDoklade === true });
            }
            if (dalsie.length > 9) return Response.json({ ok: false, error: "Na jednej faktúre najviac desať položiek." }, { status: 400 });
            const celkom = Math.round((ks * cena + dalsie.reduce((n, d) => n + d.celkom, 0)) * 100) / 100;

            const vystavene = denISO(b.vystavene) || dnesPraha();
            const dni = b.splatnostDni == null ? SPLATNOST_DNI : Math.max(0, Math.min(180, Math.round(Number(b.splatnostDni) || 0)));
            const splatnost = denISO(b.splatnost) || splatnostZ(vystavene, dni);
            if (splatnost < vystavene) return Response.json({ ok: false, error: "Splatnosť je pred vystavením." }, { status: 400 });

            /**
             * Tá istá faktúra dvakrát (11. 10. 2026): Danovi Kouřilovi vznikli
             * 20261007 a 20261008 — rovnaký klient, popis aj suma, 39 sekúnd
             * po sebe. Druhé vystavenie je skoro vždy omyl (hláška o úspechu
             * nebola vidno a klik sa zopakoval); keď nie je, stačí potvrdiť.
             */
            if (!b.potvrdDuplicitu) {
              const dup = await DB.prepare(
                `SELECT cislo FROM vydane_faktury WHERE klient = ?1 AND celkom_czk = ?2 AND popis = ?3
                   AND storno_at IS NULL AND created_at >= ?4 ORDER BY created_at DESC LIMIT 1`,
              ).bind(klient, celkom, popis, new Date(Date.now() - 7 * 86400000).toISOString()).first<{ cislo: string }>();
              if (dup) {
                return Response.json({
                  ok: false, duplicita: dup.cislo,
                  error: `Rovnaká faktúra pre ${klient} na ${Math.round(celkom)} Kč už existuje — ${dup.cislo}. Druhú nevystavujem, kým to nepotvrdíš.`,
                }, { status: 409 });
              }
            }

            // Odtlačok odberateľa. Berie sa z karty klienta, keď ho volajúci
            // neposlal — ale UKLADÁ sa do faktúry, nie ako odkaz.
            const u = (await DB.prepare("SELECT * FROM klient_fakturacia WHERE klient = ?1").bind(klient).first()) as Record<string, string> | null;
            /**
             * Faktúra na inú firmu klienta (`odberatelId`, 20. 10. 2026). Polia
             * firmy sa berú z nej CELÉ — prázdne DIČ ďalšej firmy nesmie
             * doplniť DIČ predvolenej. E-mail ostáva klientov.
             */
            const alt = kus(b.odberatelId, 40)
              ? await DB.prepare("SELECT * FROM klient_odberatelia WHERE id = ?1 AND klient = ?2").bind(kus(b.odberatelId, 40), klient).first<Record<string, string>>()
              : null;
            if (kus(b.odberatelId, 40) && !alt) return Response.json({ ok: false, error: "Vybraná firma pri klientovi už nie je." }, { status: 404 });
            const zdroj = alt
              ? { ...prazdneUdaje, email: u?.email || "", firma: alt.firma, ico: alt.ico, dic: alt.dic, ulica: alt.ulica, psc: alt.psc, mesto: alt.mesto, stat: alt.stat }
              : { ...prazdneUdaje, ...(u || {}) };
            const odb = {
              firma: kus(b.odbFirma, 160) || zdroj.firma || klient,
              ico: kus(b.odbIco, 20) || zdroj.ico,
              dic: kus(b.odbDic, 20) || zdroj.dic,
              ulica: kus(b.odbUlica, 120) || zdroj.ulica,
              psc: kus(b.odbPsc, 20) || zdroj.psc,
              mesto: kus(b.odbMesto, 80) || zdroj.mesto,
              stat: kus(b.odbStat, 60) || zdroj.stat,
              email: kus(b.odbEmail, 160).toLowerCase() || zdroj.email,
            };

            // Číslo sa berie z najvyššieho v rade toho roku — vrátane
            // stornovaných. Preto sa čítajú všetky čísla, nie len živé.
            const rada = ((await DB.prepare("SELECT cislo FROM vydane_faktury").all()).results || [])
              .map((r) => String((r as { cislo: string }).cislo));
            const cislo = dalsieCislo(vystavene, rada);

            // Na ďalší balíček: len balíček z cenníka, nech z neho automat vie založiť platnosť.
            const naDalsi = kus(b.naDalsi, 60) ? BALICKY_NA_DALSI.find((s) => s.nazov === kus(b.naDalsi, 60)) : null;
            if (kus(b.naDalsi, 60) && !naDalsi) return Response.json({ ok: false, error: "Taký balíček v cenníku nie je." }, { status: 400 });
            if (naDalsi && kus(b.balicekId, 40)) return Response.json({ ok: false, error: "Faktúra je buď na hotový balíček, alebo na ďalší." }, { status: 400 });

            const id = uid();
            await DB.prepare(
              `INSERT INTO vydane_faktury (id, cislo, klient, balicek_id, vystavene, splatnost, popis, ks, cena_czk, celkom_czk,
                 odb_firma, odb_ico, odb_dic, odb_ulica, odb_psc, odb_mesto, odb_stat, odb_email, poznamka, created_at, autor,
                 na_dalsi_balicek, dalsi_nazov, dalsi_hodiny)
               VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24)`,
            ).bind(id, cislo, klient, kus(b.balicekId, 40) || null, vystavene, splatnost, popis, ks, cena,
              celkom, odb.firma, odb.ico, odb.dic, odb.ulica, odb.psc, odb.mesto,
              odb.stat, odb.email, String(b.poznamka ?? "").slice(0, 600), teraz(), kto,
              naDalsi ? 1 : 0, naDalsi?.nazov ?? null, naDalsi?.hodiny ?? null).run();
            if (dalsie.length) {
              await DB.batch(dalsie.map((d, i) => DB.prepare(
                `INSERT INTO vydane_faktury_polozky (id, faktura_id, poradie, klient, balicek_id, popis, ks, cena_czk, celkom_czk, na_doklade)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)`,
              ).bind(uid(), id, i + 1, d.klient, d.balicekId || null, d.popis, d.ks, d.cena, d.celkom, d.naDoklade ? 1 : 0)));
            }
            await audit(DB, {
              action: "faktura-vystavena",
              predmet: `${cislo} · ${[klient, ...dalsie.map((d) => d.klient)].join(" + ")}`,
              neu: `${Math.round(celkom)} Kč`, actor: kto,
            });
            return Response.json({ ok: true, id, cislo });
          }

          const id = kus(b.id, 40);
          if (!id) return Response.json({ ok: false, error: "Chýba id." }, { status: 400 });

          if (b.akcia === "uprav") {
            const popis = String(b.popis ?? "").trim().slice(0, 600);
            const cena = Math.round((Number(b.cena) || 0) * 100) / 100;
            const ks = Math.max(0.01, Math.round((Number(b.ks) || 1) * 100) / 100);
            if (popis.length < 3 || cena <= 0) return Response.json({ ok: false, error: "Popis alebo cena chýba." }, { status: 400 });
            const splatnost = denISO(b.splatnost);
            if (!splatnost) return Response.json({ ok: false, error: "Chýba splatnosť." }, { status: 400 });
            await DB.prepare(
              `UPDATE vydane_faktury SET popis=?2, ks=?3, cena_czk=?4, celkom_czk=?5, splatnost=?6, poznamka=?7,
                 odb_firma=?8, odb_ico=?9, odb_dic=?10, odb_ulica=?11, odb_psc=?12, odb_mesto=?13, odb_stat=?14, odb_email=?15
               WHERE id=?1 AND storno_at IS NULL`,
            ).bind(id, popis, ks, cena,
              // Ďalšie položky zostávajú; celkom je súčet všetkých.
              Math.round((ks * cena + ((await dalsiePolozky(DB, id)).get(id) || []).reduce((n, d) => n + d.celkom, 0)) * 100) / 100,
              splatnost, String(b.poznamka ?? "").slice(0, 600),
              kus(b.odbFirma, 160), kus(b.odbIco, 20), kus(b.odbDic, 20), kus(b.odbUlica, 120), kus(b.odbPsc, 20),
              kus(b.odbMesto, 80), kus(b.odbStat, 60), kus(b.odbEmail, 160).toLowerCase()).run();
            await audit(DB, { action: "faktura-uprava", predmet: id, actor: kto });
            return Response.json({ ok: true, id });
          }

          /**
           * DLH DOPLNENÝ NA UŽ VYSTAVENÚ FAKTÚRU (Jerry, 29. 10. 2026: „chcem,
           * aby sa ma Kokpit spýtal, či to tam chcem pridať"). Len na faktúru,
           * ktorá ešte NEODIŠLA (mail ani SMS) a nie je uhradená ani
           * stornovaná — odoslaný doklad sa už nemení, má ho klient.
           */
          if (b.akcia === "pridaj-polozky") {
            const f = await DB.prepare(
              "SELECT cislo, klient, ks, cena_czk, odoslane_at, uhradene_at, storno_at FROM vydane_faktury WHERE id = ?1",
            ).bind(id).first<{ cislo: string; klient: string; ks: number; cena_czk: number; odoslane_at: string | null; uhradene_at: string | null; storno_at: string | null }>();
            if (!f) return Response.json({ ok: false, error: "Taká faktúra neexistuje." }, { status: 404 });
            const sms = await DB.prepare("SELECT 1 FROM vzas_audit WHERE action = 'sms-faktura' AND payment_id LIKE ?1 LIMIT 1")
              .bind(`%faktúra ${f.cislo}%`).first().catch(() => null);
            if (f.odoslane_at || sms || f.uhradene_at || f.storno_at) {
              return Response.json({ ok: false, error: `Faktúra ${f.cislo} už odišla klientovi alebo je uzavretá — doplniť sa nedá. Vystav na dlh novú.` }, { status: 409 });
            }
            const nove: PolozkaFaktury[] = [];
            for (const x of (Array.isArray(b.polozky) ? b.polozky : []) as Record<string, unknown>[]) {
              const kl = await kanonickeMeno(DB, kus(x.klient, 120));
              const pp = String(x.popis ?? "").trim().slice(0, 600);
              const cc = Math.round((Number(x.cena) || 0) * 100) / 100;
              if (!kl || pp.length < 3 || cc <= 0) return Response.json({ ok: false, error: "Položka potrebuje klienta, popis a kladnú sumu." }, { status: 400 });
              nove.push({ klient: kl, popis: pp, ks: 1, cena: cc, celkom: cc, balicekId: kus(x.balicekId, 40) || null, naDoklade: false });
            }
            if (!nove.length) return Response.json({ ok: false, error: "Nič na pridanie." }, { status: 400 });
            const stare = (await dalsiePolozky(DB, id)).get(id) || [];
            if (stare.length + nove.length > 9) return Response.json({ ok: false, error: "Na jednej faktúre najviac desať položiek." }, { status: 400 });
            if (nove.some((n) => n.balicekId && stare.some((x) => x.balicekId === n.balicekId))) {
              return Response.json({ ok: false, error: "Tento dlh už na faktúre je." }, { status: 409 });
            }
            const celkom = Math.round(((Number(f.ks) || 1) * (Number(f.cena_czk) || 0) + [...stare, ...nove].reduce((n, d) => n + d.celkom, 0)) * 100) / 100;
            await DB.batch([
              ...nove.map((d, i) => DB.prepare(
                `INSERT INTO vydane_faktury_polozky (id, faktura_id, poradie, klient, balicek_id, popis, ks, cena_czk, celkom_czk, na_doklade)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,0)`,
              ).bind(uid(), id, stare.length + i + 1, d.klient, d.balicekId || null, d.popis, d.ks, d.cena, d.celkom)),
              DB.prepare("UPDATE vydane_faktury SET celkom_czk = ?2 WHERE id = ?1").bind(id, celkom),
            ]);
            await audit(DB, {
              action: "faktura-doplnena", predmet: `${f.cislo} · ${f.klient}`,
              neu: nove.map((d) => `${d.klient}: ${d.popis} ${d.celkom} Kč`).join("; "), actor: kto,
            });
            return Response.json({ ok: true, celkom });
          }

          /** Odkaz na stránku faktúry pre SMS (`/v/fa…`) a náhľad bez počítadla. */
          if (b.akcia === "odkaz") {
            const f = await DB.prepare("SELECT cislo FROM vydane_faktury WHERE id = ?1").bind(id).first<{ cislo: string }>();
            if (!f) return Response.json({ ok: false, error: "Taká faktúra neexistuje." }, { status: 404 });
            const t = await tokenFaktury(f.cislo);
            const origin = new URL(request.url).origin;
            return Response.json({ ok: true, url: verejnyOdkaz(`/v/${t}`, origin), nahlad: `${origin}/v/${t}?nahlad=1` });
          }

          if (b.akcia === "storno") {
            const dovod = kus(b.dovod, 300);
            if (!dovod) return Response.json({ ok: false, error: "Storno potrebuje dôvod — o rok už nikto nebude vedieť prečo." }, { status: 400 });
            const r = await DB.prepare("UPDATE vydane_faktury SET storno_at=?2, storno_dovod=?3 WHERE id=?1 AND storno_at IS NULL")
              .bind(id, teraz(), dovod).run();
            if (!r.meta.changes) return Response.json({ ok: false, error: "Faktúra neexistuje alebo už je stornovaná." }, { status: 400 });
            await audit(DB, { action: "faktura-storno", predmet: id, neu: dovod, actor: kto });
            return Response.json({ ok: true });
          }

          /**
           * VÝPIS HODÍN KLIENTOVI.
           *
           * Jerry, 26. 9. 2026: „s možnosťou vytvoriť z toho report a poslať
           * to klientovi na kontrolu." Ide do TELA správy, nie do prílohy —
           * klient to má prečítať a povedať, či to sedí.
           *
           * Text skladá obrazovka a človek ho pred odoslaním vidí a môže
           * prepísať; server ho neprepisuje, len pošle.
           */
          if (b.akcia === "posli-vypis") {
            const klient = kus(b.klient, 120);
            const { adresy, zle } = adresyMailu(kus(b.komu, 400));
            const komu = adresy.join(", ");
            const telo = String(b.telo || "").slice(0, 20000);
            /**
             * VÝPIS SA SÁDŽE TU, NIE V PREHLIADAČI.
             *
             * Obrazovka pošle ÚDAJE (tréningy, mesiace, platba) a text, ktorý
             * Jerry prípadne prepísal; HTML aj QR vznikajú na serveri. Keby
             * HTML chodilo z prehliadača, dalo by sa doň po ceste dopísať
             * čokoľvek — a je to správa, ktorá ide cudziemu človeku z našej
             * adresy.
             *
             * Keď `vypis` nepríde, odíde holý text ako doteraz.
             */
            const v = b.vypis as VypisKlienta | undefined;
            let html: string | undefined;
            const prilohy: { meno: string; typ: string; data: ArrayBuffer; cid?: string }[] = [];
            if (v && v.oslovenie) {
              /**
               * ZNAČKA IDE PRÍLOHOU, NIE ODKAZOM NA NÁŠ SERVER.
               *
               * Obrázok načítaný z adresy Kokpitu by povedal odosielateľovi
               * aj to, kedy si klient mail otvoril, a hlavne by ho polovica
               * čítačiek nestiahla. `cid:` prejde všade a nič sa nesťahuje.
               *
               * PNG je v `public/` naschvál: logo je SVG s `currentColor`
               * a to v maili nefunguje — svetlú verziu treba mať hotovú.
               */
              const logoCid = `logo-${crypto.randomUUID()}@prosapiens`;
              const logo = await ASSETS?.fetch(new Request(`${new URL(request.url).origin}/znacka-napis-mail.png`))
                .then((r) => (r.ok ? r.arrayBuffer() : null))
                .catch(() => null);
              if (logo) prilohy.push({ meno: "znacka.png", typ: "image/png", data: logo, cid: logoCid });

              const qrCid = v.platba ? `qr-${crypto.randomUUID()}@prosapiens` : undefined;
              if (v.platba && qrCid) {
                // Do správy pre príjemcu ide MENO klienta — podľa neho Kokpit
                // bankový príjem spáruje. Variabilný symbol by tu nemal komu
                // patriť, faktúra to nie je.
                const o = qrObrazok(spayd({
                  suma: v.platba.suma, vs: "", sprava: v.platba.sprava, prijemca: DOD_FA.meno,
                }));
                prilohy.push({ meno: "qr-platba.gif", typ: o.typ, data: o.data, cid: qrCid });
              }
              /**
               * OSOBNÁ VETA JE `uvod`, NIE `telo`.
               *
               * Po prerobení na HTML tu ako intro chodil celý textový výpis
               * (14 riadkov tabuľky pod nadpisom) — pozostatok čias, keď bol
               * mail len text. `telo` zostáva textovou podobou pre staré
               * čítačky; do HTML ide krátka veta z vlastného políčka.
               */
              html = mailKlientovi({ ...v, qrCid, logoCid: logo ? logoCid : undefined, odkaz: kus(b.uvod, 600) || undefined }).html;
            }
            if (zle.length) {
              return Response.json({ ok: false, error: `Toto nie je e-mailová adresa: ${zle.join(", ")}` }, { status: 400 });
            }
            if (!adresy.length) return Response.json({ ok: false, error: "Chýba e-mail klienta." }, { status: 400 });
            // Bez údajov na sadzbu musí prísť aspoň text; s nimi je prázdne pole len „použi predvolenú vetu".
            if (!html && telo.trim().length < 20) return Response.json({ ok: false, error: "Výpis je prázdny." }, { status: 400 });
            const n = await nastaveniaMailu(DB);
            if (!n.host || !n.user || !n.heslo) {
              return Response.json({ ok: false, error: "Schránka nie je nastavená — doplň ju v Údajoch." }, { status: 400 });
            }
            const vysledok = await posliMail(
              { host: n.host.replace(/^imap\./, "smtp."), pouzivatel: n.user, heslo: n.heslo },
              {
                od: n.user,
                odMeno: "ProSapiens Biomechanic",
                komu: adresy,
                predmet: kus(b.predmet, 200) || "Výpis hodin — ProSapiens Biomechanic",
                telo: v && v.oslovenie ? mailKlientovi({ ...v, odkaz: kus(b.uvod, 600) || undefined }).text : telo,
                html,
                prilohy: prilohy.length ? prilohy : undefined,
              },
            );
            if (!vysledok.ok) {
              await audit(DB, { action: "vypis-mail-zlyhal", predmet: `${klient} · ${komu}`, old: vysledok.chyba, actor: kto });
              return Response.json({ ok: false, error: `Mail neodišiel — ${vysledok.chyba}` }, { status: 502 });
            }
            await audit(DB, { action: "vypis-hodin-odoslany", predmet: `${klient} · ${komu}`, actor: kto });
            return Response.json({ ok: true, komu });
          }

          /**
           * ODOSLANIE MAILOM.
           *
           * Vlastná schránka `info@prosapiens.cz`, ktorú Kokpit už pozná
           * z čítania dopytov. Klientovi tým príde faktúra z adresy, na
           * ktorú vie odpovedať — a odpoveď padne Jerrymu do schránky, nie
           * do appky.
           *
           * PORADIE JE ÚMYSELNÉ: najprv PDF, potom mail, a až po úspešnom
           * odoslaní sa zapíše `odoslane_at`. Keby sa zapisovalo dopredu,
           * appka by pri spadnutom SMTP tvrdila, že doklad odišiel.
           */
          if (b.akcia === "posli-mail") {
            if (!BROWSER) return Response.json({ ok: false, error: "Prehliadač na serveri nie je zapnutý — PDF sa nemá ako vyrobiť." }, { status: 503 });
            const r = await DB.prepare(
              `SELECT cislo, klient, vystavene, splatnost, popis, ks, cena_czk, celkom_czk, poznamka, storno_at, uhradene_at,
                      odb_firma, odb_ico, odb_dic, odb_ulica, odb_psc, odb_mesto, odb_stat, odb_email
               FROM vydane_faktury WHERE id = ?1`,
            ).bind(id).first<Record<string, string | number | null>>();
            if (!r) return Response.json({ ok: false, error: "Taká faktúra neexistuje." }, { status: 404 });
            if (r.storno_at) return Response.json({ ok: false, error: "Stornovaná faktúra sa neposiela." }, { status: 400 });

            const { adresy, zle } = adresyMailu(kus(b.komu, 400) || String(r.odb_email || ""));
            const komu = adresy.join(", ");
            if (zle.length) {
              return Response.json({ ok: false, error: `Toto nie je e-mailová adresa: ${zle.join(", ")}` }, { status: 400 });
            }
            if (!adresy.length) {
              return Response.json({ ok: false, error: "Klient nemá e-mail — doplň ho vo fakturačných údajoch." }, { status: 400 });
            }

            const n = await nastaveniaMailu(DB);
            if (!n.host || !n.user || !n.heslo) {
              return Response.json({ ok: false, error: "Schránka nie je nastavená — doplň ju v Údajoch." }, { status: 400 });
            }

            const faktura = naFakturu(r, (await dalsiePolozky(DB, id)).get(id));
            const pdf = await fakturaDoPdf(BROWSER, ASSETS, faktura, new URL(request.url).origin);
            const vykanie = b.vykanie == null ? undefined : !!b.vykanie;
            const text = mailFaktury(faktura, { trener: kus(b.trener, 40) || undefined, vykanie });

            /**
             * HTML v šate výpisového mailu (Jerry, 29. 9. 2026: „nech sú
             * rovnaké"). Logo aj QR idú prílohou s `cid:` — nič sa nesťahuje
             * z nášho servera a QR je ten istý SPAYD ako na priloženom PDF,
             * takže klient zaplatí rovno z náhľadu mailu.
             */
            const logoCid = `logo-${crypto.randomUUID()}@prosapiens`;
            const logo = await ASSETS?.fetch(new Request(`${new URL(request.url).origin}/znacka-napis-mail.png`))
              .then((x) => (x.ok ? x.arrayBuffer() : null))
              .catch(() => null);
            const qrCid = `qr-${crypto.randomUUID()}@prosapiens`;
            const qr = qrObrazok(spayd({
              suma: faktura.celkom, vs: faktura.cislo,
              sprava: `Faktura ${faktura.cislo} PSB`, splatnost: faktura.splatnost, prijemca: DOD_FA.meno,
            }));
            const html = mailFakturyHtml(faktura, {
              trener: kus(b.trener, 40) || undefined, vykanie,
              uvod: kus(b.uvod, 600) || undefined,
              qrCid, logoCid: logo ? logoCid : undefined,
            });
            const vysledok = await posliMail(
              // Čítanie chodí na IMAP (993), odosielanie na SMTP — ten istý
              // stroj, iná služba. Port si vyberie klient: najprv 465, ktorý
              // Websupport pri schránke sám uvádza, potom 587.
              { host: n.host.replace(/^imap\./, "smtp."), pouzivatel: n.user, heslo: n.heslo },
              {
                od: n.user,
                odMeno: "ProSapiens Biomechanic",
                komu: adresy,
                /**
                 * SKRYTÁ KÓPIA SEBE TU BOLA A UŽ NIE JE.
                 *
                 * Držala stopu po tom, čo klientovi naozaj odišlo — SMTP sám
                 * do „Odoslané" nič nedá — a raz sa zišla: keď faktúra
                 * Martinovi Vaškovi „nedorazila", kópia by povedala, či sa
                 * zastavila u nás alebo u neho.
                 *
                 * Jerry, 28. 9. 2026: „nechcem, aby nám na info@ chodil mail,
                 * plní nám to mailovú schránku." Je to tá istá schránka, z
                 * ktorej Kokpit číta dopyty, takže každá faktúra v nej ležala
                 * navyše. Stopa zostáva v appke: `odoslane_at`,
                 * `odoslane_komu` a záznam v `vzas_audit` (kto, kedy, na aké
                 * adresy). Čo sa z nej už nedozvieme, je samotné telo správy —
                 * to sa dá zložiť znova z faktúry, lebo text skladá appka.
                 */
                predmet: String(b.predmet || text.predmet).slice(0, 200),
                telo: String(b.telo || text.telo).slice(0, 5000),
                html,
                prilohy: [
                  ...(logo ? [{ meno: "znacka.png", typ: "image/png", data: logo, cid: logoCid }] : []),
                  { meno: "qr-platba.gif", typ: qr.typ, data: qr.data, cid: qrCid },
                  { meno: menoPrilohy(String(r.cislo)), typ: "application/pdf", data: pdf },
                ],
              },
            );
            if (!vysledok.ok) {
              await audit(DB, { action: "faktura-mail-zlyhal", predmet: `${r.cislo} · ${komu}`, old: vysledok.chyba, actor: kto });
              return Response.json({ ok: false, error: `Mail neodišiel — ${vysledok.chyba}` }, { status: 502 });
            }
            await DB.prepare("UPDATE vydane_faktury SET odoslane_at = ?2, odoslane_komu = ?3 WHERE id = ?1")
              .bind(id, teraz(), komu).run();
            await audit(DB, { action: "faktura-odoslana-mailom", predmet: `${r.cislo} · ${komu}`, actor: kto });
            return Response.json({ ok: true, komu });
          }

          /**
           * PDF NA SERVERI. Vráti hotový doklad ako súbor — rovnaký, aký
           * vyjde z tlače, lebo ho sádže tá istá šablóna. Kvôli prílohe
           * mailu; obrazovka si zatiaľ tlačí sama.
           */
          if (b.akcia === "pdf") {
            if (!BROWSER) return Response.json({ ok: false, error: "Prehliadač na serveri nie je zapnutý." }, { status: 503 });
            const r = await DB.prepare(
              `SELECT cislo, klient, vystavene, splatnost, popis, ks, cena_czk, celkom_czk, poznamka, storno_at, uhradene_at,
                      odb_firma, odb_ico, odb_dic, odb_ulica, odb_psc, odb_mesto, odb_stat, odb_email
               FROM vydane_faktury WHERE id = ?1`,
            ).bind(kus(b.id, 40)).first<Record<string, string | number | null>>();
            if (!r) return Response.json({ ok: false, error: "Taká faktúra neexistuje." }, { status: 404 });
            const pdfId = kus(b.id, 40);
            const pdf = await fakturaDoPdf(BROWSER, ASSETS, naFakturu(r, (await dalsiePolozky(DB, pdfId)).get(pdfId)), new URL(request.url).origin);
            return new Response(pdf, {
              headers: {
                "content-type": "application/pdf",
                "content-disposition": `inline; filename="Faktura ${r.cislo}.pdf"`,
                "cache-control": "no-store",
              },
            });
          }

          /**
           * ZMAZANIE. Jerry, 26. 9. 2026: „tu potrebujem aj možnosť iba
           * vymazať a odstrániť faktúru."
           *
           * Storno zostáva pre doklad, ktorý už niekomu odišiel — tam sa má
           * vedieť, že existoval a prečo padol. Mazanie je pre skúšobné
           * a omylom založené faktúry, ktoré nikam nešli; nechať ich navždy
           * v knihe je horšie než diera v číslovaní.
           *
           * Čo z nej zostane: riadok v audite s číslom, klientom a sumou.
           * Zmazanie POSLEDNEJ faktúry v rade uvoľní jej číslo — nasledujúca
           * ho dostane znova, takže po skúške nezostane preskočené číslo.
           */
          if (b.akcia === "zmaz") {
            const f = await DB.prepare(
              "SELECT cislo, klient, celkom_czk, odoslane_at FROM vydane_faktury WHERE id = ?1",
            ).bind(id).first<{ cislo: string; klient: string; celkom_czk: number; odoslane_at: string | null }>();
            if (!f) return Response.json({ ok: false, error: "Taká faktúra neexistuje." }, { status: 404 });
            // Jedna transakcia: faktúra bez položiek ani položky bez faktúry nesmú ostať.
            await DB.batch([
              DB.prepare("DELETE FROM vydane_faktury_polozky WHERE faktura_id = ?1").bind(id),
              DB.prepare("DELETE FROM vydane_faktury WHERE id = ?1").bind(id),
            ]);
            await audit(DB, {
              action: "faktura-zmazana",
              predmet: `${f.cislo} · ${f.klient}`,
              old: `${Math.round(f.celkom_czk)} Kč${f.odoslane_at ? ` · odoslaná ${f.odoslane_at.slice(0, 10)}` : ""}`,
              actor: kto,
            });
            return Response.json({ ok: true, cislo: f.cislo });
          }

          if (b.akcia === "uhradena" || b.akcia === "neuhradena") {
            // Deň úhrady je pražský deň, nie UTC (21. 10. 2026) — medzi
            // polnocou a 1:00/2:00 by `toISOString` dal včerajšok.
            await DB.prepare("UPDATE vydane_faktury SET uhradene_at=?2, platba_id=?3 WHERE id=?1")
              .bind(id, b.akcia === "uhradena" ? (denISO(b.den) || dnesPraha()) : null,
                b.akcia === "uhradena" ? (kus(b.platbaId, 40) || null) : null).run();
            await audit(DB, { action: `faktura-${b.akcia}`, predmet: id, actor: kto });
            return Response.json({ ok: true });
          }

          if (b.akcia === "odoslana") {
            await DB.prepare("UPDATE vydane_faktury SET odoslane_at=?2, odoslane_komu=?3 WHERE id=?1")
              .bind(id, teraz(), kus(b.komu, 160)).run();
            await audit(DB, { action: "faktura-odoslana", predmet: id, neu: kus(b.komu, 160), actor: kto });
            return Response.json({ ok: true });
          }

          return Response.json({ ok: false, error: "Neznáma akcia." }, { status: 400 });
        } catch (e) {
          return Response.json({ ok: false, error: String(e).slice(0, 300) }, { status: 500 });
        }
      },
    },
  },
});
