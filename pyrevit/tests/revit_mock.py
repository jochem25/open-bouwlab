# -*- coding: utf-8 -*-
"""Nagebootste Revit-API: ruimten zijn dozen, vlakken zijn rechthoeken.

Alleen wat de warmteverlies-lib gebruikt. Lengten in feet, zoals in Revit.
Draait onder CPython 3 en IronPython 2.7.
"""
import sys
import types

FT = 0.3048


class XYZ(object):
    def __init__(self, x=0.0, y=0.0, z=0.0):
        self.X, self.Y, self.Z = float(x), float(y), float(z)


class UV(object):
    def __init__(self, u=0.0, v=0.0):
        self.U, self.V = float(u), float(v)


class ElementId(object):
    """Zoals Revit 2026: Value, geen IntegerValue."""

    def __init__(self, value):
        self.Value = value

    def __eq__(self, other):
        return isinstance(other, ElementId) and other.Value == self.Value

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash(self.Value)


ElementId.InvalidElementId = ElementId(-1)


class NetList(list):
    @property
    def Count(self):
        return len(self)


class Names(object):
    def __getattr__(self, name):
        return name


class Anything(object):
    def __init__(self, *args, **kwargs):
        pass


class Param(object):
    HasValue = True

    def __init__(self, value):
        self.value = value

    @property
    def StorageType(self):
        kind = "String"
        if isinstance(self.value, float):
            kind = "Double"
        elif isinstance(self.value, ElementId):
            kind = "ElementId"

        class _Storage(object):
            def ToString(self):
                return kind
        return _Storage()

    def AsDouble(self):
        return self.value

    def AsString(self):
        return self.value

    def AsInteger(self):
        return self.value

    def AsElementId(self):
        return self.value


class Element(object):
    def __init__(self, doc, eid, category=None, builtin=None, named=None,
                 type_id=None):
        self.Document = doc
        self.Id = ElementId(eid)
        self.builtin = builtin or {}
        self.named = named or {}
        self.type_id = type_id
        self.Category = None
        if category is not None:
            self.Category = types.ModuleType("cat")
            self.Category.Id = ElementId(category)
            self.Category.Name = "Overig"
        doc.elements[eid] = self

    def GetTypeId(self):
        return ElementId(self.type_id or -1)

    def get_Parameter(self, name):
        return Param(self.builtin[name]) if name in self.builtin else None

    def LookupParameter(self, name):
        return Param(self.named[name]) if name in self.named else None


class Phase(object):
    pass


class Room(Element):
    """Doos in meters: (x0, y0, z0, x1, y1, z1)."""

    def __init__(self, doc, eid, box):
        Element.__init__(self, doc, eid, builtin={"ROOM_PHASE": ElementId(900)})
        self.box = [c / FT for c in box]
        self.faces = []
        self.segments = []
        x0, y0, z0, x1, y1, z1 = self.box
        self.Area = (x1 - x0) * (y1 - y0)
        self.UnboundedHeight = z1 - z0
        self.Location = Anything()
        self.Location.Point = XYZ((x0 + x1) / 2, (y0 + y1) / 2, z0)
        doc.rooms.append(self)

    def GetBoundarySegments(self, options):
        return [self.segments]

    def contains(self, p):
        x0, y0, z0, x1, y1, z1 = self.box
        return (x0 <= p.X <= x1 and y0 <= p.Y <= y1 and z0 <= p.Z <= z1)


class Segment(object):
    def __init__(self, eid, length_m):
        self.ElementId = ElementId(eid)
        self.length = length_m / FT

    def GetCurve(self):
        curve = Anything()
        curve.Length = self.length
        return curve


class Face(object):
    """Rechthoek: hoekpunt + twee richtingen, in meters."""

    def __init__(self, corner, du, dv, normal, hosts=None):
        self.c = [v / FT for v in corner]
        self.du = [v / FT for v in du]
        self.dv = [v / FT for v in dv]
        self.normal = XYZ(*normal)
        self.hosts = hosts or []
        lu = sum(v * v for v in self.du) ** 0.5
        lv = sum(v * v for v in self.dv) ** 0.5
        self.Area = lu * lv

    def GetBoundingBox(self):
        box = Anything()
        box.Min, box.Max = UV(0, 0), UV(1, 1)
        return box

    def IsInside(self, uv):
        return 0 <= uv.U <= 1 and 0 <= uv.V <= 1

    def Evaluate(self, uv):
        return XYZ(*[
            self.c[i] + uv.U * self.du[i] + uv.V * self.dv[i]
            for i in range(3)
        ])

    def ComputeNormal(self, uv):
        return self.normal


class BoundaryRef(object):
    """LinkElementId."""

    def __init__(self, host=-1, link=-1, linked=-1):
        self.HostElementId = ElementId(host)
        self.LinkInstanceId = ElementId(link)
        self.LinkedElementId = ElementId(linked)


