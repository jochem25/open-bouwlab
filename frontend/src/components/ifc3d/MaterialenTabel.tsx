/** IFC-materialen in de kubus met de gebruikte λ en de keuze uit de materialendatabase of een eigen λ. */
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { materiaalHerkomst, materiaalVoorstel } from "../../lib/ifc3d/ifc3dMateriaal";
import { MATERIAL_CATEGORY_LABELS, MATERIAL_CATEGORY_ORDER, MATERIALS_DATABASE, getMaterialById } from "../../lib/materialsDatabase";
import type { MateriaalKeuze } from "../../store/ifc3dStore";
import type { MateriaalVerslag } from "../../types/ifc3d";
import { Table, Td, Th } from "../ui/Table";

const EIGEN = "__eigen";

export function MaterialenTabel({
  materialen,
  keuzes,
  kies,
  kleurVan,
  uitgelicht,
}: {
  materialen: MateriaalVerslag[];
  keuzes: Readonly<Record<string, MateriaalKeuze>>;
  kies: (ifcNaam: string, keuze: MateriaalKeuze | null) => void;
  kleurVan: (index: number) => string;
  uitgelicht: string | null;
}) {
  const { t } = useTranslation();
  const groepen = useMemo(
    () =>
      MATERIAL_CATEGORY_ORDER.map((cat) => ({
        cat,
        label: MATERIAL_CATEGORY_LABELS[cat],
        items: MATERIALS_DATABASE.filter((m) => m.category === cat && m.lambda != null).sort((a, b) => a.name.localeCompare(b.name, "nl")),
      })).filter((g) => g.items.length > 0),
    [],
  );
  return (
    <Table>
      <thead>
        <tr>
          <Th />
          <Th>{t("detail3dIfc.materialen.ifcNaam")}</Th>
          <Th>{t("detail3dIfc.materialen.cellen")}</Th>
          <Th>{t("detail3dIfc.materialen.keuze")}</Th>
          <Th>λ [W/(m·K)]</Th>
          <Th>{t("detail3dIfc.materialen.herkomst")}</Th>
        </tr>
      </thead>
      <tbody>
        {materialen.map((m, i) => {
          const h = materiaalHerkomst(m.naam, keuzes);
          const keuze = keuzes[m.naam];
          const selectWaarde = keuze ? (keuze.materiaalId ?? EIGEN) : (h.materiaalId ?? "");
          const voorstel = h.bron === "onbekend" ? materiaalVoorstel(m.naam) : null;
          return (
            <tr key={m.naam} className={uitgelicht === m.naam ? "bg-amber-500/10" : undefined} data-testid={`materiaal-rij-${i}`}>
              <Td>
                <span className="inline-block h-3 w-3 rounded-sm border border-black/20 align-middle" style={{ background: kleurVan(i) }} />
              </Td>
              <Td>
                <span className="text-on-surface">{m.naam}</span>
              </Td>
              <Td>
                <span className="tabular-nums">{m.cellen.toLocaleString("nl-NL")}</span>
              </Td>
              <Td>
                <select
                  className={`h-8 min-w-[220px] rounded border bg-[var(--oaec-bg-input)] px-2 text-xs text-on-surface ${h.bron === "onbekend" ? "border-red-400" : "border-[var(--oaec-border)]"}`}
                  value={selectWaarde}
                  aria-label={t("detail3dIfc.materialen.keuze")}
                  data-testid={`materiaal-keuze-${i}`}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "") kies(m.naam, null);
                    else if (v === EIGEN) kies(m.naam, { materiaalId: null, lambda: keuze?.lambda ?? h.lambda ?? 1 });
                    else {
                      const db = getMaterialById(v);
                      if (db?.lambda != null) kies(m.naam, { materiaalId: v, lambda: db.lambda });
                    }
                  }}
                >
                  <option value="">{h.bron === "koppeling" ? t("detail3dIfc.materialen.automatisch") : t("detail3dIfc.materialen.kies")}</option>
                  {voorstel && getMaterialById(voorstel) && (
                    <option value={voorstel}>{`${t("detail3dIfc.materialen.voorstel")}: ${getMaterialById(voorstel)!.name}`}</option>
                  )}
                  <option value={EIGEN}>{t("detail3dIfc.materialen.eigen")}</option>
                  {groepen.map((g) => (
                    <optgroup key={g.cat} label={g.label}>
                      {g.items.map((x) => (
                        <option key={x.id} value={x.id}>{`${x.name} (${x.lambda})`}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </Td>
              <Td>
                {keuze && !keuze.materiaalId ? (
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    className="h-8 w-24 rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 text-xs tabular-nums text-on-surface"
                    value={keuze.lambda}
                    aria-label="λ"
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v > 0) kies(m.naam, { materiaalId: null, lambda: v });
                    }}
                  />
                ) : (
                  <span className="tabular-nums">{h.lambda === null ? "?" : h.lambda.toFixed(3)}</span>
                )}
              </Td>
              <Td>
                <span className={`text-xs ${h.bron === "onbekend" ? "font-medium text-red-600" : "text-on-surface-muted"}`}>{h.omschrijving}</span>
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
