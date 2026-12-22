import { createFileRoute } from "@tanstack/react-router";

import { currentUser, unauthorized } from "../../lib/psb/auth.server";
import { bindings } from "../../lib/bindings.server";
import { rannyRegister } from "../../lib/psb/rannyRegister.server";
import { nacitajRannuSpravu, rannaSprava } from "../../lib/psb/jarvisRano.server";
import { RANO_TEREZKA_NAOSTRO, ranoId, smieCitatRano } from "../../lib/psb/jarvisRano";
import { dnesPraha } from "../../lib/psb/cas";
import { jeBetaPoziadavka } from "../../lib/psb/beta";
import { tela } from "./email";

/**
 * POST → dnešná ranná správa od Jarvisa; keď ešte nie je, napíše ju.
 * Jerryho správu (jeho maily) číta len Jerry; Terezkinu (`trener: "Terezka"`)
 * Terezka aj Jerry. Kto čo smie, hovorí `smieCitatRano`.
 */
export const Route = createFileRoute("/api/jarvis-rano")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const kto = await currentUser(request);
        if (!kto) return unauthorized();
        const { DB, ANTHROPIC_API_KEY } = bindings();
        if (!DB) return Response.json({ ok: false, error: "no_db" }, { status: 500 });
        // `znova` = Jerry si v chate vypýtal novú správu (zmenil sa kalendár).
        // `kalendar` = ako dopadlo stiahnutie kalendára tesne pred tým.
        const telo = (await request.json().catch(() => ({}))) as { znova?: unknown; kalendar?: { ok?: unknown; chyba?: unknown }; nanecisto?: unknown; simuluj?: unknown; trener?: unknown };
        const trener = telo.trener === "Terezka" ? "Terezka" : "Jerry";
        if (!smieCitatRano(kto, trener, RANO_TEREZKA_NAOSTRO || jeBetaPoziadavka(request))) {
          return Response.json({ ok: false, error: "Túto rannú správu tvoje konto nečíta." }, { status: 403 });
        }
        // Skúška (beta má ostrú databázu): napíše správu, nič neuloží. `simuluj` = ako keby
        // každá vec s klientom už dvakrát padla bez zmeny (návrh B, 17. 12. 2026).
        if (telo.nanecisto === true) {
          if (!ANTHROPIC_API_KEY) return Response.json({ ok: false, error: "no_key" });
          try {
            return Response.json({ ok: true, ...(await rannaSprava(DB, ANTHROPIC_API_KEY, trener, () => rannyRegister(DB), tela, { nanecisto: { simuluj: telo.simuluj === true } })) });
          } catch (e) { return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) }, { status: 500 }); }
        }
        const znova = trener === "Jerry" && telo.znova === true;
        const kalendar = telo.kalendar && typeof telo.kalendar === "object"
          ? { ok: telo.kalendar.ok === true, chyba: typeof telo.kalendar.chyba === "string" ? telo.kalendar.chyba : undefined } : undefined;
        try {
          const hotova = await nacitajRannuSpravu(DB, ranoId(trener, dnesPraha()));
          if (hotova && !znova) return Response.json({ ok: true, ...hotova });
          if (!ANTHROPIC_API_KEY) return Response.json({ ok: false, error: "no_key" });
          return Response.json({ ok: true, ...(await rannaSprava(DB, ANTHROPIC_API_KEY, trener, () => rannyRegister(DB), tela, { znova, kalendar })) });
        } catch (e) {
          console.error("jarvis-rano:", e);
          return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) }, { status: 500 });
        }
      },
    },
  },
});