class SubFace(object):
    def __init__(self, face, ref):
        self.face = face
        self.SpatialBoundaryElement = ref

    def GetSubface(self):
        return self.face


class Calculator(object):
    def __init__(self, doc):
        self.doc = doc

    def CalculateSpatialElementGeometry(self, room):
        if not room.faces:
            raise Exception("geen 3D-geometrie")
        result = Anything()
        solid = Anything()
        solid.Faces = room.faces
        result.GetGeometry = lambda: solid
        result.GetBoundaryFaceInfo = lambda face: NetList(
            [SubFace(face, ref) for ref in face.hosts]
        )
        return result


class AreaVolumeSettings(object):
    @staticmethod
    def GetAreaVolumeSettings(doc):
        settings = Anything()
        settings.ComputeVolumes = doc.compute_volumes
        return settings


class Document(object):
    def __init__(self):
        self.elements = {900: Phase()}
        self.rooms = []
        self.compute_volumes = True

    def GetElement(self, eid):
        return self.elements.get(eid.Value)

    def GetRoomAtPoint(self, point, phase=None):
        if phase is None:
            return None
        for room in self.rooms:
            if room.contains(point):
                return room
        return None


class Layer(object):
    def __init__(self, width_m, material_id):
        self.Width = width_m / FT
        self.MaterialId = ElementId(material_id)
        self.Function = "Structure"


def add_material(doc, eid, conductivity_si):
    """Materiaal; Revit bewaart lambda intern in (ft kg)/(K s3)."""
    material = Element(doc, eid)
    material.Name = "materiaal"
    material.ThermalAssetId = ElementId(-1)
    if conductivity_si is not None:
        material.ThermalAssetId = ElementId(eid + 100000)
        prop = Element(doc, eid + 100000)
        asset = Anything()
        asset.ThermalConductivity = conductivity_si / FT
        prop.GetThermalAsset = lambda: asset
    return material


def add_type(doc, eid, layers, builtin=None, named=None):
    elem_type = Element(doc, eid, builtin=builtin, named=named)
    compound = Anything()
    compound.GetLayers = lambda: NetList(layers)
    elem_type.GetCompoundStructure = lambda: compound if layers else None
    elem_type.FamilyName = "Familie"
    return elem_type


WALL, FLOOR, ROOF, CEILING = -2000011, -2000032, -2000035, -2000038
WINDOW, DOOR = -2000014, -2000023


def add_wall(doc, eid, exterior, type_id=None, kind="Basic", inserts=(),
             width_m=0.3, orientation=(0, 1, 0)):
    wall = Element(doc, eid, WALL, type_id=type_id)
    wall.WallType = Element(doc, eid + 500000, builtin={
        "FUNCTION_PARAM": 0 if exterior else 1
    })
    wall.WallType.Kind = kind
    wall.Width = width_m / FT
    wall.Orientation = XYZ(*orientation)
    wall.FindInserts = lambda *a: NetList([ElementId(i) for i in inserts])
    return wall


def add_opening(doc, eid, category, x, y, z0, z1, width_m, type_id=None):
    element = Element(
        doc, eid, category, type_id=type_id,
        named={"Width": width_m / FT, "Height": (z1 - z0) / FT},
    )
    element.Location = Anything()
    element.Location.Point = XYZ(x / FT, y / FT, z0 / FT)
    box = Anything()
    box.Min = XYZ(x / FT, y / FT, z0 / FT)
    box.Max = XYZ(x / FT, y / FT, z1 / FT)
    element.get_BoundingBox = lambda view: box
    return element


def install():
    db = types.ModuleType("Autodesk.Revit.DB")
    for name in ("FilteredElementCollector", "SpatialElementBoundaryOptions",
                 "UnitUtils", "Transaction"):
        setattr(db, name, Anything)
    for name in ("BuiltInCategory", "BuiltInParameter",
                 "SpatialElementBoundaryLocation"):
        setattr(db, name, Names())
    db.XYZ, db.UV, db.ElementId = XYZ, UV, ElementId
    db.SpatialElementGeometryCalculator = Calculator
    db.AreaVolumeSettings = AreaVolumeSettings
    analysis = types.ModuleType("Autodesk.Revit.DB.Analysis")
    for name in ("EnergyAnalysisDetailModel",
                 "EnergyAnalysisDetailModelOptions",
                 "EnergyAnalysisDetailModelTier", "EnergyModelType"):
        setattr(analysis, name, Anything)
    sys.modules["Autodesk"] = types.ModuleType("Autodesk")
    sys.modules["Autodesk.Revit"] = types.ModuleType("Autodesk.Revit")
    sys.modules["Autodesk.Revit.DB"] = db
    sys.modules["Autodesk.Revit.DB.Analysis"] = analysis
