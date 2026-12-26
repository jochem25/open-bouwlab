/**
 * 2D-detail (indicatief) - route `/detail-2d`.
 *
 * Stationaire 2D-warmtegeleiding door een getekend detail: psi, fRsi en de
 * laagste binnenoppervlaktetemperatuur. Rekent lokaal met de WASM-kern
 * (`crates/thermal2d-core`) in een worker; er gaat niets naar de server.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { PageHeader } from "../components/layout/PageHeader";
import { DetailCanvas, type Gereedschap, type ZichtVerzoek } from "../components/thermal2d/DetailCanvas";
import { DelenTabel, RandenTabel, RechthoekenTabel } from "../components/thermal2d/DetailTabellen";
import { KleurLegenda, ResultaatPaneel } from "../components/thermal2d/ResultaatPaneel";
import { WeergavePaneel } from "../components/thermal2d/WeergavePaneel";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import { useDetail2dWeergave } from "../hooks/useDetail2dWeergave";
import { berekenThermal2d } from "../lib/thermal2dClient";
import {
  DAGKANT_STARTZICHT,
  type Detail,
  deelsGedekt,
  leegDetail,
  markeerRand,
  naarInvoer,
  nieuwId,
  ruimRandenOp,
  voorbeeldDagkant,
  voorbeeldHoek,
} from "../lib/thermal2dModel";
import { type Kader, koudsteZijde, passend, rondPunt } from "../lib/thermal2dZicht";
import { useDetail2dStore } from "../store/detail2dStore";
import type { T2dUitvoer } from "../types/thermal2d";

const GEREEDSCHAP: Gereedschap[] = ["kies", "rechthoek", "binnen", "buiten", "adiabatisch"];
const STAPPEN = [1, 5, 10, 50];
/** Materiaal van een nieuwe rechthoek als er nog geen gekozen is. */
const START_MATERIAAL = "metselwerk-kalkzandsteen";

