/**
 * Zaagplan — handmatig schuiven: pure functies op een resultaat.
 *
 * Elke bewerking geeft een nieuw resultaat terug of een fouttekst; het
 * resultaat blijft altijd geldig volgens `controles.ts`. De store houdt een
 * geschiedenis bij voor ongedaan maken.
 */
import type { ZaagPlaatsing, ZaagResultaat, ZaagStaaf, ZaagStuk, ZaagVoorraad } from "../../types/zaagplan";
import { controleerStaaf } from "./controles";
import { EPS, effectieveMaat, herbereken, herpositioneer1d, materiaalSleutel } from "./model";
import { magDraaien } from "./optimize2d";

export type Uitkomst = { ok: true; resultaat: ZaagResultaat } | { ok: false; fout: string };

function kloon(res: ZaagResultaat): ZaagResultaat {
  return {
    ...res,
    staven: res.staven.map((s) => ({ ...s, stukken: s.stukken.map((p) => ({ ...p })) })),
    nietGeplaatst: res.nietGeplaatst.map((n) => ({ ...n, stuk: { ...n.stuk } })),
    meldingen: res.meldingen.slice(),
  };
}

/** Haal een stuk weg uit staven of parkeerplaats; geeft het stuk terug. */
function neemWeg(res: ZaagResultaat, stukId: string): ZaagPlaatsing | ZaagStuk | null {
  for (const st of res.staven) {
    const i = st.stukken.findIndex((p) => p.id === stukId);
    if (i !== -1) {
      const [p] = st.stukken.splice(i, 1);
      return p ?? null;
    }
  }
  const j = res.nietGeplaatst.findIndex((n) => n.stuk.id === stukId);
  if (j !== -1) {
    const [n] = res.nietGeplaatst.splice(j, 1);
    return n?.stuk ?? null;
  }
  return null;
}

/** Fouttekst als het stuk niet van het materiaal van de staaf/plaat is, anders null. */
function materiaalFout(stuk: ZaagStuk, doel: ZaagStaaf): string | null {
  if (materiaalSleutel(stuk.materiaal) === materiaalSleutel(doel.naam)) return null;
  return `ander materiaal: ${stuk.naam} is ${stuk.materiaal || "zonder materiaal"}, de ${doel.naam} niet`;
}

function alsPlaatsing(s: ZaagPlaatsing | ZaagStuk): ZaagPlaatsing {
  return { ...s, nummer: 0, x: 0, y: 0, gedraaid: "gedraaid" in s ? s.gedraaid : false };
}

/** Zet een stuk naar de parkeerplaats (niet geplaatst, reden "handmatig geparkeerd"). */
export function parkeer(res: ZaagResultaat, stukId: string): Uitkomst {
  const r = kloon(res);
  const s = neemWeg(r, stukId);
  if (!s) return { ok: false, fout: "stuk niet gevonden" };
  const { nummer: _n, x: _x, y: _y, gedraaid: _g, ...stuk } = alsPlaatsing(s);
  void _n;
  void _x;
  void _y;
  void _g;
  r.nietGeplaatst.push({ stuk, reden: "handmatig geparkeerd" });
  return { ok: true, resultaat: herbereken(r) };
}

/**
 * 1D: zet een stuk op een staaf vóór positie `index`. De index telt in de
 * staaf ZONDER het verplaatste stuk (zoals het diagram hem bepaalt), dus
 * binnen dezelfde staaf is `index = stukken.length - 1` het einde.
 */
export function verplaats1d(res: ZaagResultaat, stukId: string, doelStaafId: string, index: number): Uitkomst {
  const r = kloon(res);
  const doel = r.staven.find((s) => s.id === doelStaafId);
  if (!doel) return { ok: false, fout: "staaf niet gevonden" };
  const s = neemWeg(r, stukId);
  if (!s) return { ok: false, fout: "stuk niet gevonden" };
  const mf = materiaalFout(s, doel);
  if (mf) return { ok: false, fout: mf };
  const p = alsPlaatsing(s);
  doel.stukken.splice(Math.max(0, Math.min(index, doel.stukken.length)), 0, p);
  herpositioneer1d(doel, r.instellingen.kerf);
  const fouten = controleerStaaf(doel, r.instellingen.kerf, "1d");
  if (fouten.length > 0) return { ok: false, fout: `past niet: ${fouten[0]}` };
  return { ok: true, resultaat: herbereken(r) };
}

/** Rechthoek van een plaatsing. */
function rect(p: ZaagPlaatsing): { x1: number; y1: number; x2: number; y2: number } {
  const m = effectieveMaat(p);
  return { x1: p.x, y1: p.y, x2: p.x + m.l, y2: p.y + m.b };
}

/**
 * 2D: zet een stuk op plaat `doelStaafId` op (x, y), eventueel gedraaid.
 * Klemt binnen de rand en snapt (≤ `snap` mm) tegen de plaatrand en tegen de
 * randen + zaagsnede van buurstukken. Weigert bij overlap.
 */
