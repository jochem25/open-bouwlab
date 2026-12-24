/**
 * NAA.K.T.-materiaalnamen (`naam_kenmerk_toepassing`, lijst v2.5, BIM loket)
 * naar een materiaal uit de database.
 *
 * Alleen koppelingen die eenduidig zijn staan in {@link NAAKT_TO_MATERIAL}.
 * `ntb` (nog te bepalen) en `generiek` zeggen dat het kenmerk open is: die
 * krijgen nooit een materiaal, net als een kenmerk waarvoor de database
 * meerdere lambda's heeft (baksteen, cellenbeton, minerale wol).
 */

/** NAAM-woorden (positie 1) uit lijst v2.5. */
const NAAKT_NAMEN: ReadonlySet<string> = new Set([
  "beton", "bitumen", "cement", "gips", "glas", "grondstof", "hout", "isolatie",
  "kunststof", "metaal", "natuursteen", "ntb", "organisch", "rubber",
  "samengesteld", "steenachtig", "virtueel",
]);

const OPEN_KENMERK: ReadonlySet<string> = new Set(["ntb", "generiek"]);

/** `naam/kenmerk` -> material-id. Kenmerken buiten v2.5 zijn gangbare varianten. */
export const NAAKT_TO_MATERIAL: Readonly<Record<string, string>> = {
  "beton/gewapend": "beton-beton-gewapend",
  "cement/houtwolcement": "hout-houtwolcement",
  "cement/metselspecie": "mortel-cementmortel",
  "cement/mortel": "mortel-cementmortel",
  "cement/vezelcement": "plaatmateriaal-vezelcementplaat",
  "cement/zandcement": "beton-cementdekvloer",
  "gips/anhydriet": "beton-anhydriet-dekvloer",
  "gips/gipskarton": "plaatmateriaal-gipskartonplaat",
  "gips/gipsplaat": "plaatmateriaal-gipskartonplaat",
  "gips/spuitstuc": "afwerking-stucwerk-gips",
  "gips/stuc": "afwerking-stucwerk-gips",
  "glas/gehard": "glas-glas-float",
  "glas/helder": "glas-glas-float",
  "grondstof/grind": "overig-grind",
  "grondstof/lucht": "spouw-spouw-niet-gevent-rd-0-17",
  "grondstof/zand": "overig-zand-droog",
  "hout/accoya": "hout-accoya",
  "hout/azobe": "hout-tropisch-hardhout",
  "hout/beuken": "hout-loofhout",
  "hout/clt": "hout-clt-vuren-nta-8800-forfaitair",
  "hout/eiken": "hout-loofhout",
  "hout/frake": "hout-tropisch-hardhout",
  "hout/grenen": "hout-naaldhout",
  "hout/hardboard": "hout-hardboard-hdf",
  "hout/hardhout": "hout-tropisch-hardhout",
  "hout/iroko": "hout-tropisch-hardhout",
  "hout/mdf": "hout-mdf",
  "hout/merbau": "hout-tropisch-hardhout",
  "hout/multiplex": "hout-hardhout-multiplex",
  "hout/osb": "hout-osb",
  "hout/spaanplaat": "hout-spaanplaat",
  "hout/triplex": "hout-hardhout-multiplex",
  "hout/vuren": "hout-naaldhout",
  "hout/zachtboard": "hout-zachtboard",
  "hout/zachthout": "hout-naaldhout",
  "isolatie/cellulairglas": "plaatmateriaal-cellulair-glas-foamglas",
  "isolatie/cellulose": "isolatie-natuurlijk-cellulose-inblaas",
  "isolatie/eps": "isolatie-kunststof-eps",
  "isolatie/fenolhars": "isolatie-kunststof-resolschuim-phenol",
  "isolatie/geexpandeerd-perliet": "isolatie-mineraal-perlite",
  "isolatie/glaswol": "isolatie-mineraal-glaswol",
  "isolatie/hennep": "isolatie-natuurlijk-hennep",
  "isolatie/pir": "isolatie-kunststof-pir",
  "isolatie/pur": "isolatie-kunststof-pur",
  "isolatie/resol": "isolatie-kunststof-resolschuim-phenol",
  "isolatie/resolschuim": "isolatie-kunststof-resolschuim-phenol",
  "isolatie/steenwol": "isolatie-mineraal-steenwol-hoge-dichtheid",
  "isolatie/stro": "isolatie-natuurlijk-stro",
  "isolatie/vlas": "isolatie-natuurlijk-vlas",
  "isolatie/xps": "isolatie-kunststof-xps",
  "kunststof/hpl": "plaatmateriaal-hpl-trespa",
  "kunststof/pa": "kunststof-nylon-pa",
  "kunststof/pc": "kunststof-polycarbonaat",
  "kunststof/pe": "kunststof-polyetheen-pe",
  "kunststof/plexiglas": "kunststof-pmma-acrylaat",
  "kunststof/pmma": "kunststof-pmma-acrylaat",
  "kunststof/pp": "kunststof-polypropyleen-pp",
  "kunststof/siliconen": "kunststof-siliconen",
  "metaal/aluminium": "metaal-aluminium",
  "metaal/koper": "metaal-koper",
  "metaal/lood": "metaal-lood",
  "metaal/rvs": "metaal-rvs",
  "metaal/staal": "metaal-staal",
  "metaal/zink": "metaal-zink",
  "natuursteen/basalt": "natuursteen-basalt-graniet",
  "natuursteen/graniet": "natuursteen-basalt-graniet",
  "natuursteen/kalksteen": "natuursteen-kalksteen-zacht",
  "natuursteen/lei": "natuursteen-leisteen",
  "natuursteen/zandsteen": "natuursteen-zandsteen",
  "rubber/epdm": "folie-overig-epdm",
  "rubber/linoleum": "vloer-linoleum",
  "steenachtig/kalkzandsteen": "metselwerk-kalkzandsteen",
  "steenachtig/porisosteen": "metselwerk-a2-poriso",
  "virtueel/lucht": "spouw-spouw-niet-gevent-rd-0-17",
};

