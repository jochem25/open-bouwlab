/**
 * Aanroep van de 3D-warmtekern in WASM (`crates/thermal3d-wasm`, kale C-ABI).
 * Omgevingsvrij: de worker en de tests leveren zelf de bytes.
 */
import type { T3dInvoer, T3dUitvoer, T3dVeld } from "../types/thermal3d";

/** Leesbare melding van de rekenkern (invoerfout of geen convergentie). */
export class Thermal3dFout extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Thermal3dFout";
  }
}

interface KernExports {
  memory: WebAssembly.Memory;
  t3d_reserveer(len: number): number;
  t3d_bereken(ptr: number, len: number): bigint;
  t3d_vrij(ptr: number, len: number): void;
  t3d_veld_t(): bigint;
  t3d_veld_lambda(): bigint;
  t3d_vlakken(): bigint;
  t3d_wis(): void;
}

export interface Thermal3dResultaat {
  uitvoer: T3dUitvoer;
  /** Alleen gevuld als erom gevraagd is. */
  veld: T3dVeld | null;
}

export interface Thermal3dKern {
  bereken(invoer: T3dInvoer, metVeld?: boolean): Thermal3dResultaat;
  /** Grootte van het lineaire WASM-geheugen [bytes]; groeit en krimpt nooit. */
  geheugenBytes(): number;
}

function uitpakken(gepakt: bigint): [number, number] {
  const u = BigInt.asUintN(64, gepakt);
  return [Number(u >> 32n), Number(u & 0xffffffffn)];
}

export async function laadKern(bytes: BufferSource): Promise<Thermal3dKern> {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const kern = instance.exports as unknown as KernExports;

  const f32 = (gepakt: bigint): Float32Array => {
    const [ptr, len] = uitpakken(gepakt);
    // Kopie: het WASM-geheugen kan bij de volgende berekening verhuizen.
    return new Float32Array(kern.memory.buffer.slice(ptr, ptr + len));
  };

  return {
    bereken(invoer, metVeld = true) {
      const json = new TextEncoder().encode(JSON.stringify(invoer));
      const ptr = kern.t3d_reserveer(json.length);
      new Uint8Array(kern.memory.buffer, ptr, json.length).set(json);
      const [uitPtr, uitLen] = uitpakken(kern.t3d_bereken(ptr, json.length));
      // Pas na de aanroep een view maken: het geheugen kan zijn gegroeid.
      const tekst = new TextDecoder().decode(new Uint8Array(kern.memory.buffer, uitPtr, uitLen));
      kern.t3d_vrij(uitPtr, uitLen);
      const antwoord = JSON.parse(tekst) as { ok: T3dUitvoer } | { fout: string };
      if ("fout" in antwoord) throw new Thermal3dFout(antwoord.fout);
      let veld: T3dVeld | null = null;
      if (metVeld) {
        const { x, y, z } = antwoord.ok.rooster;
        veld = { x, y, z, t: f32(kern.t3d_veld_t()), lambda: f32(kern.t3d_veld_lambda()), vlakken: f32(kern.t3d_vlakken()) };
      }
      kern.t3d_wis();
      return { uitvoer: antwoord.ok, veld };
    },
    geheugenBytes: () => kern.memory.buffer.byteLength,
  };
}
