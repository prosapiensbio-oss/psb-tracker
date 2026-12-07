/**
 * OTÁZKY MESIACA OD NOVEMBRA 2026.
 *
 * Jerry, 2. 12. 2026: „sú nemasné neslané, dá sa na ne ľahko odpovedať nič
 * alebo neviem." Staré otázky sa pýtali naslepo („čo zásadné sa stalo?")
 * a k tomu, čo si mesiac predtým sľúbili, sa nikto nevrátil. Nové najprv
 * ukážu fakt a pýtajú sa len na to, čo Kokpit nevie. „Nič" je rozhodnutie
 * jedným klikom, nie veta.
 *
 * Staršie mesiace majú ďalej svoje štyri otázky — odpovede na ne sú hotové.
 */
import type { PersonKey } from "./vzas";

export const NOVE_OTAZKY_OD = "2026-11";
export const NIC = "Nič, čo by stálo za zápis.";
export const STAVY_SPLNENIA = ["Áno", "Čiastočne", "Nie"] as const;

export type DruhOtazky = "text" | "splnenie" | "slub";
export type OtazkaMesiaca = { id: string; q: string; pre?: PersonKey; druh: DruhOtazky; fakt?: string };

const STARE: OtazkaMesiaca[] = [
  { id: "stalo", q: "Čo zásadné sa tento mesiac stalo?", druh: "text" },
  { id: "jednorazove", q: "Čo z tržieb aj výdavkov bolo jednorazové a čo sa bude opakovať?", druh: "text" },
  { id: "rozhodnutia", q: "Čo sme sa tento mesiac rozhodli zmeniť — a čo to zatiaľ urobilo?", druh: "text" },
  { id: "buduci", q: "Čo prechádza do ďalšieho mesiaca?", druh: "text" },
];

type Odpovede = Record<string, string>;
const k = (id: string, kto: PersonKey) => `${id}__${kto}`;
const t = (o: Odpovede | undefined, id: string, kto: PersonKey) => String(o?.[k(id, kto)] ?? "").trim();
const dm = (iso: string) => `${Number(iso.slice(8, 10))}. ${Number(iso.slice(5, 7))}.`;
export const predoslyMesiac = (m: string): string => {
  const [r, me] = m.split("-").map(Number);
  return me === 1 ? `${r - 1}-12` : `${r}-${String(me - 1).padStart(2, "0")}`;
};
const jeDatum = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** Čo si človek sľúbil minulý mesiac. Pred novými otázkami to bola „Čo prechádza do ďalšieho mesiaca?" */
export function sluboval(predosle: Odpovede | undefined, kto: PersonKey): string {
  const s = t(predosle, "slub", kto);
  if (!s) return t(predosle, "buduci", kto);
  if (s === NIC) return "";
  const dok = t(predosle, "slubDo", kto), podla = t(predosle, "slubPodla", kto);
  return `${s}${jeDatum(dok) ? ` (do ${dm(dok)})` : ""}${podla ? ` — spoznáme podľa: ${podla}` : ""}`;
}

export function otazkyPre(mesiac: string, kto: PersonKey, predosle?: Odpovede): OtazkaMesiaca[] {
  if (mesiac < NOVE_OTAZKY_OD) return STARE;
  const slub = sluboval(predosle, kto);
  return [
    { id: "preco", q: "Čo za tým je a čo z toho sa budúci mesiac zopakuje?", druh: "text" },
    ...(slub ? [{ id: "splnene", q: "Splnilo sa to a čo to prinieslo?", druh: "splnenie" as const, fakt: `Minulý mesiac: „${slub}“` }] : []),
    kto === "jerry"
      ? { id: "skoda", q: "Čo nás tento mesiac zbytočne stálo peniaze alebo čas? Jedna konkrétna vec, pokojne vlastná chyba.", druh: "text" as const }
      : { id: "klient", q: "Ktorý klient ťa znepokojuje a prečo?", druh: "text" as const },
    { id: "slub", q: "Jedna vec do ďalšieho mesiaca, ktorú urobíš ty", druh: "slub" },
  ];
}

/**
 * Otázky, na ktoré človek ešte neodpovedal — ako veta, ktorá povie, ČO doplniť.
 * Sľub je zodpovedaný až s dátumom a znakom, že vyšiel.
 *
 * 6. 12. 2026: Terezka sľub napísala bez dátumu, appka ukázala „✓ Uložené"
 * a krok ďalej čakal na ňu. Holý text otázky nehovoril, že chýba dátum,
 * a vyzeralo to, že sa nič neuložilo.
 */