/**
 * Terugval op de hoofdgroep bij een onbekend kenmerk. Alleen groepen waarin de
 * lambda's zo dicht bij elkaar liggen (of zo hoog zijn) dat het kenmerk de U
 * nauwelijks verandert; gekozen is de hoge kant. Isolatie, beton en steenachtig
 * staan er bewust niet in: daar scheelt het kenmerk een factor tien.
 */
const HOOFDGROEP_TO_MATERIAL: Readonly<Record<string, string>> = {
  glas: "glas-glas-float",
  hout: "hout-tropisch-hardhout",
  kunststof: "kunststof-polypropyleen-pp",
  metaal: "metaal-staal",
};

/** De rest van de naam spreekt de hoofdgroep tegen (`hout_bi_54mm_dubbel_helder` is een ruit). */
const SPREEKT_TEGEN = /helder|glas|dubbel|triple|schuim|foam|isolatie|wol(?:_|$)|vezel/;

/** Codeprefix uit oudere templates: `n7_`, `f2_`, `NLRS_h3_`, `XX_f6_`. */
const CODE_PREFIX = /^(?:[a-z]{2,4}_)?[a-z]\d{1,2}_/;

export type NaaktLookup =
  /** Geen NAA.K.T.-vorm. */
  | { kind: "geen_naakt" }
  | { kind: "gekoppeld"; materialId: string }
  /** Kenmerk onbekend; materiaal aangenomen op de hoofdgroep. */
  | { kind: "hoofdgroep"; materialId: string }
  /** Kenmerk is `ntb`, `generiek` of leeg. */
  | { kind: "te_bepalen" }
  /** Kenmerk ingevuld, maar geen eenduidig databasemateriaal. */
  | { kind: "onbekend_kenmerk" };

export function lookupNaakt(ifcName: string): NaaktLookup {
  const lower = ifcName.trim().toLowerCase();
  const withoutPrefix = lower.replace(CODE_PREFIX, "");
  const segments = withoutPrefix.split("_").map((s) => s.trim());
  const naam = segments[0] ?? "";
  if (segments.length < 2 || !NAAKT_NAMEN.has(naam)) return { kind: "geen_naakt" };

  const kenmerk = segments[1] ?? "";
  if (kenmerk === "" || OPEN_KENMERK.has(kenmerk)) return { kind: "te_bepalen" };
  const materialId = NAAKT_TO_MATERIAL[`${naam}/${kenmerk}`];
  if (materialId) return { kind: "gekoppeld", materialId };
  // Oude prefixnamen volgen v2.5 niet strikt: die mogen nog op trefwoord.
  if (withoutPrefix !== lower) return { kind: "geen_naakt" };
  const groepId = HOOFDGROEP_TO_MATERIAL[naam];
  return groepId && !SPREEKT_TEGEN.test(segments.slice(1).join("_"))
    ? { kind: "hoofdgroep", materialId: groepId }
    : { kind: "onbekend_kenmerk" };
}
