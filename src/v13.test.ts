import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_CALIBERS, GUNS, LOADS, calibersMatch, canonicalCaliber, compatibleLoads, customGun, customLoad, isBlockedPair } from "./ballistics/catalog";
import { checkPair } from "./ballistics/safety";
import { saamiBlockCeiling } from "./ballistics/saamiLookup";
import { atDist, nearZeroYd, solveCard } from "./ballistics/solver";
import { CARTRIDGE_STANDARDS } from "./ballistics/standards";
import { diameterFor, stabilityFor } from "./ballistics/stability";
import { APP_BUILD, APP_VERSION } from "./version";
import { DEFAULT_SETTINGS, resolveStartupSession } from "./storage";
import { weatherUpdatedText } from "./model";
import { isTargetOnlyLoad } from "./ballistics/expansion";
import { loadById } from "./ballistics/catalog";

const NEW_CALS = [".338LM", ".300RUM", ".264WM"];
const TOUCHED = [...NEW_CALS, ".360BH", ".400Leg", ".357Mag", "10mm"];
const newGuns = GUNS.filter((g) => Number(g.id.slice(2)) >= 112);
const newLoads = LOADS.filter((l) => Number(l.id.slice(2)) >= 301);

const card = (gun: (typeof GUNS)[number], load: (typeof LOADS)[number]) =>
  solveCard({ gun, load, tempF: 59, altFt: 0, pressureInHg: 29.92, zeroYd: gun.zero, maxYd: 500, windMph: 10, windDirDeg: 90, unit: gun.unit });

