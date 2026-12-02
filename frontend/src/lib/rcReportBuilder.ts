/**
 * Bouwt BM Reports JSON data op vanuit Rc-calculator state.
 *
 * Output conform report.schema.json (OpenAEC Reports API).
 * Secties: constructie-beschrijving, lagen-opbouw, thermische samenvatting,
 * Glaser-analyse, jaarlijkse vochtbalans.
 */

import { organisatieNaam } from "../store/organisatieStore";
import type { MaterialType, VerticalPosition } from "../types";
import {
  CATALOGUE_CATEGORY_LABELS,
  type CatalogueCategory,
} from "./constructionCatalogue";
import type { GlaserResult } from "./glaserCalculation";
import { glaserBalanceNote, glaserMethodSentence } from "./glaserBalanceNote";
import { generateGlaserSvg, svgToPngBase64 } from "./glaserSvg";
import { generateMoistureYearSvg } from "./moistureYearSvg";
import {
  DYNAMIC_EXPLANATIONS,
  DYNAMIC_KERNEL_VERSION,
  type DynamicResult,
  INHOMOGENEOUS_NOTE,
} from "./dynamicThermal";
import { deriveDynamicMethodLabel } from "./dynamicVerification";
import { isLambdaWarning, lambdaReportSuffix } from "./layerLambda";
import type { LayerInput, RcResult } from "./rcCalculation";
import { RC_MIN_BOUWBESLUIT } from "./rcCalculation";
import {
  YEARLY_MOISTURE_NOT_APPLICABLE_NOTE,
  type YearlyMoistureResult,
  describeInternalClimate,
} from "./yearlyMoistureCalculation";
import {
  HUMIDITY_CLASS_TABLE_VERIFIED,
  HUMIDITY_CLASS_UNVERIFIED_NOTE,
  describeDeltaPTable,
} from "./humidityClasses";

const POSITION_LABELS: Record<VerticalPosition, string> = {
  wall: "Wand",
  floor: "Vloer",
  ceiling: "Plafond/dak",
};

const MATERIAL_TYPE_LABELS: Record<MaterialType, string> = {
  masonry: "Steenachtig",
  non_masonry: "Niet-steenachtig",
};

/** ISO date string for today. */
function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface RcReportInput {
  name: string;
  category: CatalogueCategory;
  materialType: MaterialType;
  position: VerticalPosition;
  layers: LayerInput[];
  rcResult: RcResult;
  glaserResult: GlaserResult;
  moistureResult: YearlyMoistureResult | null;
  thetaI: number;
  thetaE: number;
  rhI: number;
  rhE: number;
  /** Gekozen KNMI-klimaat voor de jaarlijkse vochtbalans, bv.
   *  "De Bilt — 1991-2020 (normaal)". Alleen relevant voor de vochtsectie. */
  climateLabel?: string;
  /** Is de jaarbalans van toepassing (grenst aan buitenlucht)? Default true. */
  moistureApplies?: boolean;
  /** Dynamische eigenschappen (methode NEN-EN-ISO 13786, indicatief). */
  dynamicResult?: DynamicResult;
}

/** Build BM Reports JSON from Rc-calculator state. */
export async function buildRcReportData(input: RcReportInput): Promise<Record<string, unknown>> {
  const today = todayIso();
  const title = input.name || "Constructie-analyse";

  return {
    template: "standaard_rapport",
    format: "A4",
    orientation: "portrait",
    project: title,
    author: organisatieNaam(),
    date: today,
    version: "1.0",
    status: "CONCEPT",

    cover: {
      subtitle: "Constructie-analyse conform NEN-EN-ISO 6946 / 13788",
    },

    colofon: {
      enabled: true,
      adviseur_bedrijf: organisatieNaam(),
      normen:
        "NEN-EN-ISO 6946 (Rc/U-waarde), NEN-EN-ISO 13788 (Glaser/vochtbalans)",
      datum: today,
      status_colofon: "CONCEPT",
      revision_history: [
        {
          version: "1.0",
          date: today,
          author: "",
          description: "Eerste opzet",
        },
      ],
    },

    toc: {
      enabled: true,
      title: "Inhoudsopgave",
      max_depth: 2,
    },

    sections: [
      buildDescriptionSection(input),
      buildLayersSection(input),
      buildThermalSection(input),
      ...(input.dynamicResult ? [buildDynamicSection(input.dynamicResult)] : []),
      await buildGlaserSection(input),
      ...(input.moistureResult ? [await buildMoistureSection(input)] : []),
      ...(input.moistureApplies === false ? [buildMoistureNotApplicableSection()] : []),
    ],

    backcover: { enabled: true },

    metadata: {
      engine: "rc-calculator",
      generated_at: new Date().toISOString(),
    },
  };
}

