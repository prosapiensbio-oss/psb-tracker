import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { dalej, plnyKrok, postavPrezentaciuA, spat, type Slajd, type SlajdAkcie, type SlajdOtazka, type SlajdPrehlad, type SlajdRezerva, type SlajdSemafor, type SlajdSpolu, type SlajdTitulka, type SlajdVydavky, type SlajdVytazenost, type SlajdZaver } from "../../lib/psb/prezentacia";
import type { Report, Semafor } from "../../lib/psb/mesacnyReport";

/**
 * PREZENTÁCIA REPORTU — slajdy na celú obrazovku (Jerry, 12. 10. 2026).
 *
 * Plátno má PEVNÝCH 1600×900 a zmenšuje sa `transform: scale` na to, čo je
 * k dispozícii. Dôvod: pri prezentácii sa nesmie nič preliať ani zlomiť inak
 * na notebooku a inak na telefóne — pri pevnom plátne je rozloženie, ktoré
 * vidím pri stavaní, to isté, ktoré uvidí Jerry na projektore.
 *
 * Slajdy sú SVETLÉ, aj keď appka je tmavá — tá istá paleta ako tlačený report
 * (`reportHtml.ts`). Prezentuje sa z projektora a tmavé plochy na ňom zhasnú.
 *
 * Dáta sú hotový `Report`. Nič sa tu nepočíta (dôvod v `prezentacia.ts`).
 *
 * VYKRESĽUJE SA PORTÁLOM DO `document.body`. Prvá verzia bola obyčajné dieťa
 * okna reportu a 12. 10. sa Jerrymu zjavila orezaná sprava aj zdola: niektorý
 * z rodičov (karta Workspace) má `transform`, a ten robí z `position: fixed`
 * polohu voči SEBE, nie voči obrazovke. Prezentácia na celú obrazovku teda
 * nesmie visieť na mieste, kde bola zavolaná.
 */

const POZADIE = "#F6F9F7";
const POZADIE2 = "#ECF2EE";
const TEXT = "#22302A";
const SLABA = "#6B7A72";
const LINKA = "#DCE5DF";
const ZELENA = "#2D7D5A";
const ZELENA_SVETLA = "#8FBFA6";
const CERVENA_SVETLA = "#D9A397";
const RAM = "#141a12";

/** Semafor má farbu AJ slovo — na projektore sa odtiene strácajú. */
const SEM: Record<Semafor, { farba: string; slovo: string }> = {
  z: { farba: "#2D7D5A", slovo: "Dobré" },
  o: { farba: "#B07A12", slovo: "Pozor" },
  c: { farba: "#A8402C", slovo: "Zle" },
};

const W = 1600;
const H = 900;
const OKRAJ = 96;

/**
 * Rozmer plátna. Na šírku 1600×900 (projektor, notebook); na telefóne na výšku 720×1280 – slajd sa
 * poskladá do jedného stĺpca s väčším písmom (Jerry: „rozloženie pre mobil“, zoznam úloh č. 16).
 * 16:9 na výšku zostal pásik s písmom pod 8 px a „otoč telefón“ nie je rozloženie.
 */
type Rozmer = { w: number; h: number; okraj: number; obsahW: number; obsahH: number; naVysku: boolean };
const rozmer = (naVysku: boolean): Rozmer => {
  const [w, h, okraj] = naVysku ? [720, 1280, 48] : [W, H, OKRAJ];
  return { w, h, okraj, obsahW: w - 2 * okraj, obsahH: h - 2 * okraj, naVysku };
};
const RozmerCtx = createContext<Rozmer>(rozmer(false));
const useRozmer = () => useContext(RozmerCtx);
/** Plocha pre obsah slajdu. Pod ňou je ešte pätka (pinned na bottom: 36). */

/** Blok, ktorý sa objaví až vo svojom kroku. Miesto si drží vždy — inak by sa rozloženie pri odkrývaní hýbalo. */
function Blok({ ukaz, children, style }: { ukaz: boolean; children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ opacity: ukaz ? 1 : 0, transform: ukaz ? "none" : "translateY(16px)", transition: "opacity .34s ease, transform .34s ease", ...style }}>
      {children}
    </div>
  );
}

/**
 * STĹPCE S NULOU (6. 12. 2026). Jerry: „prečo je november červený, keď v mínuse
 * sú aj ďalšie mesiace a tie sú zelené?" Farbu dostával len posledný stĺpec
 * (podľa semaforu), ostatné boli vždy svetlozelené a mínus rástol zo dna ako
 * malý plus. Teraz: mínus visí POD nulou a je červený v každom mesiaci; posledný
 * mesiac sa líši sýtosťou, nie inou farbou.
 */
