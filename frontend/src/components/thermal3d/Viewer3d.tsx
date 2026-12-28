/**
 * Draaibaar 3D-beeld van het detail met three.js: blokken in materiaalkleur,
 * na een berekening de oppervlaktetemperaturen (kleurschaal), een verschuifbaar
 * snijvlak met isothermen en het koudste punt binnen met zijn temperatuur.
 * Modelassen: z omhoog (camera.up = z), maten in mm → m.
 *
 * Het detail vult het beeldvlak (camera past zich aan de venstermaat aan) bij
 * openen, na een berekening, bij "Beeld van buiten/binnen" en bij een
 * venstergrootte-wijziging. De kleurschaal heeft drie modi: hele detail,
 * binnenoppervlak (standaard na een berekening en bij "Beeld van binnen") en
 * eigen grenzen; de legenda toont altijd de werkelijke grenzen en de modus.
 */
import { type MutableRefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

import { getMaterialById, MATERIAL_CATEGORY_VISUALS } from "../../lib/materialsDatabase";
import { KLEURSCHALEN, type KleurschaalNaam, kleurCssVan, kleurVan } from "../../lib/thermal2dWeergave";
import {
  achterSnede,
  type BeeldVoorRapport,
  bemonsterSnede,
  bereik,
  isothermNiveaus,
  isothermOpSnede,
  legendaStreepjes,
  SCHAAL_MODI,
  type SchaalGrenzen,
  type SchaalModus,
  schaalGrenzen,
  snedeAssen3d,
} from "../../lib/thermal3dBeeld";
import { type Doos, hoekpunten, pasCamera } from "../../lib/thermal3dCamera";
import { ASSEN, type As, type Detail3d, omhullende, randLuchtzijde, randNormaal, randOppervlak, rekenLambda3d } from "../../lib/thermal3dModel";
import { type T3dUitvoer, type T3dVeld, VLAK_STRIDE } from "../../types/thermal3d";
import { Button } from "../ui/Button";

const ACHTERGROND = 0xf5f5f4;
const ACHTERGROND_CSS = "#f5f5f4";
const MM = 0.001;
const KLEUR_ADIABATISCH = new THREE.Color(0xd6d3d1);
const KLEUR_KOUDSTE = "#d946ef";
const KLEUR_MARKERING = 0xf59e0b;
/** Aandeel van het halve beeldvlak dat het detail mag vullen (rest is marge). */
const MARGE = 0.9;
/** Grenzen van de gemeten hoogte van het beeldvlak [px]. */
const HOOGTE_MIN = 320;
const HOOGTE_MAX = 1100;
/** Ruimte onder het beeldvlak voor legenda en kaartrand [px]. */
const HOOGTE_ONDER = 110;
const WEERGAVE_SLEUTEL = "ohs-detail-3d-beeld";

/**
 * Wat het beeld van een detail nodig heeft, los van de blokkeninvoer: het
 * IFC-scherm levert hiermee het model (punt kiezen) en het voxelrooster.
 */
export interface Viewer3dBron {
  /** Verandert als de inhoud verandert (herbouw). */
  sleutel: string;
  /** Verandert als de camera opnieuw gericht moet worden; zonder deze alleen bij een andere omhullende. */
  cameraSleutel?: string;
  /** Omhullende [mm] waar de camera op past. */
  omhul: { min: [number, number, number]; max: [number, number, number] } | null;
  /** Materialenweergave (zonder berekening), met de clipvlakken van het snijvlak. */
  bouwMaterialen: (clip: THREE.Plane[] | null) => THREE.Object3D[];
  /** Randindexen met de rol binnen (zelfde volgorde als de invoer en het veld). */
  binnenRanden: ReadonlySet<number>;
  /** Kijkrichting vanaf het midden voor "van buiten" en "van binnen". */
  kijkrichting: (kant: "buiten" | "binnen") => THREE.Vector3;
}

export interface Viewer3dProps {
  /** Blokkendetail; of geef `bron`. */
  detail?: Detail3d;
  bron?: Viewer3dBron;
  veld: T3dVeld | null;
  uitvoer: T3dUitvoer | null;
  /** Levert een functie die het beeld voor het rapport geeft. */
  beeldRef?: MutableRefObject<(() => BeeldVoorRapport | null) | null>;
  /** CSS-hoogte van het beeldvlak; zonder opgave wordt de beschikbare hoogte in het scrollvenster gemeten. */
  hoogte?: string;
  /** Klik (zonder slepen) op een kiesbaar object: punt in mm. */
  onKlik?: (punt: { x: number; y: number; z: number }, expressId: number | null) => void;
  /** Gemarkeerd punt [mm] (bevinding of gekozen punt); het beeld draait ernaartoe. */
  markering?: { x: number; y: number; z: number } | null;
  /** Kubus [mm] als draadmodel. */
  kubus?: { min: [number, number, number]; max: [number, number, number] } | null;
  /** Extra objecten bovenop de materialen- en oppervlakweergave (bijvoorbeeld het model gedempt). */
  extra?: ((clip: THREE.Plane[] | null) => THREE.Object3D[]) | null;
}

type Modus = "materialen" | "oppervlak";

interface Weergave3d {
  schaalNaam: KleurschaalNaam;
  schaalModus: SchaalModus;
  eigenMin: number;
  eigenMax: number;
}

const WEERGAVE_STANDAARD: Weergave3d = { schaalNaam: "viridis", schaalModus: "detail", eigenMin: 0, eigenMax: 20 };

function laadWeergave(): Weergave3d {
  try {
    const ruw = JSON.parse(globalThis.localStorage?.getItem(WEERGAVE_SLEUTEL) ?? "null") as Partial<Weergave3d> | null;
    if (!ruw || typeof ruw !== "object") return WEERGAVE_STANDAARD;
    // De modus wordt niet bewaard: elke sessie begint met het hele detail en gaat na een berekening naar het binnenoppervlak.
    return {
      schaalNaam: KLEURSCHALEN.includes(ruw.schaalNaam as KleurschaalNaam) ? (ruw.schaalNaam as KleurschaalNaam) : WEERGAVE_STANDAARD.schaalNaam,
      schaalModus: WEERGAVE_STANDAARD.schaalModus,
      eigenMin: Number.isFinite(ruw.eigenMin) ? (ruw.eigenMin as number) : WEERGAVE_STANDAARD.eigenMin,
      eigenMax: Number.isFinite(ruw.eigenMax) ? (ruw.eigenMax as number) : WEERGAVE_STANDAARD.eigenMax,
    };
  } catch {
    return WEERGAVE_STANDAARD;
  }
}

interface Scene3d {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  inhoud: THREE.Group;
  render: () => void;
  /** Laat de volgende venstermaat-wijziging het beeld weer passend maken (na richtCamera). */
  herstelPassing: () => void;
}

interface KoudstePunt {
  x: number;
  y: number;
  z: number;
  t: number;
  /** Ligt aan de weggesneden kant van het snijvlak. */
  verborgen: boolean;
}

/** Wat de rapportafbeelding nodig heeft, bijgehouden buiten de React-cyclus. */
interface BeeldStand {
  grenzen: SchaalGrenzen | null;
  schaalNaam: KleurschaalNaam;
  punt: KoudstePunt | null;
  bijschrift: string;
  legendaKop: string;
  koudsteLabel: string;
}

function materiaalKleur(materiaalId: string): string {
  const m = getMaterialById(materiaalId);
  return m ? MATERIAL_CATEGORY_VISUALS[m.category].color : "#9ca3af";
}

const graden = (v: number) => `${v.toFixed(1)} °C`;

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

/** Schaalkleur (sRGB, 0..255) als lineaire vertexkleur; three.js leest vertexkleuren in de werkruimte (lineair). */
function lineaireKleur(rgb: number[]): [number, number, number] {
  const k = new THREE.Color(rgb[0]! / 255, rgb[1]! / 255, rgb[2]! / 255).convertSRGBToLinear();
  return [k.r, k.g, k.b];
}

/** Omtrekvlakjes met oppervlaktetemperatuur als kleur; adiabatische vlakjes grijs. Buiten de schaal krijgt de eindkleur. */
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
    // Zonder omzetting naar lineair kwam het koudste viridis-paars (#440154) als #8d0d9b op het scherm,
    // lichter dan in de legenda (gemeten 28-12-2026).
    const rgb = rand < 0 ? [KLEUR_ADIABATISCH.r, KLEUR_ADIABATISCH.g, KLEUR_ADIABATISCH.b] : lineaireKleur(kleurVan(schaal, (t - tMin) / span));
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

/** Snijvlak als textuur: kleurenkaart (schaalgrenzen) plus isothermen (over het hele veld). */
function bouwSnede(veld: T3dVeld, as: As, plaats: number, schaal: KleurschaalNaam, tMin: number, tMax: number, isothermen: [number, number] | null): THREE.Object3D | null {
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
    for (const niveau of isothermNiveaus(isothermen[0], isothermen[1])) {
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
 * de normalen naar de luchtzijde van de randen met die rol (gewogen met hun
 * oppervlak), met een lichte kanteling opzij en omhoog die nooit zo ver gaat dat
 * de camera achter een van die vlakken komt; zonder bruikbare randen de vaste
 * standaard. De luchtzijde volgt uit de blokken: bij een binnenhoek ligt het
 * binnenvlak aan de lage kant van het detail maar kijkt het naar de hoge kant
 * (gemeten 28-12-2026: de oude regel "lage kant = −as" gaf voor het hoekvoorbeeld
 * een beeld van buiten, en een vaste kanteling zette de camera bij een laag
 * hoekdetail achter gevel B).
 */
function kijkrichting(detail: Detail3d, omhul: NonNullable<ReturnType<typeof omhullende>>, kant: "buiten" | "binnen"): THREE.Vector3 {
  const rol = kant === "buiten" ? detail.buitenId : detail.binnenId;
  const som = new THREE.Vector3();
  const normalen: THREE.Vector3[] = [];
  for (const r of detail.randen) {
    if (r.omgevingId !== rol) continue;
    const as = randNormaal(r);
    if (!as) continue;
    const i = ASSEN.indexOf(as);
    let zijde: number = randLuchtzijde(detail, r);
    if (zijde === 0) {
      // Niet te bepalen uit de blokken: terugval op de ligging in het detail.
      const plaats = r[`${as}1`];
      zijde = plaats < (omhul.min[i]! + omhul.max[i]!) / 2 ? -1 : 1;
    }
    const n = new THREE.Vector3();
    n.setComponent(i, zijde);
    normalen.push(n.clone());
    som.add(n.multiplyScalar(randOppervlak(r)));
  }
  if (som.lengthSq() < 1e-12) return kant === "buiten" ? new THREE.Vector3(1, -1.3, 0.9) : new THREE.Vector3(1, 1.3, -0.6);
  som.normalize();
  // Kanteling: horizontaal opzij en iets omhoog (bij een vrijwel verticale kijkrichting opzij in y),
  // gehalveerd tot elk vlak met deze rol van voren gezien wordt.
  const op = new THREE.Vector3(0, 0, 1);
  const opzij = new THREE.Vector3().crossVectors(op, som);
  if (opzij.lengthSq() < 1e-6) opzij.set(1, 0, 0);
  opzij.normalize();
  const omhoog = Math.abs(som.z) > 0.9 ? new THREE.Vector3(0, 1, 0) : op;
  for (let f = 1; f >= 0.2; f /= 2) {
    const r = som.clone().addScaledVector(opzij, 0.45 * f).addScaledVector(omhoog, 0.3 * f).normalize();
    if (normalen.every((n) => r.dot(n) > 0.08)) return r;
  }
  return som;
}

/** Dichtstbijzijnde voorouder die scrolt (overflow-y auto of scroll); null als dat het venster is. */
function scrollOuder(el: HTMLElement): HTMLElement | null {
  let p: HTMLElement | null = el.parentElement;
  while (p && !/(auto|scroll)/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
  return p;
}

/** Omhullende in meters, voor de camera. */
function doosVan(omhul: NonNullable<ReturnType<typeof omhullende>>): Doos {
  return { min: omhul.min.map((v) => v * MM) as Doos["min"], max: omhul.max.map((v) => v * MM) as Doos["max"] };
}

/** Beeldpositie (px, vanaf linksboven) van een modelpunt in mm; null achter de camera. */
function naarBeeld(camera: THREE.Camera, p: { x: number; y: number; z: number }, breedte: number, hoogte: number): { x: number; y: number } | null {
  const v = new THREE.Vector3(p.x * MM, p.y * MM, p.z * MM).project(camera);
  if (v.z > 1 || v.z < -1) return null;
  return { x: ((v.x + 1) / 2) * breedte, y: ((1 - v.y) / 2) * hoogte };
}

/**
 * Richting van de clipnormaal voor een snijvlak langs as `i` op `plaats` [mm]: de kant
 * waar de camera staat wordt weggesneden, zodat het snijvlak altijd van voren te zien is
 * (gemeten 28-12-2026: met een vast teken keek je na "Beeld van binnen" tegen de achterkant).
 */
function tekenVoor(camera: THREE.Camera, i: number, plaats: number): 1 | -1 {
  return camera.position.getComponent(i) > plaats * MM ? -1 : 1;
}

/** Tekent de legenda (balk, streepjes, kop) op een 2D-canvas; `s` is de schaalfactor (device pixels). */
function tekenLegenda(ctx: CanvasRenderingContext2D, stand: BeeldStand, x0: number, y0: number, breedte: number, s: number, tweedeRegel: boolean) {
  const g = stand.grenzen;
  if (!g) return;
  ctx.font = `${12 * s}px sans-serif`;
  ctx.fillStyle = "#1c1917";
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.fillText(stand.legendaKop, x0, y0);
  const balkY = y0 + 18 * s;
  const balkH = 10 * s;
  const grad = ctx.createLinearGradient(x0, 0, x0 + breedte, 0);
  for (let i = 0; i <= 10; i++) grad.addColorStop(i / 10, kleurCssVan(stand.schaalNaam, i / 10));
  ctx.fillStyle = grad;
  ctx.fillRect(x0, balkY, breedte, balkH);
  ctx.strokeStyle = "#78716c";
  ctx.lineWidth = s;
  ctx.strokeRect(x0, balkY, breedte, balkH);
  ctx.fillStyle = "#1c1917";
  ctx.font = `${11 * s}px sans-serif`;
  const streepjes = legendaStreepjes(g.min, g.max, 5);
  streepjes.forEach((v, i) => {
    const x = x0 + (breedte * i) / Math.max(1, streepjes.length - 1);
    ctx.beginPath();
    ctx.moveTo(x, balkY + balkH);
    ctx.lineTo(x, balkY + balkH + 4 * s);
    ctx.stroke();
    ctx.textAlign = i === 0 ? "left" : i === streepjes.length - 1 ? "right" : "center";
    ctx.fillText(v.toFixed(1), x, balkY + balkH + 6 * s);
  });
  if (stand.punt) {
    // Naast de balk; past de tekst daar niet (smalle uitsnede, lang label), dan op een tweede regel.
    const px = tweedeRegel ? x0 + 6 * s : x0 + breedte + 24 * s;
    const py = tweedeRegel ? balkY + balkH + 28 * s : balkY + balkH / 2;
    ctx.fillStyle = KLEUR_KOUDSTE;
    ctx.globalAlpha = stand.punt.verborgen ? 0.4 : 1;
    ctx.beginPath();
    ctx.arc(px, py, 5 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#1c1917";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(stand.koudsteLabel, px + 10 * s, py);
  }
}

/** Bron uit een blokkendetail (het oorspronkelijke scherm). */
function bronVanDetail(detail: Detail3d): Viewer3dBron {
  const omhul = omhullende(detail.blokken);
  return {
    sleutel: JSON.stringify([detail.blokken, detail.randen.map((r) => [r.omgevingId, r.x1, r.y1, r.z1, r.x2, r.y2, r.z2]), detail.binnenId, detail.buitenId]),
    omhul,
    bouwMaterialen: (clip) => bouwBlokken(detail, clip),
    binnenRanden: new Set(detail.randen.map((r, i) => (r.omgevingId === detail.binnenId ? i : -1)).filter((i) => i >= 0)),
    kijkrichting: (kant) => (omhul ? kijkrichting(detail, omhul, kant) : kant === "buiten" ? new THREE.Vector3(1, -1.3, 0.9) : new THREE.Vector3(1, 1.3, -0.6)),
  };
}

const LEEG_BRON: Viewer3dBron = {
  sleutel: "leeg",
  omhul: null,
  bouwMaterialen: () => [],
  binnenRanden: new Set(),
  kijkrichting: () => new THREE.Vector3(1, -1.3, 0.9),
};

export function Viewer3d({ detail, bron: bronProp, veld, uitvoer, beeldRef, hoogte, onKlik, markering, kubus, extra }: Viewer3dProps) {
  const { t } = useTranslation();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bron = useMemo<Viewer3dBron>(() => bronProp ?? (detail ? bronVanDetail(detail) : LEEG_BRON), [bronProp, detail]);
  const onKlikRef = useRef(onKlik);
  onKlikRef.current = onKlik;
  const container = useRef<HTMLDivElement | null>(null);
  const kader = useRef<HTMLDivElement | null>(null);
  const [hoogtePx, setHoogtePx] = useState<number>(HOOGTE_MIN);
  const label = useRef<HTMLDivElement | null>(null);
  const scene3d = useRef<Scene3d | null>(null);
  const naRender = useRef<(() => void) | null>(null);
  const stand = useRef<BeeldStand>({ grenzen: null, schaalNaam: "viridis", punt: null, bijschrift: "", legendaKop: "", koudsteLabel: "" });
  const [modus, setModus] = useState<Modus>("materialen");
  const [snedeAs, setSnedeAs] = useState<As | "">("");
  const [snedeFractie, setSnedeFractie] = useState(0.5);
  const [isothermen, setIsothermen] = useState(true);
  const [verberg, setVerberg] = useState(true);
  const [toonKoudste, setToonKoudste] = useState(true);
  const [weergave, setWeergave] = useState<Weergave3d>(laadWeergave);
  /** Tekst in de velden voor eigen grenzen; apart van de getalwaarde zodat "-" en een leeg veld te typen zijn. */
  const [eigenTekst, setEigenTekst] = useState(() => ({ eigenMin: String(weergave.eigenMin), eigenMax: String(weergave.eigenMax) }));
  /** Richting van de clipnormaal van het snijvlak; volgt de camera (zie tekenVoor). */
  const [kijkTeken, setKijkTeken] = useState<1 | -1>(-1);

  // Hoogte van het beeldvlak: wat er in het scrollvenster onder de bovenkant van het kader over is,
  // min de legenda; zo past het beeld bij elke schermhoogte zonder scrollen (ondergrens 340 px).
  useLayoutEffect(() => {
    if (hoogte) return;
    const meet = () => {
      const el = kader.current;
      if (!el) return;
      const scroller = scrollOuder(el);
      const top = el.getBoundingClientRect().top;
      const beschikbaar = scroller ? scroller.clientHeight - (top - scroller.getBoundingClientRect().top + scroller.scrollTop) : window.innerHeight - (top + window.scrollY);
      setHoogtePx(Math.max(HOOGTE_MIN, Math.min(HOOGTE_MAX, Math.floor(beschikbaar - HOOGTE_ONDER))));
    };
    meet();
    window.addEventListener("resize", meet);
    // Ook opnieuw meten als de inhoud van het scrollvenster van hoogte verandert (voorbeeldmaten
    // openklappen, extra knoppenregel): dan verschuift de bovenkant van het kader.
    const el = kader.current;
    const inhoud = (el ? scrollOuder(el)?.firstElementChild : null) ?? document.body;
    const ro = new ResizeObserver(() => meet());
    ro.observe(inhoud);
    return () => {
      window.removeEventListener("resize", meet);
      ro.disconnect();
    };
  }, [hoogte]);

  useEffect(() => {
    try {
      const { schaalModus: _m, ...bewaard } = weergave;
      globalThis.localStorage?.setItem(WEERGAVE_SLEUTEL, JSON.stringify(bewaard));
    } catch {
      /* geen opslag beschikbaar */
    }
  }, [weergave]);

  const omhul = bron.omhul;
  const omhulRef = useRef(omhul);
  omhulRef.current = omhul;
  /** Indexen van de randen met de rol binnen (zelfde volgorde als de invoer en het veld). */
  const binnenRanden = bron.binnenRanden;
  const veldBereik = useMemo<[number, number] | null>(() => (veld ? bereik(veld) : null), [veld]);
  const grenzen = useMemo<SchaalGrenzen | null>(() => {
    if (!veld) return null;
    const g = schaalGrenzen(veld, binnenRanden, weergave.schaalModus, { min: weergave.eigenMin, max: weergave.eigenMax });
    // De kleurenkaart toont vlakmiddens; het koudste punt is een hoekpunt van een vlak (lineair
    // binnen de cel) en ligt lager. De schaal begint daar, zodat legenda en koudste punt kloppen.
    const koudste = uitvoer?.tsi_min?.t;
    if (g.bron === "binnen" && koudste !== undefined && Number.isFinite(koudste) && koudste < g.min) return { ...g, min: koudste };
    return g;
  }, [veld, binnenRanden, weergave.schaalModus, weergave.eigenMin, weergave.eigenMax, uitvoer]);

  /** Snijvlak: as, plaats [mm] en de richting van de clipnormaal (verbergt de kant waar de camera staat). */
  const snede = useMemo(() => {
    if (!snedeAs || !omhul) return null;
    const i = ASSEN.indexOf(snedeAs);
    const plaats = omhul.min[i]! + snedeFractie * (omhul.max[i]! - omhul.min[i]!);
    const cam = scene3d.current?.camera;
    const teken: 1 | -1 = cam ? tekenVoor(cam, i, plaats) : kijkTeken;
    return { as: snedeAs, i, plaats, teken };
  }, [snedeAs, snedeFractie, omhul, kijkTeken]);
  /** De temperatuurlegenda hoort alleen bij een beeld met temperaturen: oppervlak, of materialen met een snijvlak. */
  const legendaZichtbaar = veld !== null && grenzen !== null && (modus === "oppervlak" || snede !== null);
  /** Koudste punt binnen, met de vlag of het achter het snijvlak ligt (dan gedempt getoond). */
  const punt = useMemo<KoudstePunt | null>(() => {
    if (!toonKoudste || !uitvoer?.tsi_min) return null;
    const p = uitvoer.tsi_min;
    const verborgen = snede !== null && verberg && achterSnede(p, snede.as, snede.plaats, snede.teken);
    return { x: p.x, y: p.y, z: p.z, t: p.t, verborgen };
  }, [toonKoudste, uitvoer, snede, verberg]);

  const kiesSchaalModus = useCallback((m: SchaalModus) => setWeergave((w) => ({ ...w, schaalModus: m })), []);
  /** De presets zetten de modus, behalve als de gebruiker eigen grenzen heeft gekozen. */
  const presetSchaal = useCallback((m: SchaalModus) => setWeergave((w) => (w.schaalModus === "eigen" ? w : { ...w, schaalModus: m })), []);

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
    const render = () => {
      renderer.render(scene, camera);
      naRender.current?.();
    };
    controls.addEventListener("change", render);
    // Heeft de gebruiker gedraaid, verschoven of gezoomd, dan blijft dat beeld staan bij een
    // venstermaat-wijziging (alleen de beeldverhouding volgt); anders blijft het detail passend.
    const bewoog = { v: false };
    controls.addEventListener("start", () => {
      bewoog.v = true;
    });
    const maat = () => {
      const w = el.clientWidth || 600;
      const h = el.clientHeight || 420;
      // Met CSS-maat: zonder die maat is het canvas bij schermschaling (dpr 1,25 of 1,5) groter dan het kader.
      renderer.setSize(w, h, true);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      const o = omhulRef.current;
      if (o && !bewoog.v) {
        const richting = camera.position.clone().sub(controls.target);
        pasCamera(camera, doosVan(o), richting, MARGE);
        controls.update();
      }
      render();
    };
    const ro = new ResizeObserver(maat);
    ro.observe(el);
    maat();
    // Klik zonder slepen: straal door de kiesbare objecten, punt terug in mm.
    const start = { x: 0, y: 0, tijd: 0 };
    const dom = renderer.domElement;
    const neer = (e: PointerEvent) => {
      start.x = e.clientX;
      start.y = e.clientY;
      start.tijd = performance.now();
    };
    const op = (e: PointerEvent) => {
      if (!onKlikRef.current || e.button !== 0) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4 || performance.now() - start.tijd > 600) return;
      const r = dom.getBoundingClientRect();
      const nd = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const straal = new THREE.Raycaster();
      straal.setFromCamera(nd, camera);
      const kiesbaar: THREE.Object3D[] = [];
      inhoud.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && o.userData.kiesbaar) kiesbaar.push(o);
      });
      const treffers = straal.intersectObjects(kiesbaar, false);
      // Het eerste treffer dat niet door een clipvlak is weggesneden.
      const tref = treffers.find((h) => {
        const m = (h.object as THREE.Mesh).material as THREE.Material & { clippingPlanes?: THREE.Plane[] | null };
        return !(m.clippingPlanes ?? []).some((pl) => pl.distanceToPoint(h.point) < 0);
      });
      if (!tref) return;
      const id = tref.object.userData.expressId;
      onKlikRef.current({ x: tref.point.x / MM, y: tref.point.y / MM, z: tref.point.z / MM }, typeof id === "number" ? id : null);
    };
    dom.addEventListener("pointerdown", neer);
    dom.addEventListener("pointerup", op);
    scene3d.current = {
      renderer,
      scene,
      camera,
      controls,
      inhoud,
      render,
      herstelPassing: () => {
        bewoog.v = false;
      },
    };
    return () => {
      dom.removeEventListener("pointerdown", neer);
      dom.removeEventListener("pointerup", op);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      scene3d.current = null;
    };
  }, []);

  // Rapportafbeelding: het beeld met het temperatuurlabel en de legenda eronder.
  useEffect(() => {
    if (!beeldRef) return;
    beeldRef.current = () => {
      const s = scene3d.current;
      if (!s) return null;
      s.render();
      const src = s.renderer.domElement;
      const vol = { W: src.width, H: src.height };
      // Uitsnede rond het detail (het scherm is breed, het rapport 150 mm): de geprojecteerde
      // omhullende met 8 % marge, minstens 1,2× zo breed als hoog, binnen het beeld.
      let x0 = 0;
      let y0 = 0;
      let W = vol.W;
      let H = vol.H;
      const o = omhulRef.current;
      if (o) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const h of hoekpunten(doosVan(o))) {
          const q = naarBeeld(s.camera, { x: h.x / MM, y: h.y / MM, z: h.z / MM }, vol.W, vol.H);
          if (!q) continue;
          minX = Math.min(minX, q.x);
          maxX = Math.max(maxX, q.x);
          minY = Math.min(minY, q.y);
          maxY = Math.max(maxY, q.y);
        }
        if (Number.isFinite(minX) && maxX > minX && maxY > minY) {
          const marge = 0.08 * Math.max(maxX - minX, maxY - minY);
          let bh = maxY - minY + 2 * marge;
          let bw = Math.max(maxX - minX + 2 * marge, 1.2 * bh);
          bw = Math.min(bw, vol.W);
          bh = Math.min(bh, vol.H);
          x0 = Math.round(Math.min(Math.max(0, (minX + maxX) / 2 - bw / 2), vol.W - bw));
          y0 = Math.round(Math.min(Math.max(0, (minY + maxY) / 2 - bh / 2), vol.H - bh));
          W = Math.round(bw);
          H = Math.round(bh);
        }
      }
      // Tekstgrootte: minstens de pixelverhouding, en groter naarmate de uitsnede breder is,
      // zodat label en legenda op 150 mm rapportbreedte leesbaar blijven.
      const schaal = Math.max(vol.W / Math.max(1, src.clientWidth || vol.W), W / 700);
      const st = stand.current;
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      // Legenda: balk links, koudste punt ernaast; past dat niet binnen de uitsnede, dan op een tweede regel.
      const balkB = Math.min(W * 0.45, 320 * schaal);
      ctx.font = `${11 * schaal}px sans-serif`;
      const koudsteB = st.punt ? ctx.measureText(st.koudsteLabel).width + 34 * schaal : 0;
      const tweedeRegel = st.punt !== null && 12 * schaal + balkB + koudsteB > W - 12 * schaal;
      const LEG = st.grenzen ? Math.round((tweedeRegel ? 78 : 56) * schaal) : 0;
      c.height = H + LEG;
      ctx.fillStyle = ACHTERGROND_CSS;
      ctx.fillRect(0, 0, W, H + LEG);
      ctx.drawImage(src, x0, y0, W, H, 0, 0, W, H);
      if (st.punt) {
        const pv = naarBeeld(s.camera, st.punt, vol.W, vol.H);
        const p = pv ? { x: pv.x - x0, y: pv.y - y0 } : null;
        if (p) {
          const tekst = st.koudsteLabel;
          ctx.font = `bold ${12 * schaal}px sans-serif`;
          const b = ctx.measureText(tekst).width + 10 * schaal;
          const hh = 18 * schaal;
          // Binnen de uitsnede houden, ook als het punt zelf buiten beeld ligt.
          const x = Math.max(2, Math.min(W - b - 2, p.x + 10 * schaal));
          const y = Math.max(2, Math.min(H - hh - 2, p.y - hh - 8 * schaal));
          ctx.globalAlpha = st.punt.verborgen ? 0.6 : 0.92;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(x, y, b, hh);
          ctx.strokeStyle = KLEUR_KOUDSTE;
          ctx.lineWidth = schaal;
          ctx.strokeRect(x, y, b, hh);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(x, y + hh);
          ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.fillStyle = "#1c1917";
          ctx.textBaseline = "middle";
          ctx.textAlign = "left";
          ctx.fillText(tekst, x + 5 * schaal, y + hh / 2);
        }
      }
      if (LEG) tekenLegenda(ctx, st, 12 * schaal, H + 6 * schaal, balkB, schaal, tweedeRegel);
      return { dataUrl: c.toDataURL("image/png"), bijschrift: st.bijschrift };
    };
    return () => {
      beeldRef.current = null;
    };
  }, [beeldRef]);

  // Camera op het detail richten en het beeldvlak laten vullen: van buiten of van binnen.
  const omhulSleutel = omhul ? `${omhul.min.join(",")}|${omhul.max.join(",")}` : "";
  const richtCamera = useCallback(
    (kant: "buiten" | "binnen") => {
      const s = scene3d.current;
      if (!s || !omhul) return;
      s.herstelPassing();
      const { midden } = pasCamera(s.camera, doosVan(omhul), bron.kijkrichting(kant), MARGE);
      s.controls.target.copy(midden);
      s.controls.update();
      s.render();
    },
    [omhul, bron],
  );
  // Bij openen of een ander detail: van buiten.
  useEffect(() => richtCamera("buiten"), [omhulSleutel, bron.cameraSleutel ?? ""]); // eslint-disable-line react-hooks/exhaustive-deps
  // Markering: het beeld schuift zo dat het punt in het midden staat (afstand blijft).
  const markeringSleutel = markering ? `${markering.x},${markering.y},${markering.z}` : "";
  useEffect(() => {
    const s = scene3d.current;
    if (!s || !markering) return;
    const doel = new THREE.Vector3(markering.x * MM, markering.y * MM, markering.z * MM);
    const verschil = doel.clone().sub(s.controls.target);
    s.camera.position.add(verschil);
    s.controls.target.copy(doel);
    s.controls.update();
    s.render();
  }, [markeringSleutel]); // eslint-disable-line react-hooks/exhaustive-deps
  // Na een berekening: oppervlaktetemperaturen, van binnen, schaal op het binnenoppervlak.
  useEffect(() => {
    if (!veld) {
      setModus("materialen");
      return;
    }
    setModus("oppervlak");
    presetSchaal("binnen");
    richtCamera("binnen");
    // Op een laag scherm staat het beeld deels onder de vouw: breng het in beeld, alleen als dat nodig is,
    // en onder de plakkende paginakop (die zou het beeld anders afdekken).
    const el = kader.current;
    if (el) {
      const scroller = scrollOuder(el);
      const kop = scroller?.querySelector("header");
      const bovenrand = (kop ? kop.getBoundingClientRect().bottom : (scroller?.getBoundingClientRect().top ?? 0)) + 8;
      const r = el.getBoundingClientRect();
      const onder = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
      if (r.top < bovenrand || r.bottom > onder) (scroller ?? window).scrollBy({ top: r.top - bovenrand, behavior: "smooth" });
    }
  }, [veld]); // eslint-disable-line react-hooks/exhaustive-deps

  const vanKant = (kant: "buiten" | "binnen") => {
    presetSchaal(kant === "binnen" ? "binnen" : "detail");
    richtCamera(kant);
  };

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
    const tMin = grenzen?.min ?? 0;
    const tMax = grenzen?.max ?? 1;
    const schaalNaam = weergave.schaalNaam;
    let clip: THREE.Plane[] | null = null;
    if (snede && verberg) {
      const normaal = new THREE.Vector3();
      normaal.setComponent(snede.i, snede.teken);
      clip = [new THREE.Plane(normaal, -snede.teken * snede.plaats * MM)];
    }
    if (modus === "oppervlak" && veld) oud.add(bouwOppervlak(veld, schaalNaam, tMin, tMax, clip));
    else for (const o of bron.bouwMaterialen(clip)) oud.add(o);
    if (extra) for (const o of extra(clip)) oud.add(o);
    if (kubus) {
      const geo = new THREE.BoxGeometry((kubus.max[0] - kubus.min[0]) * MM, (kubus.max[1] - kubus.min[1]) * MM, (kubus.max[2] - kubus.min[2]) * MM);
      const lijnen = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x1d4ed8 }));
      lijnen.position.set(((kubus.min[0] + kubus.max[0]) / 2) * MM, ((kubus.min[1] + kubus.max[1]) / 2) * MM, ((kubus.min[2] + kubus.max[2]) / 2) * MM);
      lijnen.renderOrder = 4;
      geo.dispose();
      oud.add(lijnen);
    }
    if (markering) {
      const maat = omhul ? Math.hypot(...omhul.max.map((v, i) => (v - omhul.min[i]!) * MM)) / 60 : 0.03;
      const bol = new THREE.Mesh(new THREE.SphereGeometry(maat, 16, 12), new THREE.MeshBasicMaterial({ color: KLEUR_MARKERING, depthTest: false, transparent: true, opacity: 0.9 }));
      bol.position.set(markering.x * MM, markering.y * MM, markering.z * MM);
      bol.renderOrder = 5;
      oud.add(bol);
    }
    if (snede && veld) {
      const vlak = bouwSnede(veld, snede.as, snede.plaats, schaalNaam, tMin, tMax, isothermen ? veldBereik : null);
      if (vlak) oud.add(vlak);
    }
    if (punt && omhul) {
      const { verborgen } = punt;
      const p = punt;
      const diag = Math.hypot(...omhul.max.map((v, i) => (v - omhul.min[i]!) * MM));
      // Zichtbaar: vol en altijd bovenop. Achter de snede: gedempt, zodat het niet los in de lucht lijkt te zweven.
      const mat = new THREE.MeshBasicMaterial({ color: KLEUR_KOUDSTE, depthTest: false, transparent: verborgen, opacity: verborgen ? 0.35 : 1 });
      const bol = new THREE.Mesh(new THREE.SphereGeometry(diag / (verborgen ? 110 : 80), 16, 12), mat);
      bol.position.set(p.x * MM, p.y * MM, p.z * MM);
      bol.renderOrder = 3;
      oud.add(bol);
    }
    if (omhul) {
      const assen = new THREE.AxesHelper(Math.hypot(...omhul.max.map((v, i) => (v - omhul.min[i]!) * MM)) * 0.25);
      assen.position.set(omhul.min[0]! * MM, omhul.min[1]! * MM, omhul.min[2]! * MM);
      oud.add(assen);
    }
    // Stand voor label en rapport.
    const modusLabel = grenzen ? t(`detail3d.beeld.schaalModus.${grenzen.bron}`) : "";
    const koudsteLabel = punt ? `${t("detail3d.beeld.koudstePunt")} ${graden(punt.t)}${punt.verborgen ? ` (${t("detail3d.beeld.koudsteVerborgen")})` : ""}` : "";
    const legendaKop = grenzen ? `${t("detail3d.beeld.legenda")} — ${modusLabel}: ${graden(grenzen.min)} … ${graden(grenzen.max)}${punt && grenzen.bron === "binnen" ? ` (${t("detail3d.beeld.hoekpunt")})` : ""}` : "";
    stand.current = {
      grenzen: legendaZichtbaar ? grenzen : null,
      schaalNaam,
      punt,
      legendaKop,
      koudsteLabel,
      bijschrift: legendaZichtbaar && grenzen ? `${legendaKop}; ${t(`detail2d.weergave.schaal.${schaalNaam}`)}. ${t("detail3d.beeld.buitenBereik")}${punt ? ` ${koudsteLabel}.` : ""}` : "",
    };
    // Na elke render: clipkant van het snijvlak aan de camera aanpassen en het label van het koudste punt verplaatsen.
    naRender.current = () => {
      const el = label.current;
      const sc = scene3d.current;
      if (!el || !sc) return;
      if (snede) {
        const tk = tekenVoor(sc.camera, snede.i, snede.plaats);
        if (tk !== snede.teken) setKijkTeken(tk);
      }
      if (!punt) {
        el.style.display = "none";
        return;
      }
      const dom = sc.renderer.domElement;
      const p = naarBeeld(sc.camera, punt, dom.clientWidth, dom.clientHeight);
      if (!p) {
        el.style.display = "none";
        return;
      }
      el.style.display = "block";
      el.style.left = `${Math.round(p.x) + 10}px`;
      el.style.top = `${Math.round(p.y) - 26}px`;
    };
    s.render();
  }, [bron, extra, kubus, markeringSleutel, veld, modus, snede, isothermen, verberg, punt, weergave.schaalNaam, grenzen, legendaZichtbaar, veldBereik, omhul, t]); // eslint-disable-line react-hooks/exhaustive-deps

  const streepjes = grenzen ? legendaStreepjes(grenzen.min, grenzen.max, 5) : [];
  const stappen = 10;
  const eigenVeld = (sleutel: "eigenMin" | "eigenMax") => (
    <input
      type="number"
      step={0.5}
      className="w-16 rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-1 py-0.5 text-on-surface tabular-nums"
      value={eigenTekst[sleutel]}
      aria-label={t(`detail3d.beeld.${sleutel}`)}
      onChange={(e) => {
        const tekst = e.target.value;
        setEigenTekst((o) => ({ ...o, [sleutel]: tekst }));
        const v = Number(tekst);
        if (tekst.trim() !== "" && Number.isFinite(v)) setWeergave((w) => ({ ...w, [sleutel]: v }));
      }}
      onBlur={() => setEigenTekst((o) => ({ ...o, [sleutel]: String(weergave[sleutel]) }))}
    />
  );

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
        <Button size="sm" variant="ghost" onClick={() => vanKant("buiten")}>
          {t("detail3d.beeld.vanBuiten")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => vanKant("binnen")}>
          {t("detail3d.beeld.vanBinnen")}
        </Button>
        <label className="flex items-center gap-1 text-on-surface-secondary">
          <input type="checkbox" checked={toonKoudste} disabled={!uitvoer?.tsi_min} onChange={(e) => setToonKoudste(e.target.checked)} /> {t("detail3d.beeld.koudstePunt")}
        </label>
      </div>
      <div ref={kader} className="relative w-full overflow-hidden rounded border border-[var(--oaec-border)]" style={{ height: hoogte ?? `${hoogtePx}px` }} data-testid="beeldvlak">
        <div ref={container} className="h-full w-full" role="img" aria-label={t("detail3d.beeld.kop")} />
        <div
          ref={label}
          data-testid="koudste-label"
          className={`pointer-events-none absolute whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-medium tabular-nums shadow ${punt?.verborgen ? "border-fuchsia-300 bg-white/70 text-stone-500" : "border-fuchsia-500 bg-white/95 text-stone-900"}`}
          style={{ display: "none" }}
        >
          {punt ? `${graden(punt.t)}${punt.verborgen ? ` · ${t("detail3d.beeld.koudsteVerborgen")}` : ""}` : ""}
        </div>
      </div>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2 text-xs text-on-surface-secondary">
        {legendaZichtbaar && grenzen && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="legenda-3d">
            <label className="flex items-center gap-1">
              {t("detail3d.beeld.legenda")}
              <select
                className="rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 py-1 text-on-surface"
                value={weergave.schaalModus}
                aria-label={t("detail3d.beeld.schaalKeuze")}
                onChange={(e) => kiesSchaalModus(e.target.value as SchaalModus)}
              >
                {SCHAAL_MODI.map((m) => (
                  <option key={m} value={m}>
                    {t(`detail3d.beeld.schaalModus.${m}`)}
                  </option>
                ))}
              </select>
            </label>
            {weergave.schaalModus === "eigen" && (
              <span className="flex items-center gap-1 tabular-nums">
                {eigenVeld("eigenMin")} … {eigenVeld("eigenMax")} °C
              </span>
            )}
            <select
              className="rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 py-1 text-on-surface"
              value={weergave.schaalNaam}
              aria-label={t("detail3d.beeld.schaalNaam")}
              onChange={(e) => setWeergave((w) => ({ ...w, schaalNaam: e.target.value as KleurschaalNaam }))}
            >
              {KLEURSCHALEN.map((k) => (
                <option key={k} value={k}>
                  {t(`detail2d.weergave.schaal.${k}`)}
                </option>
              ))}
            </select>
            <span className="flex flex-col" data-testid="legenda-balk">
              <span
                className="h-3 w-56 rounded-sm border border-[var(--oaec-border)]"
                style={{ background: `linear-gradient(to right, ${Array.from({ length: stappen + 1 }, (_, i) => kleurCssVan(weergave.schaalNaam, i / stappen)).join(", ")})` }}
              />
              <span className="flex w-56 justify-between tabular-nums text-[10px] leading-tight">
                {streepjes.map((v, i) => (
                  <span key={i}>{v.toFixed(1)}</span>
                ))}
              </span>
            </span>
            <span className="font-medium text-on-surface tabular-nums" data-testid="legenda-grenzen">
              {t(`detail3d.beeld.schaalModus.${grenzen.bron}`)}: {graden(grenzen.min)} … {graden(grenzen.max)}
            </span>
            {grenzen.bron !== grenzen.modus && <span className="text-amber-600">{t(`detail3d.beeld.schaalTerugval.${grenzen.modus}`)}</span>}
            {grenzen.bron !== "detail" && <span className="text-on-surface-muted">{t("detail3d.beeld.buitenBereik")}</span>}
            {punt && grenzen.bron === "binnen" && (
              <span className="text-on-surface-muted" data-testid="legenda-hoekpunt">
                {t("detail3d.beeld.hoekpunt")}.
              </span>
            )}
            <span className="flex items-center gap-1">
              <span className="inline-block h-3 w-3 rounded-full" style={{ background: KLEUR_KOUDSTE, opacity: punt?.verborgen ? 0.4 : 1 }} />
              {punt ? `${t("detail3d.beeld.koudstePunt")} ${graden(punt.t)}` : t("detail3d.beeld.koudstePunt")}
              {punt?.verborgen && <span className="text-on-surface-muted">({t("detail3d.beeld.koudsteVerborgen")})</span>}
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-3 w-3" style={{ background: "#d6d3d1" }} /> {t("detail3d.beeld.adiabatisch")}
            </span>
          </div>
        )}
        <span className="text-on-surface-muted">{t("detail3d.beeld.uitleg")}</span>
      </div>
    </div>
  );
}
