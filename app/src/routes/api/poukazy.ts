import { createFileRoute } from "@tanstack/react-router";
import { audit } from "../../lib/psb/audit.server";
import { currentUser, isAuthed, unauthorized } from "../../lib/psb/auth.server";
import { bindings } from "../../lib/bindings.server";
import { dnesPraha } from "../../lib/psb/cas";
import { normName } from "../../lib/psb/format";
import { CENNIK, koniecPlatnosti } from "../../lib/psb/cennik";
import { NAZOV_UVODNEHO } from "../../lib/psb/workspaceKroky";
import { CENA_UVODNEHO } from "../../lib/psb/sedeniaZKalendara";
import {
  dalsieCislo, klientPoukazu, NA_SUMU, NAZOV_SPOSOBU, platiHned, platnostPoukazu, popisPoukazu, SPOSOBY_POUKAZU, type Poukaz, type SposobPoukazu,
} from "../../lib/psb/poukazy";
import { nacitajPoukazy, nacitajPoukazyZoznam, ulozPoukazy } from "../../lib/psb/poukazy.server";

/**
 * POUKAZY — predaj, uplatnenie, prepadnutie (návrh A, 13. 12. 2026).
 *
 *   GET                                         → { poukazy } so stavom
 *   POST { akcia: "predaj", kupujuci, naCo, cena, sposob, faktura?, predane?, poznamka? }
 *   POST { akcia: "uplatni", cislo, klient, od? }
 *   POST { akcia: "prepadol", cislo }
 *   POST { akcia: "zrus", cislo }               → len bez platby z banky a neuplatnený
 *
 * Platba z banky sa poukazu priraďuje cez `/api/platby` (klient `Poukaz P-…`).
 */
const uid = () => crypto.randomUUID();
const teraz = () => new Date().toISOString();
const den = (s: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) ? String(s) : "");
const chyba = (error: string, status = 400) => Response.json({ ok: false, error }, { status });

