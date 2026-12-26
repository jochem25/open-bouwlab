/** Rekenen met de 2D-warmtekern in een eigen worker per berekening. */
import type { T2dInvoer, T2dUitvoer } from "../types/thermal2d";
import type { WorkerAntwoord } from "./thermal2d.worker";
import { Thermal2dFout } from "./thermal2dKern";

export function berekenThermal2d(invoer: T2dInvoer, signal: AbortSignal): Promise<T2dUitvoer> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./thermal2d.worker.ts", import.meta.url), {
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
      klaar(() =>
        "ok" in antwoord ? resolve(antwoord.ok) : reject(new Thermal2dFout(antwoord.fout)),
      );
    };
    worker.onerror = (e) =>
      klaar(() => reject(new Thermal2dFout(e.message || "Rekenkern niet gestart")));
    worker.postMessage(invoer);
  });
}
