# -*- coding: utf-8 -*-
"""3D grensvlakken analyse via SpatialElementGeometryCalculator.

Primaire methode: SpatialElementGeometryCalculator geeft 3D faces inclusief
vloer, plafond en schuine vlakken.

Noodmethode: Room.GetBoundarySegments() geeft alleen 2D wandsegmenten; vloer
en plafond worden dan aangevuld en alle wanden zijn even hoog. Elk vlak zegt
in "method" ("3d" of "2d") hoe het is bepaald, zodat de export het kan melden.
"""
from Autodesk.Revit.DB import (
    AreaVolumeSettings,
    SpatialElementGeometryCalculator,
    SpatialElementBoundaryOptions,
    SpatialElementBoundaryLocation,
    XYZ,
    UV,
)

from warmteverlies.unit_utils import category_value, eid_value, internal_to_sqm
from warmteverlies.constants import MIN_FACE_AREA_M2, PROBE_GRID


def volumes_are_computed(doc):
    """Staat 'Areas and Volumes' aan? Zonder volumes klopt de 3D-ruimte niet."""
    try:
        return bool(
            AreaVolumeSettings.GetAreaVolumeSettings(doc).ComputeVolumes
        )
    except Exception:
        return None


def analyze_boundaries(doc, room):
    """Analyseer alle grensvlakken van een room.

    Args:
        doc: Revit Document
        room: Revit Room element

    Returns:
        list[dict]: Boundary faces met area, host element, normal, positie,
        meetpunten en methode
    """
    try:
        boundaries = _analyze_3d(doc, room)
    except Exception:
        boundaries = None
    if boundaries:
        return boundaries
    return _analyze_2d_fallback(doc, room)


def _analyze_3d(doc, room):
    """3D analyse via SpatialElementGeometryCalculator."""
    calculator = SpatialElementGeometryCalculator(doc)
    result = calculator.CalculateSpatialElementGeometry(room)
    spatial_solid = result.GetGeometry()

    boundaries = []
    for face in spatial_solid.Faces:
        sub_faces = result.GetBoundaryFaceInfo(face)

        if not sub_faces or sub_faces.Count == 0:
            # Geen begrenzend element (open bovenkant, scheidingslijn). Het
            # vlak bestaat wel en telt dus mee.
            _append_face(boundaries, face, _no_host())
            continue

        for sub_face in sub_faces:
            _append_face(
                boundaries,
                sub_face.GetSubface(),
                _resolve_host(doc, sub_face.SpatialBoundaryElement),
            )

    return boundaries


def _append_face(boundaries, face, host):
    """Voeg een vlak toe als het groot genoeg is."""
    area_m2 = internal_to_sqm(face.Area)
    if area_m2 < MIN_FACE_AREA_M2:
        return

    normal = _get_face_normal(face)
    boundary = {
        "area_m2": area_m2,
        "face_normal": (normal.X, normal.Y, normal.Z),
        "position_type": _classify_normal(normal),
        "sample_points": _sample_points(face),
        "method": "3d",
    }
    boundary.update(host)
    boundaries.append(boundary)


def _no_host():
    return {
        "host_element": None,
        "host_element_id": None,
        "host_category": None,
        "host_transform": None,
    }


def _resolve_host(doc, link_element_id):
    """Begrenzend element, ook als het in een gekoppeld model staat."""
    host = _no_host()
    if link_element_id is None:
        return host

    link_value = eid_value(link_element_id.LinkInstanceId)
    if link_value is not None:
        # In een link staat het element in LinkedElementId; HostElementId is
        # dan leeg of de linkinstantie zelf.
        instance = doc.GetElement(link_element_id.LinkInstanceId)
        linked_id = link_element_id.LinkedElementId
        if eid_value(linked_id) is None:
            linked_id = link_element_id.HostElementId
        linked_doc = instance.GetLinkDocument() if instance else None
        element = linked_doc.GetElement(linked_id) if linked_doc else None
        if element is None:
            host["host_category"] = "Link"
            return host
        host["host_element"] = element
        host["host_element_id"] = "link-{0}-{1}".format(
            link_value, eid_value(linked_id)
        )
        host["host_transform"] = instance.GetTotalTransform()
        host["host_category"] = _get_category_name(element)
        return host

    host_value = eid_value(link_element_id.HostElementId)
    if host_value is not None:
        element = doc.GetElement(link_element_id.HostElementId)
        host["host_element"] = element
        host["host_element_id"] = host_value
        host["host_category"] = _get_category_name(element)
    return host


