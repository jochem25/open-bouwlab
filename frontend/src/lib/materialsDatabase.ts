/**
 * Materialendatabase voor constructie-opbouwen.
 *
 * Bron: DIN 4108-4, NEN-EN ISO 10456, fabrikantspecs.
 * Gemigreerd uit pyRevit materialen_database.json v2.0
 */

export type MaterialCategory =
  | "spouw"
  | "mortel"
  | "natuursteen"
  | "metselwerk"
  | "beton"
  | "plaatmateriaal"
  | "hout"
  | "isolatie_mineraal"
  | "isolatie_kunststof"
  | "isolatie_natuurlijk"
  | "folie"
  | "afwerking"
  | "vloer"
  | "metaal"
  | "kunststof"
  | "glas"
  | "overig";

export interface Material {
  id: string;
  name: string;
  category: MaterialCategory;
  /** Merknaam of null voor generieke materialen. */
  brand: string | null;
  /** Warmtegeleidingscoëfficiënt [W/(m·K)]. null voor folies/spouwen. */
  lambda: number | null;
  /** Warmtegeleidingscoëfficiënt nat/vochtig [W/(m·K)]. null = niet beschikbaar. */
  lambdaWet: number | null;
  /** Dampweerstandsfactor [-]. */
  mu: number;
  /** Dichtheid [kg/m³]. null voor folies. */
  rho: number | null;
  /** Vaste Rd-waarde [m²·K/W] voor spouwen/folies. null = bereken via d/λ. */
  rdFixed: number | null;
  /** Vaste sd-waarde [m] voor folies/membranen. null = bereken via mu × d. */
  sdFixed: number | null;
  /** Bron van sdFixed als die is vastgelegd. `null` = niet vastgelegd. */
  sdSource?: MaterialValueSource | null;
  /**
   * Lineaire thermische uitzettingscoëfficiënt α in **10⁻⁶/K** (µm/m per K).
   * `null` = niet relevant of onbekend (minerale/natuurlijke isolatie, folies,
   * spouwen, los grondmateriaal — zie `lib/uitzettingCalculation.ts`).
   * Voor hout is dit de waarde in lengterichting; dwars op de vezel is de
   * uitzetting 5-10× hoger en domineert vochtwerking (zie de vocht-sectie
   * van de uitzettingstool).
   */
  alpha?: number | null;
  /**
   * Soortelijke warmte c [J/(kg·K)]. `null`/afwezig = onbekend: een
   * dynamische berekening (NEN-EN-ISO 13786) van een opbouw met dit
   * materiaal is dan niet mogelijk; er wordt nooit stil een waarde ingevuld.
   */
  c?: number | null;
  /** Bron van c (korte bronnaam + betrouwbaarheid). `null` als c onbekend is. */
  cSource?: MaterialValueSource | null;
  /**
   * Bron van λ (en λ nat) als die is vastgelegd (correctie O-2026-11-28-01
   * stap B, bijv. "NTA 8800:2025+C1:2026 tabel E.16"). `null` = niet vastgelegd.
   */
  lambdaSource?: MaterialValueSource | null;
  /** Zoektermen voor fuzzy search. */
  keywords: string[];
  /** Is dit een ingebouwd materiaal? */
  isBuiltIn?: boolean;
  /** Optioneel: specifiek NEN 47 hatch pattern ID (override category default). */
  hatchPattern?: string;
}

/**
 * Betrouwbaarheid van een materiaalwaarde (indeling van de materiaaltoets
 * van 04-11-2026):
 * - `norm`: NEN-EN-ISO 10456 / EN 1745 / EN 12524 via een officiele of
 *   letterlijke reproductie;
 * - `fabrikant`: DoP, ETA of technisch datablad van een concreet product;
 * - `literatuur`: vakliteratuur of onderzoeksrapport;
 * - `indicatief`: geen bevestigde bron, afgeleid of naar analogie.
 */
export type ValueReliability = "norm" | "fabrikant" | "literatuur" | "indicatief";

export interface MaterialValueSource {
  /** Korte bronnaam, bijv. "NEN-EN-ISO 10456:2007" of "CAT-EC §3.4.2". */
  bron: string;
  betrouwbaarheid: ValueReliability;
}

export const MATERIAL_CATEGORY_LABELS: Record<MaterialCategory, string> = {
  spouw: "Spouw",
  mortel: "Mortel",
  natuursteen: "Natuursteen",
  metselwerk: "Metselwerk",
  beton: "Beton",
  plaatmateriaal: "Plaatmateriaal",
  hout: "Hout",
  isolatie_mineraal: "Isolatie — mineraal",
  isolatie_kunststof: "Isolatie — kunststof",
  isolatie_natuurlijk: "Isolatie — natuurlijk",
  folie: "Folie / membraan",
  afwerking: "Afwerking",
  vloer: "Vloer",
  metaal: "Metaal",
  kunststof: "Kunststof",
  glas: "Glas",
  overig: "Overig",
};

/** Display-volgorde categorieën in MaterialPicker. */
export const MATERIAL_CATEGORY_ORDER: MaterialCategory[] = [
  "metselwerk",
  "beton",
  "hout",
  "plaatmateriaal",
  "isolatie_mineraal",
  "isolatie_kunststof",
  "isolatie_natuurlijk",
  "spouw",
  "folie",
  "afwerking",
  "vloer",
  "mortel",
  "natuursteen",
  "metaal",
  "kunststof",
  "glas",
  "overig",
];

