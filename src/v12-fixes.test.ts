import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GUNS, LOADS, compatibleLoads, customLoad, isBlockedPair, loadById } from "./ballistics/catalog";
import { dopeRows, effectiveMv, headwindFps, pointBlankAtZero, solveCard, trueMuzzleVelocity, type CardInput } from "./ballistics/solver";
import { diameterFor, estimateBulletLengthIn, millerSg, stabilityCaution, stabilityFor, stabilityUnknown } from "./ballistics/stability";
import { DEFAULT_SETTINGS, resolveStartupSession, type Session } from "./storage";
import { evaluateSuitability } from "./ballistics/suitability";
import raw from "./catalog.json";

const read = (f: string) => readFileSync(f, "utf8");
const gun = GUNS.find((g) => g.id === "f-014")!;
const load = LOADS.find((l) => l.id === "a-029")!;
const base = (windDirDeg: number, windMph = 15): CardInput => ({ gun, load, tempF: 59, altFt: 0, pressureInHg: 29.92, zeroYd: 100, maxYd: 300, windMph, windDirDeg, unit: "MOA" });
const at = (input: CardInput, yd: number) => dopeRows({ ...input, stepYd: 100 }, solveCard(input)!).find((r) => r.yards === yd)!;

describe("head and tail wind", () => {
  it("12 o'clock is a headwind and 6 o'clock a tailwind", () => {
    expect(headwindFps(10, 0)).toBeCloseTo(14.6667, 3);
    expect(headwindFps(10, 180)).toBeCloseTo(-14.6667, 3);
    expect(headwindFps(10, 90)).toBe(0);
  });
  it("a headwind lowers 200 yd speed and adds drop; a tailwind does the opposite", () => {
    const calm = at(base(0, 0), 200);
    const head = at(base(0), 200);
    const tail = at(base(180), 200);
    expect(head.velocity).toBeLessThan(calm.velocity);
    expect(head.dropIn).toBeLessThan(calm.dropIn);
    expect(head.energy).toBeLessThan(calm.energy);
    expect(head.time).toBeGreaterThan(calm.time);
    expect(tail.velocity).toBeGreaterThan(calm.velocity);
    expect(tail.dropIn).toBeGreaterThan(calm.dropIn);
    expect(tail.time).toBeLessThan(calm.time);
  });
  it("3 and 9 o'clock match calm for speed and drop, and still drift", () => {
    const calm = at(base(0, 0), 200);
    for (const deg of [90, 270]) {
      const r = at(base(deg), 200);
      expect(Math.abs(r.velocity - calm.velocity)).toBeLessThan(0.5);
      expect(Math.abs(r.dropIn - calm.dropIn)).toBeLessThan(0.01);
      expect(Math.abs(r.driftIn)).toBeGreaterThan(1);
    }
  });
  it("shows ground speed: the muzzle row still starts at the muzzle speed, and the zero is set in calm air", () => {
    const head = solveCard(base(0))!;
    const calm = solveCard(base(0, 0))!;
    expect(head.sol.traj[0].v).toBe(calm.sol.traj[0].v);
    expect(head.sol.theta).toBe(calm.sol.theta);
  });
  it("expansion verdict input changes with wind direction", () => {
    const head = evaluateSuitability(gun, load, 59, 0, 100, 29.92, null, 0, 50, null, headwindFps(20, 0));
    const tail = evaluateSuitability(gun, load, 59, 0, 100, 29.92, null, 0, 50, null, headwindFps(20, 180));
    expect(head.length).toBe(tail.length);
    expect(read("src/model.tsx")).toContain("me.user ? me.fps : null, headFps);");
  });
});

describe("Compare", () => {
  it("starts the second round blank and drops the old auto-filled copy", () => {
    const s = resolveStartupSession(DEFAULT_SETTINGS, { gunId: "f-014", loadId: "a-029", compareGunId: "f-014", compareLoadId: "a-029" } as Session);
    expect(s.loadId).toBe("a-029");
    expect(s.compareLoadId).toBe("");
  });
  it("keeps a compare load the user picked", () => {
    const s = resolveStartupSession(DEFAULT_SETTINGS, { gunId: "f-014", loadId: "a-029", compareGunId: "f-014", compareLoadId: "a-027" } as Session);
    expect(s.compareLoadId).toBe("a-027");
  });
  it("changing a firearm clears the compare ammo, with no auto-fill", () => {
    const panels = read("src/panels.tsx");
    expect(panels).toContain('field.setSession({ compareGunId: e.target.value, compareLoadId: "" });');
    expect(read("src/model.tsx")).toContain('compareLoadId: shaped.id === field.session.gunId ? field.session.compareLoadId : "",');
    expect(read("src/model.tsx")).toContain("(compareLoads.find((l) => l.id === session.compareLoadId) ?? null)");
  });
  it("has a ✕ on each field and a Clear all", () => {
    const panels = read("src/panels.tsx");
    expect(panels).toContain('<InputRow label="compare firearm"');
    expect(panels).toContain('<InputRow label="compare ammo"');
    expect(panels).toContain("onClick={clearCompare}");
  });
});

