import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { AUDIT_PREDPONY, AUDIT_SLOVNIK, popisAkcie, textAuditSlovnika } from "./auditSlovnik";
import { akciaSmsAuditu, DRUHY_SMS_MIMO_HODIN } from "./sms";

/**
 * STRÁŽ SLOVNÍKA AUDITU: každá `action`, ktorú kód zapisuje do `vzas_audit`,
 * musí mať riadok v `AUDIT_SLOVNIK` — inak Jarvis o nej nevie a hádá
 * (14. 12. 2026 tvrdil, že sa SMS nezapisujú).
 *
 * Test číta zdrojáky (`src/**`, bez testov) a hľadá dve cesty zápisu:
 *   1. `audit(DB, { action: … })` v súboroch, ktoré importujú `audit` z audit.server,
 *   2. surový `INSERT INTO vzas_audit (…) VALUES (…)` a k nemu `.bind(…)`.
 * Výraz za `action:` sa rozoberie: reťazec, ternárny operátor, `||`/`??`,
 * šablóna (predpona), parameter funkcie s predvolenou hodnotou (vtedy sa
 * prejdú všetky volania tej funkcie). Čo sa rozobrať nedá, musí stáť
 * v `DYNAMICKE` (s hodnotami) alebo v `IGNORUJ` (s dôvodom) — inak test spadne.
 */

const KOREN = join(import.meta.dir, "../../..");
const SRC = join(KOREN, "src");

/** Výrazy, ktoré sa zo zdrojáku rozobrať nedajú — kľúč „súbor|výraz“. */
const DYNAMICKE: Record<string, { hodnoty: string[]; predpona?: string }> = {
  "src/lib/psb/jarvisRano.server.ts|spomenulAkcia(trener)": { hodnoty: ["jarvis-rano-spomenul", "jarvis-rano-spomenul-terezka"] },
  // Druh SMS rozhoduje pomocná funkcia — hodnoty sa berú priamo z nej.
  "src/routes/api/sms.ts|akciaSmsAuditu({ dotaznik: jeDotaznik, hromadna: b.hromadna, druh: b.druh })": {
    hodnoty: [
      akciaSmsAuditu({ dotaznik: true }),
      akciaSmsAuditu({ hromadna: true }),
      akciaSmsAuditu({}),
      ...DRUHY_SMS_MIMO_HODIN.map((druh) => akciaSmsAuditu({ druh })),
    ],
  },
  // Vetva `b.akcia === "uhradena" || b.akcia === "neuhradena"` — prípony sa overia v súbore.
  "src/routes/api/vydane-faktury.ts|`faktura-${b.akcia}`": { hodnoty: ["faktura-uhradena", "faktura-neuhradena"], predpona: "faktura-" },
};

/** Miesta so `action`, ktoré nie sú zápisom konkrétnej akcie. */
const IGNORUJ: Record<string, string> = {
  "src/lib/psb/audit.server.ts|z.action": "samotný pomocník audit() — akciu len preposiela od volajúceho, tie sa kontrolujú pri volaní",
};

// ── čítanie zdrojákov ──

function subory(dir: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out.push(...subory(p));
    else if (/\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f)) out.push(p);
  }
  return out;
}

/** Index za koncom reťazca/šablóny, ktorá začína na i. */
function zaRetazcom(s: string, i: number): number {
  const q = s[i];
  let j = i + 1;
  while (j < s.length) {
    const c = s[j];
    if (c === "\\") { j += 2; continue; }
    if (q === "`" && c === "$" && s[j + 1] === "{") { j = zaVyrazom(s, j + 2) + 1; continue; }
    if (c === q) return j + 1;
    j++;
  }
  return j;
}

/** Od i číta výraz po čiarku alebo zatváraciu zátvorku na nultej úrovni; vráti jej index. */
function zaVyrazom(s: string, i: number): number {
  let hlbka = 0;
  let j = i;
  while (j < s.length) {
    const c = s[j];
    if (c === '"' || c === "'" || c === "`") { j = zaRetazcom(s, j); continue; }
    if (c === "/" && s[j + 1] === "/") { const n = s.indexOf("\n", j); j = n < 0 ? s.length : n; continue; }
    if (c === "/" && s[j + 1] === "*") { const n = s.indexOf("*/", j + 2); j = n < 0 ? s.length : n + 2; continue; }
    if (c === "(" || c === "[" || c === "{") hlbka++;
    else if (c === ")" || c === "]" || c === "}") {
      if (hlbka === 0) return j;
      hlbka--;
    } else if (c === "," && hlbka === 0) return j;
    j++;
  }
  return j;
}

