/**
 * Zaagplan 2D — rekenkern voor platen.
 *
 * MaxRects (Jylänki 2010) per plaat: een lijst vrije rechthoeken; elk stuk
 * gaat op de plek met de kleinste korte restzijde (BSSF), de kleinste
 * restoppervlakte (BAF) of het laagst-links (BL); de bezette rechthoek wordt
 * aan de rechter- en onderkant met de zaagsnede `kerf` verbreed voordat de
 * vrije rechthoeken worden gesplitst, zodat tussen twee stukken altijd één
 * zaagsnede past en aan de plaatrand geen zaagsnede nodig is.
 *
 * Draaien mag tenzij `nerfAan` en het stuk `nerf: true` heeft. Meerdere
 * plaatmaten met aantallen: vaste volgordes (permutaties bij ≤ 4 maten) of per
 * plaat de maat met de hoogste benutting. Vaste set sorteervolgordes × plaats-
 * regels, geen willekeur, geen tijdslimiet: herhaalbaar. Beste plan op
 * (niet geplaatst, totaal plaatoppervlak, aantal platen).
 */
import type {
  ZaagInvoer,
  ZaagNietGeplaatst,
  ZaagPlaatsing,
  ZaagResultaat,
  ZaagStaaf,
  ZaagStuk,
  ZaagVoorraad,
} from "../../types/zaagplan";
import { EPS, bouwSamenvatting, groepeer, hernummer, klapUit, materiaalSleutel, nu, voorraadVolgordes } from "./model";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type PlaatsRegel = "bssf" | "baf" | "bl";
type Sortering = "oppervlak" | "langste-zijde" | "omtrek" | "lengte" | "breedte";

const SORTERINGEN: Sortering[] = ["oppervlak", "langste-zijde", "omtrek", "lengte", "breedte"];
const PLAATSREGELS: PlaatsRegel[] = ["bssf", "baf", "bl"];

interface Plaatsing2d {
  stuk: ZaagStuk;
  x: number;
  y: number;
  l: number;
  b: number;
  gedraaid: boolean;
}

interface Plan {
  platen: { voorraad: ZaagVoorraad; stukken: Plaatsing2d[] }[];
  nietGeplaatst: ZaagStuk[];
  naam: string;
}

function sorteer(stukken: ZaagStuk[], s: Sortering): ZaagStuk[] {
  const sleutel = (p: ZaagStuk): number => {
    switch (s) {
      case "oppervlak":
        return p.lengte * p.breedte;
      case "langste-zijde":
        return Math.max(p.lengte, p.breedte);
      case "omtrek":
        return p.lengte + p.breedte;
      case "lengte":
        return p.lengte;
      case "breedte":
        return p.breedte;
    }
  };
  return stukken.slice().sort((a, b) => sleutel(b) - sleutel(a) || b.lengte * b.breedte - a.lengte * a.breedte || a.id.localeCompare(b.id));
}

export function magDraaien(stuk: ZaagStuk, nerfAan: boolean): boolean {
  return !(nerfAan && stuk.nerf);
}

/** Past het stuk ergens op een lege plaat van deze maat? */
export function pastOpPlaat(stuk: ZaagStuk, v: { lengte: number; breedte: number | null }, nerfAan: boolean): boolean {
  const B = v.breedte ?? 0;
  if (stuk.lengte <= v.lengte + EPS && stuk.breedte <= B + EPS) return true;
  return magDraaien(stuk, nerfAan) && stuk.breedte <= v.lengte + EPS && stuk.lengte <= B + EPS;
}

/** MaxRects-plaat: vrije rechthoeken bijhouden en splitsen. */
class Plaat {
  vrij: Rect[];
  stukken: Plaatsing2d[] = [];

