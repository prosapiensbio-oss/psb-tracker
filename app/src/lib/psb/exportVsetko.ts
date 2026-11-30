/**
 * VŠETKO NARAZ — export celej databázy pre rozbor s AI (Jerry, 30. 11. 2026:
 * „report, ktorý mi stiahne všetko, keby chcem vedieť všetko a rozobrať to
 * s AI… do tých najmenších detailov").
 *
 * Ide každá tabuľka, riadok po riadku. Von NEJDE len to, čo by v súbore
 * znamenalo kľúč od cudzej veci, a to, čo AI aj tak neprečíta:
 *   • heslá, hashe, tokeny a kľúče (stĺpce aj nastavenia s takým menom) —
 *     token odkazu /v/ otvorí stránku klienta komukoľvek, kto má súbor,
 *   • technické tabuľky (migrácie, prihlasovacie pokusy, push odbery),
 *   • obsah dlhší než STROP znakov (base64 PDF, snímky iCal, surové CSV) —
 *     namiesto neho veta, koľko toho bolo.
 * Šifrované polia (anamnézy, fotky) idú, ako sú v databáze — teda šifrované.
 *
 * Pravidlá sú tu, nie v trase: testujú sa bez databázy. Tajné nastavenia
 * a audit sa skrývajú TÝM ISTÝM pravidlom ako záloha (`tajneKluce.ts`).
 */
import { jeTajnyKluc, maskujAuditRiadok, SKRYTE } from "./tajneKluce";

/** Tabuľky, ktoré do exportu nepatria vôbec. */
export const VYNECHANE_TABULKY = new Set([
  "_cf_KV", "d1_migrations", "sqlite_sequence", "login_pokusy", "push_odbery",
]);

/** Dlhší text je obsah súboru, nie údaj. */
export const STROP = 20_000;

/** Riadkov na jednu požiadavku — worker má strop pamäte aj CPU. */
export const DAVKA = 2_000;

const TAJNE_STLPCE = /(hash|salt|heslo|password|secret|token|p256dh|auth_key|api_key)/i;

export const jeTajnyStlpec = (stlpec: string): boolean => TAJNE_STLPCE.test(stlpec);

/** Bezpečný názov tabuľky (do SQL ide ako identifikátor, nie parameter). */
export const platnaTabulka = (t: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*$/.test(t) && !VYNECHANE_TABULKY.has(t);

export function upravRiadok(tabulka: string, riadok: Record<string, unknown>): Record<string, unknown> {
  const r = tabulka === "vzas_audit" ? maskujAuditRiadok(riadok) : riadok;
  const out: Record<string, unknown> = {};
  const tajneNastavenie = tabulka === "vzas_settings" && jeTajnyKluc(r.key);
  for (const [k, v] of Object.entries(r)) {
    if (jeTajnyStlpec(k) || (tajneNastavenie && k === "value")) { out[k] = v == null ? v : SKRYTE; continue; }
    if (typeof v === "string" && v.length > STROP) { out[k] = `[vynechané: ${v.length.toLocaleString("cs-CZ")} znakov — dlhý obsah, napr. súbor alebo base64]`; continue; }
    if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) { out[k] = "[vynechané: binárne dáta]"; continue; }
    out[k] = v;
  }
  return out;
}

/** Úvod súboru — aby AI vedela, čo číta, a človek, čo v ňom nie je. */
export function uvodExportu(vytvorene: string): string {
  return [
    `Export celej databázy Kokpitu (ProSapiens Biomechanic), vytvorený ${vytvorene}.`,
    "Každá tabuľka je v `tabulky` ako zoznam stĺpcov a všetkých riadkov. Dátumy sú ISO (YYYY-MM-DD), sumy v Kč, ak stĺpec nehovorí inak.",
    "Vynechané: heslá, tokeny a kľúče („[skryté]“), technické tabuľky a obsah dlhší než 20 000 znakov (PDF, snímky kalendára, surové CSV) — pri ňom stojí, koľko znakov mal.",
    "Anamnézy a fotky sú v databáze šifrované, takže sú šifrované aj tu.",
    "Popis tabuliek a pravidlá, ako ich čítať, sú v `schema` — je to ten istý popis, ktorý dostáva Jarvis.",
    "Pozor: od 1. 10. 2026 je dochádzka v kal_udalosti (Google kalendár), sessions a payments sú archív z PTmindera; platby od 10/2026 sú v tabuľke platby.",
    "",
    "Súbor obsahuje osobné a zdravotné údaje klientov — nezdieľať.",
  ].join("\n");
}
