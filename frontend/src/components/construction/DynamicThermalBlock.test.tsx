import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { calculateDynamic } from "../../lib/dynamicThermal";
import { DynamicThermalBlock } from "./DynamicThermalBlock";

describe("DynamicThermalBlock", () => {
  it("toont faseverschuiving, f, |Y12|, kappa1 en het label", () => {
    const r = calculateDynamic(
      [
        { materialId: "afwerking-stucwerk-gips", thickness: 10 },
        { materialId: "metselwerk-kalkzandsteen", thickness: 100 },
        { materialId: "isolatie-kunststof-pir", thickness: 110 },
        { materialId: "spouw-spouw-niet-gevent-rd-0-17", thickness: 40 },
        { materialId: "metselwerk-b4-gevelklinkers", thickness: 100 },
      ],
      "wall",
    );
    if (!r.ok) throw new Error(r.reason);
    const html = renderToString(<DynamicThermalBlock result={r} />);
    expect(html).toContain("Zomer / dynamisch");
    expect(html).toContain(r.props.timeShift12.toFixed(1));
    expect(html).toContain(r.props.decrementFactor.toFixed(2));
    expect(html).toContain(r.props.y12.toFixed(3));
    expect(html).toContain(r.props.kappa1.toFixed(1));
    expect(html).toContain("indicatief, methode NEN-EN-ISO 13786 volgens openbare beschrijving (norm niet in bezit)");
  });

  it("toont de reden bij een niet te berekenen opbouw", () => {
    const r = calculateDynamic([{ materialId: "afwerking-leemstuc", thickness: 15 }], "wall");
    const html = renderToString(<DynamicThermalBlock result={r} />);
    expect(html).toContain("niet te berekenen: c ontbreekt voor Leemstuc");
  });
});
