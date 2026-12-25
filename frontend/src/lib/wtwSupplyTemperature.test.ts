import { describe, expect, it } from "vitest";

import type { FrostProtectionType, VentilationConfig } from "../types/project";
import { wtwSupplyTemperature } from "./wtwSupplyTemperature";

const theta = (
  norm: "isso51" | "isso53",
  frost?: FrostProtectionType,
  efficiency: number | null = 0.8,
) =>
  wtwSupplyTemperature(
    {
      system_type: "system_d",
      has_heat_recovery: true,
      heat_recovery_efficiency: efficiency,
      frost_protection: frost,
    } as VentilationConfig,
    -10,
    20,
    norm,
  );

describe("wtwSupplyTemperature", () => {
  it("volgt ISSO 51 bijlage C", () => {
    expect(theta("isso51")).toBeCloseTo(8);
    expect(theta("isso51", "central_reduced_speed")).toBeCloseTo(8);
    expect(theta("isso51", "central_preheating")).toBeCloseTo(14);
    expect(theta("isso51", "central_preheating", null)).toBe(16);
  });

  it("laat voorverwarming bij ISSO 51 voorgaan, zoals de rekenkern", () => {
    const ventilation = {
      system_type: "system_d",
      has_heat_recovery: true,
      heat_recovery_efficiency: 0.8,
      has_preheating: true,
      preheating_temperature: 7,
    } as VentilationConfig;
    expect(wtwSupplyTemperature(ventilation, -10, 20, "isso51")).toBe(7);
  });

  it("volgt ISSO 53 par. 4.7.3", () => {
    expect(theta("isso53")).toBe(-10);
    expect(theta("isso53", "decentral_reduced_speed")).toBe(-10);
    expect(theta("isso53", "central_preheating")).toBeCloseTo(14);
    expect(theta("isso53", "central_preheating", null)).toBe(-10);
  });
});
