import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GAME, GUNS, LOADS, compatibleLoads, isBlockedPair } from "./ballistics/catalog";
import { isTargetOnlyLoad } from "./ballistics/expansion";
import { SCOPES, SCOPE_MAKERS, activeOpticDefaults, filterScopes, isOpticComplete, opticMissingFields, resolveScopeDefaults, scopeById } from "./scopes";
import { HUNTING_REGIONS, isOutOfRegion, regionFromCoords } from "./regionDetect";
import { suggestAlternateRigs, topRecommendedGame, type HuntingConditions } from "./huntingFlow";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, blankSession, emptyNote, exportBackup, parseBackup, sanitizeSafe, type GunNote } from "./storage";
import { applyLoadout, currentSetupDraft, loadoutLabel, saveCurrentAsLoadout } from "./loadouts";

const STD_COND: HuntingConditions = {
  tempF: 59,
  altFt: 0,
  pressureInHg: 29.92,
  inclineDeg: 0,
  humidity: 50,
  headFps: 0,
};

describe("v1.5 pre-loaded 106-scope catalog", () => {
  it("bundles all 106 verified scopes across 13 brands with valid IDs and click values", () => {
    expect(SCOPES).toHaveLength(106);
    expect(SCOPE_MAKERS).toHaveLength(13);
    const ids = new Set(SCOPES.map((s) => s.id));
    expect(ids.size).toBe(106);
    for (const sc of SCOPES) {
      expect(sc.id).toMatch(/^sc-\d{3}$/);
      expect(sc.maker.length).toBeGreaterThan(0);
      expect(sc.label.length).toBeGreaterThan(0);
      expect(["MOA", "MIL"]).toContain(sc.turretUnit);
      expect(sc.clickSize).toBeGreaterThan(0);
    }
  });

  it("resolves dual MOA/MIL scopes to match the user's preferred More adjustment unit", () => {
    const dual = SCOPES.find((s) => s.moaClick != null && s.milClick != null);
    expect(dual).toBeDefined();
    const moaRes = resolveScopeDefaults(dual!, "MOA");
    expect(moaRes.turretUnit).toBe("MOA");
    expect(moaRes.clickSize).toBe(dual!.moaClick);

    const milRes = resolveScopeDefaults(dual!, "MIL");
    expect(milRes.turretUnit).toBe("MIL");
    expect(milRes.clickSize).toBe(dual!.milClick);
  });

  it("filters scopes cleanly by brand and search query", () => {
    const leupold = filterScopes("Leupold", "");
    expect(leupold.length).toBeGreaterThan(10);
    expect(leupold.every((s) => s.maker === "Leupold")).toBe(true);

    const vx5 = filterScopes("All", "VX-5HD");
    expect(vx5.length).toBeGreaterThan(0);
    expect(vx5.every((s) => s.label.toLowerCase().includes("vx-5hd"))).toBe(true);

    expect(scopeById("sc-001")?.maker).toBe("Leupold");
    expect(scopeById("nonexistent")).toBeNull();
  });

  it("contains zero internal audit notes or source URLs in scopes.json", () => {
    const raw = readFileSync("src/scopes.json", "utf8");
    expect(raw).not.toContain("source_url");
    expect(raw).not.toContain("audit_notes");
    expect(raw).not.toContain("http://");
    expect(raw).not.toContain("https://");
  });
});

describe("v1.5 Open sights vs Scoped validation and manual defaults warning", () => {
  it("requires Scope, Sight height, Zero, Click unit, and Click size for Scoped My Safe rigs", () => {
    const blank = emptyNote();
    expect(isOpticComplete(blank)).toBe(false);
    expect(opticMissingFields(blank)).toEqual(["Scope", "Sight height", "Zero distance", "Click unit", "Click size"]);

    const completeScoped: GunNote = {
      ...blank,
      opticKind: "scoped",
      scopeId: "sc-001",
      scopeName: "Leupold VX-6HD Gen 2 1-6x24",
      sightHeightIn: "1.75",
      zeroYd: "100",
      turretUnit: "MOA",
      clickValue: "0.25",
    };
    expect(isOpticComplete(completeScoped)).toBe(true);
    expect(opticMissingFields(completeScoped)).toEqual([]);
  });

  it("requires only Sight height and Zero distance for Open sights in My Safe", () => {
    const incompleteOpen: GunNote = { ...emptyNote(), opticKind: "open" };
    expect(opticMissingFields(incompleteOpen)).toEqual(["Sight height", "Zero distance"]);

    const completeOpen: GunNote = { ...incompleteOpen, sightHeightIn: "0.8", zeroYd: "50" };
    expect(isOpticComplete(completeOpen)).toBe(true);
    expect(opticMissingFields(completeOpen)).toEqual([]);
  });

  it("flags manual setups using catalog defaults and clears when My Safe or Loadout supplies values", () => {
    const gun = GUNS[0];
    const defaults = activeOpticDefaults(gun, emptyNote(), null);
    expect(defaults.usingDefaults).toBe(true);
    expect(defaults.items.length).toBeGreaterThanOrEqual(2);

    const filled: GunNote = {
      ...emptyNote(),
      opticKind: "scoped",
      scopeName: "Custom 3-9x40",
      sightHeightIn: "1.6",
      zeroYd: "100",
      turretUnit: "MOA",
      clickValue: "0.25",
    };
    expect(activeOpticDefaults(gun, filled, null).usingDefaults).toBe(false);
  });
});