export function Detail2d() {
  const { t } = useTranslation();
  const { detail, wijzig, bezig, zetBezig, verzoek, vraagBerekening } = useDetail2dStore();
  const { weergave, setWeergave, herstel } = useDetail2dWeergave();
  const [toonWeergave, setToonWeergave] = useState(false);
  const [zichtVerzoek, setZichtVerzoek] = useState<ZichtVerzoek | null>(null);
  const [gereedschap, setGereedschap] = useState<Gereedschap>("kies");
  const [stap, setStap] = useState(10);
  const [gekozen, setGekozen] = useState<string | null>(null);
  // Het resultaat hoort bij precies een versie van het detail; na een wijziging
  // vervalt het vanzelf.
  const [stand, setStand] = useState<{ detail: Detail; uitvoer?: T2dUitvoer; fout?: string } | null>(
    null,
  );
  const lopend = useRef<AbortController | null>(null);
  const afgehandeld = useRef(verzoek);

  useEffect(() => () => lopend.current?.abort(), []);

  const actueel = stand?.detail === detail ? stand : null;
  const onvolledig = deelsGedekt(detail);

  const reken = async () => {
    lopend.current?.abort();
    const controller = new AbortController();
    lopend.current = controller;
    zetBezig(true);
    try {
      const uitvoer = await berekenThermal2d(naarInvoer(detail), controller.signal);
      setStand({ detail, uitvoer });
    } catch (err) {
      if (controller.signal.aborted) return;
      setStand({ detail, fout: err instanceof Error ? err.message : String(err) });
    } finally {
      if (lopend.current === controller) zetBezig(false);
    }
  };

  // Eén bereken-actie: de knop hier en die in het lint zetten allebei `verzoek`.
  useEffect(() => {
    if (verzoek === afgehandeld.current) return;
    afgehandeld.current = verzoek;
    void reken();
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const zetZicht = (kader: Kader | null) => setZichtVerzoek((z) => ({ kader, n: (z?.n ?? 0) + 1 }));
  const vervang = (nieuw: Detail, zicht: Kader | null = null) => {
    setGekozen(null);
    wijzig(() => nieuw);
    zetZicht(zicht);
  };
  const naarKoudstePunt = () => {
    const p = actueel?.uitvoer?.tsi_min;
    if (!p) return;
    zetZicht(rondPunt(p, koudsteZijde(passend(detail.rechthoeken))));
  };
  const getal = (sleutel: "tBinnen" | "tBuiten" | "rsi" | "rse", min = -Infinity) => ({
    type: "number" as const,
    value: detail[sleutel],
    onChange: (e: { target: { value: string } }) => {
      const v = Number(e.target.value);
      if (e.target.value !== "" && Number.isFinite(v) && v >= min) {
        wijzig((d) => ({ ...d, [sleutel]: v }));
      }
    },
  });

  return (
    <div>
      <PageHeader
        title={t("detail2d.titel")}
        subtitle={t("detail2d.ondertitel")}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => vervang(voorbeeldHoek())}>
              {t("detail2d.voorbeeld")}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => vervang(voorbeeldDagkant(), { ...DAGKANT_STARTZICHT })}>
              {t("detail2d.voorbeeldDagkant")}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => vervang(leegDetail())}>
              {t("detail2d.nieuw")}
            </Button>
            <Button size="sm" onClick={vraagBerekening} disabled={bezig}>
              {bezig ? t("detail2d.bezig") : t("detail2d.bereken")}
            </Button>
          </>
        }
      />

      <div className="space-y-4 p-6">
        <div role="note" className="oa-warning-box rounded-md border px-3 py-2 text-sm font-medium">
          {t("detail2d.melding")}
        </div>
        {onvolledig.length > 0 && (
          <div role="alert" data-testid="deels-gedekt" className="oa-warning-box rounded-md border px-3 py-2 text-sm">
            <p className="font-medium">{t("detail2d.deelsGedekt.kop")}</p>
            <ul className="mt-1 list-disc pl-5 tabular-nums">
              {onvolledig.map(({ segment: s, lengte, gedekt }) => (
                <li key={`${s.x1}-${s.y1}-${s.x2}-${s.y2}`}>
                  {t("detail2d.deelsGedekt.regel", {
                    x1: s.x1,
                    y1: s.y1,
                    x2: s.x2,
                    y2: s.y2,
                    gedekt: Math.round(gedekt),
                    lengte: Math.round(lengte),
                  })}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <Card>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {GEREEDSCHAP.map((g) => (
                <Button
                  key={g}
                  size="sm"
                  variant={g === gereedschap ? "primary" : "secondary"}
                  aria-pressed={g === gereedschap}
                  onClick={() => setGereedschap(g)}
                >
                  {t(`detail2d.gereedschap.${g}`)}
                </Button>
              ))}
              <span className="mx-1 h-5 border-l border-[var(--oaec-border)]" aria-hidden="true" />
              <Button size="sm" variant="secondary" onClick={() => zetZicht(null)} title={t("detail2d.zicht.passendUitleg")}>
                {t("detail2d.zicht.passend")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={naarKoudstePunt}
                disabled={!actueel?.uitvoer?.tsi_min}
                title={t("detail2d.zicht.koudsteUitleg")}
              >
                {t("detail2d.zicht.koudste")}
              </Button>
              <Button
                size="sm"
                variant={toonWeergave ? "primary" : "secondary"}
                aria-pressed={toonWeergave}
                aria-label={t("detail2d.weergave.knop")}
                title={t("detail2d.weergave.knop")}
                onClick={() => setToonWeergave((v) => !v)}
              >
                ⚙ {t("detail2d.weergave.knop")}
              </Button>
              <label className="ml-auto flex items-center gap-2 text-xs text-on-surface-secondary">
                {t("detail2d.stap")}
                <select
                  className="rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 py-1 text-on-surface"
                  value={stap}
                  onChange={(e) => setStap(Number(e.target.value))}
                >
                  {STAPPEN.map((s) => (
                    <option key={s} value={s}>
                      {s} mm
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {toonWeergave && <WeergavePaneel weergave={weergave} setWeergave={setWeergave} herstel={herstel} />}
            <DetailCanvas
              detail={detail}
              gereedschap={gereedschap}
              stap={stap}
              gekozen={gekozen}
              uitvoer={actueel?.uitvoer ?? null}
              weergave={weergave}
              zichtVerzoek={zichtVerzoek}
              onKies={setGekozen}
              onTeken={(kader) => {
                const id = nieuwId();
                wijzig((d) => {
                  const basis = d.rechthoeken.find((r) => r.id === gekozen);
                  return ruimRandenOp({
                    ...d,
                    rechthoeken: [
                      ...d.rechthoeken,
                      {
                        id,
                        materiaalId: basis?.materiaalId ?? START_MATERIAAL,
                        lambdaEigen: basis?.lambdaEigen ?? null,
                        ...kader,
                      },
                    ],
                  });
                });
                setGekozen(id);
              }}
              onSchuif={(id, dx, dy) =>
                wijzig((d) =>
                  ruimRandenOp({
                    ...d,
                    rechthoeken: d.rechthoeken.map((r) =>
                      r.id === id ? { ...r, x: r.x + dx, y: r.y + dy } : r,
                    ),
                  }),
                )
              }
              onRand={(segment, soort) => wijzig((d) => markeerRand(d, segment, soort))}
            />
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-on-surface-secondary">
              <LijnUitleg kleur={weergave.rand.binnen.kleur} tekst={t("detail2d.soort.binnen")} />
              <LijnUitleg kleur={weergave.rand.buiten.kleur} tekst={t("detail2d.soort.buiten")} />
              <LijnUitleg gestreept kleur={weergave.rand.adiabatisch.kleur} tekst={t("detail2d.soort.adiabatisch")} />
              {actueel?.uitvoer && weergave.toon.kleurenkaart && (
                <KleurLegenda
                  schaal={weergave.kleurschaal}
                  tMin={Math.min(detail.tBinnen, detail.tBuiten)}
                  tMax={Math.max(detail.tBinnen, detail.tBuiten)}
                />
              )}
              <span className="text-on-surface-muted">{t("detail2d.zicht.uitleg")}</span>
            </div>
          </Card>

          <div className="space-y-4">
            <Card title={t("detail2d.klimaat")}>
              <div className="grid grid-cols-2 gap-3">
                <Input id="t2d-ti" label={t("detail2d.tBinnen")} unit="°C" {...getal("tBinnen")} />
                <Input id="t2d-te" label={t("detail2d.tBuiten")} unit="°C" {...getal("tBuiten")} />
                <Input id="t2d-rsi" label="Rsi" unit="m²·K/W" {...getal("rsi", 0)} />
                <Input id="t2d-rse" label="Rse" unit="m²·K/W" {...getal("rse", 0)} />
              </div>
              <Button
                className="mt-3"
                variant="secondary"
                size="sm"
                onClick={() =>
                  wijzig((d) => ({
                    ...d,
                    randen: d.randen.map((r) => ({ ...r, rs: r.soort === "binnen" ? d.rsi : d.rse })),
                  }))
                }
              >
                {t("detail2d.rsOpAlle")}
              </Button>
              <p className="mt-2 text-xs text-on-surface-muted">{t("detail2d.rsUitleg")}</p>
            </Card>
            {actueel?.fout && (
              <div role="alert" className="rounded-md border border-red-400 px-3 py-2 text-sm text-red-500">
                {actueel.fout}
              </div>
            )}
            {actueel?.uitvoer && (
              <ResultaatPaneel
                uitvoer={actueel.uitvoer}
                rsi={[...new Set(detail.randen.filter((r) => r.soort === "binnen").map((r) => r.rs))]}
              />
            )}
          </div>
        </div>

        <Card title={t("detail2d.rechthoeken")}>
          <RechthoekenTabel detail={detail} wijzig={wijzig} gekozen={gekozen} onKies={setGekozen} />
        </Card>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card title={t("detail2d.randen")}>
            <RandenTabel detail={detail} wijzig={wijzig} />
          </Card>
          <Card title={t("detail2d.delen")}>
            <DelenTabel detail={detail} wijzig={wijzig} />
          </Card>
        </div>
      </div>
    </div>
  );
}

function LijnUitleg({ kleur, tekst, gestreept = false }: { kleur: string; tekst: string; gestreept?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span
        className="w-6"
        style={{ borderTop: `${gestreept ? 2 : 4}px ${gestreept ? "dashed" : "solid"} ${kleur}` }}
      />
      {tekst}
    </span>
  );
}
