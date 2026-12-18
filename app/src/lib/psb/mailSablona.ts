import { oslovenieKlienta } from "./oslovenie";

/**
 * VZHĽAD MAILU A — zelené pásy cez celú šírku, krémové telo (Jerry, 4. 11. 2026: „vzhľad A",
 * „dúfam že ten mail nebude text na bielom pozadí").
 *
 * Text sa píše obyčajne, šablónu nikto neupravuje:
 *   Ahoj {oslovení},           {oslovení} doplní meno v 5. páde
 *   **tučné**                  tučné písmo
 *   [text](https://…)          odkaz; ak je sám na riadku, je z neho tlačidlo
 *   > Veta                     zvýraznená veta so zelenou čiarou
 *   ## Nadpis + riadky „- "    zelený box s fajkami
 *   ![popis](https://…)        obrázok
 *
 * Označenie a odhlásenie sú navrchu aj v päte (Jerry, 4. 11. 2026). Všetko je
 * escapované: text mailu sa nedá zneužiť na vloženie HTML.
 */

export const DRUHY_MAILU: Record<string, string> = {
  bolest: "PROČ TĚ TO BOLÍ",
  pribeh: "PŘÍBĚH KLIENTA",
  zaujimavost: "ZAJÍMAVOST Z TĚLA",
  mytus: "MÝTUS",
  novinka: "NOVINKA",
  otazka: "OTÁZKA",
  darcek: "DÁREK",
  vanoce: "VESELÉ VÁNOCE · DÁREK",
};

/**
 * VIANOČNÝ VZHĽAD (Jerry, 18. 12. 2026: „vyhráva C" z navrhy-kokpitu/mailer-vianoce.html).
 * Zapína ho druh `vanoce`, nič iné. Vločky s hviezdou a záveje sú PNG z public/mail:
 * Gmail SVG nezobrazí a pozíciu (position:absolute) zahadzuje, preto žiadne vločky
 * rozhádzané po hlavičke. Box s cenami je lístok: položky „názov – cena" vľavo,
 * položka „Platí …" ide do červeného útržku.
 */
export const jeVianocny = (druh: string) => druh === "vanoce";

export type VstupMailu = {
  druh: string;
  predmet?: string;
  nadpis: string;
  predhlavicka?: string;
  telo: string;
  meno?: string;
  odhlasitUrl: string;
  /** „kvůli tréninku u nás" — prečo to ten človek dostáva. */
  dovodVMaili?: string;
  /** Základ adresy, z ktorej sa berie logo a písmo. */
  zaklad?: string;
  /** Potvrdzovací mail nie je obchodné oznámenie a nemá odhlásenie. */
  bezOznacenia?: boolean;
  /** Text pod tlačidlom v päte potvrdzovacieho mailu. */
  pataText?: string;
};

const ZAKLAD = "https://kokpit.prosapiensbio.workers.dev";
const SANS = "'Open Sans',Arial,Helvetica,sans-serif";
const HEAD = "Agrandir,'Helvetica Neue',Arial,sans-serif";

const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const bezpecnaUrl = (u: string) => (/^https?:\/\//i.test(u.trim()) ? u.trim() : "");

/** „Ahoj {oslovení}," → „Ahoj Martine,"; bez mena „Ahoj,". */
export function dosadOslovenie(text: string, meno?: string): string {
  const o = oslovenieKlienta(meno || "");
  return text
    .replace(/[ \t]*\{osloven[ií]\}/giu, o ? ` ${o}` : "")
    .replace(/^ +/gm, "");
}

const riadok = (s: string): string => {
  let v = esc(s);
  v = v.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  v = v.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t: string, u: string) => {
    const url = bezpecnaUrl(u.replace(/&amp;/g, "&"));
    return url ? `<a href="${esc(url)}" style="color:#2D7D5A;font-weight:700">${t}</a>` : t;
  });
  return v;
};

export type BlokMailu =
  | { typ: "odsek"; riadky: string[] }
  | { typ: "veta"; text: string }
  | { typ: "box"; nadpis: string; polozky: string[] }
  | { typ: "tlacidlo"; text: string; url: string }
  | { typ: "obrazok"; popis: string; url: string };