describe("v1.5 Offline GPS region detection and out-of-region flagging", () => {
  it("maps coordinates offline to exact catalog hunting regions", () => {
    expect(regionFromCoords(42.33, -83.05)).toBe("North America"); // Detroit
    expect(regionFromCoords(64.84, -147.72)).toBe("North America"); // Fairbanks, AK
    expect(regionFromCoords(-25.75, 28.23)).toBe("Africa — Plains Game"); // Pretoria
    expect(regionFromCoords(51.5, -0.12)).toBe("Europe / Asia / Exotic"); // London
    expect(regionFromCoords(35.68, 139.69)).toBe("Europe / Asia / Exotic"); // Tokyo
    expect(regionFromCoords(-33.87, 151.21)).toBe("Europe / Asia / Exotic"); // Sydney
    expect(regionFromCoords(-34.6, -58.38)).toBe("Europe / Asia / Exotic"); // Buenos Aires
    expect(regionFromCoords(999, 0)).toBeNull();
    expect(HUNTING_REGIONS.every((r) => GAME.some((g) => g.region === r))).toBe(true);
  });

  it("flags animals outside the chosen region while allowing All regions without flagging", () => {
    expect(isOutOfRegion("North America", "Africa — Dangerous Game")).toBe(true);
    expect(isOutOfRegion("North America", "North America")).toBe(false);
    expect(isOutOfRegion("All", "Africa — Dangerous Game")).toBe(false);
  });

  it("makes zero network calls in regionDetect.ts and scopes.ts", () => {
    expect(readFileSync("src/regionDetect.ts", "utf8")).not.toContain("fetch(");
    expect(readFileSync("src/scopes.ts", "utf8")).not.toContain("fetch(");
  });
});