export function verplaats2d(
  res: ZaagResultaat,
  stukId: string,
  doelStaafId: string,
  x: number,
  y: number,
  gedraaid: boolean,
  snap = 10,
): Uitkomst {
  const r = kloon(res);
  const doel = r.staven.find((s) => s.id === doelStaafId);
  if (!doel) return { ok: false, fout: "plaat niet gevonden" };
  const s = neemWeg(r, stukId);
  if (!s) return { ok: false, fout: "stuk niet gevonden" };
  const mf = materiaalFout(s, doel);
  if (mf) return { ok: false, fout: mf };
  const p = alsPlaatsing(s);
  if (gedraaid && !magDraaien(p, r.instellingen.nerfAan)) {
    return { ok: false, fout: "nerfrichting vast: dit stuk mag niet gedraaid worden" };
  }
  p.gedraaid = gedraaid;
  const m = effectieveMaat(p);
  if (m.l > doel.lengte + EPS || m.b > doel.breedte + EPS) {
    return { ok: false, fout: "stuk past niet op deze plaat" };
  }
  const kerf = r.instellingen.kerf;
  // Snap-kandidaten: plaatranden en buurranden + kerf.
  const kandX = [0, doel.lengte - m.l];
  const kandY = [0, doel.breedte - m.b];
  for (const q of doel.stukken) {
    const rq = rect(q);
    kandX.push(rq.x2 + kerf, rq.x1 - kerf - m.l, rq.x1, rq.x2 - m.l);
    kandY.push(rq.y2 + kerf, rq.y1 - kerf - m.b, rq.y1, rq.y2 - m.b);
  }
  const snapNaar = (v: number, kand: number[]): number => {
    let beste = v;
    let afstand = snap;
    for (const k of kand) {
      const d = Math.abs(k - v);
      if (d < afstand) {
        afstand = d;
        beste = k;
      }
    }
    return beste;
  };
  p.x = Math.max(0, Math.min(doel.lengte - m.l, snapNaar(x, kandX)));
  p.y = Math.max(0, Math.min(doel.breedte - m.b, snapNaar(y, kandY)));
  doel.stukken.push(p);
  const fouten = controleerStaaf(doel, kerf, "2d");
  if (fouten.length > 0) return { ok: false, fout: fouten[0] ?? "overlap" };
  doel.stukken.sort((a, b) => a.y - b.y || a.x - b.x);
  return { ok: true, resultaat: herbereken(r) };
}

/** Draai een 2D-stuk op zijn plaats (als het past en mag). */
export function draai2d(res: ZaagResultaat, stukId: string): Uitkomst {
  const st = res.staven.find((s) => s.stukken.some((p) => p.id === stukId));
  const p = st?.stukken.find((q) => q.id === stukId);
  if (!st || !p) return { ok: false, fout: "stuk niet gevonden" };
  return verplaats2d(res, stukId, st.id, p.x, p.y, !p.gedraaid, 0);
}

/** Voeg een lege staaf/plaat van een voorraadmaat toe (voor handmatig vullen). */
export function voegStaafToe(res: ZaagResultaat, v: ZaagVoorraad): Uitkomst {
  const gebruikt = res.staven.filter((s) => s.voorraadId === v.id).length;
  if (v.aantal !== null && gebruikt >= v.aantal) {
    return { ok: false, fout: `voorraad ${v.naam} ${v.lengte} mm is op (${v.aantal} beschikbaar)` };
  }
  const r = kloon(res);
  // Vaste, unieke id (geen tijdstempel): dezelfde handeling geeft dezelfde id.
  const prefix = res.modus === "1d" ? "staaf" : "plaat";
  const bestaand = new Set(r.staven.map((s) => s.id));
  let n = r.staven.length + 1;
  while (bestaand.has(`${prefix}-h${n}`)) n++;
  const staaf: ZaagStaaf = {
    id: `${prefix}-h${n}`,
    voorraadId: v.id,
    naam: v.naam,
    lengte: v.lengte,
    breedte: res.modus === "2d" ? (v.breedte ?? 0) : 0,
    stukken: [],
  };
  r.staven.push(staaf);
  return { ok: true, resultaat: herbereken(r) };
}

/** Verwijder een staaf; haar stukken gaan naar de parkeerplaats. */
export function verwijderStaaf(res: ZaagResultaat, staafId: string): Uitkomst {
  const r = kloon(res);
  const i = r.staven.findIndex((s) => s.id === staafId);
  if (i === -1) return { ok: false, fout: "staaf niet gevonden" };
  const [st] = r.staven.splice(i, 1);
  for (const p of st?.stukken ?? []) {
    const { nummer: _n, x: _x, y: _y, gedraaid: _g, ...stuk } = p;
    void _n;
    void _x;
    void _y;
    void _g;
    r.nietGeplaatst.push({ stuk, reden: "handmatig geparkeerd" });
  }
  return { ok: true, resultaat: herbereken(r) };
}