describe("1.3 libraries", () => {
  it("adds 11 firearms (f-112 to f-122) and 26 loads (a-301 to a-326)", () => {
    expect(GUNS.length).toBe(119);
    expect(LOADS.length).toBe(326);
    expect(newGuns.map((g) => g.id)).toEqual(Array.from({ length: 11 }, (_, i) => "f-" + (112 + i)));
    expect(newLoads.map((l) => l.id)).toEqual(Array.from({ length: 26 }, (_, i) => "a-" + (301 + i)));
    expect(new Set([...GUNS, ...LOADS].map((x) => x.cal)).size).toBe(66);
  });

  it("has every new cartridge with its firearms and loads", () => {
    const gunsIn = (c: string) => GUNS.filter((g) => g.cal === c).length;
    const loadsIn = (c: string) => LOADS.filter((l) => l.cal === c).length;
    expect([gunsIn(".338LM"), loadsIn(".338LM")]).toEqual([3, 6]);
    expect([gunsIn(".300RUM"), loadsIn(".300RUM")]).toEqual([2, 5]);
    expect([gunsIn(".264WM"), loadsIn(".264WM")]).toEqual([2, 3]);
    expect([gunsIn(".360BH"), loadsIn(".360BH")]).toEqual([2, 4]);
    expect([gunsIn(".400Leg"), loadsIn(".400Leg")]).toEqual([2, 7]);
    expect([gunsIn(".357Mag"), loadsIn(".357Mag")]).toEqual([3, 5]);
    expect([gunsIn("10mm"), loadsIn("10mm")]).toEqual([1, 4]);
    for (const c of NEW_CALS) expect(ALL_CALIBERS).toContain(c);
  });

  it("has no duplicate IDs and no duplicate firearm or load names", () => {
    const ids = [...GUNS, ...LOADS].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    const gn = GUNS.map((g) => g.name.toLowerCase());
    expect(new Set(gn).size).toBe(gn.length);
    const ln = LOADS.map((l) => l.name.toLowerCase());
    expect(new Set(ln).size).toBe(ln.length);
    const sig = LOADS.map((l) => [l.cal, l.name.replace(/\(.*\)/, "").toLowerCase().replace(/[^a-z0-9]/g, "")].join("|"));
    expect(new Set(sig).size).toBe(sig.length);
  });

  it("maps spellings of the new cartridges to the built-in caliber", () => {
    for (const s of [".338 Lapua Mag", ".338 Lapua Magnum", "338 Lapua", ".338 Lapua"]) expect(canonicalCaliber(s), s).toBe(".338LM");
    for (const s of [".300 Remington Ultra Magnum", ".300 Rem Ultra Mag", "300 RUM"]) expect(canonicalCaliber(s), s).toBe(".300RUM");
    for (const s of [".264 Win Mag", ".264 Win. Mag.", ".264 Winchester Magnum"]) expect(canonicalCaliber(s), s).toBe(".264WM");
    expect(calibersMatch(".338 Lapua Magnum", ".338LM")).toBe(true);
    expect(calibersMatch(".338 Lapua Magnum", ".338WM")).toBe(false);
  });

  it("has SAAMI / CIP reference data and bullet diameters for the new cartridges", () => {
    for (const c of ALL_CALIBERS) expect(CARTRIDGE_STANDARDS[c], c).toBeDefined();
    expect(CARTRIDGE_STANDARDS[".338LM"]).toMatchObject({ mapPsi: 65000, pmaxBar: 4200, testBarrelIn: 24 });
    expect(CARTRIDGE_STANDARDS[".300RUM"]).toMatchObject({ mapPsi: 65000, pmaxBar: 4400, testBarrelIn: 24 });
    expect(CARTRIDGE_STANDARDS[".264WM"]).toMatchObject({ mapPsi: 64000, pmaxBar: 4300, testBarrelIn: 24 });
    expect(saamiBlockCeiling(".338 Lapua Magnum", 300)).toBe(2745 + 90);
    expect(saamiBlockCeiling(".300 RUM", 180)).toBe(3225 + 90);
    expect(saamiBlockCeiling(".264 Winchester Magnum", 140)).toBe(3015 + 90);
    const dia: Record<string, number> = { ".338LM": 0.338, ".300RUM": 0.308, ".264WM": 0.264 };
    for (const l of newLoads.filter((l) => NEW_CALS.includes(l.cal))) expect(diameterFor(l), l.name).toBe(dia[l.cal]);
    // Custom loads typed with a new cartridge spelling get the cartridge diameter too.
    for (const [cal, d] of [[".338 Lapua Magnum", 0.338], [".300 RUM", 0.308], [".264 Win. Mag.", 0.264]] as const) {
      const cl = customLoad({ id: "cl-t", name: "Custom test", cal, wt: 180, bc: 0.5, drag: "G1", mv: 2800, hp: false } as never);
      expect(diameterFor(cl), cal).toBe(d);
    }
  });

  it("keeps the published G7 BCs and marks match and subsonic loads as not for hunting", () => {
    const g7 = newLoads.filter((l) => l.drag === "G7").map((l) => l.id);
    expect(g7).toEqual(["a-313", "a-314", "a-315", "a-316", "a-321", "a-322"]);
    for (const id of ["a-305", "a-313", "a-314", "a-316", "a-317", "a-318"]) {
      const l = LOADS.find((x) => x.id === id)!;
      expect(l.bullet, id).toBe("target");
      expect(l.hunt, id).toBe(false);
    }
    for (const id of ["a-309", "a-311"]) {
      const l = LOADS.find((x) => x.id === id)!;
      expect([l.bullet, l.lead, l.hp], id).toEqual(["solid", true, true]);
    }
    expect(LOADS.find((x) => x.id === "a-310")!.hp).toBe(true);
    expect(LOADS.find((x) => x.id === "a-303")!.g1).toBe(0.198);
  });

  it("solves a valid trajectory for every new firearm with every compatible load", () => {
    let pairs = 0;
    for (const c of TOUCHED) {
      for (const g of GUNS.filter((x) => x.cal === c)) {
        const loads = compatibleLoads(g);
        expect(loads.length, g.name).toBeGreaterThan(0);
        for (const l of loads) {
          const s = card(g, l);
          expect(s, g.name + " / " + l.name).not.toBeNull();
          expect(Number.isFinite(s!.em.mv) && s!.em.mv > 0, g.name + " / " + l.name).toBe(true);
          pairs++;
        }
      }
    }
    expect(pairs).toBeGreaterThan(60);
  });

  it("passes the safety and twist-stability checks for every new firearm and load pair", () => {
    for (const g of newGuns) {
      for (const l of LOADS.filter((x) => calibersMatch(x.cal, g.cal))) {
        expect(isBlockedPair(g, l), g.name + " / " + l.name).toBe(false);
        expect(checkPair(g, l).blocked, g.name + " / " + l.name).toBe(false);
        const st = stabilityFor(g, l, l.mv);
        expect(st, g.name + " / " + l.name).not.toBeNull();
        expect(st!.sg, g.name + " / " + l.name).toBeGreaterThan(1.0);
      }
    }
  });

  it("matches custom firearms typed with a new cartridge spelling to the built-in loads", () => {
    const g = customGun({ id: "cg-lm", maker: "Custom", model: "LR", cal: ".338 Lapua Magnum", barrel: 26, twist: 9.4, sh: 1.5, click: 0.25, unit: "MIL", zero: 100, std: false } as never);
    expect(compatibleLoads(g).length).toBe(6);
  });

  it("is version 1.4 build 11 everywhere", () => {
    expect(APP_VERSION).toBe("1.5");
    expect(APP_BUILD).toBe(12);
    expect(JSON.parse(readFileSync("package.json", "utf8")).version).toBe("1.5");
    const pbx = readFileSync("ios/App/App.xcodeproj/project.pbxproj", "utf8");
    expect(pbx.match(/MARKETING_VERSION = 1\.5;/g)?.length).toBe(2);
    expect(pbx.match(/CURRENT_PROJECT_VERSION = 12;/g)?.length).toBe(2);
  });

  it("keeps an intentionally cleared Compare blank on relaunch, and still fills a missing Compare with the firearm", () => {
    const last = { ...DEFAULT_SETTINGS, startup: "last" as const };
    expect(resolveStartupSession(last, { gunId: "f-001", loadId: "a-014", compareGunId: "", compareLoadId: "" }).compareGunId).toBe("");
    expect(resolveStartupSession(last, { gunId: "f-001", loadId: "a-014" }).compareGunId).toBe("f-001");
    expect(resolveStartupSession(last, { gunId: "f-001", loadId: "a-014", compareGunId: "gone" }).compareGunId).toBe("f-001");
  });

  it("finds the 6.5x47 Lapua diameter after removing the stray diameter keys", () => {
    const mk = (cal: string) => ({ id: "x", name: "Custom", cal, wt: 140, dia: undefined }) as never;
    expect(diameterFor(mk("6.5x47 Lapua"))).toBe(0.264);
    const src = readFileSync("src/ballistics/stability.ts", "utf8");
    for (const k of ['"68remspec"', '"338weathery"', '"2250"', '"6.5x47lapua"']) expect(src, k).not.toContain(k);
    expect(src).toContain('"65x47lapua"');
  });

  it("says Not updated when a weather read was offline or failed, and Updated at otherwise", () => {
    const at = new Date(2026, 11, 17, 20, 14);
    expect(weatherUpdatedText({ latitude: 42, longitude: -83, offline: true, altitudeFt: null } as never, at).startsWith("Not updated (8:14 PM) — ")).toBe(true);
    expect(weatherUpdatedText({ latitude: 42, longitude: -83, offline: false, altitudeFt: 900, tempF: null, pressureInHg: null, weatherNote: "The weather service could not be reached." } as never, at).startsWith("Not updated (8:14 PM) — ")).toBe(true);
    expect(weatherUpdatedText({ latitude: 42, longitude: -83, offline: false, altitudeFt: 900, altitudeSource: "gps", tempF: 40, windMph: 5, windFromDeg: 90, pressureInHg: 29.9, weatherNote: null } as never, at).startsWith("Updated at 8:14 PM — ")).toBe(true);
  });

  it("marks the hard-cast woods loads a-309 and a-311 as not hunting, matching the cast-lead rule", () => {
    const raw = JSON.parse(readFileSync("src/catalog.json", "utf8")) as { ammo: { id: string; hunting: boolean }[] };
    for (const id of ["a-309", "a-311"]) {
      expect(raw.ammo.find((a) => a.id === id)!.hunting, id).toBe(false);
      expect(isTargetOnlyLoad(loadById(id)!), id).toBe(true);
    }
  });

  it("falls back to web GPS only when the native plugin is missing, and retries a launch weather blip once", () => {
    const w = readFileSync("src/weather.ts", "utf8");
    expect(w).toContain("if (nativePluginMissing(err)) return null;");
    expect(w).toContain("throw nativePositionError(err, offline);");
    const m = readFileSync("src/model.tsx", "utf8");
    expect(m).toContain("conditions.weatherNote != null && !conditions.offline && conditions.tempF == null");
  });

  it("clears orphaned session, note, and tune keys when a custom firearm or load is deleted", () => {
    const p = readFileSync("src/panels.tsx", "utf8");
    // Deleting now goes through a confirmation and deleteCustomItemWithRigs, which also removes saved rigs using the item.
    expect(p).toContain('if (field.session.gunId === id) field.setSession({ gunId: "", loadId: "" });');
    expect(p).toContain('if (field.session.compareGunId === id) field.setSession({ compareGunId: "", compareLoadId: "" });');
    const lo = readFileSync("src/loadouts.ts", "utf8");
    expect(lo).toContain("delete notes[id];");
    expect(lo).toContain("delete loadData[id];");
    expect(lo).toContain("delete minExp[id];");
    expect(p).toContain("field.humidity, me.user ? me.fps : null, headwindFps(field.windMph, field.windDeg)");
    expect(p).not.toContain('settings.distUnit === "m" ? 0 : 0');
  });

  it("uses the native CoreLocation compass inside the iOS app and keeps the web listener as the fallback", async () => {
    const { nativeCompassAvailable } = await import("./compass");
    expect(nativeCompassAvailable()).toBe(false);
    (globalThis as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true };
    try {
      expect(nativeCompassAvailable()).toBe(true);
    } finally {
      delete (globalThis as { Capacitor?: unknown }).Capacitor;
    }
    const model = readFileSync("src/model.tsx", "utf8");
    expect(model).toContain("if (nativeCompassAvailable()) {");
    expect(model).toContain("void startNativeCompass(apply, () => {");
    expect(model).toContain('window.addEventListener("deviceorientation", handler);');
    expect(model).toContain('if (!nativeCompassAvailable() && typeof orientation.requestPermission === "function") {');
    const compass = readFileSync("src/compass.ts", "utf8");
    expect(compass).toContain('registerPlugin<CompassPlugin>("Compass")');
    expect(compass).toContain('Compass.addListener("heading"');
  });

  it("ships the native compass plugin, registered with Capacitor and added to the Xcode project", () => {
    const plugin = readFileSync("ios/App/App/CompassPlugin.swift", "utf8");
    expect(plugin).toContain("public class CompassPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate");
    expect(plugin).toContain('public let jsName = "Compass"');
    expect(plugin).toContain("newHeading.trueHeading >= 0");
    expect(plugin).toContain("newHeading.headingAccuracy >= 0");
    const vc = readFileSync("ios/App/App/FieldDOPEViewController.swift", "utf8");
    expect(vc).toContain("bridge?.registerPluginInstance(CompassPlugin())");
    expect(readFileSync("ios/App/App/CapacitorView.swift", "utf8")).toContain("FieldDOPEViewController()");
    const pbx = readFileSync("ios/App/App.xcodeproj/project.pbxproj", "utf8");
    expect(pbx.match(/CompassPlugin\.swift in Sources/g)?.length).toBe(2);
    expect(pbx.match(/FieldDOPEViewController\.swift in Sources/g)?.length).toBe(2);
    expect(readFileSync("ios/App/App/Info.plist", "utf8")).not.toContain("NSMotionUsageDescription");
  });
});

