import { describe, expect, it } from "vitest";

import type { Project } from "../types";
import type { VentilationConfig } from "../types/project";
import { buildHeatRecoveryBlocks } from "./isso53HeatRecoveryReport";

function text(ventilation: Partial<VentilationConfig>): string {
  const project = {
    ventilation: {
      system_type: "system_d",
      has_heat_recovery: true,
      heat_recovery_efficiency: 0.8,
      ...ventilation,
    },
  } as Project;
  return JSON.stringify(buildHeatRecoveryBlocks(project));
}

describe("WTW in het ISSO 53-rapport", () => {
  it("laat de tabel weg zonder WTW", () => {
    expect(text({ has_heat_recovery: false })).toBe("[]");
  });

  it("meldt dat het rendement bij onbekende vorstbeveiliging niet meetelt", () => {
    const blocks = text({});
    expect(blocks).toContain("Onbekend");
    expect(blocks).toContain("Nee, toevoer op buitentemperatuur");
  });

  it("noemt de aanname alleen bij een enthalpiewisselaar", () => {
    expect(text({ frost_protection: "central_enthalpy" })).toContain("Aanname");
    expect(text({ frost_protection: "central_preheating" })).not.toContain(
      "Aanname",
    );
    expect(
      text({ frost_protection: "central_enthalpy", supply_temperature: 16 }),
    ).not.toContain("Aanname");
  });
});
