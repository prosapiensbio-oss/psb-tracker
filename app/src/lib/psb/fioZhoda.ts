import { fioKluc } from "./fio";

/**
 * UŽ TO MÁME? Ten istý pohyb má z API iný kľúč než z CSV.
 *
 * Z API je kľúč `fio:<ID pohybu>`, z exportu „Pohyby na všech účtech" (ktorý
 * ID nemá) `dátum|suma|protistrana`, a protistrana sa v oboch volá inak.
 * Preto: presný kľúč → a inak DEŇ A SUMA, po kusoch.
 *
 * Podľa dňa a sumy sa smie párovať LEN s bankovým riadkom BEZ ID. Riadok s ID
 * je iný pohyb, keď sa ID líši; hotovosť zo zošita nie je banka vôbec.
 * 20. 12. 2026 takto zmizlo 6 990 Kč od Martinka (v ten deň zaplatil 6 990 aj
 * Kral a už bol zapísaný) a 15. 12. bankových −2 000 (v zošite Jarek −2 000).
 */
export type Zhoda = { kluce: Set<string>; dvojice: Map<string, number> };

export type ZapisanyPohyb = { dedup_key: string; date: string; amount_czk: number; typ?: string | null };

const dvojicaKluc = (datum: string, suma: number) => `${datum.slice(0, 10)}|${suma}`;

export function zhodaZoZapisanych(riadky: ZapisanyPohyb[]): Zhoda {
  const dvojice = new Map<string, number>();
  for (const x of riadky) {
    if (String(x.dedup_key || "").startsWith("fio:") || x.typ === "hotovosť") continue;
    const k = dvojicaKluc(String(x.date), x.amount_czk);
    dvojice.set(k, (dvojice.get(k) || 0) + 1);
  }
  return { kluce: new Set(riadky.map((x) => x.dedup_key)), dvojice };
}

export function uzJeV(
  e: Zhoda,
  r: { id?: string; datum: string; suma: number; protistrana?: string; poradie?: number },
): boolean {
  if (e.kluce.has(fioKluc(r))) return true;
  if (!r.id) return false;
  const k = dvojicaKluc(r.datum, r.suma);
  const kolko = e.dvojice.get(k) || 0;
  if (kolko <= 0) return false;
  e.dvojice.set(k, kolko - 1);
  return true;
}
