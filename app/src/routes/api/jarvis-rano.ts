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
        try {
          const hotova = await nacitajRannuSpravu(DB, ranoId(kto, dnesPraha()));
          if (hotova) return Response.json({ ok: true, ...hotova });
          if (!ANTHROPIC_API_KEY) return Response.json({ ok: false, error: "no_key" });
          return Response.json({ ok: true, ...(await rannaSprava(DB, ANTHROPIC_API_KEY, "Jerry", () => rannyRegister(DB), tela)) });
        } catch (e) {
          console.error("jarvis-rano:", e);
          return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) }, { status: 500 });
        }
      },
    },
  },
});
