/**
 * Zaagplan — CSV in en uit.
 *
 * Formaat (kopregel verplicht, scheidingsteken `;` of `,` wordt herkend,
 * decimale komma toegestaan, kolomnamen hoofdletterongevoelig, NL of EN):
 *
 *   onderdelen: naam;lengte;breedte;aantal;materiaal;nerf
 *   voorraad:   naam;lengte;breedte;aantal
 *
 * `breedte` en `nerf` zijn optioneel (1D). `aantal` leeg bij voorraad =
 * onbeperkt. `nerf`: ja/nee, true/false, 1/0. Onbekende kolommen worden
 * genegeerd; een regel zonder geldige lengte wordt als fout gemeld, niet stil
 * op 0 gezet.
 */
import type { ZaagModus, ZaagOnderdeel, ZaagResultaat, ZaagVoorraad } from "../../types/zaagplan";
import { effectieveMaat, nieuwId } from "./model";

const KOLOMMEN: Record<string, string[]> = {
  naam: ["naam", "name", "onderdeel", "part", "omschrijving", "label"],
  lengte: ["lengte", "length", "l", "lengte_mm", "length_mm"],
  breedte: ["breedte", "width", "b", "w", "breedte_mm", "width_mm"],
  aantal: ["aantal", "quantity", "qty", "n", "stuks", "count"],
  materiaal: ["materiaal", "material", "stocktype", "stock_type", "voorraad", "type"],
  nerf: ["nerf", "grain", "nerfrichting"],
};

export interface CsvResultaat<T> {
  rijen: T[];
  fouten: string[];
}

function detecteerScheiding(kop: string): string {
  const punt = (kop.match(/;/g) ?? []).length;
  const komma = (kop.match(/,/g) ?? []).length;
  const tab = (kop.match(/\t/g) ?? []).length;
  if (tab > punt && tab > komma) return "\t";
  return punt >= komma ? ";" : ",";
}

/** Splits één regel met respect voor aanhalingstekens. */
export function splitsRegel(regel: string, scheiding: string): string[] {
  const uit: string[] = [];
  let huidig = "";
  let inQuote = false;
  for (let i = 0; i < regel.length; i++) {
    const c = regel[i];
    if (c === '"') {
      if (inQuote && regel[i + 1] === '"') {
        huidig += '"';
        i++;
      } else inQuote = !inQuote;
    } else if (c === scheiding && !inQuote) {
      uit.push(huidig.trim());
      huidig = "";
    } else huidig += c;
  }
  uit.push(huidig.trim());
  return uit;
}

function getal(tekst: string | undefined): number | null {
  if (tekst === undefined) return null;
  const t = tekst.trim().replace(/\s/g, "");
  if (t === "") return null;
  // "1.234,5" → 1234.5 ; "1234,5" → 1234.5 ; "1234.5" → 1234.5
  const genormaliseerd = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  const n = Number(genormaliseerd);
  return Number.isFinite(n) ? n : null;
}

function jaNee(tekst: string | undefined): boolean {
  const t = (tekst ?? "").trim().toLowerCase();
  return ["ja", "j", "yes", "y", "true", "1", "x", "vast"].includes(t);
}

function kolomIndex(kop: string[]): Map<string, number> {
  const map = new Map<string, number>();
  kop.forEach((k, i) => {
    const sleutel = k.trim().toLowerCase().replace(/\s*\(.*\)\s*$/, "");
    for (const [veld, namen] of Object.entries(KOLOMMEN)) {
      if (namen.includes(sleutel) && !map.has(veld)) map.set(veld, i);
    }
  });
  return map;
}

function regels(tekst: string): { kop: string[]; data: string[][]; scheiding: string } | null {
  const lijnen = tekst
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
  const eerste = lijnen[0];
  if (!eerste) return null;
  const scheiding = detecteerScheiding(eerste);
  return { kop: splitsRegel(eerste, scheiding), data: lijnen.slice(1).map((l) => splitsRegel(l, scheiding)), scheiding };
}

export function leesOnderdelenCsv(tekst: string, modus: ZaagModus, standaardMateriaal = ""): CsvResultaat<ZaagOnderdeel> {
  const r = regels(tekst);
  if (!r) return { rijen: [], fouten: ["leeg bestand"] };
  const idx = kolomIndex(r.kop);
  const fouten: string[] = [];
  if (!idx.has("lengte")) return { rijen: [], fouten: ["kolom 'lengte' ontbreekt in de kopregel"] };
  const rijen: ZaagOnderdeel[] = [];
  r.data.forEach((cellen, i) => {
    const nr = i + 2;
    const lengte = getal(cellen[idx.get("lengte") ?? -1]);
    if (lengte === null || lengte <= 0) {
      fouten.push(`regel ${nr}: geen geldige lengte`);
      return;
    }
    const breedte = idx.has("breedte") ? getal(cellen[idx.get("breedte") ?? -1]) : null;
    if (modus === "2d" && (breedte === null || breedte <= 0)) {
      fouten.push(`regel ${nr}: geen geldige breedte (2D)`);
      return;
    }
    const aantal = idx.has("aantal") ? getal(cellen[idx.get("aantal") ?? -1]) : 1;
    rijen.push({
      id: nieuwId("o"),
      naam: cellen[idx.get("naam") ?? -1] ?? `Regel ${nr}`,
      lengte,
      breedte: modus === "2d" ? breedte : null,
      aantal: aantal === null || aantal < 1 ? 1 : Math.floor(aantal),
      materiaal: cellen[idx.get("materiaal") ?? -1] || standaardMateriaal,
      nerf: idx.has("nerf") ? jaNee(cellen[idx.get("nerf") ?? -1]) : false,
    });
  });
  return { rijen, fouten };
}

