# 2026-12-25 - thermal2d test e: Febelcem-fiche als externe psi-referentie

**Besluit (planner, go Jochem 25-12 22:17):** naast test d (eigen detail, geen referentiewaarde)
een gepubliceerde 2D-berekening nabouwen: Febelcem *Betonbouwconcepten en EPB*, fiche S01-08
"Zijaansluiting raamkozijn - spouwmuur" (betonmetselblokken, passief). Bron, maten, aannames,
tolerantie en uitkomst: `tests/verification/thermal2d_febelcem-s01-08/bron.md`.

## Uitkomst

| Grootheid | Fiche | thermal2d | Verschil | Tolerantie (vooraf) |
|---|---|---|---|---|
| L2D (1 m gevel + 1 m raam) | 0,9597 W/(m·K) | 0,9450 | -1,5 % | ±0,015 |
| Q bij 30 K | 28,79 W | 28,35 W | -0,44 W | ±0,45 W |
| psi | 0,040 W/(m·K) | 0,027 | -0,0135 | ±0,015 |
| f (Rsi 0,13) | 0,847 | 0,854 | +0,007 | ±0,03 |
| 1D-controle gevel | - | -0,06 % | - | 0,5 % |

Binnen tolerantie, maar psi zit op de rand. De eigen aannames (hulplambda's, Rse, 250/260 mm,
paneeldikte) verklaren samen hooguit 0,003; het restant past bij een andere ligging van het
raamvlak in de bronsimulatie (18 mm verklaart alles). De fiche geeft die ligging niet.

## Beperkingen

- De fiche heeft geen maatlijnen, geen Rsi/Rse, geen lambda voor hout, PU en gips, en geen
  beschrijving van het raamvlak. Zonder die gegevens is dit een plausibiliteitstoets, geen
  validatie. De disclaimer "ISO 10211 niet in bezit" blijft staan.
- De tweede fiche (betonwand met binnenisolatie, studiebureau boydens) geeft geen lengtes of
  Q van de knoop; de genoemde Q 5,801 W en U 0,201 horen bij de equivalente gevel-U. Niet
  narekenbaar, alleen context.
- De pdf's staan niet in de repo (geen licentie vermeld); kopie met sha256 en URL in
  `%KBA_SHARED%/uitvoer/open-bouwlab/2d-referentie/febelcem/manifest.md`.

## Nieuw

- `crates/thermal2d-core/examples/draai.rs`: rekent een invoer-JSON door naar stdout
  (`cargo run -p thermal2d-core --release --example draai -- input.json`), gebruikt voor de
  variantenstudie.
