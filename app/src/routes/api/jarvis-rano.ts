import { createFileRoute } from "@tanstack/react-router";

import { currentUser, unauthorized } from "../../lib/psb/auth.server";
import { bindings } from "../../lib/bindings.server";
import { rannyRegister } from "../../lib/psb/rannyRegister.server";
import { nacitajRannuSpravu, rannaSprava } from "../../lib/psb/jarvisRano.server";
import { ranoId } from "../../lib/psb/jarvisRano";
import { dnesPraha } from "../../lib/psb/cas";
import { tela } from "./email";

/**
 * POST → dnešná ranná správa od Jarvisa; keď ešte nie je, napíše ju.
 * Zatiaľ len pre Jerryho — hovorí o jeho dni, jeho klientoch a jeho mailoch.
 */
export const Route = createFileRoute("/api/jarvis-rano")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const kto = await currentUser(request);
        if (!kto) return unauthorized();
        if (kto.toLowerCase() !== "jerry") return Response.json({ ok: false, error: "Ranná správa je zatiaľ len Jerryho." }, { status: 403 });
        const { DB, ANTHROPIC_API_KEY } = bindings();
        if (!DB) return Response.json({ ok: false, error: "no_db" }, { status: 500 });
        // `znova` = Jerry si v chate vypýtal novú správu (zmenil sa kalendár).
        // `kalendar` = ako dopadlo stiahnutie kalendára tesne pred tým.
        const telo = (await request.json().catch(() => ({}))) as { znova?: unknown; kalendar?: { ok?: unknown; chyba?: unknown }; nanecisto?: unknown; simuluj?: unknown };
        // Skúška (beta má ostrú databázu): napíše správu, nič neuloží. `simuluj` = ako keby
        // každá vec s klientom už dvakrát padla bez zmeny (návrh B, 17. 12. 2026).
        if (telo.nanecisto === true) {
          if (!ANTHROPIC_API_KEY) return Response.json({ ok: false, error: "no_key" });
          try {
            return Response.json({ ok: true, ...(await rannaSprava(DB, ANTHROPIC_API_KEY, "Jerry", () => rannyRegister(DB), tela, { nanecisto: { simuluj: telo.simuluj === true } })) });
          } catch (e) { return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) }, { status: 500 }); }
        }
        const znova = telo.znova === true;
        const kalendar = telo.kalendar && typeof telo.kalendar === "object"
          ? { ok: telo.kalendar.ok === true, chyba: typeof telo.kalendar.chyba === "string" ? telo.kalendar.chyba : undefined } : undefined;
        try {
          const hotova = await nacitajRannuSpravu(DB, ranoId(kto, dnesPraha()));
          if (hotova && !znova) return Response.json({ ok: true, ...hotova });
          if (!ANTHROPIC_API_KEY) return Response.json({ ok: false, error: "no_key" });
          return Response.json({ ok: true, ...(await rannaSprava(DB, ANTHROPIC_API_KEY, "Jerry", () => rannyRegister(DB), tela, { znova, kalendar })) });
        } catch (e) {
          console.error("jarvis-rano:", e);
          return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) }, { status: 500 });
        }
      },
    },
  },
});
