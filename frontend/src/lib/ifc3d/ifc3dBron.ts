/**
 * Bronnen voor `Viewer3d` in het IFC-scherm: (1) het hele model als
 * elementmeshes om een punt te kiezen, (2) het gevulde rooster als
 * voxeloppervlak per materiaal met de luchtgebieden die aandacht vragen.
 * Scene-eenheid is meter, z omhoog (zoals Viewer3d); kernmaten zijn mm.
 */
import * as THREE from "three";

import { type IfcCellen, type IfcVerslag, LUCHT } from "../../types/ifc3d";
import type { Viewer3dBron } from "../../components/thermal3d/Viewer3d";
import type { IfcElementMesh } from "./ifcUitsnede";

const MM = 0.001;

/** Kwalitatief palet voor materialen (Okabe-Ito plus aanvullingen, kleurenblindveilig). */
export const MATERIAAL_PALET = ["#0072b2", "#e69f00", "#009e73", "#cc79a7", "#56b4e9", "#d55e00", "#f0e442", "#999999", "#7b4fb3", "#8c564b", "#2ca02c", "#17becf"];

export function materiaalKleur(index: number): string {
  return MATERIAAL_PALET[((index % MATERIAAL_PALET.length) + MATERIAAL_PALET.length) % MATERIAAL_PALET.length]!;
}

/** Kleuren van de luchtklassen die in het beeld getoond worden. */
export const LUCHT_KLEUR: Partial<Record<number, string>> = {
  [LUCHT.holte]: "#22d3ee",
  [LUCHT.kier]: "#f59e0b",
  [LUCHT.opening]: "#a8a29e",
  [LUCHT.onbepaald]: "#ef4444",
};

/** web-ifc-positie (m, Y omhoog) naar scene (m, z omhoog). */
function naarScene(x: number, y: number, z: number): [number, number, number] {
  return [x, -z, y];
}

/** Typen die in het modelbeeld niet getoond worden (ruimten, poorten). */
const VERBORGEN_TYPEN = new Set(["IfcSpace", "IfcDistributionPort", "IfcOpeningElement"]);

