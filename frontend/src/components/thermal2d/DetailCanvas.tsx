/**
 * Tekenvlak van het 2D-detail: rechthoeken tekenen, kiezen en verschuiven,
 * randen aanklikken, zoomen (muiswiel) en pannen (middelste knop, of slepen op
 * leeg vlak met het gereedschap kiezen), en na een berekening de kleurenkaart
 * met isothermen en het koudste punt. Tekent in mm; het detail heeft y omhoog,
 * SVG y omlaag. Lijnen, kleuren en zichtbaarheid komen uit `Weergave`.
 */
import { type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { formatDecimals } from "../../lib/formatNumber";
import { getMaterialById, MATERIAL_CATEGORY_VISUALS } from "../../lib/materialsDatabase";
import { isotherm, isothermNiveaus, labelPlaats, temperatuurOp } from "../../lib/thermal2dBeeld";
import {
  type Detail,
  type DetailRechthoek,
  omtrek,
  type OmtrekSegment,
  rechthoekOp,
} from "../../lib/thermal2dModel";
import { kleurVan, type Weergave } from "../../lib/thermal2dWeergave";
import { asStap, asStreepjes, type Kader, pasVerhouding, passend, type Punt, verschuif, zoomRond } from "../../lib/thermal2dZicht";
import type { RandSoort, T2dUitvoer, T2dVeld } from "../../types/thermal2d";

export type Gereedschap = "kies" | "rechthoek" | RandSoort;

/** Langste zijde van de kleurenkaart in beeldpunten. */
const KAART_PX = 600;
/** Afstand waarbinnen de muis op een bestaande lijn vastklikt [px]. */
const KLIK_PX = 8;
/** Zoomfactor per wielstap. */
const WIEL_FACTOR = 1.2;

type Sleep =
  | { soort: "teken"; van: Punt; tot: Punt }
  | { soort: "schuif"; id: string; van: Punt; dx: number; dy: number }
  | { soort: "pan"; clientX: number; clientY: number; perPx: number; start: Kader };

/** Vraag van buiten om het zicht te zetten; `kader` null = passend. `n` maakt herhaling mogelijk. */
export interface ZichtVerzoek {
  kader: Kader | null;
  n: number;
}

export interface DetailCanvasProps {
  detail: Detail;
  gereedschap: Gereedschap;
  /** Rastermaat van de muis [mm]. */
  stap: number;
  gekozen: string | null;
  uitvoer: T2dUitvoer | null;
  weergave: Weergave;
  zichtVerzoek: ZichtVerzoek | null;
  onKies: (id: string | null) => void;
  onTeken: (kader: Kader) => void;
  onSchuif: (id: string, dx: number, dy: number) => void;
  onRand: (segment: OmtrekSegment, soort: RandSoort) => void;
}

function tekenKaart(veld: T2dVeld, tMin: number, tMax: number, schaal: Weergave["kleurschaal"]): string {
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
      beeld.data.set([...kleurVan(schaal, (t - tMin) / (tMax - tMin)), 255], (j * b + i) * 4);
    }
  }
  ctx.putImageData(beeld, 0, 0);
  return canvas.toDataURL();
}

/** Tekst met witte rand, leesbaar op de kleurenkaart. */
function Label({
  x,
  y,
  grootte,
  kleur = "#1c1917",
  anker = "middle",
  children,
}: {
  x: number;
  y: number;
  grootte: number;
  kleur?: string;
  anker?: "start" | "middle" | "end";
  children: string;
}) {
  return (
    <text
      x={x}
      y={y}
      fontSize={grootte}
      fill={kleur}
      stroke="#ffffff"
      strokeWidth={grootte / 5}
      paintOrder="stroke"
      textAnchor={anker}
      dominantBaseline="middle"
    >
      {children}
    </text>
  );
}

