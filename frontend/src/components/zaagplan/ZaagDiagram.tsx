/**
 * Zaagplan — interactieve weergave van staven (1D) of platen (2D) met slepen.
 *
 * Slepen met pointer events: een stuk oppakken, boven een andere staaf of
 * de parkeerplaats loslaten. De pagina krijgt alleen de bedoeling door
 * (verplaats, parkeer, draai); of het mag, beslist `lib/zaagplan/handmatig.ts`.
 * Klikken selecteert; de toolbar en de toetsen R (draaien) en Delete
 * (parkeren) werken op de selectie, zodat de muis niet de enige weg is.
 * Kleuren komen uit `zaagplanSvg.ts`, dezelfde als in het PDF-rapport.
 */
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { effectieveMaat, gebruikteLengte1d } from "../../lib/zaagplan/model";
import { kleurIndexen, stukKleur, stukLabel } from "../../lib/zaagplan/zaagplanSvg";
import type { ZaagModus, ZaagPlaatsing, ZaagResultaat, ZaagStaaf, ZaagStuk, ZaagVoorraad } from "../../types/zaagplan";
import { Button } from "../ui/Button";

export interface ZaagDiagramProps {
  resultaat: ZaagResultaat;
  voorraad: ZaagVoorraad[];
  onVerplaats1d: (stukId: string, doelStaafId: string, index: number) => void;
  onVerplaats2d: (stukId: string, doelStaafId: string, x: number, y: number, gedraaid: boolean) => void;
  onParkeer: (stukId: string) => void;
  onDraai: (stukId: string) => void;
  onVoegStaafToe: (voorraadId: string) => void;
  onVerwijderStaaf: (staafId: string) => void;
}

interface Sleep {
  stukId: string;
  bronStaafId: string | null;
  /** Grijppunt binnen het stuk, in mm. */
  offsetX: number;
  offsetY: number;
  gedraaid: boolean;
  clientX: number;
  clientY: number;
  startX: number;
  startY: number;
  bewogen: boolean;
  label: string;
}

/** Verhouding hoogte/lengte van een 1D-staaf in de weergave. */
const HOOGTE_1D = 0.075;
const SLEEP_DREMPEL_PX = 4;

function doelOnderPointer(x: number, y: number): { staafId: string } | { parkeer: true } | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const h = el as HTMLElement;
    if (h.dataset?.staafId) return { staafId: h.dataset.staafId };
    if (h.dataset?.parkeer) return { parkeer: true };
  }
  return null;
}

