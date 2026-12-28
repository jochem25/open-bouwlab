/** Resultaat van de IFC-berekening: L3D, warmtestroom, koudste punt, fRsi met Bbl-toets, oppervlakken en rekencontrole. */
import { useTranslation } from "react-i18next";

import type { Ifc3dStand } from "../../lib/ifc3d/ifc3dModel";
import { GEBRUIKSFUNCTIES, type Gebruiksfunctie, fEisBbl } from "../../lib/thermal3dModel";
import type { T3dUitvoer } from "../../types/thermal3d";
import { vast } from "../thermal3d/Resultaat3dPaneel";
import { Card } from "../ui/Card";

function Regel({ label, waarde, hoofd = false, sub }: { label: string; waarde: string; hoofd?: boolean; sub?: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-on-surface-muted">{label}</span>
        <span className={`tabular-nums ${hoofd ? "font-semibold text-on-surface" : "text-on-surface-secondary"}`}>{waarde}</span>
      </div>
      {sub && <p className="text-[11px] text-on-surface-muted">{sub}</p>}
    </div>
  );
}

export function ResultaatIfcPaneel({ stand, uitvoer, wijzig, voorbehoud }: { stand: Ifc3dStand; uitvoer: T3dUitvoer; wijzig: (maak: (s: Ifc3dStand) => Ifc3dStand) => void; voorbehoud: string[] }) {
  const { t } = useTranslation();
  const eis = fEisBbl(stand.gebruiksfunctie);
  const f = uitvoer.f_rsi;
  const rsiBinnen = [...new Set(Object.values(stand.randklassen).filter((r) => r.rol === "binnen").map((r) => r.rs))];
  const binnen = uitvoer.omgevingen.find((o) => o.naam === uitvoer.binnen);
  const buiten = uitvoer.omgevingen.find((o) => o.naam === uitvoer.buiten);
  return (
    <Card title={t("detail3d.resultaat")}>
      <div className="space-y-3 text-sm" data-testid="resultaat-ifc">
        {uitvoer.l3d !== null && <Regel hoofd label="L3D" waarde={`${vast(uitvoer.l3d, 4)} W/K`} sub={t("detail3dIfc.resultaat.l3dUitleg")} />}
        <Regel label={t("detail3dIfc.resultaat.warmtestroom")} waarde={`${vast(uitvoer.warmtestroom, 2)} W`} />
        {binnen && <Regel label={t("detail3dIfc.resultaat.oppervlakBinnen")} waarde={`${vast(binnen.oppervlak, 3)} m²`} />}
        {buiten && <Regel label={t("detail3dIfc.resultaat.oppervlakBuiten")} waarde={`${vast(buiten.oppervlak, 3)} m²`} />}
        {f !== null && (
          <div className="space-y-1 border-t border-[var(--oaec-border)] pt-2" data-testid="f-toets">
            <Regel hoofd label={`fRsi (Rsi ${rsiBinnen.map((r) => vast(r, 2)).join(" / ") || "?"})`} waarde={vast(f, 3)} />
            {uitvoer.tsi_min && (
              <Regel label={t("detail3d.koudstePunt")} waarde={`${vast(uitvoer.tsi_min.t, 2)} °C (${Math.round(uitvoer.tsi_min.x)}, ${Math.round(uitvoer.tsi_min.y)}, ${Math.round(uitvoer.tsi_min.z)})`} />
            )}
            <label className="flex items-center justify-between gap-2 text-on-surface-muted">
              {t("detail3d.gebruiksfunctie")}
              <select
                className="h-7 rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-1 text-xs text-on-surface"
                value={stand.gebruiksfunctie}
                onChange={(e) => wijzig((s) => ({ ...s, gebruiksfunctie: e.target.value as Gebruiksfunctie }))}
              >
                {GEBRUIKSFUNCTIES.map((g) => (
                  <option key={g} value={g}>
                    {t(`detail3d.functies.${g}`)}
                  </option>
                ))}
              </select>
            </label>
            {eis === null ? (
              <p className="text-xs text-on-surface-muted">{t("detail3d.fGeenEis")}</p>
            ) : voorbehoud.length > 0 ? (
              <div className="rounded-md border border-amber-400 px-2 py-1 text-xs text-amber-800" data-testid="f-oordeel" data-oordeel="geen">
                <p className="font-medium">{t("detail3dIfc.voorbehoud.geenOordeel", { f: vast(f, 3), eis: vast(eis, 2) })}</p>
                <ul className="list-disc pl-4">
                  {voorbehoud.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className={`text-xs font-medium ${f >= eis ? "text-green-600" : "text-red-500"}`} data-testid="f-oordeel" data-oordeel={f >= eis ? "voldoet" : "voldoet-niet"}>
                {t(f >= eis ? "detail3d.fVoldoet" : "detail3d.fVoldoetNiet", { f: vast(f, 3), eis: vast(eis, 2) })}
              </p>
            )}
            <p className="text-[11px] text-on-surface-muted">{t("detail3d.fNen2778")}</p>
            <p className="text-[11px] text-on-surface-muted">{t("detail3d.fHint")}</p>
          </div>
        )}
        <div className="space-y-1 border-t border-[var(--oaec-border)] pt-2 text-xs text-on-surface-muted">
          <p>{t("detail3dIfc.resultaat.oplosser", { cellen: uitvoer.oplosser.cellen.toLocaleString("nl-NL"), totaal: uitvoer.rooster.cellen_totaal.toLocaleString("nl-NL"), iteraties: uitvoer.oplosser.iteraties, balans: uitvoer.oplosser.balansfout.toExponential(1) })}</p>
          {uitvoer.waarschuwingen.map((w) => (
            <p key={w} className="font-medium text-amber-700">
              {w}
            </p>
          ))}
        </div>
      </div>
    </Card>
  );
}
