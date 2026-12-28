/**
 * Rapportblad van het 3D-detail voor de bestaande rapportbouwer (OpenAEC
 * Reports, template standaard_rapport): invoer, resultaat met de zichtbare
 * aftrekking van chi, f-toets en rekencontrole. Zelfde opzet als
 * `uwReportBuilder.ts` en `zaagplan/zaagplanReportBuilder.ts`.
 */
import { organisatieNaam } from "../store/organisatieStore";
import type { T3dUitvoer } from "../types/thermal3d";
import type { BeeldVoorRapport } from "./thermal3dBeeld";
import { CELLEN_VERFIJNING_MAX, type Detail3d, blokNaam, chiTermen, fEisBbl, randOppervlak, rekenLambda3d, schatCellen } from "./thermal3dModel";

const vast = (v: number, n: number) => (Number(v.toFixed(n)) + 0).toFixed(n);
const aftrek = (v: number | null, n = 4) => (v === null ? "− ? (ψ niet bepaald)" : v < 0 ? `+ ${vast(-v, n)}` : `− ${vast(v, n)}`);
const todayIso = () => new Date().toISOString().slice(0, 10);

export interface Thermal3dReportInput {
  detail: Detail3d;
  uitvoer: T3dUitvoer;
  /** Het 3D-beeld (met label en legenda) en zijn bijschrift (optioneel). */
  beeld?: BeeldVoorRapport | null;
  /** Vertaalde labels van de gebruiksfunctie. */
  gebruiksfunctieLabel: string;
}

export async function buildThermal3dReportData(arg: Thermal3dReportInput): Promise<Record<string, unknown>> {
  const today = todayIso();
  const titel = arg.detail.titel || "3D-detail (indicatief)";
  return {
    template: "standaard_rapport",
    format: "A4",
    orientation: "portrait",
    project: titel,
    author: organisatieNaam(),
    date: today,
    version: "1.0",
    status: "CONCEPT",
    cover: { subtitle: "Puntkoudebrug: χ, fRsi en temperatuurveld — indicatieve 3D-berekening" },
    colofon: {
      enabled: true,
      adviseur_bedrijf: organisatieNaam(),
      normen: "NTA 8800:2025+C1:2026 par. 8.2.4 (χ, formule 8.29) en bijlage C (Rsi/Rse); Bbl art. 4.119 / tabel 4.117 (f-factor). Indicatief, niet normatief gevalideerd (ISO 10211 niet in bezit).",
      datum: today,
      status_colofon: "CONCEPT",
      revision_history: [{ version: "1.0", date: today, author: "", description: "Eerste opzet" }],
    },
    toc: { enabled: true, title: "Inhoudsopgave", max_depth: 2 },
    sections: [buildInvoer(arg), buildResultaat(arg), buildControle(arg)],
    backcover: { enabled: true },
    metadata: { engine: "thermal3d-core (indicatief)", generated_at: new Date().toISOString() },
  };
}

function buildInvoer(arg: Thermal3dReportInput): Record<string, unknown> {
  const { detail } = arg;
  const o = (id: string) => detail.omgevingen.find((x) => x.id === id)?.naam ?? "?";
  const content: Record<string, unknown>[] = [
    {
      type: "table",
      title: "Omgevingen",
      headers: ["Naam", "Temperatuur (°C)", "Rol"],
      rows: detail.omgevingen.map((x) => [x.naam, vast(x.t, 1), x.id === detail.binnenId ? "binnen" : x.id === detail.buitenId ? "buiten" : "–"]),
    },
    { type: "spacer", height_mm: 3 },
    {
      type: "table",
      title: "Blokken (mm; een lagere rij ligt bovenop)",
      headers: ["#", "Materiaal", "x", "y", "z", "dx", "dy", "dz", "λ (W/(m·K))"],
      rows: detail.blokken.map((b, i) => [String(i + 1), blokNaam(b), String(b.x), String(b.y), String(b.z), String(b.dx), String(b.dy), String(b.dz), rekenLambda3d(b)?.toFixed(3) ?? "?"]),
    },
    { type: "spacer", height_mm: 3 },
    {
      type: "table",
      title: "Randen",
      headers: ["Naam", "Omgeving", "Van (x, y, z)", "Tot (x, y, z)", "A (m²)", "Rs (m²·K/W)"],
      rows: detail.randen.map((r, i) => [r.naam ?? `rand ${i + 1}`, o(r.omgevingId), `${r.x1}, ${r.y1}, ${r.z1}`, `${r.x2}, ${r.y2}, ${r.z2}`, vast(randOppervlak(r), 3), vast(r.rs, 2)]),
    },
  ];
  if (detail.voorbeeld) {
    content.unshift({
      type: "paragraph",
      text: `Dit detail komt uit de voorbeeldgenerator "${detail.voorbeeld.soort}" met parameters ${Object.entries(detail.voorbeeld.parameters)
        .map(([k, v]) => `${k} = ${v}`)
        .join(", ")} (mm). Het is een rekenvoorbeeld, geen ontwerp.`,
    });
  }
  if (arg.beeld) {
    const data = arg.beeld.dataUrl.replace(/^data:image\/png;base64,/, "");
    content.push(
      { type: "spacer", height_mm: 3 },
      { type: "image", src: { data, media_type: "image/png", filename: "detail-3d.png" }, caption: `3D-beeld zoals getoond in het scherm. ${arg.beeld.bijschrift}`.trim(), width_mm: 150 },
    );
  }
  return { title: "Invoer", level: 1, content };
}

