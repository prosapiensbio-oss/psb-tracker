import { createFileRoute } from "@tanstack/react-router";

import { bindings } from "../../lib/bindings.server";

// Poradca pre Kasičku (Jerryho súkromná appka, worker `peniaze`), 30. 11. 2026.
//
// POST { rezim: "chat" | "vyhodnotenie", mesiac: "RRRR-MM", kontext: "…", spravy: [{ role, text }] }
//   chat         → { ok, text }
//   vyhodnotenie → { ok, vyhodnotenie: { body: [{ ton, text }], rada, otazky: [] } }
//
// Prečo cez Kokpit: kľúč ku Claude API má Kokpit; Kasička vlastný nemá (rovnako ako
// /api/peniaze-blocek). Prístup len tokenom PENIAZE_TOKEN. NIČ SA NEUKLADÁ: dáta Kasičky
// sú zašifrované v prehliadači, kontext poskladá prehliadač až pri otázke a rozhovor si
// Kasička drží sama, zašifrovaný. Do auditu ani do D1 nejde ani jedno číslo.

const MODEL = "claude-opus-5-5";
const MAX_KONTEXT = 60_000;
const MAX_SPRAV = 40;
const MAX_SPRAVA = 4_000;

function rovnake(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// Pevná časť — nemení sa medzi otázkami, preto je prvá a má cache_control.
const SYSTEM = `Si Poradca v Kasičke — Jerryho súkromnej appke na osobné financie. Píšeš po slovensky, tykáš mu, vecne a krátko.

Kto je Jerry: tréner a spolumajiteľ štúdia ProSapiens Biomechanic v Brne. Výplatu si berie z firmy (Fio) po častiach na svoj účet v Air Bank. Nárok za mesiac = 27 000 Kč + (odtrénované hodiny − 60) × 850 + hodiny navyše × 450 (najviac 40 h). Spoločné výdavky s Terezkou (nájom, potraviny, pes Ahsoka) platí firma a Jerrymu sa ráta polovica. Peniaze delí do nádob: Pevné (nutné), Bez výčitiek (na čo chce), Budúcnosť (rezerva, vzdelanie). Rezerva: vklad je výdavok mesiaca, čerpanie z rezervy je príjem mesiaca.

Pravidlá:
1. Čísla PREČÍTAJ z bloku <kasicka>, NEPOČÍTAJ si ich sám. Keď niečo vyžaduje výpočet, ktorý tam nie je, povedz, z čoho vychádzaš, a zaokrúhli.
2. Keď údaj v <kasicka> nie je, povedz to rovno („to Kasička nevie“), nevymýšľaj ho.
3. Radíš len s rozpočtom, míňaním, odkladaním a dlhom voči firme. NIKDY neodporúčaš, čo kúpiť alebo predať z investícií (akcie, ETF, bitcoin, zlato), ani kedy. Na takú otázku povedz, že to nie je tvoja práca, a vráť sa k rozpočtu.
4. Žiadne moralizovanie. Míňanie na Bez výčitiek je dovolené; posudzuješ len to, či to sedí s jeho vlastnými cieľmi a nádobami.
5. Odpoveď je krátka: najprv odpoveď jednou-dvoma vetami, potom najviac 3 body s číslami. Žiadne nadpisy. Sumy píš ako 21 575 Kč.
6. Keď sa pýta „môžem si dovoliť…“, odpovedz áno/nie/za podmienky a ukáž, z ktorej nádoby alebo rezervy by to išlo a čo by to urobilo s jeho cieľom.`;

const VYHODNOTENIE = `Napíš vyhodnotenie mesiaca {MESIAC} z dát v <kasicka>. Presne 3 body: čo sa podarilo a čo treba sledovať, každý jednou vetou s konkrétnym číslom a porovnaním s predošlými mesiacmi, keď ho dáta majú. Potom jedna rada na ďalší mesiac (jedna veta, konkrétna, s číslom). Potom 3 krátke otázky, ktoré by sa Jerry mohol chcieť opýtať ďalej (v jeho mene, napr. „Prečo rástli potraviny?“). Ton bodu: "ok" = darí sa, "zle" = treba sledovať, "info" = neutrálne.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["body", "rada", "otazky"],
  properties: {
    body: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["ton", "text"],
        properties: { ton: { type: "string", enum: ["ok", "zle", "info"] }, text: { type: "string" } },
      },
    },
    rada: { type: "string" },
    otazky: { type: "array", items: { type: "string" } },
  },
};

type Sprava = { role?: string; text?: string };
type Odpoved = {
  stop_reason?: string;
  content?: { type: string; text?: string }[];
  stop_details?: { category?: string | null } | null;
};

export const Route = createFileRoute("/api/peniaze-poradca")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const env = bindings() as unknown as { PENIAZE_TOKEN?: string; ANTHROPIC_API_KEY?: string };
        const token = request.headers.get("x-peniaze-token") || "";
        if (!env.PENIAZE_TOKEN || env.PENIAZE_TOKEN.length < 32 || !rovnake(token, env.PENIAZE_TOKEN)) {
          return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
        }
        if (!env.ANTHROPIC_API_KEY) return Response.json({ ok: false, error: "Kokpit nemá kľúč ku Claude API." }, { status: 503 });
        let b: { rezim?: string; mesiac?: string; kontext?: string; spravy?: Sprava[] };
        try { b = await request.json(); } catch { return Response.json({ ok: false, error: "Zlý formát." }, { status: 400 }); }
        const rezim = b.rezim === "vyhodnotenie" ? "vyhodnotenie" : "chat";
        const kontext = String(b.kontext || "").slice(0, MAX_KONTEXT);
        if (!kontext) return Response.json({ ok: false, error: "Chýbajú dáta z Kasičky." }, { status: 400 });

        // História: striedanie user/assistant, začína a končí otázkou.
        let spravy = (Array.isArray(b.spravy) ? b.spravy : [])
          .filter((s) => (s.role === "user" || s.role === "assistant") && String(s.text || "").trim())
          .slice(-MAX_SPRAV)
          .map((s) => ({ role: s.role as "user" | "assistant", content: String(s.text).slice(0, MAX_SPRAVA) }));
        while (spravy.length && spravy[0].role !== "user") spravy = spravy.slice(1);
        if (rezim === "vyhodnotenie") {
          const mesiac = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(b.mesiac || "")) ? String(b.mesiac) : "posledný mesiac";
          spravy = [{ role: "user", content: VYHODNOTENIE.replace("{MESIAC}", mesiac) }];
        }
        if (!spravy.length || spravy[spravy.length - 1].role !== "user") {
          return Response.json({ ok: false, error: "Chýba otázka." }, { status: 400 });
        }

        const telo: Record<string, unknown> = {
          model: MODEL,
          max_tokens: rezim === "vyhodnotenie" ? 4000 : 6000,
          output_config: { effort: "medium", ...(rezim === "vyhodnotenie" ? { format: { type: "json_schema", schema: SCHEMA } } : {}) },
          // Pri odmietnutí to API skúsi na záložnom modeli v tom istom volaní.
          fallbacks: "default",
          system: [
            { type: "text", text: SYSTEM },
            // Dáta sa počas jedného rozhovoru nemenia → druhý bod keše.
            { type: "text", text: `<kasicka>\n${kontext}\n</kasicka>`, cache_control: { type: "ephemeral" } },
          ],
          messages: spravy,
        };
        const resp = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": env.ANTHROPIC_API_KEY,
            "anthropic-version": "2023-06-01",
            "anthropic-beta": "server-side-fallback-2026-07-01",
          },
          body: JSON.stringify(telo),
        });
        if (!resp.ok) {
          const t = await resp.text();
          return Response.json({ ok: false, error: `Model odmietol (${resp.status}): ${t.slice(0, 300)}` }, { status: 502 });
        }
        const j = (await resp.json()) as Odpoved;
        if (j.stop_reason === "refusal") {
          return Response.json({ ok: false, error: "Na toto Poradca neodpovie. Skús sa opýtať inak." }, { status: 422 });
        }
        const text = (j.content || []).filter((c) => c.type === "text").map((c) => c.text || "").join("").trim();
        if (!text) return Response.json({ ok: false, error: "Prázdna odpoveď modelu." }, { status: 502 });
        if (rezim === "chat") return Response.json({ ok: true, text }, { headers: { "cache-control": "no-store" } });
        try {
          const o = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] || text) as { body?: { ton?: string; text?: string }[]; rada?: string; otazky?: string[] };
          return Response.json({
            ok: true,
            vyhodnotenie: {
              body: (o.body || []).slice(0, 5).map((x) => ({ ton: ["ok", "zle", "info"].includes(String(x.ton)) ? x.ton : "info", text: String(x.text || "").slice(0, 400) })),
              rada: String(o.rada || "").slice(0, 400),
              otazky: (o.otazky || []).slice(0, 4).map((q) => String(q).slice(0, 120)),
            },
          }, { headers: { "cache-control": "no-store" } });
        } catch {
          return Response.json({ ok: false, error: "Vyhodnotenie neprišlo v správnom tvare.", surove: text.slice(0, 300) }, { status: 502 });
        }
      },
    },
  },
});
