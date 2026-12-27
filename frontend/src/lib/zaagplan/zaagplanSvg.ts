/**
 * Zaagplan — SVG-tekeningen als string, voor het PDF-rapport (via PNG) en
 * als bron voor dezelfde kleuren op het scherm.
 *
 * Donkere tekst op wit, inline hex, geen CSS-variabelen (zelfde aanpak als
 * `reportCharts.ts`). Maten in mm in de viewBox; de tekst schaalt mee met de
 * staaf- of plaatmaat zodat een lange lat en een plaat beide leesbaar zijn.
 */
import type { ZaagPlaatsing, ZaagStaaf } from "../../types/zaagplan";
import { effectieveMaat, gebruikteLengte1d } from "./model";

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

const KLEUR = {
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

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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

/**
 * 1D-staaf als SVG-string. Breedte 1000 eenheden; hoogte vast. De stukken
 * krijgen hun lengte naar rato, de zaagsnede een dun grijs vlak.
 */
export function svgStaaf1d(staaf: ZaagStaaf, kerf: number, kleuren: Map<string, number>, breedtePx = 1000): string {
  const h = 90;
  const marge = 8;
  const w = breedtePx;
  const schaal = (w - 2 * marge) / staaf.lengte;
  const y0 = 26;
  const hb = 44;
  const delen: string[] = [];
  delen.push(`<rect x="0" y="0" width="${w}" height="${h}" fill="${KLEUR.achtergrond}"/>`);
  delen.push(
    `<text x="${marge}" y="16" font-family="Helvetica, Arial, sans-serif" font-size="12" fill="${KLEUR.tekst}">${esc(staaf.naam)} — ${fmt(staaf.lengte)} mm</text>`,
  );
  const rest = staaf.lengte - gebruikteLengte1d(staaf.stukken, kerf);
  delen.push(
    `<text x="${w - marge}" y="16" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="11" fill="${KLEUR.tekstMuted}">rest ${fmt(rest)} mm</text>`,
  );
  // Staaf met arcering voor het restdeel.
  delen.push(`<defs><pattern id="arc-${esc(staaf.id)}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" stroke="${KLEUR.restArcering}" stroke-width="2"/></pattern></defs>`);
  delen.push(`<rect x="${marge}" y="${y0}" width="${w - 2 * marge}" height="${hb}" fill="url(#arc-${esc(staaf.id)})" stroke="${KLEUR.rand}" stroke-width="1"/>`);
  for (const p of staaf.stukken) {
    const x = marge + p.x * schaal;
    const bw = p.lengte * schaal;
    const kleur = stukKleur(kleuren.get(p.onderdeelId) ?? 0);
    delen.push(`<rect x="${x.toFixed(2)}" y="${y0}" width="${bw.toFixed(2)}" height="${hb}" fill="${kleur}" stroke="${KLEUR.stukRand}" stroke-width="0.8"/>`);
    if (kerf > 0 && p.x + p.lengte < staaf.lengte - 1e-6) {
      delen.push(`<rect x="${(x + bw).toFixed(2)}" y="${y0}" width="${Math.max(0.5, kerf * schaal).toFixed(2)}" height="${hb}" fill="${KLEUR.kerf}"/>`);
    }
    const lbl = stukLabel(p, "1d");
    const cx = x + bw / 2;
    if (bw > 60) {
      delen.push(`<text x="${cx.toFixed(2)}" y="${y0 + 18}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="10" font-weight="bold" fill="${KLEUR.tekst}">${esc(bw > 140 ? lbl.regel1 : String(p.nummer))}</text>`);
      delen.push(`<text x="${cx.toFixed(2)}" y="${y0 + 33}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="10" fill="${KLEUR.tekst}">${esc(lbl.regel2)}</text>`);
    } else if (bw > 14) {
      delen.push(`<text x="${cx.toFixed(2)}" y="${y0 + 27}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="9" font-weight="bold" fill="${KLEUR.tekst}">${p.nummer}</text>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${delen.join("")}</svg>`;
}

/** 2D-plaat als SVG-string; breedte vast, hoogte naar verhouding. */
export function svgPlaat2d(plaat: ZaagStaaf, kerf: number, kleuren: Map<string, number>, breedtePx = 1000): string {
  const marge = 8;
  const kop = 22;
  const w = breedtePx;
  const schaal = (w - 2 * marge) / plaat.lengte;
  const ph = plaat.breedte * schaal;
  const h = Math.round(kop + ph + marge);
  const delen: string[] = [];
  delen.push(`<rect x="0" y="0" width="${w}" height="${h}" fill="${KLEUR.achtergrond}"/>`);
  const netto = plaat.stukken.reduce((a, p) => a + p.lengte * p.breedte, 0);
  const benutting = plaat.lengte * plaat.breedte > 0 ? (100 * netto) / (plaat.lengte * plaat.breedte) : 0;
  delen.push(
    `<text x="${marge}" y="15" font-family="Helvetica, Arial, sans-serif" font-size="12" fill="${KLEUR.tekst}">${esc(plaat.naam)} — ${fmt(plaat.lengte)} × ${fmt(plaat.breedte)} mm</text>`,
  );
  delen.push(
    `<text x="${w - marge}" y="15" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="11" fill="${KLEUR.tekstMuted}">benutting ${benutting.toFixed(1)} %</text>`,
  );
  delen.push(`<defs><pattern id="arc-${esc(plaat.id)}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" stroke="${KLEUR.restArcering}" stroke-width="2"/></pattern></defs>`);
  delen.push(`<rect x="${marge}" y="${kop}" width="${(w - 2 * marge).toFixed(2)}" height="${ph.toFixed(2)}" fill="url(#arc-${esc(plaat.id)})" stroke="${KLEUR.rand}" stroke-width="1"/>`);
  for (const p of plaat.stukken) {
    const m = effectieveMaat(p);
    const x = marge + p.x * schaal;
    const y = kop + p.y * schaal;
    const bw = m.l * schaal;
    const bh = m.b * schaal;
    const kleur = stukKleur(kleuren.get(p.onderdeelId) ?? 0);
    delen.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" fill="${kleur}" stroke="${KLEUR.stukRand}" stroke-width="0.8"/>`);
    if (p.nerf) {
      // Nerfrichting: dunne lijnen langs de lengte van het stuk (gedraaid: verticaal).
      const n = 3;
      for (let i = 1; i <= n; i++) {
        if (p.gedraaid) {
          const lx = x + (bw * i) / (n + 1);
          delen.push(`<line x1="${lx.toFixed(2)}" y1="${(y + 3).toFixed(2)}" x2="${lx.toFixed(2)}" y2="${(y + bh - 3).toFixed(2)}" stroke="${KLEUR.stukRand}" stroke-opacity="0.25" stroke-width="0.6"/>`);
        } else {
          const ly = y + (bh * i) / (n + 1);
          delen.push(`<line x1="${(x + 3).toFixed(2)}" y1="${ly.toFixed(2)}" x2="${(x + bw - 3).toFixed(2)}" y2="${ly.toFixed(2)}" stroke="${KLEUR.stukRand}" stroke-opacity="0.25" stroke-width="0.6"/>`);
        }
      }
    }
    const lbl = stukLabel(p, "2d");
    const cx = x + bw / 2;
    const cy = y + bh / 2;
    const fs = Math.max(7, Math.min(11, Math.min(bw, bh) / 5));
    if (bw > 40 && bh > 24) {
      delen.push(`<text x="${cx.toFixed(2)}" y="${(cy - 1).toFixed(2)}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="${fs}" font-weight="bold" fill="${KLEUR.tekst}">${esc(bw > 90 ? lbl.regel1 : String(p.nummer))}</text>`);
      delen.push(`<text x="${cx.toFixed(2)}" y="${(cy + fs + 1).toFixed(2)}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="${fs}" fill="${KLEUR.tekst}">${esc(lbl.regel2)}</text>`);
    } else if (bw > 12 && bh > 10) {
      delen.push(`<text x="${cx.toFixed(2)}" y="${(cy + 3).toFixed(2)}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="8" font-weight="bold" fill="${KLEUR.tekst}">${p.nummer}</text>`);
    }
  }
  void kerf;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${delen.join("")}</svg>`;
}