/** Sectie 1: Constructie-beschrijving. */
function buildDescriptionSection(input: RcReportInput): Record<string, unknown> {
  return {
    title: "Constructie-beschrijving",
    level: 1,
    content: [
      {
        type: "table",
        title: "Algemeen",
        headers: ["Parameter", "Waarde"],
        rows: [
          ["Naam", input.name || "Naamloos"],
          ["Categorie", CATALOGUE_CATEGORY_LABELS[input.category] ?? input.category],
          ["Positie", POSITION_LABELS[input.position]],
          ["Materiaaltype", MATERIAL_TYPE_LABELS[input.materialType]],
          ["Totale dikte", `${input.glaserResult.totalThickness} mm`],
          ["Aantal lagen", String(input.layers.filter((l) => l.materialId).length)],
        ],
      },
    ],
  };
}

/** Sectie 2: Lagen-opbouw. */
export function buildLayersSection(
  input: Pick<RcReportInput, "rcResult">,
): Record<string, unknown> {
  const { rcResult } = input;

  const layerRows: string[][] = [];

  // Rsi
  layerRows.push(["Rsi (binnenoppervlakteweerstand)", "\u2014", "\u2014", rcResult.rSi.toFixed(2)]);

  // Lagen
  for (const layerResult of rcResult.layers) {
    const natSuffix = lambdaReportSuffix(layerResult.lambdaCondition);
    const lambdaStr = layerResult.lambda !== null
      ? `${layerResult.lambda.toFixed(3)}${natSuffix}`
      : "\u2014";
    const thicknessStr = layerResult.thickness > 0 ? String(layerResult.thickness) : "\u2014";
    let nameStr = layerResult.name;
    if (layerResult.studFraction !== undefined) {
      nameStr += ` (inhomogeen, f_stijl=${(layerResult.studFraction * 100).toFixed(1)}%)`;
    }
    const rStr = layerResult.rEffective !== undefined
      ? `${layerResult.rEffective.toFixed(3)} (eff.)`
      : layerResult.r.toFixed(3);
    layerRows.push([
      nameStr,
      thicknessStr,
      lambdaStr,
      rStr,
    ]);
  }

  // Rse
  layerRows.push(["Rse (buitenoppervlakteweerstand)", "\u2014", "\u2014", rcResult.rSe.toFixed(2)]);

  return {
    title: "Lagen-opbouw",
    level: 1,
    content: [
      {
        type: "table",
        title: "Constructielagen",
        headers: ["Materiaal", "Dikte [mm]", "\u03BB [W/(m·K)]", "R [m²K/W]"],
        rows: layerRows,
      },
      {
        type: "paragraph",
        text:
          "λ per laag: bij een constructie die grenst aan buiten, grond of onverwarmde " +
          "ruimte rekenen lagen aan de buitenzijde van de buitenste isolatielaag of spouw " +
          "met λ voor overige toepassingen (nat), de overige lagen met λ voor droog " +
          "binnenmilieu. Tussen verwarmde ruimten geldt overal λ droog binnenmilieu. " +
          "Water rekent als grond. Per laag kan handmatig nat of droog zijn gekozen; dat " +
          "staat in de tabel en hieronder gemeld. " +
          "Bron: NTA 8800:2025+C1:2026 bijlage E (metselwerk).",
      },
      ...(rcResult.lambdaNotes ?? []).map((note) => ({
        type: "paragraph",
        text: isLambdaWarning(note) ? `<b>${note}</b>` : `<i>${note}</i>`,
      })),
    ],
  };
}

