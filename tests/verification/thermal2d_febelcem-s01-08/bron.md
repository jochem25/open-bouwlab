# Test e: Febelcem-fiche S01-08, zijaansluiting raamkozijn - spouwmuur (passief)

Onafhankelijke psi-referentie naast test d. De fiche publiceert Q, U-waarden, lengtes, psi en de
temperatuurfactor van een 2D-berekening (EN ISO 10211) door een studiebureau. De fiche is NIET in
deze repo opgenomen: ze noemt geen licentie (alleen een aansprakelijkheidsclausule in de inleiding),
dus alleen de gepubliceerde getallen en de hier gemeten maten worden overgenomen.

## Bron

| Wat | Waar |
|---|---|
| Fiche S01-08 "Zijaansluiting raamkozijn - spouwmuur", planzicht 1:10, bouwconcept betonmetselblokken, variant passief, EPB-aanvaard | Febelcem, *Betonbouwconcepten en EPB*, bundel "01 Metselwerk betonblokken 2020" (pdf-titel "Betonmetselwerk NL", gemaakt 17-07-2020), p. 21 (tekening) en p. 22 (berekening) |
| URL (stand 25-12-2026) | `https://febelcem.be/app/uploads/2025/10/01_MetselwerkBetonblokken2020.pdf`; de oude URL `.../fileadmin/user_upload/noeuds-constructifs-nl/1_METSELWERK/1_8_NL.pdf` geeft 404 |
| Lokale kopie, sha256 en downloaddatum | `%KBA_SHARED%/uitvoer/open-bouwlab/2d-referentie/febelcem/manifest.md` (buiten de repo) |
| Inleiding met conventies | bundel "00 Betonbouwconcepten EPB intro 2020", zelfde map |

## Wat de fiche geeft (p. 22)

| Grootheid | Waarde |
|---|---|
| formule | psi = Q/(Ti-Te) - U1·l1 - U2·l2 |
| gevel | l1 = 1,00 m, U1 = 0,120 W/(m²·K) |
| beglazing en profiel | l2 = 1,00 m, U2 = 0,800 W/(m²·K) (gemiddelde Uw, "bijvoorbeeld Uf 0,9 en Ug 0,5") |
| Q | 28,79 W bij Ti 20 °C, Te -10 °C (dus L2D = 0,9597 W/(m·K)) |
| Ueq | 0,48 W/(m²·K) |
| psi | 0,040 W/(m·K) (default psi 0,250) |
| temperatuurfactor (EN ISO 10211) | 0,85; minimum Tsi 15,40 °C (f = 25,4/30 = 0,847) |
| isolatie | 260 mm, lambda 0,032 W/(m·K) (vet = gebruikt in de simulatie) |
| blokken/voegen | lambda 1,1 W/(m·K) |

Toelichting op de fiche: het raam wordt in de simulatie als één vlak met de gemiddelde Uw gerekend;
in EPB telt de geprojecteerde zichtbare buitenoppervlakte.

## Volledigheidscontrole

| Nodig | In de fiche? | Hier |
|---|---|---|
| Laagdiktes | geen maatlijnen; tekening 1:10 als vectoren | gemeten uit de pdf-vectoren (1 pt = 3,528 mm op 1:10), zie tabel hieronder |
| Isolatiedikte | 260 mm in de tabel (vet); tekening meet 250 mm | 260 (tabel), variant 250 doorgerekend |
| Lambda isolatie, blokken | 0,032 en 1,1 | overgenomen |
| Lambda gips, hout, PU-schuim, gipskarton | niet gegeven | AANNAME: gipsbepleistering 0,52, hout 0,13, PU 0,035 |
| Rsi / Rse | niet gegeven | AANNAME: 0,13 / 0,04 (EN ISO 6946 horizontaal); variant Rse 0,13 (sterk verluchte spouw) |
| Buitenspouwblad | "verluchte spouw"; in de temperatuurplot egaal -10 °C | buitenblad en spouw weggelaten, buitenrand op het buitenvlak van de isolatie |
| Raam als vlak: dikte en ligging | niet gegeven | AANNAME: paneel 100 mm diep (gemeten kozijndiepte incl. buitenafdekking), binnenvlak 81 mm binnen het buitenvlak van de isolatie, lambda_eq = 0,100/(1/0,8 - 0,13 - Rse) |
| Oorsprong van de lengtes | niet gegeven | AANNAME: dagkantlijn (binnenvlak houten kader = aanzet kozijn); gevel 1,00 m en raam 1,00 m vanaf die lijn |
| Ti, Te | 20 / -10 | overgenomen |

De fiche is daarmee niet compleet genoeg voor een strikt onafhankelijke vergelijking: de ligging van
het raamvlak en de oorsprong van de lengtes bepalen psi direct (Uw 0,8 × 10 mm = 0,008 W/(m·K)).
De vergelijking is een plausibiliteitstoets, geen validatie.

