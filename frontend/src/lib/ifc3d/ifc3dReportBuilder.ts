/**
 * Rapportblad "3D-detail uit IFC" voor de bestaande rapportbouwer (OpenAEC
 * Reports, template standaard_rapport). Noemt model, gekozen punt, kubus, alle
 * aannames en alle bevindingen; dezelfde opzet als `thermal3dReportBuilder.ts`.
 */
import { organisatieNaam } from "../../store/organisatieStore";
import type { IfcVerslag, MateriaalVerslag } from "../../types/ifc3d";
import { RAND_KLASSEN } from "../../types/ifc3d";
import type { T2dUitvoer } from "../../types/thermal2d";
import type { T3dUitvoer } from "../../types/thermal3d";
import type { BeeldVoorRapport } from "../thermal3dBeeld";
import { fEisBbl } from "../thermal3dModel";
import { type Ifc3dStand, type SnedeDeel, kubusVan, snijvlakTeDichtbij } from "./ifc3dModel";

const vast = (v: number, n: number) => (Number(v.toFixed(n)) + 0).toFixed(n);
const todayIso = () => new Date().toISOString().slice(0, 10);

export interface Ifc3dReportInput {
  stand: Ifc3dStand;
  modelNaam: string;
  projectNaam: string;
  verslag: IfcVerslag;
  uitvoer: T3dUitvoer;
  /** Alle bevindingen (kern en IFC-lezen) als regels: ernst, code, element, tekst. */
  bevindingen: { ernst: string; code: string; element: string; tekst: string; plaats: string; gezien: string }[];
  /** Aantal waarschuwingen dat de gebruiker als gezien heeft gemarkeerd (telt niet in het voorbehoud). */
  erkendAantal: number;
  /** Materiaal met de gebruikte λ en herkomst. */
  materialen: (MateriaalVerslag & { herkomst: string })[];
  /** Laagvolgorde buiten → binnen per element met lagen. */
  lagen: { element: string; volgorde: string; afgeleid: boolean }[];
  weggelaten: string[];
  kozijnen: string[];
  /** Redenen waarom er geen Bbl-oordeel over fRsi is (leeg = oordeel mag). */
  voorbehoud: string[];
  beeld?: BeeldVoorRapport | null;
  gebruiksfunctieLabel: string;
  /** 2D-snede uit hetzelfde rooster, als die berekend is. */
  snede?: { as: string; plaats: number; hAs: string; vAs: string; uitvoer: T2dUitvoer; delen: SnedeDeel[]; verfijning: number; randenLoodrecht: number } | null;
}

/** Vaste aannames van het IFC-pad; het rapport noemt ze altijd. */
export function aannamesIfc3d(stand: Ifc3dStand): string[] {
  return [
    `Kieren tot en met ${stand.kierMm} mm tussen elementen zijn gesloten met het materiaal van de buurcellen; elk gesloten gat staat in de bevindingen met plaats en maat (planneraanname f).`,
    "Bij overlap van twee elementen wint het kleinste element (het element met het kleinste meshvolume); overlap boven 1 % van een element staat als waarschuwing in de bevindingen (planneraanname f).",
    "Ingesloten luchtholten krijgen een equivalente λ uit NTA 8800:2025+C1:2026 bijlage F tabel F.1 (dikte en breedte van de holte); holten groter dan 500 mm blokkeren (planneraanname g).",
    "Ramen en deuren (IfcWindow, IfcDoor) rekenen niet mee: een sponning met raam of deur wordt aan de dagkant adiabatisch afgesloten (versie 1, besluit c). Het resultaat is daarom geen ψ of χ van de kozijnaansluiting.",
    `De zes snijvlakken van de kubus zijn adiabatisch en liggen ${stand.kubusMaat / 2} mm van het gekozen punt. De maat van 1 m is ontleend aan NTA 8800:2025+C1:2026 par. 8.6.2.2.2 (snijvlak minstens 1 m vanaf het centrale element); hier gemeten vanaf het punt, niet vanaf de rand van het element.`,
    "Alleen haakse vlakken; een element met een schuin vlak blokkeert tot het wordt weggelaten (versie 1, besluit b).",
    "Laagrichting zonder IfcMaterialLayerSetUsage is afgeleid (eerste laag aan de kant het verst van het binnenpunt) en staat per element in het rapport; de gebruiker kan hem omdraaien.",
    "Volumecontrole: meshvolume tegen IfcQuantityVolume (NetVolume/GrossVolume) als die er is, anders tegen de laagdikten; zonder controle staat dat als bevinding, nooit stil goedgekeurd.",
  ];
}

