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
  // Heslo aplikácie má vždy 16 písmen. 12. 12. 2026 sem omylom prišiel kľúč k AI — cudzí kľúč sa Googlu neposiela.
  if (!/^[a-z]{16}$/i.test(heslo)) return `Schránka ${GMAIL_ADRESA} nie je pripojená: uložené heslo nie je heslo aplikácie z Googlu (16 písmen).`;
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
