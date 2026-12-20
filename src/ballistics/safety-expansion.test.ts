import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ALL_CALIBERS, GAME, GUNS, LOADS, XPR_ID, POWER_SHOK_ID, compatibleLoads, customGun, customLoad, gunById, isChamberBlocked, loadById, type Gun } from "./catalog";
import { CARTRIDGE_STANDARDS } from "./standards";
import { CHAMBER_BLOCK_REASON, checkPair, dopeAllowed, pressureLimits, saamiCeiling, speedCaution } from "./safety";
import { BULLET_LINES, appMinFor, bulletLineFor, classUnsuitable, expansionBand, expansionInfo, expansionSourceText, gameGroup, userMinCaution } from "./expansion";
import { evaluateSuitability } from "./suitability";
import { computeMpbrDetail, effectiveMv, solveCard, trueMuzzleVelocity } from "./solver";
import { sanitizeCustomGuns, sanitizeSafe } from "../storage";
import { pairState } from "../model";
import { dopeCsv } from "../exporting";
import { DEFAULT_SETTINGS } from "../storage";
import { dopeRows } from "./solver";

describe("SAAMI / CIP reference data", () => {
  it("has an entry for every catalog caliber, with both pressure systems where published", () => {
    for (const cal of ALL_CALIBERS) expect(CARTRIDGE_STANDARDS[cal], cal).toBeDefined();
    expect(CARTRIDGE_STANDARDS[".223"]).toMatchObject({ mapPsi: 55000, pmaxBar: 4300, testBarrelIn: 24 });
    expect(CARTRIDGE_STANDARDS["5.56"]).toMatchObject({ saami: "5.56 Commercial", mapPsi: 62000, rows: [] });
    expect(CARTRIDGE_STANDARDS["7mmBC"]).toMatchObject({ saami: null, mapPsi: null, cip: null, rows: [] });
    expect(CARTRIDGE_STANDARDS[".22LR"]).toMatchObject({ mapPsi: 24000, pmaxBar: 1700, rows: [] });
  });

  it("keeps the rows checked against the SAAMI PDF (.270 115 gr, .350 Legend on a 16 in barrel)", () => {
    expect(CARTRIDGE_STANDARDS[".270"].rows).toContainEqual([115, 115, 2645]);
    expect(CARTRIDGE_STANDARDS[".350Leg"]).toMatchObject({ testBarrelIn: 16, rows: [[124, 124, 2470], [145, 145, 2250], [155, 155, 2200], [180, 180, 1985], [255, 255, 1020]] });
    expect(CARTRIDGE_STANDARDS[".300BLK"].testBarrelIn).toBe(16);
    expect(CARTRIDGE_STANDARDS["7.62x39"].testBarrelIn).toBe(20);
  });

  it("reports the stricter (lower) of SAAMI and CIP for reference", () => {
    const p = pressureLimits(".223")!;
    expect(p.saamiPsi).toBe(55000);
    expect(p.cipPsi).toBe(62366);
    expect(p.stricterPsi).toBe(55000);
    expect(pressureLimits(".45ACP")!.stricterPsi).toBe(Math.round(1300 * 14.5038));
  });
});