describe("Sight-in starts blank", () => {
  it("has no seeded numbers and drops the old seed", () => {
    const fresh = resolveStartupSession(DEFAULT_SETTINGS, { gunId: "f-014", loadId: "a-029" } as Session);
    expect([fresh.sightRange, fresh.sightLow, fresh.sightRight]).toEqual(["", "", ""]);
    const old = resolveStartupSession(DEFAULT_SETTINGS, { gunId: "f-014", loadId: "a-029", sightRange: "100", sightLow: "2.5", sightRight: "1" } as Session);
    expect([old.sightRange, old.sightLow, old.sightRight]).toEqual(["", "", ""]);
    const mine = resolveStartupSession(DEFAULT_SETTINGS, { gunId: "f-014", loadId: "a-029", sightRange: "50", sightLow: "1.5", sightRight: "0" } as Session);
    expect([mine.sightRange, mine.sightLow, mine.sightRight]).toEqual(["50", "1.5", "0"]);
  });
  it("shows gray examples, no clicks until filled, and Clear all empties it", () => {
    const panels = read("src/panels.tsx");
    expect(panels).toContain('placeholder="e.g. 100"');
    expect(panels).toContain("{!sightReady ? <p className=\"hint\">");
    expect(read("src/model.tsx")).toContain('...clearedSelections(), sightRange: "", sightLow: "", sightRight: ""');
  });
});

describe("Reset truing", () => {
  it("also clears the come-up or drop field and the distance", () => {
    expect(read("src/panels.tsx")).toContain('field.setSession({ trueRange: "", trueObserved: "", trueKind: "angle" }); setMsg("Truing reset.");');
  });
});

