# Analytisch 3D: balk met warm bovenvlak (eigen geval, gesloten oplossing)

Balk 0 <= x <= a, 0 <= y <= b, 0 <= z <= c met a = b = c = 400 mm, lambda 1 (speelt geen rol bij opgelegde
oppervlaktetemperaturen). Bovenvlak z = c: T = 20; de vier zijvlakken: T = 0; ondervlak z = 0: adiabatisch.
Scheiding van variabelen geeft

    T(x, y, z) = som over oneven m, n van 16 * 20 / (pi^2 m n) * sin(m pi x / a) * sin(n pi y / b) * cosh(k z) / cosh(k c),
    k = pi * sqrt((m / a)^2 + (n / b)^2).

De referentiewaarden in `expected.json` zijn op 27-12-2026 in Python berekend met m, n <= 199 (afkapfout
tegen m, n <= 399 kleiner dan 1e-6 K in alle tien punten). De Rust-test `analytisch_balk` in
`crates/thermal3d-core/tests/validatie.rs` rekent dezelfde reeks apart na.

Waarom dit geval: het is de 3D-tegenhanger van ISO 10211 geval 1 (2D-reeksoplossing) en toetst de
discretisatie in alle drie de richtingen tegelijk; een doorgetrokken 2D-detail doet dat niet.
Tolerantie vooraf vastgelegd: 0,02 K bij een celmaat van hoogstens 10 mm (toleranties.md, verslagmap
O-2026-12-27-03-3d). Gemeten 27-12-2026 (grootste afwijking over de tien punten, steeds p10 op 50 mm onder de
singuliere bovenrand): 10 mm 0,0335 K, 5 mm 0,0084 K, 3,3 mm 0,0037 K. Verhouding 4,0 en 2,3 bij celmaat x 1/2 en
x 2/3: tweede-orde convergentie, dus discretisatiefout. De vooraf gekozen tolerantie werd op 10 mm niet gehaald en is
niet verruimd; het geval rekent nu op 5 mm, waar 0,0084 K ruim binnen 0,02 K ligt. De Rust-test bewaakt ook de
convergentieverhouding (fout op 5 mm kleiner dan 0,35 x fout op 10 mm).
