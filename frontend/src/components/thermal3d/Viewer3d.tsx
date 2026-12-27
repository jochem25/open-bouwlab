/**
 * Draaibaar 3D-beeld van het detail met three.js: blokken in materiaalkleur,
 * na een berekening de oppervlaktetemperaturen (kleurschaal), een verschuifbaar
 * snijvlak met isothermen en het koudste punt binnen. Modelassen: z omhoog
 * (camera.up = z), maten in mm → m.
 */
import { type MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

import { getMaterialById, MATERIAL_CATEGORY_VISUALS } from "../../lib/materialsDatabase";
import { type KleurschaalNaam, kleurCssVan, kleurVan } from "../../lib/thermal2dWeergave";
import { bemonsterSnede, bereik, isothermNiveaus, isothermOpSnede, snedeAssen3d } from "../../lib/thermal3dBeeld";
import { ASSEN, type As, type Detail3d, omhullende, randNormaal, randOppervlak, rekenLambda3d } from "../../lib/thermal3dModel";
import { type T3dUitvoer, type T3dVeld, VLAK_STRIDE } from "../../types/thermal3d";
import { Button } from "../ui/Button";

const ACHTERGROND = 0xf5f5f4;
const MM = 0.001;
const KLEUR_ADIABATISCH = new THREE.Color(0xd6d3d1);

export interface Viewer3dProps {
  detail: Detail3d;
  veld: T3dVeld | null;
  uitvoer: T3dUitvoer | null;
  kleurschaal?: KleurschaalNaam;
  /** Levert een functie die het beeld als PNG-data-URL geeft (voor het rapport). */
  beeldRef?: MutableRefObject<(() => string | null) | null>;
}

type Modus = "materialen" | "oppervlak";

interface Scene3d {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  inhoud: THREE.Group;
  render: () => void;
}

function materiaalKleur(materiaalId: string): string {
  const m = getMaterialById(materiaalId);
  return m ? MATERIAL_CATEGORY_VISUALS[m.category].color : "#9ca3af";
}

/** Blokken als kubussen in materiaalkleur (uitsparingen niet). */
function bouwBlokken(detail: Detail3d, clip: THREE.Plane[] | null): THREE.Object3D[] {
  const uit: THREE.Object3D[] = [];
  for (const b of detail.blokken) {
    if ((rekenLambda3d(b) ?? 1) <= 0) continue;
    const geo = new THREE.BoxGeometry(b.dx * MM, b.dy * MM, b.dz * MM);
    const mat = new THREE.MeshLambertMaterial({ color: materiaalKleur(b.materiaalId), clippingPlanes: clip ?? [], clipShadows: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((b.x + b.dx / 2) * MM, (b.y + b.dy / 2) * MM, (b.z + b.dz / 2) * MM);
    uit.push(mesh);
    const randen = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x44403c, clippingPlanes: clip ?? [] }));
    randen.position.copy(mesh.position);
    uit.push(randen);
  }
  return uit;
}

