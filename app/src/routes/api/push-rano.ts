import { createFileRoute } from "@tanstack/react-router";
import type { D1Database } from "@cloudflare/workers-types";

import { bindings } from "../../lib/bindings.server";
import { jeOdPlanovaca } from "../../lib/psb/cronToken.server";
import { OTVORENIE_PODLA_DRUHU, ZAVER_PODLA_DRUHU } from "../../lib/psb/temaDna";
import { preTrenera } from "../../lib/psb/registerServer";
import { JARVIS_RANO_NAOSTRO, RANO_TEREZKA_NAOSTRO, naTelefon } from "../../lib/psb/jarvisRano";
import { rannaSprava } from "../../lib/psb/jarvisRano.server";
import { tela } from "./email";
import { rannyRegister } from "../../lib/psb/rannyRegister.server";
import { posli, type Odber } from "../../lib/psb/push.server";
import { TRAINERS } from "../../lib/psb/compute";
import { smieRannaDavka } from "../../lib/psb/tichyCas";

// Ranná dávka notifikácií na telefón.
//
// Jerry, 3. 9. 2026: „keď ráno otvorím telefón ja alebo Terezka, chcem tam
// mať všetky notifikácie — pre Terezku Terezkine, pre mňa moje."
//
// PREČO JEDNA SPRÁVA A NIE DESAŤ
//
// Osem samostatných pushov ráno je osem zabzučaní a druhý deň si ich človek
// vypne. Preto ide JEDNA správa a všetko je v nej: prvých päť riadkov vidno
// na zamknutej obrazovke, zvyšok po rozbalení. Je to ten istý princíp ako
// v registri — keď svieti všetko, nesvieti nič.
//
// PREČO SA POČÍTA NA SERVERI
//
// Register dovtedy vznikal len v prehliadači. Ráno ho ale nemá kto vykresliť,
// takže sa počíta tu — z tých istých funkcií, aké používa obrazovka
// (`registerZoServera`). Keby to boli dva rôzne výpočty, telefón by hlásil
// niečo iné než appka.

const KONTAKT = "mailto:prosapiensbio@gmail.com";
/** Koľko riadkov sa vojde do tela správy, kým sa zvyšok zhrnie číslom. */
const V_SPRAVE = 5;

async function kluce(DB: D1Database) {
  const rs = await DB.prepare("SELECT key, value FROM vzas_settings WHERE key IN ('vapid_public','vapid_private')").all();
  const m: Record<string, string> = {};
  for (const r of rs.results as { key: string; value: string }[]) m[r.key] = r.value;
  return { verejny: m.vapid_public || "", sukromny: m.vapid_private || "", kontakt: KONTAKT };
}

/** Meno konta (jerry/terezka) na meno trénera, ako ho pozná register. */
const trenerKonta = (kto: string) => TRAINERS.find((t) => t.toLowerCase() === kto.trim().toLowerCase()) || "";

