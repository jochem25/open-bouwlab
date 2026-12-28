/**
 * Weergave van het 3D-beeld: kleurschaalgrenzen per modus, koudste punt achter
 * het snijvlak, legenda en de camera die het detail in elk venster laat passen.
 */
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { type T3dVeld, VLAK_STRIDE } from "../types/thermal3d";
import { achterSnede, bereikVlakken, legendaStreepjes, SPREIDING_MIN, schaalGrenzen } from "./thermal3dBeeld";
import { beeldvulling, hoekpunten, pasCamera } from "./thermal3dCamera";
import { randLuchtzijde, voorbeeldBalkDoorGevel, voorbeeldHoekMetDak } from "./thermal3dModel";

/** Veld van 2 cellen (t 5 en 15) met vier vlakjes: rand 0 (binnen) 18 en 19,5; rand 1 (buiten) 1; adiabatisch 10. */
function veld(): T3dVeld {
  const vlakken = new Float32Array(4 * VLAK_STRIDE);
  const zet = (f: number, rand: number, t: number) => {
    vlakken[f * VLAK_STRIDE] = rand;
    vlakken[f * VLAK_STRIDE + 7] = t;
  };
  zet(0, 0, 18);
  zet(1, 0, 19.5);
  zet(2, 1, 1);
  zet(3, -1, 10);
  return { x: [0, 100, 200], y: [0, 100], z: [0, 100], t: new Float32Array([5, 15]), lambda: new Float32Array([1, 1]), vlakken };
}

describe("kleurschaalgrenzen", () => {
  it("hele detail: cellen en vlakjes samen", () => {
    const g = schaalGrenzen(veld(), new Set([0]), "detail", { min: 0, max: 20 });
    expect([g.min, g.max, g.bron]).toEqual([1, 19.5, "detail"]);
  });

  it("binnenoppervlak: alleen de vlakjes op de binnenranden", () => {
    expect(bereikVlakken(veld(), new Set([0]))).toEqual([18, 19.5]);
    expect(bereikVlakken(veld(), new Set([1]))).toEqual([1, 1]);
    expect(bereikVlakken(veld(), new Set([7]))).toBeNull();
    const g = schaalGrenzen(veld(), new Set([0]), "binnen", { min: 0, max: 20 });
    expect([g.min, g.max, g.modus, g.bron]).toEqual([18, 19.5, "binnen", "binnen"]);
  });

  it("binnenoppervlak zonder binnenrand of zonder spreiding valt terug op het hele detail en meldt dat", () => {
    const zonder = schaalGrenzen(veld(), new Set(), "binnen", { min: 0, max: 20 });
    expect([zonder.min, zonder.max, zonder.modus, zonder.bron]).toEqual([1, 19.5, "binnen", "detail"]);
    const vlak = schaalGrenzen(veld(), new Set([1]), "binnen", { min: 0, max: 20 });
    expect(vlak.bron).toBe("detail");
  });

  it("eigen grenzen gelden als ze geldig zijn, anders terugval", () => {
    const ok = schaalGrenzen(veld(), new Set([0]), "eigen", { min: 10, max: 20 });
    expect([ok.min, ok.max, ok.bron]).toEqual([10, 20, "eigen"]);
    expect(schaalGrenzen(veld(), new Set([0]), "eigen", { min: 20, max: 10 }).bron).toBe("detail");
    expect(schaalGrenzen(veld(), new Set([0]), "eigen", { min: Number.NaN, max: 10 }).bron).toBe("detail");
  });

  it("rekenruis krijgt geen kleurschaal: binnen valt terug, het hele detail krijgt een vast bandje (review 28-12)", () => {
    const v = veld();
    v.vlakken[0 * VLAK_STRIDE + 7] = 18.70001;
    v.vlakken[1 * VLAK_STRIDE + 7] = 18.70002;
    expect(schaalGrenzen(v, new Set([0]), "binnen", { min: 0, max: 20 }).bron).toBe("detail");
    const vlak: T3dVeld = { ...v, t: new Float32Array([5, 5]), vlakken: new Float32Array(v.vlakken.length) };
    for (let f = 0; f < 4; f++) vlak.vlakken[f * VLAK_STRIDE + 7] = 5;
    const g = schaalGrenzen(vlak, new Set([0]), "detail", { min: 0, max: 20 });
    expect(g.max - g.min).toBeCloseTo(2 * SPREIDING_MIN, 9);
    expect((g.min + g.max) / 2).toBeCloseTo(5, 9);
    expect(new Set(legendaStreepjes(g.min, g.max, 5).map((s) => s.toFixed(2))).size).toBe(5);
  });
  it("legendastreepjes lopen van min tot en met max", () => {
    expect(legendaStreepjes(18, 20, 5)).toEqual([18, 18.5, 19, 19.5, 20]);
    expect(legendaStreepjes(5, 5, 5)).toEqual([5]);
  });
});

describe("koudste punt achter het snijvlak", () => {
  const p = { x: 100, y: 200, z: 300 };
  it("volgt het teken van de clipnormaal", () => {
    // teken −1 verbergt alles boven `plaats` (zoals het beeld voor x en z doet).
    expect(achterSnede(p, "z", 250, -1)).toBe(true);
    expect(achterSnede(p, "z", 350, -1)).toBe(false);
    // teken +1 verbergt alles onder `plaats` (y).
    expect(achterSnede(p, "y", 250, 1)).toBe(true);
    expect(achterSnede(p, "y", 150, 1)).toBe(false);
  });
  it("een punt precies op het snijvlak is zichtbaar", () => {
    expect(achterSnede(p, "x", 100, -1)).toBe(false);
    expect(achterSnede(p, "x", 100, 1)).toBe(false);
  });
});

