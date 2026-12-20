import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, blankSession, exportBackup, parseBackup, sanitizeSafe, sanitizeSettings, type SafeData, type Session } from "./storage";
import { GUNS, LOADS, compatibleLoads, customGun } from "./ballistics/catalog";
import { checkPair } from "./ballistics/safety";
import { deleteCustomItemWithRigs, savedRigsUsing } from "./loadouts";
import { emptyNote } from "./storage";
import { applyLoadout, checkLoadoutPair, currentSetupDraft, deleteLoadout, editLoadout, guidedCompare, guidedSetup, guidedSight, saveCurrentAsLoadout, type LoadoutDraft } from "./loadouts";
import { FieldProvider } from "./model";
import { RigPanel, SheetProvider } from "./screens";
import { APP_BUILD, APP_VERSION } from "./version";

const data = new Map<string, string>();
function stub() {
  data.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
}
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});
function seed(safe: object, session: object, settings: object = {}) {
  stub();
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", ...settings }));
  data.set(SAFE_KEY, JSON.stringify(safe));
  data.set(SESSION_KEY, JSON.stringify({ temp: "59", alt: "0", pressure: "29.92", wind: "10", ...session }));
}
function render(panel: () => unknown) {
  return renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(panel as never))));
}

const stdGun = GUNS.find((g) => g.std)!;
const stdHpLoad = LOADS.find((l) => l.hp && l.cal === stdGun.cal)!;
const stdOkLoad = compatibleLoads(stdGun)[0];
const modernGun = GUNS.find((g) => !g.std && compatibleLoads(g).length > 0)!;
const modernLoad = compatibleLoads(modernGun)[0];

const safeWith = (extra: Partial<SafeData> = {}): SafeData => ({ ...DEFAULT_SAFE, ...extra });
const sessionWith = (gunId: string, loadId: string): Session => ({ ...blankSession(), gunId, loadId });
const draft = (extra: Partial<LoadoutDraft> = {}): LoadoutDraft => ({ name: "Deer Rig", scopeName: "3-9x40 scope", sightHeightIn: 1.75, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "", ...extra });

describe("1.5 version", () => {
  it("is 1.5 build 12 everywhere", () => {
    expect(APP_VERSION).toBe("1.5");
    expect(APP_BUILD).toBe(12);
    expect(JSON.parse(readFileSync("package.json", "utf8")).version).toBe("1.5");
    const pbx = readFileSync("ios/App/App.xcodeproj/project.pbxproj", "utf8");
    expect(pbx.match(/MARKETING_VERSION = 1\.5;/g)?.length).toBe(2);
    expect(pbx.match(/CURRENT_PROJECT_VERSION = 12;/g)?.length).toBe(2);
  });
});

