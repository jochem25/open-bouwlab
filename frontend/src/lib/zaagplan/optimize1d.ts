/**
 * Zaagplan 1D — rekenkern voor latten, balken en profielen.
 *
 * Doel: minimaal totaal ingekochte lengte (= minimaal afval), daarna minimaal
 * aantal staven. Aantallen per voorraadmaat zijn hard. Deterministisch: een
 * vaste set strategieën, geen willekeur en geen tijdslimiet, dus dezelfde
 * invoer geeft altijd hetzelfde zaagplan.
 *
 * Per materiaal:
 *  1. uitklappen, te lange stukken splitsen (`splitsStuk`) of afwijzen;
 *  2. voor elke voorraadvolgorde × vulmethode een volledig plan maken:
 *     - vulmethoden: MBS' (minimum bin slack, Fleszar & Hindi 2002: de
 *       grootste resterende stuk zit altijd in de staaf, diepte-eerst zoeken
 *       naar de deelverzameling met de kleinste rest, met knooplimiet) en BFD
 *       (best fit decreasing);
 *     - voorraadkeuze: vaste volgorde (permutaties bij ≤ 4 maten) of per staaf
 *       de maat met de hoogste benutting ("beste vulling");
 *  3. nabewerking: staaf krimpen naar een kortere beschikbare maat en lege
 *     staven wegwerken door hun stukken in andere staven te schuiven;
 *  4. beste plan op (totaal lengte, aantal staven).
 *
 * Zaagsnede: tussen twee stukken op één staaf gaat `kerf` verloren, niet aan de
 * uiteinden. Een staaf met k stukken is dus vol als Σl + (k−1)·kerf ≤ L, oftewel
 * Σ(l+kerf) ≤ L + kerf. Die vorm geeft ook de ondergrens ceil(Σ(l+kerf)/(L+kerf)).
 */
import type {
  ZaagInvoer,
  ZaagNietGeplaatst,
  ZaagResultaat,
  ZaagStaaf,
  ZaagStuk,
  ZaagVoorraad,
} from "../../types/zaagplan";
import {
  EPS,
  bouwSamenvatting,
  gebruikteLengte1d,
  groepeer,
  hernummer,
  herpositioneer1d,
  klapUit,
  materiaalSleutel,
  nu,
  splitsStuk,
  voorraadVolgordes,
} from "./model";

/** Knooplimiet per staaf voor de MBS'-zoektocht; houdt grote staten onder de seconde. */
const MBS_KNOOPLIMIET = 20000;

type VulMethode = "mbs" | "bfd";

interface Staat {
  voorraad: ZaagVoorraad;
  resterend: number;
}

interface Plan {
  staven: { voorraad: ZaagVoorraad; stukken: ZaagStuk[] }[];
  nietGeplaatst: ZaagStuk[];
  naam: string;
}

/**
 * MBS': kies uit `kandidaten` (aflopend gesorteerd, index 0 verplicht) de
 * deelverzameling met de kleinste rest in een staaf van `lengte`.
 * Geeft indices terug.
 */
function vulMbs(lengte: number, kandidaten: ZaagStuk[], kerf: number): number[] {
  const cap = lengte + kerf;
  const maat = kandidaten.map((s) => s.lengte + kerf);
  let beste: number[] = [];
  let besteRest = Infinity;
  let knopen = 0;
  const gekozen: number[] = [];

  const zoek = (start: number, rest: number): void => {
    if (rest < besteRest - EPS) {
      besteRest = rest;
      beste = gekozen.slice();
    }
    if (besteRest <= EPS || knopen > MBS_KNOOPLIMIET) return;
    for (let i = start; i < kandidaten.length; i++) {
      const m = maat[i] ?? 0;
      if (m > rest + EPS) continue;
      // Gelijke maten: alleen de eerste van een reeks proberen als de vorige niet gekozen is.
      if (i > start && Math.abs((maat[i - 1] ?? 0) - m) < EPS && gekozen[gekozen.length - 1] !== i - 1) continue;
      knopen++;
      gekozen.push(i);
      zoek(i + 1, rest - m);
      gekozen.pop();
      if (besteRest <= EPS || knopen > MBS_KNOOPLIMIET) return;
    }
  };

  const eerste = maat[0] ?? Infinity;
  if (eerste > cap + EPS) return [];
  gekozen.push(0);
  zoek(1, cap - eerste);
  return beste;
}