export function blokyMailu(telo: string): BlokMailu[] {
  const bloky: BlokMailu[] = [];
  for (const kus of String(telo || "").replace(/\r/g, "").split(/\n{2,}/)) {
    const riadky = kus.split("\n").map((r) => r.trim()).filter(Boolean);
    if (!riadky.length) continue;
    const tl = riadky.length === 1 ? /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(riadky[0]) : null;
    if (tl && bezpecnaUrl(tl[2])) { bloky.push({ typ: "tlacidlo", text: tl[1], url: bezpecnaUrl(tl[2]) }); continue; }
    const ob = riadky.length === 1 ? /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(riadky[0]) : null;
    if (ob && bezpecnaUrl(ob[2])) { bloky.push({ typ: "obrazok", popis: ob[1], url: bezpecnaUrl(ob[2]) }); continue; }
    if (riadky.every((r) => r.startsWith(">"))) {
      bloky.push({ typ: "veta", text: riadky.map((r) => r.replace(/^>\s*/, "")).join(" ") });
      continue;
    }
    const polozky = riadky.filter((r) => /^[-–•]\s+/.test(r));
    const hlavicka = riadky.find((r) => r.startsWith("## "));
    if (polozky.length && polozky.length + (hlavicka ? 1 : 0) === riadky.length) {
      bloky.push({
        typ: "box",
        nadpis: hlavicka ? hlavicka.slice(3).trim() : "",
        polozky: polozky.map((r) => r.replace(/^[-–•]\s+/, "")),
      });
      continue;
    }
    bloky.push({ typ: "odsek", riadky });
  }
  return bloky;
}

/** „Platí 6 měsíců, uplatní ho…" → { velke: "6 měsíců", male: "uplatní ho…" }. */
export function utrzokListka(polozka: string): { velke: string; male: string } | null {
  const m = /^Platí\s+([^,]+?)(?:\s*,\s*(.+))?$/iu.exec(polozka.trim());
  return m ? { velke: m[1].trim(), male: (m[2] || "").trim() } : null;
}

const listokHtml = (b: { nadpis: string; polozky: string[] }): string => {
  const utrzok = b.polozky.map(utrzokListka).find(Boolean) || null;
  const riadky = b.polozky.filter((p) => !utrzokListka(p)).map((p) => {
    const i = p.lastIndexOf(" – ");
    const [nazov, cena] = i > 0 ? [p.slice(0, i), p.slice(i + 3)] : [p, ""];
    return `<tr><td style="border-top:1px solid #E3DED0;padding:10px 0 0;font-size:15px;line-height:1.4">${riadok(nazov)}</td><td align="right" style="border-top:1px solid #E3DED0;padding:10px 0 0 12px;font-size:15px;font-weight:700;white-space:nowrap">${riadok(cena)}</td></tr>`;
  }).join("");
  const lavy = `<td class="listok-l" valign="top" bgcolor="#FFFFFF" style="background:#fff;border-radius:${utrzok ? "12px 0 0 12px" : "12px"};padding:18px 20px">${
    b.nadpis ? `<div style="font:700 11px/1 ${SANS};letter-spacing:2px;color:#2D7D5A;text-transform:uppercase;margin-bottom:2px">${riadok(b.nadpis)}</div>` : ""
  }<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${riadky}</table></td>`;
  const pravy = utrzok
    ? `<td class="listok-p" valign="middle" width="170" bgcolor="#B94A3A" style="background:#B94A3A;color:#fff;border-radius:0 12px 12px 0;border-left:2px dashed #E3A79C;padding:18px">
<div style="font:700 11px/1 ${SANS};letter-spacing:2px;color:#F6D9D3">PLATÍ</div>
<div style="font:700 28px/1.1 ${HEAD};color:#fff;margin-top:8px">${riadok(utrzok.velke)}</div>${
        utrzok.male ? `<div style="font:12px/1.4 ${SANS};color:#F6E4E0;margin-top:8px">${riadok(utrzok.male)}</div>` : ""
      }</td>`
    : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;border-collapse:separate"><tr>${lavy}${pravy}</tr></table>`;
};

