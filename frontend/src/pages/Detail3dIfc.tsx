/**
 * 3D-detail uit IFC (indicatief) - route `/detail-3d-ifc`.
 *
 * Open een IFC-bestand in de browser (web-ifc), kies een punt in het model,
 * en de kern (`crates/thermal3d-core`, module `ifc`) zet de elementen in een
 * kubus rond dat punt op een rooster, classificeert de lucht en rekent de
 * stationaire warmtegeleiding door. Alles lokaal, niets wordt verstuurd.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import * as THREE from "three";

import { BevindingenLijst, type BevindingRegel, sorteerBevindingen } from "../components/ifc3d/BevindingenLijst";
import { ElementenTabel, lagenBuitenNaarBinnen } from "../components/ifc3d/ElementenTabel";
import { MaterialenTabel } from "../components/ifc3d/MaterialenTabel";
import { RandklassenTabel } from "../components/ifc3d/RandklassenTabel";
import { ResultaatIfcPaneel } from "../components/ifc3d/ResultaatIfcPaneel";
import { SnedePaneel } from "../components/ifc3d/SnedePaneel";
import { validateIfcFile } from "../components/ifcImport/UploadPanel";
import { PageHeader } from "../components/layout/PageHeader";
import { Viewer3d, type Viewer3dBron } from "../components/thermal3d/Viewer3d";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import { bouwModelMeshes, bouwVoxels, bronModel, kijkrichtingBinnenpunt, materiaalKleur, omhullendeModel, omhullendeRooster } from "../lib/ifc3d/ifc3dBron";
import { Ifc3dRekenaar } from "../lib/ifc3d/ifc3dClient";
import { materiaalHerkomst } from "../lib/ifc3d/ifc3dMateriaal";
import { AS_NAMEN, type Ifc3dStand, KIER_MAX_MM, KUBUS_MAX_MM, KUBUS_MIN_MM, type Vec3, kubusVan, leegIfc3d, metSchermInstellingen, naarInvoerRandklassen, naarSnedeInvoer, snedePlaats, snijvlakTeDichtbij } from "../lib/ifc3d/ifc3dModel";
import { buildIfc3dReportData } from "../lib/ifc3d/ifc3dReportBuilder";
import { type IfcModel, openIfcModel } from "../lib/ifc3d/ifcModel";
import { type Uitsnede, maakUitsnede, omhullendeMm } from "../lib/ifc3d/ifcUitsnede";
import { generateReportDirect } from "../lib/reportClient";
import type { BeeldVoorRapport } from "../lib/thermal3dBeeld";
import { BYTES_PER_CEL, CELLEN_MAX, SECONDEN_PER_MILJOEN } from "../lib/thermal3dModel";
import { downloadBlob, veiligeBestandsnaam } from "../lib/zaagplan/bestand";
import { useIfc3dStore } from "../store/ifc3dStore";
import { useToastStore } from "../store/toastStore";
import { type ElementVerslag, type IfcCellen, type IfcVerslag, RAND_KLASSEN, type Snede2d, type SnedeResultaat } from "../types/ifc3d";
import type { T3dUitvoer, T3dVeld } from "../types/thermal3d";

interface RoosterStand {
  uitsnede: Uitsnede;
  verslag: IfcVerslag;
  cellen: IfcCellen;
  duurMs: number;
  uitsnedeMs: number;
  /** Sleutel van de invoer waarmee dit rooster is gemaakt. */
  sleutel: string;
}

interface BerekenStand {
  uitvoer: T3dUitvoer;
  veld: T3dVeld | null;
  duurMs: number;
  /** Sleutel van rooster + randklassen + temperaturen. */
  sleutel: string;
  /** Instellingen waarmee gerekend is; het rapport gebruikt deze, niet de huidige. */
  stand: Ifc3dStand;
}

interface SnedeStandResultaat {
  resultaat: SnedeResultaat;
  duurMs: number;
  /** Sleutel van rooster + snijvlak + randklassen + temperaturen + delen. */
  sleutel: string;
}

/** Kernmeldingen over lucht die door een weggelaten element kunnen ontstaan. */
const LUCHT_CODES = new Set(["luchtpad", "binnenlucht_raakt_rand", "buitenlucht_gebied", "geen_binnenlucht", "geen_buitenlucht", "holte_lambda_eq", "luchtruimte_te_groot"]);

const randSleutel = (s: Ifc3dStand) => JSON.stringify([s.randklassen, s.tBinnen, s.tBuiten]);
const snedeSleutel = (s: Ifc3dStand) => JSON.stringify([s.snede.as, snedePlaats(s), s.snede.delen, s.snede.verfijning, randSleutel(s)]);

