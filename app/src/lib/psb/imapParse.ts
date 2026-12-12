/**
 * Čítanie IMAP odpovedí — bez socketov, aby sa dalo testovať.
 *
 * `imap.ts` importuje `cloudflare:sockets`, ktorý existuje len v runtime
 * workera; testy pod bunom ho nenačítajú a celý súbor by bol pre ne
 * neviditeľný. Rozobratie odpovede je pritom presne tá časť, ktorá sa môže
 * pokaziť ticho — dekódovaný predmet sa nemá ako „skoro podariť".
 */

const TD = new TextDecoder();

export type ImapSprava = {
  uid: string;
  od: string;
  predmet: string;
  datum: string;
  komu: string;
  /** Reply-To. Formulár na webe posiela mail zo SVOJEJ adresy a človeka dá sem. */
  odpovedat: string;
  text: string;
};

/** Mesiace v tvare, aký chce IMAP SEARCH SINCE (01-Jan-2026). */
const MESIACE = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Kam až sa schránka dočítala. UID platí len v rámci jedného UIDVALIDITY. */
export type KurzorSchranky = { uid: number; validity: string };

/** `[UIDVALIDITY n]` z odpovede na SELECT; prázdne, keď ho server neposlal. */
export const uidValidity = (selectOdpoved: string): string =>
  /\[UIDVALIDITY (\d+)\]/i.exec(selectOdpoved)?.[1] || "";

/**
 * Ktoré správy z výsledku SEARCH čítať.
 *
 * Do 1. 11. 2026 sa bralo vždy najnovších `limit` — keď ich medzi dvoma behmi
 * prišlo viac, tie staršie sa neprečítali nikdy. Teraz: keď je nových viac než
 * `limit`, berú sa od NAJSTARŠEJ neprečítanej a zvyšok počká na ďalší beh
 * (strop na beh ostáva, kvôli limitu CPU). Keď sa nové zmestia, správanie je
 * ako doteraz: posledných `limit`, takže panel v Údajoch ukazuje aj nedávno
 * vyradené a dopyt sa dá dohľadať.
 */
export function vyberUidy(uids: string[], limit: number, kurzor = 0): { vybrane: string[]; zostava: number; novyKurzor: number } {
  const zoradene = [...uids].map(Number).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  const nove = zoradene.filter((n) => n > kurzor);
  const vybrane = nove.length > limit ? nove.slice(0, limit) : zoradene.slice(-limit);
  return {
    vybrane: vybrane.map(String),
    zostava: Math.max(0, nove.length - limit),
    novyKurzor: Math.max(kurzor, vybrane[vybrane.length - 1] ?? 0),
  };
}