/** Omtrekvlakjes met oppervlaktetemperatuur als kleur; adiabatische vlakjes grijs. */
function bouwOppervlak(veld: T3dVeld, schaal: KleurschaalNaam, tMin: number, tMax: number, clip: THREE.Plane[] | null): THREE.Object3D {
  const n = veld.vlakken.length / VLAK_STRIDE;
  const pos = new Float32Array(n * 6 * 3);
  const kleur = new Float32Array(n * 6 * 3);
  const span = tMax - tMin || 1;
  let p = 0;
  let c = 0;
  for (let f = 0; f < n; f++) {
    const o = f * VLAK_STRIDE;
    const rand = veld.vlakken[o]!;
    const a = [veld.vlakken[o + 1]! * MM, veld.vlakken[o + 2]! * MM, veld.vlakken[o + 3]! * MM];
    const b = [veld.vlakken[o + 4]! * MM, veld.vlakken[o + 5]! * MM, veld.vlakken[o + 6]! * MM];
    const t = veld.vlakken[o + 7]!;
    const as = a[0] === b[0] ? 0 : a[1] === b[1] ? 1 : 2;
    const [u, v] = as === 0 ? [1, 2] : as === 1 ? [0, 2] : [0, 1];
    const hoek = (du: number, dv: number) => {
      const q = [...a];
      q[u] = du ? b[u]! : a[u]!;
      q[v] = dv ? b[v]! : a[v]!;
      return q;
    };
    const vier = [hoek(0, 0), hoek(1, 0), hoek(1, 1), hoek(0, 1)];
    const drie = [0, 1, 2, 0, 2, 3];
    const rgb = rand < 0 ? [KLEUR_ADIABATISCH.r, KLEUR_ADIABATISCH.g, KLEUR_ADIABATISCH.b] : kleurVan(schaal, (t - tMin) / span).map((x) => x / 255);
    for (const i of drie) {
      pos[p++] = vier[i]![0]!;
      pos[p++] = vier[i]![1]!;
      pos[p++] = vier[i]![2]!;
      kleur[c++] = rgb[0]!;
      kleur[c++] = rgb[1]!;
      kleur[c++] = rgb[2]!;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(kleur, 3));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, clippingPlanes: clip ?? [] });
  return new THREE.Mesh(geo, mat);
}

/** Snijvlak als textuur: kleurenkaart plus isothermen. */
function bouwSnede(veld: T3dVeld, as: As, plaats: number, schaal: KleurschaalNaam, tMin: number, tMax: number, isothermen: boolean): THREE.Object3D | null {
  const b = bemonsterSnede(veld, as, plaats);
  if (!b.t.some((v) => !Number.isNaN(v))) return null;
  const canvas = document.createElement("canvas");
  const px = 4;
  canvas.width = b.n * px;
  canvas.height = b.n * px;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const span = tMax - tMin || 1;
  for (let r = 0; r < b.n; r++) {
    for (let c = 0; c < b.n; c++) {
      const t = b.t[r * b.n + c]!;
      if (Number.isNaN(t)) continue;
      ctx.fillStyle = kleurCssVan(schaal, (t - tMin) / span);
      // rij 0 = onderkant (v0); canvas tekent van boven, dus spiegelen
      ctx.fillRect(c * px, (b.n - 1 - r) * px, px, px);
    }
  }
  if (isothermen) {
    ctx.strokeStyle = "#1c1917";
    ctx.lineWidth = 2.5;
    for (const niveau of isothermNiveaus(tMin, tMax)) {
      for (const [x1, y1, x2, y2] of isothermOpSnede(b, niveau)) {
        ctx.beginPath();
        ctx.moveTo((x1 + 0.5) * px, (b.n - 0.5 - y1) * px);
        ctx.lineTo((x2 + 0.5) * px, (b.n - 0.5 - y2) * px);
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const [h, v] = snedeAssen3d(as);
  const breedte = (b.h1 - b.h0) * MM;
  const hoogte = (b.v1 - b.v0) * MM;
  const geo = new THREE.PlaneGeometry(breedte, hoogte);
  // Opaak met alphaTest: met transparent=true tekende Chrome het vlak niet (gemeten 27-12-2026).
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, alphaTest: 0.5 });
  const mesh = new THREE.Mesh(geo, mat);
  const midden: Record<As, number> = { x: 0, y: 0, z: 0 };
  midden[h] = ((b.h0 + b.h1) / 2) * MM;
  midden[v] = ((b.v0 + b.v1) / 2) * MM;
  midden[as] = plaats * MM;
  mesh.position.set(midden.x, midden.y, midden.z);
  // PlaneGeometry ligt in het lokale xy-vlak (+x = h, +y = v, normaal +z);
  // de basis beeldt die af op de wereldassen (h, v, normaal).
  const e = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const basis = as === "z" ? [e(1, 0, 0), e(0, 1, 0), e(0, 0, 1)] : as === "y" ? [e(1, 0, 0), e(0, 0, 1), e(0, -1, 0)] : [e(0, 1, 0), e(0, 0, 1), e(1, 0, 0)];
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(basis[0]!, basis[1]!, basis[2]!));
  mesh.renderOrder = 2;
  return mesh;
}

