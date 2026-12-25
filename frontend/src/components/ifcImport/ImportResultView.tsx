import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";

import { decodeEmbeddedIfc, type IfcAnalyseResponse, type QcFinding } from "../../lib/ifcAnalyse";
import { bengImportSummary, type BengCheck } from "../../lib/bengImport";
import { defaultViewerMode } from "../../lib/bengShell";
import {
  IMPORT_DESTINATIONS,
  canTakeOver,
  defaultSelection,
  type DestinationStatus,
  type ImportDestinationId,
} from "../../lib/ifcImportDestinations";
import { filterApprovedRooms, type FilteredImport } from "../../lib/ifcImportFilter";
import {
  ORIENTATION_LABEL,
  adjacentLabel,
  defaultApproved,
  envelopeArea,
  findingsForRoom,
  openingArea,
  realRooms,
  roomSurfaces,
  roomVolume,
  totalFloorArea,
} from "../../lib/ifcImportView";
import { catalogDesignUDifferences, catalogEntryUValue, designUText } from "../../lib/designU";
import type { CatalogEntry, ThermalImportResult, ThermalRoom } from "../../lib/thermalImport";
import { qcCodeText } from "../../lib/qcCodeTexts";
import { openingTypeLabel } from "../../lib/thermalImport";
import { Card } from "../ui/Card";
import { buildViewModel, type ViewSurface } from "../../lib/ifcImportGeometry";
import { ConfirmModal } from "./ConfirmModal";

// three/@thatopen/web-ifc zitten in een eigen chunk: pas laden als de viewer opent.
const IfcImportViewer3D = lazy(() =>
  import("./IfcImportViewer3D").then((m) => ({ default: m.IfcImportViewer3D })),
);

const fmt = (n: number | undefined, digits = 1): string =>
  n == null ? "-" : n.toLocaleString("nl-NL", { minimumFractionDigits: digits, maximumFractionDigits: digits });

const VERDICT_STYLE: Record<string, string> = {
  ok: "border-green-500 text-green-500",
  waarschuwing: "border-amber-500 text-amber-500",
  blokkerend: "border-red-400 text-red-400",
};
const VERDICT_LABEL: Record<string, string> = {
  ok: "Bevindingen: in orde",
  waarschuwing: "Bevindingen: waarschuwingen",
  blokkerend: "Bevindingen: blokkerend",
};

const ENVELOPE_HINT =
  "Som van het bruto oppervlak van alle vlakken naar buiten, grond, water en onverwarmde ruimten.";

/** Melding bij opbouwen waarvan de berekende U meer dan 10 % van het model afwijkt. */
function DesignUNote({ catalog }: { catalog: CatalogEntry[] }) {
  const differences = catalogDesignUDifferences(catalog);
  if (differences.length === 0) return null;
  return (
    <div
      className="mb-3 rounded-md border border-amber-500 px-3 py-2 text-sm text-on-surface-secondary"
      data-testid="design-u-note"
    >
      <p className="font-medium text-amber-500">
        Berekende U wijkt meer dan 10 % af van de ontwerp-U in het model. De berekening gebruikt de
        berekende U.
      </p>
      <ul className="mt-1 list-disc pl-5 text-xs">
        {differences.map((d, i) => (
          <li key={i}>{designUText(d)}</li>
        ))}
      </ul>
    </div>
  );
}

interface Props {
  response: IfcAnalyseResponse;
  importResult: ThermalImportResult;
  /** Aantal ruimten dat het project nu al heeft (bepaalt "Vervangen"). */
  existingRoomCount: number;
  /** Het geuploade IFC (alleen voor de 3D-weergave); null na herladen. */
  ifcFile?: File | null;
  onImport: (
    filtered: FilteredImport,
    approvedIds: string[],
    destinations: ImportDestinationId[],
  ) => void;
  /** Status van de BENG-import uit dezelfde analyse (alleen met BENG-uitvoer). */
  bengCheck?: BengCheck | null;
}

