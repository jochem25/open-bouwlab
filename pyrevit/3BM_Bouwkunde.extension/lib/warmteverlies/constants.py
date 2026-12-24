# -*- coding: utf-8 -*-
"""Constanten en defaults voor ISSO 51 warmteverliesberekening export.

Alle waarden conform ISSO 51:2023/2024 en EN ISO 6946.
"""

# =============================================================================
# Eenhedenconversie
# =============================================================================
FEET_TO_M = 0.3048
SQFT_TO_M2 = 0.09290304
CUFT_TO_M3 = 0.02831685

# =============================================================================
# Default U-waarden [W/(m2*K)]
# Conservatieve waarden wanneer Revit geen betrouwbare data levert.
# =============================================================================
DEFAULT_U_VALUES = {
    "exterior_wall": 0.21,
    "interior_wall": 2.78,
    "floor_ground": 0.21,
    "floor_interior": 2.50,
    "roof": 0.15,
    "ceiling_interior": 2.50,
    "window": 1.60,
    "door_exterior": 1.70,
    "door_interior": 2.50,
}

# =============================================================================
# Oppervlakteweerstanden [m2*K/W] conform EN ISO 6946:2017
# =============================================================================
RSI_HORIZONTAL = 0.13  # Binnenzijde, horizontale warmtestroom (wanden)
RSE_HORIZONTAL = 0.04  # Buitenzijde, horizontale warmtestroom
RSI_UPWARD = 0.10  # Binnenzijde, opwaartse warmtestroom (plafond)
RSE_UPWARD = 0.04  # Buitenzijde, opwaarts
RSI_DOWNWARD = 0.17  # Binnenzijde, neerwaartse warmtestroom (vloer)
RSE_DOWNWARD = 0.04  # Buitenzijde, neerwaarts

# Ground heeft alleen Rsi (geen Rse)
RSI_GROUND = 0.17
RSE_GROUND = 0.00

# =============================================================================
# Ontwerptemperaturen per RoomFunction [graden C]
# =============================================================================
DESIGN_TEMPERATURES = {
    "living_room": 20.0,
    "kitchen": 20.0,
    "bedroom": 20.0,
    "bathroom": 22.0,
    "toilet": 15.0,
    "hallway": 15.0,
    "landing": 15.0,
    "storage": 5.0,
    "attic": 20.0,
    "custom": 20.0,
}

# =============================================================================
# Default klimaatgegevens
# =============================================================================
DEFAULT_THETA_E = -10.0
DEFAULT_THETA_B_RESIDENTIAL = 17.0
DEFAULT_THETA_B_NON_RESIDENTIAL = 14.0
DEFAULT_WIND_FACTOR = 1.0

# =============================================================================
# Default grondparameters
# =============================================================================
DEFAULT_FG2 = 1.0
DEFAULT_GROUND_WATER_FACTOR = 1.0
DEFAULT_U_EQUIVALENT = 0.21

# =============================================================================
# Default gebouwinstellingen
# =============================================================================
DEFAULT_QV10 = 150.0
DEFAULT_BUILDING_HEIGHT = 6.0
DEFAULT_ROOM_HEIGHT = 2.6
DEFAULT_NUM_FLOORS = 2

# =============================================================================
# Minimale oppervlaktefilter
# =============================================================================
MIN_FACE_AREA_M2 = 0.01

# =============================================================================
# Revit-interne eenheid van ThermalAsset.ThermalConductivity:
# (ft * kg) / (K * s3). Een W/(m*K) is (m * kg) / (K * s3), dus alleen de
# lengte wordt omgerekend. Bron: RevitAPI.xml 2024 t/m 2026.
# =============================================================================
CONDUCTIVITY_TO_SI = FEET_TO_M

# =============================================================================
# Zoeken naar de ruimte aan de andere kant van een vlak
# =============================================================================
# Afstanden vanaf het vlak [m]: vloerpakket met verlaagd plafond, resp. wand.
PROBE_DISTANCES_FLAT_M = (0.05, 0.20, 0.40, 0.60, 0.90, 1.20)
PROBE_DISTANCES_WALL_M = (0.05, 0.15, 0.30, 0.45, 0.60)
# Raster per richting op het vlak.
PROBE_GRID = 5
# Buren met een kleiner aandeel vallen weg (rand van het raster).
PROBE_MIN_SHARE = 0.10
# Vanaf dit aandeel zonder ruimte telt dat deel als eigen vlak (bijv. dakterras).
PROBE_OPEN_SHARE = 0.25

# Een vloer lager dan dit peil zonder ruimte eronder ligt op de grond [m].
GROUND_LEVEL_MAX_M = 0.5
