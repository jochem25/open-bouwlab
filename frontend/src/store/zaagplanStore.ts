/**
 * Zaagplan — invoer en resultaat van de module, los van het project.
 *
 * Persisted in localStorage (`ohs-zaagplan`), zoals HWA en 2D-detail: een
 * zaagstaat invoeren is te veel werk om bij een refresh kwijt te raken. 1D en
 * 2D hebben elk hun eigen voorraad, onderdelen en instellingen; wisselen van
 * modus gooit niets weg. Het resultaat wordt ook bewaard (incl. handmatige
 * verschuivingen) en als "verouderd" gemarkeerd zodra de invoer wijzigt.
 * De geschiedenis voor ongedaan maken is niet persistent.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { optimaliseer } from "../lib/zaagplan";
import { STANDAARD_INSTELLINGEN, nieuwId } from "../lib/zaagplan/model";
import type {
  ZaagInstellingen,
  ZaagInvoer,
  ZaagModus,
  ZaagOnderdeel,
  ZaagResultaat,
  ZaagVoorraad,
} from "../types/zaagplan";

export interface ZaagModusState {
  voorraad: ZaagVoorraad[];
  onderdelen: ZaagOnderdeel[];
  instellingen: ZaagInstellingen;
  resultaat: ZaagResultaat | null;
  /** Invoer gewijzigd na de laatste berekening. */
  verouderd: boolean;
}

/** Opslagformaat van het JSON-bestand (Openen/Opslaan). */
export interface ZaagBestand {
  schema: "ohs-zaagplan";
  version: 1;
  naam: string;
  d1: ZaagModusState;
  d2: ZaagModusState;
}

function leeg(): ZaagModusState {
  return { voorraad: [], onderdelen: [], instellingen: { ...STANDAARD_INSTELLINGEN }, resultaat: null, verouderd: false };
}

/**
 * Voorbeeldstaten. Dit zijn VOORBEELDEN om de module te leren kennen, geen
 * handelsmaten als vaste waarheid; de gebruiker past ze aan of maakt ze leeg.
 */
export function voorbeeld(modus: ZaagModus): ZaagModusState {
  if (modus === "1d") {
    return {
      ...leeg(),
      voorraad: [
        { id: nieuwId("v"), naam: "KVH 38x140 (voorbeeld)", lengte: 5400, breedte: null, aantal: null },
        { id: nieuwId("v"), naam: "KVH 38x89 (voorbeeld)", lengte: 4200, breedte: null, aantal: 12 },
      ],
      onderdelen: [
        { id: nieuwId("o"), naam: "Stijl", lengte: 2540, breedte: null, aantal: 14, materiaal: "KVH 38x140 (voorbeeld)", nerf: false },
        { id: nieuwId("o"), naam: "Onder- en bovenregel", lengte: 3600, breedte: null, aantal: 6, materiaal: "KVH 38x140 (voorbeeld)", nerf: false },
        { id: nieuwId("o"), naam: "Raveel", lengte: 1180, breedte: null, aantal: 6, materiaal: "KVH 38x140 (voorbeeld)", nerf: false },
        { id: nieuwId("o"), naam: "Kalf", lengte: 1104, breedte: null, aantal: 6, materiaal: "KVH 38x89 (voorbeeld)", nerf: false },
        { id: nieuwId("o"), naam: "Klos", lengte: 362, breedte: null, aantal: 24, materiaal: "KVH 38x89 (voorbeeld)", nerf: false },
        { id: nieuwId("o"), naam: "Ligger (te lang, wordt gesplitst)", lengte: 7200, breedte: null, aantal: 1, materiaal: "KVH 38x140 (voorbeeld)", nerf: false },
      ],
      instellingen: { ...STANDAARD_INSTELLINGEN, kerf: 3, maxDelen: 2, overlap: 100 },
    };
  }
  return {
    ...leeg(),
    voorraad: [
      { id: nieuwId("v"), naam: "Multiplex 18 mm (voorbeeld)", lengte: 2440, breedte: 1220, aantal: 3 },
      { id: nieuwId("v"), naam: "MDF 12 mm (voorbeeld)", lengte: 2440, breedte: 1220, aantal: 2 },
    ],
    onderdelen: [
      { id: nieuwId("o"), naam: "Zijwand", lengte: 800, breedte: 400, aantal: 4, materiaal: "Multiplex 18 mm (voorbeeld)", nerf: true },
      { id: nieuwId("o"), naam: "Bodem", lengte: 760, breedte: 500, aantal: 1, materiaal: "Multiplex 18 mm (voorbeeld)", nerf: false },
      { id: nieuwId("o"), naam: "Bovenkant", lengte: 800, breedte: 520, aantal: 1, materiaal: "Multiplex 18 mm (voorbeeld)", nerf: true },
      { id: nieuwId("o"), naam: "Plank", lengte: 740, breedte: 380, aantal: 4, materiaal: "Multiplex 18 mm (voorbeeld)", nerf: false },
      { id: nieuwId("o"), naam: "Achterwand", lengte: 780, breedte: 600, aantal: 1, materiaal: "MDF 12 mm (voorbeeld)", nerf: false },
    ],
    instellingen: { ...STANDAARD_INSTELLINGEN, kerf: 3, nerfAan: true },
  };
}

