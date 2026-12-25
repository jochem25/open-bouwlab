# -*- coding: utf-8 -*-
"""Bepaal welke ruimte er aan de andere kant van een grensvlak ligt.

GetBoundarySegments kent alleen wandsegmenten; voor vloeren en plafonds is
een punt net voorbij het vlak nodig. Hetzelfde geldt voor een wand waar aan
de andere kant meer dan een ruimte ligt.

IronPython 2.7: geen f-strings, geen type hints.
"""
from Autodesk.Revit.DB import BuiltInParameter, XYZ

from warmteverlies.constants import (
    FEET_TO_M,
    PROBE_DISTANCES_FLAT_M,
    PROBE_DISTANCES_WALL_M,
    PROBE_MIN_SHARE,
    PROBE_OPEN_SHARE,
)
from warmteverlies.unit_utils import eid_value


def get_room_phase(doc, room):
    """Fase van een ruimte. GetRoomAtPoint zonder fase kijkt alleen in de
    laatste fase van het project."""
    try:
        param = room.get_Parameter(BuiltInParameter.ROOM_PHASE)
        if param is None:
            return None
        phase_id = param.AsElementId()
        if eid_value(phase_id) is None:
            return None
        return doc.GetElement(phase_id)
    except Exception:
        return None


def room_id_at(doc, point, phase):
    """Element-id van de ruimte op een punt (x, y, z in feet), of None."""
    room = doc.GetRoomAtPoint(XYZ(point[0], point[1], point[2]), phase)
    if room is None:
        return None
    return eid_value(room.Id)


def shift(point, direction, distance_m):
    """Verschuif een punt (feet) over een afstand in meters."""
    d = distance_m / FEET_TO_M
    return (
        point[0] + direction[0] * d,
        point[1] + direction[1] * d,
        point[2] + direction[2] * d,
    )


def probe_neighbours(doc, room_data, boundary, phase):
    """Aandeel van het vlak per ruimte aan de andere kant.

    Returns:
        list[(element_id of None, aandeel)] waarvan de aandelen optellen tot
        1, of None als meten niet kan (geen fase, geen punten, of de punten
        liggen niet aan de eigen ruimte). None als element_id betekent: daar
        ligt geen ruimte.
    """
    points = boundary.get("sample_points")
    normal = boundary.get("face_normal")
    if phase is None or not points or not normal:
        return None

    own_id = room_data["element_id"]
    try:
        outward = _outward_normal(doc, points, normal, own_id, phase)
        if outward is None:
            return None

        if boundary.get("position_type") == "wall":
            distances = PROBE_DISTANCES_WALL_M
        else:
            distances = PROBE_DISTANCES_FLAT_M

        counts = {}
        for point in points:
            found = None
            for distance in distances:
                rid = room_id_at(doc, shift(point, outward, distance), phase)
                if rid is not None and rid != own_id:
                    found = rid
                    break
            counts[found] = counts.get(found, 0) + 1
    except Exception:
        return None

    return _to_shares(counts)


def _outward_normal(doc, points, normal, own_id, phase):
    """Normaal die van de ruimte af wijst, gecontroleerd aan de eigen ruimte."""
    step = PROBE_DISTANCES_WALL_M[0]
    inward = (-normal[0], -normal[1], -normal[2])
    for point in points:
        if room_id_at(doc, shift(point, inward, step), phase) == own_id:
            return normal
        if room_id_at(doc, shift(point, normal, step), phase) == own_id:
            return inward
    return None


def _to_shares(counts):
    """Tellingen naar aandelen.

    Punten boven een wanddikte vinden geen ruimte. Is dat aandeel klein, dan
    hoort het bij de gevonden buren en niet bij buiten.
    """
    total = float(sum(counts.values()))
    kept = {}
    for rid, n in counts.items():
        share = n / total
        minimum = PROBE_OPEN_SHARE if rid is None else PROBE_MIN_SHARE
        if share >= minimum:
            kept[rid] = n
    if not kept:
        return [(None, 1.0)]

    kept_total = float(sum(kept.values()))
    return [
        (rid, n / kept_total)
        for rid, n in sorted(kept.items(), key=lambda kv: (-kv[1], kv[0] or 0))
    ]