/** Slug generator: lowercase, replace spaces/special chars with dashes. */
function slug(category: string, name: string): string {
  const base = `${category}-${name}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return base;
}

/** Map JSON categorie → TypeScript MaterialCategory. */
function mapCategory(cat: string): MaterialCategory {
  const mapping: Record<string, MaterialCategory> = {
    "Spouw": "spouw",
    "Mortel": "mortel",
    "Natuursteen": "natuursteen",
    "Metselwerk": "metselwerk",
    "Beton": "beton",
    "Plaatmateriaal": "plaatmateriaal",
    "Hout": "hout",
    "Isolatie - Mineraal": "isolatie_mineraal",
    "Isolatie - Kunststof": "isolatie_kunststof",
    "Isolatie - Natuurlijk": "isolatie_natuurlijk",
    "Folie - Dampremmend": "folie",
    "Folie - Miofol": "folie",
    "Folie - Pro Clima": "folie",
    "Folie - Overig": "folie",
    "Afwerking": "afwerking",
    "Vloer": "vloer",
    "Metaal": "metaal",
    "Kunststof": "kunststof",
    "Glas": "glas",
    "Overig": "overig",
  };
  return mapping[cat] ?? "overig";
}

// ---------- Inline database (uit pyRevit materialen_database.json v2.0) ----------

interface RawMaterial {
  /**
   * Vast, expliciet id. Extern contract: Revit-modellen leggen dit id vast
   * per materiaal (zie `ifcMaterialMatcher.ts`). Ontbreekt dit veld, dan
   * valt de build terug op `slug(categorie, naam)` — dat is uitsluitend
   * bedoeld voor user-defined materialen, niet voor de ingebouwde database.
   */
  id?: string;
  categorie: string;
  naam: string;
  merk?: string | null;
  lambda: number | null;
  lambda_nat?: number | null;
  mu: number;
  rho: number | null;
  rd_vast: number | null;
  /** Vaste sd-waarde [m] voor folies. Indien afwezig: sd = mu × d. */
  sd_vast?: number | null;
  /** Bron van sd_vast. Zie {@link Material.sdSource}. */
  sd_bron?: MaterialValueSource;
  /** Lineaire uitzettingscoëfficiënt α in 10⁻⁶/K. Zie {@link Material.alpha}. */
  alpha?: number | null;
  /** Soortelijke warmte c [J/(kg·K)]. Zie {@link Material.c}. Afwezig = onbekend. */
  c?: number | null;
  /** Bron van c. Zie {@link Material.cSource}. */
  c_bron?: MaterialValueSource;
  /** Bron van lambda (en lambda_nat) na de correctie van stap B. Zie {@link Material.lambdaSource}. */
  lambda_bron?: MaterialValueSource;
  keywords: string[];
  /** Optioneel: specifiek NEN 47 hatch pattern (override category default). */
  hatch_pattern?: string;
}

// ---------- Correcties lambda/rho (VOORSTEL, branch feat/materialen-correctie-1104) ----------
// O-2026-11-28-01 stap B, werkwijze volgens besluit planner 28-11 (msg_2a7fdc936ade):
// 1. Eerst NTA 8800:2025+C1:2026 bijlage E (normatief): metselwerk tabel E.14
//    (baksteen, kolommen "Metselwerk"), E.16 (kalkzandsteen), E.17 (cellenbeton).
//    lambda = lambda_calc "droog binnenmilieu", lambda_nat = lambda_calc "overige
//    toepassingen", bij de rho uit de database (geen interpolatie: exacte of
//    dichtstbijzijnde klasse), afgerond naar boven volgens E.2.2.3.3. Tabellen
//    gecontroleerd tegen de NTA-PDF p. 812-813. rho blijft ongewijzigd.
// 2. Niet gedekt door bijlage E (overige materialen: E.2.2.3 staat NEN-EN-ISO 10456
//    toe; isolatie: product-lambdaD, de forfaitaire E.10/E.11 zijn niet gebruikt):
//    de bronwaarde uit de materiaaltoets van 04-11-2026, alleen regels met
//    |delta| > 10 % en betrouwbaarheid norm/fabrikant.
// 3. De bron staat per materiaal in `lambda_bron`.
// Lambda per laag (besluit planner msg_7fe52b0a2763 punt 2): lagen aan de buitenzijde
// van de buitenste isolatielaag of spouw rekenen met `lambda_nat`, de rest met `lambda`
// (zie lib/layerLambda.ts en layerLambda.params.json). `lambda_nat` is nergens kleiner
// dan `lambda` (test). Niet samenvoegen met main zonder go van Jochem.
// Reikwijdte (besluit Jochem 02-12-2026, msg_df7ce9a9ef39 punt 1): alleen bij grenstype
// buiten, grond of onverwarmde ruimte; tussen verwarmde ruimten overal `lambda`.
// Ontbrekende `lambda_nat` (msg_df7ce9a9ef39 punt 3): alleen aanvullen met een bron in
// `lambda_bron`. Gezocht op 02-12-2026 voor de materialen die in de catalogus aan de
// buitenzijde liggen zonder lambda_nat (plaatmateriaal-gipskartonplaat,
// afwerking-stucwerk-gips, afwerking-sierpleister-mineraal, plaatmateriaal-vezelcementplaat):
// - NTA 8800:2025+C1:2026 bijlage E: voor "overige materialen" alleen een FMA (tabel E.1)
//   voor alle toepassingen, geen splitsing droog binnenmilieu / overige toepassingen;
//   de tabellen met die splitsing (E.14-E.17) gelden alleen voor metselwerk.
// - materiaaltoets 04-11-2026 (tabblad Vergelijking): geen natte waarde.
// - NEN-EN-ISO 10456 tabel 4 (vochtconversie): niet in het normcorpus.
// Geen bron gevonden, dus geen waarde aangevuld: deze lagen rekenen aan de buitenzijde met
// de droge lambda en de uitvoer meldt dat (layerLambda.ts).

// ---------- Soortelijke warmte c [J/(kg·K)] ----------
// Bron: materiaaltoets 04-11-2026 (D:/dev/shared/uitvoer/open-bouwlab/
// materialen_lambda_rho_c_toets_2026-11-04.xlsx, tabblad Vergelijking, kolom
// "c bron"), gekoppeld op id; door Jochem gecontroleerd 28-11-2026. De
// betrouwbaarheid is die van de Excel-regel. Geen eigen waarden: ontbreekt c
// in de toets, dan staat hier `c: null` of ontbreekt het veld (folies,
// spouwen en materialen van na 04-11).

// ---------- Alpha-bronhiërarchie (thermische uitzettingscoëfficiënt, 10⁻⁶/K) ----------
// 1. Rekenblad-eigenaar (voorrang): staal 12, zink 36, pvc 80, beton
//    (constructief) 12, hout 8 (lengterichting), natuursteen 4 (zacht,
//    kalksteen/marmer) tot 9 (hard, graniet).
// 2. Literatuur (aanvulling per categorie, gangbare/indicatieve waarden):
//    metselwerk/baksteen 6, kalkzandsteen 8, cellenbeton 8, mortel/
//    dekvloeren 10-12, gipsplaat/afwerking gips 15, glas 9, aluminium 24,
//    koper 17, rvs 16, lood 29, kunststof-isolatie (EPS/XPS/PUR) 60-70,
//    overige kunststoffen 50-100 naar soort.
// 3. `null`: minerale/natuurlijke isolatie (wol/vlas e.d.), folies, spouwen,
//    los grondmateriaal — daar is α niet zinvol.
//
// LET OP — ABS ontbreekt in deze bibliotheek (geen ingebouwd ABS-materiaal
// aanwezig), maar de bronvermelding hierover blijft relevant mocht het ooit
// worden toegevoegd: het bronrekenblad van de eigenaar noemt voor ABS α=1
// (10⁻⁶/K) — fysisch onwaarschijnlijk voor een kunststof (literatuur ~90).
// Bij toevoeging van ABS: gebruik 90, niet de rekenblad-waarde 1, en behandel
// dit als een bevestigde afwijking (zie sessie-rapportage), niet als
// "rekenblad-eigenaar"-bron.
const RAW_MATERIALS: RawMaterial[] = [
  // Spouw
  { id: "spouw-spouw-niet-gevent-rd-0-17", categorie: "Spouw", naam: "Spouw (niet gevent.) Rd=0.17", lambda: null, mu: 1, rho: null, rd_vast: 0.17, alpha: null, keywords: ["spouw", "lucht", "cavity", "air"] },
  { id: "spouw-spouw-gevent-rd-0-09", categorie: "Spouw", naam: "Spouw (gevent.) Rd=0.09", lambda: null, mu: 1, rho: null, rd_vast: 0.09, alpha: null, keywords: ["spouw", "geventileerd"] },
  { id: "spouw-spouw-sterk-gevent-rd-0", categorie: "Spouw", naam: "Spouw (sterk gevent.) Rd=0", lambda: null, mu: 1, rho: null, rd_vast: 0.0, alpha: null, keywords: ["spouw", "open"] },

  // Mortel
  { id: "mortel-cementmortel", categorie: "Mortel", naam: "Cementmortel", lambda: 1.3, lambda_nat: 1.40, mu: 18, rho: 1900, rd_vast: null, alpha: 12, c: 1000, c_bron: { bron: "CAT-EC §3.5", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: CTE Catálogo de Elementos Constructivos", betrouwbaarheid: "norm" }, keywords: ["cement", "mortel", "voeg"] },
  { id: "mortel-kalkmortel", categorie: "Mortel", naam: "Kalkmortel", lambda: 0.91, lambda_nat: 1.10, mu: 10, rho: 1800, rd_vast: null, alpha: 10, c: 1000, c_bron: { bron: "CAT-EC §3.5 klasse 1600<ρ≤1800", betrouwbaarheid: "norm" }, keywords: ["kalk", "mortel"] },
  { id: "mortel-gipsmortel", categorie: "Mortel", naam: "Gipsmortel", lambda: 0.58, lambda_nat: 0.70, mu: 10, rho: 1400, rd_vast: null, alpha: 11, c: 1000, c_bron: { bron: "CAT-EC §3.7 enlucido de yeso 1000<ρ≤1300", betrouwbaarheid: "norm" }, keywords: ["gips", "mortel"] },
  { id: "mortel-isolerende-mortel", categorie: "Mortel", naam: "Isolerende mortel", lambda: 0.12, mu: 15, rho: 450, rd_vast: null, alpha: 10, c: 1000, c_bron: { bron: "CAT-EC §3.5", betrouwbaarheid: "indicatief" }, keywords: ["isolerende", "mortel"] },

  // Natuursteen
  { id: "natuursteen-basalt-graniet", categorie: "Natuursteen", naam: "Basalt / Graniet", lambda: 3.5, lambda_nat: 4.56, mu: 10000, rho: 2850, rd_vast: null, alpha: 9, c: 1000, c_bron: { bron: "ISO 10456 Tabel 3 basalt 2700–3000 / 3.5 / 1000, granite 2500–2700...", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: ISO 10456 Tabel 3 basalt 2700–3000 / 3.5 / 1000, granite 2500–2700...", betrouwbaarheid: "norm" }, keywords: ["basalt", "graniet", "natuursteen"] },
  { id: "natuursteen-kalksteen-zacht", categorie: "Natuursteen", naam: "Kalksteen zacht", lambda: 1.4, lambda_nat: 2.30, mu: 30, rho: 2000, rd_vast: null, alpha: 4, c: 1000, c_bron: { bron: "ISO 10456 Tabel 3 kalksteen-reeks", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: ISO 10456 Tabel 3 kalksteen-reeks", betrouwbaarheid: "norm" }, keywords: ["kalksteen", "natuursteen"] },
  { id: "natuursteen-zandsteen", categorie: "Natuursteen", naam: "Zandsteen", lambda: 2.3, lambda_nat: 4.20, mu: 40, rho: 2600, rd_vast: null, alpha: 7, c: 1000, c_bron: { bron: "ISO 10456 Tabel 3 sandstone", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: ISO 10456 Tabel 3 sandstone", betrouwbaarheid: "norm" }, keywords: ["zandsteen", "natuursteen"] },
  { id: "natuursteen-leisteen", categorie: "Natuursteen", naam: "Leisteen", lambda: 2.2, lambda_nat: 2.40, mu: 1000, rho: 2700, rd_vast: null, alpha: 8, c: 1000, c_bron: { bron: "ISO 10456 Tabel 3 slate 2000–2800 / 2.2 / 1000 via CAT-EC §3.1.1 en...", betrouwbaarheid: "norm" }, keywords: ["leisteen", "natuursteen"] },

  // Metselwerk
  { id: "metselwerk-kalkzandsteen", categorie: "Metselwerk", naam: "Kalkzandsteen", lambda: 1, lambda_nat: 1.75, mu: 15, rho: 1900, rd_vast: null, alpha: 8, c: 1000, c_bron: { bron: "Xella Silka technisch blad lijmblokken vol", betrouwbaarheid: "fabrikant" }, lambda_bron: { bron: "NTA 8800:2025+C1:2026 tabel E.16, rho 1850", betrouwbaarheid: "norm" }, keywords: ["kalkzandsteen", "ks", "silka"] },
  { id: "metselwerk-a2-poriso", categorie: "Metselwerk", naam: "A2 (Poriso)", lambda: 0.42, lambda_nat: 0.7, mu: 8, rho: 1200, rd_vast: null, alpha: 6, c: 1000, c_bron: { bron: "EN 1745 bijlage A / ISO 10456 Tabel 4", betrouwbaarheid: "indicatief" }, lambda_bron: { bron: "NTA 8800:2025+C1:2026 tabel E.14, rho 1200", betrouwbaarheid: "norm" }, keywords: ["poriso", "a2", "isolatiesteen"] },
  { id: "metselwerk-a3-isolatiesteen", categorie: "Metselwerk", naam: "A3 (Isolatiesteen)", lambda: 0.34, lambda_nat: 0.57, mu: 8, rho: 1000, rd_vast: null, alpha: 6, c: 1000, c_bron: { bron: "EN 1745 / ISO 10456 Tabel 4 via CAT-EC §3.14", betrouwbaarheid: "indicatief" }, lambda_bron: { bron: "NTA 8800:2025+C1:2026 tabel E.14, rho 1000", betrouwbaarheid: "norm" }, keywords: ["a3", "isolatiesteen"] },
  { id: "metselwerk-b1-rood", categorie: "Metselwerk", naam: "B1 (Rood)", lambda: 0.51, lambda_nat: 0.85, mu: 10, rho: 1400, rd_vast: null, alpha: 6, c: 1000, c_bron: { bron: "EN 1745 / ISO 10456 Tabel 4 via CAT-EC §3.14", betrouwbaarheid: "indicatief" }, lambda_bron: { bron: "NTA 8800:2025+C1:2026 tabel E.14, rho 1400", betrouwbaarheid: "norm" }, keywords: ["b1", "rood", "baksteen"] },
  { id: "metselwerk-b4-gevelklinkers", categorie: "Metselwerk", naam: "B4 (Gevelklinkers)", lambda: 0.7, lambda_nat: 1.16, mu: 50, rho: 1800, rd_vast: null, alpha: 6, c: 1000, c_bron: { bron: "EN 1745 / ISO 10456 Tabel 4 via CAT-EC §3.14", betrouwbaarheid: "indicatief" }, lambda_bron: { bron: "NTA 8800:2025+C1:2026 tabel E.14, rho 1800", betrouwbaarheid: "norm" }, keywords: ["b4", "klinker", "gevel"] },
  { id: "metselwerk-baksteen-700-kg-m", categorie: "Metselwerk", naam: "Baksteen 700 kg/m³", lambda: 0.22, lambda_nat: 0.38, mu: 8, rho: 700, rd_vast: null, alpha: 6, c: 1000, c_bron: { bron: "EN 1745 / ISO 10456 Tabel 4 via CAT-EC §3.14", betrouwbaarheid: "indicatief" }, lambda_bron: { bron: "NTA 8800:2025+C1:2026 tabel E.14, rho 700", betrouwbaarheid: "norm" }, keywords: ["baksteen", "licht"] },
  { id: "metselwerk-baksteen-1000-kg-m", categorie: "Metselwerk", naam: "Baksteen 1000 kg/m³", lambda: 0.34, lambda_nat: 0.57, mu: 10, rho: 1000, rd_vast: null, alpha: 6, c: 1000, c_bron: { bron: "EN 1745 / ISO 10456 Tabel 4 via CAT-EC §3.14", betrouwbaarheid: "indicatief" }, lambda_bron: { bron: "NTA 8800:2025+C1:2026 tabel E.14, rho 1000", betrouwbaarheid: "norm" }, keywords: ["baksteen"] },
  { id: "metselwerk-baksteen-1400-kg-m", categorie: "Metselwerk", naam: "Baksteen 1400 kg/m³", lambda: 0.51, lambda_nat: 0.85, mu: 12, rho: 1400, rd_vast: null, alpha: 6, c: 1000, c_bron: { bron: "EN 1745 / ISO 10456 Tabel 4 via CAT-EC §3.14", betrouwbaarheid: "indicatief" }, lambda_bron: { bron: "NTA 8800:2025+C1:2026 tabel E.14, rho 1400", betrouwbaarheid: "norm" }, keywords: ["baksteen"] },
  { id: "metselwerk-baksteen-1800-kg-m", categorie: "Metselwerk", naam: "Baksteen 1800 kg/m³", lambda: 0.7, lambda_nat: 1.16, mu: 16, rho: 1800, rd_vast: null, alpha: 6, c: 1000, c_bron: { bron: "EN 1745 / ISO 10456 Tabel 4 via CAT-EC §3.14", betrouwbaarheid: "indicatief" }, lambda_bron: { bron: "NTA 8800:2025+C1:2026 tabel E.14, rho 1800", betrouwbaarheid: "norm" }, keywords: ["baksteen", "zwaar"] },
  { id: "metselwerk-poroton", categorie: "Metselwerk", naam: "Poroton", lambda: 0.42, lambda_nat: 0.45, mu: 10, rho: 900, rd_vast: null, alpha: 6, c: 1000, c_bron: { bron: "EN 1745 / ISO 10456 Tabel 4 via CAT-EC", betrouwbaarheid: "fabrikant" }, lambda_bron: { bron: "toets 04-11: EN 1745 / ISO 10456 Tabel 4 via CAT-EC", betrouwbaarheid: "fabrikant" }, keywords: ["poroton", "thermosteen"] },
  { id: "metselwerk-snelbouw", categorie: "Metselwerk", naam: "Snelbouw", lambda: 0.68, lambda_nat: 0.87, mu: 10, rho: 1350, rd_vast: null, alpha: 6, c: 1000, c_bron: { bron: "EN 1745 / ISO 10456 Tabel 4 via CAT-EC §3.14", betrouwbaarheid: "indicatief" }, keywords: ["snelbouw", "betonblok"] },

  // Beton
  { id: "beton-beton-gewapend", categorie: "Beton", naam: "Beton gewapend", lambda: 2.5, lambda_nat: 2.5, mu: 80, rho: 2400, rd_vast: null, alpha: 12, c: 1000, c_bron: { bron: "ISO 10456 Tabel 3 reinforced", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: ISO 10456 Tabel 3 reinforced; lambda_nat = lambda (was 2,10)", betrouwbaarheid: "norm" }, keywords: ["beton", "gewapend", "constructief"] },
  { id: "beton-beton-ongewapend", categorie: "Beton", naam: "Beton ongewapend", lambda: 1.65, lambda_nat: 1.65, mu: 70, rho: 2200, rd_vast: null, alpha: 12, c: 1000, c_bron: { bron: "ISO 10456 Tabel 3 concrete medium density 2200 / 1.65", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: ISO 10456 Tabel 3 concrete medium density 2200 / 1.65", betrouwbaarheid: "norm" }, keywords: ["beton", "ongewapend"] },
  { id: "beton-cellenbeton-400", categorie: "Beton", naam: "Cellenbeton 400", lambda: 0.12, lambda_nat: 0.13, mu: 6, rho: 400, rd_vast: null, alpha: 8, c: 1000, c_bron: { bron: "CAT-EC §3.4.2 hormigón celular curado en autoclave 400", betrouwbaarheid: "norm" }, lambda_bron: { bron: "NTA 8800:2025+C1:2026 tabel E.17, rho 400", betrouwbaarheid: "norm" }, keywords: ["cellenbeton", "ytong", "400"] },
  { id: "beton-cellenbeton-500", categorie: "Beton", naam: "Cellenbeton 500", lambda: 0.145, lambda_nat: 0.155, mu: 8, rho: 500, rd_vast: null, alpha: 8, c: 1000, c_bron: { bron: "CAT-EC §3.4.2", betrouwbaarheid: "norm" }, lambda_bron: { bron: "NTA 8800:2025+C1:2026 tabel E.17, rho 500", betrouwbaarheid: "norm" }, keywords: ["cellenbeton", "ytong", "500"] },
  { id: "beton-cellenbeton-600", categorie: "Beton", naam: "Cellenbeton 600", lambda: 0.175, lambda_nat: 0.19, mu: 8, rho: 600, rd_vast: null, alpha: 8, c: 1000, c_bron: { bron: "CAT-EC §3.4.2", betrouwbaarheid: "norm" }, lambda_bron: { bron: "NTA 8800:2025+C1:2026 tabel E.17, rho 600", betrouwbaarheid: "norm" }, keywords: ["cellenbeton", "ytong", "600"] },
  { id: "beton-cellenbeton-700", categorie: "Beton", naam: "Cellenbeton 700", lambda: 0.195, lambda_nat: 0.22, mu: 10, rho: 700, rd_vast: null, alpha: 8, c: 1000, c_bron: { bron: "CAT-EC §3.4.2", betrouwbaarheid: "norm" }, lambda_bron: { bron: "NTA 8800:2025+C1:2026 tabel E.17, rho 700", betrouwbaarheid: "norm" }, keywords: ["cellenbeton", "ytong", "700"] },
  { id: "beton-cellenbeton-1000", categorie: "Beton", naam: "Cellenbeton 1000", lambda: 0.29, lambda_nat: 0.58, mu: 15, rho: 1000, rd_vast: null, alpha: 8, c: 1000, c_bron: { bron: "CAT-EC §3.4.2", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: CAT-EC §3.4.2", betrouwbaarheid: "norm" }, keywords: ["cellenbeton", "ytong", "1000"] },
  { id: "beton-lichtbeton-1200", categorie: "Beton", naam: "Lichtbeton 1200", lambda: 0.55, lambda_nat: 0.72, mu: 10, rho: 1200, rd_vast: null, alpha: 10, c: 1000, c_bron: { bron: "ISO 10456 Tabel 4 / EN 1745", betrouwbaarheid: "indicatief" }, keywords: ["lichtbeton", "argex"] },
  { id: "beton-lichtbeton-1600", categorie: "Beton", naam: "Lichtbeton 1600", lambda: 0.80, lambda_nat: 1.00, mu: 15, rho: 1600, rd_vast: null, alpha: 10, c: 1000, c_bron: { bron: "ISO 10456 Tabel 4 / EN 1745", betrouwbaarheid: "indicatief" }, keywords: ["lichtbeton"] },
  { id: "beton-schuimbeton-400", categorie: "Beton", naam: "Schuimbeton 400", lambda: 0.14, lambda_nat: 0.19, mu: 5, rho: 400, rd_vast: null, alpha: 8, c: 1000, c_bron: { bron: "ISO 10456 Tabel 4 categorie aerated concrete", betrouwbaarheid: "indicatief" }, keywords: ["schuimbeton"] },
  { id: "beton-schuimbeton-600", categorie: "Beton", naam: "Schuimbeton 600", lambda: 0.22, lambda_nat: 0.28, mu: 6, rho: 600, rd_vast: null, alpha: 8, c: 1000, c_bron: { bron: "naar analogie met cellenbeton", betrouwbaarheid: "indicatief" }, keywords: ["schuimbeton"] },
  { id: "beton-cementdekvloer", categorie: "Beton", naam: "Cementdekvloer", lambda: 1.4, lambda_nat: 1.70, mu: 30, rho: 2000, rd_vast: null, alpha: 12, c: 1000, c_bron: { bron: "CAT-EC §3.5 cementmortel cp 1000", betrouwbaarheid: "indicatief" }, keywords: ["dekvloer", "cement", "afwerk"] },
  { id: "beton-anhydriet-dekvloer", categorie: "Beton", naam: "Anhydriet dekvloer", lambda: 1.2, lambda_nat: 1.50, mu: 20, rho: 2100, rd_vast: null, alpha: 12, c: 1000, c_bron: { bron: "ISO 10456 gips/calciumsulfaat c 1000 via CAT-EC §3.5/3.7", betrouwbaarheid: "indicatief" }, keywords: ["anhydriet", "dekvloer", "giet"] },
  { id: "beton-magnesiet-dekvloer", categorie: "Beton", naam: "Magnesiet dekvloer", lambda: 0.47, lambda_nat: 0.60, mu: 15, rho: 1400, rd_vast: null, alpha: 12, c: null, keywords: ["magnesiet", "dekvloer", "sorel", "steinholz"] },
  { id: "beton-breedplaatvloer", categorie: "Beton", naam: "Breedplaatvloer", lambda: 2.5, lambda_nat: 2.5, mu: 80, rho: 2400, rd_vast: null, alpha: 12, c: 1000, c_bron: { bron: "ISO 10456 Tabel 3 (als gewapend beton)", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: Als gewapend beton; lambda_nat = lambda (was 2,10)", betrouwbaarheid: "norm" }, keywords: ["breedplaat", "vloer", "prefab"] },
  { id: "beton-kanaalplaatvloer", categorie: "Beton", naam: "Kanaalplaatvloer", lambda: 1.5, lambda_nat: 1.85, mu: 70, rho: 1473, rd_vast: null, alpha: 12, c: 1000, c_bron: { bron: "beton, ISO 10456 Tabel 3 via CAT-EC §3.18.3", betrouwbaarheid: "fabrikant" }, keywords: ["kanaalplaat", "vloer", "hol"] },

  // Plaatmateriaal
  { id: "plaatmateriaal-gipskartonplaat", categorie: "Plaatmateriaal", naam: "Gipskartonplaat", lambda: 0.25, mu: 8, rho: 900, rd_vast: null, alpha: 15, c: 1000, c_bron: { bron: "EN ISO 10456 Tabel 3 Plasterboard 900", betrouwbaarheid: "norm" }, keywords: ["gipskarton", "gips", "gyproc", "rigips"], hatch_pattern: "hatch-board-gypsum" },
  { id: "plaatmateriaal-gipskarton-brandwerend", categorie: "Plaatmateriaal", naam: "Gipskarton brandwerend", lambda: 0.25, mu: 8, rho: 1000, rd_vast: null, alpha: 15, c: 1000, c_bron: { bron: "Th-Bât §2.3.2 brandwerende/vezelversterkte platen 800–1000 kg/m³", betrouwbaarheid: "norm" }, keywords: ["gipskarton", "brandwerend", "rf"], hatch_pattern: "hatch-board-gypsum" },
  { id: "plaatmateriaal-gipsvezelplaat-fermacell", categorie: "Plaatmateriaal", naam: "Gipsvezelplaat (Fermacell)", lambda: 0.32, mu: 13, rho: 1150, rd_vast: null, alpha: 15, c: 1100, c_bron: { bron: "fermacell Produktdatenblatt Gipsfaser-Platte", betrouwbaarheid: "fabrikant" }, keywords: ["fermacell", "gipsvezel"], hatch_pattern: "hatch-board-gypsum" },
  { id: "plaatmateriaal-cellulair-glas-foamglas", categorie: "Plaatmateriaal", naam: "Cellulair glas (Foamglas)", lambda: 0.041, mu: 10000, rho: 115, rd_vast: null, alpha: 9, c: 1000, c_bron: { bron: "FOAMGLAS T4+ PDS", betrouwbaarheid: "fabrikant" }, lambda_bron: { bron: "toets 04-11: FOAMGLAS T4+ PDS", betrouwbaarheid: "fabrikant" }, keywords: ["foamglas", "cellulair", "glas"] },
  { id: "plaatmateriaal-cementgebonden-plaat", categorie: "Plaatmateriaal", naam: "Cementgebonden plaat", lambda: 0.23, mu: 50, rho: 1200, rd_vast: null, alpha: 12, c: 1500, c_bron: { bron: "Th-Bât §2.5.2.3", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: Cementgebonden spaanplaat", betrouwbaarheid: "norm" }, keywords: ["cement", "plaat", "eternit"] },
  { id: "plaatmateriaal-vezelcementplaat", categorie: "Plaatmateriaal", naam: "Vezelcementplaat", lambda: 0.35, mu: 30, rho: 1200, rd_vast: null, alpha: 12, c: 900, c_bron: { bron: "Th-Bât §2.9.3.2 vezelcement met cellulose", betrouwbaarheid: "norm" }, keywords: ["vezelcement", "eternit"] },
  { id: "plaatmateriaal-magnesiumoxideplaat", categorie: "Plaatmateriaal", naam: "Magnesiumoxideplaat", lambda: 0.495, mu: 15, rho: 1100, rd_vast: null, alpha: 12, c: null, lambda_bron: { bron: "toets 04-11: Magply A1 render/sheathing board", betrouwbaarheid: "fabrikant" }, keywords: ["mgo", "magnesium"] },
  // Bron HPL: Trespa Meteon Material Properties (UK), versie 3.2, 01-10-2012, EN 12524: 0,3 W/mK;
  // bevestigd in Trespa Meteon fiche technique 04-2022. rho: zelfde blad, EN ISO 1183 ">= 1,35 g/cm3".
  // mu: INDICATIEF, geen fabrikantwaarde gevonden (08-10-2026); niet gebruikt in warmteverlies, wel in dampberekening.
  { id: "plaatmateriaal-hpl-trespa", categorie: "Plaatmateriaal", naam: "HPL-plaat (Trespa Meteon)", lambda: 0.3, mu: 10000, rho: 1350, rd_vast: null, alpha: null, c: null, keywords: ["trespa", "hpl", "meteon", "volkern"] },

  // Hout
  { id: "hout-naaldhout", categorie: "Hout", naam: "Naaldhout", lambda: 0.13, lambda_nat: 0.23, mu: 40, rho: 500, rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "EN ISO 10456 Tabel 3 hout 500 kg/m³", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: EN ISO 10456 Tabel 3 hout 500 kg/m³", betrouwbaarheid: "norm" }, keywords: ["naaldhout", "vuren", "grenen", "den", "spar"], hatch_pattern: "hatch-wood-softwood" },
  { id: "hout-loofhout", categorie: "Hout", naam: "Loofhout", lambda: 0.20, lambda_nat: 0.27, mu: 50, rho: 700, rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "EN ISO 10456 Tabel 3 hout 700 kg/m³", betrouwbaarheid: "norm" }, keywords: ["loofhout", "eiken", "beuken"], hatch_pattern: "hatch-wood-hardwood" },
  { id: "hout-hardhout-multiplex", categorie: "Hout", naam: "Hardhout / Multiplex", lambda: 0.17, lambda_nat: 0.27, mu: 50, rho: 700, rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "Th-Bât §2.5.2.1", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: Multiplex", betrouwbaarheid: "norm" }, keywords: ["hardhout", "multiplex", "triplex"], hatch_pattern: "hatch-wood-hardwood" },
  { id: "hout-tropisch-hardhout", categorie: "Hout", naam: "Tropisch hardhout", lambda: 0.24, lambda_nat: 0.30, mu: 100, rho: 900, rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "Th-Bât §2.5.1 zwaar loofhout 865–1000 kg/m³", betrouwbaarheid: "norm" }, keywords: ["tropisch", "iroko", "merbau", "azobe"], hatch_pattern: "hatch-wood-hardwood" },
  { id: "hout-osb", categorie: "Hout", naam: "OSB", lambda: 0.13, lambda_nat: 0.18, mu: 30, rho: 650, rd_vast: null, alpha: 8, c: 1700, c_bron: { bron: "EN ISO 10456 / EN 13986 OSB 650", betrouwbaarheid: "norm" }, keywords: ["osb", "oriented strand"], hatch_pattern: "hatch-board-osb" },
  { id: "hout-spaanplaat", categorie: "Hout", naam: "Spaanplaat", lambda: 0.14, lambda_nat: 0.19, mu: 15, rho: 650, rd_vast: null, alpha: 8, c: 1700, c_bron: { bron: "EN ISO 10456 Tabel 3 spaanplaat 600→0,14", betrouwbaarheid: "norm" }, keywords: ["spaanplaat", "particle"], hatch_pattern: "hatch-board-osb" },
  { id: "hout-mdf", categorie: "Hout", naam: "MDF", lambda: 0.14, lambda_nat: 0.18, mu: 20, rho: 750, rd_vast: null, alpha: 8, c: 1700, c_bron: { bron: "Sonae Arauco EPD MDF", betrouwbaarheid: "fabrikant" }, keywords: ["mdf", "medium density"], hatch_pattern: "hatch-board-mdf" },
  { id: "hout-hardboard-hdf", categorie: "Hout", naam: "Hardboard (HDF)", lambda: 0.20, lambda_nat: 0.26, mu: 20, rho: 900, rd_vast: null, alpha: 8, c: 1700, c_bron: { bron: "EN ISO 10456 Tabel 3 vezelplaat incl", betrouwbaarheid: "indicatief" }, keywords: ["hardboard", "hdf"] },
  { id: "hout-zachtboard", categorie: "Hout", naam: "Zachtboard", lambda: 0.07, lambda_nat: 0.07, mu: 5, rho: 230, rd_vast: null, alpha: 8, c: 2100, c_bron: { bron: "STEICO isorel TDS", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: STEICO isorel TDS", betrouwbaarheid: "norm" }, keywords: ["zachtboard", "houtvezel"] },
  { id: "hout-houtwolcement", categorie: "Hout", naam: "Houtwolcement", lambda: 0.10, lambda_nat: 0.13, mu: 5, rho: 400, rd_vast: null, alpha: 8, c: 2100, c_bron: { bron: "Knauf Insulation Heraklith A2-M datablad", betrouwbaarheid: "fabrikant" }, keywords: ["houtwol", "heraklith"] },
  { id: "hout-clt-vuren-nta-8800-forfaitair", categorie: "Hout", naam: "CLT Vuren (NTA 8800 forfaitair)", lambda: 0.13, lambda_nat: 0.17, mu: 50, rho: 500, rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "EN ISO 10456 Tabel 3 hout 500 kg/m³", betrouwbaarheid: "norm" }, keywords: ["clt", "kruislaaghout", "cross laminated", "vuren", "spruce"] },
  { id: "hout-clt-vuren-c24-eta", categorie: "Hout", naam: "CLT Vuren C24 (ETA)", lambda: 0.12, lambda_nat: 0.16, mu: 50, rho: 480, rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "KLH DoP", betrouwbaarheid: "fabrikant" }, keywords: ["clt", "kruislaaghout", "cross laminated", "vuren", "c24", "eta"] },
  { id: "hout-clt-grenen", categorie: "Hout", naam: "CLT Grenen", lambda: 0.14, lambda_nat: 0.18, mu: 50, rho: 530, rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "Interpolatie EN ISO 10456 Tabel 3", betrouwbaarheid: "norm" }, keywords: ["clt", "kruislaaghout", "grenen", "pine"] },
  { id: "hout-clt-douglas", categorie: "Hout", naam: "CLT Douglas", lambda: 0.15, lambda_nat: 0.19, mu: 50, rho: 560, rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "Th-Bât naaldhout 500–600 kg/m³ λ 0,15, Cp 1600", betrouwbaarheid: "norm" }, keywords: ["clt", "kruislaaghout", "douglas", "douglas fir"] },
  { id: "hout-clt-lariks", categorie: "Hout", naam: "CLT Lariks", lambda: 0.15, lambda_nat: 0.19, mu: 50, rho: 590, rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "Th-Bât naaldhout 500–600 kg/m³", betrouwbaarheid: "norm" }, keywords: ["clt", "kruislaaghout", "lariks", "larch"] },
  { id: "hout-clt-stora-enso", categorie: "Hout", naam: "CLT Stora Enso", lambda: 0.12, lambda_nat: 0.16, mu: 50, rho: 500, merk: "Stora Enso", rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "ETA-14/0349", betrouwbaarheid: "fabrikant" }, keywords: ["clt", "kruislaaghout", "stora enso"] },
  { id: "hout-clt-binderholz-bbs", categorie: "Hout", naam: "CLT Binderholz BBS", lambda: 0.12, lambda_nat: 0.16, mu: 50, rho: 480, merk: "Binderholz", rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "binderholz DoP", betrouwbaarheid: "fabrikant" }, keywords: ["clt", "kruislaaghout", "binderholz", "bbs"] },
  { id: "hout-accoya", categorie: "Hout", naam: "Accoya", lambda: 0.12, lambda_nat: 0.17, mu: 70, rho: 510, rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "Accoya datasheet AW5-003", betrouwbaarheid: "fabrikant" }, lambda_bron: { bron: "toets 04-11: Accoya datasheet AW5-003", betrouwbaarheid: "fabrikant" }, keywords: ["accoya", "gemodificeerd"] },
  { id: "hout-thermowood", categorie: "Hout", naam: "Thermowood", lambda: 0.13, lambda_nat: 0.16, mu: 30, rho: 420, rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "ThermoWood Handbook", betrouwbaarheid: "indicatief" }, keywords: ["thermowood", "thermisch"] },

  // Isolatie - Mineraal
  { id: "isolatie-mineraal-minerale-wol-dekens", categorie: "Isolatie - Mineraal", naam: "Minerale wol (dekens)", lambda: 0.040, mu: 1, rho: 20, rd_vast: null, alpha: null, c: 1030, c_bron: { bron: "NEN-EN-ISO 10456:2007 ontwerpwaarden isolatiematerialen", betrouwbaarheid: "norm" }, keywords: ["mineraal", "wol", "deken", "glaswol", "rockwool"], hatch_pattern: "hatch-insulation-glasswool" },
  { id: "isolatie-mineraal-minerale-wol-platen", categorie: "Isolatie - Mineraal", naam: "Minerale wol (platen)", lambda: 0.035, mu: 1, rho: 50, rd_vast: null, alpha: null, c: 1030, c_bron: { bron: "NEN-EN-ISO 10456:2007", betrouwbaarheid: "norm" }, keywords: ["mineraal", "wol", "plaat"], hatch_pattern: "hatch-insulation-rockwool" },
  { id: "isolatie-mineraal-steenwol-hoge-dichtheid", categorie: "Isolatie - Mineraal", naam: "Steenwol hoge dichtheid", lambda: 0.034, mu: 1, rho: 100, rd_vast: null, alpha: null, c: 1030, c_bron: { bron: "NEN-EN-ISO 10456:2007", betrouwbaarheid: "norm" }, keywords: ["steenwol", "rockwool"], hatch_pattern: "hatch-insulation-rockwool" },
  { id: "isolatie-mineraal-glaswol", categorie: "Isolatie - Mineraal", naam: "Glaswol", lambda: 0.035, mu: 1, rho: 25, rd_vast: null, alpha: null, c: 1030, c_bron: { bron: "NEN-EN-ISO 10456:2007", betrouwbaarheid: "norm" }, keywords: ["glaswol", "isover"], hatch_pattern: "hatch-insulation-glasswool" },
  { id: "isolatie-mineraal-perlite", categorie: "Isolatie - Mineraal", naam: "Perlite", lambda: 0.045, mu: 2, rho: 57, rd_vast: null, alpha: null, c: 900, c_bron: { bron: "NEN-EN-ISO 10456:2007 perlietplaat", betrouwbaarheid: "fabrikant" }, lambda_bron: { bron: "toets 04-11: NEN-EN-ISO 10456:2007 perlietplaat", betrouwbaarheid: "fabrikant" }, keywords: ["perlite"] },
  { id: "isolatie-mineraal-vermiculiet", categorie: "Isolatie - Mineraal", naam: "Vermiculiet", lambda: 0.07, mu: 3, rho: 100, rd_vast: null, alpha: null, c: 840, c_bron: { bron: "The Vermiculite Association, Exfoliated Vermiculite Data", betrouwbaarheid: "fabrikant" }, keywords: ["vermiculiet"] },

  // Isolatie - Kunststof
  { id: "isolatie-kunststof-eps", categorie: "Isolatie - Kunststof", naam: "EPS", lambda: 0.035, mu: 40, rho: 20, rd_vast: null, alpha: 70, c: 1450, c_bron: { bron: "NEN-EN-ISO 10456:2007", betrouwbaarheid: "norm" }, keywords: ["eps", "piepschuim", "tempex"], hatch_pattern: "hatch-insulation-eps" },
  { id: "isolatie-kunststof-eps-grijs-neopor", categorie: "Isolatie - Kunststof", naam: "EPS grijs (Neopor)", lambda: 0.032, mu: 40, rho: 18, rd_vast: null, alpha: 70, c: 1450, c_bron: { bron: "NEN-EN-ISO 10456:2007", betrouwbaarheid: "norm" }, keywords: ["eps", "grijs", "neopor"], hatch_pattern: "hatch-insulation-eps" },
  { id: "isolatie-kunststof-xps", categorie: "Isolatie - Kunststof", naam: "XPS", lambda: 0.034, mu: 150, rho: 35, rd_vast: null, alpha: 65, c: 1450, c_bron: { bron: "NEN-EN-ISO 10456:2007", betrouwbaarheid: "norm" }, keywords: ["xps", "roofmate", "styrodur"], hatch_pattern: "hatch-insulation-xps" },
  // wedi bouwplaat: XPS-kern, beidzijdig glasvezel + kunststofgemodificeerde mortel. Bron: wedi Bauplatte technisch datablad (mu 100 EN 12086, lambda 0,036 EN 13164, rho 32 = XPS-kern EN 1602; mortellaag niet in rho). alpha onbekend (composiet).
  { id: "isolatie-kunststof-wedi-bouwplaat", categorie: "Isolatie - Kunststof", naam: "wedi bouwplaat", merk: "wedi", lambda: 0.036, mu: 100, rho: 32, rd_vast: null, alpha: null, keywords: ["wedi", "bouwplaat", "bauplatte", "tegeldrager", "xps"], hatch_pattern: "hatch-insulation-xps" },
  { id: "isolatie-kunststof-pur", categorie: "Isolatie - Kunststof", naam: "PUR", lambda: 0.026, mu: 50, rho: 35, rd_vast: null, alpha: 60, c: 1400, c_bron: { bron: "NEN-EN-ISO 10456:2007", betrouwbaarheid: "norm" }, keywords: ["pur", "polyurethaan"], hatch_pattern: "hatch-insulation-pur" },
  { id: "isolatie-kunststof-pir", categorie: "Isolatie - Kunststof", naam: "PIR", lambda: 0.023, mu: 50, rho: 35, rd_vast: null, alpha: 60, c: 1400, c_bron: { bron: "NEN-EN-ISO 10456:2007", betrouwbaarheid: "norm" }, keywords: ["pir", "iko", "recticel"], hatch_pattern: "hatch-insulation-pir" },
  { id: "isolatie-kunststof-pir-alu-bekleed", categorie: "Isolatie - Kunststof", naam: "PIR alu-bekleed", lambda: 0.022, mu: 50, rho: 35, rd_vast: null, alpha: 60, c: 1400, c_bron: { bron: "NEN-EN-ISO 10456:2007 PU c 1400", betrouwbaarheid: "fabrikant" }, keywords: ["pir", "alu", "dampgesloten"], hatch_pattern: "hatch-insulation-pir" },
  { id: "isolatie-kunststof-resolschuim-phenol", categorie: "Isolatie - Kunststof", naam: "Resolschuim (phenol)", lambda: 0.020, mu: 30, rho: 45, rd_vast: null, alpha: 60, c: 1400, c_bron: { bron: "ASHRAE Handbook of Fundamentals 2017 hfst", betrouwbaarheid: "literatuur" }, keywords: ["resol", "phenol", "kingspan"], hatch_pattern: "hatch-insulation-pir" },
  { id: "isolatie-kunststof-pe-schuim", categorie: "Isolatie - Kunststof", naam: "PE-schuim", lambda: 0.04, mu: 10000, rho: 30, rd_vast: null, alpha: 65, c: null, lambda_bron: { bron: "toets 04-11: K-Flex PE TDS", betrouwbaarheid: "fabrikant" }, keywords: ["pe", "schuim", "ondervloer"] },

  // Isolatie - Natuurlijk
  { id: "isolatie-natuurlijk-houtwol", categorie: "Isolatie - Natuurlijk", naam: "Houtwol", lambda: 0.040, mu: 3, rho: 160, rd_vast: null, alpha: null, c: 1470, c_bron: { bron: "NEN-EN-ISO 10456:2007 houtwolplaat WW", betrouwbaarheid: "norm" }, keywords: ["houtwol"] },
  { id: "isolatie-natuurlijk-houtvezelisolatie", categorie: "Isolatie - Natuurlijk", naam: "Houtvezelisolatie", lambda: 0.042, mu: 5, rho: 50, rd_vast: null, alpha: null, c: 2000, c_bron: { bron: "NEN-EN-ISO 10456:2007 houtvezel WF", betrouwbaarheid: "norm" }, keywords: ["houtvezel", "pavatex", "steico"] },
  { id: "isolatie-natuurlijk-houtvezelplaat-droog", categorie: "Isolatie - Natuurlijk", naam: "Houtvezelplaat (droog)", lambda: 0.045, mu: 5, rho: 160, rd_vast: null, alpha: null, c: 2000, c_bron: { bron: "NEN-EN-ISO 10456:2007 houtvezel WF", betrouwbaarheid: "norm" }, keywords: ["houtvezel", "plaat"] },
  // Nieuwe varianten (O-2026-11-28-01 stap B, voorstel; toets 04-11 tabblad "Nieuwe varianten"). mu overgenomen van isolatie-natuurlijk-houtvezelisolatie (5), niet getoetst.
  { id: "isolatie-natuurlijk-houtvezel-inblaas", categorie: "Isolatie - Natuurlijk", naam: "Houtvezel inblaas", lambda: 0.038, mu: 5, rho: 40, rd_vast: null, alpha: null, c: 2100, c_bron: { bron: "STEICOzell TDB, GUTEX Thermofibre TDB", betrouwbaarheid: "fabrikant" }, keywords: ["houtvezel", "inblaas", "wood fibre", "steicozell"] },
  { id: "isolatie-natuurlijk-houtvezel-deken", categorie: "Isolatie - Natuurlijk", naam: "Houtvezel flexibele deken", lambda: 0.036, mu: 5, rho: 50, rd_vast: null, alpha: null, c: 2100, c_bron: { bron: "STEICOflex 036 TDB, GUTEX Thermoflex", betrouwbaarheid: "fabrikant" }, keywords: ["houtvezel", "deken", "flex", "wood fibre"] },
  { id: "isolatie-natuurlijk-houtvezelplaat-110", categorie: "Isolatie - Natuurlijk", naam: "Houtvezel isolatieplaat 110 kg/m³", lambda: 0.037, mu: 5, rho: 110, rd_vast: null, alpha: null, c: 2100, c_bron: { bron: "GUTEX Thermosafe-homogen TDB", betrouwbaarheid: "fabrikant" }, keywords: ["houtvezel", "plaat", "wood fibre", "gutex"] },
  { id: "isolatie-natuurlijk-houtvezelplaat-160", categorie: "Isolatie - Natuurlijk", naam: "Houtvezel isolatieplaat 160 kg/m³", lambda: 0.038, mu: 5, rho: 160, rd_vast: null, alpha: null, c: 2100, c_bron: { bron: "STEICOtherm TDB 11/2024", betrouwbaarheid: "fabrikant" }, keywords: ["houtvezel", "plaat", "wood fibre", "steicotherm"] },
  { id: "isolatie-natuurlijk-houtvezel-onderdakplaat", categorie: "Isolatie - Natuurlijk", naam: "Houtvezel onderdak-/gevelplaat 270 kg/m³", lambda: 0.048, mu: 5, rho: 270, rd_vast: null, alpha: null, c: 2100, c_bron: { bron: "STEICOuniversal TDB", betrouwbaarheid: "fabrikant" }, keywords: ["houtvezel", "onderdakplaat", "gevelplaat", "wood fibre"] },
  // mu overgenomen van isolatie-natuurlijk-vlas (2), niet getoetst.
  { id: "isolatie-natuurlijk-katoen", categorie: "Isolatie - Natuurlijk", naam: "Katoen (gerecycled)", lambda: 0.039, mu: 2, rho: 20, rd_vast: null, alpha: null, c: 1600, c_bron: { bron: "Le Relais Metisse RT doc. technique 2020", betrouwbaarheid: "fabrikant" }, keywords: ["katoen", "cotton", "metisse", "gerecycled"] },
  { id: "isolatie-natuurlijk-cellulose-inblaas", categorie: "Isolatie - Natuurlijk", naam: "Cellulose (inblaas)", lambda: 0.040, mu: 2, rho: 50, rd_vast: null, alpha: null, c: 2110, c_bron: { bron: "ISOCELL Zellulose productdatablad", betrouwbaarheid: "fabrikant" }, keywords: ["cellulose", "inblaas"] },
  { id: "isolatie-natuurlijk-schapenwol", categorie: "Isolatie - Natuurlijk", naam: "Schapenwol", lambda: 0.037, mu: 2, rho: 18, rd_vast: null, alpha: null, c: 1760, c_bron: { bron: "ISOLENA Optimal TDB", betrouwbaarheid: "fabrikant" }, lambda_bron: { bron: "toets 04-11: ISOLENA Optimal TDB", betrouwbaarheid: "fabrikant" }, keywords: ["schapenwol", "wol"] },
  { id: "isolatie-natuurlijk-hennep", categorie: "Isolatie - Natuurlijk", naam: "Hennep", lambda: 0.038, mu: 2, rho: 39, rd_vast: null, alpha: null, c: 2300, c_bron: { bron: "THERMO HEMP COMBI JUTE TDS feb", betrouwbaarheid: "fabrikant" }, lambda_bron: { bron: "toets 04-11: THERMO HEMP COMBI JUTE TDS feb", betrouwbaarheid: "fabrikant" }, keywords: ["hennep", "thermo-hemp"] },
  { id: "isolatie-natuurlijk-vlas", categorie: "Isolatie - Natuurlijk", naam: "Vlas", lambda: 0.040, mu: 2, rho: 30, rd_vast: null, alpha: null, c: 1550, c_bron: { bron: "Isovlas brochure bouwisolatie 2011", betrouwbaarheid: "fabrikant" }, keywords: ["vlas"] },
  { id: "isolatie-natuurlijk-kurk-platen", categorie: "Isolatie - Natuurlijk", naam: "Kurk (platen)", lambda: 0.04, mu: 10, rho: 110, rd_vast: null, alpha: null, c: 1560, c_bron: { bron: "NEN-EN-ISO 10456:2007 geëxpandeerde kurk ICB", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: NEN-EN-ISO 10456:2007 geëxpandeerde kurk ICB", betrouwbaarheid: "norm" }, keywords: ["kurk"] },
  { id: "isolatie-natuurlijk-kurk-granulaat", categorie: "Isolatie - Natuurlijk", naam: "Kurk (granulaat)", lambda: 0.055, mu: 10, rho: 80, rd_vast: null, alpha: null, c: 1560, c_bron: { bron: "NEN-EN-ISO 10456:2007 ICB c 1560", betrouwbaarheid: "indicatief" }, keywords: ["kurk", "granulaat"] },
  { id: "isolatie-natuurlijk-kokos", categorie: "Isolatie - Natuurlijk", naam: "Kokos", lambda: 0.045, mu: 2, rho: 75, rd_vast: null, alpha: null, c: null, keywords: ["kokos"] },
  { id: "isolatie-natuurlijk-stro", categorie: "Isolatie - Natuurlijk", naam: "Stro", lambda: 0.08, mu: 3, rho: 100, rd_vast: null, alpha: null, c: 1678, c_bron: { bron: "Czajkowski et al., Materials 15(3) 1073", betrouwbaarheid: "literatuur" }, keywords: ["stro", "baal"] },

  // Folie - Dampremmend (sd = mu × d_nominaal)
  { id: "folie-dampremmend-pe-folie-0-15mm", categorie: "Folie - Dampremmend", naam: "PE-folie 0.15mm", lambda: null, mu: 50000, rho: null, rd_vast: 0.0, sd_vast: 7.5, alpha: null, keywords: ["pe", "folie", "dampremmend"] },
  { id: "folie-dampremmend-pe-folie-0-20mm", categorie: "Folie - Dampremmend", naam: "PE-folie 0.20mm", lambda: null, mu: 80000, rho: null, rd_vast: 0.0, sd_vast: 16, alpha: null, keywords: ["pe", "folie", "dampremmend"] },
  // Bitumineuze dampremmer plat dak (besluit Jochem 02-12-2026, msg_49309d90d4ca punt 1; generiek
  // materiaal, geen merknaam, besluit Jochem 02-12 vervolg 4 punt 1). Bron voor sd:
  // ISOCELL, Technische fiche OMEGA ALUBIT VFK Dampscherm, versie 11_2026_NL (isocell.com,
  // PDBL_MA_OMEGA_ALUBIT_SK_NL.pdf, opgehaald 02-12-2026): "Aluminiumlaminaatfolie met
  // versterking uit glasvezellagen. Gecoat met koud bitumen", "sd-waarde >= 1500 m",
  // "Dikte 0.6 mm". sd = de opgegeven ondergrens 1500 m; mu = 1500 / 0,0006 = 2 500 000.
  { id: "folie-dampremmend-bitumen-alu", categorie: "Folie - Dampremmend", naam: "Bitumineuze dampremmer met aluminium", lambda: null, mu: 2500000, rho: null, rd_vast: 0.0, sd_vast: 1500, sd_bron: { bron: "ISOCELL Technische fiche OMEGA ALUBIT VFK 11_2026_NL: sd >= 1500 m, dikte 0,6 mm", betrouwbaarheid: "fabrikant" }, alpha: null, keywords: ["bitumen", "bitumineus", "alu", "aluminium", "dampremmend", "dampremmer", "dampscherm", "plat dak"] },
  { id: "folie-dampremmend-pe-folie-0-30mm-avs", categorie: "Folie - Dampremmend", naam: "PE-folie 0.30mm (AVS)", lambda: null, mu: 100000, rho: null, rd_vast: 0.0, sd_vast: 30, alpha: null, keywords: ["pe", "avs", "dampremmend"] },

  // Folie - Miofol (sd uit productdatabladen)
  { id: "folie-miofol-125s-dampremmend", categorie: "Folie - Miofol", naam: "125S (dampremmend)", merk: "Miofol", lambda: null, mu: 200000, rho: null, rd_vast: 0.0, sd_vast: 25, alpha: null, keywords: ["miofol", "125s", "dampremmend"] },
  { id: "folie-miofol-100s-dampremmend", categorie: "Folie - Miofol", naam: "100S (dampremmend)", merk: "Miofol", lambda: null, mu: 90000, rho: null, rd_vast: 0.0, sd_vast: 9, alpha: null, keywords: ["miofol", "100s"] },
  { id: "folie-miofol-125av-dampdicht-alu", categorie: "Folie - Miofol", naam: "125AV (dampdicht alu)", merk: "Miofol", lambda: null, mu: 7500000, rho: null, rd_vast: 0.0, sd_vast: 1500, alpha: null, keywords: ["miofol", "125av", "alu", "dampdicht"] },
  { id: "folie-miofol-150a-dampdicht-gewapend", categorie: "Folie - Miofol", naam: "150A (dampdicht gewapend)", merk: "Miofol", lambda: null, mu: 10000000, rho: null, rd_vast: 0.0, sd_vast: 1500, alpha: null, keywords: ["miofol", "150a", "alu"] },
  { id: "folie-miofol-200ak-zelfklevend", categorie: "Folie - Miofol", naam: "200AK (zelfklevend)", merk: "Miofol", lambda: null, mu: 10000000, rho: null, rd_vast: 0.0, sd_vast: 1500, alpha: null, keywords: ["miofol", "200ak", "zelfklevend"] },
  { id: "folie-miofol-active-variabel", categorie: "Folie - Miofol", naam: "Active (variabel)", merk: "Miofol", lambda: null, mu: 1000, rho: null, rd_vast: 0.0, sd_vast: 5, alpha: null, keywords: ["miofol", "active", "variabel", "klimaat"] },
  { id: "folie-miofol-125g-dampopen-gevel", categorie: "Folie - Miofol", naam: "125G (dampopen gevel)", merk: "Miofol", lambda: null, mu: 1400, rho: null, rd_vast: 0.0, sd_vast: 0.14, alpha: null, keywords: ["miofol", "125g", "gevel", "dampopen"] },
  { id: "folie-miofol-170ag-alu-gevel", categorie: "Folie - Miofol", naam: "170AG (alu gevel)", merk: "Miofol", lambda: null, mu: 500, rho: null, rd_vast: 0.0, sd_vast: 0.05, alpha: null, keywords: ["miofol", "170ag", "gevel"] },
  { id: "folie-miofol-avs-4-vloerfolie", categorie: "Folie - Miofol", naam: "AVS 4 (vloerfolie)", merk: "Miofol", lambda: null, mu: 500000, rho: null, rd_vast: 0.0, sd_vast: 100, alpha: null, keywords: ["miofol", "avs", "vloer"] },

  // Folie - Pro Clima (sd uit productdatabladen)
  { id: "folie-pro-clima-intello-variabel", categorie: "Folie - Pro Clima", naam: "INTELLO (variabel)", merk: "Pro Clima", lambda: null, mu: 2500, rho: null, rd_vast: 0.0, sd_vast: 0.25, alpha: null, keywords: ["proclima", "intello", "variabel", "klimaat"] },
  { id: "folie-pro-clima-intello-plus", categorie: "Folie - Pro Clima", naam: "INTELLO PLUS", merk: "Pro Clima", lambda: null, mu: 2500, rho: null, rd_vast: 0.0, sd_vast: 0.25, alpha: null, keywords: ["proclima", "intello", "plus"] },
  { id: "folie-pro-clima-db-dampremmend", categorie: "Folie - Pro Clima", naam: "DB+ (dampremmend)", merk: "Pro Clima", lambda: null, mu: 10000, rho: null, rd_vast: 0.0, sd_vast: 2, alpha: null, keywords: ["proclima", "db"] },
  { id: "folie-pro-clima-da-damprem", categorie: "Folie - Pro Clima", naam: "DA (damprem)", merk: "Pro Clima", lambda: null, mu: 10000, rho: null, rd_vast: 0.0, sd_vast: 2, alpha: null, keywords: ["proclima", "da"] },
  { id: "folie-pro-clima-solitex-mento-dampopen", categorie: "Folie - Pro Clima", naam: "SOLITEX MENTO (dampopen)", merk: "Pro Clima", lambda: null, mu: 125, rho: null, rd_vast: 0.0, sd_vast: 0.3, alpha: null, keywords: ["proclima", "solitex", "mento", "onderdak"] },
  { id: "folie-pro-clima-solitex-plus-dampopen", categorie: "Folie - Pro Clima", naam: "SOLITEX PLUS (dampopen)", merk: "Pro Clima", lambda: null, mu: 100, rho: null, rd_vast: 0.0, sd_vast: 0.2, alpha: null, keywords: ["proclima", "solitex", "plus"] },
  { id: "folie-pro-clima-solitex-weldano-dampopen", categorie: "Folie - Pro Clima", naam: "SOLITEX WELDANO (dampopen)", merk: "Pro Clima", lambda: null, mu: 125, rho: null, rd_vast: 0.0, sd_vast: 0.3, alpha: null, keywords: ["proclima", "weldano"] },
  { id: "folie-pro-clima-solitex-fronta-wa", categorie: "Folie - Pro Clima", naam: "SOLITEX FRONTA WA", merk: "Pro Clima", lambda: null, mu: 80, rho: null, rd_vast: 0.0, sd_vast: 0.18, alpha: null, keywords: ["proclima", "fronta", "gevel"] },

  // Folie - Overig
  { id: "folie-overig-epdm", categorie: "Folie - Overig", naam: "EPDM", lambda: 0.25, mu: 10000, rho: 1150, rd_vast: null, alpha: 100, c: 1000, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, rubbers", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: NEN-EN ISO 10456 tabel 3, rubbers", betrouwbaarheid: "norm" }, keywords: ["epdm", "rubber", "dakbedekking"] },
  { id: "folie-overig-bitumen-app", categorie: "Folie - Overig", naam: "Bitumen APP", lambda: 0.23, mu: 50000, rho: 1100, rd_vast: null, alpha: 90, c: 1000, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, bitumen", betrouwbaarheid: "norm" }, keywords: ["bitumen", "app", "dak"] },
  { id: "folie-overig-bitumen-sbs", categorie: "Folie - Overig", naam: "Bitumen SBS", lambda: 0.23, mu: 25000, rho: 1100, rd_vast: null, alpha: 90, c: 1000, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, bitumen", betrouwbaarheid: "norm" }, keywords: ["bitumen", "sbs", "dak"] },
  { id: "folie-overig-pvc-dakbedekking", categorie: "Folie - Overig", naam: "PVC dakbedekking", lambda: 0.14, mu: 50000, rho: 1200, rd_vast: null, alpha: 80, c: 1000, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, kitten/afdichtingen", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: NEN-EN ISO 10456 tabel 3, kitten/afdichtingen", betrouwbaarheid: "norm" }, keywords: ["pvc", "dak"] },
  { id: "folie-overig-tpo-fpo-dakbedekking", categorie: "Folie - Overig", naam: "TPO/FPO dakbedekking", lambda: 0.20, mu: 25000, rho: 900, rd_vast: null, alpha: 80, c: 1800, c_bron: { bron: "ISO 10456 tabel 3 polypropyleen (analogie)", betrouwbaarheid: "indicatief" }, keywords: ["tpo", "fpo", "dak"] },
  { id: "folie-overig-aluminium-pure-folie", categorie: "Folie - Overig", naam: "Aluminium (pure folie)", lambda: null, mu: 10000000, rho: null, rd_vast: 0.0, sd_vast: 1500, alpha: 24, keywords: ["alu", "aluminium", "folie"] },
  // wedi bouwplaat Vapor = wedi bouwplaat + deze laag (epoxyhars, 1,5 mm). Bron: wedi Technische gegevens bouwplaat Vapor NL 2016: sd 283 m, mu 188571 (EN 12086).
  { id: "folie-overig-wedi-vapor-dampremming", categorie: "Folie - Overig", naam: "wedi Vapor epoxyharsdampremming", merk: "wedi", lambda: null, mu: 188571, rho: null, rd_vast: 0.0, sd_vast: 283, alpha: null, keywords: ["wedi", "vapor", "epoxy", "dampremmend", "dampscherm"] },

  // Afwerking
  { id: "afwerking-tegelwerk-keramisch", categorie: "Afwerking", naam: "Tegelwerk keramisch", lambda: 1.3, mu: 200, rho: 2300, rd_vast: null, alpha: 7, c: 840, c_bron: { bron: "EN ISO 10456 Tabel 3 tegels keramiek/porselein 2300/1,3/840", betrouwbaarheid: "norm" }, keywords: ["tegel", "keramisch", "vloer"] },
  { id: "afwerking-tegels-natuursteen", categorie: "Afwerking", naam: "Tegels natuursteen", lambda: 2.8, mu: 1000, rho: 2700, rd_vast: null, alpha: 8, c: 1000, c_bron: { bron: "Th-Bât §2.1", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: Th-Bât §2.1", betrouwbaarheid: "norm" }, keywords: ["tegel", "natuursteen"] },
  { id: "afwerking-stucwerk-gips", categorie: "Afwerking", naam: "Stucwerk gips", lambda: 0.57, mu: 10, rho: 1300, rd_vast: null, alpha: 15, c: 1000, c_bron: { bron: "EN ISO 10456 Tabel 3 gipspleister 1300/0,57", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: EN ISO 10456 Tabel 3 gipspleister 1300/0,57", betrouwbaarheid: "norm" }, keywords: ["stuc", "gips", "pleister"] },
  { id: "afwerking-stucwerk-kalk-cement", categorie: "Afwerking", naam: "Stucwerk kalk-cement", lambda: 1, mu: 20, rho: 1800, rd_vast: null, alpha: 11, c: 1000, c_bron: { bron: "Th-Bât §2.9.2 mortels/pleisters van kalk of cement 1600–1800 kg/m³", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: Th-Bât §2.9.2 mortels/pleisters van kalk of cement 1600–1800 kg/m³", betrouwbaarheid: "norm" }, keywords: ["stuc", "kalk", "cement"] },
  { id: "afwerking-spachtelputz", categorie: "Afwerking", naam: "Spachtelputz", lambda: 0.70, mu: 15, rho: 1400, rd_vast: null, alpha: 12, c: 1000, c_bron: { bron: "Th-Bât §2.9.2 mortels/pleisters 1250–1450 kg/m³", betrouwbaarheid: "norm" }, keywords: ["spachtel", "putz", "pleister"] },
  { id: "afwerking-sierpleister-mineraal", categorie: "Afwerking", naam: "Sierpleister mineraal", lambda: 0.80, mu: 20, rho: 1600, rd_vast: null, alpha: 10, c: 1000, c_bron: { bron: "Th-Bât §2.9.2 mortels/pleisters 1450–1600 kg/m³", betrouwbaarheid: "norm" }, keywords: ["sierpleister", "korrel"] },
  { id: "afwerking-acrylaat-pleister", categorie: "Afwerking", naam: "Acrylaat pleister", lambda: 0.70, mu: 150, rho: 1600, rd_vast: null, alpha: 80, c: null, keywords: ["acrylaat", "pleister", "kunststof"] },
  { id: "afwerking-silicaat-pleister", categorie: "Afwerking", naam: "Silicaat pleister", lambda: 0.7, mu: 50, rho: 1700, rd_vast: null, alpha: 10, c: null, lambda_bron: { bron: "toets 04-11: Sto StoSil R technisch merkblad", betrouwbaarheid: "fabrikant" }, keywords: ["silicaat", "pleister"] },
  { id: "afwerking-siliconen-pleister", categorie: "Afwerking", naam: "Siliconen pleister", lambda: 0.80, mu: 80, rho: 1700, rd_vast: null, alpha: 90, c: null, keywords: ["siliconen", "pleister"] },
  { id: "afwerking-leemstuc", categorie: "Afwerking", naam: "Leemstuc", lambda: 0.91, mu: 8, rho: 1800, rd_vast: null, alpha: 10, c: null, lambda_bron: { bron: "toets 04-11: DIN 18947 leemstuc, dichtheidsklasse 1,8", betrouwbaarheid: "fabrikant" }, keywords: ["leem", "stuc"] },
  { id: "afwerking-kalkverf", categorie: "Afwerking", naam: "Kalkverf", lambda: null, mu: 10, rho: null, rd_vast: 0.0, alpha: null, keywords: ["kalk", "verf"] },
  { id: "afwerking-latexverf", categorie: "Afwerking", naam: "Latexverf", lambda: null, mu: 500, rho: null, rd_vast: 0.0, alpha: null, keywords: ["latex", "verf"] },
  { id: "afwerking-behang-vinyl", categorie: "Afwerking", naam: "Behang vinyl", lambda: null, mu: 20000, rho: null, rd_vast: 0.0, alpha: null, keywords: ["behang", "vinyl"] },
  { id: "afwerking-behang-papier", categorie: "Afwerking", naam: "Behang papier", lambda: null, mu: 10, rho: null, rd_vast: 0.0, alpha: null, keywords: ["behang", "papier"] },

  // Vloer
  { id: "vloer-parket-massief", categorie: "Vloer", naam: "Parket massief", lambda: 0.17, mu: 50, rho: 700, rd_vast: null, alpha: 8, c: 1600, c_bron: { bron: "EN ISO 10456 Tabel 3 hout 700 kg/m³", betrouwbaarheid: "norm" }, keywords: ["parket", "massief", "vloer"] },
  { id: "vloer-laminaat", categorie: "Vloer", naam: "Laminaat", lambda: 0.12, mu: 20, rho: 850, rd_vast: null, alpha: 8, c: 1700, c_bron: { bron: "EGGER support", betrouwbaarheid: "fabrikant" }, lambda_bron: { bron: "toets 04-11: EGGER support", betrouwbaarheid: "fabrikant" }, keywords: ["laminaat", "vloer"] },
  { id: "vloer-pvc-vloer", categorie: "Vloer", naam: "PVC vloer", lambda: 0.25, mu: 50000, rho: 1700, rd_vast: null, alpha: 80, c: 1400, c_bron: { bron: "EN ISO 10456 Tabel 3 kunststof vloerbedekking 1700/0,25/1400", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: EN ISO 10456 Tabel 3 kunststof vloerbedekking 1700/0,25/1400", betrouwbaarheid: "norm" }, keywords: ["pvc", "vinyl", "vloer"] },
  { id: "vloer-linoleum", categorie: "Vloer", naam: "Linoleum", lambda: 0.17, mu: 1000, rho: 1200, rd_vast: null, alpha: 40, c: 1400, c_bron: { bron: "EN ISO 10456 Tabel 3 linoleum 1200/0,17/1400", betrouwbaarheid: "norm" }, keywords: ["linoleum", "marmoleum", "vloer"] },
  { id: "vloer-tapijt-synthetisch", categorie: "Vloer", naam: "Tapijt synthetisch", lambda: 0.06, mu: 5, rho: 200, rd_vast: null, alpha: 80, c: 1300, c_bron: { bron: "EN ISO 10456 Tabel 3 tapijt/textiele vloerbedekking 200/0,06/1300", betrouwbaarheid: "norm" }, keywords: ["tapijt", "vloer"] },
  { id: "vloer-ondervloer-eps", categorie: "Vloer", naam: "Ondervloer EPS", lambda: 0.035, mu: 40, rho: 20, rd_vast: null, alpha: 70, c: 1450, c_bron: { bron: "Th-Bât §2.6.4.1 EPS", betrouwbaarheid: "norm" }, keywords: ["ondervloer", "eps"] },
  { id: "vloer-ondervloer-pur", categorie: "Vloer", naam: "Ondervloer PUR", lambda: 0.030, mu: 50, rho: 50, rd_vast: null, alpha: 60, c: 1400, c_bron: { bron: "Th-Bât §2.6.4.5.1 PUR-platen 27–40 kg/m³", betrouwbaarheid: "norm" }, keywords: ["ondervloer", "pur"] },
  { id: "vloer-ondervloer-rubber", categorie: "Vloer", naam: "Ondervloer rubber", lambda: 0.17, mu: 10000, rho: 1200, rd_vast: null, alpha: 100, c: 1400, c_bron: { bron: "EN ISO 10456 Tabel 3 rubber vloerbedekking 1200/0,17/1400", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: EN ISO 10456 Tabel 3 rubber vloerbedekking 1200/0,17/1400", betrouwbaarheid: "norm" }, keywords: ["ondervloer", "rubber"] },

  // Metaal
  { id: "metaal-aluminium", categorie: "Metaal", naam: "Aluminium", lambda: 160, mu: 10000000, rho: 2800, rd_vast: null, alpha: 24, c: 880, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, metalen", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: NEN-EN ISO 10456 tabel 3, metalen", betrouwbaarheid: "norm" }, keywords: ["alu", "aluminium"] },
  { id: "metaal-staal", categorie: "Metaal", naam: "Staal", lambda: 50.0, mu: 10000000, rho: 7850, rd_vast: null, alpha: 12, c: 450, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, metalen", betrouwbaarheid: "norm" }, keywords: ["staal", "steel"] },
  { id: "metaal-rvs", categorie: "Metaal", naam: "RVS", lambda: 17, mu: 10000000, rho: 7900, rd_vast: null, alpha: 16, c: 460, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, metalen", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: NEN-EN ISO 10456 tabel 3, metalen", betrouwbaarheid: "norm" }, keywords: ["rvs", "roestvaststaal", "inox"] },
  { id: "metaal-koper", categorie: "Metaal", naam: "Koper", lambda: 380.0, mu: 10000000, rho: 8900, rd_vast: null, alpha: 17, c: 380, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, metalen", betrouwbaarheid: "norm" }, keywords: ["koper", "copper"] },
  { id: "metaal-zink", categorie: "Metaal", naam: "Zink", lambda: 110.0, mu: 10000000, rho: 7130, rd_vast: null, alpha: 36, c: 380, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, metalen", betrouwbaarheid: "norm" }, keywords: ["zink", "zinc"] },
  { id: "metaal-lood", categorie: "Metaal", naam: "Lood", lambda: 35.0, mu: 10000000, rho: 11300, rd_vast: null, alpha: 29, c: 130, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, metalen", betrouwbaarheid: "norm" }, keywords: ["lood", "lead"] },

  // Kunststof
  { id: "kunststof-polyetheen-pe", categorie: "Kunststof", naam: "Polyetheen (PE)", lambda: 0.33, mu: 100000, rho: 950, rd_vast: null, alpha: 100, c: 2200, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, kunststoffen", betrouwbaarheid: "norm" }, keywords: ["pe", "polyetheen"] },
  // Nieuwe variant (O-2026-11-28-01 stap B, voorstel). mu en alpha overgenomen van kunststof-polyetheen-pe, niet getoetst.
  { id: "kunststof-polyetheen-hdpe", categorie: "Kunststof", naam: "Polyetheen hoge dichtheid (HDPE)", lambda: 0.5, mu: 100000, rho: 980, rd_vast: null, alpha: 100, c: 1800, c_bron: { bron: "NEN-EN ISO 10456 tabel 3 via Th-Bât/CAT-EC", betrouwbaarheid: "norm" }, keywords: ["pe", "hdpe", "polyetheen", "kunststof"] },
  { id: "kunststof-polypropyleen-pp", categorie: "Kunststof", naam: "Polypropyleen (PP)", lambda: 0.22, mu: 10000, rho: 910, rd_vast: null, alpha: 100, c: 1800, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, kunststoffen", betrouwbaarheid: "norm" }, keywords: ["pp", "polypropyleen"] },
  { id: "kunststof-pvc-hard", categorie: "Kunststof", naam: "PVC hard", lambda: 0.17, mu: 50000, rho: 1400, rd_vast: null, alpha: 80, c: 900, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, kunststoffen", betrouwbaarheid: "norm" }, keywords: ["pvc", "hard"] },
  { id: "kunststof-pvc-zacht", categorie: "Kunststof", naam: "PVC zacht", lambda: 0.14, mu: 100000, rho: 1300, rd_vast: null, alpha: 90, c: 1000, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, kitten/afdichtingen", betrouwbaarheid: "norm" }, keywords: ["pvc", "zacht"] },
  { id: "kunststof-polycarbonaat", categorie: "Kunststof", naam: "Polycarbonaat", lambda: 0.20, mu: 5000, rho: 1200, rd_vast: null, alpha: 65, c: 1200, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, kunststoffen", betrouwbaarheid: "norm" }, keywords: ["pc", "polycarbonaat"] },
  { id: "kunststof-pmma-acrylaat", categorie: "Kunststof", naam: "PMMA (Acrylaat)", lambda: 0.18, mu: 10000, rho: 1180, rd_vast: null, alpha: 80, c: 1500, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, kunststoffen", betrouwbaarheid: "norm" }, keywords: ["pmma", "acrylaat", "plexiglas"] },
  { id: "kunststof-nylon-pa", categorie: "Kunststof", naam: "Nylon (PA)", lambda: 0.25, mu: 100, rho: 1150, rd_vast: null, alpha: 90, c: 1600, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, kunststoffen", betrouwbaarheid: "norm" }, keywords: ["nylon", "pa"] },
  { id: "kunststof-siliconen", categorie: "Kunststof", naam: "Siliconen", lambda: 0.35, mu: 5000, rho: 1100, rd_vast: null, alpha: 100, c: 1000, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, kitten", betrouwbaarheid: "norm" }, keywords: ["siliconen"] },

  // Glas
  { id: "glas-glas-float", categorie: "Glas", naam: "Glas float", lambda: 1.0, mu: 10000000, rho: 2500, rd_vast: null, alpha: 9, c: 750, c_bron: { bron: "NEN-EN ISO 10456 tabel 3, glas", betrouwbaarheid: "norm" }, keywords: ["glas", "float", "ruit"] },
  { id: "glas-glasblokken", categorie: "Glas", naam: "Glasblokken", lambda: 0.8, mu: 10000000, rho: 1400, rd_vast: null, alpha: 9, c: 750, c_bron: { bron: "afgeleid, geen normwaarde", betrouwbaarheid: "indicatief" }, keywords: ["glasblok"] },

  // Overig
  { id: "overig-aarde-droog", categorie: "Overig", naam: "Aarde droog", lambda: 0.52, mu: 2, rho: 1500, rd_vast: null, alpha: null, c: 1840, c_bron: { bron: "CAT-EC", betrouwbaarheid: "literatuur" }, keywords: ["aarde", "grond"] },
  { id: "overig-aarde-vochtig", categorie: "Overig", naam: "Aarde vochtig", lambda: 1.5, mu: 50, rho: 1800, rd_vast: null, alpha: null, c: 1670, c_bron: { bron: "NEN-EN ISO 10456 tabel 3 en NEN-EN ISO 13370", betrouwbaarheid: "norm" }, keywords: ["aarde", "grond", "vochtig"] },
  { id: "overig-zand-droog", categorie: "Overig", naam: "Zand droog", lambda: 0.33, mu: 2, rho: 1500, rd_vast: null, alpha: null, c: null, keywords: ["zand"] },
  { id: "overig-grind", categorie: "Overig", naam: "Grind", lambda: 2, mu: 2, rho: 2000, rd_vast: null, alpha: null, c: 1000, c_bron: { bron: "NEN-EN ISO 10456 tabel 3 en NEN-EN ISO 13370", betrouwbaarheid: "norm" }, lambda_bron: { bron: "toets 04-11: NEN-EN ISO 10456 tabel 3 en NEN-EN ISO 13370", betrouwbaarheid: "norm" }, keywords: ["grind"] },
];

// ---------- Build indexed database ----------

const usedSlugs = new Set<string>();
const usedExplicitIds = new Set<string>();

export const MATERIALS_DATABASE: Material[] = RAW_MATERIALS.map((raw) => {
  let id: string;
  if (raw.id) {
    // Expliciet id: extern contract (Revit-materiaalkoppeling). Dubbele
    // expliciete id's zijn een fout in de database, geen edge case om
    // stilzwijgend op te lossen met een suffix.
    if (usedExplicitIds.has(raw.id)) {
      throw new Error(
        `materialsDatabase: dubbel expliciet id "${raw.id}" (materiaal "${raw.naam}"). Expliciete id's moeten uniek zijn.`,
      );
    }
    usedExplicitIds.add(raw.id);
    id = raw.id;
  } else {
    // Fallback voor user-defined materialen zonder vast id.
    id = slug(raw.categorie, raw.naam);
    if (usedSlugs.has(id)) {
      let suffix = 2;
      while (usedSlugs.has(`${id}-${suffix}`)) suffix++;
      id = `${id}-${suffix}`;
    }
  }
  usedSlugs.add(id);

  return {
    id,
    name: raw.naam,
    category: mapCategory(raw.categorie),
    brand: raw.merk ?? null,
    lambda: raw.lambda,
    lambdaWet: raw.lambda_nat ?? null,
    mu: raw.mu,
    rho: raw.rho,
    rdFixed: raw.rd_vast,
    sdFixed: raw.sd_vast ?? null,
    sdSource: raw.sd_bron ?? null,
    alpha: raw.alpha ?? null,
    c: raw.c ?? null,
    cSource: raw.c != null ? (raw.c_bron ?? null) : null,
    lambdaSource: raw.lambda_bron ?? null,
    keywords: raw.keywords,
    isBuiltIn: true,
    hatchPattern: raw.hatch_pattern,
  };
});