export function DetailCanvas({
  detail,
  gereedschap,
  stap,
  gekozen,
  uitvoer,
  weergave,
  zichtVerzoek,
  onKies,
  onTeken,
  onSchuif,
  onRand,
}: DetailCanvasProps) {
  const { t } = useTranslation();
  const svgRef = useRef<SVGSVGElement>(null);
  const [sleep, setSleep] = useState<Sleep | null>(null);
  const [muis, setMuis] = useState<Punt | null>(null);
  /** null = passend om alle rechthoeken. */
  const [zichtEigen, setZichtEigen] = useState<Kader | null>(null);

  useEffect(() => {
    if (zichtVerzoek) setZichtEigen(zichtVerzoek.kader);
  }, [zichtVerzoek]);

  /** Beeldverhouding (b/h) van het tekenvlak in beeldpunten; 1 tot de eerste meting. */
  const [verhouding, setVerhouding] = useState(1);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof ResizeObserver === "undefined") return;
    const meet = () => {
      const r = svg.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setVerhouding(r.width / r.height);
    };
    meet();
    const ro = new ResizeObserver(meet);
    ro.observe(svg);
    return () => ro.disconnect();
  }, []);

  const zicht = useMemo(
    () => pasVerhouding(zichtEigen ?? passend(detail.rechthoeken), verhouding),
    [zichtEigen, detail.rechthoeken, verhouding],
  );
  const segmenten = useMemo(() => omtrek(detail.rechthoeken), [detail.rechthoeken]);
  const tMin = Math.min(detail.tBinnen, detail.tBuiten);
  const tMax = Math.max(detail.tBinnen, detail.tBuiten);
  const kaart = useMemo(
    () =>
      uitvoer && {
        url: tekenKaart(uitvoer.veld, tMin, tMax, weergave.kleurschaal),
        lijnen: isothermNiveaus(tMin, tMax).map((niveau, i, alle) => {
          const stukken = isotherm(uitvoer.veld, niveau);
          return { niveau, stukken, label: labelPlaats(stukken, (i + 0.5) / alle.length) };
        }),
      },
    [uitvoer, tMin, tMax, weergave.kleurschaal],
  );

  /** SVG-y van een detail-y. */
  const sy = (y: number) => 2 * zicht.y + zicht.h - y;
  /** Lettergrootte [mm]: volgt de kortste zijde, zodat een breed vlak geen reuzenletters geeft. */
  const letter = Math.min(zicht.b, zicht.h) / 32;

  const naarMm = (e: { clientX: number; clientY: number }): Punt & { perPx: number } => {
    const m = svgRef.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return { x: p.x, y: sy(p.y), perPx: m.a };
  };

  // Muiswiel: zoomen rond de muis. Niet via React (die luistert passief en kan
  // het scrollen van de pagina niet tegenhouden).
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const wiel = (e: WheelEvent) => {
      e.preventDefault();
      const p = naarMm(e);
      setZichtEigen(zoomRond(zicht, p, e.deltaY < 0 ? WIEL_FACTOR : 1 / WIEL_FACTOR));
    };
    svg.addEventListener("wheel", wiel, { passive: false });
    return () => svg.removeEventListener("wheel", wiel);
  });

  const klik = (v: number, lijnen: number[], tolerantie: number): number => {
    const lijn = lijnen.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), Infinity);
    return Math.abs(lijn - v) <= tolerantie ? lijn : Math.round(v / stap) * stap;
  };
  const vastgeklikt = (p: Punt & { perPx: number }): Punt => ({
    x: klik(p.x, detail.rechthoeken.flatMap((r) => [r.x, r.x + r.b]), KLIK_PX * p.perPx),
    y: klik(p.y, detail.rechthoeken.flatMap((r) => [r.y, r.y + r.h]), KLIK_PX * p.perPx),
  });

  const omlaag = (e: PointerEvent) => {
    const p = naarMm(e);
    const pan = () => setSleep({ soort: "pan", clientX: e.clientX, clientY: e.clientY, perPx: p.perPx, start: zicht });
    if (e.button === 1) {
      pan();
    } else if (e.button !== 0) {
      return;
    } else if (gereedschap === "rechthoek") {
      const van = vastgeklikt(p);
      setSleep({ soort: "teken", van, tot: van });
    } else if (gereedschap === "kies") {
      const r = rechthoekOp(detail.rechthoeken, p.x, p.y);
      onKies(r?.id ?? null);
      if (r) setSleep({ soort: "schuif", id: r.id, van: p, dx: 0, dy: 0 });
      else pan();
    } else return;
    svgRef.current!.setPointerCapture(e.pointerId);
  };
  const beweeg = (e: PointerEvent) => {
    if (sleep?.soort === "pan") {
      setZichtEigen(
        verschuif(sleep.start, -(e.clientX - sleep.clientX) * sleep.perPx, (e.clientY - sleep.clientY) * sleep.perPx),
      );
      return;
    }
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
        onTeken({ x: Math.min(sleep.van.x, sleep.tot.x), y: Math.min(sleep.van.y, sleep.tot.y), b, h });
      }
    }
    if (sleep?.soort === "schuif" && (sleep.dx !== 0 || sleep.dy !== 0)) {
      onSchuif(sleep.id, sleep.dx, sleep.dy);
    }
    setSleep(null);
  };

  const aflezing = muis && uitvoer ? temperatuurOp(uitvoer.veld, muis.x, muis.y) : null;
  const markeert = gereedschap !== "kies" && gereedschap !== "rechthoek";
  const koudst = weergave.toon.koudstePunt ? uitvoer?.tsi_min : null;
  const stil = !sleep || sleep.soort === "pan";
  const w = weergave;
  const as = w.toon.assen && {
    stap: asStap(Math.max(zicht.b, zicht.h)),
    x: asStreepjes(zicht.x, zicht.x + zicht.b, asStap(Math.max(zicht.b, zicht.h))),
    y: asStreepjes(zicht.y, zicht.y + zicht.h, asStap(Math.max(zicht.b, zicht.h))),
  };
  const materiaalNaam = (r: DetailRechthoek) => r.naam ?? getMaterialById(r.materiaalId)?.name ?? "";
  const cursor =
    sleep?.soort === "pan" ? "grabbing" : gereedschap === "rechthoek" ? "crosshair" : "default";

  return (
    <div className="relative">
      <svg
        ref={svgRef}
        viewBox={`${zicht.x} ${zicht.y} ${zicht.b} ${zicht.h}`}
        className="h-[520px] w-full touch-none select-none rounded-md border border-[var(--oaec-border)] bg-[var(--oaec-bg-canvas)]"
        style={{ cursor }}
        role="img"
        aria-label={t("detail2d.tekenvlak")}
        onPointerDown={omlaag}
        onPointerMove={beweeg}
        onPointerUp={omhoog}
        onPointerCancel={() => setSleep(null)}
        onPointerLeave={() => setMuis(null)}
        onAuxClick={(e) => e.preventDefault()}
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
              stroke={w.materiaalgrens.kleur}
              strokeWidth={w.materiaalgrens.dikte}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}

        {kaart && uitvoer && stil && (
          <g pointerEvents="none">
            {w.toon.kleurenkaart && (
              <image
                href={kaart.url}
                x={uitvoer.veld.x[0]}
                y={sy(uitvoer.veld.y[uitvoer.veld.y.length - 1]!)}
                width={uitvoer.veld.x[uitvoer.veld.x.length - 1]! - uitvoer.veld.x[0]!}
                height={uitvoer.veld.y[uitvoer.veld.y.length - 1]! - uitvoer.veld.y[0]!}
                preserveAspectRatio="none"
              />
            )}
            {w.toon.kleurenkaart &&
              detail.rechthoeken.map((r) => (
                <rect
                  key={r.id}
                  x={r.x}
                  y={sy(r.y + r.h)}
                  width={r.b}
                  height={r.h}
                  fill="none"
                  stroke={w.materiaalgrens.kleur}
                  strokeOpacity={0.35}
                  strokeWidth={w.materiaalgrens.dikte}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            {w.toon.isothermen &&
              kaart.lijnen.map(({ niveau, stukken, label }) => (
                <g key={niveau}>
                  <path
                    d={stukken.map(([x1, y1, x2, y2]) => `M${x1} ${sy(y1)}L${x2} ${sy(y2)}`).join("")}
                    stroke={w.isotherm.kleur}
                    strokeWidth={w.isotherm.dikte}
                    fill="none"
                    vectorEffect="non-scaling-stroke"
                  />
                  {w.toon.isothermLabels && label && (
                    <Label x={label.x} y={sy(label.y)} grootte={letter} kleur={w.isotherm.kleur}>
                      {`${niveau}°`}
                    </Label>
                  )}
                </g>
              ))}
          </g>
        )}

        {/* Omtrek: dikke onzichtbare lijn als klikvlak, gestippeld zonder rand. */}
        {stil &&
          segmenten.map((s) => {
            const lijn = { x1: s.x1, y1: sy(s.y1), x2: s.x2, y2: sy(s.y2) };
            return (
              <g key={`${s.x1},${s.y1},${s.x2},${s.y2}`}>
                <line
                  {...lijn}
                  stroke={w.rand.adiabatisch.kleur}
                  strokeWidth={w.rand.adiabatisch.dikte}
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
        {stil &&
          detail.randen.map((r) => (
            <g key={r.id} pointerEvents="none">
              <line
                x1={r.x1}
                y1={sy(r.y1)}
                x2={r.x2}
                y2={sy(r.y2)}
                stroke={w.rand[r.soort].kleur}
                strokeWidth={w.rand[r.soort].dikte}
                vectorEffect="non-scaling-stroke"
              />
              {w.toon.randLabels && (
                <Label
                  x={(r.x1 + r.x2) / 2}
                  y={sy((r.y1 + r.y2) / 2)}
                  grootte={letter * 0.75}
                  kleur={w.rand[r.soort].kleur}
                >
                  {`${t(`detail2d.soort.${r.soort}`)} Rs ${formatDecimals(r.rs, 2)}`}
                </Label>
              )}
            </g>
          ))}

        {w.toon.materiaalLabels &&
          stil &&
          detail.rechthoeken
            .filter((r) => r.b > 2.5 * letter && r.h > 1.2 * letter)
            .map((r) => (
              <g key={r.id} pointerEvents="none">
                <Label x={r.x + r.b / 2} y={sy(r.y + r.h / 2)} grootte={letter * 0.7}>
                  {materiaalNaam(r)}
                </Label>
              </g>
            ))}

        {detail.rechthoeken
          .filter((r) => r.id === gekozen && stil)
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

        {as && (
          <g pointerEvents="none" data-testid="assen">
            {as.x.map((x) => (
              <g key={`x${x}`}>
                <line x1={x} y1={zicht.y + zicht.h} x2={x} y2={zicht.y + zicht.h - letter * 0.5} stroke="#78716c" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                <Label x={x} y={zicht.y + zicht.h - letter * 1.1} grootte={letter * 0.6} kleur="#57534e">
                  {`${x}`}
                </Label>
              </g>
            ))}
            {as.y.map((y) => (
              <g key={`y${y}`}>
                <line x1={zicht.x} y1={sy(y)} x2={zicht.x + letter * 0.5} y2={sy(y)} stroke="#78716c" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                <Label x={zicht.x + letter * 0.7} y={sy(y)} grootte={letter * 0.6} kleur="#57534e" anker="start">
                  {`${y}`}
                </Label>
              </g>
            ))}
            <Label x={zicht.x + zicht.b - letter * 0.3} y={zicht.y + letter * 0.9} grootte={letter * 0.6} kleur="#57534e" anker="end">
              {`mm, stap ${as.stap}`}
            </Label>
          </g>
        )}

        {koudst && stil && (
          <g pointerEvents="none" data-testid="koudste-punt">
            <line x1={koudst.x - letter} y1={sy(koudst.y)} x2={koudst.x + letter} y2={sy(koudst.y)} stroke="#1c1917" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            <line x1={koudst.x} y1={sy(koudst.y) - letter} x2={koudst.x} y2={sy(koudst.y) + letter} stroke="#1c1917" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            <circle
              cx={koudst.x}
              cy={sy(koudst.y)}
              r={letter / 2}
              fill="#ffffff"
              stroke="#1c1917"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
            <Label x={koudst.x + letter * 1.3} y={sy(koudst.y) - letter * 1.1} grootte={letter * 0.9} anker="start">
              {`${koudst.t.toFixed(1)} °C (${Math.round(koudst.x)}, ${Math.round(koudst.y)})`}
            </Label>
            <title>{t("detail2d.koudstePunt")}</title>
          </g>
        )}
      </svg>
      <div className="mt-1 h-5 text-xs tabular-nums text-on-surface-muted" data-testid="aflezing">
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
