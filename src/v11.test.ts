import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { GUNS, LOADS, XPR_ID, POWER_SHOK_ID, calibersMatch, isChamberBlocked, compatibleLoads, filterGuns, filterLoads, gunById, isBlockedPair, loadById, makerCounts, preferredLoad, type Gun, type Load } from "./ballistics/catalog";
import { checkPair, dopeAllowed } from "./ballistics/safety";
import { chartLabelStep, computeMpbr, computeMpbrDetail, densityAltitudeFt, dopeRows, effectiveMv, expansionLimitYd, solveCard, trueMuzzleVelocity, type CardInput } from "./ballistics/solver";
import { evaluateSuitability } from "./ballistics/suitability";
import { DEFAULT_SETTINGS, exportBackup, parseBackup, resolveStartupSession, sanitizeCustomGuns, sanitizeCustomLoads, sanitizeSafe, type Session } from "./storage";
import { customGun, customLoad, libraryGuns, libraryLoads } from "./ballistics/catalog";
import { LIMITS, clampTo } from "./limits";
import { fetchWithTimeout } from "./weather";
import { pairState } from "./model";
import { speedCaution } from "./ballistics/safety";
import { holdOffset } from "./components/Reticle";
import { dopeCsv } from "./exporting";
import { atDist, cardInputValid, losDistance, solveTrajectory, densityRatio } from "./ballistics/solver";
import { APP_BUILD, APP_VERSION } from "./version";

const STD_IDS = ["f-007", "f-080", "f-081", "f-082", "f-083"];

function input(gun: Gun, load: Load, extra: Partial<CardInput> = {}): CardInput {
  return { gun, load, tempF: 59, altFt: 0, pressureInHg: 29.92, zeroYd: 100, maxYd: 300, windMph: 10, windDirDeg: 90, unit: "MOA", humidity: 50, ...extra };
}

