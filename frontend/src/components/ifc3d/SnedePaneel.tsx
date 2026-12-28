/**
 * 2D-snede uit hetzelfde rooster (stap 7): snijvlak kiezen, 1D-delen voor psi,
 * berekening met `thermal2d_core::bereken_rooster` en het resultaat (L2D, psi,
 * fRsi, randen per klasse) naast het snedebeeld.
 */
import { useTranslation } from "react-i18next";

import { AS_NAMEN, type Ifc3dStand, type SnedeDeel, snedePlaats } from "../../lib/ifc3d/ifc3dModel";
import { type RandKlasse, RAND_KLASSEN, type Snede2d, type SnedeResultaat } from "../../types/ifc3d";
import { vast } from "../thermal3d/Resultaat3dPaneel";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { SnedeBeeld } from "./SnedeBeeld";

export interface SnedePaneelProps {
  stand: Ifc3dStand;
  wijzig: (maak: (s: Ifc3dStand) => Ifc3dStand) => void;
  /** Plak zonder berekening (voorbeeld), of null als er nog geen rooster is. */
  voorbeeld: Snede2d | null;
  resultaat: SnedeResultaat | null;
  verouderd: boolean;
  bezig: boolean;
  fout: string | null;
  blokkerend: boolean;
  onBereken: () => void;
  kleurVan: (materiaal: number) => string;
  materiaalNaam: (materiaal: number | null) => string;
  /** Midden van de binnenruimte in de kubus [mm]; voor de knop "door de ruimte". */
  binnenpunt: [number, number, number] | null;
}

