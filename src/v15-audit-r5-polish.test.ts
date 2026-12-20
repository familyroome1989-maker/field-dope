import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, type SafeData, type SavedLoadout } from "./storage";
import { GAME, GUNS, LOADS, SPECIES_ROWS, compatibleLoads, isBlockedPair } from "./ballistics/catalog";
import { isTargetOnlyLoad } from "./ballistics/expansion";
import { ethicalMaxText, evaluateSuitability } from "./ballistics/suitability";
import { displayBand, displayMaxDist, displayMinDist } from "./units";
import { activeOpticDefaults } from "./scopes";
import { emptyNote } from "./storage";
import { suggestAlternateRigs, type HuntingConditions } from "./huntingFlow";
import { saveCurrentAsLoadout } from "./loadouts";
import { FieldProvider } from "./model";
import { GamePanel, SafePanel } from "./panels";
import { MorePanel } from "./screens";
import { HoldPanel, SheetProvider } from "./screens";
import { App } from "./App";

const XPR = "f-014";
const POWER_SHOK_350 = "a-029";
const RIMFIRE = "f-015";
const MINI_MAG_CPHP = "a-181";

const gun = (id: string) => GUNS.find((g) => g.id === id)!;
const load = (id: string) => LOADS.find((l) => l.id === id)!;
const game = (name: string) => GAME.find((g) => g.name === name)!;

const data = new Map<string, string>();
function seed(safe: object, session: object, settings: object = {}) {
  data.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", appMode: "hunting", ...settings }));
  data.set(SAFE_KEY, JSON.stringify(safe));
  data.set(SESSION_KEY, JSON.stringify({ temp: "59", alt: "0", pressure: "29.92", wind: "0", ...session }));
}
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});
const render = (el: React.ReactElement) => renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, el)));
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ");

const STD_COND: HuntingConditions = { tempF: 59, altFt: 0, pressureInHg: 29.92, inclineDeg: 0, humidity: 50, headFps: 0 };

describe("Metric max distances are floored so the displayed max never passes the true limit", () => {
  it("floors upper bounds and ceils lower bounds in meters, leaves yards unchanged", () => {
    expect(displayMaxDist(181, "m")).toBe(165); // 165.5 m
    expect(displayMaxDist(83, "m")).toBe(75); // 75.9 m
    expect(displayMaxDist(181, "yd")).toBe(181);
    expect(displayMinDist(0, "m")).toBe(0);
    expect(displayMinDist(76, "m")).toBe(70); // 69.5 m
    expect(displayBand("0–181 yd", "m")).toBe("0–165 m");
    expect(displayBand("76–294 yd", "m")).toBe("70–268 m");
    expect(displayBand("0–170 yd", "yd")).toBe("0–170 yd");
    expect(displayBand("None", "m")).toBe("None");
  });

  it("every displayed metric band upper bound converts back to no more than the true yard limit", () => {
    for (let yd = 0; yd <= 1000; yd++) {
      const m = displayMaxDist(yd, "m");
      expect(m / 0.9144).toBeLessThanOrEqual(yd + 1e-9);
    }
  });

  it("Hold in meters shows the floored expansion limit, ethical band, and max ethical distance", () => {
    seed(DEFAULT_SAFE, { gunId: XPR, loadId: POWER_SHOK_350, tab: "hold", targetGameId: game("Whitetail Deer").id, quickRange: "80" }, { distUnit: "m" });
    const t = text(render(createElement(HoldPanel)));
    const row = evaluateSuitability(gun(XPR), load(POWER_SHOK_350), 59, 0, 100).find((r) => r.name === "Whitetail Deer")!;
    const maxM = displayMaxDist(row.ethical!.maxYd, "m");
    expect(t).toContain("Whitetail Deer · " + row.verdict + " · 0–" + maxM + " m");
    expect(t).toContain(ethicalMaxText(row, (y) => String(displayMaxDist(y, "m")), "m")!);
    expect(t).not.toMatch(/\b166 m\b/);
    expect(t).toContain("Expansion limit about " + maxM + " m");
    expect(t).toContain(maxM + "exp. m");
  });

  it("the metric default optic notice uses cm and m", () => {
    seed(DEFAULT_SAFE, { gunId: XPR, loadId: POWER_SHOK_350, tab: "hold", quickRange: "80" }, { distUnit: "m" });
    const t = text(render(createElement(HoldPanel)));
    expect(t).toContain("Using default optic values:");
    expect(t).toContain("sight height (3.8 cm)");
    expect(t).not.toContain("sight height (1.5 in)");
    expect(activeOpticDefaults(gun(XPR), emptyNote(), null, "m").items.join(", ")).toContain("zero (" + Math.round(gun(XPR).zero * 0.9144) + " m)");
    expect(activeOpticDefaults(gun(XPR), emptyNote(), null).items).toContain("sight height (1.5 in)");
  });
});