describe("SAAMI speed ceiling", () => {
  it("uses the fastest row within 8% of the weight, plus 90 fps", () => {
    // .30-06 150 gr rows go up to 3,080 fps (24 in test barrel).
    expect(saamiCeiling(".30-06", 150, 24)).toMatchObject({ listedFps: 3080, ceiling: 3170, testBarrelIn: 24 });
    // 165 gr: rows 165 (3,015) and 165-168 (2,790); 155-178 gr window also takes in 180 gr rows but they are slower.
    expect(saamiCeiling(".30-06", 165, 24)!.listedFps).toBe(3015);
  });

  it("lowers the ceiling 35 fps per inch for a shorter barrel and gives no credit for a longer one", () => {
    expect(saamiCeiling(".30-06", 150, 22)!.ceiling).toBe(3170 - 70);
    expect(saamiCeiling(".30-06", 150, 26)!.ceiling).toBe(3170);
    expect(saamiCeiling(".350Leg", 180, 16)!.ceiling).toBe(1985 + 90);
    expect(saamiCeiling(".350Leg", 180, 22)!.ceiling).toBe(1985 + 90);
  });

  it("returns null where SAAMI lists no velocity (pistol, rimfire, 5.56, unlisted weights)", () => {
    expect(saamiCeiling("5.56", 55, 16)).toBeNull();
    expect(saamiCeiling(".22LR", 40, 22)).toBeNull();
    expect(saamiCeiling(".44Mag", 240, 6)).toBeNull();
    expect(saamiCeiling("7mmBC", 160, 24)).toBeNull();
    expect(saamiCeiling(".30-06", 300, 24)).toBeNull();
  });

  const remington = gunById("f-007"); // Std-Pressure .30-06, 22 in
  const modern06 = GUNS.find((g) => g.cal === ".30-06" && !g.std)!;
  const load150 = LOADS.find((l) => l.cal === ".30-06" && l.wt === 150 && !l.hp)!;

  it("cautions above the ceiling, and strongly above 5% over or on a Std-Pressure gun", () => {
    const c = saamiCeiling(".30-06", 150, modern06.barrel)!.ceiling;
    expect(speedCaution(modern06, load150, c, load150.mv)).toBeNull();
    const over = speedCaution(modern06, load150, c + 20, load150.mv)!;
    expect(over).toMatch(/above/);
    expect(over).not.toMatch(/STRONG/);
    expect(speedCaution(modern06, load150, c * 1.06, load150.mv)).toMatch(/^STRONG CAUTION/);
    const rc = saamiCeiling(".30-06", 150, remington.barrel)!.ceiling;
    expect(speedCaution(remington, load150, rc + 10, load150.mv)).toMatch(/^STRONG CAUTION: Std-Pressure Only firearm/);
  });

  it("says a chronograph can't measure pressure and that a lower speed doesn't prove safety", () => {
    const c = saamiCeiling(".30-06", 150, modern06.barrel)!.ceiling;
    for (const t of [speedCaution(modern06, load150, c + 50, load150.mv)!, speedCaution(gunById("f-080"), loadById("a-180")!, 2000, 1200)!]) {
      expect(t).toMatch(/chronograph can't measure pressure/);
      expect(t).toMatch(/doesn't prove a load is safe/);
    }
  });

  it("never checks built-in factory loads at their catalog speed", () => {
    const safe = sanitizeSafe(null);
    for (const gun of GUNS) {
      for (const load of compatibleLoads(gun)) {
        const st = pairState(gun, load, safe);
        expect(st.pair.cautions.some((c) => /SAAMI|catalog speed/.test(c)), gun.id + " " + load.id).toBe(false);
      }
    }
  });

  it("checks a saved chrono speed and a custom load's typed speed, through the same gate as Compare", () => {
    const safe = { ...sanitizeSafe(null), loadData: { [modern06.id]: { [load150.id]: { chronoMv: "3400" } } } };
    const st = pairState(modern06, load150, safe);
    expect(st.pair.cautions.join(" ")).toMatch(/STRONG CAUTION.*SAAMI/);
    const trued = pairState(modern06, load150, { ...sanitizeSafe(null), loadData: { [modern06.id]: { [load150.id]: { trueMv: "2900" } } } });
    expect(trued.pair.cautions.some((c) => /SAAMI/.test(c))).toBe(false);
    const hot = customLoad({ id: "cl-hot06", name: "150 gr handload", cal: ".30-06", wt: 150, bc: 0.4, drag: "G1", mv: 3400, hp: false });
    const custom = pairState(modern06, hot, sanitizeSafe(null));
    expect(custom.pair.cautions.join(" ")).toMatch(/SAAMI/);
    expect(custom.ok).toBe(true);
    expect(st.ok).toBe(true);
  });
});

describe("5.56 NATO in .223 Rem chambers", () => {
  const nato = LOADS.filter((l) => l.cal === "5.56");
  const rem = LOADS.filter((l) => l.cal === ".223");

  it("hard-blocks every 5.56 load in the .223 Rem-only rifles (no matching, no DOPE)", () => {
    for (const id of ["f-024", "f-025", "f-026", "f-081"]) {
      const gun = gunById(id);
      const offered = compatibleLoads(gun).map((l) => l.id);
      for (const load of nato) {
        expect(isChamberBlocked(gun, load)).toBe(true);
        expect(checkPair(gun, load).blocked).toBe(true);
        expect(dopeAllowed(gun, load)).toBe(false);
        expect(offered).not.toContain(load.id);
        expect(solveCard({ gun, load, tempF: 59, altFt: 0, pressureInHg: 29.92, zeroYd: 100, maxYd: 300, windMph: 0, windDirDeg: 90, unit: "MOA", humidity: 50 })).toBeNull();
        expect(computeMpbrDetail(gun, load, 59, 0, 6)).toBeNull();
        expect(trueMuzzleVelocity({ gun, load, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, zeroYd: 100, rangeYd: 300, observed: 5, unit: "MOA" })).toBeNull();
        expect(evaluateSuitability(gun, load, 59, 0, 100).every((r) => r.verdict.startsWith("Unsafe"))).toBe(true);
      }
      for (const load of rem) expect(offered).toContain(load.id);
    }
    expect(checkPair(gunById("f-025"), nato[0]).blockReason).toBe(CHAMBER_BLOCK_REASON);
    // The Mini-14 keeps its Std-Pressure block reason first.
    expect(checkPair(gunById("f-081"), nato[0]).blockReason).toMatch(/Std-Pressure/);
  });

  it("allows both loads in a 5.56 NATO chamber", () => {
    const ar = gunById("f-003");
    const ids = compatibleLoads(ar).map((l) => l.id);
    for (const l of [...nato, ...rem]) expect(ids).toContain(l.id);
  });

  it("uses the barrel stamp on custom guns: only 5.56 NATO or .223 Wylde accept 5.56", () => {
    const base = { id: "cg-a", maker: "Custom", model: "AR", cal: ".223", barrel: 16, twist: 8, sh: 2.5, click: 0.25, unit: "MOA" as const, zero: 100, std: false };
    const pick = (chamber: string | undefined) => customGun(sanitizeCustomGuns([{ ...base, chamber }])[0]);
    for (const [stamp, ok] of [["223rem", false], ["unknown", false], [undefined, false], ["junk", false], ["556", true], ["wylde", true]] as const) {
      const gun = pick(stamp);
      for (const load of nato) expect(checkPair(gun, load).blocked, String(stamp)).toBe(!ok);
      for (const load of rem) expect(checkPair(gun, load).blocked).toBe(false);
    }
    expect(checkPair(pick("223rem"), nato[0]).blockReason).toMatch(/barrel stamp/);
    // Custom 5.56 handload in a .223 Rem custom gun: blocked too.
    const hand = customLoad({ id: "cl-556", name: "5.56 handload", cal: "5.56", wt: 62, bc: 0.3, drag: "G1", mv: 3000, hp: false });
    expect(checkPair(pick("223rem"), hand).blocked).toBe(true);
    // Not a .223-family gun: no stamp stored.
    expect(sanitizeCustomGuns([{ ...base, cal: ".308", chamber: "556" }])[0].chamber).toBeUndefined();
  });

  it("Compare and the main card share the same gate", () => {
    const savage = gunById("f-025");
    const st = pairState(savage, nato[0], sanitizeSafe(null));
    expect(st.ok).toBe(false);
    expect(st.pair.blocked).toBe(true);
  });
});

describe("expansion by bullet line", () => {
  it("maps every catalog load to a bullet line with a source", () => {
    for (const l of LOADS) {
      const info = expansionInfo(l);
      expect(info.line.source.length).toBeGreaterThan(3);
      expect(l.minExp).toBe(info.appMin);
      if (l.bullet === "fmj" || l.bullet === "target" || l.bullet === "solid") expect(info.line.cls === "varmint" || !info.expands).toBe(true);
    }
  });

  it("adds the larger of 100 fps and 10%, rounded up to 50", () => {
    expect(appMinFor(800)).toBe(900);
    expect(appMinFor(1400)).toBe(1550);
    expect(appMinFor(1600)).toBe(1800);
    expect(appMinFor(1800)).toBe(2000);
    expect(appMinFor(1900)).toBe(2100);
    expect(appMinFor(2000)).toBe(2200);
    expect(appMinFor(2300)).toBe(2550);
    expect(appMinFor(0)).toBe(0);
  });

  it("uses the makers' published floors", () => {
    const line = (name: string, cal = ".308") => bulletLineFor({ name, cal, bullet: "expanding" });
    expect(line("Federal 165 Terminal Ascent")).toMatchObject({ floor: 1400, published: true });
    expect(line("Hornady 150 SST")).toMatchObject({ floor: 2000, published: true });
    expect(line("Hornady 150 InterLock")).toMatchObject({ floor: 2000, published: true });
    expect(line("Hornady 165 CX")).toMatchObject({ floor: 2300, published: true });
    expect(line("Federal 150 Fusion")).toMatchObject({ floor: 1900, published: true });
    expect(line("Federal 165 Trophy Bonded Tip")).toMatchObject({ floor: 1600, published: true });
    expect(line("Barnes 150 LRX")).toMatchObject({ floor: 1600, published: true });
    expect(line("Barnes 150 TTSX")).toMatchObject({ floor: 1800, published: true });
    expect(line("Nosler 165 AccuBond")).toMatchObject({ floor: 1800, published: true });
    expect(line("Hornady 178 ELD-X")).toMatchObject({ floor: 1800, published: true });
    expect(line("Hornady 240 XTP", ".44Mag")).toMatchObject({ floor: 800, published: true });
  });

  it("labels lines with no maker figure as conservative estimates", () => {
    for (const name of ["Federal 180 Power-Shok", "Remington 150 Core-Lokt", "Winchester 150 Power-Point", "Barnes 168 TSX", "Federal 165 Trophy Copper"]) {
      const info = expansionInfo({ name, cal: ".30-06", bullet: "expanding" });
      expect(info.estimate, name).toBe(true);
      expect(info.floor).toBeGreaterThanOrEqual(1800);
    }
    expect(expansionInfo({ name: "CCI 36 Mini-Mag CPHP", cal: ".22LR", bullet: "expanding" })).toMatchObject({ floor: 1000, estimate: true });
    expect(expansionInfo({ name: "Federal 230 HST", cal: ".45ACP", bullet: "expanding" })).toMatchObject({ floor: 900, estimate: true });
    // Unknown custom loads get the conservative soft-point estimate.
    expect(expansionInfo(customLoad({ id: "cl-x", name: "my load", cal: ".308", wt: 150, bc: 0.4, drag: "G1", mv: 2800, hp: false }))).toMatchObject({ floor: 1800, appMin: 2000, estimate: true });
  });

  it("gives three honest bands and never says a bullet will expand", () => {
    const info = expansionInfo({ name: "Hornady 150 SST", cal: ".308", bullet: "expanding" });
    expect(expansionBand(info, 1900).band).toBe("notExpected");
    expect(expansionBand(info, 2100).band).toBe("marginal");
    expect(expansionBand(info, 2300)).toEqual({ band: "within", label: "Within the maker's range" });
    expect(expansionBand(info, 2300, 2400).band).toBe("marginal");
    // A user minimum below the maker floor never moves the "not expected" line.
    expect(expansionBand(info, 1900, 1500).band).toBe("notExpected");
    expect(expansionBand(expansionInfo({ name: "Federal 180 Power-Shok", cal: ".30-06", bullet: "expanding" }), 2300).label).toMatch(/estimate/);
    expect(expansionBand(expansionInfo({ name: "PMC 147 FMJ", cal: ".308", bullet: "fmj" }), 2500).band).toBe("na");
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(f) && !/\.test\./.test(f)) files.push(p); } };
    walk(join(__dirname, ".."));
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/will expand/i);
  });

  it("cautions when a user minimum is below the maker floor", () => {
    const info = expansionInfo({ name: "Hornady 150 SST", cal: ".308", bullet: "expanding" });
    expect(userMinCaution(info, 1700)).toMatch(/below the bullet maker's minimum of 2000 fps/);
    expect(userMinCaution(info, 2000)).toBeNull();
    expect(userMinCaution(info, null)).toBeNull();
    const gun = gunById("f-001");
    const load = compatibleLoads(gun).find((l) => expansionInfo(l).expands)!;
    const st = pairState(gun, load, { ...sanitizeSafe(null), minExp: { [load.id]: "100" } });
    expect(st.pair.cautions.join(" ")).toMatch(/minimum expansion speed \(100 fps\)/);
    expect(st.ok).toBe(true);
  });
});

