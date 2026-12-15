/**
 * FOTKA ZOŠITA → JPEG, KTORÝ PREČÍTA MODEL (15. 12. 2026).
 *
 * Jerry: „keď nahrávam hotovosť zo zošita, nech to načíta obrázok aj .heic."
 *
 * Do 15. 12. išla fotka na server tak, ako bola. Dve veci ju zastavili:
 * - **HEIC z iPhonu** server odmietol („Žiadny použiteľný obrázok") — model
 *   berie len JPEG/PNG/GIF/WebP. A Chrome na Macu HEIC ani nevykreslí, takže
 *   sa nedá ani prekresliť cez plátno; treba dekodér (`heic-to`, libheif vo
 *   WebAssembly). Má 3 MB, preto sa načíta AŽ pri prvom HEIC súbore.
 * - **Veľká fotka** (12–48 Mpx, 4–10 MB) prekročí 5 MB na obrázok. Rukopisu
 *   stačí 2400 px na dlhšej strane; viac je len pomalšie nahrávanie.
 *
 * Výsledok je vždy JPEG `data:` URI — jeden tvar pre server, nech je fotka
 * z čohokoľvek. Otočenie podľa EXIF sa zachová (`imageOrientation`).
 */

export const CITANIE = { dlhsiaStrana: 2400, kvalita: 0.88, stropBajtov: 4_500_000 } as const;

/** HEIC/HEIF podľa typu ALEBO prípony — Chrome dáva pri HEIC niekedy prázdny `type`. */
export function jeHeic(f: { type: string; name: string }): boolean {
  return /^image\/hei[cf](-sequence)?$/i.test(f.type) || /\.hei[cf]$/i.test(f.name);
}

/** Obrázok, ktorý sa oplatí skúsiť: typ image/* alebo známa prípona. */
export function jeFotka(f: { type: string; name: string }): boolean {
  return /^image\//i.test(f.type) || /\.(jpe?g|png|webp|gif|hei[cf]|avif|tiff?|bmp)$/i.test(f.name);
}

/** Rozmer po zmenšení — pomer zostáva, nikdy sa nezväčšuje. */
export function rozmerNaCitanie(w: number, h: number, max: number = CITANIE.dlhsiaStrana): { w: number; h: number } {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Bajty, ktoré nesie base64 v `data:` URI. */
export function bajtyDataUri(uri: string): number {
  const i = uri.indexOf(",");
  return Math.floor(((uri.length - i - 1) * 3) / 4);
}

async function bitmapa(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob, { imageOrientation: "from-image" });
}

/** Súbor → JPEG `data:` URI na čítanie rukopisu. Chyba nesie meno súboru. */
export async function fotkaNaCitanie(f: File): Promise<string> {
  let obraz: ImageBitmap | null = null;
  try {
    obraz = await bitmapa(f);
  } catch {
    // Safari HEIC vykreslí sám; Chrome a Firefox nie — vtedy dekodér.
    if (!jeHeic(f)) throw new Error(`${f.name}: tento formát prehliadač nevie otvoriť`);
    try {
      const { heicTo } = await import("heic-to");
      obraz = await heicTo({ blob: f, type: "bitmap" });
    } catch (e) {
      throw new Error(`${f.name}: HEIC sa nepodarilo previesť (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  const { w, h } = rozmerNaCitanie(obraz.width, obraz.height);
  const platno = document.createElement("canvas");
  platno.width = w;
  platno.height = h;
  const ctx = platno.getContext("2d");
  if (!ctx) throw new Error("Plátno sa nedá otvoriť.");
  ctx.fillStyle = "#fff"; // priehľadné PNG by v JPEG zčernalo
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(obraz, 0, 0, w, h);
  obraz.close();
  let kvalita: number = CITANIE.kvalita;
  let uri = platno.toDataURL("image/jpeg", kvalita);
  while (bajtyDataUri(uri) > CITANIE.stropBajtov && kvalita > 0.5) {
    kvalita -= 0.1;
    uri = platno.toDataURL("image/jpeg", kvalita);
  }
  return uri;
}
