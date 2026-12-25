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

- Is de toevoer bij alle ruimten 0, of bij een verblijfsruimte zonder afvoer, dan is het veld niet ingevuld en blijft de standaardwaarde gelden.
- Norm, ventilatiesysteem, WTW en luchtdichtheid komen niet uit het model.
- De checklist na de import noemt de som, verblijfsruimten met toevoer 0 en ruimten met overstroom.
- ISSO 51 rekent overstroom niet mee na de import: bron en temperatuur van die lucht staan niet in het model.

## B' van de grondvloer (G-31)

`B' = 2 * A_vl / O`: ISSO 51:2023 par. 2.5.5 voor de hele woning, ISSO 53 par. 4.6 voor het hele gebouw.
De import bepaalt één waarde voor het hele model. Bij meer woningen in één model is die voor ISSO 51 te hoog
(te weinig grondverlies); de importmelding noemt dat.

| Punt | Keuze |
|---|---|
| A_vl | som van de vloeren op de grond van verwarmde ruimten |
| O | stukken ruimtecontour waarachter binnen 0,8 m geen verwarmde ruimte op dezelfde bouwlaag ligt |
| Onverwarmde ruimte ernaast | telt als buiten. De norm noemt alleen onverwarmde gebouwen; bij een inpandige berging wordt B' dus kleiner en het verlies hoger |
| Grondwand | gebruikt B' niet; de diepte is onbekend |
| Gat in het model | telt als buiten: B' kleiner, verlies hoger |
| Een grondruimte zonder contour | geen B'; dan geldt de ondergrens 2 |
| Niet meegenomen | diepte z (0 aangehouden) en de gewogen gemiddelde U bij verschillende vloeren |
