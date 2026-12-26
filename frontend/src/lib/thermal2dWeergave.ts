/**
 * Weergave-instellingen van het tekenvlak van het 2D-detail: lijnen, kleurschaal
 * en wat er zichtbaar is. Per gebruiker bewaard (Tauri preferences, anders
 * localStorage) onder `detail2d.weergave`. De standaardwaarden zijn de weergave
 * van vóór dit paneel.
 */
import type { RandSoort } from "../types/thermal2d";

export interface Lijn {
  /** Dikte in beeldpunten (schaalt niet mee met de zoom). */
  dikte: number;
  kleur: string;
}

export type KleurschaalNaam = "koudwarm" | "viridis" | "grijs";

export interface Weergave {
  materiaalgrens: Lijn;
  isotherm: Lijn;
  rand: Record<RandSoort, Lijn>;
  kleurschaal: KleurschaalNaam;
  toon: {
    kleurenkaart: boolean;
    isothermen: boolean;
    isothermLabels: boolean;
    materiaalLabels: boolean;
    randLabels: boolean;
    koudstePunt: boolean;
    assen: boolean;
  };
}

export const WEERGAVE_SLEUTEL = "detail2d.weergave";

export const WEERGAVE_STANDAARD: Weergave = {
  materiaalgrens: { dikte: 1, kleur: "#44403c" },
  isotherm: { dikte: 1, kleur: "#1c1917" },
  rand: {
    binnen: { dikte: 5, kleur: "#dc2626" },
    buiten: { dikte: 5, kleur: "#2563eb" },
    adiabatisch: { dikte: 2, kleur: "#78716c" },
  },
  kleurschaal: "koudwarm",
  toon: {
    kleurenkaart: true,
    isothermen: true,
    isothermLabels: true,
    materiaalLabels: false,
    randLabels: false,
    koudstePunt: true,
    assen: true,
  },
};

export const KLEURSCHALEN: KleurschaalNaam[] = ["koudwarm", "viridis", "grijs"];

type Rgb = [number, number, number];

/** Tweezijdige schaal: koud - neutraal - warm (de oorspronkelijke weergave). */
const KOUDWARM: Rgb[] = [
  [33, 102, 172],
  [240, 239, 236],
  [178, 48, 43],
];

/**
 * Viridis (matplotlib), 9 steunpunten: waarneembaar gelijkmatig en leesbaar
 * voor de meeste vormen van kleurenblindheid.
 */
const VIRIDIS: Rgb[] = [
  [68, 1, 84],
  [72, 40, 120],
  [62, 74, 137],
  [49, 104, 142],
  [38, 130, 142],
  [31, 158, 137],
  [53, 183, 121],
  [109, 205, 89],
  [180, 222, 44],
  [253, 231, 37],
];

const GRIJS: Rgb[] = [
  [20, 20, 20],
  [245, 245, 245],
];

const STEUNPUNTEN: Record<KleurschaalNaam, Rgb[]> = { koudwarm: KOUDWARM, viridis: VIRIDIS, grijs: GRIJS };

/** Kleur voor een fractie tussen koudste (0) en warmste (1) temperatuur. */
export function kleurVan(schaal: KleurschaalNaam, f: number): Rgb {
  const punten = STEUNPUNTEN[schaal];
  const g = Math.min(1, Math.max(0, f)) * (punten.length - 1);
  const i = Math.min(punten.length - 2, Math.floor(g));
  const k = g - i;
  const [a, b] = [punten[i]!, punten[i + 1]!];
  return [0, 1, 2].map((c) => Math.round(a[c]! + (b[c]! - a[c]!) * k)) as Rgb;
}

export const kleurCssVan = (schaal: KleurschaalNaam, f: number): string => `rgb(${kleurVan(schaal, f).join(",")})`;

/** Vult ontbrekende velden aan (oudere opgeslagen versies) en wijst onzin af. */
export function herstelWeergave(ruw: unknown): Weergave {
  const s = WEERGAVE_STANDAARD;
  if (!ruw || typeof ruw !== "object") return s;
  const r = ruw as Partial<Record<keyof Weergave, unknown>>;
  const lijn = (v: unknown, std: Lijn): Lijn => {
    const l = (v ?? {}) as Partial<Lijn>;
    const dikte = typeof l.dikte === "number" && l.dikte >= 0 && l.dikte <= 20 ? l.dikte : std.dikte;
    const kleur = typeof l.kleur === "string" && /^#[0-9a-f]{6}$/i.test(l.kleur) ? l.kleur : std.kleur;
    return { dikte, kleur };
  };
  const rand = (r.rand ?? {}) as Partial<Record<RandSoort, unknown>>;
  const toon = (r.toon ?? {}) as Partial<Record<keyof Weergave["toon"], unknown>>;
  const vlag = (k: keyof Weergave["toon"]) => (typeof toon[k] === "boolean" ? (toon[k] as boolean) : s.toon[k]);
  return {
    materiaalgrens: lijn(r.materiaalgrens, s.materiaalgrens),
    isotherm: lijn(r.isotherm, s.isotherm),
    rand: {
      binnen: lijn(rand.binnen, s.rand.binnen),
      buiten: lijn(rand.buiten, s.rand.buiten),
      adiabatisch: lijn(rand.adiabatisch, s.rand.adiabatisch),
    },
    kleurschaal: KLEURSCHALEN.includes(r.kleurschaal as KleurschaalNaam) ? (r.kleurschaal as KleurschaalNaam) : s.kleurschaal,
    toon: {
      kleurenkaart: vlag("kleurenkaart"),
      isothermen: vlag("isothermen"),
      isothermLabels: vlag("isothermLabels"),
      materiaalLabels: vlag("materiaalLabels"),
      randLabels: vlag("randLabels"),
      koudstePunt: vlag("koudstePunt"),
      assen: vlag("assen"),
    },
  };
}
