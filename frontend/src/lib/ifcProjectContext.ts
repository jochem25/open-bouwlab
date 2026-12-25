/**
 * Projectwaarden bij de IFC-analyse (multipart-veld `project`).
 *
 * Een IFC draagt zelden het maaiveld, de rekenzones en de Rc-, U- en ggl-waarden
 * die de BENG-uitvoer nodig heeft. De gebruiker vult ze hier in; leeg = niet
 * meesturen, dan gelden het model en het profiel van de engine.
 * Contract: ifc-ruimtebalans `docs/service.md`, paragraaf `project`.
 */

export type VloerKeuze = "" | "grond" | "buitenlucht";

/** Formulierwaarden: tekst zoals ingevoerd, zodat het formulier te herstellen is. */
export interface IfcProjectForm {
  /** Hoogte ten opzichte van peil; onder peil is negatief. */
  maaiveld_tov_peil_m: string;
  vloer_op_maaiveld: VloerKeuze;
  true_north_deg: string;
  rc_vloer: string;
  rc_gevel: string;
  rc_dak: string;
  u_w_raam: string;
  ggl_raam: string;
  u_deur: string;
  /** Een zone per regel: `naam = ruimte; ruimte`, of `naam = *` voor de rest. */
  rekenzones: string;
}

export const EMPTY_PROJECT_FORM: IfcProjectForm = {
  maaiveld_tov_peil_m: "",
  vloer_op_maaiveld: "",
  true_north_deg: "",
  rc_vloer: "",
  rc_gevel: "",
  rc_dak: "",
  u_w_raam: "",
  ggl_raam: "",
  u_deur: "",
  rekenzones: "",
};

interface Rekenzone {
  id: string;
  naam: string;
  ruimten?: string[];
  rest?: true;
}

export interface IfcProjectContext {
  maaiveld_tov_peil_m?: number;
  vloer_op_maaiveld?: "grond" | "buitenlucht";
  true_north_deg?: number;
  rekenzones?: Rekenzone[];
  constructies?: { patroon: string; kind: string; rc: number }[];
  kozijnen?: { patroon: string; soort: "raam" | "deur"; u_w?: number; ggl?: number }[];
}

export interface ParsedProjectForm {
  /** Alleen de ingevulde waarden; `null` als er niets is ingevuld. */
  context: IfcProjectContext | null;
  /** Nederlandse foutmeldingen; niet leeg = niet versturen. */
  errors: string[];
}

/** Past op elke typenaam: de waarde geldt voor alle bouwdelen van die soort. */
const ALLES = ".";

/** Letterlijke ruimtenaam als patroon op de hele naam. */
function exactPattern(name: string): string {
  return `^${name.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}$`;
}

function parseZones(text: string, errors: string[]): Rekenzone[] {
  const zones: Rekenzone[] = [];
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const at = line.indexOf("=");
    const naam = at < 0 ? "" : line.slice(0, at).trim();
    const rooms = at < 0 ? [] : line.slice(at + 1).split(";").map((r) => r.trim()).filter(Boolean);
    if (!naam || rooms.length === 0) {
      errors.push(`Rekenzone "${line}": schrijf "naam = ruimte; ruimte" of "naam = *"`);
      continue;
    }
    const zone = { id: `rz-${zones.length + 1}`, naam };
    if (rooms.length === 1 && rooms[0] === "*") zones.push({ ...zone, rest: true });
    else if (rooms.includes("*")) errors.push(`Rekenzone "${naam}": gebruik * alleen, niet naast ruimtenamen`);
    else zones.push({ ...zone, ruimten: rooms.map(exactPattern) });
  }
  if (zones.filter((z) => z.rest).length > 1) {
    errors.push("Rekenzones: hooguit een zone met *");
  }
  return zones;
}

/** Lees het formulier; grenzen gelijk aan die van de engine. */
export function parseProjectForm(form: IfcProjectForm): ParsedProjectForm {
  const errors: string[] = [];
  const num = (raw: string, label: string, min: number, max: number, aboveZero = false) => {
    const text = raw.trim();
    if (!text) return undefined;
    const x = Number(text.replace(",", "."));
    if (!Number.isFinite(x) || x < min || x > max || (aboveZero && x <= 0)) {
      errors.push(`${label}: geef een getal ${aboveZero ? "groter dan" : "van"} ${min} tot ${max}`);
      return undefined;
    }
    return x;
  };

  const context: IfcProjectContext = {};
  const maaiveld = num(form.maaiveld_tov_peil_m, "Maaiveld", -500, 500);
  if (maaiveld !== undefined) context.maaiveld_tov_peil_m = maaiveld;
  if (form.vloer_op_maaiveld) context.vloer_op_maaiveld = form.vloer_op_maaiveld;
  const north = num(form.true_north_deg, "Noordrichting", -360, 360);
  if (north !== undefined) context.true_north_deg = north;

  const vloer = num(form.rc_vloer, "Rc vloer", 0, 50, true);
  const gevel = num(form.rc_gevel, "Rc gevel", 0, 50, true);
  const dak = num(form.rc_dak, "Rc dak", 0, 50, true);
  const constructies = (
    [
      ["vloer", vloer],
      ["vloer_boven_buitenlucht", vloer],
      ["gevel", gevel],
      ["dak", dak],
    ] as const
  ).flatMap(([kind, rc]) => (rc === undefined ? [] : [{ patroon: ALLES, kind, rc }]));
  if (constructies.length) context.constructies = constructies;

  const uRaam = num(form.u_w_raam, "U ramen", 0, 10, true);
  const ggl = num(form.ggl_raam, "ggl ramen", 0, 1);
  const uDeur = num(form.u_deur, "U deuren", 0, 10, true);
  const kozijnen: NonNullable<IfcProjectContext["kozijnen"]> = [];
  if (uRaam !== undefined || ggl !== undefined) {
    kozijnen.push({
      patroon: ALLES,
      soort: "raam",
      ...(uRaam === undefined ? {} : { u_w: uRaam }),
      ...(ggl === undefined ? {} : { ggl }),
    });
  }
  if (uDeur !== undefined) kozijnen.push({ patroon: ALLES, soort: "deur", u_w: uDeur });
  if (kozijnen.length) context.kozijnen = kozijnen;

  const zones = parseZones(form.rekenzones, errors);
  if (zones.length) context.rekenzones = zones;

  return { context: Object.keys(context).length ? context : null, errors };
}