/** Doorzichtig vlak op de plaats van de 2D-snede, in scene-eenheden (m, z omhoog → three y). */
function snijvlakMesh(omhul: { min: Vec3; max: Vec3 }, as: 0 | 1 | 2, plaats: number): () => THREE.Object3D {
  return () => {
    const maat = [0, 1, 2].map((a) => (omhul.max[a]! - omhul.min[a]!) / 1000);
    const midden = [0, 1, 2].map((a) => (omhul.min[a]! + omhul.max[a]!) / 2000) as Vec3;
    midden[as] = plaats / 1000;
    const [ha, va] = as === 2 ? [0, 1] : as === 1 ? [0, 2] : [1, 2];
    const geom = new THREE.PlaneGeometry(maat[ha]!, maat[va]!);
    const mat = new THREE.MeshBasicMaterial({ color: 0x0ea5e9, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(geom, mat);
    // IFC (x, y, z omhoog) → scene (x, z, -y): een vlak loodrecht op x blijft loodrecht op x,
    // loodrecht op y wordt loodrecht op scene-z, loodrecht op z wordt horizontaal (scene-y).
    if (as === 0) mesh.rotation.y = Math.PI / 2;
    else if (as === 2) mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(midden[0], midden[2], -midden[1]);
    mesh.userData.kiesbaar = false;
    return mesh;
  };
}

function kiesIfcBestand(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".ifc";
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

export function Detail3dIfc() {
  const { t } = useTranslation();
  const { stand, wijzig, materiaalKeuzes, kiesMateriaal, erkend, erken, wisErkend } = useIfc3dStore();
  const addToast = useToastStore((s) => s.addToast);

  const [model, setModel] = useState<IfcModel | null>(null);
  const [laadBezig, setLaadBezig] = useState(false);
  const [uitgesloten, setUitgesloten] = useState<ReadonlySet<number>>(() => new Set());
  const [omgedraaid, setOmgedraaid] = useState<ReadonlySet<number>>(() => new Set());
  const [rooster, setRooster] = useState<RoosterStand | null>(null);
  const [roosterBezig, setRoosterBezig] = useState(false);
  const [roosterFout, setRoosterFout] = useState<string | null>(null);
  const [resultaat, setResultaat] = useState<BerekenStand | null>(null);
  const [berekenBezig, setBerekenBezig] = useState(false);
  const [berekenFout, setBerekenFout] = useState<string | null>(null);
  const [modus, setModus] = useState<"model" | "rooster">("model");
  const [toonElementen, setToonElementen] = useState(false);
  const [toonLucht, setToonLucht] = useState(true);
  const [markering, setMarkering] = useState<Vec3 | null>(null);
  const [gekozenBevinding, setGekozenBevinding] = useState<string | null>(null);
  const [uitgelichtMateriaal, setUitgelichtMateriaal] = useState<string | null>(null);
  const [rapportBezig, setRapportBezig] = useState(false);
  const [snedeVoorbeeld, setSnedeVoorbeeld] = useState<Snede2d | null>(null);
  const [snedeResultaat, setSnedeResultaat] = useState<SnedeStandResultaat | null>(null);
  const [snedeBezig, setSnedeBezig] = useState(false);
  const [snedeFout, setSnedeFout] = useState<string | null>(null);
  const snedeVolgnr = useRef(0);
  const rekenaar = useRef<Ifc3dRekenaar | null>(null);
  const beeld = useRef<(() => BeeldVoorRapport | null) | null>(null);
  const volgnr = useRef(0);
  const materialenKaart = useRef<HTMLDivElement | null>(null);
  // Het model als ref voor het opruimen bij verlaten: de opruimfunctie van een
  // effect zonder afhankelijkheden ziet anders alleen de eerste (lege) waarde.
  const modelRef = useRef<IfcModel | null>(null);
  modelRef.current = model;

  const getRekenaar = () => (rekenaar.current ??= new Ifc3dRekenaar());
  useEffect(
    () => () => {
      rekenaar.current?.sluit();
      modelRef.current?.sluit();
    },
    [],
  );

  const kubus = useMemo(() => kubusVan(stand), [stand.punt, stand.kubusMaat]); // eslint-disable-line react-hooks/exhaustive-deps
  const modelSleutel = model ? `${model.bestandNaam}:${model.bestandBytes}` : "";

  // ---- IFC openen ----
  const laad = async (bestand: File) => {
    const probleem = validateIfcFile(bestand);
    if (probleem) {
      addToast(probleem, "error");
      return;
    }
    setLaadBezig(true);
    try {
      const nieuw = await openIfcModel(bestand);
      model?.sluit();
      setModel(nieuw);
      // Een bewaard punt hoort bij het vorige bestand: buiten de omhullende van dit model vervalt het.
      const omhul = omhullendeModel(nieuw.meshes);
      if (stand.punt && omhul && stand.punt.some((v, a) => v < omhul.min[a]! - 1 || v > omhul.max[a]! + 1)) {
        wijzig((s) => ({ ...s, punt: null, snede: { ...s.snede, plaats: null } }));
      }
      setRooster(null);
      setResultaat(null);
      setRoosterFout(null);
      setUitgesloten(new Set());
      setOmgedraaid(new Set());
      setModus("model");
      setMarkering(null);
      wisErkend();
      if (!stand.titel) wijzig((s) => ({ ...s, titel: nieuw.projectNaam || nieuw.bestandNaam.replace(/\.ifc$/i, "") }));
      addToast(t("detail3dIfc.geopend", { aantal: nieuw.meshes.size, seconden: (nieuw.duurMs / 1000).toFixed(1) }), "success");
    } catch (err) {
      addToast(t("detail3dIfc.openFout", { fout: err instanceof Error ? err.message : String(err) }), "error");
    } finally {
      setLaadBezig(false);
    }
  };
  const openen = async () => {
    const bestand = await kiesIfcBestand();
    if (bestand) await laad(bestand);
  };
  // Alleen in ontwikkeling: `?ifc=<url>` laadt een bestand zonder bestandskiezer (rooktest met een lokale server).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const url = new URLSearchParams(window.location.search).get("ifc");
    if (!url) return;
    (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const naam = url.split("/").pop() || "model.ifc";
        await laad(new File([await res.blob()], naam, { type: "application/octet-stream" }));
      } catch (err) {
        addToast(t("detail3dIfc.openFout", { fout: err instanceof Error ? err.message : String(err) }), "error");
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Uitsnede + rooster (automatisch bij elke wijziging van punt, kubus, drempels, keuzes) ----
  const roosterSleutel = JSON.stringify([modelSleutel, stand.punt, stand.kubusMaat, stand.kierMm, stand.raster, [...uitgesloten].sort(), [...omgedraaid].sort(), materiaalKeuzes]);
  useEffect(() => {
    if (!model || !kubus) {
      // Geen punt (bijvoorbeeld "Standaard"): lopend antwoord vervalt, oude staat weg.
      volgnr.current++;
      setRooster(null);
      setResultaat(null);
      setSnedeResultaat(null);
      setRoosterBezig(false);
      return;
    }
    const mijn = ++volgnr.current;
    setRoosterBezig(true);
    setRoosterFout(null);
    const timer = window.setTimeout(async () => {
      try {
        const t0 = performance.now();
        const uitsnede = maakUitsnede(model.api, model.modelId, model.meshes, kubus.min, kubus.max, {
          lambdaVoor: (naam) => materiaalHerkomst(naam, materiaalKeuzes).lambda,
          uitgesloten,
          omgedraaid,
          zonderMesh: model.zonderMesh,
          geometrieFouten: model.geometrieFouten,
        });
        const uitsnedeMs = performance.now() - t0;
        const invoer = metSchermInstellingen(uitsnede.invoer, stand);
        const r = await getRekenaar().rooster(invoer, true);
        if (mijn !== volgnr.current) return;
        if (!r.cellen) throw new Error("geen celvelden ontvangen");
        setRooster({ uitsnede, verslag: r.verslag, cellen: r.cellen, duurMs: r.duurMs, uitsnedeMs, sleutel: roosterSleutel });
        setResultaat(null);
        setSnedeResultaat(null);
        setModus("rooster");
      } catch (err) {
        if (mijn !== volgnr.current) return;
        setRooster(null);
        setResultaat(null);
        setRoosterFout(err instanceof Error ? err.message : String(err));
      } finally {
        if (mijn === volgnr.current) setRoosterBezig(false);
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [roosterSleutel]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Berekening ----
  const bereken = async () => {
    if (!rooster || rooster.verslag.blokkerend) return;
    setBerekenBezig(true);
    setBerekenFout(null);
    try {
      const r = await getRekenaar().bereken(naarInvoerRandklassen(stand), true);
      setResultaat({ uitvoer: r.uitvoer, veld: r.veld, duurMs: r.duurMs, sleutel: `${rooster.sleutel}|${randSleutel(stand)}`, stand });
    } catch (err) {
      setBerekenFout(err instanceof Error ? err.message : String(err));
    } finally {
      setBerekenBezig(false);
    }
  };
  const resultaatVerouderd = resultaat !== null && rooster !== null && resultaat.sleutel !== `${rooster.sleutel}|${randSleutel(stand)}`;

  // ---- 2D-snede (stap 7): voorbeeldplak bij elke wijziging, berekening op knopdruk ----
  const plaatsSnede = snedePlaats(stand);
  const voorbeeldSleutel = JSON.stringify([rooster?.sleutel ?? null, stand.snede.as, plaatsSnede]);
  useEffect(() => {
    const mijn = ++snedeVolgnr.current;
    if (!rooster || plaatsSnede === null) {
      setSnedeVoorbeeld(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const r = await getRekenaar().snede(stand.snede.as, plaatsSnede);
        if (mijn === snedeVolgnr.current) {
          setSnedeVoorbeeld(r.snede);
          setSnedeFout(null);
        }
      } catch (err) {
        if (mijn === snedeVolgnr.current) {
          setSnedeVoorbeeld(null);
          setSnedeFout(err instanceof Error ? err.message : String(err));
        }
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [voorbeeldSleutel]); // eslint-disable-line react-hooks/exhaustive-deps
  const berekenSnede = async () => {
    if (!rooster || rooster.verslag.blokkerend || plaatsSnede === null) return;
    setSnedeBezig(true);
    setSnedeFout(null);
    try {
      const r = await getRekenaar().snedeBereken(naarSnedeInvoer(stand, plaatsSnede));
      setSnedeResultaat({ resultaat: r.resultaat, duurMs: r.duurMs, sleutel: `${rooster.sleutel}|${snedeSleutel(stand)}` });
    } catch (err) {
      setSnedeFout(err instanceof Error ? err.message : String(err));
    } finally {
      setSnedeBezig(false);
    }
  };
  const snedeVerouderd = snedeResultaat !== null && (rooster === null || snedeResultaat.sleutel !== `${rooster.sleutel}|${snedeSleutel(stand)}`);

  // ---- Bevindingen ----
  const elementBbox = useCallback(
    (index: number | null | undefined): { min: Vec3; max: Vec3 } | null => {
      if (index == null || !rooster || !model) return null;
      const id = rooster.uitsnede.expressIds[index];
      const mesh = id === undefined ? undefined : model.meshes.get(id);
      return mesh ? omhullendeMm(mesh) : null;
    },
    [rooster, model],
  );
  /** Namen van de weggelaten elementen; voor de koppeling met luchtmeldingen en het Bbl-voorbehoud. */
  const weggelatenNamen = useMemo(() => [...uitgesloten].map((id) => model?.meshes.get(id)?.naam ?? String(id)), [uitgesloten, model]);
  const bevindingen = useMemo<BevindingRegel[]>(() => {
    if (!rooster) return [];
    // Stabiele sleutel (ook voor "gezien" in de store); twee gelijke meldingen krijgen een volgnummer.
    const gezien = new Map<string, number>();
    const lijst: BevindingRegel[] = rooster.verslag.bevindingen.map((b) => {
      const el = b.element != null ? rooster.verslag.elementen[b.element] : undefined;
      const bb = b.plaats ? null : elementBbox(b.element);
      const basis = `${b.ernst}|${b.code}|${b.element ?? ""}|${b.plaats?.map(Math.round).join(",") ?? ""}|${b.materiaal ?? ""}|${b.waarde ?? ""}`;
      const n = (gezien.get(basis) ?? 0) + 1;
      gezien.set(basis, n);
      const sleutel = n === 1 ? basis : `${basis}#${n}`;
      // Een luchtmelding kan het gevolg zijn van een weggelaten element: de ruimte ervan is lucht geworden.
      const tekst = LUCHT_CODES.has(b.code) && weggelatenNamen.length > 0 ? `${b.tekst} ${t("detail3dIfc.weggelatenVerband", { namen: weggelatenNamen.join(", ") })}` : b.tekst;
      return {
        ...b,
        tekst,
        sleutel,
        elementNaam: el?.naam || el?.id,
        springPlaats: b.plaats ?? (bb ? ([(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2] as Vec3) : null),
        expressId: b.element != null ? (rooster.uitsnede.expressIds[b.element] ?? null) : null,
        erkend: erkend.includes(sleutel),
      };
    });
    for (const u of rooster.uitsnede.bevindingen) {
      const sleutel = `${u.code}|${u.expressId ?? ""}`;
      const mesh = u.expressId != null ? model?.meshes.get(u.expressId) : undefined;
      const bb = mesh ? omhullendeMm(mesh) : null;
      lijst.push({
        ernst: u.ernst,
        code: u.code,
        tekst: u.tekst,
        plaats: null,
        element: null,
        materiaal: null,
        waarde: null,
        sleutel,
        elementNaam: u.naam,
        springPlaats: bb ? ([(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2] as Vec3) : null,
        expressId: u.expressId,
        erkend: erkend.includes(sleutel),
      });
    }
    rooster.uitsnede.meldingen.forEach((m, i) => lijst.push({ ernst: "info", code: "ifc_lezen", tekst: m, sleutel: `ifc_lezen|${i}`, erkend: false }));
    for (const o of rooster.uitsnede.overgeslagen) lijst.push({ ernst: "info", code: "type_overgeslagen", tekst: t("detail3dIfc.typeOvergeslagen", { type: o.typeNaam, aantal: o.aantal }), sleutel: `type|${o.typeNaam}`, erkend: false });
    return sorteerBevindingen(lijst);
  }, [rooster, erkend, elementBbox, t, weggelatenNamen, model]);

  /**
   * Redenen waarom er geen Bbl-oordeel over fRsi wordt gegeven: weggelaten
   * elementen, overgeslagen kozijnen, een snijvlak binnen 1 m of een open
   * waarschuwing. De waarde blijft zichtbaar; het oordeel niet.
   */
  const voorbehoud = useMemo<string[]>(() => {
    if (!rooster) return [];
    const uit: string[] = [];
    if (weggelatenNamen.length > 0) uit.push(t("detail3dIfc.voorbehoud.weggelaten", { namen: weggelatenNamen.join(", ") }));
    if (rooster.uitsnede.kozijnen.length > 0) uit.push(t("detail3dIfc.voorbehoud.kozijnen", { aantal: rooster.uitsnede.kozijnen.length }));
    if (snijvlakTeDichtbij(stand)) uit.push(t("detail3dIfc.voorbehoud.snijvlak", { afstand: stand.kubusMaat / 2 }));
    const overgeslagenAantal = rooster.uitsnede.overgeslagen.reduce((som, o) => som + o.aantal, 0);
    if (overgeslagenAantal > 0) uit.push(t("detail3dIfc.voorbehoud.overgeslagen", { aantal: overgeslagenAantal, typen: rooster.uitsnede.overgeslagen.map((o) => o.typeNaam).join(", ") }));
    const open = bevindingen.filter((b) => b.ernst === "waarschuwing" && !b.erkend).length;
    if (open > 0) uit.push(t("detail3dIfc.voorbehoud.waarschuwingen", { aantal: open }));
    return uit;
  }, [rooster, weggelatenNamen, stand, bevindingen, t]);

  const spring = (b: BevindingRegel) => {
    setGekozenBevinding(b.sleutel);
    if (b.springPlaats) setMarkering(b.springPlaats);
    if (b.code === "onbekend_materiaal" && b.materiaal) naarMateriaal(b.materiaal);
  };
  const toggle = (set: ReadonlySet<number>, id: number) => {
    const n = new Set(set);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  };
  const weglaten = (id: number) => setUitgesloten((s) => toggle(s, id));
  const omdraaien = (id: number) => setOmgedraaid((s) => toggle(s, id));
  const naarMateriaal = (naam: string) => {
    setUitgelichtMateriaal(naam);
    materialenKaart.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const buitenEerst = useCallback(
    (e: ElementVerslag): boolean | null => {
      if (e.lagen_as === null || e.lage_kant_eerst === null || !rooster || !kubus) return null;
      const bb = elementBbox(e.index);
      if (!bb) return null;
      const bp = rooster.uitsnede.invoer.binnenpunt ?? ([(kubus.min[0] + kubus.max[0]) / 2, (kubus.min[1] + kubus.max[1]) / 2, (kubus.min[2] + kubus.max[2]) / 2] as Vec3);
      const as = e.lagen_as;
      const lageKantBuiten = bp[as]! > (bb.min[as]! + bb.max[as]!) / 2;
      return lageKantBuiten === e.lage_kant_eerst;
    },
    [rooster, kubus, elementBbox],
  );

  // ---- Beeld ----
  const kleurVan = useCallback((i: number) => materiaalKleur(i), []);
  const binnenRanden = useMemo(() => new Set(RAND_KLASSEN.map((k, i) => (stand.randklassen[k].rol === "binnen" ? i : -1)).filter((i) => i >= 0)), [stand.randklassen]);
  const bron = useMemo<Viewer3dBron | undefined>(() => {
    if (!model) return undefined;
    if (modus === "model" || !rooster) return { ...bronModel(model.meshes, modelSleutel, false), cameraSleutel: `model:${modelSleutel}` };
    const omhul = omhullendeRooster(rooster.verslag);
    return {
      sleutel: `rooster:${rooster.sleutel}:${toonLucht}`,
      // Camera alleen opnieuw richten bij een ander model of een andere omhullende, niet bij "lucht tonen".
      cameraSleutel: `rooster:${modelSleutel}`,
      omhul,
      bouwMaterialen: (clip) => bouwVoxels(rooster.verslag, rooster.cellen, kleurVan, clip, toonLucht).objecten,
      binnenRanden,
      kijkrichting: (kant) => kijkrichtingBinnenpunt(omhul, rooster.uitsnede.invoer.binnenpunt ?? null, kant),
    };
  }, [model, modus, rooster, modelSleutel, kleurVan, binnenRanden, toonLucht]);
  const extra = useMemo(() => {
    if (!model || !rooster || modus !== "rooster") return null;
    const inKubus = toonElementen ? new Map([...model.meshes].filter(([id]) => rooster.uitsnede.expressIds.includes(id))) : null;
    const omhul = omhullendeRooster(rooster.verslag);
    const vlak = plaatsSnede === null ? null : snijvlakMesh(omhul, stand.snede.as, plaatsSnede);
    return (clip: THREE.Plane[] | null) => [...(inKubus ? bouwModelMeshes(inKubus, clip, true) : []), ...(vlak ? [vlak()] : [])];
  }, [model, rooster, modus, toonElementen, plaatsSnede, stand.snede.as]);
  const onKlik = useCallback(
    (p: { x: number; y: number; z: number }) => {
      if (modus !== "model") return;
      const punt: Vec3 = [Math.round(p.x), Math.round(p.y), Math.round(p.z)];
      setMarkering(null);
      setGekozenBevinding(null);
      wijzig((s) => ({ ...s, punt }));
    },
    [modus, wijzig],
  );

  // ---- Rapport ----
  const rapport = async () => {
    if (!rooster || !resultaat || !model) return;
    setRapportBezig(true);
    try {
      const data = await buildIfc3dReportData({
        // Rooster- en rekeninstellingen van het moment van rekenen; naam en gebruiksfunctie (eis en label) uit de huidige stand, zoals het scherm.
        stand: { ...resultaat.stand, titel: stand.titel, gebruiksfunctie: stand.gebruiksfunctie },
        modelNaam: model.bestandNaam,
        projectNaam: model.projectNaam,
        verslag: rooster.verslag,
        uitvoer: resultaat.uitvoer,
        bevindingen: bevindingen.map((b) => ({ ernst: b.ernst, code: b.code, element: b.elementNaam ?? "–", tekst: b.tekst, plaats: b.plaats ? b.plaats.map((v) => Math.round(v)).join(", ") : "–", gezien: b.erkend ? "ja" : "" })),
        erkendAantal: bevindingen.filter((b) => b.ernst === "waarschuwing" && b.erkend).length,
        materialen: rooster.verslag.materialen.map((m) => ({ ...m, herkomst: materiaalHerkomst(m.naam, materiaalKeuzes).omschrijving })),
        lagen: rooster.verslag.elementen
          .filter((e) => e.lagen.length > 1)
          .map((e) => ({ element: e.naam || e.id, volgorde: lagenBuitenNaarBinnen(e, buitenEerst(e)).join(" | "), afgeleid: rooster.uitsnede.invoer.elementen[e.index]?.lagenset?.lage_kant_eerst == null })),
        weggelaten: weggelatenNamen,
        voorbehoud,
        kozijnen: rooster.uitsnede.kozijnen.map((k) => k.naam),
        beeld: beeld.current?.() ?? null,
        gebruiksfunctieLabel: t(`detail3d.functies.${stand.gebruiksfunctie}`),
        snede:
          snedeResultaat && !snedeVerouderd
            ? {
                as: AS_NAMEN[stand.snede.as],
                plaats: snedeResultaat.resultaat.snede.plaats,
                hAs: AS_NAMEN[snedeResultaat.resultaat.snede.h_as],
                vAs: AS_NAMEN[snedeResultaat.resultaat.snede.v_as],
                uitvoer: snedeResultaat.resultaat.uitvoer,
                delen: stand.snede.delen,
                verfijning: stand.snede.verfijning,
                randenLoodrecht: snedeResultaat.resultaat.snede.randen_loodrecht,
              }
            : null,
      });
      const blob = await generateReportDirect(data);
      downloadBlob(`${veiligeBestandsnaam(stand.titel, "detail-3d-ifc")}-rapport.pdf`, blob);
    } catch (err) {
      addToast(t("detail3d.rapportFout", { fout: err instanceof Error ? err.message : String(err) }), "error");
    } finally {
      setRapportBezig(false);
    }
  };

  const getalVeld = (sleutel: "kubusMaat" | "kierMm", min: number, max: number) => ({
    type: "number" as const,
    value: stand[sleutel],
    min,
    max,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = Number(e.target.value);
      if (e.target.value !== "" && Number.isFinite(v) && v >= min && v <= max) wijzig((s) => ({ ...s, [sleutel]: v }));
    },
  });
  const rasterVeld = (sleutel: keyof Ifc3dStand["raster"], min: number, max = 1000) => ({
    type: "number" as const,
    value: stand.raster[sleutel],
    min,
    max,
    step: sleutel === "groei" ? 0.1 : 1,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = Number(e.target.value);
      if (e.target.value !== "" && Number.isFinite(v) && v >= min && v <= max) wijzig((s) => ({ ...s, raster: { ...s.raster, [sleutel]: v } }));
    },
  });

  const cellen = rooster?.verslag.cellen_totaal ?? 0;
  const blokkerend = rooster ? rooster.verslag.blokkerend || rooster.uitsnede.bevindingen.some((b) => b.ernst === "blokkerend") : true;
  const materiaalNaam = (i: number | null) => (i === null || !rooster ? "" : (rooster.verslag.materialen[i]?.naam ?? ""));

  return (
    <div>
      <PageHeader
        title={t("detail3dIfc.titel")}
        subtitle={t("detail3dIfc.ondertitel")}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={openen} disabled={laadBezig} data-testid="ifc-openen">
              {laadBezig ? t("detail3dIfc.openBezig") : t("detail3dIfc.openen")}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => wijzig(() => ({ ...leegIfc3d(), titel: stand.titel }))}>
              {t("detail3dIfc.standaard")}
            </Button>
            <Button variant="secondary" size="sm" onClick={rapport} disabled={!resultaat || resultaatVerouderd || roosterBezig || rapportBezig}>
              {rapportBezig ? t("detail3d.rapportBezig") : t("detail3d.rapport")}
            </Button>
            <Button size="sm" onClick={bereken} disabled={!rooster || blokkerend || roosterBezig || berekenBezig} data-testid="ifc-bereken">
              {berekenBezig ? t("detail3d.bezig") : t("detail3d.bereken")}
            </Button>
          </>
        }
      />

      <div className="space-y-4 p-6">
        <div role="note" className="oa-warning-box rounded-md border px-3 py-2 text-sm font-medium">
          {t("detail3dIfc.melding")}
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
          <Card title={modus === "model" ? t("detail3dIfc.beeld.model") : t("detail3dIfc.beeld.rooster")}>
            {!model ? (
              <div className="flex h-[420px] flex-col items-center justify-center gap-3 rounded border border-dashed border-[var(--oaec-border)] text-sm text-on-surface-muted">
                <p>{t("detail3dIfc.geenModel")}</p>
                <Button onClick={openen} disabled={laadBezig}>
                  {laadBezig ? t("detail3dIfc.openBezig") : t("detail3dIfc.openen")}
                </Button>
              </div>
            ) : (
              <>
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-on-surface-muted">{t(modus === "model" ? "detail3dIfc.beeld.klikUitleg" : "detail3dIfc.beeld.roosterUitleg")}</span>
                  {rooster && modus === "rooster" && (
                    <Button size="sm" variant="secondary" onClick={() => setModus("model")}>
                      {t("detail3dIfc.beeld.anderPunt")}
                    </Button>
                  )}
                  {rooster && modus === "model" && (
                    <Button size="sm" variant="secondary" onClick={() => setModus("rooster")}>
                      {t("detail3dIfc.beeld.naarRooster")}
                    </Button>
                  )}
                  {modus === "rooster" && (
                    <>
                      <label className="flex items-center gap-1 text-on-surface-secondary">
                        <input type="checkbox" checked={toonLucht} onChange={(e) => setToonLucht(e.target.checked)} />
                        {t("detail3dIfc.beeld.toonLucht")}
                      </label>
                      <label className="flex items-center gap-1 text-on-surface-secondary">
                        <input type="checkbox" checked={toonElementen} onChange={(e) => setToonElementen(e.target.checked)} />
                        {t("detail3dIfc.beeld.toonElementen")}
                      </label>
                    </>
                  )}
                  {roosterBezig && <span className="font-medium text-primary">{t("detail3dIfc.roosterBezig")}</span>}
                </div>
                <Viewer3d
                  bron={bron}
                  veld={modus === "rooster" && !resultaatVerouderd ? (resultaat?.veld ?? null) : null}
                  uitvoer={modus === "rooster" && !resultaatVerouderd ? (resultaat?.uitvoer ?? null) : null}
                  beeldRef={beeld}
                  onKlik={onKlik}
                  markering={markering ? { x: markering[0], y: markering[1], z: markering[2] } : stand.punt && modus === "model" ? { x: stand.punt[0], y: stand.punt[1], z: stand.punt[2] } : null}
                  kubus={kubus}
                  extra={extra}
                />
                {rooster && (
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs" data-testid="legenda-materialen">
                    {rooster.verslag.materialen.map((m, i) => (
                      <span key={m.naam} className="inline-flex items-center gap-1 text-on-surface-secondary">
                        <span className="inline-block h-3 w-3 rounded-sm border border-black/20" style={{ background: kleurVan(i) }} />
                        {m.naam}
                      </span>
                    ))}
                    {toonLucht && <span className="inline-flex items-center gap-1 text-on-surface-muted"><span className="inline-block h-3 w-3 rounded-sm bg-amber-500/70" />{t("detail3dIfc.lucht.kier")}</span>}
                    {toonLucht && <span className="inline-flex items-center gap-1 text-on-surface-muted"><span className="inline-block h-3 w-3 rounded-sm bg-cyan-400/70" />{t("detail3dIfc.lucht.holte")}</span>}
                    {toonLucht && <span className="inline-flex items-center gap-1 text-on-surface-muted"><span className="inline-block h-3 w-3 rounded-sm bg-red-500/70" />{t("detail3dIfc.lucht.onbepaald")}</span>}
                  </div>
                )}
              </>
            )}
          </Card>

          <div className="space-y-4">
            <Card title={t("detail3dIfc.uitsnede")}>
              <Input id="ifc-titel" label={t("detail3d.titelVeld")} value={stand.titel} onChange={(e) => wijzig((s) => ({ ...s, titel: e.target.value }))} />
              {model && (
                <p className="mt-2 text-xs text-on-surface-muted" data-testid="model-info">
                  {t("detail3dIfc.modelInfo", { bestand: model.bestandNaam, project: model.projectNaam || "–", schema: model.schema, elementen: model.meshes.size })}
                </p>
              )}
              <p className="mt-2 text-xs text-on-surface-secondary" data-testid="punt">
                {stand.punt ? t("detail3dIfc.puntUitleg") : t("detail3dIfc.geenPunt")}
              </p>
              <div className="mt-1 grid grid-cols-3 gap-2">
                {(["x", "y", "z"] as const).map((as, i) => (
                  <Input
                    key={as}
                    id={`ifc-punt-${as}`}
                    label={as}
                    unit="mm"
                    type="number"
                    step={10}
                    value={stand.punt ? stand.punt[i] : ""}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (e.target.value === "" || !Number.isFinite(v)) return;
                      wijzig((s) => {
                        const p: Vec3 = s.punt ? [...s.punt] : [0, 0, 0];
                        p[i] = Math.round(v);
                        return { ...s, punt: p };
                      });
                    }}
                  />
                ))}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Input id="ifc-kubus" label={t("detail3dIfc.kubusMaat")} unit="mm" step={100} {...getalVeld("kubusMaat", KUBUS_MIN_MM, KUBUS_MAX_MM)} />
                <Input id="ifc-kier" label={t("detail3dIfc.kierMm")} unit="mm" step={1} {...getalVeld("kierMm", 0, KIER_MAX_MM)} />
                <Input id="ifc-tbinnen" label={t("detail3dIfc.tBinnen")} unit="°C" type="number" value={stand.tBinnen} onChange={(e) => wijzig((s) => ({ ...s, tBinnen: Number(e.target.value) }))} />
                <Input id="ifc-tbuiten" label={t("detail3dIfc.tBuiten")} unit="°C" type="number" value={stand.tBuiten} onChange={(e) => wijzig((s) => ({ ...s, tBuiten: Number(e.target.value) }))} />
              </div>
              {snijvlakTeDichtbij(stand) && (
                <p className="mt-2 text-xs font-medium text-amber-700" data-testid="snijvlak-waarschuwing">
                  {t("detail3dIfc.snijvlakWaarschuwing", { afstand: stand.kubusMaat / 2 })}
                </p>
              )}
              <details className="mt-3">
                <summary className="cursor-pointer text-xs text-on-surface-muted">{t("detail3d.raster")}</summary>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  <Input id="ifc-mincel" label={t("detail3d.minCel")} unit="mm" {...rasterVeld("minCel", 0.1)} />
                  <Input id="ifc-maxcel" label={t("detail3d.maxCel")} unit="mm" {...rasterVeld("maxCel", 0.1)} />
                  <Input id="ifc-groei" label={t("detail3d.groei")} {...rasterVeld("groei", 1, 2)} />
                  <Input id="ifc-minaantal" label={t("detail3d.minAantal")} {...rasterVeld("minAantal", 1, 100)} />
                </div>
              </details>
              {rooster && (
                <p className="mt-2 text-xs text-on-surface-muted tabular-nums" data-testid="rooster-info">
                  {t("detail3dIfc.roosterInfo", {
                    nx: rooster.verslag.x.length - 1,
                    ny: rooster.verslag.y.length - 1,
                    nz: rooster.verslag.z.length - 1,
                    cellen: cellen.toLocaleString("nl-NL"),
                    materiaal: rooster.verslag.cellen_materiaal.toLocaleString("nl-NL"),
                    seconden: ((rooster.duurMs + rooster.uitsnedeMs) / 1000).toFixed(2),
                    rekenSeconden: ((cellen / 1e6) * SECONDEN_PER_MILJOEN).toFixed(1),
                    mb: Math.round((cellen * BYTES_PER_CEL) / 1e6),
                  })}
                  {cellen > CELLEN_MAX && ` ${t("detail3d.cellenTeVeel", { grens: CELLEN_MAX.toLocaleString("nl-NL") })}`}
                </p>
              )}
              {roosterFout && (
                <div role="alert" className="mt-2 rounded-md border border-red-400 px-3 py-2 text-sm text-red-500" data-testid="rooster-fout">
                  {roosterFout}
                </div>
              )}
              {rooster && blokkerend && (
                <p className="mt-2 text-xs font-medium text-red-600" data-testid="blokkerend">
                  {t("detail3dIfc.blokkerend")}
                </p>
              )}
            </Card>

            {berekenFout && (
              <div role="alert" className="rounded-md border border-red-400 px-3 py-2 text-sm text-red-500">
                {berekenFout}
              </div>
            )}
            {resultaat && resultaatVerouderd && <p className="text-xs font-medium text-amber-700">{t("detail3dIfc.resultaatVerouderd")}</p>}
            {resultaat && <ResultaatIfcPaneel stand={stand} uitvoer={resultaat.uitvoer} wijzig={wijzig} voorbehoud={voorbehoud} />}
            {resultaat && <p className="text-xs text-on-surface-muted">{`${(resultaat.duurMs / 1000).toFixed(2)} s`}</p>}
          </div>
        </div>

        {rooster && (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Card title={t("detail3dIfc.bevindingen.kop")}>
              <BevindingenLijst bevindingen={bevindingen} gekozen={gekozenBevinding} onSpring={spring} onWeglaten={weglaten} onOmdraaien={omdraaien} onMateriaal={naarMateriaal} onErken={erken} />
            </Card>
            <Card title={t("detail3dIfc.randen.kop")}>
              <p className="mb-2 text-xs text-on-surface-muted">{t("detail3dIfc.randen.uitleg")}</p>
              <RandklassenTabel stand={stand} wijzig={wijzig} vlakkenPerKlasse={rooster.verslag.randvlakken_per_klasse} uitvoer={resultaat && !resultaatVerouderd ? resultaat.uitvoer : null} />
            </Card>
          </div>
        )}

        {rooster && (
          <div ref={materialenKaart}>
            <Card title={t("detail3dIfc.materialen.kop")}>
              <p className="mb-2 text-xs text-on-surface-muted">{t("detail3dIfc.materialen.uitleg")}</p>
              <MaterialenTabel materialen={rooster.verslag.materialen} keuzes={materiaalKeuzes} kies={kiesMateriaal} kleurVan={kleurVan} uitgelicht={uitgelichtMateriaal} />
            </Card>
          </div>
        )}

        {rooster && (
          <Card title={t("detail3dIfc.elementen.kop")}>
            <p className="mb-2 text-xs text-on-surface-muted">{t("detail3dIfc.elementen.uitleg")}</p>
            <ElementenTabel
              elementen={rooster.verslag.elementen}
              expressIds={rooster.uitsnede.expressIds}
              uitgesloten={uitgesloten}
              omgedraaid={omgedraaid}
              materiaalNaam={materiaalNaam}
              buitenEerst={buitenEerst}
              onWeglaten={weglaten}
              onOmdraaien={omdraaien}
              onSpring={(i) => {
                const bb = elementBbox(i);
                if (bb) setMarkering([(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2]);
              }}
            />
          </Card>
        )}

        {rooster && (
          <Card title={t("detail3dIfc.snede.kop")}>
            <SnedePaneel
              stand={stand}
              wijzig={wijzig}
              voorbeeld={snedeVoorbeeld}
              resultaat={snedeResultaat?.resultaat ?? null}
              verouderd={snedeVerouderd}
              bezig={snedeBezig}
              fout={snedeFout}
              blokkerend={blokkerend}
              onBereken={berekenSnede}
              kleurVan={kleurVan}
              materiaalNaam={materiaalNaam}
              binnenpunt={rooster.uitsnede.invoer.binnenpunt ?? null}
            />
            {snedeResultaat && !snedeVerouderd && <p className="mt-2 text-xs text-on-surface-muted">{`${(snedeResultaat.duurMs / 1000).toFixed(2)} s`}</p>}
          </Card>
        )}
      </div>
    </div>
  );
}
