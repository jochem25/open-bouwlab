/**
 * Een IFC-bestand in de browser openen met web-ifc (eigen exemplaar, los van de
 * Fragments-viewer van de import) en de elementmeshes ophalen voor weergave en
 * uitsnede. Het model blijft open zolang het scherm het nodig heeft (materialen
 * en relaties worden bij elke uitsnede opnieuw gelezen).
 */
import { IfcAPI, IFCPROJECT } from "web-ifc";

import { type IfcElementMesh, laadElementMeshes } from "./ifcUitsnede";

/** Map met web-ifc.wasm, gevuld door npm postinstall (`public/wasm/`). */
export const WEB_IFC_WASM_PAD = "/wasm/";

export interface IfcModel {
  api: IfcAPI;
  modelId: number;
  bestandNaam: string;
  bestandBytes: number;
  /** Naam van het IfcProject; leeg als die ontbreekt. */
  projectNaam: string;
  schema: string;
  meshes: Map<number, IfcElementMesh>;
  /** Tijd voor openen en meshes [ms]. */
  duurMs: number;
  sluit: () => void;
}

export interface OpenOpties {
  wasmPad?: string;
  /** Model naar de oorsprong schuiven (standaard false: maten blijven die van het IFC). */
  coordinateToOrigin?: boolean;
}

export async function openIfcModel(bestand: { name: string; arrayBuffer: () => Promise<ArrayBuffer> }, opties: OpenOpties = {}): Promise<IfcModel> {
  const t0 = performance.now();
  const bytes = new Uint8Array(await bestand.arrayBuffer());
  const api = new IfcAPI();
  api.SetWasmPath(opties.wasmPad ?? WEB_IFC_WASM_PAD, true);
  await api.Init();
  const modelId = api.OpenModel(bytes, { COORDINATE_TO_ORIGIN: opties.coordinateToOrigin ?? false });
  let projectNaam = "";
  let schema = "";
  try {
    schema = api.GetModelSchema(modelId) ?? "";
    const projecten = api.GetLineIDsWithType(modelId, IFCPROJECT);
    if (projecten.size() > 0) {
      const p = api.GetLine(modelId, projecten.get(0)) as { Name?: { value?: unknown }; LongName?: { value?: unknown } } | null;
      const v = p?.LongName?.value ?? p?.Name?.value;
      projectNaam = typeof v === "string" ? v : "";
    }
  } catch {
    // geen projectnaam
  }
  const meshes = laadElementMeshes(api, modelId);
  return {
    api,
    modelId,
    bestandNaam: bestand.name,
    bestandBytes: bytes.byteLength,
    projectNaam,
    schema,
    meshes,
    duurMs: performance.now() - t0,
    sluit: () => {
      try {
        api.CloseModel(modelId);
      } catch {
        // al gesloten
      }
    },
  };
}
