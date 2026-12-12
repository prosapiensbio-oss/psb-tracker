/**
 * Hlasovka z prehliadača ako WAV 16 kHz mono.
 *
 * iPhone nahráva mp4, Chrome webm. Aby prepis nezávisel od toho, kto čo
 * podporuje, zvuk sa rozbalí v prehliadači a posiela sa vždy to isté.
 */
export type Nahravanie = { stop: () => Promise<string>; zrus: () => void };

export async function zacniNahravat(): Promise<Nahravanie> {
  const prud = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const rec = new MediaRecorder(prud);
  const kusy: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) kusy.push(e.data); };
  const koniec = new Promise<void>((ok) => { rec.onstop = () => ok(); });
  const vypni = () => prud.getTracks().forEach((t) => t.stop());
  rec.start(1000);
  return {
    stop: async () => {
      if (rec.state !== "inactive") rec.stop();
      await koniec;
      vypni();
      return naWav(new Blob(kusy, { type: rec.mimeType }));
    },
    zrus: () => { if (rec.state !== "inactive") rec.stop(); vypni(); },
  };
}

const HZ = 16000;
async function naWav(b: Blob): Promise<string> {
  const ctx = new AudioContext();
  try {
    const zvuk = await ctx.decodeAudioData(await b.arrayBuffer());
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(zvuk.duration * HZ)), HZ);
    const src = off.createBufferSource();
    src.buffer = zvuk;
    src.connect(off.destination);
    src.start();
    return wavBase64((await off.startRendering()).getChannelData(0), HZ);
  } finally { void ctx.close(); }
}

export function wavBase64(vzorky: Float32Array, hz: number): string {
  const b = new Uint8Array(44 + vzorky.length * 2);
  const v = new DataView(b.buffer);
  const pis = (o: number, t: string) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  pis(0, "RIFF"); v.setUint32(4, 36 + vzorky.length * 2, true); pis(8, "WAVEfmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, hz, true); v.setUint32(28, hz * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  pis(36, "data"); v.setUint32(40, vzorky.length * 2, true);
  for (let i = 0; i < vzorky.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, vzorky[i])) * 0x7fff, true);
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function prepisHlas(zvuk: string, mena: string[]): Promise<{ ok: boolean; text?: string; error?: string }> {
  try {
    const r = await fetch("/api/hlas", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ zvuk, mena }),
    });
    const t = await r.text();
    try { return JSON.parse(t) as { ok: boolean; text?: string; error?: string }; } catch { return { ok: false, error: `HTTP ${r.status}` }; }
  } catch { return { ok: false, error: "spojenie zlyhalo" }; }
}
