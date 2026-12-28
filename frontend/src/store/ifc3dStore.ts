/**
 * Scherminstellingen van "3D-detail uit IFC" (route `/detail-3d-ifc`), bewaard
 * in localStorage: punt, kubus, drempels, randklassen en de materiaalkeuzes per
 * IFC-materiaalnaam (zodat een volgend model met dezelfde namen meteen rekent).
 * Het model zelf (bytes, meshes) wordt niet bewaard.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { herstelIfc3d, type Ifc3dStand, leegIfc3d } from "../lib/ifc3d/ifc3dModel";

/** Keuze van de gebruiker voor een IFC-materiaalnaam. */
export interface MateriaalKeuze {
  /** Materiaal uit de database, of null bij een eigen lambda. */
  materiaalId: string | null;
  lambda: number;
}

interface Ifc3dStore {
  stand: Ifc3dStand;
  wijzig: (maak: (s: Ifc3dStand) => Ifc3dStand) => void;
  materiaalKeuzes: Record<string, MateriaalKeuze>;
  kiesMateriaal: (ifcNaam: string, keuze: MateriaalKeuze | null) => void;
  /** Erkende waarschuwingen (code + element), per sessie. */
  erkend: string[];
  erken: (sleutel: string) => void;
  wisErkend: () => void;
}

export const useIfc3dStore = create<Ifc3dStore>()(
  persist(
    (set) => ({
      stand: leegIfc3d(),
      wijzig: (maak) => set((s) => ({ stand: maak(s.stand) })),
      materiaalKeuzes: {},
      kiesMateriaal: (ifcNaam, keuze) =>
        set((s) => {
          const keuzes = { ...s.materiaalKeuzes };
          if (keuze) keuzes[ifcNaam] = keuze;
          else delete keuzes[ifcNaam];
          return { materiaalKeuzes: keuzes };
        }),
      erkend: [],
      erken: (sleutel) => set((s) => ({ erkend: s.erkend.includes(sleutel) ? s.erkend : [...s.erkend, sleutel] })),
      wisErkend: () => set({ erkend: [] }),
    }),
    {
      name: "ohs-detail-3d-ifc",
      partialize: (s) => ({ stand: s.stand, materiaalKeuzes: s.materiaalKeuzes }),
      merge: (bewaard, huidig) => {
        const b = bewaard as { stand?: unknown; materiaalKeuzes?: unknown } | undefined;
        const stand = herstelIfc3d(b?.stand) ?? huidig.stand;
        const keuzes: Record<string, MateriaalKeuze> = {};
        if (b?.materiaalKeuzes && typeof b.materiaalKeuzes === "object") {
          for (const [naam, k] of Object.entries(b.materiaalKeuzes as Record<string, Partial<MateriaalKeuze>>)) {
            if (typeof k?.lambda === "number" && Number.isFinite(k.lambda) && k.lambda > 0) {
              keuzes[naam] = { materiaalId: typeof k.materiaalId === "string" ? k.materiaalId : null, lambda: k.lambda };
            }
          }
        }
        return { ...huidig, stand, materiaalKeuzes: keuzes };
      },
    },
  ),
);