interface ZaagplanStore {
  naam: string;
  d1: ZaagModusState;
  d2: ZaagModusState;
  /** Ongedaan-geschiedenis van resultaten per modus (niet persistent). */
  geschiedenis: Record<ZaagModus, ZaagResultaat[]>;

  zetNaam: (naam: string) => void;
  zetInstellingen: (modus: ZaagModus, partial: Partial<ZaagInstellingen>) => void;
  voegVoorraadToe: (modus: ZaagModus, v?: Partial<ZaagVoorraad>) => void;
  wijzigVoorraad: (modus: ZaagModus, id: string, partial: Partial<ZaagVoorraad>) => void;
  verwijderVoorraad: (modus: ZaagModus, id: string) => void;
  zetVoorraad: (modus: ZaagModus, voorraad: ZaagVoorraad[]) => void;
  voegOnderdeelToe: (modus: ZaagModus, o?: Partial<ZaagOnderdeel>) => void;
  wijzigOnderdeel: (modus: ZaagModus, id: string, partial: Partial<ZaagOnderdeel>) => void;
  verwijderOnderdeel: (modus: ZaagModus, id: string) => void;
  zetOnderdelen: (modus: ZaagModus, onderdelen: ZaagOnderdeel[]) => void;
  laadVoorbeeld: (modus: ZaagModus) => void;
  maakLeeg: (modus: ZaagModus) => void;
  bereken: (modus: ZaagModus) => ZaagResultaat;
  /** Vervang het resultaat (handmatig schuiven); het oude gaat in de geschiedenis. */
  zetResultaat: (modus: ZaagModus, resultaat: ZaagResultaat) => void;
  ongedaan: (modus: ZaagModus) => void;
  wisResultaat: (modus: ZaagModus) => void;
  naarBestand: () => ZaagBestand;
  uitBestand: (b: ZaagBestand) => void;
}

const MAX_GESCHIEDENIS = 50;

function invoer(modus: ZaagModus, s: ZaagModusState): ZaagInvoer {
  return { modus, voorraad: s.voorraad, onderdelen: s.onderdelen, instellingen: s.instellingen };
}

