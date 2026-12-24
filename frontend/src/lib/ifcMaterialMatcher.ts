/**
 * IFC material name → materialsDatabase matcher.
 *
 * Matching strategy (layered):
 * 1. Exact: normalized name matches material.id or material.name
 * 2. NAA.K.T.: `naam_kenmerk_toepassing` via een vaste tabel (`naaktMaterials.ts`);
 *    bij een onbekend kenmerk soms op de hoofdgroep, dan als "heuristic"
 * 3. Keyword overlap: tokenize IFC name, match against material keywords[]
 * 4. Heuristic: patroon → een vast material-id
 * 5. Geen koppeling: confidence "none" met een `reason`
 *
 * Een naam die alleen zegt dat het isolatie is (of "ntb") krijgt geen
 * materiaal. Liever een open punt dan een verkeerde lambda.
 */
import {
  getMaterialById,
  MATERIALS_DATABASE,
  type Material,
} from "./materialsDatabase";
import { lookupNaakt } from "./naaktMaterials";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type MatchConfidence = "exact" | "keyword" | "heuristic" | "none";

/**
 * Waarom er geen koppeling is:
 *  - "te_bepalen": de naam laat het materiaal open (`ntb`, `generiek`, "Isolatie");
 *  - "onbekend_kenmerk": NAA.K.T.-naam zonder eenduidig databasemateriaal;
 *  - "onbekend": geen trefwoord herkend.
 */
export type NoMatchReason = "te_bepalen" | "onbekend_kenmerk" | "onbekend";

export const NO_MATCH_TEXT: Record<NoMatchReason, string> = {
  te_bepalen: "materiaal nog te bepalen",
  onbekend_kenmerk: "geen eenduidig materiaal in de database",
  onbekend: "geen match",
};

export interface MaterialMatch {
  material: Material | null;
  confidence: MatchConfidence;
  /** Alleen gezet zonder koppeling. */
  reason?: NoMatchReason;
  /** Matched IFC material name (for display). */
  ifcName: string;
}

// ---------------------------------------------------------------------------
// Heuristic patterns (NL + EN) → vast material-id
// ---------------------------------------------------------------------------

/**
 * Elk patroon wijst naar een bewust gekozen materiaal, niet naar "het eerste
 * uit de categorie". Woorden waarvoor de database uiteenlopende lambda's heeft
 * (metselwerk, metaal) staan er niet in: die blijven open.
 */
const HEURISTICS: [RegExp, string][] = [
  [/spouw|cavity|air.?gap|luchtlaag/i, "spouw-spouw-niet-gevent-rd-0-17"],
  [/kalkzandsteen|\bkzs\b/i, "metselwerk-kalkzandsteen"],
  [/breedplaat/i, "beton-breedplaatvloer"],
  [/kanaalplaat/i, "beton-kanaalplaatvloer"],
  [/cementdekvloer/i, "beton-cementdekvloer"],
  [/concrete|beton/i, "beton-beton-gewapend"],
  [/polyiso/i, "isolatie-kunststof-pir"],
  [/polyurethaan|polyurethane/i, "isolatie-kunststof-pur"],
  [/styrofoam/i, "isolatie-kunststof-xps"],
  [/polystyreen|polystyrene/i, "isolatie-kunststof-eps"],
  [/steenwol|stone.?wool|rockwool/i, "isolatie-mineraal-steenwol-hoge-dichtheid"],
  [/glaswol|glass.?wool/i, "isolatie-mineraal-glaswol"],
  [/mineral.?wool|minerale?.?wol/i, "isolatie-mineraal-minerale-wol-dekens"],
  [/cellulose/i, "isolatie-natuurlijk-cellulose-inblaas"],
  [/hennep|hemp/i, "isolatie-natuurlijk-hennep"],
  [/kurk|\bcork\b/i, "isolatie-natuurlijk-kurk-platen"],
  [/\bvlas\b|\bflax\b/i, "isolatie-natuurlijk-vlas"],
  [/schapenwol|sheep/i, "isolatie-natuurlijk-schapenwol"],
  [/multiplex|plywood/i, "hout-hardhout-multiplex"],
  [/loofhout/i, "hout-loofhout"],
  [/hout|wood|timber/i, "hout-naaldhout"],
  [/gyproc|plasterboard|gypsum|gips/i, "plaatmateriaal-gipskartonplaat"],
  [/bitumen/i, "folie-overig-bitumen-app"],
  [/folie|\bfilm\b|membrane|membraan|damprem|vapou?r.?barrier/i, "folie-dampremmend-pe-folie-0-15mm"],
  [/stuc|plaster|pleister/i, "afwerking-stucwerk-gips"],
  [/\brender\b/i, "afwerking-stucwerk-kalk-cement"],
  [/staal|steel/i, "metaal-staal"],
  [/aluminium|aluminum/i, "metaal-aluminium"],
  [/\bzink|\bzinc/i, "metaal-zink"],
  [/koper|copper/i, "metaal-koper"],
  [/glas|glass/i, "glas-glas-float"],
  [/parket|parquet/i, "vloer-parket-massief"],
  [/laminaat|laminate/i, "vloer-laminaat"],
  [/tegels|tiles/i, "afwerking-tegelwerk-keramisch"],
];

