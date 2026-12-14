/**
 * Komu kedy odišla SMS — blok pre Jarvisa.
 *
 * Jerry, 14. 12. 2026: „poslal som Gažovi SMS?" Jarvis odpovedal, že appka
 * bežné SMS „neloguje" — pritom tá SMS odišla v to ráno o 9:00 a v
 * `vzas_audit` stála (`sms-odoslana`, „Peter Gažo · +421…"). Nevedel,
 * kde hľadať: schéma o SMS v audite nehovorila a meno klienta je v stĺpci,
 * ktorý sa volá `payment_id`. Preto mu to appka dáva hotové, ako `<sms>`.
 *
 * Text správy sa neukladá nikde (brána ho drží, Kokpit nie) — to sa musí
 * povedať, inak si ho Jarvis domyslí.
 */
import { terazPraha } from "./cas";

export type SmsRiadok = { at: string; action: string; predmet: string | null; actor: string | null; neu: string | null; chyba: string | null };

/** Čo ktorá akcia znamená — slovami, ktoré použije Jarvis v odpovedi. */
export const DRUH_SMS: Record<string, string> = {
  "sms-odoslana": "o hodinách / balíčku (odkaz /v/)",
  "sms-hromadna": "hromadná správa",
  "sms-dotaznik": "dotazník",
  "sms-uvodny": "pred úvodným tréningom (odkaz /u/)",
  "sms-ponuka": "ponuka termínov",
  "sms-kalendar": "kalendár na odber",
  "sms-fotky": "fotky (odkaz /f/)",
  "sms-anamneza": "anamnéza",
  "sms-faktura": "faktúra",
  "sms-narodeniny": "narodeniny",
  "sms-zmluva": "zmluva",
  "sms-zlyhala": "NEODIŠLA — chyba brány",
};

/** Dni, za ktoré sa SMS posielajú do kontextu. */
export const SMS_DNI = 45;

export function textSmsPrehladu(riadky: SmsRiadok[]): string {
  const r = riadky.filter((x) => x.action in DRUH_SMS);
  const hlava = [
    "<sms>",
    `SMS z Kokpitu za posledných ${SMS_DNI} dní, najnovšie hore. Čas je pražský. Každá SMS odoslaná z Kokpitu (aj bežná o hodinách, nielen pri úvodnom) sa zapisuje sem — v DB je to vzas_audit, action 'sms-*', klient a číslo v stĺpci payment_id („Meno · číslo“).`,
    "Na otázku „poslal som X SMS?“ odpovedz z tohto zoznamu: kedy, aký druh, kto poslal. Keď tu klient nie je, povedz, že z Kokpitu mu za posledných " + SMS_DNI + " dní SMS neodišla — SMS poslaná z vlastného telefónu sa do Kokpitu nedostane. Text správy Kokpit neukladá, nedomýšľaj ho.",
  ];
  if (!r.length) return [...hlava, "(žiadna SMS)", "</sms>"].join("\n");
  const riadok = (x: SmsRiadok) => {
    const kedy = terazPraha(new Date(x.at)).replace("T", " ");
    const [klient, cislo, ...navyse] = String(x.predmet || "").split(" · ");
    const pre = /pre: (.+)$/.exec(x.neu || "")?.[1];
    const chyba = x.action === "sms-zlyhala" && x.chyba ? ` (${x.chyba.slice(0, 80)})` : "";
    return `- ${kedy} · ${klient || "?"}${cislo ? ` · ${cislo}` : ""} · ${DRUH_SMS[x.action]}${navyse.length ? ` (${navyse.join(", ")})` : ""}${chyba}${pre ? ` · pre: ${pre}` : ""} · poslal ${x.actor || "?"}`;
  };
  return [...hlava, ...r.map(riadok), "</sms>"].join("\n");
}
