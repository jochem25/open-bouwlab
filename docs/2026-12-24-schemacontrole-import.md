# Schemacontrole en ontwerp-U bij de import (2026-12-24, O-2026-12-24-06)

## Schemacontrole

| Overgang | Controle | Bij een fout |
|---|---|---|
| `POST /import/thermal` | `schemas/v1/thermal-import.schema.json` plus verwijzingen (ruimte, vlak, dubbele id's) | 422 `import_error`, met JSON-pad |
| `POST /import/beng` | serde, onbekend veld geweigerd (bestond al) | 422 `beng_import_error` |
| `POST /ifc/analyse`, antwoord van de sidecar | beide controles hierboven op `thermal` en `beng`; `schemas/v1/ventilatie-import.schema.json` op `ventilatie` | 502 `analyse_error`, met JSON-pad |

- Ontbrekend verplicht veld, onbekende keuzewaarde en verkeerd type zijn een fout.
- `null` in een optioneel veld is hetzelfde als weglaten: de Revit-export schrijft lege velden zo.
- Een veld dat het schema niet kent, wordt niet geweigerd maar gemeld in `warnings`.
- `format: date-time` wordt niet getoetst: de Revit-export schrijft `exported_at` zonder tijdzone.
- De code staat in `crates/isso51-api/src/schema_check.rs`.

## Ontwerp-U naast de berekende U

| Punt | Keuze |
|---|---|
| Velden | `design_u_value` en `design_u_source` op Construction, optioneel; versie blijft 1.2 |
| Rekenwaarde | altijd de U uit de lagen of de handmatige U; de ontwerp-U rekent nooit mee |
| Toets | afwijking t.o.v. de ontwerp-U groter dan 10 % geeft een melding |
| Waar | IFC-import (tabel Constructies), samenvatting van de importwizard, checklist na overname |
| Tussen twee verwarmde ruimten | geen toets; de waarde wordt daar niet overgenomen (besluit 24-12) |
| Open materiaal | geen toets: die opbouw blokkeert de berekening al |

De checklist rekent met de actuele U en verdwijnt dus als de opbouw is aangepast.

## Ontwerptemperatuur

`design_temperature_c` op Room (groter dan 0 tot en met 50) wordt bij een verwarmde ruimte
`custom_temperature`. Zonder waarde geldt de temperatuur van de ruimtefunctie.

## Herleidbaarheid

`ifc_global_id` staat op Construction en Opening. Het antwoord van `/import/thermal` heeft
`element_sources`: per `ConstructionElement.id` de bronvlakken en IFC-GlobalIds. Na overname
staat dat in het project onder `ifcImport.element_ifc_ids`. Een element kan meer vlakken
samenvoegen en heeft dan meer GlobalIds. De rekenkern zelf kent het veld niet; een uitkomst is via het
element-id terug te zoeken.
