/** Rekent de 3D-warmtekern buiten de UI-thread; een worker per berekening. */
import type { T3dInvoer, T3dUitvoer, T3dVeld } from "../types/thermal3d";
import wasmUrl from "../wasm/thermal3d.wasm?url";
import { laadKern } from "./thermal3dKern";

export interface WorkerVraag {
  invoer: T3dInvoer;
  /** Ook het temperatuurveld terugsturen (voor het beeld). */
  metVeld: boolean;
}

export interface WorkerOk {
  ok: T3dUitvoer;
  veld: T3dVeld | null;
  /** Alleen de rekenkern, zonder laden van de WASM. */
  duurMs: number;
  /** Lineair WASM-geheugen na de berekening. */
  geheugenBytes: number;
}

export type WorkerAntwoord = WorkerOk | { fout: string };

self.onmessage = async (e: MessageEvent<WorkerVraag>) => {
  let antwoord: WorkerAntwoord;
  const overdracht: ArrayBuffer[] = [];
  try {
    const res = await fetch(wasmUrl);
    if (!res.ok) throw new Error(`Rekenkern niet geladen (HTTP ${res.status})`);
    const kern = await laadKern(await res.arrayBuffer());
    const start = performance.now();
    const { uitvoer, veld } = kern.bereken(e.data.invoer, e.data.metVeld);
    antwoord = { ok: uitvoer, veld, duurMs: performance.now() - start, geheugenBytes: kern.geheugenBytes() };
    if (veld) overdracht.push(veld.t.buffer as ArrayBuffer, veld.lambda.buffer as ArrayBuffer, veld.vlakken.buffer as ArrayBuffer);
  } catch (err) {
    antwoord = { fout: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(antwoord, { transfer: overdracht });
};
