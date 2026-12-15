import { oznam } from "../../lib/psb/obnovaSignal";
import { fotkaNaCitanie, jeFotka, jeHeic } from "../../lib/psb/fotkaNaCitanie";
import { useEffect, useRef, useState } from "react";

import { fmtCZK } from "../../lib/psb/format";
import { KATEGORIE_PRIJMU, jeKategoriaPrijmu, nazovPrijmu } from "../../lib/psb/kategoriePrijmov";
import { kategorieZoznam } from "./Banka";
import { C, mix } from "../../lib/psb/theme";
import { Card, Empty, H3, Info } from "./ui";
import { VyberKategorie } from "./VyberKategorie";
import * as Sk from "../../lib/psb/sklonovanie";
import type { Podozrenie } from "../../lib/psb/zositZdvojenia";

// Zošit hotovostných platieb.
//
// Hotovosť sa v PSB zapisuje rukou a do appky nemala ako doraziť — chýbala
// tak časť nákladov aj časť výplat, a P&L o nej mlčalo. Fotka do Jarvisa síce
// text prečíta, ale odpoveď v chate sa nedá skontrolovať riadok po riadku ani
// potvrdiť. Ide o peniaze, takže to má ten istý dvojkrok ako Fio: najprv
// NÁHĽAD, kde sa dá všetko prepísať, až potom zápis.
//
// Rukopis sa mýli na číslach a nikdy sa nemýli nahlas — preto model označuje
// riadky, ktorými si nie je istý, a tie sú tu zvýraznené. Neistý riadok nie je
// chyba nástroja, je to jediná poctivá odpoveď na rozmazanú číslicu.

type Riadok = {
  datum: string;
  popis: string;
  suma: number;
  poznamka: string;
  isty: boolean;
  kategoria?: string;
  vypnuty?: boolean;
  /** Ten istý riadok už v Kokpite stojí (server, `oznacZosit`). */
  uzMame?: boolean;
  /** Vklad vo výpise, ktorý tomuto presunu zodpovedá (druhá strana tej istej koruny). */
  parovanie?: { datum: string; popis: string; suma: number };
  kategoriaVDb?: string;
  /** Mesiac je uzavretý — zápis by server aj tak odmietol. */
  zamknuty?: boolean;
};

/**
 * Rozpracovaný náhľad prežije obnovenie stránky (Jerry, 8. 10. 2026: „nahral
 * som fotku, a keď som dal Kokpit aktualizovať, dáta zmizli — nech je to tam,
 * dokým to všetko nepotvrdím"). Žije v prehliadači, kým sa nezapíše alebo
 * nezahodí — rovnako ako náhľad výpisu z banky.
 */
const NAHLAD_KLUC = "psb-zosit-nahlad";
type UlozenyNahlad = { riadky: Riadok[]; rok: string; kedy: string };
const nacitajNahlad = (): UlozenyNahlad | null => {
  try {
    const v = JSON.parse(localStorage.getItem(NAHLAD_KLUC) || "null") as UlozenyNahlad | null;
    return v && Array.isArray(v.riadky) && v.riadky.length ? v : null;
  } catch { return null; }
};

// Dátum sa zobrazuje ako v zošite: „14.5." Rok je hore vo vlastnom poli a
// opakovať ho v každom riadku je šum — pri tridsiatich riadkoch to je tridsať
// zbytočných čísel medzi tými, ktoré treba naozaj skontrolovať.
//
// Vnútri sa ale drží celý ISO dátum: zapisuje sa do rovnakej tabuľky ako
// bankové pohyby a tam neúplný dátum nemá čo robiť.
const naDenMesiac = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${Number(m[3])}.${Number(m[2])}.` : iso;
};

/** „14.5." + rok → ISO. Vracia null, keď sa to nedá prečítať. */
const zDenMesiac = (text: string, rok: string): string | null => {
  const m = /^\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?\s*$/.exec(text);
  if (!m) return null;
  const d = Number(m[1]);
  const mes = Number(m[2]);
  if (d < 1 || d > 31 || mes < 1 || mes > 12) return null;
  return `${rok}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};


