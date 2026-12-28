/**
 * 3D-detail (indicatief) - route `/detail-3d`.
 *
 * Stationaire 3D-warmtegeleiding door een detail van blokken: chi met
 * zichtbare aftrekking, fRsi met de waarde van Bbl tabel 4.117, laagste
 * binnenoppervlaktetemperatuur en een draaibaar temperatuurbeeld. Rekent
 * lokaal met de WASM-kern (`crates/thermal3d-core`) in een worker.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { PageHeader } from "../components/layout/PageHeader";
import { BlokkenTabel, DelenLijnTabel, DelenVlakTabel, OmgevingenTabel, RandenTabel } from "../components/thermal3d/Detail3dTabellen";
import { Resultaat3dPaneel } from "../components/thermal3d/Resultaat3dPaneel";
import { Viewer3d } from "../components/thermal3d/Viewer3d";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import { generateReportDirect } from "../lib/reportClient";
import { berekenThermal2d } from "../lib/thermal2dClient";
import { berekenThermal3d } from "../lib/thermal3dClient";
import {
  BYTES_PER_CEL,
  CELLEN_MAX,
  CELLEN_VERFIJNING_MAX,
  CELLEN_WAARSCHUWING,
  type DeelLijn3d,
  type Detail3d,
  SECONDEN_PER_MILJOEN,
  VOORBEELD_PARAMETERS,
  type VoorbeeldSoort,
  leegDetail3d,
  maakVoorbeeld,
  metParameters,
  naarBestand,
  naarInvoer3d,
  schatCellen,
  snedeInvoer2d,
  uitBestand,
} from "../lib/thermal3dModel";
import { buildThermal3dReportData } from "../lib/thermal3dReportBuilder";
import { downloadBlob, downloadTekst, kiesTekstBestand, veiligeBestandsnaam } from "../lib/zaagplan/bestand";
import { useDetail3dStore } from "../store/detail3dStore";
import { useToastStore } from "../store/toastStore";
import type { T3dUitvoer, T3dVeld } from "../types/thermal3d";
import type { BeeldVoorRapport } from "../lib/thermal3dBeeld";

const VOORBEELDEN: VoorbeeldSoort[] = ["hoekMetDak", "balkDoorGevel", "ankerDoorIsolatie"];

export function Detail3d() {
  const { t } = useTranslation();
  const { detail, wijzig, bezig, zetBezig, verzoek, vraagBerekening } = useDetail3dStore();
  const addToast = useToastStore((s) => s.addToast);
  const [gekozen, setGekozen] = useState<string | null>(null);
  const [stand, setStand] = useState<{ sleutel: string; uitvoer?: T3dUitvoer; veld?: T3dVeld | null; duurMs?: number; fout?: string } | null>(null);
  const [snedeBezig, setSnedeBezig] = useState<string | null>(null);
  const [rapportBezig, setRapportBezig] = useState(false);
  const lopend = useRef<AbortController | null>(null);
  const afgehandeld = useRef(verzoek);
  const beeld = useRef<(() => BeeldVoorRapport | null) | null>(null);

  useEffect(() => () => lopend.current?.abort(), []);

  // Het resultaat blijft gelden zolang de rekeninvoer (zonder de delen voor χ) niet verandert:
  // titel, gebruiksfunctie en een handmatig aangepaste U of ψ wissen het niet.
  const sleutel = (d: Detail3d): string => {
    try {
      const { delen_vlak: _v, delen_lijn: _l, ...rest } = naarInvoer3d(d);
      return JSON.stringify(rest);
    } catch {
      return "";
    }
  };
  const actueel = stand && stand.sleutel === sleutel(detail) ? stand : null;
  const cellen = schatCellen(detail);
  const metControle = detail.controleVerfijning && cellen <= CELLEN_VERFIJNING_MAX;
  // Met verfijningscontrole rekent de kern het rooster nog eens met 8× zoveel cellen.
  const cellenTijd = metControle ? cellen * 9 : cellen;
  const cellenGeheugen = metControle ? cellen * 8 : cellen;
  const seconden = (n: number) => Math.max(0.1, (n / 1e6) * SECONDEN_PER_MILJOEN).toFixed(1);
  const mb = (n: number) => Math.round((n * BYTES_PER_CEL) / 1048576);

  const reken = async () => {
    lopend.current?.abort();
    const controller = new AbortController();
    lopend.current = controller;
    const huidig = sleutel(detail);
    if (schatCellen(detail) > CELLEN_MAX) {
      // Ook via de lintknop: niet aan de kern aanbieden.
      setStand({ sleutel: huidig, fout: t("detail3d.cellenTeVeel", { grens: CELLEN_MAX.toLocaleString("nl-NL") }) });
      return;
    }
    zetBezig(true);
    try {
      const antwoord = await berekenThermal3d(naarInvoer3d(detail), controller.signal, true);
      setStand({ sleutel: huidig, uitvoer: antwoord.ok, veld: antwoord.veld, duurMs: antwoord.duurMs });
    } catch (err) {
      if (controller.signal.aborted) return;
      setStand({ sleutel: huidig, fout: err instanceof Error ? err.message : String(err) });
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

  const psiUitSnede = async (deel: DeelLijn3d) => {
    if (!deel.snede) return;
    setSnedeBezig(deel.id);
    try {
      const invoer = snedeInvoer2d(detail, deel.snede);
      if (!invoer) {
        addToast(t("detail3d.snedeGeen"), "error");
        return;
      }
      const uit = await berekenThermal2d(invoer, new AbortController().signal);
      const psi = uit.psi ?? uit.l2d - uit.som_ul;
      const bron = t("detail3d.snedeBron", {
        as: deel.snede.as,
        plaats: deel.snede.plaats,
        l2d: uit.l2d.toFixed(4),
        sumUl: uit.som_ul.toFixed(4),
        delen: (invoer.delen_1d ?? []).map((d) => `U ${d.u.toFixed(3)} × ${(d.lengte / 1000).toFixed(3)} m`).join(" + "),
        psi: psi.toFixed(4),
      });
      wijzig((d) => ({ ...d, delenLijn: d.delenLijn.map((x) => (x.id === deel.id ? { ...x, psi, bron, verouderd: undefined } : x)) }));
    } catch (err) {
      addToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSnedeBezig(null);
    }
  };

  const opslaan = () => downloadTekst(`${veiligeBestandsnaam(detail.titel, "detail-3d")}.detail3d.json`, naarBestand(detail), "application/json");
  const openen = async () => {
    const gekozenBestand = await kiesTekstBestand(".json,application/json");
    if (!gekozenBestand) return;
    try {
      const nieuw = uitBestand(gekozenBestand.tekst);
      setGekozen(null);
      wijzig(() => nieuw);
    } catch (err) {
      addToast(t("detail3d.bestandFout", { fout: err instanceof Error ? err.message : String(err) }), "error");
    }
  };
  const rapport = async () => {
    if (!actueel?.uitvoer) return;
    setRapportBezig(true);
    try {
      const data = await buildThermal3dReportData({
        detail,
        uitvoer: actueel.uitvoer,
        beeld: beeld.current?.() ?? null,
        gebruiksfunctieLabel: t(`detail3d.functies.${detail.gebruiksfunctie}`),
      });
      const blob = await generateReportDirect(data);
      downloadBlob(`${veiligeBestandsnaam(detail.titel, "detail-3d")}-rapport.pdf`, blob);
    } catch (err) {
      addToast(t("detail3d.rapportFout", { fout: err instanceof Error ? err.message : String(err) }), "error");
    } finally {
      setRapportBezig(false);
    }
  };

  const vervang = (nieuw: Detail3d) => {
    setGekozen(null);
    wijzig(() => nieuw);
  };
  const rasterVeld = (sleutel: "minCel" | "maxCel" | "groei" | "minAantal", min: number, max = Infinity) => ({
    type: "number" as const,
    value: detail.raster[sleutel],
    onChange: (e: { target: { value: string } }) => {
      const v = Number(e.target.value);
      if (e.target.value !== "" && Number.isFinite(v) && v >= min && v <= max) wijzig((d) => ({ ...d, raster: { ...d.raster, [sleutel]: v } }));
    },
  });

  return (
    <div>
      <PageHeader
        title={t("detail3d.titel")}
        subtitle={t("detail3d.ondertitel")}
        actions={
          <>
            {/* Een keuzelijst in plaats van drie knoppen: op 1366 px breed liepen de kopknoppen over drie regels (gemeten 28-12-2026). */}
            <select
              className="h-8 rounded border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 text-sm text-on-surface"
              value=""
              aria-label={t("detail3d.voorbeeldKies")}
              data-testid="voorbeeld-kies"
              onChange={(e) => {
                const v = e.target.value as VoorbeeldSoort | "";
                if (v) vervang(maakVoorbeeld(v));
              }}
              onKeyDown={(e) => {
                // Op Windows wisselt een pijltoets op een gesloten keuzelijst meteen de waarde en zou
                // een eigen detail zonder bevestiging overschreven worden: open in plaats daarvan de lijst.
                if (!e.altKey && ["ArrowDown", "ArrowUp", "Home", "End", "PageUp", "PageDown"].includes(e.key)) {
                  e.preventDefault();
                  const el = e.currentTarget as HTMLSelectElement & { showPicker?: () => void };
                  try {
                    el.showPicker?.();
                  } catch {
                    /* niet ondersteund: de gebruiker opent de lijst met de muis of Alt+pijl */
                  }
                }
              }}
            >
              <option value="">{t("detail3d.voorbeeldKies")}</option>
              {VOORBEELDEN.map((v) => (
                <option key={v} value={v}>
                  {t(`detail3d.voorbeeld.${v}`)}
                </option>
              ))}
            </select>
            <Button variant="secondary" size="sm" onClick={() => vervang(leegDetail3d())}>
              {t("detail3d.nieuw")}
            </Button>
            <Button variant="secondary" size="sm" onClick={openen}>
              {t("detail3d.openen")}
            </Button>
            <Button variant="secondary" size="sm" onClick={opslaan}>
              {t("detail3d.opslaan")}
            </Button>
            <Button variant="secondary" size="sm" onClick={rapport} disabled={!actueel?.uitvoer || rapportBezig}>
              {rapportBezig ? t("detail3d.rapportBezig") : t("detail3d.rapport")}
            </Button>
            <Button size="sm" onClick={vraagBerekening} disabled={bezig || cellen > CELLEN_MAX}>
              {bezig ? t("detail3d.bezig") : t("detail3d.bereken")}
            </Button>
          </>
        }
      />

      <div className="space-y-4 p-6">
        <div role="note" className="oa-warning-box rounded-md border px-3 py-2 text-sm font-medium">
          {t("detail3d.melding")}
        </div>

        {detail.voorbeeld && (
          // Ingeklapt (standaard) een regel met de maten, zodat het 3D-beeld zonder scrollen in beeld staat.
          <details className="rounded-lg border border-[var(--oaec-border-subtle)] bg-[var(--oaec-bg-lighter)] shadow-sm" data-testid="voorbeeld-parameters">
            <summary className="cursor-pointer select-none px-5 py-2 text-sm">
              <span className="font-heading font-medium text-on-surface">{t("detail3d.voorbeeldKop")}</span>
              <span className="ml-3 text-xs text-on-surface-muted tabular-nums" data-testid="voorbeeld-samenvatting">
                {VOORBEELD_PARAMETERS[detail.voorbeeld.soort]
                  .map((p) => `${t(`detail3d.parameter.${p.sleutel}`).replace(/\s*\[mm\]$/, "")} ${detail.voorbeeld!.parameters[p.sleutel] ?? p.standaard}`)
                  .join(" · ")}{" "}
                mm
              </span>
              <span className="ml-3 text-xs text-on-surface-muted">{t("detail3d.voorbeeldAanpassen")}</span>
            </summary>
            <div className="border-t border-[var(--oaec-border-subtle)] px-5 py-3">
              <p className="mb-3 text-xs text-on-surface-muted">{t("detail3d.voorbeeldUitleg")}</p>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
                {VOORBEELD_PARAMETERS[detail.voorbeeld.soort].map((p) => (
                  <Input
                    key={p.sleutel}
                    id={`vb-${p.sleutel}`}
                    label={t(`detail3d.parameter.${p.sleutel}`)}
                    type="number"
                    value={detail.voorbeeld!.parameters[p.sleutel] ?? p.standaard}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (e.target.value !== "" && Number.isFinite(v) && v >= p.min) {
                        wijzig((d) => metParameters(d, { ...d.voorbeeld!.parameters, [p.sleutel]: v }));
                      }
                    }}
                  />
                ))}
              </div>
            </div>
          </details>
        )}

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Card title={t("detail3d.beeld.kop")}>
            <Viewer3d detail={detail} veld={actueel?.veld ?? null} uitvoer={actueel?.uitvoer ?? null} beeldRef={beeld} />
          </Card>

          <div className="space-y-4">
            <Card title={t("detail3d.raster")}>
              <Input id="t3d-titel" label={t("detail3d.titelVeld")} value={detail.titel} onChange={(e) => wijzig((d) => ({ ...d, titel: e.target.value }))} />
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Input id="t3d-mincel" label={t("detail3d.minCel")} unit="mm" {...rasterVeld("minCel", 0.1)} />
                <Input id="t3d-maxcel" label={t("detail3d.maxCel")} unit="mm" {...rasterVeld("maxCel", 0.1)} />
                <Input id="t3d-groei" label={t("detail3d.groei")} {...rasterVeld("groei", 1, 2)} />
                <Input id="t3d-minaantal" label={t("detail3d.minAantal")} {...rasterVeld("minAantal", 1, 100)} />
              </div>
              <label className="mt-3 flex items-center gap-2 text-sm text-on-surface-secondary">
                <input type="checkbox" checked={detail.controleVerfijning} onChange={(e) => wijzig((d) => ({ ...d, controleVerfijning: e.target.checked }))} />
                {t("detail3d.controleVerfijningAan")}
              </label>
              <p className={`mt-2 text-xs ${cellen > CELLEN_MAX ? "font-medium text-red-500" : cellenTijd > CELLEN_WAARSCHUWING ? "font-medium text-amber-600" : "text-on-surface-muted"}`} data-testid="cellen-schatting">
                {cellen > CELLEN_MAX
                  ? t("detail3d.cellenTeVeel", { grens: CELLEN_MAX.toLocaleString("nl-NL") })
                  : cellenTijd > CELLEN_WAARSCHUWING
                    ? t("detail3d.cellenWaarschuwing", { grens: CELLEN_WAARSCHUWING.toLocaleString("nl-NL"), seconden: seconden(cellenTijd), mb: mb(cellenGeheugen) })
                    : t("detail3d.cellenSchatting", { cellen: cellen.toLocaleString("nl-NL"), seconden: seconden(cellenTijd), mb: mb(cellenGeheugen) })}
                {metControle && ` ${t("detail3d.cellenMetControle")}`}
                {detail.controleVerfijning && cellen > CELLEN_VERFIJNING_MAX && ` ${t("detail3d.verfijningUit", { grens: CELLEN_VERFIJNING_MAX.toLocaleString("nl-NL") })}`}
              </p>
            </Card>
            {actueel?.fout && (
              <div role="alert" className="rounded-md border border-red-400 px-3 py-2 text-sm text-red-500">
                {actueel.fout}
              </div>
            )}
            {actueel?.uitvoer && <Resultaat3dPaneel detail={detail} uitvoer={actueel.uitvoer} wijzig={wijzig} />}
            {actueel?.duurMs !== undefined && <p className="text-xs text-on-surface-muted">{`${(actueel.duurMs / 1000).toFixed(2)} s`}</p>}
          </div>
        </div>

        <Card title={t("detail3d.omgevingen")}>
          <OmgevingenTabel detail={detail} wijzig={wijzig} />
        </Card>
        <Card title={t("detail3d.blokken")}>
          <BlokkenTabel detail={detail} wijzig={wijzig} gekozen={gekozen} onKies={setGekozen} />
        </Card>
        <Card title={t("detail3d.randen")}>
          <RandenTabel detail={detail} wijzig={wijzig} />
        </Card>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card title={t("detail3d.delenVlak")}>
            <DelenVlakTabel detail={detail} wijzig={wijzig} />
          </Card>
          <Card title={t("detail3d.delenLijn")}>
            <DelenLijnTabel detail={detail} wijzig={wijzig} psiUitSnede={psiUitSnede} bezigMet={snedeBezig} />
          </Card>
        </div>
      </div>
    </div>
  );
}
