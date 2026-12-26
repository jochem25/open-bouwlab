/**
 * Zicht (zoom en verschuiving) van het tekenvlak, in detailcoördinaten [mm]
 * met y omhoog. Het tekenvlak zet dit om naar een SVG-viewBox.
 */
export interface Kader {
  x: number;
  y: number;
  b: number;
  h: number;
}

export interface Punt {
  x: number;
  y: number;
}

/** Kleinste en grootste zichtbreedte [mm]. */
const MIN_BREEDTE = 20;
const MAX_BREEDTE = 200_000;

/** Kader om alle rechthoeken met een marge van 12 %. */
export function passend(rechthoeken: Kader[]): Kader {
  if (rechthoeken.length === 0) return { x: 0, y: 0, b: 1000, h: 700 };
  const x0 = Math.min(...rechthoeken.map((r) => r.x));
  const y0 = Math.min(...rechthoeken.map((r) => r.y));
  const x1 = Math.max(...rechthoeken.map((r) => r.x + r.b));
  const y1 = Math.max(...rechthoeken.map((r) => r.y + r.h));
  const marge = 0.12 * Math.max(x1 - x0, y1 - y0);
  return { x: x0 - marge, y: y0 - marge, b: x1 - x0 + 2 * marge, h: y1 - y0 + 2 * marge };
}

/** Vierkant kader van `zijde` mm rond een punt. */
export function rondPunt(p: Punt, zijde: number): Kader {
  return { x: p.x - zijde / 2, y: p.y - zijde / 2, b: zijde, h: zijde };
}

/** Zoomt met `factor` (> 1 = inzoomen) zodat het punt `vast` op zijn plek blijft. */
export function zoomRond(zicht: Kader, vast: Punt, factor: number): Kader {
  const b = Math.min(MAX_BREEDTE, Math.max(MIN_BREEDTE, zicht.b / factor));
  const f = b / zicht.b;
  return {
    x: vast.x - (vast.x - zicht.x) * f,
    y: vast.y - (vast.y - zicht.y) * f,
    b,
    h: zicht.h * f,
  };
}

/**
 * Rekt het kader (gecentreerd) op tot de beeldverhouding b/h van het tekenvlak,
 * zodat de SVG-viewBox het vlak vult en zoomen/pannen in beeldpunten klopt.
 */
export function pasVerhouding(kader: Kader, verhouding: number): Kader {
  if (!(verhouding > 0)) return kader;
  const eigen = kader.b / kader.h;
  if (Math.abs(eigen - verhouding) < 1e-9) return kader;
  if (eigen < verhouding) {
    const b = kader.h * verhouding;
    return { x: kader.x - (b - kader.b) / 2, y: kader.y, b, h: kader.h };
  }
  const h = kader.b / verhouding;
  return { x: kader.x, y: kader.y - (h - kader.h) / 2, b: kader.b, h };
}

/** Zijde [mm] van het venster rond het koudste punt: een vijfde van het detail, 120 tot 400 mm. */
export const koudsteZijde = (vlak: Kader): number => Math.min(400, Math.max(120, 0.2 * Math.max(vlak.b, vlak.h)));

export function verschuif(zicht: Kader, dx: number, dy: number): Kader {
  return { ...zicht, x: zicht.x + dx, y: zicht.y + dy };
}

/** Ronde stap (1, 2, 5 × 10^n) voor hoogstens ongeveer `n` streepjes over `breedte`. */
export function asStap(breedte: number, n = 8): number {
  const ruw = breedte / n;
  if (!(ruw > 0)) return 1;
  const macht = 10 ** Math.floor(Math.log10(ruw));
  return [1, 2, 5, 10].map((m) => m * macht).find((s) => s >= ruw)!;
}

/** Streepjes van `stap` binnen [van, tot]. */
export function asStreepjes(van: number, tot: number, stap: number): number[] {
  const uit: number[] = [];
  for (let k = Math.ceil(van / stap); k * stap <= tot; k++) uit.push(Number((k * stap).toPrecision(9)));
  return uit;
}
