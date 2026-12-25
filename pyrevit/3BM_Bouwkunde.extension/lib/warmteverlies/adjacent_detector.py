# -*- coding: utf-8 -*-
"""Grensclassificatie: bepaal het boundary_type per grensvlak.

  Dak                            -> exterior
  Wand met functie Exterior      -> exterior
  Overige vlakken: welke ruimte ligt er aan de andere kant?
    verwarmde ruimte             -> adjacent_room
    onverwarmde ruimte           -> unheated_space
    geen ruimte, vloer           -> ground (laag peil) of exterior
    geen ruimte, plafond         -> exterior
    geen ruimte, wand            -> unheated_space (geen buitenwand)
    geen ruimte, vlak zonder wand-> exterior

De positie van het vlak bepaalt de tak, niet de categorie van het element:
een plafondvlak heeft vaak een vloer als host.

Liggen er meer ruimten aan de andere kant, dan wordt het vlak gesplitst naar
aandeel (zie room_probe).
"""
from Autodesk.Revit.DB import (
    SpatialElementBoundaryOptions,
    SpatialElementBoundaryLocation,
    BuiltInParameter,
)

from warmteverlies.constants import GROUND_LEVEL_MAX_M
from warmteverlies.room_probe import get_room_phase, probe_neighbours
from warmteverlies.unit_utils import eid_value


def classify_boundaries(
    doc, room_data, boundaries, all_rooms, heated_room_ids, room_lookup=None
):
    """Classificeer alle boundary faces van een room.

    Args:
        doc: Revit Document
        room_data: Room data dict (uit room_collector)
        boundaries: list[dict] boundary faces (uit boundary_analyzer)
        all_rooms: Alle room data dicts
        heated_room_ids: set van element_id's van verwarmde ruimten
        room_lookup: resultaat van build_element_room_lookup; eenmaal per
            export bepalen scheelt tijd

    Returns:
        list[dict]: vlakken met boundary_type, adjacent_room_data en
        adjacency_source. Kan langer zijn dan de invoer (gesplitste vlakken).
    """
    if room_lookup is None:
        room_lookup = build_element_room_lookup(doc, all_rooms)
    rooms_by_id = dict((r["element_id"], r) for r in all_rooms)
    phase = get_room_phase(doc, room_data["element"])

    result = []
    for boundary in boundaries:
        result.extend(_classify_single(
            doc, room_data, boundary, phase,
            room_lookup, all_rooms, rooms_by_id, heated_room_ids,
        ))
    return result


def _classify_single(
    doc, room_data, boundary, phase,
    room_lookup, all_rooms, rooms_by_id, heated_room_ids
):
    """Classificeer een grensvlak; geeft een of meer deelvlakken terug."""
    host = boundary.get("host_element")
    host_category = boundary.get("host_category")

    boundary["boundary_type"] = "exterior"
    boundary["adjacent_room_data"] = None
    boundary["temperature_factor"] = None
    boundary["adjacency_source"] = "host"

    if host_category == "Roof":
        return [boundary]
    if (host_category == "Wall" and host is not None
            and _is_exterior_wall(host)):
        return [boundary]

    shares = probe_neighbours(doc, room_data, boundary, phase)
    if shares is not None:
        source = "probe"
    else:
        adjacent = _find_adjacent_room(
            boundary.get("host_element_id"),
            room_data["element_id"],
            room_lookup, all_rooms,
        )
        shares = [(adjacent["element_id"] if adjacent else None, 1.0)]
        source = "segments" if adjacent else "unknown"

    parts = []
    for neighbour_id, share in shares:
        part = dict(boundary)
        part["area_m2"] = boundary["area_m2"] * share
        part["adjacency_source"] = source
        neighbour = rooms_by_id.get(neighbour_id)
        if neighbour is None:
            part["boundary_type"] = _type_without_neighbour(room_data, part)
        else:
            part["adjacent_room_data"] = neighbour
            if neighbour_id in heated_room_ids:
                part["boundary_type"] = "adjacent_room"
            else:
                part["boundary_type"] = "unheated_space"
        parts.append(part)
    return parts


def _type_without_neighbour(room_data, boundary):
    """Grenstype van een vlak waar geen ruimte achter ligt."""
    position = boundary.get("position_type")
    if position == "floor":
        if room_data.get("level_elevation_m", 0.0) < GROUND_LEVEL_MAX_M:
            return "ground"
        return "exterior"
    if position == "wall" and boundary.get("host_category") == "Wall":
        return "unheated_space"
    return "exterior"


def _is_exterior_wall(wall):
    """Controleer of een Wall een buitenwand is via WallType.Function."""
    try:
        wall_type = wall.WallType
        if wall_type is None:
            return False

        func_param = wall_type.get_Parameter(
            BuiltInParameter.FUNCTION_PARAM
        )
        if func_param and func_param.HasValue:
            func_value = func_param.AsInteger()
            # WallFunction.Exterior = 0
            return func_value == 0
    except Exception:
        pass

    return False


def build_element_room_lookup(doc, all_rooms):
    """Bouw lookup: element_id -> set(room_element_ids)."""
    lookup = {}
    opt = SpatialElementBoundaryOptions()
    opt.SpatialElementBoundaryLocation = (
        SpatialElementBoundaryLocation.Finish
    )

    for room_data in all_rooms:
        room = room_data["element"]
        room_eid = room_data["element_id"]

        try:
            segments_list = room.GetBoundarySegments(opt)
            if not segments_list:
                continue

            for segment_loop in segments_list:
                for segment in segment_loop:
                    eid = eid_value(segment.ElementId)
                    if eid is not None:
                        if eid not in lookup:
                            lookup[eid] = set()
                        lookup[eid].add(room_eid)
        except Exception:
            continue

    return lookup


def _find_adjacent_room(host_element_id, current_room_eid, room_lookup, all_rooms):
    """Vind de room aan de andere kant van een gedeeld element."""
    if host_element_id is None or host_element_id not in room_lookup:
        return None

    adjacent_eids = room_lookup[host_element_id]
    room_by_eid = {r["element_id"]: r for r in all_rooms}

    for eid in adjacent_eids:
        if eid != current_room_eid and eid in room_by_eid:
            return room_by_eid[eid]

    return None