describe("saved loadouts", () => {
  it("saves the current setup with clamped values and trimmed text", () => {
    const safe = safeWith();
    const current = currentSetupDraft(safe, sessionWith(modernGun.id, modernLoad.id))!;
    expect(current.sightHeightIn).toBe(modernGun.sh);
    const r = saveCurrentAsLoadout(safe, sessionWith(modernGun.id, modernLoad.id), draft({ name: "  Deer\u0007 Rig  ", sightHeightIn: 99, zeroYd: 5000, clickSize: 9 }), 5);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.loadout.id).toMatch(/^lo-/);
    expect(r.loadout.name).toBe("Deer Rig");
    expect(r.loadout.scopeName).toBe("3-9x40 scope");
    expect(r.loadout.sightHeightIn).toBe(6);
    expect(r.loadout.zeroYd).toBe(1000);
    expect(r.loadout.clickSize).toBe(2);
    expect(r.loadout.gunId).toBe(modernGun.id);
    expect(r.loadout.loadId).toBe(modernLoad.id);
    expect(r.safe.loadouts).toHaveLength(1);
  });

  it("refuses to save without a firearm and ammo", () => {
    const r = saveCurrentAsLoadout(safeWith(), sessionWith(modernGun.id, ""), draft());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/Pick a firearm and ammo/);
  });

  it("applies a loadout: firearm, ammo, sight height, zero, turret unit, click size, and marks it active", () => {
    const saved = saveCurrentAsLoadout(safeWith(), sessionWith(modernGun.id, modernLoad.id), draft({ sightHeightIn: 2.1, zeroYd: 200, turretUnit: "MIL", clickSize: 0.1 }));
    if (!saved.ok) throw new Error("save failed");
    const r = applyLoadout(saved.safe, sessionWith("", ""), saved.loadout.id);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.session.gunId).toBe(modernGun.id);
    expect(r.session.loadId).toBe(modernLoad.id);
    expect(r.session.activeLoadoutId).toBe(saved.loadout.id);
    const note = r.safe.notes[modernGun.id];
    expect(note.sightHeightIn).toBe("2.1");
    expect(note.zeroYd).toBe("200");
    expect(note.turretUnit).toBe("MIL");
    expect(note.clickValue).toBe("0.1");
  });

  it("edits and deletes a loadout", () => {
    const saved = saveCurrentAsLoadout(safeWith(), sessionWith(modernGun.id, modernLoad.id), draft());
    if (!saved.ok) throw new Error("save failed");
    const edited = editLoadout(saved.safe, saved.loadout.id, draft({ name: "Elk Rig", scopeName: "", zeroYd: 150, sightHeightIn: 0.01 }));
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.loadout.name).toBe("Elk Rig");
    expect(edited.loadout.scopeName).toBeUndefined();
    expect(edited.loadout.zeroYd).toBe(150);
    expect(edited.loadout.sightHeightIn).toBe(0.1);
    expect(edited.loadout.gunId).toBe(modernGun.id);
    const gone = deleteLoadout(edited.safe, saved.loadout.id);
    expect(gone.loadouts).toHaveLength(0);
  });
});

