/**
 * Worker voor het IFC-pad van de 3D-kern. Anders dan `thermal3d.worker.ts`
 * blijft deze worker leven: het rooster uit stap 1 staat in het WASM-geheugen
 * en wordt in stap 2 (berekening) en stap 3 (2D-snede) opnieuw gebruikt.
 */
import type { IfcCellen, IfcInvoer, IfcVerslag, Snede2d, SnedeInvoer, SnedeResultaat } from "../../types/ifc3d";
import type { T3dInvoer, T3dUitvoer, T3dVeld } from "../../types/thermal3d";
import wasmUrl from "../../wasm/thermal3d.wasm?url";
import { laadKern, type Thermal3dKern } from "../thermal3dKern";

export type Ifc3dVraag =
  | { id: number; soort: "rooster"; invoer: IfcInvoer; metCellen: boolean }
  | { id: number; soort: "bereken"; invoer: T3dInvoer; metVeld: boolean }
  | { id: number; soort: "snede"; as_index: 0 | 1 | 2; plaats: number }
  | { id: number; soort: "snede_bereken"; invoer: SnedeInvoer }
  | { id: number; soort: "wis" };

export interface RoosterOk {
  verslag: IfcVerslag;
  cellen: IfcCellen | null;
  duurMs: number;
  geheugenBytes: number;
}

export interface BerekenOk {
  uitvoer: T3dUitvoer;
  veld: T3dVeld | null;
  duurMs: number;
  geheugenBytes: number;
}

export interface SnedeOk {
  snede: Snede2d;
  duurMs: number;
}

export interface SnedeBerekenOk {
  resultaat: SnedeResultaat;
  duurMs: number;
}

export type Ifc3dAntwoord =
  | { id: number; rooster: RoosterOk }
  | { id: number; bereken: BerekenOk }
  | { id: number; snede: SnedeOk }
  | { id: number; snedeBereken: SnedeBerekenOk }
  | { id: number; ok: true }
  | { id: number; fout: string };

let kernBelofte: Promise<Thermal3dKern> | null = null;

function kern(): Promise<Thermal3dKern> {
  kernBelofte ??= (async () => {
    const res = await fetch(wasmUrl);
    if (!res.ok) throw new Error(`Rekenkern niet geladen (HTTP ${res.status})`);
    return laadKern(await res.arrayBuffer());
  })().catch((e: unknown) => {
    kernBelofte = null; // volgende vraag probeert opnieuw
    throw e;
  });
  return kernBelofte;
}

self.onmessage = async (e: MessageEvent<Ifc3dVraag>) => {
  const vraag = e.data;
  let antwoord: Ifc3dAntwoord;
  const overdracht: ArrayBuffer[] = [];
  try {
    const k = await kern();
    const start = performance.now();
    if (vraag.soort === "rooster") {
      const verslag = k.ifcRooster(vraag.invoer);
      const cellen = vraag.metCellen ? k.ifcCellen() : null;
      if (cellen) overdracht.push(cellen.materiaal.buffer as ArrayBuffer, cellen.element.buffer as ArrayBuffer, cellen.lucht.buffer as ArrayBuffer);
      antwoord = { id: vraag.id, rooster: { verslag, cellen, duurMs: performance.now() - start, geheugenBytes: k.geheugenBytes() } };
    } else if (vraag.soort === "bereken") {
      const { uitvoer, veld } = k.ifcBereken(vraag.invoer, vraag.metVeld);
      if (veld) overdracht.push(veld.t.buffer as ArrayBuffer, veld.lambda.buffer as ArrayBuffer, veld.vlakken.buffer as ArrayBuffer);
      antwoord = { id: vraag.id, bereken: { uitvoer, veld, duurMs: performance.now() - start, geheugenBytes: k.geheugenBytes() } };
    } else if (vraag.soort === "snede") {
      const snede = k.ifcSnede({ as_index: vraag.as_index, plaats: vraag.plaats });
      antwoord = { id: vraag.id, snede: { snede, duurMs: performance.now() - start } };
    } else if (vraag.soort === "snede_bereken") {
      const resultaat = k.ifcSnedeBereken(vraag.invoer);
      antwoord = { id: vraag.id, snedeBereken: { resultaat, duurMs: performance.now() - start } };
    } else {
      k.ifcWis();
      antwoord = { id: vraag.id, ok: true };
    }
  } catch (err) {
    antwoord = { id: vraag.id, fout: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(antwoord, { transfer: overdracht });
};
