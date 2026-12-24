/**
 * Handgeschreven TypeScript-spiegel van de Rust BENG-typen.
 *
 * Bron (serde-casing is normatief — spiegel exact):
 *  - Resultaat: `crates/openaec-project-shared/src/beng/mod.rs`
 *    (`BengResult`, `IndicatorReport`, `TojuliBengSummary`, `TojuliMethod`,
 *    `ServiceBreakdownKwhM2`).
 *  - Invoer: `crates/openaec-project-shared/src/energy.rs`
 *    (`EnergyInput` + sub-DTO's).
 *
 * Casing-conventies uit de Rust `#[serde(rename_all = ...)]`-attributen:
 *  - Struct-velden: snake_case (serde-default) — bv. `max_tojuli_k`,
 *    `service_breakdown_kwh_m2`, `wtw_efficiency`.
 *  - Generator/methode-enums: snake_case — `heat_pump_air`, `per_orientation`.
 *  - Ventilatiesysteem + BACS-klasse: UPPERCASE — `A`..`E`, `A`..`D`.
 *
 * Optionele velden (`Option<T>` met `skip_serializing_if`) → `field?: T | null`;
 * ze mogen bij het verzenden ontbreken. NIET via `npm run generate-types`
 * regenereren (kapotte pipeline) — dit bestand blijft handmatig.
 */

// ---------------------------------------------------------------------------
// Resultaat-typen (beng/mod.rs)
// ---------------------------------------------------------------------------

/** Eén BENG-indicator met (indien beschikbaar) grenswaarde en pass/fail. */
export interface IndicatorReport {
  /** Berekende waarde (BENG 1/2 in kWh/(m²·jr), BENG 3 in %). */
  value: number;
  /** Grenswaarde uit het Bbl (art. 4.149), of `null` als niet-geverifieerd. */
  limit: number | null;
  /** Voldoet de indicator? `null` als er geen grenswaarde is. */
  pass: boolean | null;
}

/** Methode waarmee de TOjuli-indicator is bepaald (serde snake_case). */
export type TojuliMethod = "actively_cooled" | "per_orientation";

/** TOjuli-oververhittingssamenvatting (§5.7 / Bbl 4.149b). */
export interface TojuliBengSummary {
  /** Maatgevende TOjuli [K]. */
  max_tojuli_k: number;
  /** Grenswaarde [K] (Bbl art. 4.149b lid 1). */
  limit_k: number;
  /** Is de rekenzone actief gekoeld? */
  actively_cooled: boolean;
  /** Voldoet de zone? `null` blijft gereserveerd voor niet-toetsbare gevallen. */
  pass: boolean | null;
  /** Gebruikte bepalingsmethode. */
  method: TojuliMethod;
}

/**
 * Primair energiegebruik per dienst in kWh/(m²·jr) — negatief voor PV
 * (netto opwekking).
 */
export interface ServiceBreakdownKwhM2 {
  heating: number;
  cooling: number;
  dhw: number;
  ventilation_aux: number;
  /** Verlichting (0 voor de woonfunctie). */
  lighting: number;
  /** PV-opwekking (negatief). */
  pv: number;
}

/** Volledig BENG-resultaat voor een ProjectV2. */
export interface BengResult {
  /** BENG 1 — energiebehoefte [kWh/(m²·jr)]. */
  beng1: IndicatorReport;
  /** BENG 2 — karakteristiek primair fossiel energiegebruik [kWh/(m²·jr)]. */
  beng2: IndicatorReport;
  /** BENG 3 — aandeel hernieuwbare energie [%]. */
  beng3: IndicatorReport;
  /** TOjuli-oververhitting. */
  tojuli: TojuliBengSummary;
  /** Energielabel (A++++ t/m G). */
  energy_label: string;
  /** Hernieuwbaar aandeel [0..=1]. */
  renewable_share: number;
  /** CO₂-uitstoot [kg/(m²·jr)]. */
  co2_kg_per_m2: number;
  /** Gebruiksoppervlak A_g [m²]. */
  a_g_m2: number;
  /** Verliesoppervlak A_ls [m²] (thermische schil). */
  a_ls_m2: number;
  /** Vormfactor A_ls/A_g. */
  als_ag_ratio: number;
  /** Primair energiegebruik per dienst [kWh/(m²·jr)]. */
  service_breakdown_kwh_m2: ServiceBreakdownKwhM2;
  /** Bekende vereenvoudigingen/stubs die op dit resultaat van toepassing zijn. */
  notes: string[];
  /**
   * Bronregistratie per deelsysteem (F4c-dossierplicht) — alleen niet-forfait
   * bronnen. Additief; leeg voor projecten zonder bronopgave.
   */
  value_sources: ValueSourceReport[];
  /** Geometrie uit een nog niet geijkte import: uitkomst indicatief. */
  te_controleren?: boolean;
}