describe("safety: hard block on every built-in pair", () => {
  it("flags exactly the five Std-Pressure Only firearms", () => {
    expect(GUNS.filter((g) => g.std).map((g) => g.id).sort()).toEqual(STD_IDS);
  });

  it("never offers, matches, or solves a blocked pair", () => {
    let blocked = 0;
    for (const gun of GUNS) {
      const offered = new Set(compatibleLoads(gun).map((l) => l.id));
      for (const load of LOADS) {
        if (!calibersMatch(gun.cal, load.cal)) continue;
        const bad = (gun.std && load.hp) || isChamberBlocked(gun, load);
        expect(isBlockedPair(gun, load)).toBe(bad);
        expect(checkPair(gun, load).blocked).toBe(bad);
        expect(dopeAllowed(gun, load)).toBe(!bad);
        if (bad) {
          blocked++;
          expect(offered.has(load.id)).toBe(false);
          expect(solveCard(input(gun, load))).toBeNull();
          expect(computeMpbrDetail(gun, load, 59, 0, 6)).toBeNull();
          expect(computeMpbr(gun, load, 59, 0, 6)).toBe(0);
          expect(evaluateSuitability(gun, load, 59, 0, 100).every((r) => r.verdict === (gun.std && load.hp ? "Unsafe (High-Pressure)" : "Unsafe (5.56 in .223 Chamber)"))).toBe(true);
          expect(trueMuzzleVelocity({ gun, load, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, zeroYd: 100, rangeYd: 300, observed: 5, unit: "MOA" })).toBeNull();
        } else {
          expect(offered.has(load.id)).toBe(true);
        }
      }
      if (compatibleLoads(gun).length) expect(preferredLoad(gun)?.hp && gun.std).toBe(false);
    }
    expect(blocked).toBeGreaterThan(0);
  });

  it("keeps high-velocity standard .22 LR on the Cooey and blocks Stinger / Velocitor", () => {
    const cooey = gunById("f-080");
    const ids = compatibleLoads(cooey).map((l) => l.id);
    for (const id of ["a-180", "a-181", "a-189", "a-191"]) expect(ids).toContain(id);
    expect(ids).not.toContain("a-182");
    expect(ids).not.toContain("a-184");
    expect(preferredLoad(cooey)?.id).not.toBe("a-039");
  });

  it("allows factory .44 Mag in the Desert Eagle but cautions on lead-core bullets", () => {
    const de = gunById("f-083");
    const xtp = loadById("a-208")!;
    expect(checkPair(de, xtp)).toEqual({ blocked: false, blockReason: null, needsDisclaimer: false, cautions: [] });
    const lead = checkPair(de, loadById("a-206")!);
    expect(lead.blocked).toBe(false);
    expect(lead.cautions.join(" ")).toMatch(/jacketed or plated/);
    expect(preferredLoad(de)?.lead).toBe(false);
  });

  it("cautions on modern-lever-only .45-70 loads", () => {
    const marlin = gunById("f-076");
    for (const id of ["a-083", "a-084", "a-175"]) {
      const c = checkPair(marlin, loadById(id)!);
      expect(c.blocked).toBe(false);
      expect(c.cautions.join(" ")).toMatch(/modern lever/);
    }
    expect(checkPair(marlin, loadById("a-134")!).cautions).toEqual([]);
  });

  it("hard-blocks 5.56 NATO in a .223 Rem chamber", () => {
    const savage = gunById("f-025");
    const c = checkPair(savage, loadById("a-003")!);
    expect(c.blocked).toBe(true);
    expect(c.blockReason).toMatch(/unsafe combination/);
    expect(checkPair(gunById("f-003"), loadById("a-003")!).blocked).toBe(false);
  });

  it("applies the custom firearm rules", () => {
    const base = gunById("f-001");
    const hot = loadById("a-018")!;
    const olderCustom: Gun = { ...base, id: "cg-1", custom: true, std: true };
    const modernCustom: Gun = { ...base, id: "cg-2", custom: true, std: false, cal: hot.cal };
    expect(checkPair(olderCustom, hot).blocked).toBe(true);
    expect(solveCard(input(olderCustom, hot))).toBeNull();
    const before = checkPair(modernCustom, hot);
    expect(before.needsDisclaimer).toBe(true);
    expect(dopeAllowed(modernCustom, hot)).toBe(false);
    const after = checkPair(modernCustom, hot, ["cg-2"]);
    expect(after.needsDisclaimer).toBe(false);
    expect(after.cautions.length).toBeGreaterThan(0);
    // A built-in Std-Pressure firearm stays blocked even if an acceptance is forged.
    expect(checkPair(gunById("f-007"), hot, ["f-007"]).blocked).toBe(true);
    // Missing flags fail safe.
    expect(isBlockedPair({ std: undefined as unknown as boolean }, { hp: true })).toBe(true);
  });
});

