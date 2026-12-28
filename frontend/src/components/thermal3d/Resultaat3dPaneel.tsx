/** Resultaten van het 3D-detail: chi met zichtbare aftrekking, fRsi met Bbl-toets, warmtestromen en rekencontrole. */
import { useTranslation } from "react-i18next";

import { type Detail3d, type Gebruiksfunctie, GEBRUIKSFUNCTIES, chiTermen, fEisBbl } from "../../lib/thermal3dModel";
import type { T3dUitvoer } from "../../types/thermal3d";
import { Card } from "../ui/Card";

/** Vast aantal decimalen (geen -0). */
export const vast = (v: number, n: number) => (Number(v.toFixed(n)) + 0).toFixed(n);
/** Aftrekterm met het teken in de waarde: "− 0.0500" of, bij een negatieve ψ, "+ 0.0500". */
export const aftrek = (v: number | null, n = 4) => (v === null ? "− ?" : v < 0 ? `+ ${vast(-v, n)}` : `− ${vast(v, n)}`);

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

export function Resultaat3dPaneel({
  detail,
  uitvoer,
  wijzig,
}: {
  detail: Detail3d;
  uitvoer: T3dUitvoer;
  wijzig: (maak: (d: Detail3d) => Detail3d) => void;
}) {
  const { t } = useTranslation();
  const termen = chiTermen(detail, uitvoer);
  const eis = fEisBbl(detail.gebruiksfunctie);
  const f = uitvoer.f_rsi;
  const rsiBinnen = [...new Set(detail.randen.filter((r) => r.omgevingId === detail.binnenId).map((r) => r.rs))];
  const v = uitvoer.verfijning;
  const grof = (v?.verschil_l3d ?? 0) >= 0.01 || (v?.verschil_chi ?? 0) >= 0.002;

  return (
    <Card title={t("detail3d.resultaat")}>
      <div className="space-y-3 text-sm" data-testid="resultaat-3d">
        {uitvoer.l3d !== null && (
          <div className="space-y-1" data-testid="chi-aftrekking">
            <Regel hoofd label="L3D" waarde={`${vast(uitvoer.l3d, 4)} W/K`} sub={t("detail3d.l3dUitleg", { binnen: uitvoer.binnen, buiten: uitvoer.buiten })} />
            {termen.vlak.map((x, i) => (
              <Regel key={`v${i}`} label={`− ${x.label}`} waarde={`${aftrek(x.waarde)} W/K`} sub={x.verouderd ? `${x.bron} — ${t("detail3d.deelVerouderd")}` : x.bron} />
            ))}
            {termen.lijn.map((x, i) => (
              <Regel key={`l${i}`} label={`− ${x.label}`} waarde={`${aftrek(x.waarde)} W/K`} sub={x.verouderd ? `${x.bron} — ${t("detail3d.deelVerouderd")}` : x.bron} />
            ))}
            {termen.chi !== null ? (
              <div className="border-t border-[var(--oaec-border)] pt-1">
                <Regel hoofd label="χ = L3D − Σ U·A − Σ ψ·l" waarde={`${vast(termen.chi, 4)} W/K`} />
              </div>
            ) : termen.vlak.length + termen.lijn.length === 0 ? (
              <p className="text-xs text-on-surface-muted">{t("detail3d.geenChi")}</p>
            ) : (
              <div className="border-t border-[var(--oaec-border)] pt-1" data-testid="chi-onbepaald">
                {termen.l3dMinUa !== null && <Regel label={t("detail3d.l3dMinUa")} waarde={`${vast(termen.l3dMinUa, 4)} W/K`} />}
                <p className="text-xs font-medium text-amber-600">{t(termen.verouderd ? "detail3d.chiVerouderd" : "detail3d.chiOnbepaald")}</p>
              </div>
            )}
          </div>
        )}

        {f !== null && (
          <div className="space-y-1 border-t border-[var(--oaec-border)] pt-2" data-testid="f-toets">
            <Regel hoofd label={`fRsi (Rsi ${rsiBinnen.map((r) => vast(r, 2)).join(" / ") || "?"})`} waarde={vast(f, 3)} />
            {uitvoer.tsi_min && (
              <Regel
                label={t("detail3d.koudstePunt")}
                waarde={`${vast(uitvoer.tsi_min.t, 2)} °C (${Math.round(uitvoer.tsi_min.x)}, ${Math.round(uitvoer.tsi_min.y)}, ${Math.round(uitvoer.tsi_min.z)})`}
              />
            )}
            <label className="flex items-center justify-between gap-2 text-on-surface-muted">
              {t("detail3d.gebruiksfunctie")}
              <select
                className="rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 py-1 text-sm text-on-surface"
                value={detail.gebruiksfunctie}
                onChange={(e) => wijzig((d) => ({ ...d, gebruiksfunctie: e.target.value as Gebruiksfunctie }))}
              >
                {GEBRUIKSFUNCTIES.map((g) => (
                  <option key={g} value={g}>
                    {t(`detail3d.functies.${g}`)}
                  </option>
                ))}
              </select>
            </label>
            {eis === null ? (
              <p className="text-xs text-on-surface-secondary">{t("detail3d.fGeenEis")}</p>
            ) : (
              <p className={`text-xs font-medium ${f >= eis ? "text-green-600" : "text-red-500"}`} data-testid="f-oordeel">
                {t(f >= eis ? "detail3d.fVoldoet" : "detail3d.fVoldoetNiet", { f: vast(f, 3), eis: vast(eis, 2) })}
              </p>
            )}
            <p className="text-[11px] text-on-surface-muted">{t("detail3d.fNen2778")}</p>
            <p className="text-[11px] text-on-surface-muted">{t("detail3d.fHint", { rsi: rsiBinnen.map((r) => vast(r, 2)).join(" / ") })}</p>
          </div>
        )}

        <div className="space-y-1 border-t border-[var(--oaec-border)] pt-2">
          {uitvoer.omgevingen.map((o) => (
            <Regel
              key={o.naam}
              label={`${t("detail3d.warmtestroomVan")} ${o.naam} (${vast(o.t, 1)} °C, ${vast(o.oppervlak, 3)} m²)`}
              waarde={`${vast(o.warmtestroom, 3)} W`}
              sub={o.t_opp_min ? `${t("detail3d.oppervlak")} ${vast(o.t_opp_min.t, 2)} … ${vast(o.t_opp_max?.t ?? o.t_opp_min.t, 2)} °C` : undefined}
            />
          ))}
        </div>

        <div className="space-y-1 border-t border-[var(--oaec-border)] pt-2 text-xs text-on-surface-muted">
          <p>
            {t("detail3d.controle", {
              cellen: uitvoer.oplosser.cellen.toLocaleString("nl-NL"),
              totaal: uitvoer.rooster.cellen_totaal.toLocaleString("nl-NL"),
              iteraties: uitvoer.oplosser.iteraties,
              balans: uitvoer.oplosser.balansfout.toExponential(1),
            })}
          </p>
          {v && (
            <p className={grof ? "font-medium text-red-500" : undefined} data-testid="verfijning">
              {t("detail3d.controleVerfijning", {
                cellen: v.cellen.toLocaleString("nl-NL"),
                l3d: v.verschil_l3d === null ? "–" : `${(100 * v.verschil_l3d).toFixed(2)} %`,
                chi: v.verschil_chi === null ? "–" : `${vast(v.verschil_chi, 4)} W/K`,
                tsi: v.tsi_min === null || !uitvoer.tsi_min ? "–" : `${vast(v.tsi_min - uitvoer.tsi_min.t, 3)} K`,
              })}
              {grof && ` ${t("detail3d.rasterGrof")}`}
            </p>
          )}
          {uitvoer.waarschuwingen.map((w) => (
            <p key={w} className="text-amber-600">
              {w}
            </p>
          ))}
        </div>
      </div>
    </Card>
  );
}
