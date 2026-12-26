import { describe, expect, it } from "vitest";

import { herstelWeergave, kleurVan, WEERGAVE_STANDAARD } from "./thermal2dWeergave";
import { asStap, asStreepjes, koudsteZijde, pasVerhouding, passend, rondPunt, verschuif, zoomRond } from "./thermal2dZicht";

describe("zicht van het 2D-tekenvlak", () => {
  it("passend omsluit alle rechthoeken met 12 % marge", () => {
    const k = passend([
      { x: 0, y: 0, b: 300, h: 100 },
      { x: 300, y: 0, b: 100, h: 1000 },
    ]);
    expect(k).toEqual({ x: -120, y: -120, b: 640, h: 1240 });
    expect(passend([])).toEqual({ x: 0, y: 0, b: 1000, h: 700 });
  });

  it("zoomRond houdt het punt onder de muis op zijn plek", () => {
    const zicht = { x: 0, y: 0, b: 1000, h: 700 };
    const vast = { x: 250, y: 100 };
    const in_ = zoomRond(zicht, vast, 2);
    expect(in_.b).toBeCloseTo(500);
    expect(in_.h).toBeCloseTo(350);
    // Relatieve plaats van het vaste punt blijft gelijk.
    expect((vast.x - in_.x) / in_.b).toBeCloseTo((vast.x - zicht.x) / zicht.b);
    expect((vast.y - in_.y) / in_.h).toBeCloseTo((vast.y - zicht.y) / zicht.h);
    // Uitzoomen is de omkering.
    const terug = zoomRond(in_, vast, 0.5);
    expect(terug.x).toBeCloseTo(0);
    expect(terug.b).toBeCloseTo(1000);
  });

  it("zoomRond blijft binnen de grenzen", () => {
    const klein = zoomRond({ x: 0, y: 0, b: 30, h: 30 }, { x: 15, y: 15 }, 100);
    expect(klein.b).toBe(20);
    const groot = zoomRond({ x: 0, y: 0, b: 150_000, h: 150_000 }, { x: 0, y: 0 }, 0.01);
    expect(groot.b).toBe(200_000);
  });

  it("verschuif en rondPunt", () => {
    expect(verschuif({ x: 10, y: 20, b: 5, h: 6 }, -3, 4)).toEqual({ x: 7, y: 24, b: 5, h: 6 });
    expect(rondPunt({ x: 125, y: 2097 }, 300)).toEqual({ x: -25, y: 1947, b: 300, h: 300 });
  });

  it("pasVerhouding rekt gecentreerd op tot de beeldverhouding", () => {
    const breed = pasVerhouding({ x: 0, y: 0, b: 100, h: 100 }, 2);
    expect(breed).toEqual({ x: -50, y: 0, b: 200, h: 100 });
    const hoog = pasVerhouding({ x: 0, y: 0, b: 100, h: 100 }, 0.5);
    expect(hoog).toEqual({ x: 0, y: -50, b: 100, h: 200 });
    expect(pasVerhouding({ x: 0, y: 0, b: 200, h: 100 }, 2)).toEqual({ x: 0, y: 0, b: 200, h: 100 });
    expect(pasVerhouding({ x: 0, y: 0, b: 200, h: 100 }, 0)).toEqual({ x: 0, y: 0, b: 200, h: 100 });
  });

  it("venster rond het koudste punt schaalt mee met het detail, begrensd", () => {
    expect(koudsteZijde({ x: 0, y: 0, b: 300, h: 300 })).toBe(120);
    expect(koudsteZijde({ x: 0, y: 0, b: 1000, h: 1200 })).toBe(240);
    expect(koudsteZijde({ x: 0, y: 0, b: 1000, h: 4000 })).toBe(400);
  });

  it("assen krijgen een ronde stap", () => {
    expect(asStap(1000)).toBe(200);
    expect(asStap(700)).toBe(100);
    expect(asStap(2500)).toBe(500);
    expect(asStreepjes(-120, 640, 200)).toEqual([0, 200, 400, 600]);
  });
});

describe("weergave-instellingen", () => {
  it("kleurschalen lopen van koud naar warm", () => {
    expect(kleurVan("koudwarm", 0)).toEqual([33, 102, 172]);
    expect(kleurVan("koudwarm", 0.5)).toEqual([240, 239, 236]);
    expect(kleurVan("koudwarm", 1)).toEqual([178, 48, 43]);
    expect(kleurVan("viridis", 0)).toEqual([68, 1, 84]);
    expect(kleurVan("viridis", 1)).toEqual([253, 231, 37]);
    expect(kleurVan("grijs", 1)).toEqual([245, 245, 245]);
    // Buiten bereik wordt afgekapt.
    expect(kleurVan("grijs", 2)).toEqual([245, 245, 245]);
  });

  it("herstelWeergave vult ontbrekende velden aan en wijst onzin af", () => {
    expect(herstelWeergave(null)).toEqual(WEERGAVE_STANDAARD);
    expect(herstelWeergave("x")).toEqual(WEERGAVE_STANDAARD);
    const deels = herstelWeergave({
      kleurschaal: "viridis",
      isotherm: { dikte: 2 },
      rand: { binnen: { kleur: "#123456", dikte: 99 } },
      toon: { isothermen: false, koudstePunt: "ja" },
    });
    expect(deels.kleurschaal).toBe("viridis");
    expect(deels.isotherm).toEqual({ dikte: 2, kleur: "#1c1917" });
    expect(deels.rand.binnen).toEqual({ dikte: 5, kleur: "#123456" });
    expect(deels.rand.buiten).toEqual(WEERGAVE_STANDAARD.rand.buiten);
    expect(deels.toon.isothermen).toBe(false);
    expect(deels.toon.koudstePunt).toBe(true);
    expect(herstelWeergave({ kleurschaal: "regenboog" }).kleurschaal).toBe("koudwarm");
  });
});
