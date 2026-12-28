/**
 * Invoer van het 3D-detail (route `/detail-3d`). Losse tool buiten het project,
 * bewaard in localStorage zodat een ingevoerd detail een refresh overleeft.
 * `bezig` en `verzoek` zijn de gedeelde status van de ene bereken-actie (knop
 * op de pagina en in het lint) en worden niet bewaard.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { type Detail3d, herstelDetail3d, voorbeeldHoekMetDak } from "../lib/thermal3dModel";

interface Detail3dStore {
  detail: Detail3d;
  wijzig: (maak: (d: Detail3d) => Detail3d) => void;
  bezig: boolean;
  zetBezig: (bezig: boolean) => void;
  /** Telt op bij elke vraag om te rekenen; de pagina reageert erop. */
  verzoek: number;
  vraagBerekening: () => void;
}

export const useDetail3dStore = create<Detail3dStore>()(
  persist(
    (set) => ({
      detail: voorbeeldHoekMetDak(),
      wijzig: (maak) => set((s) => ({ detail: maak(s.detail) })),
      bezig: false,
      zetBezig: (bezig) => set({ bezig }),
      verzoek: 0,
      vraagBerekening: () => set((s) => ({ verzoek: s.verzoek + 1 })),
    }),
    {
      name: "ohs-detail-3d",
      partialize: (s) => ({ detail: s.detail }),
      // Een oudere of beschadigde opgeslagen versie mag het scherm niet breken.
      merge: (bewaard, huidig) => {
        const d = (bewaard as { detail?: unknown } | undefined)?.detail;
        const detail = herstelDetail3d(d);
        return { ...huidig, detail: detail ?? huidig.detail };
      },
    },
  ),
);