export function SnedePaneel({ stand, wijzig, voorbeeld, resultaat, verouderd, bezig, fout, blokkerend, onBereken, kleurVan, materiaalNaam, binnenpunt }: SnedePaneelProps) {
  const { t } = useTranslation();
  const plaats = snedePlaats(stand);
  const snede = resultaat && !verouderd ? resultaat.snede : voorbeeld;
  const uitvoer = resultaat && !verouderd ? resultaat.uitvoer : null;
  const rolVan = (k: RandKlasse) => stand.randklassen[k].rol;
  const tMin = Math.min(stand.tBinnen, stand.tBuiten);
  const tMax = Math.max(stand.tBinnen, stand.tBuiten);
  const punt: [number, number] | null = stand.punt && snede ? [stand.punt[snede.h_as], stand.punt[snede.v_as]] : null;
  const wijzigDeel = (i: number, deel: Partial<SnedeDeel>) => wijzig((s) => ({ ...s, snede: { ...s.snede, delen: s.snede.delen.map((d, k) => (k === i ? { ...d, ...deel } : d)) } }));
  const materialenInSnede = snede ? [...new Set(snede.cel_materiaal.filter((m) => m >= 0))].sort((a, b) => a - b) : [];
  const somUl = uitvoer?.som_ul ?? null;
  // Randen in de voorbeeldplak per rol: zonder binnen- of buitenrand is er niets te rekenen.
  const rollen = { binnen: 0, buiten: 0 };
  for (const f of voorbeeld?.vlakken ?? []) {
    const rol = rolVan(RAND_KLASSEN[f.rand] ?? "binnen_wand");
    if (rol !== "adiabatisch") rollen[rol]++;
  }
  const randenOntbreken = voorbeeld !== null && (rollen.binnen === 0 || rollen.buiten === 0);
  const naarBinnenpunt = binnenpunt && (plaats === null || Math.abs(binnenpunt[stand.snede.as] - plaats) > 0.5) ? binnenpunt[stand.snede.as] : null;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div>
        <p className="mb-2 text-xs text-on-surface-muted">{t("detail3dIfc.snede.uitleg")}</p>
        {snede ? (
          <>
            <SnedeBeeld snede={snede} uitvoer={uitvoer} tMin={tMin} tMax={tMax} kleurVan={kleurVan} rolVan={rolVan} punt={punt} />
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-on-surface-secondary" data-testid="snede-legenda">
              <span>{t("detail3dIfc.snede.assen", { h: AS_NAMEN[snede.h_as], v: AS_NAMEN[snede.v_as], as: AS_NAMEN[snede.as_index], plaats: Math.round(snede.plaats) })}</span>
              {materialenInSnede.map((m) => (
                <span key={m} className="inline-flex items-center gap-1">
                  <span className="inline-block h-3 w-3 rounded-sm border border-black/20" style={{ background: kleurVan(m) }} />
                  {materiaalNaam(m)}
                </span>
              ))}
              <span className="inline-flex items-center gap-1"><span className="inline-block h-1 w-4 bg-red-600" />{t("detail3dIfc.rol.binnen")}</span>
              <span className="inline-flex items-center gap-1"><span className="inline-block h-1 w-4 bg-blue-600" />{t("detail3dIfc.rol.buiten")}</span>
            </div>
          </>
        ) : (
          <p className="text-sm text-on-surface-muted">{t("detail3dIfc.snede.geenRooster")}</p>
        )}
      </div>
      <div className="space-y-3 text-sm">
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-on-surface-secondary">{t("detail3dIfc.snede.as")}</span>
            <select
              className="oa-select w-full rounded border border-[var(--oaec-border)] bg-surface px-2 py-1.5 text-sm"
              value={stand.snede.as}
              onChange={(e) => wijzig((s) => ({ ...s, snede: { ...s.snede, as: Number(e.target.value) as 0 | 1 | 2, plaats: null } }))}
              data-testid="snede-as"
            >
              {AS_NAMEN.map((naam, i) => (
                <option key={naam} value={i}>
                  {t("detail3dIfc.snede.loodrechtOp", { as: naam })}
                </option>
              ))}
            </select>
          </label>
          <Input
            id="snede-plaats"
            label={t("detail3dIfc.snede.plaats")}
            unit="mm"
            type="number"
            step={10}
            value={plaats ?? ""}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (e.target.value === "" || !Number.isFinite(v)) return;
              wijzig((s) => ({ ...s, snede: { ...s.snede, plaats: Math.round(v) } }));
            }}
          />
        </div>
        <Input
          id="snede-verfijning"
          label={t("detail3dIfc.snede.verfijning")}
          type="number"
          min={1}
          max={8}
          step={1}
          value={stand.snede.verfijning}
          onChange={(e) => {
            const v = Math.round(Number(e.target.value));
            if (Number.isFinite(v) && v >= 1 && v <= 8) wijzig((s) => ({ ...s, snede: { ...s.snede, verfijning: v } }));
          }}
        />
        <p className="text-[11px] text-on-surface-muted">{t("detail3dIfc.snede.verfijningUitleg")}</p>
        {stand.snede.plaats !== null && stand.punt && (
          <button type="button" className="text-xs text-primary underline" onClick={() => wijzig((s) => ({ ...s, snede: { ...s.snede, plaats: null } }))}>
            {t("detail3dIfc.snede.doorPunt")}
          </button>
        )}
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-medium text-on-surface-secondary">{t("detail3dIfc.snede.delen")}</span>
            <Button size="sm" variant="ghost" onClick={() => wijzig((s) => ({ ...s, snede: { ...s.snede, delen: [...s.snede.delen, { naam: "", u: 0, lengte: 0 }] } }))}>
              {t("detail2d.deelToevoegen")}
            </Button>
          </div>
          <p className="mb-1 text-[11px] text-on-surface-muted">{t("detail3dIfc.snede.delenUitleg")}</p>
          {stand.snede.delen.map((d, i) => (
            <div key={i} className="mb-1 grid grid-cols-[1fr_80px_80px_28px] items-end gap-1" data-testid={`snede-deel-${i}`}>
              <Input id={`snede-deel-naam-${i}`} label={i === 0 ? t("detail2d.naam") : undefined} value={d.naam} onChange={(e) => wijzigDeel(i, { naam: e.target.value })} />
              <Input id={`snede-deel-u-${i}`} label={i === 0 ? "U" : undefined} type="number" step={0.01} min={0} value={d.u} onChange={(e) => wijzigDeel(i, { u: Math.max(0, Number(e.target.value) || 0) })} />
              <Input id={`snede-deel-l-${i}`} label={i === 0 ? "l [mm]" : undefined} type="number" step={10} min={0} value={d.lengte} onChange={(e) => wijzigDeel(i, { lengte: Math.max(0, Number(e.target.value) || 0) })} />
              <button type="button" className="pb-1.5 text-on-surface-muted hover:text-red-600" title={t("detail2d.verwijder")} onClick={() => wijzig((s) => ({ ...s, snede: { ...s.snede, delen: s.snede.delen.filter((_, k) => k !== i) } }))}>
                ×
              </button>
            </div>
          ))}
        </div>
        {randenOntbreken && (
          <div className="rounded-md border border-amber-400 px-3 py-2 text-xs text-amber-800" data-testid="snede-randen-ontbreken">
            <p>{t("detail3dIfc.snede.randenOntbreken", { binnen: rollen.binnen, buiten: rollen.buiten })}</p>
            {naarBinnenpunt !== null && (
              <button type="button" className="mt-1 text-primary underline" onClick={() => wijzig((s) => ({ ...s, snede: { ...s.snede, plaats: Math.round(naarBinnenpunt) } }))}>
                {t("detail3dIfc.snede.naarBinnenpunt", { plaats: Math.round(naarBinnenpunt) })}
              </button>
            )}
          </div>
        )}
        {snede && snede.randen_loodrecht > 0 && (
          <p className="rounded-md border border-amber-400 px-3 py-2 text-xs text-amber-800" data-testid="snede-randen-loodrecht">
            {t("detail3dIfc.snede.randenLoodrecht", { aantal: snede.randen_loodrecht })}
          </p>
        )}
        <Button onClick={onBereken} disabled={!voorbeeld || blokkerend || bezig || plaats === null || randenOntbreken} data-testid="snede-bereken">
          {bezig ? t("detail3d.bezig") : t("detail3dIfc.snede.bereken")}
        </Button>
        {fout && (
          <div role="alert" className="rounded-md border border-red-400 px-3 py-2 text-sm text-red-500" data-testid="snede-fout">
            {fout}
          </div>
        )}
        {resultaat && verouderd && <p className="text-xs font-medium text-amber-700">{t("detail3dIfc.resultaatVerouderd")}</p>}
        {uitvoer && (
          <div className="space-y-1 border-t border-[var(--oaec-border)] pt-2 tabular-nums" data-testid="snede-resultaat">
            <div className="flex justify-between"><span className="text-on-surface-muted">L2D</span><span className="font-semibold">{`${vast(uitvoer.l2d, 4)} W/(m·K)`}</span></div>
            {uitvoer.psi !== null && somUl !== null && (
              <>
                <div className="flex justify-between"><span className="text-on-surface-muted">Σ U·l</span><span>{`${vast(somUl, 4)} W/(m·K)`}</span></div>
                <div className="flex justify-between"><span className="text-on-surface-muted">ψ</span><span className="font-semibold">{`${vast(uitvoer.psi, 4)} W/(m·K)`}</span></div>
              </>
            )}
            <div className="flex justify-between"><span className="text-on-surface-muted">{t("detail3dIfc.resultaat.warmtestroom")}</span><span>{`${vast(uitvoer.warmtestroom, 3)} W/m`}</span></div>
            {uitvoer.f_rsi !== null && <div className="flex justify-between"><span className="text-on-surface-muted">fRsi</span><span className="font-semibold">{vast(uitvoer.f_rsi, 3)}</span></div>}
            {uitvoer.tsi_min && (
              <div className="flex justify-between"><span className="text-on-surface-muted">{t("detail3d.koudstePunt")}</span><span>{`${vast(uitvoer.tsi_min.t, 2)} °C (${Math.round(uitvoer.tsi_min.x)}, ${Math.round(uitvoer.tsi_min.y)})`}</span></div>
            )}
            <table className="mt-2 w-full text-xs">
              <thead>
                <tr className="text-left text-on-surface-muted"><th className="font-medium">{t("detail3dIfc.randen.klasse")}</th><th className="text-right font-medium">l [mm]</th><th className="text-right font-medium">Φ [W/m]</th></tr>
              </thead>
              <tbody>
                {uitvoer.randen.filter((r) => r.lengte > 0).map((r) => (
                  <tr key={r.naam}>
                    <td>{t(`detail3dIfc.randen.${RAND_KLASSEN.includes(r.naam as RandKlasse) ? r.naam : "onbekend"}`, { defaultValue: r.naam })}</td>
                    <td className="text-right">{Math.round(r.lengte)}</td>
                    <td className="text-right">{vast(r.warmtestroom, 3)}</td>
                  </tr>
                ))}
                {uitvoer.randen.filter((r) => r.lengte > 0).length === 0 && <tr><td colSpan={3}>–</td></tr>}
              </tbody>
            </table>
            <p className="text-[11px] text-on-surface-muted">{t("detail3dIfc.snede.oplosser", { cellen: uitvoer.oplosser.cellen.toLocaleString("nl-NL"), iteraties: uitvoer.oplosser.iteraties, balans: uitvoer.oplosser.balansfout.toExponential(1) })}</p>
            {uitvoer.waarschuwingen.map((w) => (
              <p key={w} className="text-[11px] text-amber-700">{w}</p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