export function imapDatum(d: Date): string {
  return `${String(d.getUTCDate()).padStart(2, "0")}-${MESIACE[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
}

/**
 * Gmail posiela telo PRED hlavičkou (poradie si určuje server), Websupport
 * naopak. Všetko nižšie počíta s hlavičkou na začiatku, tak sa to otočí tu.
 */
function hlavickaPrva(r: string): string {
  const t = r.search(/BODY\[TEXT\]/i);
  const h = r.search(/BODY\[HEADER\.FIELDS/i);
  if (t < 0 || h < 0 || h < t) return r;
  const m = /^([\s\S]*?)(BODY\[TEXT\](?:<\d+>)? \{\d+\}\r?\n)([\s\S]*)(BODY\[HEADER\.FIELDS[^\]]*\] \{\d+\}\r?\n)([\s\S]*)$/i.exec(r);
  if (!m) return r;
  return `${m[1]}${m[4]}${m[5].split(/\r?\n\r?\n/)[0]}\r\n\r\n ${m[2]}${m[3].trimEnd()}\r\n)\r\nk0 OK`;
}

/** Z odpovede FETCH vytiahne hlavičky a začiatok textu. */
export function rozoberOdpoved(odpoved: string, maxZnakov = 3000): Omit<ImapSprava, "uid"> {
  const r = hlavickaPrva(odpoved);
  const hlavicka = (meno: string) => {
    const m = new RegExp(`^${meno}:\\s*(.*(?:\\r\\n[ \\t].*)*)`, "im").exec(r);
    return m ? dekoduj(m[1].replace(/\r\n[ \t]+/g, " ").trim()) : "";
  };
  // Telo je posledný literál v odpovedi; hlavičky sú v tom prvom.
  const casti = r.split(/\{\d+\}\r?\n/);
  let text = casti.length > 2 ? casti[casti.length - 1] : "";
  // Server za telo dopíše uzatváraciu zátvorku a riadok „k4 OK FETCH…".
  // Bez odstránenia by sa vlastná odpoveď servera stala poznámkou k dopytu.
  text = text.replace(/\r?\n\)?\r?\n?[A-Za-z]\d+ (OK|NO|BAD)[\s\S]*$/, "").replace(/\r?\n\)\s*$/, "");
  // Jednodielny mail má kódovanie v hlavnej hlavičke (keď sa o ňu pýtalo) — bez nej by ostal base64.
  const kod = /^Content-Transfer-Encoding:\s*(\S+)/im.exec(casti[1] || "")?.[1];
  if (kod && !/^--\S{6,}\s*$/m.test(text)) text = `Content-Type: ${/^Content-Type:\s*([^;\r\n]+)/im.exec(casti[1])?.[1] || "text/plain"}\r\nContent-Transfer-Encoding: ${kod}\r\n\r\n${text}`;
  return {
    od: hlavicka("From"),
    komu: hlavicka("To"),
    predmet: hlavicka("Subject"),
    odpovedat: hlavicka("Reply-To"),
    datum: hlavicka("Date"),
    text: dekodujTelo(text).slice(0, maxZnakov),
  };
}

/**
 * Dekóduje `=?UTF-8?B?…?=` a `=?UTF-8?Q?…?=` v hlavičkách.
 *
 * Bez toho by z „Dotaz na úvodní trénink" bola v Kokpite šifra a dopyt by sa
 * nedal prečítať.
 */
export function dekoduj(s: string): string {
  // Dlhý predmet príde rozsekaný na viac kúskov `=?…?= =?…?=`. Medzera medzi
  // nimi NIE JE text (RFC 2047) a kúsok sa vie rozseknúť aj uprostred písmena:
  // „ProSapie ns", „reklamní ho" (Jerry, 26. 11. 2026). Susedné kúsky sa preto
  // najprv zlepia na bajty a dekódujú až spolu.
  const SLOVO = /=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g;
  const naBajty = (druh: string, data: string): string | null => {
    try {
      if (druh.toUpperCase() === "B") return atob(data);
      return data.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_m: string, h: string) => String.fromCharCode(parseInt(h, 16)));
    } catch { return null; }
  };
  return s.replace(/=\?[^?]+\?[BbQq]\?[^?]*\?=(?:\s*=\?[^?]+\?[BbQq]\?[^?]*\?=)*/g, (beh) => {
    let bajty = "";
    for (const m of beh.matchAll(SLOVO)) {
      const b = naBajty(m[2], m[3]);
      if (b === null) return beh;
      bajty += b;
    }
    return zBajtov(bajty);
  }).replace(/\s+/g, " ").trim();
}

/** Z reťazca, kde jeden znak = jeden bajt, spraví text v UTF-8. */
function zBajtov(s: string): string {
  try { return TD.decode(Uint8Array.from(s, (c) => c.charCodeAt(0))); } catch { return s; }
}

/**
 * Telo správy na jednu čitateľnú poznámku.
 *
 * PREČO CELÝ MIME A NIE LEN ODSTRÁNENIE ZNAČIEK
 *
 * `BODY[TEXT]` vráti telo tak, ako je v schránke — a to je pri väčšine pošty
 * viacdielna zásielka: oddeľovače `--b1=…`, hlavičky každého dielu a až potom
 * text, často zakódovaný v base64. Prvý pokus 21. 9. 2026 to bral ako jeden
 * reťazec a z dopytu Josefa Pávka sa stala poznámka
 * „--b1=_l6zOgx… Content-Type: text/plain … NOV? TEST POSTURY … Jm?no".
 * Nečitateľná poznámka je pritom to jediné, čo o dopyte zostane.
 *
 * Preto: nájdi diely, vezmi ten textový, dekóduj ho podľa JEHO hlavičky
 * a hlavičky dielu zahoď.
 */
export function dekodujTelo(s: string): string {
  const textovy = textovyDiel(String(s || ""), 0);
  if (!textovy) return "";
  let t = dekodujObsah(textovy.telo, textovy.kodovanie);

  if (/<\/?(p|div|br|html|table)\b/i.test(t)) {
    t = t.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|title)\b[\s\S]*?(<\/\1>|$)/gi, " ")
      .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, "\n")
      .replace(/<[^>]+>/g, " ");
  }

  return t.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'")
    .replace(/\r/g, "")
    .split("\n").map((r) => r.replace(/[ \t]+/g, " ").trim()).join("\n")
    .replace(/\n{3,}/g, "\n\n").trim();
}

type Diel = { typ: string; kodovanie: string; telo: string };

/**
 * Textový diel aj VNORENÝ. Odpoveď z Gmailu na náš mail s logom je
 * `multipart/related` → `multipart/alternative` → text. Bez zanorenia karta
 * ukázala Jakubovi Grimovi (26. 11. 2026) celú obálku: „--0000…
 * Content-Type: text/plain…" a pod tým aj HTML diel.
 */
function textovyDiel(raw: string, hlbka: number): Diel | undefined {
  const diely = mimeDiely(raw);
  const priamy = diely.find((d) => /text\/plain/i.test(d.typ)) || diely.find((d) => /text\/html/i.test(d.typ));
  if (priamy) return priamy;
  if (hlbka < 4) {
    for (const d of diely.filter((x) => /^multipart\//i.test(x.typ))) {
      const vnoreny = textovyDiel(d.telo, hlbka + 1);
      if (vnoreny) return vnoreny;
    }
  }
  return diely[0];
}

/**
 * Rozdelí telo na MIME diely. Keď žiadne oddeľovače nie sú, je to jeden diel.
 *
 * Posledný diel býva odrezaný — sťahuje sa len prvých 3 000 znakov, aby sa
 * z jednej správy nestala stránka textu. To je v poriadku: do poznámky ide
 * aj tak len začiatok.
 */
export function mimeDiely(raw: string): Diel[] {
  const hranica = /^--([A-Za-z0-9'()+_,\-./:=?]{6,})\s*$/m.exec(raw);
  if (!hranica) return [{ ...hlavickyDielu(raw), telo: bezHlaviciek(raw) }];
  const kusy = raw.split(new RegExp(`^--${hranica[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(--)?\\s*$`, "m"));
  const out: Diel[] = [];
  for (const k of kusy.slice(1)) {
    if (!k || !k.trim() || k.trim() === "--") continue;
    out.push({ ...hlavickyDielu(k), telo: bezHlaviciek(k) });
  }
  return out.length ? out : [{ ...hlavickyDielu(raw), telo: bezHlaviciek(raw) }];
}

function hlavickyDielu(k: string): { typ: string; kodovanie: string } {
  const hlava = k.split(/\r?\n\r?\n/)[0] || "";
  const typ = /content-type:\s*([^;\r\n]+)/i.exec(hlava)?.[1]?.trim() || "text/plain";
  const kodovanie = /content-transfer-encoding:\s*([^;\r\n]+)/i.exec(hlava)?.[1]?.trim().toLowerCase() || "";
  return { typ, kodovanie };
}

/** Diel má vlastné hlavičky oddelené prázdnym riadkom — tie do poznámky nepatria. */
function bezHlaviciek(k: string): string {
  const m = /\r?\n\r?\n/.exec(k);
  if (m && /^(\s*[A-Za-z-]+:\s)/.test(k.trimStart())) return k.slice(m.index + m[0].length);
  return k;
}

/**
 * Dekóduje obsah dielu podľa jeho hlavičky.
 *
 * Bez hlavičky sa háda podľa obsahu — ale opatrne: zo socketu prichádza text
 * UŽ dekódovaný ako UTF-8 a druhý preklad by z „Dobrý" spravil „Dobr?".
 * Preto sa preklad z bajtov robí len tam, kde sú naozaj `=XX` značky.
 */
function dekodujObsah(t: string, kodovanie: string): string {
  if (kodovanie === "base64") {
    // Telo býva odrezané uprostred štvorice; bez zarovnania by atob odmietol celé.
    const cisty = t.replace(/\s+/g, "").replace(/=+$/, "");
    try { return zBajtov(atob(cisty.slice(0, cisty.length - (cisty.length % 4 === 1 ? 1 : 0)))); } catch { return t; }
  }
  if (kodovanie === "quoted-printable" || (!kodovanie && /=[0-9A-Fa-f]{2}/.test(t))) {
    const rozbalene = t.replace(/=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
    return /[\u0080-\u00ff]/.test(rozbalene) ? zBajtov(rozbalene) : rozbalene;
  }
  return t;
}

/**
 * Priečinok koša z odpovede `LIST "" "*"`. Prednosť má označenie `\\Trash`
 * (RFC 6154), potom meno. Bez koša sa nemaže — radšej nič než navždy.
 */
export function kosZoZoznamu(odpoved: string): string | null {
  const riadky = odpoved.split(/\r?\n/).filter((r) => /^\* LIST /i.test(r));
  const meno = (r: string) => {
    const m = /^\* LIST \([^)]*\) (?:"[^"]*"|NIL) (?:"((?:[^"\\]|\\.)*)"|(\S+))\s*$/i.exec(r);
    return m ? (m[1] ?? m[2] ?? "").replace(/\\(.)/g, "$1") : null;
  };
  const oznaceny = riadky.find((r) => /\\Trash\b/i.test(r));
  if (oznaceny) return meno(oznaceny);
  for (const r of riadky) {
    const n = meno(r);
    if (n && /(^|[./])(trash|deleted items|deleted messages|ko[šs])$/i.test(n)) return n;
  }
  return null;
}