export function chybajuOdpovede(mesiac: string, kto: PersonKey, odpovede?: Odpovede, predosle?: Odpovede): string[] {
  if (mesiac < NOVE_OTAZKY_OD) return STARE.some((q) => t(odpovede, q.id, kto)) ? [] : ["otázky mesiaca"];
  const out: string[] = [];
  for (const q of otazkyPre(mesiac, kto, predosle)) {
    const v = t(odpovede, q.id, kto);
    if (q.druh === "splnenie") {
      const stav = t(odpovede, "splneneStav", kto);
      if (!stav || !v) out.push(`Minulý sľub: ${[!stav ? "klikni Áno / Čiastočne / Nie" : "", !v ? "napíš, čo to prinieslo" : ""].filter(Boolean).join(" a ")}`);
    } else if (q.druh === "slub") {
      if (v === NIC) continue;
      const diery = [!v ? "čo urobíš" : "", !jeDatum(t(odpovede, "slubDo", kto)) ? "do kedy (dátum)" : "", !t(odpovede, "slubPodla", kto) ? "podľa čoho spoznáme, že vyšla" : ""].filter(Boolean);
      // Sľub sa cituje (7. 12. 2026): Jerry videl „chýba dátum" a myslel, že ide
      // o jeho sľub, ktorý dátum mal — chýbal pri Terezkinom.
      const citat = v ? `„${v.length > 50 ? `${v.slice(0, 50).trim()}…` : v.trim()}“` : "";
      if (diery.length) out.push(`Jedna vec do ďalšieho mesiaca${citat ? ` ${citat}` : ""}: chýba ${diery.join(", ")}`);
    } else if (!v) out.push(q.q);
  }
  return out;
}

/** Sľuby z odpovedí ako rozhodnutia na overenie — pripomenú sa v daný deň. `null` = sľub nie je (zruší sa). */
export function slubyNaOverenie(mesiac: string, odpovede: Odpovede): { id: string; slub: { zaver: string; overit: string; overitDo: string } | null }[] {
  if (mesiac < NOVE_OTAZKY_OD) return [];
  return (["jerry", "terezka"] as PersonKey[])
    .filter((kto) => k("slub", kto) in odpovede)
    .map((kto) => {
      const s = t(odpovede, "slub", kto), dok = t(odpovede, "slubDo", kto), podla = t(odpovede, "slubPodla", kto);
      const ok = s && s !== NIC && jeDatum(dok);
      return { id: `slub-${mesiac}-${kto}`, slub: ok ? { zaver: s.slice(0, 600), overit: podla.slice(0, 600), overitDo: dok } : null };
    });
}

/** Komu sľub patrí; `null` = nie je to sľub z uzávierky. */
export const trenerSlubu = (id: string): "Jerry" | "Terezka" | null =>
  /^slub-\d{4}-\d{2}-terezka$/.test(id) ? "Terezka" : /^slub-\d{4}-\d{2}-jerry$/.test(id) ? "Jerry" : null;

/** Fakt nad prvou otázkou. Čísla sú z P&L a z mzdotvorných hodín, nie nový výpočet. */
export function faktMesiaca(v: { prijmy: [number, number]; zisk: [number, number]; hodiny: [number, number] }): string {
  const kc = (n: number) => `${Math.round(n).toLocaleString("cs-CZ").replace(/ /g, " ")} Kč`;
  const r = (a: number, b: number, f: (n: number) => string) => `${f(a)}, predtým ${f(b)} (${a - b >= 0 ? "+" : "−"}${f(Math.abs(a - b))})`;
  return `Príjmy ${r(v.prijmy[0], v.prijmy[1], kc)}. Zisk ${r(v.zisk[0], v.zisk[1], kc)}. Hodiny ${r(v.hodiny[0], v.hodiny[1], (n) => `${Math.round(n)}`)}.`;
}

const NAZVY: Record<string, string> = {
  preco: "Čo za tým je a čo sa zopakuje", splneneStav: "Splnil sa minulý sľub", splnene: "Čo minulý sľub priniesol",
  skoda: "Čo zbytočne stálo peniaze alebo čas", klient: "Znepokojujúci klient", slub: "Sľub do ďalšieho mesiaca",
  slubDo: "Sľub do dňa", slubPodla: "Podľa čoho spoznáme, že sľub vyšiel",
};
/** Názov odpovede do správy mesiaca a pre Jarvisa. */
export const nazovOdpovede = (kluc: string): string => {
  const [id, kto] = kluc.split("__");
  return NAZVY[id] && (kto === "jerry" || kto === "terezka") ? `${NAZVY[id]} (${kto === "jerry" ? "Jerry" : "Terezka"})` : kluc;
};