/** Sectie 3: Thermische samenvatting. */
function buildThermalSection(input: RcReportInput): Record<string, unknown> {
  const { rcResult, position } = input;
  const rcMin = RC_MIN_BOUWBESLUIT[position];
  const voldoet = rcResult.rc >= rcMin;

  const summaryRows: string[][] = [
    ["Rc (constructieweerstand)", `${rcResult.rc.toFixed(2)} m²K/W`],
    ["R_totaal (incl. Rsi + Rse)", `${rcResult.rTotal.toFixed(2)} m²K/W`],
    ["U-waarde", `${rcResult.uValue.toFixed(3)} W/(m²·K)`],
  ];

  // Voeg inhomogene-laag resultaten toe indien aanwezig
  if (rcResult.rUpper !== undefined && rcResult.rLower !== undefined) {
    summaryRows.push(
      ["R'_T (bovengrens)", `${rcResult.rUpper.toFixed(3)} m²K/W`],
      ["R''_T (ondergrens)", `${rcResult.rLower.toFixed(3)} m²K/W`],
    );
    if (rcResult.ratio !== undefined) {
      const ratioOk = rcResult.ratio < 1.5;
      summaryRows.push([
        "Ratio R'_T / R''_T",
        `${rcResult.ratio.toFixed(3)} ${ratioOk ? "\u2714 < 1.5" : "\u2718 > 1.5"}`,
      ]);
    }
  }

  if (rcResult.deltaUf !== undefined && rcResult.deltaUf > 0) {
    summaryRows.push(
      ["\u0394U_f (bevestigingsmiddelen)", `${rcResult.deltaUf.toFixed(4)} W/(m²·K)`],
      ["U gecorrigeerd", `${(rcResult.uValue + rcResult.deltaUf).toFixed(3)} W/(m²·K)`],
    );
  }

  return {
    title: "Thermische prestatie",
    level: 1,
    content: [
      {
        type: "table",
        title: "Samenvatting",
        headers: ["Parameter", "Waarde"],
        rows: summaryRows,
      },
      { type: "spacer", height_mm: 4 },
      {
        type: "table",
        title: "Toetsing Bouwbesluit 2024",
        headers: ["Eis", "Waarde", "Resultaat"],
        rows: [
          [
            `Rc \u2265 ${rcMin} m²K/W`,
            `${rcResult.rc.toFixed(2)} m²K/W`,
            voldoet ? "\u2714 Voldoet" : "\u2718 Voldoet niet",
          ],
        ],
      },
    ],
  };
}

/** Sectie 3b: Zomer / dynamisch (alleen getallen en uitleg, geen oordeel). */
export function buildDynamicSection(result: DynamicResult): Record<string, unknown> {
  const content: Record<string, unknown>[] = [
    {
      type: "paragraph",
      text:
        `Dynamische eigenschappen bij een periode van 24 uur; ${deriveDynamicMethodLabel()}. ` +
        "Zelfde lagen en oppervlakteweerstanden als de Rc-berekening. " +
        `Rekenkern dynamisch versie ${DYNAMIC_KERNEL_VERSION}.`,
    },
  ];
  if (!result.ok) {
    content.push({ type: "paragraph", text: result.reason });
  } else {
    const p = result.props;
    content.push({
      type: "table",
      title: "Zomer / dynamisch",
      headers: ["Grootheid", "Waarde"],
      rows: [
        ["Faseverschuiving (tijdsverschuiving van Y12)", `${p.timeShift12.toFixed(1)} h`],
        ["Dempingsfactor f = |Y12| / U", p.decrementFactor.toFixed(3)],
        ["|Y12| periodieke warmtedoorgangscoëfficiënt", `${p.y12.toFixed(3)} W/(m²·K)`],
        ["U (stationair, homogene opbouw)", `${p.uSteady.toFixed(3)} W/(m²·K)`],
        ["|Y11| admittantie binnenzijde", `${p.y11.toFixed(2)} W/(m²·K), ${p.timeShift11.toFixed(1)} h`],
        ["|Y22| admittantie buitenzijde", `${p.y22.toFixed(2)} W/(m²·K), ${p.timeShift22.toFixed(1)} h`],
        ["κ1 oppervlaktewarmtecapaciteit binnenzijde", `${p.kappa1.toFixed(1)} kJ/(m²·K)`],
        ["κ2 oppervlaktewarmtecapaciteit buitenzijde", `${p.kappa2.toFixed(1)} kJ/(m²·K)`],
      ],
    });
    for (const text of [
      DYNAMIC_EXPLANATIONS.timeShift,
      DYNAMIC_EXPLANATIONS.decrement,
      DYNAMIC_EXPLANATIONS.y12,
      DYNAMIC_EXPLANATIONS.kappa1,
    ]) {
      content.push({ type: "paragraph", text });
    }
    const notes: string[] = [];
    if (result.inhomogeneousIgnored) notes.push(INHOMOGENEOUS_NOTE);
    if (result.neglectedLayers.length > 0) {
      notes.push(`Thermisch verwaarloosd (folie zonder λ): ${result.neglectedLayers.join(", ")}.`);
    }
    if (notes.length > 0) content.push({ type: "paragraph", text: notes.join(" ") });
  }
  return { title: "Zomer / dynamisch (indicatief)", level: 1, content };
}