function buildResultaat(arg: Thermal3dReportInput): Record<string, unknown> {
  const { detail, uitvoer } = arg;
  const termen = chiTermen(detail, uitvoer);
  const content: Record<string, unknown>[] = [];
  if (uitvoer.l3d !== null) {
    const rows: string[][] = [["L3D (warmtestroom per K van binnen naar buiten)", `${vast(uitvoer.l3d, 4)} W/K`, `kern, ${uitvoer.binnen} → ${uitvoer.buiten}`]];
    const herkomst = (x: { bron: string; verouderd: boolean }) => (x.verouderd ? `${x.bron} — bepaald vóór een latere wijziging van blokken of randen, niet bevestigd` : x.bron);
    for (const x of termen.vlak) rows.push([`− ${x.label}`, `${aftrek(x.waarde)} W/K`, herkomst(x)]);
    for (const x of termen.lijn) rows.push([`− ${x.label}`, `${aftrek(x.waarde)} W/K`, herkomst(x)]);
    if (termen.chi !== null) rows.push(["χ = L3D − Σ U·A − Σ ψ·l", `${vast(termen.chi, 4)} W/K`, "NTA 8800:2025+C1:2026 formule 8.29"]);
    else if (termen.l3dMinUa !== null && termen.vlak.length + termen.lijn.length > 0) rows.push(["L3D − Σ U·A (lijnkoudebruggen zitten hier nog in)", `${vast(termen.l3dMinUa, 4)} W/K`, "geen χ: niet alle ψ bepaald of delen niet bevestigd"]);
    content.push({ type: "table", title: "Puntwarmtedoorgangscoëfficiënt χ", headers: ["Term", "Waarde", "Herkomst"], rows });
    if (termen.chi === null && termen.vlak.length + termen.lijn.length > 0) {
      content.push({ type: "paragraph", text: termen.verouderd ? "χ is niet bepaald: blokken of randen zijn gewijzigd nadat de delen U·A en ψ·l zijn bepaald en de delen zijn niet opnieuw bevestigd." : "χ is niet bepaald: van minstens een lijnvormig deel is ψ nog niet bekend. L3D − Σ U·A bevat dan nog de lijnkoudebruggen en is geen χ." });
    }
  } else {
    content.push({ type: "paragraph", text: "L3D en χ zijn alleen bepaald bij precies twee omgevingen; zie de warmtestroom per omgeving." });
  }
  content.push({ type: "spacer", height_mm: 3 });
  if (uitvoer.f_rsi !== null && uitvoer.tsi_min) {
    const eis = fEisBbl(detail.gebruiksfunctie);
    const rsi = [...new Set(detail.randen.filter((r) => r.omgevingId === detail.binnenId).map((r) => r.rs))].map((v) => vast(v, 2)).join(" / ");
    const rows: string[][] = [
      ["Laagste binnenoppervlaktetemperatuur Tsi,min", `${vast(uitvoer.tsi_min.t, 2)} °C op (${Math.round(uitvoer.tsi_min.x)}, ${Math.round(uitvoer.tsi_min.y)}, ${Math.round(uitvoer.tsi_min.z)}) mm`],
      [`fRsi = (Tsi,min − Te) / (Ti − Te), met Rsi ${rsi}`, vast(uitvoer.f_rsi, 3)],
      ["Gebruiksfunctie", arg.gebruiksfunctieLabel],
      ["Waarde Bbl tabel 4.117", eis === null ? "geen eis" : vast(eis, 2)],
      ["Oordeel", eis === null ? "geen eis van toepassing" : uitvoer.f_rsi >= eis ? "voldoet aan de tabelwaarde" : "voldoet NIET aan de tabelwaarde"],
    ];
    content.push(
      { type: "table", title: "Binnenoppervlaktetemperatuurfactor", headers: ["Grootheid", "Waarde"], rows },
      {
        type: "paragraph",
        text: `Bbl artikel 4.119 geldt voor scheidingsconstructies waarvoor een warmteweerstandseis geldt (artikel 4.152), aan de zijde van een verblijfsgebied, en eist een factor bepaald volgens NEN 2778; die bepalingsmethode (randvoorwaarden, Rsi, klimaat) is hier niet getoetst. De waarde geldt bij de ingevulde Rsi (${rsi} m²·K/W) en temperaturen; voor een schimmel- of condensatietoets geldt meestal een hogere Rsi (bijvoorbeeld 0,25) en komt fRsi lager uit.`,
      },
    );
  }
  content.push({ type: "spacer", height_mm: 3 });
  content.push({
    type: "table",
    title: "Warmtestroom per omgeving",
    headers: ["Omgeving", "T (°C)", "A (m²)", "Φ (W, positief het detail in)", "Oppervlaktetemperatuur min … max (°C)"],
    rows: uitvoer.omgevingen.map((o) => [o.naam, vast(o.t, 1), vast(o.oppervlak, 3), vast(o.warmtestroom, 3), o.t_opp_min ? `${vast(o.t_opp_min.t, 2)} … ${vast(o.t_opp_max?.t ?? o.t_opp_min.t, 2)}` : "–"]),
  });
  return { title: "Resultaat", level: 1, content };
}