describe("firearm wording", () => {
  it("uses firearm, not rifle, for the gun", () => {
    const screens = read("src/screens.tsx");
    expect(screens).toContain('"Choose firearm and load"');
    expect(screens).toContain('["setup", "Firearm"]');
    expect(screens).not.toMatch(/Choose rifle|Pick your rifle|No rifle chosen|"Rifle"\]/);
    expect(read("src/storage.ts")).toContain('label: "Rig > Firearm"');
    expect(read("public/support.html")).not.toContain("Rig &gt; Rifle");
  });
  it("shows one button when no firearm is chosen", () => {
    expect(read("src/screens.tsx")).toMatch(/\{gun \? \(\s*<button[\s\S]*?className="ghost small"/);
  });
});

describe("twist-rate stability", () => {
  it("matches the Miller rule for a known case", () => {
    // .308, 168 gr, 1.215 in long, 1:12 twist: about 1.6 at 2,800 fps standard air.
    expect(millerSg(168, 0.308, 1.215, 12)).toBeGreaterThan(1.5);
    expect(millerSg(168, 0.308, 1.215, 12)).toBeLessThan(1.75);
  });
  it("estimates length on the long side (Federal lists 0.990 in for its 180 gr .350 Legend)", () => {
    expect(estimateBulletLengthIn(180, 0.355, "Federal 180 Power-Shok (.350Leg)")).toBeGreaterThanOrEqual(0.99);
  });
  it("adds no caution to any factory load in a factory firearm (no false alarms)", () => {
    for (const g of GUNS) for (const l of compatibleLoads(g, LOADS)) {
      if (isBlockedPair(g, l)) continue;
      expect(stabilityCaution(g, l, effectiveMv(g, l, 59).mv), g.name + " / " + l.name).toBeNull();
    }
  });
  it("cautions on a slow twist, stronger below 1.0, and never blocks", () => {
    const smk = LOADS.find((l) => l.id === "a-004")!;
    const ar = GUNS.find((g) => g.cal === smk.cal)!;
    const slow = { ...ar, id: "c-test", twist: 12, custom: true };
    const s = stabilityFor(slow, smk, smk.mv)!;
    expect(s.sg).toBeLessThan(1.0);
    expect(stabilityCaution(slow, smk, smk.mv)).toMatch(/^Twist may be too slow/);
    const mid = { ...slow, twist: 10 };
    expect(stabilityCaution(mid, smk, smk.mv)).toMatch(/^Marginal twist/);
    expect(solveCard({ ...base(90), gun: slow, load: smk })).not.toBeNull();
  });
  it("checks custom loads in any barrel", () => {
    const heavy = customLoad({ id: "u-1", name: "220 gr handload", cal: ".308", wt: 220, bc: 0.6, drag: "G1", mv: 2400, kind: "expanding" } as Parameters<typeof customLoad>[0]);
    const g308 = { ...GUNS.find((g) => g.cal === ".308")!, twist: 14 };
    expect(stabilityCaution(g308, heavy, 2400)).not.toBeNull();
  });
  it("shows in the existing caution banner for the main pair and Compare", () => {
    const model = read("src/model.tsx");
    expect(model).toContain("pair: pairShown,");
    expect(model).toContain("withSpeedCaution(compareChecked, stabilityCaution(");
  });
});

describe("test-barrel audit", () => {
  it("keeps the maker's published test barrels", () => {
    const ammo = (raw as { ammo: { id: string; refBarrelIn: number }[] }).ammo;
    const ref = (id: string) => ammo.find((a) => a.id === id)!.refBarrelIn;
    expect(ref("a-029")).toBe(16); // Federal 350LA: 16 in
    expect(ref("a-026")).toBe(24); // Hornady 165 FTX .350 Legend: 24 in
    expect(ref("a-031")).toBe(4); // Federal AE9AP: 4 in
    expect(ref("a-035")).toBe(4); // Federal AE357A: 4 in (vented)
    expect(loadById("a-029")!.ref).toBe(16);
  });
});

describe("Gemini build 6 review", () => {
  const tIn = (headFps: number) => ({ gun, load, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, zeroYd: 100, rangeYd: 300, observed: 0, unit: "MOA" as const, headFps });
  it("truing uses the along-range wind: a headwind day trues higher than calm for the same observed come-up", () => {
    const calmCard = solveCard({ ...base(90), maxYd: 300 })!;
    const observed = dopeRows({ ...base(90), maxYd: 300, stepYd: 100 }, calmCard).find((r) => r.yards === 300)!.elev;
    const calm = trueMuzzleVelocity({ ...tIn(0), observed })!;
    const head = trueMuzzleVelocity({ ...tIn(headwindFps(20, 0)), observed })!;
    const tail = trueMuzzleVelocity({ ...tIn(headwindFps(20, 180)), observed })!;
    expect(head.mv59).toBeGreaterThan(calm.mv59 + 5);
    expect(tail.mv59).toBeLessThan(calm.mv59 - 5);
    expect(read("src/panels.tsx")).toContain("headFps: headwindFps(field.windMph, field.windDeg) });");
  });
  it("point-blank at the current zero follows head and tail wind", () => {
    const pb = (h: number) => pointBlankAtZero(gun, load, 59, 0, 6, 200, 29.92, null, 50, h)!.farYd;
    expect(pb(headwindFps(20, 0))).toBeLessThan(pb(0));
    expect(pb(headwindFps(20, 180))).toBeGreaterThan(pb(0));
    expect(pb(headwindFps(20, 90))).toBeCloseTo(pb(0), 6);
    const model = read("src/model.tsx");
    expect(model).toContain("customMv, humidity, headFps) : null)");
    expect(model).toContain("safe.notes[compareRaw.id]), humidity, headFps)?.farYd");
  });
  it("custom firearms are twist-checked even at a factory twist; factory pairs on factory guns still are not", () => {
    const smk = LOADS.find((l) => l.id === "a-004")!;
    const ar = GUNS.find((g) => compatibleLoads(g, LOADS).some((l) => l.id === smk.id))!;
    expect(stabilityCaution(ar, smk, smk.mv)).toBeNull();
    const custom = { ...ar, id: "c-gun", twist: ar.twist, custom: true };
    const cg = { ...custom, twist: 10 };
    expect(stabilityCaution(cg, smk, smk.mv)).not.toBeNull();
    for (const g of GUNS) for (const l of compatibleLoads(g, LOADS)) {
      if (isBlockedPair(g, l) || g.custom) continue;
      expect(stabilityCaution(g, l, effectiveMv(g, l, 59).mv), g.name + " / " + l.name).toBeNull();
    }
  });
  it("finds a bullet diameter for a typed custom caliber, and reports when it can't be checked", () => {
    const mk = (cal: string, wt: number) => customLoad({ id: "u-" + cal, name: wt + " gr handload", cal, wt, bc: 0.4, drag: "G1", mv: 2600, kind: "expanding" } as Parameters<typeof customLoad>[0]);
    expect(diameterFor(mk(".257 Roberts", 117))).toBe(0.257);
    expect(diameterFor(mk(".338 Lapua Mag", 300))).toBe(0.338);
    const odd = mk("Mystery caliber", 150);
    expect(diameterFor(odd)).toBe(0);
    expect(stabilityUnknown(gun, odd)).toBe(true);
    expect(stabilityCaution(gun, odd, 2600)).toBeNull();
    expect(stabilityUnknown(gun, load)).toBe(false);
    expect(read("src/panels.tsx")).toContain("{field.twistUnchecked ? <p className=\"hint\" role=\"note\">{STABILITY_UNKNOWN_NOTE}</p> : null}");
  });
  it("Compare's clear button says Clear compare, and support says second-firearm compare", () => {
    expect(read("src/panels.tsx")).toContain("✕ Clear compare");
    expect(read("public/support.html")).toContain("a second-firearm compare");
    expect(read("public/support.html")).not.toMatch(/rifle/i);
  });
});

describe("Game region filter scopes Hunting today", () => {
  it("lists only animals in the chosen region, keeping today's animal from another region", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/panels.tsx", "utf8");
    expect(src).toContain('region === "All" ? field.todayGame : field.todayGame.filter((g) => g.region === region)');
    expect(src).not.toContain("my-game-manage");
  });
});
