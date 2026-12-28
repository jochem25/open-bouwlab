/** Bevindingen van de IFC-uitsnede en de kern als lijst met klik-naar-plaats en acties. */
import { useTranslation } from "react-i18next";

import type { Bevinding, Ernst } from "../../types/ifc3d";
import { Button } from "../ui/Button";

export interface BevindingRegel extends Bevinding {
  /** Unieke sleutel (code + element + plaats) voor erkennen. */
  sleutel: string;
  elementNaam?: string;
  /** Plaats om naartoe te springen [mm]; voor element-bevindingen zonder plaats het middelpunt van het element. */
  springPlaats?: [number, number, number] | null;
  /** expressId van het element voor de acties. */
  expressId?: number | null;
  erkend: boolean;
}

const ERNST_STIJL: Record<Ernst, string> = {
  blokkerend: "border-red-400 text-red-600",
  waarschuwing: "border-amber-400 text-amber-700",
  info: "border-[var(--oaec-border)] text-on-surface-secondary",
};

const ERNST_VOLGORDE: Record<Ernst, number> = { blokkerend: 0, waarschuwing: 1, info: 2 };

export function sorteerBevindingen<T extends Bevinding>(lijst: T[]): T[] {
  return [...lijst].sort((a, b) => ERNST_VOLGORDE[a.ernst] - ERNST_VOLGORDE[b.ernst]);
}

const WEGLATEN_CODES = new Set(["schuin_vlak", "mesh_open", "volume_wijkt_af", "overlap", "element_weggelaten", "celvolume_wijkt_af", "geen_controle", "element_zonder_mesh", "element_zonder_representation", "ifc_geometriefout"]);
const OMDRAAIEN_CODES = new Set(["laagrichting_afgeleid", "lagen_dikte_wijkt_af"]);

export function BevindingenLijst({
  bevindingen,
  gekozen,
  onSpring,
  onWeglaten,
  onOmdraaien,
  onMateriaal,
  onErken,
}: {
  bevindingen: BevindingRegel[];
  gekozen: string | null;
  onSpring: (b: BevindingRegel) => void;
  onWeglaten: (expressId: number) => void;
  onOmdraaien: (expressId: number) => void;
  onMateriaal: (naam: string) => void;
  onErken: (sleutel: string) => void;
}) {
  const { t } = useTranslation();
  if (bevindingen.length === 0) return <p className="text-sm text-on-surface-muted">{t("detail3dIfc.bevindingen.geen")}</p>;
  const aantal = { blokkerend: 0, waarschuwing: 0, info: 0 };
  for (const b of bevindingen) aantal[b.ernst]++;
  return (
    <div className="space-y-2" data-testid="bevindingen">
      <p className="text-xs text-on-surface-muted">{t("detail3dIfc.bevindingen.telling", aantal)}</p>
      <ul className="max-h-[420px] space-y-1 overflow-y-auto pr-1">
        {bevindingen.map((b) => (
          <li
            key={b.sleutel}
            className={`rounded border-l-4 bg-[var(--oaec-bg-lighter)] px-2 py-1 text-xs ${ERNST_STIJL[b.ernst]} ${b.erkend ? "opacity-50" : ""} ${gekozen === b.sleutel ? "ring-2 ring-primary" : ""}`}
            data-testid={`bevinding-${b.code}`}
          >
            <button type="button" className="w-full text-left" onClick={() => onSpring(b)} title={b.springPlaats ? t("detail3dIfc.bevindingen.naarPlaats") : undefined}>
              <span className="font-medium uppercase tracking-wide">{t(`detail3dIfc.ernst.${b.ernst}`)}</span>
              <span className="mx-1 text-on-surface-muted">·</span>
              <span className="text-on-surface-muted">{b.code}</span>
              {b.elementNaam && (
                <>
                  <span className="mx-1 text-on-surface-muted">·</span>
                  <span className="text-on-surface">{b.elementNaam}</span>
                </>
              )}
              <span className="block text-on-surface">{b.tekst}</span>
              {b.plaats && <span className="block tabular-nums text-on-surface-muted">{`(${b.plaats.map((v) => Math.round(v)).join(", ")}) mm`}</span>}
            </button>
            <div className="mt-1 flex flex-wrap gap-1">
              {b.expressId != null && WEGLATEN_CODES.has(b.code) && (
                <Button size="sm" variant="secondary" onClick={() => onWeglaten(b.expressId!)}>
                  {t(b.code === "element_weggelaten" ? "detail3dIfc.acties.terugnemen" : "detail3dIfc.acties.weglaten")}
                </Button>
              )}
              {b.expressId != null && OMDRAAIEN_CODES.has(b.code) && (
                <Button size="sm" variant="secondary" onClick={() => onOmdraaien(b.expressId!)}>
                  {t("detail3dIfc.acties.omdraaien")}
                </Button>
              )}
              {b.code === "onbekend_materiaal" && b.materiaal && (
                <Button size="sm" variant="secondary" onClick={() => onMateriaal(b.materiaal!)}>
                  {t("detail3dIfc.acties.materiaalKiezen")}
                </Button>
              )}
              {b.ernst === "waarschuwing" && !b.erkend && (
                <Button size="sm" variant="ghost" onClick={() => onErken(b.sleutel)}>
                  {t("detail3dIfc.acties.erkennen")}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
