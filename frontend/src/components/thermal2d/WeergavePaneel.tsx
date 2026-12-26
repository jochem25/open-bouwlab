/** Paneel met weergave-instellingen van het 2D-tekenvlak (blijft open, geen modaal venster). */
import { useTranslation } from "react-i18next";

import {
  KLEURSCHALEN,
  kleurCssVan,
  type Lijn,
  type Weergave,
} from "../../lib/thermal2dWeergave";
import { Button } from "../ui/Button";

interface Props {
  weergave: Weergave;
  setWeergave: (maak: (w: Weergave) => Weergave) => void;
  herstel: () => void;
}

const LIJNEN: { sleutel: string; haal: (w: Weergave) => Lijn; zet: (w: Weergave, l: Lijn) => Weergave }[] = [
  { sleutel: "materiaalgrens", haal: (w) => w.materiaalgrens, zet: (w, l) => ({ ...w, materiaalgrens: l }) },
  { sleutel: "isotherm", haal: (w) => w.isotherm, zet: (w, l) => ({ ...w, isotherm: l }) },
  { sleutel: "randBinnen", haal: (w) => w.rand.binnen, zet: (w, l) => ({ ...w, rand: { ...w.rand, binnen: l } }) },
  { sleutel: "randBuiten", haal: (w) => w.rand.buiten, zet: (w, l) => ({ ...w, rand: { ...w.rand, buiten: l } }) },
  { sleutel: "randAdiabatisch", haal: (w) => w.rand.adiabatisch, zet: (w, l) => ({ ...w, rand: { ...w.rand, adiabatisch: l } }) },
];

const TOON: (keyof Weergave["toon"])[] = [
  "kleurenkaart",
  "isothermen",
  "isothermLabels",
  "materiaalLabels",
  "randLabels",
  "koudstePunt",
  "assen",
];

export function WeergavePaneel({ weergave, setWeergave, herstel }: Props) {
  const { t } = useTranslation();
  const invoer = "rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-1 py-0.5 text-on-surface";
  return (
    <div
      className="mb-3 grid grid-cols-1 gap-4 rounded-md border border-[var(--oaec-border)] bg-[var(--oaec-bg-lighter)] p-3 text-xs text-on-surface-secondary md:grid-cols-3"
      data-testid="weergave-paneel"
    >
      <div>
        <p className="mb-1 font-medium text-on-surface">{t("detail2d.weergave.lijnen")}</p>
        <table className="w-full">
          <tbody>
            {LIJNEN.map(({ sleutel, haal, zet }) => {
              const l = haal(weergave);
              return (
                <tr key={sleutel}>
                  <td className="py-0.5 pr-2">{t(`detail2d.weergave.${sleutel}`)}</td>
                  <td className="py-0.5 pr-2">
                    <input
                      type="color"
                      aria-label={`${t(`detail2d.weergave.${sleutel}`)} ${t("detail2d.weergave.kleur")}`}
                      value={l.kleur}
                      onChange={(e) => setWeergave((w) => zet(w, { ...haal(w), kleur: e.target.value }))}
                      className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
                    />
                  </td>
                  <td className="py-0.5">
                    <input
                      type="number"
                      aria-label={`${t(`detail2d.weergave.${sleutel}`)} ${t("detail2d.weergave.dikte")}`}
                      min={0}
                      max={20}
                      step={0.5}
                      value={l.dikte}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0 && v <= 20) setWeergave((w) => zet(w, { ...haal(w), dikte: v }));
                      }}
                      className={`${invoer} w-16 tabular-nums`}
                    />{" "}
                    px
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div>
        <p className="mb-1 font-medium text-on-surface">{t("detail2d.weergave.kleurschaal")}</p>
        <div className="space-y-1">
          {KLEURSCHALEN.map((naam) => (
            <label key={naam} className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="detail2d-kleurschaal"
                checked={weergave.kleurschaal === naam}
                onChange={() => setWeergave((w) => ({ ...w, kleurschaal: naam }))}
              />
              <span
                className="h-3 w-20 rounded-sm border border-[var(--oaec-border)]"
                style={{
                  background: `linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map((f) => kleurCssVan(naam, f)).join(",")})`,
                }}
              />
              {t(`detail2d.weergave.schaal.${naam}`)}
            </label>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-1 font-medium text-on-surface">{t("detail2d.weergave.toon")}</p>
        <div className="grid grid-cols-1 gap-1">
          {TOON.map((k) => (
            <label key={k} className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={weergave.toon[k]}
                onChange={(e) => setWeergave((w) => ({ ...w, toon: { ...w.toon, [k]: e.target.checked } }))}
              />
              {t(`detail2d.weergave.toonOptie.${k}`)}
            </label>
          ))}
        </div>
        <Button className="mt-3" variant="secondary" size="sm" onClick={herstel}>
          {t("detail2d.weergave.standaard")}
        </Button>
        <p className="mt-2 text-on-surface-muted">{t("detail2d.weergave.uitleg")}</p>
      </div>
    </div>
  );
}
