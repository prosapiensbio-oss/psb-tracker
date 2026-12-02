import { createFileRoute } from "@tanstack/react-router";

import { audit, jeZamknuty, zamknuteMesiace } from "../../lib/psb/audit.server";
import { currentUser, isAuthed, unauthorized } from "../../lib/psb/auth.server";
import { bindings } from "../../lib/bindings.server";
import { jeOdPlanovaca } from "../../lib/psb/cronToken.server";
import { fioKluc, parseFio, smieSaNaucit, type FioRiadok } from "../../lib/psb/fio";
import { jeKategoriaPrijmu } from "../../lib/psb/kategoriePrijmov";
import { dnesPraha } from "../../lib/psb/cas";
import { chybaOdpovede, pohybyZOdpovede, urlNove, urlObdobie, zostatokNaZapis, zostatokZOdpovede, type FioOdpoved } from "../../lib/psb/fioApi";
import { poKusoch } from "../../lib/psb/vydavkySPravidlom";

// Import bankového výpisu — dvojkrokovo.
//
//   POST { akcia: "stiahni", od?, do? } → to isté, ale rovno z Fio API
//   POST { akcia: "nahlad", text }   → nič nezapíše, vráti, čo z výpisu pochopil
//   POST { akcia: "zapis", riadky }  → zapíše potvrdené riadky a naučí sa pravidlá
//   GET                              → uložené pohyby + naučené pravidlá
//
// Náhľad existuje preto, že formát výpisu sa časom mení. Keby import zapisoval
// rovno, zlý odhad stĺpcov by ticho pokazil P&L a prišlo by sa na to o mesiace
// neskôr. Takto zlý odhad nestojí nič — neuvidí sa v ňom zmysel a nepotvrdí sa.

const uid = () => crypto.randomUUID();
// Kľúč na rozpoznanie „toto už máme".
//
// Prvá voľba je ID operácie z výpisu — jediná vec, ktorá spoľahlivo odlíši dva
// rovnaké pohyby. V júni 2026 odišli tri dvojice „Jerry vyplata −1000" v ten
// istý deň; podľa dátumu, sumy a protistrany sú nerozoznateľné, takže by sa
// z každej dvojice zapísala jedna a 3 000 Kč výplat by ticho zmizlo.
//
// Bez ID (export „Vyhledané pohyby" ani textový výpis ho nemajú) sa vracia
// pôvodný kľúč. Ten duplicitné platby zlúči — preto appka odporúča výpis.
// Jedna definícia s klientom — viď fio.fioKluc (poradie duplicít bez ID).
const kluc = fioKluc;

/**
 * UŽ TO MÁME? Ten istý pohyb má z API iný kľúč než z CSV.
 *
 * Z API je kľúč `fio:<ID pohybu>`, z exportu „Pohyby na všech účtech" (ktorý
 * ID nemá) `dátum|suma|protistrana`. A protistrana sa v oboch zdrojoch volá
 * inak: CSV ju pri prevodoch vyčítalo z popisu („Jerry vyplata"), API vracia
 * číslo účtu („2323438014/3030"). Kľúč teda nesadne ani po oprave.
 *
 * Preto trojstupňovo: presný kľúč → kľúč bez ID → a nakoniec DEŇ A SUMA.
 * Posledný krok je párovanie po kusoch: keď v ten deň s tou sumou stoja
 * v databáze dva riadky, spária sa dva — nie všetky. Dve výplaty po 1 500 Kč
 * v jeden deň sú bežné a zliať ich by znamenalo stratiť jednu.
 *
 * Platí len na riadky s ID, teda z API; pre CSV sa nič nemení.
 */
type Zhoda = { kluce: Set<string>; dvojice: Map<string, number> };

const uzJeV = (e: Zhoda, r: FioRiadok): boolean => {
  if (e.kluce.has(kluc(r))) return true;
  if (!r.id) return false;
  if (e.kluce.has(kluc({ ...r, id: undefined }))) return true;
  const dvojica = `${r.datum}|${r.suma}`;
  const kolko = e.dvojice.get(dvojica) || 0;
  if (kolko <= 0) return false;
  e.dvojice.set(dvojica, kolko - 1);
  return true;
};

/** Čo už v databáze je — kľúče aj počty dvojíc deň+suma. */
async function uzZapisane(DB: import("@cloudflare/workers-types").D1Database): Promise<Zhoda> {
  const r = ((await DB.prepare("SELECT dedup_key, date, amount_czk FROM fio_transactions").all()).results || []) as
    { dedup_key: string; date: string; amount_czk: number }[];
  const dvojice = new Map<string, number>();
  for (const x of r) {
    const k = `${String(x.date).slice(0, 10)}|${x.amount_czk}`;
    dvojice.set(k, (dvojice.get(k) || 0) + 1);
  }
  return { kluce: new Set(r.map((x) => x.dedup_key)), dvojice };
}

