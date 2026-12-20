import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, blankSession, clearedSafe, clearedSelections, writeGunNote, type SafeData } from "./storage";
import { GUNS, compatibleLoads } from "./ballistics/catalog";
import { applyLoadout, clearGunOpticNote, saveCurrentAsLoadout, type LoadoutDraft } from "./loadouts";
import { FieldProvider } from "./model";
import { RigPanel, SheetProvider } from "./screens";
import { SetupPanel } from "./panels";
import { SwitchRigPicker } from "./loadoutsPanel";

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
function render(el: unknown) {
  return renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, el as never)));
}

const gunA = GUNS.find((g) => !g.std && compatibleLoads(g).length >= 3)!;
const loadsA = compatibleLoads(gunA);
const draft = (extra: Partial<LoadoutDraft> = {}): LoadoutDraft => ({ name: "Rig", scopeName: "3-9x40 scope", sightHeightIn: 1.75, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "", ...extra });

function rigsSafe() {
  let safe: SafeData = { ...DEFAULT_SAFE, ownedIds: [gunA.id] };
  const ids: string[] = [];
  for (let i = 0; i < 3; i++) {
    const r = saveCurrentAsLoadout(safe, { ...blankSession(), gunId: gunA.id, loadId: loadsA[i].id }, draft({ name: "Rig " + (i + 1) }));
    if (!r.ok) throw new Error(r.reason);
    safe = r.safe;
    ids.push(r.loadout.id);
  }
  const applied = applyLoadout(safe, { ...blankSession(), gunId: "", loadId: "" }, ids[0]);
  if (!applied.ok) throw new Error(applied.reason);
  return { safe: applied.safe, session: applied.session, ids };
}

const panel = readFileSync("src/loadoutsPanel.tsx", "utf8");
const app = readFileSync("src/App.tsx", "utf8");
const pickerSrc = panel.slice(panel.indexOf("export function SwitchRigPicker"), panel.indexOf("/**\n * Rig > Firearm with My Safe chosen:"));