export const Route = createFileRoute("/api/poukazy")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!(await isAuthed(request))) return unauthorized();
        const { DB } = bindings();
        if (!DB) return chyba("no_db", 500);
        return Response.json({ ok: true, poukazy: await nacitajPoukazy(DB) }, { headers: { "cache-control": "no-store" } });
      },
      POST: async ({ request }) => {
        if (!(await isAuthed(request))) return unauthorized();
        const { DB } = bindings();
        if (!DB) return chyba("no_db", 500);
        const kto = (await currentUser(request)) || "";
        const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const zoznam = await nacitajPoukazyZoznam(DB);
        const najdi = () => zoznam.find((p) => p.cislo === String(b.cislo || "").trim().toUpperCase());

        try {
          if (b.akcia === "predaj") {
            const kupujuci = String(b.kupujuci || "").trim();
            const naCo = String(b.naCo || "").trim();
            const sposob = String(b.sposob || "") as SposobPoukazu;
            const predane = den(b.predane) || dnesPraha();
            if (kupujuci.length < 3) return chyba("Chýba, kto poukaz kúpil.");
            if (!SPOSOBY_POUKAZU.includes(sposob)) return chyba("Chýba spôsob platby.");
            const sablona = naCo === NAZOV_UVODNEHO ? { nazov: NAZOV_UVODNEHO, hodiny: 1, cena: CENA_UVODNEHO } : CENNIK.find((s) => s.nazov === naCo);
            if (naCo !== NA_SUMU && !sablona) return chyba("Na čo je poukaz? Vyber balíček z cenníka alebo sumu.");
            const cena = Math.round(Number(b.cena) || sablona?.cena || 0);
            if (cena <= 0) return chyba("Cena musí byť kladná.");
            const poukaz: Poukaz = {
              cislo: dalsieCislo(zoznam, predane), kupujuci, naCo, hodiny: sablona?.hodiny ?? null, cena, sposob,
              ...(sposob === "faktura" && String(b.faktura || "").trim() ? { faktura: String(b.faktura).trim().slice(0, 30) } : {}),
              predane, platiDo: platnostPoukazu(predane),
              ...(String(b.poznamka || "").trim() ? { poznamka: String(b.poznamka).trim().slice(0, 300) } : {}),
              kto, vytvorene: teraz(),
            };
            // Najprv zoznam, potom peniaze: platba bez poukazu by visela pod
            // menom, ktoré v zozname nie je.
            await ulozPoukazy(DB, [...zoznam, poukaz]);
            if (platiHned(sposob)) {
              await DB.prepare(
                "INSERT INTO platby (id, klient, datum, suma_czk, sposob, fio_id, poznamka, created_at, autor, vopred) VALUES (?,?,?,?,?,NULL,?,?,?,0)",
              ).bind(uid(), klientPoukazu(poukaz.cislo), predane, cena, sposob, `poukaz ${poukaz.cislo} — kúpil(a) ${kupujuci}`, teraz(), kto || null).run();
            }
            await audit(DB, { action: "poukaz-predany", predmet: poukaz.cislo, neu: `${kupujuci} · ${popisPoukazu(poukaz)} · ${cena} Kč · ${NAZOV_SPOSOBU[sposob]}${poukaz.faktura ? ` ${poukaz.faktura}` : ""}`, actor: kto });
            return Response.json({ ok: true, cislo: poukaz.cislo, poukazy: await nacitajPoukazy(DB) });
          }

          if (b.akcia === "uplatni") {
            const p = najdi();
            const klient = String(b.klient || "").trim();
            if (!p) return chyba("Taký poukaz v zozname nie je.", 404);
            if (klient.length < 3 || /^poukaz /i.test(klient)) return chyba("Komu sa poukaz uplatňuje?");
            if (p.uplatnene) return chyba(`Poukaz ${p.cislo} už uplatnil(a) ${p.uplatnene.klient}.`, 409);
            if (p.zruseny || p.prepadol) return chyba(`Poukaz ${p.cislo} je ${p.zruseny ? "zrušený" : "prepadnutý"}.`, 409);
            const marker = klientPoukazu(p.cislo);
            const platby = ((await DB.prepare("SELECT id, suma_czk FROM platby WHERE klient = ?1 AND zrusene_at IS NULL").bind(marker).all()).results || []) as { id: string; suma_czk: number }[];
            const zaplatene = platby.reduce((a, x) => a + (Number(x.suma_czk) || 0), 0);
            if (zaplatene < p.cena - 1) return chyba(`Poukaz ${p.cislo} ešte nie je zaplatený (prišlo ${zaplatene} z ${p.cena} Kč) — najprv mu priraď platbu z banky.`, 409);

            /**
             * BALÍČEK PODĽA POUKAZU. Úvodný a poukaz na sumu nový balíček nerobia:
             * úvodný vznikne sám prvým tréningom a peniaze ho pokryjú, suma
             * pokryje čokoľvek. Balíček z cenníka sa založí od prvého tréningu po
             * predaji — a automatický balíček, ktorý medzitým vznikol (obvykle
             * úvodný za 1 100 Kč), sa zruší: ten tréning kryje poukaz.
             */
            const dnes = dnesPraha();
            const sablona = CENNIK.find((s) => s.nazov === p.naCo);
            let balicekId: string | undefined;
            const zrusene: string[] = [];
            if (sablona && sablona.hodiny) {
              const jeho = (((await DB.prepare("SELECT id, klient, nazov, platnost_od, poznamka, zrusene_at FROM balicky WHERE zrusene_at IS NULL").all()).results || []) as
                { id: string; klient: string; nazov: string; platnost_od: string; poznamka: string | null }[])
                .filter((x) => normName(x.klient) === normName(klient) && String(x.platnost_od).slice(0, 10) >= p.predane);
              const rovnaky = jeho.find((x) => x.nazov === p.naCo);
              if (rovnaky) balicekId = rovnaky.id;
              else {
                const vlastnePlatby = ((await DB.prepare("SELECT klient FROM platby WHERE zrusene_at IS NULL AND datum >= ?1").bind(p.predane).all()).results || []) as { klient: string }[];
                const platilSam = vlastnePlatby.some((x) => normName(x.klient) === normName(klient));
                const automaticke = platilSam ? [] : jeho.filter((x) => /^automaticky/i.test(x.poznamka || ""));
                const od = den(b.od) || automaticke.map((x) => String(x.platnost_od).slice(0, 10)).sort()[0] || dnes;
                balicekId = uid();
                await DB.prepare(
                  `INSERT INTO balicky (id, klient, nazov, hodiny, platnost_od, platnost_do, cena_czk, zdroj, ptminder_id, poznamka, created_at, autor)
                   VALUES (?,?,?,?,?,?,?,'rucne',NULL,?,?,?)`,
                ).bind(balicekId, klient, sablona.nazov, sablona.hodiny, od, koniecPlatnosti(od, sablona) || null, p.cena,
                  `poukaz ${p.cislo} od ${p.kupujuci}`, teraz(), kto || null).run();
                for (const a of automaticke) {
                  await DB.prepare("UPDATE balicky SET zrusene_at = ?1, poznamka = TRIM(COALESCE(poznamka, '') || ' · nahradil poukaz ' || ?2) WHERE id = ?3")
                    .bind(teraz(), p.cislo, a.id).run();
                  zrusene.push(`${a.nazov} od ${String(a.platnost_od).slice(0, 10)}`);
                }
              }
            }
            await DB.batch(platby.map((x) => DB.prepare(
              "UPDATE platby SET klient = ?1, vopred = 1, poznamka = TRIM(COALESCE(poznamka, '') || ' · poukaz ' || ?2 || ' od ' || ?3) WHERE id = ?4",
            ).bind(klient, p.cislo, p.kupujuci, x.id)));
            p.uplatnene = { klient, den: dnes, ...(balicekId ? { balicekId } : {}), platby: platby.map((x) => x.id), ...(zrusene.length ? { zrusene } : {}), kto, kedy: teraz() };
            await ulozPoukazy(DB, zoznam);
            await audit(DB, { action: "poukaz-uplatneny", predmet: p.cislo, neu: `${klient} · ${popisPoukazu(p)} · ${p.cena} Kč${zrusene.length ? ` · zrušené: ${zrusene.join(", ")}` : ""}`, actor: kto });
            return Response.json({ ok: true, balicek: !!balicekId, zrusene, poukazy: await nacitajPoukazy(DB) });
          }

          if (b.akcia === "prepadol") {
            const p = najdi();
            if (!p) return chyba("Taký poukaz v zozname nie je.", 404);
            if (p.uplatnene) return chyba("Uplatnený poukaz nemôže prepadnúť.", 409);
            p.prepadol = { kto, kedy: teraz() };
            await ulozPoukazy(DB, zoznam);
            await audit(DB, { action: "poukaz-prepadol", predmet: p.cislo, neu: `${p.kupujuci} · ${popisPoukazu(p)}`, actor: kto });
            return Response.json({ ok: true, poukazy: await nacitajPoukazy(DB) });
          }

          if (b.akcia === "zrus") {
            const p = najdi();
            if (!p) return chyba("Taký poukaz v zozname nie je.", 404);
            if (p.uplatnene) return chyba("Uplatnený poukaz sa zrušiť nedá.", 409);
            const marker = klientPoukazu(p.cislo);
            const zBanky = await DB.prepare("SELECT COUNT(*) AS n FROM platby WHERE klient = ?1 AND zrusene_at IS NULL AND fio_id IS NOT NULL").bind(marker).first<{ n: number }>();
            if ((zBanky?.n || 0) > 0) return chyba("Poukaz má priradenú platbu z banky — najprv ju zruš v Platbách, potom poukaz.", 409);
            await DB.prepare("UPDATE platby SET zrusene_at = ?1 WHERE klient = ?2 AND zrusene_at IS NULL").bind(teraz(), marker).run();
            p.zruseny = { kto, kedy: teraz() };
            await ulozPoukazy(DB, zoznam);
            await audit(DB, { action: "poukaz-zruseny", predmet: p.cislo, neu: `${p.kupujuci} · ${popisPoukazu(p)} · ${p.cena} Kč`, actor: kto });
            return Response.json({ ok: true, poukazy: await nacitajPoukazy(DB) });
          }
        } catch (e) {
          return chyba(`Nepodarilo sa uložiť: ${e instanceof Error ? e.message : String(e)}`, 500);
        }
        return chyba("Neznáma akcia.");
      },
    },
  },
});