function Stlpce({ seria, popis, farba, vyska = 230 }: { seria: number[]; popis: string[]; farba: string; vyska?: number }) {
  if (seria.length < 2) return null;
  const max = Math.max(...seria, 0);
  const min = Math.min(...seria, 0);
  const rozsah = max - min || 1;
  const hore = (max / rozsah) * vyska;
  const dole = (-min / rozsah) * vyska;
  const kc = (n: number) => Math.round(n).toLocaleString("sk-SK").replace(/,/g, " ");
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 14, marginTop: 24 }}>
      {seria.map((v, i) => {
        const posledny = i === seria.length - 1;
        const minus = v < 0;
        const plna = minus ? SEM.c.farba : farba;
        const tlmena = minus ? CERVENA_SVETLA : ZELENA_SVETLA;
        const vyskaStlpca = Math.max(4, (Math.abs(v) / rozsah) * vyska);
        const stlpec = <div style={{ height: vyskaStlpca, background: posledny ? plna : tlmena, borderRadius: minus ? "2px 2px 8px 8px" : "8px 8px 2px 2px" }} />;
        return (
          <div key={i} style={{ flex: 1, textAlign: "center" }}>
            <div style={{ fontSize: 20, color: posledny ? plna : minus ? SEM.c.farba : SLABA, fontWeight: posledny ? 700 : 500, fontVariantNumeric: "tabular-nums", marginBottom: 6 }}>{kc(v)}</div>
            <div style={{ height: hore, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>{!minus && stlpec}</div>
            {min < 0 && <div style={{ height: 2, background: LINKA }} />}
            {min < 0 && <div style={{ height: dole, display: "flex", flexDirection: "column", justifyContent: "flex-start" }}>{minus && stlpec}</div>}
            <div style={{ fontSize: 20, color: posledny ? plna : SLABA, fontWeight: posledny ? 700 : 500, marginTop: 8 }}>{popis[i]}</div>
          </div>
        );
      })}
    </div>
  );
}

function Titulka({ s, krok }: { s: SlajdTitulka; krok: number }) {
  const r = useRozmer();
  return (
    <div style={{ minHeight: r.obsahH, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: r.naVysku ? 48 : 0 }}>
      <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: ".18em", textTransform: "uppercase", color: ZELENA }}>ProSapiens Bio · uzávierka</div>
      <div>
        <h1 style={{ margin: 0, fontSize: r.naVysku ? 104 : 132, lineHeight: 1, fontWeight: 800, letterSpacing: "-.03em", color: TEXT }}>{s.nadpis}</h1>
        <div style={{ fontSize: 40, color: SLABA, marginTop: 24 }}>{s.porovnanie}</div>
      </div>
      <Blok ukaz={krok >= 1}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: r.naVysku ? "28px 40px" : 56, borderTop: `2px solid ${LINKA}`, paddingTop: 28 }}>
          {s.cisla.map((c) => (
            <div key={c.popis}>
              <div style={{ fontSize: 56, fontWeight: 800, color: ZELENA, letterSpacing: "-.02em" }}>{c.hodnota}</div>
              <div style={{ fontSize: 22, color: SLABA, marginTop: 4 }}>{c.popis}</div>
            </div>
          ))}
        </div>
      </Blok>
    </div>
  );
}