describe("game verdicts", () => {
  it("never says Too Fast Close-In when there is no clean window (it is Underpowered)", () => {
    let checked = 0;
    for (const gun of GUNS.filter((g) => [".223", "5.56", ".350Leg", ".30-06", ".22LR", ".44Mag"].includes(g.cal))) {
      for (const load of compatibleLoads(gun).slice(0, 6)) {
        for (const row of evaluateSuitability(gun, load, 59, 0, gun.zero)) {
          checked++;
          if (row.verdict === "Overkill (Too Fast Close-In)") expect(row.band).not.toBe("None");
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    const moose = evaluateSuitability(gunById("f-025"), loadById("a-087")!, 59, 0, 100).find((r) => r.name === "Moose")!;
    expect(moose.verdict.startsWith("Overkill (Too Fast")).toBe(false);
  });

  it("uses the bullet's expansion floor by default and lets a user minimum replace it", () => {
    const gun = gunById(XPR_ID);
    const load = loadById(POWER_SHOK_ID)!;
    const plain = evaluateSuitability(gun, load, 59, 600, 100, 29.92, 2195, 0, 50);
    const strict = evaluateSuitability(gun, load, 59, 600, 100, 29.92, 2195, 0, 50, 2150);
    const loose = evaluateSuitability(gun, load, 59, 600, 100, 29.92, 2195, 0, 50, 1800);
    expect(strict.some((r, i) => r.maxEth !== plain[i].maxEth || r.verdict !== plain[i].verdict)).toBe(true);
    expect(loose.some((r, i) => r.maxEth !== plain[i].maxEth || r.verdict !== plain[i].verdict)).toBe(true);
    expect(evaluateSuitability(gun, load, 59, 600, 100, 29.92, 2195, 0, 50, null)).toEqual(plain);
  });
});

describe("backup restore", () => {
  it("drops a blocked load and stale ids from a hand-edited backup", () => {
    const session = { ...resolveStartupSession(DEFAULT_SETTINGS, { gunId: "f-080", loadId: "a-180" } as Session), loadId: "a-182", compareGunId: "f-007", compareLoadId: "a-018" };
    const text = JSON.stringify(exportBackup(DEFAULT_SETTINGS, sanitizeSafe(null), session));
    const parsed = parseBackup(text)!;
    expect(parsed.session.gunId).toBe("f-080");
    expect(parsed.session.loadId).not.toBe("a-182");
    // A blocked load is dropped and no other ammo is filled in its place.
    expect(parsed.session.loadId).toBe("");
    // A blocked compare load is dropped and nothing is filled in its place.
    expect(parsed.session.compareLoadId).toBe("");
  });

  it("handles old, partial, and junk backups without crashing", () => {
    expect(parseBackup("not json")).toBeNull();
    expect(parseBackup("[]")).toBeNull();
    expect(parseBackup(JSON.stringify({ kind: "other" }))).toBeNull();
    const partial = parseBackup(JSON.stringify({ kind: "field-dope", safe: { ownedIds: ["f-001", "zzz", 5], notes: { "f-001": { zeroYd: 200 }, bogus: {} }, loadData: { "f-001": { "a-014": { chronoMv: 2800 } } }, hpAccepted: ["f-007", "cg-9"] } }))!;
    expect(partial.safe.ownedIds).toEqual(["f-001"]);
    expect(partial.safe.notes["f-001"].zeroYd).toBe("200");
    expect(partial.safe.loadData["f-001"]["a-014"].chronoMv).toBe("2800");
    expect(partial.safe.hpAccepted).toEqual([]); // no such custom firearm
    expect(partial.settings.theme).toBe("auto"); // v1.2: Auto (follow the phone) is the default theme
    expect(partial.session.gunId).toBe("");
    const odd = parseBackup(JSON.stringify({ kind: "field-dope", settings: { theme: 7, keepAwake: "yes" }, session: { gunId: "f-014", maxRange: "9999", tableStep: "7", temp: 40 } }))!;
    expect(odd.settings.theme).toBe("auto");
    expect(odd.settings.keepAwake).toBe(false);
    // Junk table settings fall back to auto (""), so the DOPE Card uses the firearm's smart default (50 / 100 / 200 yd).
    expect(odd.session.maxRange).toBe("");
    expect(odd.session.tableStep).toBe("");
    expect(odd.session.temp).toBe("40");
  });
});

describe("clamping, truing, density altitude, MPBR", () => {
  it("clamps inputs to sane ranges", () => {
    expect(clampTo("zeroYd", 5000)).toBe(LIMITS.zeroYd[1]);
    expect(clampTo("tempF", -500)).toBe(-40);
    expect(clampTo("pressureInHg", NaN)).toBe(LIMITS.pressureInHg[0]);
    expect(clampTo("muzzleFps", 2800)).toBe(2800);
    const gun = gunById(XPR_ID);
    const load = loadById(POWER_SHOK_ID)!;
    const card = solveCard(input(gun, load, { zeroYd: clampTo("zeroYd", 5000), tempF: clampTo("tempF", -500) }))!;
    expect(dopeRows(input(gun, load), card).every((r) => Number.isFinite(r.dropIn) && Number.isFinite(r.velocity))).toBe(true);
  });

  it("trues the muzzle velocity back from an observed come-up", () => {
    const gun = gunById(XPR_ID);
    const load = loadById(POWER_SHOK_ID)!;
    const actual = 2250;
    const card = solveCard(input(gun, load, { customMv: actual, maxYd: 400 }))!;
    const row = dopeRows(input(gun, load, { customMv: actual, maxYd: 400 }), card).find((r) => r.yards === 300)!;
    const res = trueMuzzleVelocity({ gun, load, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, zeroYd: 100, rangeYd: 300, observed: row.elev, unit: "MOA" })!;
    expect(Math.abs(res.mv59 - actual)).toBeLessThan(3);
    expect(Math.round(res.beforeMv59)).toBe(Math.round(effectiveMv(gun, load, 59).mv));
    expect(trueMuzzleVelocity({ gun, load, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, zeroYd: 100, rangeYd: 50, observed: 1, unit: "MOA" })).toBeNull();
  });

  it("computes density altitude", () => {
    expect(Math.abs(densityAltitudeFt(59, 0, 0, 29.92))).toBeLessThan(30);
    expect(Math.abs(densityAltitudeFt(41.17, 5000, 0, 29.92) - 5000)).toBeLessThan(150);
    expect(densityAltitudeFt(95, 5000, 50, 29.92)).toBeGreaterThan(8000);
  });

  it("solves point-blank range with best zero, and uses the saved speed and humidity", () => {
    const gun = gunById(XPR_ID);
    const load = loadById(POWER_SHOK_ID)!;
    const d = computeMpbrDetail(gun, load, 59, 0, 6)!;
    expect(d.nearYd).toBeLessThan(d.bestZeroYd);
    expect(d.bestZeroYd).toBeLessThan(d.farYd);
    expect(d.peakIn).toBeCloseTo(3, 1);
    expect(computeMpbr(gun, load, 59, 0, 6, 29.92, 2400)).toBeGreaterThan(d.farYd);
    expect(computeMpbr(gun, load, 59, 0, 6, 29.92, null, 100)).not.toBe(computeMpbr(gun, load, 59, 0, 6, 29.92, null, 0));
    expect(computeMpbr(gun, load, 59, 0, 10)).toBeGreaterThan(d.farYd);
  });

  it("finds where the bullet stops expanding", () => {
    const gun = gunById(XPR_ID);
    const load = loadById(POWER_SHOK_ID)!;
    const card = solveCard(input(gun, load, { maxYd: 500 }))!;
    const lim = expansionLimitYd(card.sol.traj, 1800);
    expect(lim).toBeGreaterThan(50);
    expect(lim).toBeLessThan(250);
    expect(expansionLimitYd(card.sol.traj, 0)).toBe(Infinity);
  });
});

describe("table, filters, weather, version", () => {
  it("builds 10-yard steps to 1,000 and horizontal distances", () => {
    const gun = gunById(XPR_ID);
    const load = loadById(POWER_SHOK_ID)!;
    const inp = input(gun, load, { maxYd: 1000, stepYd: 10 });
    const card = solveCard(inp)!;
    const rows = dopeRows(inp, card);
    expect(rows).toHaveLength(100);
    expect(rows[rows.length - 1].yards).toBe(1000);
    expect(rows.every((r) => Number.isFinite(r.elev))).toBe(true);
    const ang = { ...inp, maxYd: 300, stepYd: 100, inclineDeg: 30, distBasis: "horizontal" as const };
    const flat = dopeRows(ang, solveCard({ ...ang, maxYd: 400 })!);
    expect(flat[2].yards).toBe(300);
    expect(flat[2].losYd).toBeCloseTo(300 / Math.cos(Math.PI / 6), 3);
    expect([100, 200, 300, 500, 600, 800, 1000].map(chartLabelStep)).toEqual([25, 50, 50, 100, 100, 200, 200]);
  });

  it("filters firearms by maker and search, ammo by search", () => {
    const counts = makerCounts(GUNS);
    expect(counts.find((c) => c.maker === "Remington")?.count).toBe(4);
    expect(counts.reduce((s, c) => s + c.count, 0)).toBe(GUNS.length);
    expect(filterGuns(GUNS, "Remington", "700").map((g) => g.id)).toEqual(["f-001", "f-119", "f-122"]);
    expect(filterGuns(GUNS, "All", "").length).toBe(GUNS.length);
    expect(filterLoads(LOADS, "eld-x 6.5").length).toBeGreaterThan(0);
    expect(gunById("f-083").maker).toBe("Magnum Research");
  });

  it("gives up on a slow weather service", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    }));
    await expect(fetchWithTimeout("https://example.invalid", 20)).rejects.toMatchObject({ name: "AbortError" });
    spy.mockRestore();
  });

  it("keeps the version in step across the app, package, and iOS project", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    const pbx = readFileSync(new URL("../ios/App/App.xcodeproj/project.pbxproj", import.meta.url), "utf8");
    expect(pkg.version.startsWith(APP_VERSION)).toBe(true);
    expect(pbx).toContain("MARKETING_VERSION = " + APP_VERSION + ";");
    expect(pbx).toContain("CURRENT_PROJECT_VERSION = " + APP_BUILD + ";");
  });

  it("keeps the public source free of private notes", () => {
    // Private-word guard: patterns are stored encoded so the words themselves never appear in the source.
    const dec = (b64: string) => Buffer.from(b64, "base64").toString();
    const banned = [new RegExp("\\b" + dec("ZXJpYw==") + "\\b", "i"), new RegExp(dec("cm9vbWU=").replace(/\./g, "\\."), "i"), new RegExp(dec("d29ya2Jvb2s=").replace(/\./g, "\\."), "i"), new RegExp(dec("djEwLjE2").replace(/\./g, "\\."), "i"), new RegExp(dec("cHJvdG90eXBl").replace(/\./g, "\\."), "i"), new RegExp(dec("c2VyaWFs").replace(/\./g, "\\."), "i")];
    for (const f of ["src/catalog.json", "src/panels.tsx", "src/model.tsx", "src/ballistics/safety.ts", "src/storage.ts", "src/screens.tsx", "src/App.tsx", "src/components/InfoTip.tsx", "src/components/Icons.tsx", "src/components/WindCompass.tsx", "src/styles.css", "index.html"]) {
      const text = readFileSync(new URL("../" + f, import.meta.url), "utf8");
      for (const b of banned) expect(text).not.toMatch(b);
    }
  });
});

