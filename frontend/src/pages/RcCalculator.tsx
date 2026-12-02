import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { GlaserDiagram } from "../components/construction/GlaserDiagram";
import { MoistureYearTable } from "../components/construction/MoistureYearTable";
import { PageHeader } from "../components/layout/PageHeader";
import { MaterialPicker } from "../components/construction/MaterialPicker";
import { Button } from "../components/ui/Button";
import {
  buildLayerName,
  CATALOGUE_CATEGORY_LABELS,
  type CatalogueCategory,
  toCatalogueLayers,
} from "../lib/constructionCatalogue";
import {
  calculateGlaser,
  GLASER_DEFAULTS,
} from "../lib/glaserCalculation";
import { DynamicThermalBlock } from "../components/construction/DynamicThermalBlock";
import { LambdaModeSelect } from "../components/construction/LambdaModeSelect";
import { CATALOGUE_U_NOTE, uDiffers } from "../lib/catalogueUNote";
import { calculateDynamic } from "../lib/dynamicThermal";
import { glaserBalanceNote } from "../lib/glaserBalanceNote";
import { isLambdaWarning, type LambdaMode } from "../lib/layerLambda";
import { getMaterialById, type Material } from "../lib/materialsDatabase";
import { buildRcReportData } from "../lib/rcReportBuilder";
import {
  calculateRc,
  RC_MIN_BOUWBESLUIT,
  type LayerInput,
  type FastenerConfig,
} from "../lib/rcCalculation";
import {
  calculateFastenerCorrection,
  diameterToCrossSection,
  FASTENER_MATERIALS,
} from "../lib/fastenerCorrection";
import { generateReportDirect } from "../lib/reportClient";
import {
  DEFAULT_HUMIDITY_CLASS,
  DEFAULT_ROOM_TYPE_ID,
  HUMIDITY_CLASS_EXAMPLES,
  HUMIDITY_CLASSES,
  type HumidityClass,
  ROOM_TYPE_OPTIONS,
  getRoomType,
} from "../lib/humidityClasses";
import {
  DEFAULT_MOISTURE_BOUNDARY,
  type InternalMoistureInput,
  YEARLY_MOISTURE_NOT_APPLICABLE_NOTE,
  calculateYearlyMoistureForBoundary,
  yearlyMoistureApplies,
} from "../lib/yearlyMoistureCalculation";
import { BOUNDARY_TYPE_LABELS } from "../lib/constants";
import {
  CLIMATE_DEFAULT_SELECTION,
  CLIMATE_DEFAULT_STATION,
  CLIMATE_FORFAITAIR,
  decodeClimateValue,
  encodeClimateValue,
  getMonthlyClimate,
  listClimateOptions,
} from "../lib/climateData";
import { useCatalogueStore } from "../store/catalogueStore";
import { useModellerStore } from "../components/modeller/modellerStore";
import { useProjectStore } from "../store/projectStore";
import { useToastStore } from "../store/toastStore";
import type { BoundaryType, MaterialType, VerticalPosition } from "../types";

// ---------- Constanten ----------

/** Categorieën die Rc-berekening ondersteunen (kozijnen niet). */
const RC_CATEGORIES: CatalogueCategory[] = [
  "wanden",
  "vloeren_plafonds",
  "daken",
];

const CATEGORY_POSITION: Record<string, VerticalPosition> = {
  wanden: "wall",
  vloeren_plafonds: "floor",
  daken: "ceiling",
};

const MATERIAL_TYPE_LABELS: Record<MaterialType, string> = {
  masonry: "Steenachtig",
  non_masonry: "Niet-steenachtig",
};

// ---------- Component ----------