/** Argumenty volania; `iOtvorena` je index otváracej zátvorky. */
function argumenty(s: string, iOtvorena: number): string[] {
  const out: string[] = [];
  let j = iOtvorena + 1;
  while (j < s.length) {
    const k = zaVyrazom(s, j);
    out.push(s.slice(j, k).trim());
    if (s[k] !== ",") break;
    j = k + 1;
  }
  return out.filter((x) => x !== "");
}

type Hodnoty = { presne: string[]; predpony: string[]; nezname: string[] };
const prazdne = (): Hodnoty => ({ presne: [], predpony: [], nezname: [] });
const pridaj = (h: Hodnoty, x: Hodnoty) => { h.presne.push(...x.presne); h.predpony.push(...x.predpony); h.nezname.push(...x.nezname); };

/** Prvý znak na nultej úrovni, pre ktorý `test` vráti dĺžku operátora. */
function naNultej(e: string, test: (e: string, j: number) => number): [number, number] | null {
  let hlbka = 0;
  for (let j = 0; j < e.length;) {
    const c = e[j];
    if (c === '"' || c === "'" || c === "`") { j = zaRetazcom(e, j); continue; }
    if (c === "(" || c === "[" || c === "{") hlbka++;
    else if (c === ")" || c === "]" || c === "}") hlbka--;
    else if (hlbka === 0) { const n = test(e, j); if (n) return [j, n]; }
    j++;
  }
  return null;
}

const jeOtaznik = (s: string, j: number) => s[j] === "?" && s[j + 1] !== "?" && s[j + 1] !== "." && s[j - 1] !== "?";

