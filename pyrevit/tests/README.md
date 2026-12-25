# Tests van de Revit-exporter

Zonder Revit, met een nagebootste API (`revit_mock.py`: ruimten zijn dozen, vlakken rechthoeken):

    python pyrevit/tests/test_warmteverlies_export.py

pyRevit draait de knoppen onder IronPython 2.7. Verschillen met CPython (tekstcodering, `json`) vallen alleen
daar op: draai de tests ook met de engine uit de pyRevit-map (`bin/netfx/engines/IPY2712PR`).

De tests bewijzen de logica, niet het gedrag van Revit zelf. Voor gebruik: een export van een echt model
naast de ruimtestaat leggen.