describe("1.3 near zero", () => {
  const gun = GUNS.find((g) => !g.id.startsWith("c") && compatibleLoads(g).length > 0 && !compatibleLoads(g).every((l) => isBlockedPair(g, l)))!;
  const load = compatibleLoads(gun).find((l) => !isBlockedPair(gun, l))!;
  const solve = (zeroYd: number) => solveCard({ gun, load, tempF: 59, altFt: 0, pressureInHg: 29.92, zeroYd, maxYd: 500, windMph: 0, windDirDeg: 90, unit: gun.unit })!;

  it("finds a realistic near zero for a 200-yard zero", () => {
    const c = solve(200);
    const near = nearZeroYd(c.sol.traj, 200);
    expect(near).not.toBeNull();
    expect(near!).toBeGreaterThan(20);
    expect(near!).toBeLessThan(70);
    expect(Math.abs(atDist(c.sol.traj, near! * 3).n * 12)).toBeLessThan(0.1);
    expect(atDist(c.sol.traj, ((near! + 200) / 2) * 3).n).toBeGreaterThan(0);
    console.log("near zero at 200 yd:", near!.toFixed(1), gun.id, load.id);
  });

  it("returns null for a short 25-yard zero", () => {
    expect(nearZeroYd(solve(25).sol.traj, 25)).toBeNull();
  });
});
