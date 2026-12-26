# Geval 1: halve vierkante kolom

Tweede-orde bron: openbaar gepubliceerde validatieverslagen. De norm zelf (ISO 10211) is niet in bezit en niet geraadpleegd.

| Gegeven | Vindplaats |
|---|---|
| 28 referentietemperaturen, grens 0,1 K | Bauklimatik Dresden (DELPHIN), "Validation case 1", waarden tussen haakjes: https://bauklimatik-dresden.de/en/software/delphin/documentation/validation-of-calculation-algorithms-for-two-dimensional-thermal-bridge-problems/ |
| 20 graden boven, 0 graden links en onder, rechts adiabatisch | WUFI 2D, "Test case 1": https://wufi.de/en/two-dimensional-test-cases-of-iso-10211/ |
| Zelfde geval, berekende waarden op 2 decimalen | HEAT2 7.0 / HEAT3 5.0: https://buildingphysics.com/download/iso/ISO_10211_HEAT2_HEAT3.pdf |

Geraadpleegd 23-12-2026. Het in de opdracht genoemde rapport (core.ac.uk/download/236369455.pdf) gaf die dag HTTP 403 en is niet gebruikt.

Afgeleid, niet letterlijk in de bron: de verhouding breedte : hoogte = 1 : 2. Vier kolommen en zeven rijen op een
gelijkmatig raster met de rechterkolom op het symmetrievlak geven 4 x 8 rasterstappen. De maat (400 x 800 mm) en
lambda (1) zijn vrij gekozen; bij opgelegde oppervlaktetemperaturen hangt het temperatuurveld er niet van af.
De test `geval_1_analytisch` in `crates/thermal2d-core/tests/validatie.rs` rekent de reeksoplossing apart na.
