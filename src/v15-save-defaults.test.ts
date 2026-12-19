import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, emptyNote, type GunNote, type SafeData } from "./storage";
import { GUNS, LOADS, compatibleLoads, gunById } from "./ballistics/catalog";
import { editLoadout, saveCurrentAsLoadout, type LoadoutDraft } from "./loadouts";
import { defaultSightHeightIn, opticMissingFields } from "./scopes";
import { FieldProvider } from "./model";
import { RigPanel, SheetProvider } from "./screens";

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
  data.set(SESSION_KEY, JSON.stringify({ temp: "59", alt: "0", pressure: "29.92", wind: "10", tab: "rig", rigView: "setup", ...session }));
}
const renderRig = () => renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(RigPanel))));

const xpr = gunById("f-014")!; // Winchester XPR .350 Legend, zero 100 yd
const xprLoad = compatibleLoads(xpr)[0];
const safeWith = (extra: Partial<SafeData> = {}): SafeData => ({ ...DEFAULT_SAFE, ...extra });
const scopeOnly: GunNote = { ...emptyNote(), opticKind: "scoped", scopeId: "sc-001", scopeName: "Leupold VX-6HD Gen 2 1-6x24" };
const openOnly: GunNote = { ...emptyNote(), opticKind: "open" };
const saveButton = />Save to My Safe<\/button>/;
const enabledSave = /<button type="button" class="primary reset">Save to My Safe<\/button>/;

/** Same draft SaveToSafeCard builds from the working note (blank fields become NaN and fall back to defaults). */
function draftFromNote(note: GunNote, gunUnit: "MOA" | "MIL"): LoadoutDraft {
  const kind = note.opticKind === "open" ? "open" : "scoped";
  return {
    name: "",
    opticKind: kind,
    scopeId: kind === "open" ? "" : (note.scopeId ?? ""),
    scopeName: kind === "open" ? "" : (note.scopeName ?? ""),
    sightHeightIn: parseFloat(note.sightHeightIn ?? ""),
    zeroYd: parseFloat(note.zeroYd ?? ""),
    turretUnit: note.turretUnit === "MIL" ? "MIL" : note.turretUnit === "MOA" ? "MOA" : gunUnit,
    clickSize: parseFloat(note.clickValue ?? ""),
    notes: "",
  };
}