/** Best fit decreasing binnen één staaf: loop aflopend door de kandidaten en neem wat past. */
function vulBfd(lengte: number, kandidaten: ZaagStuk[], kerf: number): number[] {
  let rest = lengte + kerf;
  const uit: number[] = [];
  for (let i = 0; i < kandidaten.length; i++) {
    const m = (kandidaten[i]?.lengte ?? Infinity) + kerf;
    if (m <= rest + EPS) {
      uit.push(i);
      rest -= m;
    }
  }
  return uit;
}

function vul(methode: VulMethode, lengte: number, kandidaten: ZaagStuk[], kerf: number): number[] {
  return methode === "mbs" ? vulMbs(lengte, kandidaten, kerf) : vulBfd(lengte, kandidaten, kerf);
}

/** Maak één plan voor een materiaal met een vaste voorraadvolgorde. */
function planVasteVolgorde(
  stukken: ZaagStuk[],
  volgorde: ZaagVoorraad[],
  kerf: number,
  methode: VulMethode,
): Plan {
  const staten: Staat[] = volgorde.map((v) => ({ voorraad: v, resterend: v.aantal ?? Infinity }));
  let rest = stukken.slice();
  const staven: Plan["staven"] = [];
  while (rest.length > 0) {
    let geplaatst = false;
    for (const st of staten) {
      if (st.resterend <= 0) continue;
      const past = rest.filter((s) => s.lengte <= st.voorraad.lengte + EPS);
      if (past.length === 0) continue;
      const idx = vul(methode, st.voorraad.lengte, past, kerf);
      if (idx.length === 0) continue;
      const gekozen = new Set(idx.map((i) => past[i]?.id));
      staven.push({ voorraad: st.voorraad, stukken: past.filter((s) => gekozen.has(s.id)) });
      rest = rest.filter((s) => !gekozen.has(s.id));
      st.resterend--;
      geplaatst = true;
      break;
    }
    if (!geplaatst) break;
  }
  return { staven, nietGeplaatst: rest, naam: `${methode}/vast:${volgorde.map((v) => v.lengte).join(">")}` };
}

/** Maak één plan waarbij per staaf de voorraadmaat met de hoogste benutting wint. */
function planBesteVulling(stukken: ZaagStuk[], voorraad: ZaagVoorraad[], kerf: number, methode: VulMethode): Plan {
  const staten: Staat[] = voorraad.map((v) => ({ voorraad: v, resterend: v.aantal ?? Infinity }));
  let rest = stukken.slice();
  const staven: Plan["staven"] = [];
  while (rest.length > 0) {
    let beste: { st: Staat; stukken: ZaagStuk[]; score: number } | null = null;
    for (const st of staten) {
      if (st.resterend <= 0) continue;
      const past = rest.filter((s) => s.lengte <= st.voorraad.lengte + EPS);
      if (past.length === 0) continue;
      const idx = vul(methode, st.voorraad.lengte, past, kerf);
      if (idx.length === 0) continue;
      const gekozen = idx.map((i) => past[i]).filter((s): s is ZaagStuk => s !== undefined);
      const netto = gekozen.reduce((a, s) => a + s.lengte, 0);
      // Benutting; bij gelijke benutting de kortere staaf (minder kapitaal in reststukken).
      const score = netto / st.voorraad.lengte - st.voorraad.lengte * 1e-9;
      if (!beste || score > beste.score) beste = { st, stukken: gekozen, score };
    }
    if (!beste) break;
    const ids = new Set(beste.stukken.map((s) => s.id));
    staven.push({ voorraad: beste.st.voorraad, stukken: beste.stukken });
    rest = rest.filter((s) => !ids.has(s.id));
    beste.st.resterend--;
  }
  return { staven, nietGeplaatst: rest, naam: `${methode}/beste-vulling` };
}