describe("bullet class by game", () => {
  it("groups species by size and danger", () => {
    const g = (name: string) => gameGroup(GAME.find((s) => s.name === name)!.gameClass);
    expect(g("Prairie Dog")).toBe("small");
    expect(g("Coyote")).toBe("small");
    expect(g("Whitetail Deer")).toBe("medium");
    expect(g("Elk")).toBe("large");
    expect(g("Moose")).toBe("large");
    expect(g("Brown / Grizzly Bear")).toBe("dangerous");
    expect(g("African Lion")).toBe("dangerous");
    expect(g("Cape Buffalo")).toBe("heavyDangerous");
    expect(g("African Elephant")).toBe("heavyDangerous");
  });

  it("marks the unsuitable-at-any-velocity pairings", () => {
    expect(classUnsuitable("varmint", "small")).toBeNull();
    for (const grp of ["medium", "large", "dangerous", "heavyDangerous"] as const) expect(classUnsuitable("varmint", grp)).not.toBeNull();
    expect(classUnsuitable("standard", "large")).toBeNull();
    expect(classUnsuitable("standard", "dangerous")).not.toBeNull();
    expect(classUnsuitable("standard", "heavyDangerous")).not.toBeNull();
    for (const grp of ["small", "medium", "large", "dangerous"] as const) expect(classUnsuitable("solid", grp)).not.toBeNull();
    expect(classUnsuitable("solid", "heavyDangerous")).toBeNull();
    for (const grp of ["small", "medium", "large", "dangerous", "heavyDangerous"] as const) expect(classUnsuitable("nonHunting", grp)).not.toBeNull();
    expect(classUnsuitable("premium", "heavyDangerous")).toBeNull();
    expect(classUnsuitable("dgExpanding", "heavyDangerous")).toBeNull();
  });

  it("applies the matrix in the game verdicts", () => {
    const verdict = (gunId: string, loadId: string, species: string) => evaluateSuitability(gunById(gunId), loadById(loadId)!, 59, 0, 100).find((r) => r.name === species)!;
    // V-MAX on deer: wrong bullet; on prairie dog: not blocked by the matrix.
    const ar = gunById("f-003");
    expect(verdict(ar.id, "a-002", "Whitetail Deer").verdict).toBe("Not Recommended (Wrong Bullet)");
    expect(verdict(ar.id, "a-002", "Prairie Dog").verdict).not.toBe("Not Recommended (Wrong Bullet)");
    // FMJ on any game.
    expect(verdict(ar.id, "a-001", "Prairie Dog").verdict).toBe("Not Recommended (Wrong Bullet)");
    // Solid on deer vs elephant.
    const lott = GUNS.find((g) => g.cal === ".458Lott")!;
    expect(verdict(lott.id, "a-296", "Whitetail Deer").verdict).toBe("Not Recommended (Wrong Bullet)");
    expect(verdict(lott.id, "a-296", "African Elephant").verdict).not.toBe("Not Recommended (Wrong Bullet)");
    // Standard cup-and-core on Cape buffalo.
    const std375 = LOADS.find((l) => l.cal === ".375H&H" && expansionInfo(l).line.cls === "standard");
    const h375 = GUNS.find((g) => g.cal === ".375H&H");
    if (std375 && h375) expect(verdict(h375.id, std375.id, "Cape Buffalo").verdict).toBe("Not Recommended (Wrong Bullet)");
    expect(verdict(ar.id, "a-002", "Whitetail Deer").note).toMatch(/Varmint bullet/);
  });
});

