/**
 * Zaagplan-store: bestand lezen/schrijven, berekenen, handmatig met ongedaan maken.
 * Node-omgeving: zustand persist valt zonder localStorage stil terug op geheugen.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { parkeer } from "../lib/zaagplan/handmatig";
import { leesZaagBestand, useZaagplanStore, voorbeeld } from "./zaagplanStore";

describe("zaagplanStore", () => {
  beforeEach(() => {
    useZaagplanStore.setState({ naam: "", d1: voorbeeld("1d"), d2: voorbeeld("2d"), geschiedenis: { "1d": [], "2d": [] } });
  });

  it("voorbeelden zijn als voorbeeld gemarkeerd en rekenen door", () => {
    for (const modus of ["1d", "2d"] as const) {
      const st = voorbeeld(modus);
      expect(st.voorraad.every((v) => v.naam.includes("voorbeeld"))).toBe(true);
      const res = useZaagplanStore.getState().bereken(modus);
      expect(res.staven.length).toBeGreaterThan(0);
      expect(res.samenvatting.nietGeplaatst).toBe(0);
    }
  });

  it("markeert het resultaat als verouderd na een invoerwijziging", () => {
    const s = useZaagplanStore.getState();
    s.bereken("1d");
    expect(useZaagplanStore.getState().d1.verouderd).toBe(false);
    s.zetInstellingen("1d", { kerf: 4 });
    expect(useZaagplanStore.getState().d1.verouderd).toBe(true);
  });

  it("handmatig schuiven vult de geschiedenis en ongedaan zet terug", () => {
    const s = useZaagplanStore.getState();
    const res = s.bereken("1d");
    const stuk = res.staven[0]?.stukken[0];
    expect(stuk).toBeDefined();
    const uit = parkeer(res, stuk?.id ?? "");
    expect(uit.ok).toBe(true);
    if (!uit.ok) return;
    s.zetResultaat("1d", uit.resultaat);
    expect(useZaagplanStore.getState().d1.resultaat?.nietGeplaatst.length).toBe(1);
    expect(useZaagplanStore.getState().geschiedenis["1d"]).toHaveLength(1);
    useZaagplanStore.getState().ongedaan("1d");
    expect(useZaagplanStore.getState().d1.resultaat?.nietGeplaatst.length).toBe(0);
    expect(useZaagplanStore.getState().geschiedenis["1d"]).toHaveLength(0);
  });

  it("bestand schrijven en lezen is rondgaand; vreemd bestand wordt geweigerd", () => {
    const s = useZaagplanStore.getState();
    s.zetNaam("test");
    s.bereken("2d");
    const tekst = JSON.stringify(s.naarBestand());
    const gelezen = leesZaagBestand(tekst);
    expect(gelezen.naam).toBe("test");
    expect(gelezen.d2.resultaat?.modus).toBe("2d");
    expect(gelezen.d1.onderdelen.length).toBe(voorbeeld("1d").onderdelen.length);
    expect(() => leesZaagBestand('{"schema":"anders"}')).toThrow(/ohs-zaagplan/);
    expect(() => leesZaagBestand(JSON.stringify({ schema: "ohs-zaagplan", version: 2 }))).toThrow(/versie/);
  });

  it("leegmaken houdt de instellingen en wist invoer en resultaat", () => {
    const s = useZaagplanStore.getState();
    s.zetInstellingen("1d", { kerf: 5 });
    s.bereken("1d");
    s.maakLeeg("1d");
    const d1 = useZaagplanStore.getState().d1;
    expect(d1.onderdelen).toEqual([]);
    expect(d1.voorraad).toEqual([]);
    expect(d1.resultaat).toBeNull();
    expect(d1.instellingen.kerf).toBe(5);
  });
});
