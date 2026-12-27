/**
 * Help > Verificatie: sectie "Zaagplan".
 *
 * Rekent de vaste gevallen uit `tests/verification/zaagplan_*` live door met
 * de TypeScript-kern en toetst ze met dezelfde `expected.json` als de
 * vitest-toets (`lib/zaagplan/verificatie.test.ts`). De referentie is voor 1D
 * de vorige Python-kern met OR-Tools (exact minimum aantal staven) en voor 2D
 * een handberekening; zie de bronregel per geval. De kern is synchroon, dus
 * dit rendert ook server-side.
 */
import { useMemo } from "react";

import { Card } from "../../components/ui/Card";
import { GEVALLEN_ZAAGPLAN, type ToetsUitkomst, type ZaagGeval, toetsGeval } from "../../lib/zaagplan/verificatie";

export { GEVALLEN_ZAAGPLAN };

function Geval({ geval, uit }: { geval: ZaagGeval; uit: ToetsUitkomst }) {
  const { id, verwacht } = geval;
  return (
    <Card>
      <div className="space-y-2 text-xs text-on-surface-secondary" data-testid={`verificatie-zaagplan-${id}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-on-surface">
            {verwacht.titel}{" "}
            <span className="rounded bg-surface-variant px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-on-surface-muted">
              {verwacht.referentie.ortools_optimal ? "referentie OR-Tools" : "referentie handberekening"}
            </span>
          </span>
          <span className={uit.geslaagd ? "text-green-500" : "text-red-500"}>{uit.geslaagd ? "geslaagd" : "NIET geslaagd"}</span>
        </div>
        <table className="w-full text-left tabular-nums">
          <thead className="text-on-surface-muted">
            <tr>
              <th className="font-medium">Grootheid</th>
              <th className="font-medium">{verwacht.referentie.ortools_optimal ? "Oud (OR-Tools optimaal)" : "Handberekening"}</th>
              <th className="font-medium">Nieuw (Open Bouwlab)</th>
              <th className="font-medium">Toets</th>
            </tr>
          </thead>
          <tbody>
            {uit.regels.map((r) => (
              <tr key={r.label} className={r.ok === false ? "text-red-500" : undefined}>
                <td>{r.label}</td>
                <td>{r.referentie}</td>
                <td>{r.berekend}</td>
                <td>{r.ok === null ? "ter info" : r.ok ? "ok" : "fout"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {uit.fouten.length > 0 && (
          <ul className="list-disc pl-4 text-red-500">
            {uit.fouten.slice(0, 5).map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        )}
        {verwacht.toelichting && <p className="text-on-surface-muted">{verwacht.toelichting}</p>}
        <p className="text-on-surface-muted">
          Toets: {verwacht.toets.uitleg} Bron: {verwacht.bron.beschrijving}
          {verwacht.bron.ortools ? `, OR-Tools ${verwacht.bron.ortools}` : ""}, {verwacht.bron.ortools ? "gedraaid" : "nagerekend"} {verwacht.bron.gedraaid}.
          {verwacht.bron.handberekening ? ` Handberekening: ${verwacht.bron.handberekening}` : ""}{" "}
          <code className="font-mono">{`tests/verification/${id}/`}</code>
        </p>
      </div>
    </Card>
  );
}

export function HelpVerificatieZaagplan() {
  const uitkomsten = useMemo(() => GEVALLEN_ZAAGPLAN.map((g) => ({ g, uit: toetsGeval(g) })), []);
  const geslaagd = uitkomsten.filter((u) => u.uit.geslaagd).length;
  const totaalMs = uitkomsten.reduce((a, u) => a + u.uit.resultaat.samenvatting.rekentijdMs, 0);

  return (
    <div className="space-y-3" data-testid="help-verificatie-zaagplan">
      <h3 className="mt-2 font-heading text-sm font-semibold uppercase tracking-wider text-on-surface-secondary">Zaagplan (1D tegen OR-Tools, 2D tegen handberekening)</h3>
      <p className="text-sm leading-relaxed text-on-surface-secondary">
        De 1D-kern wordt vergeleken met de vorige zaagplan-backend (Python, OR-Tools exact minimum aantal staven, plus de methoden
        hybrid en ffd) op vaste gevallen: een houtskeletbouwwand, een kozijnstaat, te weinig voorraad, te lange delen, veel kleine
        stukken, gemengde voorraad en een grote staat van 70 regels. Per geval: niet meer afval dan de beste oude methode, bij één
        onbeperkte voorraadmaat ook niet meer staven dan OR-Tools, elk stuk precies één keer, zaagsnede meegeteld, herhaalbaar. De
        2D-kern heeft geen externe referentie: drie gevallen met een handberekening van het aantal platen (met en zonder nerf), en
        een toets op geldigheid (geen overlap, binnen de rand, zaagsnede aan alle kanten, nerf) op 400 willekeurige plaatstaten in{" "}
        <code className="font-mono text-xs">lib/zaagplan/review.test.ts</code>. De gevallen staan hier als voorbeeld; maten zijn geen
        handelsnorm.
      </p>
      <p
        className={`text-sm font-medium tabular-nums ${geslaagd < uitkomsten.length ? "text-red-500" : "text-on-surface"}`}
        data-testid="verificatie-zaagplan-samenvatting"
      >
        {`${uitkomsten.length} gevallen, ${geslaagd} geslaagd, rekentijd nieuw totaal ${totaalMs.toFixed(0)} ms (deze browser, app ${__APP_VERSION__})`}
      </p>
      {uitkomsten.map(({ g, uit }) => (
        <Geval key={g.id} geval={g} uit={uit} />
      ))}
    </div>
  );
}
