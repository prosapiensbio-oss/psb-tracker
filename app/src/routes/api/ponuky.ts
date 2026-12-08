import { createFileRoute } from "@tanstack/react-router";

import { nacitajPlanovane, ulozPlanovane } from "../../lib/psb/planovanaPonuka.server";
import { pridajPlan } from "../../lib/psb/planovanaPonuka";
import { audit } from "../../lib/psb/audit.server";
import { bindings } from "../../lib/bindings.server";
import { currentUser, isAuthed, unauthorized } from "../../lib/psb/auth.server";
import { dnesPraha, terazPraha } from "../../lib/psb/cas";
import { KALENDAR_TRENERA, pripravCas } from "../../lib/psb/nahodTrening";
import { DLZKA_TRENINGU, menoJeCislo, platiDo, prekryva, prekryvVPonuke, smsKPonukam, stavPonuky, volneCasy } from "../../lib/psb/ponukaTerminov";
import { nacitajPonuku, obsadeneVOkne, oknoCasov, type RiadokPonuky } from "../../lib/psb/ponukaTerminov.server";
import { cisloPreBranu } from "../../lib/psb/sms";
import { verejnyOdkaz } from "../../lib/psb/verejnyOdkaz";
import { najdiSukromny, upravSukromne } from "../../lib/psb/sukromneKontakty";
import { nacitajSukromne, odklientujKontakt, ulozSukromne } from "../../lib/psb/sukromneKontakty.server";
import { zalozAleboNajdi } from "../../lib/psb/anamneza.server";

/**
 * PONUKA TERMÍNOV — Kokpit (Workspace → Ponuka termínov), 7. 10. 2026.
 *
 *   GET                       → ponuky za posledné tri týždne so stavom
 *   POST { akcia: "vytvor", klient, telefon?, typ?, casy: [{ trener, den, cas, minut }] }
 *                             → token a adresa /t/<token>
 *   POST { akcia: "zrus", token }
 *   POST { akcia: "planuj", kontakt, den, telefon?, uvodny? } → pripomienka v deň (notifikácia)
 *   POST { akcia: "zrus-plan", id }
 *
 * Klient si vyberá na verejnej stránke `routes/t.$token.tsx`.
 */
const chyba = (error: string, status = 400) => Response.json({ ok: false, error }, { status });
const novyToken = () => {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const b = crypto.getRandomValues(new Uint8Array(12));
  return [...b].map((x) => abc[x % abc.length]).join("");
};

