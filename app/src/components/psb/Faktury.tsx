import { oznam } from "../../lib/psb/obnovaSignal";
import { useMemo, useState } from "react";

import { fmtCZK, fmtDMY } from "../../lib/psb/format";
import { sediSucet, type Faktura } from "../../lib/psb/faktura";
import { jeZlavaKPolozke } from "../../lib/psb/fakturaRiadky";
import { platbaKDokladu, type PlatbaBtc } from "../../lib/psb/btcKFakture";
import { rychleVolby } from "../../lib/psb/kategorieRychle";
import { C, mix, S } from "../../lib/psb/theme";
import { kategorieZoznam } from "./Banka";
import { VyberKategorie } from "./VyberKategorie";
import { Card, H3, Info, TableWrap } from "./ui";
import * as Sk from "../../lib/psb/sklonovanie";

// Rozpis faktúr — náhľad pred zápisom, rovnako ako pri banke.
//
// Na jednom doklade z Alzy býva granule pre psa, prostěradlo domov a niečo do
// štúdia. V banke z toho vidno jedinú sumu, takže sa celá zaradila do jedného
// koša a niekomu sa pripísalo, čo mu nepatrí.
//
// Ks a cena sa needitujú: na doklade sú pevne dané a možnosť ich prepísať by
// znamenala, že zápis nemusí sedieť s faktúrou. Odomknú sa len vtedy, keď súčet
// položiek nesedí s dokladom — vtedy je chyba v čítaní a musí sa dať opraviť,
// inak by sa taký doklad nedal zapísať vôbec.
//
// Kategórie sa zaraďujú hromadne: sedem faktúr po trinástich položkách je
// deväťdesiat rozbaľovačiek a väčšina z nich patrí do tej istej kategórie.

