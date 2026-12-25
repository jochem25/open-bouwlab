/**
 * Invoer van het 2D-detail (route `/detail-2d`). Losse tool buiten het project,
 * bewaard in localStorage zodat een getekend detail een refresh overleeft.
 * `bezig` en `verzoek` zijn de gedeelde status van de ene bereken-actie (knop
 * op de pagina en in het lint) en worden niet bewaard.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { type Detail, voorbeeldHoek } from "../lib/thermal2dModel";

interface Detail2dStore {
  detail: Detail;
  wijzig: (maak: (d: Detail) => Detail) => void;
  /** Er loopt een berekening. */
  bezig: boolean;
  zetBezig: (bezig: boolean) => void;
  /** Telt op bij elke vraag om te rekenen; de pagina reageert erop. */
  verzoek: number;
  vraagBerekening: () => void;
}

export const useDetail2dStore = create<Detail2dStore>()(
  persist(
    (set) => ({
      detail: voorbeeldHoek(),
      wijzig: (maak) => set((s) => ({ detail: maak(s.detail) })),
      bezig: false,
      zetBezig: (bezig) => set({ bezig }),
      verzoek: 0,
      vraagBerekening: () => set((s) => ({ verzoek: s.verzoek + 1 })),
    }),
    { name: "ohs-detail-2d", partialize: (s) => ({ detail: s.detail }) },
  ),
);