function buildControle(arg: Thermal3dReportInput): Record<string, unknown> {
  const { detail, uitvoer } = arg;
  const v = uitvoer.verfijning;
  const rows: string[][] = [
    ["Rooster", `${uitvoer.oplosser.cellen} cellen met materiaal (${uitvoer.rooster.cellen_totaal} totaal), kleinste cel ${detail.raster.minCel} mm, grootste ${detail.raster.maxCel} mm`],
    ["Oplosser", `${uitvoer.oplosser.iteraties} iteraties, residu ${uitvoer.oplosser.residu.toExponential(1)}, fout in warmtebalans ${uitvoer.oplosser.balansfout.toExponential(1)}`],
  ];
  const grof = (v?.verschil_l3d ?? 0) >= 0.01 || (v?.verschil_chi ?? 0) >= 0.002;
  if (v) {
    rows.push([
      "Verfijnd rooster (×8 cellen)",
      `${v.cellen} cellen: L3D ${v.l3d === null ? "–" : vast(v.l3d, 4)} W/K (${v.verschil_l3d === null ? "–" : `${(100 * v.verschil_l3d).toFixed(2)} %`}), χ ${v.chi === null ? "–" : vast(v.chi, 4)} W/K, Tsi,min ${v.tsi_min === null ? "–" : vast(v.tsi_min, 2)} °C${grof ? " — het resultaat verandert merkbaar met een fijner rooster; niet gebruiken zonder nadere controle" : ""}`,
    ]);
  } else {
    rows.push(["Verfijnd rooster", detail.controleVerfijning && schatCellen(detail) > CELLEN_VERFIJNING_MAX ? `geen verfijningscontrole uitgevoerd (rooster groter dan ${CELLEN_VERFIJNING_MAX} cellen)` : "geen verfijningscontrole uitgevoerd (uitgeschakeld)"]);
  }
  const content: Record<string, unknown>[] = [
    { type: "table", title: "Rekencontrole", headers: ["Onderdeel", "Waarde"], rows },
    { type: "spacer", height_mm: 3 },
    {
      type: "paragraph",
      text: `${uitvoer.melding}. Methode: stationaire warmtegeleiding met eindige volumes op een rechthoekig rooster met variabele celmaat; blokken met constante λ, randen met Rs uit NTA 8800:2025+C1:2026 bijlage C; snedevlakken zonder rand zijn adiabatisch. De uitkomsten zijn indicatief en vervangen geen berekening volgens NEN-EN-ISO 10211 of een toets volgens NEN 2778.`,
    },
  ];
  for (const w of uitvoer.waarschuwingen) content.push({ type: "paragraph", text: `• ${w}` });
  return { title: "Rekencontrole en status", level: 1, content };
}
