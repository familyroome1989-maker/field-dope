import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, blankSession, loadSession, tableResetOnSwitch, type SafeData } from "./storage";
import { applyLoadout, currentSetupDraft, saveCurrentAsLoadout } from "./loadouts";
import { FieldProvider } from "./model";
import { RigPanel, SheetProvider } from "./screens";
import { truingSuggestedDistance } from "./panels";

const data = new Map<string, string>();
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});
function seed(safe: Partial<SafeData>, session: object, settings: object = {}) {
  data.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", appMode: "range", ...settings }));
  data.set(SAFE_KEY, JSON.stringify({ ...DEFAULT_SAFE, ...safe }));
  data.set(SESSION_KEY, JSON.stringify({ tab: "rig", rigView: "sight", ...session }));
}
const render = () => renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(RigPanel))));

function knownDistanceInput(html: string): string {
  const at = html.indexOf("Known distance (");
  expect(at).toBeGreaterThan(-1);
  const input = html.slice(at).match(/<input[^>]*>/);
  expect(input).not.toBeNull();
  return input![0];
}

const RIFLE_350 = { gunId: "f-014", loadId: "a-029" };
const HANDGUN_9 = { gunId: "f-011", loadId: "a-031" };
const RIMFIRE_22 = { gunId: "f-015", loadId: "a-039" };

describe("v1.5 Truing known distance default", () => {
  it("defaults trueRange to blank and sanitizes a missing trueRange to blank", () => {
    expect(blankSession().trueRange).toBe("");
    seed({}, RIFLE_350);
    expect(loadSession({ ...DEFAULT_SETTINGS, startup: "last" }, DEFAULT_SAFE).trueRange).toBe("");
    data.set(SESSION_KEY, JSON.stringify({ ...RIFLE_350 }));
    expect(loadSession({ ...DEFAULT_SETTINGS, startup: "last" }, DEFAULT_SAFE).trueRange).toBe("");
  });

  it("suggests 1.5x the zero, rounded to 5: 25 -> 40, 50 -> 75, 100 -> 150, 200 -> 300", () => {
    expect(truingSuggestedDistance(25, "yd")).toBe(40);
    expect(truingSuggestedDistance(50, "yd")).toBe(75);
    expect(truingSuggestedDistance(100, "yd")).toBe(150);
    expect(truingSuggestedDistance(200, "yd")).toBe(300);
    for (const z of [10, 15, 25, 36, 50, 75, 100, 150, 200, 300]) {
      expect(truingSuggestedDistance(z, "yd")).toBeGreaterThan(z);
      expect(truingSuggestedDistance(z, "m") * 1.0936133).toBeGreaterThan(z - 1);
    }
  });

  it("renders a blank Known distance with the 1.5x-zero placeholder", () => {
    for (const [rig, hint] of [[RIFLE_350, "e.g. 150"], [RIMFIRE_22, "e.g. 75"], [HANDGUN_9, "e.g. 40"]] as const) {
      seed({}, rig);
      const input = knownDistanceInput(render());
      expect(input).toContain('value=""');
      expect(input).toContain('placeholder="' + hint + '"');
    }
  });

  it("follows a saved zero (200 yd zero -> e.g. 300)", () => {
    seed({ notes: { "f-014": { ...DEFAULT_SAFE.notes["f-014"], zeroYd: "200" } } } as Partial<SafeData>, RIFLE_350);
    expect(knownDistanceInput(render())).toContain('placeholder="e.g. 300"');
  });

  it("shows the metric placeholder in meters", () => {
    seed({}, RIFLE_350, { distUnit: "m" });
    expect(knownDistanceInput(render())).toContain('placeholder="e.g. ' + truingSuggestedDistance(100, "m") + '"');
  });

  it("mentions that farther past zero gives a cleaner speed read", () => {
    seed({}, RIFLE_350);
    expect(render()).toContain("farther past your zero gives a cleaner speed read");
  });

  it("clears the Truing distance and amount when the firearm changes or a different saved rig is loaded", () => {
    const prev = { gunId: "f-014", activeLoadoutId: null };
    expect(tableResetOnSwitch(prev, { gunId: "f-011", loadId: "" })).toMatchObject({ trueRange: "", trueObserved: "" });
    expect(tableResetOnSwitch(prev, { gunId: "", loadId: "" })).toMatchObject({ trueRange: "", trueObserved: "" });
    expect(tableResetOnSwitch(prev, { gunId: "f-014", loadId: "a-030" })).not.toHaveProperty("trueRange");
    expect(tableResetOnSwitch(prev, { activeLoadoutId: "lo-new", gunId: "f-015", loadId: "a-039" })).toMatchObject({ trueRange: "", trueObserved: "" });
    expect(tableResetOnSwitch({ gunId: "f-014", activeLoadoutId: "lo-a" }, { activeLoadoutId: "lo-a" })).not.toHaveProperty("trueRange");
  });

  it("a loaded saved rig clears Truing entries through the session change", () => {
    const draft = { ...currentSetupDraft(DEFAULT_SAFE, RIMFIRE_22)!, name: "Rimfire rig" };
    const saved = saveCurrentAsLoadout(DEFAULT_SAFE, RIMFIRE_22, draft);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    const before = { ...blankSession(), ...RIFLE_350, trueRange: "300", trueObserved: "2" };
    const res = applyLoadout(saved.safe, before, saved.loadout.id);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const after = { ...before, ...tableResetOnSwitch(before, res.session) };
    expect(after.gunId).toBe("f-015");
    expect(after.trueRange).toBe("");
    expect(after.trueObserved).toBe("");
  });
});
