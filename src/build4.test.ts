import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GUNS, LOADS, compatibleLoads, makerCompletion, isBlockedPair, type Gun, type Load } from "./ballistics/catalog";
import { isTargetOnlyLoad } from "./ballistics/expansion";
import { POINT_BLANK_MAX_YD, pointBlankAtZero, solveTrajectory, densityRatio, speedOfSound, effectiveMv } from "./ballistics/solver";
import { dopeCsv, dopeLegend, pointBlankText } from "./exporting";
import { clampNote, clampToRange } from "./components/MeasureField";
import { completionRest } from "./components/Clear";
import { DEFAULT_SETTINGS, clearedSafe, clearedSelections, exportBackup, parseBackup, resolveStartupSession, sanitizeSafe, startupSafe, updateCustomGun, writeLoadTune, type SafeData } from "./storage";

const gun65 = GUNS.find((g) => g.cal === "6.5CM" && !g.std)!;
const load65 = compatibleLoads(gun65, LOADS).find((l) => l.hunt && !l.hp && !isBlockedPair(gun65, l))!;

function savedSafe(): SafeData {
  let safe = sanitizeSafe({
    ownedIds: [GUNS[0].id],
    caliber: "6.5CM",
    myGameIds: ["whitetail"],
    customGuns: [{ id: "cg-1", maker: "Acme", model: "AR", cal: ".223", barrel: 16, twist: 8, sh: 2.6, click: 0.25, unit: "MOA", zero: 100, std: false, chamber: "223rem" }],
    customLoads: [{ id: "cl-1", name: "Test 150 gr handload", cal: ".30-06", wt: 150, bc: 0.4, drag: "G1", mv: 2800, hp: false, kind: "expanding", lead: false }],
    notes: { [GUNS[0].id]: { zeroYd: "200", sightHeightIn: "", customMv: "", clickValue: "", turretUnit: "", notes: "cold bore low" } },
    hpAccepted: ["cg-1"],
  });
  safe = writeLoadTune(safe, gun65.id, load65.id, { chronoMv: "2700" });
  return safe;
}

describe("caliber filter at startup", () => {
  it("starts cleared with Blank fields and is kept with Remember last used", () => {
    const safe = savedSafe();
    expect(safe.caliber).toBe("6.5CM");
    expect(startupSafe({ startup: "blank" }, safe).caliber).toBeNull();
    expect(startupSafe({ startup: "last" }, safe).caliber).toBe("6.5CM");
  });
  it("leaves everything else in the safe alone and keeps old backups readable", () => {
    const safe = savedSafe();
    const blank = startupSafe({ startup: "blank" }, safe);
    expect({ ...blank, caliber: safe.caliber }).toEqual(safe);
    const restored = parseBackup(JSON.stringify(exportBackup(DEFAULT_SETTINGS, safe, resolveStartupSession(DEFAULT_SETTINGS, null, safe))));
    expect(restored?.safe.caliber).toBe("6.5CM");
    expect(parseBackup(JSON.stringify({ kind: "field-dope", safe: { calibers: [".308 Win"] } }))?.safe.caliber).toBe(".308 Win");
  });
  it("the app uses it when it loads the safe", () => {
    const src = readFileSync("src/model.tsx", "utf8");
    expect(src).toContain("startupSafe(loadSettings(), loadSafe())");
  });
});

describe("Clear all", () => {
  it("clears the selections and searches only", () => {
    expect(clearedSelections()).toEqual({ gunId: "", loadId: "", compareGunId: "", compareLoadId: "", makerFilter: "All", gunSearch: "", loadSearch: "" });
  });
  it("does not touch saved guns, loads, notes, tunes, or game picks; only the caliber filter", () => {
    const safe = savedSafe();
    const after = clearedSafe(safe);
    expect(after.caliber).toBeNull();
    expect(after.customGuns).toBe(safe.customGuns);
    expect(after.customLoads).toBe(safe.customLoads);
    expect(after.notes).toBe(safe.notes);
    expect(after.loadData).toBe(safe.loadData);
    expect(after.ownedIds).toBe(safe.ownedIds);
    expect(after.myGameIds).toBe(safe.myGameIds);
    expect(after.hpAccepted).toBe(safe.hpAccepted);
    expect({ ...after, caliber: safe.caliber }).toEqual(safe);
  });
});

