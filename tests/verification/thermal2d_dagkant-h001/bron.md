# Test d: dagkant (horizontale kozijnaansluiting), detail H001 van project 2459

Handmatig ingevoerd voorbeeld uit een echt detailboek. Geen externe referentiewaarde voor psi of fRsi;
de controles zijn (1) de 1D-wand ver van het kozijn, (2) roosterconvergentie en (3) plausibiliteit
tegen de forfaitaire psi van NTA 8800 bijlage I. Status: indicatief (ISO 10211 niet in bezit).

## Bron van het detail

| Gegeven | Vindplaats |
|---|---|
| Detail H001, horizontale snede kozijn-gevel, schaal 1:5, wijz. B 14-12-2026, status Definitief | projectmap 2459, uitgifte 17-12-2026 (map `21_post_UIT`), gebundeld detailboek wijz. B, pagina 81 |
| Eerdere losse bladen H001 van 14-12 en 16-12 (`90_AI/tmp/detailboek_vergelijk`, mappen A en B) | tekstlaag identiek aan de uitgifte van 17-12 (alleen een oppervlakte-afronding 15,81 -> 15,8 m2 tussen A en B); geometrie gelijk |
| Renvooi (pagina 13 van hetzelfde boek) | "Buitenwanden: > Rc 4.7", "isolatie, Rc > 4.7 m2K/W", isolatiesoorten mineralewol/PIR/EPS/Kooltherm/XPS "dikte volgens tekening", "Beglazing: triple glas HR+++ U=1.1 / 1.2" |
| Opschrift op het detail | "Aluminium kozijnen (U waarde: 1.1W/m2K)", "MDF dagkantafwerking 120x12mm", "stucwerk dagkantafwerking", "metselwerk basissteen", "kitvoeg", "2de dichting: vuile kitvoeg", "luchtdichting", "(bat-anker) luchtdicht afwerken" |

Gelezen 25-12-2026 (PyMuPDF 1.26.7, vectorpaden en tekstlaag van de pdf).

## Maten

Gemeten op de vectorpaden van de pdf (1 pt = 25,4/72 mm papier x 5 = 1,764 mm werkelijk), gecontroleerd
tegen de gedrukte maatketens 100 / 53 / 147 / 250 (gevelmaatvoering, som 550) en 75 / 77 / 273 / 125
(kozijnmaatvoering). x = 0 aan de buitenzijde van het metselwerk, y loopt van het snedevlak ver van het
kozijn (y = 0) naar de dagopening; de buitenhoek van de negge (einde metselwerk) ligt in het model op y = 2000.

| Onderdeel | x [mm] | y [mm] | Herkomst |
|---|---|---|---|
| metselwerk | 0..100 | 0..2000 | maatketen 100; einde negge op 8 mm onder de bovenkant beton (gemeten 334,1 tegen 342,2 vanaf de onderrand van de tekening) |
| spouw | 100..153 | 0..2010 | maatketen 53; boven afgesloten door de houten sluitstrook |
| isolatie | 153..300 | 0..1972 | maatketen 147; einde gemeten (306,1 vanaf onderrand = 28 mm onder de negge) |
| beton binnenblad | 300..550 | 0..2008 | maatketen 250 (stramien op 425 = 125 uit de binnenzijde) |
| stucwerk dagkant | 300..550 | 2008..2032 | gemeten band 24 mm dik op de kop van het beton (vulling 'stuc' in de tekening) |
| houten sluitstrook 38 | 153..287 | 1972..2010 | gemeten 133,5 x 38 (houtarcering) |
| houten sluitstrook 22 | 95..287 | 2010..2032 | gemeten 191,6 x 22 (houtarcering), loopt onder het kozijn door |
| compriband/schuim | 287..300 | 1972..2032 | gemeten strook 13,5 x 50 tussen hout en beton (luchtdichting 42.10) |
| kitvoeg | 75..100 | 2000..2010 | gedrukte maat 10 tussen metselwerk en kozijnflens |
| kozijnflens | 75..95 | 2010..2032 | buitenschaal van het profiel, ligt op de kitvoeg |
| kozijn | 75..152 | 2032..2097 | maatketen 75 en 77 (diepte); breedte 65 mm gemeten tot de glassponning (vaste beglazing, AANNAME +/- 5 mm) |
| MDF dagkantafwerking | 152..325 | 2032..2044 | opschrift 12 mm; lengte gemeten tot de gedrukte maat 423 vanaf het kozijn (hier 173 mm in het model, de rest valt buiten de wand) |
| glas | 85..125 | 2097..2287 | ligging gemeten (78..129 incl. glaslatten); dikte 40 mm en paneellengte 190 mm AANNAME (190 mm is de gebruikelijke paneellengte bij kozijnberekeningen) |

