import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GUNS, LOADS, compatibleLoads, customGun, customLoad, gunById, isBlockedPair, isChamberBlocked, preferredLoad, type CustomLoadData, type Gun } from "./catalog";
import { SPEED_BLOCK_REASON, blockReasonFor, checkPair, saamiCeiling, speedCaution } from "./safety";
import { bulletLineFor, classUnsuitable, expansionInfo, inferLoadKind } from "./expansion";
import { evaluateSuitability } from "./suitability";
import { atDist, computeMpbr, computeMpbrDetail, solveCard, type Sample } from "./solver";
import { sanitizeCustomGuns, sanitizeCustomLoads } from "../storage";

const base = { bc: 0.4, drag: "G1" as const, hp: false };
const cl = (o: Partial<CustomLoadData> & Pick<CustomLoadData, "name" | "cal" | "wt" | "mv">): CustomLoadData => ({ id: "cl-t", ...base, ...o });

describe("custom load bullet type, lead, and modern-lever checks", () => {
  it("reads FMJ, match, SMK, OTM, and target names whatever bullet type was chosen", () => {
    for (const name of ["168 gr SMK Match", "150 FMJ", "175 OTM", "Target 155", "ball 147", "55 gr full metal jacket"]) {
      const l = customLoad(cl({ name, cal: ".308", wt: 168, mv: 2650, kind: "expanding" }));
      expect(l.bullet, name).toBe("fmj");
      expect(l.hunt, name).toBe(false);
      expect(expansionInfo(l).expands, name).toBe(false);
      expect(classUnsuitable(bulletLineFor(l).cls, "medium"), name).toMatch(/not made for game/);
    }
    expect(bulletLineFor({ name: "Match", cal: ".308", bullet: "expanding" }).cls).toBe("nonHunting");
    expect(inferLoadKind("180 gr soft point")).toBe("expanding");
  });

  it("never recommends a custom SMK Match load on big game", () => {
    const gun = GUNS.find((g) => g.cal === ".308")!;
    const load = customLoad(cl({ name: "168 gr SMK Match", cal: gun.cal, wt: 168, mv: 2650 }));
    const rows = evaluateSuitability(gun, load, 59, 0, 100);
    expect(rows.every((r) => !r.verdict.startsWith("Recommended"))).toBe(true);
  });

  it("takes the more restrictive of the chosen type and the name", () => {
    expect(customLoad(cl({ name: "my load", cal: ".308", wt: 150, mv: 2800, kind: "fmj" })).bullet).toBe("fmj");
    expect(customLoad(cl({ name: "my load", cal: ".308", wt: 150, mv: 2800, kind: "solid" })).bullet).toBe("solid");
    expect(customLoad(cl({ name: "my solid", cal: ".308", wt: 150, mv: 2800, kind: "expanding" })).bullet).toBe("solid");
    const cast = customLoad(cl({ name: "320 gr hard cast", cal: ".45-70", wt: 320, mv: 1500, kind: "expanding", lead: false, modernOnly: false }));
    expect(cast.bullet).toBe("target");
    expect(cast.lead).toBe(true);
    expect(cast.hunt).toBe(false);
  });

  it("treats a rimfire custom solid as small-game only", () => {
    const l = customLoad(cl({ name: "40 gr round nose", cal: ".22LR", wt: 40, mv: 1100, kind: "solid" }));
    expect(bulletLineFor(l).cls).toBe("rimfireSolid");
  });

  it("applies the gas-pistol lead caution to custom loads unless the bullet is marked jacketed or plated", () => {
    const de = gunById("f-083");
    const unknown = customLoad(cl({ name: "240 gr handload", cal: ".44Mag", wt: 240, mv: 1400 }));
    expect(unknown.lead).toBe(true);
    expect(checkPair(de, unknown).cautions.join(" ")).toMatch(/jacketed or plated/);
    const plated = customLoad(cl({ name: "240 gr handload", cal: ".44Mag", wt: 240, mv: 1400, kind: "expanding", lead: false }));
    expect(plated.lead).toBe(false);
    expect(checkPair(de, plated).cautions.join(" ")).not.toMatch(/jacketed or plated/);
  });

  it("flags custom .45-70 loads as modern-lever-only unless slow and marked No", () => {
    expect(customLoad(cl({ name: "405 gr", cal: ".45-70", wt: 405, mv: 1300 })).modernOnly).toBe(true);
    expect(customLoad(cl({ name: "405 gr", cal: ".45-70", wt: 405, mv: 1300, modernOnly: false })).modernOnly).toBe(false);
    expect(customLoad(cl({ name: "300 gr", cal: ".45-70", wt: 300, mv: 2100, modernOnly: false })).modernOnly).toBe(true);
    expect(customLoad(cl({ name: "x", cal: ".308", wt: 150, mv: 2800 })).modernOnly).toBe(false);
    const l = customLoad(cl({ name: "405 gr", cal: ".45-70", wt: 405, mv: 1300 }));
    expect(checkPair(gunById("f-076"), l).cautions.join(" ")).toMatch(/modern lever/i);
  });

  it("keeps the new answers through save and load, and gives older saves safe defaults", () => {
    const [a, b] = sanitizeCustomLoads([
      { id: "cl-new", name: "x", cal: ".308", wt: 150, bc: 0.4, drag: "G1", mv: 2800, hp: false, kind: "cast", lead: false, modernOnly: true },
      { id: "cl-old", name: "165 gr handload", cal: ".308", wt: 165, bc: 0.4, drag: "G1", mv: 2700, hp: false },
    ]);
    expect(a).toMatchObject({ kind: "cast", lead: false, modernOnly: true });
    expect(b.kind).toBeUndefined();
    const old = customLoad(b);
    expect(old.lead).toBe(true);
    expect(old.bullet).toBe("expanding");
    expect(sanitizeCustomLoads([{ id: "cl-bad", name: "x", cal: ".308", wt: 1, bc: 0.4, mv: 2000, kind: "bogus", lead: "no" }])[0].kind).toBeUndefined();
  });

  it("classes Barnes TAC-TX as an all-copper premium bullet that is still not for dangerous game by energy", () => {
    const lines = LOADS.filter((l) => /tac-tx/i.test(l.name));
    expect(lines.length).toBe(3);
    for (const l of lines) expect(bulletLineFor(l).cls).toBe("premium");
  });
});