/** Elementmeshes als three.js-objecten; `userData.expressId` voor het kiezen. */
export function bouwModelMeshes(meshes: ReadonlyMap<number, IfcElementMesh>, clip: THREE.Plane[] | null, gedempt: boolean): THREE.Object3D[] {
  const uit: THREE.Object3D[] = [];
  for (const m of meshes.values()) {
    if (VERBORGEN_TYPEN.has(m.typeNaam)) continue;
    const pos = new Float32Array(m.posities.length);
    for (let k = 0; k < m.posities.length; k += 3) {
      const [x, y, z] = naarScene(m.posities[k]!, m.posities[k + 1]!, m.posities[k + 2]!);
      pos[k] = x;
      pos[k + 1] = y;
      pos[k + 2] = z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(m.indices.slice(), 1));
    geo.computeVertexNormals();
    const doorzicht = gedempt ? Math.min(m.doorzicht, 0.35) : m.doorzicht;
    const mat = new THREE.MeshLambertMaterial({
      color: new THREE.Color(m.kleur),
      side: THREE.DoubleSide,
      transparent: doorzicht < 1,
      opacity: doorzicht,
      depthWrite: doorzicht >= 1,
      clippingPlanes: clip ?? [],
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData = { expressId: m.expressId, kiesbaar: !gedempt };
    uit.push(mesh);
  }
  return uit;
}

/** Omhullende van alle getoonde meshes in mm (IFC-stelsel). */
export function omhullendeModel(meshes: ReadonlyMap<number, IfcElementMesh>): { min: [number, number, number]; max: [number, number, number] } | null {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let iets = false;
  for (const m of meshes.values()) {
    if (VERBORGEN_TYPEN.has(m.typeNaam)) continue;
    for (let k = 0; k < m.posities.length; k += 3) {
      const [x, y, z] = naarScene(m.posities[k]!, m.posities[k + 1]!, m.posities[k + 2]!);
      const q = [x / MM, y / MM, z / MM];
      for (let a = 0; a < 3; a++) {
        if (q[a]! < min[a]!) min[a] = q[a]!;
        if (q[a]! > max[a]!) max[a] = q[a]!;
      }
      iets = true;
    }
  }
  return iets ? { min, max } : null;
}

/** Bovengrens van het aantal zichtbare celvlakjes in het voxelbeeld. */
export const VOXEL_VLAKKEN_MAX = 1_500_000;

export interface VoxelBeeld {
  objecten: THREE.Object3D[];
  vlakken: number;
  /** Te veel vlakjes: niet gebouwd. */
  overgeslagen: boolean;
}

/**
 * Voxeloppervlak: elke celzijde tussen een cel met materiaal en een cel zonder
 * dat materiaal (lucht, ander materiaal of buiten het rooster) als vlakje in de
 * materiaalkleur; kier, holte, opening en onbepaalde lucht als doorzichtige
 * blokjes in hun klassekleur. `kleurVan(materiaalIndex)` levert de kleur.
 */
export function bouwVoxels(verslag: IfcVerslag, cellen: IfcCellen, kleurVan: (materiaal: number) => string, clip: THREE.Plane[] | null, toonLucht: boolean): VoxelBeeld {
  const { x, y, z } = verslag;
  const nx = x.length - 1;
  const ny = y.length - 1;
  const nz = z.length - 1;
  const mat = cellen.materiaal;
  const lucht = cellen.lucht;
  const lijnen = [x, y, z];
  const n = [nx, ny, nz];
  const cel = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  // Tel eerst, dan vullen (geen groeiende arrays).
  let aantal = 0;
  const buurAnders = (c: number, i: number, j: number, k: number, as: number, kant: number): boolean => {
    const ijk = [i, j, k];
    ijk[as]! += kant;
    if (ijk[as]! < 0 || ijk[as]! >= n[as]!) return true;
    const b = cel(ijk[0]!, ijk[1]!, ijk[2]!);
    return mat[b] !== mat[c];
  };
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const c = cel(i, j, k);
        if (mat[c]! < 0) continue;
        for (let as = 0; as < 3; as++) {
          if (buurAnders(c, i, j, k, as, -1)) aantal++;
          if (buurAnders(c, i, j, k, as, 1)) aantal++;
        }
      }
    }
  }
  if (aantal > VOXEL_VLAKKEN_MAX) return { objecten: [], vlakken: aantal, overgeslagen: true };
  const pos = new Float32Array(aantal * 18);
  const kleur = new Float32Array(aantal * 18);
  const kleurCache = new Map<number, [number, number, number]>();
  const rgb = (m: number): [number, number, number] => {
    let k = kleurCache.get(m);
    if (!k) {
      const c = new THREE.Color(kleurVan(m)).convertSRGBToLinear();
      k = [c.r, c.g, c.b];
      kleurCache.set(m, k);
    }
    return k;
  };
  let p = 0;
  const vlak = (i: number, j: number, k: number, as: number, kant: number, m: number) => {
    // Hoekpunten van de celzijde op as `as`, kant -1 (lage lijn) of +1 (hoge lijn).
    const lo = [x[i]!, y[j]!, z[k]!];
    const hi = [x[i + 1]!, y[j + 1]!, z[k + 1]!];
    const vast = kant < 0 ? lo[as]! : hi[as]!;
    const [u, v] = as === 0 ? [1, 2] : as === 1 ? [0, 2] : [0, 1];
    const hoek = (du: number, dv: number) => {
      const q = [0, 0, 0];
      q[as] = vast;
      q[u] = du ? hi[u]! : lo[u]!;
      q[v] = dv ? hi[v]! : lo[v]!;
      return q;
    };
    const vier = [hoek(0, 0), hoek(1, 0), hoek(1, 1), hoek(0, 1)];
    // Winding naar buiten (kant) zodat de normaal naar de lucht wijst.
    const volgorde = (kant > 0) === (as === 1) ? [0, 3, 2, 0, 2, 1] : [0, 1, 2, 0, 2, 3];
    const kl = rgb(m);
    for (const idx of volgorde) {
      const q = vier[idx]!;
      pos[p] = q[0]! * MM;
      pos[p + 1] = q[1]! * MM;
      pos[p + 2] = q[2]! * MM;
      kleur[p] = kl[0];
      kleur[p + 1] = kl[1];
      kleur[p + 2] = kl[2];
      p += 3;
    }
  };
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const c = cel(i, j, k);
        const m = mat[c]!;
        if (m < 0) continue;
        for (let as = 0; as < 3; as++) {
          if (buurAnders(c, i, j, k, as, -1)) vlak(i, j, k, as, -1, m);
          if (buurAnders(c, i, j, k, as, 1)) vlak(i, j, k, as, 1, m);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(kleur, 3));
  geo.computeVertexNormals();
  const materiaal = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, clippingPlanes: clip ?? [] });
  const objecten: THREE.Object3D[] = [new THREE.Mesh(geo, materiaal)];

  if (toonLucht) {
    // Luchtcellen die aandacht vragen: per klasse een InstancedMesh van blokjes.
    const perKlasse = new Map<number, number[]>();
    for (let c = 0; c < lucht.length; c++) {
      const kl = lucht[c]!;
      if (!(kl in LUCHT_KLEUR)) continue;
      // Kier- en holtecellen hebben materiaal gekregen; toon ze toch als lucht van die klasse.
      const lijst = perKlasse.get(kl) ?? [];
      lijst.push(c);
      perKlasse.set(kl, lijst);
    }
    for (const [kl, lijst] of perKlasse) {
      const geoBlok = new THREE.BoxGeometry(1, 1, 1);
      const matBlok = new THREE.MeshBasicMaterial({ color: new THREE.Color(LUCHT_KLEUR[kl]!), transparent: true, opacity: 0.55, depthWrite: false, clippingPlanes: clip ?? [] });
      const inst = new THREE.InstancedMesh(geoBlok, matBlok, Math.min(lijst.length, 200_000));
      const m4 = new THREE.Matrix4();
      let t = 0;
      for (const c of lijst) {
        if (t >= inst.count) break;
        const i = c % nx;
        const j = Math.floor(c / nx) % ny;
        const k = Math.floor(c / (nx * ny));
        const sx = (lijnen[0]![i + 1]! - lijnen[0]![i]!) * MM;
        const sy = (lijnen[1]![j + 1]! - lijnen[1]![j]!) * MM;
        const sz = (lijnen[2]![k + 1]! - lijnen[2]![k]!) * MM;
        m4.makeScale(sx, sy, sz);
        m4.setPosition(((lijnen[0]![i]! + lijnen[0]![i + 1]!) / 2) * MM, ((lijnen[1]![j]! + lijnen[1]![j + 1]!) / 2) * MM, ((lijnen[2]![k]! + lijnen[2]![k + 1]!) / 2) * MM);
        inst.setMatrixAt(t++, m4);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.renderOrder = 1;
      objecten.push(inst);
    }
  }
  return { objecten, vlakken: aantal, overgeslagen: false };
}