function SemaforSlajd({ s, krok }: { s: SlajdSemafor; krok: number }) {
  const r = useRozmer();
  return (
    <div style={{ minHeight: r.obsahH, display: "flex", flexDirection: "column", gap: 28 }}>
      <h2 style={{ margin: 0, fontSize: 64, fontWeight: 800, letterSpacing: "-.02em", color: TEXT }}>{s.nadpis}</h2>
      <div style={{ display: "grid", gridTemplateColumns: r.naVysku ? "1fr" : "1fr 1fr", gap: r.naVysku ? 16 : 20, alignContent: "start" }}>
        {s.karty.map((k, i) => {
          const sem = SEM[k.semafor];
          return (
            <Blok key={k.id} ukaz={krok >= 1 + i}>
              <div style={{ background: POZADIE2, border: `1px solid ${LINKA}`, borderRadius: 18, padding: "16px 22px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ width: 14, height: 14, borderRadius: 7, background: sem.farba, flex: "0 0 auto" }} />
                  <span style={{ fontSize: 17, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: sem.farba }}>{sem.slovo}</span>
                </div>
                <div style={{ fontSize: 23, fontWeight: 600, color: TEXT, margin: "8px 0 6px" }}>{k.otazka}</div>
                {/* Jednotka niektorých otázok je celá veta („% tržieb od najväčšieho
                    klienta“) — dlhá hodnota sa zmenší, nech karta nemá tri riadky. */}
                <div style={{ fontSize: k.hodnota.length > 18 ? 25 : k.hodnota.length > 11 ? 29 : 34, fontWeight: 800, color: k.bezDat ? SLABA : sem.farba, letterSpacing: "-.02em", lineHeight: 1.15 }}>
                  {k.hodnota}
                </div>
                <div style={{ fontSize: 18, color: SLABA, marginTop: 4 }}>{k.zmena}</div>
              </div>
            </Blok>
          );
        })}
      </div>
    </div>
  );
}

function OtazkaSlajd({ s, krok }: { s: SlajdOtazka; krok: number }) {
  const sem = SEM[s.semafor];
  const r = useRozmer();
  return (
    <div style={{ minHeight: r.obsahH, display: "grid", gridTemplateColumns: r.naVysku ? "minmax(0, 1fr)" : "minmax(0, 1fr) minmax(0, 1fr)", gap: r.naVysku ? 32 : 56, alignContent: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 26, minWidth: 0 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
            <span style={{ width: 18, height: 18, borderRadius: 9, background: sem.farba, flex: "0 0 auto" }} />
            <span style={{ fontSize: 19, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: sem.farba }}>{sem.slovo}</span>
          </div>
          <h2 style={{ margin: 0, fontSize: 60, fontWeight: 800, letterSpacing: "-.02em", lineHeight: 1.08, color: TEXT }}>{s.otazka}</h2>
        </div>
        <Blok ukaz={krok >= 2}>
          <div style={{ fontSize: 30, lineHeight: 1.45, color: TEXT }}>{s.odpoved}</div>
        </Blok>
        {s.akcia && (
          <Blok ukaz={krok >= 3}>
            <div style={{ background: "#FBF3E0", border: "1px solid #E2C98B", borderRadius: 16, padding: "18px 22px" }}>
              <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase", color: "#8A5F12", marginBottom: 6 }}>Urob</div>
              <div style={{ fontSize: 26, lineHeight: 1.4, color: TEXT }}>{s.akcia}</div>
            </div>
          </Blok>
        )}
      </div>
      <Blok ukaz={krok >= 1} style={{ minWidth: 0 }}>
        <div style={{ background: POZADIE2, border: `1px solid ${LINKA}`, borderRadius: 18, padding: "26px 28px" }}>
          <div style={{ fontSize: 96, fontWeight: 800, letterSpacing: "-.03em", lineHeight: 1, color: TEXT, fontVariantNumeric: "tabular-nums" }}>
            {s.hodnota}
            {s.jednotka && <span style={{ fontSize: 30, fontWeight: 500, color: SLABA, marginLeft: 12 }}>{s.jednotka}</span>}
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, color: sem.farba, marginTop: 10 }}>{s.zmena}</div>
          <Stlpce seria={s.seria} popis={s.popisSerie} farba={sem.farba} />
        </div>
        {s.detail.length > 0 && (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 21, marginTop: 20 }}>
            <tbody>
              {s.detail.map((d) => (
                <tr key={d.metrika} style={{ borderTop: `1px solid ${LINKA}` }}>
                  <td style={{ padding: "9px 4px", color: SLABA }}>{d.metrika}</td>
                  <td style={{ padding: "9px 4px", textAlign: "right", fontWeight: 700, color: TEXT, fontVariantNumeric: "tabular-nums" }}>{d.hodnota}</td>
                  <td style={{ padding: "9px 4px", textAlign: "right", color: SLABA, fontVariantNumeric: "tabular-nums" }}>{d.priemer}</td>
                  <td style={{ padding: "9px 4px", textAlign: "right", fontWeight: 600, color: d.dobre === undefined ? SLABA : d.dobre ? ZELENA : "#A8402C" }}>{d.rozdiel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Blok>
    </div>
  );
}

function ZaverSlajd({ s, krok }: { s: SlajdZaver; krok: number }) {
  const stlpec = (nadpis: string, farba: string, riadky: string[], ukaz: boolean) => (
    <Blok ukaz={ukaz}>
      <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase", color: farba, marginBottom: 18 }}>{nadpis}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {riadky.map((r) => (
          <div key={r} style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
            <span style={{ width: 14, height: 14, borderRadius: 7, background: farba, flex: "0 0 auto", marginTop: 11 }} />
            <span style={{ fontSize: 28, lineHeight: 1.35, color: TEXT }}>{r}</span>
          </div>
        ))}
      </div>
    </Blok>
  );
  const r = useRozmer();
  return (
    <div style={{ minHeight: r.obsahH, display: "flex", flexDirection: "column", gap: r.naVysku ? 32 : 44 }}>
      <h2 style={{ margin: 0, fontSize: 64, fontWeight: 800, letterSpacing: "-.02em", color: TEXT }}>{s.nadpis}</h2>
      <div style={{ display: "grid", gridTemplateColumns: r.naVysku ? "1fr" : "1fr 1fr", gap: r.naVysku ? 36 : 56, alignContent: "start" }}>
        {s.dobre.length > 0 && stlpec("Čo šlo dobre", ZELENA, s.dobre, krok >= 1)}
        {s.pozor.length > 0 && stlpec("Čo si žiada pozornosť", "#B07A12", s.pozor, krok >= (s.dobre.length ? 2 : 1))}
      </div>
      {s.bezDat.length > 0 && (
        <Blok ukaz={krok >= s.kroky - 1}>
          <div style={{ borderTop: `1px solid ${LINKA}`, paddingTop: 20, fontSize: 24, color: SLABA, lineHeight: 1.4 }}>
            Bez zdroja, nehodnotené: {s.bezDat.join(" · ")}
          </div>
        </Blok>
      )}
    </div>
  );
}

function AkcieSlajd({ s, krok }: { s: SlajdAkcie; krok: number }) {
  const r = useRozmer();
  return (
    <div style={{ minHeight: r.obsahH, display: "flex", flexDirection: "column", gap: 36 }}>
      <h2 style={{ margin: 0, fontSize: 64, fontWeight: 800, letterSpacing: "-.02em", color: TEXT }}>{s.nadpis}</h2>
      {s.akcie.length === 0 ? (
        <Blok ukaz={krok >= 1}>
          <div style={{ fontSize: 34, lineHeight: 1.4, color: TEXT }}>Report nič nenavrhol — každá otázka drží. Mesiac sa zamyká bez úlohy.</div>
        </Blok>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {s.akcie.map((a, i) => (
            <Blok key={`${a.nadpis}-${i}`} ukaz={krok >= 1 + i}>
              <div style={{ background: POZADIE2, border: `1px solid ${LINKA}`, borderRadius: 18, padding: "20px 26px", display: "flex", gap: 28, alignItems: "flex-start" }}>
                <div style={{ fontSize: 52, fontWeight: 800, color: ZELENA, lineHeight: 1, width: 48, flex: "0 0 auto" }}>{i + 1}</div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 19, color: SLABA, marginBottom: 4 }}>{a.nadpis}</div>
                  <div style={{ fontSize: 30, lineHeight: 1.35, color: TEXT, fontWeight: 600 }}>{a.text}</div>
                </div>
              </div>
            </Blok>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Návrh A (12. 11. 2026) ─────────────────────────────────────────── */

const kcP = (n: number | undefined) => (n === undefined || n === null ? "—" : Math.round(n).toLocaleString("sk-SK").replace(/,/g, " "));
const Karta = ({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) => (
  <div style={{ background: POZADIE2, border: `1px solid ${LINKA}`, borderRadius: 18, padding: "20px 24px", minWidth: 0, ...style }}>{children}</div>
);
const Kicker = ({ children }: { children: React.ReactNode }) => (
  <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: ".16em", textTransform: "uppercase", color: SLABA }}>{children}</div>
);
const Nadpis = ({ children }: { children: React.ReactNode }) => (
  <h2 style={{ margin: "8px 0 0", fontSize: 56, fontWeight: 800, letterSpacing: "-.02em", lineHeight: 1.1, color: TEXT }}>{children}</h2>
);
const Pruh = ({ pct, farba, znacka }: { pct: number; farba: string; znacka?: number }) => (
  <div style={{ position: "relative", height: 18, borderRadius: 9, background: LINKA, overflow: "hidden" }}>
    <div style={{ width: `${Math.max(2, Math.min(100, pct))}%`, height: "100%", background: farba, borderRadius: 9 }} />
    {znacka !== undefined && znacka < 100 && <div title="strop" style={{ position: "absolute", top: 0, bottom: 0, left: `${znacka}%`, width: 3, background: TEXT, opacity: 0.55 }} />}
  </div>
);
const Velke = ({ hodnota, popis, pod, farba }: { hodnota: string; popis: string; pod?: string; farba?: string }) => (
  <Karta>
    <div style={{ fontSize: 20, color: SLABA }}>{popis}</div>
    <div style={{ fontSize: 50, fontWeight: 800, letterSpacing: "-.02em", color: farba || TEXT, fontVariantNumeric: "tabular-nums", marginTop: 4 }}>{hodnota}</div>
    {pod && <div style={{ fontSize: 19, color: SLABA, marginTop: 4 }}>{pod}</div>}
  </Karta>
);

function PrehladSlajd({ s }: { s: SlajdPrehlad }) {
  const r = useRozmer();
  return (
    <div style={{ minHeight: r.obsahH, display: "flex", flexDirection: "column", gap: 26 }}>
      <div>
        <Kicker>{s.kicker} · {s.porovnanie}</Kicker>
        <h1 style={{ margin: "10px 0 0", fontSize: r.naVysku ? 56 : 68, fontWeight: 800, letterSpacing: "-.025em", lineHeight: 1.06, color: TEXT }}>{s.nadpis}</h1>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: r.naVysku ? "1fr" : "1fr 1fr 1fr", gap: 18 }}>
        {s.karty.map((k) => {
          const sem = SEM[k.semafor];
          return (
            <Karta key={k.id} style={{ display: "flex", gap: 14 }}>
              <span style={{ width: 16, height: 16, borderRadius: 8, background: k.bezDat ? LINKA : sem.farba, flex: "0 0 auto", marginTop: 8 }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 22, color: SLABA }}>{k.otazka}</div>
                <div style={{ fontSize: k.hodnota.length > 16 ? 32 : 42, fontWeight: 800, color: k.bezDat ? SLABA : TEXT, letterSpacing: "-.02em", lineHeight: 1.15, marginTop: 2 }}>{k.hodnota}</div>
                <div style={{ fontSize: 19, color: SLABA, marginTop: 2 }}>{k.zmena}</div>
              </div>
            </Karta>
          );
        })}
      </div>
    </div>
  );
}

function VytazenostSlajd({ s }: { s: SlajdVytazenost }) {
  const r = useRozmer();
  const { p } = s;
  // Stupnica = strop trénera, pri prekročení jeho hodiny a strop je čiarka.
  // Predtým bola vždy strop × 1,2 a 120/120 h zaplnilo 83 % pásika
  // (Jerry, 6. 12. 2026: „prečo je pásik nedokončený, keď je 120/120?").
  const stupnica = (t: { strop: number; hodiny: number }) => Math.max(1, t.strop, t.hodiny);
  return (
    <div style={{ minHeight: r.obsahH, display: "flex", flexDirection: "column", gap: 24 }}>
      <div><Kicker>Vyťaženosť trénerov</Kicker><Nadpis>{s.nadpis}</Nadpis></div>
      <div style={{ display: "grid", gridTemplateColumns: r.naVysku ? "1fr" : "1fr 1fr", gap: 20 }}>
        {p.treneri.map((t) => {
          const farba = t.pct > 100 ? SEM.o.farba : ZELENA;
          return (
            <Karta key={t.kto}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 30, fontWeight: 700 }}>
                <span>{t.kto}</span><span style={{ color: farba }}>{kcP(t.hodiny)} / {kcP(t.strop)} h · {t.pct} %</span>
              </div>
              <div style={{ margin: "16px 0 10px" }}><Pruh pct={(t.hodiny / stupnica(t)) * 100} farba={farba} znacka={(t.strop / stupnica(t)) * 100} /></div>
              <div style={{ fontSize: 20, color: SLABA }}>
                {t.priemer !== undefined ? `Priemer ${kcP(t.priemer)} h. ` : ""}{t.pct > 100 ? `Nad stropom o ${kcP(t.hodiny - t.strop)} h.` : `Voľných ${kcP(t.strop - t.hodiny)} h.`}
              </div>
              {t.klienti !== undefined && (
                <div style={{ display: "flex", gap: 28, marginTop: 14, fontSize: 24 }}>
                  <span><b>{t.klienti}</b> <span style={{ color: SLABA }}>{t.klienti === 1 ? "klient" : t.klienti >= 2 && t.klienti <= 4 ? "klienti" : "klientov"}</span></span>
                  {t.volneMiesta !== undefined && (
                    <span style={{ color: t.volneMiesta > 0 ? ZELENA : SEM.o.farba }}>
                      {t.volneMiesta > 0 ? <>ešte <b>+{t.volneMiesta}</b> {t.volneMiesta === 1 ? "klient" : t.volneMiesta <= 4 ? "klienti" : "klientov"}</> : "nového klienta už nezoberie"}
                    </span>
                  )}
                </div>
              )}
            </Karta>
          );
        })}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: r.naVysku ? "1fr" : "1fr 1fr 1fr", gap: 18 }}>
        <Velke popis="Hodín spolu" hodnota={`${kcP(p.hodiny)} h`} pod={p.priemerHodin !== undefined ? `priemer ${kcP(p.priemerHodin)}` : undefined} />
        <Velke popis="Hodín na break-even" hodnota={p.hodinNaBe !== undefined ? `${kcP(p.hodinNaBe)} h` : "—"}
          pod={p.hodinNaBe !== undefined ? (p.hodiny >= p.hodinNaBe ? `${kcP(p.hodiny - p.hodinNaBe)} h nad ním je zisk` : `chýba ${kcP(p.hodinNaBe - p.hodiny)} h`) : undefined} />
        <Velke popis="Príjem na hodinu" hodnota={p.prijemNaHodinu !== undefined ? `${kcP(p.prijemNaHodinu)} Kč` : "—"} pod={p.priemerNaHodinu !== undefined ? `priemer ${kcP(p.priemerNaHodinu)} Kč` : undefined} />
      </div>
    </div>
  );
}

