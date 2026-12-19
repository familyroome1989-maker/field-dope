import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "./App";
import { CardPanel, HoldPanel, RigPanel } from "./screens";
import { FieldProvider } from "./model";
import { dopeCsv, dopeLegend } from "./exporting";
import { gunPlatform } from "./loadouts";
import { SAFE_KEY, SESSION_KEY, SETTINGS_KEY, migrateNav, type SafeData } from "./storage";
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


describe("v1.5 unified My Safe, Rig tabs, Open sights, and Range flow", () => {
  function seedStorage(safe: Partial<SafeData>, session: Record<string, unknown>, settings: Record<string, unknown> = {}) {
    const store = new Map<string, string>();
    store.set(SAFE_KEY, JSON.stringify({ ...DEFAULT_SAFE, ...safe }));
    store.set(SESSION_KEY, JSON.stringify({ ...blankSession(), temp: "59", alt: "0", pressure: "29.92", wind: "5", humidity: "50", ...session }));
    store.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", ...settings }));
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
        clear: () => { store.clear(); },
      },
      configurable: true,
    });
  }

  function renderPanel(Component: () => ReactNode) {
    return renderToStaticMarkup(createElement(FieldProvider, null, createElement(Component)));
  }

  it("maps legacy rigView 'loadouts' cleanly to 'safe' in migrateNav", () => {
    expect(migrateNav("rig", "table", "loadouts")).toEqual({ tab: "rig", tool: "table", rigView: "safe" });
  });

  it("renders exact Rig sub-tab order: 4 tabs in Range (Firearm, My Safe, Sight-in, Compare) and 3 in Hunting (Firearm, My Safe, Compare)", () => {
    seedStorage({}, { tab: "rig", rigView: "setup" }, { appMode: "range" });
    const rangeHtml = renderPanel(RigPanel);
    const rangeTabs = [...rangeHtml.matchAll(/role="tab"[^>]*>([^<]+)<\/button>/g)].map((m) => m[1]);
    expect(rangeTabs).toEqual(["Firearm", "My Safe", "Sight-in", "Compare"]);
    expect(rangeHtml).not.toContain(">Loadouts</button>");

    seedStorage({}, { tab: "rig", rigView: "setup" }, { appMode: "hunting" });
    const huntHtml = renderPanel(RigPanel);
    const huntTabs = [...huntHtml.matchAll(/role="tab"[^>]*>([^<]+)<\/button>/g)].map((m) => m[1]);
    expect(huntTabs).toEqual(["Firearm", "My Safe", "Compare"]);
    expect(huntHtml).not.toContain(">Loadouts</button>");
    expect(huntHtml).not.toContain(">Sight-in</button>");
  });

  it("classifies Rifles and Handguns cleanly and renders both groups in My Safe", () => {
    const rifle = GUNS.find((g) => !g.std && g.cal === ".308")!;
    const rifleLoad = compatibleLoads(rifle, LOADS)[0];
    const handgun = GUNS.find((g) => g.barrel <= 10)!;
    const handgunLoad = compatibleLoads(handgun, LOADS)[0];

    expect(gunPlatform(rifle)).toBe("rifle");
    expect(gunPlatform(handgun)).toBe("handgun");

    const s1 = saveCurrentAsLoadout(DEFAULT_SAFE, { gunId: rifle.id, loadId: rifleLoad.id }, {
      name: "Whitetail 308",
      opticKind: "scoped",
      scopeId: "leupold-vx-3hd-3-5-10x40",
      scopeName: "Leupold VX-3HD 3.5-10x40",
      sightHeightIn: 1.75,
      zeroYd: 100,
      turretUnit: "MOA",
      clickSize: 0.25,
    });
    if (!s1.ok) throw new Error(s1.reason);
    expect(s1.safe.ownedIds).toContain(rifle.id);

    const s2 = saveCurrentAsLoadout(s1.safe, { gunId: handgun.id, loadId: handgunLoad.id }, {
      name: "Range Pistol",
      opticKind: "open",
      sightHeightIn: 0.75,
      zeroYd: 25,
      turretUnit: "MOA",
      clickSize: 0.25,
    });
    if (!s2.ok) throw new Error(s2.reason);
    expect(s2.safe.ownedIds).toContain(handgun.id);

    seedStorage(s2.safe, { gunId: rifle.id, loadId: rifleLoad.id, tab: "rig", rigView: "safe" }, { appMode: "range" });
    const safeHtml = renderPanel(RigPanel);
    expect(safeHtml).toContain(">Rifles</h4>");
    expect(safeHtml).toContain(">Handguns</h4>");
    expect(safeHtml).toContain("Whitetail 308");
    expect(safeHtml).toContain("Range Pistol");
    expect(safeHtml).toContain("Open sights");

    // Quick-load bar appears on Rig > Firearm when 1+ saved rigs exist
    seedStorage(s2.safe, { gunId: rifle.id, loadId: rifleLoad.id, tab: "rig", rigView: "setup" }, { appMode: "range" });
    const setupHtml = renderPanel(RigPanel);
    expect(setupHtml).toContain("Quick-load from My Safe");
    expect(setupHtml).toContain("Whitetail 308");
    expect(setupHtml).toContain("Range Pistol");
  });

  it("shows next-step buttons on Rig > Firearm for valid pairs and hides them for blocked pairs", () => {
    const rifle = GUNS.find((g) => !g.std && g.cal === ".308")!;
    const rifleLoad = compatibleLoads(rifle, LOADS)[0];

    seedStorage({}, { gunId: rifle.id, loadId: rifleLoad.id, tab: "rig", rigView: "setup" }, { appMode: "range" });
    const rangeHtml = renderPanel(RigPanel);
    expect(rangeHtml).toContain("Go to Hold");
    expect(rangeHtml).toContain(">Sight-in</button>");
    expect(rangeHtml).toContain("Save to My Safe");

    seedStorage({}, { gunId: rifle.id, loadId: rifleLoad.id, tab: "rig", rigView: "setup" }, { appMode: "hunting" });
    const huntHtml = renderPanel(RigPanel);
    expect(huntHtml).toContain("Go to Hold");
    expect(huntHtml).toContain(">Game</button>");

    // Blocked pair (5.56 NATO in .223 Rem) must NOT show next-step buttons
    const rem223 = GUNS.find((g) => g.cal === ".223" && g.chamber === "223rem") ?? GUNS.find((g) => g.std)!;
    const blockedLoad = LOADS.find((l) => isBlockedPair(rem223, l))!;
    seedStorage({}, { gunId: rem223.id, loadId: blockedLoad.id, tab: "rig", rigView: "setup" }, { appMode: "range" });
    const blockedHtml = renderPanel(RigPanel);
    expect(blockedHtml).not.toContain("Go to Hold");
  });

  it("hides turret clicks and turret click legend on Hold, Card, and CSV when Open sights is selected", () => {
    const rifle = GUNS.find((g) => !g.std && g.cal === ".308")!;
    const rifleLoad = compatibleLoads(rifle, LOADS)[0];
    const openNote: GunNote = {
      ...emptyNote(),
      opticKind: "open",
      sightHeightIn: "0.9",
      zeroYd: "100",
    };

    seedStorage({ notes: { [rifle.id]: openNote } }, { gunId: rifle.id, loadId: rifleLoad.id, tab: "hold", quickRange: "200" }, { appMode: "range" });
    const holdHtml = renderPanel(HoldPanel);
    expect(holdHtml).toContain("Open sights");
    expect(holdHtml).toContain("no turret clicks");
    expect(holdHtml).not.toMatch(/clicks (up|down|right|left)/i);

    seedStorage({ notes: { [rifle.id]: openNote } }, { gunId: rifle.id, loadId: rifleLoad.id, tab: "card", tool: "table" }, { appMode: "range" });
    const cardHtml = renderPanel(CardPanel);
    expect(cardHtml).toContain("Open sights — holdover only (no turret clicks)");
    expect(cardHtml).not.toContain("<th>Clicks</th>");

    const legend = dopeLegend({ distUnit: "yd", adjUnit: "MOA", click: 0.25, turretUnit: "MOA", openSights: true });
    expect(legend).toContain("Open sights — holdover only (no turret clicks)");
    expect(legend).not.toContain("Clicks = turret clicks");

    const csv = dopeCsv({
      gun: rifle,
      load: rifleLoad,
      rows: [{ yards: 100, losYd: 100, velocity: 2500, energy: 2100, dropIn: 0, elev: 0, driftIn: 0, windHold: 0, time: 0.12 }],
      settings: { adjUnit: "MOA", appMode: "range", distUnit: "yd" },
      zeroYd: 100,
      tempF: 59,
      altFt: 0,
      pressure: 29.92,
      humidity: 50,
      windMph: 0,
      incline: 0,
      distBasis: "los",
      minExp: null,
      pair: { cautions: [] },
      openSights: true,
    });
    expect(csv).not.toContain("Clicks (");
    expect(csv).toContain("Open sights — holdover only (no turret clicks)");
  });

  it("uses Range-specific footer wording in Range mode and Hunting wording in Hunting mode", () => {
    seedStorage({}, { tab: "rig", rigView: "setup" }, { appMode: "range" });
    const rangeApp = renderToStaticMarkup(createElement(App));
    expect(rangeApp).toContain("Trajectory is a model. Confirm zero on paper.");
    expect(rangeApp).not.toContain("before you hunt");

    seedStorage({}, { tab: "rig", rigView: "setup" }, { appMode: "hunting" });
    const huntApp = renderToStaticMarkup(createElement(App));
    expect(huntApp).toContain("Trajectory is a model. Confirm zero on paper before you hunt.");
  });
});