export function leesVoorraadCsv(tekst: string, modus: ZaagModus): CsvResultaat<ZaagVoorraad> {
  const r = regels(tekst);
  if (!r) return { rijen: [], fouten: ["leeg bestand"] };
  const idx = kolomIndex(r.kop);
  const fouten: string[] = [];
  if (!idx.has("lengte")) return { rijen: [], fouten: ["kolom 'lengte' ontbreekt in de kopregel"] };
  const rijen: ZaagVoorraad[] = [];
  r.data.forEach((cellen, i) => {
    const nr = i + 2;
    const lengte = getal(cellen[idx.get("lengte") ?? -1]);
    if (lengte === null || lengte <= 0) {
      fouten.push(`regel ${nr}: geen geldige lengte`);
      return;
    }
    const breedte = idx.has("breedte") ? getal(cellen[idx.get("breedte") ?? -1]) : null;
    if (modus === "2d" && (breedte === null || breedte <= 0)) {
      fouten.push(`regel ${nr}: geen geldige breedte (2D)`);
      return;
    }
    const aantalCel = idx.has("aantal") ? cellen[idx.get("aantal") ?? -1] : undefined;
    const aantal = aantalCel === undefined || aantalCel.trim() === "" ? null : getal(aantalCel);
    rijen.push({
      id: nieuwId("v"),
      naam: cellen[idx.get("naam") ?? -1] || cellen[idx.get("materiaal") ?? -1] || `Voorraad ${nr}`,
      lengte,
      breedte: modus === "2d" ? breedte : null,
      aantal: aantal === null ? null : Math.max(0, Math.floor(aantal)),
    });
  });
  return { rijen, fouten };
}

function cel(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function schrijfOnderdelenCsv(onderdelen: ZaagOnderdeel[], modus: ZaagModus): string {
  const kop = modus === "2d" ? ["naam", "lengte", "breedte", "aantal", "materiaal", "nerf"] : ["naam", "lengte", "aantal", "materiaal"];
  const rijen = onderdelen.map((o) =>
    modus === "2d"
      ? [o.naam, o.lengte, o.breedte, o.aantal, o.materiaal, o.nerf ? "ja" : "nee"]
      : [o.naam, o.lengte, o.aantal, o.materiaal],
  );
  return [kop, ...rijen].map((r) => r.map(cel).join(";")).join("\r\n") + "\r\n";
}

export function schrijfVoorraadCsv(voorraad: ZaagVoorraad[], modus: ZaagModus): string {
  const kop = modus === "2d" ? ["naam", "lengte", "breedte", "aantal"] : ["naam", "lengte", "aantal"];
  const rijen = voorraad.map((v) => (modus === "2d" ? [v.naam, v.lengte, v.breedte, v.aantal] : [v.naam, v.lengte, v.aantal]));
  return [kop, ...rijen].map((r) => r.map(cel).join(";")).join("\r\n") + "\r\n";
}

/** Stuklijst van het resultaat: per staaf/plaat de stukken met positie. */
export function schrijfStuklijstCsv(res: ZaagResultaat): string {
  const d2 = res.modus === "2d";
  const kop = d2
    ? ["plaat", "materiaal", "plaatmaat", "nr", "onderdeel", "lengte", "breedte", "x", "y", "gedraaid"]
    : ["staaf", "materiaal", "staaflengte", "nr", "onderdeel", "lengte", "x"];
  const rijen: (string | number | null)[][] = [];
  res.staven.forEach((st, i) => {
    for (const p of st.stukken) {
      const m = effectieveMaat(p);
      rijen.push(
        d2
          ? [i + 1, st.naam, `${st.lengte}x${st.breedte}`, p.nummer, p.naam, m.l, m.b, p.x, p.y, p.gedraaid ? "ja" : "nee"]
          : [i + 1, st.naam, st.lengte, p.nummer, p.naam, p.lengte, p.x],
      );
    }
  });
  for (const n of res.nietGeplaatst) {
    rijen.push(d2 ? ["-", n.stuk.materiaal, "", "", n.stuk.naam, n.stuk.lengte, n.stuk.breedte, "", "", n.reden] : ["-", n.stuk.materiaal, "", "", n.stuk.naam, n.stuk.lengte, n.reden]);
  }
  return [kop, ...rijen].map((r) => r.map(cel).join(";")).join("\r\n") + "\r\n";
}