/**
 * Kijkrichting (vanaf het midden) voor "van buiten" of "van binnen": de som van
 * de buitennormalen van de randen met die rol, met een lichte kanteling; zonder
 * bruikbare randen de vaste standaard (+x, −y, boven).
 */
function kijkrichting(detail: Detail3d, omhul: NonNullable<ReturnType<typeof omhullende>>, kant: "buiten" | "binnen"): THREE.Vector3 {
  const rol = kant === "buiten" ? detail.buitenId : detail.binnenId;
  const som = new THREE.Vector3();
  for (const r of detail.randen) {
    if (r.omgevingId !== rol) continue;
    const as = randNormaal(r);
    if (!as) continue;
    const i = ASSEN.indexOf(as);
    const plaats = r[`${as}1`];
    const midden = (omhul.min[i]! + omhul.max[i]!) / 2;
    const n = new THREE.Vector3();
    // Een vlak aan de lage kant van het detail kijkt naar −as, aan de hoge kant naar +as.
    n.setComponent(i, plaats < midden ? -1 : 1);
    som.add(n.multiplyScalar(randOppervlak(r)));
  }
  if (som.lengthSq() < 1e-12) return kant === "buiten" ? new THREE.Vector3(1, -1.3, 0.9) : new THREE.Vector3(1, 1.3, -0.6);
  som.normalize();
  // Lichte kanteling zodat ook de aangrenzende vlakken zichtbaar zijn.
  const schuin = new THREE.Vector3(0.35, -0.45, 0.3);
  if (Math.abs(som.dot(schuin.clone().normalize())) > 0.95) schuin.set(0.45, 0.35, -0.3);
  return som.add(schuin).normalize();
}

