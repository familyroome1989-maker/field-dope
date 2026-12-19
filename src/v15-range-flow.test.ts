import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, blankSession, type SafeData, type Session } from "./storage";
import { GUNS, compatibleLoads } from "./ballistics/catalog";
import { applyLoadout, saveCurrentAsLoadout, type LoadoutDraft } from "./loadouts";
import { FieldProvider } from "./model";
import { HoldPanel, RigPanel, SheetProvider } from "./screens";
import { SetupPanel } from "./panels";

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
  data.set(SESSION_KEY, JSON.stringify({ temp: "59", alt: "0", pressure: "29.92", wind: "10", tab: "hold", rigView: "setup", ...session }));
}
function render(panel: () => unknown) {
  return renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(panel as never))));
}

const gunA = GUNS.find((g) => !g.std && compatibleLoads(g).length >= 3)!;
const loadsA = compatibleLoads(gunA);
const safeWith = (extra: Partial<SafeData> = {}): SafeData => ({ ...DEFAULT_SAFE, ...extra });
const sessionWith = (gunId: string, loadId: string): Session => ({ ...blankSession(), gunId, loadId });
const draft = (extra: Partial<LoadoutDraft> = {}): LoadoutDraft => ({ name: "Rig", scopeName: "3-9x40 scope", sightHeightIn: 1.75, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "", ...extra });

function nearMatchSafe() {
  let safe = safeWith({ ownedIds: [gunA.id] });
  const ids: string[] = [];
  const add = (loadId: string, d: Partial<LoadoutDraft>) => {
    const r = saveCurrentAsLoadout(safe, sessionWith(gunA.id, loadId), draft(d));
    if (!r.ok) throw new Error("save failed: " + r.reason);
    safe = r.safe;
    ids.push(r.loadout.id);
  };
  for (let i = 0; i < 3; i++) add(loadsA[i].id, { name: "Rig " + (i + 1) });
  add(loadsA[0].id, { name: "Scope Rig", scopeName: "4-16x50 scope" });
  add(loadsA[0].id, { name: "Long Zero Rig", zeroYd: 200 });
  return { safe, ids };
}

const app = readFileSync("src/App.tsx", "utf8");
const screens = readFileSync("src/screens.tsx", "utf8");
const loadoutsPanel = readFileSync("src/loadoutsPanel.tsx", "utf8");