function VydavkySlajd({ s }: { s: SlajdVydavky }) {
  const r = useRozmer();
  const { najvacsie, nestandardne } = s.p.vydavky;
  const riadok = (vlavo: React.ReactNode, vpravo: React.ReactNode, k: string) => (
    <div key={k} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: "8px 0", borderTop: `1px solid ${LINKA}`, fontSize: 22 }}>{vlavo}{vpravo}</div>
  );
  const ai = s.p.ai;
  return (
    <div style={{ minHeight: r.obsahH, display: "flex", flexDirection: "column", gap: 20 }}>
      <div><Kicker>Výdavky firmy · bez výplat a domácnosti</Kicker><Nadpis>{s.nadpis}</Nadpis></div>
      <div style={{ display: "grid", gridTemplateColumns: r.naVysku ? "1fr" : "1fr 1.15fr", gap: 20 }}>
        <Karta>
          <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase", color: SLABA, marginBottom: 4 }}>Najväčšie</div>
          {najvacsie.map((v) => riadok(<span>{v.nazov}</span>, <b style={{ fontVariantNumeric: "tabular-nums" }}>{kcP(v.suma)} Kč</b>, v.kat))}
        </Karta>
        <Karta>
          <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase", color: SLABA, marginBottom: 4 }}>Neštandardné · proti priemeru</div>
          {nestandardne.length === 0 && <div style={{ fontSize: 22, color: SLABA, paddingTop: 8 }}>Nič nebolo výrazne nad priemerom.</div>}
          {nestandardne.map((v) => riadok(
            <span style={{ minWidth: 0 }}>{v.nazov} · <b>{kcP(v.suma)} Kč</b><br /><span style={{ fontSize: 17, color: SLABA }}>{v.dovod}{v.najvacsi ? ` · najväčšie: ${v.najvacsi.popis.slice(0, 40)}` : ""}</span></span>,
            <span style={{ fontSize: 18, fontWeight: 700, borderRadius: 20, padding: "4px 12px", whiteSpace: "nowrap", background: "#FBF3E0", color: "#8A5F12" }}>{v.nasobok === null ? "nové" : `${String(v.nasobok).replace(".", ",")}×`}</span>,
            v.kat,
          ))}
        </Karta>
      </div>
      {(ai.seria.some((x) => x > 0) || s.p.odlozeneDoRezervy) && (
        <div style={{ display: "grid", gridTemplateColumns: r.naVysku ? "1fr" : "1.4fr 1fr", gap: 20 }}>
          {ai.seria.some((x) => x > 0) && (
            <Karta style={{ paddingTop: 8 }}>
              <div style={{ fontSize: 20, color: SLABA, marginTop: 8 }}>AI predplatné po mesiacoch (Kč)</div>
              <Stlpce seria={ai.seria} popis={ai.popis} farba={ZELENA} vyska={70} />
            </Karta>
          )}
          {!!s.p.odlozeneDoRezervy && (
            <Karta><div style={{ fontSize: 22, lineHeight: 1.4 }}><b style={{ color: ZELENA }}>{kcP(s.p.odlozeneDoRezervy)} Kč išlo do rezervy.</b> Nie je to náklad, preto tu nie je.</div></Karta>
          )}
        </div>
      )}
    </div>
  );
}