describe("v1.5 Hunting Flow: Top 3 game and Two-Tier Alternate Rig suggestions", () => {
  it("returns up to Top 3 ethically recommended game in the chosen region for a safe hunting rig", () => {
    const gun = GUNS.find((g) => g.cal === ".308")!;
    const load = compatibleLoads(gun, LOADS).find((l) => l.hunt && !isTargetOnlyLoad(l) && !isBlockedPair(gun, l))!;
    const top = topRecommendedGame(gun, load, "North America", DEFAULT_SAFE, STD_COND, 3);
    expect(top.length).toBeGreaterThan(0);
    expect(top.length).toBeLessThanOrEqual(3);
    for (const hit of top) {
      expect(hit.game.region).toBe("North America");
      expect(hit.row.verdict.startsWith("Recommended")).toBe(true);
    }
  });

  it("never recommends game for blocked pairs or target-only loads", () => {
    // 5.56 NATO in .223 Rem chamber
    const gun223 = GUNS.find((g) => LOADS.some((l) => l.cal === "5.56" && isBlockedPair(g, l)))!;
    const load556 = LOADS.find((l) => l.cal === "5.56")!;
    expect(isBlockedPair(gun223, load556)).toBe(true);
    expect(topRecommendedGame(gun223, load556, "North America", DEFAULT_SAFE, STD_COND, 3)).toEqual([]);

    // Target-only FMJ/match load
    const gun308 = GUNS.find((g) => g.cal === ".308")!;
    const targetLoad = compatibleLoads(gun308, LOADS).find((l) => isTargetOnlyLoad(l))!;
    expect(topRecommendedGame(gun308, targetLoad, "North America", DEFAULT_SAFE, STD_COND, 3)).toEqual([]);
  });

  it("Tier 1: recommends a suitable firearm from My Safe first when current rig is unsuitable", () => {
    const rimfire = GUNS.find((g) => g.cal === ".22LR")!;
    const rimfireLoad = compatibleLoads(rimfire, LOADS).find((l) => !isBlockedPair(rimfire, l))!;
    const elkGun = GUNS.find((g) => g.cal === ".30-06") ?? GUNS.find((g) => g.cal === ".308")!;
    const elk = GAME.find((g) => g.name === "Elk")!;

    const safe = { ...DEFAULT_SAFE, ownedIds: [rimfire.id, elkGun.id] };
    const suggestion = suggestAlternateRigs(elk, rimfire.id, rimfireLoad.id, safe, STD_COND);
    expect(suggestion).not.toBeNull();
    expect(suggestion!.tier).toBe("safe");
    expect(suggestion!.headline).toContain("safe");
    expect(suggestion!.options[0].gun.id).toBe(elkGun.id);
    expect(suggestion!.options[0].inSafe).toBe(true);
    expect(suggestion!.options[0].load.hunt).toBe(true);
    expect(isTargetOnlyLoad(suggestion!.options[0].load)).toBe(false);
    expect(isBlockedPair(suggestion!.options[0].gun, suggestion!.options[0].load)).toBe(false);
  });

  it("Tier 2: falls back to 1–3 catalog options when no firearm in My Safe is ethical for the animal", () => {
    const rimfire = GUNS.find((g) => g.cal === ".22LR")!;
    const rimfireLoad = compatibleLoads(rimfire, LOADS).find((l) => !isBlockedPair(rimfire, l))!;
    const elk = GAME.find((g) => g.name === "Elk")!;

    const safe = { ...DEFAULT_SAFE, ownedIds: [rimfire.id] };
    const suggestion = suggestAlternateRigs(elk, rimfire.id, rimfireLoad.id, safe, STD_COND);
    expect(suggestion).not.toBeNull();
    expect(suggestion!.tier).toBe("catalog");
    expect(suggestion!.options.length).toBeGreaterThanOrEqual(1);
    expect(suggestion!.options.length).toBeLessThanOrEqual(3);
    for (const opt of suggestion!.options) {
      expect(opt.row.verdict.startsWith("Recommended")).toBe(true);
      expect(opt.load.hunt).toBe(true);
      expect(isTargetOnlyLoad(opt.load)).toBe(false);
      expect(isBlockedPair(opt.gun, opt.load)).toBe(false);
    }
  });

  it("returns null when the active rig is already ethically Recommended for the chosen animal", () => {
    const gun = GUNS.find((g) => g.cal === ".308")!;
    const load = compatibleLoads(gun, LOADS).find((l) => l.hunt && !isTargetOnlyLoad(l) && !isBlockedPair(gun, l))!;
    const deer = GAME.find((g) => g.name === "Whitetail Deer")!;
    const suggestion = suggestAlternateRigs(deer, gun.id, load.id, DEFAULT_SAFE, STD_COND);
    expect(suggestion).toBeNull();
  });
});

describe("v1.5 Backwards compatibility for legacy notes, loadouts, and backups", () => {
  it("loads v1.0–v1.4 notes and loadouts without opticKind/scopeId and round-trips new fields cleanly", () => {
    const gun = GUNS[0];
    const load = compatibleLoads(gun, LOADS)[0];

    // Legacy safe (no opticKind or scopeId)
    const legacy = sanitizeSafe({
      ownedIds: [gun.id],
      notes: {
        [gun.id]: { zeroYd: "100", sightHeightIn: "1.5", customMv: "", clickValue: "0.25", turretUnit: "MOA", notes: "Old note" },
      },
      loadouts: [
        { id: "lo-legacy1", name: "Old Rig", gunId: gun.id, loadId: load.id, scopeName: "3-9x40", sightHeightIn: 1.5, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, updatedAt: 1000 },
      ],
    });
    expect(legacy.notes[gun.id].opticKind).toBe("scoped");
    expect(legacy.notes[gun.id].scopeId).toBe("");
    expect(legacy.loadouts).toHaveLength(1);

    // New open-sights loadout save + apply + backup round-trip
    const session = { ...blankSession(), gunId: gun.id, loadId: load.id };
    const draft = currentSetupDraft(legacy, session)!;
    const saved = saveCurrentAsLoadout(legacy, session, { ...draft, name: "Brush Rig", opticKind: "open", sightHeightIn: 0.85, zeroYd: 50 });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(loadoutLabel(saved.loadout)).toBe("Brush Rig · Open sights");

    const applied = applyLoadout(saved.safe, session, saved.loadout.id);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.safe.notes[gun.id].opticKind).toBe("open");

    const backupJson = JSON.stringify(exportBackup(DEFAULT_SETTINGS, applied.safe, { ...session, ...applied.session }));
    const restored = parseBackup(backupJson);
    expect(restored).not.toBeNull();
    expect(restored!.safe.notes[gun.id].opticKind).toBe("open");
    expect(restored!.safe.loadouts.some((l) => l.name === "Brush Rig" && l.opticKind === "open")).toBe(true);
  });
});