export const Route = createFileRoute("/api/ponuky")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!(await isAuthed(request))) return unauthorized();
        const { DB } = bindings();
        if (!DB) return chyba("no_db", 500);
        const od = new Date(Date.now() - 21 * 86400000).toISOString();
        const ponuky = ((await DB.prepare("SELECT * FROM ponuky_terminov WHERE created_at >= ?1 ORDER BY created_at DESC LIMIT 60")
          .bind(od).all().catch(() => null))?.results || null) as unknown as RiadokPonuky[] | null;
        if (!ponuky) return chyba("Ponuky nemajú tabuľky (migrácia 0100).", 500);
        const origin = new URL(request.url).origin;
        const dnes = dnesPraha(), teraz = terazPraha();
        // Odišla SMS? Výpadok dopytu nesmie vyzerať ako „neodišla" — vtedy zoznam mlčí.
        const smsRiadky = ((await DB.prepare("SELECT at, payment_id FROM vzas_audit WHERE action = 'sms-ponuka' AND at >= ?1").bind(od).all().catch(() => null))?.results || null) as { at: string; payment_id: string }[] | null;
        const smsKedy = smsRiadky ? smsKPonukam(ponuky, smsRiadky.map((x) => ({ at: x.at, predmet: x.payment_id }))) : null;
        // Čísla aj ľudí, ktorí ešte nemajú profil — aby sa dali nájsť znova.
        const kontakty = ((await DB.prepare("SELECT klient, telefon FROM klient_fakturacia WHERE telefon <> ''").all().catch(() => null))?.results || []) as { klient: string; telefon: string }[];
        const von = [];
        for (const p of ponuky) {
          const n = await nacitajPonuku(DB, p.token);
          const casy = n?.casy || [];
          const o = oknoCasov(casy);
          // Výpadok dopytu nesmie vyzerať ako „všetko voľné" (obsadeneVOkne chybu púšťa von).
          const obsadene = await obsadeneVOkne(DB, o.od, o.do, p.token).catch(() => null);
          if (!obsadene) return chyba("Kalendár sa teraz nedá prečítať, skús to o chvíľu.", 503);
          const volne = volneCasy(casy, obsadene, teraz);
          von.push({
            token: p.token, klient: p.klient, telefon: p.telefon, typ: p.typ, platiDo: p.plati_do,
            vybranyId: p.vybrany_id, vybranyZaciatok: p.vybrany_zaciatok || null, vybraneAt: p.vybrane_at, zruseneAt: p.zrusene_at, kto: p.kto, createdAt: p.created_at,
            casy, volnych: volne.length, stav: stavPonuky(p, dnes, volne.length),
            url: verejnyOdkaz(`/t/${p.token}`, origin),
            smsKedy: smsKedy ? smsKedy[p.token] : undefined,
          });
        }
        const sukromne = await nacitajSukromne(DB);
        // Naplánované pripomienky (26. 11. 2026) — výpadok nesmie zhodiť ponuky, zoznam len chýba.
        const planovane = await nacitajPlanovane(DB).catch(() => null);
        return Response.json({
          ok: true, ponuky: von, sukromne, planovane,
          // Súkromný kontakt sa ukazuje so svojím číslom zo zoznamu súkromných, nie ako klient.
          kontakty: [...kontakty.filter((k) => !najdiSukromny(k.klient, sukromne)), ...sukromne.map((k) => ({ klient: k.meno, telefon: k.telefon }))],
        }, { headers: { "cache-control": "no-store" } });
      },

      POST: async ({ request }) => {
        if (!(await isAuthed(request))) return unauthorized();
        const { DB } = bindings();
        if (!DB) return chyba("no_db", 500);
        const kto = (await currentUser(request)) || "";
        const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;

        if (b.akcia === "zrus") {
          const token = String(b.token || "");
          const r = await DB.prepare("UPDATE ponuky_terminov SET zrusene_at = ?2 WHERE token = ?1 AND vybrany_id IS NULL AND zrusene_at IS NULL")
            .bind(token, new Date().toISOString()).run();
          if (!r.meta.changes) return chyba("Ponuka už je vybraná alebo zrušená.", 409);
          await audit(DB, { action: "ponuka-zrusena", predmet: token, actor: kto || undefined });
          return Response.json({ ok: true });
        }

        /**
         * SÚKROMNÝ KONTAKT (Jerry, 14. 11. 2026 — Leon Box, tréner boxu). Uloží
         * meno, číslo a aktivitu; ak bol človek doteraz vedený ako klient,
         * jeho udalosti prejdú na súkromné a samo založený balíček sa zruší.
         */
        if (b.akcia === "sukromny-kontakt") {
          const meno = String(b.meno || "").replace(/\s+/g, " ").trim().slice(0, 120);
          if (!meno) return chyba("Chýba meno.");
          const zoznam = await nacitajSukromne(DB);
          if (b.zmaz) {
            await ulozSukromne(DB, upravSukromne(zoznam, { meno, telefon: "", aktivita: "" }, true));
            await audit(DB, { action: "sukromny-kontakt-zmazany", predmet: meno, actor: kto || undefined });
            return Response.json({ ok: true });
          }
          const telefon = String(b.telefon || "").trim().slice(0, 40);
          if (telefon && !cisloPreBranu(telefon)) return chyba("Toto číslo nevyzerá ako telefón.");
          const aktivita = String(b.aktivita || "").replace(/\s+/g, " ").trim().slice(0, 60) || meno;
          const nove = upravSukromne(zoznam, { meno, telefon, aktivita });
          await ulozSukromne(DB, nove);
          const v = await odklientujKontakt(DB, { meno, telefon, aktivita }, nove);
          await audit(DB, { action: "sukromny-kontakt", predmet: meno, neu: { aktivita, ...v }, actor: kto || undefined });
          return Response.json({ ok: true, ...v });
        }

        /**
         * PRIPOMENÚŤ PONUKU V DEŇ (Jerry, 26. 11. 2026: „urob mi na to obrazovku").
         * V zvolený deň príde notifikácia s preklikom sem (`planovanaPonuka.ts`).
         */
        if (b.akcia === "planuj") {
          const plan = await nacitajPlanovane(DB);
          const trener = kto === "Terezka" ? "Terezka" : "Jerry";
          const novy = pridajPlan(plan, {
            kontakt: String(b.kontakt || ""), den: String(b.den || ""), telefon: b.telefon ? String(b.telefon) : undefined,
            uvodny: b.uvodny !== false, poznamka: b.poznamka ? String(b.poznamka) : undefined, trener, kto: kto || undefined,
          }, dnesPraha(), new Date().toISOString(), novyToken());
          if (typeof novy === "string") return chyba(novy);
          await ulozPlanovane(DB, novy);
          await audit(DB, { action: "ponuka-naplanovana", predmet: String(b.kontakt || ""), neu: { den: b.den, uvodny: b.uvodny !== false }, actor: kto || undefined });
          return Response.json({ ok: true });
        }
        if (b.akcia === "zrus-plan") {
          const id = String(b.id || "");
          const plan = await nacitajPlanovane(DB);
          if (!plan.some((p) => p.id === id)) return chyba("Pripomienka už neexistuje.", 404);
          await ulozPlanovane(DB, plan.filter((p) => p.id !== id));
          await audit(DB, { action: "ponuka-plan-zruseny", predmet: id, actor: kto || undefined });
          return Response.json({ ok: true });
        }

        if (b.akcia !== "vytvor") return chyba("neznáma akcia");
        const napisane = String(b.klient || "").replace(/\s+/g, " ").trim().slice(0, 120);
        if (!napisane) return chyba("Komu? Chýba meno.");
        if (menoJeCislo(napisane)) return chyba("Do „Komu“ patrí meno — číslo daj do políčka na telefón pod ním.");
        const telefon = String(b.telefon || "").trim().slice(0, 40) || null;
        // Súkromnému kontaktu sa termín zapíše ako súkromná udalosť, nie tréning klienta —
        // vždy pod jeho uloženým menom, aj keď bolo napísané len krstné („Leon“).
        // Úvodný, stránka pred úvodným ani anamnéza mu nevzniknú (typ je „sukromne“).
        const sukromny = najdiSukromny(napisane, await nacitajSukromne(DB));
        const klient = sukromny ? sukromny.meno : napisane;
        const typ = sukromny ? "sukromne" : b.typ === "uvodny" ? "uvodny" : "trening";
        const vstup = Array.isArray(b.casy) ? (b.casy as Record<string, unknown>[]) : [];
        if (!vstup.length) return chyba("Chýba aspoň jeden termín.");
        if (vstup.length > 40) return chyba("Priveľa termínov naraz.");

        const casy: { id: string; trener: string; zaciatok: string; koniec: string }[] = [];
        for (const x of vstup) {
          const trener = String(x.trener || "");
          if (!KALENDAR_TRENERA[trener]) return chyba(`Neznámy tréner „${trener}“.`);
          // Rozmedzie (11. 10. 2026): ponúknutý čas smie byť až 12 h, klient si
          // v ňom vyberie začiatok hodinového tréningu. Kratší než tréning nie.
          const minut = x.minut == null ? DLZKA_TRENINGU : Number(x.minut);
          if (minut < DLZKA_TRENINGU) return chyba(`Ponúknutý čas musí mať aspoň ${DLZKA_TRENINGU} minút.`);
          const c = pripravCas(String(x.den || ""), String(x.cas || ""), minut, 720);
          if (!c.ok) return chyba(c.chyba);
          casy.push({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, trener, zaciatok: c.zaciatok, koniec: c.koniec });
        }
        if (prekryvVPonuke(casy)) return chyba("Dva ponúknuté termíny sa prekrývajú.");
        const teraz = terazPraha();
        if (casy.some((c) => c.zaciatok <= teraz)) return chyba("Niektorý termín je už v minulosti.");
        // Server overí to isté, čo obrazovka: ponuka do obsadeného času nevznikne.
        const o = oknoCasov(casy);
        const obsadene = await obsadeneVOkne(DB, o.od, o.do).catch(() => null);
        if (!obsadene) return chyba("Kalendár sa teraz nedá prečítať, skús to o chvíľu.", 503);
        const zrazka = casy.find((c) => obsadene.some((x) => x.trener === c.trener && prekryva(c, x)));
        if (zrazka) return chyba(`Termín ${zrazka.zaciatok.slice(8, 10)}. ${zrazka.zaciatok.slice(5, 7)}. o ${zrazka.zaciatok.slice(11, 16)} je už v kalendári obsadený.`, 409);

        const token = novyToken();
        await DB.batch([
          DB.prepare("INSERT INTO ponuky_terminov (token, klient, telefon, typ, plati_do, kto, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)")
            .bind(token, klient, telefon, typ, platiDo(casy), kto, new Date().toISOString()),
          ...casy.map((c) => DB.prepare("INSERT INTO ponuky_terminov_casy (id, token, trener, zaciatok, koniec) VALUES (?1,?2,?3,?4,?5)")
            .bind(c.id, token, c.trener, c.zaciatok, c.koniec)),
        ]);
        await audit(DB, { action: "ponuka-vytvorena", predmet: klient, neu: { token, terminov: casy.length, platiDo: platiDo(casy) }, actor: kto || undefined });
        /**
         * ČÍSLO NOVÉHO ČLOVEKA SA NESMIE STRATIŤ S PONUKOU (Leon Box, 1. 11. 2026).
         * Stálo len pri ponuke, takže o týždeň ho nebolo kde nájsť. Uloží sa ku
         * kontaktom, ale existujúce číslo neprepíše. Ponuku to nezhodí — už stojí.
         */
        let upozornenie = "";
        /**
         * ÚVODNÝ: SPOLU S PONUKOU VZNIKNE AJ STRÁNKA PRED ÚVODNÝM (Jerry, 22. 11.
         * 2026, Leon). Klient dostane jednu SMS — vyberie termín a stránka /t/
         * ho potom pošle na /u/ (adresa, čo si vziať, cena, 3 otázky). Cena je
         * pri odkaze ako v okne udalosti: prázdna = bežná, 0 = zadarmo.
         */
        if (typ === "uvodny") {
          let cena: number | null = null;
          if (b.cena !== undefined && b.cena !== null && b.cena !== "") {
            const n = Number(b.cena);
            if (Number.isFinite(n) && n >= 0 && n <= 100000) cena = Math.round(n);
          }
          const trenerUvodu = casy[0].trener === "Terezka" ? "Terezka" : "Jerry";
          try {
            await DB.prepare(
              `INSERT INTO uvodne_odkazy (token, klient, druh, trener, kedy, cena_czk, vytvorene)
               VALUES (?1, ?2, 'pred', ?3, NULL, ?4, ?5)
               ON CONFLICT (klient, druh) DO UPDATE SET trener = excluded.trener, cena_czk = excluded.cena_czk, vytvorene = excluded.vytvorene`,
            ).bind(novyToken(), klient, trenerUvodu, cena, new Date().toISOString()).run();
            const { ANAMNEZA_KLUC } = bindings() as { ANAMNEZA_KLUC?: string };
            if (ANAMNEZA_KLUC) await zalozAleboNajdi(DB, klient, ANAMNEZA_KLUC, kto || "app").catch(() => null);
            await audit(DB, { action: "uvodny-odkaz", predmet: klient, neu: `pred úvodným · s ponukou${cena == null ? "" : ` · ${cena} Kč`}`, actor: kto || undefined });
          } catch (e) {
            upozornenie = `Ponuka je hotová, ale stránka pred úvodným nevznikla: ${String(e).slice(0, 160)}`;
          }
        }
        if (telefon && cisloPreBranu(telefon) && !sukromny) {
          await DB.prepare(
            `INSERT INTO klient_fakturacia (klient, telefon, updated_at) VALUES (?1,?2,?3)
             ON CONFLICT(klient) DO UPDATE SET telefon = excluded.telefon, updated_at = excluded.updated_at WHERE telefon = ''`,
          ).bind(klient, telefon, new Date().toISOString()).run()
            .catch((e) => { upozornenie = `Ponuka je hotová, ale číslo sa k menu neuložilo: ${String(e).slice(0, 160)}`; });
        }
        return Response.json({ ok: true, token, typ, url: verejnyOdkaz(`/t/${token}`, new URL(request.url).origin), platiDo: platiDo(casy), ...(upozornenie ? { upozornenie } : {}) });
      },
    },
  },
});
