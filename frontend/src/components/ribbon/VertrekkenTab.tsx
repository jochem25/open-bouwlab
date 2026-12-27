import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";

import RibbonButton from "./RibbonButton";
import RibbonGroup from "./RibbonGroup";
import { plusIcon, calculatorIcon, buildingIcon } from "./icons";
import { useProjectStore } from "../../store/projectStore";
import { createRoom } from "../../lib/roomDefaults";
import { useRunCalculation } from "../../hooks/useRunCalculation";
import { useToastStore } from "../../store/toastStore";
import { useDetail2dStore } from "../../store/detail2dStore";
import { useDetail3dStore } from "../../store/detail3dStore";

export default function VertrekkenTab() {
  const { t } = useTranslation("ribbon");
  const { t: tc } = useTranslation("common");
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const detail2dBezig = useDetail2dStore((s) => s.bezig);
  const vraagDetail2d = useDetail2dStore((s) => s.vraagBerekening);
  const detail3dBezig = useDetail3dStore((s) => s.bezig);
  const vraagDetail3d = useDetail3dStore((s) => s.vraagBerekening);
  const addRoom = useProjectStore((s) => s.addRoom);
  const project = useProjectStore((s) => s.project);
  const isCalculating = useProjectStore((s) => s.isCalculating);
  const addToast = useToastStore((s) => s.addToast);
  const runCalculation = useRunCalculation();
  const hasRooms = project.rooms.length > 0;

  const handleAddRoom = () => {
    addRoom(createRoom(project.building.default_heating_system));
    navigate("/rooms");
  };

  const handleCalculate = async () => {
    const ok = await runCalculation();
    if (ok) {
      addToast(tc("calculationComplete"), "success");
      navigate("/results");
    } else {
      const msg = useProjectStore.getState().error ?? tc("calculationFailed");
      addToast(msg, "error");
    }
  };

  // Op het 2D-detail is er één bereken-actie: deze knop en die op de pagina
  // delen hun status via de detail2d-store.
  if (pathname === "/detail-2d") {
    return (
      <RibbonGroup label={tc("detail2d.titel")}>
        <RibbonButton
          icon={calculatorIcon}
          label={detail2dBezig ? tc("detail2d.bezig") : t("vertrekken.calculate")}
          disabled={detail2dBezig}
          onClick={vraagDetail2d}
        />
      </RibbonGroup>
    );
  }

  if (pathname === "/detail-3d") {
    return (
      <RibbonGroup label={tc("detail3d.titel")}>
        <RibbonButton
          icon={calculatorIcon}
          label={detail3dBezig ? tc("detail3d.bezig") : t("vertrekken.calculate")}
          disabled={detail3dBezig}
          onClick={vraagDetail3d}
        />
      </RibbonGroup>
    );
  }

  return (
    <>
      <RibbonGroup label={t("vertrekken.rooms")}>
        <RibbonButton
          icon={plusIcon}
          label={t("vertrekken.addRoom")}
          onClick={handleAddRoom}
        />
      </RibbonGroup>
      {/* Zone-beheer leeft op de Project-pagina (ZonesCard); toekenning per
          vertrek zit in de Vertrekken-tabel zelf. Dit is de snelkoppeling. */}
      <RibbonGroup label={t("vertrekken.zones", "Zones")}>
        <RibbonButton
          icon={buildingIcon}
          label={t("vertrekken.manageZones", "Zones beheren")}
          title={t(
            "vertrekken.manageZonesTitle",
            "Zones aanmaken/hernoemen/verwijderen (Project-pagina)",
          )}
          onClick={() => navigate("/project")}
        />
      </RibbonGroup>
      <RibbonGroup label={t("vertrekken.calculation")}>
        <RibbonButton
          icon={calculatorIcon}
          label={t("vertrekken.calculate")}
          disabled={!hasRooms || isCalculating}
          onClick={handleCalculate}
        />
      </RibbonGroup>
    </>
  );
}