const MATERIAL_INDEX = new Map(MATERIALS_DATABASE.map((m) => [m.id, m]));

// ---------- Visuele categorie-eigenschappen (voor Glaser-diagram) ----------

export interface CategoryVisual {
  /** Vulkleur voor laag-band in diagram. */
  color: string;
  /** SVG pattern-id voor arcering (optioneel). */
  patternId?: string;
}

/** Kleuren en arceringen per materiaalcategorie. */
export const MATERIAL_CATEGORY_VISUALS: Record<MaterialCategory, CategoryVisual> = {
  metselwerk:         { color: "#d4736a", patternId: "hatch-masonry" },
  beton:              { color: "#b0b0b0", patternId: "hatch-concrete" },
  isolatie_mineraal:  { color: "#fde047", patternId: "hatch-insulation-mineral" },
  isolatie_kunststof: { color: "#f9a8d4", patternId: "hatch-insulation-plastic" },
  isolatie_natuurlijk:{ color: "#86efac", patternId: "hatch-insulation-natural" },
  hout:               { color: "#c68642", patternId: "hatch-wood" },
  spouw:              { color: "#ffffff" },
  folie:              { color: "#a5b4fc", patternId: "hatch-foil" },
  afwerking:          { color: "#e7e5e4", patternId: "hatch-finish" },
  plaatmateriaal:     { color: "#fbbf24", patternId: "hatch-board" },
  mortel:             { color: "#d6d3d1", patternId: "hatch-mortar" },
  natuursteen:        { color: "#9ca3af", patternId: "hatch-natural-stone" },
  vloer:              { color: "#d1d5db", patternId: "hatch-floor" },
  metaal:             { color: "#94a3b8", patternId: "hatch-metal" },
  kunststof:          { color: "#c084fc", patternId: "hatch-plastic" },
  glas:               { color: "#67e8f9", patternId: "hatch-glass" },
  overig:             { color: "#e5e7eb", patternId: "hatch-other" },
};

// ---------- Query functies ----------

/** Haal materiaal op basis van id. */
export function getMaterialById(id: string): Material | undefined {
  return MATERIAL_INDEX.get(id);
}

/** Zoek materialen op naam + keywords (case-insensitive substring match). */
export function searchMaterials(query: string): Material[] {
  if (!query.trim()) return MATERIALS_DATABASE;
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  return MATERIALS_DATABASE.filter((m) => {
    const haystack = [m.name, ...m.keywords].join(" ").toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}
