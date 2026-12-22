/**
 * SÚHRN ŠTÚDIA PRE „OBAJA“ (Jerry, 22. 12. 2026). Vedľa Notifikácií stála pri
 * každom prepnutí tá istá Jerryho správa. „Obaja“ má povedať, koľko má dnes
 * kto tréningov a čo u koho horí. Skladá sa z kalendára a z Notifikácií,
 * bez AI, takže nič nestojí a je vždy čerstvý.
 */
import { TRAINERS, patriTrenerovi, type ClientAgg, type RegisterItem } from "./compute";
import { posunDen } from "./cas";

type Udalost = { trener: string; zaciatok: string; typ: string | null };
type Polozka = Pick<RegisterItem, "key" | "category" | "title" | "client" | "oKom" | "trener" | "tone" | "priority" | "acked">;

export type RiadokSuhrnu = {
  kto: string;
  /** Tréningy a úvodné: počet a časy prvého a posledného začiatku. */
  dnes: number; od: string; do: string;
  zajtra: number;
  /** Červené notifikácie od najdôležitejšej. */
  hori: { key: string; title: string }[];
  /** Otvorené notifikácie, ktoré nehoria. */
  pocka: number;
};
export type SuhrnStudia = { treneri: RiadokSuhrnu[]; /** Veci, ktoré nepatria len jednému. */ spolocne: Pick<RiadokSuhrnu, "hori" | "pocka"> };

export function suhrnStudia(udalosti: Udalost[], register: Polozka[], clients: Record<string, Pick<ClientAgg, "primaryTrainer">>, den: string): SuhrnStudia {
  const zajtra = posunDen(den, 1);
  const otvorene = register.filter((r) => !r.acked).sort((a, b) => a.priority - b.priority);
  // Vec, ktorá patrí obom (bez klienta, klient tretieho trénera), sa počíta raz — v spoločných.
  const koho = (r: Polozka) => {
    const komu = TRAINERS.filter((t) => patriTrenerovi(r, clients, t));
    return komu.length === 1 ? komu[0] : "";
  };
  const veci = (kto: string) => {
    const moje = otvorene.filter((r) => koho(r) === kto);
    const hori = moje.filter((r) => r.tone === "red").map((r) => ({ key: r.key, title: r.title }));
    return { hori, pocka: moje.length - hori.length };
  };
  const treneri = TRAINERS.map((kto) => {
    const t = udalosti.filter((u) => u.trener === kto && (u.typ === "trening" || u.typ === "uvodny")).map((u) => u.zaciatok).sort();
    const dnes = t.filter((z) => z.startsWith(den)).map((z) => z.slice(11, 16));
    return { kto, dnes: dnes.length, od: dnes[0] || "", do: dnes[dnes.length - 1] || "", zajtra: t.filter((z) => z.startsWith(zajtra)).length, ...veci(kto) };
  });
  return { treneri, spolocne: veci("") };
}

export const treningov = (n: number) => (n === 0 ? "žiadny tréning" : n === 1 ? "1 tréning" : n < 5 ? `${n} tréningy` : `${n} tréningov`);
export const veciSlovom = (n: number) => `${n} ${n === 1 ? "vec" : n < 5 ? "veci" : "vecí"}`;
export const pockaSlovom = (n: number) => `${veciSlovom(n)} ${n > 1 && n < 5 ? "počkajú" : "počká"}`;
