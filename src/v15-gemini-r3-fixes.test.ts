import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import catalog from "./catalog.json";
import { DEFAULT_SAFE, blankSession, type SafeData } from "./storage";
import { GUNS, compatibleLoads, loadById } from "./ballistics/catalog";
import { deleteCustomItemWithRigs, rigZeroText, saveCurrentAsLoadout, type LoadoutDraft } from "./loadouts";
import { displayDist } from "./units";

const panels = readFileSync("src/panels.tsx", "utf8");
const loadoutsPanel = readFileSync("src/loadoutsPanel.tsx", "utf8");
const between = (src: string, start: string, end: string) => {
  const a = src.indexOf(start);
  expect(a).toBeGreaterThan(-1);
  const b = src.indexOf(end, a + start.length);
  return src.slice(a, b > -1 ? b : undefined);
};

describe("Gemini r3 fixes", () => {
  it("1.1 pocket card Save Image (PNG) never falls through to <a download> in the native app", () => {
    const body = between(panels, "async function saveImage()", "async function share()");
    const native = between(body, "if (isNativeApp()) {", "const link = document.createElement(\"a\");");
    expect(native).toContain('setNote("Sharing isn\'t available on this device. Take a screenshot or try Print.");');
    expect(native.trimEnd().endsWith("return;\n    }")).toBe(true);
  });

  it("1.3 pocket card guards a null PNG and revokes preview blob URLs", () => {
    const body = between(panels, "async function saveImage()", "async function share()");
    expect(body).toMatch(/if \(!blob\) \{\s*setNote\([^)]+\);\s*return;\s*\}/);
    const modal = between(panels, "function PocketModal(", "async function saveImage()");
    expect(modal).toMatch(/useEffect\(\(\) => \(\) => \{\s*if \(image\) URL\.revokeObjectURL\(image\);\s*\}, \[image\]\);/);
  });

  it("1.2 deleting a custom firearm or load computes removed saved rigs before updating the safe", () => {
    for (const [fn, ref] of [["function deleteCustomGun(id: string)", "gunId"], ["function deleteCustomLoad(id: string)", "loadId"]] as const) {
      const body = between(panels, fn, "setConfirmDelete(null);");
      expect(body).toContain("const res = deleteCustomItemWithRigs(safe, { " + ref + ": id });");
      expect(body).toContain("field.setSafe(res.safe);");
      expect(body).toContain("clearActiveIfRemoved(res.removedRigIds);");
      expect(body).not.toContain("let removed");
      expect(body.indexOf("const res =")).toBeLessThan(body.indexOf("clearActiveIfRemoved("));
    }
  });

  it("1.2 deleteCustomItemWithRigs reports the saved rigs removed with a custom firearm or load", () => {
    const gun = GUNS.find((g) => !g.std && compatibleLoads(g).length > 0)!;
    const load = compatibleLoads(gun)[0];
    const draft: LoadoutDraft = { name: "Rig", scopeName: "3-9x40 scope", sightHeightIn: 1.5, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "" };
    const customGun = { id: "cg-test", maker: "Custom", model: "Test", cal: gun.cal, barrel: gun.barrel, twist: 10, sh: 1.5, click: 0.25, unit: "MOA", zero: 100, std: false } as unknown as SafeData["customGuns"][number];
    let safe: SafeData = { ...DEFAULT_SAFE, customGuns: [customGun], ownedIds: [customGun.id] };
    const r = saveCurrentAsLoadout(safe, { ...blankSession(), gunId: customGun.id, loadId: load.id }, draft);
    if (!r.ok) throw new Error(r.reason);
    safe = r.safe;
    const res = deleteCustomItemWithRigs(safe, { gunId: customGun.id });
    expect(res.removedRigIds).toEqual(safe.loadouts.map((lo) => lo.id));
    expect(res.safe.loadouts).toEqual([]);
    expect(res.safe.customGuns).toEqual([]);
  });

  it("1.4 My Safe saved rig list shows the zero to 0.1 in meters, matching the active rig card", () => {
    const section = between(loadoutsPanel, "export function SavedRigsSection()", "Zero {zeroShown}");
    expect(section).toContain("const zeroShown = Math.round(displayDist(lo.zeroYd, settings.distUnit) * 10) / 10;");
    expect(Math.round(displayDist(100, "m") * 10) / 10).toBe(91.4);
    expect(rigZeroText(100, "m")).toBe("91.4 m zero");
  });

  it("1.5 every lead-bullet catalog load, including a-206, is marked hunting: false", () => {
    const a206 = catalog.ammo.find((a) => a.id === "a-206")!;
    expect(a206.leadBullet).toBe(true);
    expect(a206.hunting).toBe(false);
    expect(catalog.ammo.filter((a) => a.leadBullet && a.hunting !== false).map((a) => a.id)).toEqual([]);
    expect(loadById("a-206")).toBeDefined();
  });
});
