/**
 * Van een geopend web-ifc-model naar de invoer van het IFC-pad van de 3D-kern:
 * elementen die de kubus raken (driehoeken in mm, z omhoog), lagensets met
 * richting uit IfcMaterialLayerSetUsage, materialen, ruimten, gevulde openingen
 * en Qto-volumes. Omgevingsvrij: werkt in de browser en in node.
 *
 * Assenstelsel: web-ifc levert meters, Y omhoog, met wereld = (x, z, -y) van
 * het IFC (skill ifc-werkwijze). Hier terug naar het IFC-stelsel in mm:
 * (x, y, z)_ifc = (x, -z, y)_webifc * 1000.
 */
import {
  IFCBEAM,
  IFCBEAMSTANDARDCASE,
  IFCBUILDINGELEMENTPART,
  IFCBUILDINGELEMENTPROXY,
  IFCCOLUMNSTANDARDCASE,
  IFCCOLUMN,
  IFCCOVERING,
  IFCCURTAINWALL,
  IFCCHIMNEY,
  IFCDOOR,
  IFCDOORSTANDARDCASE,
  IFCELEMENT,
  IFCELEMENTQUANTITY,
  IFCFOOTING,
  IFCMATERIAL,
  IFCMATERIALCONSTITUENTSET,
  IFCMATERIALLAYERSET,
  IFCMATERIALLAYERSETUSAGE,
  IFCMATERIALLIST,
  IFCMATERIALPROFILESET,
  IFCMATERIALPROFILESETUSAGE,
  IFCMEMBER,
  IFCMEMBERSTANDARDCASE,
  IFCOPENINGELEMENT,
  IFCOPENINGSTANDARDCASE,
  IFCPILE,
  IFCPLATE,
  IFCPROJECTIONELEMENT,
  IFCRAMP,
  IFCRAMPFLIGHT,
  IFCPLATESTANDARDCASE,
  IFCQUANTITYVOLUME,
  IFCRELASSOCIATESMATERIAL,
  IFCRELDEFINESBYPROPERTIES,
  IFCRELDEFINESBYTYPE,
  IFCRELFILLSELEMENT,
  IFCRELAGGREGATES,
  IFCRELVOIDSELEMENT,
  IFCROOF,
  IFCSHADINGDEVICE,
  IFCSIUNIT,
  IFCSLAB,
  IFCSLABELEMENTEDCASE,
  IFCSLABSTANDARDCASE,
  IFCUNITASSIGNMENT,
  IFCSPACE,
  IFCSTAIR,
  IFCSTAIRFLIGHT,
  IFCSURFACEFEATURE,
  IFCVIRTUALELEMENT,
  IFCVOIDINGFEATURE,
  IFCWALL,
  IFCWALLELEMENTEDCASE,
  IFCWALLSTANDARDCASE,
  IFCWINDOW,
  IFCWINDOWSTANDARDCASE,
  type FlatMesh,
  type IfcAPI,
} from "web-ifc";

import type { IfcElementInvoer, IfcInvoer, IfcLaag, IfcLagenset, IfcMateriaalInvoer, IfcSoort } from "../../types/ifc3d";

export type Vec3 = [number, number, number];

/** Een element met geometrie, zoals web-ifc het levert (m, Y omhoog). */
export interface IfcElementMesh {
  expressId: number;
  type: number;
  typeNaam: string;
  naam: string;
  /** xyz-tripels in wereldcoordinaten van web-ifc (m, Y omhoog). Float64: een model op RD-coordinaten (x 155 km) verliest in float32 tot 16 mm. */
  posities: Float64Array;
  indices: Uint32Array;
  /** Plaatsingsmatrix (kolom-major 4x4) van het eerste geometriedeel; voor de laagrichting. */
  matrix: number[];
  /** Kleur van het grootste deel, `#rrggbb`, en doorzicht (1 = dekkend). */
  kleur: string;
  doorzicht: number;
}

export interface UitsnedeOpties {
  /** Lambda voor een IFC-materiaalnaam; null = onbekend (blokkeert in de kern). */
  lambdaVoor: (naam: string) => number | null;
  /** Elementen (expressId) die de gebruiker heeft weggelaten. */
  uitgesloten?: ReadonlySet<number>;
  /** Laagrichting per element (expressId) door de gebruiker omgedraaid. */
  omgedraaid?: ReadonlySet<number>;
  /** Bouwdelen zonder mesh in het model (uit `inventariseerZonderMesh`). */
  zonderMesh?: readonly ZonderMesh[];
  /** Meldingen van web-ifc tijdens het tessellerern, per element (uit `openIfcModel`). */
  geometrieFouten?: ReadonlyMap<number, readonly string[]>;
}

/** Bouwdeel dat niet in de meshstroom zat (besluit d: niets stil overslaan). */
export interface ZonderMesh {
  expressId: number;
  naam: string;
  typeNaam: string;
  /** Het element heeft een Representation maar web-ifc gaf geen of een lege mesh. */
  metRepresentation: boolean;
  /** Bouwkundig type (wand, vloer, dak, trap, ruimte, raam, deur ...): zonder mesh blokkerend; overige IfcElement-typen (installatie, meubel) waarschuwen. */
  bouwkundig: boolean;
}

/** Sleutel in `geometrieFouten` voor meldingen die aan geen element zijn toe te schrijven. */
export const GEOMETRIEFOUT_ONBEKEND = -1;

