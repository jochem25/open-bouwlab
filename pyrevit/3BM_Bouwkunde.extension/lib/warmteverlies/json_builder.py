# -*- coding: utf-8 -*-
"""Bouw complete isso51-core project JSON uit geextraheerde Revit data.

Output conform schemas/v1/project.schema.json, direct bruikbaar
door de isso51-core engine en de web-app.
"""
import datetime
import io
import json

from warmteverlies.constants import (
    DEFAULT_THETA_E,
    DEFAULT_THETA_B_RESIDENTIAL,
    DEFAULT_THETA_B_NON_RESIDENTIAL,
    DEFAULT_WIND_FACTOR,
    DEFAULT_U_EQUIVALENT,
    DEFAULT_GROUND_WATER_FACTOR,
    DEFAULT_FG2,
)
from warmteverlies.opening_extractor import default_opening_u
from warmteverlies.room_function_mapper import get_design_temperature


def build_project_json(config, rooms_with_boundaries):
    """Bouw het volledige project JSON object.

    Args:
        config: dict met gebouw/klimaat/ventilatie instellingen
        rooms_with_boundaries: list[dict] verwarmde rooms met boundaries

    Returns:
        dict: Volledig isso51-core project JSON
    """
    project = {
        "info": _build_info(config),
        "building": _build_building(config),
        "climate": _build_climate(config),
        "ventilation": _build_ventilation(config),
        "rooms": [],
    }

    for room_data in rooms_with_boundaries:
        room_json = _build_room(room_data, config)
        project["rooms"].append(room_json)

    return project


def export_to_file(project_json, file_path):
    """Exporteer project JSON naar bestand.

    IronPython 2.7: open() schrijft accenten niet als UTF-8 en
    ensure_ascii=True loopt erop vast; io.open met encoding werkt wel.
    """
    text = json.dumps(project_json, indent=2, ensure_ascii=False)
    with io.open(file_path, "w", encoding="utf-8") as f:
        f.write(text)
    return file_path


def _build_info(config):
    """Bouw het info blok."""
    today = datetime.date.today().isoformat()
    notes = ["Geexporteerd uit Revit via 3BM pyRevit warmteverlies plugin"]
    notes.extend(config.get("export_warnings", []))
    return {
        "name": config.get("project_name", "Revit Export"),
        "project_number": config.get("project_number", ""),
        "date": today,
        "engineer": "pyRevit ISSO 51 Export",
        "notes": "\n".join(notes),
    }


def _build_building(config):
    """Bouw het building blok."""
    return {
        "building_type": config.get("building_type", "detached"),
        "qv10": config.get("qv10", 150.0),
        "total_floor_area": config.get("total_floor_area", 0.0),
        "security_class": config.get("security_class", "a"),
        "has_night_setback": False,
        "warmup_time": 0.0,
        "building_height": config.get("building_height", 6.0),
        "num_floors": config.get("num_floors", 2),
        "infiltration_method": config.get(
            "infiltration_method", "per_floor_area"
        ),
        # Verlies via onverwarmde ruimten telt mee (ISSO 51 formule 3.10).
        "aggregation_method": "norm_strict",
    }


def _build_climate(config):
    """Bouw het climate blok."""
    return {
        "theta_e": config.get("theta_e", DEFAULT_THETA_E),
        "theta_b_residential": config.get(
            "theta_b", DEFAULT_THETA_B_RESIDENTIAL
        ),
        "theta_b_non_residential": DEFAULT_THETA_B_NON_RESIDENTIAL,
        "wind_factor": config.get("wind_factor", DEFAULT_WIND_FACTOR),
    }


def _build_ventilation(config):
    """Bouw het ventilation blok."""
    vent = {
        "system_type": config.get("ventilation_system", "system_c"),
        "has_heat_recovery": config.get("has_heat_recovery", False),
    }

    if vent["has_heat_recovery"]:
        vent["heat_recovery_efficiency"] = config.get(
            "heat_recovery_efficiency", 0.80
        )
        vent["frost_protection"] = config.get(
            "frost_protection", "unknown"
        )
        # Alleen een opgegeven waarde: anders volgt de toevoertemperatuur uit
        # rendement en vorstbeveiliging (ISSO 51 bijlage C).
        if config.get("supply_temperature") is not None:
            vent["supply_temperature"] = config["supply_temperature"]

    return vent


