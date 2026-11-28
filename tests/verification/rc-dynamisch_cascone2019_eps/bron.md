# Houtskelet: gipsplaat + spouw + 200 mm EPS + spouw + gevelplaat (Cascone e.a. 2019)

Label: publiek (geen normtekst; bron is een openbare uitwerking).

- Bron: S. Cascone e.a., 'Laboratory and In-Situ Measurements for Thermal and Acoustic Performance of Straw Bales', Sustainability 2019, 11(20), 5592, tabel 1 en 5 (invoer), tabel 6 (uitkomst, EPS).
- URL: https://doi.org/10.3390/su11205592
- Methode volgens de bron: ja: 'according to the algorithms reported in ISO Standard 13786'; periode niet expliciet gelezen (24 h aangenomen)
- Rsi 0.13, Rse 0.04, periode 24 h, lagen binnen -> buiten (input.json)

| grootheid | gepubliceerd | tolerantie (abs) |
|---|---|---|
| uSteady | 0.181 | 0.00231 |
| y12 | 0.172 | 0.00222 |
| decrementFactor | 0.95 | 0.0145 |
| timeShift12 | 2.4 | 0.2 |
| kappa1 | 11.8 | 0.3 |

Tolerantie: halve eenheid van het laatst gepubliceerde cijfer + 1 % van de waarde, tenzij hieronder anders.

Opmerking: Ruimere tolerantie voor de tijdsverschuiving (0,2 h) en kappa1 (0,3): ook een onafhankelijke narekening komt op 2,5 h en 12,0; de oorzaak van het verschil is niet vastgesteld (afronding of instrument van de bron).