// ---------------------------------------------------------------------------
// Bronregistratie (F4c) — dossierplicht van prestatiewaarden
// ---------------------------------------------------------------------------

/** Soort herkomst van een prestatiewaarde (serde snake_case). */
export type ValueSourceKind =
  | "forfait"
  | "kwaliteitsverklaring"
  | "gelijkwaardigheidsverklaring"
  | "meting"
  | "overig";

/**
 * Herkomst van de prestatiewaarden van één deelsysteem (NTA 8800-dossierplicht).
 * Puur metadata — beïnvloedt de berekening niet. Korrel = deelsysteem (zie
 * `energy.rs`-module-doc), dus één `source` per subsysteem, per PV-veld apart.
 */
export interface ValueSource {
  kind: ValueSourceKind;
  /** Referentie naar het brondocument (BCRG-attest, meetrapport, …). */
  reference?: string | null;
}

/** Deelsysteem waarop een bronregistratie betrekking heeft (serde snake_case). */
export type BengSubsystem =
  | "heating"
  | "dhw"
  | "dwtw"
  | "ventilation"
  | "cooling"
  | "pv";

/** Eén doorgegeven bronregistratie in het resultaat (alleen niet-forfait). */
export interface ValueSourceReport {
  system: BengSubsystem;
  /** Optioneel label (bv. PV-veld-naam/-id) om gelijksoortige bronnen te scheiden. */
  label?: string | null;
  kind: ValueSourceKind;
  reference?: string | null;
}

// ---------------------------------------------------------------------------
// Invoer-DTO (energy.rs) — `ProjectV2::energy`
// ---------------------------------------------------------------------------

/** Opwekker-type verwarming (serde snake_case). */
export type HeatGeneratorType =
  | "hr_boiler"
  | "heat_pump_air"
  | "heat_pump_ground"
  | "electric_resistance"
  | "district_heating";

/** HR-ketelklasse (serde snake_case). */
export type HrBoilerClass = "hr100" | "hr104" | "hr107";

/** Afgiftesysteem verwarming (serde snake_case). */
export type HeatEmissionType =
  | "radiator_high_temp"
  | "radiator_low_temp"
  | "floor_heating"
  | "air_heating"
  | "radiant_panel";

/** Type regeling (NTA 8800 tabel 9.4). */
export type HeatingControlType =
  | "main_room_thermostat"
  | "central_with_room_valves"
  | "individual_per_room"
  | "unknown";

/** Waterzijdig inregelen (NTA 8800 tabel 9.3). */
export type HydraulicBalancingType = "none_or_unknown" | "static" | "dynamic";

/** Verwarmingssysteem-invoer (NTA 8800 H.9). */
export interface HeatingInput {
  generator: HeatGeneratorType;
  /** Seizoens-COP — alleen warmtepomp-varianten. */
  cop?: number | null;
  /** HR-ketelklasse — alleen `hr_boiler`. */
  hr_class?: HrBoilerClass | null;
  /** Grensvlak-factor — alleen `district_heating`. */
  district_factor?: number | null;
  emission?: HeatEmissionType | null;
  distribution_efficiency?: number | null;
  /** Vervallen: NTA 8800 kent geen regelrendement; wordt genegeerd. */
  control_factor?: number | null;
  /** Type regeling (tabel 9.4); afwezig = onbekend. */
  control_type?: HeatingControlType | null;
  /** Waterzijdig inregelen (tabel 9.3); afwezig = niet of onbekend. */
  hydraulic_balancing?: HydraulicBalancingType | null;
  /** Dekkingsgraad (0..=1); Rust-default 1,0. */
  coverage_fraction?: number;
  /** Herkomst van de verwarmingskentallen (dossierplicht; puur metadata). */
  source?: ValueSource | null;
}

/** Opwekker-type warm tapwater (serde snake_case). */
export type DhwGeneratorType =
  | "hr_combi_boiler"
  | "electric_boiler"
  | "heat_pump"
  | "district_heating";

/** Wijze van aansluiten van een DWTW-unit (NTA 8800 tabel 13.8). */
export type DwtwConnection =
  | "mixer_and_appliance"
  | "mixer_only"
  | "appliance_only"
  | "shared_or_unknown";

/** Douchewater-warmteterugwinning. */
export interface DwtwInput {
  /** Thermisch rendement η_W;sh;rcd (0..=1), vóór de correcties van formule 13.51. */
  efficiency: number;
  /** Aandeel douche in Q_W;nd (0..=1); afwezig = tabel 13.7 per gebruiksfunctie. */
  douche_aandeel?: number | null;
  /** Wijze van aansluiten; afwezig = onbekend (factor 0,75). */
  aansluiting?: DwtwConnection | null;
  /** Herkomst van het DWTW-rendement (dossierplicht; puur metadata). */
  source?: ValueSource | null;
}