export const useZaagplanStore = create<ZaagplanStore>()(
  persist(
    (set, get) => {
      const wijzigState = (modus: ZaagModus, maak: (s: ZaagModusState) => Partial<ZaagModusState>, veroudert = true) =>
        set((st) => {
          const huidig = st[modus === "1d" ? "d1" : "d2"];
          const nieuw = { ...huidig, ...maak(huidig), ...(veroudert && huidig.resultaat ? { verouderd: true } : {}) };
          return modus === "1d" ? { d1: nieuw } : { d2: nieuw };
        });
      const huidig = (modus: ZaagModus) => get()[modus === "1d" ? "d1" : "d2"];

      return {
        naam: "",
        d1: voorbeeld("1d"),
        d2: voorbeeld("2d"),
        geschiedenis: { "1d": [], "2d": [] },

        zetNaam: (naam) => set({ naam }),
        zetInstellingen: (modus, partial) => wijzigState(modus, (s) => ({ instellingen: { ...s.instellingen, ...partial } })),

        voegVoorraadToe: (modus, v) =>
          wijzigState(modus, (s) => ({
            voorraad: [
              ...s.voorraad,
              { id: nieuwId("v"), naam: v?.naam ?? s.voorraad[s.voorraad.length - 1]?.naam ?? "", lengte: v?.lengte ?? 0, breedte: modus === "2d" ? (v?.breedte ?? 0) : null, aantal: v?.aantal ?? null },
            ],
          })),
        wijzigVoorraad: (modus, id, partial) =>
          wijzigState(modus, (s) => ({ voorraad: s.voorraad.map((v) => (v.id === id ? { ...v, ...partial } : v)) })),
        verwijderVoorraad: (modus, id) => wijzigState(modus, (s) => ({ voorraad: s.voorraad.filter((v) => v.id !== id) })),
        zetVoorraad: (modus, voorraad) => wijzigState(modus, () => ({ voorraad })),

        voegOnderdeelToe: (modus, o) =>
          wijzigState(modus, (s) => ({
            onderdelen: [
              ...s.onderdelen,
              {
                id: nieuwId("o"),
                naam: o?.naam ?? "",
                lengte: o?.lengte ?? 0,
                breedte: modus === "2d" ? (o?.breedte ?? 0) : null,
                aantal: o?.aantal ?? 1,
                materiaal: o?.materiaal ?? s.onderdelen[s.onderdelen.length - 1]?.materiaal ?? s.voorraad[0]?.naam ?? "",
                nerf: o?.nerf ?? false,
              },
            ],
          })),
        wijzigOnderdeel: (modus, id, partial) =>
          wijzigState(modus, (s) => ({ onderdelen: s.onderdelen.map((o) => (o.id === id ? { ...o, ...partial } : o)) })),
        verwijderOnderdeel: (modus, id) => wijzigState(modus, (s) => ({ onderdelen: s.onderdelen.filter((o) => o.id !== id) })),
        zetOnderdelen: (modus, onderdelen) => wijzigState(modus, () => ({ onderdelen })),

        laadVoorbeeld: (modus) => wijzigState(modus, () => voorbeeld(modus), false),
        maakLeeg: (modus) => wijzigState(modus, (s) => ({ ...leeg(), instellingen: s.instellingen }), false),

        bereken: (modus) => {
          const s = huidig(modus);
          const resultaat = optimaliseer(invoer(modus, s));
          set((st) => ({ geschiedenis: { ...st.geschiedenis, [modus]: [] } }));
          wijzigState(modus, () => ({ resultaat, verouderd: false }), false);
          return resultaat;
        },
        zetResultaat: (modus, resultaat) => {
          const oud = huidig(modus).resultaat;
          set((st) => ({
            geschiedenis: {
              ...st.geschiedenis,
              [modus]: oud ? [...st.geschiedenis[modus].slice(-MAX_GESCHIEDENIS + 1), oud] : st.geschiedenis[modus],
            },
          }));
          wijzigState(modus, () => ({ resultaat }), false);
        },
        ongedaan: (modus) => {
          const lijst = get().geschiedenis[modus];
          const vorige = lijst[lijst.length - 1];
          if (!vorige) return;
          set((st) => ({ geschiedenis: { ...st.geschiedenis, [modus]: st.geschiedenis[modus].slice(0, -1) } }));
          wijzigState(modus, () => ({ resultaat: vorige }), false);
        },
        wisResultaat: (modus) => wijzigState(modus, () => ({ resultaat: null, verouderd: false }), false),

        naarBestand: () => {
          const st = get();
          return { schema: "ohs-zaagplan", version: 1, naam: st.naam, d1: { ...st.d1 }, d2: { ...st.d2 } };
        },
        uitBestand: (b) =>
          set({
            naam: b.naam ?? "",
            d1: { ...leeg(), ...b.d1, instellingen: { ...STANDAARD_INSTELLINGEN, ...b.d1?.instellingen } },
            d2: { ...leeg(), ...b.d2, instellingen: { ...STANDAARD_INSTELLINGEN, ...b.d2?.instellingen } },
            geschiedenis: { "1d": [], "2d": [] },
          }),
      };
    },
    {
      name: "ohs-zaagplan",
      version: 1,
      partialize: (s) => ({ naam: s.naam, d1: s.d1, d2: s.d2 }),
    },
  ),
);