describe("backup export", () => {
  it("goes through the same native share path as the CSV export, not a browser-only download", () => {
    const src = readFileSync("src/panels.tsx", "utf8");
    const start = src.indexOf("async function download()");
    const body = src.slice(start, src.indexOf("\n  }\n", start));
    expect(start).toBeGreaterThan(0);
    expect(body).toContain("shareText(");
    expect(body).toContain("exportBackup(");
    expect(body).not.toContain("createObjectURL");
    expect(body).not.toContain(".download =");
    const exp = readFileSync("src/exporting.ts", "utf8");
    expect(exp).toContain('import("@capacitor/filesystem")');
    expect(exp).toContain('import("@capacitor/share")');
  });
});

describe("point-blank range at the user's own zero", () => {
  const at = (zero: number, vital: number) => pointBlankAtZero(gun65, load65, 59, 0, vital, zero);
  it("uses the zero it is given and never suggests another", () => {
    const pb = at(100, 8)!;
    expect(pb.zeroYd).toBe(100);
    expect(pb.halfIn).toBe(4);
    expect(pb.nearYd).toBe(0);
    expect(pb.farYd).toBeGreaterThan(200);
    expect(pb.farYd).toBeLessThan(400);
    expect(pb.exit).toBe("low");
    const text = pointBlankText(pb, 8, "yd");
    expect(text).toMatch(/^With your 100 yd zero, hold dead-on from 0 to \d+ yd\. The bullet stays within 4 in of your aim \(8 in vital zone\)\./);
    expect(text).not.toMatch(/re-zero|best zero|425/i);
  });
  it("the far end is where the path really crosses half the vital zone below the aim", () => {
    const pb = at(100, 8)!;
    const em = effectiveMv(gun65, load65, 59, null);
    const sol = solveTrajectory(em.mv, load65.drag === "G7" ? load65.g7 : load65.g1, load65.drag === "G7", densityRatio(59, 0, 50, 29.92), speedOfSound(59), 100, gun65.sh, 1000);
    const near = sol.traj.reduce((best, p) => (Math.abs(p.s / 3 - pb.farYd) < Math.abs(best.s / 3 - pb.farYd) ? p : best));
    expect(near.n * 12).toBeCloseTo(-4, 0);
  });
  it("is not cut off by a search limit: a 24 in zone goes past 500 yd, and only a true cap says beyond", () => {
    const pb = at(100, 24)!;
    expect(pb.capped).toBe(false);
    expect(Math.round(pb.farYd)).not.toBe(500);
    expect(pb.farYd).toBeLessThan(POINT_BLANK_MAX_YD);
    const capped = { ...pb, farYd: POINT_BLANK_MAX_YD, exit: "none" as const, capped: true };
    expect(pointBlankText(capped, 24, "yd")).toContain("to beyond 1500 yd");
  });
  it("a zero whose path rises above the zone says where to hold low, instead of suggesting a new zero", () => {
    // 4 in vital zone: with the 1.5 in default sight height the 25 yd zero rises just under 3 in.
    const pb = at(25, 4)!;
    expect(pb.exit).toBe("high");
    expect(pb.rejoin).toBeTruthy();
    expect(pb.rejoin!.highToYd).toBeGreaterThan(pb.farYd);
    expect(pb.rejoin!.backInToYd).toBeGreaterThan(pb.rejoin!.highToYd);
    const text = pointBlankText(pb, 4, "yd");
    expect(text).toMatch(/^With your 25 yd zero, the bullet stays within 2 in of your aim \(4 in vital zone\) from 0 to \d+ yd and again from \d+ to \d+ yd\. In between it rises up to [\d.]+ in high, so hold low there\.$/);
  });
  it("gives nothing for a blocked pair", () => {
    const g = GUNS.find((x) => x.std && compatibleLoads({ ...x, std: false }, LOADS).some((l) => l.hp))!;
    const hot = compatibleLoads({ ...g, std: false }, LOADS).find((l) => l.hp)!;
    expect(isBlockedPair(g, hot)).toBe(true);
    expect(pointBlankAtZero(g, hot, 59, 0, 8, 100)).toBeNull();
  });
});