describe(".22 LR small game: no expansion caution when today's animal does not need expansion", () => {
  it("Squirrel shows a calm 'not required' hint instead of the marginal expansion banner", () => {
    expect(SPECIES_ROWS.find((r) => r[0] === "Squirrel")![3]).toBe(0);
    seed(DEFAULT_SAFE, { gunId: RIMFIRE, loadId: MINI_MAG_CPHP, tab: "hold", targetGameId: game("Squirrel").id, quickRange: "25" });
    const t = text(render(createElement(HoldPanel)));
    expect(t).toContain("Expansion: not required for Squirrel.");
    expect(t).not.toMatch(/Expansion at 25 yd:\s*marginal/);
    expect(t).not.toMatch(/Expansion at 25 yd:\s*not expected/);
  });

  it("keeps the expansion note when today's animal needs expansion, and when no animal is picked", () => {
    seed(DEFAULT_SAFE, { gunId: XPR, loadId: POWER_SHOK_350, tab: "hold", targetGameId: game("Whitetail Deer").id, quickRange: "100" });
    expect(text(render(createElement(HoldPanel)))).toContain("Expansion at 100 yd:");
    seed(DEFAULT_SAFE, { gunId: RIMFIRE, loadId: MINI_MAG_CPHP, tab: "hold", quickRange: "25" });
    expect(text(render(createElement(HoldPanel)))).toMatch(/Expansion at 25 yd:\s*marginal/);
  });
});

describe("Alternate rig suggestions check Saved Rigs first", () => {
  function savedRig(gunId: string, loadId: string, name: string): SafeData {
    const res = saveCurrentAsLoadout(
      { ...DEFAULT_SAFE },
      { gunId, loadId },
      { name, opticKind: "scoped", scopeId: "sc-001", scopeName: "Scope", sightHeightIn: 1.5, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "" },
    );
    if (!res.ok) throw new Error(res.reason);
    return res.safe;
  }

  it("recommends the user's saved rig and its saved ammo before scanning owned firearms", () => {
    const rimfireLoad = compatibleLoads(gun(RIMFIRE), LOADS)[0];
    const elk = game("Elk");
    const big = GUNS.find((g) => g.cal === ".30-06") ?? GUNS.find((g) => g.cal === ".308")!;
    const savedLoad = compatibleLoads(big, LOADS).find((l) => {
      if (!l.hunt || isTargetOnlyLoad(l) || isBlockedPair(big, l)) return false;
      const row = evaluateSuitability(big, l, 59, 0, 100).find((r) => r.name === "Elk");
      return !!row && row.verdict.startsWith("Recommended");
    })!;
    const safe = { ...savedRig(big.id, savedLoad.id, "Elk Rig"), ownedIds: [RIMFIRE, big.id] };
    const s = suggestAlternateRigs(elk, RIMFIRE, rimfireLoad.id, safe, STD_COND)!;
    expect(s.tier).toBe("safe");
    expect(s.options[0].loadoutId).toBe(safe.loadouts[0].id);
    expect(s.options[0].rigName).toBe("Elk Rig");
    expect(s.options[0].gun.id).toBe(big.id);
    expect(s.options[0].load.id).toBe(savedLoad.id);
    expect(s.headline).toContain('saved rig "Elk Rig"');
  });

  it("a saved rig with a target-only load is never suggested", () => {
    const rimfireLoad = compatibleLoads(gun(RIMFIRE), LOADS)[0];
    const big = GUNS.find((g) => g.cal === ".30-06") ?? GUNS.find((g) => g.cal === ".308")!;
    const target = compatibleLoads(big, LOADS).find((l) => isTargetOnlyLoad(l) || !l.hunt);
    if (!target) return;
    const safe = savedRig(big.id, target.id, "Target Rig");
    const s = suggestAlternateRigs(game("Elk"), RIMFIRE, rimfireLoad.id, safe, STD_COND);
    if (s) for (const o of s.options) expect(o.loadoutId).toBeUndefined();
  });

  it("falls back to owned firearms when no saved rig is ethical", () => {
    const rimfireLoad = compatibleLoads(gun(RIMFIRE), LOADS)[0];
    const big = GUNS.find((g) => g.cal === ".30-06") ?? GUNS.find((g) => g.cal === ".308")!;
    const safe: SafeData = { ...DEFAULT_SAFE, ownedIds: [RIMFIRE, big.id], loadouts: [] as SavedLoadout[] };
    const s = suggestAlternateRigs(game("Elk"), RIMFIRE, rimfireLoad.id, safe, STD_COND)!;
    expect(s.tier).toBe("safe");
    expect(s.options[0].loadoutId).toBeUndefined();
  });
});

