import { createFileRoute } from "@tanstack/react-router";

import { currentUser, unauthorized } from "../../lib/psb/auth.server";
import { jarvisKontextZoServera } from "../../lib/psb/jarvisKontext.server";

/**
 * Kontext, ktorý Jarvis dostane, zložený na serveri — na kontrolu
 * (porovnanie s tým, čo by poslal prehliadač) a na otázku „čo Jarvis vidí".
 * Číta len to, čo smie čítať prihlásený, lebo ide cez tie isté obsluhy.
 */
export const Route = createFileRoute("/api/jarvis-kontext")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const kto = await currentUser(request);
        if (!kto) return unauthorized();
        try {
          const { kontext, chyby, ms } = await jarvisKontextZoServera(request);
          return Response.json({ ok: true, ms, chyby, kontext }, { headers: { "cache-control": "no-store" } });
        } catch (e) {
          return Response.json({ ok: false, chyba: String(e instanceof Error ? e.message : e).slice(0, 300) }, { status: 500 });
        }
      },
    },
  },
});
