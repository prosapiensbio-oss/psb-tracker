// Export „Všetko naraz“ — celá databáza pre rozbor s AI. Pravidlá v lib/psb/exportVsetko.ts.
// Nie je to záloha (/api/export): tá nesie všetko na obnovu; toto je čitateľný
// súbor pre model — so schémou, bez súborov v base64 a bez tokenov odkazov.
//
// Po kúskoch, nie jedným dopytom: databáza má ~18 MB a worker, ktorý by ju
// skladal celú, zomrie na limit bez chyby (pravidlo z kalendára, 24. 8. 2026).
// Obrazovka si vypýta zoznam tabuliek a potom každú po DAVKA riadkoch.

import { createFileRoute } from "@tanstack/react-router";
import { currentUser, unauthorized } from "../../lib/psb/auth.server";
import { audit } from "../../lib/psb/audit.server";
import { bindings } from "../../lib/bindings.server";
import { DAVKA, platnaTabulka, upravRiadok, uvodExportu, VYNECHANE_TABULKY } from "../../lib/psb/exportVsetko";
import { SCHEMA_DB } from "../../lib/psb/schemaDb";

const bezKese = { "cache-control": "no-store" };

export const Route = createFileRoute("/api/export-ai")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const kto = await currentUser(request);
        if (!kto) return unauthorized();
        // Celá firma vrátane peňazí a výplat — tie sú Jerryho (31. 8. 2026).
        if (kto.toLowerCase() !== "jerry") return Response.json({ ok: false, error: "Export celej databázy je len pre Jerryho." }, { status: 403, headers: bezKese });
        const { DB } = bindings();
        if (!DB) return Response.json({ ok: false, error: "no_db" }, { status: 503 });
        const url = new URL(request.url);
        const tabulka = url.searchParams.get("tabulka");
        try {
          if (!tabulka) {
            const t = ((await DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all()).results || []) as { name: string }[];
            const mena = t.map((x) => x.name).filter((n) => platnaTabulka(n) && !n.startsWith("sqlite_"));
            const pocty = await DB.batch(mena.map((n) => DB.prepare(`SELECT COUNT(*) AS n FROM "${n}"`)));
            await audit(DB, { action: "export-vsetko", predmet: "databáza", neu: `${mena.length} tabuliek`, actor: kto });
            return Response.json({
              ok: true,
              uvod: uvodExportu(new Date().toISOString()),
              schema: SCHEMA_DB,
              vynechane: [...VYNECHANE_TABULKY],
              davka: DAVKA,
              tabulky: mena.map((n, i) => ({ nazov: n, riadkov: Number((pocty[i].results?.[0] as { n?: number })?.n ?? 0) })),
            }, { headers: bezKese });
          }
          if (!platnaTabulka(tabulka)) return Response.json({ ok: false, error: "Takú tabuľku export nevydá." }, { status: 400, headers: bezKese });
          const od = Math.max(0, Number(url.searchParams.get("od")) || 0);
          const r = await DB.prepare(`SELECT * FROM "${tabulka}" LIMIT ?1 OFFSET ?2`).bind(DAVKA, od).all();
          const riadky = ((r.results || []) as Record<string, unknown>[]).map((x) => upravRiadok(tabulka, x));
          return Response.json({ ok: true, tabulka, od, riadky, koniec: riadky.length < DAVKA }, { headers: bezKese });
        } catch (e) {
          return Response.json({ ok: false, error: `Export zlyhal: ${String(e instanceof Error ? e.message : e).slice(0, 300)}` }, { status: 500, headers: bezKese });
        }
      },
    },
  },
});