def _analyze_2d_fallback(doc, room):
    """Noodmethode: 2D boundary segments + aangevulde vloer/plafond."""
    opt = SpatialElementBoundaryOptions()
    opt.SpatialElementBoundaryLocation = (
        SpatialElementBoundaryLocation.Finish
    )

    boundaries = []
    segments_list = room.GetBoundarySegments(opt)
    if not segments_list:
        return boundaries

    for segment_loop in segments_list:
        for segment in segment_loop:
            length_ft = segment.GetCurve().Length
            area_m2 = internal_to_sqm(length_ft * room.UnboundedHeight)
            if area_m2 < MIN_FACE_AREA_M2:
                continue

            boundary = _no_host()
            host_value = eid_value(segment.ElementId)
            if host_value is not None:
                element = doc.GetElement(segment.ElementId)
                boundary["host_element"] = element
                boundary["host_element_id"] = host_value
                boundary["host_category"] = _get_category_name(element)
            boundary.update({
                "area_m2": area_m2,
                "face_normal": (0.0, 0.0, 0.0),
                "position_type": "wall",
                "sample_points": [],
                "method": "2d",
            })
            boundaries.append(boundary)

    floor_area_m2 = internal_to_sqm(room.Area)
    if floor_area_m2 >= MIN_FACE_AREA_M2:
        bottom, top = _room_bottom_and_top(room)
        for position, z_dir, points in (
            ("floor", -1.0, bottom), ("ceiling", 1.0, top),
        ):
            boundary = _no_host()
            boundary.update({
                "area_m2": floor_area_m2,
                "face_normal": (0.0, 0.0, z_dir),
                "position_type": position,
                "sample_points": points,
                "method": "2d",
            })
            boundaries.append(boundary)

    return boundaries


def _room_bottom_and_top(room):
    """Punt op de vloer en onder het plafond, op de plaats van de ruimte."""
    try:
        point = room.Location.Point
        return (
            [(point.X, point.Y, point.Z)],
            [(point.X, point.Y, point.Z + room.UnboundedHeight)],
        )
    except Exception:
        return [], []


def _sample_points(face):
    """Punten op een raster over het vlak, binnen de randen."""
    points = []
    try:
        bbox = face.GetBoundingBox()
        for i in range(PROBE_GRID):
            for j in range(PROBE_GRID):
                uv = UV(
                    bbox.Min.U + (bbox.Max.U - bbox.Min.U)
                    * (i + 0.5) / PROBE_GRID,
                    bbox.Min.V + (bbox.Max.V - bbox.Min.V)
                    * (j + 0.5) / PROBE_GRID,
                )
                if face.IsInside(uv):
                    p = face.Evaluate(uv)
                    points.append((p.X, p.Y, p.Z))
    except Exception:
        return []
    return points


def _get_face_normal(face):
    """Bepaal de gemiddelde normal van een face."""
    try:
        bbox = face.GetBoundingBox()
        mid_u = (bbox.Min.U + bbox.Max.U) / 2.0
        mid_v = (bbox.Min.V + bbox.Max.V) / 2.0
        normal = face.ComputeNormal(UV(mid_u, mid_v))
        return normal
    except Exception:
        return XYZ(0, 0, 0)


def _classify_normal(normal):
    """Classificeer face normal: ceiling (Z>0.7), floor (Z<-0.7), wall."""
    z = normal.Z
    if z > 0.7:
        return "ceiling"
    elif z < -0.7:
        return "floor"
    return "wall"


def _get_category_name(element):
    """Haal de categorienaam op: Wall, Floor, Roof, Ceiling."""
    if element is None:
        return None

    cat = element.Category
    if cat is None:
        return None

    cat_id = category_value(cat)
    # BuiltInCategory integer values
    if cat_id == -2000011:
        return "Wall"
    elif cat_id == -2000032:
        return "Floor"
    elif cat_id == -2000035:
        return "Roof"
    elif cat_id == -2000038:
        return "Ceiling"
    return cat.Name
