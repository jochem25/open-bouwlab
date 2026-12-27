/**
 * Help > Verificatie: sectie "3D-detail".
 *
 * Rekent de gevallen uit `tests/verification/thermal3d_*` live door met de
 * WASM-kern en toetst ze met dezelfde `expected.json` als de Rust- en
 * vitest-tests (`lib/thermal3dVerificatie.ts`). Het doorgetrokken 2D-geval
 * wordt daarbij ook met de 2D-kern gerekend (L3D = L2D × l).
 */
import { useEffect, useState } from "react";

import standaardhoek2d from "../../../../tests/verification/thermal2d_standaardhoek/input.json";
import { Card } from "../../components/ui/Card";
import { berekenThermal2d } from "../../lib/thermal2dClient";
import { berekenThermal3d } from "../../lib/thermal3dClient";
import { GEVALLEN_3D, type Geval3d, REKENKERN_BRONHASH_3D, type ToetsUitkomst, toetsGeval3d } from "../../lib/thermal3dVerificatie";
import type { T2dInvoer } from "../../types/thermal2d";

type Stand = { toets: ToetsUitkomst } | { fout: string } | null;

function Geval({ geval, stand }: { geval: Geval3d; stand: Stand }) {
  const { id, verwacht } = geval;
  const regressie = verwacht.soort === "regressie";
  const toets = stand && "toets" in stand ? stand.toets : null;
  return (
    <Card>
      <div className="space-y-2 text-xs text-on-surface-secondary" data-testid={`verificatie-3d-${id}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-on-surface">
            {verwacht.titel}{" "}
            <span className="rounded bg-surface-variant px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-on-surface-muted">
              {regressie ? "regressie, geen validatie" : "referentie"}
            </span>
          </span>
          {toets && <span className={toets.geslaagd ? "text-green-500" : "text-red-500"}>{toets.geslaagd ? "geslaagd" : "NIET geslaagd"}</span>}
          {!stand && <span>wordt doorgerekend...</span>}
          {stand && "fout" in stand && <span className="text-red-500">{stand.fout}</span>}
        </div>
        {toets && (
          <table className="w-full text-left tabular-nums">
            <thead className="text-on-surface-muted">
              <tr>
                <th className="font-medium">Grootheid</th>
                <th className="font-medium">{regressie ? "Vastgelegd" : "Verwacht"}</th>
                <th className="font-medium">Berekend</th>
                <th className="font-medium">Tolerantie</th>
              </tr>
            </thead>
            <tbody>
              {toets.regels.map((r, i) => (
                <tr key={`${r.label}-${i}`} className={r.ok === false ? "text-red-500" : undefined}>
                  <td>{r.label}</td>
                  <td>{r.verwacht}</td>
                  <td>{r.berekend}</td>
                  <td>{r.grens}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {verwacht.toelichting && <p className="text-on-surface-muted">{verwacht.toelichting}</p>}
        <p className="text-on-surface-muted">
          Bron: {verwacht.bron}. <code className="font-mono">{`tests/verification/${id}/`}</code>
        </p>
      </div>
    </Card>
  );
}

export function HelpVerificatie3d() {
  const [standen, setStanden] = useState<Record<string, Stand>>({});

  useEffect(() => {
    const controller = new AbortController();
    const fout = (e: unknown) => (e instanceof Error ? e.message : String(e));
    for (const geval of GEVALLEN_3D) {
      const twee = geval.verwacht.vergelijk_2d
        ? berekenThermal2d(standaardhoek2d as T2dInvoer, controller.signal)
        : Promise.resolve(null);
      Promise.all([berekenThermal3d(geval.invoer, controller.signal, false), twee]).then(
        ([antwoord, uit2d]) => setStanden((s) => ({ ...s, [geval.id]: { toets: toetsGeval3d(geval, antwoord.ok, uit2d) } })),
        (e: unknown) => {
          if (!controller.signal.aborted) setStanden((s) => ({ ...s, [geval.id]: { fout: fout(e) } }));
        },
      );
    }
    return () => controller.abort();
  }, []);

  const klaar = GEVALLEN_3D.filter((g) => standen[g.id]).length;
  const geslaagd = GEVALLEN_3D.filter((g) => {
    const s = standen[g.id];
    return s && "toets" in s && s.toets.geslaagd;
  }).length;
  const referentie = GEVALLEN_3D.filter((g) => g.verwacht.soort !== "regressie").length;
  const alles = klaar === GEVALLEN_3D.length;

  return (
    <div className="space-y-3" data-testid="help-verificatie-3d">
      <h3 className="mt-2 font-heading text-sm font-semibold uppercase tracking-wider text-on-surface-secondary">3D-detail (stationaire warmte)</h3>
      <p className={`text-sm font-medium tabular-nums ${alles && geslaagd < GEVALLEN_3D.length ? "text-red-500" : "text-on-surface"}`} data-testid="verificatie-3d-samenvatting">
        {`${GEVALLEN_3D.length} gevallen (${referentie} referentie, ${GEVALLEN_3D.length - referentie} regressie), ${
          alles ? `${geslaagd} geslaagd` : `${klaar} van ${GEVALLEN_3D.length} doorgerekend`
        }, rekenkern ${REKENKERN_BRONHASH_3D} (app ${__APP_VERSION__})`}
      </p>
      <p className="text-sm leading-relaxed text-on-surface-secondary">
        Status: <strong>indicatief, niet normatief gevalideerd</strong> (ISO 10211 niet in bezit). De referentiegevallen hier
        hebben een gesloten oplossing (vlakke wand, balk met dubbele Fourierreeks) of zetten de 3D-kern naast de 2D-kern op
        dezelfde doorsnede. Daarnaast is de kern buiten de repository nagerekend op twee gepubliceerde 3D-validatiegevallen
        van een leverancier van rekenprogrammatuur (drie omgevingen; stalen staaf door isolatie), alle binnen de vooraf
        vastgelegde toleranties; die bestanden mogen niet in de repository en staan dus niet in deze lijst. De tests
        controleren ook spiegelsymmetrie, asverwisseling, energiebalans en roosterverfijning.
      </p>
      {GEVALLEN_3D.map((g) => (
        <Geval key={g.id} geval={g} stand={standen[g.id] ?? null} />
      ))}
    </div>
  );
}
