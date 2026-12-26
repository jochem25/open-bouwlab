/**
 * Aanroep van de 2D-warmtekern in WASM (`crates/thermal2d-wasm`, kale C-ABI).
 * Omgevingsvrij: de worker en de tests leveren zelf de bytes.
 */
import type { T2dInvoer, T2dUitvoer } from "../types/thermal2d";

/** Leesbare melding van de rekenkern (invoerfout of geen convergentie). */
export class Thermal2dFout extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Thermal2dFout";
  }
}

interface KernExports {
  memory: WebAssembly.Memory;
  t2d_reserveer(len: number): number;
  t2d_bereken(ptr: number, len: number): bigint;
  t2d_vrij(ptr: number, len: number): void;
}

export type Thermal2dKern = (invoer: T2dInvoer) => T2dUitvoer;

export async function laadKern(bytes: BufferSource): Promise<Thermal2dKern> {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const kern = instance.exports as unknown as KernExports;

  return (invoer) => {
    const json = new TextEncoder().encode(JSON.stringify(invoer));
    const ptr = kern.t2d_reserveer(json.length);
    new Uint8Array(kern.memory.buffer, ptr, json.length).set(json);
    const gepakt = BigInt.asUintN(64, kern.t2d_bereken(ptr, json.length));
    const uitPtr = Number(gepakt >> 32n);
    const uitLen = Number(gepakt & 0xffffffffn);
    // Pas na de aanroep een view maken: het geheugen kan zijn gegroeid.
    const tekst = new TextDecoder().decode(new Uint8Array(kern.memory.buffer, uitPtr, uitLen));
    kern.t2d_vrij(uitPtr, uitLen);
    const antwoord = JSON.parse(tekst) as { ok: T2dUitvoer } | { fout: string };
    if ("fout" in antwoord) throw new Thermal2dFout(antwoord.fout);
    return antwoord.ok;
  };
}