/** Sectie 4: Glaser-analyse. */
async function buildGlaserSection(input: RcReportInput): Promise<Record<string, unknown>> {
  const { glaserResult, thetaI, thetaE, rhI, rhE } = input;

  // Uitleg Glaser (stationair, extreme maand) versus jaarbalans (bepalend), gelijk aan het scherm.
  const note = glaserBalanceNote(glaserResult.hasCondensation, input.moistureResult, thetaE, rhE);

  const condensText = glaserResult.hasCondensation
    ? "<b>Condensatie bij de stationaire ontwerpconditie.</b> De werkelijke dampdruk overschrijdt " +
      "de verzadigingsdruk op \u00E9\u00E9n of meer grensvlakken. " +
      `<i>${note.text}</i>`
    : `Geen condensatie bij de stationaire ontwerpconditie. <i>${note.text}</i>`;

  // Interface points table
  const pointRows = glaserResult.interfacePoints.map((p) => [
    String(Math.round(p.x)),
    p.temperature.toFixed(1),
    String(Math.round(p.pSat)),
    String(Math.round(p.pActual)),
    p.pActual >= p.pSat ? "Condensatie" : "OK",
  ]);

  // Generate Glaser SVG diagram → convert to PNG for PyMuPDF compatibility
  const glaserSvg = generateGlaserSvg(glaserResult, thetaI, thetaE);
  let glaserImageBlock: Record<string, unknown> | null = null;
  if (glaserSvg) {
    try {
      const pngBase64 = await svgToPngBase64(glaserSvg);
      glaserImageBlock = {
        type: "image",
        src: {
          data: pngBase64,
          media_type: "image/png",
        },
        caption: `Dampspanningsverloop door de constructie (indicatief, ontwerpcondities θe = ${thetaE} °C)`,
        width_mm: 170,
        alignment: "center",
      };
    } catch {
      // SVG → PNG conversion failed, skip diagram
    }
  }

  return {
    title: "Dampspanningsanalyse (Glaser)",
    level: 1,
    content: [
      {
        type: "paragraph",
        text:
          `<b>Indicatief, ontwerpcondities θe = ${thetaE} °C</b> (stationair). ` +
          glaserMethodSentence(thetaE, rhE),
      },
      { type: "spacer", height_mm: 2 },
      {
        type: "table",
        title: "Klimaatcondities",
        headers: ["Parameter", "Waarde"],
        rows: [
          ["Temperatuur binnen (θ_i)", `${thetaI} °C`],
          ["Relatieve vochtigheid binnen (RV_i)", `${rhI}%`],
          ["Temperatuur buiten (θ_e)", `${thetaE} °C`],
          ["Relatieve vochtigheid buiten (RV_e)", `${rhE}%`],
          ["Dampdruk binnen (p_i)", `${Math.round(glaserResult.pI)} Pa`],
          ["Dampdruk buiten (p_e)", `${Math.round(glaserResult.pE)} Pa`],
        ],
      },
      { type: "spacer", height_mm: 4 },
      ...(glaserImageBlock ? [glaserImageBlock, { type: "spacer", height_mm: 4 }] : []),
      {
        type: "table",
        title: "Dampdrukverloop per grensvlak",
        headers: ["Positie [mm]", "θ [°C]", "p_sat [Pa]", "p_act [Pa]", "Status"],
        rows: pointRows,
      },
      { type: "spacer", height_mm: 4 },
      {
        type: "paragraph",
        text: condensText,
      },
    ],
  };
}

/** Sectie 5 als de jaarbalans niet van toepassing is (geen buitenklimaat). */
function buildMoistureNotApplicableSection(): Record<string, unknown> {
  return {
    title: "Jaarlijkse vochtbalans",
    level: 1,
    content: [
      {
        type: "paragraph",
        text:
          `${YEARLY_MOISTURE_NOT_APPLICABLE_NOTE} De constructie grenst niet aan ` +
          "buitenlucht; de maandmethode volgens NEN-EN-ISO 13788 rekent met het " +
          "buitenklimaat aan de koude zijde en is hier niet doorgerekend.",
      },
    ],
  };
}

