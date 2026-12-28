# Changelog

Belangrijke wijzigingen in Open Heatloss Studio. Volgt [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) en [Semver](https://semver.org/lang/nl/).

## [Unreleased]

### 3D-detail uit IFC (O-2026-12-28-02, branch `agent/open-bouwlab-ifc3d/O-2026-12-28-02`, niet gemerged)

- Rekenkern: nieuwe module `thermal3d_core::ifc` met `rooster_uit_ifc`: elementen uit IFC-driehoeken (mm, z omhoog) op een rechthoekig rooster via pariteit van snijpunten per celrij; roosterlijnen op de kubus, de omhullende van elk element en elke laaggrens (samengevoegd onder 0,5 mm), schatting vooraf en weigering boven 4 miljoen cellen; lagen uit IfcMaterialLayerSetUsage (as en richting; zonder usage afgeleid en gemeld), kleinste element wint bij overlap (boven 1 % een waarschuwing); lucht per samenhangend gebied geclassificeerd als binnen (IfcSpace), buiten (raakt de kubusrand), kier (tot 5 mm, gesloten met het buurmateriaal en gemeld), holte (λ-eq volgens NTA 8800:2025+C1:2026 bijlage F tabel F.1, gemeld) of onbepaald/luchtpad (blokkeert); randvlakken in zes klassen (binnen wand/vloer/plafond, buiten wand/boven/onder), snijvlakken adiabatisch; sponning met raam of deur adiabatisch afgesloten en gemeld; controles mesh gesloten, volume tegen IfcQuantityVolume (2 %) of laagdikten (3 mm) en celvulling (10 %). `bereken_rooster_vlakken` rekent op zo'n rooster met expliciete randvlakken; bestaande `bereken` en `bereken_rooster` en hun uitkomsten ongewijzigd (bestaande tests groen). WASM: `t3d_ifc_rooster`, `t3d_ifc_bereken`, celvelden, `t3d_ifc_wis`; het rooster blijft in het WASM-geheugen staan tussen de stappen
- Nieuwe pagina **3D-detail uit IFC (indicatief)** (`/detail-3d-ifc`, zijbalk Rc-waarde): IFC openen in de browser met web-ifc (niets wordt verstuurd), punt kiezen door te klikken in het model of door coördinaten te typen, kubusmaat (standaard 2 m; onder 1 m vanaf het punt een waarschuwing volgens NTA 8800 par. 8.6.2.2.2), kierdrempel, temperaturen, raster; het rooster wordt na elke wijziging automatisch opnieuw gemaakt in een blijvende worker, de berekening op knopdruk. Beeld in dezelfde Viewer3d (uitgebreid met een `bron`-abstractie, klik-naar-punt, markering en kubus): cellen per materiaal met legenda, kieren en holten als doorzichtige blokjes, na berekenen oppervlaktetemperaturen, snijvlak en koudste punt; beeld van binnen/buiten uit de ligging van de IfcSpace. Bevindingen als lijst (blokkerend, waarschuwing, info) met klik-naar-plaats en acties (weglaten, lagen omdraaien, materiaal kiezen, gezien); materialen per IFC-naam met automatische stellige koppeling (naam gelijk of trefwoord) of keuze uit de database/eigen λ, bewaard in localStorage; elementen met cellen, meshvolume, Qto-afwijking en laagvolgorde buiten → binnen; randklassen met rol en Rs en na berekenen oppervlak en warmtestroom; resultaat met L3D, warmtestroom, oppervlakken, fRsi met Bbl-toets; rapportblad (model, punt, kubus, randklassen, materialen, elementen, laagvolgorde, aannames, alle bevindingen, resultaat, controle)
- Gemeten (28-12-2026, referentiemodel buiten de repository, 24 MB): openen en meshes 0,85 s in node; uitsnede plus rooster van 617 duizend cellen 0,37 s, berekening 0,56 s; op de referentiehoek dezelfde celaantallen per materiaal als de Python-proef (zes van negen exact, vuren −0,9 %, PIR −4,7 % door de regel kleinste element wint, de proef liet het laatste element winnen); validatie tegen een onafhankelijk ontleed blokkenmodel met handmatig opgegeven randen: L3D 0,23 % hoger, T_si,min 0,008 K hoger, oppervlakken gelijk (grens 1 % en 0,05 K). Besluiten Jochem 28-12: alles in de browser, alleen haakse vlakken (schuin vlak blokkeert met de hoek), kozijnen in versie 2, onbekend materiaal blokkeert, referentiemodel vast; planneraannames kier ≤ 5 mm en overlap kleinste wint zijn als zodanig in Help en rapport benoemd
- Tests: Rust `ifc_synthetisch.rs` (twaalf gevallen met zelfgemaakte vormen: hoek gelijk aan het blokkenpad tot 1e-9, vier lagen, kier 3 mm, kier boven de drempel blokkeert, holte 20 mm met λ-eq, gat zonder raam blokkeert, gat met raam adiabatisch, schuin vlak 30°, open mesh en onbekend materiaal en overlap, te groot rooster vooraf geweigerd, een miljoen cellen tegen 216 driehoeken in 46 ms release); vitest `ifc3d.test.ts` (kubus, randklassen, herstel, voxelbeeld, materiaalkeuze, 1D-vloer door de WASM-kern op 0,1 %, blokkade bij onbekend materiaal, rapportblad). Ontwikkelhulp: `?ifc=<url>` op de pagina laadt in ontwikkelmodus een bestand zonder bestandskiezer
- Help (Formules): nieuwe kaart met werkwijze, luchtclassificatie, bevindingen en de validatie. Status: **indicatief, niet normatief gevalideerd**
- **2D-snede uit hetzelfde rooster** (deel 3): `thermal2d_core::bereken_rooster` rekent op een voorgebouwd rooster (`RoosterInvoer`: rasterlijnen, λ per cel, randvlakken per celzijde met soort en Rs) met dezelfde discretisatie, oplosser en nabewerking als `bereken`; het blokkenpad is ongewijzigd (test: op dezelfde lijnen gelijk tot 1e-9). `IfcRooster::snede` haalt een plak van een cel dik uit het 3D-rooster, `bereken_snede` zet die met de randklassen om en rekent 2D (optioneel elke cel in n delen gesplitst: gelijk aan de verdubbelingscontrole van het 2D-detail); WASM `t3d_ifc_snede` en `t3d_ifc_snede_bereken`; thermal3d-core hangt nu van thermal2d-core af en de bronhash van de 3D-wasm omvat beide. Scherm: kaart "2D-snede uit hetzelfde rooster (ψ)" met snijvlak (as en plaats, standaard door het punt), verfijning, 1D-delen voor ψ, beeld van de plak met randen en na berekenen de kleurenkaart met isothermen en het koudste punt; het snijvlak staat als vlak in het 3D-beeld; rapportblad krijgt een hoofdstuk "2D-snede"
- Reviewronde 2 (tweede model over deel 3 en herstel, 28-12-2026): toeschrijving van web-ifc-meldingen gecontroleerd (`controleerGeometrieFouten`: web-ifc roept de callback niet aan voor een element zonder mesh, zodat een melding bij het volgende element belandde; nu wordt elke toeschrijving met een nieuwe `GetFlatMesh` herhaald, onzekere meldingen worden op de elementen zonder mesh geprobeerd en de rest is een waarschuwing `ifc_geometriefout_onbekend`); de inventaris zonder mesh beslaat alle IfcElement-subtypen met overerving plus IfcSpace (trap, hellingbaan, paal, StandardCase-raam en -deur blokkeren; installatie en meubilair waarschuwen; openingen en virtuele elementen tellen niet); "Weglaten" geldt ook voor een ruimte (telt dan niet als binnenpunt) en een weggelaten element zonder mesh houdt een info-regel met Terugnemen; een gevulde opening zonder leesbare mesh geeft `opening_zonder_mesh` en het kozijn staat altijd in de lijst; overgeslagen IFC-typen in de kubus zijn een voorbehoud bij het Bbl-oordeel; het rapport neemt naam en gebruiksfunctie (eis én label) uit de huidige stand, noemt per bevinding of ze als gezien is gemarkeerd, de verfijning van de snede en de randvlakken loodrecht op de snede; `verfijning` zit in de sleutel van het snederesultaat en een fout van het snedevoorbeeld verdwijnt bij een geslaagd voorbeeld; console wordt ook na een exception hersteld. Kern: meer dan zestien haakse vlakken per as geeft nu de waarschuwing `vlakgrenzen_begrensd` (element, as, aantal; test `meer_dan_zestien_vlakken_per_as_waarschuwt`), de holtemelding toont d/b met de middelste maat (zoals de kern rekent) en `Snede2d.randen_loodrecht` telt de randvlakken loodrecht op de snede die in 2D wegvallen (scherm en rapport waarschuwen)
- Herstelronde planner (28-12-2026): besluit d nu ook voor de IFC-kant: `inventariseerZonderMesh` loopt alle bouwdeeltypen na; een element met Representation zonder mesh blokkeert met naam (`element_zonder_mesh`, weglaten kan), een element zonder Representation en zonder onderdelen waarschuwt (`element_zonder_representation`), een samenstelling (IfcRoof, IfcCurtainWall) zonder eigen Representation met onderdelen via IfcRelAggregates telt niet dubbel; de console-meldingen van web-ifc worden vóór `Init` opgevangen en per element aan de meshstroom toegeschreven (`geometrieFouten`): in de kubus blokkerend (`ifc_geometriefout`), erbuiten één info-regel met namen; luchtmeldingen noemen de weggelaten elementen die ze kunnen veroorzaken; geen Bbl-oordeel (`voldoet`/`voldoet niet`) zolang er een voorbehoud is (weggelaten element, kozijn overgeslagen, snijvlak binnen 1 m, open waarschuwing): scherm en rapport tonen fRsi met eis en redenen; de schaal "binnenoppervlak" begint bij het koudste hoekpunt (de kleuren zijn vlakmiddens) met uitleg in de legenda; de meldingstekst "voldoet" vult nu ook de waarde in (toonde `{{f}}`); vitest `ifcUitsnede.synthetisch.test.ts` met een handgeschreven IFC4: laagrichting uit de ObjectPlacement bij een gekantelde extrusie, inventaris zonder mesh (kromme-representatie blokkeert, zonder Representation waarschuwt, dak-samenstelling niet), geometriefouten in en buiten de kubus; Help aangevuld
- Reviewherstel (tweede model, 28-12-2026): cellen in een mesh tellen met het omwentelingsgetal in plaats van even/oneven, zodat twee overlappende lichamen in een element geen gat geven (rij die niet sluit valt terug op even/oneven); holtebreedte b in tabel F.1 is nu de kleinste maat haaks op de warmtestroom (buisvormige holte: de dwarsmaat, niet de lengte) met de aanname horizontale stroom in de melding; een laatste laag van 0 mm (folie) krijgt de restcellen niet meer; het aandeel in een ruimte van een luchtgebied telt op volume in plaats van celaantal; elk buitenluchtgebied wordt gemeld (`buitenlucht_gebied`, waarschuwing bij meer dan een gebied of bij een gebied dunner dan 500 mm dat aan beide kanten door materiaal is begrensd: mogelijke spouw of niet-gemodelleerde ruimte), een binnengebied dat de kubusrand buiten de IfcSpace raakt waarschuwt (`binnenlucht_raakt_rand`), een gesloten kier die binnen en buiten verbond waarschuwt (`kier_binnen_buiten`) en de kierdrempel gaat tot 20 mm; "Lagen omdraaien" werkt ook bij een afgeleide richting (veld `omgedraaid`); de laagrichting komt uit de wereldmatrix van de ObjectPlacement (`GetWorldTransformMatrix`) in plaats van de geometriematrix, die de Position van het extrusielichaam bevat; meshposities in float64 (een model op RD-coordinaten verloor in float32 tot 16 mm); IfcBuildingElementPart en de IFC4 StandardCase-/ElementedCase-typen doen mee; een element zonder bruikbaar materiaal komt als "(geen materiaal) naam" in de materialentabel en is daar te kiezen; rapportknop uit zolang het resultaat verouderd is of een rooster loopt, en het rapport gebruikt de instellingen waarmee gerekend is; "Standaard" wist rooster en resultaat; een bewaard punt buiten de omhullende van een nieuw model vervalt; de camera van het bestaande 3D-detail richt zich alleen nog bij een andere omhullende (niet meer bij elke wijziging van naam of materiaal); IFC-model wordt bij verlaten gesloten; een mislukte wasm-download wordt opnieuw geprobeerd; Help noemt de holte van 20 mm met R 0,175 (λ-eq 0,114) in plaats van λ 0,175
- Roosterlijnen ook op de haakse vlakken van elementen met hoogstens zestien zulke vlakken per as in de kubus (sprong van een L-vormige vloer, sparing): zonder die lijn viel een binnengrens midden in een cel en week de snede 2,3 % af van een fijn getekend 2D-detail; met die lijn 0,07 %. Gemeten op het referentiemodel: ψ van de wand-vloeraansluiting 0,1372 tegen 0,1373 W/(m·K) handgetekend, L3D van de hoek nu 0,03 % van het blokkenmodel (was 0,23 %)


### 3D-detail: beeld en kleurschaal (O-2026-12-28-01, branch `agent/open-bouwlab-vervolg/O-2026-12-28-01`, niet gemerged)

- Branch bevat de merge van `agent/open-bouwlab-3d/O-2026-12-27-03` en `agent/open-bouwlab-zaagplan/O-2026-12-27-02-pdf` (enige botsing: CHANGELOG, beide secties behouden).
- Het 3D-beeld vult het venster met een kleine marge bij openen, na berekenen en bij de knoppen Beeld van buiten/binnen (`thermal3dCamera.ts`: camera-afstand iteratief op de geprojecteerde omhullende, marge 0,9; bij een breder venster niet verder weg). De hoogte van het beeldvlak volgt de beschikbare schermhoogte (gemeten, 320 tot 1100 px). Na berekenen scrolt de pagina het beeld in zicht als het onder de vouw staat.
- Kijkrichting "van binnen" komt nu uit de blokken zelf (`randLuchtzijde`: aan welke kant van de rand lucht ligt, 3×3 stemmen per vlak) in plaats van uit de ligging ten opzichte van het midden. Die oude regel gaf bij een binnenhoek de buitenkant; "Beeld van binnen" en het beeld na berekenen bewogen daardoor niet.
- Kleurschaal met drie bereiken: hele detail (cellen en vlakjes), binnenoppervlak (alleen vlakjes op binnenranden; standaard na berekenen en bij Beeld van binnen) en eigen grenzen. De legenda noemt altijd modus en werkelijke grenzen, met vijf streepjes, de melding dat temperaturen buiten het bereik de eindkleur krijgen, en een terugvalmelding als een modus niet kan. Standaardschaal viridis (kleurenblindveilig, oplopende helderheid voor zwart-wit); koud-warm en grijs blijven kiesbaar. De keuze wordt bewaard, het bereik niet.
- Koudste punt: staat het achter het snijvlak, dan wordt het gedempt getoond met de melding "achter het snijvlak, gedempt getoond" in label en legenda; de temperatuur staat bij het punt. Het label wordt als HTML over het beeld gelegd, niet meer in de 3D-scene.
- Rapport: het beeld in het rapportblad is hetzelfde als op het scherm (uitsnede rond het detail, label bij het koudste punt, legenda met modus en grenzen eronder; bijschrift noemt modus, grenzen, schaal en koudste punt).
- Kop van de pagina: de drie voorbeeldknoppen zijn een keuzelijst "Voorbeeld laden…" geworden; de voorbeeldmaten staan in een inklapbaar blok met samenvatting (standaard ingeklapt), zodat het beeld op 1366×768 zonder scrollen zichtbaar is.
- Help (Formules, kaart 3D-detail) beschrijft de kleurschaalmodi en het gedempte koudste punt. Vitest `thermal3dWeergave.test.ts` (kleurschaalgrenzen, snijvlak, luchtzijde per voorbeeld, camera-vulling voor drie beeldverhoudingen).
- Rekenkern en uitkomsten ongewijzigd: `crates/` en `frontend/src/wasm/` niet aangeraakt; de vier toetsgevallen en drie voorbeelden geven voor en na byte-gelijke JSON (nulmeting in de verslagmap).
- Review door een tweede model (Opus, met eigen narekening van camera en luchtzijde) en Ollama qwen3.6:35b op 28-12, hersteld in dezelfde branch met tegenproeven die eerst faalden: vertexkleuren van het oppervlak gingen als sRGB de lineaire werkruimte in (koudste viridis-paars kwam als #8d0d9b in plaats van #440154; nu gemeten exact rgb(68,1,84)); de clipkant van het snijvlak stond vast op de oude camerastand, zodat je na "Beeld van binnen" tegen de achterkant van de snede keek (volgt nu de camera); het canvas kreeg geen CSS-maat en werd bij schermschaling groter dan het kader; de camera-afstand convergeerde niet bij langwerpige details (vulling 0,20; nu een gesloten formule uit de hoekpunten); een venstermaat-wijziging gooide draaien, schuiven en zoomen weg (blijft nu staan tot de volgende knop); een doorbreking die het middenstuk van een vlak beslaat gaf geen luchtzijde (fijner raster als tweede stap); de kanteling van de kijkrichting kon de camera achter een vlak zetten; materialenbeeld met temperatuurlegenda in het rapport; label en legenda buiten de rapportafbeelding; pijltoets op de keuzelijst overschreef een eigen detail; rekenruis (spreiding 0,00001 K) kreeg de volle kleurschaal; negatieve eigen ondergrens niet in te typen; beeldhoogte niet opnieuw gemeten na openklappen; "adiabatisch" niet vertaald.
- Controle van de wasm in de uitlevering: `frontend/src/wasm/thermal3d.wasm` zit in git en gaat via `COPY frontend/ .` in het Docker-image mee; CI (`test.yml`) bouwt de wasm32-doelen ter controle. Image lokaal gebouwd en gestart: `/detail-3d` rekent in de container, `assets/thermal3d-*.wasm` wordt als `application/wasm` geserveerd.

### 3D-detail, puntkoudebruggen (O-2026-12-27-03, branch `agent/open-bouwlab-3d/O-2026-12-27-03`, niet gemerged)

- Nieuwe rekenkern `crates/thermal3d-core` (Rust, geen I/O) met wasm-schil `crates/thermal3d-wasm`: stationaire warmtegeleiding in drie richtingen met eindige volumes op een rechthoekig rooster met variabele celmaat (fijn bij materiaalgrenzen), 7-punts PCG met MIC(0). Invoer: blokken met λ (later gelegd ligt bovenop, λ = 0 is een uitsparing), randen als rechthoeken op assenvlakken met omgeving en Rs (omtrek zonder rand is adiabatisch), twee of meer omgevingstemperaturen. Uitvoer: L3D, χ = L3D − Σ U·A − Σ ψ·l (NTA 8800:2025+C1:2026 formule 8.29), laagste binnenoppervlaktetemperatuur met plaats, fRsi, warmtestroom per rand en per omgeving, meetpunten, roosterinfo en balansfout, optionele controle met een in drie richtingen verdubbeld rooster, temperatuurveld voor het beeld. Het rooster staat los van de invoer (`bereken_rooster`), zodat een IFC-model later direct een gevuld rooster kan aanleveren. Harde grens 4 miljoen roostercellen; gemeten ca. 2,4 s en 100 MB per miljoen cellen in de browser
- Nieuwe pagina **3D-detail (indicatief)** (`/detail-3d`, zijbalk Rc-waarde, lintknop Berekenen): blokken met materiaal uit de database, omgevingen met rol binnen/buiten, randen per vlak, vlakke delen (U·A) en lijnvormige delen (ψ·l) voor χ; elke term staat met herkomst bij het resultaat. ψ kan met de 2D-kern op een doorsnede van hetzelfde detail bepaald worden (knop "ψ uit 2D-snede", de snede neemt blokken, randen en Rs over en bepaalt de 1D-delen uit de opbouw). f-toets tegen de waarde van Bbl artikel 4.119 / tabel 4.117 per gebruiksfunctie (woonfunctie 0,65; de meeste andere functies 0,5; overige gebruiksfunctie en bouwwerk geen gebouw zijnde geen eis) met de melding dat de bepalingsmethode NEN 2778 niet getoetst is. Draaibaar 3D-beeld (three.js): materialen, oppervlaktetemperaturen met kleurschaal en legenda, verschuifbaar snijvlak met isothermen, koudste punt binnen, knoppen beeld van buiten/binnen. Schatting van het aantal roostercellen, rekentijd en geheugen vóór het rekenen; waarschuwing boven 1 miljoen cellen, verfijningscontrole uit boven 500 duizend
- Drie voorbeelden met aanpasbare maten, gemarkeerd als voorbeeld: buitenhoek met plat dak (dakplaat op het binnenblad), betonbalk door een spouwmuur, stalen anker door de spouwisolatie. Na een handmatige wijziging in de tabellen is het een eigen detail
- Opslaan en openen als bestand (`open-bouwlab/detail-3d/1`), localStorage `ohs-detail-3d`, rapportblad via de bestaande rapportbouwer (invoer, χ-aftrekking, f-toets, warmtestromen, rekencontrole, beeld)
- Help: Formules (χ, fRsi, methode, Rs uit tabel C.2, minimumdoorsneden tabel 8.5, grenzen) en Verificatie met vier live doorgerekende gevallen in `tests/verification/thermal3d_*`: vlakke wand 1D (exact), 2D-standaardhoek doorgetrokken over 1 m (L3D = L2D·l tegen de 2D-kern, gelijk tot 1e-6), analytische 3D-balk met dubbele Fourierreeks (op 5 mm binnen 0,02 K; op 10 mm 0,034 K door de singuliere rand, tweede-orde convergentie gemeten, tolerantie niet verruimd) en een regressiegeval anker. Rust-tests controleren verder spiegelsymmetrie en asverwisseling, energiebalans, drie omgevingen, uitsparingen en invoerfouten
- Buiten de repository nagerekend op twee gepubliceerde 3D-validatiegevallen (drie omgevingen; stalen staaf door isolatie): alle warmtestromen binnen 0,15 % en temperaturen binnen 0,01 K van de referentie. Die bestanden mogen niet in de repository en staan in het verslag
- Review door een tweede model (Opus, met eigen narekening van wand, balk en anker: kern correct) en Ollama qwen3.6:35b op 27-12, hersteld in dezelfde branch met tegenproeven in `validatie.rs` en `thermal3d.test.ts`: χ werd getoond terwijl ψ van de lijnvormige delen nog op 0 ("nog niet bepaald") stond (hoekvoorbeeld factor 16 te hoog; ψ kan nu onbepaald zijn en dan is er geen χ, alleen L3D − Σ U·A met melding); U·A en ψ·l bleven staan na een wijziging van blokken of randen (delen worden verouderd gemarkeerd, χ achtergehouden tot bevestiging); Rsi boven en onder de balk verwisseld; hoekextrapolatie van de oppervlaktetemperatuur schoot door bij Rs = 0 (nu de opgelegde temperatuur, overigens begrensd op de omgevingstemperaturen); een omgeving zonder rand blokkeerde L3D; celproduct zonder overloopcontrole en schatting vooraf zonder min_cel (groei 1 met een piepkleine min_cel uit een bestand liep eindeloos: ondergrens 0,001 mm, bestandslader met dezelfde grenzen als de kern); regressiegeval anker zonder verwachte waarden; schatting vooraf zonder de verfijningscontrole (9× tijd, 8× geheugen); celgrens via de lintknop te omzeilen; wijziging van titel of gebruiksfunctie wiste het resultaat; negatieve ψ met verkeerd teken; textuur van het snijvlak niet vrijgegeven; reikwijdte van Bbl art. 4.119 (art. 4.152, verblijfsgebied), hint Rsi 0,25 voor een schimmeltoets, "ten minste eenmaal per 20 m²" en het anker onder de staalgrens van tabel 8.5 in Help en rapport. Onjuist bevonden (niet gewijzigd): 15 van de 19 Ollama-punten, zie het verslag
- Status: **indicatief, niet normatief gevalideerd** (ISO 10211 niet in bezit). Niet getest: de PDF-knop tegen de rapportserver (dezelfde beperking als bij Zaagplan; de rapport-JSON is tegen het schema gevalideerd), WASM in de Tauri-webview

### Zaagplan: PDF voor de werkplaats (O-2026-12-27-02 vervolg, branch `agent/open-bouwlab-zaagplan/O-2026-12-27-02-pdf`, niet gemerged)

- De PDF is een werkplaatsuitdraai geworden (`zaagplanPdf.ts` nieuw, `zaagplanReportBuilder.ts` herschreven). 1D: alle staven onder elkaar op één vaste schaal (langste staaf = volle breedte, de schaal staat in de kop), gelijke staven samengevoegd met aantal en staafnummers ("6 × · staven 2–7"), stuknummer, naam en maat in de tekening (tekst minstens 13 eenheden ≈ 2,2 mm; smalle stukken alleen het nummer, onder de balk als het niet past), zoveel staven per pagina als de renderer zonder verkleinen toelaat (16 op de eerste, 17 op een vervolgpagina). Het voorbeeld van 19 staven staat op één pagina (was 16 pagina's incl. inhoudsopgave en achterblad; nu 8)
- 2D: elke plaat op dezelfde schaal en paginavullend; de tekening wordt 90° gedraaid als de plaat daarmee groter op A4 komt (lengte van boven naar beneden, staat in de kop en het bijschrift). Een plaat die eerder kleiner werd getekend kwam door de renderer, die een afbeelding verkleint tot de resterende paginahoogte; nu één plaat per pagina met `page_break` ertussen en nooit erna, zodat de lege pagina vóór de stuklijst weg is
- De tabel per staaf of plaat vervalt; de stuklijst blijft (per onderdeel met nummers) en geeft in 2D ook positie x, y en draaiing per stuk. Inhoudsopgave en achterblad uit (`toc.enabled`, `backcover.enabled`; het schema en de renderer laten dat toe, de huisstijl blijft). `svgToPngBase64` is vervangbaar gemaakt voor tests
- Tests: `lib/zaagplan/zaagplanPdf.test.ts` (groepering, pagina's ≤ 5 voor het voorbeeld, vaste schaal, lettergrootte, gelijke 2D-schaal, draaien zonder spiegelen, rapport-JSON zonder trailing page_break). Lokaal met de v2-renderer en de KBA-huisstijl gerenderd en per pagina bekeken; de rapportserver zelf is vanuit de dev-omgeving niet te bereiken (login), de download is op de live site te toetsen
- Review tweede model (Opus) en Ollama qwen3.6:35b op de PDF-opbouw, hersteld met tegenproeven die eerst faalden: de positietabel in 2D sprak van de linkerbovenhoek terwijl de oorsprong bij een gedraaide tekening rechtsboven ligt (titel nu afhankelijk van de draaiing, oorsprong en asrichting in de tekening gemarkeerd); 2D-labels probeerden naam en maat alleen op de grootste letter en vielen dan terug op het nummer (nu aflopend tot 13: een strook van 600 × 150 toont weer naam en maat); nummers onder smalle 1D-stukken liepen over elkaar (aaneengesloten stukken van één onderdeel krijgen één bereik "1–60", een label dat het vorige raakt vervalt); lengtelabel naast een bijna even lange staaf viel buiten de afbeelding (weggelaten als het niet past); hoofdletters tellen zwaarder in de breedteschatting. Ollama's vier punten waren onjuist of verwaarloosbaar (nummer stond al in het label, geen andere aanroepers van de verwijderde SVG-functies, defaultparameters, apostrof in dubbel gequote attributen)

### Zaagplan (O-2026-12-27-02, branch `agent/open-bouwlab-zaagplan/O-2026-12-27-02`, niet gemerged)

- Nieuwe module **Zaagplan** in de zijbalk: `/zaagplan/1d` (latten, balken, profielen uit handelslengtes) en `/zaagplan/2d` (platen met nerfrichting). Vervangt de losse tool cutlist.open-aec.com (repo jochem25/zaagplan, uit); er is geen Python-server en geen OR-Tools meer nodig, de kern draait in de browser (`frontend/src/lib/zaagplan/`, TypeScript)
- 1D: best fit decreasing en minimum-bin-slack (MBS') over vaste voorraadvolgordes en beste vulling, krimpen naar kortere maten, slecht gevulde staven leegmaken, daarna herhaalbare herstarts met een verstoorde volgorde (vast zaad, begrensd op aantal en niet op kloktijd, zodat elke machine hetzelfde plan geeft). Doel: alles plaatsen, dan minste ingekochte lengte, dan minste staven. Ondergrens ⌈Σ(l+k)/(L+k)⌉ bij één onbeperkte maat; gehaald = bewezen minimaal. Te lange delen worden in gelijke delen gesplitst met overlap per verbinding (som = l + (n−1)·overlap)
- 2D: eigen MaxRects (BSSF, BAF, BL) over vijf sorteervolgordes; nerf aan/uit per onderdeel; zaagsnede als tussenruimte aan alle kanten (plaat intern met één zaagsnede vergroot, elk stuk neemt zijn zaagsnede rechts en onder mee); deterministisch, geen time-out
- Voorraad met aantallen (leeg = onbeperkt), zaagsnede instelbaar, materialen gekoppeld op naam; de voorbeeldstaten heten "(voorbeeld)" en zijn geen handelsmaten
- Handmatig schuiven: slepen tussen staven/platen en parkeerplaats, draaien (R), parkeren (Del), staaf of plaat toevoegen of verwijderen, ongedaan maken; een verplaatsing die niet past wordt geweigerd met reden. Elk resultaat blijft geldig volgens `controles.ts` (elk stuk één keer, binnen de rand, geen overlap, zaagsnede meegeteld, voorraadaantallen)
- CSV in en uit (voorraad, onderdelen, stuklijst; scheidingsteken en decimale komma herkend, Nederlandse en Engelse kolomnamen, foute regels gemeld), JSON opslaan/openen (`ohs-zaagplan` versie 1), localStorage `ohs-zaagplan`, PDF voor de werkplaats via BM Reports (`zaagplanReportBuilder.ts`: uitgangspunten, samenvatting, tekening en tabel per staaf/plaat, stuklijst, niet geplaatst)
- Help: Gebruik (werkwijze, CSV-formaat), Formules (passen, afval, ondergrens, splitsen) en Verificatie: twaalf vaste 1D-gevallen in `tests/verification/zaagplan_*` tegen de oude Python-kern (OR-Tools exact minimum aantal staven, plus hybrid en ffd; de afvalgrens is de beste van de drie) en drie 2D-gevallen met een handberekening van het aantal platen, live doorgerekend. Uitkomst 1D: in tien gevallen gelijk aan OR-Tools (staven en afval); `gemengde-voorraad` 4 × 2500 met 400 mm afval tegen 2 × 6000 met 2400 mm bij OR-Tools (dat alleen staven minimaliseerde; hybrid en ffd halen ook 400); `te-lange-delen` evenveel staven maar 4900 tegen 4600 mm afval door de andere splitsconventie (gelijke delen, som l + (n−1)·overlap)
- Fouten van de oude tool die niet zijn overgenomen: materiaalsoort genegeerd door de backend, aantal 0 stil als onbeperkt, zaagsnede hard op 3 mm in de API-aanroep, stille terugval naar een heuristiek bij een onhaalbare aantalsbeperking (niet-geplaatste stukken werden als 0 gemeld), splitsen gaf delen met som l + 2·overlap, 2D-resultaat niet herhaalbaar (tijdslimiet), wisselen van modus wiste de invoer, ongeldige CSV-regels stil op 0
- Niet getest: de PDF-knop tegen de rapportserver (rapport.openbouwlab.nl stuurt op 27-12 vanuit de dev-proxy door naar inloggen; geldt voor alle modules). Dezelfde rapport-JSON is lokaal met de v2-renderer van openaec-reports gerenderd en gevalideerd
- Review door een tweede model (Opus) en Ollama qwen3.6:35b op 27-12, hersteld in dezelfde branch met tegenproeven in `lib/zaagplan/review.test.ts`: 2D hield links van en boven een geplaatst stuk geen zaagsnede vrij (fuzz: 34 van 400 plannen ongeldig, nu 0); handmatig verplaatsen controleerde het materiaal niet (ook `controleerResultaat` nu); herordenen binnen één staaf corrigeerde de index dubbel (een stuk kon niet naar de laatste plek); herstarts stopten op kloktijd (nu op aantal); CSV zette dubbelzinnige getallen (`2.400`), aantal 0 of tekst en `12 st` stil om (nu fouten per regel), trimde regels (lege eerste cel bij tab schoof op), sloeg `#`-namen over en schreef formule-achtige tekst ongewijzigd (nu apostrof); na `preventDefault` kreeg het diagram geen focus (R en Delete werkten niet na een klik); geen `pointercancel`; lege staaf verdween bij de volgende handmatige actie (blijft nu staan tot de gebruiker hem weghaalt); splitsen kon bij een gebroken staaflengte een deel 0,5 mm te lang maken; rapport rondde maten op hele mm af; geopend JSON-bestand werd niet genormaliseerd (onderdeel zonder materiaal brak de pagina); id van een toegevoegde staaf had een tijdstempel


### Eigen adres openbouwlab.nl (O-2026-12-27-01, nog niet live)

- Rapporten gaan standaard naar https://rapport.openbouwlab.nl: de dev-proxy in `vite.config.ts`, `frontend/.env.development`, `frontend/.env.production` en `crates/isso51-api/.env.example`. Op de server bepaalt `REPORTS_API_URL` het adres; die waarde moet bij de livegang mee
- Bearer-tokens van machineclients worden standaard getoetst bij https://auth.kolthofbouwadvies.nl (`DEFAULT_AUTHENTIK_URL` in `auth.rs`); `AUTHENTIK_API_URL` blijft de override
- Over-paneel: de websitelink wijst naar https://openbouwlab.nl. De Revit-exportknoppen (ThermalExport, WarmteverliesExport) noemen openbouwlab.nl in plaats van warmteverlies.open-aec.com
- Niet gewijzigd: de schema-id's (`$id` op warmteverlies.open-aec.com in isso51-core, isso53-core en `schemas/v1`) zijn een kenmerk, geen link. `VITE_OIDC_ISSUER`, `VITE_OIDC_CLIENT_ID`, `OIDC_ISSUER` en `OIDC_AUDIENCE` worden door geen code gelezen en staan er nog (zie TODO)

### ISSO 53: gebouwhoogte en z per ruimte (O-2026-12-25-05, live 26-12-2026 08:13 UTC, 0.2.0-build.38)

- Nieuw veld **Gebouwhoogte** bij de gebouwgegevens: de bovenste verdiepingsvloer boven het maaiveld, die de infiltratie bepaalt (tabel 4.5). Tot nu toe rekende elk ISSO 53-project met h ≤ 3 m. Is het veld leeg, dan blijft dat zo en staat er een waarschuwing bij het veld, bij de resultaten en in het rapport; de berekening gaat door
- IFC-import neemt de gebouwhoogte over uit `KBA_Gebouw.gebouwhoogte_m`, of anders gemeten vanaf het maaiveld. Een zelf ingevulde hoogte blijft staan; de controlelijst noemt dan het verschil
- IFC-import stelt per ruimte de reductiefactor z voor (tabel 4.4) uit de ligging van de buitengevels. Een richting telt als gevel vanaf 10 % van het gevelvlak van de ruimte. Bestaande projecten houden hun z tot een nieuwe import
- **Een ISSO 53-project met een ingevulde hoogte boven 3 m krijgt meer infiltratie.** `RESULT_REVISION` 5 -> 6: opgeslagen resultaten worden als verouderd gemeld
- thermal-import 1.2: optioneel `building_height_m` en `building_height_source`; oudere bestanden blijven geldig
- Engine ifc-ruimtebalans 708b50b live (08:10 UTC): gebouwhoogte, en een glazen buitenwand als opening met U_w (G-7)
- Nacontrole live: 2786 (ISSO 53) 16.061 W bij gelijke invoer en 16.511 W met h = 5,1 m; de vier ISSO 51-referenties ongewijzigd. Verslag: %KBA_SHARED%/uitvoer/open-bouwlab/OBL-hoogte-z-26-12/LEVERING.md

### Uitrol 26-12-2026 (O-2026-12-23-14, open-bouwlab-2d)

- feat/thermal2d (PR #1) naar main (be20001): 2D-detail stationaire warmte, zie "Nieuw" hieronder. Raakt isso51-core en isso53-core niet; `RESULT_REVISION` ongewijzigd, bestaande uitkomsten blijven geldig
- Live: 0.2.0-build.37 (07:33 UTC). Nacontrole op hetzelfde image: Voorbeeld: dagkant psi 0,064 en fRsi 0,698, Help > Verificatie 4 van 4 geslaagd; 2786 (ISSO 53) 16.061 W en de vier ISSO 51-referenties ongewijzigd. Verslag: %KBA_SHARED%/uitvoer/open-bouwlab/OBL-deploy-26-12/LEVERING.md

### Ventilatie en omtrek uit het IFC (O-2026-12-24-06, live 25-12-2026 20:03 UTC, 0.2.0-build.36)

- IFC-import neemt de toevoer per ruimte (dm³/s) uit het model over in het vertrek; ISSO 51 en ISSO 53 rekenen ermee. Alleen toevoer telt: een ruimte met afvoer en zonder toevoer krijgt 0. Staat de toevoer overal op 0, dan geldt het veld als niet ingevuld
- Voor ISSO 53 gaan ook gebruiksfunctie, ruimtetype en personen mee, voor zover het model ze noemt. Norm, ventilatiesysteem en luchtdichtheid blijven een keuze in het project
- ISSO 53: vloeren en plafonds naar een andere verwarmde ruimte rekenen met temperatuurgelaagdheid (formule 4.11 en 4.12). Het plafond verliest warmte en de vloer erboven wint evenveel, ook bij gelijke temperatuur. Een verwarmd vlak telt als 0. **Bestaande ISSO 53-projecten met verdiepingen krijgen andere uitkomsten per ruimte**; opgeslagen resultaten worden als verouderd gemarkeerd
- ISSO 53: een vloer boven buitenlucht rekent met de lagere temperatuur onder in de ruimte (Δθ₂, formule 4.5) in plaats van die onder het plafond, en verliest dus minder. Vloeren en plafonds naar een aangrenzend pand of een onverwarmde ruimte met bekende temperatuur krijgen ook temperatuurgelaagdheid (4.15, 4.16, 4.19, 4.20); een vloer verliest daar minder, een plafond meer. Is alleen de temperatuur van de onverwarmde ruimte opgegeven, dan geldt die nu in plaats van de factor 0,5, ook bij wanden. Geldt ook voor de schilmethode
- `POST /calculate/ifcx`: een onbekende waarde voor vorstbeveiliging gaf stil "onbekend"; de uitkomst bevat nu een melding (`isso51::calc::warnings` op het IfcProject)
- Grondvloer bij Revit- en IFC-import: B' komt uit de ruimtecontouren in plaats van de ondergrens 2. Bestaande projecten veranderen pas na een nieuwe import

### Uitrol 25-12-2026 (O-2026-12-25-01, obl-deploy)

- feat/obl-herstel naar main; `RESULT_REVISION` 1 -> 2, zodat een opgeslagen uitkomst van voor deze uitrol als verouderd wordt gemeld en eenmaal opnieuw berekend moet worden
- test.yml draait alleen nog op main en als poort in Build & Push
- feat/obl-ifc naar main; `RESULT_REVISION` 2 -> 3: het grondverlies (G-30) raakt de rekenkern, een uitkomst van voor deze stap wordt als verouderd gemeld
- Live: 0.2.0-build.34 (herstel, 09:23 UTC) en 0.2.0-build.35 (herstel + IFC-keten, 09:38 UTC); engine ifc-ruimtebalans b799f29. Verslag: %KBA_SHARED%/uitvoer/open-bouwlab/OBL-deploy-25-12/OBL-deploy-levering.md

### 🐛 Hersteld na review (O-2026-12-24-05): uitkomsten kunnen verschuiven

Bestaande projecten geven bij opnieuw berekenen andere getallen. Een opgeslagen uitkomst die niet meer bij de invoer hoort, krijgt een melding.

**ISSO 51**
- Factor c_z voor buurwoningen uit tabel 2.16, toeslag koudebruggen ΔU_TB, afkoeling bij opwarmtoeslag en onverwarmde ruimten volgens de norm; thermal-import neemt de juiste grensvlakken over. Voorbeeld portiekwoning: 5786 -> 5651 W (-2,3 %)

**ISSO 53**
- Infiltratie en ventilatie tellen niet meer op: de grootste van de twee telt. Kantoorruimte van 20 m² met natuurlijke toevoer: 1990 -> 1536 W

**ISSO 51: onverwarmde ruimten in het aansluitvermogen**
- Nieuwe projecten en imports uit Revit en IFC tellen het verlies via een garage of berging mee (formule 3.10). Bestaande projecten houden hun instelling; Vabi-import en vergelijken met Vabi blijven "Vabi-conform"

**ISSO 51: buurwoningen op gebouwniveau (uitkomsten wijzigen)**
- Het gebouwtotaal rekent met c_z uit tabel 2.15 (tussenwoning 0,50, hoek of twee-onder-een-kap 0,67, gestapeld 0,67); de vertrekken houden tabel 2.16. Het buurwoningverlies van het gebouw is daardoor lager dan de som van de vertrekken

**BENG (NTA 8800:2025+C1:2026)**
- Verwarming: afgifteverlies uit de temperatuurcorrecties van tabel 9.2, 9.3 en 9.4 (formule 9.12a). Nieuwe velden regeling en waterzijdig inregelen. De oude regelfactor telt niet meer mee
- Ventilatoren: praktijkfactor 0,9 (formule 11.132)
- Interne warmtewinst: formule 7.21 voor woningen, tabel 7.2 en 7.3 voor utiliteit
- Douche-WTW: aandeel per gebruiksfunctie (tabel 13.7) en correcties uit formule 13.51; nieuw veld aansluitwijze
- Gebouwautomatisering: alleen de factor 1,05 uit par. 5.5.8, alleen bij utiliteit; nieuw veld vermogen boven 290 kW. Een niet ingevulde energiemanagementklasse telt als D
- Stadswarmte: primaire factor 0,9 en CO2 uit tabel 5.3, opwekkingsrendement standaard 1,0 (was 0,9); TOjuli deelt het raam niet meer dubbel; energielabel heet "indicatief"
- Twee gecertificeerde woningen: BENG 2 16,2 -> 19,5 (certificaat 24,7) en 3,6 -> 7,4 (27,5)

**Rc-calculator**
- Samengestelde constructies (stijlen, kepers) volgens NTA 8800 formule C.4 en tabel C.1; U van vier HSB-catalogusopbouwen in de calculator 1,7 tot 2,4 % hoger. De vaste catalogus-U is gelijk gebleven
- Ankertoeslag gelijk in scherm, project, rapport en rekenkern; een eigen λ blijft bij opslaan bewaard; glasrand Ψ_g uit tabel L.1/L.2 met kozijnmateriaal
- Ventilatie-eis per persoon: logies 12 en zorg overig 6,5 dm³/s (Bbl tabel 4.121)

**Invoer en opslag**
- Een leeggemaakt veld telt niet meer als 0 (in de BENG-invoer blijft de vorige waarde staan); alle getalvelden accepteren een komma. Minimum- en maximumgrenzen op deze velden zijn vervallen
- Openen verdubbelt de constructiebibliotheek niet meer en hangt wanden niet meer aan een kozijn; `.ifcenergy` bewaart norm, ISSO 53- en BENG-invoer
- Het rapport wordt geweigerd zolang de uitkomst ouder is dan de invoer of dan de rekenregels van deze versie. Bestaande projecten: eenmaal opnieuw berekenen
- serde_json 1.0.157 (diep geneste JSON)

**Import en Revit-export**
- Vabi-import (desktop): vloeroppervlak uit de juiste celvlakken en alleen de gekozen variant. Voorbeeldproject: 71 van 106 ruimten stonden op 0 m², nu alle ruimten gevuld
- Uniec3-import: geen fout meer bij accenten in id's; forfaitaire q_v10 en bouwjaar komen mee; melding bij onbekende opwekker, tweede installatie of niet-actieve WTW
- Revit-export (pyRevit): plafonds en verdiepingsvloeren krijgen de ruimte aan de andere kant, λ stond 3,28 keer te hoog, ramen telden bij elke ruimte langs de wand, wanden met een andere U werden samengevoegd. Meldingen over aannames staan in het scherm en in `info.notes`. Nog niet in Revit gedraaid

**Ventilatie-eis buiten de woning (uitkomsten wijzigen)**
- De eis geldt per persoon (Bbl art. 4.122 lid 2, tabel 4.121); eerder rekende de balans zonder personen met 0,9 dm³/s per m²
- Zonder ingevulde personen telt een aanname in m² per persoon uit ISSO 53 tabel 4.11 (kantoor 20, onderwijs 8), per project aan te passen. Kantoor van 30 m²: 27 -> 13 dm³/s; met 4 personen 26
- Industrie, sport en winkel hebben geen aanname: daar toont de balans "personen ontbreekt"
- De ondergrens van 7 dm³/s vervalt bij deze functies (winkel met 1 persoon: 7 -> 4) en de overige gebruiksfunctie heeft geen eis meer. Celfunctie toegevoegd
- ISSO 53-vertrekken: het Bbl-minimum volgt dezelfde regels. De warmteverliesberekening zelf verandert niet

**WTW en vorstbeveiliging (uitkomsten wijzigen)**
- ISSO 51: bij onbekende vorstbeveiliging of toerenverlaging telt 75% van het WTW-rendement mee (bijlage C, p. 85); eerder altijd 100%. Twee praktijkprojecten: +4,7% en +10,9% aansluitvermogen
- ISSO 53: dan telt het rendement niet mee (par. 4.7.3, p. 51-53). De gekozen vorstbeveiliging bereikt nu ook de ISSO 53-berekening; via de API is `frostProtection` een type, geen getal. WTW zonder ingevuld rendement geeft geen aftrek meer
- Bij voorverwarming, enthalpiewisselaar of een opgegeven toevoertemperatuur verandert er niets. Bestaande projecten met WTW: vorstbeveiliging invullen
- ISSO 53-rapport vermeldt WTW, vorstbeveiliging en de aanname bij een enthalpiewisselaar
- Revit-export: vult geen toevoertemperatuur van 17,5 °C en geen voorverwarming meer in als die niet zijn opgegeven
- IFCX bewaart de vorstbeveiliging; het scherm waarschuwt als die onbekend is en het ISSO 51-rapport vermeldt hem

**Rapport (desktop)**
- Geen vastloper meer bij accenten of Griekse letters in een tabelcel; tekst na "<" blijft staan en `<br>` geeft een nieuwe regel
- Paginanummers in de inhoudsopgave kloppen, ook bij lange teksten
- Transparante logo's en grafieken komen op wit in plaats van zwart; een hoge voetafbeelding en de rapporttitel vallen niet meer over inhoud en logo
- Vertrektabel (ISSO 51) is na te rekenen: kolommen voor buren, infiltratie en meetellende ventilatie, met uitleg over de sommatie
- Tabellen gebruiken de meegegeven kolombreedten; lege colofonregels vervallen
- PDF kleiner: portiekwoning 2,41 -> 0,99 MB

**Pakketten**
- cargo audit 33 -> 3 kwetsbaarheden, npm audit frontend en mcp-server 0. MCP-server compileert weer (SDK 1.32, zod 4)
### 🐛 IFC-keten hersteld (OBL-3, O-2026-12-24-06)

- **Water en andere grenstypen uit IFCX**: een onbekende of niet-ondersteunde waarde geeft een fout in plaats van stil een standaardwaarde. Water werd als ander grenstype gerekend: testgeval 883,2 W via IFCX tegen 823,2 W direct, nu gelijk
- **Materialen uit IFC**: een onbekende NAA.K.T.-naam valt niet meer stil terug op een gelijkend materiaal; hij wordt gemeld en blokkeert de berekening tot er een materiaal is gekozen. **Bestaande projecten met zo'n materiaal blokkeren ook**
- **Ruimtefunctie uit het model** bij `/import/thermal` (dus ook de importwizard): toilet 18, badruimte 22, verkeersruimte 20, berging/techniek 15 °C (ISSO 51 tabel 2.11) in plaats van alles woonkamer 22 °C. Onbekend blijft woonkamer, nu met melding. De IFC-tab deed dit al
- **Projectwaarden bij de IFC-analyse**: maaiveld, vloer op maaiveldhoogte, noorden, Rc, U, ggl en rekenzones zijn in te vullen en gaan mee naar de analyse-service. Verwerkt de service ze niet, dan volgt een fout (502)
- **thermal-import**: optioneel `g_value` en `frame_fraction` op openingen, `function` en `function_source` op ruimten. Versie blijft 1.2
- **Strenge controle bij `/import/thermal`**: het document wordt getoetst aan het schema, inclusief verwijzingen tussen ruimten, vlakken en openingen. Fout = 422 met het JSON-pad (was 400 of een stille standaardwaarde: een onbekende buurruimte rekende als buitenlucht). Onbekende velden staan in de waarschuwingen. Het antwoord van de analyse-service krijgt dezelfde controle (502). Zie `docs/2026-12-24-schemacontrole-import.md`
- **Ontwerp-U uit het IFC naast de berekende U**: nieuw optioneel `design_u_value` en `design_u_source` op constructies. Wijkt de berekende U meer dan 10 % af, dan volgt een melding in de IFC-import, de importwizard en de checklist. De berekening blijft met de berekende U rekenen
- **Geen ontwerp-U-toets tussen twee verwarmde ruimten**: de melding geldt alleen voor vlakken naar buiten, grond, water of een onverwarmde ruimte
- **Ontwerptemperatuur uit het IFC**: nieuw optioneel `design_temperature_c` en `design_temperature_source` op ruimten. De waarde gaat voor de temperatuur die bij de ruimtefunctie hoort
- **Maaiveld ten opzichte van peil** in de projectwaarden van de IFC-analyse, in plaats van een hoogte in het IFC. **Vereist een analyse-service die `maaiveld_tov_peil_m` kent**; een oudere geeft een fout
- **NAA.K.T.-namen met een onbekend kenmerk**: hout, kunststof, metaal en glas vallen terug op een materiaal van de hoofdgroep, zichtbaar als aanname in de checklist. Minerale wol, voorgespannen beton, gevelsteen en bitumen krijgen ook een aanname, op de toepassing in de naam. Andere isolatie, beton en steenachtig blijven open, net als een naam die zichzelf tegenspreekt (`hout_.._dubbel_helder` is een ruit). `hout_hardhout`, `hout_iroko` en `hout_frake` zijn gekoppeld aan tropisch hardhout
- **Grondvloer rekende 0 W**: een grondvlak zonder equivalente U-waarde telde in ISSO 51 stil niet mee, ook na een Revit- of IFC-import. De kern bepaalt U_equiv en f_ig nu zelf (ISSO 51 formule 2.26 t/m 2.29). De omtrek van de woning is niet bekend, dus geldt de ondergrens B' = 2: het verlies valt daardoor eerder te hoog dan te laag uit. **Bestaande projecten met zo'n vloer krijgen een hoger vermogen**; opgegeven grondwaarden (Vabi) blijven gelden
- **Herleidbaar naar het model**: optioneel `ifc_global_id` op constructies en openingen; `/import/thermal` geeft per rekenelement de IFC-GlobalIds terug (`element_sources`) en het project bewaart ze

### 🔄 Gewijzigd

- **Rc-calculator: jaarlijkse vochtbalans rekent met vochtklassen** (NEN-EN-ISO 13788 bijlage A, O-2026-11-23-01). Binnenklimaat in drie modi: type ruimte (stelt een klasse voor), vochtklasse 1 t/m 5, of eigen binnenklimaat (θi + RV constant, het oude gedrag). Standaard: onbekend gebruik = klasse 3. De dampdruk binnen wordt per maand berekend als pi = pe + 1,10·Δp(θe) (Δp lineair van θe ≤ 0 °C naar 0 bij θe ≥ 20 °C), ook bij de keuze van het kritieke vlak. Tabel en rapport tonen pi en p_c (dampdruk op het condensatievlak), de klasse en de Δp-tabel; de Δp-waarden zijn nog te verifiëren tegen de normtekst. Glaser-diagram gelabeld als indicatief (ontwerpcondities θe = -10 °C). Gevolg: bij de standaardinstelling kan de jaarbalans nu condensatie tonen waar hij eerder altijd droog gaf (pi was het hele jaar 1168 Pa)
- **Rc-calculator: droogoordeel jaarbalans gecorrigeerd** (O-2026-11-23-01). 'Droogt uit' betekent nu: het opgehoopte vocht bereikt ergens in de gestabiliseerde jaarcyclus 0 (ISO 13788: condensaat verdampt volledig in de droogperiode). Eerder werd alleen december getoetst, die in het condensatieseizoen valt; constructies die in de zomer volledig uitdrogen kregen daardoor ten onrechte 'ophoping'. Gevolg: ook bij eigen binnenklimaat kan het oordeel van 'ophoping' naar 'droogt uit' gaan (nooit andersom)
- **Rc-calculator: jaarbalans alleen bij buitenlucht** (O-2026-11-23-01). De jaarlijkse vochtbalans (en daarmee max. ophoping, droogoordeel en schimmelrisico) wordt alleen doorgerekend voor constructies die aan buitenlucht grenzen (grenstype 'Buiten'). Voor binnenwanden, tussenvloeren, scheidingswanden, vloeren op grond en vloeren boven onverwarmde ruimten toont scherm en rapport 'Jaarlijkse vochtbalans niet van toepassing: geen buitenklimaat'. Nieuw veld 'Grenst aan' in de vochtbalans-kaart; het grenstype wordt overgenomen uit de bibliotheek (projectconstructies: van de bronconstructie) en opgeslagen. Onbekend grenstype = Buiten (oude gedrag). Ook de vergelijker (Rc vergelijken) volgt het grenstype
- **Trapontwerper v1.1** (zie `docs/2026-11-12-trapontwerper-v1.1.md`): looplijn en klimlijn gemeten vanaf de buitenkant van de boom (invoersleutel `looplijn.afstand_buitenkant_boom`, standaard 300; de oude sleutel `afstand_buitenzijde` geeft 422); toets klimlijn-zijkant en klimlijnband volgen dit. Standaardwaarden tredendikte 38 en voorhout 30 (plank 320); de standaardtrap heeft geen Wattjes-afwijking meer. Automatische verdrijfvakken kiezen eerst vakken zonder zichtbare overgang (kortere vakken, dichter bij de praktijk). Het scherm kan een invoer met vrije contour laden
- **Trapontwerper achter inloggen en entitlement `trap`** (patroon constructie): `/api/v1/trap/ontwerp` en `/trap/schema` geven 401 zonder login en 403 zonder de Authentik-groep `TRAP_ENTITLEMENT_GROUP` (default `openbouwlab-trap`); `TRAP_ENABLED=false` zet de module uit. `/me` meldt `trap`. Sidebar en `/trap` alleen met het recht; desktop zoals constructie uit. Lokaal: `scripts/trap-lokaal.ps1` met een localhost-proxy voor de Authentik-headers

### ✨ Nieuw

- **2D-detail: test d, dagkant uit een detailboek** (O-2026-12-23-14). Horizontale kozijnaansluiting (metselwerk, spouw, minerale wol, betonnen binnenblad, houten sluitstroken, MDF-dagkant, aluminium kozijn als blok met Uf 1,6, glas als paneel met Ug 0,7) als verificatiegeval `tests/verification/thermal2d_dagkant-h001/` met 1D-controle ver van het kozijn (0,2 %), ψ 0,064 W/(m·K) onder de forfaitaire 0,19 van NTA 8800 tabel I.1; fRsi 0,70 (Rsi 0,13) alleen ter informatie, niet aan het Bbl getoetst. Het scherm meldt omtrekstukken die maar deels een rand hebben (de rest rekent adiabatisch). Test e: Febelcem-fiche S01-08 (zijaansluiting raamkozijn, spouwmuur passief) als externe referentie: L2D -1,5 %, ψ 0,027 tegen 0,040, f 0,854 tegen 0,847, binnen de vooraf vastgelegde tolerantie van 0,015 W/(m·K); maten en raamvlak zijn aannames (`tests/verification/thermal2d_febelcem-s01-08/bron.md`). Help > Verificatie toont nu alle vier 2D-gevallen live met pass/fail uit dezelfde `expected.json` als de Rust- en vitest-tests, met soort (referentie of regressie), bron, licentienotitie en een samenvattingsregel (aantal, geslaagd, rekenkern); test d is een regressiegeval met vastgelegde waarden (ψ 0,0637, fRsi 0,698). Tekenvlak: zoomen met het muiswiel, pannen (middelste knop of Kiezen op leeg vlak), knoppen Passend en Naar koudste punt, koudste punt als markering met temperatuur, assen in mm; Voorbeeld: dagkant start op de kozijnzone. Eén bereken-actie: de lintknop werkt op het 2D-detail en deelt zijn status met de paginaknop. fRsi toont de gebruikte Rsi met een hint voor de schimmeltoets. Weergavepaneel (tandwiel) met lijndikte/kleur, kleurenschaal (koud-warm, viridis, grijs) en aan/uit voor kaart, isothermen, labels, koudste punt en assen; per gebruiker bewaard. Knop "Voorbeeld: dagkant" in het scherm, kaart onder Help > Verificatie; rechthoeken kunnen een eigen naam hebben. Zie `docs/2026-12-25-thermal2d-test-d-dagkant.md`
- **2D-detail (indicatief)** (`/detail-2d`, sidebargroep Rc-waarde, O-2026-12-23-14). Rechthoeken met materialen uit de database tekenen, randen (binnen, buiten, adiabatisch) aanklikken en de stationaire 2D-warmtestroom berekenen: ψ, fRsi, koudste punt, kleurenkaart met isothermen. Rekent lokaal in de browser (WASM), ook zonder server. Elke berekening wordt gecontroleerd met een verdubbeld raster. Indicatief, niet normatief gevalideerd (ISO 10211 niet in bezit)
- **Rekenkern `thermal2d-core`** (O-2026-12-23-14) met WASM-schil `thermal2d-wasm`; schema's `schemas/v1/thermal2d-*.schema.json`. Getoetst aan de Rc-calculator en aan twee openbaar gepubliceerde testgevallen (`tests/verification/thermal2d_*`), live na te rekenen onder Help > Verificatie. Na een wijziging in de Rust-bronnen: `cd frontend && npm run build:thermal2d` (een test bewaakt dit)
- **Melding catalogus-U** (O-2026-11-28-01). De constructiecatalogus houdt een vaste U-waarde die niet uit de lagen komt; bibliotheek, constructiekiezer, Rc-calculator (bij bewerken van een catalogusopbouw) en het warmteverliesrapport melden dat die U kan afwijken van de Rc-calculator. De bibliotheek toont bij een verschil ook de U uit de lagen; het rapport noemt per constructie de U waarmee de vertrekken rekenen als die afwijkt van de lagen-U. Rekenuitkomsten ongewijzigd
- **Rc-calculator: blok "Zomer / dynamisch"** (O-2026-11-28-01). Naast de Rc: faseverschuiving (u), demping f = |Y12|/U, |Y12| en κ1, berekend met de matrixmethode van NEN-EN-ISO 13786 (periode 24 h, zelfde Rsi/Rse en laagregels als de Rc). Label "indicatief, methode NEN-EN-ISO 13786 volgens openbare beschrijving (norm niet in bezit)"; het label is afgeleid en wordt pas "conform" als alle rekenregels normatief zijn en normatieve validatiegevallen groen. Onbekende c of ρ: "niet te berekenen: c ontbreekt voor <materiaal>"; stijlen/kepers niet meegenomen (gemeld). Ook in het Rc-rapport (sectie "Zomer / dynamisch (indicatief)" met Y11/Y22/κ2 en kernversie)
- **Materialendatabase: soortelijke warmte c met bron** (O-2026-11-28-01). 120 van 160 materialen krijgen c [J/(kg·K)] uit de materiaaltoets van 04-11-2026, met korte bronnaam en betrouwbaarheid (norm/fabrikant/literatuur/indicatief); ontbreekt c, dan null. λ en ρ ongewijzigd (correcties staan als voorstel op `feat/materialen-correctie-1104`)
- **Help > Verificatie: Rc-calculator dynamisch** (O-2026-11-28-01). Zeven openbare rekenvoorbeelden (Bendjemila 2026, Flores-Alés 2020, Edilclima, Fantozzi 2014, Cascone 2019, QuickField) en de c-waardencontrole staan in `tests/verification/rc-dynamisch_*` en worden live doorgerekend (verwacht/berekend/afwijking/tolerantie, bronlabel, kernversie); dezelfde bestanden voeden de vitest-tests

- **Trapontwerper headless volgens het assemblagecontract** (`trap contract`, MCP-tools `trap_contract` en `trap_contract_schema`, zie `docs/2026-11-15-trap-headless.md`) — invoer `kba-trap-headless/1` met projectverwijzing, bouwlaag en houtsoort; uitvoer contract-IFC (stabiele GUID's, RD/NAP, NL-SfB, NAA.K.T., sparingsvolume = trapgat), toetsverslag Bbl met `artikel_status` uit het normcorpus en een geannoteerde plattegrond (pdf). Zonder contract is de IFC-uitvoer ongewijzigd. Pdf-controleblad met maatvoering volgens tekenconventies (trapgat, positie t.o.v. ruwe wand/stramien via optioneel `referentie`, loopbreedte, aantrede op de looplijn, komma-decimalen) en een legenda die zegt wanneer looplijn en klimlijn samenvallen; toetsverslag vindt het Bbl ook in het opgeknipte corpus en meldt "gemengd" bij leden met verschillende status; uitvoer als set geschreven (alles of niets)
- **Trapontwerper** (`/trap`, sidebargroep Trap) — houten trap ontwerpen zonder agent: invoer (recht, kwartdraai links/rechts, halfdraai links/rechts, hoogte, armlengtes, breedte, optreden automatisch of vast, woon/andere functie, nieuwbouw/verbouw, looplijn en afronding, verdrijfvakken, boom-, trede- en stootbordmaten, welstuk, trappaal), plattegrond (treden met nummers, looplijn, klimlijn 300 uit de buitenkant van de boom, minimaal trapgat, hoofdmaten), 3D van het IFC met clearance aan/uit, tredenstaat, toetsing Bbl tabel 4.26 en Wattjes met bron-id per regel, disclaimer. Downloads: IFC met clearance (representatie en proxy 'Clearance' voor Revit) en IFC voor leverancier (zonder clearance); invoer opslaan en laden als JSON. Lokaal starten: `scripts/trap-lokaal.ps1`
- **API `POST /api/v1/trap/ontwerp`** (login + entitlement `trap`, rate-limit van de reken-routes) en `GET /api/v1/trap/schema`; Tauri-command `trap_ontwerp`. Ongeldige invoer of geen oplossing = 422 met leesbare `detail`
- **Trapontwerper rekenkern** (crate `trap-core`, CLI `trap ontwerp|uitvoer|schema`) — invoer-JSON (schema `crates/trap-core/schema/trap-invoer.schema.json`) naar IFC4 en toetsing met bron per regel: verdreven kwart- en halfdraaitrap (fuikmethode), bomen met uitslag en koude hoekverbinding, trappaal, clearance, Bbl tabel 4.26 en verbouw (melding); klimlijn met afgeronde hoek (`looplijn.straal`, zie `docs/2026-10-30-klimlijn-afronding.md`)

- **IFC-import op projectniveau** (`/project/ifc-import`, in de navigatie onder Project) — `/ifc-import` en `/ifc-reconstructie` sturen door. Bij overnemen kies je de bestemming: Warmteverlies, BENG of beide, elk met eigen status (compleet, onvolledig, te controleren) en de ontbrekende velden. BENG neemt alleen een compleet document over. De herkomst onthoudt de bestemmingen (`ifcImport.destinations`, `ifcImport.beng`); projecten met een eerdere import blijven gekoppeld en gelden als Warmteverlies
- **BENG-schil in de 3D-controle van de IFC-import** — schakelaar Warmteverlies / BENG-schil. Met het keuzevak "Ook BENG-schil" vraagt de analyse ook beng-import en het schilmodel van ifc-ruimtebalans (`uitvoer=thermal,beng`, respons `beng` + `beng_ifc`). Kleur uit het model, legenda per begrenzing en orientatie (met aantal en A_T), klik op een vlak toont gevel_id, zone, grenst_aan, orientatie, helling, A_T, constructie en herkomst; gevel_id's die niet in beng.json staan worden gemeld. Is de BENG-import 'te controleren', dan opent de viewer op de BENG-schil. Knop "BENG-geometrie overnemen" zet de geometrie in het project
- **Knop "Importeer BENG-geometrie (.beng.json)"** op de BENG-pagina (client voor `/import/beng`): compleet vervangt de BENG-geometrie (met bevestiging), onvolledig overschrijft niets en toont de ontbrekende paden
- **API `POST /api/v1/ifc/analyse` accepteert `uitvoer`** (`thermal`, `beng`) en geeft alleen die bekende waarden door aan de sidecar; anders 400 `invalid_uitvoer`
- **BENG-import v1** (`POST /api/v1/import/beng`, schema `schemas/v1/beng-import.schema.json`) — BENG-geometrie uit een externe bron (de IFC-route) direct naar `project.beng_geometry`. Antwoord `compleet` met geometrie of `onvolledig` met de ontbrekende Rc/U-paden; niets wordt stil ingevuld. Zie `docs/beng-import-v1-contract.md`
- **BENG-grenswaarden utiliteit** — alle gebruiksfuncties uit Bbl tabel 4.148A, bij meer functies gewogen naar gebruiksoppervlak (art. 4.149 lid 2); gebruiksfuncties per rekenzone in `beng_geometry.zones[].gebruiksfuncties`
- **BENG uit de IFC-route is 'te controleren'** — `/import/beng` antwoordt met `te_controleren: true` en een melding; de geometrie krijgt `bron`, en de BENG-uitkomst draagt dan `te_controleren` plus een rode banner op de BENG-pagina, tot de route geijkt is
- **Wand tegen grond** (`grenst_aan: "kelderwand_grond"`, f_ls 0,7); de Uniec-import gebruikt hem voor een kelderwand zonder buitenlucht-code
- **Melding bij gebruiksfuncties zonder BENG-eis** (industrie, overig) met hun aandeel, en bij een som van functie-oppervlakken die afwijkt van A_g
- **Uniec-import leest utiliteit** (`TGEB_UTILIT`) — gebruiksfuncties en A_g per rekenzone uit `UNIT-RZ-GF`; onbekende functiecodes geven een waarschuwing, geen gok
- **Belemmering: overstek, volledige en overige belemmering** (NTA 8800 §17.3.2 c/e/g, tabellen 17.8, 17.9, 17.13, 17.14), ook uit de Uniec-import (`BELEMTYPE_CO_EN_ZIJ`, `_VOLLEDIG`, `_OVERIG`)
- **Kozijnfractie per kozijnmerk** (`window_defs[].frame_fraction`, NTA 8800 §7.6.6.2); zonder waarde het forfait 0,25
- **Tabblad IFC-import** (`/ifc-import`, vervangt IFC-reconstructie bèta; `/ifc-reconstructie` stuurt door) — IFC uploaden (max 100 MB), samenvatting met modelcheck en QC-bevindingen, ruimtetabel met grensvlakken/openingen/constructies, per ruimte goedkeuren, overnemen via de bestaande thermal-import v1.2 (vervangen of annuleren bij een project met ruimten), daarna naar Vertrekken
- **API `POST /api/v1/ifc/analyse`** — geeft de upload door aan de IFC-analyse-sidecar (`IFC_ANALYSE_URL`, `IFC_ANALYSE_TIMEOUT_S`); 503 `analyse_unavailable` als die ontbreekt, 422/502/504 bij sidecar-fouten
- **Checklist "Nog in te vullen na IFC-import"** op Vertrekken en IFC-import: vlakken zonder U (tellen als 0 W/K), geschatte ruimtefuncties, gebruikte projectdefaults; live, met links
- **Ruimtefunctie uit de naam** bij IFC-import (toilet, gang, keuken, berging, …); niet herkend blijft woonkamer en wordt gemarkeerd
- **3D-controle in het tabblad IFC-import** — berekende vlakken (gekleurd per buur: buiten/grond/onverwarmd/verwarmde buur/water), openingen en het originele model (transparant, exact uitgelijnd via `geometry_origin` van de engine); ruimte in de tabel kiezen zoomt in, vlak aanklikken toont de rij; vlakken met QC-bevinding of zonder U rood
- **Melding "Berekening onvolledig"** in Resultaten zolang vlakken geen U-waarde hebben (niet weg te klikken)
- **Keuzelijst voor onbekende materialen** in de checklist, met engine-voorstel; nieuw materiaal **HPL-plaat (Trespa Meteon)**
- **Overnemen vervangt alleen de vertrekken**; projectgegevens, klimaat, instellingen en serverkoppeling blijven behouden
- **Herkomst van de IFC-import reist mee in het projectbestand** (`ifcImport`: bestandsnaam, engine en versie, datum, goedgekeurde ruimten en de volledige engine-uitvoer voor latere ventilatie/BENG-import)

- **Organisaties** (`ORGANISATIES_CONFIG`, voorbeeld `organisaties.example.json`) — een bron voor organisatie, naam, toegestane huisstijlen, standaardhuisstijl en CORS-origins. Lidmaatschap via de Authentik-groep `org-<id>` (`X-Authentik-Groups` of `groups` uit `users/me` bij Bearer). Meer dan een `org-*`-groep of een onbekende groep is een fout, geen gok. Ongeldig bestand = API start niet
- **Rapporten per organisatie en huisstijl** (`/report/generate` en `/constructie/rapport`) — `brand` in het rapport (constructie: `huisstijl`) is de gekozen huisstijl; leeg = standaard van de organisatie. De proxy zet de gevalideerde `brand` en `X-Original-Tenant: <organisatie-id>`. Fouten (403): `geen_organisatie`, `meerdere_organisaties`, `onbekende_organisatie`, `huisstijl_niet_toegestaan`; geen stille fallback. Een rapport dat geen JSON-object is geeft 400. Standaard-coverfoto: `REPORT_DEFAULT_COVER_DIR/<organisatie-id>.jpg`
- **Huisstijlkeuze in rapporten** — keuzelijst op de Rapport-pagina en bij het constructierapport, alleen zichtbaar bij meer dan een toegestane huisstijl; geldt voor alle rapporten in de sessie. Zonder organisatie een melding dat rapporten niet beschikbaar zijn
- **Organisatienaam als auteur/adviseur** in alle rapporten (warmteverlies, ISSO 53, Rc, U_w, ventilatie) in plaats van een vaste bedrijfsnaam; desktop zonder login: leeg
- **Documentatie organisaties** — `docs/2026-10-09-organisaties.md`: model, configuratiebestand, rapportstroom en een organisatie toevoegen
- **`GET /api/v1/me`** — nieuwe velden `organisatie` (`id`, `naam`, `huisstijlen`, `standaard_huisstijl`) en `organisatie_fout` (`code`, `detail`)

### 🐛 Bug fixes

- **Zonwinst met helling (BENG, NTA 8800 tabel 17.2)** — een raam of opaak vlak met een azimuth en een helling anders dan 90° kreeg `I_sol` van de verticale gevel. Nu tabel 17.2, lineair geïnterpoleerd over de hellingshoek (§17.2): een dak van 2° naar het zuiden rekent als (bijna) horizontaal, niet als zuidgevel. Gemeten op de ankers: Aalten BENG1 97,58 → 98,69 kWh/m² (certified 103,69), Gouda 64,31 → 64,52. De tabel staat nu in `nta8800-tables::climate::tilted` (PV gebruikt hem via het oude pad)
- **BENG-schil: kleur per geplaatste geometrie** — de lader nam de kleur van de eerste geometrie per element; het magenta belendingsdeel van een deels bedekte wand (kleurklasse `belending_deels`) verdween in het grijs. Nu een mesh per kleur en doorzicht; de legenda toont extra deelkleuren
- **Navigatie: "IFC" heet nu "IFC-export"** — het item onder Warmteverlies is de voorvertoning van de gegenereerde IFC4X3/IFCX van het project, geen import
- **A_ls zonder f_ls-weging** — de verliesoppervlakte telde grond en kruipruimte voor 1 mee; nu 0,7 (NTA 8800 §6.7.3), aangrenzende verwarmde ruimte 0. Raakt de BENG1-grens, niet de indicator
- **Lichte-bouwwijze-toeslag op de BENG1-grens** (Bbl art. 4.149 lid 4, +5 bij D_m ≤ 180) werd niet toegepast. Met f_ls samen zijn de Aalten- en Gouda-grenzen nu gelijk aan certified (123,39 en 96,40)
- **Woongebouw** (portiek, galerij, gestapeld) kreeg de grens van een grondgebonden woning; nu Bbl tabel 4.148A rij 1a
- **Vloer boven buitenlucht uit Uniec** viel op 'vloer op grond' en eiste een omtrek; nu buitenlucht, horizontaal. Geldt ook voor een gewone vloer met `BEGR_VLOER = VL_BTNL_ONDER`
- **beng-import weigert onbekende velden binnen `beng_geometry`** (bv. `frame_fractie`); voorheen werden ze stil genegeerd en rekende de import met defaults. `_`-sleutels gelden als commentaar
- **Uniec-gebruiksfunctiecode** matcht alleen nog op het begin van de naam na `GF_`, niet op een losse substring
- **Overstek met h/a < 0,0005** gaf na afronding h_o = 0 en liet de hele Uniec-import falen; nu genegeerd
- **beng-import: niet-UTF-8-body** gaf een platte-tekst-400; nu de JSON-fout `json_parse_error`
- **Meetconventie A_T vastgelegd** (NTA 8800 K.1.2/K.1.4, binnenwerkse afsnijvlakken, doorlopend over verdiepingsvloeren): `docs/2026-10-12-beng-meetconventie-a-t.md`
- **"Opgesteld door" in het colofon toonde het service-account** van de rapportproxy — de Reports API vult lege `adviseur_*`-velden met het profiel van de aanroeper, en dat is via de proxy het service-account. De proxy (`/report/generate` en `/constructie/rapport`) vult nu zelf `colofon.adviseur_naam` (weergavenaam, anders gebruikersnaam), `adviseur_bedrijf` (organisatienaam) en `adviseur_email` (e-mail van de gebruiker), alleen als de frontend ze leeg liet
- **Bearer-tokens (ak-*) kregen geen groepen** — de groepen uit `users/me` werden niet gelezen, waardoor ook de constructie-entitlement via Bearer nooit werkte

- **Materiaalkoppeling bij thermal-/IFC-import** — `Holz` en `cempanel` werden niet gekoppeld (laag telde als R = 0, U veel te hoog) en `glas` landde op Foamglas (glas als isolatie gerekend). Geldt ook voor de thermal-import-wizard
- **Herimport hergebruikte verouderde constructies** — `ensureProjectConstruction` matchte op naam alleen; nu ook op gelijke lagen (proef met een utiliteitsmodel: 45,0 → 24,3 kW na matcher-fix)

### 🗑️ Verwijderd

- **Tenant-claim en tenantlijsten** — `X-Authentik-Meta-Tenant`, `attributes.tenant`, inkomende `X-Original-Tenant` met `TENANT_OVERRIDE_ACCOUNTS`, `CORS_ORIGINS` en de `tenant.yaml`-lezer (`OPENAEC_TENANTS_ROOT`). Vervangen door het organisatiebestand
- **Nextcloud-opslag (online opslag)** — `/api/v1/cloud/*`, de `openaec-cloud`-dependency, `tenants.json` en de env-variabelen `TENANTS_CONFIG`, `DEFAULT_TENANT`, `NC_SERVICE_PASS_*`. Er was geen cloud-UI, dus er verdwijnen geen knoppen. Projecten blijven in de eigen database (per gebruiker) en zijn als `.ifcenergy` te downloaden en te openen
- **Oude IFC-importpaden** — het tabblad IFC-import is de enige ingang. Weg: `POST /api/v1/ifc/import` en de Python `ifc-tool` (incl. Docker-installatie, `IFC_TOOL_PATH`), de Tauri-commando `import_ifc` met sidecar, de client-side web-ifc-import in de Modeller (wandtype-review inbegrepen) en de IFC-reconstructie (bèta). De ribbon-knop "IFC importeren" in de Modeller opent het tabblad IFC-import; `/ifc-reconstructie` stuurt door

### 🧹 Refactor

- Overname-logica van de thermal-import-wizard gedeeld in `lib/applyThermalImport.ts` (wizard-gedrag ongewijzigd, met test)

## [0.2.0] — 2026-05-26

**Milestone: ISSO 51 feature-complete.** Deze release markeert de ISSO 51 warmteverliesberekening als voorlopig af. ISSO 53 (utiliteit) blijft in ontwikkeling.

### ✨ Nieuw

- **Constructie-chart toont oppervlakte** — m² per categorie naast W-waarde in scherm-chart én PDF-rapport (92f6a70)
- **Gebouwtotaal-metrics** — totaal ventilatiedebiet (incl. BBL-fallback) en schil-oppervlak getoond onder de gebouw-donut op /results en in PDF-totalentabel (f02dbb0)
- **WTW-suitability** — VentilationPanel grijst WTW-units uit waar nominale capaciteit < benodigd gebouw-q_v. Catalogus uitgebreid met `q_nominal_m3h` per unit (ef0d743)
- **Bron-kamer voor overstroom-ventilatie** — dropdown om q_v vanuit naburige kamer te halen i.p.v. buitenlucht (f84d885)
- **Ventilatie-debiet dual-unit** — q_v invoerbaar in dm³/s én m³/h, synchroon (b81cb04)
- **qv10 dual-input** — totaal (dm³/s) én BENG-spec (dm³/(s·m²)), automatische conversie (e92cbff)
- **Vabi importer (crate)** — nieuwe `vabi-importer` voor .vp → ProjectV2 conversie (4c1e6d0)

### 🐛 Bug fixes

- **Decimaal-jump in numerieke velden (nl-NL locale)** — type=number rejected '.' op Dutch keyboard, leverde "5.02" op bij typing "50.2". `Input` component nu intern type=text + inputMode=decimal met blur-commit, accepteert ',' én '.'. Dekt ~20 velden in Instellingen, Algemeen, Isso53Building, VentilationPanel, VentilationRow (1df06a2)
- **WTW rendement η door in θ_toevoer** — fix in isso51-core, rendement werkte niet correct door in toevoertemperatuur (67e87e5)
- **air_source_room_id** ontbrak in 3 Room-initializers in isso51-ifcx (ec92fe0)
- **Input right-padding** schaalt nu mee met lange unit-labels zoals "dm³/(s·m²)" (0c69257)

### 🧹 Refactor / UX

- **Norm-switch verplaatst** van Backstage (Bestand-menu) naar bovenaan WarmteverliesInstellingen — natuurlijke plek voor reken-keuze. Data-conversie + backup-flow ongewijzigd (5b539fa)
- **Breadcrumbs verwijderd** uit PageHeader en alle pagina's (Results, Instellingen, UwCalculator, Tojuli, RcCalculator) — title-bar was voldoende (a4f113d, a6e8092)

### 🔬 ISSO 53 (parallel spoor, niet feature-complete)

- Adjacent-room transmissie wrapper-schrap (Optie C) + s7 C1+C2 fix (654660c, 7eb4ff6)
- UnknownVabiCompat infiltratie — Vabi-gap dicht (9149b41)
- Ground f_ig auto-bereken (4.22/4.23) + z-factor wiring (ea6d3ea)
- Infiltration Unknown-pad (formule 4.31) + 2e Vabi-fixture (601440a)
- §4.6 embedded heating clause — Φ_T 50%→0% vs Vabi (0f4293a)
- A_u/A_g omdraai + Building.building_height — Vabi-match <2% (3551554)
- Ventilation formule 4.38 omkering (d03d98b)
- Norm-conformiteit regressie-tests WTW + infiltratie SystemD (659b658)
- NTA8800-cooling Vabi-cross-validatie scaffold (51dc6ae)

## [Unreleased] — 2026-10-08 (branch `feat/rapport-coverfoto`)

### ✨ Nieuw

- **Standaard-coverfoto per organisatie**: bevat een rapport geen voorbladafbeelding, dan vult de backend `cover.image` aan uit `REPORT_DEFAULT_COVER_DIR/<tenant>.{jpg,png}`. Daarmee werkt een huisstijl met een verplichte coverfoto ook zonder upload. Het beeld staat op de server, niet in de repo. Zonder bestand voor de tenant gaat het rapport ongewijzigd door.
- **Coverfoto in de constructiemodule**: optionele upload (PNG/JPEG, max 2 MB) bij de rapportknop, meegestuurd als `project.coverfoto`; geldt alleen voor dat rapport. `/constructie/rapport` accepteert daarvoor een body tot 4 MB.

### 🐛 Bug fixes

- **Afgekeurd rapport gaf alleen "report_service_error"**: een 4xx van de Reports API komt nu door met dezelfde status, `error: "report_rejected"` en de leesbare `detail`-tekst; 5xx en onbereikbaar blijven 502. De constructiemodule toonde de foutcode (`error`) in plaats van `detail`; dat gold ook voor invoerfouten (422).

## [Unreleased] — 2026-10-08 (branch `feat/constructie-unp`)

### ✨ Nieuw

- **Staal: reeks UNP** (UNP 80 - 400, data ArcelorMittal-verkoopprogramma 2018-05, kruisgecontroleerd met een tweede bron en nagerekend uit de afmetingen). U-specifieke toetsing: flens-c/t vanaf het lijf, afschuifoppervlak voor U-profielen, elastische buigweerstand (W_el,y), conservatieve M-V-reductie. Vaste waarschuwing dat wringing en kip niet zijn getoetst. Golden S2. Zie `docs/2026-10-08-constructie-unp.md`. UNP staat standaard uit in het scherm.

## [Unreleased] — 2026-10-07 (branch `feat/constructie-hout-trilling`)

### Nieuw

- **Hout: trillingstoets optioneel.** De toets staat standaard aan. Staat hij uit, dan worden f_1, w_1kN en v niet getoetst. Scherm en rapport tonen dan altijd een melding die de gebruiker niet kan wegklikken.
- **Hout: vloerlagen voor de dwarsstijfheid (EI)_T.** Vloerplaat, dekvloer, plafond en overige lagen tellen mee zonder samenwerking. Ze tellen niet mee in (EI)_L, en k_r rekent alleen met de vloerplaat. Het oude veld `vloerplaat` blijft werken.
- **Hout: dwarsverbinding midden in de overspanning.** De lastspreiding b_ef volgt uit EN 1995-1-1:2026 (9.19), met de status aanname.
- **Hout: melding bij geen advies** wanneer de toets w_1kN zonder lastspreiding beslist, met de kleinste bredere balk die wel voldoet.
- **Hout: f_1 <= 8 Hz** geeft 'niet getoetst - nader onderzoek' en blokkeert het advies zolang de trillingstoets aan staat. w_1kN en v worden dan ter informatie getoond.
- **Rapport-proxy:** een request zonder tenant-claim geeft nu een waarschuwing in de log. Voorheen viel de proxy stil terug op de tenant van het service-account.

## [Unreleased] — 2026-10-07 (branch `feat/constructie-hout`)

### Nieuw

- **Constructiemodule hout (rekenkern + API)**: balk of balklaag van gezaagd naaldhout C14-C30 (EC5 met NB). Toetsen: buiging en afschuiving, ook onder alleen permanente belasting; kip; doorbuiging met kruip; trilling van woningvloeren (eigenfrequentie, doorbuiging onder 1 kN met lastspreiding b_ef, snelheidsrespons). `POST /api/v1/constructie/hout`. De sterkteklassewaarden komen uit een secundaire bron en worden nog geverifieerd aan EN 338. Een aanname met UC > 1 blokkeert het advies nu altijd.

## [Unreleased] — 2026-10-07 (branch `feat/constructiemodule`)

### Beveiliging

- **Auth: geen header-pad meer bij Authorization of X-API-Key.** Een request met een Authorization-header die geen `Bearer ak-*` is, of met een `X-API-Key`, krijgt nu 401. Voorheen viel zo'n request door naar de `X-Authentik-*`-headers, en die kon de client zelf meesturen omdat Caddy forward_auth voor deze requests overslaat. Zie `docs/2026-07-02-forward-auth-trust-boundary.md`, aanvulling 2026-10-07.

### Nieuw

- **Constructiemodule, rekenkern (crate `constructie-core`)**: indicatieve voordimensionering van een stalen ligger (IPE/HEA, EC3) en een gewapende betonbalk (EC2), met belastingen en combinaties volgens EC0/EC1 en de Nederlandse NB's. Elke toets heeft een bronverwijzing en een status (voldoet, voldoet niet, niet getoetst met reden, aanname). Het advies is de lichtste of laagste kandidaat met alle UC <= 1,00; voor staal komt daar de laagste bouwhoogte bij. De rapport-JSON voor openaec-reports bevat altijd de vaste disclaimer. Hout volgt in deel 2. De staalprofieldata zijn voorlopig en staan in een los databestand.
- **Constructiemodule, API en schermen**: `POST /api/v1/constructie/{staal,beton,rapport}` en `GET .../schema/{naam}`, alleen voor accounts in de Authentik-groep uit `CONSTRUCTIE_ENTITLEMENT_GROUP` (module uit met `CONSTRUCTIE_ENABLED=false`). `/api/v1/me` heeft een nieuw veld `entitlements`. In de sidebar staat een groep Constructie met de schermen Staal en Beton, en Hout als 'volgt'.

## [Unreleased] — 2026-10-05

### 🐛 Bug fixes

- **Vloerverwarming: fk = 0 + systeemverlies volgens tabel 2.17 (ISSO 51:2023)** — constructies met ingebouwde verwarming tellen niet meer in de transmissie van het eigen vertrek; Φverlies = fvlw · ΦHL,i (form. 2.61) met beide kolommen van tabel 2.17 i.p.v. effectief 0,111. **Semantiekwijziging resultaat:** `total_heat_loss` en `basis_heat_loss` per vertrek bevatten het systeemverlies niet meer (§4.1, form. 4.23); dat staat alleen in `system_losses` en telt mee in `phi_hl_verdeler`/`connection_capacity` (form. 4.24/3.13). Projecten met vloerverwarming krijgen daardoor lagere vertrekvermogens. Zie `docs/2026-10-05-vloerverwarming-systeemverlies.md`.

## [Unreleased] — 2026-05-21

### 🐛 Bug fixes

- **NTA 8800 drukmodel integratie (C2.3)**: Norm-exacte massabalans (§11.2.1.5/§11.2.1.6) gewired in TO-juli rekenketen met conditionele inzet bij gebouwen binnen C2-scope (H < 15m, bekend bouwjaar) en veilige terugval op heuristiek buiten scope. Bevat forfaitaire `derive_building_height_m()` en `derive_building_leakage_type()` afleiders plus `h_path_lea` detectie-logica.

## [Unreleased] — branch `claude/laughing-kirch-752da4`

Eerste publieke release van Open Heatloss Studio (voorheen "ISSO 51 Warmteverliesberekening"). Deze build bundelt 9 hoofdwijzigingen — installer + format + UI + reports + IFC + MCP.

### ✨ Nieuw

#### Installer + distributie (PR 1)
- **Windows installer** (NSIS, per-user install, Nederlandse wizard, ~6 MB) — `Open Heatloss Studio_<versie>_x64-setup.exe`
- Installeert in `%LOCALAPPDATA%\Open Heatloss Studio\` zonder admin-rechten
- Start-menu shortcut + uninstaller (`uninstall.exe`)
- GitHub Actions CI workflow [`build-installer.yml`](.github/workflows/build-installer.yml) bouwt op `windows-latest`, upload als artifact
- Versie-sync: één bron-of-truth in `Cargo.toml` → `tauri.conf.json` + `frontend/package.json` via `tools/sync-version.ps1`
- Placeholder iconen ("I51" op ISSO-blauw, gegenereerd via `tools/make-placeholder-icon.ps1`)

#### Rebrand
- **"ISSO 51 Warmteverliesberekening" → "Open Heatloss Studio"** — productName, window title, NSIS wizard, app-binary, alle UI strings (NL + EN i18n)

#### Modeller architectuur (PR D)
- **Modeller is nu een read-only viewer** afgeleid van `project.rooms` (Vertrekken-tabel als single source of truth)
- `frontend/src/lib/deriveRoomGeometry.ts` — pure functie die polygonen berekent uit constructie-walls (`perimeter = Σ wall.area / height` + rectangle solve)
- `frontend/src/components/ribbon/RapportTab.tsx` + `IfcTab.tsx` — nieuwe ribbon tabs
- Frozen-banner overlay + ❄️ emoji in tab-label markeren modeller als WIP
- Read-only FloorCanvas (Konva) leest derived rooms; edit-handlers blijven gewireed voor latere editable iteratie

#### File format `.ifcenergy` (PR B Phase 1)
- **`.ifcenergy`** als nieuw default save-formaat — IFCX (IFC5 alpha) document met `isso51::envelope::v1` payload
- Bevat project + result + volledige modeller-snapshot (rooms, windows, doors, project_constructions, wall/floor/roof assignments, underlay)
- `frontend/src/lib/ifcenergy.ts` — builder, parser, format-detectie
- `frontend/src/lib/importExport.ts` → `openProjectFile()` dispatcher (auto-detect `ifcenergy` / `isso51-legacy` / `thermal-import`)
- Legacy `.isso51.json` blijft volledig leesbaar (importProject behouden)
- File input accepts: `.ifcenergy,.json,.isso51.json`
- **Native Windows save-dialog** (Verkenner) via `@tauri-apps/plugin-dialog` + `plugin-fs` in desktop-mode

#### IFC support (PR I)
- **IFC tab** met split-pane viewer (gespiegeld op Open Calc Studio's `IfcPreview`):
  - Links: **IFC4X3 STEP** — line-numbered, syntax-highlighted (#refs blauw, IFCENTITY-types groen, 'strings' bruin, .ENUMS. oranje)
  - Rechts: **IFCX (.ifcenergy) JSON** — collapsible tree, namespace-gekleurde badges
- Beide panels: copy + download knoppen, draggable splitter
- `frontend/src/lib/ifcStepGenerator.ts` — Rust-vrije IFC4X3 STEP generator (IfcProject + Site + Building + Spaces + IfcWalls/IfcSlabs/IfcRoofs met `Pset_isso51` per construction)
- IFCX namespace `isso51::modeller::*` voorbereid in `crates/isso51-ifcx/src/namespace.rs` (toekomst-proof voor PR B Phase 2)
- IFC4X3 + IFCX worden **live geregenereerd** uit project-state — geen save nodig

#### PDF rapport-engine (PR F)
- **Native Rust PDF generator** via `openaec-layout` crate (printpdf/lopdf-based) — submodule `libs/openaec-reports`
- **Liberation Sans** TTF fonts embedded (OFL 1.1 license)
- `src-tauri/src/reports/` — 6 modules (schema, fonts, brand, blocks, special_pages, generator) + 2 Tauri commands (`generate_report_pdf`, `generate_report_pdf_bytes`)
- **OHS brand tokens** + page callbacks; cover · colofon · TOC · backcover · paragraphs · spacers · tables · images · calculation blocks
- Tauri-mode rendert lokaal; web-mode behoudt de remote `/api/v1/report` proxy naar `report.open-aec.com`
- Smoke-test in `src-tauri/tests/reports_smoke.rs` valideert minimal ReportData → valid PDF (>1KB, %PDF magic, lopdf-parsable, ≥1 pagina)

#### CLI binary `gen_pdf`
- **Standalone PDF generator**: `gen_pdf <input.json> <output.pdf>`
- Accepteert raw Project, `.isso51.json` envelope, of `.ifcenergy` IFCX als input
- CI bouwt + smoke-test op `portiekwoning.json` fixture, upload als `gen-pdf-cli` artifact
- MCP server tool `generate_pdf` roept dit binary aan

#### MCP server (`mcp-server/`)
- **TypeScript Node.js Model Context Protocol server** voor Claude Desktop / Claude Code
- Tools: `calculate`, `calculate_file`, `generate_pdf`, `parse_ifcenergy`, `get_schema`, `list_constructions`
- Resources: `project://current`, `result://current`
- Pattern gespiegeld op `open-calc-studio/mcp-server`
- README met config-snippet voor MCP-clients

#### REST API documentatie (`api/README.md`)
- Endpoint-tabel public + authenticated
- Curl voorbeelden, lokaal draaien instructies
- Auth-flow (Authentik forward-auth) uitleg
- Foutmeldings-shape

### 🐛 Bug fixes

- **Calc fix**: `useMemo([])` cached web-backend silently in installed app → "Internal Server Error" bij Berekenen. Per-call Tauri detection in `createBackend()` lost dit op. Plus robuustere `isTauri()` check via `__TAURI_INTERNALS__` + legacy `__TAURI__` + user-agent fragment.
- **Memeleiland mismatch**: `.isso51.json` envelope bevatte geen modeller-geometrie → 2D/3D toonde stale rooms uit een vorig project (modellerStore persist in localStorage). Fix in `importProject()`: bij ontbrekende modeller-data, store wordt geleegd via `importModel([])`.
- **System losses water-boundary** (commit `664999f`, 2026-04-17): ISSO 51 §2.9.1 systeemverliezen voor embedded heating in water-grenzende vloeren werden niet meegenomen — relevant voor woonboot-projecten zoals Memeleiland Kavel 4 (+105 W aansluitvermogen vs vorige PDF's).
- **NSIS config**: `installMode: "perUser"` → `"currentUser"` (Tauri 2 schema), `shortcutName` key verwijderd (niet bestaand in NsisConfig — NSIS pakt automatisch productName).
- **Cargo target path**: `target/` zit in workspace-root, niet in `src-tauri/`. Cache + locate-step gecorrigeerd.
- **Tauri capabilities**: window operations (`show`/`hide`/`minimize`/`close`/`is-maximized`) waren impliciet in `core:default` maar werken niet zonder expliciete grants — uitgebreid in `src-tauri/capabilities/default.json` waardoor het window niet meer in 15×15 pixel modus blijft hangen.
- **Stale .exe in CI cache**: vorige build's `.exe` bleef in cargo-cache, alphabetisch eerste werd geüpload (oude productName). Cleanup-stap toegevoegd + sort-by-date in locate.
- **Tauri version mismatch**: `@tauri-apps/api` 2.11.0 incompatibel met Rust tauri 2.10.2; pinned. Plus `plugin-dialog` (2.6.0) en `plugin-fs` (2.4.5) gepind op exact de Rust crate-versies.

### ♻️ Refactor

- `useModellerStore.rooms/windows/doors` worden niet meer gerenderd in de viewer (modeller is derived) — store blijft bestaan voor `projectConstructions`, `wallConstructions`, `wallBoundaryTypes`, `underlay` (per-project bibliotheek + assignments).
- IfcTab ribbon: Importeer/Export knoppen verwijderd (overlap met IfcPreview-toolbars per panel).
- Modeller page: WIP placeholder → ReadOnlyModellerViewer (SVG) → uiteindelijk FloorCanvas met derived data (per gebruikersfeedback "wel FloorCanvas blijven gebruiken").

### 📚 Documentatie

- Top-level [`README.md`](README.md) met functionaliteit, architectuur, build instructies, roadmap.
- Design specs in [`docs/superpowers/specs/`](docs/superpowers/specs):
  - `2026-05-08-windows-installer-design.md`
  - `2026-05-09-ifcenergy-format-design.md`
  - `2026-05-09-rust-report-integration-design.md`
- Plan documenten in [`docs/superpowers/plans/`](docs/superpowers/plans):
  - `2026-05-08-windows-installer-pr1.md`
  - `2026-05-09-rust-report-integration-plan.md`
- [`docs/building-installer.md`](docs/building-installer.md) — hoe de Windows installer te bouwen / triggeren via CI

### 🔧 Tooling

- `tools/sync-version.ps1` — synchroniseert `Cargo.toml` workspace versie naar `tauri.conf.json` + `frontend/package.json`.
- `tools/make-placeholder-icon.ps1` — genereert 1024×1024 placeholder PNG via .NET System.Drawing.
- `crates/isso51-core/examples/calc_from_file.rs` — debug-CLI: project JSON → result JSON met per-room tabel.

### ⚠️ Bekende issues

- **Modeller is read-only** — geen 2D/3D drawing tools meer. Tekenen + IFC-import-naar-modeller komen terug in een latere PR (`claude/modeller-2d3d-viewer` branch).
- **PDF charts ontbreken** — Diagrammen-sectie staat niet in de huidige `gen_pdf` ReportData builder. Visuele charts (warmteverliezen per vertrek, donut, verlies per constructietype) worden in een latere release toegevoegd.
- **IFC-import via sidecar** schrijft naar `useModellerStore.rooms`, niet naar `project.rooms` — IFC-imported rooms verschijnen daardoor (nog) niet in de read-only viewer. Workaround: gebruik IFC tab JSON-tree om geïmporteerde data te inspecteren.
- **SmartScreen waarschuwing** bij installer-download — niet code-signed. Klik "Meer info" → "Toch uitvoeren". Code-signing volgt zodra Authenticode-certificaat beschikbaar is.
- **Sidecar `ifc-tool-x86_64-pc-windows-msvc.exe`** is 0 bytes in repo (placeholder) — IFC import via Tauri werkt pas na lokaal bouwen via `tools/ifc-tool/` (Python + PyInstaller).

### 📦 Distributie

- Branch: `claude/laughing-kirch-752da4`
- 43 commits sinds `master`
- Installer artifact: `windows-installer` (downloadbaar via Actions UI of `gh run download`)
- gen_pdf CLI artifact: `gen-pdf-cli` (Windows binary + smoke PDF)

### 🔗 Referenties

- [Open Calc Studio](https://github.com/OpenAEC-Foundation/open-calc-studio) — patroon voor IfcPreview, ribbon, MCP server
- [openaec-reports](https://github.com/OpenAEC-Foundation/openaec-reports) — PDF rendering submodule
- [IFC5 alpha spec](https://github.com/buildingSMART/IFC5-development) — IFCX format basis