describe("Switch rig offers saved rigs and Build a new rig", () => {
  it("Switch rig opens the Switch rig picker instead of jumping to My Safe", () => {
    const card = panel.slice(panel.indexOf("export function ActiveSavedRigCard"), panel.indexOf("export function SwitchRigPicker"));
    expect(card).toMatch(/const switchRig = \(\) => \{\s*if \(locked\) return;\s*setSwitching\(true\);/);
    expect(card).toContain("<SwitchRigPicker currentId={lo.id}");
    expect(card).not.toMatch(/switchRig[\s\S]{0,80}rigView: "safe"/);
  });

  it("lists every valid saved rig in My Safe, marks the current one, and shows Build a new rig and Cancel", () => {
    const { safe, session, ids } = rigsSafe();
    seed(safe, { ...session, tab: "rig", rigView: "setup" }, { appMode: "range" });
    const html = render(createElement(SwitchRigPicker, { currentId: ids[0], onDone: () => {} }));
    expect(html).toContain(">Switch rig</h2>");
    expect(html).toContain("Or load a saved rig from My Safe");
    expect(html.indexOf("Build a new rig")).toBeLessThan(html.indexOf("Or load a saved rig from My Safe"));
    for (const name of ["Rig 1", "Rig 2", "Rig 3"]) expect(html).toContain(name);
    expect(html).toContain(">Current</span>");
    expect(html).toMatch(/<button type="button" class="primary switch-rig-new">Build a new rig<\/button>/);
    expect(html).toContain(">Cancel</button>");
    expect(html).not.toContain("Use selected rig");
  });

  it("still offers Build a new rig when the only saved rig was deleted or none are valid", () => {
    seed({ ...DEFAULT_SAFE }, { tab: "rig", rigView: "setup" });
    const html = render(createElement(SwitchRigPicker, { currentId: "none", onDone: () => {} }));
    expect(html).toContain("Build a new rig");
    expect(html).toContain(">Cancel</button>");
  });

  it("hides saved rigs whose firearm and ammo pair is hard-blocked", () => {
    expect(pickerSrc).toContain("safe.loadouts.filter((r) => checkLoadoutPair(safe, r.gunId, r.loadId).ok)");
    expect(pickerSrc).toContain("const res = applyLoadout(safe, session, r.id);");
  });

  it("Build a new rig clears the active saved rig, firearm, ammo, and working optic, opens Full Firearm Library, and keeps saved rigs", () => {
    expect(pickerSrc).toMatch(/const buildNew = \(\) => \{[\s\S]*?field\.clearAll\(\);\s*field\.setSettings\(\{ firearmList: "library" \}\);\s*field\.setSession\(\{ tab: "rig", rigView: "setup" \}\);/);
    const { safe, ids } = rigsSafe();
    const withKept: SafeData = { ...safe, caliber: gunA.cal, notes: writeGunNote(safe.notes, gunA.id, { customMv: "2100", notes: "cold bore high" }) };
    expect(withKept.notes[gunA.id]?.scopeName).toBe("3-9x40 scope");
    // Same steps as clearAll (the fresh-start rule).
    const after = clearGunOpticNote(clearedSafe(withKept), gunA.id);
    const session: ReturnType<typeof blankSession> = { ...blankSession(), gunId: gunA.id, loadId: loadsA[0].id, activeLoadoutId: ids[0] };
    Object.assign(session, clearedSelections(), { activeLoadoutId: null });
    expect(session.gunId).toBe("");
    expect(session.loadId).toBe("");
    expect(session.activeLoadoutId).toBeNull();
    expect(after.loadouts.map((l) => l.id)).toEqual(ids);
    expect(after.notes[gunA.id]?.scopeName ?? "").toBe("");
    expect(after.notes[gunA.id]?.sightHeightIn ?? "").toBe("");
    expect(after.notes[gunA.id]?.customMv).toBe("2100");
    expect(after.notes[gunA.id]?.notes).toBe("cold bore high");
    expect(after.caliber).toBeNull();

    seed(after, { ...session, tab: "rig", rigView: "setup" }, { appMode: "range", firearmList: "library" });
    const html = render(createElement(RigPanel));
    expect(html).not.toContain("Loaded from My Safe");
    expect(html).toContain("Full Firearm Library");
    expect(html).toContain("Select a firearm…");
    expect(html).not.toContain('aria-label="Saved rigs and firearms in My Safe"');
  });

  it("uses the same Build a new rig wording on the Range and Hunting launch rig pickers", () => {
    expect(app.match(/Build a new rig/g)?.length).toBe(2);
    expect(app).not.toContain("Build a manual setup");
    expect(app).not.toContain("Manual setup on Rig &gt; Firearm");
  });

  it("loads a tapped saved rig and closes the picker in one tap, and closes after Build a new rig; Cancel keeps the current rig", () => {
    const load = pickerSrc.slice(pickerSrc.indexOf("const loadRig ="), pickerSrc.indexOf("const buildNew ="));
    expect(load).toMatch(/field\.setSafe\(res\.safe\);\s*field\.setSession\(\{ \.\.\.res\.session, tab: "rig", rigView: "setup", gunSearch: "", loadSearch: "" \}\);\s*(\/\/[^\n]*\n\s*)?onDone\(\);\s*\};/);
    const build = pickerSrc.slice(pickerSrc.indexOf("const buildNew ="), pickerSrc.indexOf("return ("));
    expect(build).toMatch(/field\.setSession\(\{ tab: "rig", rigView: "setup" \}\);\s*onDone\(\);\s*\};/);
    expect(pickerSrc).toMatch(/<button type="button" className="ghost switch-rig-keep" onClick=\{onDone\}>\s*Cancel\s*<\/button>/);
    const card = panel.slice(panel.indexOf("export function ActiveSavedRigCard"), panel.indexOf("export function SwitchRigPicker"));
    expect(card).toContain("onDone={() => setSwitching(false)}");
  });

  it("keeps the Active Saved Rig card actions", () => {
    const { safe, session, ids } = rigsSafe();
    seed(safe, { ...session, activeLoadoutId: ids[0], tab: "rig", rigView: "setup" });
    const html = render(createElement(SetupPanel));
    expect(html).toContain(">Edit in My Safe</button>");
    expect(html).toContain(">Switch rig</button>");
    expect(html).toContain(">Try a manual change</button>");
  });
});