export async function buildIfc3dReportData(arg: Ifc3dReportInput): Promise<Record<string, unknown>> {
  const today = todayIso();
  const titel = arg.stand.titel || "3D-detail uit IFC (indicatief)";
  return {
    template: "standaard_rapport",
    format: "A4",
    orientation: "portrait",
    project: titel,
    author: organisatieNaam(),
    date: today,
    version: "1.0",
    status: "CONCEPT",
    cover: { subtitle: "Koudebrug uit een IFC-model: L3D, fRsi en temperatuurveld — indicatieve 3D-berekening" },
    colofon: {
      enabled: true,
      adviseur_bedrijf: organisatieNaam(),
      normen: "NTA 8800:2025+C1:2026 par. 8.6.2 (snijvlakken), bijlage C (Rsi/Rse) en bijlage F (luchtholten); Bbl art. 4.119 / tabel 4.117 (f-factor). Indicatief, niet normatief gevalideerd (ISO 10211 niet in bezit).",
      datum: today,
      status_colofon: "CONCEPT",
      revision_history: [{ version: "1.0", date: today, author: "", description: "Eerste opzet" }],
    },
    toc: { enabled: true, title: "Inhoudsopgave", max_depth: 2 },
    sections: [buildInvoer(arg), buildBevindingen(arg), buildResultaat(arg), ...(arg.snede ? [buildSnede(arg.snede, arg.stand)] : []), buildControle(arg)],
    backcover: { enabled: true },
    metadata: { engine: "thermal3d-core ifc (indicatief)", generated_at: new Date().toISOString() },
  };
}

