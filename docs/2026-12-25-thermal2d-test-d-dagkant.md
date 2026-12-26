# 2D-detail: test d, dagkant uit een detailboek (25-12-2026, O-2026-12-23-14)

Besluit Jochem 25-12-2026 20:56: test d gebruikt het horizontale detail H001 van project 2459
(detailboek wijz. B 14-12-2026, laatste uitgifte 17-12-2026) in plaats van losse maten.

## Wat er is gedaan

- `tests/verification/thermal2d_dagkant-h001/input.json`: 13 rechthoeken, 13 randen, 3 1D-delen,
  3 meetpunten; maten gemeten op de vectorpaden van de pdf (schaal 1:5) en gecontroleerd tegen de
  gedrukte maatketens. Volledige verantwoording in `bron.md` ernaast.
- Rust-test `dagkant_h001_1d_controle_psi_en_frsi` (crates/thermal2d-core/tests/validatie.rs),
  vitest via de WASM-kern en de Help-kaart "Test d" onder Help > Verificatie > 2D-detail.
- Scherm: knop "Voorbeeld: dagkant" laadt dezelfde invoer; rechthoeken hebben nu een eigen naam
  (optioneel veld `naam`), zodat "kozijn (Uf 1,6)" leesbaar blijft naast de materiaalkleur.

## Uitkomst

| Grootheid | Waarde |
|---|---|
| psi (zijstijl, dagmaat) | 0,064 W/(m·K), +0,8 % bij verdubbeld raster |
| forfaitair NTA 8800 tabel I.1 pos. 6 | 0,09 (A) / 0,19 (B); hier B, hart kozijn buiten de isolatielijn |
| fRsi (Rsi 0,13), ter informatie | 0,698 op de glasrand (indicatief, homogeen paneel); dagkanthoek kozijn-MDF 0,711; met Rsi 0,25 ongeveer 0,59 en 0,61 |
| Bbl art. 4.119 | niet getoetst: geldt voor constructies met een Rc-eis (kozijn en glas niet), bepaling volgens NEN 2778 (andere Rsi, niet in het corpus) |
| 1D-controle 1,5 tot 2 m uit de negge | U 0,2047 tegen 0,2051 uit de lagen (0,19 %) |

## Aannames (allemaal gemarkeerd in bron.md)

1. Uf 1,6 W/(m2·K) voor het aluminium kozijn (forfaitair zou 3,8 zijn), als massief blok met
   equivalente lambda; Ug 0,7 voor triple glas als homogeen paneel van 40 x 190 mm.
2. Minerale wol lambda 0,034 (gedeclareerd), passend bij "Buitenwanden > Rc 4.7" in het renvooi;
   forfaitair 0,040 zou Rc 4,05 geven.
3. Metselwerk rho 1 900 kg/m3 (tabel E.14: 1,27), beton rho 2 400 droog binnenmilieu (tabel E.15: 2,018).
4. Kit en compriband als schuim 0,035; kozijnbreedte 65 mm tot de glassponning (+/- 5 mm).
5. Referentielengtes: gevel buitenmaat tot de negge; kozijn vanaf de negge (dagmaat), glas 190 mm. Gevoelig: kozijn over alleen het profiel (65 mm) geeft psi ongeveer 0,11.

## Les

Het snedevlak moet verder dan 1 m van het kozijn liggen als de 1D-controle op een randsegment
gedaan wordt: het betonnen binnenblad (lambda 2, 250 mm) spreidt de verstoring met een
e-vouwlengte van ongeveer 0,3 m; op 0,5 tot 1,0 m uit de negge zat de flux nog 5 % onder 1D.
Bij 2 m wandlengte en een controlesegment van 1,5 tot 2,0 m blijft het onder 0,2 %.

## Review 25-12 (Ollama qwen3.6:35b op de kern, Opus-subagent op kern en scherm)

Verwerkt: melding in het scherm voor omtrekstukken met maar deels een rand (groeiende rechthoek rekende stil adiabatisch), Bbl-claim bij fRsi verwijderd, eigen naam vervalt bij een nieuwe materiaalkeuze, projectafkorting uit bron.md. Niet verwerkt (TODO): oppervlaktetemperatuur bij rs = 0, fRsi bij Ti < Te, samenhangcontrole bij losse stukken met elk een rand, rasterschatting bij extreme min_cel, uVanSnede op een naad, binnen en buiten op een recht stuk.

## Open

- Vergelijking met THERM of een ander 2D-programma op dit detail (niet geinstalleerd).
- Spouw als isotroop materiaal; langs de spouw loopt warmte in werkelijkheid anders.
- fRsi met Rsi 0,25 voor de schimmeltoets is handmatig door te rekenen; de app rekent met de Rsi van de randen.