function RezervaSlajd({ s }: { s: SlajdRezerva }) {
  const r = useRozmer();
  const m = s.p.rezervaMesiacov ?? 0;
  const farba = m >= 3 ? ZELENA : m >= 2 ? SEM.o.farba : SEM.c.farba;
  return (
    <div style={{ minHeight: r.obsahH, display: "flex", flexDirection: "column", gap: 28 }}>
      <div><Kicker>Rezerva a záväzky · stav teraz</Kicker><Nadpis>{s.nadpis}</Nadpis></div>
      <div style={{ display: "flex", alignItems: "center", gap: 34 }}>
        <div style={{ fontSize: 150, fontWeight: 800, color: farba, lineHeight: 1, letterSpacing: "-.03em" }}>{m.toFixed(1).replace(".", ",")}</div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 26, marginBottom: 12 }}>mesiaca nákladov, keby neprišla ani koruna</div>
          <Pruh pct={(m / 3) * 100} farba={farba} />
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 18, color: SLABA, marginTop: 6 }}><span>0</span><span>cieľ 3 mesiace</span></div>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: r.naVysku ? "1fr" : "1fr 1fr 1fr", gap: 18 }}>
        <Velke popis="Odložené v tomto období" hodnota={`${kcP(s.p.odlozeneDoRezervy || 0)} Kč`} farba={s.p.odlozeneDoRezervy ? ZELENA : SLABA} />
        <Velke popis="Klienti nám dlžia" hodnota={`${kcP(s.p.dlzne || 0)} Kč`} pod="keď prídu, rezerva stúpne" farba={s.p.dlzne ? SEM.o.farba : TEXT} />
        <Velke popis="Zaplatené, ešte neodtrénované" hodnota={`${kcP(s.p.predplateneHodiny || 0)} h`} pod="peniaze už máme, práca príde" />
      </div>
    </div>
  );
}

