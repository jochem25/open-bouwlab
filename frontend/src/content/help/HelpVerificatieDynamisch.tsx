/**
 * Help > Verificatie: sectie "Rc-calculator - dynamisch (faseverschuiving/demping)".
 *
 * Rekent de validatiegevallen uit `tests/verification/rc-dynamisch_*` live
 * door met de actuele rekenkern (zelfde bestanden als de vitest-tests) en
 * toont per geval verwacht / berekend / afwijking / tolerantie / geslaagd,
 * met bronlabel en rekenkernversie. Geen normtekst: alleen bronverwijzing.
 */
import { useMemo } from "react";

import { Card } from "../../components/ui/Card";
import { DYNAMIC_KERNEL_VERSION } from "../../lib/dynamicThermal";
import {
  C_VALUE_VERIFICATION_CASES,
  DYNAMIC_METRIC_LABELS,
  DYNAMIC_VERIFICATION_CASES,
  deriveDynamicMethodLabel,
  runCValueCase,
  runDynamicCase,
} from "../../lib/dynamicVerification";

const fmt = (v: number) => (Math.abs(v) >= 10 ? v.toFixed(2) : v.toFixed(4));

export function HelpVerificatieDynamisch() {
  const results = useMemo(
    () => DYNAMIC_VERIFICATION_CASES.map((c) => ({ c, r: runDynamicCase(c) })),
    [],
  );
  const cResults = useMemo(
    () => C_VALUE_VERIFICATION_CASES.map((c) => ({ c, r: runCValueCase(c) })),
    [],
  );
  const passed = results.filter((x) => x.r.pass).length;

  return (
    <div className="space-y-3" data-testid="help-verificatie-dynamisch">
      <h3 className="mt-2 font-heading text-sm font-semibold uppercase tracking-wider text-on-surface-secondary">
        Rc-calculator - dynamisch (faseverschuiving/demping)
      </h3>
      <p className="text-sm leading-relaxed text-on-surface-secondary">
        Rekenkern dynamisch versie <strong>{DYNAMIC_KERNEL_VERSION}</strong>; methodelabel:{" "}
        <em>{deriveDynamicMethodLabel()}</em>. Gevallen live doorgerekend: {passed} van{" "}
        {results.length} binnen tolerantie. Tolerantie per grootheid: een halve eenheid van het
        laatst gepubliceerde cijfer plus 1 % (tenzij het geval anders vermeldt). Faseverschuiving
        als vertraging in uren.
      </p>

      {results.map(({ c, r }) => (
        <Card key={c.id}>
          <div className="space-y-2 p-3 text-xs">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-on-surface">{c.input.titel}</span>
              <span className={r.pass ? "text-green-500" : "text-red-500"}>
                {r.pass ? "geslaagd" : "NIET geslaagd"} · label {c.expected.label}
              </span>
            </div>
            <div className="text-on-surface-muted">
              Bron: {c.expected.bron}
              {c.expected.url && (
                <>
                  {" "}
                  <a className="underline" href={c.expected.url} target="_blank" rel="noreferrer">
                    {c.expected.url}
                  </a>
                </>
              )}
              . Rsi {c.input.rsi}, Rse {c.input.rse}, {c.input.lagen_binnen_naar_buiten.length} lagen.{" "}
              <code className="font-mono">tests/verification/{c.id}/</code>
            </div>
            <table className="w-full text-left">
              <thead className="text-on-surface-muted">
                <tr>
                  <th>grootheid</th>
                  <th>verwacht (bron)</th>
                  <th>berekend</th>
                  <th>afwijking</th>
                  <th>tolerantie</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.metric}>
                    <td>{DYNAMIC_METRIC_LABELS[row.metric]}</td>
                    <td>{row.published}</td>
                    <td>{fmt(row.calculated)}</td>
                    <td>{(row.deviation >= 0 ? "+" : "") + fmt(row.deviation)}</td>
                    <td>{row.tolerance}</td>
                    <td className={row.pass ? "text-green-500" : "text-red-500"}>{row.pass ? "✓" : "✗"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {c.expected.opmerking && <div className="text-on-surface-muted">{c.expected.opmerking}</div>}
          </div>
        </Card>
      ))}

      {cResults.map(({ c, r }) => (
        <Card key={c.id}>
          <div className="space-y-1 p-3 text-xs">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-on-surface">Soortelijke warmte c in de materialendatabase</span>
              <span className={r.pass ? "text-green-500" : "text-red-500"}>
                {r.pass ? "geslaagd" : "NIET geslaagd"} · label {c.expected.label}
              </span>
            </div>
            <div className="text-on-surface-muted">
              {r.rows.filter((x) => x.pass).length} van {r.rows.length} materialen exact gelijk aan de bron
              ({r.rows.filter((x) => x.expected !== null).length} met c, overige zonder c). Bron: {c.expected.bron}.
            </div>
            {!r.pass && (
              <div className="text-red-500">
                Afwijkend: {r.rows.filter((x) => !x.pass).map((x) => x.id).join(", ")}
              </div>
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}