Het hart van het kozijn ligt op x = 113,5 mm, dus buiten het buitengrensvlak van de isolatie (153 mm).

## Materialen en lambda

| Rechthoek | lambda [W/(m·K)] | Bron | Opmerking |
|---|---|---|---|
| metselwerk 100 | 1,27 | NTA 8800:2025+C1:2026 tabel E.14 (nen/nta-8800__bijlage-e.md, pagina 812, normatief), rij rho 1 900, kolom metselwerk 'overige toepassingen' | rho 1 900 kg/m3 is een AANNAME (basissteen niet gespecificeerd) |
| spouw 53 | 0,2944 (= 0,053 / 0,18) | NTA 8800 tabel F.1 (nen/nta-8800__bijlage-f-i--f.md, pagina 815, normatief): niet-geventileerde luchtlaag 25 tot 500 mm, d/b <= 0,1: 0,18 m2·K/W | isotrope vervanging van een luchtlaag; langs de spouw klopt dat niet (zie TODO) |
| minerale wol 147 | 0,034 | AANNAME: gedeclareerde waarde van een spouwplaat; met 0,034 komt Rc op 4,71 m2·K/W en dat sluit aan op "Buitenwanden > Rc 4.7" in het renvooi. De forfaitaire waarde zonder declaratie is 0,040 (NTA 8800 tabel E.17, nen/nta-8800__bijlage-e.md, 'Minerale wol (MW) - steenwol (platen en dekens)'), dan Rc 4,05 | |
| beton 250 | 2,018 | NTA 8800 tabel E.15 (pagina 813, normatief), rij rho 2 400, kolom 'droog binnenmilieu' (binnenblad ligt binnen de isolatielijn) | 'overige toepassingen' zou 2,276 zijn |
| stucwerk 24 | 0,51 | materialendatabase van de app, 'Stucwerk gips' (bron EN ISO 10456 tabel 3) | alleen op de dagkant |
| hout 38 en 22 | 0,13 | NTA 8800 tabel H.1 (nen/nta-8800__bijlage-f-i--h.md, pagina 820, normatief), 'Naaldhout' 500 kg/m3 | |
| compriband/schuim, kitvoeg | 0,035 | AANNAME (PUR-schuim of kit op rugvulling; klein oppervlak) | |
| kozijn en flens | 0,1692 | equivalente lambda: d / (1/Uf - Rsi - Rse) = 0,077 / (1/1,6 - 0,17). Uf = 1,6 W/(m2·K) is een AANNAME voor een thermisch onderbroken aluminium kozijn dat met triple glas op Uw 1,1 uitkomt; de forfaitaire waarde zonder opgave is 3,8 (NTA 8800 formule I.6, nen/nta-8800__bijlage-f-i--i.md) | een massief blok in plaats van kamers en onderbreking |
| MDF 12 | 0,14 | materialendatabase van de app, 'MDF' (fabrikant-EPD) | |
| glas | 0,03178 | equivalente lambda: 0,040 / (1/0,7 - 0,17). Ug = 0,7 W/(m2·K) is een AANNAME (triple glas); homogeen paneel zonder afstandhouder | psi van de beglazingsrand zit dus niet in dit model |

Rsi 0,13 en Rse 0,04 m2·K/W: NTA 8800 tabel C.2, kolom horizontaal (nen/nta-8800__bijlage-c.md, pagina 778).

## Referentielengtes voor psi