describe("FMJ, target, and match loads on the Game tab", () => {
  const fmj = LOADS.find((l) => /\bFMJ\b/.test(l.name) && !/rimfire|\.22/i.test(l.cal))!;
  it("are target-only; hunting bullets and rimfire solids are not", () => {
    expect(fmj).toBeTruthy();
    expect(isTargetOnlyLoad(fmj)).toBe(true);
    expect(isTargetOnlyLoad(load65)).toBe(false);
    const rimSolid = LOADS.find((l) => l.cal === ".22LR" && /solid|LRN/i.test(l.name));
    if (rimSolid) expect(isTargetOnlyLoad(rimSolid)).toBe(false);
  });
  it("the Game tab shows targets and one not-for-hunting line instead of the animal list", () => {
    const src = readFileSync("src/panels.tsx", "utf8");
    const game = src.slice(src.indexOf("export function GamePanel()"), src.indexOf("const summaryPool"));
    expect(game).toContain("isTargetOnlyLoad(field.load)");
    expect(game).toContain("Paper and steel targets");
    expect(game).toContain("Not for hunting");
  });
});

describe("vital zone range hint", () => {
  it("notes a clamped value and stays quiet inside the range", () => {
    expect(clampToRange(1, [2, 24])).toEqual({ value: 2, clamped: true });
    expect(clampNote(1, [2, 24], "in")).toBe("Kept within 2–24 in: 1 became 2.");
    expect(clampNote(30, [2, 24], "in")).toBe("Kept within 2–24 in: 30 became 24.");
    expect(clampNote(8, [2, 24], "in")).toBeNull();
  });
  it("the vital zone field shows its range", () => {
    expect(readFileSync("src/panels.tsx", "utf8")).toContain('range={[2, 24]} rangeUnit="in"');
  });
});

describe("maker type-ahead", () => {
  it("completes R to Remington and Ru to Ruger", () => {
    expect(makerCompletion("R", ["Ruger", "Remington", "Rossi"])).toBe("Remington");
    expect(makerCompletion("Ru", ["Ruger", "Remington", "Rossi"])).toBe("Ruger");
    expect(makerCompletion("ruger", ["Ruger"])).toBeNull();
    expect(makerCompletion("", ["Ruger"])).toBeNull();
    expect(makerCompletion("zz", ["Ruger"])).toBeNull();
    expect(completionRest("ru", "Ruger")).toBe("ger");
  });
  it("knows the catalog makers", () => {
    expect(makerCompletion("Rem")).toBe("Remington");
  });
});

describe("editing a saved custom firearm", () => {
  it("changes the barrel stamp without touching anything else", () => {
    const safe = savedSafe();
    const next = updateCustomGun(safe, "cg-1", { chamber: "556" });
    expect(next.customGuns[0]).toEqual({ ...safe.customGuns[0], chamber: "556" });
    expect(next.hpAccepted).toEqual(safe.hpAccepted);
  });
  it("Yes (standard pressure only) takes effect at once; No needs the disclaimer again", () => {
    const safe = savedSafe();
    const std = updateCustomGun(safe, "cg-1", { std: true });
    expect(std.customGuns[0].std).toBe(true);
    const modern = updateCustomGun(std, "cg-1", { std: false });
    expect(modern.customGuns[0].std).toBe(false);
    expect(modern.hpAccepted).not.toContain("cg-1");
  });
  it("ignores unknown ids", () => {
    const safe = savedSafe();
    expect(updateCustomGun(safe, "nope", { std: true })).toBe(safe);
  });
});

describe("legend for short column headers", () => {
  it("explains TOF, units, clicks, and shading when shown", () => {
    const text = dopeLegend({ distUnit: "yd", adjUnit: "MOA", click: 0.25, turretUnit: "MOA", shaded: true });
    expect(text).toContain("TOF = time of flight in seconds");
    expect(text).toContain("Clicks = turret clicks (0.25 MOA each)");
    expect(text).toContain("inches");
    expect(text).toContain("shaded rows are below the expansion speed");
    expect(dopeLegend({ distUnit: "m", adjUnit: "MIL", click: 0.1, turretUnit: "MIL" })).not.toContain("shaded");
  });
  it("the CSV ends with a key row", () => {
    const gun: Gun = gun65;
    const load: Load = load65;
    const csv = dopeCsv({ gun, load, rows: [], settings: { adjUnit: "MOA" }, zeroYd: 100, tempF: 59, altFt: 0, pressure: 29.92, humidity: 50, windMph: 0, incline: 0, distBasis: "los", minExp: null, pair: null });
    const last = csv.trim().split("\n").pop()!;
    expect(last).toContain("Key:");
    expect(last).toContain("Time s = time of flight in seconds");
  });
});

describe("location note", () => {
  it("says location is only used while the app is open", () => {
    expect(readFileSync("src/panels.tsx", "utf8")).toContain("Location is only used while the app is open.");
  });
});