/** Krimp elke staaf naar de kortste beschikbare maat waarin de inhoud past. */
function krimp(plan: Plan, voorraad: ZaagVoorraad[], kerf: number): void {
  const gebruikt = new Map<string, number>();
  for (const st of plan.staven) gebruikt.set(st.voorraad.id, (gebruikt.get(st.voorraad.id) ?? 0) + 1);
  const opLengte = voorraad.slice().sort((a, b) => a.lengte - b.lengte);
  for (const st of plan.staven) {
    const nodig = gebruikteLengte1d(st.stukken, kerf);
    for (const v of opLengte) {
      if (v.lengte >= st.voorraad.lengte - EPS) break;
      if (v.lengte + EPS < nodig) continue;
      const vrij = (v.aantal ?? Infinity) - (gebruikt.get(v.id) ?? 0);
      if (vrij <= 0) continue;
      gebruikt.set(st.voorraad.id, (gebruikt.get(st.voorraad.id) ?? 1) - 1);
      gebruikt.set(v.id, (gebruikt.get(v.id) ?? 0) + 1);
      st.voorraad = v;
      break;
    }
  }
}

/** Probeer de minst gevulde staven leeg te maken door hun stukken elders te schuiven (best fit). */
function wegwerkLegeStaven(plan: Plan, kerf: number): void {
  let verbeterd = true;
  while (verbeterd && plan.staven.length > 1) {
    verbeterd = false;
    const volgorde = plan.staven
      .map((st, i) => ({ i, rest: st.voorraad.lengte - gebruikteLengte1d(st.stukken, kerf) }))
      .sort((a, b) => b.rest - a.rest);
    for (const { i } of volgorde) {
      const bron = plan.staven[i];
      if (!bron) continue;
      const anderen = plan.staven.filter((_, j) => j !== i).map((st) => ({ st, stukken: st.stukken.slice() }));
      let alles = true;
      for (const stuk of bron.stukken.slice().sort((a, b) => b.lengte - a.lengte)) {
        let besteDoel: { stukken: ZaagStuk[]; rest: number } | null = null;
        for (const d of anderen) {
          const rest = d.st.voorraad.lengte - gebruikteLengte1d(d.stukken, kerf) - (d.stukken.length ? kerf : 0) - stuk.lengte;
          if (rest >= -EPS && (!besteDoel || rest < besteDoel.rest)) besteDoel = { stukken: d.stukken, rest };
        }
        if (!besteDoel) {
          alles = false;
          break;
        }
        besteDoel.stukken.push(stuk);
      }
      if (alles) {
        anderen.forEach((d) => {
          d.st.stukken = d.stukken.sort((a, b) => b.lengte - a.lengte);
        });
        plan.staven.splice(i, 1);
        verbeterd = true;
        break;
      }
    }
  }
}