- Gevel: U = 0,20508 W/(m2·K) (1/(0,17 + 0,1/1,27 + 0,18 + 0,147/0,034 + 0,25/2,018); Rc 4,71), lengte 2 000 mm,
  buitenmaat tot de buitenhoek van de negge.
- Kozijn: U = 1,6 over 97 mm, van de negge (dagmaat) tot de kop van het kozijn. De kitvoeg en de flens
  vallen daarmee onder het raam, zoals bij een dagmaat.
- Glas: U = 0,7 over 190 mm.

## Uitkomst (25-12-2026, `cargo test -p thermal2d-core --test validatie dagkant -- --nocapture`)

| Grootheid | Waarde |
|---|---|
| L2D | 0,762 W/(m·K) |
| som U·l | 0,698 W/(m·K) |
| psi | 0,064 W/(m·K); bij verdubbeld raster 0,064 (+0,8 %) |
| fRsi (Rsi 0,13) | 0,698, koudste punt 13,95 graden C op de binnenhoek glas-kozijn (homogeen glaspaneel, dus indicatief) |
| dagkant: hoek kozijn-MDF | 14,23 graden C, f = 0,711 |
| 1D-controle | binnenrand 0..500 mm (1,5 tot 2,0 m uit de negge): U 0,2047 tegen 0,2051 uit de lagen (0,19 %); Tsi 19,47 graden C tegen 19,47 |
| cellen | 12 677, verdubbeld 50 708 |

Verklaring: de houten sluitstroken (38 + 22 mm, R ongeveer 0,46) en de MDF leggen de weg van het beton
naar het kozijn grotendeels dicht; het beton op de dagkant blijft daardoor warm (19,8 graden C op de
stuchoek). De koude plek zit bij het kozijn zelf. Forfaitair geeft NTA 8800 tabel I.1 positie 6
'Gevel, zijstijl kozijn' 0,09 (kolom A) of 0,19 W/(m·K) (kolom B); hier geldt kolom B omdat het hart
van het kozijn buiten het buitengrensvlak van de isolatie ligt. De berekende 0,064 ligt daaronder, wat
past bij een forfait dat voor de ongunstigste gevelopbouw is afgeleid, en in de orde van de 0,10 van
NPR 2068:2002 tabel (positie 8, houten kozijnen met stelkozijn; die editie is vervangen).
De factor van de temperatuur is NIET aan het Bbl getoetst. Bbl art. 4.119 met tabel 4.117
(wet/bbl__afdeling-4-3-paragraaf-4-3-1-tot-4-3-9.md, artikel_status geldend, toestand 2026-09-24) vraagt
0,65 voor een woonfunctie, maar alleen voor scheidingsconstructies met een Rc-eis (art. 4.152); kozijn en
glas vallen erbuiten en de bepaling volgt NEN 2778, die met een andere Rsi rekent en niet in het corpus
staat. De waarden hierboven zijn met Rsi 0,13 (NTA 8800) en alleen ter informatie. Met Rsi 0,25 op alle
binnenranden (review 25-12) wordt fRsi 0,59 op de glasrand en ongeveer 0,61 op de dagkanthoek.

Gevoeligheid (review 25-12): psi hangt aan de keuze van de referentielengte van het kozijn. Met het kozijn
over 65 mm (alleen het profiel) en de gevel tot 2032 mm wordt psi ongeveer 0,11 W/(m·K) in plaats van 0,064.
Bij verfijning 1, 2, 4 en 8 gaat psi van 0,0638 naar 0,0645 en fRsi van 0,698 naar 0,700.

## Regressie (25-12-2026)

`expected.json` (schema 2) legt de uitkomsten van rekenkern c713455 vast: L2D 0,7621, psi 0,0637,
fRsi 0,698 en de drie meetpunttemperaturen (±0,01 K). Dat is een regressie, geen validatie: een
verschuiving wordt zichtbaar, de juistheid blijft ongetoetst. Daarnaast de 1D-controle (0,5 %),
psi onder de forfaitaire 0,19 en de rasterverdubbeling (2 %). Help > Verificatie rekent het geval
live door met dezelfde bestanden.