/** Sectie 5: Jaarlijkse vochtbalans. */
async function buildMoistureSection(input: RcReportInput): Promise<Record<string, unknown>> {
  const mr = input.moistureResult;
  if (!mr) return { title: "Vochtbalans", level: 1, content: [] };

  const STATUS_LABELS: Record<string, string> = {
    dry: "Droog",
    condensation: "Condensatie",
    drying: "Droging",
  };

  const monthRows = mr.months.map((m) => [
    m.month,
    m.thetaE.toFixed(1),
    String(m.rhE),
    String(Math.round(m.pi)),
    m.thetaC.toFixed(1),
    String(Math.round(m.pSatC)),
    String(Math.round(m.pC)),
    m.gc.toFixed(1),
    m.ma.toFixed(1),
    STATUS_LABELS[m.status] ?? m.status,
  ]);

  const riskText = mr.hasRisk
    ? "<b>Schimmelrisico:</b> Vocht is langer dan 90 dagen aanwezig."
    : mr.maxMa > 0.1
      ? "Tijdelijk vochtophoping, maar constructie droogt uit binnen \u00E9\u00E9n jaar."
      : "Geen vochtophoping. Constructie blijft droog over het jaar.";

  // Generate moisture year chart SVG → convert to PNG for PyMuPDF compatibility
  const moistureSvg = generateMoistureYearSvg(mr);
  let moistureImageBlock: Record<string, unknown> | null = null;
  if (moistureSvg) {
    try {
      const pngBase64 = await svgToPngBase64(moistureSvg);
      moistureImageBlock = {
        type: "image",
        src: {
          data: pngBase64,
          media_type: "image/png",
        },
        caption: "Vochthuishouding over het jaar",
        width_mm: 170,
        alignment: "center",
      };
    } catch {
      // SVG → PNG conversion failed, skip chart
    }
  }

  return {
    title: "Jaarlijkse vochtbalans (NEN-EN-ISO 13788)",
    level: 1,
    content: [
      ...(input.climateLabel
        ? [
            {
              type: "paragraph",
              text: `Gebruikt buitenklimaat (KNMI): <b>${input.climateLabel}</b>.`,
            },
            { type: "spacer", height_mm: 2 },
          ]
        : []),
      {
        type: "paragraph",
        text: `Binnenklimaat: <b>${describeInternalClimate(mr.internal)}</b>.`,
      },
      ...(mr.internal.mode === "class"
        ? [
            {
              type: "paragraph",
              text:
                `Gebruikte Δp-tabel (NEN-EN-ISO 13788 bijlage A): ${describeDeltaPTable()}` +
                (HUMIDITY_CLASS_TABLE_VERIFIED ? "" : ` <b>${HUMIDITY_CLASS_UNVERIFIED_NOTE}</b>`),
            },
          ]
        : []),
      { type: "spacer", height_mm: 2 },
      {
        type: "paragraph",
        text: `Condensatievlak: tussen <b>${mr.planeInnerLayer}</b> en <b>${mr.planeOuterLayer}</b> (positie ${mr.planePosition} mm vanaf binnen).`,
      },
      { type: "spacer", height_mm: 2 },
      {
        type: "table",
        title: "Maandelijkse vochtbalans",
        headers: [
          "Maand",
          "θ_e [°C]",
          "RV [%]",
          "p_i [Pa]",
          "θ_c [°C]",
          "p_sat [Pa]",
          "p_c [Pa]",
          "g_c [g/m²]",
          "M_a [g/m²]",
          "Status",
        ],
        rows: monthRows,
      },
      { type: "spacer", height_mm: 4 },
      ...(moistureImageBlock ? [moistureImageBlock, { type: "spacer", height_mm: 4 }] : []),
      {
        type: "table",
        title: "Samenvatting",
        headers: ["Parameter", "Waarde"],
        rows: [
          ["Max. vochtophoping", `${mr.maxMa.toFixed(1)} g/m²`],
          ["Nat dagen", `${mr.wetDays} dagen`],
          ["Droogt volledig uit", mr.driesOut ? "Ja" : "Nee"],
          ["Schimmelrisico", mr.hasRisk ? "Ja" : "Nee"],
        ],
      },
      { type: "spacer", height_mm: 2 },
      {
        type: "paragraph",
        text: riskText,
      },
    ],
  };
}
