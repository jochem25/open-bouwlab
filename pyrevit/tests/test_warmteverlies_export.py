# -*- coding: utf-8 -*-
"""Regressietests voor de Revit-exporter, zonder Revit.

    python pyrevit/tests/test_warmteverlies_export.py

Draait ook onder IronPython 2.7 (zie README.md in deze map).
"""
import json
import math
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
EXT = os.environ.get("KBA_EXTENSION") or os.path.join(
    HERE, "..", "3BM_Bouwkunde.extension"
)
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(EXT, "lib"))
sys.path.insert(0, os.path.join(
    EXT, "OpenAEC.tab", "Bouwbesluit.panel", "ThermalExport.pushbutton"
))

import revit_mock as rm  # noqa: E402

rm.install()

from warmteverlies import adjacent_detector, json_builder  # noqa: E402
from warmteverlies import uvalue_extractor  # noqa: E402
import eam_scanner  # noqa: E402
import exporter  # noqa: E402


def room_data(room, name, level=0.0, function="living_room", rid=None):
    return {
        "element": room, "element_id": room.Id.Value, "name": name,
        "id": rid, "level_elevation_m": level, "function": function,
        "floor_area_m2": room.Area * rm.FT ** 2, "height_m": 2.6,
    }


def flat_face(box, z, up, host=None):
    x0, y0, x1, y1 = box
    hosts = [rm.BoundaryRef(host)] if host else []
    return rm.Face((x0, y0, z), (x1 - x0, 0, 0), (0, y1 - y0, 0),
                   (0, 0, 1 if up else -1), hosts)


def boundary(face, position, category, host=None, host_id=None):
    points = []
    for i in range(5):
        for j in range(5):
            p = face.Evaluate(rm.UV((i + 0.5) / 5, (j + 0.5) / 5))
            points.append((p.X, p.Y, p.Z))
    n = face.normal
    return {
        "area_m2": face.Area * rm.FT ** 2, "host_element": host or object(),
        "host_category": category, "host_element_id": host_id,
        "position_type": position, "face_normal": (n.X, n.Y, n.Z),
        "sample_points": points,
    }


class House(object):
    """Woonkamer met erboven een slaapkamer; daarnaast een berging."""

    def __init__(self):
        self.doc = rm.Document()
        self.living = rm.Room(self.doc, 1, (0, 0, 0, 6, 4, 2.6))
        self.bedroom = rm.Room(self.doc, 2, (0, 0, 2.9, 6, 4, 5.5))
        self.storage = rm.Room(self.doc, 3, (6.1, 0, 0, 9, 4, 2.6))
        self.rooms = [
            room_data(self.living, "Woonkamer", 0.0, rid="0.01"),
            room_data(self.bedroom, "Slaapkamer", 2.9, "bedroom", "1.01"),
            room_data(self.storage, "Berging", 0.0, "storage"),
        ]
        self.heated = set([1, 2])

    def classify(self, index, face, position, category="Floor"):
        return adjacent_detector.classify_boundaries(
            self.doc, self.rooms[index],
            [boundary(face, position, category)], self.rooms, self.heated,
        )


