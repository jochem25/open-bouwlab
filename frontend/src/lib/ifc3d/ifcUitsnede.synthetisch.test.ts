/**
 * web-ifc op een zelfgemaakt IFC (geen klantmodel): laagrichting uit de
 * ObjectPlacement bij een gekantelde extrusie, en de inventaris van bouwdelen
 * zonder mesh (besluit d: niets stil overslaan).
 */
import { IfcAPI } from "web-ifc";
import { beforeAll, describe, expect, it } from "vitest";

import { inventariseerZonderMesh, laadElementMeshes, maakUitsnede, omhullendeMm } from "./ifcUitsnede";

/**
 * Minimaal IFC4-model in mm:
 * - #100 wand 2000 x 200 x 1000 met IfcMaterialLayerSetUsage (AXIS2, POSITIVE),
 *   geplaatst op z = 1000 en geextrudeerd met een Position die 180 graden om x
 *   is gedraaid (Axis (0,0,-1)): de geometriematrix heeft dan een gespiegelde
 *   y-as, de ObjectPlacement niet. De laagrichting hoort bij de ObjectPlacement:
 *   eerste laag aan de lage y-kant.
 * - #200 ruimte (IfcSpace) aan de +y-kant van de wand.
 * - #300 proxy met een Representation die alleen een kromme is: geen mesh.
 * - #400 proxy zonder Representation en zonder onderdelen.
 * - #500 dak zonder Representation met onderdeel #510 (vloerplaat met geometrie).
 */
