# -*- coding: utf-8 -*-
"""Van ruimten naar geclassificeerde grensvlakken met U-waarden en openingen.

Los van het venster in script.py, zodat de stappen zonder Revit te testen zijn.

IronPython 2.7: geen f-strings, geen type hints.
"""
from warmteverlies.adjacent_detector import (
    build_element_room_lookup,
    classify_boundaries,
)
from warmteverlies.boundary_analyzer import (
    analyze_boundaries,
    volumes_are_computed,
)
from warmteverlies.opening_extractor import extract_openings, locate_opening
from warmteverlies.room_probe import get_room_phase
from warmteverlies.uvalue_extractor import get_u_value, is_curtain_wall


def analyze_rooms(doc, rooms, heated_rooms, on_room=None):
    """Vul boundaries en openings van alle verwarmde ruimten.

    Args:
        doc: Revit Document
        rooms: alle room data dicts
        heated_rooms: de verwarmde ruimten, met "id"
        on_room: callback(room_data) na elke ruimte, of None

    Returns:
        list[tekst]: meldingen voor het scherm en info.notes
    """
    heated_ids = set(r["element_id"] for r in heated_rooms)
    lookup = build_element_room_lookup(doc, rooms)
    counts = {
        "faces": 0, "default_u": 0, "unknown_side": 0,
        "unlocated": 0, "unheated": 0, "link": 0,
    }
    rooms_2d = []
    openings_by_wall = {}
    unlocated = set()

    for room_data in heated_rooms:
        faces = analyze_boundaries(doc, room_data["element"])
        if any(b["method"] == "2d" for b in faces):
            rooms_2d.append(room_data["name"])

        boundaries = classify_boundaries(
            doc, room_data, faces, rooms, heated_ids, lookup
        )
        for boundary in boundaries:
            _add_u_value(doc, boundary)
            counts["faces"] += 1
            if boundary["u_source"] == "default":
                counts["default_u"] += 1
            if boundary["adjacency_source"] == "unknown":
                counts["unknown_side"] += 1
            if boundary["boundary_type"] == "unheated_space":
                counts["unheated"] += 1
            if boundary["host_category"] == "Link":
                counts["link"] += 1

        room_data["boundaries"] = boundaries
        room_data["openings"] = _room_openings(
            doc, room_data, boundaries, openings_by_wall, unlocated
        )
        if on_room is not None:
            on_room(room_data)

    counts["unlocated"] = len(unlocated)
    return _build_warnings(doc, counts, rooms_2d)


def _add_u_value(doc, boundary):
    host = boundary.get("host_element")
    boundary["is_glazing"] = (
        boundary.get("host_category") == "Wall" and is_curtain_wall(host)
    )
    u_value, source = get_u_value(
        doc, host, boundary["position_type"], boundary["boundary_type"]
    )
    boundary["u_value"] = u_value
    boundary["u_source"] = source


def _room_openings(doc, room_data, boundaries, openings_by_wall, unlocated):
    """Openingen die aan deze ruimte liggen, per wand.

    Een opening die niet te plaatsen is, blijft bij elke ruimte langs de wand
    staan en wordt gemeld.
    """
    phase = get_room_phase(doc, room_data["element"])
    own_id = room_data["element_id"]
    result = {}
    for boundary in boundaries:
        wall = boundary.get("host_element")
        host_id = boundary.get("host_element_id")
        if (boundary.get("host_category") != "Wall" or wall is None
                or boundary["is_glazing"] or host_id in result):
            continue

        if host_id not in openings_by_wall:
            openings_by_wall[host_id] = extract_openings(doc, wall)

        selected = []
        for opening in openings_by_wall[host_id]:
            sides = locate_opening(
                doc, phase, opening, wall, boundary.get("host_transform")
            )
            if sides is None:
                unlocated.add((host_id, opening["element_id"]))
            elif own_id not in sides:
                continue
            item = dict(opening)
            others = [s for s in (sides or ()) if s != own_id]
            item["other_room_id"] = others[0] if others else None
            selected.append(item)
        result[host_id] = selected
    return result


def _build_warnings(doc, counts, rooms_2d):
    """Meldingen over aannames die de uitkomst raken."""
    warnings = []
    if volumes_are_computed(doc) is False:
        warnings.append(
            "LET OP: volumeberekening staat uit in Revit (Area and Volume "
            "Computations). Hoogten en vlakken zijn dan onbetrouwbaar."
        )
    if rooms_2d:
        warnings.append(
            "LET OP: {0} ruimte(n) zonder 3D-geometrie, alleen op omtrek "
            "bepaald: {1}".format(len(rooms_2d), ", ".join(rooms_2d))
        )
    if counts["default_u"]:
        warnings.append(
            "{0} van {1} vlakken rekenen met een standaard U-waarde.".format(
                counts["default_u"], counts["faces"]
            )
        )
    if counts["unknown_side"]:
        warnings.append(
            "{0} vlakken: niet te bepalen wat er aan de andere kant "
            "ligt.".format(counts["unknown_side"])
        )
    if counts["link"]:
        warnings.append(
            "{0} vlakken uit een gekoppeld model dat niet geladen is.".format(
                counts["link"]
            )
        )
    if counts["unlocated"]:
        warnings.append(
            "{0} ramen/deuren niet aan een ruimte te koppelen; deze tellen "
            "bij elke ruimte langs de wand.".format(counts["unlocated"])
        )
    if counts["unheated"]:
        warnings.append(
            "{0} vlakken aan een onverwarmde ruimte: temperatuurfactor in "
            "de rekentool invullen, anders geldt 0,5.".format(
                counts["unheated"]
            )
        )
    return warnings