export function RcCalculator() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const editId = searchParams.get("edit");
  const editProjectId = searchParams.get("editProject");

  // Metadata
  const [name, setName] = useState("");
  const [category, setCategory] = useState<CatalogueCategory>("wanden");
  const [materialType, setMaterialType] = useState<MaterialType>("masonry");

  // Lagen
  const [layers, setLayers] = useState<LayerInput[]>([
    { materialId: "", thickness: 0 },
  ]);

  // Bevestigingsmiddelen
  const [fastenerEnabled, setFastenerEnabled] = useState(false);
  const [fastenerMaterialIndex, setFastenerMaterialIndex] = useState(0);
  const [fastenerDiameter, setFastenerDiameter] = useState(4);
  const [fastenerCountPerM2, setFastenerCountPerM2] = useState(4);
  const [fastenerPenetration, setFastenerPenetration] = useState(0);

  // Klimaatcondities (Glaser)
  const [thetaI, setThetaI] = useState<number>(GLASER_DEFAULTS.thetaI);
  const [thetaE, setThetaE] = useState<number>(GLASER_DEFAULTS.thetaE);
  const [rhI, setRhI] = useState<number>(GLASER_DEFAULTS.rhI);
  const [rhE, setRhE] = useState<number>(GLASER_DEFAULTS.rhE);

  // KNMI-klimaatkeuze voor de jaarlijkse vochtbalans, als één encoded
  // dropdown-value (zie climateData.encodeClimateValue). Default = forfaitair
  // (norm), wat exact het bestaande resultaat reproduceert. Voedt UITSLUITEND
  // de vochtbalans, NIET de steady-state Glaser (-10 norm-vast).
  const [climateValue, setClimateValue] = useState<string>(
    encodeClimateValue(CLIMATE_DEFAULT_STATION, CLIMATE_DEFAULT_SELECTION),
  );

  // Binnenklimaat voor de jaarbalans (NEN-EN-ISO 13788 bijlage A):
  // "roomType" = type ruimte stelt een vochtklasse voor (overschrijfbaar),
  // "class" = vochtklasse direct, "custom" = θi + RV constant (oude gedrag).
  // Standaard: onbekend gebruik = klasse 3.
  const [moistureMode, setMoistureMode] = useState<"roomType" | "class" | "custom">(
    "roomType",
  );
  const [roomTypeId, setRoomTypeId] = useState<string>(DEFAULT_ROOM_TYPE_ID);
  const [humidityClass, setHumidityClass] = useState<HumidityClass>(DEFAULT_HUMIDITY_CLASS);
  // Grenstype: de jaarbalans geldt alleen bij buitenlucht aan de koude zijde.
  // Onbekend (eigen constructie zonder grenstype) = buiten, het oude gedrag.
  const [boundaryType, setBoundaryType] = useState<BoundaryType>(DEFAULT_MOISTURE_BOUNDARY);

  const internalMoisture = useMemo<InternalMoistureInput>(() => {
    if (moistureMode === "custom") return { mode: "constant" };
    const room = moistureMode === "roomType" ? getRoomType(roomTypeId) : undefined;
    const overridden = room !== undefined && room.humidityClass !== humidityClass;
    return {
      mode: "class",
      humidityClass,
      roomTypeLabel: room
        ? `${room.label}${overridden ? " (klasse handmatig aangepast)" : ""}`
        : undefined,
    };
  }, [moistureMode, roomTypeId, humidityClass]);

  // MaterialPicker state
  const [pickerIndex, setPickerIndex] = useState<number | null>(null);
  const [pickerRect, setPickerRect] = useState<DOMRect | null>(null);
  const materialBtnRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  // Stud MaterialPicker state (aparte picker voor stijlmateriaal)
  const [studPickerIndex, setStudPickerIndex] = useState<number | null>(null);
  const [studPickerRect, setStudPickerRect] = useState<DOMRect | null>(null);
  const studMaterialBtnRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  // Tracks of de edit-load al succesvol is uitgevoerd. Voorkomt dat latere
  // store-updates (bv. na async persist hydratie) de user's edits overschrijven.
  const hasInitializedEditRef = useRef<boolean>(false);
  const hasInitializedEditProjectRef = useRef<boolean>(false);

  // Opslaan feedback
  const [saved, setSaved] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const addEntry = useCatalogueStore((s) => s.addEntry);
  const updateEntry = useCatalogueStore((s) => s.updateEntry);
  const allEntries = useCatalogueStore((s) => s.entries);
  const addProjectConstruction = useModellerStore(
    (s) => s.addProjectConstruction,
  );
  const projectConstructions = useModellerStore((s) => s.projectConstructions);
  const updateProjectConstruction = useModellerStore(
    (s) => s.updateProjectConstruction,
  );
  const syncProjectConstruction = useProjectStore(
    (s) => s.syncProjectConstruction,
  );
  const addToast = useToastStore((s) => s.addToast);

  // Load entry when editing.
  // Re-runt bij allEntries-updates totdat initialisatie lukt (Zustand persist
  // hydrateert asynchroon, dus custom/modified entries zijn mogelijk nog niet
  // beschikbaar op eerste render). Zodra succesvol geladen, markeer via ref
  // zodat verdere store-updates de user's lopende edits niet overschrijven.
  useEffect(() => {
    if (!editId || hasInitializedEditRef.current) return;
    const entry = allEntries.find((e) => e.id === editId);
    if (!entry) return;
    setName(entry.name);
    setCategory(entry.category);
    setMaterialType(entry.materialType);
    setBoundaryType(entry.boundaryType ?? DEFAULT_MOISTURE_BOUNDARY);
    if (entry.layers?.length) {
      setLayers(
        entry.layers.map((l) => ({
          materialId: l.materialId,
          thickness: l.thickness,
          lambdaOverride: l.lambdaOverride,
          lambdaMode: l.lambdaMode,
          stud: l.stud,
        })),
      );
    }
    hasInitializedEditRef.current = true;
  }, [editId, allEntries]);

  // Load project construction when editing from project constructions page.
  // Re-runt bij projectConstructions-updates tot initialisatie lukt; daarna
  // ref-guard zodat verdere store-updates de user's edits niet overschrijven.
  useEffect(() => {
    if (!editProjectId || hasInitializedEditProjectRef.current) return;
    const pc = projectConstructions.find((p) => p.id === editProjectId);
    if (!pc) return;
    setName(pc.name);
    setCategory(pc.category);
    setMaterialType(pc.materialType);
    // Eigen grenstype (msg_49309d90d4ca punt 3), anders dat van de bron.
    const source = allEntries.find((e) => e.id === pc.catalogueSourceId);
    setBoundaryType(pc.boundaryType ?? source?.boundaryType ?? DEFAULT_MOISTURE_BOUNDARY);
    if (pc.layers.length) {
      setLayers(
        pc.layers.map((l) => ({
          materialId: l.materialId,
          thickness: l.thickness,
          lambdaOverride: l.lambdaOverride,
          lambdaMode: l.lambdaMode,
          stud: l.stud,
        })),
      );
    }
    hasInitializedEditProjectRef.current = true;
  }, [editProjectId, projectConstructions, allEntries]);

  // Afgeleide waarden
  const position = CATEGORY_POSITION[category] ?? "wall";

  // Vaste U van de bewerkte catalogusopbouw (besluit punt 3, O-2026-11-28-01).
  const editedCatalogueU = useMemo(
    () => (editId ? allEntries.find((e) => e.id === editId)?.uValue ?? null : null),
    [editId, allEntries],
  );

  const rcResult = useMemo(
    () => calculateRc(layers, position, boundaryType),
    [layers, position, boundaryType],
  );

  // Dynamische eigenschappen (methode NEN-EN-ISO 13786, indicatief)
  const dynamicResult = useMemo(
    () => calculateDynamic(layers, position, undefined, boundaryType),
    [layers, position, boundaryType],
  );

  // Bevestigingsmiddelen ΔU_f
  const fastenerConfig: FastenerConfig | undefined = useMemo(() => {
    if (!fastenerEnabled) return undefined;
    const mat = FASTENER_MATERIALS[fastenerMaterialIndex];
    if (!mat) return undefined;

    // Bepaal isolatiedikte voor penetratie default
    const insulationLayer = layers.find((l) => {
      const m = getMaterialById(l.materialId);
      return m?.category.startsWith("isolatie");
    });
    const insulationThickness = insulationLayer?.thickness ?? 0;
    const penetration = fastenerPenetration > 0 ? fastenerPenetration : insulationThickness;

    return {
      lambdaFastener: mat.lambdaFastener,
      crossSection: diameterToCrossSection(fastenerDiameter),
      countPerM2: fastenerCountPerM2,
      penetrationDepth: penetration,
    };
  }, [fastenerEnabled, fastenerMaterialIndex, fastenerDiameter, fastenerCountPerM2, fastenerPenetration, layers]);

  const deltaUf = useMemo(() => {
    if (!fastenerConfig) return 0;
    const insulationLayer = layers.find((l) => {
      const m = getMaterialById(l.materialId);
      return m?.category.startsWith("isolatie");
    });
    return calculateFastenerCorrection(fastenerConfig, insulationLayer?.thickness ?? 0);
  }, [fastenerConfig, layers]);

  const glaserResult = useMemo(
    () =>
      calculateGlaser({
        layers,
        position,
        boundaryType,
        thetaI,
        thetaE,
        rhI,
        rhE,
      }),
    [layers, position, boundaryType, thetaI, thetaE, rhI, rhE],
  );

  // KNMI-klimaat afgeleiden voor de single-dropdown + vochtbalans.
  const climateOptions = useMemo(() => listClimateOptions(), []);
  const climateGroups = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const o of climateOptions) {
      if (o.group && !seen.has(o.group)) {
        seen.add(o.group);
        out.push(o.group);
      }
    }
    return out;
  }, [climateOptions]);
  // Decode de single-value terug naar (station, selectie) voor de rekenlaag.
  const { stationId: climateStationId, selection: climateSelection } = useMemo(
    () => decodeClimateValue(climateValue),
    [climateValue],
  );
  const selectedClimate = useMemo(
    () => getMonthlyClimate(climateStationId, climateSelection),
    [climateStationId, climateSelection],
  );
  // `null` (geen data voor deze selectie) → val terug op de norm-tabel; melding.
  const climateUnavailable = selectedClimate === null;
  // Leesbaar rapport-label: "Forfaitair (norm)" of "<station> — <jaar>".
  const climateLabel = useMemo(() => {
    if (climateSelection === CLIMATE_FORFAITAIR) {
      return "Forfaitair (norm)";
    }
    return (
      climateOptions.find((o) => o.value === climateValue)?.label ??
      "Forfaitair (norm)"
    );
  }, [climateOptions, climateValue, climateSelection]);

  const moistureApplies = yearlyMoistureApplies(boundaryType);
  const moistureResult = useMemo(
    () =>
      calculateYearlyMoistureForBoundary(
        boundaryType,
        layers,
        position,
        thetaI,
        rhI,
        selectedClimate ?? undefined,
        internalMoisture,
      ),
    [boundaryType, layers, position, thetaI, rhI, selectedClimate, internalMoisture],
  );

  // Uitleg Glaser (stationair, extreme maand) versus jaarbalans (bepalend).
  const glaserNote = useMemo(
    () => glaserBalanceNote(glaserResult.hasCondensation, moistureResult, thetaE, rhE),
    [glaserResult.hasCondensation, moistureResult, thetaE, rhE],
  );

  const rcMin = RC_MIN_BOUWBESLUIT[position];
  const meetsRequirement = rcResult.rc >= rcMin;
  const hasInhomogeneous = layers.some((l) => l.stud);
  const uCorrected = rcResult.uValue + deltaUf;

  // ---------- Laag-handlers ----------

  const handleAddLayer = useCallback(() => {
    setLayers((prev) => [...prev, { materialId: "", thickness: 0 }]);
  }, []);

  const handleRemoveLayer = useCallback((index: number) => {
    setLayers((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleMoveUp = useCallback((index: number) => {
    if (index === 0) return;
    setLayers((prev) => {
      const next = [...prev];
      const temp = next[index]!;
      next[index] = next[index - 1]!;
      next[index - 1] = temp;
      return next;
    });
  }, []);

  const handleMoveDown = useCallback((index: number) => {
    setLayers((prev) => {
      if (index >= prev.length - 1) return prev;
      const next = [...prev];
      const temp = next[index]!;
      next[index] = next[index + 1]!;
      next[index + 1] = temp;
      return next;
    });
  }, []);

  const handleThicknessChange = useCallback(
    (index: number, value: string) => {
      const thickness = Number(value) || 0;
      setLayers((prev) =>
        prev.map((l, i) => (i === index ? { ...l, thickness } : l)),
      );
    },
    [],
  );

  // ---------- Lambda nat/droog per laag (msg_49309d90d4ca punt 5) ----------

  const handleLambdaModeChange = useCallback((index: number, mode: LambdaMode) => {
    setLayers((prev) =>
      prev.map((l, i) => {
        if (i !== index) return l;
        if (mode === "auto") {
          // "auto" = veld weglaten (achterwaarts compatibel: ontbrekend = automatisch).
          const { lambdaMode: _, ...rest } = l;
          return rest;
        }
        return { ...l, lambdaMode: mode };
      }),
    );
  }, []);

  // ---------- Stud handlers ----------

  const handleToggleStud = useCallback((index: number) => {
    setLayers((prev) =>
      prev.map((l, i) => {
        if (i !== index) return l;
        if (l.stud) {
          // Verwijder stud
          const { stud: _, ...rest } = l;
          return rest;
        }
        // Voeg default stud toe
        return {
          ...l,
          stud: { materialId: "hout-naaldhout", width: 38, spacing: 600 },
        };
      }),
    );
  }, []);

  const handleStudWidthChange = useCallback((index: number, value: string) => {
    const width = Number(value) || 0;
    setLayers((prev) =>
      prev.map((l, i) =>
        i === index && l.stud ? { ...l, stud: { ...l.stud, width } } : l,
      ),
    );
  }, []);

  const handleStudSpacingChange = useCallback((index: number, value: string) => {
    const spacing = Number(value) || 0;
    setLayers((prev) =>
      prev.map((l, i) =>
        i === index && l.stud ? { ...l, stud: { ...l.stud, spacing } } : l,
      ),
    );
  }, []);

  // ---------- MaterialPicker handlers ----------

  const handleOpenPicker = useCallback((index: number) => {
    const btn = materialBtnRefs.current.get(index);
    if (btn) {
      setPickerRect(btn.getBoundingClientRect());
    }
    setPickerIndex(index);
  }, []);

  const handleSelectMaterial = useCallback(
    (material: Material) => {
      if (pickerIndex === null) return;
      setLayers((prev) =>
        prev.map((l, i) =>
          i === pickerIndex ? { ...l, materialId: material.id } : l,
        ),
      );
      setPickerIndex(null);
      setPickerRect(null);
    },
    [pickerIndex],
  );

  const handleClosePicker = useCallback(() => {
    setPickerIndex(null);
    setPickerRect(null);
  }, []);

  // Stud material picker
  const handleOpenStudPicker = useCallback((index: number) => {
    const btn = studMaterialBtnRefs.current.get(index);
    if (btn) {
      setStudPickerRect(btn.getBoundingClientRect());
    }
    setStudPickerIndex(index);
  }, []);

  const handleSelectStudMaterial = useCallback(
    (material: Material) => {
      if (studPickerIndex === null) return;
      setLayers((prev) =>
        prev.map((l, i) =>
          i === studPickerIndex && l.stud
            ? { ...l, stud: { ...l.stud, materialId: material.id } }
            : l,
        ),
      );
      setStudPickerIndex(null);
      setStudPickerRect(null);
    },
    [studPickerIndex],
  );

  const handleCloseStudPicker = useCallback(() => {
    setStudPickerIndex(null);
    setStudPickerRect(null);
  }, []);

  // ---------- Opslaan ----------

  const handleSave = useCallback(() => {
    const validLayers = layers.filter((l) => l.materialId);
    if (validLayers.length === 0) return;

    const layerName = buildLayerName(validLayers);
    const mappedLayers = toCatalogueLayers(validLayers);
    const entryData = {
      name: layerName,
      category,
      uValue: Math.round(rcResult.uValue * 1000) / 1000,
      materialType,
      verticalPosition: position,
      boundaryType,
      layers: mappedLayers,
    };

    if (editProjectId) {
      const roundedU = Math.round(rcResult.uValue * 1000) / 1000;
      updateProjectConstruction(editProjectId, {
        name: layerName,
        category,
        materialType,
        verticalPosition: position,
        boundaryType,
        layers: mappedLayers,
        uValue: roundedU,
      });
      // Propageer de bijgewerkte type-velden naar álle gekoppelde
      // room-elementen, zodat de berekening (die de element-snapshot van
      // u_value/layers gebruikt) meeloopt zonder her-toewijzing.
      syncProjectConstruction(editProjectId, {
        description: layerName,
        u_value: roundedU,
        material_type: materialType,
        vertical_position: position,
        layers: mappedLayers,
      });
      setName(layerName);
    } else if (editId) {
      updateEntry(editId, entryData);
      setName(layerName);
    } else {
      addEntry(entryData);
    }

    setSaved(true);
    setTimeout(() => {
      setSaved(false);
      if (editProjectId) navigate("/constructies");
      else if (editId) navigate("/library");
    }, 1000);
  }, [
    category,
    materialType,
    position,
    layers,
    rcResult.uValue,
    boundaryType,
    addEntry,
    updateEntry,
    editId,
    editProjectId,
    updateProjectConstruction,
    syncProjectConstruction,
    navigate,
  ]);

  const handleSaveToProject = useCallback(() => {
    const validLayers = layers.filter((l) => l.materialId);
    if (validLayers.length === 0) return;

    const layerName = buildLayerName(validLayers);
    addProjectConstruction({
      name: layerName,
      category,
      materialType,
      verticalPosition: position,
      boundaryType,
      // Alle rekenvelden, ook lambdaOverride (ontbrak; vervolg 4 punt 3).
      layers: toCatalogueLayers(validLayers),
    });

    addToast("Opgeslagen als projectconstructie", "success");
  }, [category, materialType, position, boundaryType, layers, addProjectConstruction, addToast]);

  const handleGenerateReport = useCallback(async () => {
    setIsGenerating(true);
    const validLayers = layers.filter((l) => l.materialId);
    const reportName = validLayers.length > 0 ? buildLayerName(validLayers) : "constructie";
    try {
      const reportData = await buildRcReportData({
        name: reportName,
        category,
        materialType,
        position,
        layers,
        rcResult,
        glaserResult,
        moistureResult,
        moistureApplies,
        thetaI,
        thetaE,
        rhI,
        rhE,
        climateLabel,
        dynamicResult,
      });
      const blob = await generateReportDirect(reportData);

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${reportName}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      addToast("Rapport gegenereerd", "success");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Onbekende fout";
      addToast(`Rapport mislukt: ${message}`, "error", 5000);
    } finally {
      setIsGenerating(false);
    }
  }, [category, materialType, position, layers, rcResult, dynamicResult, glaserResult, moistureResult, moistureApplies, thetaI, thetaE, rhI, rhE, climateLabel, addToast]);

  const canSave = layers.some((l) => l.materialId);

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={editId || editProjectId ? "Constructie bewerken" : "Rc-waarde"}
        subtitle={
          editId || editProjectId
            ? name
            : "Constructie-opbouw samenstellen en opslaan"
        }
        actions={
          editId ? (
            <button
              type="button"
              onClick={() => navigate("/library")}
              className="rounded-md border border-[var(--oaec-border)] px-3 py-1.5 text-sm text-on-surface-secondary hover:bg-surface-alt"
            >
              Terug naar bibliotheek
            </button>
          ) : editProjectId ? (
            <button
              type="button"
              onClick={() => navigate("/constructies")}
              className="rounded-md border border-[var(--oaec-border)] px-3 py-1.5 text-sm text-on-surface-secondary hover:bg-surface-alt"
            >
              Terug naar projectconstructies
            </button>
          ) : undefined
        }
      />

      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-3xl space-y-6">
          {/* Metadata */}
          <div className="grid grid-cols-2 gap-4">
            {/* Categorie */}
            <div>
              <label className="mb-1 block text-xs font-medium text-on-surface-muted">
                Categorie
              </label>
              <select
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as CatalogueCategory)
                }
                className="w-full rounded border border-[var(--oaec-border)] px-2.5 py-1.5 text-sm focus:border-primary focus:outline-none"
              >
                {RC_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATALOGUE_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            {/* Materiaaltype */}
            <div>
              <label className="mb-1 block text-xs font-medium text-on-surface-muted">
                Materiaaltype
              </label>
              <select
                value={materialType}
                onChange={(e) =>
                  setMaterialType(e.target.value as MaterialType)
                }
                className="w-full rounded border border-[var(--oaec-border)] px-2.5 py-1.5 text-sm focus:border-primary focus:outline-none"
              >
                {(Object.entries(MATERIAL_TYPE_LABELS) as [MaterialType, string][]).map(
                  ([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </div>
          </div>

          {/* Lagen tabel */}
          <div className="rounded-lg border border-[var(--oaec-border)] bg-[var(--oaec-bg-lighter)]">
            <div className="border-b border-[var(--oaec-border)] px-4 py-2.5">
              <h3 className="text-sm font-semibold text-on-surface-secondary">
                Constructie-opbouw
              </h3>
            </div>

            <div className="px-4 py-3">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--oaec-border)] text-left text-xs font-semibold uppercase tracking-wider text-on-surface-muted">
                    <th className="w-8 pb-2" />
                    <th className="pb-2">Materiaal</th>
                    <th className="w-24 pb-2 text-right">Dikte [mm]</th>
                    <th
                      className="w-24 pb-2 text-right"
                      title="Rekenwaarde lambda per laag: automatisch (grenstype), nat of droog"
                    >
                      {"\u03BB"}
                    </th>
                    <th className="w-24 pb-2 text-right">
                      R [m{"²"}K/W]
                    </th>
                    <th className="w-20 pb-2" />
                  </tr>
                </thead>
                <tbody>
                  {/* Rsi */}
                  <tr className="text-on-surface-muted">
                    <td />
                    <td className="py-1 text-xs italic">
                      Binnenoppervlakteweerstand (Rsi)
                    </td>
                    <td />
                    <td />
                    <td className="py-1 text-right tabular-nums">
                      {rcResult.rSi.toFixed(2)}
                    </td>
                    <td />
                  </tr>

                  {/* Lagen */}
                  {layers.map((layer, index) => {
                    const material = layer.materialId
                      ? getMaterialById(layer.materialId)
                      : undefined;
                    const layerResult = rcResult.layers[index];
                    const isInhomogeneous = !!layer.stud;
                    const studMaterial = layer.stud
                      ? getMaterialById(layer.stud.materialId)
                      : undefined;

                    return (
                      <tr
                        key={index}
                        className={`border-b border-[var(--oaec-border-subtle)] hover:bg-[var(--oaec-hover)]/50 ${
                          isInhomogeneous ? "bg-[var(--theme-accent-soft)]" : ""
                        }`}
                      >
                        {/* Volgorde knoppen */}
                        <td className="py-1">
                          <div className="flex flex-col gap-0.5">
                            <button
                              onClick={() => handleMoveUp(index)}
                              disabled={index === 0}
                              className="rounded p-0.5 text-on-surface-muted hover:text-on-surface-secondary disabled:opacity-30"
                              title="Omhoog"
                            >
                              <svg
                                className="h-3 w-3"
                                viewBox="0 0 20 20"
                                fill="currentColor"
                              >
                                <path
                                  fillRule="evenodd"
                                  d="M14.707 12.707a1 1 0 01-1.414 0L10 9.414l-3.293 3.293a1 1 0 01-1.414-1.414l4-4a1 1 0 011.414 0l4 4a1 1 0 010 1.414z"
                                  clipRule="evenodd"
                                />
                              </svg>
                            </button>
                            <button
                              onClick={() => handleMoveDown(index)}
                              disabled={index === layers.length - 1}
                              className="rounded p-0.5 text-on-surface-muted hover:text-on-surface-secondary disabled:opacity-30"
                              title="Omlaag"
                            >
                              <svg
                                className="h-3 w-3"
                                viewBox="0 0 20 20"
                                fill="currentColor"
                              >
                                <path
                                  fillRule="evenodd"
                                  d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
                                  clipRule="evenodd"
                                />
                              </svg>
                            </button>
                          </div>
                        </td>

                        {/* Materiaal */}
                        <td className="py-1">
                          <div className="flex items-center gap-1.5">
                            <button
                              ref={(el) => {
                                if (el)
                                  materialBtnRefs.current.set(index, el);
                                else materialBtnRefs.current.delete(index);
                              }}
                              onClick={() => handleOpenPicker(index)}
                              className="flex-1 rounded border border-[var(--oaec-border)] px-2 py-1 text-left text-sm hover:border-[var(--oaec-border)] hover:bg-[var(--oaec-hover)]"
                            >
                              {material ? (
                                <span className="text-on-surface-secondary">
                                  {material.name}
                                  {isInhomogeneous && studMaterial && (
                                    <span className="ml-1 text-xs text-[var(--theme-accent)]">
                                      + {studMaterial.name} {layer.stud!.width}x{layer.thickness} h.o.h.{layer.stud!.spacing}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="text-on-surface-muted">
                                  Kies materiaal...
                                </span>
                              )}
                            </button>
                            {/* Stijl toggle */}
                            <button
                              onClick={() => handleToggleStud(index)}
                              className={`rounded p-1 text-xs ${
                                isInhomogeneous
                                  ? "bg-[var(--theme-hover-strong)] text-[var(--theme-accent)]"
                                  : "text-on-surface-muted hover:bg-[var(--oaec-hover)] hover:text-on-surface-secondary"
                              }`}
                              title={isInhomogeneous ? "Stijlen verwijderen" : "Stijlen toevoegen"}
                            >
                              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M4 6h16M4 12h16M4 18h16" />
                              </svg>
                            </button>
                          </div>
                          {/* Expandable stud editor */}
                          {isInhomogeneous && layer.stud && (
                            <div className="mt-1.5 flex items-center gap-2 rounded bg-[var(--theme-accent-soft)] px-2 py-1.5 text-xs">
                              <button
                                ref={(el) => {
                                  if (el) studMaterialBtnRefs.current.set(index, el);
                                  else studMaterialBtnRefs.current.delete(index);
                                }}
                                onClick={() => handleOpenStudPicker(index)}
                                className="rounded border border-[var(--theme-accent)] px-1.5 py-0.5 text-[var(--theme-accent)] hover:bg-[var(--theme-hover-strong)]"
                              >
                                {studMaterial?.name ?? "Kies stijlmateriaal"}
                              </button>
                              <label className="flex items-center gap-1 text-on-surface-muted">
                                B:
                                <input
                                  type="number"
                                  min="1"
                                  value={layer.stud.width || ""}
                                  onChange={(e) => handleStudWidthChange(index, e.target.value)}
                                  className="w-12 rounded border border-[var(--oaec-border)] bg-transparent px-1 py-0.5 text-right text-xs tabular-nums focus:border-primary focus:outline-none"
                                />
                                mm
                              </label>
                              <label className="flex items-center gap-1 text-on-surface-muted">
                                h.o.h.:
                                <input
                                  type="number"
                                  min="1"
                                  value={layer.stud.spacing || ""}
                                  onChange={(e) => handleStudSpacingChange(index, e.target.value)}
                                  className="w-14 rounded border border-[var(--oaec-border)] bg-transparent px-1 py-0.5 text-right text-xs tabular-nums focus:border-primary focus:outline-none"
                                />
                                mm
                              </label>
                              {layerResult?.studFraction !== undefined && (
                                <span className="ml-auto text-on-surface-muted">
                                  f<sub>stijl</sub> = {(layerResult.studFraction * 100).toFixed(1)}%
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Dikte */}
                        <td className="py-1 text-right">
                          {material?.sdFixed !== null &&
                          material?.sdFixed !== undefined ? (
                            <span
                              className="text-xs tabular-nums text-on-surface-muted"
                              title="Vaste sd-waarde (productspecificatie)"
                            >
                              {"sd=" + material.sdFixed + " m"}
                            </span>
                          ) : (
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={layer.thickness || ""}
                              onChange={(e) =>
                                handleThicknessChange(index, e.target.value)
                              }
                              className="w-20 rounded border border-[var(--oaec-border)] px-2 py-1 text-right text-sm focus:border-primary focus:outline-none"
                              placeholder="0"
                            />
                          )}
                        </td>

                        {/* Lambda: automatisch / nat / droog (msg_49309d90d4ca punt 5) */}
                        <td className="py-1 pl-2 text-right">
                          {material && (
                            <LambdaModeSelect
                              value={layer.lambdaMode}
                              condition={layerResult?.lambdaCondition}
                              warning={layerResult?.lambdaWarning}
                              onChange={(mode) => handleLambdaModeChange(index, mode)}
                            />
                          )}
                        </td>

                        {/* R-waarde */}
                        <td className="py-1 text-right tabular-nums text-on-surface-secondary">
                          {layerResult ? layerResult.r.toFixed(3) : "\u2014"}
                          {layerResult?.rEffective !== undefined && (
                            <span className="block text-[10px] text-[var(--theme-accent)]" title="Effectieve R (incl. stijlcorrectie)">
                              eff.
                            </span>
                          )}
                        </td>

                        {/* Verwijderen */}
                        <td className="py-1 text-center">
                          <button
                            onClick={() => handleRemoveLayer(index)}
                            className="rounded p-0.5 text-on-surface-muted hover:bg-red-600/15 hover:text-red-400"
                            title="Verwijder laag"
                          >
                            <svg
                              className="h-3.5 w-3.5"
                              viewBox="0 0 20 20"
                              fill="currentColor"
                            >
                              <path
                                fillRule="evenodd"
                                d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                                clipRule="evenodd"
                              />
                            </svg>
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                  {/* Rse */}
                  <tr className="text-on-surface-muted">
                    <td />
                    <td className="py-1 text-xs italic">
                      Buitenoppervlakteweerstand (Rse)
                    </td>
                    <td />
                    <td />
                    <td className="py-1 text-right tabular-nums">
                      {rcResult.rSe.toFixed(2)}
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>

              {/* Laag toevoegen */}
              <button
                onClick={handleAddLayer}
                className="mt-2 w-full rounded border border-dashed border-[var(--oaec-border)] px-3 py-1.5 text-sm text-on-surface-muted hover:border-[var(--oaec-border)] hover:bg-[var(--oaec-hover)] hover:text-on-surface-secondary"
              >
                + Laag toevoegen
              </button>
            </div>
          </div>

          {/* Bevestigingsmiddelen */}
          <div className="rounded-lg border border-[var(--oaec-border)] bg-[var(--oaec-bg-lighter)]">
            <div className="flex items-center justify-between border-b border-[var(--oaec-border)] px-4 py-2.5">
              <h3 className="text-sm font-semibold text-on-surface-secondary">
                Bevestigingsmiddelen (ISO 6946 Annex F)
              </h3>
              <label className="flex items-center gap-2 text-xs text-on-surface-muted">
                <input
                  type="checkbox"
                  checked={fastenerEnabled}
                  onChange={(e) => setFastenerEnabled(e.target.checked)}
                  className="rounded border-[var(--oaec-border)]"
                />
                Correctie toepassen
              </label>
            </div>

            {fastenerEnabled && (
              <div className="px-4 py-3">
                <div className="grid grid-cols-4 gap-3">
                  <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                    <span>Materiaal</span>
                    <select
                      value={fastenerMaterialIndex}
                      onChange={(e) => setFastenerMaterialIndex(Number(e.target.value))}
                      className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm focus:border-primary focus:outline-none"
                    >
                      {FASTENER_MATERIALS.map((m, i) => (
                        <option key={m.label} value={i}>
                          {m.label} ({"\u03BB"}={m.lambdaFastener})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                    <span>Diameter [mm]</span>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      value={fastenerDiameter}
                      onChange={(e) => setFastenerDiameter(Number(e.target.value) || 0)}
                      className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                    <span>Aantal / m²</span>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={fastenerCountPerM2}
                      onChange={(e) => setFastenerCountPerM2(Number(e.target.value) || 0)}
                      className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                    <span>Doorsnijding [mm]</span>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={fastenerPenetration || ""}
                      onChange={(e) => setFastenerPenetration(Number(e.target.value) || 0)}
                      placeholder="= isolatiedikte"
                      className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                    />
                  </label>
                </div>
                {deltaUf > 0 && (
                  <div className="mt-2 text-xs text-on-surface-muted">
                    {"\u0394"}U<sub>f</sub> = <strong className="text-on-surface">{deltaUf.toFixed(4)}</strong> W/(m²·K)
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dampspanning (Glaser) */}
          <div className="rounded-lg border border-[var(--oaec-border)] bg-[var(--oaec-bg-lighter)]">
            <div className="flex items-center justify-between border-b border-[var(--oaec-border)] px-4 py-2.5">
              <h3 className="text-sm font-semibold text-on-surface-secondary">
                Dampspanning (Glaser-methode)
                {glaserResult.sectionLabel && (
                  <span className="ml-2 text-xs font-normal text-[var(--theme-accent)]">
                    — {glaserResult.sectionLabel}
                  </span>
                )}
              </h3>
              {glaserResult.hasCondensation && glaserNote.tone === "bad" ? (
                <span className="flex items-center gap-1.5 rounded-full bg-red-600/20 px-2.5 py-0.5 text-xs font-medium text-red-400">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-red-600/150" />
                  {glaserNote.badge}
                </span>
              ) : glaserResult.hasCondensation ? (
                <span className="flex items-center gap-1.5 rounded-full oa-badge-warning px-2.5 py-0.5 text-xs font-medium">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--theme-warning)]" />
                  {glaserNote.badge}
                </span>
              ) : (
                glaserResult.totalThickness > 0 && (
                  <span className="flex items-center gap-1.5 rounded-full bg-green-600/15 px-2.5 py-0.5 text-xs font-medium text-green-400">
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-green-600/100" />
                    Geen condensatie
                  </span>
                )
              )}
            </div>

            <div className="px-4 py-3">
              {/* Klimaatcondities */}
              <div className="mb-4 grid grid-cols-4 gap-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                  <span>
                    Temp. binnen [°C]
                  </span>
                  <input
                    type="number"
                    step="1"
                    value={thetaI}
                    onChange={(e) => setThetaI(Number(e.target.value) || 0)}
                    className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                  <span>
                    RV binnen [%]
                  </span>
                  <input
                    type="number"
                    step="5"
                    min="0"
                    max="100"
                    value={rhI}
                    onChange={(e) => setRhI(Number(e.target.value) || 0)}
                    className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                  <span>
                    Temp. buiten [°C]
                  </span>
                  <input
                    type="number"
                    step="1"
                    value={thetaE}
                    onChange={(e) => setThetaE(Number(e.target.value) || 0)}
                    className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                  <span>
                    RV buiten [%]
                  </span>
                  <input
                    type="number"
                    step="5"
                    min="0"
                    max="100"
                    value={rhE}
                    onChange={(e) => setRhE(Number(e.target.value) || 0)}
                    className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                  />
                </label>
              </div>

              {/* Diagram */}
              <GlaserDiagram
                result={glaserResult}
                thetaI={thetaI}
                thetaE={thetaE}
              />
              <p
                className={`mt-2 text-xs ${
                  glaserResult.hasCondensation
                    ? "rounded oa-warning-box px-3 py-2"
                    : "text-on-surface-muted"
                }`}
                data-testid="glaser-balance-note"
              >
                <strong>Indicatief (stationair).</strong> {glaserNote.text}
              </p>
            </div>
          </div>

          {/* Jaarlijkse vochtbalans */}
          {(moistureResult || !moistureApplies) && (
            <div className="rounded-lg border border-[var(--oaec-border)] bg-[var(--oaec-bg-lighter)]">
              <div className="flex items-center justify-between border-b border-[var(--oaec-border)] px-4 py-2.5">
                <h3 className="text-sm font-semibold text-on-surface-secondary">
                  Jaarlijkse vochtbalans (NEN-EN-ISO 13788)
                </h3>
                {!moistureResult ? (
                  <span className="flex items-center gap-1.5 rounded-full bg-[var(--oaec-border)] px-2.5 py-0.5 text-xs font-medium text-on-surface-muted">
                    N.v.t.
                  </span>
                ) : moistureResult.hasRisk ? (
                  <span className="flex items-center gap-1.5 rounded-full bg-red-600/20 px-2.5 py-0.5 text-xs font-medium text-red-400">
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-red-600/150" />
                    Schimmelrisico
                  </span>
                ) : moistureResult.maxMa > 0.1 ? (
                  <span className="flex items-center gap-1.5 rounded-full oa-badge-warning px-2.5 py-0.5 text-xs font-medium">
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--theme-warning)]" />
                    Tijdelijk vocht
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 rounded-full bg-green-600/15 px-2.5 py-0.5 text-xs font-medium text-green-400">
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-green-600/100" />
                    Geen vocht
                  </span>
                )}
              </div>
              <div className="px-4 py-3">
                {/* Klimaatkeuze — één dropdown (voedt uitsluitend de vochtbalans) */}
                <div className="mb-4 grid grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                    <span>Grenst aan</span>
                    <select
                      value={boundaryType}
                      onChange={(e) => setBoundaryType(e.target.value as BoundaryType)}
                      className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm focus:border-primary focus:outline-none"
                    >
                      {Object.entries(BOUNDARY_TYPE_LABELS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {moistureApplies && (
                  <div className="col-span-2">
                  <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                    <span>Klimaat (jaarbalans)</span>
                    <select
                      value={climateValue}
                      onChange={(e) => setClimateValue(e.target.value)}
                      className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm focus:border-primary focus:outline-none"
                    >
                      <option value={CLIMATE_FORFAITAIR}>
                        Forfaitair (norm)
                      </option>
                      {climateGroups.map((group) => (
                        <optgroup key={group} label={group}>
                          {climateOptions
                            .filter((o) => o.group === group)
                            .map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  </div>
                  )}
                </div>
                {!moistureResult && (
                  <p className="text-xs text-on-surface-muted">
                    {YEARLY_MOISTURE_NOT_APPLICABLE_NOTE} Kies &quot;Buiten&quot; als de
                    constructie aan buitenlucht grenst.
                  </p>
                )}
                {moistureResult && (
                <>
                {/* Binnenklimaat (jaarbalans) */}
                <div className="mb-4 grid grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                    <span>Binnenklimaat (jaarbalans)</span>
                    <select
                      value={moistureMode}
                      onChange={(e) =>
                        setMoistureMode(e.target.value as "roomType" | "class" | "custom")
                      }
                      className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm focus:border-primary focus:outline-none"
                    >
                      <option value="roomType">Type ruimte</option>
                      <option value="class">Vochtklasse</option>
                      <option value="custom">Eigen binnenklimaat (θi + RV constant)</option>
                    </select>
                  </label>
                  {moistureMode === "roomType" && (
                    <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                      <span>Type ruimte</span>
                      <select
                        value={roomTypeId}
                        onChange={(e) => {
                          setRoomTypeId(e.target.value);
                          const room = getRoomType(e.target.value);
                          if (room) setHumidityClass(room.humidityClass);
                        }}
                        className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm focus:border-primary focus:outline-none"
                      >
                        {ROOM_TYPE_OPTIONS.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {moistureMode !== "custom" ? (
                    <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                      <span>Vochtklasse</span>
                      <select
                        value={humidityClass}
                        onChange={(e) => setHumidityClass(Number(e.target.value) as HumidityClass)}
                        className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm focus:border-primary focus:outline-none"
                      >
                        {HUMIDITY_CLASSES.map((c) => (
                          <option key={c} value={c}>
                            {`Klasse ${c} - ${HUMIDITY_CLASS_EXAMPLES[c]}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <div className="col-span-2 self-end text-xs text-on-surface-muted">
                      Gebruikt θi = {thetaI} °C en RV = {rhI} % uit de Glaser-invoer, constant
                      over het jaar.
                    </div>
                  )}
                </div>
                {climateUnavailable && (
                  <div className="mb-3 rounded oa-warning-box px-3 py-2 text-xs">
                    Voor deze selectie is nog geen klimaatdata beschikbaar;
                    forfaitaire norm-reeks gebruikt.
                  </div>
                )}
                <MoistureYearTable result={moistureResult} />
                </>
                )}
              </div>
            </div>
          )}

          {/* Resultaten */}
          <div className="rounded-lg border border-[var(--oaec-border)] bg-[var(--oaec-bg-lighter)] px-4 py-3">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-6 text-sm">
                  <span className="text-on-surface-muted">
                    Rc ={" "}
                    <strong className="text-on-surface">
                      {rcResult.rc.toFixed(2)}
                    </strong>{" "}
                    m{"²"}K/W
                  </span>
                  <span className="text-on-surface-muted">
                    R<sub>totaal</sub> ={" "}
                    <strong className="text-on-surface">
                      {rcResult.rTotal.toFixed(2)}
                    </strong>{" "}
                    m{"²"}K/W
                  </span>
                  <span className="text-on-surface-muted">
                    U ={" "}
                    <strong className="text-on-surface">
                      {rcResult.uValue.toFixed(3)}
                    </strong>{" "}
                    W/m{"²"}K
                  </span>
                  {deltaUf > 0 && (
                    <span className="text-on-surface-muted">
                      U<sub>corr</sub> ={" "}
                      <strong className="text-on-surface">
                        {uCorrected.toFixed(3)}
                      </strong>{" "}
                      W/m{"²"}K
                    </span>
                  )}
                </div>

                {/* Inhomogene lagen detail */}
                {hasInhomogeneous && rcResult.rUpper !== undefined && rcResult.rLower !== undefined && (
                  <div className="flex items-center gap-4 text-xs text-on-surface-muted">
                    <span>
                      R{"'"} = <strong>{rcResult.rUpper.toFixed(3)}</strong> m{"²"}K/W
                    </span>
                    <span>
                      R{"\u2033"} = <strong>{rcResult.rLower.toFixed(3)}</strong> m{"²"}K/W
                    </span>
                    <span>
                      R{"'"}/R{"\u2033"} ={" "}
                      <strong className={rcResult.ratio !== undefined && rcResult.ratio < 1.5 ? "text-green-400" : "text-red-400"}>
                        {rcResult.ratio?.toFixed(3)}
                      </strong>
                      {rcResult.ratio !== undefined && (
                        <span className="ml-1">
                          {rcResult.ratio < 1.5 ? "\u2714" : "\u2718 > 1.5"}
                        </span>
                      )}
                    </span>
                    {deltaUf > 0 && (
                      <span>
                        {"\u0394"}U<sub>f</sub> = <strong>{deltaUf.toFixed(4)}</strong>
                      </span>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <span
                    className={`inline-block h-2 w-2 rounded-full ${
                      meetsRequirement ? "bg-green-600/100" : "bg-red-600/150"
                    }`}
                  />
                  <span className="text-xs text-on-surface-muted">
                    Bouwbesluit 2024: Rc {"≥"} {rcMin} m{"²"}K/W
                    {meetsRequirement ? " \u2714" : " \u2718"}
                  </span>
                </div>

                {(rcResult.lambdaNotes?.length ?? 0) > 0 && (
                  <ul className="text-xs text-on-surface-muted" data-testid="lambda-notes">
                    {rcResult.lambdaNotes?.map((note) => (
                      <li
                        key={note}
                        className={isLambdaWarning(note) ? "font-medium text-amber-600" : undefined}
                      >
                        {note}
                      </li>
                    ))}
                  </ul>
                )}

                {editedCatalogueU != null && uDiffers(editedCatalogueU, rcResult.uValue) && (
                  <p className="text-xs text-on-surface-muted" data-testid="catalogue-u-note">
                    Catalogus-U (vast, gebruikt in de warmteverliesberekening):{" "}
                    {editedCatalogueU.toFixed(2)} W/m{"²"}K. {CATALOGUE_U_NOTE}
                  </p>
                )}

                <DynamicThermalBlock result={dynamicResult} />
              </div>

              <div className="flex items-center gap-2">
                {saved && (
                  <span className="text-xs text-green-400">
                    Opgeslagen!
                  </span>
                )}
                <Button
                  variant="secondary"
                  onClick={handleGenerateReport}
                  disabled={isGenerating || !layers.some((l) => l.materialId)}
                  size="md"
                >
                  {isGenerating ? "Genereren..." : "Genereer rapport"}
                </Button>
                {!editId && !editProjectId && (
                  <Button
                    variant="secondary"
                    onClick={handleSaveToProject}
                    disabled={!canSave}
                    size="md"
                  >
                    Opslaan in project
                  </Button>
                )}
                <Button
                  onClick={handleSave}
                  disabled={!canSave}
                  size="md"
                >
                  {editId || editProjectId ? "Opslaan" : "Opslaan in bibliotheek"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* MaterialPicker portal */}
      {pickerIndex !== null && (
        <MaterialPicker
          anchorRect={pickerRect}
          onSelect={handleSelectMaterial}
          onClose={handleClosePicker}
        />
      )}

      {/* Stud MaterialPicker portal */}
      {studPickerIndex !== null && (
        <MaterialPicker
          anchorRect={studPickerRect}
          onSelect={handleSelectStudMaterial}
          onClose={handleCloseStudPicker}
        />
      )}
    </div>
  );
}