describe("DOPE CSV expansion column", () => {
  const gun = gunById("f-001");
  const load = compatibleLoads(gun).find((l) => expansionInfo(l).expands)!;
  const cin = { gun, load, tempF: 59, altFt: 0, pressureInHg: 29.92, zeroYd: 100, maxYd: 600, windMph: 0, windDirDeg: 90, unit: "MOA" as const, humidity: 50 };
  const card = solveCard(cin)!;
  const rows = dopeRows(cin, card);
  const base = { gun, load, rows, zeroYd: 100, tempF: 59, altFt: 0, pressure: 29.92, humidity: 50, windMph: 0, incline: 0, distBasis: "los" as const, minExp: { fps: load.minExp }, pair: null };
  it("uses honest words in hunting mode and leaves it blank on paper", () => {
    const hunt = dopeCsv({ ...base, settings: { ...DEFAULT_SETTINGS, adjUnit: "MOA", appMode: "hunting" } });
    expect(hunt).toMatch(/Expansion/);
    expect(hunt).toMatch(/within|marginal|not expected/);
    expect(hunt).not.toMatch(/,yes\b/);
    const range = dopeCsv({ ...base, settings: { ...DEFAULT_SETTINGS, adjUnit: "MOA", appMode: "range" } });
    expect(range).not.toMatch(/within|marginal|not expected/);
  });
});