describe("Save to My Safe with shown defaults left blank", () => {
  it("enables Save to My Safe in Range mode when zero, sight height, and click size are left at their defaults", () => {
    seed(safeWith({ notes: { [xpr.id]: scopeOnly } }), { gunId: xpr.id, loadId: xprLoad.id }, { appMode: "range" });
    const html = renderRig();
    expect(html).toContain("default 100");
    expect(html).toMatch(enabledSave);
    expect(html).not.toContain("Required before saving to My Safe");
  });

  it("enables Save to My Safe in Hunting mode the same way", () => {
    seed(safeWith({ notes: { [xpr.id]: scopeOnly } }), { gunId: xpr.id, loadId: xprLoad.id }, { appMode: "hunting" });
    expect(renderRig()).toMatch(enabledSave);
  });

  it("enables Save to My Safe for open sights with blank sight height and zero", () => {
    seed(safeWith({ notes: { [xpr.id]: openOnly } }), { gunId: xpr.id, loadId: xprLoad.id }, { appMode: "range" });
    const html = renderRig();
    expect(html).toMatch(enabledSave);
    expect(html).not.toContain("Required before saving to My Safe");
  });

  it("still requires a scope on a scoped setup, since there is no default scope", () => {
    seed(safeWith({ notes: { [xpr.id]: emptyNote() } }), { gunId: xpr.id, loadId: xprLoad.id }, { appMode: "range" });
    const html = renderRig();
    expect(html).toContain("Required before saving to My Safe: Scope.");
    expect(html).toMatch(/<button type="button" class="primary reset" disabled="">Save to My Safe<\/button>/);
  });

  it("still blocks a typed value that is not a positive number", () => {
    expect(opticMissingFields({ ...scopeOnly, zeroYd: "0" })).toEqual(["Zero distance"]);
    expect(opticMissingFields({ ...scopeOnly, sightHeightIn: "abc" })).toEqual(["Sight height"]);
    expect(opticMissingFields({ ...scopeOnly, clickValue: "-1" })).toEqual(["Click size"]);
    expect(opticMissingFields(scopeOnly)).toEqual([]);
  });

  it("still keeps Save to My Safe disabled for a hard-blocked firearm/ammo pair even with defaults filled in", () => {
    const stdGun = gunById("f-024")!; // .223 Rem
    const stdHpLoad = LOADS.find((l) => l.id === "a-003")!; // 5.56 NATO, hard-blocked in .223 Rem
    seed(safeWith({ notes: { [stdGun.id]: scopeOnly } }), { gunId: stdGun.id, loadId: stdHpLoad.id }, { appMode: "range" });
    const html = renderRig();
        if (html.includes(">Save to My Safe</button>")) {
      expect(html).toMatch(/<button type="button" class="primary reset" disabled="">Save to My Safe<\/button>/);
    }
    const r = saveCurrentAsLoadout(safeWith(), { gunId: stdGun.id, loadId: stdHpLoad.id }, draftFromNote(scopeOnly, stdGun.unit));
    expect(r.ok).toBe(false);
  });

  it("saves the firearm's default zero and scoped sight height, and My Safe shows them", () => {
    const r = saveCurrentAsLoadout(safeWith(), { gunId: xpr.id, loadId: xprLoad.id }, draftFromNote(scopeOnly, xpr.unit));
    if (!r.ok) throw new Error(r.reason);
    expect(r.loadout.zeroYd).toBe(xpr.zero);
    expect(r.loadout.zeroYd).toBe(100);
    expect(r.loadout.sightHeightIn).toBe(defaultSightHeightIn(xpr, "scoped"));
    expect(r.loadout.sightHeightIn).toBe(1.5);
    expect(r.loadout.clickSize).toBe(xpr.click);
    expect(r.loadout.turretUnit).toBe(xpr.unit);

    seed(r.safe, { gunId: xpr.id, loadId: xprLoad.id, rigView: "safe", activeLoadoutId: r.loadout.id }, { appMode: "range" });
    const html = renderRig();
    expect(html).toContain("Sight 1.5 in");
    expect(html).toContain("Zero 100 yd");
    expect(html).not.toContain("undefined");
    expect(html).not.toContain("NaN");
  });

  it("saves 0.75 in for rifle open sights left blank", () => {
    const r = saveCurrentAsLoadout(safeWith(), { gunId: xpr.id, loadId: xprLoad.id }, draftFromNote(openOnly, xpr.unit));
    if (!r.ok) throw new Error(r.reason);
    expect(r.loadout.opticKind).toBe("open");
    expect(r.loadout.sightHeightIn).toBe(0.75);
    expect(r.loadout.zeroYd).toBe(100);
  });

  it("uses a non-100 catalog default zero when that is what the field shows", () => {
    const other = GUNS.find((g) => g.zero !== 100 && compatibleLoads(g).length > 0)!;
    const r = saveCurrentAsLoadout(safeWith(), { gunId: other.id, loadId: compatibleLoads(other)[0].id }, draftFromNote(scopeOnly, other.unit));
    if (!r.ok) throw new Error(r.reason);
    expect(r.loadout.zeroYd).toBe(other.zero);
  });

  it("keeps typed values instead of the defaults", () => {
    const typed: GunNote = { ...scopeOnly, sightHeightIn: "1.8", zeroYd: "200", clickValue: "0.5", turretUnit: "MOA" };
    const r = saveCurrentAsLoadout(safeWith(), { gunId: xpr.id, loadId: xprLoad.id }, draftFromNote(typed, xpr.unit));
    if (!r.ok) throw new Error(r.reason);
    expect(r.loadout.sightHeightIn).toBe(1.8);
    expect(r.loadout.zeroYd).toBe(200);
    expect(r.loadout.clickSize).toBe(0.5);
  });

  it("editing a saved rig and clearing zero or sight height falls back to the defaults", () => {
    const saved = saveCurrentAsLoadout(safeWith(), { gunId: xpr.id, loadId: xprLoad.id }, draftFromNote({ ...scopeOnly, zeroYd: "200", sightHeightIn: "1.8" }, xpr.unit));
    if (!saved.ok) throw new Error(saved.reason);
    const edited = editLoadout(saved.safe, saved.loadout.id, { ...draftFromNote(scopeOnly, xpr.unit), name: saved.loadout.name });
    if (!edited.ok) throw new Error(edited.reason);
    expect(edited.loadout.zeroYd).toBe(100);
    expect(edited.loadout.sightHeightIn).toBe(1.5);
  });

  it("shows Save to My Safe again for a modified manual setup, enabled with blank defaults", () => {
    const saved = saveCurrentAsLoadout(safeWith(), { gunId: xpr.id, loadId: xprLoad.id }, draftFromNote({ ...scopeOnly, zeroYd: "200", sightHeightIn: "1.5", clickValue: "0.25", turretUnit: xpr.unit }, xpr.unit));
    if (!saved.ok) throw new Error(saved.reason);
    // Manual mode (no active saved rig), same scope and ammo, zero left blank -> effective 100, differs from the 200 yd rig.
    seed({ ...saved.safe, notes: { [xpr.id]: scopeOnly } }, { gunId: xpr.id, loadId: xprLoad.id }, { appMode: "range" });
    const html = renderRig();
    expect(html).toMatch(saveButton);
    expect(html).toMatch(enabledSave);
  });

  it("keeps an unmodified manual setup that matches a saved rig from offering Save to My Safe", () => {
    const saved = saveCurrentAsLoadout(safeWith(), { gunId: xpr.id, loadId: xprLoad.id }, draftFromNote(scopeOnly, xpr.unit));
    if (!saved.ok) throw new Error(saved.reason);
    seed({ ...saved.safe, notes: { [xpr.id]: scopeOnly } }, { gunId: xpr.id, loadId: xprLoad.id }, { appMode: "range" });
    const html = renderRig();
    expect(html).toContain("Matches saved rig");
    expect(html).not.toMatch(saveButton);
  });

  it("does not offer Save to My Safe while the unmodified saved rig is loaded", () => {
    const saved = saveCurrentAsLoadout(safeWith(), { gunId: xpr.id, loadId: xprLoad.id }, draftFromNote(scopeOnly, xpr.unit));
    if (!saved.ok) throw new Error(saved.reason);
    seed(saved.safe, { gunId: xpr.id, loadId: xprLoad.id, activeLoadoutId: saved.loadout.id }, { appMode: "range" });
    expect(renderRig()).not.toContain("Save to My Safe");
  });
});
