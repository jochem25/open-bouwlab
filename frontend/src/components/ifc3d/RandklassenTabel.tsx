/** Randklassen uit de kern (binnen wand/vloer/plafond, buiten wand/boven/onder): rol, Rs en gevonden oppervlak. */
import { useTranslation } from "react-i18next";

import type { Ifc3dStand, RandRol } from "../../lib/ifc3d/ifc3dModel";
import { RAND_KLASSEN, type RandKlasse } from "../../types/ifc3d";
import type { T3dUitvoer } from "../../types/thermal3d";
import { Table, Td, Th } from "../ui/Table";

const ROLLEN: RandRol[] = ["binnen", "buiten", "adiabatisch"];

export function RandklassenTabel({
  stand,
  wijzig,
  vlakkenPerKlasse,
  uitvoer,
}: {
  stand: Ifc3dStand;
  wijzig: (maak: (s: Ifc3dStand) => Ifc3dStand) => void;
  vlakkenPerKlasse: number[] | null;
  uitvoer: T3dUitvoer | null;
}) {
  const { t } = useTranslation();
  const zet = (k: RandKlasse, deel: Partial<Ifc3dStand["randklassen"][RandKlasse]>) =>
    wijzig((s) => ({ ...s, randklassen: { ...s.randklassen, [k]: { ...s.randklassen[k], ...deel } } }));
  return (
    <Table>
      <thead>
        <tr>
          <Th>{t("detail3dIfc.randen.klasse")}</Th>
          <Th>{t("detail3dIfc.randen.rol")}</Th>
          <Th>Rs [m²·K/W]</Th>
          <Th>{t("detail3dIfc.randen.vlakjes")}</Th>
          <Th>A [m²]</Th>
          <Th>Φ [W]</Th>
        </tr>
      </thead>
      <tbody>
        {RAND_KLASSEN.map((k, i) => {
          const r = stand.randklassen[k];
          const res = uitvoer?.randen.find((x) => x.naam === k) ?? null;
          return (
            <tr key={k} data-testid={`rand-${k}`}>
              <Td>{t(`detail3dIfc.randen.${k}`)}</Td>
              <Td>
                <select
                  className="h-8 rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 text-xs text-on-surface"
                  value={r.rol}
                  aria-label={t("detail3dIfc.randen.rol")}
                  onChange={(e) => zet(k, { rol: e.target.value as RandRol })}
                >
                  {ROLLEN.map((rol) => (
                    <option key={rol} value={rol}>
                      {t(`detail3dIfc.rol.${rol}`)}
                    </option>
                  ))}
                </select>
              </Td>
              <Td>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="10"
                  disabled={r.rol === "adiabatisch"}
                  className="h-8 w-20 rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 text-xs tabular-nums text-on-surface disabled:opacity-40"
                  value={r.rs}
                  aria-label="Rs"
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 0 && v <= 10) zet(k, { rs: v });
                  }}
                />
              </Td>
              <Td>
                <span className="tabular-nums text-xs">{vlakkenPerKlasse ? vlakkenPerKlasse[i]?.toLocaleString("nl-NL") : "–"}</span>
              </Td>
              <Td>
                <span className="tabular-nums text-xs">{res ? res.oppervlak.toFixed(3) : "–"}</span>
              </Td>
              <Td>
                <span className="tabular-nums text-xs">{res ? res.warmtestroom.toFixed(2) : "–"}</span>
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
