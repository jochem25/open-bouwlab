/**
 * Beeld van de 2D-snede uit het IFC-rooster: cellen per materiaal, randzijden
 * per rol (binnen rood, buiten blauw), en na de berekening de kleurenkaart met
 * isothermen en het koudste punt (zelfde opzet als het 2D-detail). Tekent in
 * mm; de verticale as loopt omhoog.
 */
import { useMemo } from "react";

import { isotherm, isothermNiveaus, labelPlaats, temperatuurOp } from "../../lib/thermal2dBeeld";
import { kleurVan as kleurSchaal } from "../../lib/thermal2dWeergave";
import type { RandKlasse, Snede2d } from "../../types/ifc3d";
import { RAND_KLASSEN } from "../../types/ifc3d";
import type { T2dUitvoer } from "../../types/thermal2d";

/** Langste zijde van de kaart in beeldpunten. */
const KAART_PX = 700;
const KLEUR_ROL = { binnen: "#dc2626", buiten: "#2563eb", adiabatisch: "#9ca3af" } as const;

export interface SnedeBeeldProps {
  snede: Snede2d;
  uitvoer: T2dUitvoer | null;
  tMin: number;
  tMax: number;
  kleurVan: (materiaal: number) => string;
  rolVan: (klasse: RandKlasse) => "binnen" | "buiten" | "adiabatisch";
  /** Gekozen punt in de snede-assen [mm], voor een markering. */
  punt?: [number, number] | null;
}

/** Kaart van de materialen (een vlak per cel) als data-URL. */
function tekenMaterialen(snede: Snede2d, kleurVan: (m: number) => string): string {
  const [h0, h1] = [snede.h[0]!, snede.h[snede.h.length - 1]!];
  const [v0, v1] = [snede.v[0]!, snede.v[snede.v.length - 1]!];
  const s = KAART_PX / Math.max(h1 - h0, v1 - v0);
  const b = Math.max(1, Math.round((h1 - h0) * s));
  const hoogte = Math.max(1, Math.round((v1 - v0) * s));
  const canvas = document.createElement("canvas");
  canvas.width = b;
  canvas.height = hoogte;
  const ctx = canvas.getContext("2d")!;
  const nh = snede.h.length - 1;
  const nv = snede.v.length - 1;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nh; i++) {
      const m = snede.cel_materiaal[j * nh + i]!;
      if (m < 0) continue;
      ctx.fillStyle = kleurVan(m);
      const x = (snede.h[i]! - h0) * s;
      const y = (v1 - snede.v[j + 1]!) * s;
      ctx.fillRect(x, y, (snede.h[i + 1]! - snede.h[i]!) * s + 0.5, (snede.v[j + 1]! - snede.v[j]!) * s + 0.5);
    }
  }
  return canvas.toDataURL();
}

/** Kleurenkaart van de temperatuur (bilineair uit de knopen) als data-URL. */
function tekenTemperatuur(uitvoer: T2dUitvoer, tMin: number, tMax: number): string {
  const veld = uitvoer.veld;
  const [x0, x1] = [veld.x[0]!, veld.x[veld.x.length - 1]!];
  const [y0, y1] = [veld.y[0]!, veld.y[veld.y.length - 1]!];
  const s = KAART_PX / Math.max(x1 - x0, y1 - y0);
  const b = Math.max(1, Math.round((x1 - x0) * s));
  const h = Math.max(1, Math.round((y1 - y0) * s));
  const canvas = document.createElement("canvas");
  canvas.width = b;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const beeld = ctx.createImageData(b, h);
  for (let j = 0; j < h; j++) {
    const y = y1 - ((j + 0.5) / h) * (y1 - y0);
    for (let i = 0; i < b; i++) {
      const t = temperatuurOp(veld, x0 + ((i + 0.5) / b) * (x1 - x0), y);
      if (t === null) continue;
      beeld.data.set([...kleurSchaal("koudwarm", (t - tMin) / (tMax - tMin)), 255], (j * b + i) * 4);
    }
  }
  ctx.putImageData(beeld, 0, 0);
  return canvas.toDataURL();
}