## Gemeten maten (mm, binnen = links)

| Laag | Gemeten | Model |
|---|---|---|
| gipsbepleistering | 10 | 10 |
| dragend metselwerk betonblokken | 134 | 135 |
| isolatie in platen (2 lagen) | 250 (tabel: 260) | 260 |
| verluchte spouw | 29 | weggelaten (buitenrand) |
| gevelmetselwerk betonblokken | 86 | weggelaten |
| houten kader op de dagkant | 17 dik, van de blokken tot 46 mm voorbij het kozijnbinnenvlak | 17 |
| PU-schuim tussen blokken en kader | 10 | 10 |
| kozijn: binnenvlak t.o.v. buitenvlak isolatie | 81 binnen | 81 |
| kozijn: totale diepte incl. buitenafdekking | 100 (profiel 67 + 18 + 18) | 100 (variant 67) |
| kozijnbreedte zichtbaar (kader + vleugel) | 116 | niet apart (raam als vlak) |

Modelhoogte: gevel 1500 mm (1D-controle op 1,2-1,5 m van de dagkant), raam 1000 mm.
Q voor 1,00 m gevel = (L2D - U1·0,5)·30.

## Tolerantie (vooraf vastgelegd)

| Grootheid | Tolerantie | Motivering |
|---|---|---|
| L2D (en Q) | ±0,015 W/(m·K) (±0,45 W) | oorsprong lengtes ±10 mm × Uw 0,8 = 0,008; lambda-aannames hout/PU/gips en 250/260 ≈ 0,004; Rse-keuze ≈ 0,002 |
| psi | ±0,015 W/(m·K) | zelfde onzekerheden, 1D-delen zijn exact |
| f (Rsi 0,13) | ±0,03 | ligging van het koudste punt op het raamvlak-dagkant |

## Uitkomst (25-12-2026)

| Grootheid | Fiche | Hier (basis) | Verschil | Binnen tolerantie |
|---|---|---|---|---|
| L2D | 0,9597 | 0,9450 | -0,0147 (-1,5 %) | ja, op de rand |
| Q (1 m + 1 m, 30 K) | 28,79 W | 28,35 W | -0,44 W | ja |
| psi (eigen 1D-U 0,1185) | 0,040 | 0,0265 | -0,0135 | ja, op de rand |
| psi (met U1 0,120 van de fiche) | 0,040 | 0,0250 | -0,0150 | op de grens |
| f (Rsi 0,13) | 0,847 (Tsi 15,40) | 0,854 (Tsi 15,63) | +0,007 | ja |
| 1D-controle U gevel | - | -0,06 % | - | eis 0,5 % |
| verdubbeld raster | - | psi 0,0266 (+0,4 %) | - | eis 2 % |

Varianten (gevel 1000 mm, zelfde conventie):

| Variant | L2D | psi | f |
|---|---|---|---|
| basis (iso 260, Rse 0,04, paneel 100) | 0,9450 | 0,0265 | 0,854 |
| Rse 0,13 (verluchte spouw) | 0,9435 | 0,0262 | 0,858 |
| isolatie 250 (tekening) | 0,9488 | 0,0257 | 0,855 |
| paneel 67 mm diep | 0,9445 | 0,0260 | 0,839 |
| hout 0,17, PU 0,05 | 0,9471 | 0,0285 | 0,852 |

Verklaring van het verschil: alle varianten liggen 0,012-0,015 onder de fiche; de eigen aannames
verklaren hooguit 0,003. Het resterende verschil van circa 0,44 W past bij een andere ligging of
oorsprong van het raamvlak in de simulatie van het studiebureau (18 mm verschuiving van het
raamvlak verklaart het volledig), of bij een dikker raamvlak met hogere equivalente lambda. De
fiche geeft daar geen uitsluitsel over. L2D, Q en f komen binnen 1,5 % respectievelijk 0,25 K
overeen; psi als klein verschil van grote getallen vergroot dat tot een derde van de waarde.

## Tweede fiche (binnenisolatie), niet bruikbaar als referentie

Bundel "Bouwdetails voor betonwand met binnenisolatie" (pdf gemaakt 05-07-2016), p. 17-18,
"Zijaansluiting raamprofiel - gevel" (ontwerp META, berekening studiebureau boydens): psi 0,062,
U gevel 0,128, U raamkader 1,056, f 0,79, Tsi 15,8 °C bij 20/0 °C. De Q van 5,801 W en U 0,201
op die pagina horen bij de aparte berekening van de equivalente U van de gevel (A1 = 1,44 m²,
10 % hout en 90 % isolatie 0,025), niet bij de bouwknoop. Lengtes, L2D en Q van de knoop
ontbreken, en U gevel 0,128 in de tabel strookt niet met Ueq 0,201 in de toelichting. Zonder
lengtes is psi niet na te rekenen; deze fiche is daarom alleen context.