function SpoluSlajd({ s }: { s: SlajdSpolu }) {
  const r = useRozmer();
  return (
    <div style={{ minHeight: r.obsahH, display: "flex", flexDirection: "column", gap: 24 }}>
      <div><Kicker>Bez zmeny</Kicker><Nadpis>{s.nadpis}</Nadpis></div>
      <div style={{ display: "grid", gridTemplateColumns: r.naVysku ? "1fr" : `repeat(${Math.min(3, s.karty.length)}, 1fr)`, gap: 18 }}>
        {s.karty.map((k) => (
          <Karta key={k.id}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 21, color: SLABA }}>
              <span style={{ width: 14, height: 14, borderRadius: 7, background: ZELENA, flex: "0 0 auto" }} />{k.otazka}
            </div>
            <div style={{ fontSize: k.hodnota.length > 16 ? 34 : 46, fontWeight: 800, letterSpacing: "-.02em", marginTop: 8 }}>{k.hodnota}</div>
            <div style={{ fontSize: 19, color: SLABA }}>{k.zmena}</div>
            <div style={{ fontSize: 22, lineHeight: 1.4, marginTop: 14 }}>{k.odpoved}</div>
          </Karta>
        ))}
      </div>
    </div>
  );
}

function Obsah({ s, krok }: { s: Slajd; krok: number }) {
  if (s.druh === "titulka") return <Titulka s={s} krok={krok} />;
  if (s.druh === "semafor") return <SemaforSlajd s={s} krok={krok} />;
  if (s.druh === "otazka") return <OtazkaSlajd s={s} krok={krok} />;
  if (s.druh === "zaver") return <ZaverSlajd s={s} krok={krok} />;
  if (s.druh === "prehlad") return <PrehladSlajd s={s} />;
  if (s.druh === "vytazenost") return <VytazenostSlajd s={s} />;
  if (s.druh === "vydavky") return <VydavkySlajd s={s} />;
  if (s.druh === "rezerva") return <RezervaSlajd s={s} />;
  if (s.druh === "spolu") return <SpoluSlajd s={s} />;
  return <AkcieSlajd s={s} krok={krok} />;
}

export const PLATNO = { sirka: W, vyska: H };

/**
 * Poistka proti pretečeniu. Obsah slajdu sa skladá z reportu, takže jeho dĺžku
 * nepoznám dopredu — „67 % obnovilo balíček" je dvojriadková hodnota tam, kde
 * som čakal jednoriadkovú, a karty potom 12. 10. preliezli cez pätku. Keď je
 * obsah vyšší než plocha, zmenší sa CELÝ naraz. Nikdy sa nič neoreže.
 *
 * Meria sa `offsetHeight`, ktorý o transforme nevie — zmenšenie teda meranie
 * neovplyvní a nevznikne kyvadlo. Šírka je pevná v pixeloch z toho istého
 * dôvodu.
 */
function Zmesti({ children }: { children: React.ReactNode }) {
  const obsah = useRef<HTMLDivElement | null>(null);
  const [f, setF] = useState(1);
  const { obsahH, obsahW } = useRozmer();
  useLayoutEffect(() => {
    const el = obsah.current;
    if (!el) return;
    const zmeraj = () => {
      const h = el.offsetHeight;
      const novy = h > obsahH ? Math.max(0.55, obsahH / h) : 1;
      setF((stary) => (Math.abs(stary - novy) > 0.002 ? novy : stary));
    };
    zmeraj();
    const po = new ResizeObserver(zmeraj);
    po.observe(el);
    return () => po.disconnect();
  }, [children, obsahH]);
  return (
    <div style={{ height: obsahH, position: "relative" }}>
      <div style={{ width: obsahW, transform: f < 1 ? `scale(${f})` : undefined, transformOrigin: "top center" }}>
        <div ref={obsah}>{children}</div>
      </div>
    </div>
  );
}