class Adjacency(unittest.TestCase):
    def setUp(self):
        self.h = House()

    def test_plafond_met_vloer_als_host_grenst_aan_ruimte_erboven(self):
        got = self.h.classify(0, flat_face((0, 0, 6, 4), 2.6, True), "ceiling")
        self.assertEqual(["adjacent_room"], [b["boundary_type"] for b in got])
        self.assertEqual("1.01", got[0]["adjacent_room_data"]["id"])

    def test_verdiepingsvloer_grenst_aan_ruimte_eronder(self):
        got = self.h.classify(1, flat_face((0, 0, 6, 4), 2.9, False), "floor")
        self.assertEqual("adjacent_room", got[0]["boundary_type"])
        self.assertEqual("0.01", got[0]["adjacent_room_data"]["id"])

    def test_begane_grondvloer_blijft_grond(self):
        got = self.h.classify(0, flat_face((0, 0, 6, 4), 0, False), "floor")
        self.assertEqual(["ground"], [b["boundary_type"] for b in got])

    def test_kelder_onder_begane_grond_is_geen_grond(self):
        rm.Room(self.h.doc, 4, (0, 0, -2.9, 6, 4, -0.3))
        self.h.rooms.append(room_data(self.h.doc.rooms[-1], "Kelder", -2.9))
        got = self.h.classify(0, flat_face((0, 0, 6, 4), 0, False), "floor")
        self.assertEqual("unheated_space", got[0]["boundary_type"])

    def test_bovenste_plafond_is_buiten(self):
        got = self.h.classify(1, flat_face((0, 0, 6, 4), 5.5, True), "ceiling")
        self.assertEqual("exterior", got[0]["boundary_type"])

    def test_plafond_half_onder_dakterras_wordt_gesplitst(self):
        self.h.bedroom.box[3] = 3.6 / rm.FT  # slaapkamer dekt 3 van 5 kolommen
        got = self.h.classify(0, flat_face((0, 0, 6, 4), 2.6, True), "ceiling")
        area = dict((b["boundary_type"], b["area_m2"]) for b in got)
        self.assertAlmostEqual(14.4, area["adjacent_room"], 6)
        self.assertAlmostEqual(9.6, area["exterior"], 6)

    def test_wanddikte_boven_plafond_telt_niet_als_buiten(self):
        self.h.bedroom.box[3] = 4.8 / rm.FT  # 1 van 5 kolommen zonder ruimte
        got = self.h.classify(0, flat_face((0, 0, 6, 4), 2.6, True), "ceiling")
        self.assertEqual(["adjacent_room"], [b["boundary_type"] for b in got])
        self.assertAlmostEqual(24.0, got[0]["area_m2"], 6)

    def test_binnenwand_naar_berging_is_onverwarmd(self):
        wall = rm.add_wall(self.h.doc, 50, False)
        face = rm.Face((6, 0, 0), (0, 4, 0), (0, 0, 2.6), (1, 0, 0))
        got = adjacent_detector.classify_boundaries(
            self.h.doc, self.h.rooms[0],
            [boundary(face, "wall", "Wall", wall, 50)],
            self.h.rooms, self.h.heated)
        self.assertEqual("unheated_space", got[0]["boundary_type"])
        self.assertEqual("Berging", got[0]["adjacent_room_data"]["name"])


class UValues(unittest.TestCase):
    def setUp(self):
        self.doc = rm.Document()
        rm.add_material(self.doc, 10, 0.035)
        rm.add_material(self.doc, 11, 1.0)
        rm.add_material(self.doc, 12, None)

    def u(self, layers, builtin=None, named=None, kind="Basic"):
        rm.add_type(self.doc, 20, layers, builtin, named)
        wall = rm.add_wall(self.doc, 30, True, type_id=20, kind=kind)
        return uvalue_extractor.get_u_value(self.doc, wall)

    def test_lambda_uit_revit_wordt_omgerekend(self):
        # 100 mm isolatie 0,035 + 100 mm steen 1,0
        r = 0.13 + 0.1 / 0.035 + 0.1 / 1.0 + 0.04
        u, source = self.u([rm.Layer(0.1, 10), rm.Layer(0.1, 11)])
        self.assertEqual("compound", source)
        self.assertAlmostEqual(1 / r, u, 3)

    def test_laag_zonder_lambda_geeft_geen_u_uit_opbouw(self):
        u, source = self.u([rm.Layer(0.1, 12), rm.Layer(0.1, 11)])
        self.assertEqual("default", source)

    def test_u_parameter_is_al_w_per_m2k(self):
        u, source = self.u(
            [], builtin={"ANALYTICAL_HEAT_TRANSFER_COEFFICIENT": 0.25})
        self.assertEqual((0.25, "parameter"), (u, source))

    def test_vliesgevel_is_glas(self):
        self.assertEqual(1.60, self.u([], kind="Curtain")[0])


def wall(host_id, area, u, bt="exterior", neighbour=None):
    return {
        "host_element_id": host_id, "host_category": "Wall",
        "position_type": "wall", "area_m2": area, "boundary_type": bt,
        "u_value": u, "adjacent_room_data": neighbour,
    }


def window(eid, area, u, category="window"):
    return {"element_id": eid, "category": category, "area_m2": area,
            "u_value": u}


def build(boundaries, openings=None):
    room = {"id": "0.01", "name": "K", "function": "kitchen",
            "floor_area_m2": 10.0, "boundaries": boundaries,
            "openings": openings or {}}
    return json_builder.build_project_json({}, [room])["rooms"][0][
        "constructions"]


