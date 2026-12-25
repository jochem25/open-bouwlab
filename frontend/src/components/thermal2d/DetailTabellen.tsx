/** Invoertabellen van het 2D-detail: rechthoeken, randen en 1D-delen. */
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { getMaterialById, MATERIAL_CATEGORY_VISUALS } from "../../lib/materialsDatabase";
import {
  type Detail,
  type DetailDeel,
  type DetailRand,
  type DetailRechthoek,
  nieuwId,
  rekenLambda,
  ruimRandenOp,
  uVanSnede,
} from "../../lib/thermal2dModel";
import { MaterialPicker } from "../construction/MaterialPicker";
import { Button } from "../ui/Button";
import { NumberInputBare } from "../ui/NumberInputBare";

interface TabelProps {
  detail: Detail;
  wijzig: (maak: (d: Detail) => Detail) => void;
}

const veldKlasse =
  "w-20 rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 py-1 text-right text-sm tabular-nums text-on-surface focus:border-primary focus:outline-none";

function Getal({
  waarde,
  label,
  min = -Infinity,
  leegMag = false,
  placeholder,
  onWijzig,
}: {
  waarde: number | null;
  label: string;
  /** Waarden kleiner dan dit worden genegeerd. */
  min?: number;
  leegMag?: boolean;
  placeholder?: string;
  onWijzig: (v: number | null) => void;
}) {
  return (
    <NumberInputBare
      value={waarde}
      aria-label={label}
      placeholder={placeholder}
      className={veldKlasse}
      onCommit={(tekst) => {
        if (tekst === "") {
          if (leegMag) onWijzig(null);
          return;
        }
        const v = Number(tekst);
        if (Number.isFinite(v) && v >= min) onWijzig(v);
      }}
    />
  );
}

