/**
 * Aanroep van de 3D-warmtekern in WASM (`crates/thermal3d-wasm`, kale C-ABI).
 * Omgevingsvrij: de worker en de tests leveren zelf de bytes.
 */
import type { IfcCellen, IfcInvoer, IfcVerslag, Snede2d, SnedeInvoer, SnedeResultaat } from "../types/ifc3d";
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
  t3d_ifc_rooster(ptr: number, len: number): bigint;
  t3d_ifc_bereken(ptr: number, len: number): bigint;
  t3d_ifc_cel_materiaal(): bigint;
  t3d_ifc_cel_element(): bigint;
  t3d_ifc_cel_lucht(): bigint;
  t3d_ifc_snede(ptr: number, len: number): bigint;
  t3d_ifc_snede_bereken(ptr: number, len: number): bigint;
  t3d_ifc_wis(): void;
}

export interface Thermal3dResultaat {
  uitvoer: T3dUitvoer;
  /** Alleen gevuld als erom gevraagd is. */
  veld: T3dVeld | null;
}

export interface Thermal3dKern {
  bereken(invoer: T3dInvoer, metVeld?: boolean): Thermal3dResultaat;
  /**
   * IFC-pad, stap 1: rooster uit driehoeken; het rooster blijft in de kern
   * staan tot `ifcWis()` of de volgende `ifcRooster()`.
   */
  ifcRooster(invoer: IfcInvoer): IfcVerslag;
  /** Celvelden van het vastgehouden IFC-rooster (kopie). */
  ifcCellen(): IfcCellen;
  /**
   * IFC-pad, stap 2: berekening op het vastgehouden rooster; `invoer.randen`
   * bevat per randklasse een rand (volgorde `RAND_KLASSEN`), `blokken` leeg.
   */
  ifcBereken(invoer: T3dInvoer, metVeld?: boolean): Thermal3dResultaat;
  /** Stap 7: plak uit het rooster loodrecht op `as_index` door `plaats` [mm], zonder berekening. */
  ifcSnede(vraag: { as_index: 0 | 1 | 2; plaats: number }): Snede2d;
  /** Stap 7: 2D-berekening op die plak met `thermal2d_core::bereken_rooster`. */
  ifcSnedeBereken(invoer: SnedeInvoer): SnedeResultaat;
  ifcWis(): void;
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

  const i32 = (gepakt: bigint): Int32Array => {
    const [ptr, len] = uitpakken(gepakt);
    return new Int32Array(kern.memory.buffer.slice(ptr, ptr + len));
  };
  const u8 = (gepakt: bigint): Uint8Array => {
    const [ptr, len] = uitpakken(gepakt);
    return new Uint8Array(kern.memory.buffer.slice(ptr, ptr + len));
  };

  /** JSON heen, JSON terug via een van de twee ingangen. */
  const roep = <T>(invoer: unknown, f: (ptr: number, len: number) => bigint): T => {
    const json = new TextEncoder().encode(JSON.stringify(invoer));
    const ptr = kern.t3d_reserveer(json.length);
    new Uint8Array(kern.memory.buffer, ptr, json.length).set(json);
    const [uitPtr, uitLen] = uitpakken(f(ptr, json.length));
    // Pas na de aanroep een view maken: het geheugen kan zijn gegroeid.
    const tekst = new TextDecoder().decode(new Uint8Array(kern.memory.buffer, uitPtr, uitLen));
    kern.t3d_vrij(uitPtr, uitLen);
    const antwoord = JSON.parse(tekst) as { ok: T } | { fout: string };
    if ("fout" in antwoord) throw new Thermal3dFout(antwoord.fout);
    return antwoord.ok;
  };

  const veldVan = (uitvoer: T3dUitvoer, metVeld: boolean): Thermal3dResultaat => {
    let veld: T3dVeld | null = null;
    if (metVeld) {
      const { x, y, z } = uitvoer.rooster;
      veld = { x, y, z, t: f32(kern.t3d_veld_t()), lambda: f32(kern.t3d_veld_lambda()), vlakken: f32(kern.t3d_vlakken()) };
    }
    kern.t3d_wis();
    return { uitvoer, veld };
  };

  return {
    bereken(invoer, metVeld = true) {
      return veldVan(roep<T3dUitvoer>(invoer, (p, l) => kern.t3d_bereken(p, l)), metVeld);
    },
    ifcRooster(invoer) {
      return roep<IfcVerslag>(invoer, (p, l) => kern.t3d_ifc_rooster(p, l));
    },
    ifcCellen() {
      return {
        materiaal: i32(kern.t3d_ifc_cel_materiaal()),
        element: i32(kern.t3d_ifc_cel_element()),
        lucht: u8(kern.t3d_ifc_cel_lucht()),
      };
    },
    ifcBereken(invoer, metVeld = true) {
      return veldVan(roep<T3dUitvoer>(invoer, (p, l) => kern.t3d_ifc_bereken(p, l)), metVeld);
    },
    ifcSnede(vraag) {
      return roep<Snede2d>(vraag, (p, l) => kern.t3d_ifc_snede(p, l));
    },
    ifcSnedeBereken(invoer) {
      return roep<SnedeResultaat>(invoer, (p, l) => kern.t3d_ifc_snede_bereken(p, l));
    },
    ifcWis: () => kern.t3d_ifc_wis(),
    geheugenBytes: () => kern.memory.buffer.byteLength,
  };
}