function buildInvoer(arg: Ifc3dReportInput): Record<string, unknown> {
  const { stand } = arg;
  const kubus = kubusVan(stand);
  const punt = stand.punt ? stand.punt.map((v) => Math.round(v)).join(", ") : "–";
  const content: Record<string, unknown>[] = [
    {
      type: "table",
      title: "Model en uitsnede",
      headers: ["Onderdeel", "Waarde"],
      rows: [
        ["IFC-bestand", arg.modelNaam],
        ["IfcProject", arg.projectNaam || "–"],
        ["Gekozen punt (x, y, z) [mm, IFC-stelsel]", punt],
        ["Kubus [mm]", kubus ? `${kubus.min.map(Math.round).join(", ")} tot ${kubus.max.map(Math.round).join(", ")} (ribbe ${stand.kubusMaat})` : "–"],
        ["Snijvlakken", snijvlakTeDichtbij(stand) ? `${stand.kubusMaat / 2} mm van het punt: dichter dan 1 m (NTA 8800 par. 8.6.2.2.2), resultaat met voorbehoud` : `${stand.kubusMaat / 2} mm van het punt`],
        ["Kierdrempel", `${stand.kierMm} mm`],
        ["Raster", `kleinste cel ${stand.raster.minCel} mm, grootste ${stand.raster.maxCel} mm, groei ${stand.raster.groei}, minimaal ${stand.raster.minAantal} cellen per laag`],
        ["Rooster", `${arg.verslag.x.length - 1} × ${arg.verslag.y.length - 1} × ${arg.verslag.z.length - 1} = ${arg.verslag.cellen_totaal.toLocaleString("nl-NL")} cellen, ${arg.verslag.cellen_materiaal.toLocaleString("nl-NL")} met materiaal`],
      ],
    },
    { type: "spacer", height_mm: 3 },
    {
      type: "table",
      title: "Omgevingen en randklassen",
      headers: ["Randklasse", "Rol", "Rs (m²·K/W)", "Vlakjes", "A (m²)"],
      rows: RAND_KLASSEN.map((k, i) => {
        const r = stand.randklassen[k];
        const res = arg.uitvoer.randen.find((x) => x.naam === k);
        return [k.replace("_", " "), r.rol === "adiabatisch" ? "adiabatisch" : `${r.rol} (${r.rol === "binnen" ? stand.tBinnen : stand.tBuiten} °C)`, r.rol === "adiabatisch" ? "–" : vast(r.rs, 2), String(arg.verslag.randvlakken_per_klasse[i] ?? 0), res ? vast(res.oppervlak, 3) : "–"];
      }),
    },
    { type: "spacer", height_mm: 3 },
    {
      type: "table",
      title: "Materialen in de kubus",
      headers: ["IFC-materiaal", "λ (W/(m·K))", "Cellen", "Herkomst λ"],
      rows: arg.materialen.map((m) => [m.naam, m.lambda === null ? "?" : vast(m.lambda, 3), m.cellen.toLocaleString("nl-NL"), m.herkomst]),
    },
    { type: "spacer", height_mm: 3 },
    {
      type: "table",
      title: "Elementen in de kubus",
      headers: ["Element", "Soort", "Cellen", "Meshvolume (m³)", "Qto (m³)", "Controles"],
      rows: arg.verslag.elementen.map((e) => [e.naam || e.id, e.soort, e.cellen.toLocaleString("nl-NL"), vast(e.mesh_volume / 1e9, 4), e.qto_volume === null ? "–" : vast(e.qto_volume / 1e9, 4), e.controles.join("; ") || "–"]),
    },
  ];
  if (arg.lagen.length > 0) {
    content.push({ type: "spacer", height_mm: 3 }, { type: "table", title: "Laagvolgorde buiten → binnen", headers: ["Element", "Lagen (mm)", "Richting"], rows: arg.lagen.map((l) => [l.element, l.volgorde, l.afgeleid ? "afgeleid" : "uit IFC"]) });
  }
  if (arg.weggelaten.length > 0) content.push({ type: "paragraph", text: `Weggelaten door de gebruiker: ${arg.weggelaten.join(", ")}.` });
  if (arg.kozijnen.length > 0) content.push({ type: "paragraph", text: `Ramen en deuren in de kubus, niet meegerekend (kozijn niet in versie 1): ${arg.kozijnen.join(", ")}.` });
  content.push({ type: "spacer", height_mm: 3 }, { type: "heading_2", title: "Aannames" }, { type: "bullet_list", items: aannamesIfc3d(arg.stand) });
  if (arg.beeld) {
    const data = arg.beeld.dataUrl.replace(/^data:image\/png;base64,/, "");
    content.push({ type: "spacer", height_mm: 3 }, { type: "image", src: { data, media_type: "image/png", filename: "detail-3d-ifc.png" }, caption: `3D-beeld zoals getoond in het scherm. ${arg.beeld.bijschrift}`.trim(), width_mm: 150 });
  }
  return { title: "Invoer", level: 1, content };
}

function buildBevindingen(arg: Ifc3dReportInput): Record<string, unknown> {
  const content: Record<string, unknown>[] = [];
  if (arg.bevindingen.length === 0) content.push({ type: "paragraph", text: "Geen bevindingen." });
  else content.push({ type: "table", title: "Alle meldingen van de uitsnede en de rekenkern", headers: ["Ernst", "Code", "Element", "Melding", "Plaats (mm)", "Gezien"], rows: arg.bevindingen.map((b) => [b.ernst, b.code, b.element, b.tekst, b.plaats, b.gezien]) });
  if (arg.erkendAantal > 0) content.push({ type: "paragraph", text: `${arg.erkendAantal} waarschuwing(en) zijn door de gebruiker als gezien gemarkeerd; die tellen niet mee in het voorbehoud bij het Bbl-oordeel.` });
  return { title: "Bevindingen", level: 1, content };
}

