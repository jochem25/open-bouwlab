/**
 * Tekenvlak van het 2D-detail: rechthoeken tekenen, kiezen en verschuiven,
 * randen aanklikken, en na een berekening de kleurenkaart met isothermen.
 * Tekent in mm; het detail heeft y omhoog, SVG y omlaag.
 */
import { type PointerEvent, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { formatDecimals } from "../../lib/formatNumber";
import { getMaterialById, MATERIAL_CATEGORY_VISUALS } from "../../lib/materialsDatabase";
import { isotherm, isothermNiveaus, kleur, labelPlaats, temperatuurOp } from "../../lib/thermal2dBeeld";
import {
  type Detail,
  type DetailRechthoek,
  omtrek,
  type OmtrekSegment,
  rechthoekOp,
} from "../../lib/thermal2dModel";
import type { RandSoort, T2dUitvoer, T2dVeld } from "../../types/thermal2d";

export type Gereedschap = "kies" | "rechthoek" | RandSoort;

const RAND_KLEUR = {
  binnen: "var(--domain-chart-walls)",
  buiten: "var(--domain-boundary-exterior)",
} as const;

/** Langste zijde van de kleurenkaart in beeldpunten. */
const KAART_PX = 600;
/** Afstand waarbinnen de muis op een bestaande lijn vastklikt [px]. */
const KLIK_PX = 8;

interface Punt {
  x: number;
  y: number;
}

interface Kader {
  x: number;
  y: number;
  b: number;
  h: number;
}

type Sleep =
  | { soort: "teken"; van: Punt; tot: Punt }
  | { soort: "schuif"; id: string; van: Punt; dx: number; dy: number };

export interface DetailCanvasProps {
  detail: Detail;
  gereedschap: Gereedschap;
  /** Rastermaat van de muis [mm]. */
  stap: number;
  gekozen: string | null;
  uitvoer: T2dUitvoer | null;
  onKies: (id: string | null) => void;
  onTeken: (kader: Kader) => void;
  onSchuif: (id: string, dx: number, dy: number) => void;
  onRand: (segment: OmtrekSegment, soort: RandSoort) => void;
}

function kaderVan(rechthoeken: DetailRechthoek[]): Kader {
  if (rechthoeken.length === 0) return { x: 0, y: 0, b: 1000, h: 700 };
  const x0 = Math.min(...rechthoeken.map((r) => r.x));
  const y0 = Math.min(...rechthoeken.map((r) => r.y));
  const x1 = Math.max(...rechthoeken.map((r) => r.x + r.b));
  const y1 = Math.max(...rechthoeken.map((r) => r.y + r.h));
  const marge = 0.12 * Math.max(x1 - x0, y1 - y0);
  return { x: x0 - marge, y: y0 - marge, b: x1 - x0 + 2 * marge, h: y1 - y0 + 2 * marge };
}

function tekenKaart(veld: T2dVeld, tMin: number, tMax: number): string {
  const [x0, x1] = [veld.x[0]!, veld.x[veld.x.length - 1]!];
  const [y0, y1] = [veld.y[0]!, veld.y[veld.y.length - 1]!];
  const schaal = KAART_PX / Math.max(x1 - x0, y1 - y0);
  const b = Math.max(1, Math.round((x1 - x0) * schaal));
  const h = Math.max(1, Math.round((y1 - y0) * schaal));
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
      beeld.data.set([...kleur((t - tMin) / (tMax - tMin)), 255], (j * b + i) * 4);
    }
  }
  ctx.putImageData(beeld, 0, 0);
  return canvas.toDataURL();
}

