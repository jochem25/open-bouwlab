/**
 * Een IFC-bestand in de browser openen met web-ifc (eigen exemplaar, los van de
 * Fragments-viewer van de import) en de elementmeshes ophalen voor weergave en
 * uitsnede. Het model blijft open zolang het scherm het nodig heeft (materialen
 * en relaties worden bij elke uitsnede opnieuw gelezen).
 */
import { IfcAPI, IFCPROJECT } from "web-ifc";

import { type IfcElementMesh, type ZonderMesh, controleerGeometrieFouten, GEOMETRIEFOUT_ONBEKEND, inventariseerZonderMesh, laadElementMeshes } from "./ifcUitsnede";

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
  /** Bouwdelen zonder mesh (tessellatiefout of zonder Representation). */
  zonderMesh: ZonderMesh[];
  /** Meldingen van web-ifc tijdens het tessellerern, per element (bijvoorbeeld een mislukte boolean). */
  geometrieFouten: Map<number, string[]>;
  /** Tijd voor openen en meshes [ms]. */
  duurMs: number;
  sluit: () => void;
}

/**
 * web-ifc schrijft fouten alleen naar de console en bindt `console.error` bij
 * `Init`. Om ze aan elementen toe te schrijven wordt de console vóór `Init`
 * omwikkeld; de wikkel geeft alles door en bewaart de web-ifc-regels.
 */
function vangWebIfcMeldingen(): { lees: () => string[]; herstel: () => void } {
  const buffer: string[] = [];
  const oud = { log: console.log, warn: console.warn, error: console.error };
  const wikkel =
    (naam: keyof typeof oud) =>
    (...args: unknown[]) => {
      const tekst = args.map((a) => (typeof a === "string" ? a : String(a))).join(" ");
      if (tekst.includes("[WEB-IFC]")) buffer.push(tekst.replace(/^\[WEB-IFC\]\s*/, ""));
      oud[naam](...args);
    };
  console.log = wikkel("log");
  console.warn = wikkel("warn");
  console.error = wikkel("error");
  return {
    lees: () => buffer.splice(0),
    herstel: () => {
      console.log = oud.log;
      console.warn = oud.warn;
      console.error = oud.error;
    },
  };
}

export interface OpenOpties {
  wasmPad?: string;
  /** Model naar de oorsprong schuiven (standaard false: maten blijven die van het IFC). */
  coordinateToOrigin?: boolean;
}

export async function openIfcModel(bestand: { name: string; arrayBuffer: () => Promise<ArrayBuffer> }, opties: OpenOpties = {}): Promise<IfcModel> {
  const t0 = performance.now();
  const bytes = new Uint8Array(await bestand.arrayBuffer());
  const vanger = vangWebIfcMeldingen();
  try {
    return await openMetVanger(bestand, bytes, opties, vanger, t0);
  } finally {
    vanger.herstel();
  }
}

async function openMetVanger(bestand: { name: string }, bytes: Uint8Array, opties: OpenOpties, vanger: ReturnType<typeof vangWebIfcMeldingen>, t0: number): Promise<IfcModel> {
  const api = new IfcAPI();
  api.SetWasmPath(opties.wasmPad ?? WEB_IFC_WASM_PAD, true);
  await api.Init();
  vanger.lees();
  const modelId = api.OpenModel(bytes, { COORDINATE_TO_ORIGIN: opties.coordinateToOrigin ?? false });
  const geometrieFouten = new Map<number, string[]>();
  const bijOpenen = vanger.lees();
  if (bijOpenen.length > 0) geometrieFouten.set(GEOMETRIEFOUT_ONBEKEND, bijOpenen);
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
  const meshes = laadElementMeshes(api, modelId, vanger.lees, geometrieFouten);
  const zonderMesh = inventariseerZonderMesh(api, modelId, meshes);
  controleerGeometrieFouten(api, modelId, zonderMesh, geometrieFouten, vanger.lees);
  return {
    api,
    modelId,
    bestandNaam: bestand.name,
    bestandBytes: bytes.byteLength,
    projectNaam,
    schema,
    meshes,
    zonderMesh,
    geometrieFouten,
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
