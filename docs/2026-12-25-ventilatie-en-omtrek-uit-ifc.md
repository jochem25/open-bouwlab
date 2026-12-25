# Ventilatie en omtrek uit het IFC (2026-12-25, O-2026-12-24-06)

## Ventilatie (G-8, G-27)

De bron van `schemas/v1/ventilatie-import.schema.json` is ifc-ruimtebalans; dit is een kopie.
`null` betekent dat het model het niet zegt.

| Veld in het document | Naar | Regel |
|---|---|---|
| `qv_toevoer_dm3s` | `Room.ventilation_rate` | alleen verwarmde vertrekken; `null` laat het vertrek ongemoeid |
| `qv_afvoer_dm3s` | alleen melding | afvoer groter dan toevoer: lucht komt uit andere ruimten |
| `gebruiksfunctie`, `ruimtefunctie` | `isso53Rooms` | onbekende term, ook "overige gebruiksfunctie", wordt niet ingevuld |
| `personen` | `isso53Rooms` | alleen groter dan 0; Revit schrijft een leeg getalveld als 0 |

- Is de toevoer bij alle ruimten 0, dan is het veld niet ingevuld en blijft de standaardwaarde gelden.
- Norm, ventilatiesysteem, WTW en luchtdichtheid komen niet uit het model.
- De checklist na de import noemt de som, verblijfsruimten met toevoer 0 en ruimten met overstroom.
- ISSO 51 rekent overstroom niet mee na de import: bron en temperatuur van die lucht staan niet in het model.

## B' van de grondvloer (G-31)

ISSO 51:2023 par. 2.5.5 en ISSO 53 par. 4.6 bepalen `B' = 2 * A_vl / O` voor het hele gebouw.

| Punt | Keuze |
|---|---|
| A_vl | som van de vloeren op de grond van verwarmde ruimten |
| O | stukken ruimtecontour waarachter binnen 0,8 m geen verwarmde ruimte op dezelfde bouwlaag ligt |
| Onverwarmde ruimte ernaast | telt als buiten, zoals de norm zegt |
| Gat in het model | telt als buiten: B' kleiner, verlies hoger |
| Een grondruimte zonder contour | geen B'; dan geldt de ondergrens 2 |
| Niet meegenomen | diepte z (0 aangehouden) en de gewogen gemiddelde U bij verschillende vloeren |