/** Bevinding uit de uitsnede zelf (niet uit de kern), met dezelfde ernst-afspraak. */
export interface UitsnedeBevinding {
  ernst: "blokkerend" | "waarschuwing" | "info";
  code: "element_zonder_mesh" | "element_zonder_representation" | "element_weggelaten" | "ifc_geometriefout" | "ifc_geometriefout_buiten" | "ifc_geometriefout_onbekend" | "opening_zonder_mesh";
  tekst: string;
  /** Element waarop de bevinding slaat; voor "Weglaten". */
  expressId: number | null;
  naam?: string;
}

export interface Uitsnede {
  invoer: IfcInvoer;
  /** expressId per element in `invoer.elementen` (zelfde volgorde). */
  expressIds: number[];
  /** Bevindingen van de uitsnede: elementen zonder mesh, geometriefouten van web-ifc. */
  bevindingen: UitsnedeBevinding[];
  /** Meldingen uit het lezen van het IFC (geen kern-bevindingen). */
  meldingen: string[];
  /** Typen met geometrie in de kubus die niet meedoen (IfcRailing, IfcFurnishingElement, ...). */
  overgeslagen: { typeNaam: string; aantal: number }[];
  /** Ramen en deuren in de kubus (kozijnen worden niet meegerekend, versie 1). */
  kozijnen: { expressId: number; naam: string }[];
}

const FLOATS_PER_VERTEX = 6; // x y z nx ny nz

/** Soorten die als materiaal meedoen. */
const SOORT_VAN_TYPE: ReadonlyMap<number, IfcSoort> = new Map<number, IfcSoort>([
  [IFCWALL, "wand"],
  [IFCWALLSTANDARDCASE, "wand"],
  [IFCWALLELEMENTEDCASE, "wand"],
  [IFCSLAB, "vloer"],
  [IFCSLABSTANDARDCASE, "vloer"],
  [IFCSLABELEMENTEDCASE, "vloer"],
  [IFCROOF, "dak"],
  [IFCCOLUMN, "kolom"],
  [IFCCOLUMNSTANDARDCASE, "kolom"],
  [IFCBEAM, "balk"],
  [IFCBEAMSTANDARDCASE, "balk"],
  [IFCPLATE, "overig"],
  [IFCPLATESTANDARDCASE, "overig"],
  [IFCMEMBER, "overig"],
  [IFCMEMBERSTANDARDCASE, "overig"],
  [IFCBUILDINGELEMENTPART, "overig"],
  [IFCCOVERING, "overig"],
  [IFCFOOTING, "overig"],
  [IFCBUILDINGELEMENTPROXY, "overig"],
  [IFCCURTAINWALL, "overig"],
]);

function toHex(c: number): string {
  return Math.round(Math.min(1, Math.max(0, c)) * 255)
    .toString(16)
    .padStart(2, "0");
}

/** Pas een kolom-major 4x4 toe op (x, y, z). */
function transform(m: ArrayLike<number>, x: number, y: number, z: number): Vec3 {
  return [
    m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
    m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
    m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
  ];
}

/** web-ifc (m, Y omhoog) naar IFC-stelsel in mm (z omhoog). */
export function naarMm(p: Vec3): Vec3 {
  return [p[0] * 1000, -p[2] * 1000, p[1] * 1000];
}

/** IFC-stelsel in mm naar web-ifc (m, Y omhoog). */
export function naarWebIfc(p: Vec3): Vec3 {
  return [p[0] / 1000, p[2] / 1000, -p[1] / 1000];
}

/** Richting (zonder schaal) van web-ifc naar het IFC-stelsel. */
function richtingNaarIfc(d: Vec3): Vec3 {
  return [d[0], -d[2], d[1]];
}

function leesMesh(api: IfcAPI, modelId: number, mesh: FlatMesh): Omit<IfcElementMesh, "expressId" | "type" | "typeNaam" | "naam"> | null {
  const geoms = mesh.geometries;
  const n = geoms.size();
  if (n === 0) return null;
  const pos: number[] = [];
  const idx: number[] = [];
  let matrix: number[] | null = null;
  const perKleur = new Map<string, { n: number; kleur: string; doorzicht: number }>();
  for (let i = 0; i < n; i++) {
    const pg = geoms.get(i);
    const g = api.GetGeometry(modelId, pg.geometryExpressID);
    const v = api.GetVertexArray(g.GetVertexData(), g.GetVertexDataSize());
    const ix = api.GetIndexArray(g.GetIndexData(), g.GetIndexDataSize());
    const basis = pos.length / 3;
    matrix ??= Array.from(pg.flatTransformation);
    for (let k = 0; k < v.length; k += FLOATS_PER_VERTEX) {
      pos.push(...transform(pg.flatTransformation, v[k]!, v[k + 1]!, v[k + 2]!));
    }
    for (let k = 0; k < ix.length; k++) idx.push(basis + ix[k]!);
    const kleur = `#${toHex(pg.color.x)}${toHex(pg.color.y)}${toHex(pg.color.z)}`;
    const sleutel = `${kleur}/${pg.color.w}`;
    const e = perKleur.get(sleutel) ?? { n: 0, kleur, doorzicht: pg.color.w };
    e.n += ix.length;
    perKleur.set(sleutel, e);
    g.delete();
  }
  if (!matrix || idx.length === 0) return null;
  let beste = { n: -1, kleur: "#999999", doorzicht: 1 };
  for (const e of perKleur.values()) if (e.n > beste.n) beste = e;
  return {
    posities: Float64Array.from(pos),
    indices: Uint32Array.from(idx),
    matrix,
    kleur: beste.kleur,
    doorzicht: beste.doorzicht,
  };
}

