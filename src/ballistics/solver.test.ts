import { describe, expect, it } from "vitest";
import { DRAG } from "./drag";
import { CALIBERS, GUNS, LOADS, SPECIES_ROWS, XPR_ID, compatibleLoads, gunById, isHuntingLoad, loadById, POWER_SHOK_ID } from "./catalog";
import { STANDARD_PRESSURE_INHG, clockToDeg, densityRatio, dopeRows, fmt, sightInClicks, solveCard, turretClicks } from "./solver";
import { GAME } from "./catalog";
import { evaluateSuitability, topRecommendedNames, type SuitRow } from "./suitability";
import { roundCoordinate, sessionFromWeather, type FieldConditions } from "../weather";
import { writeGunNote, writeLoadTune, emptyNote, DEFAULT_SETTINGS, DEFAULT_SAFE, blankSession, resolveStartupSession, type Session } from "../storage";
import { driftWay, relativeWindFrom, sightCorrection } from "./solver";
import { cToF, fToC, hpaToInHg, inHgToHpa, kmhToMph, metersToYards, mphToKmh, yardsToMeters } from "../units";
import { pairChrono, pairMoa } from "../model";

function round(n: number, d: number): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

describe("ballistic checkpoint", () => {
  const gun = gunById(XPR_ID);
  const load = loadById(POWER_SHOK_ID)!;

  const input = {
    gun,
    load,
    tempF: 59,
    altFt: 600,
    pressureInHg: 29.92,
    zeroYd: 100,
    maxYd: 300,
    windMph: 10,
    windDirDeg: 90,
    unit: "MOA" as const,
    customMv: 2195,
    inclineDeg: 0,
  };

  it("matches Winchester XPR .350 Legend + Federal 180 Power-Shok at a saved 2195 fps", () => {
    expect(gun.name).toBe("Winchester XPR .350 Legend (22\")");
    expect(gun.std).toBe(false);
    expect(load.mv).toBe(2100);
    expect(load.hunt).toBe(true);
    const card = solveCard(input)!;
    expect(round(card.em.mv, 1)).toBe(2195);
    expect(card.em.source).toBe("saved");

    const rows = dopeRows(input, card);
    const at = (yd: number) => rows.find((r) => r.yards === yd)!;
    const y100 = at(100);
    const y200 = at(200);
    const y300 = at(300);

    expect({
      v100: fmt(y100.velocity, 1),
      d100: fmt(y100.dropIn, 2),
      v200: fmt(y200.velocity, 1),
      d200: fmt(y200.dropIn, 2),
      w200: fmt(y200.driftIn, 2),
      v300: fmt(y300.velocity, 1),
      d300: fmt(y300.dropIn, 2),
    }).toEqual({
      v100: "1882.0",
      d100: "0.00",
      v200: "1600.3",
      d200: "-8.06",
      w200: "8.32",
      v300: "1358.5",
      d300: "-29.81",
    });

    // Power-Shok has no maker expansion figure, so big game uses the conservative 2,000 fps soft-point estimate.
    const suit = evaluateSuitability(gun, load, 59, 600, 100, 29.92, 2195, 0);
    const recommended = suit.filter((r) => r.verdict.startsWith("Recommended"));
    expect(recommended.slice(0, 3).map((r) => r.name)).toEqual(["Coyote", "Groundhog (Woodchuck)", "Pronghorn Antelope"]);
    expect(recommended.slice(0, 3).map((r) => r.band)).toEqual(["0–150 yd", "0–125 yd", "0–50 yd"]);
    expect(suit.filter((r) => r.verdict === "Recommended (All-Range)").length).toBe(26);
    // A user-set 1,600 fps minimum replaces the estimate (with a caution in the app) and gives the old ranges.
    const user = evaluateSuitability(gun, load, 59, 600, 100, 29.92, 2195, 0, 50, 1600);
    expect(user.find((r) => r.name === "Whitetail Deer")!.band).toBe("0–200 yd");
  });

  it("keeps standard-atmosphere density at 29.92 inHg", () => {
    const legacy = (() => {
      const tempF = 59;
      const altFt = 600;
      const rh = 50;
      const p = 29.92 * Math.pow(1 - 0.0000068756 * altFt, 5.2559);
      const c = ((tempF - 32) * 5) / 9;
      const pv = 0.18034 * Math.exp((17.27 * c) / (c + 237.3));
      return ((p - 0.3783 * (rh / 100) * pv) / 29.92) * (518.67 / (tempF + 459.67));
    })();
    expect(densityRatio(59, 600, 50, STANDARD_PRESSURE_INHG)).toBe(legacy);
    expect(densityRatio(59, 600, 50, 30.12)).not.toBe(legacy);
  });

  it("reduces drop on an uphill shot and leaves a level shot unchanged", () => {
    const level = solveCard(input)!;
    const uphill = solveCard({ ...input, inclineDeg: 30 })!;
    const downhill = solveCard({ ...input, inclineDeg: -30 })!;
    const drop = (card: typeof level) => dopeRows(input, card).find((r) => r.yards === 200)!.dropIn;
    expect(fmt(drop(level), 2)).toBe("-8.06");
    expect(Math.abs(drop(uphill))).toBeLessThan(Math.abs(drop(level)));
    expect(Math.abs(drop(downhill))).toBeLessThan(Math.abs(drop(level)));
    expect(densityRatio(59, 600, 50, 29.92)).toBe(densityRatio(59, 600, 50, 29.92));
    expect(densityRatio(59, 600, 80, 29.92)).not.toBe(densityRatio(59, 600, 50, 29.92));
    const humid = solveCard({ ...input, humidity: 50 })!;
    expect(fmt(dopeRows(input, humid).find((r) => r.yards === 200)!.dropIn, 2)).toBe("-8.06");
  });
});