const denMes = (iso: string) => `${Number(iso.slice(8, 10))}. ${Number(iso.slice(5, 7))}.`;
const sumaZ = (n: number) => `${n > 0 ? "+" : ""}${fmtCZK(n)}`;

const OTAZKA_ZDVOJENIA: Record<Podozrenie["druh"], { druhy: string; ista: string; dve: string; pomoc: string }> = {
  prijem: { druhy: "Ručne zapísaná platba", ista: "Je to tá istá platba", dve: "Sú to dve platby", pomoc: "Tá istá: riadok sa spojí s platbou a tržba ostane raz. Dve: riadok pôjde medzi nepriradené." },
  vratenie: { druhy: "Vrátenie klientovi v platbách", ista: "Je to tá istá vec", dve: "Sú to dve veci", pomoc: "Tá istá: vrátenie už znižuje tržby, riadok zo zošita vypadne z nákladov." },
  banka: { druhy: "Riadok z banky", ista: "Je to tá istá platba", dve: "Sú to dve platby", pomoc: "Tá istá: ostane riadok z banky, tento zo zošita vypadne z P&L." },
  dvaRiadky: { druhy: "Skôr zapísaný riadok", ista: "", dve: "Sú to dva riadky", pomoc: "Rovnaká vec s inou sumou: rukopis sa asi prečítal inak. Vyber sumu podľa zošita." },
};

/**
 * OTÁZKY NA ZDVOJENIE (Jerry, 1. 11. 2026). Načítajú sa pri otvorení aj po
 * zápise, takže otázka neodíde, kým na ňu niekto neodpovie. Chyba odpovede
 * ostáva pri riadku a otázka nezmizne.
 */
function ZdvojeneOtazky({ obnov, onHotovo }: { obnov: number; onHotovo?: () => void }) {
  const [zoznam, setZoznam] = useState<Podozrenie[]>([]);
  const [chyba, setChyba] = useState("");
  const [pracujem, setPracujem] = useState("");
  const nacitaj = async () => {
    type Odpoved = { ok?: boolean; podozrenia?: Podozrenie[]; error?: string };
    const j = await fetch("/api/zosit", { credentials: "same-origin" }).then((r) => r.json() as Promise<Odpoved>)
      .catch((): Odpoved => ({ ok: false, error: "Zdvojenia sa nedali overiť — spojenie zlyhalo." }));
    if (!j.ok) { setChyba(j.error || "Zdvojenia sa nedali overiť."); return; }
    setChyba("");
    setZoznam(j.podozrenia || []);
  };
  useEffect(() => { void nacitaj(); }, [obnov]);
  const odpovedz = async (p: Podozrenie, odpoved: "ista" | "dve", zahodit?: string) => {
    setPracujem(p.kluc); setChyba("");
    type Odpoved = { ok?: boolean; error?: string };
    const j = await fetch("/api/zosit", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ akcia: "zdvojenie", kluc: p.kluc, odpoved, zahodit }),
    }).then((r) => r.json() as Promise<Odpoved>).catch((): Odpoved => ({ ok: false, error: "Spojenie zlyhalo — odpoveď sa nezapísala." }));
    setPracujem("");
    if (!j.ok) { setChyba(j.error || "Odpoveď sa nezapísala."); return; }
    await nacitaj();
    if (odpoved === "ista") { onHotovo?.(); oznam("peniaze"); }
  };
  if (!zoznam.length && !chyba) return null;
  const tlacidlo = { padding: "6px 11px", borderRadius: 7, fontSize: 12, cursor: "pointer", border: `1px solid ${C.border}`, background: "transparent", color: C.text } as const;
  return (
    <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 9, border: `1px solid ${mix(C.orange, 45)}`, background: mix(C.orange, 7) }}>
      {zoznam.length > 0 && <div style={{ fontSize: 13, fontWeight: 700, color: C.text, marginBottom: 8 }}>Toto môžu byť zdvojené platby ({zoznam.length})</div>}
      {zoznam.map((p) => {
        const t = OTAZKA_ZDVOJENIA[p.druh];
        const busy = pracujem === p.kluc;
        return (
          <div key={p.kluc} style={{ padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
            <div style={{ fontSize: 12.5, color: C.text, lineHeight: 1.6 }}>
              Zo zošita: <b>{p.riadok.popis}</b> {sumaZ(p.riadok.suma)} · {denMes(p.riadok.datum)}
            </div>
            <div style={{ fontSize: 12.5, color: C.text, lineHeight: 1.6 }}>
              {t.druhy}: <b>{p.druhy.popis}</b> {sumaZ(p.druhy.suma)} · {denMes(p.druhy.datum)}
            </div>
            <div style={{ fontSize: 11, color: C.textMuted, lineHeight: 1.5, margin: "2px 0 6px" }}>{t.pomoc}</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {p.druh === "dvaRiadky" ? (
                <>
                  <button disabled={busy} style={tlacidlo} onClick={() => void odpovedz(p, "ista", p.druhy.id)}>Platí {fmtCZK(p.riadok.suma)}</button>
                  <button disabled={busy} style={tlacidlo} onClick={() => void odpovedz(p, "ista", p.riadok.id)}>Platí {fmtCZK(p.druhy.suma)}</button>
                </>
              ) : (
                <button disabled={busy} style={tlacidlo} onClick={() => void odpovedz(p, "ista")}>{t.ista}</button>
              )}
              <button disabled={busy} style={tlacidlo} onClick={() => void odpovedz(p, "dve")}>{t.dve}</button>
            </div>
          </div>
        );
      })}
      {chyba && <div style={{ fontSize: 12, color: C.red, lineHeight: 1.5, marginTop: 6 }}>{chyba}</div>}
    </div>
  );
}