describe("luchtzijde van een rand", () => {
  it("hoekvoorbeeld: binnenvlakken kijken de hoek in, buitenvlakken naar buiten, plafond omlaag", () => {
    const d = voorbeeldHoekMetDak();
    const zijde = Object.fromEntries(d.randen.map((r) => [r.naam, randLuchtzijde(d, r)]));
    expect(zijde).toEqual({
      "buiten gevel A": -1,
      "buiten gevel B": -1,
      "buiten dak": 1,
      "binnen gevel A": 1,
      "binnen gevel B": 1,
      "binnen plafond": -1,
    });
  });
  it("balk door gevel: de balk in het midden van het gevelvlak beslist niet, de rest van het vlak wel", () => {
    const d = voorbeeldBalkDoorGevel();
    const z = (naam: string) => randLuchtzijde(d, d.randen.find((r) => r.naam === naam)!);
    expect(z("buiten gevel")).toBe(-1);
    expect(z("buiten balk kop")).toBe(-1);
    expect(z("binnen gevel")).toBe(1);
    expect(z("binnen balk boven")).toBe(1);
    expect(z("binnen balk onder")).toBe(-1);
  });
  it("balk die het hele middenstuk van het gevelvlak beslaat: het fijnere raster beslist alsnog (review 28-12)", () => {
    const d = voorbeeldBalkDoorGevel({ breedteGevel: 400, hoogteGevel: 600, uitkraging: 0 });
    const z = (naam: string) => randLuchtzijde(d, d.randen.find((r) => r.naam === naam)!);
    expect(z("binnen gevel")).toBe(1);
    expect(z("buiten gevel")).toBe(-1);
  });
  it("rand die niet op een asvlak ligt of vrij in de lucht hangt geeft 0", () => {
    const d = voorbeeldHoekMetDak();
    const r = { ...d.randen[0]!, x2: d.randen[0]!.x2 + 10 };
    expect(randLuchtzijde(d, r)).toBe(0);
    expect(randLuchtzijde(d, { ...d.randen[0]!, x1: 5000, x2: 5000 })).toBe(0);
  });
});

describe("camera vult het beeldvlak", () => {
  const doos = { min: [0, 0, 0] as [number, number, number], max: [1.37, 1.0, 1.15] as [number, number, number] };
  const richtingen = [new THREE.Vector3(1, -1.3, 0.9), new THREE.Vector3(-1, 1, -0.5), new THREE.Vector3(0.2, 0.1, 1)];

  it.each([
    ["breed en laag", 2.8],
    ["vierkant", 1],
    ["smal en hoog", 0.6],
  ])("verste hoekpunt staat op de marge bij een %s venster", (_naam, aspect) => {
    for (const r of richtingen) {
      const camera = new THREE.PerspectiveCamera(40, aspect, 0.01, 100);
      camera.up.set(0, 0, 1);
      const { midden, afstand } = pasCamera(camera, doos, r, 0.9);
      expect(midden.toArray()).toEqual([0.685, 0.5, 0.575]);
      expect(afstand).toBeGreaterThan(0);
      const m = beeldvulling(camera, doos);
      expect(m).toBeGreaterThan(0.88);
      expect(m).toBeLessThan(0.92);
      // Geen hoekpunt achter de camera of buiten near/far.
      for (const h of hoekpunten(doos)) {
        const z = h.clone().project(camera).z;
        expect(z).toBeGreaterThan(-1);
        expect(z).toBeLessThan(1);
      }
    }
  });

  it("langwerpig detail: ook langs de lange as en schuin staat het verste hoekpunt op de marge en de camera buiten de doos (review 28-12)", () => {
    const lang = { min: [0, 0, 0] as [number, number, number], max: [3, 0.3, 0.3] as [number, number, number] };
    for (const r of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(1.35, -0.45, 0.3), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0.05, 1, 0.1)]) {
      for (const aspect of [2.8, 1, 0.6]) {
        const camera = new THREE.PerspectiveCamera(40, aspect, 0.01, 100);
        camera.up.set(0, 0, 1);
        pasCamera(camera, lang, r, 0.9);
        const m = beeldvulling(camera, lang);
        expect(m).toBeGreaterThan(0.895);
        expect(m).toBeLessThan(0.905);
        const p = camera.position;
        const binnen = p.x > 0 && p.x < 3 && p.y > 0 && p.y < 0.3 && p.z > 0 && p.z < 0.3;
        expect(binnen).toBe(false);
        for (const h of hoekpunten(lang)) {
          const z = h.clone().project(camera).z;
          expect(z).toBeGreaterThan(-1);
          expect(z).toBeLessThan(1);
        }
      }
    }
  });

  it("een breder venster brengt de camera niet verder weg dan een vierkant", () => {
    const breed = new THREE.PerspectiveCamera(40, 2.8, 0.01, 100);
    const vierkant = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
    breed.up.set(0, 0, 1);
    vierkant.up.set(0, 0, 1);
    const r = richtingen[0]!;
    expect(pasCamera(breed, doos, r).afstand).toBeLessThanOrEqual(pasCamera(vierkant, doos, r).afstand + 1e-9);
  });
});
