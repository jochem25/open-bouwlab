/**
 * Camera-instelling van het 3D-beeld: het detail vult het beeldvlak met een
 * kleine marge, ongeacht de verhouding van het venster. Alleen three.js-wiskunde,
 * geen renderer, zodat het in vitest te toetsen is.
 */
import * as THREE from "three";

export interface Doos {
  min: [number, number, number];
  max: [number, number, number];
}

/** De acht hoekpunten van een doos. */
export function hoekpunten(doos: Doos): THREE.Vector3[] {
  const uit: THREE.Vector3[] = [];
  for (const x of [doos.min[0], doos.max[0]]) for (const y of [doos.min[1], doos.max[1]]) for (const z of [doos.min[2], doos.max[2]]) uit.push(new THREE.Vector3(x, y, z));
  return uit;
}

/** Middelpunt en ruimtediagonaal van een doos. */
export function middenEnDiagonaal(doos: Doos): { midden: THREE.Vector3; diag: number } {
  const midden = new THREE.Vector3(...(doos.min.map((v, i) => (v + doos.max[i]!) / 2) as [number, number, number]));
  const diag = Math.hypot(...doos.max.map((v, i) => v - doos.min[i]!));
  return { midden, diag };
}

/** Grootste genormaliseerde beeldcoördinaat (|x| of |y|) van de hoekpunten gezien door de camera. */
export function beeldvulling(camera: THREE.PerspectiveCamera, doos: Doos): number {
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  let m = 0;
  for (const h of hoekpunten(doos)) {
    const p = h.project(camera);
    m = Math.max(m, Math.abs(p.x), Math.abs(p.y));
  }
  return m;
}

/**
 * Zet de camera op `richting` vanaf het middelpunt van de doos, op de afstand
 * waarbij het verste hoekpunt op `marge` van de beeldrand staat (1 = precies de
 * rand). Werkt voor elke beeldverhouding: de krapste as bepaalt de afstand.
 * Geeft het middelpunt (voor controls.target) en de gevonden afstand terug.
 */
export function pasCamera(camera: THREE.PerspectiveCamera, doos: Doos, richting: THREE.Vector3, marge = 0.9): { midden: THREE.Vector3; afstand: number } {
  const { midden, diag } = middenEnDiagonaal(doos);
  const r = richting.clone().normalize();
  if (r.lengthSq() < 1e-12) r.set(1, -1.3, 0.9).normalize();
  let afstand = Math.max(diag, 1e-6) * 1.6;
  camera.near = Math.max(diag / 200, 1e-4);
  camera.far = Math.max(diag * 20, afstand * 8);
  for (let i = 0; i < 6; i++) {
    camera.position.copy(midden).addScaledVector(r, afstand);
    camera.lookAt(midden);
    const m = beeldvulling(camera, doos);
    if (!(m > 1e-9)) break;
    const nieuw = (afstand * m) / marge;
    const klaar = Math.abs(nieuw - afstand) < afstand * 1e-3;
    afstand = nieuw;
    if (klaar) break;
  }
  camera.position.copy(midden).addScaledVector(r, afstand);
  camera.lookAt(midden);
  camera.far = Math.max(diag * 20, afstand * 8);
  camera.updateProjectionMatrix();
  return { midden, afstand };
}
