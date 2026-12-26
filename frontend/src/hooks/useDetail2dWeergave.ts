/** Weergave-instellingen van het 2D-tekenvlak, per gebruiker bewaard. */
import { useCallback, useEffect, useState } from "react";

import {
  herstelWeergave,
  WEERGAVE_SLEUTEL,
  WEERGAVE_STANDAARD,
  type Weergave,
} from "../lib/thermal2dWeergave";
import { getSetting, setSetting } from "../tauriStore";

export function useDetail2dWeergave() {
  const [weergave, setWeergaveState] = useState<Weergave>(WEERGAVE_STANDAARD);
  const [geladen, setGeladen] = useState(false);

  useEffect(() => {
    let actief = true;
    getSetting<unknown>(WEERGAVE_SLEUTEL, null).then((ruw) => {
      if (!actief) return;
      if (ruw !== null) setWeergaveState(herstelWeergave(ruw));
      setGeladen(true);
    });
    return () => {
      actief = false;
    };
  }, []);

  const setWeergave = useCallback((maak: (w: Weergave) => Weergave) => {
    setWeergaveState((w) => {
      const nieuw = maak(w);
      void setSetting(WEERGAVE_SLEUTEL, nieuw);
      return nieuw;
    });
  }, []);

  const herstel = useCallback(() => setWeergave(() => WEERGAVE_STANDAARD), [setWeergave]);

  return { weergave, setWeergave, herstel, geladen } as const;
}
