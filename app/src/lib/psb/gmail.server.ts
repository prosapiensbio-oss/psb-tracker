import { bindings } from "../bindings.server";
import { GMAIL_ADRESA, gmailDopyt, gmailPreJarvisa } from "./gmail";
import { stiahniSpravy } from "./imap";

/**
 * Nové maily z Gmailu ako text pre Jarvisa. Heslo aplikácie je tajomstvo
 * workera (`GMAIL_HESLO`), nikdy nie v databáze. `null` = schránka nie je
 * pripojená; chyba sa vráti slovom, aby si Jarvis obsah nedomýšľal.
 */
export async function citajGmail(dni: number, hladaj = "", limit = 12, znakov = 900): Promise<string | null> {
  const heslo = (bindings().GMAIL_HESLO || "").replace(/\s+/g, "");
  if (!heslo) return null;
  try {
    const { spravy } = await stiahniSpravy({
      host: "imap.gmail.com", user: GMAIL_ADRESA, heslo, odKedy: new Date(), limit,
      // Kurzor nikto nevedie — berie sa vždy posledných `limit`, nie najstarších.
      najnovsie: true, gmail: gmailDopyt(dni, hladaj),
    });
    return gmailPreJarvisa(spravy, znakov);
  } catch (e) {
    return `Schránku ${GMAIL_ADRESA} sa nepodarilo prečítať: ${String((e as Error)?.message || e).slice(0, 160)}`;
  }
}