describe("custom firearms and loads", () => {
  const raw = {
    kind: "field-dope",
    safe: {
      customGuns: [
        { id: "cg-old", maker: "Old", model: "Lever", cal: ".30-06", std: true },
        { id: "cg-new", maker: "New", model: "Bolt", cal: ".30-06", std: false, zero: 99999 },
        { id: "cg-nostd", maker: "Mystery", model: "Gun", cal: ".30-06" },
        { id: "f-007", maker: "Fake", model: "Override", cal: ".30-06", std: false },
        { id: "cg-nocal", model: "X" },
      ],
      customLoads: [
        { id: "cl-hot", name: "Hot handload", cal: ".30-06", wt: 165, bc: 0.45, drag: "G1", mv: 2950, hp: true },
        { id: "cl-mild", name: "Mild handload", cal: ".30-06", wt: 165, bc: 0.45, mv: 2600, hp: false },
        { id: "cl-unknown", name: "Unknown", cal: ".30-06", wt: 165, bc: 0.45, mv: 2700 },
      ],
      hpAccepted: ["cg-old", "cg-new", "f-007"],
    },
    session: { gunId: "cg-old", loadId: "cl-hot" },
  };

  it("sanitises custom entries and fails safe on missing answers", () => {
    const parsed = parseBackup(JSON.stringify(raw))!;
    expect(parsed.safe.customGuns.map((g) => g.id)).toEqual(["cg-old", "cg-new", "cg-nostd"]);
    expect(parsed.safe.customGuns.find((g) => g.id === "cg-nostd")!.std).toBe(true);
    expect(parsed.safe.customGuns.find((g) => g.id === "cg-new")!.zero).toBe(1000);
    expect(parsed.safe.customLoads.find((l) => l.id === "cl-unknown")!.hp).toBe(true);
    expect(parsed.safe.hpAccepted).toEqual(["cg-new"]);
    // Restored session on a standard-pressure custom gun never keeps the hot load.
    expect(parsed.session.gunId).toBe("cg-old");
    expect(parsed.session.loadId).not.toBe("cl-hot");
    expect(parsed.session.loadId).not.toBe("cl-unknown");
    expect(sanitizeCustomGuns("junk")).toEqual([]);
    expect(sanitizeCustomLoads([null, 5, {}])).toEqual([]);
  });

  it("applies the hard block and disclaimer to custom pairs", () => {
    const safe = sanitizeSafe(raw.safe);
    const guns = libraryGuns(safe);
    const pool = libraryLoads(safe);
    expect(guns.length).toBe(GUNS.length + 3);
    const old = guns.find((g) => g.id === "cg-old")!;
    const modern = guns.find((g) => g.id === "cg-new")!;
    const hot = pool.find((l) => l.id === "cl-hot")!;
    expect(compatibleLoads(old, pool).some((l) => l.hp)).toBe(false);
    expect(solveCard(input(old, hot))).toBeNull();
    expect(checkPair(modern, hot, []).needsDisclaimer).toBe(true);
    expect(checkPair(modern, hot, safe.hpAccepted).needsDisclaimer).toBe(false);
    expect(checkPair(modern, hot, safe.hpAccepted).cautions.length).toBe(1);
    // A hot custom load stays blocked on built-in Std-Pressure firearms.
    expect(compatibleLoads(gunById("f-007"), pool).some((l) => l.id === "cl-hot" || l.id === "cl-unknown")).toBe(false);
    expect(compatibleLoads(gunById("f-007"), pool).some((l) => l.id === "cl-mild")).toBe(true);
    expect(customGun(safe.customGuns[0]).custom).toBe(true);
    expect(customLoad(safe.customLoads[0]).custom).toBe(true);
    const card = solveCard(input(modern, pool.find((l) => l.id === "cl-mild")!));
    expect(card).not.toBeNull();
  });
});