describe("line table sanity", () => {
  it("every line has a floor of 0 only when it does not expand", () => {
    for (const l of Object.values(BULLET_LINES)) expect(l.floor === 0).toBe(l.cls === "solid" || l.cls === "nonHunting" || l.cls === "rimfireSolid");
  });
  it("keeps effectiveMv untouched by the new checks", () => {
    const g: Gun = gunById("f-001");
    const l = compatibleLoads(g)[0];
    expect(effectiveMv(g, l, 59).source).toBe("catalog");
  });
});

describe("rimfire solids and straight-wall soft points", () => {
  const verdict = (gunId: string, loadId: string, species: string) => evaluateSuitability(gunById(gunId), loadById(loadId)!, 59, 0, 50).find((r) => r.name === species)!;

  it("treats rimfire solids as suitable for small game only", () => {
    for (const id of ["a-180", "a-039", "a-183", "a-189", "a-190", "a-194"]) {
      expect(expansionInfo(loadById(id)!).line.cls, id).toBe("rimfireSolid");
    }
    // Rimfire varmint tips stay varmint bullets.
    expect(expansionInfo(loadById("a-036")!).line.cls).toBe("varmint");
    for (const sp of ["Squirrel", "Rabbit / Hare"]) {
      expect(verdict("f-080", "a-180", sp).verdict, sp).not.toBe("Not Recommended (Wrong Bullet)");
      expect(verdict("f-080", "a-180", sp).verdict.startsWith("Recommended"), sp).toBe(true);
    }
    for (const sp of ["Whitetail Deer", "Mule Deer"]) {
      const row = verdict("f-080", "a-180", sp);
      expect(row.verdict).toBe("Not Recommended (Wrong Bullet)");
      expect(row.note).toMatch(/squirrel and rabbit\/hare-sized/);
    }
  });

  it("keeps centerfire FMJ and target bullets unsuitable on all game, and leaves the .44 solid as it was", () => {
    expect(expansionInfo(loadById("a-001")!).line.cls).toBe("nonHunting");
    expect(verdict("f-003", "a-001", "Prairie Dog").verdict).toBe("Not Recommended (Wrong Bullet)");
    expect(expansionInfo(loadById("a-206")!).line.cls).toBe("solid");
    expect(classUnsuitable("solid", "small")).not.toBeNull();
  });

  it("uses the 1,500 fps straight-wall soft-point estimate (app default 1,650), labelled as an estimate", () => {
    for (const id of ["a-029", "a-028", "a-178", "a-298", "a-147", "a-300", "a-035"]) {
      const l = loadById(id)!;
      const info = expansionInfo(l);
      expect(info.line.id, id).toBe("straightWallSoftPoint");
      expect(info.floor).toBe(1500);
      expect(info.estimate).toBe(true);
      expect(l.minExp).toBe(1650);
    }
    expect(expansionSourceText(expansionInfo(loadById("a-029")!))).toMatch(/straight-wall soft points typically begin opening near 1,500 fps/);
    // Bottleneck soft points use the 1,800 fps cup-and-core estimate (2,000 fps app default).
    const bottle = LOADS.find((l) => l.cal === ".30-06" && expansionInfo(l).line.id === "softPoint")!;
    expect(expansionInfo(bottle).floor).toBe(1800);
    expect(expansionInfo(bottle).appMin).toBe(2000);
    // Maker-published figures and other lines keep priority in straight-wall cartridges.
    expect(expansionInfo(loadById("a-024")!).line.id).toBe("fusion");
    expect(expansionInfo(loadById("a-201")!).line.id).toBe("fusion");
    expect(expansionInfo(loadById("a-027")!).line.id).toBe("interlock");
    expect(expansionInfo(loadById("a-026")!).line.id).toBe("ftx");
    // A hollow point is not a traditional soft point.
    expect(expansionInfo(loadById("a-135")!).line.id).toBe("softPoint");
    // .35 Rem is bottlenecked, so it keeps the general estimate.
    expect(expansionInfo(loadById("a-258")!).line.id).toBe("softPoint");
  });

  it("rates the XPR .350 Legend with Power-Shok deer to the last yard at or above the 1,650 fps app default", () => {
    const rows = evaluateSuitability(gunById(XPR_ID), loadById(POWER_SHOK_ID)!, 59, 600, 100, 29.92, 2195, 0);
    expect(rows.find((r) => r.name === "Whitetail Deer")!.band).toBe("0–181 yd");
  });
});


