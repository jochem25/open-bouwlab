/**
 * Help > Verificatie: sectie "2D-detail".
 *
 * Rekent alle gevallen uit `tests/verification/thermal2d_*` live door met de
 * WASM-kern en toetst ze met dezelfde `expected.json` als de Rust- en
 * vitest-tests (`lib/thermal2dVerificatie.ts`). Referentiegevallen hebben een
 * externe bron; regressiegevallen alleen een eerder door deze kern berekende
 * waarde en bewijzen dus niets over de juistheid.
 */
import { useEffect, useState } from "react";

import { Card } from "../../components/ui/Card";
import { berekenThermal2d } from "../../lib/thermal2dClient";
import {
  GEVALLEN_2D,
  type Geval2d,
  REKENKERN_BRONHASH,
  type ToetsUitkomst,
  toetsGeval,
} from "../../lib/thermal2dVerificatie";
import type { T2dUitvoer } from "../../types/thermal2d";

export { GEVALLEN_2D };

type Stand = { uit: T2dUitvoer; toets: ToetsUitkomst } | { fout: string } | null;

function Geval({ geval, stand }: { geval: Geval2d; stand: Stand }) {
  const { id, verwacht } = geval;
  const regressie = verwacht.soort === "regressie";
  const toets = stand && "toets" in stand ? stand.toets : null;
  return (
    <Card>
      <div className="space-y-2 text-xs text-on-surface-secondary" data-testid={`verificatie-2d-${id}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-on-surface">
            {verwacht.titel}{" "}
            <span className="rounded bg-surface-variant px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-on-surface-muted">
              {regressie ? "regressie, geen validatie" : "referentie"}
            </span>
          </span>
          {toets && (
            <span className={toets.geslaagd ? "text-green-500" : "text-red-500"}>
              {toets.geslaagd ? "geslaagd" : "NIET geslaagd"}
            </span>
          )}
          {!stand && <span>wordt doorgerekend...</span>}
          {stand && "fout" in stand && <span className="text-red-500">{stand.fout}</span>}
        </div>
        <table className="w-full text-left tabular-nums">
          <thead className="text-on-surface-muted">
            <tr>
              <th className="font-medium">Grootheid</th>
              <th className="font-medium">{regressie ? "Vastgelegd" : "Gepubliceerd"}</th>
              <th className="font-medium">Berekend</th>
              <th className="font-medium">Tolerantie</th>
            </tr>
          </thead>
          <tbody>
            {(toets?.regels ?? toetsRegelsVooraf(geval)).map((r, i) => (
              <tr key={`${r.label}-${i}`} className={r.ok === false ? "text-red-500" : undefined}>
                <td>{r.label}</td>
                <td>{r.verwacht}</td>
                <td>{r.berekend}</td>
                <td>{r.grens}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {verwacht.toelichting && <p className="text-on-surface-muted">{verwacht.toelichting}</p>}
        <p className="text-on-surface-muted">
          Bron: {verwacht.bron}.{" "}
          {verwacht.urls.map((url, i) => (
            <a key={url} className="mr-2 underline" href={url} target="_blank" rel="noreferrer">
              bron {i + 1}
            </a>
          ))}
          <code className="font-mono">{`tests/verification/${id}/`}</code>
          {verwacht.licentie && <> Licentie: {verwacht.licentie}</>}
        </p>
      </div>
    </Card>
  );
}

/** Rijen zonder berekende waarden, zodat de tabel al staat terwijl de kern rekent. */
function toetsRegelsVooraf(geval: Geval2d) {
  const v = geval.verwacht;
  const regels: { label: string; verwacht: string; berekend: string; grens: string; ok: null }[] = [];
  const n = Object.keys(v.temperaturen ?? {}).length;
  if (n > 0) regels.push({ label: `Temperatuur, ${n} punten`, verwacht: "zie bestand", berekend: "-", grens: `${v.tolerantie_t} K`, ok: null });
  if (v.warmtestroom !== null) regels.push({ label: "Warmtestroom", verwacht: `${v.warmtestroom} W/m`, berekend: "-", grens: `${v.tolerantie_warmtestroom} W/m`, ok: null });
  for (const g of v.grootheden ?? []) {
    regels.push({
      label: g.label,
      verwacht: g.verwacht == null ? "-" : `${g.verwacht}${g.eenheid ? ` ${g.eenheid}` : ""}`,
      berekend: "-",
      grens: [g.tolerantie != null ? `±${g.tolerantie}` : "", g.min != null ? `> ${g.min}` : "", g.max != null ? `< ${g.max}` : ""].filter(Boolean).join(", ") || "-",
      ok: null,
    });
  }
  return regels;
}

export function HelpVerificatie2d() {
  const [standen, setStanden] = useState<Record<string, Stand>>({});

  useEffect(() => {
    const controller = new AbortController();
    for (const geval of GEVALLEN_2D) {
      berekenThermal2d(geval.invoer, controller.signal).then(
        (uit) => setStanden((s) => ({ ...s, [geval.id]: { uit, toets: toetsGeval(geval, uit) } })),
        (e: unknown) => {
          if (!controller.signal.aborted)
            setStanden((s) => ({ ...s, [geval.id]: { fout: e instanceof Error ? e.message : String(e) } }));
        },
      );
    }
    return () => controller.abort();
  }, []);

  const klaar = GEVALLEN_2D.filter((g) => standen[g.id]).length;
  const geslaagd = GEVALLEN_2D.filter((g) => {
    const s = standen[g.id];
    return s && "toets" in s && s.toets.geslaagd;
  }).length;
  const referentie = GEVALLEN_2D.filter((g) => g.verwacht.soort !== "regressie").length;
  const alles = klaar === GEVALLEN_2D.length;

  return (
    <div className="space-y-3" data-testid="help-verificatie-2d">
      <h3 className="mt-2 font-heading text-sm font-semibold uppercase tracking-wider text-on-surface-secondary">
        2D-detail (stationaire warmte)
      </h3>
      <p
        className={`text-sm font-medium tabular-nums ${alles && geslaagd < GEVALLEN_2D.length ? "text-red-500" : "text-on-surface"}`}
        data-testid="verificatie-2d-samenvatting"
      >
        {`${GEVALLEN_2D.length} gevallen (${referentie} referentie, ${GEVALLEN_2D.length - referentie} regressie), ${
          alles ? `${geslaagd} geslaagd` : `${klaar} van ${GEVALLEN_2D.length} doorgerekend`
        }, rekenkern ${REKENKERN_BRONHASH} (app ${__APP_VERSION__})`}
      </p>
      <p className="text-sm leading-relaxed text-on-surface-secondary">
        Status: <strong>indicatief, niet normatief gevalideerd</strong> (ISO 10211 niet in bezit). De
        referentiegevallen komen uit openbare validatieverslagen van andere rekenprogramma's en uit een
        gepubliceerde bouwknoopfiche; ze worden hier live doorgerekend met dezelfde bestanden als de
        geautomatiseerde tests. Regressiegevallen vergelijken met een eerder door deze kern berekende
        waarde en bewijzen alleen dat er niets verschoven is. De tests controleren daarnaast dat een
        rechte wand dezelfde U-waarde geeft als de Rc-calculator (binnen 0,5 %) en dat ψ van een
        standaardhoek minder dan 1 % verandert bij een verdubbeld raster.
      </p>
      {GEVALLEN_2D.map((g) => (
        <Geval key={g.id} geval={g} stand={standen[g.id] ?? null} />
      ))}
    </div>
  );
}
