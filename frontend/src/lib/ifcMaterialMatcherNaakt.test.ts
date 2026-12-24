import { describe, expect, it } from "vitest";

import { matchIfcMaterial, type NoMatchReason } from "./ifcMaterialMatcher";
import { getMaterialById } from "./materialsDatabase";
import { NAAKT_TO_MATERIAL } from "./naaktMaterials";

/** OBL-3 stap 1: review D-02 (tabel sectie 5), C-modeller-01 en C-modeller-11. */
const GEKOPPELD: ReadonlyArray<readonly [string, string]> = [
  ["gips_gipsplaat_generiek", "plaatmateriaal-gipskartonplaat"],
  ["gips_gipskarton_ntb", "plaatmateriaal-gipskartonplaat"],
  ["metaal_aluminium_profiel", "metaal-aluminium"],
  ["hout_vuren_generiek", "hout-naaldhout"],
  ["hout_vuren_ntb", "hout-naaldhout"],
  ["hout_hardhout_profiel_iroko", "hout-tropisch-hardhout"],
  ["hout_hardhout_profiel_frake_onbehandeld", "hout-tropisch-hardhout"],
  ["hout_clt_generiek", "hout-clt-vuren-nta-8800-forfaitair"],
  ["Holz", "hout-naaldhout"],
  ["n7_isolatie_PIR", "isolatie-kunststof-pir"],
  ["isolatie_pir_ntb", "isolatie-kunststof-pir"],
  ["n7_isolatie_resol", "isolatie-kunststof-resolschuim-phenol"],
  ["isolatie_resolschuim_ntb", "isolatie-kunststof-resolschuim-phenol"],
  ["f2_cempanel", "plaatmateriaal-cementgebonden-plaat"],
  ["cement_vezelcement_ntb", "plaatmateriaal-vezelcementplaat"],
  ["o1_glas_helder", "glas-glas-float"],
  ["glas_helder_ntb", "glas-glas-float"],
  ["i4_beplating_multiplex", "hout-hardhout-multiplex"],
  ["NLRS_h3_staal_verzinkt", "metaal-staal"],
  ["luchtspouw", "spouw-spouw-niet-gevent-rd-0-17"],
  ["virtueel_lucht_spouw", "spouw-spouw-niet-gevent-rd-0-17"],
  ["air_gap", "spouw-spouw-niet-gevent-rd-0-17"],
  ["PIR isolatie 120 mm", "isolatie-kunststof-pir"],
  ["Spouwisolatie glaswol", "isolatie-mineraal-glaswol"],
  ["Isolatiesteen", "metselwerk-a2-poriso"],
  ["Aluminium profiel", "metaal-aluminium"],
  ["Pleisterwerk", "afwerking-stucwerk-gips"],
];

const OPEN: ReadonlyArray<readonly [string, NoMatchReason]> = [
  ["isolatie_ntb_ntb", "te_bepalen"],
  ["isolatie_generiek_ntb", "te_bepalen"],
  ["n7_isolatie_ntb", "te_bepalen"],
  ["beton_ntb_ntb", "te_bepalen"],
  ["hout_ntb_ntb", "te_bepalen"],
  ["ntb_ntb_ntb", "te_bepalen"],
  ["steenachtig_baksteen_generiek", "onbekend_kenmerk"],
  ["bitumen_ntb_ntb", "te_bepalen"],
  ["beton_cellenbeton_ntb", "onbekend_kenmerk"],
  ["isolatie_bestaatniet_ntb", "onbekend_kenmerk"],
  ["kunststof_ntb_plaat_wit", "te_bepalen"],
  ["hout_bi_54mm_dubbel_helder_WBDBO00", "onbekend_kenmerk"],
  ["kunststof_eva-schuim_plaat", "onbekend_kenmerk"],
  ["samengesteld_element_plafond_systeemplafond_600x600_wit", "onbekend_kenmerk"],
  ["Isolatie", "te_bepalen"],
  ["Isolatie 120 mm", "te_bepalen"],
  ["Thermische isolatie", "te_bepalen"],
  ["Spouwisolatie", "te_bepalen"],
  ["Insulation", "te_bepalen"],
  ["Brick", "onbekend"],
  ["31_CWM_67x139", "onbekend"],
  ["2. Uitzetraam", "onbekend"],
  ["onbekend", "onbekend"],
];

describe("matchIfcMaterial: NAA.K.T. en open namen", () => {
  it.each(GEKOPPELD)("%s -> %s", (naam, id) => {
    expect(matchIfcMaterial(naam).material?.id ?? null).toBe(id);
  });

  it.each([
    ["kunststof_epoxyhars_bedekking_gietvloer", "kunststof-polypropyleen-pp"],
    ["hout_wenge_profiel", "hout-tropisch-hardhout"],
    ["metaal_messing_plaat", "metaal-staal"],
    ["steenachtig_baksteen_steen_gevelsteen", "metselwerk-baksteen-1800-kg-m"],
    ["isolatie_minerale-wol_plaat_spouwplaat", "isolatie-mineraal-minerale-wol-platen"],
    ["isolatie_minerale-wol_plaat_scheidingswand", "isolatie-mineraal-minerale-wol-platen"],
    ["isolatie_minerale-wol_deken", "isolatie-mineraal-minerale-wol-dekens"],
    ["bitumen_generiek_bedekking_dakbaan-2-laags", "folie-overig-bitumen-app"],
    ["beton_voorgespannen_prefab-element_kanaalplaat", "beton-kanaalplaatvloer"],
    ["beton_voorgespannen_ligger", "beton-beton-gewapend"],
  ])("%s krijgt een materiaal, als aanname", (naam, id) => {
    const m = matchIfcMaterial(naam);
    expect(m.material?.id).toBe(id);
    expect(m.confidence).toBe("heuristic");
  });

  it.each(OPEN)("%s blijft open (%s)", (naam, reason) => {
    const m = matchIfcMaterial(naam);
    expect(m.material?.id ?? null).toBeNull();
    expect(m.confidence).toBe("none");
    expect(m.reason).toBe(reason);
  });

  it("elke NAA.K.T.-koppeling wijst naar een bestaand materiaal", () => {
    const kapot = Object.entries(NAAKT_TO_MATERIAL).filter(([, id]) => !getMaterialById(id));
    expect(kapot).toEqual([]);
  });
});