/** Zegt de naam dat het isolatie is? "Isolatiesteen" en "isolatiebeton" zijn dat niet. */
const MENTIONS_INSULATION = /isolatie(?!steen|beton|glas)|insulation/;

/** Isolerende materialen buiten de drie isolatiecategorieen. */
const INSULATING_IDS: ReadonlySet<string> = new Set([
  "plaatmateriaal-cellulair-glas-foamglas",
  "hout-zachtboard",
  "hout-houtwolcement",
]);

/** Woorden zonder materiaalinformatie; tellen niet mee in de score. */
const NEUTRAL_TOKENS: ReadonlySet<string> = new Set([
  "ntb", "generiek", "isolatie", "isolatiemateriaal", "insulation", "thermisch", "thermische",
  "thermal", "mm",
]);

/** Zuivere aluminiumfolie is alleen bedoeld als de naam ook folie zegt. */
const ALU_FOIL_ID = "folie-overig-aluminium-pure-folie";
const MENTIONS_FOIL = /folie|foil/;

// ---------------------------------------------------------------------------
// Token aliases (vreemde/afgekorte namen -> database-trefwoorden)
// ---------------------------------------------------------------------------

/**
 * Een IFC-token dat in de database niet voorkomt, wordt vervangen door
 * database-trefwoorden. Bewust hier en niet in `materialsDatabase.ts`: die is
 * de bron voor de pyrevit-JSON-generator.
 *  - "holz" (Duits) -> generiek (naald)hout.
 *  - "cempanel" (cement panel) -> cementgebonden plaat: "cement" + "plaat"
 *    scoort samen hoger dan elke mortel/dekvloer met alleen "cement".
 */
const TOKEN_ALIASES: Record<string, string[]> = {
  holz: ["naaldhout"],
  cempanel: ["cement", "plaat"],
};