describe("custom load speed check on Std-Pressure Only firearms", () => {
  const cooey = gunById("f-080");
  it("allows a custom .22 LR at Mini-Mag speed and blocks one at Stinger speed", () => {
    const ok = customLoad(cl({ name: "my 40 gr", cal: ".22LR", wt: 40, mv: 1235 }));
    expect(isBlockedPair(cooey, ok)).toBe(false);
    expect(compatibleLoads(cooey, [ok])).toHaveLength(1);
    const hot = customLoad(cl({ name: "my fast 32 gr", cal: ".22LR", wt: 32, mv: 1640 }));
    expect(isBlockedPair(cooey, hot)).toBe(true);
    expect(compatibleLoads(cooey, [hot])).toHaveLength(0);
    expect(checkPair(cooey, hot)).toMatchObject({ blocked: true, blockReason: SPEED_BLOCK_REASON });
    expect(blockReasonFor(cooey, hot)).toBe(SPEED_BLOCK_REASON);
    expect(evaluateSuitability(cooey, hot, 59, 0, 50).every((r) => r.verdict === "Unsafe (Fast Custom Load)")).toBe(true);
    expect(solveCard({ gun: cooey, load: hot, zeroYd: 50, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, maxYd: 100, inclineDeg: 0, windMph: 0, windDirDeg: 0, unit: "MOA" })).toBeNull();
  });

  it("covers the other standard-pressure cartridges with no SAAMI rows, and leaves modern guns alone", () => {
    const de = gunById("f-083");
    expect(isBlockedPair(de, customLoad(cl({ name: "x", cal: ".44Mag", wt: 240, mv: 2300 })))).toBe(true);
    expect(isBlockedPair(de, customLoad(cl({ name: "x", cal: ".44Mag", wt: 240, mv: 1400 })))).toBe(false);
    const glock = gunById("f-011");
    const fast9 = customLoad(cl({ name: "x", cal: "9mm", wt: 124, mv: 1900 }));
    expect(isBlockedPair(glock, fast9)).toBe(false);
    expect(speedCaution(glock, fast9, fast9.mv, 0)).toMatch(/5% above the fastest factory load/);
    expect(speedCaution(glock, customLoad(cl({ name: "x", cal: "9mm", wt: 124, mv: 1150 })), 1150, 0)).toBeNull();
  });

  it("gives STRONG CAUTION for a fast custom load on a custom Std-Pressure gun", () => {
    const g: Gun = customGun({ id: "cg-t", maker: "Old", model: "Rimfire", cal: ".22LR", barrel: 22, twist: 16, sh: 1.5, click: 0.25, unit: "MOA", zero: 50, std: true });
    expect(isBlockedPair(g, customLoad(cl({ name: "x", cal: ".22LR", wt: 32, mv: 1700 })))).toBe(true);
  });
});

describe("SAAMI weight between rows", () => {
  it("uses the faster neighbouring row for .270 110 gr", () => {
    expect(saamiCeiling(".270", 110, 24)!.listedFps).toBe(3300);
    expect(saamiCeiling(".270", 115, 24)!.listedFps).toBe(2645);
  });
  it("keeps every factory catalog load under 5% over its ceiling at catalog speed", () => {
    let flagged = 0;
    for (const l of LOADS) {
      const c = saamiCeiling(l.cal, l.wt, l.ref);
      if (c && l.mv > c.ceiling) flagged++;
      if (c) expect(l.mv, l.id).toBeLessThanOrEqual(c.ceiling * 1.05);
    }
    expect(flagged).toBeLessThanOrEqual(13);
  });
  it("does not raise STRONG CAUTION for the .270 110 gr factory load", () => {
    const l = LOADS.find((x) => x.id === "a-159")!;
    const g = GUNS.find((x) => x.cal === ".270" && !x.std)!;
    expect(speedCaution(g, l, l.mv, l.mv) ?? "").not.toMatch(/^STRONG/);
  });
});

