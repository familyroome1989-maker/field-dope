import { describe, expect, it } from "vitest";
import { GUNS, LOADS, compatibleLoads, customGun, customLoad, gunById, isBlockedPair, type CustomLoadData, type Gun } from "./catalog";
import { SAAMI_SPEED_BLOCK_REASON, SPEED_BLOCK_REASON, checkPair, saamiCeiling, speedCaution } from "./safety";
import { evaluateSuitability } from "./suitability";
import { computeMpbrDetail, solveCard } from "./solver";
import { sanitizeSafe } from "../storage";
import { pairState } from "../model";

const cl = (o: Partial<CustomLoadData> & Pick<CustomLoadData, "name" | "cal" | "wt" | "mv">): CustomLoadData => ({ id: "cl-s", bc: 0.4, drag: "G1", hp: false, kind: "expanding", lead: false, ...o });
const rem742 = gunById("f-007");

describe("custom loads above the SAAMI ceiling on Std-Pressure Only firearms", () => {
  it("hard-blocks a fast custom .30-06 load on the Remington 742", () => {
    const ceiling = saamiCeiling(".30-06", 150, rem742.barrel)!.ceiling;
    const hot = customLoad(cl({ name: "150 gr hot handload", cal: ".30-06", wt: 150, mv: ceiling + 200 }));
    expect(rem742.std).toBe(true);
    expect(isBlockedPair(rem742, hot)).toBe(true);
    expect(compatibleLoads(rem742, [hot])).toHaveLength(0);
    expect(checkPair(rem742, hot)).toMatchObject({ blocked: true, blockReason: SAAMI_SPEED_BLOCK_REASON });
    expect(evaluateSuitability(rem742, hot, 59, 0, 100).every((r) => r.verdict === "Unsafe (Fast Custom Load)")).toBe(true);
    expect(solveCard({ gun: rem742, load: hot, zeroYd: 100, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, maxYd: 300, inclineDeg: 0, windMph: 0, windDirDeg: 0, unit: "MOA" })).toBeNull();
    expect(computeMpbrDetail(rem742, hot, 59, 0, 6)).toBeNull();
    expect(pairState(rem742, hot, sanitizeSafe(null)).ok).toBe(false);
  });

  it("allows a custom .30-06 load at or under the SAAMI limit", () => {
    const ok = customLoad(cl({ name: "150 gr handload", cal: ".30-06", wt: 150, mv: 2900 }));
    expect(isBlockedPair(rem742, ok)).toBe(false);
    expect(checkPair(rem742, ok).blocked).toBe(false);
  });

  it("does not block a normal handload only because the barrel is short", () => {
    // The 742 has a 22 in barrel against a 24 in test barrel, so its caution ceiling is 70 fps lower.
    const short = saamiCeiling(".30-06", 150, 22)!.ceiling;
    const full = saamiCeiling(".30-06", 150, 24)!.ceiling;
    expect(full).toBe(short + 70);
    const between = customLoad(cl({ name: "150 gr handload", cal: ".30-06", wt: 150, mv: short + 30 }));
    expect(isBlockedPair(rem742, between)).toBe(false);
    const over = customLoad(cl({ name: "150 gr handload", cal: ".30-06", wt: 150, mv: full + 1 }));
    expect(isBlockedPair(rem742, over)).toBe(true);
  });

  it("applies to a custom gun answered standard-pressure only, and not to one answered modern", () => {
    const base = { maker: "Old", model: "Rifle", cal: ".30-06", barrel: 22, twist: 10, sh: 1.5, click: 0.25, unit: "MOA" as const, zero: 100 };
    const old: Gun = customGun({ ...base, id: "cg-old", std: true });
    const modern: Gun = customGun({ ...base, id: "cg-new", std: false });
    const hot = customLoad(cl({ name: "hot", cal: ".30-06", wt: 150, mv: 3500 }));
    expect(isBlockedPair(old, hot)).toBe(true);
    expect(isBlockedPair(modern, hot)).toBe(false);
    expect(speedCaution(modern, hot, hot.mv, 0)).toMatch(/SAAMI/);
  });

  it("blocks a custom load on a Std-Pressure gun when a saved or trued speed is too fast, even if the typed speed is fine", () => {
    const ok = customLoad(cl({ name: "150 gr handload", cal: ".30-06", wt: 150, mv: 2900 }));
    const chrono = { ...sanitizeSafe(null), loadData: { [rem742.id]: { [ok.id]: { chronoMv: "3500" } } } };
    const st = pairState(rem742, ok, chrono);
    expect(st.ok).toBe(false);
    expect(st.pair).toMatchObject({ blocked: true, cautions: [] });
    expect(st.pair.blockReason).toMatch(/Std-Pressure Only firearm.*fps limit/);
    const trued = pairState(rem742, ok, { ...sanitizeSafe(null), loadData: { [rem742.id]: { [ok.id]: { trueMv: "3500" } } } });
    expect(trued.pair.blocked).toBe(true);
    const fine = pairState(rem742, ok, { ...sanitizeSafe(null), loadData: { [rem742.id]: { [ok.id]: { chronoMv: "2950" } } } });
    expect(fine.pair.blocked).toBe(false);
  });

  it("uses the barrel-adjusted ceiling for a saved, chrono, or trued speed on a custom load", () => {
    const short = saamiCeiling(".30-06", 150, 22)!.ceiling;
    const full = saamiCeiling(".30-06", 150, 24)!.ceiling;
    // Typed at a speed between the adjusted and the unadjusted limit: allowed (load-manual data).
    const typed = customLoad(cl({ name: "150 gr handload", cal: ".30-06", wt: 150, mv: short + 30 }));
    expect(isBlockedPair(rem742, typed)).toBe(false);
    expect(pairState(rem742, typed, sanitizeSafe(null)).pair.blocked).toBe(false);
    // The same speed saved from the user's own 22 in barrel: blocked.
    const saved = { ...sanitizeSafe(null), loadData: { [rem742.id]: { [typed.id]: { chronoMv: String(short + 30) } } } };
    expect(pairState(rem742, typed, saved).pair).toMatchObject({ blocked: true, cautions: [] });
    const trued = { ...sanitizeSafe(null), loadData: { [rem742.id]: { [typed.id]: { trueMv: String(full - 10) } } } };
    expect(pairState(rem742, typed, trued).pair.blocked).toBe(true);
    // A saved speed at or under the adjusted limit is not blocked.
    const okSaved = { ...sanitizeSafe(null), loadData: { [rem742.id]: { [typed.id]: { chronoMv: String(short) } } } };
    expect(pairState(rem742, typed, okSaved).pair.blocked).toBe(false);
  });

  it("does not apply the barrel-adjusted block to a modern firearm", () => {
    const modern = GUNS.find((g) => g.cal === ".30-06" && !g.std)!;
    const typed = customLoad(cl({ name: "150 gr handload", cal: ".30-06", wt: 150, mv: 2900 }));
    const saved = { ...sanitizeSafe(null), loadData: { [modern.id]: { [typed.id]: { chronoMv: "3600" } } } };
    expect(pairState(modern, typed, saved).pair.blocked).toBe(false);
  });

  it("keeps STRONG CAUTION for a factory load up to 5% over the limit, and blocks beyond that", () => {
    const load = LOADS.find((l) => l.id === "a-017")!;
    const ceiling = saamiCeiling(load.cal, load.wt, rem742.barrel)!.ceiling;
    const mk = (mv: number) => ({ ...sanitizeSafe(null), loadData: { [rem742.id]: { [load.id]: { chronoMv: String(mv) } } } });
    expect(isBlockedPair(rem742, load)).toBe(false);
    const near = pairState(rem742, load, mk(ceiling + 40));
    expect(near.pair.blocked).toBe(false);
    expect(near.pair.cautions.join(" ")).toMatch(/STRONG CAUTION/);
    expect(near.ok).toBe(true);
    const far = pairState(rem742, load, mk(3800));
    expect(far.pair.blocked).toBe(true);
    expect(far.pair.cautions).toEqual([]);
    expect(far.ok).toBe(false);
  });

  it("still uses the factory-speed reason where SAAMI lists no velocity", () => {
    const hot = customLoad(cl({ name: "fast 32 gr", cal: ".22LR", wt: 32, mv: 1640 }));
    expect(checkPair(gunById("f-080"), hot).blockReason).toBe(SPEED_BLOCK_REASON);
  });

  it("never blocks a factory catalog load through the custom-load speed rule", () => {
    for (const g of GUNS.filter((x) => x.std)) for (const l of LOADS) if (!l.hp && !l.modernOnly) expect(isBlockedPair(g, l), g.id + " " + l.id).toBe(false);
  });
});
