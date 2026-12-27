/**
 * Vaste zaagplan-gevallen (tests/verification/zaagplan_*) tegen de OR-Tools-
 * referentie uit expected.json, plus de invarianten. Schrijft met
 * ZAAGPLAN_TABEL=<pad> een markdown-vergelijkingstabel naar dat bestand (voor het verslag).
 */
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { GEVALLEN_ZAAGPLAN, referentieVan, toetsGeval } from "./verificatie";

describe("zaagplan verificatiegevallen", () => {
  it("heeft minstens 10 gevallen met de drie verplichte soorten", () => {
    expect(GEVALLEN_ZAAGPLAN.length).toBeGreaterThanOrEqual(10);
    const ids = GEVALLEN_ZAAGPLAN.map((g) => g.id);
    expect(ids).toContain("zaagplan_kozijnstaat");
    expect(ids).toContain("zaagplan_te-weinig-voorraad");
    expect(ids).toContain("zaagplan_te-lange-delen");
  });

  it.each(GEVALLEN_ZAAGPLAN.map((g) => [g.id, g] as const))("%s: geldig, herhaalbaar en niet slechter dan OR-Tools", (_id, geval) => {
    const uit = toetsGeval(geval);
    expect(uit.fouten).toEqual([]);
    const mislukt = uit.regels.filter((r) => r.ok === false).map((r) => `${r.label}: referentie ${r.referentie}, berekend ${r.berekend}`);
    expect(mislukt).toEqual([]);
  });

  it("vergelijkingstabel (oud OR-Tools naast nieuw)", () => {
    const rijen = GEVALLEN_ZAAGPLAN.map((g) => {
      const uit = toetsGeval(g);
      const ref = referentieVan(g);
      const s = uit.resultaat.samenvatting;
      const grens = g.verwacht.toets.max_afval_incl_kerf_mm;
      return `| ${g.id.replace("zaagplan_", "")} | ${ref.staven} | ${s.aantalStaven} | ${Math.round(ref.afval_incl_kerf_mm)} | ${grens === null ? "-" : Math.round(grens)} | ${Math.round(s.afval)} | ${ref.afval_pct.toFixed(2)} | ${s.afvalPct.toFixed(2)} | ${ref.tijd_ms === null ? "-" : ref.tijd_ms.toFixed(1)} | ${s.rekentijdMs.toFixed(1)} | ${g.verwacht.toets.max_niet_geplaatst} | ${s.nietGeplaatst} | ${s.ondergrens ?? "-"} | ${uit.geslaagd ? "ok" : "FOUT"} |`;
    });
    const tabel = [
      "| geval | staven/platen oud | nieuw | afval oud (mm, 2D mm²) | grens (beste oude methode) | afval nieuw | afval oud % | afval nieuw % | tijd oud (ms) | tijd nieuw (ms) | niet geplaatst verwacht | niet geplaatst nieuw | ondergrens | toets |",
      "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
      ...rijen,
    ].join("\n");
    if (process.env.ZAAGPLAN_TABEL) writeFileSync(process.env.ZAAGPLAN_TABEL, `${tabel}\n`, "utf-8");
    expect(rijen).toHaveLength(GEVALLEN_ZAAGPLAN.length);
  });
});
