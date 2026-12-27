/**
 * Zaagplan — losse module (routes `/zaagplan/1d` en `/zaagplan/2d`).
 *
 * Invoer (voorraad, onderdelen, instellingen) en resultaat leven in
 * `store/zaagplanStore.ts` (persisted), de rekenkern in `lib/zaagplan/`
 * (TypeScript, in de browser, geen server). Structuur volgt
 * `HwaCalculator.tsx`: `PageHeader` + `Card`s, invoer boven, resultaat
 * onder. Handmatig schuiven gaat via `components/zaagplan/ZaagDiagram.tsx`
 * en de pure functies in `lib/zaagplan/handmatig.ts`.
 */
import { useCallback, useState, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { PageHeader } from "../components/layout/PageHeader";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { NumberInputBare } from "../components/ui/NumberInputBare";
import { ZaagDiagram } from "../components/zaagplan/ZaagDiagram";
import { generateReportDirect } from "../lib/reportClient";
import { downloadBlob, downloadTekst, kiesTekstBestand, veiligeBestandsnaam } from "../lib/zaagplan/bestand";
import { leesOnderdelenCsv, leesVoorraadCsv, schrijfOnderdelenCsv, schrijfStuklijstCsv, schrijfVoorraadCsv } from "../lib/zaagplan/csv";
import { draai2d, parkeer, type Uitkomst, verplaats1d, verplaats2d, verwijderStaaf, voegStaafToe } from "../lib/zaagplan/handmatig";
import { buildZaagplanReportData } from "../lib/zaagplan/zaagplanReportBuilder";
import { useToastStore } from "../store/toastStore";
import { leesZaagBestand, useZaagplanStore } from "../store/zaagplanStore";
import type { ZaagModus } from "../types/zaagplan";

const inputClass =
  "w-full rounded-md border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 py-1 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";
const thClass = "px-2 py-1.5 text-left text-xs font-medium uppercase tracking-wider text-on-surface-muted";
const tdClass = "px-1 py-1 align-middle";

/** Getal uit een invoerveld: spaties weg, komma als decimaalteken; bij punt én komma is het laatste het decimaalteken. */
function getal(text: string, terugval: number): number {
  const t = text.replace(/\s/g, "");
  let genormaliseerd = t;
  if (t.includes(",") && t.includes(".")) {
    genormaliseerd = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  } else if (t.includes(",")) {
    genormaliseerd = t.replace(",", ".");
  }
  const n = Number(genormaliseerd);
  return genormaliseerd !== "" && Number.isFinite(n) ? n : terugval;
}

function mmOfM2(waarde: number, modus: ZaagModus): string {
  return modus === "2d" ? `${(waarde / 1e6).toFixed(3)} m²` : `${Math.round(waarde)} mm`;
}

export function Zaagplan({ modus }: { modus: ZaagModus }) {
  const { t } = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const d2 = modus === "2d";

  const naam = useZaagplanStore((s) => s.naam);
  const state = useZaagplanStore((s) => (modus === "1d" ? s.d1 : s.d2));
  const geschiedenis = useZaagplanStore((s) => s.geschiedenis[modus]);
  const store = useZaagplanStore();
  const { voorraad, onderdelen, instellingen, resultaat, verouderd } = state;
  const bekendeMaterialen = useMemo(() => new Set(voorraad.map((v) => v.naam.trim().toLowerCase())), [voorraad]);
  const [pdfBezig, setPdfBezig] = useState(false);

  const pasToe = useCallback(
    (uit: Uitkomst) => {
      if (uit.ok) store.zetResultaat(modus, uit.resultaat);
      else addToast(`${t("zaagplan.handmatigFout")}: ${uit.fout}`, "error", 4000);
    },
    [store, modus, addToast, t],
  );

  const bereken = () => {
    const res = store.bereken(modus);
    const s = res.samenvatting;
    addToast(
      t("zaagplan.berekendToast", {
        staven: s.aantalStaven,
        afval: s.afvalPct.toFixed(1),
        ms: s.rekentijdMs.toFixed(0),
      }),
      s.nietGeplaatst > 0 ? "info" : "success",
    );
  };

  const importOnderdelen = async () => {
    const f = await kiesTekstBestand(".csv,.txt,text/csv");
    if (!f) return;
    const r = leesOnderdelenCsv(f.tekst, modus, voorraad[0]?.naam ?? "");
    if (r.rijen.length > 0) store.zetOnderdelen(modus, r.rijen);
    meldCsv(r.rijen.length, r.fouten);
  };
  const importVoorraad = async () => {
    const f = await kiesTekstBestand(".csv,.txt,text/csv");
    if (!f) return;
    const r = leesVoorraadCsv(f.tekst, modus);
    if (r.rijen.length > 0) store.zetVoorraad(modus, r.rijen);
    meldCsv(r.rijen.length, r.fouten);
  };
  const meldCsv = (n: number, fouten: string[]) => {
    if (fouten.length === 0) addToast(t("zaagplan.csvGelezen", { n }), "success");
    else addToast(`${t("zaagplan.csvGelezen", { n })}. ${t("zaagplan.csvFouten", { n: fouten.length })}: ${fouten.slice(0, 3).join("; ")}${fouten.length > 3 ? " …" : ""}`, "error", 8000);
  };

  const basisnaam = veiligeBestandsnaam(naam, "zaagplan");

  const openen = async () => {
    const f = await kiesTekstBestand(".json,application/json");
    if (!f) return;
    try {
      store.uitBestand(leesZaagBestand(f.tekst));
      addToast(t("zaagplan.geopend", { naam: f.naam }), "success");
    } catch (e) {
      addToast(`${t("zaagplan.bestandFout")}: ${e instanceof Error ? e.message : String(e)}`, "error", 6000);
    }
  };
  const opslaan = () => downloadTekst(`${basisnaam}.json`, JSON.stringify(store.naarBestand(), null, 2), "application/json");

  const pdf = async () => {
    if (!resultaat) return;
    setPdfBezig(true);
    try {
      const data = await buildZaagplanReportData({ naam, resultaat, voorraad });
      const blob = await generateReportDirect(data);
      downloadBlob(`${basisnaam}-${modus}.pdf`, blob);
      addToast(t("zaagplan.pdfOk"), "success");
    } catch (e) {
      addToast(`${t("zaagplan.pdfFout")}: ${e instanceof Error ? e.message : String(e)}`, "error", 6000);
    } finally {
      setPdfBezig(false);
    }
  };

  const s = resultaat?.samenvatting;

  return (
    <div>
      <PageHeader
        title={t(d2 ? "zaagplan.title2d" : "zaagplan.title1d")}
        subtitle={t(d2 ? "zaagplan.subtitle2d" : "zaagplan.subtitle1d")}
        actions={
          <>
            <Button size="sm" variant="secondary" onClick={() => store.laadVoorbeeld(modus)} title={t("zaagplan.voorbeeldHint")}>
              {t("zaagplan.voorbeeld")}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => store.maakLeeg(modus)}>
              {t("zaagplan.leegmaken")}
            </Button>
            <Button size="sm" variant="secondary" onClick={openen}>
              {t("zaagplan.openen")}
            </Button>
            <Button size="sm" variant="secondary" onClick={opslaan}>
              {t("zaagplan.opslaan")}
            </Button>
            <Button size="sm" onClick={pdf} disabled={!resultaat || pdfBezig} title={!resultaat ? t("zaagplan.eerstBerekenen") : undefined}>
              {pdfBezig ? t("zaagplan.pdfBezig") : t("zaagplan.pdf")}
            </Button>
          </>
        }
      />

      <div className="mx-auto max-w-6xl space-y-4 p-6">
        {/* Instellingen */}
        <Card title={t("zaagplan.instellingen")}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <label className="flex flex-col gap-1 text-sm sm:col-span-2">
              <span className="font-medium text-on-surface">{t("zaagplan.naam")}</span>
              <input className={inputClass} value={naam} onChange={(e) => store.zetNaam(e.target.value)} placeholder={t("zaagplan.naamPlaceholder")} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-on-surface">
                {t("zaagplan.kerf")} <span className="font-normal text-on-surface-muted">[mm]</span>
              </span>
              <NumberInputBare value={instellingen.kerf} onCommit={(v) => store.zetInstellingen(modus, { kerf: Math.max(0, getal(v, instellingen.kerf)) })} className={inputClass} />
              <span className="text-xs text-on-surface-muted">{t("zaagplan.kerfHint")}</span>
            </label>
            {!d2 && (
              <>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium text-on-surface">{t("zaagplan.maxDelen")}</span>
                  <NumberInputBare
                    value={instellingen.maxDelen}
                    onCommit={(v) => store.zetInstellingen(modus, { maxDelen: Math.max(1, Math.round(getal(v, instellingen.maxDelen))) })}
                    className={inputClass}
                  />
                  <span className="text-xs text-on-surface-muted">{t("zaagplan.maxDelenHint")}</span>
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium text-on-surface">
                    {t("zaagplan.overlap")} <span className="font-normal text-on-surface-muted">[mm]</span>
                  </span>
                  <NumberInputBare value={instellingen.overlap} onCommit={(v) => store.zetInstellingen(modus, { overlap: Math.max(0, getal(v, instellingen.overlap)) })} className={inputClass} />
                  <span className="text-xs text-on-surface-muted">{t("zaagplan.overlapHint")}</span>
                </label>
              </>
            )}
            {d2 && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1 accent-[var(--oaec-primary,#2563eb)]" checked={instellingen.nerfAan} onChange={(e) => store.zetInstellingen(modus, { nerfAan: e.target.checked })} />
                <span>
                  <span className="font-medium text-on-surface">{t("zaagplan.nerfAan")}</span>
                  <br />
                  <span className="text-xs text-on-surface-muted">{t("zaagplan.nerfAanHint")}</span>
                </span>
              </label>
            )}
          </div>
        </Card>

        {/* Voorraad */}
        <Card title={t(d2 ? "zaagplan.voorraad2d" : "zaagplan.voorraad1d")}>
          <p className="mb-2 text-xs text-on-surface-muted">{t("zaagplan.voorraadHint")}</p>
          <table className="w-full text-sm" data-testid="zaag-voorraad">
            <thead>
              <tr>
                <th className={thClass}>{t("zaagplan.kolom.materiaal")}</th>
                <th className={thClass}>{t("zaagplan.kolom.lengte")}</th>
                {d2 && <th className={thClass}>{t("zaagplan.kolom.breedte")}</th>}
                <th className={thClass}>{t("zaagplan.kolom.aantalVoorraad")}</th>
                <th className={thClass} />
              </tr>
            </thead>
            <tbody>
              {voorraad.map((v) => (
                <tr key={v.id}>
                  <td className={tdClass}>
                    <input className={inputClass} value={v.naam} onChange={(e) => store.wijzigVoorraad(modus, v.id, { naam: e.target.value })} list="zaag-materialen" />
                  </td>
                  <td className={`${tdClass} w-28`}>
                    <NumberInputBare value={v.lengte} onCommit={(x) => store.wijzigVoorraad(modus, v.id, { lengte: Math.max(0, getal(x, v.lengte)) })} className={inputClass} />
                  </td>
                  {d2 && (
                    <td className={`${tdClass} w-28`}>
                      <NumberInputBare value={v.breedte ?? 0} onCommit={(x) => store.wijzigVoorraad(modus, v.id, { breedte: Math.max(0, getal(x, v.breedte ?? 0)) })} className={inputClass} />
                    </td>
                  )}
                  <td className={`${tdClass} w-32`}>
                    <NumberInputBare
                      value={v.aantal ?? ""}
                      placeholder={t("zaagplan.onbeperkt")}
                      onCommit={(x) => store.wijzigVoorraad(modus, v.id, { aantal: x.trim() === "" ? null : Math.max(0, Math.round(getal(x, 0))) })}
                      className={inputClass}
                    />
                  </td>
                  <td className={`${tdClass} w-10 text-right`}>
                    <button type="button" className="text-on-surface-muted hover:text-red-500" onClick={() => store.verwijderVoorraad(modus, v.id)} aria-label={t("zaagplan.verwijderen")}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => store.voegVoorraadToe(modus)}>
              + {t("zaagplan.rijToevoegen")}
            </Button>
            <Button size="sm" variant="secondary" onClick={importVoorraad}>
              {t("zaagplan.csvImport")}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => downloadTekst(`${basisnaam}-voorraad.csv`, schrijfVoorraadCsv(voorraad, modus), "text/csv")} disabled={voorraad.length === 0}>
              {t("zaagplan.csvExport")}
            </Button>
          </div>
        </Card>

        {/* Onderdelen */}
        <Card title={t("zaagplan.onderdelen")}>
          <p className="mb-2 text-xs text-on-surface-muted">{t(d2 ? "zaagplan.onderdelenHint2d" : "zaagplan.onderdelenHint1d")}</p>
          <datalist id="zaag-materialen">
            {[...new Set(voorraad.map((v) => v.naam).filter(Boolean))].map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <table className="w-full text-sm" data-testid="zaag-onderdelen">
            <thead>
              <tr>
                <th className={thClass}>{t("zaagplan.kolom.naam")}</th>
                <th className={thClass}>{t("zaagplan.kolom.lengte")}</th>
                {d2 && <th className={thClass}>{t("zaagplan.kolom.breedte")}</th>}
                <th className={thClass}>{t("zaagplan.kolom.aantal")}</th>
                <th className={thClass}>{t("zaagplan.kolom.materiaal")}</th>
                {d2 && <th className={thClass}>{t("zaagplan.kolom.nerf")}</th>}
                <th className={thClass} />
              </tr>
            </thead>
            <tbody>
              {onderdelen.map((o) => {
                const bekend = bekendeMaterialen.has(o.materiaal.trim().toLowerCase());
                return (
                  <tr key={o.id}>
                    <td className={tdClass}>
                      <input className={inputClass} value={o.naam} onChange={(e) => store.wijzigOnderdeel(modus, o.id, { naam: e.target.value })} />
                    </td>
                    <td className={`${tdClass} w-28`}>
                      <NumberInputBare value={o.lengte} onCommit={(x) => store.wijzigOnderdeel(modus, o.id, { lengte: Math.max(0, getal(x, o.lengte)) })} className={inputClass} />
                    </td>
                    {d2 && (
                      <td className={`${tdClass} w-28`}>
                        <NumberInputBare value={o.breedte ?? 0} onCommit={(x) => store.wijzigOnderdeel(modus, o.id, { breedte: Math.max(0, getal(x, o.breedte ?? 0)) })} className={inputClass} />
                      </td>
                    )}
                    <td className={`${tdClass} w-20`}>
                      <NumberInputBare value={o.aantal} onCommit={(x) => store.wijzigOnderdeel(modus, o.id, { aantal: Math.max(0, Math.round(getal(x, o.aantal))) })} className={inputClass} />
                    </td>
                    <td className={tdClass}>
                      <input
                        className={`${inputClass} ${bekend ? "" : "border-amber-500"}`}
                        value={o.materiaal}
                        list="zaag-materialen"
                        title={bekend ? undefined : t("zaagplan.materiaalOnbekend")}
                        onChange={(e) => store.wijzigOnderdeel(modus, o.id, { materiaal: e.target.value })}
                      />
                    </td>
                    {d2 && (
                      <td className={`${tdClass} w-16 text-center`}>
                        <input type="checkbox" className="accent-[var(--oaec-primary,#2563eb)]" checked={o.nerf} onChange={(e) => store.wijzigOnderdeel(modus, o.id, { nerf: e.target.checked })} aria-label={t("zaagplan.kolom.nerf")} />
                      </td>
                    )}
                    <td className={`${tdClass} w-10 text-right`}>
                      <button type="button" className="text-on-surface-muted hover:text-red-500" onClick={() => store.verwijderOnderdeel(modus, o.id)} aria-label={t("zaagplan.verwijderen")}>
                        ×
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => store.voegOnderdeelToe(modus)}>
              + {t("zaagplan.rijToevoegen")}
            </Button>
            <Button size="sm" variant="secondary" onClick={importOnderdelen}>
              {t("zaagplan.csvImport")}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => downloadTekst(`${basisnaam}-onderdelen.csv`, schrijfOnderdelenCsv(onderdelen, modus), "text/csv")} disabled={onderdelen.length === 0}>
              {t("zaagplan.csvExport")}
            </Button>
            <span className="ml-auto text-xs text-on-surface-muted">
              {t("zaagplan.totaalStukken", { n: onderdelen.reduce((a, o) => a + o.aantal, 0) })}
            </span>
            <Button onClick={bereken} disabled={onderdelen.length === 0 || voorraad.length === 0} data-testid="zaag-bereken">
              {resultaat ? t("zaagplan.berekenOpnieuw") : t("zaagplan.bereken")}
            </Button>
          </div>
        </Card>

        {/* Resultaat */}
        <Card title={t("zaagplan.resultaat")} data-testid="zaag-resultaat">
          {!resultaat || !s ? (
            <p className="text-sm text-on-surface-muted">{t("zaagplan.geenResultaat")}</p>
          ) : (
            <div className="space-y-4">
              {verouderd && <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-on-surface">{t("zaagplan.verouderd")}</p>}
              <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
                <Kengetal label={t(d2 ? "zaagplan.samenvatting.platen" : "zaagplan.samenvatting.staven")} waarde={String(s.aantalStaven)} />
                <Kengetal label={t("zaagplan.samenvatting.stukken")} waarde={String(s.aantalStukken)} />
                <Kengetal label={t("zaagplan.samenvatting.voorraad")} waarde={mmOfM2(s.totaalVoorraad, modus)} />
                <Kengetal label={t("zaagplan.samenvatting.netto")} waarde={mmOfM2(s.totaalNetto, modus)} />
                <Kengetal label={t("zaagplan.samenvatting.afval")} waarde={`${mmOfM2(s.afval, modus)} (${s.afvalPct.toFixed(1)} %)`} />
                <Kengetal label={t("zaagplan.samenvatting.benutting")} waarde={`${s.benuttingPct.toFixed(1)} %`} />
                <Kengetal label={t("zaagplan.samenvatting.nietGeplaatst")} waarde={String(s.nietGeplaatst)} accent={s.nietGeplaatst > 0} />
                <Kengetal label={t("zaagplan.samenvatting.rekentijd")} waarde={`${s.rekentijdMs.toFixed(0)} ms`} />
                {s.ondergrens !== null && (
                  <Kengetal label={t("zaagplan.samenvatting.ondergrens")} waarde={`${s.ondergrens}${s.optimaalBewezen ? ` (${t("zaagplan.optimaalBewezen")})` : ""}`} />
                )}
              </dl>
              {resultaat.meldingen.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-on-surface-secondary">
                  {resultaat.meldingen.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => store.ongedaan(modus)} disabled={geschiedenis.length === 0}>
                  {t("zaagplan.ongedaan")} ({geschiedenis.length})
                </Button>
                <Button size="sm" variant="secondary" onClick={() => downloadTekst(`${basisnaam}-stuklijst.csv`, schrijfStuklijstCsv(resultaat), "text/csv")}>
                  {t("zaagplan.stuklijstCsv")}
                </Button>
                <span className="text-xs text-on-surface-muted">
                  {t("zaagplan.strategie")}: {resultaat.strategie}
                </span>
              </div>
              <ZaagDiagram
                resultaat={resultaat}
                voorraad={voorraad}
                onVerplaats1d={(stukId, doel, index) => pasToe(verplaats1d(resultaat, stukId, doel, index))}
                onVerplaats2d={(stukId, doel, x, y, gedraaid) => pasToe(verplaats2d(resultaat, stukId, doel, x, y, gedraaid))}
                onParkeer={(stukId) => pasToe(parkeer(resultaat, stukId))}
                onDraai={(stukId) => pasToe(draai2d(resultaat, stukId))}
                onVoegStaafToe={(voorraadId) => {
                  const v = voorraad.find((q) => q.id === voorraadId);
                  if (v) pasToe(voegStaafToe(resultaat, v));
                }}
                onVerwijderStaaf={(staafId) => pasToe(verwijderStaaf(resultaat, staafId))}
              />
            </div>
          )}
        </Card>

        <p className="text-xs text-on-surface-muted">{t("zaagplan.voetnoot")}</p>
      </div>
    </div>
  );
}

function Kengetal({ label, waarde, accent = false }: { label: string; waarde: string; accent?: boolean }) {
  return (
    <div className="contents">
      <dt className="text-on-surface-muted">{label}</dt>
      <dd className={`font-mono ${accent ? "text-amber-500" : "text-on-surface"}`}>{waarde}</dd>
    </div>
  );
}