const IFC = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('synthetisch.ifc','2026-12-28T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCCARTESIANPOINT((0.,0.,0.));
#2=IFCAXIS2PLACEMENT3D(#1,$,$);
#3=IFCDIRECTION((0.,1.));
#4=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#2,#3);
#5=IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#4,$,.MODEL_VIEW.,$);
#6=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#7=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);
#8=IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);
#9=IFCUNITASSIGNMENT((#6,#7,#8));
#10=IFCPROJECT('0000000000000000000001',$,'synthetisch',$,$,$,$,(#4),#9);
#11=IFCLOCALPLACEMENT($,#2);
#12=IFCBUILDING('0000000000000000000002',$,'gebouw',$,$,#11,$,$,$,$,$,$);
#13=IFCRELAGGREGATES('0000000000000000000003',$,$,$,#10,(#12));
#20=IFCDIRECTION((0.,0.,1.));
#21=IFCDIRECTION((1.,0.,0.));
#22=IFCDIRECTION((0.,0.,-1.));
#30=IFCCARTESIANPOINT((0.,0.,1000.));
#31=IFCAXIS2PLACEMENT3D(#30,#20,#21);
#32=IFCLOCALPLACEMENT(#11,#31);
#33=IFCAXIS2PLACEMENT3D(#1,#22,#21);
#34=IFCCARTESIANPOINT((0.,0.));
#35=IFCAXIS2PLACEMENT2D(#34,$);
#36=IFCRECTANGLEPROFILEDEF(.AREA.,'wand',#35,2000.,200.);
#37=IFCEXTRUDEDAREASOLID(#36,#33,#20,1000.);
#38=IFCSHAPEREPRESENTATION(#5,'Body','SweptSolid',(#37));
#39=IFCPRODUCTDEFINITIONSHAPE($,$,(#38));
#100=IFCWALLSTANDARDCASE('0000000000000000000100',$,'wand-gekanteld',$,$,#32,#39,$,$);
#110=IFCMATERIAL('buitenblad',$,$);
#111=IFCMATERIAL('isolatie',$,$);
#112=IFCMATERIALLAYER(#110,80.,$,'buitenblad',$,$,$);
#113=IFCMATERIALLAYER(#111,120.,$,'isolatie',$,$,$);
#114=IFCMATERIALLAYERSET((#112,#113),'opbouw',$);
#115=IFCMATERIALLAYERSETUSAGE(#114,.AXIS2.,.POSITIVE.,-100.,$);
#116=IFCRELASSOCIATESMATERIAL('0000000000000000000116',$,$,$,(#100),#115);
#200=IFCCARTESIANPOINT((0.,100.,0.));
#201=IFCAXIS2PLACEMENT3D(#200,#20,#21);
#202=IFCLOCALPLACEMENT(#11,#201);
#203=IFCCARTESIANPOINT((0.,1000.));
#204=IFCAXIS2PLACEMENT2D(#203,$);
#205=IFCRECTANGLEPROFILEDEF(.AREA.,'ruimte',#204,2000.,2000.);
#206=IFCEXTRUDEDAREASOLID(#205,#2,#20,1000.);
#207=IFCSHAPEREPRESENTATION(#5,'Body','SweptSolid',(#206));
#208=IFCPRODUCTDEFINITIONSHAPE($,$,(#207));
#209=IFCSPACE('0000000000000000000209',$,'ruimte',$,$,#202,#208,$,.ELEMENT.,.INTERNAL.,$);
#300=IFCCARTESIANPOINT((0.,0.,0.));
#301=IFCCARTESIANPOINT((500.,0.,0.));
#302=IFCPOLYLINE((#300,#301));
#303=IFCSHAPEREPRESENTATION(#5,'Axis','Curve3D',(#302));
#304=IFCPRODUCTDEFINITIONSHAPE($,$,(#303));
#305=IFCBUILDINGELEMENTPROXY('0000000000000000000305',$,'alleen-kromme',$,$,#11,#304,$,$);
#400=IFCBUILDINGELEMENTPROXY('0000000000000000000400',$,'zonder-geometrie',$,$,#11,$,$,$);
#500=IFCROOF('0000000000000000000500',$,'dak-samenstelling',$,$,#11,$,$,.FLAT_ROOF.);
#510=IFCCARTESIANPOINT((0.,0.,2000.));
#511=IFCAXIS2PLACEMENT3D(#510,#20,#21);
#512=IFCLOCALPLACEMENT(#11,#511);
#513=IFCEXTRUDEDAREASOLID(#36,#2,#20,100.);
#514=IFCSHAPEREPRESENTATION(#5,'Body','SweptSolid',(#513));
#515=IFCPRODUCTDEFINITIONSHAPE($,$,(#514));
#516=IFCSLAB('0000000000000000000516',$,'dakplaat',$,$,#512,#515,$,.ROOF.);
#517=IFCRELAGGREGATES('0000000000000000000517',$,$,$,#500,(#516));
ENDSEC;
END-ISO-10303-21;
`;

describe("ifcUitsnede op een zelfgemaakt IFC", () => {
  let api: IfcAPI;
  let modelId: number;
  beforeAll(async () => {
    api = new IfcAPI();
    await api.Init();
    modelId = api.OpenModel(new TextEncoder().encode(IFC));
  });

  it("laagrichting volgt de ObjectPlacement, niet de gekantelde extrusie", () => {
    const meshes = laadElementMeshes(api, modelId);
    const wand = meshes.get(100);
    expect(wand).toBeDefined();
    const b = omhullendeMm(wand!);
    // De extrusie (Axis -z, diepte 1000) loopt van z = 1000 omlaag naar 0; y gespiegeld maar symmetrisch.
    expect(b.min.map(Math.round)).toEqual([-1000, -100, 0]);
    expect(b.max.map(Math.round)).toEqual([1000, 100, 1000]);
    // De geometriematrix (web-ifc-stelsel, y omhoog) wijkt af van de identiteit: de extrusie is gekanteld.
    const identiteit = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    expect(wand!.matrix.slice(0, 12).every((v, i) => Math.abs(v - identiteit[i]!) < 1e-9)).toBe(false);
    const u = maakUitsnede(api, modelId, meshes, [-500, -600, -300], [500, 400, 700], { lambdaVoor: () => 1 });
    const el = u.invoer.elementen.find((e) => e.id === "100");
    expect(el?.lagenset?.as_index).toBe(1);
    expect(el?.lagenset?.lage_kant_eerst).toBe(true);
    expect(el?.lagenset?.lagen.map((l) => l.naam)).toEqual(["buitenblad", "isolatie"]);
    expect(u.invoer.binnenpunt?.[1]).toBeGreaterThan(100);
  });

  it("bouwdelen zonder mesh: Representation zonder mesh blokkeert, zonder Representation waarschuwt, samenstelling met onderdelen niet", () => {
    const meshes = laadElementMeshes(api, modelId);
    expect(meshes.has(305)).toBe(false);
    expect(meshes.has(516)).toBe(true);
    const zonder = inventariseerZonderMesh(api, modelId, meshes);
    expect(zonder.map((z) => [z.expressId, z.metRepresentation])).toEqual([
      [305, true],
      [400, false],
    ]);
    const u = maakUitsnede(api, modelId, meshes, [-500, -600, -300], [500, 400, 700], { lambdaVoor: () => 1, zonderMesh: zonder });
    expect(u.bevindingen.map((b) => [b.code, b.ernst, b.expressId])).toEqual([
      ["element_zonder_mesh", "blokkerend", 305],
      ["element_zonder_representation", "waarschuwing", 400],
    ]);
    // Weggelaten: dan geen bevinding meer.
    const u2 = maakUitsnede(api, modelId, meshes, [-500, -600, -300], [500, 400, 700], { lambdaVoor: () => 1, zonderMesh: zonder, uitgesloten: new Set([305, 400]) });
    expect(u2.bevindingen).toEqual([]);
  });

  it("geometriefouten van web-ifc: in de kubus blokkerend, erbuiten een info-regel", () => {
    const meshes = laadElementMeshes(api, modelId);
    const fouten = new Map<number, string[]>([
      [100, ["[error][BoolProcess()] bool aborted"]],
      [516, ["[error][BoolProcess()] bool aborted"]],
    ]);
    const u = maakUitsnede(api, modelId, meshes, [-500, -600, -300], [500, 400, 700], { lambdaVoor: () => 1, geometrieFouten: fouten });
    expect(u.bevindingen.map((b) => [b.code, b.ernst])).toEqual([
      ["ifc_geometriefout", "blokkerend"],
      ["ifc_geometriefout_buiten", "info"],
    ]);
    expect(u.bevindingen[1]!.tekst).toContain("dakplaat");
  });
});
