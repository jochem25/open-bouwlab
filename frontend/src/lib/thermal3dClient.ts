/** Rekenen met de 3D-warmtekern in een eigen worker per berekening. */
import type { T3dInvoer } from "../types/thermal3d";
import type { WorkerAntwoord, WorkerOk, WorkerVraag } from "./thermal3d.worker";
import { Thermal3dFout } from "./thermal3dKern";

export type Thermal3dAntwoord = WorkerOk;

export function berekenThermal3d(invoer: T3dInvoer, signal: AbortSignal, metVeld = true): Promise<Thermal3dAntwoord> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./thermal3d.worker.ts", import.meta.url), {
      type: "module",
    });
    const klaar = (actie: () => void) => {
      worker.terminate();
      actie();
    };
    signal.addEventListener(
      "abort",
      () => klaar(() => reject(new DOMException("Afgebroken", "AbortError"))),
      { once: true },
    );
    worker.onmessage = (e: MessageEvent<WorkerAntwoord>) => {
      const antwoord = e.data;
      klaar(() => ("ok" in antwoord ? resolve(antwoord) : reject(new Thermal3dFout(antwoord.fout))));
    };
    worker.onerror = (e) => klaar(() => reject(new Thermal3dFout(e.message || "Rekenkern niet gestart")));
    const vraag: WorkerVraag = { invoer, metVeld };
    worker.postMessage(vraag);
  });
}