describe("1. Range launch rig picker", () => {
  it("opens a saved rig picker on Range when valid saved rigs exist, and keeps the direct setup jump otherwise", () => {
    expect(app).toMatch(/field\.setSettings\(\{ appMode: "range" \}\);[\s\S]*?if \(validLoadouts\.length > 0\) \{[\s\S]*?setStep\("range-rig"\);[\s\S]*?return;[\s\S]*?field\.setSession\(\{ tab: "rig", rigView: "setup" \}\);\s*field\.answerStartPrompt\(\);/);
    expect(app).toContain("Choose your rig for the range");
  });

  it("loads the tapped saved rig and goes straight to Hold", () => {
    const range = app.slice(app.indexOf('step === "range-rig"'), app.indexOf('step === "region"'));
    expect(range).toContain("validLoadouts.map");
    expect(range).toMatch(/applyLoadout\(field\.safe, field\.session, lo\.id\)/);
    expect(range).toMatch(/field\.setSession\(\{ \.\.\.res\.session, tab: "hold" \}\);\s*setRigError\(null\);\s*field\.answerStartPrompt\(\);/);
    expect(range).toContain('onClick={() => setStep("mode")}');
    expect(range).toContain("Back");
    expect(range).toMatch(/Build a manual setup/);
    expect(range).toMatch(/field\.setSession\(\{ tab: "rig", rigView: "setup" \}\);\s*field\.answerStartPrompt\(\);/);
  });

  it("shows rig name, firearm, ammo, optic, and zero on launch saved rig choices for Range and Hunting", () => {
    expect(app).toContain("function SavedRigDetails");
    expect(app).toContain("Ammo: ");
    expect(app).toContain("rigOpticText(lo)");
    expect(app).toContain("rigZeroText(lo.zeroYd, distUnit)");
    expect(app).toContain("rigNameIncludesGun(lo.name, gun.name)");
    const uses = app.match(/<SavedRigDetails safe=\{field\.safe\} lo=\{lo\} distUnit=\{field\.settings\.distUnit\} allRigs=\{validLoadouts\} \/>/g) ?? [];
    expect(uses).toHaveLength(2);
    const hunting = app.slice(app.indexOf('step === "rig" ?'));
    expect(hunting).toContain("<SavedRigDetails");
    expect(app).not.toContain("{lo.zeroYd} yd zero");
  });

  it("applies a near-match saved rig with its own ammo and zero", () => {
    const { safe, ids } = nearMatchSafe();
    const target = safe.loadouts.find((l) => l.id === ids[4])!;
    const res = applyLoadout(safe, sessionWith("", ""), target.id);
    if (!res.ok) throw new Error("apply failed");
    expect(res.session.gunId).toBe(gunA.id);
    expect(res.session.loadId).toBe(loadsA[0].id);
    expect(res.session.activeLoadoutId).toBe(target.id);
    expect(res.safe.notes[gunA.id].zeroYd).toBe("200");
  });
});

describe("2. No three-way duplication on Rig", () => {
  it("removes the Quick-load bar from Rig > Firearm", () => {
    const { safe } = nearMatchSafe();
    seed(safe, { gunId: "", loadId: "", tab: "rig", rigView: "setup" }, { appMode: "range" });
    const html = render(RigPanel);
    expect(html).not.toContain("Quick-load from My Safe");
    expect(html).not.toContain("quick-load-bar");
    expect(screens).not.toContain("QuickLoadBar");
    expect(loadoutsPanel).not.toContain("export function QuickLoadBar");
  });

  it("adds Switch rig to the read-only Loaded from My Safe card", () => {
    const { safe, ids } = nearMatchSafe();
    const lo = safe.loadouts.find((l) => l.id === ids[0])!;
    seed(safe, { gunId: gunA.id, loadId: lo.loadId, tab: "rig", rigView: "setup", activeLoadoutId: lo.id }, { appMode: "range" });
    const html = render(SetupPanel);
    expect(html).toContain("Loaded from My Safe");
    expect(html).toContain(">Edit in My Safe</button>");
    expect(html).toMatch(/<button type="button" class="ghost">Switch rig<\/button>/);
    expect(html).toContain(">Try a manual change</button>");
    expect(loadoutsPanel).toMatch(/const switchRig = \(\) => \{\s*if \(locked\) return;\s*field\.setSession\(\{ tab: "rig", rigView: "safe" \}\);/);
  });

  it("disables Switch rig under Field lock", () => {
    const { safe, ids } = nearMatchSafe();
    const lo = safe.loadouts.find((l) => l.id === ids[0])!;
    seed(safe, { gunId: gunA.id, loadId: lo.loadId, tab: "rig", rigView: "setup", activeLoadoutId: lo.id }, { lockFirearm: true });
    const html = render(SetupPanel);
    expect(html).toMatch(/<button type="button" class="ghost" disabled="">Switch rig<\/button>/);
  });
});

describe("3. Load in My Safe goes to Hold", () => {
  it("navigates to Hold after a successful Load", () => {
    const section = loadoutsPanel.slice(loadoutsPanel.indexOf("export function SavedRigsSection"));
    const loadOne = section.slice(section.indexOf("const loadOne"), section.indexOf("function remove"));
    expect(loadOne).toContain("field.setSession({ ...res.session, tab: \"hold\" });");
    expect(loadOne).not.toContain("Loaded ");
  });
});

describe("4. Sight-in shortcut on Hold in Range mode", () => {
  it("shows Sight-in on Hold in Range mode when a rig is loaded", () => {
    seed(safeWith(), { gunId: gunA.id, loadId: loadsA[0].id, tab: "hold" }, { appMode: "range" });
    const html = render(HoldPanel);
    expect(html).toContain('class="hold-shortcuts"');
    expect(html).toMatch(/>\s*Sight-in\s*<\/button>/);
    expect(screens).toMatch(/className="ghost small hold-sight-in" onClick=\{\(\) => field\.setSession\(\{ tab: "rig", rigView: "sight" \}\)\}/);
  });

  it("hides Sight-in on Hold in Hunting mode", () => {
    seed(safeWith(), { gunId: gunA.id, loadId: loadsA[0].id, tab: "hold" }, { appMode: "hunting" });
    expect(render(HoldPanel)).not.toContain("hold-shortcuts");
  });

  it("hides Sight-in on Hold in Range mode when no rig is loaded", () => {
    seed(safeWith(), { gunId: "", loadId: "", tab: "hold" }, { appMode: "range" });
    expect(render(HoldPanel)).not.toContain("hold-shortcuts");
  });

  it("wraps cleanly on compact screens", () => {
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).toMatch(/\.hold-shortcuts \{[^}]*flex-wrap: wrap/);
  });
});