export function Zosit({ onZapisane }: { onZapisane?: () => void }) {
  const [obnovZdvojenia, setObnovZdvojenia] = useState(0);
  const [ulozeny] = useState(nacitajNahlad);
  const [riadky, setRiadky] = useState<Riadok[] | null>(ulozeny?.riadky ?? null);
  const [busy, setBusy] = useState(false);
  const [stav, setStav] = useState(ulozeny
    ? `Rozpracovaný náhľad z ${new Date(ulozeny.kedy).toLocaleString("sk-SK", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })} — pokračuj, alebo ho zahoď.`
    : "");
  const [vysledok, setVysledok] = useState<string | null>(null);
  const [rok, setRok] = useState(ulozeny?.rok || String(new Date().getFullYear()));
  // Každá zmena náhľadu sa odloží; zápis a „Zahodiť" ho zmažú.
  useEffect(() => {
    try {
      if (riadky && riadky.length) localStorage.setItem(NAHLAD_KLUC, JSON.stringify({ riadky, rok, kedy: ulozeny?.kedy || new Date().toISOString() }));
      else localStorage.removeItem(NAHLAD_KLUC);
    } catch { /* bez úložiska ostane náhľad len do obnovenia stránky */ }
  }, [riadky, rok, ulozeny]);
  const [nadZonou, setNadZonou] = useState(false);
  // Poradie riadkov. Chronologicky sa to kontroluje proti papieru, opačne sa
  // hľadá posledný zápis — obe sa hodia, tak nech sa dá prepnúť. Nemení to
  // dáta, len pohľad; zapisuje sa vždy všetko označené.
  const [odNajstarsich, setOdNajstarsich] = useState(true);
  /** Rozpísaný text v poli dátumu — kým sa nedá prečítať, ISO sa nemení. */
  const [denMesiac, setDenMesiac] = useState<Record<number, string>>({});
  const inputRef = useRef<HTMLInputElement>(null);
  // Čitateľný názov kategórie („Výplata — Terezka", nie „vyplaty.terezka").
  const [KAT] = useState(kategorieZoznam);
  const nazov = (k: string) => (jeKategoriaPrijmu(k) ? nazovPrijmu(k) : KAT.find((x) => x.value === k)?.label || k);

  const nacitaj = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setStav("Čítam rukopis…");
    setVysledok(null);
    try {
      // Každá fotka ide ako JPEG do 2400 px — aj HEIC z iPhonu (15. 12. 2026).
      const vybrane = Array.from(files).filter(jeFotka);
      if (!vybrane.length) { setStav("To nie je fotka — pošli JPG, PNG alebo HEIC."); return; }
      if (vybrane.some(jeHeic)) setStav("Prevádzam HEIC a čítam rukopis…");
      const obrazky = await Promise.all(vybrane.slice(0, 4).map(fotkaNaCitanie));
      const r = await fetch("/api/zosit", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ obrazky, rok }),
      });
      const j = (await r.json()) as { ok?: boolean; riadky?: Riadok[]; error?: string; zahodenych?: number };
      if (!j.ok || !j.riadky) { setStav(j.error || "Nepodarilo sa prečítať."); return; }
      // Nové riadky sa pripájajú — zošit má dve strany a fotí sa po častiach.
      // Čo už v Kokpite je alebo leží v uzavretom mesiaci, je vypnuté hneď —
      // zapísať sa to nemá; nový výdavok má kategóriu navrhnutú z pravidiel.
      setRiadky((p) => [...(p || []), ...j.riadky!.map((x) => ({ ...x, kategoria: x.kategoria || "", vypnuty: !!(x.uzMame || x.zamknuty) }))]);
      const uz = j.riadky.filter((x) => x.uzMame).length;
      setStav(`Prečítané: ${Sk.riadky(j.riadky.length)}${j.zahodenych ? ` (${j.zahodenych} sa nedalo prečítať)` : ""}`
        + (uz ? `, z toho ${uz} už v Kokpite je — sú vypnuté` : "")
        + `. Skontroluj nové, potom zapíš.`);
    } catch (e) {
      setStav(`Nepodarilo sa: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const uprav = (i: number, patch: Partial<Riadok>) =>
    setRiadky((p) => p!.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const zapis = async () => {
    if (!riadky) return;
    const doZapisu = riadky.filter((r) => !r.vypnuty);
    if (!doZapisu.length) return;
    setBusy(true);
    setStav("Zapisujem…");
    try {
      const r = await fetch("/api/fio", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          akcia: "zapis",
          // Hotovosť ide do tej istej tabuľky ako banka — nie do vlastnej.
          // Kategorizácia, P&L aj Zapísané pohyby tak fungujú bez ďalšieho
          // kódu; „typ" povie, odkiaľ riadok prišiel.
          riadky: doZapisu.map((x) => ({
            id: "", datum: x.datum, suma: x.suma,
            protistrana: x.popis,
            poznamka: [x.poznamka, "zo zošita"].filter(Boolean).join(" · "),
            typ: "hotovosť", kategoria: x.kategoria || "",
          })),
        }),
      });
      const j = (await r.json()) as { ok?: boolean; pridane?: number; preskocene?: number; zamknute?: number; error?: string };
      if (!j.ok) { setStav(j.error || "Zápis zlyhal."); return; }
      setVysledok(
        `Zapísaných ${j.pridane ?? 0}` +
        (j.preskocene ? ` · ${j.preskocene} už bolo v databáze` : "") +
        (j.zamknute ? ` · ${j.zamknute} v zamknutom mesiaci` : ""),
      );
      setRiadky(null);
      // Rozpísané dátumy sú kľúčované indexom riadku — ďalšia dávka by ich
      // zdedila a riadok č. 3 by ukazoval dátum z riadku č. 3 minulej strany.
      setDenMesiac({});
      setStav("");
      onZapisane?.();
      oznam("peniaze");
      setObnovZdvojenia((n) => n + 1);
    } catch (e) {
      setStav(`Zápis zlyhal: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  // Dôležité: triedi sa POHĽAD, nie pole. Každý riadok si nesie pôvodný index,
  // takže úprava zapíše tam, kam patrí, aj keď je poradie prehodené.
  const zoradene = riadky
    ? riadky.map((r, i) => ({ r, i })).sort((a, b) => (odNajstarsich ? 1 : -1) * a.r.datum.localeCompare(b.r.datum))
    : [];
  const neisté = riadky?.filter((r) => !r.isty && !r.vypnuty).length ?? 0;
  const spolu = riadky?.filter((r) => !r.vypnuty).reduce((a, r) => a + r.suma, 0) ?? 0;

  return (
    <Card>
      <H3>
        <Info
          label="Zošit — hotovostné platby"
          text="Odfoť stranu zošita a appka z nej spraví riadky, ktoré sa dajú opraviť a potom zapísať. Zapisujú sa do tej istej tabuľky ako pohyby z banky, takže sa objavia v P&L aj v Zapísaných pohyboch. Riadky, ktorými si model nie je istý, sú zvýraznené — rukopis sa mýli na číslach a nikdy sa nemýli nahlas, tak sa to radšej povie."
        />
      </H3>

      <ZdvojeneOtazky obnov={obnovZdvojenia} onHotovo={onZapisane} />

      {/* Pretiahnutie je pri fotke prirodzenejšie než dialóg na výber súboru —
          fotka býva už otvorená vedľa. Klik zostáva pre mobil, kde sa ťahať
          nedá a `capture` otvorí rovno fotoaparát. */}
      <div
        onDragOver={(e) => { e.preventDefault(); setNadZonou(true); }}
        onDragLeave={() => setNadZonou(false)}
        onDrop={(e) => { e.preventDefault(); setNadZonou(false); void nacitaj(e.dataTransfer.files); }}
        onClick={() => !busy && inputRef.current?.click()}
        style={{
          border: `2px dashed ${nadZonou ? C.accent : C.border}`,
          background: nadZonou ? mix(C.accent, 10) : "transparent",
          borderRadius: 10, padding: "14px 16px", textAlign: "center",
          cursor: busy ? "default" : "pointer", marginBottom: 10,
        }}
      >
        <div style={{ fontSize: 13, color: C.text }}>
          {busy ? "Čítam rukopis…" : riadky ? "Pretiahni sem ďalšiu stranu — alebo klikni" : "Pretiahni sem fotku strany zošita — alebo klikni"}
        </div>
        <div style={{ fontSize: 11, color: C.textDim, marginTop: 4 }}>
          Aj viac strán naraz (najviac 4), aj HEIC z iPhonu. Riadky sa pripoja k tým, čo už máš v náhľade.
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <label style={{ fontSize: 11.5, color: C.textDim, display: "flex", alignItems: "center", gap: 6 }}>
          Rok
          <input
            value={rok}
            onChange={(e) => setRok(e.target.value.replace(/\D/g, "").slice(0, 4))}
            style={{ width: 62, padding: "4px 7px", borderRadius: 6, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12 }}
          />
          <span>— v zošite je len deň a mesiac</span>
        </label>
        <input
          ref={inputRef} type="file" accept="image/*,.heic,.heif" multiple capture="environment"
          style={{ display: "none" }}
          onChange={(e) => { void nacitaj(e.target.files); e.target.value = ""; }}
        />
      </div>

      {stav && <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 8, lineHeight: 1.5 }}>{stav}</div>}
      {vysledok && (
        <div style={{ fontSize: 12.5, color: C.green, background: mix(C.green, 10), border: `1px solid ${mix(C.green, 30)}`, borderRadius: 8, padding: "8px 10px", marginBottom: 8 }}>
          {vysledok}
        </div>
      )}

      {riadky && riadky.length > 0 && (
        <>
          {neisté > 0 && (
            <div style={{ fontSize: 12, color: C.orange, background: mix(C.orange, 9), border: `1px solid ${mix(C.orange, 30)}`, borderRadius: 8, padding: "8px 10px", marginBottom: 9, lineHeight: 1.5 }}>
              <b>{neisté}</b> {neisté === 1 ? "riadok je" : neisté < 5 ? "riadky sú" : "riadkov je"} označených ako neistý prepis —
              sú podfarbené. Skontroluj ich proti papieru skôr, než zapíšeš.
            </div>
          )}
          {/* Lišta so zápisom stojí navrchu a riadky rolujú pod ňou (Jerry,
              8. 10. 2026) — pri dlhej strane sa netreba vracať dolu ani hore. */}
          <div style={{ position: "sticky", top: 0, zIndex: 3, background: C.surface, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", margin: "0 -16px 8px", padding: "10px 16px", borderBottom: `1px solid ${mix(C.border, 60)}` }}>
            <button
              onClick={() => void zapis()}
              disabled={busy}
              style={{ background: C.accentBg, border: `1px solid ${C.accent}`, borderRadius: 8, padding: "7px 16px", color: C.accentLight, fontSize: 12.5, cursor: busy ? "default" : "pointer" }}
            >
              Zapísať {Sk.riadky(riadky.filter((r) => !r.vypnuty).length)}
            </button>
            <button
              onClick={() => { setRiadky(null); setDenMesiac({}); setStav(""); }}
              style={{ background: "none", border: "none", color: C.textDim, fontSize: 12, cursor: "pointer" }}
            >
              Zahodiť
            </button>
            <span style={{ fontSize: 11.5, color: C.textDim, fontVariantNumeric: "tabular-nums" }}>
              Súčet na zápis: <b style={{ color: spolu < 0 ? C.red : C.green }}>{fmtCZK(spolu)}</b>
            </span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 620 }}>
              <thead>
                <tr style={{ borderBottom: `2px solid ${mix(C.accent, 35)}` }}>
                  {["", "Dátum", "Popis", "Suma", "Kategória"].map((h, i) => (
                    <th key={i} style={{ textAlign: i === 3 ? "right" : "left", padding: "7px 8px", fontSize: 11, color: C.textMuted, fontWeight: 600 }}>
                      {i === 1 ? (
                        <button
                          onClick={() => setOdNajstarsich((o) => !o)}
                          title="Prepnúť poradie"
                          style={{ background: "none", border: "none", padding: 0, color: C.accentLight, fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}
                        >
                          Dátum {odNajstarsich ? "↑" : "↓"}
                        </button>
                      ) : h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {zoradene.map(({ r, i }) => (
                  <tr key={i} style={{
                    background: r.vypnuty ? "transparent" : r.isty ? "transparent" : mix(C.orange, 8),
                    opacity: r.vypnuty ? 0.4 : 1,
                    borderBottom: `1px solid ${mix(C.border, 50)}`,
                  }}>
                    <td style={{ padding: "5px 8px", width: 28 }}>
                      <input
                        type="checkbox" checked={!r.vypnuty} disabled={r.zamknuty && !r.uzMame}
                        onChange={(e) => uprav(i, { vypnuty: !e.target.checked })}
                        title="Zapísať tento riadok"
                        style={{ accentColor: C.accent, cursor: "pointer" }}
                      />
                    </td>
                    <td style={{ padding: "5px 8px", whiteSpace: "nowrap" }}>
                      <input
                        value={denMesiac[i] ?? naDenMesiac(r.datum)}
                        onChange={(e) => {
                          const t = e.target.value;
                          setDenMesiac((p) => ({ ...p, [i]: t }));
                          // Prepíše sa len keď sa dátum dá prečítať — inak by
                          // sa pri písaní „1" stratil zvyšok riadku.
                          const iso = zDenMesiac(t, r.datum.slice(0, 4) || rok);
                          if (iso) uprav(i, { datum: iso });
                        }}
                        onBlur={() => setDenMesiac((p) => { const n = { ...p }; delete n[i]; return n; })}
                        placeholder="14.5."
                        style={{ width: 62, padding: "4px 6px", borderRadius: 5, border: `1px solid ${zDenMesiac(denMesiac[i] ?? naDenMesiac(r.datum), rok) ? (r.isty ? C.border : mix(C.orange, 45)) : C.red}`, background: C.bg, color: C.text, fontSize: 12, textAlign: "center" }}
                      />
                      {/* Rok sa ukáže LEN keď sedí iný než nastavený hore —
                          napríklad pri prelome roka. Vtedy je to jediná vec,
                          ktorá riadok odlišuje, a schovať ju by bola chyba. */}
                      {r.datum.slice(0, 4) !== rok && (
                        <span style={{ fontSize: 11, color: C.orange, marginLeft: 5 }}>{r.datum.slice(0, 4)}</span>
                      )}
                    </td>
                    <td style={{ padding: "5px 8px" }}>
                      <input
                        value={r.popis} onChange={(e) => uprav(i, { popis: e.target.value })}
                        style={{ width: "100%", minWidth: 140, padding: "4px 6px", borderRadius: 5, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 12 }}
                      />
                    </td>
                    <td style={{ padding: "5px 8px", textAlign: "right" }}>
                      <input
                        value={String(r.suma)}
                        onChange={(e) => uprav(i, { suma: Number(e.target.value.replace(/[^\d-]/g, "")) || 0 })}
                        style={{ width: 92, padding: "4px 6px", borderRadius: 5, border: `1px solid ${r.isty ? C.border : mix(C.orange, 45)}`, background: C.bg, color: r.suma < 0 ? C.red : C.green, fontSize: 12, textAlign: "right", fontVariantNumeric: "tabular-nums" }}
                      />
                    </td>
                    <td style={{ padding: "5px 8px" }}>
                      {r.parovanie && (
                        <div style={{ fontSize: 11, color: C.green, marginBottom: 3 }}
                          title="Tá istá hotovosť z druhej strany: z obálky odišla, na účet prišla. Zapíšu sa obe — dvakrát sa nezapočíta, lebo toto je výdavok z obálky a bankový riadok je príjem na účet.">
                          ↔ pasuje na {r.parovanie.popis.length > 34 ? `${r.parovanie.popis.slice(0, 32)}…` : r.parovanie.popis} ({naDenMesiac(r.parovanie.datum)})
                        </div>
                      )}
                      {r.uzMame ? (
                        <span style={{ fontSize: 11.5, color: C.green }} title="Tento riadok je už zapísaný — zaškrtni ho, len ak je to naozaj iná platba.">
                          ✓ už v Kokpite · {r.kategoriaVDb ? nazov(r.kategoriaVDb) : r.suma > 0 ? "platba klienta" : "bez kategórie"}
                        </span>
                      ) : r.zamknuty ? (
                        <span style={{ fontSize: 11.5, color: C.textMuted }}>uzavretý mesiac — nezapíše sa</span>
                      ) : r.suma > 0 ? (
                        // Príjem: platba klienta (priradí sa v kroku 3), predaj
                        // produktu (loptička 200 Kč) alebo iný príjem.
                        <select value={jeKategoriaPrijmu(r.kategoria) ? r.kategoria : ""} onChange={(e) => uprav(i, { kategoria: e.target.value })}
                          aria-label={`Druh príjmu ${r.popis}`}
                          style={{ width: 190, background: C.bg, color: C.text, border: `1px solid ${C.border}`, borderRadius: 7, fontSize: 12, padding: "5px 7px", cursor: "pointer", fontFamily: "inherit" }}>
                          {KATEGORIE_PRIJMU.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                        </select>
                      ) : (
                        <VyberKategorie hodnota={r.kategoria || ""} onZmena={(k) => uprav(i, { kategoria: k })} sirka={190} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

        </>
      )}

      {!riadky && !busy && !vysledok && (
        <Empty>Odfoť stranu zošita — appka z nej spraví riadky, ktoré si pred zápisom skontroluješ a opravíš.</Empty>
      )}
    </Card>
  );
}