export function ImportResultView({
  response,
  importResult,
  existingRoomCount,
  ifcFile = null,
  onImport,
  bengCheck = null,
}: Props) {
  const { thermal, qc } = response;
  const rooms = useMemo(() => realRooms(thermal), [thermal]);
  const [approved, setApproved] = useState<Set<string>>(() =>
    defaultApproved(thermal, qc.findings),
  );
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  const [viewerOpen, setViewerOpen] = useState(true);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [selectedSurface, setSelectedSurface] = useState<ViewSurface | null>(null);
  const bengShell = useMemo(
    () => (response.beng_ifc ? decodeEmbeddedIfc(response.beng_ifc) : null),
    [response.beng_ifc],
  );
  const initialViewerMode = defaultViewerMode({
    hasBengShell: !!bengShell,
    teControleren: bengCheck?.phase === "ready" && bengCheck.result.te_controleren,
  });
  const viewModel = useMemo(
    () => buildViewModel(thermal, qc.findings, importResult.construction_catalog),
    [thermal, qc.findings, importResult.construction_catalog],
  );

  const selectSurfaceFrom3d = (s: ViewSurface | null) => {
    setSelectedSurface(s);
    if (!s) return;
    setSelectedRoomId(s.roomIds[0] ?? null);
    setExpanded((prev) => new Set([...prev, ...s.roomIds]));
  };

  useEffect(() => {
    if (!selectedSurface) return;
    const id = selectedSurface.constructionIds[0];
    const el = document.querySelector(`[data-surface-id="${id}"]`);
    (el as HTMLElement | null)?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [selectedSurface]);

  const blockingFindings = qc.findings.filter((f) => f.severity === "blocking");
  const warningFindings = qc.findings.filter((f) => f.severity === "warning");
  const infoFindings = qc.findings.filter((f) => f.severity === "info");
  const numberById = useMemo(
    () => new Map((response.rooms_extra ?? []).map((r) => [r.room_id, r.number])),
    [response.rooms_extra],
  );

  const toggleApproved = (id: string) =>
    setApproved((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allApproved = rooms.length > 0 && rooms.every((r) => approved.has(r.id));
  const toggleAll = () =>
    setApproved(allApproved ? new Set() : new Set(rooms.map((r) => r.id)));

  const toggleExpanded = (id: string, forceOpen = false) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (forceOpen || !next.has(id)) next.add(id);
      else next.delete(id);
      return next;
    });

  const jumpToRoom = (id: string) => {
    toggleExpanded(id, true);
    rowRefs.current.get(id)?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  };

  const filtered = useMemo(
    () => filterApprovedRooms(thermal, importResult, approved),
    [thermal, importResult, approved],
  );
  const relevantBlocking = blockingFindings.filter(
    (f) => !f.room_id || approved.has(f.room_id),
  );
  const statuses = useMemo(() => {
    const ctx = {
      filtered,
      approvedCount: approved.size,
      blockingCount: relevantBlocking.length,
      bengCheck,
    };
    return Object.fromEntries(IMPORT_DESTINATIONS.map((d) => [d.id, d.status(ctx)])) as Record<
      ImportDestinationId,
      DestinationStatus
    >;
  }, [filtered, approved.size, relevantBlocking.length, bengCheck]);
  // null = nog niet door de gebruiker aangepast: volg de begin-keuze (die
  // verandert nog als de BENG-status binnenkomt).
  const [chosenByUser, setChosen] = useState<Set<ImportDestinationId> | null>(null);
  const chosen = new Set(
    [...(chosenByUser ?? defaultSelection(statuses))].filter((id) => canTakeOver(id, statuses[id])),
  );
  const toggleDestination = (id: ImportDestinationId) => {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChosen(next);
  };
  const chosenList = IMPORT_DESTINATIONS.map((d) => d.id).filter((id) => chosen.has(id));
  const toWarmteverlies = chosen.has("warmteverlies");

  const needsConfirm =
    toWarmteverlies &&
    (relevantBlocking.length > 0 ||
      filtered.orphanedHeatedCount > 0 ||
      filtered.orphanedUnheatedCount > 0 ||
      existingRoomCount > 0);

  const handleImportClick = () => {
    if (needsConfirm) setConfirming(true);
    else onImport(filtered, [...approved], chosenList);
  };

  return (
    <div className="flex flex-col gap-5">
      <Card title="Samenvatting">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-4">
          <Stat label="Bestand" value={response.source_filename} />
          <Stat label="Engine" value={`${response.engine.name} ${response.engine.version}`} />
          <Stat label="Ruimten" value={String(rooms.length)} testId="stat-rooms" />
          <Stat label="Vloeroppervlak" value={`${fmt(totalFloorArea(rooms))} m²`} />
          <Stat
            label="Schilsom"
            value={`${fmt(envelopeArea(thermal))} m²`}
            title={ENVELOPE_HINT}
          />
        </dl>
        <p
          data-testid="verdict-badge"
          className={`mt-4 inline-block rounded-full border px-3 py-1 text-xs font-medium ${VERDICT_STYLE[qc.verdict] ?? ""}`}
        >
          {VERDICT_LABEL[qc.verdict] ?? qc.verdict}
        </p>
        <p className="mt-2 text-sm text-on-surface-secondary" data-testid="modelcheck">
          Modelcheck: {qc.modelcheck?.verdict ?? "-"}
          {(qc.modelcheck?.failed_rules.length ?? 0) > 0 &&
            ` (niet gehaald: ${qc.modelcheck?.failed_rules.join(", ")})`}
        </p>
        <p className="mt-1 text-sm text-on-surface-secondary" data-testid="qc-counts">
          Blokkerend {qc.counts?.blocking ?? blockingFindings.length} · Waarschuwingen{" "}
          {qc.counts?.warning ?? warningFindings.length} · Info{" "}
          {qc.counts?.info ?? infoFindings.length}
        </p>
        <FindingGroups
          title="Blokkerend"
          tone="text-red-400"
          findings={blockingFindings}
          rooms={thermal.rooms}
          onJump={jumpToRoom}
        />
        <FindingGroups
          title="Waarschuwingen"
          tone="text-amber-500"
          collapsible
          findings={warningFindings}
          rooms={thermal.rooms}
          onJump={jumpToRoom}
        />
        <FindingGroups
          title="Info"
          tone="text-on-surface-secondary"
          collapsible
          previewGroups={0}
          findings={infoFindings}
          rooms={thermal.rooms}
          onJump={jumpToRoom}
        />
      </Card>

      <div className={viewerOpen ? "grid gap-5 2xl:grid-cols-2" : ""}>
      <Card title="Ruimten">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="rooms-table">
            <thead className="text-xs text-on-surface-muted">
              <tr>
                <th className="py-1 pr-2">
                  <input
                    type="checkbox"
                    aria-label="Alles goedkeuren"
                    checked={allApproved}
                    onChange={toggleAll}
                  />
                </th>
                <th className="pr-3">Nr.</th>
                <th className="pr-3">Naam</th>
                <th className="pr-3">Verdieping</th>
                <th className="pr-3 text-right">Vloer m²</th>
                <th className="pr-3 text-right">Hoogte m</th>
                <th className="pr-3 text-right">Volume m³</th>
                <th className="pr-3">Verwarmd</th>
                <th className="pr-3 text-right">QC</th>
              </tr>
            </thead>
            <tbody>
              {rooms.map((room) => (
                <RoomRows
                  key={room.id}
                  room={room}
                  response={response}
                  checked={approved.has(room.id)}
                  open={expanded.has(room.id)}
                  selected={selectedRoomId === room.id}
                  selectedSurface={selectedSurface}
                  onSelectSurface={(sid) => {
                    setSelectedRoomId(room.id);
                    setSelectedSurface(
                      viewModel.surfaces.find((v) => v.constructionIds.includes(sid)) ?? null,
                    );
                  }}
                  onSelectRoom={() => setSelectedRoomId(room.id)}
                  onCheck={() => toggleApproved(room.id)}
                  onToggle={() => toggleExpanded(room.id)}
                  number={numberById.get(room.id) ?? null}
                  register={(el) => {
                    if (el) rowRefs.current.set(room.id, el);
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="2xl:sticky 2xl:top-4 2xl:self-start">
        {bengCheck && <BengCheckStrip check={bengCheck} hasShell={!!bengShell} />}
        <Card title="3D-controle">
          <button
            type="button"
            className="mb-2 text-xs underline"
            aria-expanded={viewerOpen}
            onClick={() => setViewerOpen((v) => !v)}
          >
            {viewerOpen ? "Inklappen" : "3D-weergave tonen"}
          </button>
          {viewerOpen && (
            <Suspense fallback={<p className="text-sm text-on-surface-muted">3D-viewer laden…</p>}>
              <IfcImportViewer3D
                model={viewModel}
                file={ifcFile}
                response={response}
                selectedRoomId={selectedRoomId}
                selectedSurfaceId={selectedSurface?.id ?? null}
                onSelectSurface={selectSurfaceFrom3d}
                bengShell={bengShell}
                initialMode={initialViewerMode}
                bengDoc={response.beng}
              />
            </Suspense>
          )}
        </Card>
      </div>
      </div>

      <Card title="Constructies">
        <DesignUNote catalog={importResult.construction_catalog} />
        <table className="w-full text-left text-sm" data-testid="constructions-table">
          <thead className="text-xs text-on-surface-muted">
            <tr>
              <th className="py-1 pr-3">Beschrijving</th>
              <th className="pr-3">Lagen</th>
              <th className="pr-3 text-right">U uit lagen</th>
              <th className="pr-3 text-right">Ontwerp-U model</th>
              <th className="pr-3 text-right">Vlakken</th>
              <th className="text-right">m²</th>
            </tr>
          </thead>
          <tbody>
            {importResult.construction_catalog.map((e) => (
              <tr key={e.id} className="border-t border-[var(--oaec-border-subtle)] align-top">
                <td className="py-1 pr-3 text-on-surface">{e.description}</td>
                <td className="pr-3 text-on-surface-secondary">
                  {e.layers.length === 0
                    ? "-"
                    : e.layers.map((l) => `${l.material} ${fmt(l.thickness_mm, 0)} mm`).join(", ")}
                </td>
                <td className="pr-3 text-right">{fmt(catalogEntryUValue(e) ?? undefined, 3)}</td>
                <td className="pr-3 text-right">
                  {(e.design_u_values ?? []).map((d) => fmt(d.u_value, 3)).join(" / ") || "-"}
                </td>
                <td className="pr-3 text-right">{e.surface_count}</td>
                <td className="text-right">{fmt(e.total_area_m2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <DestinationPicker statuses={statuses} chosen={chosen} onToggle={toggleDestination} />

      <div className="flex items-center gap-4">
        <button
          type="button"
          disabled={chosen.size === 0}
          onClick={handleImportClick}
          data-testid="import-button"
          className="rounded bg-primary px-5 py-2 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          Overnemen in project
        </button>
        <span className="text-sm text-on-surface-secondary">
          {approved.size} van {rooms.length} ruimten goedgekeurd
          {chosen.size === 0 && " · kies minstens een bestemming"}
        </span>
      </div>

      <ConfirmModal
        open={confirming}
        notices={{
          blocking: relevantBlocking.map((f) => f.message),
          orphanedHeated: filtered.orphanedHeatedCount,
          orphanedUnheated: filtered.orphanedUnheatedCount,
          existingRoomCount,
          replacesExisting: existingRoomCount > 0,
          approvedCount: approved.size,
        }}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          onImport(filtered, [...approved], chosenList);
        }}
      />
    </div>
  );
}

function Stat({
  label,
  value,
  title,
  testId,
}: {
  label: string;
  value: string;
  title?: string;
  testId?: string;
}) {
  return (
    <div title={title}>
      <dt className="text-xs text-on-surface-muted">{label}</dt>
      <dd className="font-medium text-on-surface" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

const COLLAPSED_PREVIEW_GROUPS = 3;

export interface FindingGroup {
  code: string;
  /** Som van `count` (een bevinding zonder count telt als 1). */
  count: number;
  modellerAction: boolean;
  message: string;
  roomIds: string[];
}

/** Groepeer bevindingen per code, in volgorde van eerste voorkomen. */
export function groupFindings(findings: QcFinding[]): FindingGroup[] {
  const groups = new Map<string, FindingGroup>();
  for (const f of findings) {
    const g = groups.get(f.code) ?? {
      code: f.code,
      count: 0,
      modellerAction: false,
      message: f.message,
      roomIds: [],
    };
    g.count += f.count ?? 1;
    g.modellerAction = g.modellerAction || f.modeller_action;
    if (f.room_id && !g.roomIds.includes(f.room_id)) g.roomIds.push(f.room_id);
    groups.set(f.code, g);
  }
  return [...groups.values()];
}

function FindingGroups({
  title,
  tone,
  findings,
  rooms,
  onJump,
  collapsible = false,
  previewGroups = COLLAPSED_PREVIEW_GROUPS,
}: {
  title: string;
  tone: string;
  collapsible?: boolean;
  /** Aantal groepen dat zichtbaar is zolang de lijst dicht staat. */
  previewGroups?: number;
  findings: QcFinding[];
  rooms: ThermalRoom[];
  onJump: (roomId: string) => void;
}) {
  const [showAll, setShowAll] = useState(!collapsible);
  if (findings.length === 0) return null;
  const groups = groupFindings(findings);
  const shown = showAll ? groups : groups.slice(0, previewGroups);
  const roomName = (id: string) => rooms.find((r) => r.id === id)?.name;
  return (
    <div className="mt-4" data-testid={`findings-${title.toLowerCase()}`}>
      <h4 className={`text-sm font-medium ${tone}`}>
        {title} ({findings.length})
      </h4>
      <ul className="mt-1 flex flex-col gap-1 text-sm text-on-surface-secondary">
        {shown.map((g) => (
          <li key={g.code}>
            <span className="mr-1 font-mono text-xs text-on-surface-muted">{g.code}</span>
            {g.count > 1 && <span className="mr-1">×{g.count}</span>}
            {g.modellerAction && (
              <span className="mr-1 rounded-full border border-[var(--oaec-border-subtle)] px-2 text-xs">
                modelleur
              </span>
            )}
            {qcCodeText(g.code, g.message)}
            {g.roomIds.map((id) => (
              <button
                key={id}
                type="button"
                className="ml-2 underline"
                onClick={() => onJump(id)}
              >
                {roomName(id) ?? id}
              </button>
            ))}
          </li>
        ))}
      </ul>
      {collapsible && groups.length > previewGroups && (
        <button
          type="button"
          className="mt-1 text-xs underline"
          aria-expanded={showAll}
          onClick={() => setShowAll((v) => !v)}
        >
          {showAll ? "Toon minder" : `Toon alle ${groups.length}`}
        </button>
      )}
    </div>
  );
}

function RoomRows({
  selected,
  selectedSurface,
  onSelectSurface,
  onSelectRoom,
  room,
  response,
  checked,
  open,
  onCheck,
  onToggle,
  register,
  number,
}: {
  number: string | null;
  selected: boolean;
  selectedSurface: ViewSurface | null;
  onSelectSurface: (constructionId: string) => void;
  onSelectRoom: () => void;
  room: ThermalRoom;
  response: IfcAnalyseResponse;
  checked: boolean;
  open: boolean;
  onCheck: () => void;
  onToggle: () => void;
  register: (el: HTMLElement | null) => void;
}) {
  const findings = findingsForRoom(response.qc.findings, room.id);
  const blocking = findings.some((f) => f.severity === "blocking");
  return (
    <>
      <tr
        ref={register}
        className={`border-t border-[var(--oaec-border-subtle)] ${selected ? "bg-[var(--theme-accent-soft)]" : ""}`}
        data-testid="room-row"
      >
        <td className="py-1 pr-2">
          <input
            type="checkbox"
            aria-label={`Goedkeuren ${room.name}`}
            checked={checked}
            onChange={onCheck}
          />
        </td>
        <td className="pr-3 text-on-surface-muted">{number ?? "-"}</td>
        <td className="pr-3">
          <button type="button" className="text-left text-on-surface underline-offset-2 hover:underline" onClick={() => { onSelectRoom(); onToggle(); }} aria-expanded={open}>
            {open ? "▾" : "▸"} {room.name}
          </button>
        </td>
        <td className="pr-3">{room.level ?? "-"}</td>
        <td className="pr-3 text-right">{fmt(room.area_m2)}</td>
        <td className="pr-3 text-right">{fmt(room.height_m, 2)}</td>
        <td className="pr-3 text-right">{fmt(roomVolume(room))}</td>
        <td className="pr-3">{room.type === "heated" ? "Ja" : "Nee"}</td>
        <td className={`pr-3 text-right ${blocking ? "text-red-400" : ""}`}>{findings.length}</td>
      </tr>
      {open && (
        <tr>
          <td />
          <td colSpan={8} className="pb-3">
            <RoomDetail
              room={room}
              response={response}
              selectedSurface={selectedSurface}
              onSelectSurface={onSelectSurface}
            />
          </td>
        </tr>
      )}
    </>
  );
}

function RoomDetail({
  room,
  response,
  selectedSurface,
  onSelectSurface,
}: {
  room: ThermalRoom;
  response: IfcAnalyseResponse;
  selectedSurface: ViewSurface | null;
  onSelectSurface: (constructionId: string) => void;
}) {
  const { thermal } = response;
  const surfaces = roomSurfaces(thermal, room.id);
  if (surfaces.length === 0) {
    return <p className="text-sm text-on-surface-muted">Geen grensvlakken.</p>;
  }
  return (
    <table className="w-full text-left text-xs" data-testid="surface-table">
      <thead className="text-on-surface-muted">
        <tr>
          <th className="pr-3">Vlak</th>
          <th className="pr-3 text-right">m²</th>
          <th className="pr-3">Richting</th>
          <th className="pr-3">Grenst aan</th>
          <th>Constructie</th>
        </tr>
      </thead>
      <tbody>
        {surfaces.map((s) => (
          <tr
            key={s.construction.id}
            data-surface-id={s.construction.id}
            onClick={() => onSelectSurface(s.construction.id)}
            className={`cursor-pointer align-top ${
              selectedSurface?.constructionIds.includes(s.construction.id)
                ? "bg-[var(--theme-accent-soft)] outline outline-1 outline-amber-500"
                : ""
            }`}
          >
            <td className="pr-3">{ORIENTATION_LABEL[s.orientation]}</td>
            <td className="pr-3 text-right">{fmt(s.construction.gross_area_m2, 2)}</td>
            <td className="pr-3">{s.construction.compass ?? "-"}</td>
            <td className="pr-3">{adjacentLabel(thermal, s.otherRoomId)}</td>
            <td>
              {s.construction.revit_type_name ?? "-"}
              {(s.construction.layers ?? []).length > 0 && (
                <span className="text-on-surface-muted">
                  {" "}
                  ({(s.construction.layers ?? [])
                    .map((l) => `${l.material} ${fmt(l.thickness_mm, 0)} mm`)
                    .join(", ")}
                  )
                </span>
              )}
              {s.openings.map((o) => (
                <div key={o.id} className="text-on-surface-secondary">
                  {openingTypeLabel(o.type)} {fmt(openingArea(o), 2)} m²
                </div>
              ))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const MAX_MELDINGEN = 5;

/** BENG uit dezelfde analyse: status, meldingen en overnemen. */
export function BengCheckStrip({ check, hasShell }: { check: BengCheck; hasShell: boolean }) {
  if (check.phase === "loading") {
    return <p className="mb-3 text-sm text-on-surface-muted">BENG-import controleren…</p>;
  }
  if (check.phase === "error") {
    return (
      <p role="alert" className="mb-3 rounded-md border border-red-400 px-3 py-2 text-sm text-red-400">
        BENG-import uit dit IFC mislukt: {check.message}
      </p>
    );
  }
  const r = check.result;
  return (
    <div
      data-testid="beng-check"
      className={`mb-3 rounded-md border px-3 py-2 text-sm ${
        r.te_controleren || r.status === "onvolledig" ? "border-amber-500" : "border-green-500"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong>BENG-schil:</strong> {r.status}
          {r.te_controleren ? " (te controleren)" : ""} - {bengImportSummary(r)}
        </span>
      </div>
      {!hasShell && (
        <p className="mt-1 text-xs text-on-surface-muted">Geen 3D-schilmodel in deze analyse.</p>
      )}
      {r.meldingen.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-xs text-on-surface-secondary">
          {r.meldingen.slice(0, MAX_MELDINGEN).map((m) => (
            <li key={m}>{m}</li>
          ))}
          {r.meldingen.length > MAX_MELDINGEN && <li>en {r.meldingen.length - MAX_MELDINGEN} meer</li>}
        </ul>
      )}
    </div>
  );
}

const STATE_LABEL: Record<DestinationStatus["state"], string> = {
  compleet: "compleet",
  onvolledig: "onvolledig",
  te_controleren: "te controleren",
  niet_beschikbaar: "niet beschikbaar",
  bezig: "bezig",
  fout: "fout",
};
const STATE_STYLE: Record<DestinationStatus["state"], string> = {
  compleet: "text-green-500",
  onvolledig: "text-amber-500",
  te_controleren: "text-amber-500",
  niet_beschikbaar: "text-on-surface-muted",
  bezig: "text-on-surface-muted",
  fout: "text-red-400",
};

/** Bestemmingskeuze bij overnemen, met de eigen status per bestemming. */
export function DestinationPicker({
  statuses,
  chosen,
  onToggle,
}: {
  statuses: Record<ImportDestinationId, DestinationStatus>;
  chosen: ReadonlySet<ImportDestinationId>;
  onToggle: (id: ImportDestinationId) => void;
}) {
  return (
    <Card title="Overnemen naar">
      <ul className="flex flex-col gap-3" data-testid="destination-picker">
        {IMPORT_DESTINATIONS.map((d) => {
          const st = statuses[d.id];
          const enabled = canTakeOver(d.id, st);
          return (
            <li key={d.id} data-destination={d.id} data-state={st.state} className="text-sm">
              <label className={`flex items-start gap-2 ${enabled ? "" : "opacity-60"}`}>
                <input
                  type="checkbox"
                  className="mt-0.5"
                  disabled={!enabled}
                  checked={chosen.has(d.id)}
                  onChange={() => onToggle(d.id)}
                />
                <span>
                  <span className="font-medium text-on-surface">{d.label}</span>{" "}
                  <span className={STATE_STYLE[st.state]}>({STATE_LABEL[st.state]})</span>
                  <span className="block text-xs text-on-surface-secondary">{st.summary}</span>
                </span>
              </label>
              {st.ontbrekend.length > 0 && (
                <div className="ml-6 mt-1 text-xs">
                  <span className="text-on-surface-muted">Ontbreekt:</span>
                  <ul className="list-disc pl-5 text-on-surface-secondary">
                    {st.ontbrekend.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </div>
              )}
              {st.meldingen.length > 0 && d.id !== "beng" && (
                <ul className="ml-6 mt-1 list-disc pl-5 text-xs text-amber-500">
                  {st.meldingen.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
