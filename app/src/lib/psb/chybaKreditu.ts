/**
 * Došiel kredit na Anthropic API? Hláška „skontroluj kredit/kľúč" poslala
 * Jerryho hádať (2. 1. 2027), hoci server presný dôvod poslal v detaile.
 */
export const ODKAZ_KREDIT = "https://platform.claude.com/settings/billing";

export function hlaskaKreditu(detail?: string): string | null {
  return /credit balance|out of credits|billing_error/i.test(detail || "")
    ? `⚠️ Došiel kredit, preto neviem odpovedať. [Dobiť kredit](${ODKAZ_KREDIT}) a potom sa spýtaj znova.`
    : null;
}
