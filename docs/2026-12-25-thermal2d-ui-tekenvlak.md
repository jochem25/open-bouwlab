# 2026-12-25 - 2D-detail: zoom, koudste punt, één berekenknop, fRsi-Rsi, weergavepaneel

**Aanleiding (planner, go Jochem 25-12 23:01):** vijf UI-punten uit een screenshot van het scherm
(voorbeeld dagkant, viewport 1600x1100). Skill `interface-optimalisatie` voor de KLM-telling.

## Wat er is

| Punt | Ingreep |
|---|---|
| 1 Zoomen/pannen | Muiswiel zoomt rond de muis; pannen met de middelste knop of met *Kiezen* op leeg vlak. Knoppen *Passend* en *Naar koudste punt*. *Voorbeeld: dagkant* start op de kozijnzone (`DAGKANT_STARTZICHT`). |
| 2 Koudste punt | Kruisje met cirkel en label "13,9 °C (125, 2097)" in de tekening; assen in mm langs onder- en linkerrand met ronde stap. |
| 3 Eén bereken-actie | Lintknop *Bereken* werkt op `/detail-2d` en deelt status (`bezig`, `verzoek`) met de knop in de paginakop via `detail2dStore`; de vertrek-groepen van het lint verdwijnen op deze route. |
| 4 fRsi met Rsi | Resultaat toont "fRsi (Rsi 0,13)" met de Rsi van de binnenranden en een hint dat voor de schimmeltoets een hogere Rsi apart gerekend moet worden. |
| 5 Weergave | Tandwiel *Weergave* opent een paneel (geen modaal): lijndikte en kleur van materiaalgrenzen, isothermen en randen (binnen/buiten/adiabatisch); kleurenschaal koud-warm, viridis (kleurenblind-veilig), grijs; aan/uit voor kleurenkaart, isothermen, isothermlabels, materiaalnamen, randlabels, koudste punt, assen. Standaard = de oude weergave. Bewaard per gebruiker (`detail2d.weergave`, Tauri preferences of localStorage). |

Export of rapport van het 2D-detail bestaat nog niet; de instellingen hoeven dus nergens in mee.
Zodra er een rapport komt, moet `Weergave` daarin meegaan (TODO).

## KLM-telling (schatting, K 0,2 s, P 1,1 s, B 0,1 s, H 0,4 s, M 1,2 s)

| Taak | Freq. | Oud | Nieuw | Winst per keer | Ingreep |
|---|---|---|---|---|---|
| Kozijnzone van de dagkant bekijken | elke sessie | niet mogelijk (hele 2 m snede, kozijn 2 % van de hoogte) | 0 (start ingezoomd) of P+B = 1,2 s | n.v.t. (nieuw) | startzicht, zoom |
| Koudste punt vinden in de tekening | elke berekening | M + lezen coördinaten + P zoeken = ~3,5 s, vaak mis | kijken: M = 1,2 s | ~2,3 s | markering met label, assen |
| Berekenen | elke wijziging | M + P + B = 2,4 s; bij verkeerde (grijze) knop nog eens M+P+B = 4,8 s | P + B = 1,2 s (beide knoppen werken) | 1,2-3,6 s | gedeelde status |
| Rsi van fRsi achterhalen | per rapportage | M + scrollen naar randentabel + lezen = ~4 s | lezen in het label: M = 1,2 s | ~2,8 s | label en hint |
| Isothermen of labels uitzetten voor een plaatje | per rapportage | niet mogelijk | P+B (paneel) + P+B (vinkje) = 2,4 s, daarna bewaard | n.v.t. (nieuw) | weergavepaneel |

Geen beweringen over totale tijdwinst: frequenties zijn niet gemeten.

## Regels uit de skill, getoetst

- Paneel in plaats van modaal: ja (weergavepaneel blijft open, Esc niet nodig).
- Geen onnodige modi: pannen zit in *Kiezen* en op de middelste knop, geen apart pan-gereedschap.
- Status zichtbaar: *Bezig met rekenen...* op beide knoppen tegelijk.
- Herkennen boven herinneren: Rsi staat bij fRsi, maten staan op de assen.
- Open: sneltoetsen (bijv. `F` passend, `K` koudste punt) en een opdrachtregel ontbreken nog.

## Tests

- `thermal2dZicht.test.ts`: passend, zoomRond (punt onder de muis blijft vast, grenzen), assen, kleurschalen, herstel van bewaarde instellingen.
- `Detail2d.test.tsx`: knoppen, weergaveknop, assen, één *Berekenen* in de kop.
- Rooktest `detail2d-rooktest.mjs`: koudste punt met °C, assen, *Naar koudste punt*, muiswiel, *Passend*, weergavepaneel (isothermen uit, bewaard na herladen, standaardwaarden), startzicht dagkant, fRsi-label en hint. Niet gedraaid: geen playwright-core beschikbaar. Schermafbeeldingen handmatig via de Chrome-koppeling
  tegen een vite dev-server (`%KBA_SHARED%/uitvoer/open-bouwlab/2d-ui-2026-12-25/`).

## Bijvangst

- `crypto.randomUUID` bestaat alleen op een beveiligde oorsprong (https, localhost). Via http op een
  LAN- of Tailscale-adres crashte het 2D-detail al bij het laden van de store. `nieuwId` valt nu
  terug op `getRandomValues`. Elders in de app (BENG-editor, modeller, kamers, import) staat dezelfde
  aanroep nog kaal; dat is buiten deze opdracht gelaten (TODO).
- Het zicht volgt de beeldverhouding van het tekenvlak (`pasVerhouding`), anders schaalt een
  vierkant zicht in een breed vlak tot de hoogte en zoomt "Naar koudste punt" zichtbaar niet in.