  constructor(
    readonly lengte: number,
    readonly breedte: number,
    readonly kerf: number,
  ) {
    // De plaat is intern met één zaagsnede vergroot en elk stuk neemt zijn
    // zaagsnede rechts en onder mee (zie `plaats`). Zo blijft er ook links van
    // en boven een al geplaatst stuk een zaagsnede vrij: de vrije rechthoek daar
    // eindigt bij het stuk, en het nieuwe stuk heeft zelf l + kerf nodig.
    this.vrij = [{ x: 0, y: 0, w: lengte + kerf, h: breedte + kerf }];
  }

  /** Beste positie voor maat l×b volgens de regel, of null. */
  private zoek(l: number, b: number, regel: PlaatsRegel): { x: number; y: number; score: [number, number] } | null {
    let beste: { x: number; y: number; score: [number, number] } | null = null;
    for (const r of this.vrij) {
      if (l > r.w + EPS || b > r.h + EPS) continue;
      let score: [number, number];
      switch (regel) {
        case "bssf": {
          const dx = r.w - l;
          const dy = r.h - b;
          score = [Math.min(dx, dy), Math.max(dx, dy)];
          break;
        }
        case "baf":
          score = [r.w * r.h - l * b, Math.min(r.w - l, r.h - b)];
          break;
        case "bl":
          score = [r.y + b, r.x];
          break;
      }
      if (!beste || score[0] < beste.score[0] - EPS || (Math.abs(score[0] - beste.score[0]) <= EPS && score[1] < beste.score[1] - EPS)) {
        beste = { x: r.x, y: r.y, score };
      }
    }
    return beste;
  }

  /** Plaats het stuk op de beste plek (beide oriëntaties als dat mag); true bij succes. */
  plaats(stuk: ZaagStuk, regel: PlaatsRegel, nerfAan: boolean): boolean {
    const opties: { l: number; b: number; gedraaid: boolean }[] = [{ l: stuk.lengte, b: stuk.breedte, gedraaid: false }];
    if (magDraaien(stuk, nerfAan) && Math.abs(stuk.lengte - stuk.breedte) > EPS) {
      opties.push({ l: stuk.breedte, b: stuk.lengte, gedraaid: true });
    }
    let beste: { pos: { x: number; y: number; score: [number, number] }; o: (typeof opties)[number] } | null = null;
    for (const o of opties) {
      const pos = this.zoek(o.l + this.kerf, o.b + this.kerf, regel);
      if (!pos) continue;
      if (!beste || pos.score[0] < beste.pos.score[0] - EPS || (Math.abs(pos.score[0] - beste.pos.score[0]) <= EPS && pos.score[1] < beste.pos.score[1] - EPS)) {
        beste = { pos, o };
      }
    }
    if (!beste) return false;
    const p: Plaatsing2d = { stuk, x: beste.pos.x, y: beste.pos.y, l: beste.o.l, b: beste.o.b, gedraaid: beste.o.gedraaid };
    this.stukken.push(p);
    this.bezet({ x: p.x, y: p.y, w: p.l + this.kerf, h: p.b + this.kerf });
    return true;
  }

