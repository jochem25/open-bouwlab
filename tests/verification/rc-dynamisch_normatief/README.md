# Normatieve validatiegevallen dynamische berekening (NEN-EN-ISO 13786) - LEEG

Hier komen gevallen met label `normatief`, zodra de norm in bezit is (bijvoorbeeld de
rekenvoorbeelden uit de norm zelf). Zolang deze map geen groene normatieve gevallen
bevat EN niet alle rekenregels in `frontend/src/lib/dynamicThermal.params.json` het
label `normatief:` dragen, toont de software "indicatief". Pas dan mag het label
"conform NEN-EN-ISO 13786" verschijnen (afgeleid in `dynamicVerification.ts`).

Vorm per geval: een eigen map `rc-dynamisch_normatief_<naam>/` met `input.json`,
`expected.json` (label "normatief") en `bron.md` (norm, artikel/tabel; geen normtekst
of normtabellen overnemen, alleen verwijzing en eigen formulering).
