/**
 * Help > Verificatie: sectie "2D-detail".
 *
 * Rekent de gevallen uit `tests/verification/thermal2d_*` live door met de
 * WASM-kern (dezelfde bestanden als de Rust- en vitest-tests). De
 * referentiewaarden komen uit openbare validatieverslagen, niet uit de norm.
 */
import { useEffect, useState } from "react";

import { Card } from "../../components/ui/Card";
import { berekenThermal2d } from "../../lib/thermal2dClient";
import type { T2dInvoer, T2dUitvoer } from "../../types/thermal2d";
import geval1Expected from "../../../../tests/verification/thermal2d_iso10211-geval-1/expected.json";
import geval1Input from "../../../../tests/verification/thermal2d_iso10211-geval-1/input.json";
import geval2Expected from "../../../../tests/verification/thermal2d_iso10211-geval-2/expected.json";
import geval2Input from "../../../../tests/verification/thermal2d_iso10211-geval-2/input.json";
import dagkantInput from "../../../../tests/verification/thermal2d_dagkant-h001/input.json";

interface Verwacht {
  titel: string;
  bron: string;
  urls: string[];
  temperaturen: Record<string, number>;
  tolerantie_t: number;
  warmtestroom: number | null;
  tolerantie_warmtestroom: number | null;
}

export const GEVALLEN_2D: { id: string; invoer: T2dInvoer; verwacht: Verwacht }[] = [
  { id: "thermal2d_iso10211-geval-1", invoer: geval1Input as T2dInvoer, verwacht: geval1Expected },
  { id: "thermal2d_iso10211-geval-2", invoer: geval2Input as T2dInvoer, verwacht: geval2Expected },
];

function toets(verwacht: Verwacht, uit: T2dUitvoer) {
  const afwijking = Math.max(
    ...uit.meetpunten.map((m) => Math.abs(m.t - verwacht.temperaturen[m.naam]!)),
  );
  const stroomOk =
    verwacht.warmtestroom === null ||
    Math.abs(uit.warmtestroom - verwacht.warmtestroom) <= verwacht.tolerantie_warmtestroom!;
  return { afwijking, geslaagd: afwijking <= verwacht.tolerantie_t && stroomOk };
}