class JsonBuilder(unittest.TestCase):
    def test_wanden_met_andere_u_blijven_gescheiden(self):
        got = build([wall(1, 10.0, 0.20), wall(2, 5.0, 1.00)])
        self.assertAlmostEqual(7.0, sum(c["area"] * c["u_value"] for c in got))

    def test_ids_zijn_uniek_en_volgen_het_grenstype(self):
        got = build(
            [wall(1, 12.0, 0.2), wall(2, 6.0, 0.2, "unheated_space")],
            {1: [window(1, 2.0, 1.6), window(2, 1.5, 1.1)],
             2: [window(3, 1.8, 2.0, "door")]})
        ids = [c["id"] for c in got]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertTrue("0.01-uh-door" in ids, ids)

    def test_opening_telt_eenmaal_bij_wand_in_twee_vlakken(self):
        got = build([wall(1, 6.0, 0.2), wall(1, 4.0, 0.2)],
                    {1: [window(1, 2.0, 1.6)]})
        self.assertAlmostEqual(10.0, sum(c["area"] for c in got))
        self.assertAlmostEqual(
            2.0, sum(c["area"] for c in got if "window" in c["id"]))

    def test_buurruimte_als_verwijzing(self):
        got = build([wall(1, 6.0, 0.2, "adjacent_room",
                          {"id": "1.01", "element_id": 2, "name": "B"})])
        self.assertEqual("1.01", got[0].get("adjacent_room_id"))
        self.assertFalse("adjacent_temperature" in got[0])

    def test_bestand_met_accenten(self):
        path = os.path.join(tempfile.mkdtemp(), "uit.json")
        for write in (
            lambda: json_builder.export_to_file({"n": u"\u00e9\u00e9n"}, path),
            lambda: exporter.export_to_json({}, u"\u00e9\u00e9n", path),
        ):
            write()
            with open(path, "rb") as f:
                data = json.loads(f.read().decode("utf-8"))
            self.assertTrue(u"\u00e9\u00e9n" in data.values())


class Ventilation(unittest.TestCase):
    def test_toevoertemperatuur_wordt_niet_verzonnen(self):
        vent = json_builder.build_project_json(
            {"has_heat_recovery": True, "heat_recovery_efficiency": 0.8}, []
        )["ventilation"]
        self.assertNotIn("supply_temperature", vent)
        self.assertEqual("unknown", vent["frost_protection"])


