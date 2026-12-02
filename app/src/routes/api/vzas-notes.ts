import { createFileRoute } from "@tanstack/react-router";

import { jeMesiac } from "../../lib/psb/format";
import { isAuthed, unauthorized } from "../../lib/psb/auth.server";
import { slubyNaOverenie } from "../../lib/psb/otazkyMesiaca";
import { bindings } from "../../lib/bindings.server";

export type MonthNote = { month: string; note: string; answers: Record<string, string>; updatedAt?: string };

export const Route = createFileRoute("/api/vzas-notes")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!(await isAuthed(request))) return unauthorized();
        const { DB } = bindings();
        if (!DB) return Response.json({ ok: false, notes: {} });
        try {
          const rs = await DB.prepare("SELECT * FROM vzas_month_notes").all();
          const notes: Record<string, MonthNote> = {};
          for (const r of rs.results as any[]) {
            let answers: Record<string, string> = {};
            try { answers = r.answers ? JSON.parse(r.answers) : {}; } catch { /* keep empty */ }
            notes[r.month] = { month: r.month, note: r.note || "", answers, updatedAt: r.updated_at };
          }
          return Response.json({ ok: true, notes });
        } catch {
          return Response.json({ ok: false, notes: {} });
        }
      },
      POST: async ({ request }) => {
        if (!(await isAuthed(request))) return unauthorized();
        const { DB } = bindings();
        if (!DB) return Response.json({ ok: false, error: "no_db" }, { status: 500 });
        let body: { month?: string; note?: string; answers?: Record<string, string>; actor?: string };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return Response.json({ ok: false, error: "bad_request" }, { status: 400 });
        }
        const month = typeof body.month === "string" ? body.month.slice(0, 7) : "";
        if (!jeMesiac(month)) return Response.json({ ok: false, error: "bad_month" }, { status: 400 });
        // Rovnaká poistka ako vo vzas-settings (nález z testu Jarvisa 11. 8.):
        // ticho odrezaný JSON sa uloží nevalidný a pri ďalšom čítaní z neho
        // nezostane nič. Poznámka mesiaca je jediné miesto, kde appka drží
        // históriu rozhodnutí („kedy sa Radek stal majiteľom priestoru") a
        // akcia `kronika` do nej PRIPÍSAVA — takže rastie sama od seba.
        const note = typeof body.note === "string" ? body.note : "";
        // Odpovede sa ZLUČUJÚ s uloženými (5. 10. 2026): otázky mesiaca vypĺňa
        // Jerry aj Terezka, každý z inej karty. Bez zlúčenia by zápis jedného
        // prepísal odpovede druhého, ktoré jeho obrazovka ešte nevidela.
        const prichadzajuce = body.answers && typeof body.answers === "object" ? body.answers : {};
        const povodny = await DB.prepare(`SELECT answers FROM vzas_month_notes WHERE month = ?`).bind(month)
          .first<{ answers: string | null }>().catch(() => null);
        let povodne: Record<string, string> = {};
        try { povodne = povodny?.answers ? JSON.parse(povodny.answers) : {}; } catch { /* nevalidné = prázdne */ }
        const answers = { ...povodne, ...prichadzajuce };
        const answersJson = JSON.stringify(answers);
        if (note.length > 8000 || answersJson.length > 12000) {
          return Response.json({ ok: false, error: "too_large", poznamka: note.length, odpovede: answersJson.length }, { status: 413 });
        }
        const kedy = new Date().toISOString();
        const zapis = DB.prepare(
          `INSERT INTO vzas_month_notes (month, note, answers, updated_by, updated_at)
           VALUES (?,?,?,?,?)
           ON CONFLICT(month) DO UPDATE SET note=excluded.note, answers=excluded.answers,
             updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
        )
          .bind(month, note, answersJson, body.actor ?? null, kedy);
        // Sľub z uzávierky sa pripomenie v svoj deň (`Čas overiť rozhodnutie`).
        // Jedna dávka s odpoveďou: uložený sľub bez pripomienky by ticho zapadol.
        // „pripomeň" v dôvode znamená, že ho neumlčí termín v kalendári.
        // Vyhodnotený sľub sa opätovným uložením neotvára.
        const sluby = slubyNaOverenie(month, answers).map(({ id, slub }) => slub
          ? DB.prepare(
            `INSERT INTO jarvis_zavery (id, datum, tema, zaver, preco, overit, overit_do, stav, created_at)
             VALUES (?1, ?2, 'uzavierka', ?3, 'pripomeň — sľub z uzávierky mesiaca', ?4, ?5, 'otvoreny', ?6)
             ON CONFLICT(id) DO UPDATE SET zaver = ?3, overit = ?4, overit_do = ?5,
               stav = CASE WHEN stav = 'zruseny' THEN 'otvoreny' ELSE stav END`,
          ).bind(id, kedy.slice(0, 10), slub.zaver, slub.overit, slub.overitDo, kedy)
          : DB.prepare("UPDATE jarvis_zavery SET stav = 'zruseny' WHERE id = ?1 AND stav = 'otvoreny'").bind(id));
        try {
          await DB.batch([zapis, ...sluby]);
        } catch (e) {
          return Response.json({ ok: false, error: `Odpovede sa neuložili: ${String(e instanceof Error ? e.message : e).slice(0, 200)}` }, { status: 500 });
        }
        return Response.json({ ok: true });
      },
    },
  },
});
