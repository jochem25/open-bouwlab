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
    </div>
  );
}
