/** Resultaten van het 2D-detail: psi, fRsi, warmtestromen en rekencontrole. */
import { useTranslation } from "react-i18next";

import { rasterVerschil } from "../../lib/thermal2dBeeld";
import { type KleurschaalNaam, kleurCssVan } from "../../lib/thermal2dWeergave";
import type { T2dUitvoer } from "../../types/thermal2d";
import { Card } from "../ui/Card";

/** Vast aantal decimalen (geen -0). */
const vast = (v: number, n: number) => (Number(v.toFixed(n)) + 0).toFixed(n);

function Regel({ label, waarde, hoofd = false }: { label: string; waarde: string; hoofd?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-on-surface-muted">{label}</span>
      <span
        className={`tabular-nums ${hoofd ? "font-semibold text-on-surface" : "text-on-surface-secondary"}`}
      >
        {waarde}
      </span>
    </div>
  );
}

/** `rsi`: de Rsi-waarden van de binnenranden waarmee fRsi is bepaald (meestal één). */
export function ResultaatPaneel({ uitvoer, rsi = [] }: { uitvoer: T2dUitvoer; rsi?: number[] }) {
  const { t } = useTranslation();
  const raster = rasterVerschil(uitvoer);

  return (
    <Card title={t("detail2d.resultaat")}>
      <div className="space-y-2 text-sm" data-testid="resultaat">
        {uitvoer.psi !== null && (
          <Regel hoofd label="ψ" waarde={`${vast(uitvoer.psi, 3)} W/(m·K)`} />
        )}
        {uitvoer.f_rsi !== null && (
          <>
            <Regel
              hoofd
              label={`fRsi (Rsi ${rsi.length > 0 ? rsi.map((v) => vast(v, 2)).join(" / ") : "?"})`}
              waarde={vast(uitvoer.f_rsi, 3)}
            />
            <p className="text-xs text-on-surface-muted" data-testid="frsi-hint">
              {t("detail2d.fRsiHint", { rsi: rsi.length > 0 ? rsi.map((v) => vast(v, 2)).join(" / ") : "?" })}
            </p>
          </>
        )}
        {uitvoer.tsi_min && (
          <Regel
            label={t("detail2d.koudstePunt")}
            waarde={`${vast(uitvoer.tsi_min.t, 1)} °C (x ${Math.round(uitvoer.tsi_min.x)}, y ${Math.round(uitvoer.tsi_min.y)})`}
          />
        )}
        <Regel label="L2D" waarde={`${vast(uitvoer.l2d, 3)} W/(m·K)`} />
        <Regel label="Σ U·l" waarde={`${vast(uitvoer.som_ul, 3)} W/(m·K)`} />
        <Regel
          label={t("detail2d.warmtestroom")}
          waarde={`${vast(uitvoer.warmtestroom, 2)} W/m`}
        />

        <table className="mt-2 w-full text-left text-xs">
          <thead className="text-on-surface-muted">
            <tr>
              <th className="font-medium">{t("detail2d.rand")}</th>
              <th className="text-right font-medium">W/m</th>
              <th className="text-right font-medium">T min [°C]</th>
              <th className="text-right font-medium">T max [°C]</th>
            </tr>
          </thead>
          <tbody className="tabular-nums text-on-surface-secondary">
            {uitvoer.randen.map((r) => (
              <tr key={r.naam}>
                <td>{r.naam}</td>
                <td className="text-right">{vast(r.warmtestroom, 2)}</td>
                <td className="text-right">{vast(r.t_min, 1)}</td>
                <td className="text-right">{vast(r.t_max, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="pt-1 text-xs text-on-surface-muted">
          {t("detail2d.controle", {
            cellen: uitvoer.oplosser.cellen,
            balans: uitvoer.oplosser.balansfout.toExponential(0),
          })}
          {raster &&
            ` ${t("detail2d.controleRaster", {
              grootheid: raster.grootheid,
              verschil: vast(raster.absoluut, 4),
              procent: vast(100 * raster.relatief, 1),
            })}`}
        </p>
        {raster?.teGroot && (
          <p className="oa-warning-box rounded-md border px-3 py-2 text-xs">
            {t("detail2d.rasterGrof")}
          </p>
        )}
        {uitvoer.waarschuwingen.map((w) => (
          <p key={w} className="oa-warning-box rounded-md border px-3 py-2 text-xs">
            {w}
          </p>
        ))}
      </div>
    </Card>
  );
}

/** Legenda van de kleurenkaart. */
export function KleurLegenda({ schaal = "koudwarm", tMin, tMax }: { schaal?: KleurschaalNaam; tMin: number; tMax: number }) {
  const stops = [0, 0.25, 0.5, 0.75, 1];
  const kleurCss = (f: number) => kleurCssVan(schaal, f);
  return (
    <div className="flex items-center gap-2 text-xs tabular-nums text-on-surface-secondary">
      <span>{vast(tMin, 0)} °C</span>
      <span
        className="h-3 w-40 rounded-sm border border-[var(--oaec-border)]"
        style={{ background: `linear-gradient(to right, ${stops.map(kleurCss).join(",")})` }}
      />
      <span>{vast(tMax, 0)} °C</span>
    </div>
  );
}
