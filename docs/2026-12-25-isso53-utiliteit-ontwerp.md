# Ontwerpnotitie: wat er nog mist aan ISSO 53 voor utiliteit (G-8)

2026-12-25, O-2026-12-25-05 deel 2. Status: **stap A en B gebouwd 26-12-2026** (akkoord Jochem 26-12: hoogte leeg = waarschuwen, niet blokkeren). Stap C is gebouwd op `feat/isso53-verwarmde-vlakken` en gaat niet live zonder apart besluit.

## Conclusie

De gevraagde rekenwijze bestaat al. Sinds build.36 leest de IFC-import `qv_toevoer` en `qv_afvoer`,
en de ISSO 53-kern rekent per ruimte `q_i = q_is x A_u` en `Phi_V = max(Phi_i, Phi_vent)` bij natuurlijke
toevoer (par. 4.7.4). Een aparte utiliteitsmodus bouwen is niet nodig.
De meting laat drie andere gaten zien. Het eerste geeft te lage uitkomsten.

## Meting

Referentiemodel 2786_ref v10, som van de ruimten in W, naast een onafhankelijke handset volgens ISSO 53:

| Variant | Phi_T | Phi_i | Phi_vent | Phi_HL |
|---|---|---|---|---|
| Nu (h altijd <= 3 m, z = 1) | 11498 | 11558 | 8562 | 25959 |
| Alleen z per ruimte (tabel 4.4) | 11498 | 8488 | 8562 | 24175 |
| Alleen gebouwhoogte 3-6 m | 11498 | 14633 | 8562 | 28149 |
| Beide | 11498 | 10747 | 8562 | 25529 |
| Handset | 9868 | | | 24290 |

De uitkomst van nu ligt dicht bij de handset doordat twee fouten tegen elkaar in werken. Wat na beide
stappen overblijft (+5 %) zit in Phi_T, vooral bij drie ruimten.

## De gaten

| # | Gat | Nu | Gevolg |
|---|---|---|---|
| 1 | Gebouwhoogte h (tabel 4.5, voetnoot 1) | het scherm vraagt h niet en de mapper stuurt hem niet; de kern neemt h <= 3 m | infiltratie **te laag** zodra de bovenste vloer hoger dan 3 m ligt: q_is +27 % bij 3-6 m, +61 % bij 6-20 m (klasse 0,80-1,00) |
| 2 | Reductiefactor z per ruimte (tabel 4.4) | handmatig, standaard 1; het label noemt tabel 5.1 | infiltratie te hoog bij ruimten met gevels tegenover elkaar (0,5) of drie en meer gevels (0,7) |
| 3 | Verwarmde vlakken (par. 4.2, 4.4, 4.5; formule 3.29 en 3.30) | factor 0 alleen bij grond en verwarmde ruimte; `phi_system` is altijd 0 | bij grond is het vlak al 0 zonder dat het bronverlies erbij komt: de opwekker wordt te klein |

Gat 1 geldt ook voor bestaande ISSO 53-projecten. Project 2786 (nabouw), aansluitvermogen: nu 16061 W,
met h 3-6 m 16511 W (+450 W), met h 6-20 m 17043 W.

## Voorstel

| Stap | Wat | Keuze |
|---|---|---|
| A | Veld gebouwhoogte bij de projectwaarden, naar `Building.building_height` | uit het IFC: `KBA_Gebouw.gebouwhoogte_m`, anders bovenste vloer met een verwarmde ruimte min maaiveld. Leeg: rekenen zoals nu, met een zichtbare waarschuwing |
| B | z voorstellen uit de richting van de buitengevels per ruimte | een ingevulde waarde blijft staan; zonder richting blijft z = 1 (veilige kant); label naar tabel 4.4 |
| C | Factor 0 voor verwarmde vlakken naar buiten, onverwarmd en buurpand, **samen met** Phi_verlies1-3 | niet los bouwen: alleen de factor maakt het aansluitvermogen te laag |

- Volgorde: A en B samen uitbrengen. Alleen B verlaagt de uitkomst terwijl gat 1 open staat.
- `RESULT_REVISION` een omhoog bij A+B en bij C; opgeslagen ISSO 53-uitkomsten vragen dan om herberekening.
- ISSO 51 verandert niet. Toets: 3017, 3076 en 5004 gelijk; 2786 en het kantoor vooraf voorspeld.