describe("loadouts never bypass a safety rule", () => {
  it("the std-pressure test pair is really hard-blocked", () => {
    expect(stdHpLoad).toBeDefined();
    expect(checkPair(stdGun, stdHpLoad).blocked).toBe(true);
  });

  it("cannot save a hard-blocked pair", () => {
    const r = saveCurrentAsLoadout(safeWith(), sessionWith(stdGun.id, stdHpLoad.id), draft());
    expect(r.ok).toBe(false);
    expect(safeWith().loadouts).toHaveLength(0);
  });

  it("cannot apply a loadout whose pair became hard-blocked", () => {
    // A custom firearm saved as modern, then switched to Std-Pressure Only.
    const custom = { id: "cg-test1", maker: "Custom", model: "Rifle", cal: stdHpLoad.cal, barrel: stdGun.barrel, twist: 10, sh: 1.5, click: 0.25, unit: "MOA" as const, zero: 100, std: false };
    const lo = { id: "lo-blocked", name: "Old rig", gunId: custom.id, loadId: stdHpLoad.id, sightHeightIn: 1.5, zeroYd: 100, turretUnit: "MOA" as const, clickSize: 0.25, updatedAt: 1 };
    const modernSafe = sanitizeSafe({ customGuns: [custom], loadouts: [lo] });
    expect(modernSafe.customGuns).toHaveLength(1);
    const stdSafe: SafeData = { ...modernSafe, customGuns: [{ ...modernSafe.customGuns[0], std: true }] };
    if (!checkPair(customGun({ ...custom, std: true }), stdHpLoad).blocked) return; // pair not blocked for this caliber: nothing to test
    const r = applyLoadout(stdSafe, sessionWith("", ""), lo.id);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/not loaded/);
    // The same loadout is dropped when restored from a backup.
    const restored = parseBackup(JSON.stringify({ kind: "field-dope", settings: {}, safe: { customGuns: [{ ...custom, std: true }], loadouts: [lo] }, session: {} }))!;
    expect(restored.safe.loadouts).toHaveLength(0);
  });

  it("drops hard-blocked built-in pairs on restore but keeps allowed ones", () => {
    const blocked = { id: "lo-a", name: "Blocked", gunId: stdGun.id, loadId: stdHpLoad.id, sightHeightIn: 1.5, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, updatedAt: 1 };
    const ok = { id: "lo-b", name: "Fine", gunId: stdGun.id, loadId: stdOkLoad.id, sightHeightIn: 1.5, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, updatedAt: 1 };
    const restored = parseBackup(JSON.stringify({ kind: "field-dope", settings: {}, safe: { loadouts: [blocked, ok] }, session: {} }))!;
    expect(restored.safe.loadouts.map((l) => l.id)).toEqual(["lo-b"]);
  });

  it("blocks a loadout when a saved speed for the pair is too fast for a Std-Pressure Only firearm", () => {
    const saved = saveCurrentAsLoadout(safeWith(), sessionWith(stdGun.id, stdOkLoad.id), draft());
    if (!saved.ok) throw new Error("save failed");
    const fast: SafeData = { ...saved.safe, loadData: { [stdGun.id]: { [stdOkLoad.id]: { chronoMv: "9000" } } } };
    expect(checkLoadoutPair(fast, stdGun.id, stdOkLoad.id).ok).toBe(false);
    expect(applyLoadout(fast, sessionWith("", ""), saved.loadout.id).ok).toBe(false);
  });

  it("handles a deleted custom firearm or ammo with a clear notice", () => {
    const lo = { id: "lo-gone", name: "Gone rig", gunId: "cg-deleted", loadId: modernLoad.id, sightHeightIn: 1.5, zeroYd: 100, turretUnit: "MOA" as const, clickSize: 0.25, updatedAt: 1 };
    const safe = sanitizeSafe({ loadouts: [lo] });
    expect(safe.loadouts).toHaveLength(1);
    const r = applyLoadout(safe, sessionWith("", ""), lo.id);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/firearm saved in this loadout is no longer available/);
    const lo2 = { ...lo, id: "lo-gone2", gunId: modernGun.id, loadId: "cl-deleted" };
    const r2 = applyLoadout(sanitizeSafe({ loadouts: [lo2] }), sessionWith("", ""), lo2.id);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.reason).toMatch(/ammo saved in this loadout is no longer available/);
  });
});

describe("backup round-trip and older backups", () => {
  it("round-trips loadouts and the guided setting", () => {
    const saved = saveCurrentAsLoadout(safeWith(), sessionWith(modernGun.id, modernLoad.id), draft({ notes: "Cold bore" }));
    if (!saved.ok) throw new Error("save failed");
    const session = { ...sessionWith(modernGun.id, modernLoad.id), activeLoadoutId: saved.loadout.id };
    const text = JSON.stringify(exportBackup({ ...DEFAULT_SETTINGS, guidedHighlights: false }, saved.safe, session));
    const back = parseBackup(text)!;
    expect(back.safe.loadouts).toEqual(saved.safe.loadouts);
    expect(back.settings.guidedHighlights).toBe(false);
    expect(back.session.activeLoadoutId).toBe(saved.loadout.id);
  });

  it("accepts older backups without loadouts or guidedHighlights", () => {
    const back = parseBackup(JSON.stringify({ kind: "field-dope", settings: { theme: "dark" }, safe: { ownedIds: [] }, session: { gunId: modernGun.id, loadId: modernLoad.id } }))!;
    expect(back.safe.loadouts).toEqual([]);
    expect(back.settings.guidedHighlights).toBe(true);
    expect(back.session.activeLoadoutId).toBeNull();
    expect(back.session.gunId).toBe(modernGun.id);
  });

  it("cleans malformed loadout entries on restore", () => {
    const junk = [null, 3, { id: "bad", gunId: modernGun.id, loadId: modernLoad.id }, { id: "lo-x", gunId: 5 }, { id: "lo-y", name: "x".repeat(90), gunId: modernGun.id, loadId: modernLoad.id, sightHeightIn: "abc", zeroYd: -4, clickSize: 50, turretUnit: "XYZ", scopeName: "a\u0001b" }, { id: "lo-y", gunId: modernGun.id, loadId: modernLoad.id }];
    const safe = sanitizeSafe({ loadouts: junk });
    expect(safe.loadouts).toHaveLength(1);
    const lo = safe.loadouts[0];
    expect(lo.name.length).toBe(40);
    expect(lo.sightHeightIn).toBe(modernGun.sh);
    expect(lo.zeroYd).toBe(modernGun.zero);
    expect(lo.clickSize).toBe(2);
    expect(["MOA", "MIL"]).toContain(lo.turretUnit);
    expect(lo.scopeName).toBe("ab");
  });
});