  /** Splits alle vrije rechthoeken om de bezette rechthoek heen en snoei. */
  private bezet(u: Rect): void {
    const nieuw: Rect[] = [];
    for (const r of this.vrij) {
      if (u.x >= r.x + r.w - EPS || u.x + u.w <= r.x + EPS || u.y >= r.y + r.h - EPS || u.y + u.h <= r.y + EPS) {
        nieuw.push(r);
        continue;
      }
      if (u.x > r.x + EPS) nieuw.push({ x: r.x, y: r.y, w: u.x - r.x, h: r.h });
      if (u.x + u.w < r.x + r.w - EPS) nieuw.push({ x: u.x + u.w, y: r.y, w: r.x + r.w - (u.x + u.w), h: r.h });
      if (u.y > r.y + EPS) nieuw.push({ x: r.x, y: r.y, w: r.w, h: u.y - r.y });
      if (u.y + u.h < r.y + r.h - EPS) nieuw.push({ x: r.x, y: u.y + u.h, w: r.w, h: r.y + r.h - (u.y + u.h) });
    }
    // Snoei rechthoeken die geheel in een andere liggen.
    const gesnoeid: Rect[] = [];
    for (let i = 0; i < nieuw.length; i++) {
      const a = nieuw[i];
      if (!a || a.w <= EPS || a.h <= EPS) continue;
      let bevat = false;
      for (let j = 0; j < nieuw.length; j++) {
        const b = nieuw[j];
        if (i === j || !b) continue;
        const binnen = a.x >= b.x - EPS && a.y >= b.y - EPS && a.x + a.w <= b.x + b.w + EPS && a.y + a.h <= b.y + b.h + EPS;
        if (!binnen) continue;
        const gelijk = Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS && Math.abs(a.w - b.w) < EPS && Math.abs(a.h - b.h) < EPS;
        if (!gelijk || j < i) {
          bevat = true;
          break;
        }
      }
      if (!bevat) gesnoeid.push(a);
    }
    this.vrij = gesnoeid;
  }
}

/** Vul één plaat met zoveel mogelijk stukken uit `rest` (in volgorde). */
function vulPlaat(v: ZaagVoorraad, rest: ZaagStuk[], kerf: number, regel: PlaatsRegel, nerfAan: boolean): Plaatsing2d[] {
  const plaat = new Plaat(v.lengte, v.breedte ?? 0, kerf);
  for (const s of rest) {
    if (!pastOpPlaat(s, v, nerfAan)) continue;
    plaat.plaats(s, regel, nerfAan);
  }
  return plaat.stukken;
}

function planVasteVolgorde(stukken: ZaagStuk[], volgorde: ZaagVoorraad[], kerf: number, regel: PlaatsRegel, nerfAan: boolean, naam: string): Plan {
  const resterend = new Map(volgorde.map((v) => [v.id, v.aantal ?? Infinity]));
  let rest = stukken.slice();
  const platen: Plan["platen"] = [];
  while (rest.length > 0) {
    let geplaatst = false;
    for (const v of volgorde) {
      if ((resterend.get(v.id) ?? 0) <= 0) continue;
      if (!rest.some((s) => pastOpPlaat(s, v, nerfAan))) continue;
      const geplaatsteStukken = vulPlaat(v, rest, kerf, regel, nerfAan);
      if (geplaatsteStukken.length === 0) continue;
      const ids = new Set(geplaatsteStukken.map((p) => p.stuk.id));
      platen.push({ voorraad: v, stukken: geplaatsteStukken });
      rest = rest.filter((s) => !ids.has(s.id));
      resterend.set(v.id, (resterend.get(v.id) ?? 0) - 1);
      geplaatst = true;
      break;
    }
    if (!geplaatst) break;
  }
  return { platen, nietGeplaatst: rest, naam };
}

function planBesteVulling(stukken: ZaagStuk[], voorraad: ZaagVoorraad[], kerf: number, regel: PlaatsRegel, nerfAan: boolean, naam: string): Plan {
  const resterend = new Map(voorraad.map((v) => [v.id, v.aantal ?? Infinity]));
  let rest = stukken.slice();
  const platen: Plan["platen"] = [];
  while (rest.length > 0) {
    let beste: { v: ZaagVoorraad; stukken: Plaatsing2d[]; score: number } | null = null;
    for (const v of voorraad) {
      if ((resterend.get(v.id) ?? 0) <= 0) continue;
      if (!rest.some((s) => pastOpPlaat(s, v, nerfAan))) continue;
      const geplaatsteStukken = vulPlaat(v, rest, kerf, regel, nerfAan);
      if (geplaatsteStukken.length === 0) continue;
      const opp = v.lengte * (v.breedte ?? 0);
      const netto = geplaatsteStukken.reduce((a, p) => a + p.l * p.b, 0);
      const score = netto / opp - opp * 1e-12;
      if (!beste || score > beste.score) beste = { v, stukken: geplaatsteStukken, score };
    }
    if (!beste) break;
    const ids = new Set(beste.stukken.map((p) => p.stuk.id));
    platen.push({ voorraad: beste.v, stukken: beste.stukken });
    rest = rest.filter((s) => !ids.has(s.id));
    resterend.set(beste.v.id, (resterend.get(beste.v.id) ?? 0) - 1);
  }
  return { platen, nietGeplaatst: rest, naam };
}