/** Cellulair glas (Foamglas) is isolatie; "glas" alleen betekent beglazing. */
const CELLULAR_GLASS_ID = "plaatmateriaal-cellulair-glas-foamglas";
const MENTIONS_CELLULAR_GLASS = /foam|cellulair|cellular/;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Normalize a string for comparison: lowercase, strip accents, reduce whitespace. */
function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[_\-\/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Tokenize into words. */
function tokenize(s: string): string[] {
  return normalize(s).split(/\s+/).filter((t) => t.length > 1);
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

/**
 * Match a single IFC material name to the best material from the database.
 */
export function matchIfcMaterial(ifcName: string): MaterialMatch {
  const normalizedName = normalize(ifcName);
  const tokens = tokenize(ifcName)
    .filter((t) => !NEUTRAL_TOKENS.has(t))
    .flatMap((t) => TOKEN_ALIASES[t] ?? [t]);
  const mentionsCellularGlass = MENTIONS_CELLULAR_GLASS.test(normalizedName);
  const mentionsInsulation = MENTIONS_INSULATION.test(normalizedName);
  const none = (reason: NoMatchReason): MaterialMatch => ({
    material: null,
    confidence: "none",
    reason,
    ifcName,
  });
  /** Een naam met "isolatie" mag alleen op een isolatiemateriaal uitkomen. */
  const isPlausible = (m: Material): boolean =>
    !mentionsInsulation || m.category.startsWith("isolatie_") || INSULATING_IDS.has(m.id);

  // Strategy 1: Exact match on id or name
  for (const m of MATERIALS_DATABASE) {
    if (normalize(m.id) === normalizedName || normalize(m.name) === normalizedName) {
      return { material: m, confidence: "exact", ifcName };
    }
  }

  // Strategy 2: NAA.K.T.-naam. Een herkende vorm valt nooit door naar de score.
  const naakt = lookupNaakt(ifcName);
  if (naakt.kind === "gekoppeld" || naakt.kind === "hoofdgroep") {
    const material = getMaterialById(naakt.materialId);
    const confidence = naakt.kind === "gekoppeld" ? "keyword" : "heuristic";
    return material ? { material, confidence, ifcName } : none("onbekend_kenmerk");
  }
  if (naakt.kind !== "geen_naakt") return none(naakt.kind);

  // Strategy 3: Keyword overlap scoring.
  //
  // A token that is EXACTLY equal to a database keyword (or name-token) is a far
  // stronger signal than a mere substring hit, so it is weighted 3×. This makes
  // a specific match (e.g. "pir" → PIR) decisively beat a generic substring hit
  // (e.g. "isolatie" landing inside another material's keyword). Per token we
  // take the strongest contribution across the whole haystack.
  const EXACT_WEIGHT = 3;
  let bestMatch: Material | null = null;
  let bestScore = 0;

  for (const m of MATERIALS_DATABASE) {
    // "glas"/"glas_helder" is beglazing, geen Foamglas-isolatie.
    if (m.id === CELLULAR_GLASS_ID && !mentionsCellularGlass) continue;
    if (m.id === ALU_FOIL_ID && !MENTIONS_FOIL.test(normalizedName)) continue;
    if (!isPlausible(m)) continue;
    const haystack = [normalize(m.name), ...m.keywords.map(normalize)];
    // name + each keyword split into individual words for exact token comparison.
    const haystackTokens = new Set(
      haystack.flatMap((h) => h.split(/\s+/)).filter((t) => t.length > 1),
    );
    let score = 0;
    for (const token of tokens) {
      let tokenScore = 0;
      if (haystackTokens.has(token)) {
        // Exact token == keyword/name-word match: strongest signal.
        tokenScore = token.length * EXACT_WEIGHT;
      } else {
        // Fall back to substring containment (e.g. "baksteen" in "gevelbaksteen").
        for (const h of haystack) {
          if (h.includes(token)) {
            tokenScore = token.length;
            break;
          }
        }
      }
      score += tokenScore;
      // Gelijke stand: "glaswol" is het materiaal Glaswol, niet de dekens die
      // glaswol als trefwoord hebben.
      if (token === haystack[0]) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMatch = m;
    }
  }

  // Require a meaningful overlap: ≥5 weighted chars. An exact keyword hit of
  // ≥2 chars (×3 = 6) clears this on its own; substring hits need ≥5 chars.
  if (bestMatch && bestScore >= 5) {
    return { material: bestMatch, confidence: "keyword", ifcName };
  }

  // Strategy 4: Heuristic
  for (const [pattern, id] of HEURISTICS) {
    if (!pattern.test(ifcName)) continue;
    const material = getMaterialById(id);
    if (material && isPlausible(material)) {
      return { material, confidence: "heuristic", ifcName };
    }
  }

  // Strategy 5: No match
  return none(mentionsInsulation ? "te_bepalen" : "onbekend");
}

/**
 * Match multiple IFC material names, returning an array of matches
 * in the same order.
 */
export function matchIfcMaterials(
  ifcNames: string[],
): MaterialMatch[] {
  return ifcNames.map(matchIfcMaterial);
}