def _build_room(room_data, config):
    """Bouw een room JSON object inclusief constructions."""
    room_id = room_data.get("id", "0.00")
    function = room_data.get("function", "custom")
    design_temp = get_design_temperature(function)

    room = {
        "id": room_id,
        "name": room_data.get("name", "Onbekend"),
        "function": function,
        "floor_area": round(room_data.get("floor_area_m2", 0.0), 2),
        "height": round(room_data.get("height_m", 2.6), 2),
        "constructions": [],
        "heating_system": room_data.get("heating_system", "radiator_lt"),
        "ventilation_rate": 0.0,
        "has_mechanical_exhaust": _has_exhaust(config),
        "has_mechanical_supply": _has_supply(config),
        "fraction_outside_air": 1.0,
        "clamp_positive": True,
    }

    # Custom temperature alleen als afwijkend van function default
    custom_temp = room_data.get("custom_temperature")
    if custom_temp is not None and custom_temp != design_temp:
        room["custom_temperature"] = custom_temp
    elif function == "custom":
        room["custom_temperature"] = design_temp

    openings = room_data.get("openings", {})
    groups = _group_boundaries(room_data.get("boundaries", []))
    openings_per_group = _assign_openings(groups, openings)
    used_ids = {}

    for group, wall_openings in zip(groups, openings_per_group):
        first = group[0]
        boundary_type = first.get("boundary_type", "exterior")
        position_type = first.get("position_type", "wall")
        total_area = sum(b["area_m2"] for b in group)
        opening_area = sum(o["area_m2"] for o in wall_openings)
        net_area = max(0.0, total_area - opening_area)

        # Een wand die helemaal uit openingen bestaat, levert alleen openingen
        if net_area >= 0.01:
            room["constructions"].append(_build_construction(
                c_id=_unique_id(
                    room_id,
                    _make_suffix(boundary_type, position_type, group),
                    used_ids,
                ),
                area=net_area,
                u_value=_weighted_u(group),
                group=group,
            ))

        for o_key, o_group in _group_openings(wall_openings, boundary_type):
            category, u_value = o_key
            element = {
                "id": _unique_id(
                    room_id,
                    "{0}-{1}".format(_type_prefix(boundary_type), category),
                    used_ids,
                ),
                "description": _opening_description(category, o_group),
                "area": round(sum(o["area_m2"] for o in o_group), 2),
                "u_value": u_value,
                "boundary_type": boundary_type,
                "material_type": "non_masonry",
                "vertical_position": "wall",
                "use_forfaitaire_thermal_bridge": True,
                "has_embedded_heating": False,
            }
            _add_neighbour(element, group)
            room["constructions"].append(element)

    return room


def _build_construction(c_id, area, u_value, group):
    """Bouw een enkel ConstructionElement."""
    first = group[0]
    boundary_type = first.get("boundary_type", "exterior")
    position_type = first.get("position_type", "wall")
    is_glazing = bool(first.get("is_glazing"))
    construction = {
        "id": c_id,
        "description": _make_description(boundary_type, position_type, group),
        "area": round(area, 2),
        "u_value": round(u_value, 3),
        "boundary_type": boundary_type,
        "material_type": "non_masonry" if is_glazing else "masonry",
        "vertical_position": position_type,
        "use_forfaitaire_thermal_bridge": True,
        "has_embedded_heating": False,
    }
    _add_neighbour(construction, group)

    if boundary_type == "ground":
        construction["u_value"] = 0.0
        construction["ground_params"] = {
            "u_equivalent": round(
                u_value if u_value > 0 else DEFAULT_U_EQUIVALENT, 3
            ),
            "ground_water_factor": DEFAULT_GROUND_WATER_FACTOR,
            "fg2": DEFAULT_FG2,
        }

    return construction


def _add_neighbour(construction, group):
    """Koppel de buurruimte of de factor voor een onverwarmde ruimte."""
    first = group[0]
    if construction["boundary_type"] == "adjacent_room":
        neighbour = first.get("adjacent_room_data") or {}
        # De rekenkern haalt de temperatuur zelf bij de buurruimte op.
        if neighbour.get("id"):
            construction["adjacent_room_id"] = neighbour["id"]
        elif first.get("adjacent_temperature") is not None:
            construction["adjacent_temperature"] = first["adjacent_temperature"]

    if construction["boundary_type"] == "unheated_space":
        factor = first.get("temperature_factor")
        if factor is not None:
            construction["temperature_factor"] = round(factor, 4)


def _group_boundaries(boundaries):
    """Groepeer vlakken die een gelijke constructie vormen.

    Sleutel: grenstype, positie, buurruimte, U-waarde en glas. De U-waarde
    hoort erbij: anders krijgt een wand met een andere opbouw de U van de
    eerste wand in de ruimte.

    Returns:
        list[list[dict]] in volgorde van voorkomen
    """
    groups = {}
    order = []
    for b in boundaries:
        neighbour = b.get("adjacent_room_data") or {}
        key = (
            b.get("boundary_type", "exterior"),
            b.get("position_type", "wall"),
            neighbour.get("element_id"),
            b.get("adjacent_temperature"),
            round(b["u_value"], 2),
            bool(b.get("is_glazing")),
        )
        if key not in groups:
            groups[key] = []
            order.append(key)
        groups[key].append(b)
    return [groups[key] for key in order]


