import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HelpVerificatieDynamisch } from "./HelpVerificatieDynamisch";

describe("Help > Verificatie > dynamisch", () => {
  it("toont alle gevallen live doorgerekend, met bronlabel en kernversie", () => {
    const html = renderToString(<HelpVerificatieDynamisch />);
    expect(html).toContain("Rc-calculator - dynamisch (faseverschuiving/demping)");
    expect(html).toContain("versie <strong>1.0.0</strong>");
    expect(html).toMatch(/7<!-- --> van<!-- --> <!-- -->7<!-- --> binnen tolerantie/);
    expect(html).toContain("label <!-- -->publiek");
    expect(html).not.toContain("NIET geslaagd");
    expect(html).toContain("Soortelijke warmte c in de materialendatabase");
  });
});