function naamVan(api: IfcAPI, modelId: number, id: number): string {
  try {
    const regel = api.GetLine(modelId, id) as { Name?: { value?: unknown } } | null;
    const v = regel?.Name?.value;
    return typeof v === "string" ? v : "";
  } catch {
    return "";
  }
}

/**
 * Alle elementen met geometrie (voor weergave en uitsnede), inclusief IfcSpace.
 * `logboek` geeft de web-ifc-meldingen sinds de vorige aanroep; die worden aan
 * het element toegeschreven dat op dat moment getesselleerd werd.
 */
export function laadElementMeshes(api: IfcAPI, modelId: number, logboek?: () => string[], fouten?: Map<number, string[]>): Map<number, IfcElementMesh> {
  const uit = new Map<number, IfcElementMesh>();
  const voeg = (mesh: FlatMesh) => {
    const regels = logboek?.() ?? [];
    if (regels.length > 0 && fouten) fouten.set(mesh.expressID, [...(fouten.get(mesh.expressID) ?? []), ...regels]);
    const m = leesMesh(api, modelId, mesh);
    if (!m) return;
    const type = api.GetLineType(modelId, mesh.expressID) as number;
    uit.set(mesh.expressID, {
      expressId: mesh.expressID,
      type,
      typeNaam: api.GetNameFromTypeCode(type),
      naam: naamVan(api, modelId, mesh.expressID),
      ...m,
    });
  };
  api.StreamAllMeshes(modelId, voeg);
  // web-ifc roept de callback niet aan voor een element zonder mesh: meldingen
  // die na de laatste callback komen, zijn aan geen element toe te schrijven.
  const rest = logboek?.() ?? [];
  if (rest.length > 0 && fouten) fouten.set(GEOMETRIEFOUT_ONBEKEND, [...(fouten.get(GEOMETRIEFOUT_ONBEKEND) ?? []), ...rest]);
  // Ruimten zitten niet altijd in de stroom; apart ophalen.
  const ruimten = api.GetLineIDsWithType(modelId, IFCSPACE);
  for (let i = 0; i < ruimten.size(); i++) {
    const id = ruimten.get(i);
    if (uit.has(id)) continue;
    try {
      voeg(api.GetFlatMesh(modelId, id));
    } catch {
      // ruimte zonder geometrie
    }
  }
  return uit;
}

/**
 * Toeschrijving van web-ifc-meldingen controleren. Tijdens `StreamAllMeshes`
 * komt een melding bij het element van de eerstvolgende callback terecht; dat
 * is fout als er een element zonder mesh tussen zat. web-ifc herhaalt de
 * melding bij elke tessellatie (gemeten op 0.0.77), dus: per toegeschreven
 * element opnieuw `GetFlatMesh` met lege buffer; blijft de melding uit, dan was
 * de toeschrijving onjuist. Onzekere meldingen worden daarna geprobeerd op de
 * elementen zonder mesh (met Representation); wat overblijft komt onder
 * `GEOMETRIEFOUT_ONBEKEND`.
 */
export function controleerGeometrieFouten(api: IfcAPI, modelId: number, zonderMesh: readonly ZonderMesh[], fouten: Map<number, string[]>, logboek: () => string[]): void {
  const onzeker: string[] = fouten.get(GEOMETRIEFOUT_ONBEKEND) ?? [];
  fouten.delete(GEOMETRIEFOUT_ONBEKEND);
  const herhaal = (id: number): string[] => {
    logboek();
    try {
      api.GetFlatMesh(modelId, id);
    } catch {
      // geen geometrie
    }
    return logboek();
  };
  for (const [id, regels] of [...fouten]) {
    if (herhaal(id).length === 0) {
      fouten.delete(id);
      onzeker.push(...regels);
    }
  }
  if (onzeker.length > 0) {
    for (const z of zonderMesh) {
      if (!z.metRepresentation) continue;
      const r = herhaal(z.expressId);
      if (r.length === 0) continue;
      fouten.set(z.expressId, r);
      for (const tekst of r) {
        const i = onzeker.indexOf(tekst);
        if (i >= 0) onzeker.splice(i, 1);
      }
    }
  }
  if (onzeker.length > 0) fouten.set(GEOMETRIEFOUT_ONBEKEND, onzeker);
}

/** Bouwkundige typen: zonder mesh blokkerend (besluit d). */
const BOUWKUNDIG_TYPEN: ReadonlySet<number> = new Set([
  ...SOORT_VAN_TYPE.keys(),
  IFCWINDOW,
  IFCWINDOWSTANDARDCASE,
  IFCDOOR,
  IFCDOORSTANDARDCASE,
  IFCSPACE,
  IFCSTAIR,
  IFCSTAIRFLIGHT,
  IFCRAMP,
  IFCRAMPFLIGHT,
  IFCPILE,
  IFCFOOTING,
  IFCCHIMNEY,
  IFCSHADINGDEVICE,
]);
/** IfcElement-subtypen die geen eigen bouwdeel zijn (openingen, virtuele en oppervlakte-elementen). */
const GEEN_BOUWDEEL_TYPEN: ReadonlySet<number> = new Set([IFCOPENINGELEMENT, IFCOPENINGSTANDARDCASE, IFCVOIDINGFEATURE, IFCPROJECTIONELEMENT, IFCSURFACEFEATURE, IFCVIRTUALELEMENT]);

