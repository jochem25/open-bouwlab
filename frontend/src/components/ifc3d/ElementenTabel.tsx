/** Elementen in de kubus: soort, cellen, volumecontrole en de afgeleide laagvolgorde (buiten → binnen) met omdraaien en weglaten. */
import { useTranslation } from "react-i18next";

import type { ElementVerslag } from "../../types/ifc3d";
import { Button } from "../ui/Button";
import { Table, Td, Th } from "../ui/Table";

/**
 * Lagen van buiten naar binnen. `buitenEerst` zegt of de eerste laag van de
 * lagenset aan de buitenkant ligt (bepaald door de pagina uit de dikte-as, de
 * ligging van het element en het binnenpunt); null = onbekend, dan in IFC-volgorde.
 */
export function lagenBuitenNaarBinnen(e: ElementVerslag, buitenEerst: boolean | null): string[] {
  const lijst = e.lagen.map((l) => `${l.naam} ${Math.round(l.dikte)}`);
  return buitenEerst === false ? lijst.reverse() : lijst;
}

export function volumeAfwijking(e: ElementVerslag): number | null {
  if (e.qto_volume === null || e.qto_volume <= 0) return null;
  return e.mesh_volume / e.qto_volume - 1;
}

export function ElementenTabel({
  elementen,
  expressIds,
  uitgesloten,
  omgedraaid,
  materiaalNaam,
  buitenEerst,
  onWeglaten,
  onOmdraaien,
  onSpring,
}: {
  elementen: ElementVerslag[];
  expressIds: number[];
  uitgesloten: ReadonlySet<number>;
  omgedraaid: ReadonlySet<number>;
  materiaalNaam: (index: number | null) => string;
  /** Ligt de eerste laag van de lagenset aan de buitenkant? null = onbekend. */
  buitenEerst: (e: ElementVerslag) => boolean | null;
  onWeglaten: (expressId: number) => void;
  onOmdraaien: (expressId: number) => void;
  onSpring: (index: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <Table>
      <thead>
        <tr>
          <Th>{t("detail3dIfc.elementen.naam")}</Th>
          <Th>{t("detail3dIfc.elementen.soort")}</Th>
          <Th>{t("detail3dIfc.elementen.cellen")}</Th>
          <Th>{t("detail3dIfc.elementen.volume")}</Th>
          <Th>{t("detail3dIfc.elementen.lagen")}</Th>
          <Th />
        </tr>
      </thead>
      <tbody>
        {elementen.map((e) => {
          const id = expressIds[e.index];
          const weg = id !== undefined && uitgesloten.has(id);
          const afw = volumeAfwijking(e);
          const be = buitenEerst(e);
          const lagen = lagenBuitenNaarBinnen(e, be);
          return (
            <tr key={e.id} className={weg ? "opacity-50" : undefined} data-testid={`element-rij-${e.index}`}>
              <Td>
                <button type="button" className="text-left text-primary underline-offset-2 hover:underline" onClick={() => onSpring(e.index)}>
                  {e.naam || e.id}
                </button>
              </Td>
              <Td>{t(`detail3dIfc.soort.${e.soort}`)}</Td>
              <Td>
                <span className="tabular-nums">{e.cellen.toLocaleString("nl-NL")}</span>
                {e.overlap_verloren > 0 && <span className="ml-1 text-xs text-on-surface-muted">{`(−${e.overlap_verloren.toLocaleString("nl-NL")})`}</span>}
              </Td>
              <Td>
                <span className="tabular-nums text-xs">
                  {`${(e.mesh_volume / 1e9).toFixed(4)} m³`}
                  {afw !== null ? (
                    <span className={Math.abs(afw) > 0.02 ? " ml-1 font-medium text-amber-700" : " ml-1 text-on-surface-muted"}>{`Qto ${(afw * 100).toFixed(1)} %`}</span>
                  ) : (
                    <span className="ml-1 text-on-surface-muted">{t("detail3dIfc.elementen.geenQto")}</span>
                  )}
                  {!e.mesh_gesloten && <span className="ml-1 font-medium text-red-600">{t("detail3dIfc.elementen.open")}</span>}
                </span>
              </Td>
              <Td>
                {lagen.length > 0 ? (
                  <span className="text-xs">
                    <span className="text-on-surface-muted">{t(be === null ? "detail3dIfc.elementen.ifcVolgorde" : "detail3dIfc.elementen.buiten")} → </span>
                    {lagen.join(" | ")}
                    {be !== null && <span className="text-on-surface-muted"> → {t("detail3dIfc.elementen.binnen")}</span>}
                    {e.lagen_as !== null && <span className="ml-1 text-on-surface-muted">{`(${"xyz"[e.lagen_as]}${id !== undefined && omgedraaid.has(id) ? `, ${t("detail3dIfc.elementen.omgedraaid")}` : ""})`}</span>}
                  </span>
                ) : (
                  <span className="text-xs text-on-surface-muted">{materiaalNaam(null) || "–"}</span>
                )}
              </Td>
              <Td>
                <div className="flex gap-1">
                  {lagen.length > 1 && id !== undefined && (
                    <Button size="sm" variant="secondary" onClick={() => onOmdraaien(id)}>
                      {t("detail3dIfc.acties.omdraaien")}
                    </Button>
                  )}
                  {id !== undefined && e.soort !== "ruimte" && (
                    <Button size="sm" variant="secondary" onClick={() => onWeglaten(id)}>
                      {t(weg ? "detail3dIfc.acties.terugnemen" : "detail3dIfc.acties.weglaten")}
                    </Button>
                  )}
                </div>
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
