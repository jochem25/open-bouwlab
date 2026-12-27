/**
 * Zaagplan — controles op een resultaat, los van de kern die het maakte.
 *
 * Gebruikt door de tests, door Help > Verificatie en door het handmatig
 * schuiven (een verplaatsing die een controle schendt wordt geweigerd).
 *
 * Controles:
 *  - elk stuk uit de invoer precies één keer (geplaatst of niet geplaatst),
 *    delen van een gesplitst onderdeel tellen samen als dat onderdeel;
 *  - 1D: Σ lengtes + (k−1)·kerf ≤ staaflengte en posities aaneengesloten met kerf;
 *  - 2D: elk stuk binnen de rand, geen overlap, en tussen twee stukken
 *    minstens één zaagsnede in x of in y;
 *  - stuk past op zijn staaf/plaat (ongedraaid of gedraaid zoals opgegeven).
 */
import type { ZaagInvoer, ZaagResultaat, ZaagStaaf } from "../../types/zaagplan";
import { effectieveMaat, EPS, gebruikteLengte1d, materiaalSleutel } from "./model";

export interface Controle {
  fouten: string[];
  ok: boolean;
}

/** Id van het onderdeel-exemplaar zonder het deel-achtervoegsel (`A#1/2` → `A#1`). */
function exemplaarId(id: string): string {
  const i = id.indexOf("/");
  return i === -1 ? id : id.slice(0, i);
}

export function controleerStaaf(staaf: ZaagStaaf, kerf: number, modus: "1d" | "2d"): string[] {
  const fouten: string[] = [];
  const naam = `${staaf.naam} ${staaf.id}`;
  if (modus === "1d") {
    const nodig = gebruikteLengte1d(staaf.stukken, kerf);
    if (nodig > staaf.lengte + EPS) {
      fouten.push(`${naam}: inhoud ${nodig} mm (incl. zaagsneden) > staaflengte ${staaf.lengte} mm`);
    }
    let x = 0;
    for (const p of staaf.stukken) {
      if (Math.abs(p.x - x) > EPS) fouten.push(`${naam}: stuk ${p.naam} staat op ${p.x}, verwacht ${x}`);
      if (p.x + p.lengte > staaf.lengte + EPS) fouten.push(`${naam}: stuk ${p.naam} steekt buiten de staaf`);
      x = p.x + p.lengte + kerf;
    }
    return fouten;
  }
  const rects = staaf.stukken.map((p) => {
    const m = effectieveMaat(p);
    return { p, x1: p.x, y1: p.y, x2: p.x + m.l, y2: p.y + m.b };
  });
  for (const r of rects) {
    if (r.x1 < -EPS || r.y1 < -EPS || r.x2 > staaf.lengte + EPS || r.y2 > staaf.breedte + EPS) {
      fouten.push(`${naam}: stuk ${r.p.naam} (${r.x1},${r.y1})-(${r.x2},${r.y2}) ligt buiten de plaat ${staaf.lengte}×${staaf.breedte}`);
    }
  }
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      if (!a || !b) continue;
      const losX = a.x2 + kerf <= b.x1 + EPS || b.x2 + kerf <= a.x1 + EPS;
      const losY = a.y2 + kerf <= b.y1 + EPS || b.y2 + kerf <= a.y1 + EPS;
      if (!losX && !losY) {
        const overlap = a.x2 > b.x1 + EPS && b.x2 > a.x1 + EPS && a.y2 > b.y1 + EPS && b.y2 > a.y1 + EPS;
        fouten.push(
          `${naam}: ${a.p.naam} en ${b.p.naam} ${overlap ? "overlappen" : `liggen dichter dan de zaagsnede ${kerf} mm`}`,
        );
      }
    }
  }
  return fouten;
}