/**
 * Elementen die niet in de meshstroom zaten: alle IfcElement-subtypen (met
 * overerving) plus IfcSpace, zonder openingen en virtuele elementen. Een
 * samenstelling (IfcRoof, IfcCurtainWall, IfcStair) zonder eigen Representation
 * maar met onderdelen (IfcRelAggregates) telt niet: haar onderdelen dragen de
 * geometrie en staan zelf in de lijst als die ontbreekt. Een element met
 * Representation zonder mesh is een tessellatiefout (bouwkundig: blokkerend,
 * overig: waarschuwing); een bouwkundig element zonder Representation en
 * zonder onderdelen een waarschuwing; een overig element zonder Representation
 * wordt niet genoemd.
 */
export function inventariseerZonderMesh(api: IfcAPI, modelId: number, meshes: ReadonlyMap<number, IfcElementMesh>): ZonderMesh[] {
  const ouders = new Set<number>();
  for (const id of idsVanType(api, modelId, IFCRELAGGREGATES)) {
    const r = regel(api, modelId, id);
    const o = (r?.RelatingObject as Handle | undefined)?.value;
    if (typeof o === "number") ouders.add(o);
  }
  const uit: ZonderMesh[] = [];
  const ids = [...idsVanType(api, modelId, IFCELEMENT, true), ...idsVanType(api, modelId, IFCSPACE)];
  for (const id of ids) {
    if (meshes.has(id)) continue;
    const type = api.GetLineType(modelId, id) as number;
    if (GEEN_BOUWDEEL_TYPEN.has(type)) continue;
    const bouwkundig = BOUWKUNDIG_TYPEN.has(type);
    const r = regel(api, modelId, id);
    const metRepresentation = !!r?.Representation;
    if (!metRepresentation && (ouders.has(id) || !bouwkundig)) continue;
    uit.push({ expressId: id, naam: naamVan(api, modelId, id), typeNaam: api.GetNameFromTypeCode(type), metRepresentation, bouwkundig });
  }
  return uit;
}

/** Omhullende in mm (IFC-stelsel). */
export function omhullendeMm(m: IfcElementMesh): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const p = m.posities;
  for (let k = 0; k < p.length; k += 3) {
    const q = naarMm([p[k]!, p[k + 1]!, p[k + 2]!]);
    for (let a = 0; a < 3; a++) {
      if (q[a]! < min[a]!) min[a] = q[a]!;
      if (q[a]! > max[a]!) max[a] = q[a]!;
    }
  }
  return { min, max };
}

function raakt(a: { min: Vec3; max: Vec3 }, bMin: Vec3, bMax: Vec3): boolean {
  for (let i = 0; i < 3; i++) {
    if (a.min[i]! >= bMax[i]! || a.max[i]! <= bMin[i]!) return false;
  }
  return true;
}