describe("field controls", () => {
  function sample(name: string, verdict: string): SuitRow {
    return { idx: 0, name, region: "North America", verdict, note: "", band: "0–200 yd", maxEth: "200", limit: "", sortKey: 0, rank: "—" };
  }

  it("limits compare and hold top game to checked My Game species", () => {
    const rows = [
      sample("Pronghorn Antelope", "Recommended (All-Range)"),
      sample("Whitetail Deer", "Recommended (All-Range)"),
      sample("Mule Deer", "Recommended (All-Range)"),
      sample("Elk", "Underpowered"),
    ];
    const mine = new Set(["Elk", "Whitetail Deer"]);
    expect(topRecommendedNames(rows, "mine", mine).names).toEqual(["Whitetail Deer"]);
    expect(topRecommendedNames(rows, "all", mine).names).toEqual(["Pronghorn Antelope", "Whitetail Deer", "Mule Deer"]);
    expect(topRecommendedNames(rows, "mine", new Set()).note).toBe("My Game has no species checked.");
    expect(topRecommendedNames(rows, "mine", new Set(["Elk"])).note).toBe("None of the selected My Game species are recommended.");
  });

  it("dials opposite the way the group hit", () => {
    const low = sightCorrection("low", 2.5, 100, 0.25, "MOA");
    const high = sightCorrection("high", 2.5, 100, 0.25, "MOA");
    const right = sightCorrection("right", 1, 100, 0.25, "MOA");
    const left = sightCorrection("left", 1, 100, 0.25, "MOA");
    expect(low.dial).toBe("Up");
    expect(high.dial).toBe("Down");
    expect(right.dial).toBe("Left");
    expect(left.dial).toBe("Right");
    expect(round(low.clicks, 2)).toBe(round(high.clicks, 2));
  });

  it("turns shooting direction and wind-from into a crosswind", () => {
    expect(relativeWindFrom(0, 90)).toBe(90);
    expect(driftWay(90)).toBe("Right-to-Left");
    expect(relativeWindFrom(0, 270)).toBe(270);
    expect(driftWay(270)).toBe("Left-to-Right");
    expect(relativeWindFrom(90, 90)).toBe(0);
    expect(driftWay(0)).toBe("Head/tail");
  });

  it("starts blank until a firearm was actually saved", () => {
    expect(blankSession().gunId).toBe("");
    expect(blankSession().loadId).toBe("");
    const stored = { gunId: "f-014", loadId: "a-029" } as Session;
    expect(resolveStartupSession({ ...DEFAULT_SETTINGS, startup: "blank" }, stored).gunId).toBe("");
    expect(resolveStartupSession({ ...DEFAULT_SETTINGS, startup: "last" }, null).gunId).toBe("");
    expect(resolveStartupSession({ ...DEFAULT_SETTINGS, startup: "last" }, stored).gunId).toBe("f-014");
    expect(GAME).toHaveLength(53);
  });

  it("maps live weather humidity into the session", () => {
    const conditions = {
      latitude: 41.12,
      longitude: -73.98,
      altitudeFt: 600,
      altitudeSource: "gps",
      offline: false,
      tempF: 59,
      windMph: 10,
      windFromDeg: 90,
      humidity: 62,
      pressureInHg: 29.92,
      weatherNote: null,
    } as FieldConditions;
    expect(sessionFromWeather(conditions).humidity).toBe("62");
    expect(sessionFromWeather({ ...conditions, humidity: null }).humidity).toBeUndefined();
    const notes = writeGunNote(writeGunNote({}, "f-014", { zeroYd: "100" }), "f-007", { zeroYd: "50" });
    expect(notes["f-014"]?.zeroYd).toBe("100");
    expect(notes["f-007"]?.zeroYd).toBe("50");
    expect(writeGunNote(notes, "f-007", { customMv: "2400" })["f-014"]).toEqual({ ...emptyNote(), zeroYd: "100" });
    expect(DEFAULT_SETTINGS.appMode).toBe("hunting");
  });

  it("stores chrono and accuracy on the rifle and load, and lets accuracy change ethical range", () => {
    const note = { ...emptyNote(), customMv: "2195" };
    let safe = { ...DEFAULT_SAFE, notes: { [XPR_ID]: note } };
    expect(pairChrono(safe, XPR_ID, POWER_SHOK_ID, note)).toBe(2195);
    safe = writeLoadTune(safe, XPR_ID, POWER_SHOK_ID, { chronoMv: "2300", moa: "0.4" });
    expect(pairChrono(safe, XPR_ID, POWER_SHOK_ID, note)).toBe(2300);
    expect(pairChrono(safe, XPR_ID, "a-001", note)).toBe(2195);
    expect(pairMoa(safe, XPR_ID, POWER_SHOK_ID)).toBe(0.4);
    expect(safe.notes[XPR_ID]?.customMv).toBe("2195");
    const gun = gunById(XPR_ID);
    const load = loadById(POWER_SHOK_ID)!;
    const catalog = evaluateSuitability(gun, load, 59, 600, 100, 29.92, 2195, 0, 50);
    const tuned = evaluateSuitability({ ...gun, group: 0.4 }, load, 59, 600, 100, 29.92, 2195, 0, 50);
    expect(tuned.some((row, index) => row.maxEth !== catalog[index]?.maxEth)).toBe(true);
    const other = writeLoadTune(safe, "f-007", POWER_SHOK_ID, { chronoMv: "2500" });
    expect(other.loadData[XPR_ID]?.[POWER_SHOK_ID]?.chronoMv).toBe("2300");
  });
});