describe("v1.1 review fixes", () => {
  const modern = customGun({ id: "cg-modern", maker: "Shop", model: "Bolt 308", cal: ".308 Win", barrel: 22, sh: 1.5, zero: 100, twist: 10, unit: "MOA", click: 0.25, std: false } as never);
  const hot = customLoad({ id: "cl-hot", name: "Hot 150", cal: ".308 Win", wt: 150, bc: 0.4, drag: "G1", mv: 2900, hp: true } as never);
  const safeWith = () => sanitizeSafe({});

  it("Compare uses the same gate: no DOPE until the custom high-pressure disclaimer is accepted", () => {
    const before = pairState(modern, hot, safeWith());
    expect(before.ok).toBe(false);
    expect(before.pair.needsDisclaimer).toBe(true);
    const after = pairState(modern, hot, { ...safeWith(), hpAccepted: ["cg-modern"] });
    expect(after.ok).toBe(true);
    expect(after.pair.cautions.length).toBeGreaterThan(0);
    const std = gunById("f-007")!;
    for (const load of LOADS.filter((l) => calibersMatch(std.cal, l.cal) && l.hp)) expect(pairState(std, load, safeWith()).ok).toBe(false);
  });

  it("cautions (does not block) when a saved speed is far above the catalog where SAAMI has no row", () => {
    const cooey = gunById("f-080")!;
    const mini = loadById("a-180")!;
    const cat = effectiveMv(cooey, mini, 59).mv;
    expect(speedCaution(cooey, mini, cat * 1.05, cat)).toBeNull();
    expect(speedCaution(cooey, mini, cat * 1.2, cat)).toMatch(/STRONG CAUTION: Std-Pressure/);
    expect(speedCaution(cooey, mini, null, cat)).toBeNull();
    expect(isBlockedPair(cooey, mini)).toBe(false);
    expect(checkPair(cooey, mini).blocked).toBe(false);
  });

  it("trues with the shot angle and distance basis, and caps the speed at the app limit", () => {
    const gun = gunById(XPR_ID)!;
    const load = compatibleLoads(gun)[0];
    const base = { gun, load, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, zeroYd: 100, rangeYd: 400, unit: "MOA" as const };
    const angledIn = input(gun, load, { maxYd: 600, inclineDeg: 30, windMph: 0, stepYd: 50 });
    const angled = solveCard(angledIn)!;
    const losYd = losDistance(400, 30, "horizontal");
    const row = dopeRows(angledIn, angled).find((r) => Math.abs(r.yards - 400) < 1) ?? null;
    expect(row).not.toBeNull();
    // Truing the angled, line-of-sight come-up at 400 should give back the catalog speed.
    {
      if (!row) return;
      const res = trueMuzzleVelocity({ ...base, observed: row.elev, inclineDeg: 30, distBasis: "los" })!;
      expect(Math.abs(res.mv59 - effectiveMv(gun, load, 59).mv)).toBeLessThan(15);
      // Ignoring the angle would give a different answer.
      const flat = trueMuzzleVelocity({ ...base, observed: row.elev })!;
      expect(Math.abs(flat.mv59 - res.mv59)).toBeGreaterThan(15);
    }
    expect(losYd).toBeGreaterThan(400);
    const tiny = trueMuzzleVelocity({ ...base, observed: -50 });
    expect(tiny === null || tiny.mv59 <= LIMITS.muzzleFps[1]).toBe(true);
  });

  it("guards the solver against impossible inputs", () => {
    const gun = gunById(XPR_ID)!;
    const load = compatibleLoads(gun)[0];
    expect(cardInputValid(input(gun, load))).toBe(true);
    expect(solveCard(input(gun, load, { zeroYd: 0 }))).toBeNull();
    expect(solveCard(input(gun, load, { tempF: -500 }))).toBeNull();
    expect(solveCard(input(gun, load, { altFt: 200000 }))).toBeNull();
    expect(solveCard({ ...input(gun, { ...load, g1: 0, g7: 0 }) })).toBeNull();
    expect(solveCard(input(gun, load, { customMv: -10 }))).toBeNull();
    const slow = solveTrajectory(200, 0.05, false, 1, 1116, 25, 1.5, 1000);
    expect(slow.traj.every((p) => Number.isFinite(p.n) && Number.isFinite(p.v))).toBe(true);
  });

  it("zeroes so the path crosses the sight line at the zero distance", () => {
    const sol = solveTrajectory(1200, 0.12, false, densityRatio(59, 0, 50, 29.92), 1116, 200, 1.5, 300);
    expect(Math.abs(atDist(sol.traj, 600).n * 12)).toBeLessThan(0.01);
  });

  it("draws the reticle hold where the target goes: below for hold over, left for hold right", () => {
    expect(holdOffset(3, 0).y).toBeGreaterThan(0);
    expect(holdOffset(0, 2).x).toBeLessThan(0);
    expect(holdOffset(0, -2).x).toBeGreaterThan(0);
  });

  it("labels CSV clicks with the turret click size", () => {
    const gun = gunById(XPR_ID)!;
    const load = compatibleLoads(gun)[0];
    const cin = input(gun, load);
    const card = solveCard(cin)!;
    const csv = dopeCsv({ gun, load, card, rows: dopeRows(cin, card), settings: { ...DEFAULT_SETTINGS, adjUnit: "MOA" }, zeroYd: 100, tempF: 59, altFt: 0, pressure: 29.92, humidity: 50, windMph: 10, incline: 0, distBasis: "los", pair: null } as never);
    expect(csv).toContain("Clicks (" + gun.click + " MOA)");
  });

  it("serves built assets cache-first in the web app", () => {
    const sw = readFileSync("public/sw.js", "utf8");
    expect(sw).toMatch(/startsWith\("\/assets\/"\)/);
    expect(sw).toMatch(/response\.ok/);
  });
});
