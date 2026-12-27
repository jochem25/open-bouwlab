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

/** Uitkomst van een getalcel: `waarde` null bij een lege cel; `fout` gezet bij onleesbaar of dubbelzinnig. */
interface Getal {
  waarde: number | null;
  fout: string | null;
}

/**
 * Lees een getal. Beide scheidingstekens aanwezig: het laatste is het
 * decimaalteken ("1.234,5" en "1,234.5" → 1234.5). Eén scheidingsteken met
 * precies drie cijfers erachter ("2.400", "1,250") is dubbelzinnig
 * (duizendtal of decimaal) en wordt als fout gemeld, niet stil omgezet.
 * Alleen een komma: decimale komma ("1234,5"). Alleen een punt: decimale punt.
 */
function getal(tekst: string | undefined): Getal {
  if (tekst === undefined) return { waarde: null, fout: null };
  const t = tekst.trim().replace(/\s/g, "");
  if (t === "") return { waarde: null, fout: null };
  let genormaliseerd = t;
  if (t.includes(",") && t.includes(".")) {
    genormaliseerd = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  } else if (/^-?\d{1,3}([.,]\d{3})+$/.test(t)) {
    return { waarde: null, fout: `dubbelzinnig getal '${tekst.trim()}' (duizendtal of decimaal?); schrijf bijvoorbeeld ${t.replace(/[.,]/g, "")} of ${t.replace(".", ",")}0` };
  } else if (t.includes(",")) {
    genormaliseerd = t.replace(",", ".");
  }
  const n = Number(genormaliseerd);
  return Number.isFinite(n) ? { waarde: n, fout: null } : { waarde: null, fout: `'${tekst.trim()}' is geen getal` };
}

