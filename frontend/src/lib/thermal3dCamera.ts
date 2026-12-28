/**
 * Camera-instelling van het 3D-beeld: het detail vult het beeldvlak met een
 * kleine marge, ongeacht de verhouding van het venster. Alleen three.js-wiskunde,
 * geen renderer, zodat het in vitest te toetsen is.
 *
 * De afstand volgt gesloten uit de hoekpunten: voor een hoekpunt met zijdelingse
 * afstand l tot de kijkas en diepte s (naar de camera toe) geldt in het beeld
 * l / ((d − s)·tan(fov/2)) ≤ marge, dus d ≥ s + l / (marge·tan(fov/2)). De
 * eerdere iteratie (d·m/marge) stopte na zes stappen te vroeg bij langwerpige
 * details (gemeten 28-12-2026: vulling 0,20 in plaats van 0,90).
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
 * waarbij het krapste hoekpunt op `marge` van de beeldrand staat (1 = precies de
 * rand). Werkt voor elke beeldverhouding en elke vorm van de doos; de camera
 * staat altijd buiten de doos. Geeft het middelpunt (voor controls.target) en de
 * afstand terug.
 */
export function pasCamera(camera: THREE.PerspectiveCamera, doos: Doos, richting: THREE.Vector3, marge = 0.9): { midden: THREE.Vector3; afstand: number } {
  const { midden, diag } = middenEnDiagonaal(doos);
  const r = richting.clone().normalize();
  if (r.lengthSq() < 1e-12) r.set(1, -1.3, 0.9).normalize();
  // Camerabasis (rechts, omhoog) voor deze kijkrichting; de afstand doet er hier nog niet toe.
  camera.position.copy(midden).addScaledVector(r, Math.max(diag, 1e-6));
  camera.lookAt(midden);
  camera.updateMatrixWorld(true);
  const rechts = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const omhoog = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const tanX = tanY * camera.aspect;
  const m = Math.max(marge, 1e-3);
  let afstand = 0;
  let dichtst = -Infinity;
  for (const h of hoekpunten(doos)) {
    const d = h.sub(midden);
    const s = d.dot(r);
    dichtst = Math.max(dichtst, s);
    afstand = Math.max(afstand, s + Math.abs(d.dot(rechts)) / (m * tanX), s + Math.abs(d.dot(omhoog)) / (m * tanY));
  }
  afstand = Math.max(afstand, 1e-6);
  camera.position.copy(midden).addScaledVector(r, afstand);
  camera.lookAt(midden);
  // Near voor het dichtstbijzijnde hoekpunt, far ruim achter het verste.
  camera.near = Math.max(1e-4, Math.min(diag / 200, (afstand - dichtst) / 2));
  camera.far = Math.max(camera.near * 1000, (afstand + diag) * 4);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return { midden, afstand };
}
