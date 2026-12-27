# Zaagplan-verificatiegevallen

Twaalf vaste 1D-gevallen en drie 2D-gevallen voor de zaagplanmodule (O-2026-12-27-02). `input.json` is een `ZaagInvoer`
(frontend/src/types/zaagplan.ts); `expected.json` bevat de referentie van de oude Python-optimizer
(repo jochem25/zaagplan, main 22c20be, optimizer_1d.py sha256 d0f7784689f85bf5..., OR-Tools 9.15.6755) met
ortools_optimal, hybrid en ffd, plus de toets die Help > Verificatie en `lib/zaagplan/verificatie.test.ts` draaien.

Gegenereerd met `%KBA_SHARED%/uitvoer/open-bouwlab/O-2026-12-27-02-zaagplan/werk/referentie_ortools.py`.
De voorraadlengtes in de gevallen zijn voorbeelden, geen handelsmaten als vaste waarheid.

De toetsgrens voor afval is sinds de review van 27-12 de beste van de drie oude methoden (OR-Tools minimaliseert alleen
het aantal staven). De drie 2D-gevallen (`zaagplan_2d-*`) hebben geen externe referentie: het aantal platen is met de hand
nagerekend (`expected.json.bron.handberekening`); oppervlakten staan in mm².