export function Viewer3d({ detail, veld, uitvoer, kleurschaal = "koudwarm", beeldRef }: Viewer3dProps) {
  const { t } = useTranslation();
  const container = useRef<HTMLDivElement | null>(null);
  const scene3d = useRef<Scene3d | null>(null);
  const [modus, setModus] = useState<Modus>("materialen");
  const [snedeAs, setSnedeAs] = useState<As | "">("");
  const [snedeFractie, setSnedeFractie] = useState(0.5);
  const [isothermen, setIsothermen] = useState(true);
  const [verberg, setVerberg] = useState(true);
  const [toonKoudste, setToonKoudste] = useState(true);

  const omhul = useMemo(() => omhullende(detail.blokken), [detail.blokken]);
  const tBereik = useMemo<[number, number]>(() => {
    const ts = detail.omgevingen.map((o) => o.t);
    if (veld) {
      const [a, b] = bereik(veld);
      return [Math.min(...ts, a), Math.max(...ts, b)];
    }
    return [Math.min(...ts), Math.max(...ts)];
  }, [detail.omgevingen, veld]);

  // Zonder veld terug naar materialen.
  useEffect(() => {
    if (!veld) setModus("materialen");
    else setModus("oppervlak");
  }, [veld]);

  // Scene opbouwen (een keer).
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.localClippingEnabled = true;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(ACHTERGROND);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
    camera.up.set(0, 0, 1);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    scene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const licht = new THREE.DirectionalLight(0xffffff, 1.4);
    licht.position.set(3, -4, 5);
    scene.add(licht);
    const inhoud = new THREE.Group();
    scene.add(inhoud);
    const render = () => renderer.render(scene, camera);
    controls.addEventListener("change", render);
    const maat = () => {
      const w = el.clientWidth || 600;
      const h = el.clientHeight || 420;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      render();
    };
    const ro = new ResizeObserver(maat);
    ro.observe(el);
    maat();
    scene3d.current = { renderer, scene, camera, controls, inhoud, render };
    if (beeldRef) beeldRef.current = () => renderer.domElement.toDataURL("image/png");
    return () => {
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      scene3d.current = null;
      if (beeldRef) beeldRef.current = null;
    };
  }, [beeldRef]);

  // Camera op het detail richten: standaard van buiten (+x, -y, boven), of van binnen.
  const omhulSleutel = omhul ? `${omhul.min.join(",")}|${omhul.max.join(",")}` : "";
  const richtCamera = useCallback(
    (kant: "buiten" | "binnen") => {
      const s = scene3d.current;
      if (!s || !omhul) return;
      const midden = new THREE.Vector3(...omhul.min.map((v, i) => ((v + omhul.max[i]!) / 2) * MM));
      const diag = Math.hypot(...omhul.max.map((v, i) => (v - omhul.min[i]!) * MM));
      const richting = kijkrichting(detail, omhul, kant);
      s.controls.target.copy(midden);
      s.camera.position.copy(midden.clone().add(richting.normalize().multiplyScalar(diag * 1.6)));
      s.camera.near = diag / 200;
      s.camera.far = diag * 20;
      s.camera.updateProjectionMatrix();
      s.controls.update();
      s.render();
    },
    [omhul, detail],
  );
  useEffect(() => richtCamera("buiten"), [omhulSleutel]); // eslint-disable-line react-hooks/exhaustive-deps

  // Inhoud opnieuw opbouwen.
  useEffect(() => {
    const s = scene3d.current;
    if (!s) return;
    const oud = s.inhoud;
    oud.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) {
        (x as THREE.MeshBasicMaterial).map?.dispose();
        x.dispose();
      }
    });
    oud.clear();
    const [tMin, tMax] = tBereik;
    let clip: THREE.Plane[] | null = null;
    let plaats = 0;
    if (snedeAs && omhul) {
      const i = ASSEN.indexOf(snedeAs);
      plaats = omhul.min[i]! + snedeFractie * (omhul.max[i]! - omhul.min[i]!);
      if (verberg) {
        // Verberg de kant waar de camera standaard staat (+x, -y, +z).
        const teken = snedeAs === "y" ? 1 : -1;
        const normaal = new THREE.Vector3();
        normaal.setComponent(i, teken);
        clip = [new THREE.Plane(normaal, -teken * plaats * MM)];
      }
    }
    if (modus === "oppervlak" && veld) oud.add(bouwOppervlak(veld, kleurschaal, tMin, tMax, clip));
    else for (const o of bouwBlokken(detail, clip)) oud.add(o);
    if (snedeAs && veld) {
      const vlak = bouwSnede(veld, snedeAs, plaats, kleurschaal, tMin, tMax, isothermen);
      if (vlak) oud.add(vlak);
    }
    if (toonKoudste && uitvoer?.tsi_min && omhul) {
      const p = uitvoer.tsi_min;
      const diag = Math.hypot(...omhul.max.map((v, i) => (v - omhul.min[i]!) * MM));
      const bol = new THREE.Mesh(new THREE.SphereGeometry(diag / 80, 16, 12), new THREE.MeshBasicMaterial({ color: 0xd946ef, depthTest: false }));
      bol.position.set(p.x * MM, p.y * MM, p.z * MM);
      bol.renderOrder = 3;
      oud.add(bol);
    }
    if (omhul) {
      const assen = new THREE.AxesHelper(Math.hypot(...omhul.max.map((v, i) => (v - omhul.min[i]!) * MM)) * 0.25);
      assen.position.set(omhul.min[0]! * MM, omhul.min[1]! * MM, omhul.min[2]! * MM);
      oud.add(assen);
    }
    s.render();
  }, [detail, veld, uitvoer, modus, snedeAs, snedeFractie, isothermen, verberg, toonKoudste, kleurschaal, tBereik, omhul]);

  const [tMin, tMax] = tBereik;
  const stappen = 6;

  return (
    <div className="space-y-2" data-testid="viewer-3d">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button size="sm" variant={modus === "materialen" ? "primary" : "secondary"} aria-pressed={modus === "materialen"} onClick={() => setModus("materialen")}>
          {t("detail3d.beeld.materialen")}
        </Button>
        <Button size="sm" variant={modus === "oppervlak" ? "primary" : "secondary"} aria-pressed={modus === "oppervlak"} disabled={!veld} onClick={() => setModus("oppervlak")}>
          {t("detail3d.beeld.oppervlak")}
        </Button>
        <span className="mx-1 h-5 border-l border-[var(--oaec-border)]" aria-hidden="true" />
        <label className="flex items-center gap-1 text-on-surface-secondary">
          {t("detail3d.beeld.snede")}
          <select
            className="rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 py-1 text-on-surface"
            value={snedeAs}
            aria-label={t("detail3d.beeld.as")}
            onChange={(e) => setSnedeAs(e.target.value as As | "")}
          >
            <option value="">–</option>
            {ASSEN.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        {snedeAs && omhul && (
          <label className="flex items-center gap-1 text-on-surface-secondary">
            <input type="range" min={0} max={1} step={0.005} value={snedeFractie} aria-label={t("detail3d.beeld.plaats")} onChange={(e) => setSnedeFractie(Number(e.target.value))} />
            <span className="tabular-nums">
              {snedeAs} = {Math.round(omhul.min[ASSEN.indexOf(snedeAs)]! + snedeFractie * (omhul.max[ASSEN.indexOf(snedeAs)]! - omhul.min[ASSEN.indexOf(snedeAs)]!))} mm
            </span>
          </label>
        )}
        {snedeAs && (
          <>
            <label className="flex items-center gap-1 text-on-surface-secondary">
              <input type="checkbox" checked={isothermen} onChange={(e) => setIsothermen(e.target.checked)} /> {t("detail3d.beeld.isothermen")}
            </label>
            <label className="flex items-center gap-1 text-on-surface-secondary">
              <input type="checkbox" checked={verberg} onChange={(e) => setVerberg(e.target.checked)} /> {t("detail3d.beeld.verborgen")}
            </label>
          </>
        )}
        <span className="mx-1 h-5 border-l border-[var(--oaec-border)]" aria-hidden="true" />
        <Button size="sm" variant="ghost" onClick={() => richtCamera("buiten")}>
          {t("detail3d.beeld.vanBuiten")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => richtCamera("binnen")}>
          {t("detail3d.beeld.vanBinnen")}
        </Button>
        <label className="flex items-center gap-1 text-on-surface-secondary">
          <input type="checkbox" checked={toonKoudste} disabled={!uitvoer?.tsi_min} onChange={(e) => setToonKoudste(e.target.checked)} /> {t("detail3d.beeld.koudstePunt")}
        </label>
      </div>
      <div ref={container} className="h-[440px] w-full overflow-hidden rounded border border-[var(--oaec-border)]" role="img" aria-label={t("detail3d.beeld.kop")} />
      <div className="flex flex-wrap items-center gap-4 text-xs text-on-surface-secondary">
        {veld && (
          <div className="flex items-center gap-2" data-testid="legenda-3d">
            <span>{t("detail3d.beeld.legenda")}</span>
            <span className="tabular-nums">{tMin.toFixed(1)}</span>
            <span
              className="h-3 w-40 rounded"
              style={{ background: `linear-gradient(to right, ${Array.from({ length: stappen + 1 }, (_, i) => kleurCssVan(kleurschaal, i / stappen)).join(", ")})` }}
            />
            <span className="tabular-nums">{tMax.toFixed(1)}</span>
            <span className="ml-2 inline-block h-3 w-3 rounded-full" style={{ background: "#d946ef" }} /> {t("detail3d.beeld.koudstePunt")}
            <span className="ml-2 inline-block h-3 w-3" style={{ background: "#d6d3d1" }} /> adiabatisch
          </div>
        )}
        <span className="text-on-surface-muted">{t("detail3d.beeld.uitleg")}</span>
      </div>
    </div>
  );
}
