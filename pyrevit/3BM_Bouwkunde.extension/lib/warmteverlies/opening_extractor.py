# -*- coding: utf-8 -*-
"""Ramen en deuren extraheren uit host walls.

Gebruikt HostObject.FindInserts() om alle ingevoegde families
(ramen, deuren) in een wand te vinden. Een wand loopt vaak langs meer ruimten;
locate_opening bepaalt aan welke ruimte(n) een opening ligt.
"""
from Autodesk.Revit.DB import BuiltInParameter

from warmteverlies.unit_utils import (
    category_value,
    eid_value,
    get_heat_transfer_coefficient,
    internal_to_meters,
    get_param_value,
)
from warmteverlies.constants import DEFAULT_U_VALUES, FEET_TO_M
from warmteverlies.room_probe import room_id_at, shift

# Afstand vanaf het wandvlak waarop de ruimte wordt gezocht [m]
_SIDE_OFFSETS_M = (0.10, 0.30, 0.60)


def extract_openings(doc, wall):
    """Extraheer alle ramen en deuren uit een wand.

    Args:
        doc: Revit Document
        wall: Revit Wall element

    Returns:
        list[dict]: Openings met category, area, u_value, name
    """
    if wall is None:
        return []
    # De openingen staan in het document van de wand (kan een link zijn).
    doc = getattr(wall, "Document", None) or doc

    try:
        insert_ids = wall.FindInserts(True, False, False, False)
    except Exception:
        return []

    if not insert_ids or insert_ids.Count == 0:
        return []

    openings = []
    for insert_id in insert_ids:
        element = doc.GetElement(insert_id)
        if element is None:
            continue

        category = _classify_opening(element)
        if category is None:
            continue

        width, height, area = _get_opening_dimensions(element)
        u_value = _get_opening_u_value(element)
        name = _get_type_name(element)

        openings.append({
            "element": element,
            "element_id": eid_value(insert_id),
            "category": category,
            "width_m": width,
            "height_m": height,
            "area_m2": area,
            "u_value": u_value,
            "name": name,
        })

    return openings


def locate_opening(doc, phase, opening, wall, transform=None):
    """Bepaal welke ruimten aan de twee kanten van een opening liggen.

    Args:
        doc: Revit Document waarin de ruimten staan
        phase: fase van de ruimten
        opening: dict uit extract_openings
        wall: wand waarin de opening zit
        transform: transformatie van het gekoppelde model, of None

    Returns:
        set van room element-id's (een of twee), of None als de plaats niet
        te bepalen is of er aan geen van beide kanten een ruimte ligt
    """
    if phase is None:
        return None
    try:
        points, direction = _opening_points(opening["element"], wall, transform)
        half_width_m = wall.Width * FEET_TO_M / 2.0
        found = set()
        for sign in (1.0, -1.0):
            side = tuple(sign * c for c in direction)
            rid = _first_room(doc, phase, points, side, half_width_m)
            if rid is not None:
                found.add(rid)
        return found or None
    except Exception:
        return None


def _first_room(doc, phase, points, side, half_width_m):
    for point in points:
        for offset in _SIDE_OFFSETS_M:
            rid = room_id_at(
                doc, shift(point, side, half_width_m + offset), phase
            )
            if rid is not None:
                return rid
    return None


def _opening_points(element, wall, transform):
    """Punten in de opening (midden, laag, hoog) en de richting dwars op de wand."""
    location = element.Location.Point
    bbox = element.get_BoundingBox(None)
    height = bbox.Max.Z - bbox.Min.Z
    direction = getattr(element, "FacingOrientation", None) or wall.Orientation

    points = []
    for share in (0.5, 0.15, 0.85):
        point = location.__class__(
            location.X, location.Y, bbox.Min.Z + share * height
        )
        if transform is not None:
            point = transform.OfPoint(point)
        points.append((point.X, point.Y, point.Z))
    if transform is not None:
        direction = transform.OfVector(direction)
    return points, (direction.X, direction.Y, direction.Z)


def default_opening_u(category, boundary_type):
    """U-waarde als Revit er geen geeft; een binnendeur is geen buitendeur."""
    if category == "window":
        return DEFAULT_U_VALUES["window"]
    if boundary_type in ("adjacent_room", "unheated_space"):
        return DEFAULT_U_VALUES["door_interior"]
    return DEFAULT_U_VALUES["door_exterior"]


def calculate_net_wall_area(gross_area_m2, openings):
    """Bereken netto wandoppervlak na aftrek van openings."""
    total_opening_area = sum(o["area_m2"] for o in openings)
    return max(0.0, gross_area_m2 - total_opening_area)


def _classify_opening(element):
    """Classificeer een element als window of door."""
    cat = element.Category
    if cat is None:
        return None

    cat_id = category_value(cat)
    if cat_id == -2000014:  # OST_Windows
        return "window"
    elif cat_id == -2000023:  # OST_Doors
        return "door"
    return None


def _get_opening_dimensions(element):
    """Bepaal afmetingen van een opening.

    Returns:
        tuple: (width_m, height_m, area_m2)
    """
    width = None
    height = None

    # Instance parameters
    for w_name in ["Width", "Rough Width", "Breedte"]:
        w = get_param_value(element, w_name)
        if w is not None and w > 0:
            width = internal_to_meters(w)
            break

    for h_name in ["Height", "Rough Height", "Hoogte"]:
        h = get_param_value(element, h_name)
        if h is not None and h > 0:
            height = internal_to_meters(h)
            break

    # Type parameters fallback
    if width is None or height is None:
        elem_type = element.Document.GetElement(element.GetTypeId())
        if elem_type:
            if width is None:
                for w_name in ["Width", "Rough Width", "Breedte"]:
                    w = get_param_value(elem_type, w_name)
                    if w is not None and w > 0:
                        width = internal_to_meters(w)
                        break

            if height is None:
                for h_name in ["Height", "Rough Height", "Hoogte"]:
                    h = get_param_value(elem_type, h_name)
                    if h is not None and h > 0:
                        height = internal_to_meters(h)
                        break

    if width is None:
        width = 1.0
    if height is None:
        height = 1.5

    return width, height, width * height


def _get_opening_u_value(element):
    """U-waarde van een opening uit Revit, of None (dan volgt de default)."""
    elem_type = element.Document.GetElement(element.GetTypeId())
    return get_heat_transfer_coefficient(element, elem_type)


def _get_type_name(element):
    """Haal de type naam op van een FamilyInstance."""
    try:
        elem_type = element.Document.GetElement(element.GetTypeId())
        if elem_type:
            family_name = elem_type.FamilyName or ""
            type_name = elem_type.get_Parameter(
                BuiltInParameter.ALL_MODEL_TYPE_NAME
            )
            if type_name and type_name.HasValue:
                return "{0}: {1}".format(family_name, type_name.AsString())
            return family_name
    except Exception:
        pass
    return "Onbekend"