class Pipeline(unittest.TestCase):
    """Van vlakken tot JSON, met een gevelwand langs twee ruimten."""

    def setUp(self):
        from warmteverlies import export_pipeline
        self.run_export = export_pipeline.analyze_rooms
        self.doc = doc = rm.Document()
        # Raam 101 in kamer A, raam 102 in kamer B, een doorlopende gevel (40)
        rm.add_wall(doc, 40, True, inserts=(101, 102))
        rm.add_opening(doc, 101, rm.WINDOW, 1.5, 4.15, 0.9, 2.3, 1.0)
        rm.add_opening(doc, 102, rm.WINDOW, 4.6, 4.15, 0.9, 2.3, 2.0)
        # Tussenwand 41 met deur 103
        rm.add_wall(doc, 41, False, inserts=(103,), width_m=0.1,
                    orientation=(1, 0, 0))
        rm.add_opening(doc, 103, rm.DOOR, 3.05, 2.0, 0.0, 2.1, 0.9)
        self.a = rm.Room(doc, 1, (0, 0, 0, 3, 4, 2.6))
        self.b = rm.Room(doc, 2, (3.1, 0, 0, 6.1, 4, 2.6))
        for room, x0, side in ((self.a, 0, 3.0), (self.b, 3.1, 3.1)):
            sign = 1 if room is self.a else -1
            room.faces = [
                rm.Face((x0, 4, 0), (3, 0, 0), (0, 0, 2.6), (0, 1, 0),
                        [rm.BoundaryRef(40)]),
                rm.Face((side, 0, 0), (0, 4, 0), (0, 0, 2.6), (sign, 0, 0),
                        [rm.BoundaryRef(41)]),
                flat_face((x0, 0, x0 + 3, 4), 0, False),
                flat_face((x0, 0, x0 + 3, 4), 2.6, True),
            ]
        self.rooms = [room_data(self.a, "A", rid="0.01"),
                      room_data(self.b, "B", rid="0.02")]

    def constructions(self):
        self.warnings = self.run_export(self.doc, self.rooms, self.rooms)
        project = json_builder.build_project_json({}, self.rooms)
        return [
            dict((c["id"], c) for c in r["constructions"])
            for r in project["rooms"]
        ]

    def test_ramen_alleen_in_eigen_ruimte(self):
        a, b = self.constructions()
        self.assertAlmostEqual(1.4, a["0.01-ext-window"]["area"])
        self.assertAlmostEqual(2.8, b["0.02-ext-window"]["area"])
        self.assertAlmostEqual(7.8 - 1.4, a["0.01-ext-wall"]["area"])

    def test_binnendeur_in_beide_ruimten_met_binnen_u(self):
        a, b = self.constructions()
        for item, other in ((a["0.01-adj-door"], "0.02"),
                            (b["0.02-adj-door"], "0.01")):
            self.assertEqual(other, item["adjacent_room_id"])
            self.assertEqual(2.5, item["u_value"])

    def test_vlak_zonder_begrenzend_element_telt_mee(self):
        a, _ = self.constructions()
        self.assertAlmostEqual(12.0, a["0.01-ext-roof"]["area"])

    def test_noodmethode_en_volume_instelling_worden_gemeld(self):
        self.a.faces = []
        self.a.segments = [rm.Segment(40, 3.0)]
        self.doc.compute_volumes = False
        self.constructions()
        text = "\n".join(self.warnings)
        self.assertTrue("volumeberekening staat uit" in text, text)
        self.assertTrue("alleen op omtrek" in text, text)

    def test_gevel_uit_gekoppeld_model(self):
        linked = rm.Document()
        rm.add_material(linked, 10, 0.035)
        rm.add_type(linked, 20, [rm.Layer(0.1, 10)])
        rm.add_wall(linked, 77, True, type_id=20)
        instance = rm.Element(self.doc, 70)
        instance.GetLinkDocument = lambda: linked
        instance.GetTotalTransform = lambda: None
        self.a.faces[0].hosts = [rm.BoundaryRef(-1, 70, 77)]
        a, _ = self.constructions()
        self.assertAlmostEqual(
            1 / (0.17 + 0.1 / 0.035), a["0.01-ext-wall"]["u_value"], 3)

    def test_uitvoer_volgt_het_schema(self):
        try:
            import jsonschema
        except ImportError:
            return
        self.constructions()
        project = json_builder.build_project_json(
            {"export_warnings": self.warnings}, self.rooms)
        path = os.path.join(HERE, "..", "..", "schemas", "v1",
                            "project.schema.json")
        with open(path, "rb") as f:
            schema = json.loads(f.read().decode("utf-8"))
        errors = list(jsonschema.Draft7Validator(schema).iter_errors(project))
        self.assertEqual([], [e.message for e in errors])


class Loop(object):
    def __init__(self, points):
        self.points = [rm.XYZ(*[c / rm.FT for c in p]) for p in points]

    def GetPoints(self):
        return self.points


class EamScanner(unittest.TestCase):
    def test_raambreedte_bij_gedraaide_wand(self):
        for angle in (0, 30, 45, 90):
            c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
            opening = rm.Anything()
            opening.OpeningType = "Window"
            opening.OriginatingElementId = rm.ElementId(-1)
            opening.GetPolyloop = lambda: Loop([
                (0, 0, 1), (1.2 * c, 1.2 * s, 1),
                (1.2 * c, 1.2 * s, 2.4), (0, 0, 2.4)])
            got = eam_scanner._extract_eam_opening(
                rm.Document(), opening, "c", 0)
            self.assertEqual((1200, 1400),
                             (got["width_mm"], got["height_mm"]), angle)

    def test_lambda_uit_revit_wordt_omgerekend(self):
        material = rm.add_material(rm.Document(), 10, 0.035)
        self.assertAlmostEqual(0.035, eam_scanner._get_lambda(material), 6)

    def test_kompas_volgt_het_echte_noorden(self):
        class Position(object):
            def __init__(self, east, north):
                self.EastWest, self.NorthSouth = east, north

        doc = rm.Document()
        doc.ActiveProjectLocation = rm.Anything()
        # projectnoord wijst in werkelijkheid naar het oosten
        doc.ActiveProjectLocation.GetProjectPosition = (
            lambda p: Position(50 + p.Y, 80 - p.X))
        north = eam_scanner.get_project_north_deg(doc)
        self.assertAlmostEqual(90.0, north)
        self.assertEqual(
            "E", eam_scanner._normal_to_compass(rm.XYZ(0, 1, 0), north))
        self.assertEqual(
            "S", eam_scanner._normal_to_compass(rm.XYZ(1, 0, 0), north))


if __name__ == "__main__":
    unittest.main()