describe("catalog safety and caliber families", () => {
  it("has the full catalog and the drag table", () => {
    expect(GUNS).toHaveLength(111);
    expect(LOADS).toHaveLength(300);
    expect(DRAG).toHaveLength(57);
    expect(SPECIES_ROWS).toHaveLength(53);
    expect(CALIBERS.length).toBeGreaterThan(40);
    expect(JSON.stringify(GUNS)).not.toMatch(/s\/n/i);
  });

  it("hides high-pressure loads on Std-Pressure Only firearms and pools .223 with 5.56", () => {
    const older = GUNS.filter((g) => g.std);
    expect(older).toHaveLength(5);
    for (const gun of older) {
      const shown = compatibleLoads(gun);
      expect(shown.length).toBeGreaterThan(0);
      expect(shown.some((l) => l.hp)).toBe(false);
    }
    const mini = GUNS.find((g) => g.name.includes("Mini-14"))!;
    const shown = compatibleLoads(mini);
    expect(shown.some((l) => l.name === "Federal 62 Fusion (5.56)")).toBe(false);
    expect(shown.some((l) => l.name === "Federal 55 Trophy Copper (.223)")).toBe(true);
    expect(shown.some((l) => l.name === "PMC 55 FMJ-BT (.223)")).toBe(true);
    const ar = GUNS.find((g) => g.name === "AR15 5.56")!;
    const arLoads = compatibleLoads(ar);
    expect(arLoads.some((l) => l.cal === ".223")).toBe(true);
    expect(arLoads.some((l) => l.hp)).toBe(true);
    expect(isHuntingLoad("Federal 180 Power-Shok (.350Leg)")).toBe(true);
    expect(isHuntingLoad("PMC 55 FMJ-BT (.223)")).toBe(false);
  });
});

describe("holds, clock, and units", () => {
  it("turns the wind clock into a crosswind angle", () => {
    expect(clockToDeg(12)).toBe(0);
    expect(clockToDeg(3)).toBe(90);
    expect(clockToDeg(9)).toBe(270);
    expect(clockToDeg(6)).toBe(180);
  });

  it("converts a low, right impact into turret clicks", () => {
    const up = sightInClicks(2.5, 100, 0.25, "MOA");
    const left = sightInClicks(1, 100, 0.25, "MOA");
    expect(round(up, 2)).toBe(9.55);
    expect(round(left, 2)).toBe(3.82);
    expect(sightInClicks(0, 100, 0.125, "MOA")).toBe(0);
    expect(round(turretClicks(2, 0.25), 2)).toBe(8);
  });

  it("converts temperature, distance, wind, and pressure", () => {
    expect(round(fToC(59), 2)).toBe(15);
    expect(round(cToF(15), 2)).toBe(59);
    expect(round(yardsToMeters(100), 2)).toBe(91.44);
    expect(round(metersToYards(91.44), 2)).toBe(100);
    expect(round(mphToKmh(10), 2)).toBe(16.09);
    expect(round(kmhToMph(16.09344), 2)).toBe(10);
    expect(round(inHgToHpa(29.92), 2)).toBe(1013.21);
    expect(round(hpaToInHg(inHgToHpa(29.92)), 2)).toBe(29.92);
  });

  it("rounds GPS coordinates before a weather request", () => {
    expect(roundCoordinate(41.1234)).toBeCloseTo(41.12, 5);
    expect(roundCoordinate(-73.987)).toBeCloseTo(-73.98, 5);
    expect(Math.abs(roundCoordinate(41.1234) - 41.1234)).toBeGreaterThan(0);
  });
});
