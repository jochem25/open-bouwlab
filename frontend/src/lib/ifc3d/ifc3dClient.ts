/** Aanroep van de blijvende IFC-rekenworker (`ifc3d.worker.ts`); een exemplaar per scherm. */
import type { IfcInvoer, SnedeInvoer } from "../../types/ifc3d";
import type { T3dInvoer } from "../../types/thermal3d";
import { Thermal3dFout } from "../thermal3dKern";
import type { BerekenOk, Ifc3dAntwoord, Ifc3dVraag, RoosterOk, SnedeBerekenOk, SnedeOk } from "./ifc3d.worker";

export class Ifc3dRekenaar {
  private worker: Worker | null = null;
  private volgnummer = 0;
  private wachtend = new Map<number, { los: (a: Ifc3dAntwoord) => void; weiger: (e: Error) => void }>();

  private start(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL("./ifc3d.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<Ifc3dAntwoord>) => {
      const open = this.wachtend.get(e.data.id);
      if (!open) return;
      this.wachtend.delete(e.data.id);
      open.los(e.data);
    };
    w.onerror = (e) => {
      const fout = new Thermal3dFout(e.message || "Rekenkern niet gestart");
      for (const open of this.wachtend.values()) open.weiger(fout);
      this.wachtend.clear();
      this.worker = null;
    };
    this.worker = w;
    return w;
  }

  private vraag(maak: (id: number) => Ifc3dVraag): Promise<Ifc3dAntwoord> {
    const id = ++this.volgnummer;
    const w = this.start();
    return new Promise((los, weiger) => {
      this.wachtend.set(id, { los, weiger });
      w.postMessage(maak(id));
    });
  }

  /** Stap 1: rooster en controles; het rooster blijft in de worker staan. */
  async rooster(invoer: IfcInvoer, metCellen = true): Promise<RoosterOk> {
    const a = await this.vraag((id) => ({ id, soort: "rooster", invoer, metCellen }));
    if ("fout" in a) throw new Thermal3dFout(a.fout);
    if (!("rooster" in a)) throw new Thermal3dFout("onverwacht antwoord van de rekenkern");
    return a.rooster;
  }

  /** Stap 2: berekening op het rooster van de laatste `rooster()`. */
  async bereken(invoer: T3dInvoer, metVeld = true): Promise<BerekenOk> {
    const a = await this.vraag((id) => ({ id, soort: "bereken", invoer, metVeld }));
    if ("fout" in a) throw new Thermal3dFout(a.fout);
    if (!("bereken" in a)) throw new Thermal3dFout("onverwacht antwoord van de rekenkern");
    return a.bereken;
  }

  /** Stap 3: plak uit het rooster van de laatste `rooster()`, zonder berekening. */
  async snede(as_index: 0 | 1 | 2, plaats: number): Promise<SnedeOk> {
    const a = await this.vraag((id) => ({ id, soort: "snede", as_index, plaats }));
    if ("fout" in a) throw new Thermal3dFout(a.fout);
    if (!("snede" in a)) throw new Thermal3dFout("onverwacht antwoord van de rekenkern");
    return a.snede;
  }

  /** Stap 3: 2D-berekening op die plak. */
  async snedeBereken(invoer: SnedeInvoer): Promise<SnedeBerekenOk> {
    const a = await this.vraag((id) => ({ id, soort: "snede_bereken", invoer }));
    if ("fout" in a) throw new Thermal3dFout(a.fout);
    if (!("snedeBereken" in a)) throw new Thermal3dFout("onverwacht antwoord van de rekenkern");
    return a.snedeBereken;
  }

  /** Geeft het rooster in de worker vrij. */
  async wis(): Promise<void> {
    if (!this.worker) return;
    await this.vraag((id) => ({ id, soort: "wis" }));
  }

  /** Beëindigt de worker; lopende vragen worden afgebroken. */
  sluit(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const open of this.wachtend.values()) open.weiger(new DOMException("Afgebroken", "AbortError"));
    this.wachtend.clear();
  }
}