/**
 * Jeden slajd na plátne 1600×900. Vyčlenené z prezentácie, aby sa ten istý
 * slajd dal vykresliť aj bez nej — náhľad pri stavaní, neskôr tlač.
 */
export function Platno({ s, krok, pata, strana, zoSlajdov, onKlik, naVysku = false }: {
  s: Slajd; krok: number; pata: string; strana?: number; zoSlajdov?: number; onKlik?: () => void; naVysku?: boolean;
}) {
  const r = useMemo(() => rozmer(naVysku), [naVysku]);
  return (
    <RozmerCtx.Provider value={r}>
    <div onClick={onKlik}
      style={{ width: r.w, height: r.h, flex: "0 0 auto", background: POZADIE, color: TEXT, cursor: onKlik ? "pointer" : "default",
        fontFamily: '"Helvetica Neue", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        padding: r.okraj, boxSizing: "border-box", position: "relative" }}>
      <Zmesti>
        <Obsah s={s} krok={krok} />
      </Zmesti>
      <div style={{ position: "absolute", left: r.okraj, bottom: naVysku ? 20 : 36, right: naVysku ? r.okraj + 90 : undefined, fontSize: 18, color: SLABA, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{pata}</div>
      {strana !== undefined && zoSlajdov !== undefined && (
        <div style={{ position: "absolute", right: r.okraj, bottom: naVysku ? 20 : 36, display: "flex", gap: 8, alignItems: "center" }}>
          {/* na výšku len „3 / 12“ – bodky by sa bili s pätou */}
          {!naVysku && Array.from({ length: zoSlajdov }, (_, j) => (
            <span key={j} style={{ width: j === strana - 1 ? 22 : 8, height: 8, borderRadius: 4, background: j === strana - 1 ? ZELENA : LINKA, transition: "width .2s ease" }} />
          ))}
          <span style={{ fontSize: 18, color: SLABA, marginLeft: 10, fontVariantNumeric: "tabular-nums" }}>{strana} / {zoSlajdov}</span>
        </div>
      )}
    </div>
    </RozmerCtx.Provider>
  );
}

export function Prezentacia({ report, onZavri }: { report: Report; onZavri: () => void }) {
  // Návrh A naostro od 12. 11. 2026 (Jerry: „postav to naostro"). Starý
  // `postavPrezentaciu` ostáva len kvôli testom pôvodného rozloženia.
  const slajdy = useMemo(() => postavPrezentaciuA(report), [report]);
  // Slajd a krok v JEDNOM stave — posúvajú sa vždy spolu a dva settery by sa
  // pri rýchlom klikaní prečítali navzájom staré.
  const [kde, setKde] = useState(() => ({ i: 0, krok: plnyKrok(slajdy, 0) }));
  const [mierka, setMierka] = useState(1);
  /** Úzka obrazovka na výšku — telefón: plátno 720×1280 a slajd v jednom stĺpci (rozmer()). */
  const [naVysku, setNaVysku] = useState(false);
  /** Tlač / PDF: všetky slajdy celé, každý na vlastnej strane. */
  const [tlac, setTlac] = useState(false);
  const [celaObrazovka, setCelaObrazovka] = useState(false);
  const ram = useRef<HTMLDivElement | null>(null);
  const { i, krok } = kde;

  const vpred = useCallback(() => setKde((k) => dalej(slajdy, k.i, k.krok) || k), [slajdy]);
  const vzad = useCallback(() => setKde((k) => spat(slajdy, k.i, k.krok) || k), [slajdy]);

  const prepniCeluObrazovku = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (ram.current) await ram.current.requestFullscreen();
    } catch {
      // Safari na iPhone celú obrazovku pre <div> nedovolí — prezentácia funguje aj tak.
      setCelaObrazovka(false);
    }
  }, []);

  useEffect(() => {
    // 24 px po stranách a 84 px dole na lištu ovládania — inak tlačidlá ležia na slajde.
    // `innerWidth` vie byť na prvom behu 0 (skrytý panel) — vtedy radšej klientskú šírku.
    const prepocitaj = () => {
      const w = window.innerWidth || document.documentElement.clientWidth || 1280;
      const h = window.innerHeight || document.documentElement.clientHeight || 800;
      const vysku = w < 700 && h > w;
      const p = rozmer(vysku);
      // na výšku sú tlačidlá hore aj dole MIMO slajdu (inak ležia na texte): 64 px hore, 72 px dole
      setMierka(Math.max(0.1, Math.min((w - 24) / p.w, (h - (vysku ? 64 + 72 : 84)) / p.h)));
      setNaVysku(vysku);
    };
    prepocitaj();
    window.addEventListener("resize", prepocitaj);
    return () => window.removeEventListener("resize", prepocitaj);
  }, []);

  useEffect(() => {
    const zmena = () => setCelaObrazovka(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", zmena);
    return () => document.removeEventListener("fullscreenchange", zmena);
  }, []);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) { e.preventDefault(); vpred(); return; }
      if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) { e.preventDefault(); vzad(); return; }
      if (e.key === "Home") { setKde({ i: 0, krok: plnyKrok(slajdy, 0) }); return; }
      if (e.key === "End") { setKde({ i: slajdy.length - 1, krok: Math.max(0, (slajdy[slajdy.length - 1]?.kroky || 1) - 1) }); return; }
      if (e.key === "f" || e.key === "F") { void prepniCeluObrazovku(); return; }
      if (e.key === "Escape" && !document.fullscreenElement) onZavri();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [vpred, vzad, slajdy, onZavri, prepniCeluObrazovku]);

  // Tlač: najprv sa vykreslia všetky strany (portál #prezentacia-tlac), až potom dialóg tlače;
  // po ňom (aj po zrušení) sa strany zahodia.
  useEffect(() => {
    if (!tlac) return;
    const hotovo = () => setTlac(false);
    window.addEventListener("afterprint", hotovo);
    const t = setTimeout(() => window.print(), 400);
    return () => {
      clearTimeout(t);
      window.removeEventListener("afterprint", hotovo);
    };
  }, [tlac]);

  const s = slajdy[i];
  if (!s) return null;
  const naKonci = !dalej(slajdy, i, krok);
  const r = rozmer(naVysku);
  const pata = `${report.nadpis} · ${report.porovnanie}`;

  const tlacidlo: React.CSSProperties = {
    background: "rgba(12,17,11,.88)", border: "1px solid rgba(255,255,255,.3)", color: "#EAF1EC",
    borderRadius: 10, padding: "8px 14px", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 600,
  };

  return createPortal(
    <div ref={ram} role="dialog" aria-modal="true" aria-label={`Prezentácia ${report.nadpis}`}
      style={{ position: "fixed", inset: 0, zIndex: 120, background: RAM, display: "grid", placeItems: "center", overflow: "hidden",
        padding: naVysku ? "64px 12px 72px" : "12px 12px 72px", boxSizing: "border-box",
        // Klik posúva slajd; bez tohto druhý klik označí text pod kurzorom.
        userSelect: "none", WebkitUserSelect: "none" }}>
      {/* Obal má UŽ ZMENŠENÝ rozmer a plátno sa škáluje od ľavého horného rohu.
          Keď sa škálovalo od stredu, grid dostal box široký 1600 px, pri menšom
          okne ho zarovnal na začiatok (tak sa rieši pretečenie) a slajd potom
          trčal vpravo — presne to Jerry videl 12. 10. */}
      <div style={{ width: Math.round(r.w * mierka), height: Math.round(r.h * mierka), flex: "0 0 auto", overflow: "hidden", boxShadow: "0 30px 90px rgba(0,0,0,.5)" }}>
        <div style={{ width: r.w, height: r.h, transform: `scale(${mierka})`, transformOrigin: "top left" }}>
          <Platno s={s} krok={krok} pata={pata} strana={i + 1} zoSlajdov={slajdy.length} onKlik={vpred} naVysku={naVysku} />
        </div>
      </div>

      {/* Ovládanie je MIMO plátna, aby sa nezmenšovalo spolu s ním. */}
      <div style={{ position: "fixed", top: 16, right: 16, display: "flex", gap: 8, zIndex: 2 }}>
        <button onClick={() => setTlac(true)} disabled={tlac} style={tlacidlo} title="Všetky slajdy, každý na vlastnej strane – v dialógu tlače sa dá „Uložiť ako PDF“ a poslať">
          {tlac ? "Pripravujem…" : "🖨 Tlačiť / PDF"}
        </button>
        {!naVysku && <button onClick={() => void prepniCeluObrazovku()} style={tlacidlo}>{celaObrazovka ? "Zmenšiť" : "Celá obrazovka"}</button>}
        <button onClick={onZavri} style={tlacidlo}>Zavrieť ✕</button>
      </div>
      {tlac && <TlacPrezentacie slajdy={slajdy} pata={pata} />}
      <div style={{ position: "fixed", bottom: 16, left: "50%", transform: "translateX(-50%)", display: "flex", gap: 8, zIndex: 2, alignItems: "center" }}>
        <button onClick={vzad} disabled={i === 0} style={{ ...tlacidlo, opacity: i === 0 ? 0.4 : 1 }}>‹ Späť</button>
        <button onClick={vpred} disabled={naKonci} style={{ ...tlacidlo, opacity: naKonci ? 0.4 : 1 }}>Ďalej ›</button>
        {!naVysku && <span style={{ fontSize: 12.5, color: "rgba(234,241,236,.6)", marginLeft: 10 }}>šípky · medzerník · F = celá obrazovka</span>}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Prezentácia na tlač / do PDF (zoznam úloh č. 16): každý slajd celý (všetky kroky odkryté) na
 * vlastnej strane 16:9. Strany sa kreslia do `document.body` mimo okna prezentácie a tlač
 * skryje všetko ostatné – inak by sa tlačila appka pod prezentáciou.
 */
function TlacPrezentacie({ slajdy, pata }: { slajdy: Slajd[]; pata: string }) {
  return createPortal(
    <div id="prezentacia-tlac">
      <style>{`
        @media screen { #prezentacia-tlac { position: fixed; left: -100000px; top: 0; } }
        @media print {
          @page { size: ${W}px ${H}px; margin: 0; }
          html, body { margin: 0 !important; padding: 0 !important; background: ${POZADIE} !important; }
          body > *:not(#prezentacia-tlac) { display: none !important; }
          #prezentacia-tlac { display: block !important; position: static !important; }
          #prezentacia-tlac .strana { width: ${W}px; height: ${H}px; overflow: hidden; break-after: page; page-break-after: always; }
          #prezentacia-tlac .strana:last-child { break-after: auto; page-break-after: auto; }
          #prezentacia-tlac * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
      {slajdy.map((s, i) => (
        <div className="strana" key={i}>
          <Platno s={s} krok={plnyKrok(slajdy, i)} pata={pata} strana={i + 1} zoSlajdov={slajdy.length} />
        </div>
      ))}
    </div>,
    document.body,
  );
}