function buildResultaat(arg: Ifc3dReportInput): Record<string, unknown> {
  const { uitvoer, stand } = arg;
  const content: Record<string, unknown>[] = [];
  const rows: string[][] = [];
  if (uitvoer.l3d !== null) rows.push(["L3D", `${vast(uitvoer.l3d, 4)} W/K`]);
  rows.push(["Warmtestroom van binnen naar buiten", `${vast(uitvoer.warmtestroom, 2)} W`]);
  for (const o of uitvoer.omgevingen) rows.push([`Oppervlak ${o.naam}`, `${vast(o.oppervlak, 3)} m² bij ${vast(o.t, 1)} °C`]);
  content.push({ type: "table", title: "Warmtestroom", headers: ["Grootheid", "Waarde"], rows });
  content.push({ type: "paragraph", text: "L3D is de warmtestroom door de uitsnede per graad temperatuurverschil. Een χ of ψ volgt pas na aftrek van de ongestoorde delen (U·A, ψ·l); dat doet dit blad niet. Bij een sponning met raam of deur is het geen kozijnaansluiting." });
  if (uitvoer.f_rsi !== null) {
    const eis = fEisBbl(stand.gebruiksfunctie);
    const rsi = [...new Set(Object.values(stand.randklassen).filter((r) => r.rol === "binnen").map((r) => vast(r.rs, 2)))].join(" / ");
    const frows: string[][] = [["fRsi", `${vast(uitvoer.f_rsi, 3)} (Rsi ${rsi})`]];
    if (uitvoer.tsi_min) frows.push(["Laagste binnenoppervlaktetemperatuur", `${vast(uitvoer.tsi_min.t, 2)} °C op (${Math.round(uitvoer.tsi_min.x)}, ${Math.round(uitvoer.tsi_min.y)}, ${Math.round(uitvoer.tsi_min.z)}) mm`]);
    frows.push(["Gebruiksfunctie", arg.gebruiksfunctieLabel]);
    if (eis === null) frows.push(["Eis Bbl art. 4.119 / tabel 4.117", "geen eis"]);
    else if (arg.voorbehoud.length > 0) frows.push(["Eis Bbl art. 4.119 / tabel 4.117", `fRsi ≥ ${vast(eis, 2)}: geen oordeel. ${arg.voorbehoud.join(" ")}`]);
    else frows.push(["Eis Bbl art. 4.119 / tabel 4.117", `fRsi ≥ ${vast(eis, 2)}: ${uitvoer.f_rsi >= eis ? "voldoet" : "voldoet niet"}${arg.erkendAantal > 0 ? ` (${arg.erkendAantal} waarschuwing(en) als gezien gemarkeerd)` : ""}`]);
    if (arg.weggelaten.length > 0) frows.push(["Weggelaten elementen", arg.weggelaten.join(", ")]);
    content.push({ type: "spacer", height_mm: 3 }, { type: "table", title: "Binnenoppervlaktetemperatuurfactor", headers: ["Grootheid", "Waarde"], rows: frows });
    content.push({ type: "paragraph", text: "Bbl tabel 4.117 eist bepaling volgens NEN 2778; die bepalingsmethode is hier niet getoetst. Voor een schimmel- of condensatietoets geldt meestal een hogere Rsi (bijvoorbeeld 0,25) en komt fRsi lager uit." });
  }
  return { title: "Resultaat", level: 1, content };
}

function buildControle(arg: Ifc3dReportInput): Record<string, unknown> {
  const { uitvoer } = arg;
  const rows: string[][] = [
    ["Rooster", `${uitvoer.oplosser.cellen.toLocaleString("nl-NL")} cellen met materiaal (${uitvoer.rooster.cellen_totaal.toLocaleString("nl-NL")} totaal)`],
    ["Oplosser", `${uitvoer.oplosser.iteraties} iteraties, residu ${uitvoer.oplosser.residu.toExponential(1)}, fout in warmtebalans ${uitvoer.oplosser.balansfout.toExponential(1)}`],
    ["Verfijningscontrole", "niet uitgevoerd (het rooster volgt de IFC-geometrie; vergelijk zo nodig met een kleinere grootste cel)"],
  ];
  const content: Record<string, unknown>[] = [
    { type: "table", title: "Rekencontrole", headers: ["Onderdeel", "Waarde"], rows },
    { type: "spacer", height_mm: 3 },
    {
      type: "paragraph",
      text: `${uitvoer.melding}. Methode: de geometrie van de elementen in de kubus is uit de IFC-driehoeken op een rechthoekig rooster gezet (pariteit van snijpunten per celrij), lagen uit IfcMaterialLayerSetUsage, lucht per samenhangend gebied geclassificeerd als binnen (IfcSpace), buiten (raakt de kubusrand) of ingesloten. Daarop stationaire warmtegeleiding met eindige volumes, zoals het 3D-detail. De uitkomsten zijn indicatief en vervangen geen berekening volgens NEN-EN-ISO 10211 of een toets volgens NEN 2778.`,
    },
  ];
  for (const w of uitvoer.waarschuwingen) content.push({ type: "paragraph", text: `• ${w}` });
  return { title: "Controle", level: 1, content };
}

