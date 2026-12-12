import { createFileRoute } from "@tanstack/react-router";

import { isAuthed, unauthorized } from "../../lib/psb/auth.server";
import { bindings } from "../../lib/bindings.server";

/**
 * Hlasovka na text (Whisper cez Workers AI — tá istá väzba `AI` ako obrázky,
 * žiadny kľúč navyše). Nahrávka sa nikam neukladá, ostane len text.
 *
 * POST { zvuk: base64 WAV, mena?: string[] } → { ok, text }
 * `mena` = koho sa rozhovor týka; bez nich Whisper priezviská komolí.
 */
const STROP = 14_000_000; // ~5 min pri 16 kHz

export const Route = createFileRoute("/api/hlas")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await isAuthed(request))) return unauthorized();
        const { AI } = bindings();
        if (!AI) return Response.json({ ok: false, error: "Prepis hlasu tu nie je zapnutý." }, { status: 500 });
        let b: { zvuk?: unknown; mena?: unknown };
        try { b = (await request.json()) as typeof b; } catch { return Response.json({ ok: false, error: "Nahrávka neprišla celá." }, { status: 400 }); }
        const zvuk = typeof b.zvuk === "string" ? b.zvuk : "";
        if (!zvuk) return Response.json({ ok: false, error: "Nahrávka je prázdna." }, { status: 400 });
        if (zvuk.length > STROP) return Response.json({ ok: false, error: "Hlasovka je príliš dlhá, skús do piatich minút." }, { status: 413 });
        const mena = (Array.isArray(b.mena) ? b.mena : []).map((x) => String(x).slice(0, 60)).filter(Boolean).slice(0, 25);
        try {
          const v = (await AI.run("@cf/openai/whisper-large-v3-turbo", {
            audio: zvuk, language: "sk", task: "transcribe", vad_filter: true,
            initial_prompt: `Tréner Jerry hovorí o svojich klientoch.${mena.length ? ` Mená: ${mena.join(", ")}.` : ""}`,
          })) as { text?: string };
          return Response.json({ ok: true, text: String(v?.text || "").trim() });
        } catch (e) {
          return Response.json({ ok: false, error: `Prepis zlyhal: ${String((e as Error)?.message || e).slice(0, 200)}` }, { status: 502 });
        }
      },
    },
  },
});