const blokHtml = (b: BlokMailu, vianocny = false): string => {
  if (vianocny && b.typ === "box") return listokHtml(b);
  switch (b.typ) {
    case "odsek":
      return `<p style="margin:0 0 18px">${b.riadky.map(riadok).join("<br>")}</p>`;
    case "veta":
      return `<div style="border-left:4px solid #2D7D5A;padding:2px 0 2px 16px;font:700 22px/1.25 ${HEAD};margin:0 0 18px">${riadok(b.text)}</div>`;
    case "box":
      return `<div style="background:#E3EADB;border-radius:14px;padding:16px 18px;margin:0 0 20px">${
        b.nadpis ? `<div style="font:700 14px/1.3 ${SANS};color:#2D7D5A;margin-bottom:8px">${riadok(b.nadpis)}</div>` : ""
      }${b.polozky.map((p) => `<div style="padding:4px 0 4px 18px;font-size:15px;line-height:1.5"><span style="color:#2D7D5A;font-weight:700;margin-left:-18px;display:inline-block;width:18px">✓</span>${riadok(p)}</div>`).join("")}</div>`;
    case "tlacidlo":
      return `<div style="margin:0 0 22px"><a href="${esc(b.url)}" style="display:inline-block;background:#2D7D5A;color:#fff;text-decoration:none;font:700 15px/1 ${SANS};padding:15px 26px;border-radius:32px">${esc(b.text)}</a></div>`;
    case "obrazok":
      return `<img src="${esc(b.url)}" alt="${esc(b.popis)}" width="536" style="display:block;width:100%;height:auto;border-radius:12px;margin:0 0 20px">`;
  }
};

export function mailHtml(v: VstupMailu): string {
  const zaklad = v.zaklad || ZAKLAD;
  const logo = `${zaklad}/znacka-napis-mail.png`;
  const kicker = DRUHY_MAILU[v.druh] || "";
  const odhl = esc(v.odhlasitUrl);
  const vianoce = jeVianocny(v.druh);
  const telo = blokyMailu(dosadOslovenie(v.telo, v.meno)).map((b) => blokHtml(b, vianoce)).join("");
  // Vzhľad A s pásmi cez celú šírku (Jerry, 6. 11. 2026: „vyhráva A"). Karta
  // 600 bodov nechávala v Gmaile na počítači okolo seba prázdnu plochu; pásy
  // idú od kraja po kraj a text ostáva v stĺpci 640 bodov, aby sa dobre čítal.
  const stlpec = (vnutro: string, pad: string) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px"><tr><td class="pad" style="padding:${pad}">${vnutro}</td></tr></table></td></tr></table>`;
  const pas = (farba: string, vnutro: string) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${farba}" style="background:${farba}"><tr><td>${vnutro}</td></tr></table>`;
  const horny = v.bezOznacenia ? "" :
    `<div style="font:12px/1.5 ${SANS};color:#9FBCA9;text-align:right;padding-top:10px">Obchodní sdělení ProSapiens Biomechanic · <a href="${odhl}" style="color:#fff;font-weight:700">Odhlásit se jedním klikem</a></div>`;
  const pata = v.bezOznacenia
    ? `Mgr. Filip Stráňavský, ProSapiens Biomechanic, Brno<br>${esc(v.pataText || "")}`
    : `Mgr. Filip Stráňavský, ProSapiens Biomechanic, Brno<br>${v.dovodVMaili ? `Tento e-mail dostáváš ${esc(v.dovodVMaili)}. ` : ""}<a href="${odhl}" style="color:#fff;font-weight:700">Odhlásit se jedním klikem</a>`;
  const pred = v.predhlavicka
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(v.predhlavicka)}</div>` : "";
  const hlavicka = `${horny}<div style="padding:${v.bezOznacenia ? "26px" : "18px"} 0 34px"><img src="${logo}" width="170" alt="ProSapiens Biomechanic" style="display:block;width:170px;height:auto">${kicker ? `<div style="font:700 12px/1 ${SANS};letter-spacing:2px;color:#9FBCA9;margin-top:24px">${esc(kicker)}</div>` : ""}<div class="h1" style="font:700 36px/1.14 ${HEAD};color:#fff;margin-top:10px">${esc(v.nadpis)}</div></div>`;
  const hlavickaVianoc = `${horny}<div style="padding:20px 0 26px;text-align:center"><img src="${logo}" width="150" alt="ProSapiens Biomechanic" style="display:inline-block;width:150px;height:auto"><img src="${zaklad}/mail/vanoce-vlocky.png" width="576" alt="" style="display:block;width:100%;max-width:576px;height:auto;margin:6px auto 0">${kicker ? `<div style="font:700 12px/1 ${SANS};letter-spacing:2px;color:#9FBCA9;margin-top:4px">${esc(kicker)}</div>` : ""}<div class="h1" style="font:700 36px/1.14 ${HEAD};color:#fff;margin:10px auto 0;max-width:480px">${esc(v.nadpis)}</div></div>`;
  const zaveje = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1A2E24" style="background:#1A2E24"><tr><td style="line-height:0;font-size:0"><img src="${zaklad}/mail/vanoce-zaveje.png" width="1280" height="46" alt="" style="display:block;width:100%;height:46px"></td></tr></table>`;
  const hviezdy = `<div style="font:14px/1 ${SANS};color:#C9A45C;letter-spacing:10px;text-align:center;margin-bottom:12px">★★★</div>`;
  return `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(v.predmet || v.nadpis)}</title><style>@font-face{font-family:Agrandir;src:url(${zaklad}/agrandir.woff2) format("woff2");font-weight:100 900}body{margin:0}@media(max-width:480px){.h1{font-size:28px!important}.pad{padding-left:20px!important;padding-right:20px!important}.listok-l,.listok-p{display:block!important;width:auto!important}.listok-l{border-radius:12px 12px 0 0!important}.listok-p{border-radius:0 0 12px 12px!important;border-left:0!important;border-top:2px dashed #E3A79C!important}}</style></head><body style="margin:0;background:#F6F3EA">${pred}${
    pas("#1A2E24", stlpec(vianoce ? hlavickaVianoc : hlavicka, "0 32px"))
  }${vianoce ? zaveje : ""}${
    pas("#F6F3EA", stlpec(`<div style="color:#1A2E24;font:17px/1.65 ${SANS}">${telo}</div>`, vianoce ? "22px 32px 14px" : "30px 32px 14px"))
  }${
    pas("#1A2E24", stlpec(`${vianoce ? hviezdy : ""}<div style="font:12px/1.6 ${SANS};color:#9FBCA9;text-align:center">${pata}</div>`, "22px 32px 26px"))
  }</body></html>`;
}