export function DetailCanvas({
  detail,
  gereedschap,
  stap,
  gekozen,
  uitvoer,
  onKies,
  onTeken,
  onSchuif,
  onRand,
}: DetailCanvasProps) {
  const { t } = useTranslation();
  const svgRef = useRef<SVGSVGElement>(null);
  const [sleep, setSleep] = useState<Sleep | null>(null);
  const [muis, setMuis] = useState<Punt | null>(null);

  const kader = useMemo(() => kaderVan(detail.rechthoeken), [detail.rechthoeken]);
  const segmenten = useMemo(() => omtrek(detail.rechthoeken), [detail.rechthoeken]);
  const tMin = Math.min(detail.tBinnen, detail.tBuiten);
  const tMax = Math.max(detail.tBinnen, detail.tBuiten);
  const kaart = useMemo(
    () =>
      uitvoer && {
        url: tekenKaart(uitvoer.veld, tMin, tMax),
        lijnen: isothermNiveaus(tMin, tMax).map((niveau, i, alle) => {
          const stukken = isotherm(uitvoer.veld, niveau);
          return { niveau, stukken, label: labelPlaats(stukken, (i + 0.5) / alle.length) };
        }),
      },
    [uitvoer, tMin, tMax],
  );

  /** SVG-y van een detail-y. */
  const sy = (y: number) => 2 * kader.y + kader.h - y;
  const letter = Math.max(kader.b, kader.h) / 55;

  const naarMm = (e: PointerEvent): Punt & { perPx: number } => {
    const m = svgRef.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return { x: p.x, y: sy(p.y), perPx: m.a };
  };
  const klik = (v: number, lijnen: number[], tolerantie: number): number => {
    const lijn = lijnen.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), Infinity);
    return Math.abs(lijn - v) <= tolerantie ? lijn : Math.round(v / stap) * stap;
  };
  const vastgeklikt = (p: Punt & { perPx: number }): Punt => ({
    x: klik(p.x, detail.rechthoeken.flatMap((r) => [r.x, r.x + r.b]), KLIK_PX * p.perPx),
    y: klik(p.y, detail.rechthoeken.flatMap((r) => [r.y, r.y + r.h]), KLIK_PX * p.perPx),
  });

  const omlaag = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const p = naarMm(e);
    if (gereedschap === "rechthoek") {
      const van = vastgeklikt(p);
      setSleep({ soort: "teken", van, tot: van });
    } else if (gereedschap === "kies") {
      const r = rechthoekOp(detail.rechthoeken, p.x, p.y);
      onKies(r?.id ?? null);
      if (!r) return;
      setSleep({ soort: "schuif", id: r.id, van: p, dx: 0, dy: 0 });
    } else return;
    svgRef.current!.setPointerCapture(e.pointerId);
  };
  const beweeg = (e: PointerEvent) => {
    const p = naarMm(e);
    setMuis(p);
    if (sleep?.soort === "teken") setSleep({ ...sleep, tot: vastgeklikt(p) });
    if (sleep?.soort === "schuif") {
      const rond = (v: number) => Math.round(v / stap) * stap;
      setSleep({ ...sleep, dx: rond(p.x - sleep.van.x), dy: rond(p.y - sleep.van.y) });
    }
  };
  const omhoog = () => {
    if (sleep?.soort === "teken") {
      const [b, h] = [Math.abs(sleep.tot.x - sleep.van.x), Math.abs(sleep.tot.y - sleep.van.y)];
      if (b > 0 && h > 0) {
        onTeken({
          x: Math.min(sleep.van.x, sleep.tot.x),
          y: Math.min(sleep.van.y, sleep.tot.y),
          b,
          h,
        });
      }
    }
    if (sleep?.soort === "schuif" && (sleep.dx !== 0 || sleep.dy !== 0)) {
      onSchuif(sleep.id, sleep.dx, sleep.dy);
    }
    setSleep(null);
  };

  const aflezing = muis && uitvoer ? temperatuurOp(uitvoer.veld, muis.x, muis.y) : null;
  const markeert = gereedschap !== "kies" && gereedschap !== "rechthoek";
  const koudst = uitvoer?.tsi_min;

  return (
    <div className="relative">
      <svg
        ref={svgRef}
        viewBox={`${kader.x} ${kader.y} ${kader.b} ${kader.h}`}
        className="h-[520px] w-full touch-none select-none rounded-md border border-[var(--oaec-border)] bg-[var(--oaec-bg-canvas)]"
        style={{ cursor: gereedschap === "rechthoek" ? "crosshair" : "default" }}
        role="img"
        aria-label={t("detail2d.tekenvlak")}
        onPointerDown={omlaag}
        onPointerMove={beweeg}
        onPointerUp={omhoog}
        onPointerCancel={() => setSleep(null)}
        onPointerLeave={() => setMuis(null)}
      >
        {detail.rechthoeken.map((r) => {
          const schuift = sleep?.soort === "schuif" && sleep.id === r.id ? sleep : null;
          const m = getMaterialById(r.materiaalId);
          return (
            <rect
              key={r.id}
              x={r.x + (schuift?.dx ?? 0)}
              y={sy(r.y + r.h + (schuift?.dy ?? 0))}
              width={r.b}
              height={r.h}
              fill={m ? MATERIAL_CATEGORY_VISUALS[m.category].color : "none"}
              stroke="#44403c"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}

        {kaart && uitvoer && !sleep && (
          <g pointerEvents="none">
            <image
              href={kaart.url}
              x={uitvoer.veld.x[0]}
              y={sy(uitvoer.veld.y[uitvoer.veld.y.length - 1]!)}
              width={uitvoer.veld.x[uitvoer.veld.x.length - 1]! - uitvoer.veld.x[0]!}
              height={uitvoer.veld.y[uitvoer.veld.y.length - 1]! - uitvoer.veld.y[0]!}
              preserveAspectRatio="none"
            />
            {detail.rechthoeken.map((r) => (
              <rect
                key={r.id}
                x={r.x}
                y={sy(r.y + r.h)}
                width={r.b}
                height={r.h}
                fill="none"
                stroke="#1c1917"
                strokeOpacity={0.35}
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {kaart.lijnen.map(({ niveau, stukken, label }) => {
              return (
                <g key={niveau}>
                  <path
                    d={stukken
                      .map(([x1, y1, x2, y2]) => `M${x1} ${sy(y1)}L${x2} ${sy(y2)}`)
                      .join("")}
                    stroke="#1c1917"
                    strokeWidth={1}
                    fill="none"
                    vectorEffect="non-scaling-stroke"
                  />
                  {label && (
                    <text
                      x={label.x}
                      y={sy(label.y)}
                      fontSize={letter}
                      fill="#1c1917"
                      stroke="#ffffff"
                      strokeWidth={letter / 5}
                      paintOrder="stroke"
                      textAnchor="middle"
                      dominantBaseline="middle"
                    >
                      {niveau}°
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        )}

        {/* Omtrek: dikke onzichtbare lijn als klikvlak, gestippeld zonder rand. */}
        {!sleep &&
          segmenten.map((s) => {
            const lijn = { x1: s.x1, y1: sy(s.y1), x2: s.x2, y2: sy(s.y2) };
            return (
              <g key={`${s.x1},${s.y1},${s.x2},${s.y2}`}>
                <line
                  {...lijn}
                  stroke="#78716c"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  vectorEffect="non-scaling-stroke"
                  pointerEvents="none"
                />
                {markeert && (
                  <line
                    {...lijn}
                    stroke="transparent"
                    strokeWidth={16}
                    vectorEffect="non-scaling-stroke"
                    className="cursor-pointer hover:stroke-[var(--oaec-hover-strong)]"
                    data-testid="omtrek"
                    onClick={() => onRand(s, gereedschap)}
                  />
                )}
              </g>
            );
          })}
        {!sleep &&
          detail.randen.map((r) => (
            <line
              key={r.id}
              x1={r.x1}
              y1={sy(r.y1)}
              x2={r.x2}
              y2={sy(r.y2)}
              stroke={RAND_KLEUR[r.soort]}
              strokeWidth={5}
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          ))}

        {detail.rechthoeken
          .filter((r) => r.id === gekozen && !sleep)
          .map((r) => (
            <rect
              key={r.id}
              x={r.x}
              y={sy(r.y + r.h)}
              width={r.b}
              height={r.h}
              fill="none"
              stroke="var(--theme-accent)"
              strokeWidth={3}
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          ))}
        {sleep?.soort === "teken" && (
          <rect
            x={Math.min(sleep.van.x, sleep.tot.x)}
            y={sy(Math.max(sleep.van.y, sleep.tot.y))}
            width={Math.abs(sleep.tot.x - sleep.van.x)}
            height={Math.abs(sleep.tot.y - sleep.van.y)}
            fill="var(--theme-accent-soft)"
            stroke="var(--theme-accent)"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
        )}
        {koudst && !sleep && (
          <g pointerEvents="none">
            <circle
              cx={koudst.x}
              cy={sy(koudst.y)}
              r={letter / 2}
              fill="#ffffff"
              stroke="#1c1917"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
            <title>{t("detail2d.koudstePunt")}</title>
          </g>
        )}
      </svg>
      <div
        className="mt-1 h-5 text-xs tabular-nums text-on-surface-muted"
        data-testid="aflezing"
      >
        {muis &&
          `x ${Math.round(muis.x)} mm, y ${Math.round(muis.y)} mm` +
            (sleep?.soort === "teken"
              ? ` · ${Math.abs(sleep.tot.x - sleep.van.x)} × ${Math.abs(sleep.tot.y - sleep.van.y)} mm`
              : "") +
            (aflezing !== null ? ` · ${formatDecimals(aflezing, 1)} °C` : "")}
      </div>
    </div>
  );
}