function Geval({ id, invoer, verwacht }: (typeof GEVALLEN_2D)[number]) {
  const [uit, setUit] = useState<T2dUitvoer | null>(null);
  const [fout, setFout] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    berekenThermal2d(invoer, controller.signal).then(setUit, (e: unknown) => {
      if (!controller.signal.aborted) setFout(e instanceof Error ? e.message : String(e));
    });
    return () => controller.abort();
  }, [invoer]);

  const r = uit && toets(verwacht, uit);
  return (
    <Card>
      <div className="space-y-2 text-xs text-on-surface-secondary">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-on-surface">{verwacht.titel}</span>
          {r && (
            <span className={r.geslaagd ? "text-green-500" : "text-red-500"}>
              {r.geslaagd ? "geslaagd" : "NIET geslaagd"}
            </span>
          )}
          {!uit && !fout && <span>wordt doorgerekend...</span>}
          {fout && <span className="text-red-500">{fout}</span>}
        </div>
        <table className="w-full text-left tabular-nums">
          <thead className="text-on-surface-muted">
            <tr>
              <th className="font-medium">Grootheid</th>
              <th className="font-medium">Gepubliceerd</th>
              <th className="font-medium">Berekend</th>
              <th className="font-medium">Tolerantie</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Temperatuur, {Object.keys(verwacht.temperaturen).length} punten</td>
              <td>zie bestand</td>
              <td>{r ? `grootste afwijking ${r.afwijking.toFixed(3)} K` : "-"}</td>
              <td>{verwacht.tolerantie_t} K</td>
            </tr>
            {verwacht.warmtestroom !== null && (
              <tr>
                <td>Warmtestroom</td>
                <td>{verwacht.warmtestroom} W/m</td>
                <td>{uit ? `${uit.warmtestroom.toFixed(3)} W/m` : "-"}</td>
                <td>{verwacht.tolerantie_warmtestroom} W/m</td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="text-on-surface-muted">
          Bron: {verwacht.bron}.{" "}
          {verwacht.urls.map((url, i) => (
            <a key={url} className="mr-2 underline" href={url} target="_blank" rel="noreferrer">
              bron {i + 1}
            </a>
          ))}
          <code className="font-mono">tests/verification/{id}/</code>
        </p>
      </div>
    </Card>
  );
}

/** Forfaitaire psi voor 'Gevel, zijstijl kozijn' zonder voorwaarden (NTA 8800 tabel I.1, positie 6, kolom B). */
const PSI_FORFAIT_ZIJSTIJL_B = 0.19;

/**
 * Test d: dagkant uit een detailboek (project 2459, detail H001). Geen externe
 * referentie; de controle is de 1D-wand ver van het kozijn, de convergentie en
 * de plausibiliteit tegen de forfaitaire waarde.
 */
export function GevalDagkant() {
  const invoer = dagkantInput as T2dInvoer;
  const [uit, setUit] = useState<T2dUitvoer | null>(null);
  const [fout, setFout] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    berekenThermal2d(invoer, controller.signal).then(setUit, (e: unknown) => {
      if (!controller.signal.aborted) setFout(e instanceof Error ? e.message : String(e));
    });
    return () => controller.abort();
  }, [invoer]);

  const dt = invoer.t_binnen - invoer.t_buiten;
  const uWand = invoer.delen_1d![0]!.u;
  const ver = uit?.randen.find((r) => r.naam === "binnen wand ver");
  const uVer = ver ? ver.warmtestroom / (ver.lengte / 1000) / dt : null;
  const afwijkingU = uVer === null ? null : Math.abs(uVer - uWand) / uWand;
  const psiOk = uit !== null && uit.psi !== null && uit.psi > 0 && uit.psi < PSI_FORFAIT_ZIJSTIJL_B;
  const geslaagd =
    uit !== null &&
    afwijkingU !== null &&
    afwijkingU < 0.005 &&
    psiOk &&
    (uit.verdubbeling?.verschil_psi ?? 1) < 0.02;
  const dagkant = uit?.meetpunten.find((m) => m.naam === "kozijn_mdf");
  const f3 = (v: number | null | undefined) => (v === null || v === undefined ? "-" : v.toFixed(3));

  return (
    <Card>
      <div className="space-y-2 text-xs text-on-surface-secondary" data-testid="verificatie-2d-dagkant">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-on-surface">
            Test d: dagkant (horizontale kozijnaansluiting) uit een detailboek
          </span>
          {uit && (
            <span className={geslaagd ? "text-green-500" : "text-red-500"}>
              {geslaagd ? "geslaagd" : "NIET geslaagd"}
            </span>
          )}
          {!uit && !fout && <span>wordt doorgerekend...</span>}
          {fout && <span className="text-red-500">{fout}</span>}
        </div>
        <table className="w-full text-left tabular-nums">
          <thead className="text-on-surface-muted">
            <tr>
              <th className="font-medium">Controle</th>
              <th className="font-medium">Verwacht</th>
              <th className="font-medium">Berekend</th>
              <th className="font-medium">Grens</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>U van de wand ver van het kozijn (1D)</td>
              <td>{uWand.toFixed(4)} W/(m²·K) uit de lagen</td>
              <td>{uVer === null ? "-" : `${uVer.toFixed(4)} W/(m²·K)`}</td>
              <td>0,5 %</td>
            </tr>
            <tr>
              <td>ψ zijstijl kozijn</td>
              <td>onder forfaitair {PSI_FORFAIT_ZIJSTIJL_B} (NTA 8800 tabel I.1, pos. 6, kolom B)</td>
              <td>{f3(uit?.psi)} W/(m·K)</td>
              <td>0 &lt; ψ &lt; {PSI_FORFAIT_ZIJSTIJL_B}</td>
            </tr>
            <tr>
              <td>ψ bij verdubbeld raster</td>
              <td>zelfde waarde</td>
              <td>{f3(uit?.verdubbeling?.psi)} W/(m·K)</td>
              <td>2 %</td>
            </tr>
            <tr>
              <td>fRsi (Rsi 0,13), ter informatie</td>
              <td>geen eis getoetst</td>
              <td>
                {f3(uit?.f_rsi)}
                {uit?.tsi_min && ` (${uit.tsi_min.t.toFixed(2)} °C op x ${uit.tsi_min.x}, y ${uit.tsi_min.y}, glasrand)`}
              </td>
              <td>-</td>
            </tr>
            <tr>
              <td>Dagkant, hoek kozijn-MDF (Rsi 0,13), ter informatie</td>
              <td>geen eis getoetst</td>
              <td>{dagkant ? `${dagkant.t.toFixed(2)} °C, f = ${((dagkant.t - invoer.t_buiten) / dt).toFixed(3)}` : "-"}</td>
              <td>-</td>
            </tr>
          </tbody>
        </table>
        <p className="text-on-surface-muted">
          Geen externe referentiewaarde: het detail is handmatig overgenomen uit een detailboek (maten op schaal
          gemeten, kozijn als blok met equivalente λ uit Uf 1,6, glas als homogeen paneel met Ug 0,7, beide
          aannames). Het koudste punt ligt daardoor op de glasrand en is alleen indicatief. De factor van de
          temperatuur is hier niet aan het Bbl getoetst: art. 4.119 geldt voor constructies met een Rc-eis (kozijn en
          glas vallen erbuiten) en de bepaling volgens NEN 2778 gebruikt een andere Rsi; die norm is niet in bezit.
          Met Rsi 0,25 op alle binnenranden komt de dagkanthoek op ongeveer 0,61. Maten, λ-bronnen en aannames:{" "}
          <code className="font-mono">tests/verification/thermal2d_dagkant-h001/bron.md</code>; in het scherm te
          laden met "Voorbeeld: dagkant".
        </p>
      </div>
    </Card>
  );
}

export function HelpVerificatie2d() {
  return (
    <div className="space-y-3" data-testid="help-verificatie-2d">
      <h3 className="mt-2 font-heading text-sm font-semibold uppercase tracking-wider text-on-surface-secondary">
        2D-detail (stationaire warmte)
      </h3>
      <p className="text-sm leading-relaxed text-on-surface-secondary">
        Status: <strong>indicatief, niet normatief gevalideerd</strong> (ISO 10211 niet in bezit). De
        twee gevallen hieronder staan in openbare validatieverslagen van andere rekenprogramma's en
        worden hier live doorgerekend. De geautomatiseerde tests controleren daarnaast dat een rechte
        wand dezelfde U-waarde geeft als de Rc-calculator (binnen 0,5 %) en dat ψ van een
        standaardhoek minder dan 1 % verandert bij een verdubbeld raster.
      </p>
      {GEVALLEN_2D.map((g) => (
        <Geval key={g.id} {...g} />
      ))}
      <GevalDagkant />
    </div>
  );
}