/** Textová verzia: lepšie doručovanie a čitateľnosť bez HTML. */
export function mailText(v: VstupMailu): string {
  const bloky = blokyMailu(dosadOslovenie(v.telo, v.meno)).map((b) => {
    const cisti = (s: string) => s.replace(/\*\*/g, "").replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1 ($2)");
    switch (b.typ) {
      case "odsek": return b.riadky.map(cisti).join("\n");
      case "veta": return cisti(b.text);
      case "box": return [b.nadpis && cisti(b.nadpis), ...b.polozky.map((p) => `- ${cisti(p)}`)].filter(Boolean).join("\n");
      case "tlacidlo": return `${b.text}: ${b.url}`;
      case "obrazok": return b.popis;
    }
  });
  const pata = v.bezOznacenia
    ? `Mgr. Filip Stráňavský, ProSapiens Biomechanic, Brno\n${v.pataText || ""}`
    : `Obchodní sdělení ProSapiens Biomechanic.\nMgr. Filip Stráňavský, Brno.\n${v.dovodVMaili ? `Tento e-mail dostáváš ${v.dovodVMaili}.\n` : ""}Odhlásit se jedním klikem: ${v.odhlasitUrl}`;
  return `${v.nadpis}\n\n${bloky.join("\n\n")}\n\n--\n${pata}\n`;
}

/** Čo musí text obsahovať, kým sa dá poslať. Odhlásenie doplní šablóna vždy. */
export function kontrolaTextu(v: { predmet: string; nadpis: string; telo: string }): string[] {
  const chyby: string[] = [];
  if (!v.predmet.trim()) chyby.push("Chýba predmet.");
  if (!v.nadpis.trim()) chyby.push("Chýba nadpis.");
  if (!v.telo.trim()) chyby.push("Chýba text.");
  if (/\{(?!osloven[ií]\})[^}]*\}/iu.test(v.telo)) chyby.push("V texte ostala neznáma značka v zložených zátvorkách.");
  if (/\[[^\]]+\]\((?!https?:\/\/)[^)]*\)/i.test(v.telo)) chyby.push("Odkaz musí začínať https://.");
  return chyby;
}