function Tabel({ koppen, children }: { koppen: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-xs text-on-surface-muted">
            {koppen.map((k, i) => (
              <th key={i} className="px-1 pb-1 font-medium">
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Verwijder({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <Button variant="secondary" size="sm" onClick={onClick}>
      {t("detail2d.verwijder")}
    </Button>
  );
}

export function RechthoekenTabel({
  detail,
  wijzig,
  gekozen,
  onKies,
}: TabelProps & { gekozen: string | null; onKies: (id: string | null) => void }) {
  const { t } = useTranslation();
  const [kiezer, setKiezer] = useState<{ id: string; rect: DOMRect } | null>(null);
  const zet = (id: string, deel: Partial<DetailRechthoek>) =>
    wijzig((d) =>
      ruimRandenOp({
        ...d,
        rechthoeken: d.rechthoeken.map((r) => (r.id === id ? { ...r, ...deel } : r)),
      }),
    );

  return (
    <>
      <Tabel
        koppen={["#", t("detail2d.materiaal"), "x [mm]", "y [mm]", t("detail2d.breedte"), t("detail2d.hoogte"), "λ [W/(m·K)]", ""]}
      >
        {detail.rechthoeken.map((r, i) => {
          const m = getMaterialById(r.materiaalId);
          const lambda = rekenLambda({ ...r, lambdaEigen: null });
          return (
            <tr
              key={r.id}
              className={r.id === gekozen ? "bg-[var(--oaec-hover)]" : ""}
              onClick={() => onKies(r.id)}
            >
              <td className="px-1 py-1 tabular-nums text-on-surface-muted">{i + 1}</td>
              <td className="px-1 py-1">
                <button
                  type="button"
                  className="flex items-center gap-2 text-left text-on-surface hover:underline"
                  onClick={(e) => setKiezer({ id: r.id, rect: e.currentTarget.getBoundingClientRect() })}
                >
                  <span
                    className="h-4 w-4 shrink-0 rounded-sm border border-black/20"
                    style={{ background: m && MATERIAL_CATEGORY_VISUALS[m.category].color }}
                  />
                  {r.naam ?? m?.name ?? t("detail2d.onbekend")}
                </button>
              </td>
              <td className="px-1 py-1">
                <Getal label="x" waarde={r.x} onWijzig={(v) => zet(r.id, { x: v! })} />
              </td>
              <td className="px-1 py-1">
                <Getal label="y" waarde={r.y} onWijzig={(v) => zet(r.id, { y: v! })} />
              </td>
              <td className="px-1 py-1">
                <Getal label={t("detail2d.breedte")} min={0.1} waarde={r.b} onWijzig={(v) => zet(r.id, { b: v! })} />
              </td>
              <td className="px-1 py-1">
                <Getal label={t("detail2d.hoogte")} min={0.1} waarde={r.h} onWijzig={(v) => zet(r.id, { h: v! })} />
              </td>
              <td className="px-1 py-1">
                <Getal
                  label="lambda"
                  min={0.0001}
                  leegMag
                  waarde={r.lambdaEigen}
                  placeholder={lambda === null ? "?" : String(Number(lambda.toPrecision(3)))}
                  onWijzig={(v) => zet(r.id, { lambdaEigen: v })}
                />
              </td>
              <td className="px-1 py-1 text-right">
                <Verwijder
                  onClick={() =>
                    wijzig((d) =>
                      ruimRandenOp({ ...d, rechthoeken: d.rechthoeken.filter((k) => k.id !== r.id) }),
                    )
                  }
                />
              </td>
            </tr>
          );
        })}
      </Tabel>
      <p className="mt-2 text-xs text-on-surface-muted">{t("detail2d.rechthoekenUitleg")}</p>
      {kiezer && (
        <MaterialPicker
          anchorRect={kiezer.rect}
          onClose={() => setKiezer(null)}
          onSelect={(m) => {
            zet(kiezer.id, { materiaalId: m.id, lambdaEigen: null, naam: undefined });
            setKiezer(null);
          }}
        />
      )}
    </>
  );
}

export function RandenTabel({ detail, wijzig }: TabelProps) {
  const { t } = useTranslation();
  const zet = (id: string, deel: Partial<DetailRand>) =>
    wijzig((d) => ({ ...d, randen: d.randen.map((r) => (r.id === id ? { ...r, ...deel } : r)) }));
  return (
    <>
      <Tabel koppen={[t("detail2d.rand"), "x1", "y1", "x2", "y2", "Rs [m²·K/W]", ""]}>
        {detail.randen.map((r, i) => (
          <tr key={r.id}>
            <td className="px-1 py-1 text-on-surface">
              {t(`detail2d.soort.${r.soort}`)} {i + 1}
            </td>
            {(["x1", "y1", "x2", "y2"] as const).map((k) => (
              <td key={k} className="px-1 py-1">
                <Getal label={k} waarde={r[k]} onWijzig={(v) => zet(r.id, { [k]: v! })} />
              </td>
            ))}
            <td className="px-1 py-1">
              <Getal label="Rs" min={0} waarde={r.rs} onWijzig={(v) => zet(r.id, { rs: v! })} />
            </td>
            <td className="px-1 py-1 text-right">
              <Verwijder
                onClick={() => wijzig((d) => ({ ...d, randen: d.randen.filter((k) => k.id !== r.id) }))}
              />
            </td>
          </tr>
        ))}
      </Tabel>
      <p className="mt-2 text-xs text-on-surface-muted">{t("detail2d.randenUitleg")}</p>
    </>
  );
}

export function DelenTabel({ detail, wijzig }: TabelProps) {
  const { t } = useTranslation();
  const [richting, setRichting] = useState<"horizontaal" | "verticaal">("horizontaal");
  const [plaats, setPlaats] = useState(0);
  const u = uVanSnede(detail, richting, plaats);
  const zet = (id: string, deel: Partial<DetailDeel>) =>
    wijzig((d) => ({ ...d, delen: d.delen.map((r) => (r.id === id ? { ...r, ...deel } : r)) }));
  const voegToe = (waarde: number) =>
    wijzig((d) => ({
      ...d,
      delen: [
        ...d.delen,
        { id: nieuwId(), naam: `${t("detail2d.deel")} ${d.delen.length + 1}`, u: waarde, lengte: 1000 },
      ],
    }));

  return (
    <>
      <Tabel koppen={[t("detail2d.naam"), "U [W/(m²·K)]", t("detail2d.lengte"), ""]}>
        {detail.delen.map((r) => (
          <tr key={r.id}>
            <td className="px-1 py-1">
              <input
                aria-label={t("detail2d.naam")}
                className={`${veldKlasse} !w-40 !text-left`}
                value={r.naam}
                onChange={(e) => zet(r.id, { naam: e.target.value })}
              />
            </td>
            <td className="px-1 py-1">
              <Getal
                label="U"
                min={0}
                waarde={Number(r.u.toFixed(4))}
                onWijzig={(v) => zet(r.id, { u: v! })}
              />
            </td>
            <td className="px-1 py-1">
              <Getal label={t("detail2d.lengte")} min={0} waarde={r.lengte} onWijzig={(v) => zet(r.id, { lengte: v! })} />
            </td>
            <td className="px-1 py-1 text-right">
              <Verwijder
                onClick={() => wijzig((d) => ({ ...d, delen: d.delen.filter((k) => k.id !== r.id) }))}
              />
            </td>
          </tr>
        ))}
      </Tabel>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-on-surface-secondary">
        <span>{t("detail2d.snede")}</span>
        <select
          aria-label={t("detail2d.snede")}
          className={`${veldKlasse} !w-32 !text-left`}
          value={richting}
          onChange={(e) => setRichting(e.target.value as typeof richting)}
        >
          <option value="horizontaal">{t("detail2d.horizontaal")}</option>
          <option value="verticaal">{t("detail2d.verticaal")}</option>
        </select>
        <span>{richting === "horizontaal" ? "y =" : "x ="}</span>
        <Getal label={t("detail2d.plaats")} waarde={plaats} onWijzig={(v) => setPlaats(v!)} />
        <span className="tabular-nums">
          {u === null ? t("detail2d.geenSnede") : `U = ${u.toFixed(3)}`}
        </span>
        <Button variant="secondary" size="sm" disabled={u === null} onClick={() => u !== null && voegToe(u)}>
          {t("detail2d.snedeToevoegen")}
        </Button>
        <Button variant="secondary" size="sm" onClick={() => voegToe(0)}>
          {t("detail2d.deelToevoegen")}
        </Button>
      </div>
      <p className="mt-2 text-xs text-on-surface-muted">{t("detail2d.delenUitleg")}</p>
    </>
  );
}
