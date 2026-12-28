/**
 * Help — sectie "Formules".
 *
 * Per rekenonderdeel de hoofdformule + symboolverklaring + norm-referentie.
 * Bron: doc-comments in `crates/isso51-core/src/calc/*.rs` en
 * `docs/2026-05-12-isso51-norm-conformiteit-audit.md`. Formules in
 * unicode/subscript-notatie, consistent met de rest van de app.
 */
import { Card } from "../../components/ui/Card";
import { FormulaBlock, SymbolList } from "./primitives";

export function HelpFormules() {
  return (
    <div className="flex flex-col gap-4">
      <Card title="Transmissie (Φ_T)">
        <FormulaBlock
          formula="Φ_T = (H_T,ie + H_T,ia + H_T,io + H_T,ib + H_T,ig) × (θ_i − θ_e)"
          reference="ISSO 51:2023 §2.5.1–§2.5.5, Formule 4.2"
        />
        <p className="mb-2 text-sm text-on-surface-secondary">
          De specifieke warmteverliescoëfficiënt H_T wordt per begrenzingstype
          opgebouwd:
        </p>
        <FormulaBlock
          formula="H_T,ie = Σ (A_k × f_k × (U_k + ΔU_TB))"
          reference="Naar buitenlucht — Formule 4.3a. ΔU_TB = forfaitaire thermische-brugtoeslag (default 0,10 W/(m²·K), per element aanpasbaar)."
        />
        <FormulaBlock
          formula="H_T,ia = Σ (A_k × U_k × f_ia,k)   met   f_ia = (θ_i − θ_a) / (θ_i − θ_e)"
          reference="Naar aangrenzende vertrekken — §2.5.3, Formule 2.17/4.6. Voor plafonds/vloeren met Δθ₁/Δθ₂-stratificatiecorrectie uit Tabel 2.12."
        />
        <FormulaBlock
          formula="H_T,io = Σ (A_k × U_k × f_k)"
          reference="Naar onverwarmde ruimtes — Formule 4.10. b-factor f_k default 0,5 als geen expliciete temperatuurfactor is gezet."
        />
        <FormulaBlock
          formula="H_T,ib = c_z × Σ (A_k × U_k × f_b)   met   f_b = (θ_i − θ_b) / (θ_i − θ_e)"
          reference="Naar buurpanden — Formules 4.14–4.17. θ_b = 17 °C woonfunctie / 14 °C overig (erratum 2023); plafond/vloer met Δθ₁/Δθ₂-correctie."
        />
        <FormulaBlock
          formula="H_T,ig = 1,45 × G_w × Σ (A_k × f_g2 × U_e,k)"
          reference="Naar de grond — Formule 4.18. G_w = grondwaterfactor, U_e = equivalente U-waarde, f_g2 = temperatuur-reductiefactor."
        />
        <FormulaBlock
          formula="H_T,iw = Σ (A_k × U_k × f_w)   met   f_w = (θ_i − θ_w) / (θ_i − θ_e)"
          reference="Naar open water — GEEN norm-formule (woonboot-extensie). Watertemperatuur θ_w is een engineering-aanname, default 5 °C. Zie sectie Afwijkingen."
        />
        <SymbolList
          symbols={[
            ["A_k", "oppervlak van constructie-element k [m²]"],
            ["U_k", "warmtedoorgangscoëfficiënt [W/(m²·K)]"],
            ["f_k, f_ia, f_b", "temperatuur-/reductiefactoren [-]"],
            ["θ_i / θ_e", "ontwerp-binnen-/buitentemperatuur [°C]"],
            ["θ_a / θ_b / θ_w", "temperatuur aangrenzend vertrek / buurpand / water [°C]"],
            ["c_z", "zekerheidsfactor buurverlies [-]"],
            ["Δθ₁ / Δθ₂", "stratificatiecorrecties plafond/vloer, Tabel 2.12 (erratum 2023)"],
          ]}
        />
      </Card>

      <Card title="Ventilatie (Φ_v)">
        <FormulaBlock
          formula="H_v = 1,2 × q_v × f_v        Φ_v = H_v × (θ_i − θ_e)"
          reference="ISSO 51:2023 §2.5.7, §4.2.2 — erratum Formule 4.3. Factor 1,2 = ρ·c_p in W·s/(dm³·K), q_v in dm³/s."
        />
        <FormulaBlock
          formula="f_v = ((θ_i + Δθ_v) − θ_t) / (θ_i − θ_e)"
          reference="Erratum Formule 4.6a (buitenlucht-toevoer). Voor lucht uit een aangrenzend vertrek geldt 4.6b met θ_a in plaats van θ_t."
        />
        <FormulaBlock
          formula="H_v = 1,2 × ((a × q_v × f_v1) + (1 − a) × q_v × f_v2)"
          reference="Erratum Formule 4.7 (gemengde toevoer: fractie a buitenlucht, rest binnenlucht)."
        />
        <SymbolList
          symbols={[
            ["q_v", "ventilatievolumestroom [dm³/s]"],
            ["θ_t", "toevoerluchttemperatuur [°C] — bij WTW uit rendement en vorstbeveiliging (bijlage C); zonder rendement tabel 2.14"],
            ["Δθ_v", "verwarmingssysteem-correctie uit Tabel 2.12 [K]"],
            ["a", "fractie buitenlucht [0–1]"],
          ]}
        />
      </Card>

      <Card title="Infiltratie (Φ_i)">
        <FormulaBlock
          formula="H_i = 1,2 × q_i        Φ_i = z_i × H_i × (θ_i − θ_e)"
          reference="ISSO 51:2023 §2.5.6, §4.2.1 — erratum Formules E.5 en 4.1. z_i = 1,0 (z-tabellen vervallen in het erratum)."
        />
        <p className="mb-2 text-sm text-on-surface-secondary">
          De norm-conforme keten voor q_i (f_inf-keten) op gebouwniveau:
        </p>
        <FormulaBlock
          formula="qv₁₀ = q_i,spec(klasse) × f_type × f_y × A_g        q_i = qv₁₀ × (Δp_design / 10)^n_lea × f_inf"
          reference="ISSO 51:2023 Tabel 2.8 + NTA 8800 Tabel 11.13/11.14 + NEN 8088-1 Tabel 10, met power-law-conversie van referentiedruk 10 Pa naar ontwerpdruk."
        />
        <SymbolList
          symbols={[
            ["q_i,spec", "specifieke infiltratie per m² A_g uit Tabel 2.8 [dm³/(s·m²)]"],
            ["f_type", "uitvoeringsvariant-correctie, NTA 8800 Tabel 11.14 (1,0 / 1,2 / 1,4)"],
            ["f_y", "bouwjaarcorrectie, NTA 8800 Tabel 11.13 (0,7–3,0)"],
            ["Δp_design", "ontwerp-drukverschil [Pa] — Vabi-compatibel: 3,14 Pa; NTA 8800-strikt: 10 Pa"],
            ["n_lea", "power-law-exponent, default 0,67"],
            ["f_inf", "ventilatiesysteem-correctie, NEN 8088-1 Tabel 10 (1,10 voor systeem D)"],
          ]}
        />
        <p className="text-sm text-on-surface-secondary">
          Bij een gemeten qv₁₀ (blower-door) wordt de tabel-keten overgeslagen
          en alleen de power-law-conversie + f_inf toegepast. Het
          gebouwresultaat wordt naar vertrekken verdeeld naar rato van het
          gebruiksoppervlak.
        </p>
      </Card>

      <Card title="Opwarmtoeslag (Φ_hu)">
        <FormulaBlock
          formula="Φ_hu = P × A_g"
          reference="ISSO 51:2023 §2.5.8 (Formule 2.45) + §4.3 (Formule 4.15). P [W/m²] uit Tabel 2.10 op basis van afkoeling en gebouwzwaarte."
        />
        <SymbolList
          symbols={[
            ["P", "opwarmvermogen per m² uit Tabel 2.10 [W/m²]"],
            ["A_g", "gebruiksoppervlak van het vertrek [m²]"],
          ]}
        />
        <p className="text-sm text-on-surface-secondary">
          Afkoeling na 8 uur nachtverlaging: 2 K voor nieuwbouw (na 2015), 1 K
          bij Ū ≤ 0,50 W/(m²·K) (Afb. 2.6). Geen nachtverlaging, een
          zelflerende regeling (§4.3.2) of vloerverwarming in álle vertrekken
          → Φ_hu = 0. Bestaande bouw (Afb. 2.7) valt buiten de huidige scope
          en geeft een expliciete foutmelding in plaats van een gegokte
          waarde.
        </p>
      </Card>

      <Card title="Sommatie per vertrek en gebouw">
        <FormulaBlock
          formula="Φ_extra = √(Φ_vent² + Φ_T,iaBE² + Φ_hu²)        Φ_HL,i = Φ_basis + Φ_extra"
          reference="ISSO 51:2023 erratum Formule 3.11 + §4.5.3 — niet-simultane verliezen worden kwadratisch gesommeerd, niet lineair opgeteld."
        />
        <SymbolList
          symbols={[
            ["Φ_basis", "altijd optredende verliezen: Φ_T,ie + Φ_T,io + Φ_T,ig + Φ_i (+ systeemverliezen in de verdeler-tak)"],
            ["Φ_vent", "ventilatieverlies-component [W]"],
            ["Φ_T,iaBE", "transmissie naar buurpanden [W]"],
            ["Φ_hu", "opwarmtoeslag [W]"],
          ]}
        />
        <p className="text-sm text-on-surface-secondary">
          Op gebouwniveau geldt voor Φ_vent: bij natuurlijke toevoer (systeem
          A/C) <code className="font-mono">Φ_vent = ΣΦ_v − ΣΦ_i</code>{" "}
          (Formule 3.3, infiltratie is deel van de toevoerlucht); bij
          mechanische toevoer (systeem B/D/E){" "}
          <code className="font-mono">Φ_vent = ΣΦ_v</code> (Formule 3.4). Het
          aansluitvermogen volgt §3.5.3: Φ_HL,build (Formule 3.12, schil) en
          Φ_HL,verdeler (Formule 3.13, inclusief systeemverliezen).
        </p>
      </Card>

      <Card title="Systeemverliezen ingebedde verwarming (Φ_verlies)">
        <FormulaBlock
          formula="Φ_verlies = f × Φ_HL,i"
          reference="ISSO 51:2023 §2.9 — Tabel 2.17 (vloerverwarming), Tabel 2.18 erratum (wandverwarming), §2.9.1 erratum (plafondverwarming)."
        />
        <p className="text-sm text-on-surface-secondary">
          Fractie f staffelt op de R_c van de constructie achter het
          verwarmingsvlak: 0,85 / 0,40 / 0,25 / 0,15 / 0,10 voor vloer- en
          wandverwarming (R_c ≤ 0,35 t/m &gt; 3,0 m²·K/W); plafondverwarming
          0,50, of 0,20 bij R_c ≥ 3,0. De circulaire afhankelijkheid
          (Φ_verlies hangt af van Φ_HL die Φ_verlies bevat) is algebraïsch
          opgelost: Φ_HL = (Φ_basis + Φ_extra) / (1 − f).
        </p>
      </Card>

      <Card title="2D-detail: ψ en fRsi (indicatief)">
        <FormulaBlock
          formula="ψ = L2D − Σ(U_i × l_i)     fRsi = (T_si,min − T_e) / (T_i − T_e)"
          reference="Indicatief, niet normatief gevalideerd (ISO 10211 niet in bezit). Zie Verificatie voor de testgevallen."
        />
        <SymbolList
          symbols={[
            ["L2D", "warmtestroom door het detail per meter diepte en per graad temperatuurverschil [W/(m·K)]"],
            ["U_i, l_i", "U-waarde en referentielengte van de ongestoorde delen; door de gebruiker gekozen"],
            ["T_si,min", "laagste oppervlaktetemperatuur op de binnenranden, inclusief hoekpunten"],
          ]}
        />
        <ul className="list-disc space-y-1 pl-5 text-sm text-on-surface-secondary">
          <li>
            Methode: stationaire warmtegeleiding met eindige volumes op een rechthoekig raster dat
            fijner wordt bij materiaalgrenzen. Elke berekening wordt herhaald met een in beide
            richtingen verdubbeld raster; het verschil staat bij het resultaat.
          </li>
          <li>
            Aannames: rechthoekige vormen, constante λ (droge waarde uit de materialendatabase, tenzij
            zelf ingevuld), geen luchtstroming en geen vocht. Een spouw met vaste Rd is een vaste stof
            met λ = d/Rd over de kleinste maat; dat klopt alleen voor warmtestroom dwars op de spouw.
          </li>
          <li>
            Snij het detail ver genoeg van de koudebrug af: verleng de benen tot ψ niet meer
            verandert. De snedevlakken zijn adiabatisch.
          </li>
          <li>
            fRsi hoort bij de ingevulde Rsi. Voor ψ en voor een schimmeltoets gelden meestal
            verschillende waarden; reken ze apart.
          </li>
          <li>
            Niet mogelijk: puntvormige koudebruggen (3D), grond, meer dan twee temperaturen, schuine of
            ronde vormen.
          </li>
        </ul>
      </Card>

      <Card title="3D-detail: χ en fRsi (indicatief)">
        <FormulaBlock
          formula="χ = L3D − Σ(U_i × A_i) − Σ(ψ_j × l_j)     fRsi = (T_si,min − T_e) / (T_i − T_e)"
          reference="NTA 8800:2025+C1:2026 par. 8.2.4.2 formule 8.29 (ontleend aan NEN-EN-ISO 10211:2017 par. 9.2). Indicatief, niet normatief gevalideerd (ISO 10211 niet in bezit). Zie Verificatie voor de testgevallen."
        />
        <SymbolList
          symbols={[
            ["L3D", "warmtestroom door het detail van binnen naar buiten per graad temperatuurverschil [W/K]"],
            ["U_i, A_i", "U-waarde en oppervlakte van de ongestoorde vlakke delen, inclusief de plek van de puntkoudebrug; door de gebruiker gekozen"],
            ["ψ_j, l_j", "lineaire warmtedoorgangscoëfficiënt en lengte van de lijnvormige koudebruggen in het detail; ψ kan met de 2D-kern op een doorsnede van hetzelfde detail bepaald worden"],
            ["T_si,min", "laagste oppervlaktetemperatuur op de binnenranden, inclusief hoek- en ribpunten"],
          ]}
        />
        <ul className="list-disc space-y-1 pl-5 text-sm text-on-surface-secondary">
          <li>
            Methode: stationaire warmtegeleiding met eindige volumes op een rechthoekig rooster met variabele celmaat
            (fijn bij materiaalgrenzen), zoals de 2D-module maar in drie richtingen. Blokken: later gelegd ligt bovenop;
            λ = 0 is een uitsparing. Randen zijn rechthoeken op assenvlakken met een omgeving en Rs; omtrek zonder rand is
            adiabatisch (snedevlak). Meer dan twee omgevingen kan; L3D en χ worden dan niet bepaald.
          </li>
          <li>
            Rs: NTA 8800:2025+C1:2026 tabel C.2 geeft Rsi 0,13 (horizontaal), 0,10 (omhoog), 0,17 (omlaag) en Rse 0,04.
            De voorbeelden gebruiken die waarden; voor een schimmeltoets geldt meestal een andere Rsi.
          </li>
          <li>
            Puntkoudebruggen tellen in NTA 8800 par. 8.2.4.1 alleen mee als ze regelmatig voorkomen (ten minste eenmaal
            per 20 m²) bij een constructie met Rc ≥ 3,5 m²·K/W en een doorsnede boven tabel 8.5 (beton 0,040 m², rvs
            0,006 m², staal 0,002 m², aluminium 0,0006 m²); incidentele en kleinere doorbrekingen krijgen χ = 0. Het
            voorbeeld "anker door isolatie" (staal 20 × 20 mm = 0,0004 m²) valt daar met de standaardmaten onder; deze
            module rekent elke opgegeven doorbreking door en laat de keuze of hij meetelt aan de gebruiker.
          </li>
          <li>
            De f-toets vergelijkt fRsi met de waarde van Bbl artikel 4.119 / tabel 4.117 (woonfunctie 0,65; de meeste
            andere functies 0,5; overige gebruiksfunctie en bouwwerk geen gebouw zijnde geen eis). Dat artikel geldt
            voor scheidingsconstructies waarvoor een warmteweerstandseis geldt (artikel 4.152), aan de zijde van een
            verblijfsgebied, en eist bepaling volgens NEN 2778; die bepalingsmethode is hier niet getoetst. Voor een
            schimmel- of condensatietoets geldt meestal een hogere Rsi (bijvoorbeeld 0,25) en komt fRsi lager uit.
          </li>
          <li>
            Rekentijd en geheugen groeien met het aantal cellen: gemeten ca. 2,4 s en 100 MB per miljoen cellen in de
            browser. Het scherm schat het aantal cellen vooraf; boven 4 miljoen weigert de kern. Elke berekening kan
            worden herhaald met een in drie richtingen verdubbeld rooster; het verschil staat bij het resultaat.
          </li>
          <li>
            3D-beeld: de kleurschaal loopt standaard over het hele detail (laagste tot hoogste temperatuur van cellen en
            oppervlak); na een berekening en bij "Beeld van binnen" over alleen het binnenoppervlak (van de laagste tot
            de hoogste binnenoppervlaktetemperatuur), zodat de verschillen daar zichtbaar worden; of over eigen grenzen,
            bijvoorbeeld om twee varianten op dezelfde schaal te vergelijken. De legenda noemt altijd de modus en de
            werkelijke grenzen; temperaturen buiten de grenzen krijgen de eindkleur. Standaardschaal is viridis
            (oplopende helderheid: leesbaar bij kleurenblindheid en in een zwart-witafdruk). Het koudste punt binnen
            staat met zijn temperatuur in het beeld; ligt het achter het snijvlak, dan wordt het gedempt getoond met die
            melding. Het rapport krijgt hetzelfde beeld met label en legenda.
          </li>
          <li>Niet mogelijk: grond, schuine of ronde vormen, luchtstroming, vocht, dynamisch gedrag.</li>
        </ul>
      </Card>

      <Card title="3D-detail uit IFC: L3D en fRsi uit een model (indicatief)">
        <FormulaBlock
          formula="L3D = Φ / (T_i − T_e)     fRsi = (T_si,min − T_e) / (T_i − T_e)     ψ = L2D − Σ U·l (2D-snede)"
          reference="Zelfde 3D-kern als het 3D-detail en dezelfde 2D-kern als het 2D-detail; geometrie uit het IFC-model. Snijvlakken volgens NTA 8800:2025+C1:2026 par. 8.6.2.2.2 (1 m), Rs uit bijlage C tabel C.2, luchtholten volgens bijlage F tabel F.1. Indicatief, niet normatief gevalideerd (ISO 10211 niet in bezit)."
        />
        <ul className="list-disc space-y-1 pl-5 text-sm text-on-surface-secondary">
          <li>
            Werkwijze: open een IFC-bestand (blijft in de browser, niets wordt verstuurd), klik in het model op het punt van de
            koudebrug of typ de coördinaten, kies de kubusmaat (standaard 2 m: snijvlakken op 1 m). De elementen in de kubus
            worden uit hun driehoeken op een rechthoekig rooster gezet (lijnen op de omhullende van elk element, op elke
            laaggrens en op de haakse vlakken van elementen met weinig vlakken in de kubus, zoals de sprong van een L-vormige
            vloer; daartussen het gewone raster), lagen komen uit IfcMaterialLayerSetUsage, materialen uit de
            materialendatabase (stellige koppeling automatisch, anders kiest u; de keuze wordt per IFC-naam bewaard).
          </li>
          <li>
            Lucht: elk samenhangend luchtgebied is binnen (in een IfcSpace), buiten (raakt de kubusrand) of ingesloten.
            Ingesloten lucht tot de kierdrempel (standaard 5 mm, instelbaar) wordt met het buurmateriaal gesloten en gemeld;
            grotere holten krijgen een equivalente λ uit tabel F.1 (dikte en breedte van de holte) en worden gemeld; lucht
            die zowel binnen als buiten raakt (een gat) blokkeert. De randen volgen daaruit vanzelf, in zes klassen
            (binnen wand/vloer/plafond, buiten wand/boven/onder) met Rs uit tabel C.2; per klasse te overschrijven of
            adiabatisch te zetten. De snijvlakken van de kubus zijn adiabatisch; onder 1 m vanaf het punt waarschuwt het scherm.
          </li>
          <li>
            Bevindingen staan in een lijst met klik-naar-plaats. Blokkerend (geen berekening tot u het oplost): schuin vlak
            (versie 1 rekent alleen haakse vlakken; laat het element weg of verplaats de kubus), open mesh, onbekend
            materiaal, gat met luchtpad, geen binnen- of buitenlucht in de kubus. Waarschuwing: overlap van elementen boven
            1 % (het kleinste element wint), volume dat meer dan 2 % van IfcQuantityVolume afwijkt, laagdikten die meer dan
            3 mm van de meshdikte afwijken. Info: gesloten kier, holte met λ-eq, afgeleide laagrichting (zonder usage:
            eerste laag aan de kant het verst van de ruimte; omdraaien kan), weggelaten element, raam of deur in de kubus.
            Zonder IfcQuantityVolume wordt het volume tegen de laagdikten en de celvulling getoetst; wat niet te controleren
            is, staat als controle-opmerking bij het element.
          </li>
          <li>
            Ramen en deuren rekenen in versie 1 niet mee: een sponning met raam of deur wordt aan de dagkant adiabatisch
            afgesloten en gemeld. Het resultaat is dan geen ψ of χ van de kozijnaansluiting. L3D is de warmtestroom door de
            hele uitsnede per kelvin; een χ of ψ volgt pas na aftrek van de ongestoorde delen, zoals bij het 3D-detail.
          </li>
          <li>
            2D-snede uit hetzelfde rooster: kies een snijvlak loodrecht op x, y of z (standaard door het gekozen punt), en de
            plak van een cel dik gaat met dezelfde materialen, randklassen en Rs naar de 2D-kern (ψ = L2D − Σ U·l met de
            opgegeven 1D-delen; zonder delen alleen L2D). De zijden loodrecht op de snede zijn adiabatisch. De verfijning
            (standaard 2) splitst elke cel van de plak; dat is precies de verdubbelingscontrole van het 2D-detail en kost
            weinig. Rood is binnenrand, blauw buitenrand; het snijvlak staat als blauw vlak in het 3D-beeld. Randvlakken
            loodrecht op de snede (binnen- of buitenlucht boven of onder de plak) vallen in 2D weg als adiabatisch; de
            snede telt ze en waarschuwt, want L2D is daar dan niet representatief.
          </li>
          <li>
            Niets wordt stil overgeslagen: een bouwdeel met een Representation waarvoor web-ifc geen mesh geeft, en een
            element in de kubus waarbij web-ifc een geometriefout meldt (bijvoorbeeld een mislukte opening), blokkeren met
            naam totdat u het herstelt of weglaat; een element zonder Representation en zonder onderdelen is een
            waarschuwing; een samenstelling (dak, vliesgevel) zonder eigen geometrie telt via haar onderdelen. Geometriefouten
            buiten de kubus staan als info; een melding die web-ifc aan geen element koppelt (bij het openen, of bij een
            element dat geen mesh opleverde) is een waarschuwing op modelniveau. Een weggelaten element staat bij de
            luchtmeldingen die het kan veroorzaken en in het rapport. Een element met meer dan zestien haakse vlakken per
            as in de kubus krijgt daarvoor geen extra roosterlijnen en meldt dat als waarschuwing.
          </li>
          <li>
            Geen Bbl-oordeel bij voorbehoud: zodra een element is weggelaten, een kozijn in de kubus niet meerekent, een
            niet-bouwkundig IFC-type in de kubus wordt overgeslagen, een snijvlak binnen 1 m van het punt ligt of een
            waarschuwing openstaat, toont het scherm fRsi met de eis en de
            redenen, maar geen "voldoet" of "voldoet niet"; het rapport doet hetzelfde. De kleurenkaart toont vlakmiddens;
            het koudste punt is een hoekpunt van een vlak en ligt lager. De schaal "binnenoppervlak" begint daarom bij het
            koudste punt, zodat legenda en koudste punt dezelfde ondergrens hebben.
          </li>
          <li>
            Validatie (28-12-2026, referentiemodel buiten de repository): dezelfde hoek als blokkenmodel met handmatig
            opgegeven randen gaf L3D 0,03 % lager en T_si,min 0,009 K hoger dan het IFC-pad; de binnen- en buitenoppervlakken
            waren gelijk. De 2D-snede door de wand-vloeraansluiting kwam op ψ 0,07 % (verfijning 1) en 0,04 % (verfijning 2)
            van een fijn getekende 2D-snede van hetzelfde detail; zonder de roosterlijnen op binnengrenzen (sprong in een
            L-vormige vloer) was dat 2,3 %. Het blokkenmodel en de 2D-snede komen uit dezelfde IFC-meshes en dezelfde
            rekenkern: zij toetsen de omzetting van IFC naar rooster, niet de fysica (die is in het 3D- en 2D-detail
            tegen ISO 10211-gevallen getoetst). Zelfgemaakte vormen in de tests: hoek uit driehoeken gelijk aan het blokkenpad
            (verschil &lt; 1e-9), snede gelijk aan een handgetekend 2D-detail op dezelfde lijnen (&lt; 1e-9), vier lagen op
            0,5 mm, kier van 3 mm gesloten, holte van 20 mm met R 0,175 m²·K/W (λ-eq 0,114 W/(m·K)), 1D-vloer op 0,1 %.
          </li>
        </ul>
      </Card>

      <Card title="Zaagplan: afval, zaagsnede en ondergrens">
        <p className="text-sm leading-relaxed text-on-surface-secondary">
          Een zaagplan is een inpakprobleem (bin packing), geen normberekening. Een stuk van lengte l neemt in een staaf l + k in,
          met k de zaagsnede; alleen de laatste zaagsnede van een staaf telt niet mee, omdat de rest afval is.
        </p>
        <FormulaBlock formula="past: Σ l_i + (n − 1) · k ≤ L" reference="n stukken in één staaf van lengte L; 2D per plaat: geen overlap en k ruimte tussen buurstukken" />
        <FormulaBlock formula="afval = Σ L_staven − Σ l_i    (incl. zaagsneden)" reference="afval-% = afval / Σ L_staven × 100; benutting = 100 − afval-%" />
        <FormulaBlock formula="ondergrens = ⌈ Σ (l_i + k) / (L + k) ⌉" reference="alleen bij één onbeperkte voorraadlengte per materiaal; gehaald = bewezen minimaal aantal staven" />
        <FormulaBlock formula="splitsen: n = kleinste n ≤ max met (l + (n − 1) · o) / n ≤ L_max;  delen = (l + (n − 1) · o) / n" reference="o = overlap per verbinding; de delen zijn gelijk en tellen exact op tot l + (n − 1) · o" />
        <SymbolList
          symbols={[
            ["l_i", "lengte van stuk i (mm); 2D: lengte × breedte"],
            ["k", "zaagsnede (mm), instelbaar"],
            ["L", "lengte van de staaf of plaatmaat (mm)"],
            ["o", "overlap per verbinding bij splitsen (mm)"],
          ]}
        />
        <p className="text-sm leading-relaxed text-on-surface-secondary">
          1D: per materiaal worden best-fit-decreasing en een minimum-bin-slack-zoektocht (MBS', Fleszar &amp; Hindi 2002) gedraaid
          over vaste voorraadvolgordes en een beste-vulling-strategie, gevolgd door krimpen naar kortere maten en het leegmaken
          van slecht gevulde staven; daarna herstarts met een licht verstoorde volgorde uit een vaste reeks, zodat de uitkomst
          herhaalbaar blijft. Doel: eerst alles plaatsen, dan zo min mogelijk ingekochte lengte, dan zo min mogelijk staven. 2D:
          MaxRects (best short side, best area, bottom-left) over vijf sorteervolgordes; de beste op plaatoppervlak wint. Beide
          kernen zijn heuristieken: een kleiner aantal staven kan bestaan, behalve als de ondergrens is gehaald.
        </p>
      </Card>
    </div>
  );
}