/** Omhullende van het rooster [mm]. */
export function omhullendeRooster(verslag: Pick<IfcVerslag, "x" | "y" | "z">): { min: [number, number, number]; max: [number, number, number] } {
  return {
    min: [verslag.x[0]!, verslag.y[0]!, verslag.z[0]!],
    max: [verslag.x[verslag.x.length - 1]!, verslag.y[verslag.y.length - 1]!, verslag.z[verslag.z.length - 1]!],
  };
}

/**
 * Kijkrichting voor "van binnen" en "van buiten": van het midden van het rooster
 * naar het binnenpunt (midden van de IfcSpace in de kubus), iets van boven;
 * "buiten" is de tegenovergestelde richting. Zonder binnenpunt een vaste richting.
 */
export function kijkrichtingBinnenpunt(omhul: { min: [number, number, number]; max: [number, number, number] }, binnenpunt: [number, number, number] | null, kant: "buiten" | "binnen"): THREE.Vector3 {
  const vast = kant === "buiten" ? new THREE.Vector3(1, -1.3, 0.9) : new THREE.Vector3(-1, 1.3, 0.6);
  if (!binnenpunt) return vast;
  const midden = [0, 1, 2].map((a) => (omhul.min[a]! + omhul.max[a]!) / 2);
  const naarBinnen = new THREE.Vector3(binnenpunt[0] - midden[0]!, binnenpunt[1] - midden[1]!, 0);
  if (naarBinnen.lengthSq() < 1e-6) return vast;
  naarBinnen.normalize();
  const r = kant === "binnen" ? naarBinnen : naarBinnen.negate();
  // Van binnen iets van boven (vloer en wanden zichtbaar); van buiten ook van boven.
  r.z = kant === "binnen" ? 0.45 : 0.7;
  return r.normalize();
}

/** Bron voor het modelbeeld (punt kiezen). */
export function bronModel(meshes: ReadonlyMap<number, IfcElementMesh>, sleutel: string, gedempt: boolean): Viewer3dBron {
  return {
    sleutel: `model:${sleutel}:${gedempt}`,
    omhul: omhullendeModel(meshes),
    bouwMaterialen: (clip) => bouwModelMeshes(meshes, clip, gedempt),
    binnenRanden: new Set(),
    kijkrichting: (kant) => (kant === "buiten" ? new THREE.Vector3(1, -1.3, 0.9) : new THREE.Vector3(-1, 1.3, 0.6)),
  };
}