function buildSnede(sn: NonNullable<Ifc3dReportInput["snede"]>, stand: Ifc3dStand): Record<string, unknown> {
  const u = sn.uitvoer;
  const rows: string[][] = [
    ["Snijvlak", `loodrecht op ${sn.as}, door ${sn.as} = ${Math.round(sn.plaats)} mm (assen van de snede: ${sn.hAs} horizontaal, ${sn.vAs} verticaal)`],
    ["Verfijning", `${sn.verfijning} deel/delen per cel per richting`],
    ["Randvlakken loodrecht op de snede", sn.randenLoodrecht > 0 ? `${sn.randenLoodrecht} vlakken met binnen- of buitenlucht boven of onder de plak vallen in 2D weg (adiabatisch): L2D is hier niet representatief` : "geen"],
    ["L2D", `${vast(u.l2d, 4)} W/(m·K)`],
    ["Warmtestroom van binnen naar buiten", `${vast(u.warmtestroom, 3)} W/m`],
  ];
  if (u.psi !== null) {
    rows.push(["Σ U·l", `${vast(u.som_ul, 4)} W/(m·K) (${sn.delen.map((d) => `${d.naam || "deel"}: U ${vast(d.u, 3)} × ${Math.round(d.lengte)} mm`).join("; ")})`]);
    rows.push(["ψ = L2D − Σ U·l", `${vast(u.psi, 4)} W/(m·K)`]);
  }
  if (u.f_rsi !== null) rows.push(["fRsi (snede)", vast(u.f_rsi, 3)]);
  if (u.tsi_min) rows.push(["Laagste binnenoppervlaktetemperatuur (snede)", `${vast(u.tsi_min.t, 2)} °C op (${Math.round(u.tsi_min.x)}, ${Math.round(u.tsi_min.y)}) mm`]);
  const randen = u.randen.filter((r) => r.lengte > 0).map((r) => [r.naam, r.soort, `${Math.round(r.lengte)} mm`, `${vast(r.warmtestroom, 3)} W/m`]);
  const content: Record<string, unknown>[] = [
    { type: "table", title: "2D-snede uit hetzelfde rooster", headers: ["Grootheid", "Waarde"], rows },
    { type: "spacer", height_mm: 3 },
    { type: "table", title: "Randen in de snede", headers: ["Klasse", "Soort", "Lengte", "Warmtestroom"], rows: randen.length ? randen : [["–", "–", "–", "–"]] },
    {
      type: "paragraph",
      text: `De snede is een plak van een cel dik uit het 3D-rooster (celmidden ${sn.as} = ${Math.round(sn.plaats)} mm), doorgerekend met de 2D-kern (${u.oplosser.cellen.toLocaleString("nl-NL")} cellen, ${u.oplosser.iteraties} iteraties, fout in de warmtebalans ${u.oplosser.balansfout.toExponential(1)}). De zijden loodrecht op de snede zijn adiabatisch; de randen en Rs zijn die van de 3D-berekening (${Object.entries(stand.randklassen)
        .map(([k, r]) => `${k}: ${r.rol}${r.rol === "adiabatisch" ? "" : ` Rs ${vast(r.rs, 2)}`}`)
        .join(", ")}). ψ geldt alleen voor de opgegeven 1D-delen en lengten; zonder delen is er geen ψ.${u.psi === null ? " In deze snede zijn geen 1D-delen opgegeven." : ""}`,
    },
  ];
  for (const w of u.waarschuwingen) content.push({ type: "paragraph", text: `• ${w}` });
  return { title: "2D-snede", level: 1, content };
}