describe("Copy and layout polish", () => {
  it("empty My Safe says Backups (Import) and the backup note no longer mentions My Game", () => {
    seed(DEFAULT_SAFE, { tab: "rig", rigView: "safe" });
    const html = render(createElement(SafePanel));
    expect(html).toContain("Backups (Import)");
    expect(html).not.toContain("Backups (Export &amp; Import)");
    expect(text(html)).not.toContain("My Game");
  });

  it("More > Mode lists Range | Hunting in the same order as the top bar", () => {
    seed(DEFAULT_SAFE, { tab: "more" }, { appMode: "range" });
    const t = text(render(createElement(MorePanel)));
    const i = t.indexOf("Mode");
    const seg = t.slice(i, i + 40);
    expect(seg.indexOf("Range")).toBeGreaterThanOrEqual(0);
    expect(seg.indexOf("Range")).toBeLessThan(seg.indexOf("Hunting"));
    expect(t).not.toContain("At the Range");
  });

  it("Today's Animal card drops the duplicate Max and labels the limit", () => {
    seed(DEFAULT_SAFE, { gunId: XPR, loadId: POWER_SHOK_350, tab: "game", targetGameId: game("Black Bear").id });
    const t = text(render(createElement(GamePanel)));
    expect(t).toMatch(/Ethical range 0–\d+ yd · /);
    expect(t).not.toMatch(/· Max \d/);
    expect(t).toMatch(/Limit: (below min energy|below expansion velocity|below ethical hit probability|beyond table max)/);
  });

  it("removes the duplicate (estimate) from the expansion label", async () => {
    const { expansionBand, expansionInfo } = await import("./ballistics/expansion");
    const info = expansionInfo(load(POWER_SHOK_350));
    expect(expansionBand(info, 1900).label).not.toContain("(estimate)");
  });

  it("the launch prompt makes the app behind it inert", () => {
    seed(DEFAULT_SAFE, { tab: "hold" });
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain("start-prompt");
    expect(html).toMatch(/<div class="app no-print" inert=""/);
  });

  it("publish notes point to hrroutdoors.com", () => {
    const md = readFileSync("APP_STORE_PUBLISH.md", "utf8");
    expect(md).toContain("https://hrroutdoors.com/privacy.html");
    expect(md).toContain("https://hrroutdoors.com/support.html");
    expect(md).not.toContain("github.io");
  });
});