/** Tekstcel: een beschermend apostrof voor formule-achtige tekst (zie `cel`) weer weghalen. */
function tekstCel(cel: string | undefined): string {
  if (cel === undefined) return "";
  return /^'[=+\-@]/.test(cel) ? cel.slice(1) : cel;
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

/**
 * Kopregel en gegevensregels. Regels worden niet getrimd (een lege eerste cel
 * bij tab-scheiding moet een lege cel blijven); lege regels vervallen.
 * Commentaarregels met `#` worden alleen vóór de kopregel overgeslagen.
 */
function regels(inhoud: string): { kop: string[]; data: { nr: number; cellen: string[] }[]; scheiding: string } | null {
  const lijnen = inhoud.replace(/^\uFEFF/, "").split(/\r?\n/);
  let kopIndex = -1;
  for (let i = 0; i < lijnen.length; i++) {
    const l = (lijnen[i] ?? "").trim();
    if (l.length > 0 && !l.startsWith("#")) {
      kopIndex = i;
      break;
    }
  }
  if (kopIndex === -1) return null;
  const eerste = lijnen[kopIndex] ?? "";
  const scheiding = detecteerScheiding(eerste);
  const data: { nr: number; cellen: string[] }[] = [];
  for (let i = kopIndex + 1; i < lijnen.length; i++) {
    const l = lijnen[i] ?? "";
    if (l.trim().length === 0) continue;
    data.push({ nr: i + 1, cellen: splitsRegel(l, scheiding) });
  }
  return { kop: splitsRegel(eerste.trim(), scheiding), data, scheiding };
}

/** Lees een verplichte maat (> 0) uit een cel; meldt de fout en geeft null terug. */
function maat(cellen: string[], idx: Map<string, number>, veld: string, nr: number, fouten: string[]): number | null {
  const g = getal(cellen[idx.get(veld) ?? -1]);
  if (g.fout) {
    fouten.push(`regel ${nr}: ${veld} ${g.fout}`);
    return null;
  }
  if (g.waarde === null || g.waarde <= 0) {
    fouten.push(`regel ${nr}: geen geldige ${veld}`);
    return null;
  }
  return g.waarde;
}

export function leesOnderdelenCsv(tekst: string, modus: ZaagModus, standaardMateriaal = ""): CsvResultaat<ZaagOnderdeel> {
  const r = regels(tekst);
  if (!r) return { rijen: [], fouten: ["leeg bestand"] };
  const idx = kolomIndex(r.kop);
  const fouten: string[] = [];
  if (!idx.has("lengte")) return { rijen: [], fouten: ["kolom 'lengte' ontbreekt in de kopregel"] };
  if (modus === "2d" && !idx.has("breedte")) return { rijen: [], fouten: ["kolom 'breedte' ontbreekt in de kopregel (2D)"] };
  const rijen: ZaagOnderdeel[] = [];
  for (const { nr, cellen } of r.data) {
    const lengte = maat(cellen, idx, "lengte", nr, fouten);
    if (lengte === null) continue;
    let breedte: number | null = null;
    if (modus === "2d") {
      breedte = maat(cellen, idx, "breedte", nr, fouten);
      if (breedte === null) continue;
    }
    let aantal = 1;
    if (idx.has("aantal")) {
      const g = getal(cellen[idx.get("aantal") ?? -1]);
      if (g.fout) {
        fouten.push(`regel ${nr}: aantal ${g.fout}`);
        continue;
      }
      if (g.waarde !== null) {
        if (g.waarde < 1) {
          fouten.push(`regel ${nr}: aantal moet minstens 1 zijn (${g.waarde})`);
          continue;
        }
        aantal = Math.floor(g.waarde);
      }
    }
    rijen.push({
      id: nieuwId("o"),
      naam: tekstCel(cellen[idx.get("naam") ?? -1]) || `Regel ${nr}`,
      lengte,
      breedte,
      aantal,
      materiaal: tekstCel(cellen[idx.get("materiaal") ?? -1]) || standaardMateriaal,
      nerf: idx.has("nerf") ? jaNee(cellen[idx.get("nerf") ?? -1]) : false,
    });
  }
  return { rijen, fouten };
}

export function leesVoorraadCsv(tekst: string, modus: ZaagModus): CsvResultaat<ZaagVoorraad> {
  const r = regels(tekst);
  if (!r) return { rijen: [], fouten: ["leeg bestand"] };
  const idx = kolomIndex(r.kop);
  const fouten: string[] = [];
  if (!idx.has("lengte")) return { rijen: [], fouten: ["kolom 'lengte' ontbreekt in de kopregel"] };
  if (modus === "2d" && !idx.has("breedte")) return { rijen: [], fouten: ["kolom 'breedte' ontbreekt in de kopregel (2D)"] };
  const rijen: ZaagVoorraad[] = [];
  for (const { nr, cellen } of r.data) {
    const lengte = maat(cellen, idx, "lengte", nr, fouten);
    if (lengte === null) continue;
    let breedte: number | null = null;
    if (modus === "2d") {
      breedte = maat(cellen, idx, "breedte", nr, fouten);
      if (breedte === null) continue;
    }
    // aantal leeg = onbeperkt; 0 = niets beschikbaar; tekst = fout (niet stil onbeperkt)
    let aantal: number | null = null;
    if (idx.has("aantal")) {
      const g = getal(cellen[idx.get("aantal") ?? -1]);
      if (g.fout) {
        fouten.push(`regel ${nr}: aantal ${g.fout}`);
        continue;
      }
      if (g.waarde !== null) {
        if (g.waarde < 0) {
          fouten.push(`regel ${nr}: aantal mag niet negatief zijn (${g.waarde})`);
          continue;
        }
        aantal = Math.floor(g.waarde);
      }
    }
    rijen.push({
      id: nieuwId("v"),
      naam: tekstCel(cellen[idx.get("naam") ?? -1]) || tekstCel(cellen[idx.get("materiaal") ?? -1]) || `Voorraad ${nr}`,
      lengte,
      breedte,
      aantal,
    });
  }
  return { rijen, fouten };
}

/**
 * Eén cel schrijven. Tekst die met =, +, - of @ begint krijgt een apostrof
 * ervoor, zodat een spreadsheet hem niet als formule uitvoert; `tekstCel()` haalt
 * hem bij het inlezen weer weg.
 */
function cel(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@]/.test(s)) s = `'${s}`;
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