export const Route = createFileRoute("/api/push-rano")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { DB, KAL_CRON_TOKEN, ANTHROPIC_API_KEY } = bindings() as { DB?: D1Database; KAL_CRON_TOKEN?: string; ANTHROPIC_API_KEY?: string };
        if (!jeOdPlanovaca(request, KAL_CRON_TOKEN)) {
          return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
        }
        if (!DB) return Response.json({ ok: false, error: "no_db" }, { status: 500 });
        // Plánovač sem chodí o 6:30. Ručné `?push=1` by v noci zazvonilo rovnako,
        // preto strážca aj tu; `vynutit=1` je vedomá skúška.
        if (!smieRannaDavka() && new URL(request.url).searchParams.get("vynutit") !== "1") {
          return Response.json({ ok: true, poslane: 0, preskocene: "tichý čas — ranná dávka ide od 6:00" });
        }
        try {

        const k = await kluce(DB);
        if (!k.verejny || !k.sukromny) return Response.json({ ok: false, error: "chybaju_kluce" }, { status: 500 });

        // Odbery najprv: keď nikto nie je prihlásený, netreba počítať register
        // ani čítať 4 916 riadkov z databázy.
        const odbery = (await DB.prepare("SELECT endpoint, p256dh, auth, kto FROM push_odbery").all())
          .results as unknown as (Odber & { kto: string })[];
        if (!odbery.length) return Response.json({ ok: true, poslane: 0, dovod: "ziadne_odbery" });

        const { data, register, tema } = await rannyRegister(DB);

        const vysledky: { kto: string; poloziek: number; ok: boolean; status: number; mrtvy?: boolean }[] = [];
        const dorucene = new Set<string>();
        for (const o of odbery) {
          const trener = trenerKonta(o.kto);
          // Konto, ktoré nie je tréner (napr. spoločné „app"), dostane všetko —
          // radšej o riadok viac než ticho pri niekom, koho filter nepozná.
          const moje = preTrenera(register, data, trener || "all");
          // Pokojné ráno = žiadna správa… okrem Jerryho, ktorý si vypýtal
          // tému KAŽDÝ DEŇ. Bez tejto výnimky by mu inšpirácia prišla len
          // v dňoch, keď je aj niečo pokazené — teda presne naopak, než má
          // zmysel: čas na nakrúcanie býva vtedy, keď je pokoj.
          const jeJerry = trener === "Jerry" || !trener;
          if (!moje.length && !jeJerry) { vysledky.push({ kto: o.kto, poloziek: 0, ok: true, status: 0 }); continue; }

          // Ranná správa od Jarvisa namiesto zoznamu. Keď sa nepodarí, odíde
          // zoznam ako doteraz — ráno bez správy je horšie než ráno so starou.
          let odJarvisa = "";
          if (JARVIS_RANO_NAOSTRO && (trener === "Jerry" || (RANO_TEREZKA_NAOSTRO && trener === "Terezka")) && ANTHROPIC_API_KEY) {
            try {
              const s = await rannaSprava(DB, ANTHROPIC_API_KEY, trener, async () => ({ data, register, tema }), tela);
              odJarvisa = naTelefon(String((s.messages[0] as { text?: string })?.text || ""));
            } catch (e) { console.error("ranná správa od Jarvisa:", e); }
          }

          const riadky = moje.slice(0, V_SPRAVE).map((r) => `• ${r.title}`);
          const zvysok = moje.length - riadky.length;
          const v = await posli(o, odJarvisa ? { titulok: "Jarvis", text: odJarvisa, url: trener === "Jerry" ? "/#jarvis/rano" : "/#dashboard", znacka: "rano" } : {
            titulok: moje.length
              ? `Kokpit: ${moje.length} ${moje.length === 1 ? "vec" : moje.length < 5 ? "veci" : "vecí"} na dnes`
              : "Kokpit: dnes nič nehorí",
            // Téma ide LEN Jerrymu — hovorené videá nakrúca on. Terezke by
            // to bol riadok, s ktorým nemá čo robiť.
            text: (riadky.length ? riadky.join("\n") + (zvysok > 0 ? `\n…a ďalších ${zvysok}` : "") : "")
              + (jeJerry ? `${riadky.length ? "\n\n" : ""}🎥 Téma na dnes: ${tema.tema}\n🎬 Otvor: ${OTVORENIE_PODLA_DRUHU[tema.druh]}\n🏁 Zavri: ${ZAVER_PODLA_DRUHU[tema.druh]}` : ""),
            url: "/#dashboard",
            // Rovnaká značka = ranná správa NAHRADÍ včerajšiu, ak ju človek
            // nechal ležať. Dve rovnaké na zamknutej obrazovke nikto nečíta.
            znacka: "rano",
          }, k);
          if (v.mrtvy) await DB.prepare("DELETE FROM push_odbery WHERE endpoint = ?1").bind(o.endpoint).run();
          else await DB.prepare("UPDATE push_odbery SET posledne_ok = ?2, chyba = ?3 WHERE endpoint = ?1")
            .bind(o.endpoint, v.ok ? new Date().toISOString() : null, v.ok ? null : (v.chyba || "chyba")).run();
          // Mŕtvy odber (404/410) sa práve zmazal — bežné upratanie starého
          // telefónu, nie zlyhanie behu v Zdraví Kokpitu.
          vysledky.push({ kto: o.kto, poloziek: moje.length, ok: v.ok || v.mrtvy, status: v.status, ...(v.mrtvy ? { mrtvy: true } : {}) });
          if (v.ok) for (const r of moje) dorucene.add(r.key);
        }

        // Čo ráno odišlo, o chvíľu nesmie zazvoniť znova: `push-beh` po nočnom
        // tichu pošle všetko nové a jeho prvý beh je v zime o 7:00, pol hodiny
        // po tejto správe. Pre nikoho doručené sa nezapisuje — pôjde cez deň.
        if (dorucene.size) {
          const kedy = new Date().toISOString();
          await DB.batch([...dorucene].map((kluc) => DB.prepare("INSERT OR REPLACE INTO push_poslane (kluc, kedy) VALUES (?1, ?2)").bind(kluc, kedy)));
        }

        return Response.json({ ok: true, odberov: odbery.length, vysledky });
        } catch (e) {
          // Neosetrena vynimka tu znamena, ze Cloudflare vrati SVOJU HTML
          // stranku „This page didn't load“ — a ta pricinu uplne zakryje.
          // 3. 9. 2026 ma to stalo hodinu: `no such column: druh` vyzeralo
          // zvonku ako limit CPU. Endpoint, ktory bezi bez cloveka, musi
          // povedat, co sa mu stalo. (CLAUDE.md: nikdy nehlas len stavovy kod.)
          console.error("push-rano zlyhalo:", e);
          return Response.json({ ok: false, error: String(e).slice(0, 300) }, { status: 500 });
        }
      },
    },
  },
});
