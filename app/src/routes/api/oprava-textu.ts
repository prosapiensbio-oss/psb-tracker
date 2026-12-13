import { createFileRoute } from "@tanstack/react-router";

import { isAuthed } from "../../lib/psb/auth.server";
import { bindings } from "../../lib/bindings.server";

/**
 * OPRAVA TEXTU (Jerry, 13. 10. 2026: „texty, ktoré napíšem k tým fotkám,
 * dať ich opraviť gramaticky — nejaké tlačidlo oprava textu").
 *
 * Opraví pravopis, diakritiku, interpunkciu a gramatiku — NIČ viac. Jazyk
 * ostane, aký je (slovenčina slovenčinou, čeština češtinou), význam aj tón
 * tiež; nič sa nepridáva ani neuhládza do „marketingu". Text ide klientovi
 * a má znieť ako tréner, nie ako stroj.
 *
 * REŽIM „cestina" (13. 10. 2026: „áno, pridaj aj preklad do češtiny") —
 * stránka pre klienta je po česky; preloží do prirodzenej češtiny a zároveň
 * opraví chyby. Tykanie, tón a obsah ostávajú.
 */
const MODEL = "claude-sonnet-5";

const zadanie = (o: string) => [
  `Si korektor. Dostaneš krátky text, ktorý tréner napísal ${o}.`,
  "Oprav v ňom LEN: pravopis, diakritiku, preklepy, veľké písmená, interpunkciu (čiarky, bodky) a gramatiku (zhoda, tvary slov).",
  "",
  "PRAVIDLÁ:",
  "· Jazyk NEMEŇ. Slovenský text ostane slovenský, český český. Keď sú zmiešané, oprav každú časť v jej jazyku.",
  "· Význam, poradie myšlienok, tón a oslovenie (tykanie/vykanie) nechaj. Nič nepridávaj, nič nevynechávaj, nevysvetľuj.",
  "· Odborné slová (kyfóza, lordóza, panva, hrudník, lopatky…) nechaj; oprav len ich pravopis.",
  "· Neuhládzaj do reklamy ani do formálneho úradného štýlu. Má to znieť ako ten istý človek, len bez chýb.",
  "· Rozdeľ príliš dlhé súvetia na vety len vtedy, keď bez toho text nedáva zmysel.",
  "· Zalomenia riadkov zachovaj.",
  "",
  "Odpovedz IBA opraveným textom. Žiadny úvod, žiadne úvodzovky, žiadny zoznam zmien.",
].join("\n");
// Mail (13. 12. 2026): ten istý korektor, len vie, že ide o odpoveď na mail.
const ZADANIE = zadanie("klientovi k fotkám držania tela (pred/po)");
const ZADANIE_MAIL = zadanie("ako odpoveď na mail (oslovenie, telo, pozdrav a podpis — mená v podpise nemeň)")
  // „Dobry den, nemame cas“ bez diakritiky je aj slovenčina — prvý pokus z neho
  // spravil „Dobrý deň“ (13. 12. 2026). Štúdio je v Brne, maily sú české.
  + "\n· Keď sa z textu bez diakritiky nedá poznať jazyk, je to ČEŠTINA (štúdio je v Brne). „Dobry den“ / „S pozdravem“ = čeština.";

const PREKLAD = [
  "Si prekladateľ a korektor. Dostaneš krátky text, ktorý tréner napísal klientovi k fotkám držania tela (pred/po).",
  "Prelož ho do PRIROZENEJ, SPISOVNEJ ČEŠTINY tak, ako by ho napísal český tréner — a zároveň oprav chyby.",
  "",
  "PRAVIDLÁ:",
  "· Zachovaj význam, poradie myšlienok, tón a oslovenie (tykání ostane tykáním). Nič nepridávaj, nič nevynechávaj, nevysvetľuj.",
  "· Žiadne slovakizmy: „pozri“ → „podívej se“, „trošku“ → „trochu“, „doľava“ → „doleva“, „spredu“ → „zepředu“, „panva“ → „pánev“, „ramená“ → „ramena“, „oveľa“ → „mnohem“.",
  "· Odborné pojmy (kyfóza, lordóza…) prelož do českého tvaru.",
  "· Neuhládzaj do reklamy ani do úradného štýlu. Zalomenia riadkov zachovaj.",
  "· Keď je text už po česky, len ho oprav.",
  "· Úvodzovky české: „…“ (nie anglické \"…\").",
  "",
  "Odpovedz IBA českým textom. Žiadny úvod, žiadne úvodzovky, žiadne vysvetlenie.",
].join("\n");

export const Route = createFileRoute("/api/oprava-textu")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await isAuthed(request))) return Response.json({ ok: false, error: "neprihlásený" }, { status: 401 });
        const key = bindings().ANTHROPIC_API_KEY;
        if (!key) return Response.json({ ok: false, error: "Oprava nie je pripojená (chýba kľúč)." }, { status: 503 });
        let b: { text?: unknown; rezim?: unknown };
        try { b = (await request.json()) as typeof b; } catch { return Response.json({ ok: false, error: "nečitateľné telo" }, { status: 400 }); }
        const text = String(b.text ?? "").trim();
        if (text.length < 2) return Response.json({ ok: false, error: "Nie je čo opraviť." }, { status: 400 });
        if (text.length > 4000) return Response.json({ ok: false, error: "Text je dlhší než 4 000 znakov." }, { status: 400 });
        try {
          const r = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
            body: JSON.stringify({ model: MODEL, max_tokens: 2000, system: b.rezim === "cestina" ? PREKLAD : b.rezim === "mail" ? ZADANIE_MAIL : ZADANIE, messages: [{ role: "user", content: text }] }),
            signal: AbortSignal.timeout(30000),
          });
          if (!r.ok) {
            const detail = await r.text().catch(() => "");
            return Response.json({ ok: false, error: `Oprava odmietnutá (${r.status}): ${detail.slice(0, 160)}` }, { status: 502 });
          }
          const j = (await r.json()) as { content?: { type?: string; text?: string }[] };
          const opraveny = (j.content || []).filter((c) => c.type === "text").map((c) => c.text || "").join("").trim();
          if (!opraveny) return Response.json({ ok: false, error: "Oprava vrátila prázdno." }, { status: 502 });
          return Response.json({ ok: true, text: opraveny.slice(0, 4500), zmenene: opraveny !== text });
        } catch (e) {
          return Response.json({ ok: false, error: `Oprava zlyhala: ${String(e).slice(0, 160)}` }, { status: 502 });
        }
      },
    },
  },
});
