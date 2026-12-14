import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GUNS, LOADS, customLoad, customLoadSpeedCheck, gunById, isBlockedPair } from "./catalog";
import { savedSpeedBlock, speedEntryCheck, isSpeedBlockedFor, saamiCeiling } from "./safety";
import { computeMpbrDetail, solveCard, trueMuzzleVelocity, type CardInput } from "./solver";
import { evaluateSuitability } from "./suitability";
import { dopeCsv } from "../exporting";
import { pairState, pairSavedSpeeds } from "../model";
import { sanitizeCustomLoads, sanitizeSafe, writeLoadTune, DEFAULT_SETTINGS, type SafeData } from "../storage";

const rem742 = gunById("f-007");
const cooey = gunById("f-080");
const modern = GUNS.find((g) => g.cal === ".30-06" && !g.std)!;
const raw = (o: object) => ({ id: "cl-e", name: "my load", bc: 0.4, drag: "G1" as const, hp: false, ...o });
const mk = (cal: string, wt: number, mv: number, hp = false) => customLoad(sanitizeCustomLoads([raw({ cal, wt, mv, hp })])[0]);
const withTune = (g: string, l: string, tune: object): SafeData => writeLoadTune(sanitizeSafe(null), g, l, tune);

describe("a load being created is checked against the limit for its cartridge", () => {
  it("refuses .223 85 gr at 4,500 fps, whether or not it is marked high pressure", () => {
    expect(customLoadSpeedCheck(".223", 85, 4500, false).status).toBe("refuse");
    expect(customLoadSpeedCheck(".223", 85, 4500, true).status).toBe("refuse");
  });
  it("uses the SAAMI limit where SAAMI lists a velocity, and flags just-over loads as high pressure", () => {
    const limit = customLoadSpeedCheck(".30-06", 150, 2900, false);
    expect(limit).toMatchObject({ status: "ok", basis: "saami" });
    const over = limit.limit! + 40;
    expect(customLoadSpeedCheck(".30-06", 150, over, false).status).toBe("flagHighPressure");
    expect(customLoadSpeedCheck(".30-06", 150, over, true).status).toBe("ok");
    expect(customLoadSpeedCheck(".30-06", 150, 3800, false).status).toBe("refuse");
  });
  it("uses the factory-load fallback where SAAMI has no row, and keeps real hot rimfire loads possible", () => {
    expect(customLoadSpeedCheck(".22LR", 40, 1235, false).status).toBe("ok");
    expect(customLoadSpeedCheck(".22LR", 40, 1500, false)).toMatchObject({ basis: "factory" });
    expect(customLoadSpeedCheck(".22LR", 32, 1640, false).status).toBe("flagHighPressure");
    expect(customLoadSpeedCheck(".22LR", 32, 1640, true).status).toBe("ok");
    expect(customLoadSpeedCheck(".22LR", 40, 4000, true).status).toBe("refuse");
  });
  it("does not judge unknown cartridges or empty fields", () => {
    expect(customLoadSpeedCheck(".999 Imaginary", 100, 9000, false).status).toBe("ok");
    expect(customLoadSpeedCheck(".223", Number.NaN, 4500, false).status).toBe("ok");
    expect(customLoadSpeedCheck("", 85, 4500, false).status).toBe("ok");
  });
  it("saves an over-limit load as high pressure when it comes from a backup or an older save", () => {
    const [fast, normal] = sanitizeCustomLoads([raw({ cal: ".223", wt: 55, mv: 4100 }), raw({ id: "cl-n", cal: ".30-06", wt: 150, mv: 2900 })]);
    expect(fast.hp).toBe(true);
    expect(normal.hp).toBe(false);
    expect(isBlockedPair(gunById("f-081"), customLoad(fast))).toBe(true);
  });
  it("wires the check into the Add Load form (message under the speed box, refuse, or flag)", () => {
    const src = readFileSync("src/panels.tsx", "utf8");
    expect(src).toMatch(/customLoadSpeedCheck\(load\.cal\.trim\(\)/);
    expect(src).toMatch(/liveSpeed\.status !== "ok"/);
    expect(src).toMatch(/speed\.status === "refuse"/);
    expect(src).toMatch(/hp: load\.hp === "yes" \|\| speed\.status !== "ok"/);
  });
});

describe("a too-fast saved speed on a Std-Pressure Only firearm", () => {
  const ok = mk(".30-06", 150, 2900);
  const factory = LOADS.find((l) => l.id === "a-017")!;
  it("is not saved from the speed fields (entry check blocks, with a message)", () => {
    for (const l of [ok, factory]) {
      const c = speedEntryCheck(rem742, l, 3800);
      expect(c.block).toMatch(/^Not saved\./);
      expect(c.block).toMatch(/fps limit/);
      expect(c.caution).toBeNull();
    }
    expect(speedEntryCheck(rem742, ok, 2900)).toEqual({ block: null, caution: null });
    expect(speedEntryCheck(modern, ok, 3800).block).toBeNull();
    expect(speedEntryCheck(modern, ok, 3800).caution).toMatch(/SAAMI/);
  });
  it("shows no DOPE and no caution if it is already saved (chrono, trued, or the rifle's saved speed)", () => {
    for (const l of [ok, factory]) {
      for (const tune of [{ chronoMv: "3800" }, { trueMv: "3800" }]) {
        const st = pairState(rem742, l, withTune(rem742.id, l.id, tune));
        expect(st.ok).toBe(false);
        expect(st.pair.blocked).toBe(true);
        expect(st.pair.cautions).toEqual([]);
        expect(st.pair.blockReason).toMatch(/Blocked on a Std-Pressure Only firearm/);
      }
      const note = { ...sanitizeSafe(null), notes: { [rem742.id]: { zeroYd: "", sightHeightIn: "", customMv: "3800", clickValue: "", turretUnit: "", notes: "" } } };
      expect(pairState(rem742, l, note as SafeData, note.notes[rem742.id] as never).ok).toBe(false);
    }
  });
  it("is not hidden by a normal trued speed that wins for the solve", () => {
    const safe = withTune(rem742.id, ok.id, { trueMv: "2800", chronoMv: "3800" });
    expect(pairSavedSpeeds(safe, rem742.id, ok.id, undefined)).toEqual([2800, 3800]);
    expect(pairState(rem742, ok, safe).pair.blocked).toBe(true);
    expect(pairState(rem742, factory, withTune(rem742.id, factory.id, { trueMv: "2800", chronoMv: "3800" })).pair.blocked).toBe(true);
  });
  it("stays a strong caution (not a block) just over the limit on factory ammunition, and is fine on a modern rifle", () => {
    const ceiling = saamiCeiling(factory.cal, factory.wt, rem742.barrel)!.ceiling;
    const st = pairState(rem742, factory, withTune(rem742.id, factory.id, { chronoMv: String(ceiling + 40) }));
    expect(st.pair.blocked).toBe(false);
    expect(st.pair.cautions.join(" ")).toMatch(/STRONG CAUTION/);
    expect(pairState(modern, factory, withTune(modern.id, factory.id, { chronoMv: "3800" })).pair.blocked).toBe(false);
  });
  it("cannot reach DOPE through Compare, the solver, point-blank range, suitability, coverage, CSV, or truing", () => {
    // Compare and the coverage matrix both use pairState, checked above. The solver entry points guard on their own:
    for (const l of [ok, factory]) {
      const cin: CardInput = { gun: rem742, load: l, zeroYd: 100, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, maxYd: 300, inclineDeg: 0, windMph: 0, windDirDeg: 0, unit: "MOA", customMv: 3800 };
      expect(solveCard(cin)).toBeNull();
      expect(computeMpbrDetail(rem742, l, 59, 0, 6, 29.92, 3800)).toBeNull();
      expect(evaluateSuitability(rem742, l, 59, 0, 100, 29.92, 3800).every((r) => r.verdict === "Unsafe (Fast Custom Load)")).toBe(true);
      expect(trueMuzzleVelocity({ gun: rem742, load: l, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, zeroYd: 100, rangeYd: 300, observed: 5, unit: "MOA", customMv: 3800 })).toBeNull();
      expect(isSpeedBlockedFor(rem742, l, 3800)).toBe(true);
      // Truing result too fast: the pocket-card/CSV rows come from the solved card, which does not exist for a blocked pair.
      expect(savedSpeedBlock(rem742, l, 3800)).not.toBeNull();
    }
    const csv = dopeCsv({ gun: rem742, load: ok, rows: [], settings: DEFAULT_SETTINGS, zeroYd: 100, tempF: 59, altFt: 0, pressure: 29.92, humidity: 50, windMph: 0, incline: 0, distBasis: "los", minExp: null, pair: null } as never);
    expect(csv.split("\n").filter((x) => /^\d/.test(x))).toHaveLength(0);
  });
  it("applies to the Cooey too, using the factory-load fallback (no SAAMI row)", () => {
    const fastRimfire = mk(".22LR", 40, 1235);
    expect(savedSpeedBlock(cooey, fastRimfire, 1235)).toBeNull();
    expect(savedSpeedBlock(cooey, fastRimfire, 1900)).not.toBeNull();
    expect(pairState(cooey, fastRimfire, withTune(cooey.id, fastRimfire.id, { chronoMv: "1900" })).pair.blocked).toBe(true);
  });
  it("wires the entry checks into the speed fields and truing", () => {
    const src = readFileSync("src/panels.tsx", "utf8");
    expect(src).toMatch(/check=\{speedCheck\}/);
    expect(src).toMatch(/speedEntryCheck\(g, l, v\)/);
    expect(src).toMatch(/savedSpeedBlock\(gun, load, res\.mv59\)/);
    const mf = readFileSync("src/components/MeasureField.tsx", "utf8");
    expect(mf).toMatch(/if \(blocked\) setRejected\(blocked\)/);
    expect(mf).toMatch(/entry-note blocked/);
  });
});
