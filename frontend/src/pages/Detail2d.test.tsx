/** Rendertest (SSR, vitest draait in node) van het 2D-detail en de Help ervan. */
import i18next from "i18next";
import { renderToString } from "react-dom/server";
import { initReactI18next } from "react-i18next";
import { beforeAll, describe, expect, it } from "vitest";

import { GEVALLEN_2D, HelpVerificatie2d } from "../content/help/HelpVerificatie2d";
import { HelpFormules } from "../content/help/HelpFormules";
import en from "../i18n/locales/en/common.json";
import nl from "../i18n/locales/nl/common.json";
import { Detail2d } from "./Detail2d";

const MELDING = "Indicatief, niet normatief gevalideerd (ISO 10211 niet in bezit)";

describe("2D-detail", () => {
  beforeAll(async () => {
    await i18next.use(initReactI18next).init({
      resources: { nl: { common: nl } },
      lng: "nl",
      defaultNS: "common",
      interpolation: { escapeValue: false },
      initImmediate: false,
    });
  });

  it("toont de vaste melding en het voorbeeld", () => {
    const html = renderToString(<Detail2d />);
    expect(html).toContain(MELDING);
    expect(html).toContain("2D-detail (indicatief)");
    expect(html.match(/vector-effect/g)!.length).toBeGreaterThan(10);
  });

  it("heeft zoomknoppen, een weergaveknop en assen in het tekenvlak", () => {
    const html = renderToString(<Detail2d />);
    expect(html).toContain(">Passend<");
    expect(html).toContain("Naar koudste punt");
    expect(html).toContain('aria-label="Weergave"');
    expect(html).toContain('data-testid="assen"');
    // Het weergavepaneel staat dicht tot de knop wordt gebruikt.
    expect(html).not.toContain('data-testid="weergave-paneel"');
    // Berekenen staat als één actie in de kop (het lint deelt de status via de store).
    expect(html.match(/>Berekenen</g)!.length).toBe(1);
  });

  it("heeft dezelfde sleutels in nl en en", () => {
    const sleutels = (o: object, pad = ""): string[] =>
      Object.entries(o).flatMap(([k, v]) =>
        typeof v === "object" ? sleutels(v as object, `${pad}${k}.`) : [`${pad}${k}`],
      );
    expect(sleutels(en.detail2d)).toEqual(sleutels(nl.detail2d));
  });

  it("Help noemt methode, status en alle testgevallen met soort en samenvatting, zonder normclaim", () => {
    const html = renderToString(<HelpVerificatie2d />) + renderToString(<HelpFormules />);
    expect(html).toContain("niet normatief gevalideerd");
    expect(html).toContain("eindige volumes");
    for (const g of GEVALLEN_2D) {
      expect(html).toContain(g.verwacht.titel);
      expect(html).toContain(`tests/verification/${g.id}/`);
    }
    expect(GEVALLEN_2D.length).toBe(4);
    expect(html).toContain("4 gevallen (3 referentie, 1 regressie)");
    expect(html).toContain("regressie, geen validatie");
    expect(html).toContain("Test d: dagkant");
    expect(html).toContain("Test e: Febelcem");
    expect(html).toContain("Licentie:");
    expect(html).not.toMatch(/conform (NEN-EN-)?ISO 10211/i);
  });
});