export const Route = createFileRoute("/api/fio")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!(await isAuthed(request))) return unauthorized();
        const { DB } = bindings();
        if (!DB) return Response.json({ ok: false, pohyby: [], pravidla: [] });
        /**
         * KEDY SA NAPOSLEDY NAHRÁVALO — pre kroky uzávierky vo Workspace
         * (Jerry, 5. 10. 2026: „dátum nahratia by mohol byť pri každom — aj
         * pri Fio, pri zošite"). Banka a zošit sú v tej istej tabuľke; zošit
         * sa pozná podľa typu „hotovosť".
         */
        if (new URL(request.url).searchParams.get("nahrate") === "1") {
          const r = await DB.prepare(
            `SELECT MAX(CASE WHEN typ = 'hotovosť' THEN NULL ELSE created_at END) fio,
                    MAX(CASE WHEN typ = 'hotovosť' THEN created_at END) zosit,
                    MAX(CASE WHEN typ = 'hotovosť' THEN NULL ELSE date END) fio_do,
                    MAX(CASE WHEN typ = 'hotovosť' THEN date END) zosit_do
               FROM fio_transactions`,
          ).first<Record<string, string | null>>().catch(() => null);
          /**
           * KEDY SA NAPOSLEDY NAOZAJ SŤAHOVALO. `fio` vyššie je posledný
           * ZAPÍSANÝ riadok — noc bez nového pohybu by vyzerala ako výpadok.
           * Úspech nesie audit (nočný aj ručný beh), zlyhanie len `automaty`.
           */
          const beh = await DB.prepare(
            "SELECT at, actor FROM vzas_audit WHERE action IN ('import-banka-auto','import-banka') ORDER BY at DESC LIMIT 1",
          ).first<{ at: string; actor: string | null }>().catch(() => null);
          const nocny = await DB.prepare(
            "SELECT kedy, ok, chyba FROM automaty WHERE automat = 'fio-banka' ORDER BY kedy DESC LIMIT 1",
          ).first<{ kedy: string; ok: number; chyba: string | null }>().catch(() => null);
          return Response.json(
            {
              ok: true, ...(r || {}),
              stiahnute: beh?.at || null,
              stiahnuteKto: beh?.actor || null,
              nocnyChyba: nocny && !nocny.ok ? { kedy: nocny.kedy, chyba: nocny.chyba || "" } : null,
            },
            { headers: { "cache-control": "no-store" } },
          );
        }
        try {
          const [t, p] = await Promise.all([
            // Pri príjme aj to, čo s ním urobil krok Platby a balíčky — komu
            // je priradený, alebo že „nie je klient". Príjem sa nezaraďuje
            // kategóriou (P&L ju na kladnom riadku nečíta), ale v uzávierke
            // treba vidieť, či ho niekto vybavil (Jerry, 7. 10. 2026).
            DB.prepare(
              `SELECT f.date, f.amount_czk, f.counterparty, f.note, f.typ, f.category, f.dedup_key,
                      p.klienti, CASE WHEN n.fio_id IS NULL THEN 0 ELSE 1 END nie_klient, f.potvrdene_at, f.created_at, f.moja_poznamka
                 FROM fio_transactions f
                 LEFT JOIN (SELECT fio_id, group_concat(klient, ', ') klienti FROM platby
                             WHERE fio_id IS NOT NULL AND zrusene_at IS NULL GROUP BY fio_id) p ON p.fio_id = f.id
                 LEFT JOIN platba_nie_klient n ON n.fio_id = f.id
                ORDER BY f.date DESC LIMIT 2000`,
            ).all(),
            DB.prepare("SELECT text_pattern, category, created_at FROM vzas_rules WHERE active = 1 ORDER BY priority").all(),
          ]);
          return Response.json({
            ok: true,
            pohyby: (t.results as Record<string, unknown>[]).map((r) => ({
              datum: r.date, suma: r.amount_czk, protistrana: r.counterparty,
              poznamka: r.note, typ: r.typ, kategoria: r.category, kluc: r.dedup_key,
              mojaPoznamka: r.moja_poznamka || "",
              klienti: r.klienti || "", nieKlient: !!r.nie_klient,
              potvrdene: !!r.potvrdene_at,
              // Kedy sa pohyb zapísal — kontrola „nové pravidlo vs. staršie
              // zaradenie" (nesediSPravidlom) súdi len pohyby spred pravidla.
              vlozene: r.created_at || "",
            })),
            pravidla: (p.results as Record<string, unknown>[]).map((r) => ({ vzor: r.text_pattern, kategoria: r.category, vytvorene: r.created_at || "" })),
          });
        } catch {
          return Response.json({ ok: false, pohyby: [], pravidla: [] });
        }
      },

      POST: async ({ request }) => {
        // Plánovač (nočné sťahovanie, 14. 10. 2026) sa preukáže tokenom
        // a smie LEN akciu `auto` — nič, čo mení kategórie či pravidlá.
        const cronToken = (bindings() as { KAL_CRON_TOKEN?: string }).KAL_CRON_TOKEN || "";
        const odPlanovaca = jeOdPlanovaca(request, cronToken);
        if (!odPlanovaca && !(await isAuthed(request))) return unauthorized();
        const { DB } = bindings();
        if (!DB) return Response.json({ ok: false, error: "no_db" }, { status: 500 });
        let b: { akcia?: string; text?: string; od?: string; do?: string; riadky?: FioRiadok[]; zmeny?: { kluc: string; kategoria: string; datum?: string; poznamka?: string }[]; kluce?: string[];
          stav?: { kluc: string; kategoria: string; potvrdene: boolean }[]; rozdelene?: string[]; kluc?: string; zrus?: boolean; potvrd?: boolean; hromadnePravidlo?: boolean };
        try { b = (await request.json()) as typeof b; }
        catch { return Response.json({ ok: false, error: "bad_request" }, { status: 400 }); }
        if (odPlanovaca && b.akcia !== "auto") return unauthorized();

        /**
         * VLASTNÁ POZNÁMKA K POHYBU (8. 11. 2026). Text z banky ostáva, poznámka
         * je vedľa neho. Kategóriu ani potvrdenie nemení a dá sa dopísať aj
         * v uzavretom mesiaci: čísla sa ňou nehýbu.
         */
        if (b.akcia === "poznamka") {
          const kluc = String(b.kluc || "");
          if (!kluc) return Response.json({ ok: false, error: "Chýba pohyb." }, { status: 400 });
          const text = String(b.text ?? "").trim().slice(0, 400);
          const r = await DB.prepare("UPDATE fio_transactions SET moja_poznamka = ?2 WHERE dedup_key = ?1").bind(kluc, text || null).run();
          if (!r.meta?.changes) return Response.json({ ok: false, error: "Taký pohyb v banke nie je." }, { status: 404 });
          await audit(DB, { action: "pohyb-poznamka", predmet: kluc, neu: text || "(zmazaná)", actor: (await currentUser(request)) || undefined });
          return Response.json({ ok: true });
        }

        /**
         * AUTOMATICKÉ STIAHNUTIE POHYBOV — každú noc z plánovača (Jerry,
         * 14. 10. 2026: „postav aj automatické sťahovanie výdavkov").
         *
         * Dovtedy sa výdavky sťahovali len tlačidlom v karte Banka a Kokpit
         * ich mal 14 dní starých — október mal v P&L tržby bez nákladov. Teraz
         * sa každú noc stiahne OBDOBIE posledných 35 dní (nie „od posledného
         * stiahnutia" — to by v banke posunulo zarážku a ručnému stiahnutiu
         * by chýbali riadky) a zapíše sa všetko nové, príjmy aj výdavky.
         *
         * Kategória je z pravidiel (odhad); pohyb ostáva NEPOTVRDENÝ a čaká
         * na Jerryho v Banke, rovnako ako po ručnom stiahnutí. Pravidlá sa
         * tu NEUČIA — učí ich len človek, keď kategóriu sám zvolí. Duplicity
         * aj uzavreté mesiace stráži to isté `uzJeV` / `jeZamknuty` ako zápis.
         */
        if (b.akcia === "auto") {
          const token = ((bindings() as { FIO_TOKEN?: string }).FIO_TOKEN || "").trim();
          if (!token) return Response.json({ ok: false, chyba: "Fio token nie je nastavený." }, { status: 400 });
          const doDna = dnesPraha();
          const od = dnesPraha(new Date(Date.now() - 35 * 86400000));
          let odpoved: Response;
          try {
            odpoved = await fetch(urlObdobie(token, od, doDna), {
              headers: { "user-agent": "Kokpit/1.0 (ProSapiens Biomechanic)", accept: "application/json" },
            });
          } catch { return Response.json({ ok: false, chyba: "Na banku sa nepodarilo pripojiť." }, { status: 502 }); }
          if (!odpoved.ok) {
            const detail = await odpoved.text().catch(() => "");
            return Response.json({
              ok: false,
              chyba: `${chybaOdpovede(odpoved.status)}${detail.trim() ? ` (banka: ${detail.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim().slice(0, 300)})` : ""}`,
            }, { status: 502 });
          }
          let json: FioOdpoved;
          try { json = (await odpoved.json()) as FioOdpoved; }
          catch { return Response.json({ ok: false, chyba: "Banka vrátila odpoveď, ktorej appka nerozumie." }, { status: 502 }); }
          const pr = await DB.prepare("SELECT text_pattern, category FROM vzas_rules WHERE active = 1 ORDER BY priority").all()
            .catch(() => ({ results: [] as Record<string, unknown>[] }));
          const pravidla = (pr.results as Record<string, unknown>[])
            .map((r) => ({ vzor: String(r.text_pattern || ""), kategoria: String(r.category || "") }))
            .filter((r) => r.vzor && r.kategoria);
          const pohyby = pohybyZOdpovede(json, pravidla);
          const existujuce = await uzZapisane(DB);
          const zamky = await zamknuteMesiace(DB);
          const now = new Date().toISOString();
          const stmts = [];
          let vydavky = 0, prijmy = 0, zamknute = 0;
          /** Kto poslal peniaze — Jerry, 5. 10. 2026: „neukázalo sa mi, koho stiahlo". */
          const novePrijmy: { datum: string; suma: number; kto: string }[] = [];
          for (const r of pohyby) {
            if (jeZamknuty(zamky, r.datum)) { zamknute++; continue; }
            if (uzJeV(existujuce, r)) continue;
            const k = kluc(r);
            existujuce.kluce.add(k);
            stmts.push(
              DB.prepare(
                `INSERT OR IGNORE INTO fio_transactions (id, date, amount_czk, counterparty, note, typ, category, dedup_key, created_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)`,
              ).bind(uid(), r.datum, r.suma, r.protistrana || "", r.poznamka || "", r.typ || "", r.kategoria || "", k, now),
            );
            if (r.suma < 0) vydavky++;
            else { prijmy++; novePrijmy.push({ datum: r.datum, suma: r.suma, kto: (r.protistrana || r.poznamka || "").slice(0, 60) }); }
          }
          // Zostatok z tej istej odpovede (24. 11. 2026) — dlaždica Rezerva bez ručného kliku.
          const zostatok = zostatokNaZapis(json, doDna);
          if (zostatok) {
            stmts.push(DB.prepare("INSERT INTO vzas_settings (key,value) VALUES ('fio_zostatok',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
              .bind(JSON.stringify(zostatok)));
          }
          if (stmts.length) await DB.batch(stmts);
          await audit(DB, {
            action: "import-banka-auto",
            predmet: `${stmts.length - (zostatok ? 1 : 0)} pohybov`,
            neu: `${od} – ${doDna}: +${vydavky} výdavkov, +${prijmy} príjmov${zamknute ? `, ${zamknute} v uzavretom mesiaci preskočených` : ""}${zostatok ? `, zostatok ${zostatok.suma} Kč` : ""}`,
            actor: odPlanovaca ? "plánovač" : (await currentUser(request)) || undefined,
          });
          return Response.json({ ok: true, od, do: doDna, vydavky, prijmy, zamknute, novePrijmy });
        }

        /**
         * POHYBY ROVNO Z BANKY — bez nahrávania súboru.
         *
         * Jerry, 3. 10. 2026: „existuje nejaké API na Fio banku?" Existuje, a
         * je to lepší zdroj než export: nesie `ID pohybu`, ktorý z CSV od
         * 9/2026 zmizol a bez ktorého sa dve rovnaké platby v jeden deň zlejú
         * do jednej.
         *
         * NEZAPISUJE. Vracia to isté, čo náhľad súboru, a zapisuje sa tým
         * istým druhým krokom — kategórie sú odhad a odhad nemá tiecť do P&L
         * bez človeka. Bez dátumov sa pýta `/last/`, teda len to, čo pribudlo
         * od posledného stiahnutia.
         */
        if (b.akcia === "stiahni") {
          // Okolo vloženého tajomstva býva zalomenie riadku; banka naň odpovie
          // päťstovkou a na nič sa nedá prísť. Preto sa oreže.
          const token = ((bindings() as { FIO_TOKEN?: string }).FIO_TOKEN || "").trim();
          if (!token) {
            return Response.json({
              ok: false,
              chyba: "Fio token nie je nastavený. Vytvor ho v internetbankingu (Nastavení → API, právo „Sledování účtu\") a ulož príkazom: npx wrangler secret put FIO_TOKEN",
            }, { status: 400 });
          }
          const den = (x: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(x || "")) ? String(x) : "");
          const od = den(b.od), doDna = den(b.do);
          // Token sa do adresy dostane, ale NIKDY do odpovede ani do auditu.
          const url = od && doDna ? urlObdobie(token, od, doDna) : urlNove(token);
          let odpoved: Response;
          /**
           * S HLAVIČKAMI, INAK FIO VRACIA PÄŤSTOVKU.
           *
           * `fetch` z Workera ide bez User-Agenta a Fio na taký dotaz
           * odpovedá HTML stránkou „Chyba 500" — vyzerá to ako neplatný
           * token, ale je to ich webová vrstva, ktorá dotaz zahodí skôr,
           * než sa dostane k API.
           */
          try {
            odpoved = await fetch(url, {
              headers: { "user-agent": "Kokpit/1.0 (ProSapiens Biomechanic)", accept: "application/json" },
            });
          }
          catch { return Response.json({ ok: false, chyba: "Na banku sa nepodarilo pripojiť." }, { status: 502 }); }
          if (!odpoved.ok) {
            // Čo banka naozaj povedala. Bez toho zostane po „500" len hádanie
            // — a hláška, ktorá nič nehovorí, je horšia než žiadna.
            const detail = await odpoved.text().catch(() => "");
            return Response.json({
              ok: false,
              // Fio pri chybe vracia HTML stránku — zo značiek sa nedá čítať,
              // tak sa vyberie len text.
              chyba: `${chybaOdpovede(odpoved.status)}${detail.trim() ? ` (banka: ${detail.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim().slice(0, 300)})` : ""}`,
            }, { status: 502 });
          }

          const pr = await DB.prepare("SELECT text_pattern, category FROM vzas_rules WHERE active = 1 ORDER BY priority").all()
            .catch(() => ({ results: [] as Record<string, unknown>[] }));
          const pravidla = (pr.results as Record<string, unknown>[])
            .map((r) => ({ vzor: String(r.text_pattern || ""), kategoria: String(r.category || "") }))
            .filter((r) => r.vzor && r.kategoria);

          let json: FioOdpoved;
          try { json = (await odpoved.json()) as FioOdpoved; }
          catch { return Response.json({ ok: false, chyba: "Banka vrátila odpoveď, ktorej appka nerozumie." }, { status: 502 }); }
          const pohyby = pohybyZOdpovede(json, pravidla);

          const existujuce = await uzZapisane(DB);
          const zamky = await zamknuteMesiace(DB);
          const riadky = pohyby.map((r) => ({
            ...r,
            uzMame: uzJeV(existujuce, r),
            zamknuty: jeZamknuty(zamky, r.datum),
          }));
          const info = json?.accountStatement?.info;
          return Response.json({
            ok: true,
            riadky,
            hlavicka: {
              ucet: String(info?.accountId || ""),
              od: String(info?.dateStart || "").slice(0, 10),
              do: String(info?.dateEnd || "").slice(0, 10),
            },
            zostatok: zostatokZOdpovede(json),
            // Z API má ID každý pohyb — toto číslo je tu preto, aby bolo vidieť,
            // že sa duplicity už nemajú ako zliať.
            bezId: riadky.filter((r) => !r.id).length,
            zdroj: od && doDna ? `${od} – ${doDna}` : "od posledného stiahnutia",
          });
        }

        /**
         * LEN ZOSTATOK NA ÚČTE — pre krok „Stav hotovosti" v uzávierke.
         *
         * Jerry, 8. 10. 2026: „pri stave hotovosti by malo «prepísať účet»
         * nahradiť «stiahnuť z Fia»." Dovtedy sa číslo opisovalo
         * z internetbankingu a čakalo na najbližší import výpisu.
         *
         * Ide to cez OBDOBIE (`urlObdobie`), nie cez „od posledného
         * stiahnutia": to druhé posúva zarážku a pohyby, ktoré by si vzal
         * tento dotaz, by už v najbližšom importe neboli. Krátke okno
         * (včera–dnes) stačí — zaujíma nás `closingBalance`, teda stav ku
         * koncu obdobia, nie riadky.
         */
        if (b.akcia === "zostatok") {
          const token = ((bindings() as { FIO_TOKEN?: string }).FIO_TOKEN || "").trim();
          if (!token) return Response.json({ ok: false, chyba: "Fio token nie je nastavený." }, { status: 400 });
          const dnes = dnesPraha();
          const vcera = dnesPraha(new Date(Date.now() - 86400000));
          let odpoved: Response;
          try {
            odpoved = await fetch(urlObdobie(token, vcera, dnes), {
              headers: { "user-agent": "Kokpit/1.0 (ProSapiens Biomechanic)", accept: "application/json" },
            });
          } catch { return Response.json({ ok: false, chyba: "Na banku sa nepodarilo pripojiť." }, { status: 502 }); }
          if (!odpoved.ok) {
            const detail = await odpoved.text().catch(() => "");
            return Response.json({
              ok: false,
              chyba: `${chybaOdpovede(odpoved.status)}${detail.trim() ? ` (banka: ${detail.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200)})` : ""}`,
            }, { status: 502 });
          }
          let json: FioOdpoved;
          try { json = (await odpoved.json()) as FioOdpoved; }
          catch { return Response.json({ ok: false, chyba: "Banka vrátila odpoveď, ktorej appka nerozumie." }, { status: 502 }); }
          const suma = zostatokZOdpovede(json);
          if (suma == null) return Response.json({ ok: false, chyba: "Odpoveď banky zostatok nenesie." }, { status: 502 });
          const hodnota = { suma: Math.round(suma), datum: dnes, rucne: false };
          await DB.prepare("INSERT INTO vzas_settings (key,value) VALUES ('fio_zostatok',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
            .bind(JSON.stringify(hodnota)).run();
          await audit(DB, { action: "fio-zostatok", predmet: `${hodnota.suma} Kč`, neu: `k ${dnes}`, actor: (await currentUser(request)) || undefined });
          return Response.json({ ok: true, ...hodnota });
        }

        if (b.akcia === "nahlad") {
          const pr = await DB.prepare("SELECT text_pattern, category FROM vzas_rules WHERE active = 1 ORDER BY priority").all()
            .catch(() => ({ results: [] as Record<string, unknown>[] }));
          const pravidla = (pr.results as Record<string, unknown>[])
            .map((r) => ({ vzor: String(r.text_pattern || ""), kategoria: String(r.category || "") }))
            .filter((r) => r.vzor && r.kategoria);
          const v = parseFio(String(b.text || ""), pravidla);
          if (!v.ok) return Response.json({ ok: false, chyba: v.chyba, ukazka: v.ukazka });

          // Čo už v databáze je, nech sa v náhľade neponúka znova.
          const existujuce = await uzZapisane(DB);
          const zamky = await zamknuteMesiace(DB);
          const riadky = v.riadky.map((r) => ({
            ...r,
            uzMame: uzJeV(existujuce, r),
            zamknuty: jeZamknuty(zamky, r.datum),
          }));
          // Kontrola proti hlavičke výpisu: sedí súčet toho, čo parser prečítal,
          // s tým, čo tvrdí banka? A má súbor vôbec ID operácií?
          const prijmy = v.riadky.filter((r) => r.suma > 0).reduce((a, r) => a + r.suma, 0);
          const vydaje = v.riadky.filter((r) => r.suma < 0).reduce((a, r) => a + r.suma, 0);
          const sedi = v.kontrola
            ? Math.abs(prijmy - v.kontrola.prijmy) < 1 && Math.abs(vydaje - v.kontrola.vydaje) < 1
            : null;
          const bezId = v.riadky.filter((r) => !r.id).length;
          return Response.json({
            ok: true, riadky, hlavicka: v.hlavicka,
            kontrola: v.kontrola ? { ...v.kontrola, precitanePrijmy: prijmy, precitaneVydaje: vydaje, sedi } : null,
            bezId,
          });
        }

        if (b.akcia === "zapis") {
          const riadky = Array.isArray(b.riadky) ? b.riadky.slice(0, 2000) : [];
          if (!riadky.length) return Response.json({ ok: false, error: "no_rows" }, { status: 400 });
          const zamky = await zamknuteMesiace(DB);
          const existujuce = await uzZapisane(DB);

          const stmts = [];
          let pridane = 0, preskocene = 0, zamknute = 0;
          const now = new Date().toISOString();
          for (const r of riadky) {
            if (jeZamknuty(zamky, r.datum)) { zamknute++; continue; }
            const k = kluc(r);
            if (uzJeV(existujuce, r)) { preskocene++; continue; }
            existujuce.kluce.add(k);
            existujuce.dvojice.set(`${r.datum}|${r.suma}`, (existujuce.dvojice.get(`${r.datum}|${r.suma}`) || 0));
            stmts.push(
              DB.prepare(
                `INSERT OR IGNORE INTO fio_transactions (id, date, amount_czk, counterparty, note, typ, category, dedup_key, created_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)`,
              ).bind(uid(), r.datum, r.suma, r.protistrana || "", r.poznamka || "", r.typ || "", r.kategoria || "", k, now),
            );
            pridane++;
          }
          if (stmts.length) await DB.batch(stmts);

          // Naučené pravidlá: čo Jerry zaradil, to už appka nabudúce navrhne
          // sama. Kľúčom je protistrana — je stabilnejšia než text poznámky.
          const naucene = new Map<string, string>();
          for (const r of riadky) {
            const vzor = (r.protistrana || "").trim();
            // Z príjmu sa pravidlo neučí — pravidlá zaraďujú len výdavky.
            // Výber z bankomatu sa neučí (smieSaNaucit) — pri každom sa pýta.
            if (smieSaNaucit(vzor, r.poznamka) && r.kategoria && r.suma < 0) naucene.set(vzor.toLowerCase(), r.kategoria);
          }
          // Zlyhaný zápis pravidla sa NESMIE prehltnúť: DELETE+INSERT s tichým
          // catch znamenal, že keď DELETE prešiel a INSERT padol, naučené
          // pravidlo zmizlo — a audit ohlásil „N pravidiel" ako uložené.
          let pravidlaZlyhane = 0;
          for (const [vzor, kategoria] of naucene) {
            // Upsert cez DELETE+INSERT: tabuľka nemá unique na text_pattern a
            // každý ďalší import by pridal duplicitný riadok. Posledné
            // zaradenie vyhráva — keď Jerry preradí Adobe inam, staré pravidlo
            // nesmie ďalej hlasovať.
            //
            // Maže sa KAŽDÉ pravidlo s tým istým vzorom, nielen z importu
            // (21. 10. 2026). Pravidlá sa čítajú podľa priority a vyhráva
            // prvé; staršie „uprava“ (priorita 40) alebo „faktura“ s tým
            // istým vzorom by nové rozhodnutie z importu (50) ticho prebilo
            // a pohyb by sa nabudúce zaradil postaru. Pravidlá s iným vzorom
            // sa nemenia.
            const r = await DB.batch([
              DB.prepare("DELETE FROM vzas_rules WHERE lower(trim(text_pattern)) = ?1").bind(vzor),
              DB.prepare(
                `INSERT INTO vzas_rules (id, counterparty, merchant, text_pattern, category, priority, hit_count, active, created_by, created_at)
                 VALUES (?1, NULL, NULL, ?2, ?3, 50, 0, 1, 'import', ?4)`,
              ).bind(uid(), vzor, kategoria, now),
            ]).catch(() => null);
            if (!r) pravidlaZlyhane++;
          }

          await audit(DB, {
            action: "import-banka",
            predmet: `${pridane} pohybov`,
            neu: `+${pridane}, ${preskocene} duplicít${zamknute ? `, ${zamknute} odmietnutých (uzavretý mesiac)` : ""}, ${naucene.size - pravidlaZlyhane} pravidiel${pravidlaZlyhane ? ` (${pravidlaZlyhane} sa NEULOŽILO)` : ""}`,
            actor: await currentUser(request) || undefined,
          });
          return Response.json({ ok: true, pridane, preskocene, zamknute, pravidla: naucene.size - pravidlaZlyhane, pravidlaZlyhane });
        }

        // Úprava kategórie po zápise. Náhľad bol dôkladný, ale po zápise sa už
        // nedalo nič zmeniť — jeden nesprávny klik bol trvalý a človek sa potom
        // právom bojí zapísať čokoľvek, čo si nie je istý.
        /**
         * POTVRDENIE VÝDAVKOV — „videl som, sedí" (Jerry, 7. 10. 2026).
         * Len to, čo kategóriu má, alebo je rozdelené (split žije mimo
         * tabuľky, preto ho posiela obrazovka v `rozdelene`). Uzavretý
         * mesiac sa nemení.
         */
        if (b.akcia === "potvrd") {
          const kluce = (Array.isArray(b.kluce) ? b.kluce : []).map(String).filter(Boolean).slice(0, 2000);
          const rozdelene = new Set((Array.isArray(b.rozdelene) ? b.rozdelene : []).map(String));
          if (!kluce.length) return Response.json({ ok: false, error: "no_rows" }, { status: 400 });
          const zamky = await zamknuteMesiace(DB);
          const kto = (await currentUser(request)) || "jerry";
          const kedy = new Date().toISOString();
          // `zrus` = klik na zelenú fajku omylom; vráti riadok medzi návrhy.
          const zrus = b.zrus === true;
          /**
           * PO KÚSKOCH: D1 pustí do jedného dopytu najviac 100 viazaných
           * hodnôt, takže „Potvrdiť označené" nad stovkou riadkov padlo celé.
           * Keď spadne až neskorší kúsok, povie sa, koľko sa zapísalo — tie
           * riadky potvrdené SÚ a obrazovka ich musí načítať.
           */
          let hotovo = 0;
          let spolu = 0;
          try {
            const rs: { dedup_key: string; date: string; category: string | null }[] = [];
            for (const kus of poKusoch(kluce)) {
              const r = await DB.prepare(
                `SELECT dedup_key, date, category FROM fio_transactions WHERE dedup_key IN (${kus.map((_, i) => `?${i + 1}`).join(",")}) AND amount_czk < 0`,
              ).bind(...kus).all();
              rs.push(...((r.results || []) as { dedup_key: string; date: string; category: string | null }[]));
            }
            const ok = rs.filter((r) => !jeZamknuty(zamky, String(r.date)) && (zrus || r.category || rozdelene.has(r.dedup_key)));
            spolu = ok.length;
            for (const kus of poKusoch(ok)) {
              await DB.batch(kus.map((r) => DB.prepare(
                "UPDATE fio_transactions SET potvrdene_at = ?2, potvrdil = ?3 WHERE dedup_key = ?1",
              ).bind(r.dedup_key, zrus ? null : kedy, zrus ? null : kto)));
              hotovo += kus.length;
            }
          } catch (e) {
            const chyba = `Zapísaných ${hotovo} z ${spolu || kluce.length}, zvyšok nie: ${String(e instanceof Error ? e.message : e).slice(0, 160)}`;
            await audit(DB, { action: "banka-potvrdenie-chyba", predmet: `${hotovo} výdavkov`, neu: chyba, actor: kto }).catch(() => {});
            return Response.json({ ok: false, error: chyba, potvrdene: hotovo }, { status: 500 });
          }
          await audit(DB, {
            action: zrus ? "banka-potvrdenie-zrusene" : "banka-potvrdene",
            predmet: `${hotovo} výdavkov`,
            neu: `${zrus ? "zrušené potvrdenie" : "potvrdené"} ${hotovo} z ${kluce.length}${b.hromadnePravidlo ? " — hromadne: výdavky so známym pravidlom" : ""}`,
            actor: kto,
          });
          return Response.json({ ok: true, potvrdene: hotovo, preskocene: kluce.length - hotovo });
        }

        /**
         * KROK SPÄŤ (Jerry, 7. 10. 2026: „cmd+z alebo krok späť, keby som
         * niečo zaradil zbrklo"). Obrazovka si pred každou akciou odloží
         * pôvodný stav riadkov a tu ho vráti: kategóriu aj potvrdenie.
         * Pravidlo, ktoré sa medzitým naučilo, sa prepíše späť na pôvodnú
         * kategóriu; keď pôvodná bola prázdna, naučené pravidlo z úpravy
         * sa zmaže — zbrklý klik sa nemá zavliecť do ďalšieho mesiaca.
         */
        if (b.akcia === "obnov") {
          const stav = (Array.isArray(b.stav) ? b.stav : []).slice(0, 2000)
            .map((x) => ({ kluc: String(x.kluc || ""), kategoria: String(x.kategoria || ""), potvrdene: !!x.potvrdene }))
            .filter((x) => x.kluc);
          if (!stav.length) return Response.json({ ok: false, error: "no_rows" }, { status: 400 });
          const zamky = await zamknuteMesiace(DB);
          const kto = (await currentUser(request)) || "jerry";
          const kedy = new Date().toISOString();
          // Po kúskoch ako pri potvrdení — krok späť musí vedieť vrátiť aj
          // hromadné potvrdenie nad stovkou riadkov (limit D1).
          const rs: { dedup_key: string; date: string; category: string | null; counterparty: string | null; note: string | null }[] = [];
          for (const kus of poKusoch(stav.map((x) => x.kluc))) {
            const r = await DB.prepare(
              `SELECT dedup_key, date, category, counterparty, note FROM fio_transactions WHERE dedup_key IN (${kus.map((_, i) => `?${i + 1}`).join(",")})`,
            ).bind(...kus).all();
            rs.push(...((r.results || []) as { dedup_key: string; date: string; category: string | null; counterparty: string | null; note: string | null }[]));
          }
          const podla = new Map(rs.map((x) => [x.dedup_key, x]));
          const prikazy = [];
          let vratene = 0, zamknute = 0;
          for (const x of stav) {
            const riadok = podla.get(x.kluc);
            if (!riadok) continue;
            if (jeZamknuty(zamky, String(riadok.date))) { zamknute++; continue; }
            prikazy.push(DB.prepare("UPDATE fio_transactions SET category = ?2, potvrdene_at = ?3, potvrdil = ?4 WHERE dedup_key = ?1")
              .bind(x.kluc, x.kategoria, x.potvrdene ? kedy : null, x.potvrdene ? kto : null));
            vratene++;
            const vzor = String(riadok.counterparty || "").trim().toLowerCase();
            if ((riadok.category || "") !== x.kategoria && smieSaNaucit(vzor, riadok.note)) {
              prikazy.push(DB.prepare("DELETE FROM vzas_rules WHERE text_pattern = ?1 AND created_by = 'uprava'").bind(vzor));
              if (x.kategoria) {
                prikazy.push(DB.prepare(
                  `INSERT INTO vzas_rules (id, counterparty, merchant, text_pattern, category, priority, hit_count, active, created_by, created_at)
                   VALUES (?1, NULL, NULL, ?2, ?3, 40, 0, 1, 'uprava', ?4)`,
                ).bind(uid(), vzor, x.kategoria, kedy));
              }
            }
          }
          for (const kus of poKusoch(prikazy, 200)) await DB.batch(kus);
          await audit(DB, { action: "banka-krok-spat", predmet: `${vratene} pohybov`, neu: `vrátené ${vratene}${zamknute ? `, ${zamknute} v uzavretom mesiaci` : ""}`, actor: kto });
          return Response.json({ ok: true, vratene, zamknute });
        }

        if (b.akcia === "kategoria") {
          const zmeny = Array.isArray(b.zmeny) ? b.zmeny.slice(0, 2000) : [];
          if (!zmeny.length) return Response.json({ ok: false, error: "no_rows" }, { status: 400 });
          const zamky = await zamknuteMesiace(DB);
          const stmts = [];
          let zmenene = 0, zamknute = 0;
          // Ručné zaradenie je zároveň potvrdenie — človek sa na riadok
          // pozrel. Jarvisov blok posiela `potvrd: false`: jeho kategória je
          // návrh a ostáva s oranžovou fajkou, kým ju Jerry neodklikne.
          const potvrdil = b.potvrd === false ? null : (await currentUser(request)) || "jerry";
          const potvrdeneAt = potvrdil ? new Date().toISOString() : null;
          for (const z of zmeny) {
            const kluc = String(z.kluc || "");
            if (!kluc) continue;
            if (z.datum && jeZamknuty(zamky, String(z.datum))) { zamknute++; continue; }
            const kat = String(z.kategoria || "");
            const poznamka = z.poznamka === undefined ? null : String(z.poznamka || "").slice(0, 400);
            // `potvrd: false` (Jarvis, dopísaná poznámka) potvrdenie nemení
            // vôbec. Inak ručné zaradenie potvrdzuje; prázdna kategória ho
            // zruší — nie je čo potvrdiť.
            stmts.push(
              b.potvrd === false
                ? DB.prepare("UPDATE fio_transactions SET category = ?2, note = COALESCE(?3, note) WHERE dedup_key = ?1")
                    .bind(kluc, kat, poznamka)
                : DB.prepare("UPDATE fio_transactions SET category = ?2, note = COALESCE(?3, note), potvrdene_at = ?4, potvrdil = ?5 WHERE dedup_key = ?1")
                    .bind(kluc, kat, poznamka, kat ? potvrdeneAt : null, kat ? potvrdil : null),
            );
            zmenene++;
          }
          if (stmts.length) await DB.batch(stmts);

          // Zaradenie sa MUSÍ naučiť ako pravidlo.
          //
          // Pravidlá sa dovtedy učili len pri importe, takže keď Jerry (alebo
          // Jarvis) preradil pohyb dodatočne, appka na to pri ďalšom výpise
          // zabudla a spýtala sa znova. To je presne to, čo malo učenie
          // odstrániť — rozhodnutie, ktoré človek raz spravil, sa nemá pýtať
          // druhýkrát.
          //
          // Vzor sa berie z protistrany toho istého pohybu; tú v tele požiadavky
          // nemáme, tak sa dotiahne z databázy.
          const kluce = zmeny.map((z) => String(z.kluc || "")).filter(Boolean);
          /** Vzory, ktorých pravidlo sa nezapísalo — idú von ako chyba. */
          const pravidlaZlyhane: string[] = [];
          if (kluce.length) {
            const otazniky = kluce.map((_, i) => `?${i + 1}`).join(",");
            // Keď sa protistrany nedajú prečítať, nenaučí sa nič — a povie sa
            // to (prázdny zoznam by vyzeral ako „nebolo sa čo učiť“).
            const rs = await DB.prepare(
              `SELECT dedup_key, counterparty, note FROM fio_transactions WHERE dedup_key IN (${otazniky})`,
            ).bind(...kluce).all().catch(() => {
              if (zmeny.some((z) => z.kategoria && !jeKategoriaPrijmu(String(z.kategoria)))) pravidlaZlyhane.push("(protistrany sa nedali prečítať)");
              return { results: [] as Record<string, unknown>[] };
            });
            const podlaKluca = new Map(
              (rs.results as Record<string, unknown>[]).map((r) => [String(r.dedup_key), { protistrana: String(r.counterparty || ""), poznamka: String(r.note || "") }]),
            );
            const naucene = new Map<string, string>();
            for (const z of zmeny) {
              const kat = String(z.kategoria || "");
              const zdroj = podlaKluca.get(String(z.kluc || ""));
              const vzor = (zdroj?.protistrana || "").trim();
              // Prázdna kategória pravidlo neruší, len sa neučí — vyprázdnenie
              // je „neviem", nie „patrí nikam".
              // Kategória príjmu (loptička…) sa neučí — pravidlá sú pre výdavky.
              // Výber z bankomatu sa neučí (smieSaNaucit) — pri každom sa pýta.
              if (kat && !jeKategoriaPrijmu(kat) && smieSaNaucit(vzor, zdroj?.poznamka)) naucene.set(vzor.toLowerCase(), kat);
            }
            const kedy = new Date().toISOString();
            for (const [vzor, kategoria] of naucene) {
              // Rovnaká zásada ako pri importe: DELETE+INSERT atomicky (batch),
              // zlyhanie sa nesmie prehltnúť bez stopy.
              //
              // Ručné zaradenie človekom zmaže KAŽDÉ staršie pravidlo s tým
              // istým vzorom (21. 10. 2026) — aj „faktura“ s rovnakou
              // prioritou, ktoré by inak mohlo vyhrať poradím. Jarvisov návrh
              // (`potvrd: false`) nie je rozhodnutie človeka; ten maže len to,
              // čo mazal doteraz.
              const zmaz = b.potvrd === false
                ? DB.prepare("DELETE FROM vzas_rules WHERE text_pattern = ?1 AND created_by IN ('import','uprava')").bind(vzor)
                : DB.prepare("DELETE FROM vzas_rules WHERE lower(trim(text_pattern)) = ?1").bind(vzor);
              const ok = await DB.batch([
                zmaz,
                DB.prepare(
                  `INSERT INTO vzas_rules (id, counterparty, merchant, text_pattern, category, priority, hit_count, active, created_by, created_at)
                   VALUES (?1, NULL, NULL, ?2, ?3, 40, 0, 1, 'uprava', ?4)`,
                ).bind(uid(), vzor, kategoria, kedy),
              ]).then(() => true, () => false);
              if (!ok) pravidlaZlyhane.push(vzor);
            }
          }

          await audit(DB, {
            action: "uprava-banka",
            predmet: `${zmenene} pohybov`,
            neu: `${zmeny[0]?.kategoria || "(vyprázdnené)"}${pravidlaZlyhane.length ? ` · ${pravidlaZlyhane.length} pravidiel sa NEULOŽILO: ${pravidlaZlyhane.join(", ").slice(0, 300)}` : ""}`,
            actor: await currentUser(request) || undefined,
          });
          /**
           * Pravidlo, ktoré sa neuložilo, sa nesmie tváriť ako úspech
           * (21. 10. 2026 — dovtedy `.catch(() => null)` napriek komentáru).
           * Kategórie pohybov sú zapísané; nenaučené je len pravidlo, takže
           * ďalší výpis by sa na tú istú vec spýtal znova.
           */
          // Kategórie SÚ zapísané — odpoveď je úspech s upozornením, aby
          // obrazovky obnovili peniaze a Jarvis nehlásil, že zaradenie zlyhalo.
          if (pravidlaZlyhane.length) {
            return Response.json({
              ok: true, zmenene, zamknute, pravidlaZlyhane: pravidlaZlyhane.length,
              upozornenie: `Kategórie sa zapísali (${zmenene}), ale ${pravidlaZlyhane.length} pravidiel sa neuložilo — ďalší výpis sa na ne spýta znova. Skús zaradenie zopakovať.`,
            });
          }
          return Response.json({ ok: true, zmenene, zamknute });
        }

        return Response.json({ ok: false, error: "unknown_action" }, { status: 400 });
      },
    },
  },
});
