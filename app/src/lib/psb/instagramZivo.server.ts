/**
 * Jarvis číta Instagram ProSapiens NAŽIVO (18. 12. 2026).
 *
 * Jerry: „je možné, aby Jarvis videl to najaktuálnejšie video + aby poznal
 * obsah?" Jarvis dovtedy poznal príspevky len z `ig_prispevky`, a tú
 * od 13. 8. 2026 nikto nestiahol (išla len tlačidlom) — o reeli z rána
 * tvrdil, že vidí len 8. 12. a že „čísla budú zajtra".
 *
 * Nástroj ide len na VLASTNÝ účet (meta_ig_user) a len čítaním. Obsah videa
 * je prepis zvuku cez Workers AI Whisper — to isté, čo prepisuje hlasovky
 * (`/api/hlas`). Prepisuje sa len na požiadanie a len jeden príspevok, lebo
 * súbor treba stiahnuť celý a worker má strop pamäte.
 */
import type { D1Database } from "@cloudflare/workers-types";

const GRAPH = "https://graph.facebook.com/v21.0";
/** Väčšie video sa nesťahuje — base64 kópia by spolu s originálom narazila na 128 MB workera. */
const STROP_VIDEA = 25 * 1024 * 1024;

type Media = Record<string, unknown> & {
  insights?: { data?: { name: string; values?: { value: number }[] }[] };
};

async function nastavenie(DB: D1Database): Promise<{ token: string; ig: string } | null> {
  const rs = await DB.prepare("SELECT key, value FROM vzas_settings WHERE key IN ('meta_token','meta_ig_user')").all<{ key: string; value: string }>();
  const m: Record<string, string> = {};
  for (const r of rs.results || []) {
    let v = String(r.value || "");
    try { v = String(JSON.parse(v)); } catch { /* holý reťazec */ }
    m[r.key] = v.trim();
  }
  return m.meta_token && m.meta_ig_user ? { token: m.meta_token, ig: m.meta_ig_user } : null;
}

async function graph(cesta: string, token: string): Promise<{ ok: true; j: Record<string, unknown> } | { ok: false; chyba: string }> {
  const u = new URL(`${GRAPH}/${cesta}`);
  u.searchParams.set("access_token", token);
  const r = await fetch(u.toString());
  const t = await r.text();
  let j: Record<string, unknown> = {};
  try { j = JSON.parse(t) as Record<string, unknown>; } catch { return { ok: false, chyba: `Meta neodpovedala JSON-om (HTTP ${r.status}): ${t.slice(0, 300)}` }; }
  if (!r.ok || j.error) return { ok: false, chyba: `Meta odmietla: ${String((j.error as Record<string, unknown>)?.message || `HTTP ${r.status}`)}` };
  return { ok: true, j };
}

const POLIA = "id,timestamp,media_type,media_product_type,permalink,caption,like_count,comments_count";
const SADY = ["insights.metric(reach,saved,shares,views,total_interactions)", "insights.metric(reach,saved,shares)", ""];

function riadok(m: Media) {
  const cislo = (meno: string) => m.insights?.data?.find((x) => x.name === meno)?.values?.[0]?.value;
  return {
    id: String(m.id || ""),
    cas: String(m.timestamp || ""),
    typ: String(m.media_product_type || m.media_type || ""),
    odkaz: String(m.permalink || ""),
    text: String(m.caption || ""),
    lajky: m.like_count ?? null,
    komentare: m.comments_count ?? null,
    dosah: cislo("reach") ?? null,
    videnia: cislo("views") ?? null,
    ulozenia: cislo("saved") ?? null,
    zdielania: cislo("shares") ?? null,
  };
}

/** Bajty → base64 po kúskoch (String.fromCharCode s miliónom argumentov spadne). */
function base64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

type AiBinding = { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };

/** Prepis zvuku jedného príspevku. Vráti text alebo vetu, prečo nie. */
async function prepis(id: string, token: string, AI: AiBinding | undefined): Promise<string> {
  if (!AI) return "Prepis tu nie je zapnutý (chýba Workers AI).";
  const o = await graph(`${id}?fields=media_type,media_url`, token);
  if (!o.ok) return o.chyba;
  if (String(o.j.media_type) !== "VIDEO") return "Nie je to video — prepis zvuku nemá zmysel; obsah je v texte príspevku.";
  const url = String(o.j.media_url || "");
  if (!url) return "Meta nevrátila adresu videa (media_url).";
  const r = await fetch(url);
  if (!r.ok) return `Video sa nepodarilo stiahnuť (HTTP ${r.status}).`;
  const dlzka = Number(r.headers.get("content-length") || 0);
  if (dlzka > STROP_VIDEA) return `Video má ${Math.round(dlzka / 1048576)} MB — nad ${STROP_VIDEA / 1048576} MB ho neprepíšem.`;
  const b = new Uint8Array(await r.arrayBuffer());
  if (b.length > STROP_VIDEA) return `Video má ${Math.round(b.length / 1048576)} MB — nad ${STROP_VIDEA / 1048576} MB ho neprepíšem.`;
  try {
    const v = (await AI.run("@cf/openai/whisper-large-v3-turbo", {
      audio: base64(b), task: "transcribe", vad_filter: true,
      initial_prompt: "ProSapiens Biomechanic, Brno. Tréning, biomechanika, bolesť chrbta.",
    })) as { text?: string };
    const t = String(v?.text || "").trim();
    return t || "Prepis je prázdny — video je asi bez reči (len hudba).";
  } catch (e) {
    return `Prepis zlyhal: ${String((e as Error)?.message || e).slice(0, 200)}`;
  }
}

/** Nástroj `instagram_zivo`: posledné príspevky naživo, voliteľne prepis jedného videa. */
export async function instagramZivo(DB: D1Database, AI: AiBinding | undefined, input: Record<string, unknown>): Promise<string> {
  const n = await nastavenie(DB);
  if (!n) return "Meta token alebo Instagram účet v Kokpite chýba (Údaje → Napojenia → Meta).";
  const id = String(input.prepisId || "").trim();
  if (id) {
    if (!/^\d{6,}$/.test(id)) return "prepisId musí byť číselné ID príspevku zo zoznamu.";
    // len vlastný účet: ID musí byť medzi príspevkami tohto účtu
    const vl = await graph(`${id}?fields=owner{id}`, n.token);
    if (!vl.ok) return vl.chyba;
    if (String((vl.j.owner as Record<string, unknown>)?.id || "") !== n.ig) return "Tento príspevok nepatrí Instagramu ProSapiens — neprepíšem ho.";
    return `Prepis zvuku príspevku ${id}:\n${await prepis(id, n.token, AI)}`;
  }
  const pocet = Math.min(10, Math.max(1, Number(input.pocet) || 3));
  let posledna = "";
  for (const sada of SADY) {
    const o = await graph(`${n.ig}/media?limit=${pocet}&fields=${POLIA}${sada ? `,${sada}` : ""}`, n.token);
    if (o.ok) {
      const data = ((o.j.data as Media[]) || []).map(riadok);
      return JSON.stringify({ stiahnute: new Date().toISOString(), poznamka: "Naživo z Instagramu. Čísla čerstvého príspevku ešte rastú. Obsah videa (čo sa v ňom hovorí) zistíš volaním s prepisId.", prispevky: data });
    }
    posledna = o.chyba;
  }
  return posledna;
}