describe("rimfire solids only for squirrel and rabbit-sized game", () => {
  const verdict = (gunId: string, loadId: string, species: string) => evaluateSuitability(gunById(gunId), loadById(loadId)!, 59, 0, 50).find((r) => r.name === species)!;
  const solids = ["a-039", "a-180", "a-183", "a-189", "a-190", "a-194"];

  it("allows rimfire solids on squirrel, rabbit/hare, weasel and mink only", () => {
    for (const id of solids) {
      const gun = id === "a-194" ? "f-021" : "f-080";
      for (const sp of ["Squirrel", "Rabbit / Hare"]) expect(verdict(gun, id, sp).verdict, id + sp).not.toBe("Not Recommended (Wrong Bullet)");
      for (const sp of ["Prairie Dog", "Groundhog (Woodchuck)", "Raccoon", "Red / Gray Fox", "Coyote", "Crow", "Wild Turkey (where rifle-legal)", "Whitetail Deer"]) {
        expect(verdict(gun, id, sp).verdict, id + " " + sp).toBe("Not Recommended (Wrong Bullet)");
      }
    }
  });

  it("does not recommend any .22 LR load on fox or coyote", () => {
    for (const gun of ["f-015", "f-016", "f-017", "f-080"]) {
      for (const l of compatibleLoads(gunById(gun))) {
        for (const sp of ["Red / Gray Fox", "Coyote"]) expect(verdict(gun, l.id, sp).verdict.startsWith("Recommended"), gun + l.id + sp).toBe(false);
      }
    }
  });

  it("does not recommend .22 WMR expanding loads on fox or coyote", () => {
    for (const gun of ["f-021", "f-022", "f-023"]) {
      for (const id of ["a-187", "a-193"]) {
        for (const sp of ["Red / Gray Fox", "Coyote"]) expect(verdict(gun, id, sp).verdict.startsWith("Recommended"), gun + id + sp).toBe(false);
      }
    }
  });
});