export function FakturyNahlad({
  faktury, onZmena, onHotovo, onZahod, btcPlatby, uzZapisane,
}: {
  faktury: Faktura[];
  onZmena: (i: number, f: Faktura) => void;
  onHotovo: () => void;
  /**
   * ZAHODIŤ NAHRATÉ, BEZ ZÁPISU.
   *
   * Jerry, 10. 10. 2026: „nechal zmazať, ale aj tak tam ostali." Zmazané boli
   * — z databázy. Na obrazovke zostal jeho vlastný nepotvrdený rozpis, ktorý
   * drží prehliadač, aby sa rozrobená práca nestratila. Keď sa raz schválne
   * odkladá, musí sa dať aj schválne zahodiť.
   */
  onZahod?: () => void;
  /** Výbery z bitcoinovej peňaženky — na zobrazenie, čím sa doklad zaplatil. */
  btcPlatby?: PlatbaBtc[];
  /**
   * Čísla dokladov, ktoré sú už zapísané.
   *
   * Jerry, 9. 10. 2026: „prečo mám pocit, že je to tam teraz 2× zapisovanie
   * dvoma rôznymi spôsobmi?" Lebo bolo: ten istý doklad stál v náhľade
   * (kde sa zapisuje) aj v zozname mesiaca (kde sa triedi), každý s inou
   * obsluhou. Zapísaný doklad sa v náhľade odteraz nekreslí ako práca —
   * povie, že je hotový, a triedi sa dole, na jednom mieste.
   */
  uzZapisane?: Set<string>;
}) {
  const [busy, setBusy] = useState(false);
  const [vysledok, setVysledok] = useState("");
  // Označené položky naprieč všetkými dokladmi — kľúč je „index faktúry:index
  // položky". Sedem faktúr po trinástich položkách je deväťdesiat rozbaľovačiek;
  // väčšina z nich pritom patrí do tej istej kategórie.
  const [oznacene, setOznacene] = useState<Set<string>>(new Set());
  // Odomknutie ks a ceny. Na faktúre sú pevne dané, takže sa needitujú — ale
  // keď parser prečíta zle a súčet nesedí, musí sa to dať opraviť, inak by sa
  // doklad nedal zapísať vôbec.
  const [odomknute, setOdomknute] = useState<Set<number>>(new Set());
  const KAT = useMemo(kategorieZoznam, []);

  const kluc = (fi: number, pi: number) => `${fi}:${pi}`;
  const prepni = (fi: number, pi: number) =>
    setOznacene((p) => {
      const n = new Set(p);
      const k = kluc(fi, pi);
      if (n.has(k)) n.delete(k); else n.add(k);
      return n;
    });
  const prepniFakturu = (fi: number, zapnut: boolean) =>
    setOznacene((p) => {
      const n = new Set(p);
      faktury[fi].polozky.forEach((_, pi) => (zapnut ? n.add(kluc(fi, pi)) : n.delete(kluc(fi, pi))));
      return n;
    });
  /** Jedna voľba pre všetky označené — naprieč dokladmi. */
  const nastavVsetkymOznacenym = (kategoria: string) => {
    faktury.forEach((f, fi) => {
      const zmenene = f.polozky.map((p, pi) => (oznacene.has(kluc(fi, pi)) ? { ...p, kategoria } : p));
      if (zmenene.some((p, pi) => p.kategoria !== f.polozky[pi].kategoria)) onZmena(fi, { ...f, polozky: zmenene });
    });
    setOznacene(new Set());
  };

  const spolu = faktury.reduce((a, f) => a + f.polozky.reduce((x, p) => x + p.cena, 0), 0);
  const nezaradene = faktury.reduce((a, f) => a + f.polozky.filter((p) => !p.kategoria).length, 0);
  /** Doklady, ktoré sa ešte zapisujú — zapísané sú len na jeden zbalený riadok. */
  const naZapis = faktury.filter((f) => !uzZapisane?.has(f.cislo));
  const polozekSpolu = naZapis.reduce((a, f) => a + f.polozky.length, 0);
  /**
   * RÝCHLE VOĽBY PRIAMO V RIADKU (Jerry, 9. 10. 2026).
   *
   * „Veľmi mi vyhovovalo, že čo som nepotreboval, to som mohol krížikom
   * odstrániť, a celkovo sa mi to rozhranie páčilo viac — ale páči sa mi,
   * že tam je tá predvoľba Ahsoka, výplata Jerry, a dal by som aj
   * domácnosť." Takže jedno rozhranie: tento náhľad (krížik, + položka,
   * oprava názvu) PLUS tri tlačidlá na jeden klik. Roleta zostáva pre
   * všetko ostatné.
   */

  const uprav = (fi: number, pi: number, zmena: Partial<Faktura["polozky"][0]>) => {
    const f = faktury[fi];
    onZmena(fi, { ...f, polozky: f.polozky.map((p, i) => (i === pi ? { ...p, ...zmena } : p)) });
  };
  /**
   * ZĽAVA K TOVARU SA NEMAŽE BEZ OTÁZKY (13. 12. 2026, Alza 4043616328).
   * Jerry v náhľade vykrížikoval tri riadky „Nehmotný produkt“ — doprava ±69
   * sa vynulovala, ale „Sleva 10 % k položce“ (−35,90 Kč) boli skutočné
   * peniaze: doklad stál 1 008 namiesto 972 Kč a nespároval sa s platbou
   * kartou. Rovnaká otázka je pri uloženom doklade (`FakturyUctenka`).
   */
  const zmazPolozku = (fi: number, pi: number) => {
    const f = faktury[fi];
    const p = f.polozky[pi];
    if (p && jeZlavaKPolozke(p.nazov)
      && !confirm(`„${p.nazov}“ je zľava k tovaru — zmazaním bude nákup o ${fmtCZK(Math.abs(p.cena))} drahší a faktúra sa nespáruje s platbou. Zmazať?`)) return;
    onZmena(fi, { ...f, polozky: f.polozky.filter((_, i) => i !== pi) });
  };
  const pridajPolozku = (fi: number) => {
    const f = faktury[fi];
    onZmena(fi, { ...f, polozky: [...f.polozky, { kod: "", nazov: "", ks: 1, cena: 0, kategoria: "" }] });
  };

  const zapis = async () => {
    setBusy(true);
    const riadky = naZapis.flatMap((f) =>
      f.polozky.filter((p) => p.nazov.trim() && p.cena).map((p) => ({
        faktura: f.cislo, dodavatel: f.dodavatel, datum: f.datum,
        nazov: p.nazov, kod: p.kod, ks: p.ks, cena: p.cena, kategoria: p.kategoria,
      })),
    );
    const r = await fetch("/api/faktury", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ polozky: riadky }),
    }).then((x) => x.json()).catch(() => ({ ok: false }));
    setBusy(false);
    if (r.ok) { setVysledok(`Zapísané: ${Sk.polozky(r.pridane)}, naučených pravidiel ${r.pravidla}.`); onHotovo(); oznam("peniaze"); }
    else setVysledok("Zápis sa nepodaril.");
  };

  /**
   * KEĎ NIE JE ČO ZAPÍSAŤ, KARTA SA NEKRESLÍ (Jerry, 9. 10. 2026:
   * „«Faktúry — 0 doklady, 0 položiek (10 už zapísaných)» mi tam príde
   * maximálne zbytočné").
   *
   * Zoznam už zapísaných dokladov hovoril to isté, čo zoznam mesiaca o pár
   * centimetrov nižšie — len bez možnosti s nimi čokoľvek urobiť. Miesto
   * na nahrávanie zostáva prázdne a čisté.
   */
  if (!naZapis.length) return null;

  return (
    <Card>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
        <H3>
          <Info
            label={`Faktúry — ${naZapis.length} ${naZapis.length === 1 ? "doklad" : "doklady"}, ${Sk.polozky(polozekSpolu)}`}
            text="Rozpis dokladu na jednotlivé veci, aby sa dala každá zaradiť zvlášť. Opraviť sa dá názov aj suma — parser číta dobre, ale nie neomylne. Čo zaradíš, appka si zapamätá podľa prvých troch slov názvu, takže ďalšie granule sa zaradia samy."
          />
        </H3>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        {onZahod && (
          <button onClick={() => { if (confirm(`Zahodiť ${naZapis.length} nahratých dokladov bez zápisu?`)) onZahod(); }} disabled={busy}
            style={{ padding: "8px 12px", borderRadius: 8, border: `1px solid ${C.border}`, background: "transparent", color: C.textMuted, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}>
            Zahodiť
          </button>
        )}
        <button onClick={() => void zapis()} disabled={busy || !polozekSpolu}
          style={{ padding: "8px 16px", borderRadius: 8, border: "none", background: polozekSpolu ? C.accent : C.border, color: C.onAccent, fontSize: 12.5, fontWeight: 600, cursor: polozekSpolu ? "pointer" : "default" }}>
          Zapísať {Sk.polozky(polozekSpolu)}
        </button>
        </div>
      </div>
      <div style={{ fontSize: 12.5, color: C.textMuted, marginBottom: 12 }}>
        Spolu <b style={{ color: C.orange }}>{fmtCZK(spolu)}</b>
        {nezaradene > 0 && <> · <b style={{ color: C.orange }}>{nezaradene} nezaradených</b></>}
      </div>
      {vysledok && <div style={{ marginBottom: 10, padding: "9px 12px", borderRadius: 8, background: mix(C.green, 12), color: C.text, fontSize: 12.5 }}>{vysledok}</div>}

      {/* Hromadné zaradenie. Sedem faktúr po trinástich položkách je deväťdesiat
          rozbaľovačiek a väčšina z nich patrí do tej istej kategórie. */}
      {oznacene.size > 0 && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12, padding: "9px 12px", borderRadius: 9, background: mix(C.accent, 10), border: `1px solid ${mix(C.accent, 32)}` }}>
          <span style={{ fontSize: 12.5, color: C.text, fontWeight: 600 }}>Označených {oznacene.size}</span>
          <span style={{ fontSize: 12, color: C.textMuted }}>→ zaradiť všetky naraz:</span>
          <select
            value=""
            onChange={(e) => e.target.value && nastavVsetkymOznacenym(e.target.value)}
            style={{ background: C.bg, color: C.text, border: `1px solid ${mix(C.accent, 45)}`, borderRadius: 7, fontSize: 12, padding: "5px 7px", maxWidth: 280, cursor: "pointer" }}
          >
            <option value="">— vyber kategóriu —</option>
            {[...new Set(KAT.map((k) => k.skupina))].filter(Boolean).map((sk) => (
              <optgroup key={sk} label={sk}>
                {KAT.filter((k) => k.skupina === sk).map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </optgroup>
            ))}
          </select>
          <button onClick={() => setOznacene(new Set())}
            style={{ background: "none", border: "none", color: C.textDim, fontSize: 12, cursor: "pointer" }}>
            zrušiť výber
          </button>
        </div>
      )}

      {faktury.map((f, fi) => {
        const sucet = f.polozky.reduce((a, p) => a + p.cena, 0);
        const sedi = sediSucet(f);
        /**
         * Doklad, ktorý už v Kokpite JE, sa druhýkrát nezapisuje. Zbalí sa na
         * jeden riadok a práca s ním (kategórie) patrí do zoznamu mesiaca —
         * jedno miesto, nie dve obsluhy toho istého.
         */
        if (uzZapisane?.has(f.cislo)) {
          return (
            <div key={`${f.cislo}-${fi}`} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8, opacity: 0.75 }}>
              <span style={{ fontSize: 12.5, color: C.textMuted }}>{f.dodavatel || "Faktúra"} · {f.cislo}</span>
              <span style={{ fontSize: 11.5, color: C.textDim }}>{f.datum}</span>
              <span style={{ fontSize: 11.5, color: C.green }}>✓ už zapísaná — kategórie sa menia v zozname nižšie</span>
            </div>
          );
        }
        return (
          <div key={`${f.cislo}-${fi}`} style={{ marginBottom: 18 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{f.dodavatel || "Faktúra"} · {f.cislo || "bez čísla"}</span>
              <span style={{ fontSize: 12, color: C.textDim }}>{f.datum}</span>
              {/* Kontrola proti dokladu. Keď sa súčet položiek nezhoduje s tým,
                  čo je na faktúre napísané, niečo sa prečítalo zle — a je lepšie
                  to povedať teraz než hľadať chýbajúcu stovku v P&L. */}
              <span style={{ fontSize: 11.5, color: sedi ? C.green : C.red }}>
                {sedi
                  ? `✓ ${fmtCZK(sucet)} sedí s dokladom`
                  : `✗ položky ${fmtCZK(sucet)}, doklad ${fmtCZK(f.celkom)} — chýba ${fmtCZK(f.celkom - sucet)}`}
              </span>
              {/* ČÍM SA TO ZAPLATILO (Jerry, 9. 10. 2026: „to párovanie
                  transakcií rovno na faktúry, podľa dátumu a sumy").
                  Dátum rozhoduje, suma je kontrola — pri viacerých platbách
                  v okne appka povie, že si nie je istá, a nevyberie za
                  človeka. */}
              {(() => {
                if (!btcPlatby?.length) return null;
                const ine = faktury.map((x) => ({ cislo: x.cislo, datum: x.datum, celkom: x.celkom }));
                const v = platbaKDokladu({ cislo: f.cislo, datum: f.datum, celkom: f.celkom }, btcPlatby, ine);
                if (!v) return <span style={{ fontSize: 11.5, color: C.textDim }}>bez platby bitcoinom — zrejme z účtu alebo kartou</span>;
                return (
                  <span style={{ fontSize: 11.5, color: v.isto ? C.orange : C.textMuted }}>
                    ₿ {v.isto ? "zaplatené bitcoinom" : "zrejme bitcoinom (viac platieb sedí)"} {fmtDMY(v.platba.datum)} · {fmtCZK(Math.round(v.platba.czk))}
                  </span>
                );
              })()}
              {!sedi && !odomknute.has(fi) && (
                <button
                  onClick={() => setOdomknute((p) => new Set(p).add(fi))}
                  title="Súčet nesedí — odomkne ks a cenu, aby sa dala opraviť chyba čítania"
                  style={{ background: "none", border: `1px solid ${mix(C.red, 35)}`, borderRadius: 7, color: C.red, fontSize: 11, padding: "2px 9px", cursor: "pointer" }}
                >
                  opraviť ručne
                </button>
              )}
            </div>
            <TableWrap>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 620 }}>
                <thead>
                  <tr style={{ borderBottom: `2px solid ${mix(C.accent, 35)}` }}>
                    <th style={{ ...S.th, width: 28 }}>
                      <input
                        type="checkbox"
                        title="Označiť všetky položky tohto dokladu"
                        checked={f.polozky.length > 0 && f.polozky.every((_, pi) => oznacene.has(kluc(fi, pi)))}
                        onChange={(e) => prepniFakturu(fi, e.target.checked)}
                        style={{ accentColor: C.accent, cursor: "pointer" }}
                      />
                    </th>
                    {["Položka", "Ks", "Cena", "Kategória", ""].map((h) => (
                      <th key={h} style={{ ...S.th, textAlign: h === "Cena" || h === "Ks" ? "right" : "left" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {f.polozky.map((p, pi) => (
                    <tr key={pi} style={{ background: oznacene.has(kluc(fi, pi)) ? mix(C.accent, 7) : undefined }}>
                      <td style={{ ...S.td, padding: "3px 6px", textAlign: "center" }}>
                        <input type="checkbox" checked={oznacene.has(kluc(fi, pi))} onChange={() => prepni(fi, pi)}
                          style={{ accentColor: C.accent, cursor: "pointer" }} />
                      </td>
                      <td style={{ ...S.td, padding: "3px 6px" }}>
                        <input
                          value={p.nazov}
                          onChange={(e) => uprav(fi, pi, { nazov: e.target.value })}
                          placeholder="Názov položky"
                          style={{ width: "100%", minWidth: 220, background: C.bg, border: `1px solid ${p.nazov ? C.border : mix(C.orange, 40)}`, borderRadius: 5, color: C.text, fontSize: 12, padding: "4px 6px" }}
                        />
                      </td>
                      {/* Ks a cena sú na doklade pevne dané — needitujú sa.
                          Odomknú sa len vtedy, keď súčet nesedí a treba opraviť
                          chybu čítania, inak by sa doklad nedal zapísať. */}
                      <td style={{ ...S.td, padding: "3px 6px", textAlign: "right", color: C.textMuted, fontVariantNumeric: "tabular-nums" }}>
                        {odomknute.has(fi) ? (
                          <input type="number" value={p.ks}
                            onChange={(e) => uprav(fi, pi, { ks: Number(e.target.value) || 1 })}
                            style={{ width: 46, textAlign: "right", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 5, color: C.text, fontSize: 12, padding: "4px 5px" }} />
                        ) : p.ks}
                      </td>
                      <td style={{ ...S.td, padding: "3px 6px", textAlign: "right", color: C.text, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                        {odomknute.has(fi) ? (
                          <input type="number" step="0.01" value={p.cena}
                            onChange={(e) => uprav(fi, pi, { cena: Number(e.target.value) || 0 })}
                            style={{ width: 88, textAlign: "right", background: C.bg, border: `1px solid ${p.cena ? C.border : mix(C.orange, 40)}`, borderRadius: 5, color: C.text, fontSize: 12, padding: "4px 5px", fontVariantNumeric: "tabular-nums" }} />
                        ) : fmtCZK(p.cena)}
                      </td>
                      <td style={{ ...S.td, padding: "3px 6px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                          {rychleVolby().map((r) => {
                            const zvolene = p.kategoria === r.kat;
                            return (
                              <button
                                key={r.kat}
                                onClick={() => {
                                  const kat = zvolene ? "" : r.kat;
                                  if (oznacene.has(kluc(fi, pi)) && oznacene.size > 1) { nastavVsetkymOznacenym(kat); return; }
                                  uprav(fi, pi, { kategoria: kat });
                                }}
                                title={zvolene ? "Zrušiť" : r.kat}
                                style={{
                                  padding: "3px 8px", borderRadius: 999, fontSize: 11, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
                                  border: `1px solid ${zvolene ? mix(C.accent, 60) : C.border}`,
                                  background: zvolene ? mix(C.accent, 16) : "transparent",
                                  color: zvolene ? C.accentLight : C.textMuted,
                                }}
                              >
                                {r.text}
                              </button>
                            );
                          })}
                          <VyberKategorie
                            hodnota={p.kategoria}
                            pocetOznacenych={oznacene.has(kluc(fi, pi)) ? oznacene.size : 0}
                            onZmena={(kat) => {
                              if (oznacene.has(kluc(fi, pi)) && oznacene.size > 1) { nastavVsetkymOznacenym(kat); return; }
                              uprav(fi, pi, { kategoria: kat });
                            }}
                          />
                        </div>
                      </td>
                      <td style={{ ...S.td, padding: "3px 4px" }}>
                        <button onClick={() => zmazPolozku(fi, pi)} title="Zmazať položku"
                          style={{ background: "none", border: "none", color: C.textDim, fontSize: 14, cursor: "pointer" }}>×</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <button onClick={() => pridajPolozku(fi)}
              style={{ marginTop: 6, background: "none", border: `1px dashed ${mix(C.accent, 40)}`, borderRadius: 7, color: C.accentLight, fontSize: 11.5, padding: "4px 11px", cursor: "pointer" }}>
              + položka
            </button>
          </div>
        );
      })}
    </Card>
  );
}
