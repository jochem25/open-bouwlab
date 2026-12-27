/**
 * Zaagplan — gedeelde hulpfuncties voor de 1D- en 2D-kern.
 *
 * Puur, zonder state. Uitklappen van aantallen, koppelen van onderdelen aan
 * voorraad op materiaalnaam, splitsen van te lange delen en de samenvatting.
 */
import type {
  ZaagInstellingen,
  ZaagModus,
  ZaagNietGeplaatst,
  ZaagOnderdeel,
  ZaagPlaatsing,
  ZaagResultaat,
  ZaagSamenvatting,
  ZaagStaaf,
  ZaagStuk,
  ZaagVoorraad,
} from "../../types/zaagplan";

export const EPS = 1e-6;

export const STANDAARD_INSTELLINGEN: ZaagInstellingen = {
  kerf: 3,
  maxDelen: 2,
  overlap: 0,
  nerfAan: true,
};

/** Materiaalsleutel: hoofdletterongevoelig en getrimd. */
export function materiaalSleutel(naam: string): string {
  return naam.trim().toLowerCase();
}

export function nu(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/** Klap `aantal` uit tot losse stukken met een stabiel id per exemplaar. */
export function klapUit(onderdelen: ZaagOnderdeel[], modus: ZaagModus): ZaagStuk[] {
  const stukken: ZaagStuk[] = [];
  for (const o of onderdelen) {
    const n = Math.max(0, Math.floor(o.aantal));
    for (let i = 1; i <= n; i++) {
      stukken.push({
        id: `${o.id}#${i}`,
        onderdeelId: o.id,
        naam: o.naam,
        materiaal: o.materiaal,
        lengte: o.lengte,
        breedte: modus === "2d" ? (o.breedte ?? 0) : 0,
        nerf: o.nerf,
      });
    }
  }
  return stukken;
}

/** Groepeer op materiaalsleutel; bewaart de invoervolgorde van de groepen. */
export function groepeer<T>(items: T[], sleutel: (t: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const it of items) {
    const k = sleutel(it);
    const lijst = map.get(k);
    if (lijst) lijst.push(it);
    else map.set(k, [it]);
  }
  return map;
}

/**
 * Splits een te lang stuk in het kleinste aantal delen n ≤ maxDelen waarvoor
 * (L + (n−1)·overlap) / n ≤ maxLengte. De delen zijn gelijk verdeeld (eerste
 * deel krijgt de rest), de som van de delen is exact L + (n−1)·overlap.
 * Geeft null als het niet kan binnen maxDelen.
 */
export function splitsStuk(
  stuk: ZaagStuk,
  maxLengte: number,
  maxDelen: number,
  overlap: number,
): ZaagStuk[] | null {
  if (stuk.lengte <= maxLengte + EPS) return [stuk];
  if (maxDelen < 2 || maxLengte <= overlap) return null;
  for (let n = 2; n <= maxDelen; n++) {
    const totaal = stuk.lengte + (n - 1) * overlap;
    if (totaal / n <= maxLengte + EPS) {
      const basis = Math.floor(totaal / n);
      let rest = totaal - basis * n;
      const delen: ZaagStuk[] = [];
      for (let i = 1; i <= n; i++) {
        // Hele millimeters zoveel mogelijk; de breuk gaat in het eerste deel.
        let lengte = basis;
        if (rest >= 1) {
          lengte += 1;
          rest -= 1;
        } else if (rest > 0) {
          lengte += rest;
          rest = 0;
        }
        delen.push({
          ...stuk,
          id: `${stuk.id}/${i}`,
          naam: `${stuk.naam} (deel ${i}/${n})`,
          lengte,
          deel: { index: i, totaal: n, origineleLengte: stuk.lengte },
        });
      }
      // Bij een gebroken staaflengte kan het afronden een deel net te lang
      // maken: dan exact gelijk verdelen.
      if (delen.some((d) => d.lengte > maxLengte + EPS)) {
        for (const d of delen) d.lengte = totaal / n;
      }
      return delen;
    }
  }
  return null;
}

/** Effectieve maat van een plaatsing op de staaf/plaat. */
export function effectieveMaat(p: ZaagPlaatsing): { l: number; b: number } {
  return p.gedraaid ? { l: p.breedte, b: p.lengte } : { l: p.lengte, b: p.breedte };
}

/** Netto lengte (1D) of oppervlak (2D) van een stuk. */
export function nettoMaat(stuk: ZaagStuk, modus: ZaagModus): number {
  return modus === "2d" ? stuk.lengte * stuk.breedte : stuk.lengte;
}

export function staafMaat(staaf: ZaagStaaf, modus: ZaagModus): number {
  return modus === "2d" ? staaf.lengte * staaf.breedte : staaf.lengte;
}

/** Zet de 1D-stukken van een staaf aaneengesloten vanaf x = 0 met kerf ertussen. */
export function herpositioneer1d(staaf: ZaagStaaf, kerf: number): void {
  let x = 0;
  for (const s of staaf.stukken) {
    s.x = x;
    s.y = 0;
    s.gedraaid = false;
    x += s.lengte + kerf;
  }
}

/** Gebruikte lengte van een 1D-staaf inclusief zaagsneden tussen de stukken. */
export function gebruikteLengte1d(stukken: { lengte: number }[], kerf: number): number {
  if (stukken.length === 0) return 0;
  return stukken.reduce((s, p) => s + p.lengte, 0) + (stukken.length - 1) * kerf;
}

/** Hernummer alle plaatsingen 1..n in volgorde van staaf en positie. */
export function hernummer(staven: ZaagStaaf[]): void {
  let n = 1;
  for (const st of staven) {
    for (const p of st.stukken) p.nummer = n++;
  }
}

export function bouwSamenvatting(
  modus: ZaagModus,
  staven: ZaagStaaf[],
  nietGeplaatst: ZaagNietGeplaatst[],
  rekentijdMs: number,
  ondergrens: number | null,
): ZaagSamenvatting {
  const totaalVoorraad = staven.reduce((s, st) => s + staafMaat(st, modus), 0);
  const totaalNetto = staven.reduce(
    (s, st) => s + st.stukken.reduce((a, p) => a + nettoMaat(p, modus), 0),
    0,
  );
  const aantalStukken = staven.reduce((s, st) => s + st.stukken.length, 0);
  const afval = totaalVoorraad - totaalNetto;
  return {
    aantalStaven: staven.length,
    aantalStukken,
    totaalVoorraad,
    totaalNetto,
    afval,
    afvalPct: totaalVoorraad > 0 ? (afval / totaalVoorraad) * 100 : 0,
    benuttingPct: totaalVoorraad > 0 ? (totaalNetto / totaalVoorraad) * 100 : 0,
    nietGeplaatst: nietGeplaatst.length,
    rekentijdMs,
    ondergrens,
    optimaalBewezen: ondergrens !== null && staven.length === ondergrens && nietGeplaatst.length === 0,
  };
}

/**
 * Herbereken de samenvatting na een handmatige wijziging; rekentijd blijft
 * staan. Lege staven blijven staan (de gebruiker haalt ze zelf weg) en tellen
 * mee als ingekochte lengte, net als in het rapport.
 */
export function herbereken(res: ZaagResultaat): ZaagResultaat {
  const staven = res.staven;
  if (res.modus === "1d") {
    for (const st of staven) herpositioneer1d(st, res.instellingen.kerf);
  }
  hernummer(staven);
  return {
    ...res,
    staven,
    samenvatting: bouwSamenvatting(
      res.modus,
      staven,
      res.nietGeplaatst,
      res.samenvatting.rekentijdMs,
      res.samenvatting.ondergrens,
    ),
  };
}

/** Permutaties van een korte lijst (voor voorraadvolgordes; n ≤ 4 → max 24). */
export function permutaties<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items.slice()];
  const uit: T[][] = [];
  items.forEach((it, i) => {
    const rest = items.slice(0, i).concat(items.slice(i + 1));
    for (const p of permutaties(rest)) uit.push([it, ...p]);
  });
  return uit;
}

/** Voorraadvolgordes om te proberen: alle permutaties bij ≤ 4 maten, anders lang→kort en kort→lang. */
export function voorraadVolgordes(voorraad: ZaagVoorraad[], maat: (v: ZaagVoorraad) => number): ZaagVoorraad[][] {
  const desc = voorraad.slice().sort((a, b) => maat(b) - maat(a) || a.id.localeCompare(b.id));
  if (voorraad.length <= 4) return permutaties(desc);
  return [desc, desc.slice().reverse()];
}

export function nieuwId(prefix: string): string {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  if (g.crypto?.randomUUID) return `${prefix}-${g.crypto.randomUUID().slice(0, 8)}`;
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}