/** Controleer en normaliseer een geopend JSON-bestand; gooit bij een ander formaat. */
export function leesZaagBestand(tekst: string): ZaagBestand {
  const data = JSON.parse(tekst) as Partial<ZaagBestand>;
  if (data.schema !== "ohs-zaagplan") throw new Error("Dit is geen zaagplanbestand (schema ohs-zaagplan ontbreekt).");
  if (data.version !== 1) throw new Error(`Onbekende versie ${String(data.version)} van het zaagplanbestand.`);
  const getal = (v: unknown): number | null => {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string" && v.trim() !== "") {
      const n = Number(v.replace(",", "."));
      return Number.isFinite(n) ? n : null;
    }
    return null;
  };
  const alsTekst = (v: unknown): string => (typeof v === "string" ? v : "");
  const rij = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
  const modusState = (m: unknown, modus: ZaagModus): ZaagModusState => {
    const s = rij(m) ?? {};
    const voorraad: ZaagVoorraad[] = [];
    for (const x of Array.isArray(s.voorraad) ? s.voorraad : []) {
      const r = rij(x);
      const lengte = r ? getal(r.lengte) : null;
      if (!r || lengte === null || lengte <= 0) continue;
      const aantal = r.aantal === null || r.aantal === undefined || r.aantal === "" ? null : getal(r.aantal);
      voorraad.push({
        id: alsTekst(r.id) || nieuwId("v"),
        naam: alsTekst(r.naam),
        lengte,
        breedte: modus === "2d" ? getal(r.breedte) : null,
        aantal: aantal === null ? null : Math.max(0, Math.floor(aantal)),
      });
    }
    const onderdelen: ZaagOnderdeel[] = [];
    for (const x of Array.isArray(s.onderdelen) ? s.onderdelen : []) {
      const r = rij(x);
      const lengte = r ? getal(r.lengte) : null;
      if (!r || lengte === null || lengte <= 0) continue;
      onderdelen.push({
        id: alsTekst(r.id) || nieuwId("o"),
        naam: alsTekst(r.naam),
        lengte,
        breedte: modus === "2d" ? getal(r.breedte) : null,
        aantal: Math.max(1, Math.floor(getal(r.aantal) ?? 1)),
        materiaal: alsTekst(r.materiaal),
        nerf: Boolean(r.nerf),
      });
    }
    const inst = rij(s.instellingen) ?? {};
    const instellingen: ZaagInstellingen = {
      kerf: Math.max(0, getal(inst.kerf) ?? STANDAARD_INSTELLINGEN.kerf),
      maxDelen: Math.max(1, Math.floor(getal(inst.maxDelen) ?? STANDAARD_INSTELLINGEN.maxDelen)),
      overlap: Math.max(0, getal(inst.overlap) ?? STANDAARD_INSTELLINGEN.overlap),
      nerfAan: typeof inst.nerfAan === "boolean" ? inst.nerfAan : STANDAARD_INSTELLINGEN.nerfAan,
    };
    const res = rij(s.resultaat);
    const resultaatGeldig =
      res !== null && res.modus === modus && Array.isArray(res.staven) && Array.isArray(res.nietGeplaatst) && rij(res.samenvatting) !== null && rij(res.instellingen) !== null;
    return {
      voorraad,
      onderdelen,
      instellingen,
      resultaat: resultaatGeldig ? (res as unknown as ZaagResultaat) : null,
      verouderd: Boolean(s.verouderd) || (res !== null && !resultaatGeldig),
    };
  };
  return { schema: "ohs-zaagplan", version: 1, naam: typeof data.naam === "string" ? data.naam : "", d1: modusState(data.d1, "1d"), d2: modusState(data.d2, "2d") };
}
