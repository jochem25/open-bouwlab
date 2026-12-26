/** Rekent de 2D-warmtekern buiten de UI-thread. */
import type { T2dInvoer, T2dUitvoer } from "../types/thermal2d";
import wasmUrl from "../wasm/thermal2d.wasm?url";
import { laadKern } from "./thermal2dKern";

export type WorkerAntwoord = { ok: T2dUitvoer } | { fout: string };

self.onmessage = async (e: MessageEvent<T2dInvoer>) => {
  let antwoord: WorkerAntwoord;
  try {
    const res = await fetch(wasmUrl);
    if (!res.ok) throw new Error(`Rekenkern niet geladen (HTTP ${res.status})`);
    const kern = await laadKern(await res.arrayBuffer());
    antwoord = { ok: kern(e.data) };
  } catch (err) {
    antwoord = { fout: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(antwoord);
};