type Handle = { type?: number; value?: unknown } | null | undefined;
const val = (h: Handle): unknown => (h && typeof h === "object" ? h.value : undefined);
const num = (h: Handle): number | null => {
  const v = val(h) ?? (h as { _representationValue?: unknown } | null | undefined)?._representationValue;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const str = (h: Handle): string => {
  const v = val(h);
  return typeof v === "string" ? v : "";
};
const ref = (h: Handle): number | null => {
  const v = val(h);
  return typeof v === "number" ? v : null;
};
const refs = (h: unknown): number[] =>
  Array.isArray(h) ? h.map((x) => ref(x as Handle)).filter((x): x is number => x !== null) : [];

type Regel = Record<string, unknown> & { type?: number };

function regel(api: IfcAPI, modelId: number, id: number): Regel | null {
  try {
    return api.GetLine(modelId, id) as Regel;
  } catch {
    return null;
  }
}

function idsVanType(api: IfcAPI, modelId: number, type: number, metSubtypen = false): number[] {
  const v = api.GetLineIDsWithType(modelId, type, metSubtypen);
  const uit: number[] = [];
  for (let i = 0; i < v.size(); i++) uit.push(v.get(i));
  return uit;
}

/**
 * Schaal van de lengte-eenheid naar mm en van de volume-eenheid naar mm3, uit
 * de IfcUnitAssignment van het project (losse IfcSIUnit-regels elders in het
 * bestand, bijvoorbeeld bij IfcMeasureWithUnit, tellen niet).
 */
function eenheden(api: IfcAPI, modelId: number): { lengteNaarMm: number; volumeNaarMm3: number; melding: string | null } {
  let lengte: number | null = null;
  let volume: number | null = null;
  let melding: string | null = null;
  const prefix: Record<string, number> = { MILLI: 1e-3, CENTI: 1e-2, DECI: 1e-1, KILO: 1e3 };
  const toewijzingen = idsVanType(api, modelId, IFCUNITASSIGNMENT);
  const unitIds: number[] = [];
  for (const id of toewijzingen) {
    const r = regel(api, modelId, id);
    if (r) unitIds.push(...refs(r.Units));
  }
  for (const id of unitIds) {
    const r = regel(api, modelId, id);
    if (!r || r.type !== IFCSIUNIT) continue;
    const soort = str(r.UnitType as Handle);
    const p = str(r.Prefix as Handle);
    const f = p ? (prefix[p] ?? null) : 1;
    if (f === null) {
      melding = `Eenheidsprefix '${p}' niet herkend; mm aangenomen.`;
      continue;
    }
    if (soort === "LENGTHUNIT") lengte = f * 1000;
    if (soort === "VOLUMEUNIT") volume = f ** 3 * 1e9;
  }
  if (lengte === null) {
    melding = melding ?? "Geen SI-lengte-eenheid in de IfcUnitAssignment; mm aangenomen.";
    lengte = 1;
  }
  return { lengteNaarMm: lengte, volumeNaarMm3: volume ?? 1e9, melding };
}

interface MateriaalKoppeling {
  /** Enkel materiaal. */
  naam?: string;
  lagen?: { naam: string; dikte: number; materiaal: string | null }[];
  usage?: { as: 0 | 1 | 2; positief: boolean };
  onbekend?: string;
}

function lagenVanSet(api: IfcAPI, modelId: number, setId: number, lengteNaarMm: number): MateriaalKoppeling["lagen"] {
  const set = regel(api, modelId, setId);
  if (!set) return [];
  return refs(set.MaterialLayers).map((lid) => {
    const l = regel(api, modelId, lid);
    const matId = l ? ref(l.Material as Handle) : null;
    const mat = matId !== null ? regel(api, modelId, matId) : null;
    return {
      naam: l ? str(l.Name as Handle) : "",
      dikte: (l ? (num(l.LayerThickness as Handle) ?? 0) : 0) * lengteNaarMm,
      materiaal: mat ? str(mat.Name as Handle) || null : null,
    };
  });
}

function koppelingVan(api: IfcAPI, modelId: number, matId: number, lengteNaarMm: number): MateriaalKoppeling {
  const m = regel(api, modelId, matId);
  if (!m) return { onbekend: "materiaalregel ontbreekt" };
  switch (m.type) {
    case IFCMATERIAL:
      return { naam: str(m.Name as Handle) };
    case IFCMATERIALLAYERSETUSAGE: {
      const setId = ref(m.ForLayerSet as Handle);
      const asNaam = str(m.LayerSetDirection as Handle);
      const as = asNaam === "AXIS1" ? 0 : asNaam === "AXIS3" ? 2 : 1;
      return {
        lagen: setId !== null ? lagenVanSet(api, modelId, setId, lengteNaarMm) : [],
        usage: { as, positief: str(m.DirectionSense as Handle) !== "NEGATIVE" },
      };
    }
    case IFCMATERIALLAYERSET:
      return { lagen: lagenVanSet(api, modelId, matId, lengteNaarMm) };
    case IFCMATERIALLIST: {
      const ids = refs(m.Materials);
      if (ids.length === 1) return koppelingVan(api, modelId, ids[0]!, lengteNaarMm);
      return { onbekend: `IfcMaterialList met ${ids.length} materialen` };
    }
    case IFCMATERIALPROFILESETUSAGE: {
      const setId = ref(m.ForProfileSet as Handle);
      return setId !== null ? koppelingVan(api, modelId, setId, lengteNaarMm) : { onbekend: "IfcMaterialProfileSetUsage zonder set" };
    }
    case IFCMATERIALPROFILESET: {
      const profielen = refs(m.MaterialProfiles);
      const namen = new Set<string>();
      for (const pid of profielen) {
        const p = regel(api, modelId, pid);
        const mid = p ? ref(p.Material as Handle) : null;
        const mat = mid !== null ? regel(api, modelId, mid) : null;
        if (mat) namen.add(str(mat.Name as Handle));
      }
      if (namen.size === 1) return { naam: [...namen][0]! };
      return { onbekend: `IfcMaterialProfileSet met ${namen.size} materialen` };
    }
    case IFCMATERIALCONSTITUENTSET: {
      const delen = refs(m.MaterialConstituents);
      const namen = new Set<string>();
      for (const did of delen) {
        const d = regel(api, modelId, did);
        const mid = d ? ref(d.Material as Handle) : null;
        const mat = mid !== null ? regel(api, modelId, mid) : null;
        if (mat) namen.add(str(mat.Name as Handle));
      }
      if (namen.size === 1) return { naam: [...namen][0]! };
      return { onbekend: `IfcMaterialConstituentSet met ${namen.size} materialen` };
    }
    default:
      return { onbekend: api.GetNameFromTypeCode(m.type ?? 0) };
  }
}

/** Materiaalkoppeling per element: eerst het element zelf, dan zijn type. */
function materiaalKoppelingen(api: IfcAPI, modelId: number, lengteNaarMm: number): Map<number, MateriaalKoppeling> {
  const direct = new Map<number, number>(); // object -> materiaal-id
  for (const relId of idsVanType(api, modelId, IFCRELASSOCIATESMATERIAL)) {
    const r = regel(api, modelId, relId);
    if (!r) continue;
    const matId = ref(r.RelatingMaterial as Handle);
    if (matId === null) continue;
    for (const obj of refs(r.RelatedObjects)) direct.set(obj, matId);
  }
  const typeVan = new Map<number, number>();
  for (const relId of idsVanType(api, modelId, IFCRELDEFINESBYTYPE)) {
    const r = regel(api, modelId, relId);
    if (!r) continue;
    const t = ref(r.RelatingType as Handle);
    if (t === null) continue;
    for (const obj of refs(r.RelatedObjects)) typeVan.set(obj, t);
  }
  const cache = new Map<number, MateriaalKoppeling>();
  const uit = new Map<number, MateriaalKoppeling>();
  const haal = (matId: number) => {
    let k = cache.get(matId);
    if (!k) {
      k = koppelingVan(api, modelId, matId, lengteNaarMm);
      cache.set(matId, k);
    }
    return k;
  };
  for (const [obj, matId] of direct) uit.set(obj, haal(matId));
  for (const [obj, t] of typeVan) {
    if (uit.has(obj)) continue;
    const matId = direct.get(t);
    if (matId !== undefined) uit.set(obj, haal(matId));
  }
  return uit;
}

/** NetVolume (of GrossVolume) per element [mm3]. */
function qtoVolumes(api: IfcAPI, modelId: number, volumeNaarMm3: number): Map<number, number> {
  const uit = new Map<number, number>();
  for (const relId of idsVanType(api, modelId, IFCRELDEFINESBYPROPERTIES)) {
    const r = regel(api, modelId, relId);
    if (!r) continue;
    const defId = ref(r.RelatingPropertyDefinition as Handle);
    if (defId === null) continue;
    const def = regel(api, modelId, defId);
    if (!def || def.type !== IFCELEMENTQUANTITY) continue;
    let net: number | null = null;
    let bruto: number | null = null;
    for (const qid of refs(def.Quantities)) {
      const q = regel(api, modelId, qid);
      if (!q || q.type !== IFCQUANTITYVOLUME) continue;
      const naam = str(q.Name as Handle);
      const v = num(q.VolumeValue as Handle);
      if (v === null) continue;
      if (naam === "NetVolume") net = v;
      else if (naam === "GrossVolume") bruto = v;
    }
    const v = net ?? bruto;
    if (v === null) continue;
    for (const obj of refs(r.RelatedObjects)) uit.set(obj, v * volumeNaarMm3);
  }
  return uit;
}

/** Openingen met een raam of deur erin: openingId -> vuller. */
function gevuldeOpeningen(api: IfcAPI, modelId: number): Map<number, number> {
  const uit = new Map<number, number>();
  for (const relId of idsVanType(api, modelId, IFCRELFILLSELEMENT)) {
    const r = regel(api, modelId, relId);
    if (!r) continue;
    const op = ref(r.RelatingOpeningElement as Handle);
    const vuller = ref(r.RelatedBuildingElement as Handle);
    if (op !== null && vuller !== null) uit.set(op, vuller);
  }
  return uit;
}

/** Openingen per gastelement (IfcRelVoidsElement). */
function openingenPerHost(api: IfcAPI, modelId: number): Map<number, number[]> {
  const uit = new Map<number, number[]>();
  for (const relId of idsVanType(api, modelId, IFCRELVOIDSELEMENT)) {
    const r = regel(api, modelId, relId);
    if (!r) continue;
    const host = ref(r.RelatingBuildingElement as Handle);
    const op = ref(r.RelatedOpeningElement as Handle);
    if (host === null || op === null) continue;
    const lijst = uit.get(host) ?? [];
    lijst.push(op);
    uit.set(host, lijst);
  }
  return uit;
}

/** Dikte-as en richting in het IFC-stelsel uit de lokale as van de plaatsing. */
/**
 * Laagrichting uit LayerSetDirection + DirectionSense. De richting geldt in het
 * stelsel van de ObjectPlacement; de plaatsingsmatrix van de geometrie
 * (flatTransformation) bevat ook de Position van het extrusielichaam en kan
 * gekanteld of gespiegeld zijn. Daarom eerst `GetWorldTransformMatrix` van de
 * ObjectPlacement (IFC-stelsel, z omhoog); lukt dat niet, dan de geometriematrix
 * (web-ifc-stelsel, y omhoog) als terugval.
 */
function laagrichting(api: IfcAPI, modelId: number, m: IfcElementMesh, as: 0 | 1 | 2, positief: boolean): { as_index: number; lage_kant_eerst: boolean } | null {
  const plaatsing = plaatsingsMatrix(api, modelId, m.expressId);
  const d: Vec3 = plaatsing
    ? [plaatsing[4 * as]!, plaatsing[4 * as + 1]!, plaatsing[4 * as + 2]!]
    : richtingNaarIfc([m.matrix[4 * as]!, m.matrix[4 * as + 1]!, m.matrix[4 * as + 2]!]);
  let beste = 0;
  for (let a = 1; a < 3; a++) if (Math.abs(d[a]!) > Math.abs(d[beste]!)) beste = a;
  const l = Math.hypot(d[0]!, d[1]!, d[2]!);
  if (l < 1e-9 || Math.abs(d[beste]!) / l < 0.99) return null; // schuin: laat de kern het melden
  const richting = d[beste]! > 0 ? 1 : -1;
  return { as_index: beste, lage_kant_eerst: richting * (positief ? 1 : -1) > 0 };
}

/** Wereldmatrix (kolom-major 4x4, IFC-stelsel) van de ObjectPlacement van een element; null als die er niet is. */
function plaatsingsMatrix(api: IfcAPI, modelId: number, expressId: number): number[] | null {
  const r = regel(api, modelId, expressId);
  const pid = (r?.ObjectPlacement as Handle | undefined)?.value;
  if (typeof pid !== "number") return null;
  try {
    const m = api.GetWorldTransformMatrix(modelId, pid);
    return m && m.length === 16 && m.every((v) => Number.isFinite(v)) ? Array.from(m) : null;
  } catch {
    return null;
  }
}

function posInMm(m: IfcElementMesh): number[] {
  const uit = new Array<number>(m.posities.length);
  const p = m.posities;
  for (let k = 0; k < p.length; k += 3) {
    const q = naarMm([p[k]!, p[k + 1]!, p[k + 2]!]);
    uit[k] = q[0];
    uit[k + 1] = q[1];
    uit[k + 2] = q[2];
  }
  return uit;
}

/**
 * Bouwt de kern-invoer voor een kubus (mm, IFC-stelsel). `meshes` komt uit
 * `laadElementMeshes`; het model moet nog open zijn (materialen en relaties
 * worden hier gelezen).
 */
export function maakUitsnede(
  api: IfcAPI,
  modelId: number,
  meshes: ReadonlyMap<number, IfcElementMesh>,
  kubusMin: Vec3,
  kubusMax: Vec3,
  opties: UitsnedeOpties,
): Uitsnede {
  const meldingen: string[] = [];
  const e = eenheden(api, modelId);
  if (e.melding) meldingen.push(e.melding);
  const koppelingen = materiaalKoppelingen(api, modelId, e.lengteNaarMm);
  const volumes = qtoVolumes(api, modelId, e.volumeNaarMm3);
  const gevuld = gevuldeOpeningen(api, modelId);
  const perHost = openingenPerHost(api, modelId);

  const materialen: IfcMateriaalInvoer[] = [];
  const matIndex = new Map<string, number>();
  const materiaalIdx = (naam: string | null): number | null => {
    if (!naam) return null;
    let i = matIndex.get(naam);
    if (i === undefined) {
      i = materialen.length;
      materialen.push({ naam, lambda: opties.lambdaVoor(naam) });
      matIndex.set(naam, i);
    }
    return i;
  };

  const elementen: IfcElementInvoer[] = [];
  const expressIds: number[] = [];
  // Bevindingen van de uitsnede zelf: niets stil overslaan (besluit d).
  const bevindingen: UitsnedeBevinding[] = [];
  const overgeslagen = new Map<string, number>();
  const kozijnen: { expressId: number; naam: string }[] = [];
  const hostsInKubus: number[] = [];
  let ruimteBeste: { volume: number; centrum: Vec3 } | null = null;

  for (const m of meshes.values()) {
    const doos = omhullendeMm(m);
    if (!raakt(doos, kubusMin, kubusMax)) continue;
    if (m.type === IFCSPACE) {
      const uitgesloten = opties.uitgesloten?.has(m.expressId) ?? false;
      // Binnenpunt: midden van de grootste ruimte-overlap met de kubus.
      const lo = doos.min.map((v, i) => Math.max(v, kubusMin[i]!)) as Vec3;
      const hi = doos.max.map((v, i) => Math.min(v, kubusMax[i]!)) as Vec3;
      const vol = (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]);
      if (!uitgesloten && (!ruimteBeste || vol > ruimteBeste.volume)) {
        ruimteBeste = { volume: vol, centrum: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] };
      }
      elementen.push({
        id: String(m.expressId),
        naam: m.naam,
        soort: "ruimte",
        posities: posInMm(m),
        indices: Array.from(m.indices),
        lagenset: null,
        materiaal: null,
        qto_volume: null,
        uitgesloten,
      });
      expressIds.push(m.expressId);
      continue;
    }
    if (m.type === IFCWINDOW || m.type === IFCDOOR) {
      kozijnen.push({ expressId: m.expressId, naam: m.naam });
      continue;
    }
    if (m.type === IFCOPENINGELEMENT) continue; // via de gastelementen
    const soort = SOORT_VAN_TYPE.get(m.type);
    if (!soort) {
      overgeslagen.set(m.typeNaam, (overgeslagen.get(m.typeNaam) ?? 0) + 1);
      continue;
    }
    hostsInKubus.push(m.expressId);
    let soortDef: IfcSoort = soort;
    if (m.type === IFCSLAB) {
      const r = regel(api, modelId, m.expressId);
      if (r && str(r.PredefinedType as Handle) === "ROOF") soortDef = "dak";
    }
    const k = koppelingen.get(m.expressId);
    let lagenset: IfcLagenset | null = null;
    let materiaal: number | null = null;
    if (k?.lagen && k.lagen.length > 0) {
      const lagen: IfcLaag[] = k.lagen.map((l) => ({
        naam: l.naam || l.materiaal || "laag",
        dikte: l.dikte,
        materiaal: materiaalIdx(l.materiaal),
      }));
      const richting = k.usage ? laagrichting(api, modelId, m, k.usage.as, k.usage.positief) : null;
      lagenset = {
        as_index: richting?.as_index ?? null,
        lage_kant_eerst: richting?.lage_kant_eerst ?? null,
        // De kern keert om, ook een afgeleide richting.
        omgedraaid: opties.omgedraaid?.has(m.expressId) ?? false,
        lagen,
      };
      if (!k.usage) meldingen.push(`'${m.naam}': lagenset zonder IfcMaterialLayerSetUsage; de kern leidt de richting af.`);
    } else if (k?.naam) {
      materiaal = materiaalIdx(k.naam);
    } else if (k?.onbekend) {
      // Niet-bruikbare koppeling (IfcMaterialList, ConstituentSet met meer materialen): kies via de materialentabel.
      materiaal = materiaalIdx(`(geen materiaal) ${m.naam || m.typeNaam}`);
      meldingen.push(`'${m.naam}': materiaalkoppeling niet bruikbaar (${k.onbekend}); kies een materiaal in de tabel.`);
    } else {
      materiaal = materiaalIdx(`(geen materiaal) ${m.naam || m.typeNaam}`);
      meldingen.push(`'${m.naam}': geen materiaal gekoppeld in het IFC; kies een materiaal in de tabel.`);
    }
    elementen.push({
      id: String(m.expressId),
      naam: m.naam || m.typeNaam,
      soort: soortDef,
      posities: posInMm(m),
      indices: Array.from(m.indices),
      lagenset,
      materiaal,
      qto_volume: volumes.get(m.expressId) ?? null,
      uitgesloten: opties.uitgesloten?.has(m.expressId) ?? false,
    });
    expressIds.push(m.expressId);
  }

  // Gevulde openingen van gastelementen in de kubus.
  for (const host of hostsInKubus) {
    for (const op of perHost.get(host) ?? []) {
      const vuller = gevuld.get(op);
      if (vuller === undefined) continue;
      const kozijnNaam = naamVan(api, modelId, vuller) || `opening ${op}`;
      if (!kozijnen.some((z) => z.expressId === vuller)) kozijnen.push({ expressId: vuller, naam: kozijnNaam });
      let gelezen: ReturnType<typeof leesMesh> = null;
      try {
        gelezen = leesMesh(api, modelId, api.GetFlatMesh(modelId, op));
      } catch {
        gelezen = null;
      }
      if (!gelezen) {
        bevindingen.push({
          ernst: "waarschuwing",
          code: "opening_zonder_mesh",
          tekst: `De sponning van '${kozijnNaam}' (opening #${op}) heeft geen leesbare geometrie: het gat in de gastwand kan niet adiabatisch worden afgesloten en blijft open als lucht. Controleer de opening in het model.`,
          expressId: null,
          naam: kozijnNaam,
        });
        continue;
      }
      const m: IfcElementMesh = {
        expressId: op,
        type: IFCOPENINGELEMENT,
        typeNaam: "IfcOpeningElement",
        naam: naamVan(api, modelId, vuller) || `opening ${op}`,
        ...gelezen,
      };
      const doos = omhullendeMm(m);
      if (!raakt(doos, kubusMin, kubusMax)) continue;
      elementen.push({
        id: String(op),
        naam: m.naam,
        soort: "opening_gevuld",
        posities: posInMm(m),
        indices: Array.from(m.indices),
        lagenset: null,
        materiaal: null,
        qto_volume: null,
        uitgesloten: false,
      });
      expressIds.push(op);
    }
  }

  const invoer: IfcInvoer = {
    kubus_min: kubusMin,
    kubus_max: kubusMax,
    binnenpunt: ruimteBeste?.centrum ?? null,
    elementen,
    materialen,
  };
  const weg = opties.uitgesloten ?? new Set<number>();
  const zonderMeshIds = new Set((opties.zonderMesh ?? []).map((z) => z.expressId));
  for (const z of opties.zonderMesh ?? []) {
    const naam = z.naam || `${z.typeNaam} #${z.expressId}`;
    if (weg.has(z.expressId)) {
      bevindingen.push({ ernst: "info", code: "element_weggelaten", tekst: `'${naam}' (${z.typeNaam}, zonder mesh) is weggelaten door de gebruiker.`, expressId: z.expressId, naam });
      continue;
    }
    if (z.metRepresentation) {
      const fout = opties.geometrieFouten?.get(z.expressId);
      const foutTekst = fout && fout.length > 0 ? ` web-ifc meldde: ${[...new Set(fout)].join("; ")}.` : "";
      bevindingen.push({
        ernst: z.bouwkundig ? "blokkerend" : "waarschuwing",
        code: "element_zonder_mesh",
        tekst: `'${naam}' (${z.typeNaam}) heeft een Representation maar web-ifc gaf geen mesh: het element ontbreekt in beeld en rooster en zijn plaats is niet bekend.${foutTekst} Herstel de geometrie in het model, of laat het element weg als het aantoonbaar buiten de kubus ligt.`,
        expressId: z.expressId,
        naam,
      });
    } else {
      bevindingen.push({
        ernst: "waarschuwing",
        code: "element_zonder_representation",
        tekst: `'${naam}' (${z.typeNaam}) heeft geen Representation en geen onderdelen: er is geen geometrie om mee te rekenen.`,
        expressId: z.expressId,
        naam,
      });
    }
  }
  const inKubus = new Set<number>([...expressIds, ...kozijnen.map((k) => k.expressId)]);
  const buitenKubus: string[] = [];
  for (const [id, regels] of opties.geometrieFouten ?? []) {
    if (zonderMeshIds.has(id)) continue;
    if (id === GEOMETRIEFOUT_ONBEKEND) {
      bevindingen.push({
        ernst: "waarschuwing",
        code: "ifc_geometriefout_onbekend",
        tekst: `web-ifc meldde ${regels.length} geometriefout(en) die aan geen element zijn toe te schrijven (bij het openen of bij een element dat geen mesh opleverde): ${[...new Set(regels)].slice(0, 3).join("; ")}. Mogelijk ontbreekt er geometrie in beeld en rooster.`,
        expressId: null,
      });
      continue;
    }
    const m = meshes.get(id);
    const naam = m ? m.naam || m.typeNaam : `#${id}`;
    if (inKubus.has(id) && !weg.has(id)) {
      bevindingen.push({
        ernst: "blokkerend",
        code: "ifc_geometriefout",
        tekst: `web-ifc meldde bij '${naam}': ${[...new Set(regels)].join("; ")}. De mesh kan onvolledig zijn (bijvoorbeeld een opening die niet is afgetrokken). Controleer het element of laat het weg.`,
        expressId: id,
        naam,
      });
    } else if (!inKubus.has(id)) {
      buitenKubus.push(naam);
    }
  }
  if (buitenKubus.length > 0) {
    const toon = buitenKubus.slice(0, 5).join(", ") + (buitenKubus.length > 5 ? ` en ${buitenKubus.length - 5} meer` : "");
    bevindingen.push({
      ernst: "info",
      code: "ifc_geometriefout_buiten",
      tekst: `web-ifc meldde geometriefouten bij ${buitenKubus.length} element(en) buiten de kubus: ${toon}. Die tellen hier niet mee; bij een kubus op die plaats blokkeren ze.`,
      expressId: null,
    });
  }
  return {
    invoer,
    expressIds,
    bevindingen,
    meldingen,
    overgeslagen: [...overgeslagen].map(([typeNaam, aantal]) => ({ typeNaam, aantal })),
    kozijnen,
  };
}