De twee referentiemodellen dragen `gebouwhoogte_m` al op `IfcBuilding`: 5,1 m (2786, kolom 3-6 m) en
6,52 m (kantoor, kolom 6-20 m). Beide komen overeen met de bovenste vloer met ruimten boven maaiveld.
De engine leest het veld nog niet; stap A raakt dus ook ifc-ruimtebalans en het importcontract.

Geen gat: Delta U_TB. De ISSO 53-kern rekent al `A x (U + Delta U_TB) x f_k` (formule 4.3).

## Schatting

Doorlooptijd voor de agent, inclusief tests en review, zonder wachten op akkoord en uitrol. Grove schatting.

| Stap | Raakt | Tijd |
|---|---|---|
| A + B | engine, importcontract, projectscherm, mapper, tests | 1 tot 1,5 uur |
| C | ISSO 53-kern, resultaatscherm, rapport, tests | 1 tot 2 uur |

## Te beslissen

1. A en B bouwen? Advies: ja.
2. C bouwen? Advies: ja, na A en B. Geen van de getoetste projecten heeft nu een verwarmd vlak aan staan.
3. Leeg gelaten gebouwhoogte: waarschuwen (advies) of de berekening blokkeren?

## Gebouwd op 26-12-2026: keuzes in stap A en B

| punt | keuze | waarom |
|---|---|---|
| Hoogte uit het IFC | eerst `KBA_Gebouw.gebouwhoogte_m`, dan bovenste ruimtevloer min maaiveld; zonder maaiveld geen waarde | niet gokken; de app waarschuwt dan |
| Eigen hoogte bij een nieuwe import | blijft staan, controlelijst noemt het verschil; een ongewijzigde importwaarde volgt het model | invoer van de gebruiker gaat voor |
| Wanneer telt een richting als gevel | vanaf 10 % van het buitenwandvlak van de ruimte | stroken van enkele decimeters (dagkanten, verspringingen) zouden z anders verlagen van 1 naar 0,7, dus te weinig infiltratie |
| Twee gevels tegenover elkaar met een strook ertussen | 0,7 ("overige"), niet 0,5 | de laagste waarde alleen als er echt niets anders is |
| Bestaande projecten | houden hun z en krijgen een lege hoogte | geen stille verandering van invoer |

## Gebouwd op 26-12-2026: keuzes in stap C

| punt | keuze | waarom |
|---|---|---|
| Percentage voor de vloer | vertrekmethode 0,2 / 0,5 (par. 5.1.2); schilmethode 0,15 / 0,4 (par. 3.8) | de norm geeft in die twee paragrafen andere waarden; elke methode gebruikt de eigen |
| Wand en plafond | 0,2 / 0,5 (par. 3.8) | par. 5.1.2 noemt ze zonder eigen waarde |
| Vloerverwarming boven een ander gebouw | geen bronverlies | par. 5.1.2 geeft daar nul; de factor is ook 0, dus dit verlies staat nergens meer in |
| Verwarmde wand of plafond naar een onverwarmde ruimte | bronverlies telt mee | par. 4.4 geeft factor 0, maar par. 3.8 en 5.1.2 noemen dit geval niet; zonder deze keuze verdwijnt het verlies |
| Meer verwarmde vlakken van dezelfde soort | een keer het percentage, op basis van de laagste Rc | het percentage geldt voor het vertrek, niet per vlak; gelijk aan ISSO 51 |
| Rc | 1/U min de overgangsweerstanden | gelijk aan ISSO 51; de kern kent alleen U |
| Verwarmd vlak naar een garage buiten de schil | telt als buiten: factor 0 met bronverlies | de garage ligt op de buitentemperatuur |
| Buurpand bij een collectieve installatie | bronverlies telt mee in 5.9, het gewone transmissieverlies niet | 5.9 telt Phi_add volledig, en 5.1.2 noemt het aangrenzend pand; de norm is hier dubbelzinnig, dit is de veilige kant |
| Gelijktijdigheid | het bronverlies telt volledig mee, ook als de opwarmtoeslag met een factor < 1 telt | veilige kant |

Niet gebouwd: voorverwarmer (5.7, 5.8) en leidingverlies (bijlage D); die blijven 0.
