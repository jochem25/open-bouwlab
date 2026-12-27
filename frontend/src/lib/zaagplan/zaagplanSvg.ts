/**
 * Zaagplan — kleuren en labels die scherm (ZaagDiagram) en PDF (zaagplanPdf.ts)
 * delen. Donkere tekst op wit, inline hex, geen CSS-variabelen (zelfde aanpak
 * als `reportCharts.ts`).
 */
import type { ZaagPlaatsing, ZaagStaaf } from "../../types/zaagplan";
import { effectieveMaat } from "./model";

/** Vulkleuren per onderdeel (herkenbaar, licht genoeg voor donkere tekst). */
export const STUK_KLEUREN = [
  "#bfdbfe", // blue-200
  "#bbf7d0", // green-200
  "#fde68a", // amber-200
  "#fecaca", // red-200
  "#ddd6fe", // violet-200
  "#a5f3fc", // cyan-200
  "#fbcfe8", // pink-200
  "#d9f99d", // lime-200
  "#fed7aa", // orange-200
  "#e7e5e4", // stone-200
] as const;

export const KLEUR = {
  tekst: "#111827",
  tekstMuted: "#6b7280",
  rand: "#374151",
  stukRand: "#1f2937",
  rest: "#f3f4f6",
  restArcering: "#d1d5db",
  achtergrond: "#ffffff",
  kerf: "#9ca3af",
};

/** Stabiele kleur per onderdeel: index in volgorde van eerste voorkomen. */
export function kleurIndexen(staven: ZaagStaaf[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const st of staven) for (const p of st.stukken) if (!map.has(p.onderdeelId)) map.set(p.onderdeelId, map.size);
  return map;
}

export function stukKleur(index: number): string {
  return STUK_KLEUREN[index % STUK_KLEUREN.length] ?? "#e5e7eb";
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** Label van een stuk: naam en maat; bij weinig ruimte alleen het nummer. */
export function stukLabel(p: ZaagPlaatsing, modus: "1d" | "2d"): { regel1: string; regel2: string } {
  const m = effectieveMaat(p);
  const deel = p.deel ? ` ${p.deel.index}/${p.deel.totaal}` : "";
  const naam = p.deel ? p.naam.replace(/ \(deel \d+\/\d+\)$/, "") : p.naam;
  return {
    regel1: `${p.nummer}. ${naam}${deel}`,
    regel2: modus === "2d" ? `${fmt(m.l)} × ${fmt(m.b)}${p.gedraaid ? " ↻" : ""}` : fmt(p.lengte),
  };
}