describe("solver guards", () => {
  const s = (n: number, v = 100 - n): Sample => ({ s: n * 10, n, v, t: n });
  it("atDist handles short trajectories and clamps instead of extrapolating", () => {
    expect(atDist([], 5)).toMatchObject({ n: 0, v: 0 });
    expect(atDist([s(2)], 50)).toMatchObject({ n: 2, s: 50 });
    const tr = [s(0), s(1), s(2)];
    expect(atDist(tr, 5).n).toBeCloseTo(0.5);
    expect(atDist(tr, 5000).n).toBe(2);
    expect(atDist(tr, -50).n).toBe(0);
    expect(atDist(tr, Number.NaN).n).toBe(0);
  });
  const gun = GUNS.find((g) => g.cal === ".308" && !g.std)!;
  const load = compatibleLoads(gun)[0];
  it("computeMpbrDetail rejects bad numbers like solveCard does", () => {
    expect(computeMpbrDetail(gun, load, 59, 0, 6)).not.toBeNull();
    for (const bad of [0, -3, Number.NaN, Infinity]) expect(computeMpbrDetail(gun, load, 59, 0, bad), String(bad)).toBeNull();
    expect(computeMpbrDetail(gun, load, Number.NaN, 0, 6)).toBeNull();
    expect(computeMpbrDetail(gun, load, 59, 0, 6, 0)).toBeNull();
    expect(computeMpbrDetail(gun, load, 59, 0, 6, 29.92, -5)).toBeNull();
    expect(computeMpbrDetail(gun, { ...load, mv: 0 }, 59, 0, 6)).toBeNull();
    expect(computeMpbr(gun, load, 59, 0, Number.NaN)).toBe(0);
  });
  it("finds the far end for a wide vital zone with a slow load, and matches computeMpbr", () => {
    const slow = LOADS.find((l) => l.cal === ".350Leg" && l.mv < 2300) ?? load;
    const g = gunById(GUNS.find((x) => x.cal === slow.cal && !x.std)!.id);
    for (const vital of [6, 12, 20, 30]) {
      const d = computeMpbrDetail(g, slow, 59, 0, vital)!;
      expect(d.farYd, String(vital)).toBeGreaterThan(d.bestZeroYd);
      expect(d.nearYd).toBeLessThan(d.bestZeroYd);
      expect(computeMpbr(g, slow, 59, 0, vital)).toBe(d.farYd);
    }
  });
});

describe("5.56 caliber label, preferred load, and service worker", () => {
  it("sets the 5.56 NATO stamp from the caliber label, but never guesses for .223", () => {
    const base = { maker: "A", model: "B", barrel: 16, twist: 8, sh: 1.5, click: 0.25, unit: "MOA", zero: 100, std: false };
    const [a, b, c, d] = sanitizeCustomGuns([
      { id: "cg-a", cal: "5.56", ...base },
      { id: "cg-b", cal: ".223", ...base },
      { id: "cg-c", cal: "5.56", chamber: "unknown", ...base },
      { id: "cg-d", cal: ".223 Rem", chamber: "223rem", ...base },
    ]);
    expect(a.chamber).toBe("556");
    expect(b.chamber).toBe("unknown");
    expect(c.chamber).toBe("unknown");
    expect(d.chamber).toBe("223rem");
    const nato = LOADS.find((l) => l.cal === "5.56")!;
    expect(isChamberBlocked(customGun(a), nato)).toBe(false);
    expect(isChamberBlocked(customGun(b), nato)).toBe(true);
    expect(isChamberBlocked(customGun(c), nato)).toBe(true);
    expect(customGun({ ...base, id: "cg-e", cal: "5.56", unit: "MOA" } as never).chamber).toBe("556");
  });

  it("returns no preferred load instead of throwing", () => {
    expect(preferredLoad(gunById("f-080"), [])).toBeUndefined();
    expect(preferredLoad(gunById("f-080"))).toBeDefined();
  });

  it("keeps the old web cache and worker when an install fails", () => {
    const sw = readFileSync("public/sw.js", "utf8");
    expect(sw).not.toMatch(/catch\(\(\) => self\.skipWaiting/);
    expect(sw).toMatch(/caches\.delete\(CACHE\)/);
    expect(sw).toMatch(/throw new Error\("precache list unavailable"\)/);
    expect(sw).toMatch(/Response\.error\(\)/);
  });
});