function score(plan: Plan): [number, number, number] {
  return [plan.nietGeplaatst.length, plan.staven.reduce((a, s) => a + s.voorraad.lengte, 0), plan.staven.length];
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

/**
 * Herstarts met verstoorde volgorde: maximaal HERSTARTS, en bij grote staten
 * minder (HERSTART_BUDGET / aantal stukken, minimaal HERSTARTS_MIN). Begrensd
 * op werk en niet op kloktijd, zodat dezelfde invoer op elke machine hetzelfde
 * zaagplan geeft.
 */
const HERSTARTS = 40;
const HERSTARTS_MIN = 4;
const HERSTART_BUDGET = 4000;

export function aantalHerstarts(aantalStukken: number): number {
  return Math.max(HERSTARTS_MIN, Math.min(HERSTARTS, Math.floor(HERSTART_BUDGET / Math.max(1, aantalStukken))));
}

/** Deterministische pseudo-toevalsreeks (LCG, 32 bit) zodat herstarts herhaalbaar zijn. */
function reeks(zaad: number): () => number {
  let x = zaad >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

/**
 * Verstoorde aflopende volgorde: elke lengte krijgt een kleine toevalsfactor
 * voor het sorteren. MBS' kiest bij gelijke rest de eerste deelverzameling die
 * het tegenkomt; een andere volgorde geeft een ander, even vol, eerste
 * antwoord en daarmee een ander vervolg. De stukken zelf veranderen niet.
 */
function verstoord(gesorteerd: ZaagStuk[], volgende: () => number, sterkte: number): ZaagStuk[] {
  const sleutel = new Map<string, number>();
  for (const s of gesorteerd) sleutel.set(s.id, s.lengte * (1 + sterkte * volgende()));
  return gesorteerd.slice().sort((a, b) => (sleutel.get(b.id) ?? 0) - (sleutel.get(a.id) ?? 0));
}

function afwerk(plan: Plan, voorraad: ZaagVoorraad[], kerf: number): Plan {
  krimp(plan, voorraad, kerf);
  wegwerkLegeStaven(plan, kerf);
  krimp(plan, voorraad, kerf);
  return plan;
}

/** Alle strategieën voor één stukvolgorde. */
function strategieen(stukken: ZaagStuk[], voorraad: ZaagVoorraad[], kerf: number, methodes: VulMethode[]): Plan[] {
  const uit: Plan[] = [];
  for (const methode of methodes) {
    for (const volgorde of voorraadVolgordes(voorraad, (v) => v.lengte)) {
      uit.push(planVasteVolgorde(stukken, volgorde, kerf, methode));
    }
    if (voorraad.length > 1) uit.push(planBesteVulling(stukken, voorraad, kerf, methode));
  }
  return uit;
}

/**
 * Beste plan voor één materiaal: eerst alle strategieën op de aflopende
 * volgorde, daarna herstarts met verstoorde volgorde (vast zaad, dus
 * herhaalbaar) tot het aantal op is. Stopt eerder als de ondergrens voor het
 * aantal staven is gehaald.
 */
function pakMateriaal(stukken: ZaagStuk[], voorraad: ZaagVoorraad[], kerf: number, ondergrens: number | null): Plan {
  const gesorteerd = stukken.slice().sort((a, b) => b.lengte - a.lengte || a.id.localeCompare(b.id));
  let beste: Plan | null = null;
  const neem = (plan: Plan, herstart: number): void => {
    afwerk(plan, voorraad, kerf);
    if (!beste || beter(score(plan), score(beste))) {
      beste = herstart > 0 ? { ...plan, naam: `${plan.naam}/herstart:${herstart}` } : plan;
    }
  };
  for (const plan of strategieen(gesorteerd, voorraad, kerf, ["mbs", "bfd"])) neem(plan, 0);
  const klaar = (): boolean => {
    if (!beste) return false;
    const b: Plan = beste;
    return b.nietGeplaatst.length === 0 && ondergrens !== null && b.staven.length <= ondergrens;
  };
  const volgende = reeks(20261227);
  const herstarts = aantalHerstarts(gesorteerd.length);
  for (let r = 1; r <= herstarts && !klaar(); r++) {
    const sterkte = r <= herstarts / 2 ? 0.08 : 0.25;
    for (const plan of strategieen(verstoord(gesorteerd, volgende, sterkte), voorraad, kerf, ["mbs"])) neem(plan, r);
  }
  return beste ?? { staven: [], nietGeplaatst: gesorteerd, naam: "geen" };
}

/** Ondergrens voor het aantal staven; alleen bij één onbeperkte voorraadmaat per materiaal. */
function ondergrensMateriaal(stukken: ZaagStuk[], voorraad: ZaagVoorraad[], kerf: number): number | null {
  const lengtes = new Set(voorraad.map((v) => v.lengte));
  if (lengtes.size !== 1 || voorraad.some((v) => v.aantal !== null)) return null;
  const L = voorraad[0]?.lengte ?? 0;
  if (L <= 0 || stukken.length === 0) return 0;
  const som = stukken.reduce((a, s) => a + s.lengte + kerf, 0);
  return Math.ceil(som / (L + kerf) - EPS);
}

export function optimaliseer1d(invoer: ZaagInvoer): ZaagResultaat {
  const start = nu();
  const { kerf, maxDelen, overlap } = invoer.instellingen;
  const meldingen: string[] = [];
  const nietGeplaatst: ZaagNietGeplaatst[] = [];
  const staven: ZaagStaaf[] = [];
  const strategieen: string[] = [];

  const voorraadGeldig = invoer.voorraad.filter((v) => v.lengte > 0 && (v.aantal === null || v.aantal > 0));
  const voorraadPerMateriaal = groepeer(voorraadGeldig, (v) => materiaalSleutel(v.naam));
  const stukken = klapUit(
    invoer.onderdelen.filter((o) => o.lengte > 0 && o.aantal > 0),
    "1d",
  );
  const stukkenPerMateriaal = groepeer(stukken, (s) => materiaalSleutel(s.materiaal));

  let ondergrens: number | null = 0;
  let staafTeller = 0;

  for (const [sleutel, groep] of stukkenPerMateriaal) {
    const voorraad = voorraadPerMateriaal.get(sleutel);
    if (!voorraad || voorraad.length === 0) {
      for (const s of groep) nietGeplaatst.push({ stuk: s, reden: `geen voorraad met materiaal "${s.materiaal}"` });
      continue;
    }
    const maxLengte = Math.max(...voorraad.map((v) => v.lengte));
    const teZagen: ZaagStuk[] = [];
    let gesplitst = 0;
    for (const s of groep) {
      if (s.lengte <= maxLengte + EPS) {
        teZagen.push(s);
        continue;
      }
      const delen = splitsStuk(s, maxLengte, maxDelen, overlap);
      if (delen) {
        teZagen.push(...delen);
        gesplitst++;
      } else {
        nietGeplaatst.push({
          stuk: s,
          reden:
            maxDelen < 2
              ? `te lang (${s.lengte} > ${maxLengte} mm), splitsen staat uit`
              : `te lang (${s.lengte} mm), past niet in ${maxDelen} delen van ${maxLengte} mm`,
        });
      }
    }
    if (gesplitst > 0) {
      meldingen.push(
        `${gesplitst} onderdeel(en) van "${groep[0]?.materiaal}" gesplitst (langer dan ${maxLengte} mm${
          overlap > 0 ? `, overlap ${overlap} mm per verbinding` : ""
        })`,
      );
    }

    const og = ondergrensMateriaal(teZagen, voorraad, kerf);
    const plan = pakMateriaal(teZagen, voorraad, kerf, og);
    strategieen.push(`${groep[0]?.materiaal}: ${plan.naam}`);
    for (const s of plan.nietGeplaatst) {
      nietGeplaatst.push({ stuk: s, reden: `te weinig voorraad "${s.materiaal}"` });
    }
    if (plan.nietGeplaatst.length > 0) {
      meldingen.push(`te weinig voorraad "${groep[0]?.materiaal}": ${plan.nietGeplaatst.length} stuk(s) niet geplaatst`);
    }
    for (const st of plan.staven) {
      staafTeller++;
      const staaf: ZaagStaaf = {
        id: `staaf-${staafTeller}`,
        voorraadId: st.voorraad.id,
        naam: st.voorraad.naam,
        lengte: st.voorraad.lengte,
        breedte: 0,
        stukken: st.stukken
          .slice()
          .sort((a, b) => b.lengte - a.lengte || a.id.localeCompare(b.id))
          .map((s, i) => ({ ...s, nummer: i, x: 0, y: 0, gedraaid: false })),
      };
      herpositioneer1d(staaf, kerf);
      staven.push(staaf);
    }
    ondergrens = og === null || ondergrens === null ? null : ondergrens + og;
  }

  // Volgorde: per materiaal, best gevulde staaf eerst.
  staven.sort((a, b) => {
    if (a.naam !== b.naam) return a.naam.localeCompare(b.naam);
    const ra = a.lengte - gebruikteLengte1d(a.stukken, kerf);
    const rb = b.lengte - gebruikteLengte1d(b.stukken, kerf);
    return ra - rb || a.id.localeCompare(b.id);
  });
  hernummer(staven);

  const rekentijdMs = nu() - start;
  return {
    modus: "1d",
    instellingen: invoer.instellingen,
    staven,
    nietGeplaatst,
    samenvatting: bouwSamenvatting("1d", staven, nietGeplaatst, rekentijdMs, ondergrens),
    meldingen,
    strategie: strategieen.join("; "),
  };
}