describe("guided highlights", () => {
  it("defaults to on and persists off", () => {
    expect(DEFAULT_SETTINGS.guidedHighlights).toBe(true);
    expect(sanitizeSettings({}).guidedHighlights).toBe(true);
    expect(sanitizeSettings({ guidedHighlights: false }).guidedHighlights).toBe(false);
    expect(sanitizeSettings({ guidedHighlights: "no" }).guidedHighlights).toBe(true);
  });

  it("points at the next required field only, and respects off", () => {
    expect(guidedSetup(true, false, false)).toBe("firearm");
    expect(guidedSetup(true, true, false)).toBe("ammo");
    expect(guidedSetup(true, true, true)).toBeNull();
    expect(guidedSetup(false, false, false)).toBeNull();
    expect(guidedCompare(true, true, false, false)).toBe("compare-firearm");
    expect(guidedCompare(true, true, true, false)).toBe("compare-ammo");
    expect(guidedCompare(true, true, true, true)).toBeNull();
    expect(guidedCompare(false, true, false, false)).toBeNull();
    expect(guidedSight(true, true, "", "", "")).toBe("sight-distance");
    expect(guidedSight(true, true, "100", "", "")).toBe("sight-vertical");
    expect(guidedSight(true, true, "100", "2", "")).toBe("sight-horizontal");
    expect(guidedSight(true, true, "100", "0", "1")).toBeNull();
    expect(guidedSight(false, true, "", "", "")).toBeNull();
  });

  it("highlights the firearm picker on Rig, then ammo, and nothing when off", () => {
    seed({}, { gunId: "", loadId: "", tab: "rig", rigView: "setup" });
    expect(render(RigPanel).match(/guided-next/g)?.length).toBe(1);
    seed({}, { gunId: modernGun.id, loadId: "", tab: "rig", rigView: "setup" });
    const html = render(RigPanel);
    expect(html.match(/guided-next/g)?.length).toBe(1);
    expect(html).toMatch(/guided-next"><span>Ammo/);
    seed({}, { gunId: "", loadId: "", tab: "rig", rigView: "setup" }, { guidedHighlights: false });
    expect(render(RigPanel)).not.toContain("guided-next");
  });

  it("shows saved rigs inside My Safe (no separate Loadouts tab) and maps legacy rigView loadouts to My Safe", () => {
    const saved = saveCurrentAsLoadout(safeWith(), sessionWith(modernGun.id, modernLoad.id), draft());
    if (!saved.ok) throw new Error("save failed");
    seed(saved.safe, { gunId: modernGun.id, loadId: modernLoad.id, tab: "rig", rigView: "loadouts", activeLoadoutId: saved.loadout.id });
    const html = render(RigPanel);
    expect(html).not.toContain(">Loadouts</button>");
    expect(html).toContain(">My Safe</button>");
    expect(html).toContain("Deer Rig");
    expect(html).toContain("Active");
  });

  it("disables saved rig Delete while Firearm and zero is locked", () => {
    const saved = saveCurrentAsLoadout(safeWith(), sessionWith(modernGun.id, modernLoad.id), draft());
    if (!saved.ok) throw new Error("save failed");
    const session = { gunId: modernGun.id, loadId: modernLoad.id, tab: "rig", rigView: "safe" };
    seed(saved.safe, session);
    const unlocked = render(RigPanel);
    expect(unlocked).toMatch(/<button type="button" class="ghost">Delete<\/button>/);
    seed(saved.safe, session, { lockFirearm: true });
    const locked = render(RigPanel);
    expect(locked).toMatch(/<button type="button" class="ghost" disabled="">Delete<\/button>/);
    expect(locked).not.toMatch(/<button type="button" class="ghost">Delete<\/button>/);
    expect(locked).toContain("Unlock to load, save, edit, or delete saved rigs.");
  });

  it("guards Confirm delete and the delete handler with Field lock", () => {
    // Static rendering cannot open Confirm delete, so check the source keeps both guards.
    const src = readFileSync("src/loadoutsPanel.tsx", "utf8");
    expect(src).toMatch(/onClick=\{\(\) => remove\(lo\)\} disabled=\{locked\}>Confirm delete<\/button>/);
    expect(src).toMatch(/function remove\(lo: SavedLoadout\) \{[\s\S]*?if \(locked\) \{[\s\S]*?return;[\s\S]*?deleteLoadout\(/);
  });
});

describe("1.5 r3 audit fixes", () => {
  it("uses the defined --line color for every divider (no undefined --border)", () => {
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).not.toContain("var(--border)");
    expect(css).toMatch(/\.setup-optic-box \{[^}]*var\(--line\)/);
    expect(css).toMatch(/\.safe-divider \{[^}]*var\(--line\)/);
  });

  it("lets the Rig segbar scroll sideways instead of clipping under large text", () => {
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).toMatch(/\.segbar \{[^}]*overflow-x: auto;[^}]*-webkit-overflow-scrolling: touch;/);
    expect(css).toMatch(/\.segbar button \{[^}]*flex: 1 0 auto;[^}]*min-width: max-content;/);
  });

  it("has one Zero box on Rig > Firearm, with quick-zero presets only", () => {
    seed(safeWith(), { gunId: modernGun.id, loadId: modernLoad.id, tab: "rig", rigView: "setup" });
    const html = render(RigPanel);
    expect(html).toContain("Quick zero");
    expect(html).not.toContain("Custom zero");
    expect(html).not.toMatch(/>\s*Custom\s*<\/button>/);
  });

  it("shows DOPE Card in the Rig > Firearm next-step bar in Range and Hunting modes", () => {
    for (const appMode of ["range", "hunting"]) {
      seed(safeWith(), { gunId: modernGun.id, loadId: modernLoad.id, tab: "rig", rigView: "setup" }, { appMode });
      const html = render(RigPanel);
      expect(html).toContain("Go to Hold");
      expect(html).toContain(appMode === "range" ? "Sight-in" : "Game");
      expect(html).toContain(">DOPE Card</button>");
    }
  });

  it("keeps saved muzzle velocity in the same explicit Save as optic and zero in My Safe", () => {
    const src = readFileSync("src/panels.tsx", "utf8");
    expect(src).toContain("onCommit={(customMv) => patchDraft({ customMv })}");
    expect(src).not.toContain("field.updateNote(gunId, { customMv })");
    expect(src).toContain("const mvBlock = draftSpeedBlock(draft.customMv);");
  });
});