/** Warm-tapwater-invoer (NTA 8800 H.13). */
export interface DhwInput {
  generator: DhwGeneratorType;
  /** η_W;gen of SCOP_W (warmtepomp). */
  efficiency?: number | null;
  /**
   * Douchewater-WTW. `null` (clear-conventie van dit blok) én afwezig
   * (`undefined`, zoals Rust-serde bij `skip_serializing_if` levert) betekenen
   * beide "geen DWTW-unit" — lees altijd via `?? undefined`, zodat er geen
   * runtime-verschil tussen de twee bestaat.
   */
  dwtw?: DwtwInput | null;
  /** Zonneboiler aanwezig (V2-scope in de crate; nu louter invoer). */
  has_solar_boiler?: boolean;
  solar_boiler_fraction?: number | null;
  /** Herkomst van de tapwaterkentallen (dossierplicht; puur metadata). */
  source?: ValueSource | null;
}

/**
 * Ventilatiesysteem-type A–E (serde UPPERCASE). NTA 8800-conventie:
 * B = mechanische toevoer, C = mechanische afvoer.
 */
export type EnergyVentilationSystemType = "A" | "B" | "C" | "D" | "E";

/** Ventilatie-invoer (NTA 8800 H.11). */
export interface VentilationInput {
  system: EnergyVentilationSystemType;
  /** WTW-rendement η_hr (0..=1). Aanwezigheid activeert WTW bij systeem D. */
  wtw_efficiency?: number | null;
  /** f_SFP in W/(m³/h) (NTA 8800 tab 11.23). */
  sfp_w_per_m3h?: number | null;
  bypass_enabled?: boolean;
  mechanical_supply_m3_per_h?: number | null;
  mechanical_exhaust_m3_per_h?: number | null;
  infiltration_m3_per_h?: number | null;
  /** Herkomst van de ventilatiekentallen (η_WTW, SFP; puur metadata). */
  source?: ValueSource | null;
}

/** Koudeopwekker-type (serde snake_case). */
export type CoolingGeneratorType = "compression" | "absorption" | "free_cooling";

/** Koel-invoer (NTA 8800 H.10). Aanwezigheid van dit blok = actieve koeling. */
export interface CoolingInput {
  generator: CoolingGeneratorType;
  /** SEER/SCOP_cooling voor compressiekoeling. */
  seer?: number | null;
  /** COP voor absorptiekoeling. */
  cop?: number | null;
  /** Benuttingsfractie (0..=1) voor vrije koeling. */
  free_cooling_fraction?: number | null;
  /** Herkomst van de koelkentallen (SEER/COP; puur metadata). */
  source?: ValueSource | null;
}

/** Eén PV-veld/-string (NTA 8800 H.16). */
export interface PvInput {
  id?: string | null;
  name?: string | null;
  /** Piekvermogen in kWp (> 0). */
  peak_power_kwp: number;
  /** Azimut in graden (0 = noord, 90 = oost, 180 = zuid, 270 = west). */
  azimuth_degrees: number;
  /** Hellingshoek in graden (0 = horizontaal, 90 = verticaal). */
  tilt_degrees: number;
  system_efficiency?: number | null;
  inverter_efficiency?: number | null;
  shadow_factor?: number | null;
  /** Herkomst van de PV-kentallen (per veld apart; puur metadata). */
  source?: ValueSource | null;
}

/** BACS-klasse (serde UPPERCASE; NEN-EN-ISO 52120-1). */
export type BacsClassInput = "A" | "B" | "C" | "D";

/** Gebouwautomatisering-invoer (NTA 8800 §5.5.8). */
export interface AutomationInput {
  /** Klasse voor de automatische regelingen. */
  bacs_class: BacsClassInput;
  /** Klasse voor het energiemanagement; afwezig = gelijk aan `bacs_class`. */
  energy_management_class?: BacsClassInput | null;
}

/**
 * Additief installatie-/opwek-invoerblok op `ProjectV2` (`ProjectV2::energy`).
 * Alle deelsystemen optioneel; een ontbrekend systeem = norm-forfait of nul.
 */
export interface EnergyInput {
  heating?: HeatingInput | null;
  dhw?: DhwInput | null;
  ventilation?: VentilationInput | null;
  cooling?: CoolingInput | null;
  /** PV-velden/-strings. Lege lijst = geen PV. */
  pv?: PvInput[];
  /** Gebouwautomatisering (BACS). Afwezig = geen systeem. */
  automation?: AutomationInput | null;
  /** Verwarmings- of koelsysteem boven 290 kW; afwezig = onbekend (utiliteit: telt als ja). */
  system_power_above_290_kw?: boolean | null;
}
