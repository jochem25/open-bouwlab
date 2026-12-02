/**
 * Orientatie van de catalogusopbouwen (besluit Jochem 02-12-2026, msg_df7ce9a9ef39
 * punt 2, O-2026-11-28-01).
 *
 * App-conventie: laag 0 = binnenzijde, laatste laag = buitenzijde (binnen ->
 * buiten). Rc/U, Glaser, jaarbalans, dynamisch en lambda per laag lezen de lagen
 * zo. Het platte dak stond tot 02-12-2026 omgekeerd (buiten -> binnen).
 */

import { describe, expect, it } from "vitest";

import { CONSTRUCTION_CATALOGUE } from "./constructionCatalogue";
import { outerBoundaryIndex } from "./layerLambda";

const LAYERED = CONSTRUCTION_CATALOGUE.filter((e) => (e.layers?.length ?? 0) > 0);

/** Per opbouw: [binnenste laag (index 0), buitenste laag (laatste index)]. */
const EXPECTED_SIDES: Record<string, [inside: string, outside: string]> = {
  "spouwmuur-nieuwbouw": ["afwerking-stucwerk-gips", "metselwerk-b4-gevelklinkers"],
  "spouwmuur-standaard": ["afwerking-stucwerk-gips", "metselwerk-b4-gevelklinkers"],
  "buitenwand-metselwerk": ["afwerking-stucwerk-gips", "metselwerk-b4-gevelklinkers"],
  "spouwmuur-bestaand-na-isolatie": ["afwerking-stucwerk-gips", "metselwerk-b4-gevelklinkers"],
  "spouwmuur-ongeisoleerd": ["afwerking-stucwerk-gips", "metselwerk-b1-rood"],
  "houtskeletwand-nieuwbouw": ["plaatmateriaal-gipskartonplaat", "plaatmateriaal-vezelcementplaat"],
  "buitenwand-houtskelet": ["plaatmateriaal-gipskartonplaat", "plaatmateriaal-vezelcementplaat"],
  "hsb-buitenwand-basis": ["plaatmateriaal-gipskartonplaat", "plaatmateriaal-vezelcementplaat"],
  "hsb-buitenwand-nieuwbouw": ["plaatmateriaal-gipskartonplaat", "plaatmateriaal-vezelcementplaat"],
  "hsb-buitenwand-hoge-isolatie": [
    "plaatmateriaal-gipskartonplaat",
    "plaatmateriaal-vezelcementplaat",
  ],
  "hsb-dak-keper": ["plaatmateriaal-gipskartonplaat", "hout-naaldhout"],
  "buitenwand-etics-cellenbeton": ["afwerking-stucwerk-gips", "afwerking-sierpleister-mineraal"],
  "binnenwand-kalkzandsteen": ["afwerking-stucwerk-gips", "afwerking-stucwerk-gips"],
  "binnenwand-licht": ["plaatmateriaal-gipskartonplaat", "plaatmateriaal-gipskartonplaat"],
  "binnenwand-cellenbeton": ["afwerking-stucwerk-gips", "afwerking-stucwerk-gips"],
  "woningscheidende-wand": ["afwerking-stucwerk-gips", "afwerking-stucwerk-gips"],
  "begane-grondvloer-nieuwbouw": ["beton-cementdekvloer", "beton-beton-gewapend"],
  "betonvloer-geisoleerd": ["beton-cementdekvloer", "afwerking-stucwerk-gips"],
  "houten-vloer-geisoleerd": ["vloer-parket-massief", "hout-naaldhout"],
  "verdiepingsvloer-geisoleerd": ["beton-cementdekvloer", "afwerking-stucwerk-gips"],
  "tussenvloer-beton": ["beton-cementdekvloer", "afwerking-stucwerk-gips"],
  "begane-grondvloer": ["beton-cementdekvloer", "beton-beton-gewapend"],
  "betonvloer-ongeisoleerd": ["beton-cementdekvloer", "afwerking-stucwerk-gips"],
  "plat-dak-nieuwbouw": ["afwerking-stucwerk-gips", "folie-overig-bitumen-sbs"],
  "plat-dak-geisoleerd": ["afwerking-stucwerk-gips", "folie-overig-bitumen-sbs"],
  "hellend-dak-nieuwbouw": ["plaatmateriaal-gipskartonplaat", "hout-naaldhout"],
  "hellend-dak-geisoleerd": ["plaatmateriaal-gipskartonplaat", "hout-naaldhout"],
  "plat-dak-ongeisoleerd": ["afwerking-stucwerk-gips", "folie-overig-bitumen-sbs"],
  "hellend-dak-ongeisoleerd": ["plaatmateriaal-gipskartonplaat", "hout-naaldhout"],
};

/** Dakbedekkingen: horen altijd aan de buitenzijde (laatste laag). */
const ROOF_MEMBRANES = new Set([
  "folie-overig-bitumen-sbs",
  "folie-overig-epdm",
  "folie-overig-pvc-dakbedekking",
]);

const VAPOUR_RETARDER_PREFIX = "folie-dampremmend-";

describe("catalogus: laag 0 = binnenzijde, laatste laag = buitenzijde", () => {
  it("elke opbouw met lagen staat in de verwachtingstabel (en omgekeerd)", () => {
    expect(LAYERED.map((e) => e.id).sort()).toEqual(Object.keys(EXPECTED_SIDES).sort());
  });

  it.each(LAYERED.map((e) => [e.id, e] as const))("%s: binnen- en buitenzijde", (id, entry) => {
    const [inside, outside] = EXPECTED_SIDES[id]!;
    expect(entry.layers[0]!.materialId).toBe(inside);
    expect(entry.layers[entry.layers.length - 1]!.materialId).toBe(outside);
  });

  it("dakbedekking staat alleen als laatste laag", () => {
    const wrong = LAYERED.flatMap((e) =>
      e.layers
        .map((l, i) => ({ id: e.id, i, m: l.materialId, last: e.layers.length - 1 }))
        .filter((x) => ROOF_MEMBRANES.has(x.m) && x.i !== x.last),
    );
    expect(wrong).toEqual([]);
  });

  it("dampremmende folie ligt aan de warme zijde (binnen) van de buitenste isolatie/spouw", () => {
    const wrong: string[] = [];
    for (const e of LAYERED) {
      const boundary = outerBoundaryIndex(e.layers);
      e.layers.forEach((l, i) => {
        if (l.materialId.startsWith(VAPOUR_RETARDER_PREFIX) && !(boundary > i)) {
          wrong.push(`${e.id}: laag ${i} ${l.materialId}, isolatie/spouw op ${boundary}`);
        }
      });
    }
    expect(wrong).toEqual([]);
  });

  it("de naam volgt de laagvolgorde (platte daken: Stuc eerst, Bitumen laatst)", () => {
    for (const id of ["plat-dak-nieuwbouw", "plat-dak-geisoleerd", "plat-dak-ongeisoleerd"]) {
      const e = CONSTRUCTION_CATALOGUE.find((x) => x.id === id)!;
      expect(e.name).toMatch(/^Stuc \d+ \| .*\| Bitumen 5$/);
    }
  });
});
