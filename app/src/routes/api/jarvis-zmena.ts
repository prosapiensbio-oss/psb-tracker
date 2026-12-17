import { createFileRoute } from "@tanstack/react-router";
import type { D1Database } from "@cloudflare/workers-types";

import { bindings } from "../../lib/bindings.server";
import { currentUser } from "../../lib/psb/auth.server";
import { jeOdPlanovaca } from "../../lib/psb/cronToken.server";
import { zmenaDnaJarvis } from "../../lib/psb/jarvisZmenaDna.server";
import { rannyRegister } from "../../lib/psb/rannyRegister.server";
import { posli, type Odber } from "../../lib/psb/push.server";
import { naTelefon } from "../../lib/psb/jarvisRano";
import { tela } from "./email";

/**
 * Jarvis sa ozve sám, keď sa zmení dnešok alebo zajtrajšok (návrh A,
 * 17. 12. 2026, `lib/psb/jarvisZmenaDna.server.ts`).
 *
 * Plánovač (token plánovača) → ostrý beh: zápis do ranného rozhovoru a správa
 * na Jerryho telefón. Prihlásený Jerry → LEN NANEČISTO: vráti, čo by Jarvis
 * napísal, nič nezapíše ani nepošle (beta má tú istú databázu). Voliteľné
 * `predtym` nahradí snímku, aby sa dala skúsiť zmena aj v deň, keď žiadna nie je.
 */
export const Route = createFileRoute("/api/jarvis-zmena")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { DB, KAL_CRON_TOKEN, ANTHROPIC_API_KEY } = bindings() as { DB?: D1Database; KAL_CRON_TOKEN?: string; ANTHROPIC_API_KEY?: string };
        if (!DB) return Response.json({ ok: false, error: "no_db" }, { status: 500 });
        const planovac = jeOdPlanovaca(request, KAL_CRON_TOKEN);
        if (!planovac) {
          const kto = await currentUser(request);
          if (!kto || kto.toLowerCase() !== "jerry") return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
        }
        if (!ANTHROPIC_API_KEY) return Response.json({ ok: false, error: "no_key" }, { status: 500 });
        const telo = (await request.json().catch(() => ({}))) as { predtym?: unknown };
        const predtym = !planovac && Array.isArray(telo.predtym) ? telo.predtym.map(String) : undefined;
        try {
          const v = await zmenaDnaJarvis(DB, ANTHROPIC_API_KEY, "Jerry", () => rannyRegister(DB), tela, { nanecisto: !planovac, predtym });
          let poslane = 0;
          if (v.stav === "napisane" && v.text) {
            const k = (await DB.prepare("SELECT key, value FROM vzas_settings WHERE key IN ('vapid_public','vapid_private')").all()).results as { key: string; value: string }[];
            const m = Object.fromEntries(k.map((x) => [x.key, x.value]));
            const odbery = (await DB.prepare("SELECT endpoint, p256dh, auth, kto FROM push_odbery WHERE lower(kto) = 'jerry'").all()).results as unknown as Odber[];
            for (const o of odbery) {
              const r = await posli(o, { titulok: "Jarvis", text: naTelefon(v.text, 300), url: "/#jarvis/rano", znacka: "rano-zmena" },
                { verejny: m.vapid_public || "", sukromny: m.vapid_private || "", kontakt: "mailto:prosapiensbio@gmail.com" });
              if (r.ok) poslane++;
            }
          }
          return Response.json({ ok: true, ...v, poslane });
        } catch (e) {
          console.error("jarvis-zmena:", e);
          return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) }, { status: 500 });
        }
      },
    },
  },
});
