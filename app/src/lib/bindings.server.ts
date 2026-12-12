// Server-only access to this app's Cloudflare bindings. Each is present ONLY if
// opted into via app.manifest.json (D1 `DB`, R2 `STORAGE`, KV `KV`, and the
// container `CONTAINER`) — so the accessors are optional; guard before use.
// `cloudflare:workers` is the Workers-runtime module that exposes the Worker
// env (bindings) — usable inside any server-side code (server functions,
// server routes). It is NOT bundled; the runtime provides it.
import { env } from "cloudflare:workers";
// Import the binding types directly — NOT via the global tsconfig `types` list,
// which would clobber the DOM globals the client/SSR React code relies on.
import type {
  D1Database,
  DurableObjectNamespace,
  KVNamespace,
  R2Bucket,
} from "@cloudflare/workers-types";

type AppEnv = {
  DB?: D1Database;
  STORAGE?: R2Bucket;
  KV?: KVNamespace;
  // The container's Durable Object — present only when "container" is set in
  // the manifest. Reach an instance with env.CONTAINER.getByName(id), then
  // .fetch(). See skills/containers.md.
  CONTAINER?: DurableObjectNamespace;
  HF_ENV?: string;
  APP_SLUG?: string;
  // AI assistant — Anthropic API key, set as a Higgsfield secret (server-only).
  ANTHROPIC_API_KEY?: string;
  // Shared read-only token for the PSB Bitcoin app's /api/reserve endpoint.
  BTC_RESERVE_TOKEN?: string;
  // Väzba na worker bitcoinovej knihy (`btc`) — volanie zo servera bez siete.
  BTC?: { fetch: (req: Request) => Promise<Response> };
  // Blink — API kľúč na výrobu lightningových faktúr pre klientov, čo platia
  // bitcoinom. Stačí mu právo na príjem; posielať z neho appka nepotrebuje.
  BLINK_API_KEY?: string;
  // Fio API — token k JEDNÉMU účtu s právom „Sledování účtu" (len čítanie).
  // Secret, nikdy v databáze: kto ho má, vidí všetky pohyby na účte.
  FIO_TOKEN?: string;
  // Heslo aplikácie ku Gmailu prosapiensbio@ — Jarvis z neho len číta (gmail.server.ts).
  GMAIL_HESLO?: string;
  // Workers AI — obrázok do titulky. Väzba, nie kľúč: beží na tom istom účte
  // ako appka. Chýba len vtedy, keď nie je vo `wrangler.jsonc`.
  AI?: { run: (model: string, vstup: Record<string, unknown>) => Promise<unknown> };
  // Browser Rendering — prehliadač na Cloudflare, ktorým sa faktúra vysádže
  // do PDF na serveri (do prílohy mailu). Väzba, nie kľúč.
  BROWSER?: unknown;
  // Statické súbory appky. Čítajú sa cez ňu aj zo servera (značka a písmo do
  // PDF), aby sa nemuseli ťahať sieťou cez vlastný worker.
  ASSETS?: { fetch: (req: Request) => Promise<Response> };
};

export function bindings(): AppEnv {
  return env as unknown as AppEnv;
}