/** Volledige controle van een resultaat tegen zijn invoer. */
export function controleerResultaat(res: ZaagResultaat, invoer: ZaagInvoer, opties: { legeStavenToegestaan?: boolean } = {}): Controle {
  const fouten: string[] = [];
  const kerf = res.instellingen.kerf;

  // 1. Elk exemplaar precies één keer.
  const verwacht = new Map<string, number>();
  for (const o of invoer.onderdelen) {
    if (!(o.lengte > 0 && o.aantal > 0)) continue;
    if (res.modus === "2d" && !((o.breedte ?? 0) > 0)) continue;
    for (let i = 1; i <= Math.floor(o.aantal); i++) verwacht.set(`${o.id}#${i}`, 0);
  }
  const delenPerExemplaar = new Map<string, Set<number>>();
  const tel = (id: string, deel?: { index: number; totaal: number }) => {
    const ex = exemplaarId(id);
    if (!verwacht.has(ex)) {
      fouten.push(`onbekend stuk ${id}`);
      return;
    }
    if (deel) {
      const set = delenPerExemplaar.get(ex) ?? new Set<number>();
      if (set.has(deel.index)) fouten.push(`deel ${deel.index} van ${ex} komt twee keer voor`);
      set.add(deel.index);
      delenPerExemplaar.set(ex, set);
      if (set.size === deel.totaal) verwacht.set(ex, (verwacht.get(ex) ?? 0) + 1);
    } else {
      verwacht.set(ex, (verwacht.get(ex) ?? 0) + 1);
    }
  };
  for (const st of res.staven) for (const p of st.stukken) tel(p.id, p.deel);
  for (const n of res.nietGeplaatst) tel(n.stuk.id, n.stuk.deel);
  for (const [ex, n] of verwacht) {
    if (n !== 1) fouten.push(`stuk ${ex} komt ${n} keer voor (verwacht 1)`);
  }

  // 2. Per staaf/plaat.
  for (const st of res.staven) {
    fouten.push(...controleerStaaf(st, kerf, res.modus));
    for (const p of st.stukken) {
      const m = effectieveMaat(p);
      if (res.modus === "1d" && p.lengte > st.lengte + EPS) fouten.push(`${st.id}: ${p.naam} langer dan de staaf`);
      if (res.modus === "2d" && (m.l > st.lengte + EPS || m.b > st.breedte + EPS)) {
        fouten.push(`${st.id}: ${p.naam} past niet op de plaat in deze oriëntatie`);
      }
      if (res.modus === "2d" && p.gedraaid && res.instellingen.nerfAan && p.nerf) {
        fouten.push(`${st.id}: ${p.naam} is gedraaid terwijl de nerfrichting vast is`);
      }
      if (materiaalSleutel(p.materiaal) !== materiaalSleutel(st.naam)) {
        fouten.push(`${st.id}: ${p.naam} (${p.materiaal}) ligt op materiaal ${st.naam}`);
      }
    }
    if (st.stukken.length === 0 && !opties.legeStavenToegestaan) fouten.push(`${st.id}: lege staaf/plaat in het resultaat`);
  }

  // 3. Voorraadaantallen.
  const perVoorraad = new Map<string, number>();
  for (const st of res.staven) perVoorraad.set(st.voorraadId, (perVoorraad.get(st.voorraadId) ?? 0) + 1);
  for (const v of invoer.voorraad) {
    const n = perVoorraad.get(v.id) ?? 0;
    if (v.aantal !== null && n > v.aantal) fouten.push(`voorraad ${v.naam} ${v.lengte}: ${n} gebruikt, ${v.aantal} beschikbaar`);
  }

  // 4. Samenvatting consistent.
  const s = res.samenvatting;
  const aantalStukken = res.staven.reduce((a, st) => a + st.stukken.length, 0);
  if (s.aantalStaven !== res.staven.length) fouten.push(`samenvatting: aantalStaven ${s.aantalStaven} ≠ ${res.staven.length}`);
  if (s.aantalStukken !== aantalStukken) fouten.push(`samenvatting: aantalStukken ${s.aantalStukken} ≠ ${aantalStukken}`);
  if (Math.abs(s.afval - (s.totaalVoorraad - s.totaalNetto)) > 1e-6) fouten.push("samenvatting: afval ≠ voorraad − netto");

  return { fouten, ok: fouten.length === 0 };
}

/** Twee resultaten met dezelfde invoer moeten dezelfde indeling geven (herhaalbaarheid). */
export function zelfdeIndeling(a: ZaagResultaat, b: ZaagResultaat): boolean {
  if (a.staven.length !== b.staven.length) return false;
  for (let i = 0; i < a.staven.length; i++) {
    const sa = a.staven[i];
    const sb = b.staven[i];
    if (!sa || !sb || sa.voorraadId !== sb.voorraadId || sa.stukken.length !== sb.stukken.length) return false;
    for (let j = 0; j < sa.stukken.length; j++) {
      const pa = sa.stukken[j];
      const pb = sb.stukken[j];
      if (!pa || !pb || pa.id !== pb.id || pa.x !== pb.x || pa.y !== pb.y || pa.gedraaid !== pb.gedraaid) return false;
    }
  }
  return a.nietGeplaatst.map((n) => n.stuk.id).join() === b.nietGeplaatst.map((n) => n.stuk.id).join();
}