def _weighted_u(group):
    """Naar oppervlakte gewogen U, zodat U x A van de groep exact blijft."""
    total = sum(b["area_m2"] for b in group)
    if total <= 0:
        return group[0]["u_value"]
    return sum(b["area_m2"] * b["u_value"] for b in group) / total


def _assign_openings(groups, openings):
    """Ken elke opening aan precies een groep toe.

    Een wand kan in een ruimte uit meer vlakken bestaan. De opening gaat naar
    de groep met dezelfde buurruimte, anders naar de eerste groep met die wand.

    Returns:
        list[list[dict]] parallel aan groups
    """
    result = [[] for _ in groups]
    for host_id, host_openings in openings.items():
        candidates = [
            i for i, group in enumerate(groups)
            if any(
                b.get("host_element_id") == host_id
                and b.get("position_type", "wall") == "wall"
                for b in group
            )
        ]
        if not candidates:
            continue
        seen = set()
        for opening in host_openings:
            if opening.get("element_id") in seen:
                continue
            seen.add(opening.get("element_id"))
            target = candidates[0]
            other = opening.get("other_room_id")
            for i in candidates:
                neighbour = groups[i][0].get("adjacent_room_data") or {}
                if other is not None and neighbour.get("element_id") == other:
                    target = i
                    break
            result[target].append(opening)
    return result


def _unique_id(room_id, suffix, used_ids):
    """Id per ruimte; een tweede met dezelfde naam krijgt een volgnummer."""
    count = used_ids.get(suffix, 0) + 1
    used_ids[suffix] = count
    if count == 1:
        return "{0}-{1}".format(room_id, suffix)
    return "{0}-{1}-{2}".format(room_id, suffix, count)


def _group_openings(openings, boundary_type):
    """Groepeer openings per (category, u_value), in volgorde van voorkomen."""
    groups = {}
    order = []
    for o in openings:
        u_value = o.get("u_value")
        if u_value is None:
            u_value = default_opening_u(o["category"], boundary_type)
        key = (o["category"], round(u_value, 2))
        if key not in groups:
            groups[key] = []
            order.append(key)
        groups[key].append(o)
    return [(key, groups[key]) for key in order]


def _type_prefix(boundary_type):
    """Voorvoegsel van een id per grenstype."""
    return {
        "exterior": "ext",
        "adjacent_room": "adj",
        "unheated_space": "uh",
        "ground": "ground",
        "adjacent_building": "adj-bldg",
    }.get(boundary_type, "ext")


def _make_suffix(boundary_type, position_type, group):
    """Maak ID-suffix voor een construction element."""
    bt_prefix = _type_prefix(boundary_type)
    if group[0].get("is_glazing"):
        return "{0}-curtain".format(bt_prefix)

    pos_map = {
        "wall": "wall",
        "floor": "floor",
        "ceiling": "roof" if boundary_type == "exterior" else "ceil",
    }
    pos_suffix = pos_map.get(position_type, "wall")

    return "{0}-{1}".format(bt_prefix, pos_suffix)


def _make_description(boundary_type, position_type, group):
    """Maak beschrijving voor een construction element."""
    type_names = {
        "exterior": "Buiten",
        "adjacent_room": "Aangrenzend",
        "unheated_space": "Onverwarmd",
        "ground": "Grond",
        "adjacent_building": "Buurpand",
    }
    pos_names = {
        "wall": "wand",
        "floor": "vloer",
        "ceiling": "plafond/dak",
    }

    bt_name = type_names.get(boundary_type, boundary_type)
    pos_name = pos_names.get(position_type, position_type)

    if group[0].get("is_glazing"):
        pos_name = "vliesgevel"
    text = u"{0} {1}".format(bt_name, pos_name)

    neighbour = group[0].get("adjacent_room_data") or {}
    if neighbour.get("name"):
        text = u"{0} naar {1}".format(text, neighbour["name"])
    if (boundary_type == "unheated_space"
            and group[0].get("temperature_factor") is None):
        text = u"{0} (temperatuurfactor invullen)".format(text)
    return text


def _opening_description(category, openings):
    """Maak beschrijving voor openings."""
    count = len(openings)
    if category == "window":
        return "Raam" if count == 1 else "Ramen ({0} stuks)".format(count)
    return "Deur" if count == 1 else "Deuren ({0} stuks)".format(count)


def _has_exhaust(config):
    """Bepaal of mechanische afzuiging aanwezig is."""
    system = config.get("ventilation_system", "system_c")
    return system in ("system_c", "system_d", "system_e")


def _has_supply(config):
    """Bepaal of mechanische toevoer aanwezig is."""
    system = config.get("ventilation_system", "system_c")
    return system in ("system_d", "system_e")