describe("1.5 r3 open sights in Sight-in", () => {
  const sight = { tab: "rig", rigView: "sight", sightRange: "50", sightLow: "3", sightRight: "1.5", sightVert: "low", sightHoriz: "right" };

  it("shows offsets and iron-sight guidance instead of turret clicks for open sights", () => {
    seed(safeWith({ notes: { [modernGun.id]: { ...emptyNote(), opticKind: "open" } } }), { gunId: modernGun.id, loadId: modernLoad.id, ...sight }, { appMode: "range" });
    const html = render(RigPanel);
    expect(html).toContain("Open sights: move rear sight in the direction you want impact to move (or front sight opposite)");
    expect(html).toContain("3.0 in");
    expect(html).not.toContain("Dial ");
  });

  it("still shows dial clicks for a scoped rig", () => {
    seed(safeWith({ notes: { [modernGun.id]: { ...emptyNote(), opticKind: "scoped" } } }), { gunId: modernGun.id, loadId: modernLoad.id, ...sight }, { appMode: "range" });
    const html = render(RigPanel);
    expect(html).toContain("Dial ");
    expect(html).not.toContain("Open sights: move rear sight");
  });
});

describe("1.5 r3 deleting custom firearms and loads", () => {
  const cg = { id: "cg-test1", maker: "Test", model: "Custom Rifle", cal: modernGun.cal, barrel: modernGun.barrel, twist: modernGun.twist, sh: modernGun.sh, click: modernGun.click, unit: modernGun.unit, zero: modernGun.zero, std: modernGun.std } as unknown as SafeData["customGuns"][number];

  it("removes saved rigs that used a deleted custom firearm", () => {
    const saved = saveCurrentAsLoadout({ ...safeWith(), customGuns: [cg] }, sessionWith(cg.id, modernLoad.id), draft({ name: "Custom Rig" }));
    if (!saved.ok) throw new Error("save failed: " + saved.reason);
    expect(savedRigsUsing(saved.safe, { gunId: cg.id })).toHaveLength(1);
    const res = deleteCustomItemWithRigs(saved.safe, { gunId: cg.id });
    expect(res.removedRigIds).toEqual([saved.loadout.id]);
    expect(res.safe.loadouts).toHaveLength(0);
    expect(res.safe.customGuns).toHaveLength(0);
  });

  it("removes saved rigs that used a deleted custom load and leaves other rigs alone", () => {
    const other = saveCurrentAsLoadout(safeWith(), sessionWith(modernGun.id, modernLoad.id), draft({ name: "Other Rig" }));
    if (!other.ok) throw new Error("save failed");
    const rig = { ...other.loadout, id: "lo-custom-load", loadId: "cl-test1" };
    const safe: SafeData = { ...other.safe, loadouts: [...other.safe.loadouts, rig] };
    const res = deleteCustomItemWithRigs(safe, { loadId: "cl-test1" });
    expect(res.removedRigIds).toEqual(["lo-custom-load"]);
    expect(res.safe.loadouts.map((l) => l.name)).toEqual(["Other Rig"]);
  });

  it("asks for confirmation before deleting a custom firearm", () => {
    seed(safeWith({ customGuns: [cg] }), { tab: "rig", rigView: "safe" });
    const html = render(RigPanel);
    expect(html).toContain("Custom Rifle");
    const src = readFileSync("src/panels.tsx", "utf8");
    expect(src).toMatch(/onClick=\{\(\) => deleteCustomGun\(g\.id\)\}>Confirm delete<\/button>/);
    expect(src).toMatch(/function deleteCustomGun\(id: string\) \{\s*if \(locked\) return;/);
    expect(src).toMatch(/function deleteCustomLoad\(id: string\) \{\s*if \(locked\) return;/);
  });
});

describe("1.5 r3 Hunting region chip on Hold", () => {
  const ready = { temp: "59", alt: "0", pressure: "29.92", wind: "5" };

  it("shows the current region chip in Hunting mode only", async () => {
    const { HoldPanel } = await import("./screens");
    seed(safeWith(), { ...ready, gunId: modernGun.id, loadId: modernLoad.id, tab: "hold", region: "North America" }, { appMode: "hunting" });
    const hunting = render(HoldPanel);
    expect(hunting).toContain("Game at this distance");
    expect(hunting).toContain("Region: North America");
    seed(safeWith(), { ...ready, gunId: modernGun.id, loadId: modernLoad.id, tab: "hold", region: "North America" }, { appMode: "range" });
    expect(render(HoldPanel)).not.toContain("Region: North America");
  });
});

describe("1.5 read-only saved rig and conditional Save to My Safe", () => {
  const otherLoad = compatibleLoads(modernGun).find((l) => l.id !== modernLoad.id)!;
  const rigNote = { ...emptyNote(), opticKind: "scoped" as const, scopeName: "3-9x40 scope", sightHeightIn: "1.75", zeroYd: "100", turretUnit: "MOA" as const, clickValue: "0.25" };
  function savedRig(extra: Partial<LoadoutDraft> = {}) {
    const r = saveCurrentAsLoadout(safeWith(), sessionWith(modernGun.id, modernLoad.id), draft(extra));
    if (!r.ok) throw new Error("save failed: " + r.reason);
    return r;
  }

  it("shows a read-only Active Saved Rig card with Edit in My Safe, Switch rig, and Try a manual change, and no Save to My Safe", () => {
    const saved = savedRig({ notes: "cold bore" });
    const safe = { ...saved.safe, notes: { [modernGun.id]: rigNote } };
    seed(safe, { gunId: modernGun.id, loadId: modernLoad.id, tab: "rig", rigView: "setup", activeLoadoutId: saved.loadout.id }, { appMode: "range" });
    const html = render(RigPanel);
    expect(html).toContain("Loaded from My Safe");
    expect(html).toContain("Deer Rig");
    expect(html).toContain(modernGun.name);
    expect(html).toContain(modernLoad.name);
    expect(html).toContain("3-9x40 scope");
    expect(html).toContain("1.75 in");
    expect(html).toContain("100 yd");
    expect(html).toContain("cold bore");
    expect(html).toContain(">Edit in My Safe</button>");
    expect(html).toContain(">Adjust for this session</button>");
    expect(html).not.toContain("Save to My Safe");
    expect(html).not.toContain('aria-label="Clear firearm"');
    expect(html).not.toContain("Optic &amp; sight setup");
    expect(html).not.toContain("Quick zero");
    // No redundant Quick-load bar; Switch rig, next steps, and conditions stay
    expect(html).not.toContain("Quick-load from My Safe");
    expect(html).toContain(">Switch rig</button>");
    expect(html).toContain("Go to Hold");
    expect(html).toContain(">DOPE Card</button>");
    expect(html).toContain("Wind and conditions");
  });

  it("shows Open sights on the read-only card and disables Try a manual change under Field lock", () => {
    const saved = savedRig({ opticKind: "open", scopeName: "" });
    seed(saved.safe, { gunId: modernGun.id, loadId: modernLoad.id, tab: "rig", rigView: "setup", activeLoadoutId: saved.loadout.id }, { lockFirearm: true });
    const html = render(RigPanel);
    expect(html).toContain("Open sights (holdover only)");
    expect(html).toMatch(/<button type="button" class="ghost" disabled="">Adjust for this session<\/button>/);
    expect(html).toContain(">Edit in My Safe</button>");
  });

  it("wires Try a manual change to clear only the active saved rig, and Edit in My Safe to open My Safe", () => {
    const src = readFileSync("src/loadoutsPanel.tsx", "utf8");
    expect(src).toMatch(/const tryManual = \(\) => \{\s*if \(locked\) return;[\s\S]*?field\.setSession\(\{ activeLoadoutId: null \}\);/);
    expect(src).toMatch(/const editInSafe = \(\) => \{\s*requestSavedRigFocus\(lo\.id\);\s*field\.setSession\(\{ tab: "rig", rigView: "safe" \}\);/);
  });

  it("matchesSavedLoadout finds the saved rig and returns null once ammo, scope, optic kind, sight height, or zero changes", async () => {
    const { matchesSavedLoadout } = await import("./loadouts");
    const saved = savedRig();
    const safe = saved.safe;
    expect(matchesSavedLoadout(safe, modernGun, modernLoad, rigNote)?.id).toBe(saved.loadout.id);
    // Small float noise still matches
    expect(matchesSavedLoadout(safe, modernGun, modernLoad, { ...rigNote, sightHeightIn: "1.7505" })?.id).toBe(saved.loadout.id);
    expect(matchesSavedLoadout(safe, modernGun, otherLoad, rigNote)).toBeNull();
    expect(matchesSavedLoadout(safe, modernGun, modernLoad, { ...rigNote, scopeName: "Other scope" })).toBeNull();
    expect(matchesSavedLoadout(safe, modernGun, modernLoad, { ...rigNote, opticKind: "open" })).toBeNull();
    expect(matchesSavedLoadout(safe, modernGun, modernLoad, { ...rigNote, sightHeightIn: "2.1" })).toBeNull();
    expect(matchesSavedLoadout(safe, modernGun, modernLoad, { ...rigNote, zeroYd: "200" })).toBeNull();
    expect(matchesSavedLoadout(safe, modernGun, modernLoad, { ...rigNote, clickValue: "0.5" })).toBeNull();
    expect(matchesSavedLoadout(safe, modernGun, modernLoad, { ...rigNote, turretUnit: "MIL" })).toBeNull();
    expect(matchesSavedLoadout(safe, null, modernLoad, rigNote)).toBeNull();
  });

  it("matches an open-sights saved rig regardless of stored scope or turret values", async () => {
    const { matchesSavedLoadout } = await import("./loadouts");
    const saved = savedRig({ opticKind: "open", scopeName: "", sightHeightIn: 1.5, zeroYd: 50 });
    const note = { ...emptyNote(), opticKind: "open" as const, sightHeightIn: "1.5", zeroYd: "50" };
    expect(matchesSavedLoadout(saved.safe, modernGun, modernLoad, note)?.id).toBe(saved.loadout.id);
    expect(matchesSavedLoadout(saved.safe, modernGun, modernLoad, { ...note, zeroYd: "100" })).toBeNull();
  });

  it("hides Save to My Safe in manual mode while the setup matches a saved rig, and shows it highlighted once changed", () => {
    const saved = savedRig();
    const base = { gunId: modernGun.id, loadId: modernLoad.id, tab: "rig", rigView: "setup" };
    seed({ ...saved.safe, notes: { [modernGun.id]: rigNote } }, base);
    const same = render(RigPanel);
    expect(same).toContain("Matches saved rig: Deer Rig in My Safe.");
    expect(same).not.toContain(">Save to My Safe</button>");
    expect(same).toContain('aria-label="Clear firearm"');

    seed({ ...saved.safe, notes: { [modernGun.id]: { ...rigNote, zeroYd: "200" } } }, base);
    const newZero = render(RigPanel);
    expect(newZero).toContain(">Save to My Safe</button>");
    expect(newZero).toContain("save-to-safe-new");
    expect(newZero).not.toContain("Matches saved rig");

    seed({ ...saved.safe, notes: { [modernGun.id]: rigNote } }, { ...base, loadId: otherLoad.id });
    const newAmmo = render(RigPanel);
    expect(newAmmo).toContain(">Save to My Safe</button>");
    expect(newAmmo).not.toContain("Matches saved rig");
  });

  it("shows Save to My Safe for a brand-new manual setup with no saved rigs", () => {
    seed(safeWith({ notes: { [modernGun.id]: rigNote } }), { gunId: modernGun.id, loadId: modernLoad.id, tab: "rig", rigView: "setup" });
    expect(render(RigPanel)).toContain(">Save to My Safe</button>");
  });
});
