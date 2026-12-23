/**
 * Invoer van het 2D-detail (route `/detail-2d`). Losse tool buiten het project,
 * bewaard in localStorage zodat een getekend detail een refresh overleeft.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { type Detail, voorbeeldHoek } from "../lib/thermal2dModel";

interface Detail2dStore {
  detail: Detail;
  wijzig: (maak: (d: Detail) => Detail) => void;
}

export const useDetail2dStore = create<Detail2dStore>()(
  persist(
    (set) => ({
      detail: voorbeeldHoek(),
      wijzig: (maak) => set((s) => ({ detail: maak(s.detail) })),
    }),
    { name: "ohs-detail-2d" },
  ),
);