/** Krimp een plaat naar een kleinere beschikbare maat als alle stukken binnen die maat vallen. */
function krimp(plan: Plan, voorraad: ZaagVoorraad[]): void {
  const gebruikt = new Map<string, number>();
  for (const p of plan.platen) gebruikt.set(p.voorraad.id, (gebruikt.get(p.voorraad.id) ?? 0) + 1);
  const opOpp = voorraad.slice().sort((a, b) => a.lengte * (a.breedte ?? 0) - b.lengte * (b.breedte ?? 0));
  for (const p of plan.platen) {
    const maxX = Math.max(...p.stukken.map((s) => s.x + s.l));
    const maxY = Math.max(...p.stukken.map((s) => s.y + s.b));
    const eigenOpp = p.voorraad.lengte * (p.voorraad.breedte ?? 0);
    for (const v of opOpp) {
      const opp = v.lengte * (v.breedte ?? 0);
      if (opp >= eigenOpp - EPS) break;
      if (maxX > v.lengte + EPS || maxY > (v.breedte ?? 0) + EPS) continue;
      const vrij = (v.aantal ?? Infinity) - (gebruikt.get(v.id) ?? 0);
      if (vrij <= 0) continue;
      gebruikt.set(p.voorraad.id, (gebruikt.get(p.voorraad.id) ?? 1) - 1);
      gebruikt.set(v.id, (gebruikt.get(v.id) ?? 0) + 1);
      p.voorraad = v;
      break;
    }
  }
}

function score(plan: Plan): [number, number, number] {
  return [
    plan.nietGeplaatst.length,
    plan.platen.reduce((a, p) => a + p.voorraad.lengte * (p.voorraad.breedte ?? 0), 0),
    plan.platen.length,
  ];
}

function beter(a: [number, number, number], b: [number, number, number]): boolean {
  for (let i = 0; i < 3; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x < y - EPS) return true;
    if (x > y + EPS) return false;
  }
  return false;
}

function pakMateriaal(stukken: ZaagStuk[], voorraad: ZaagVoorraad[], kerf: number, nerfAan: boolean): Plan {
  // Bij veel stukken minder strategieën, zodat de rekentijd begrensd blijft.
  const sorteringen = stukken.length > 400 ? SORTERINGEN.slice(0, 2) : SORTERINGEN;
  const regels = stukken.length > 400 ? PLAATSREGELS.slice(0, 1) : PLAATSREGELS;
  const volgordes = voorraadVolgordes(voorraad, (v) => v.lengte * (v.breedte ?? 0));
  let beste: Plan | null = null;
  for (const s of sorteringen) {
    const gesorteerd = sorteer(stukken, s);
    for (const regel of regels) {
      const kandidaten: Plan[] = volgordes.map((volgorde) =>
        planVasteVolgorde(gesorteerd, volgorde, kerf, regel, nerfAan, `${s}/${regel}/vast:${volgorde.map((v) => `${v.lengte}x${v.breedte}`).join(">")}`),
      );
      if (voorraad.length > 1) kandidaten.push(planBesteVulling(gesorteerd, voorraad, kerf, regel, nerfAan, `${s}/${regel}/beste-vulling`));
      for (const plan of kandidaten) {
        krimp(plan, voorraad);
        if (!beste || beter(score(plan), score(beste))) beste = plan;
      }
    }
  }
  return beste ?? { platen: [], nietGeplaatst: stukken, naam: "geen" };
}