export function ZaagDiagram(p: ZaagDiagramProps) {
  const { t } = useTranslation();
  const { resultaat: res } = p;
  const modus: ZaagModus = res.modus;
  const kerf = res.instellingen.kerf;
  const kleuren = kleurIndexen(res.staven);
  const [geselecteerd, setGeselecteerd] = useState<string | null>(null);
  const [sleep, setSleep] = useState<Sleep | null>(null);
  const [nieuweVoorraad, setNieuweVoorraad] = useState<string>(p.voorraad[0]?.id ?? "");
  const wrapRef = useRef<HTMLDivElement>(null);
  const [breedtePx, setBreedtePx] = useState(900);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((es) => {
      const w = es[0]?.contentRect.width;
      if (w && w > 50) setBreedtePx(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!p.voorraad.some((v) => v.id === nieuweVoorraad)) setNieuweVoorraad(p.voorraad[0]?.id ?? "");
  }, [p.voorraad, nieuweVoorraad]);

  const geselecteerdStuk = (): { stuk: ZaagPlaatsing | ZaagStuk; geplaatst: boolean } | null => {
    if (!geselecteerd) return null;
    for (const st of res.staven) {
      const s = st.stukken.find((q) => q.id === geselecteerd);
      if (s) return { stuk: s, geplaatst: true };
    }
    const n = res.nietGeplaatst.find((q) => q.stuk.id === geselecteerd);
    return n ? { stuk: n.stuk, geplaatst: false } : null;
  };

  const toets = (e: React.KeyboardEvent) => {
    const sel = geselecteerdStuk();
    if (!sel) return;
    if ((e.key === "Delete" || e.key === "Backspace") && sel.geplaatst) {
      e.preventDefault();
      p.onParkeer(sel.stuk.id);
    } else if ((e.key === "r" || e.key === "R") && modus === "2d" && sel.geplaatst) {
      e.preventDefault();
      p.onDraai(sel.stuk.id);
    } else if (e.key === "Escape") {
      setGeselecteerd(null);
    }
  };

  const begin = (e: ReactPointerEvent, stuk: ZaagPlaatsing | ZaagStuk, bronStaafId: string | null, offsetX: number, offsetY: number) => {
    if (e.button !== 0) return;
    e.preventDefault(); // geen tekstselectie tijdens het slepen
    wrapRef.current?.focus({ preventScroll: true }); // preventDefault blokkeert de focus; R en Delete moeten blijven werken
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const gedraaid = "gedraaid" in stuk ? stuk.gedraaid : false;
    const label = "nummer" in stuk ? stukLabel(stuk, modus).regel1 : stuk.naam;
    setSleep({ stukId: stuk.id, bronStaafId, offsetX, offsetY, gedraaid, clientX: e.clientX, clientY: e.clientY, startX: e.clientX, startY: e.clientY, bewogen: false, label });
    setGeselecteerd(stuk.id);
  };

  const beweeg = (e: ReactPointerEvent) => {
    if (!sleep) return;
    const bewogen = sleep.bewogen || Math.hypot(e.clientX - sleep.startX, e.clientY - sleep.startY) > SLEEP_DREMPEL_PX;
    setSleep({ ...sleep, clientX: e.clientX, clientY: e.clientY, bewogen });
  };

  const annuleer = () => setSleep(null);

  const eind = (e: ReactPointerEvent) => {
    if (!sleep) return;
    const s = sleep;
    setSleep(null);
    const bewogen = s.bewogen || Math.hypot(e.clientX - s.startX, e.clientY - s.startY) > SLEEP_DREMPEL_PX;
    if (!bewogen) return; // klik: alleen selecteren
    const doel = doelOnderPointer(e.clientX, e.clientY);
    if (!doel) return;
    if ("parkeer" in doel) {
      if (s.bronStaafId !== null) p.onParkeer(s.stukId);
      return;
    }
    const svg = document.querySelector<SVGSVGElement>(`svg[data-staaf-id="${CSS.escape(doel.staafId)}"]`);
    const staaf = res.staven.find((st) => st.id === doel.staafId);
    if (!svg || !staaf) return;
    const rect = svg.getBoundingClientRect();
    const schaal = staaf.lengte / rect.width;
    const xmm = (e.clientX - rect.left) * schaal;
    const ymm = (e.clientY - rect.top) * schaal;
    if (modus === "1d") {
      const anderen = staaf.stukken.filter((q) => q.id !== s.stukId);
      const index = anderen.filter((q) => q.x + q.lengte / 2 < xmm).length;
      p.onVerplaats1d(s.stukId, staaf.id, index);
    } else {
      p.onVerplaats2d(s.stukId, staaf.id, xmm - s.offsetX, ymm - s.offsetY, s.gedraaid);
    }
  };

  const sel = geselecteerdStuk();

  return (
    <div className={`space-y-3 outline-none ${sleep ? "select-none" : ""}`} tabIndex={0} onKeyDown={toets} ref={wrapRef} data-testid="zaagdiagram">
      {/* Toolbar voor de selectie */}
      <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-secondary">
        <span className="font-medium text-on-surface">
          {sel ? `${t("zaagplan.geselecteerd")}: ${sel.stuk.naam} (${sel.stuk.lengte}${modus === "2d" ? ` × ${sel.stuk.breedte}` : ""} mm)` : t("zaagplan.sleepUitleg")}
        </span>
        {sel && sel.geplaatst && (
          <>
            <Button size="sm" variant="secondary" onClick={() => p.onParkeer(sel.stuk.id)}>
              {t("zaagplan.parkeer")} <kbd className="ml-1 rounded border px-1 text-[10px]">Del</kbd>
            </Button>
            {modus === "2d" && (
              <Button size="sm" variant="secondary" onClick={() => p.onDraai(sel.stuk.id)}>
                {t("zaagplan.draai")} <kbd className="ml-1 rounded border px-1 text-[10px]">R</kbd>
              </Button>
            )}
          </>
        )}
        <span className="ml-auto flex items-center gap-1">
          <select
            className="rounded-md border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 py-1 text-xs text-on-surface"
            value={nieuweVoorraad}
            onChange={(e) => setNieuweVoorraad(e.target.value)}
            aria-label={t("zaagplan.voorraadKiezen")}
          >
            {p.voorraad.map((v) => (
              <option key={v.id} value={v.id}>
                {v.naam} {v.lengte}{modus === "2d" ? ` × ${v.breedte ?? 0}` : ""}
              </option>
            ))}
          </select>
          <Button size="sm" variant="secondary" disabled={!nieuweVoorraad} onClick={() => p.onVoegStaafToe(nieuweVoorraad)}>
            {modus === "2d" ? t("zaagplan.plaatToevoegen") : t("zaagplan.staafToevoegen")}
          </Button>
        </span>
      </div>

      {/* Parkeerplaats */}
      <div
        data-parkeer="1"
        className={`min-h-[44px] rounded-md border border-dashed p-2 text-xs ${
          sleep?.bewogen ? "border-primary bg-primary/5" : "border-[var(--oaec-border)]"
        }`}
        data-testid="parkeerplaats"
      >
        <span className="mr-2 font-medium text-on-surface">
          {t("zaagplan.parkeerplaats")} ({res.nietGeplaatst.length})
        </span>
        <span className="text-on-surface-muted">{res.nietGeplaatst.length === 0 ? t("zaagplan.parkeerLeeg") : ""}</span>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {res.nietGeplaatst.map((n) => (
            <button
              key={n.stuk.id}
              type="button"
              title={n.reden}
              className={`cursor-grab touch-none rounded border px-2 py-0.5 text-left text-xs text-on-surface ${
                geselecteerd === n.stuk.id ? "border-primary ring-2 ring-primary/30" : "border-[var(--oaec-border)]"
              }`}
              style={{ background: stukKleur(kleuren.get(n.stuk.onderdeelId) ?? 0), color: "#111827" }}
              onPointerDown={(e) => begin(e, n.stuk, null, 0, 0)}
              onPointerMove={beweeg}
              onPointerUp={eind}
              onPointerCancel={annuleer}
            >
              {n.stuk.naam} {n.stuk.lengte}
              {modus === "2d" ? ` × ${n.stuk.breedte}` : ""} <span className="opacity-60">· {n.reden}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Staven / platen */}
      {res.staven.map((staaf, i) => (
        <StaafWeergave
          key={staaf.id}
          nr={i + 1}
          staaf={staaf}
          modus={modus}
          kerf={kerf}
          kleuren={kleuren}
          breedtePx={breedtePx}
          geselecteerd={geselecteerd}
          sleepActief={Boolean(sleep?.bewogen)}
          onBegin={begin}
          onBeweeg={beweeg}
          onEind={eind}
          onAnnuleer={annuleer}
          onVerwijder={() => p.onVerwijderStaaf(staaf.id)}
          verwijderLabel={t("zaagplan.staafVerwijderen")}
        />
      ))}

      {/* Sleepschaduw */}
      {sleep?.bewogen && (
        <div
          className="pointer-events-none fixed z-50 rounded border border-primary bg-[var(--oaec-bg-lighter)] px-2 py-1 text-xs text-on-surface shadow-lg"
          style={{ left: sleep.clientX + 12, top: sleep.clientY + 12 }}
        >
          {sleep.label}
        </div>
      )}
    </div>
  );
}

interface StaafProps {
  nr: number;
  staaf: ZaagStaaf;
  modus: ZaagModus;
  kerf: number;
  kleuren: Map<string, number>;
  breedtePx: number;
  geselecteerd: string | null;
  sleepActief: boolean;
  onBegin: (e: ReactPointerEvent, stuk: ZaagPlaatsing, bronStaafId: string, offsetX: number, offsetY: number) => void;
  onBeweeg: (e: ReactPointerEvent) => void;
  onEind: (e: ReactPointerEvent) => void;
  onAnnuleer: () => void;
  onVerwijder: () => void;
  verwijderLabel: string;
}

function StaafWeergave(q: StaafProps) {
  const { staaf, modus, kerf, kleuren } = q;
  const L = staaf.lengte;
  const H = modus === "2d" ? staaf.breedte : L * HOOGTE_1D;
  const pxPerMm = q.breedtePx / L;
  const fs = Math.max(9, Math.min(12, 11)) / pxPerMm; // ca. 11 px in mm-eenheden
  const rest1d = modus === "1d" ? L - gebruikteLengte1d(staaf.stukken, kerf) : 0;
  const netto2d = staaf.stukken.reduce((a, s) => a + s.lengte * s.breedte, 0);
  const benutting = modus === "2d" && L * staaf.breedte > 0 ? (100 * netto2d) / (L * staaf.breedte) : 0;
  const arcId = `arc-${staaf.id}`;

  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-medium text-on-surface">
          {q.nr}. {staaf.naam} — {L}
          {modus === "2d" ? ` × ${staaf.breedte}` : ""} mm
        </span>
        <span className="flex items-center gap-2 text-on-surface-muted">
          {modus === "1d" ? `rest ${Math.round(rest1d)} mm` : `benutting ${benutting.toFixed(1)} %`}
          {staaf.stukken.length === 0 && (
            <button type="button" className="underline" onClick={q.onVerwijder}>
              {q.verwijderLabel}
            </button>
          )}
        </span>
      </div>
      <svg
        data-staaf-id={staaf.id}
        viewBox={`0 0 ${L} ${H}`}
        className={`block w-full rounded border ${q.sleepActief ? "border-primary" : "border-[var(--oaec-border)]"}`}
        style={{ background: "#ffffff", touchAction: "none" }}
        role="img"
        aria-label={`${staaf.naam} ${L} mm`}
      >
        <defs>
          <pattern id={arcId} width={L / 100} height={L / 100} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2={L / 100} stroke="#d1d5db" strokeWidth={L / 400} />
          </pattern>
        </defs>
        <rect x={0} y={0} width={L} height={H} fill={`url(#${arcId})`} />
        {staaf.stukken.map((s) => {
          const m = effectieveMaat(s);
          const w = modus === "2d" ? m.l : s.lengte;
          const h = modus === "2d" ? m.b : H;
          const lbl = stukLabel(s, modus);
          const wPx = w * pxPerMm;
          const hPx = h * pxPerMm;
          const isSel = q.geselecteerd === s.id;
          return (
            <g
              key={s.id}
              className="cursor-grab"
              onPointerDown={(e) => {
                const rect = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                const schaal = L / rect.width;
                q.onBegin(e, s, staaf.id, (e.clientX - rect.left) * schaal - s.x, (e.clientY - rect.top) * schaal - s.y);
              }}
              onPointerMove={q.onBeweeg}
              onPointerUp={q.onEind}
              onPointerCancel={q.onAnnuleer}
              data-stuk-id={s.id}
            >
              <rect
                x={s.x}
                y={modus === "2d" ? s.y : 0}
                width={w}
                height={h}
                fill={stukKleur(kleuren.get(s.onderdeelId) ?? 0)}
                stroke={isSel ? "#2563eb" : "#1f2937"}
                strokeWidth={isSel ? 3 / pxPerMm : 0.8 / pxPerMm}
              />
              {modus === "1d" && kerf > 0 && s.x + s.lengte < L - 1e-6 && (
                <rect x={s.x + s.lengte} y={0} width={Math.max(kerf, 1 / pxPerMm)} height={H} fill="#9ca3af" />
              )}
              {modus === "2d" && s.nerf && (
                <g stroke="#1f2937" strokeOpacity={0.25} strokeWidth={0.6 / pxPerMm}>
                  {[1, 2, 3].map((k) =>
                    s.gedraaid ? (
                      <line key={k} x1={s.x + (w * k) / 4} y1={s.y + 2} x2={s.x + (w * k) / 4} y2={s.y + h - 2} />
                    ) : (
                      <line key={k} x1={s.x + 2} y1={s.y + (h * k) / 4} x2={s.x + w - 2} y2={s.y + (h * k) / 4} />
                    ),
                  )}
                </g>
              )}
              {wPx > 40 && hPx > 24 ? (
                <>
                  <text x={s.x + w / 2} y={(modus === "2d" ? s.y : 0) + h / 2 - fs * 0.15} textAnchor="middle" fontSize={fs} fontWeight="bold" fill="#111827" fontFamily="Helvetica, Arial, sans-serif">
                    {wPx > 110 ? lbl.regel1 : s.nummer}
                  </text>
                  <text x={s.x + w / 2} y={(modus === "2d" ? s.y : 0) + h / 2 + fs * 1.05} textAnchor="middle" fontSize={fs} fill="#111827" fontFamily="Helvetica, Arial, sans-serif">
                    {lbl.regel2}
                  </text>
                </>
              ) : wPx > 12 && hPx > 10 ? (
                <text x={s.x + w / 2} y={(modus === "2d" ? s.y : 0) + h / 2 + fs * 0.35} textAnchor="middle" fontSize={fs * 0.85} fontWeight="bold" fill="#111827" fontFamily="Helvetica, Arial, sans-serif">
                  {s.nummer}
                </text>
              ) : null}
              <title>
                {lbl.regel1} — {lbl.regel2} mm
              </title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