/** Aké akcie môže výraz za `action:` vrátiť. */
function hodnoty(vyraz: string): Hodnoty {
  let e = vyraz.trim();
  const h = prazdne();
  while (e.startsWith("(") && zaVyrazom(e, 1) === e.length - 1) e = e.slice(1, -1).trim();
  // podmienka ? a : b — podmienka akciou nie je
  const otaznik = naNultej(e, (s, j) => (jeOtaznik(s, j) ? 1 : 0));
  if (otaznik) {
    const zvysok = e.slice(otaznik[0] + 1);
    let vnorene = 0;
    const dvojbodka = naNultej(zvysok, (s, j) => {
      if (jeOtaznik(s, j)) vnorene++;
      if (s[j] === ":") { if (vnorene === 0) return 1; vnorene--; }
      return 0;
    });
    if (dvojbodka) {
      pridaj(h, hodnoty(zvysok.slice(0, dvojbodka[0])));
      pridaj(h, hodnoty(zvysok.slice(dvojbodka[0] + 1)));
      return h;
    }
  }
  const alebo = naNultej(e, (s, j) => ((s[j] === "|" && s[j + 1] === "|") || (s[j] === "?" && s[j + 1] === "?") ? 2 : 0));
  if (alebo) {
    pridaj(h, hodnoty(e.slice(0, alebo[0])));
    pridaj(h, hodnoty(e.slice(alebo[0] + alebo[1])));
    return h;
  }
  if (/^(["'])[^"'\\]*\1$/.test(e)) { h.presne.push(e.slice(1, -1)); return h; }
  if (e.startsWith("`") && zaRetazcom(e, 0) === e.length) {
    const telo = e.slice(1, -1);
    const i = telo.indexOf("${");
    if (i < 0) h.presne.push(telo);
    else if (i > 0) h.predpony.push(telo.slice(0, i));
    else h.nezname.push(e);
    return h;
  }
  h.nezname.push(e);
  return h;
}

/**
 * Holý identifikátor, ktorý je parametrom funkcie s predvolenou hodnotou
 * (`akcia = "balicek-novy"`): predvolená hodnota + argument na tom mieste
 * vo všetkých volaniach tej funkcie v `src`.
 */
function parameterFunkcie(zdroje: Map<string, string>, subor: string, meno: string): Hodnoty | null {
  const s = zdroje.get(subor)!;
  const re = /function\s+(\w+)\s*\(/g;
  for (let m; (m = re.exec(s));) {
    const params = argumenty(s, m.index + m[0].length - 1);
    const index = params.findIndex((p) => new RegExp(`^${meno}\\s*[=:?]`).test(p));
    if (index < 0) continue;
    const h = prazdne();
    const predvolena = params[index].match(/=\s*([\s\S]+)$/);
    if (predvolena) pridaj(h, hodnoty(predvolena[1]));
    const fn = m[1];
    for (const [f, z] of zdroje) {
      const reV = new RegExp(`(?<![\\w.])${fn}\\s*\\(`, "g");
      for (let v; (v = reV.exec(z));) {
        if (/function\s+$/.test(z.slice(Math.max(0, v.index - 30), v.index))) continue;
        const args = argumenty(z, v.index + v[0].length - 1);
        if (args.length <= index) continue;
        const x = hodnoty(args[index]);
        h.presne.push(...x.presne);
        h.predpony.push(...x.predpony);
        h.nezname.push(...x.nezname.map((n) => `${relative(KOREN, f)}: ${fn}(…) argument ${index + 1} = ${n}`));
      }
    }
    return h;
  }
  return null;
}

type Nalez = { subor: string; riadok: number; vyraz: string; h: Hodnoty };

/** Riadok s pozíciou i je komentár (JSDoc alebo //). */
function vKomentari(s: string, i: number): boolean {
  const zaciatok = s.lastIndexOf("\n", i) + 1;
  const pred = s.slice(zaciatok, i).trim();
  return pred.startsWith("*") || pred.startsWith("//") || pred.startsWith("/*");
}

function skenuj(): Nalez[] {
  const zdroje = new Map<string, string>();
  for (const f of subory(SRC)) zdroje.set(f, readFileSync(f, "utf8"));
  const out: Nalez[] = [];
  const riadok = (s: string, i: number) => s.slice(0, i).split("\n").length;
  for (const [f, s] of zdroje) {
    const rel = relative(KOREN, f);
    // 1) audit(DB, { action: … }) — len kde je `audit` z audit.server (pagespeed.ts má vlastnú funkciu audit)
    if (/import\s*\{[^}]*\baudit\b[^}]*\}\s*from\s*["'][./]*(?:lib\/psb\/)?audit\.server["']/.test(s)) {
      const re = /(?<![\w.])audit\(/g;
      for (let m; (m = re.exec(s));) {
        if (vKomentari(s, m.index)) continue;
        const args = argumenty(s, m.index + m[0].length - 1);
        const obj = args[1] || "";
        const r = riadok(s, m.index);
        if (!obj.startsWith("{")) { out.push({ subor: rel, riadok: r, vyraz: obj, h: { ...prazdne(), nezname: [`audit() bez objektu: ${obj}`] } }); continue; }
        const a = /(?<![\w.-])action\s*:/.exec(obj);
        if (!a) { out.push({ subor: rel, riadok: r, vyraz: obj.slice(0, 60), h: { ...prazdne(), nezname: ["audit() bez kľúča action"] } }); continue; }
        const iV = a.index + a[0].length;
        const vyraz = obj.slice(iV, zaVyrazom(obj, iV)).trim();
        let h = hodnoty(vyraz);
        if (h.nezname.length === 1 && /^\w+$/.test(vyraz)) h = parameterFunkcie(zdroje, f, vyraz) ?? h;
        out.push({ subor: rel, riadok: r, vyraz, h });
      }
    }
    // 2) INSERT INTO vzas_audit (stĺpce) VALUES (…) + .bind(…)
    const reI = /INSERT\s+(?:OR\s+\w+\s+)?INTO\s+vzas_audit\s*\(([^)]*)\)\s*VALUES\s*\(([^)]*)\)/g;
    for (let m; (m = reI.exec(s));) {
      const stlpce = m[1].split(",").map((x) => x.trim());
      const hodnotySql = m[2].split(",").map((x) => x.trim());
      const i = stlpce.indexOf("action");
      const v = hodnotySql[i] || "";
      const r = riadok(s, m.index);
      if (/^'.*'$/.test(v)) { out.push({ subor: rel, riadok: r, vyraz: v, h: { ...prazdne(), presne: [v.slice(1, -1)] } }); continue; }
      let poradie: number;
      if (/^\?\d+$/.test(v)) poradie = Number(v.slice(1)) - 1;
      else if (v === "?") poradie = hodnotySql.slice(0, i).filter((x) => x === "?").length;
      else { out.push({ subor: rel, riadok: r, vyraz: v, h: { ...prazdne(), nezname: [`SQL bez otáznika: ${v}`] } }); continue; }
      const b = s.indexOf(".bind(", m.index);
      const vyraz = b < 0 ? "" : argumenty(s, b + 5)[poradie] || "";
      out.push({ subor: rel, riadok: r, vyraz, h: hodnoty(vyraz) });
    }
  }
  return out;
}

const NALEZY = skenuj();

/** Všetky akcie z kódu (presné) + problémy, ktoré treba vyriešiť v teste. */
function akcieZKodu() {
  const presne = new Map<string, string>(); // akcia → prvé miesto
  const problemy: string[] = [];
  for (const n of NALEZY) {
    const miesto = `${n.subor}:${n.riadok}`;
    const kluc = `${n.subor}|${n.vyraz}`;
    if (IGNORUJ[kluc]) continue;
    const dyn = DYNAMICKE[kluc];
    if (dyn) {
      for (const a of dyn.hodnoty) if (!presne.has(a)) presne.set(a, miesto);
      continue;
    }
    for (const a of n.h.presne) if (!presne.has(a)) presne.set(a, miesto);
    for (const p of n.h.predpony) {
      if (!Object.keys(AUDIT_PREDPONY).some((k) => p.startsWith(k))) problemy.push(`${miesto}: predpona „${p}…“ nemá riadok v AUDIT_PREDPONY ani v DYNAMICKE`);
    }
    for (const x of n.h.nezname) problemy.push(`${miesto}: neviem prečítať action = ${x} — doplň DYNAMICKE alebo IGNORUJ`);
  }
  return { presne, problemy };
}

describe("slovník akcií vzas_audit", () => {
  test("sken našiel zápisy (inak by bol test slepý)", () => {
    expect(NALEZY.length).toBeGreaterThan(150);
    const { presne } = akcieZKodu();
    for (const a of ["sms-odoslana", "sms-zlyhala", "jarvis-spotreba", "tyzden", "trening-z-ponuky", "balicek-automaticky", "balicek-novy", "faktura-uhradena"]) {
      expect(presne.has(a)).toBe(true);
    }
    // podmienka ternárneho operátora nie je akcia
    expect(presne.has("zrus")).toBe(false);
    expect(presne.has("potvrd")).toBe(false);
  });

  test("každá akcia z kódu má riadok v AUDIT_SLOVNIK", () => {
    const { presne, problemy } = akcieZKodu();
    const chyba = [...presne].filter(([a]) => !Object.hasOwn(AUDIT_SLOVNIK, a)).map(([a, kde]) => `${a}  (${kde})`);
    if (chyba.length) console.log(`Chýbajú v AUDIT_SLOVNIK:\n  ${chyba.join("\n  ")}`);
    if (problemy.length) console.log(`Nerozobrané miesta:\n  ${problemy.join("\n  ")}`);
    expect(chyba).toEqual([]);
    expect(problemy).toEqual([]);
  });

  test("akcia, ktorú kód zapisuje, nie je označená ako stará", () => {
    const { presne } = akcieZKodu();
    const zle = [...presne.keys()].filter((a) => AUDIT_SLOVNIK[a]?.includes("už sa nezapisuje"));
    expect(zle).toEqual([]);
  });

  test("DYNAMICKE stoja na kóde: hodnoty šablóny sú v súbore ako reťazce", () => {
    for (const [kluc, d] of Object.entries(DYNAMICKE)) {
      const [subor, vyraz] = kluc.split("|");
      const s = readFileSync(join(KOREN, subor), "utf8");
      expect(s.includes(vyraz)).toBe(true);
      if (d.predpona) for (const v of d.hodnoty) expect(s.includes(`"${v.slice(d.predpona.length)}"`)).toBe(true);
    }
    for (const kluc of Object.keys(IGNORUJ)) {
      const [subor, vyraz] = kluc.split("|");
      expect(readFileSync(join(KOREN, subor), "utf8").includes(vyraz)).toBe(true);
    }
  });

  test("popisy sú krátke a bez ASCII úvodzoviek", () => {
    for (const [k, v] of [...Object.entries(AUDIT_SLOVNIK), ...Object.entries(AUDIT_PREDPONY)]) {
      expect({ k, dlzka: v.length <= 170 }).toEqual({ k, dlzka: true });
      expect({ k, uvodzovky: v.includes('"') }).toEqual({ k, uvodzovky: false });
    }
  });

  test("popisAkcie: presná zhoda, potom najdlhšia predpona", () => {
    expect(popisAkcie("sms-odoslana")).toBe(AUDIT_SLOVNIK["sms-odoslana"]);
    expect(popisAkcie("sms-nieco-nove")).toBe(AUDIT_PREDPONY["sms-"]);
    expect(popisAkcie("platby-nieco")).toBe(AUDIT_PREDPONY["platby-"]);
    expect(popisAkcie("fotka-nova")).toBe(AUDIT_PREDPONY["fotk"]);
    expect(popisAkcie("uplne-nezname")).toBeNull();
  });

  test("text pre Jarvisa nesie SMS aj výklad stĺpcov", () => {
    const t = textAuditSlovnika();
    expect(t.startsWith("<audit_slovnik>")).toBe(true);
    expect(t.endsWith("</audit_slovnik>")).toBe(true);
    expect(t).toContain("sms-odoslana");
    expect(t).toContain("payment_id");
    expect(t).toContain("UTC");
  });
});