export function SnedeBeeld({ snede, uitvoer, tMin, tMax, kleurVan, rolVan, punt }: SnedeBeeldProps) {
  const nh = snede.h.length - 1;
  const [h0, h1] = [snede.h[0]!, snede.h[nh]!];
  const [v0, v1] = [snede.v[0]!, snede.v[snede.v.length - 1]!];
  const breedte = h1 - h0;
  const hoogte = v1 - v0;
  /** SVG-y van een snede-v (v omhoog, SVG omlaag). */
  const sy = (v: number) => v1 - v + v0;

  const kaart = useMemo(() => (typeof document === "undefined" ? null : tekenMaterialen(snede, kleurVan)), [snede, kleurVan]);
  const warmte = useMemo(
    () =>
      uitvoer && typeof document !== "undefined"
        ? {
            url: tekenTemperatuur(uitvoer, tMin, tMax),
            lijnen: isothermNiveaus(tMin, tMax).map((niveau, i, alle) => {
              const stukken = isotherm(uitvoer.veld, niveau);
              return { niveau, stukken, label: labelPlaats(stukken, (i + 0.5) / alle.length) };
            }),
          }
        : null,
    [uitvoer, tMin, tMax],
  );
  const randlijnen = useMemo(() => {
    const uit: { x1: number; y1: number; x2: number; y2: number; rol: "binnen" | "buiten" | "adiabatisch" }[] = [];
    for (const f of snede.vlakken) {
      const i = f.cel % nh;
      const j = Math.floor(f.cel / nh);
      const [xa, xb, ya, yb] = [snede.h[i]!, snede.h[i + 1]!, snede.v[j]!, snede.v[j + 1]!];
      const rol = rolVan(RAND_KLASSEN[f.rand] ?? "binnen_wand");
      if (rol === "adiabatisch") continue;
      const lijn = f.zijde === 0 ? [xa, ya, xa, yb] : f.zijde === 1 ? [xb, ya, xb, yb] : f.zijde === 2 ? [xa, ya, xb, ya] : [xa, yb, xb, yb];
      uit.push({ x1: lijn[0]!, y1: lijn[1]!, x2: lijn[2]!, y2: lijn[3]!, rol });
    }
    return uit;
  }, [snede, nh, rolVan]);

  const letter = Math.min(breedte, hoogte) / 32;
  const dik = Math.min(breedte, hoogte) / 250;
  const koudste = uitvoer?.tsi_min;
  return (
    <svg viewBox={`${h0} ${v0} ${breedte} ${hoogte}`} className="mx-auto block max-h-[560px] w-full rounded border border-[var(--oaec-border)] bg-white" preserveAspectRatio="xMidYMid meet" data-testid="snede-beeld">
      {kaart && <image href={kaart} x={h0} y={v0} width={breedte} height={hoogte} preserveAspectRatio="none" style={{ imageRendering: "pixelated" }} />}
      {warmte && <image href={warmte.url} x={h0} y={v0} width={breedte} height={hoogte} preserveAspectRatio="none" />}
      {warmte?.lijnen.map(({ niveau, stukken, label }) => (
        <g key={niveau}>
          {stukken.map((l, k) => (
            <line key={k} x1={l[0]} y1={sy(l[1])} x2={l[2]} y2={sy(l[3])} stroke="#1c1917" strokeWidth={dik / 2} />
          ))}
          {label && (
            <text x={label.x} y={sy(label.y)} fontSize={letter * 0.8} fill="#1c1917" stroke="#fff" strokeWidth={letter / 6} paintOrder="stroke" textAnchor="middle" dominantBaseline="middle">
              {`${niveau} °C`}
            </text>
          )}
        </g>
      ))}
      {randlijnen.map((l, k) => (
        <line key={k} x1={l.x1} y1={sy(l.y1)} x2={l.x2} y2={sy(l.y2)} stroke={KLEUR_ROL[l.rol]} strokeWidth={dik * 1.5} strokeLinecap="square" />
      ))}
      {punt && <circle cx={punt[0]} cy={sy(punt[1])} r={dik * 3} fill="none" stroke="#f59e0b" strokeWidth={dik} />}
      {koudste && (
        <g>
          <circle cx={koudste.x} cy={sy(koudste.y)} r={dik * 3} fill="#a21caf" stroke="#fff" strokeWidth={dik} />
          <text x={koudste.x + dik * 5} y={sy(koudste.y)} fontSize={letter} fill="#a21caf" stroke="#fff" strokeWidth={letter / 5} paintOrder="stroke" dominantBaseline="middle">
            {`${koudste.t.toFixed(1)} °C`}
          </text>
        </g>
      )}
    </svg>
  );
}