export function optimaliseer2d(invoer: ZaagInvoer): ZaagResultaat {
  const start = nu();
  const { kerf, nerfAan } = invoer.instellingen;
  const meldingen: string[] = [];
  const nietGeplaatst: ZaagNietGeplaatst[] = [];
  const staven: ZaagStaaf[] = [];
  const strategieen: string[] = [];

  const voorraadGeldig = invoer.voorraad.filter(
    (v) => v.lengte > 0 && (v.breedte ?? 0) > 0 && (v.aantal === null || v.aantal > 0),
  );
  const voorraadPerMateriaal = groepeer(voorraadGeldig, (v) => materiaalSleutel(v.naam));
  const stukken = klapUit(
    invoer.onderdelen.filter((o) => o.lengte > 0 && (o.breedte ?? 0) > 0 && o.aantal > 0),
    "2d",
  );
  const stukkenPerMateriaal = groepeer(stukken, (s) => materiaalSleutel(s.materiaal));

  let plaatTeller = 0;
  for (const [sleutel, groep] of stukkenPerMateriaal) {
    const voorraad = voorraadPerMateriaal.get(sleutel);
    if (!voorraad || voorraad.length === 0) {
      for (const s of groep) nietGeplaatst.push({ stuk: s, reden: `geen voorraad met materiaal "${s.materiaal}"` });
      continue;
    }
    const teZagen: ZaagStuk[] = [];
    for (const s of groep) {
      if (voorraad.some((v) => pastOpPlaat(s, v, nerfAan))) teZagen.push(s);
      else {
        nietGeplaatst.push({
          stuk: s,
          reden: `te groot (${s.lengte}×${s.breedte} mm) voor elke plaat van "${s.materiaal}"${
            nerfAan && s.nerf ? ", nerfrichting vast" : ""
          }`,
        });
      }
    }
    const plan = pakMateriaal(teZagen, voorraad, kerf, nerfAan);
    strategieen.push(`${groep[0]?.materiaal}: ${plan.naam}`);
    for (const s of plan.nietGeplaatst) nietGeplaatst.push({ stuk: s, reden: `te weinig voorraad "${s.materiaal}"` });
    if (plan.nietGeplaatst.length > 0) {
      meldingen.push(`te weinig voorraad "${groep[0]?.materiaal}": ${plan.nietGeplaatst.length} stuk(s) niet geplaatst`);
    }
    for (const p of plan.platen) {
      plaatTeller++;
      const stukkenGeplaatst: ZaagPlaatsing[] = p.stukken
        .slice()
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .map((pl, i) => ({ ...pl.stuk, nummer: i, x: pl.x, y: pl.y, gedraaid: pl.gedraaid }));
      staven.push({
        id: `plaat-${plaatTeller}`,
        voorraadId: p.voorraad.id,
        naam: p.voorraad.naam,
        lengte: p.voorraad.lengte,
        breedte: p.voorraad.breedte ?? 0,
        stukken: stukkenGeplaatst,
      });
    }
  }

  staven.sort((a, b) => {
    if (a.naam !== b.naam) return a.naam.localeCompare(b.naam);
    const ba = a.stukken.reduce((s, p) => s + p.lengte * p.breedte, 0) / (a.lengte * a.breedte);
    const bb = b.stukken.reduce((s, p) => s + p.lengte * p.breedte, 0) / (b.lengte * b.breedte);
    return bb - ba || a.id.localeCompare(b.id);
  });
  hernummer(staven);

  const rekentijdMs = nu() - start;
  return {
    modus: "2d",
    instellingen: invoer.instellingen,
    staven,
    nietGeplaatst,
    samenvatting: bouwSamenvatting("2d", staven, nietGeplaatst, rekentijdMs, null),
    meldingen,
    strategie: strategieen.join("; "),
  };
}
