import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, blankSession, type SafeData, type SavedLoadout, type Session } from "./storage";
import { GUNS, compatibleLoads } from "./ballistics/catalog";
import { deleteLoadout, nextDefaultRigName, rigDiffsFromPrimary, saveCurrentAsLoadout, type LoadoutDraft } from "./loadouts";
import { FieldProvider } from "./model";
import { SheetProvider } from "./screens";
import { SafePanel } from "./panels";
import { SafeRigPicker } from "./loadoutsPanel";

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
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", firearmList: "safe", ...settings }));
  data.set(SAFE_KEY, JSON.stringify(safe));
  data.set(SESSION_KEY, JSON.stringify({ temp: "59", alt: "0", pressure: "29.92", wind: "10", tab: "rig", rigView: "setup", ...session }));
}
function render(panel: () => unknown) {
  return renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(panel as never))));
}

const gunA = GUNS.find((g) => !g.std && compatibleLoads(g).length >= 3)!;
const loadsA = compatibleLoads(gunA);
const gunB = GUNS.find((g) => g.id !== gunA.id && !g.std && compatibleLoads(g).length > 0)!;
const baseA = gunA.maker + " " + gunA.cal;
const safeWith = (extra: Partial<SafeData> = {}): SafeData => ({ ...DEFAULT_SAFE, ownedIds: [gunA.id, gunB.id], ...extra });
const sessionWith = (gunId: string, loadId: string): Session => ({ ...blankSession(), gunId, loadId });
const draft = (extra: Partial<LoadoutDraft> = {}): LoadoutDraft => ({ name: "", scopeName: "3-9x40 scope", sightHeightIn: 1.75, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "", ...extra });

function save(safe: SafeData, gunId: string, loadId: string, d: Partial<LoadoutDraft> = {}): SafeData {
  const r = saveCurrentAsLoadout(safe, sessionWith(gunId, loadId), draft(d));
  if (!r.ok) throw new Error("save failed: " + r.reason);
  return r.safe;
}

describe("#1, #2, #3 default rig names", () => {
  it("names blank-name saves <Firearm> #1, #2, #3 and never appends the scope", () => {
    let safe = safeWith();
    expect(nextDefaultRigName(safe, gunA)).toBe(baseA + " #1");
    safe = save(safe, gunA.id, loadsA[0].id);
    safe = save(safe, gunA.id, loadsA[1].id, { scopeName: "4-16x50 scope" });
    safe = save(safe, gunA.id, loadsA[2].id, { opticKind: "open" });
    expect(safe.loadouts.map((l) => l.name)).toEqual([baseA + " #1", baseA + " #2", baseA + " #3"]);
    for (const l of safe.loadouts) expect(l.name).not.toContain("scope");
  });

  it("numbers each firearm separately", () => {
    let safe = safeWith();
    safe = save(safe, gunA.id, loadsA[0].id);
    safe = save(safe, gunB.id, compatibleLoads(gunB)[0].id);
    safe = save(safe, gunA.id, loadsA[1].id);
    expect(safe.loadouts.map((l) => l.name)).toEqual([baseA + " #1", gunB.maker + " " + gunB.cal + " #1", baseA + " #2"]);
  });

  it("allows more than 5 rigs per firearm", () => {
    let safe = safeWith();
    for (let i = 0; i < 8; i++) safe = save(safe, gunA.id, loadsA[i % loadsA.length].id, { zeroYd: 50 + i * 10 });
    expect(safe.loadouts.map((l) => l.name)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => baseA + " #" + n));
  });

  it("does not repeat a default name after deletions", () => {
    let safe = safeWith();
    for (let i = 0; i < 3; i++) safe = save(safe, gunA.id, loadsA[i % loadsA.length].id, { zeroYd: 100 + i * 25 });
    // Delete #2: #1 and #3 remain, so the next default skips the taken #3 and becomes #4.
    safe = deleteLoadout(safe, safe.loadouts[1].id);
    expect(safe.loadouts.map((l) => l.name)).toEqual([baseA + " #1", baseA + " #3"]);
    safe = save(safe, gunA.id, loadsA[0].id, { zeroYd: 300 });
    expect(safe.loadouts[2].name).toBe(baseA + " #4");
    // Delete every rig: numbering starts over at #1.
    for (const l of [...safe.loadouts]) safe = deleteLoadout(safe, l.id);
    expect(nextDefaultRigName(safe, gunA)).toBe(baseA + " #1");
  });

  it("skips past custom nicknames and keeps typed nicknames verbatim", () => {
    let safe = safeWith();
    safe = save(safe, gunA.id, loadsA[0].id, { name: "  Deer Load  " });
    expect(safe.loadouts[0].name).toBe("Deer Load");
    safe = save(safe, gunA.id, loadsA[1].id);
    expect(safe.loadouts[1].name).toBe(baseA + " #2");
    safe = save(safe, gunA.id, loadsA[2].id, { name: baseA + " #5" });
    safe = save(safe, gunA.id, loadsA[0].id, { zeroYd: 200 });
    expect(safe.loadouts[3].name).toBe(baseA + " #4");
    const names = safe.loadouts.map((l) => l.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("shows the next default name as the placeholder on Save to My Safe", () => {
    const panel = readFileSync("src/loadoutsPanel.tsx", "utf8");
    expect(panel).toContain("nextDefaultRigName(safe, gun)");
    expect(panel).not.toContain("suggestLoadoutName");
  });
});

function rig(id: string, extra: Partial<SavedLoadout> = {}): SavedLoadout {
  return { id, name: id, gunId: gunA.id, loadId: loadsA[0].id, scopeName: "3-9x40 scope", sightHeightIn: 1.75, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, updatedAt: 1, ...extra };
}

describe("rigDiffsFromPrimary", () => {
  const primary = rig("p");

  it("marks a sole rig as primary with no differences", () => {
    expect(rigDiffsFromPrimary(primary, [primary])).toEqual({ isPrimary: true, hasPeers: false, ammoDiffers: false, opticDiffers: false, zeroDiffers: false });
  });

  it("marks #1 as primary with peers and no differences", () => {
    const two = rig("2", { loadId: loadsA[1].id });
    expect(rigDiffsFromPrimary(primary, [primary, two])).toEqual({ isPrimary: true, hasPeers: true, ammoDiffers: false, opticDiffers: false, zeroDiffers: false });
  });

  it("flags a different ammo only", () => {
    const two = rig("2", { loadId: loadsA[1].id });
    expect(rigDiffsFromPrimary(two, [primary, two])).toEqual({ isPrimary: false, hasPeers: true, ammoDiffers: true, opticDiffers: false, zeroDiffers: false });
  });

  it("flags a different scope only (scope name or scope id)", () => {
    const two = rig("2", { scopeName: "4-16x50 scope" });
    expect(rigDiffsFromPrimary(two, [primary, two])).toMatchObject({ ammoDiffers: false, opticDiffers: true, zeroDiffers: false });
    const p = rig("p", { scopeId: "s1" });
    const three = rig("3", { scopeId: "s2" });
    expect(rigDiffsFromPrimary(three, [p, three]).opticDiffers).toBe(true);
  });

  it("flags different ammo and scope together", () => {
    const two = rig("2", { loadId: loadsA[1].id, scopeName: "1-6x24 scope" });
    expect(rigDiffsFromPrimary(two, [primary, two])).toMatchObject({ ammoDiffers: true, opticDiffers: true, zeroDiffers: false });
  });

  it("flags open sights as a different optic", () => {
    const two = rig("2", { opticKind: "open", scopeName: undefined });
    expect(rigDiffsFromPrimary(two, [primary, two])).toMatchObject({ ammoDiffers: false, opticDiffers: true, zeroDiffers: false });
  });

  it("flags a different zero only, ignoring differences of 0.001 yd or less", () => {
    const two = rig("2", { zeroYd: 200 });
    expect(rigDiffsFromPrimary(two, [primary, two])).toMatchObject({ ammoDiffers: false, opticDiffers: false, zeroDiffers: true });
    const tiny = rig("3", { zeroYd: 100.0005 });
    expect(rigDiffsFromPrimary(tiny, [primary, tiny]).zeroDiffers).toBe(false);
  });

  it("groups by firearm in saved order, so another firearm's rig is not the primary", () => {
    const other = rig("b", { gunId: gunB.id, loadId: "zzz" });
    const two = rig("2", { loadId: loadsA[1].id });
    expect(rigDiffsFromPrimary(primary, [other, primary, two])).toMatchObject({ isPrimary: true, hasPeers: true });
    expect(rigDiffsFromPrimary(two, [other, primary, two])).toMatchObject({ isPrimary: false, ammoDiffers: true });
    expect(rigDiffsFromPrimary(other, [other, primary, two])).toMatchObject({ isPrimary: true, hasPeers: false });
  });
});

/** Primary plus rigs that differ by ammo, by scope, by zero, by ammo and scope, and open sights. */
function comboSafe(): SafeData {
  let safe = safeWith();
  safe = save(safe, gunA.id, loadsA[0].id, { name: baseA + " #1" });
  safe = save(safe, gunA.id, loadsA[1].id, { name: baseA + " #2" });
  safe = save(safe, gunA.id, loadsA[0].id, { name: baseA + " #3", scopeName: "4-16x50 scope" });
  safe = save(safe, gunA.id, loadsA[0].id, { name: baseA + " #4", zeroYd: 200 });
  safe = save(safe, gunA.id, loadsA[1].id, { name: baseA + " #5", scopeName: "4-16x50 scope" });
  safe = save(safe, gunA.id, loadsA[0].id, { name: baseA + " #6", opticKind: "open", scopeName: "" });
  return safe;
}

const D = '<strong class="rig-diff">';

describe("Primary tag and bold differences on saved rig cards", () => {
  it("marks the primary and bolds differences on SafeRigPicker", () => {
    seed(comboSafe(), { gunId: "", loadId: "" });
    const html = render(SafeRigPicker);
    expect(html.match(/class="rig-primary-tag">Primary/g)).toHaveLength(1);
    expect(html).toContain(">" + baseA + " #1<span class=\"rig-primary-tag\">Primary");
    expect(html).toContain(D + "Ammo: " + loadsA[1].name + "</strong>");
    expect(html).toContain(D + "4-16x50 scope</strong> · 100 yd zero");
    expect(html).toContain("3-9x40 scope · " + D + "200 yd zero</strong>");
    expect(html).toContain(D + "Open sights</strong>");
    // Primary rig details are never bold.
    const first = html.slice(html.indexOf("#1<span"), html.indexOf("#2<"));
    expect(first).not.toContain("rig-diff");
  });

  it("marks the primary and bolds differences in Rig > My Safe", () => {
    seed(comboSafe(), { gunId: "", loadId: "", rigView: "safe" });
    const html = render(SafePanel);
    expect(html.match(/class="rig-primary-tag">Primary/g)).toHaveLength(1);
    expect(html).toContain(D + loadsA[1].name + "</strong>");
    expect(html).toContain(D + "4-16x50 scope</strong>");
    expect(html).toContain(D + "Zero 200 yd</strong>");
    expect(html).toContain(D + "Open sights</strong>");
  });

  it("shows no Primary tag when a firearm has only one saved rig", () => {
    let safe = safeWith();
    safe = save(safe, gunA.id, loadsA[0].id);
    safe = save(safe, gunB.id, compatibleLoads(gunB)[0].id);
    seed(safe, { gunId: "", loadId: "" });
    expect(render(SafeRigPicker)).not.toContain("rig-primary-tag");
  });

  it("uses the same Primary tag and bold differences in the Range and Hunting launch pickers", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app.match(/<SavedRigDetails [^>]*allRigs=\{validLoadouts\} \/>/g)).toHaveLength(2);
    expect(app).toContain("rigDiffsFromPrimary(lo, allRigs)");
    expect(app).toContain("<PrimaryRigTag diffs={diffs} />");
    expect(app).toContain("<RigPiece differs={diffs.ammoDiffers}>");
    expect(app).toContain("<RigPiece differs={diffs.opticDiffers}>");
    expect(app).toContain("<RigPiece differs={diffs.zeroDiffers}>");
  });
});

describe("launch modal keeps Back and Skip reachable", () => {
  const css = readFileSync("src/styles.css", "utf8");
  const block = (sel: string) => {
    const i = css.indexOf(sel + " {");
    return css.slice(i, css.indexOf("}", i));
  };

  it("limits the launch card to the visible height inside the safe areas and scrolls inside the card", () => {
    const wiz = block(".start-wizard");
    expect(wiz).toContain("100dvh");
    expect(wiz).toContain("var(--safe-top)");
    expect(wiz).toContain("var(--safe-bottom)");
    expect(wiz).toContain("overflow-y: auto");
    expect(wiz).toContain("-webkit-overflow-scrolling: touch");
    expect(wiz).not.toContain("88vh");
    expect(block(".modal.start-prompt")).toContain("overflow: hidden");
  });

  it("adds bottom padding under the wizard actions", () => {
    expect(block(".start-wizard")).toMatch(/padding-bottom: calc\(20px \+ var\(--safe-bottom\)\)/);
    expect(block(".wizard-actions")).toContain("padding-bottom");
    expect(css).toContain("--safe-bottom: env(safe-area-inset-bottom");
  });
});

describe("launch saved rig cards keep their full height", () => {
  it("does not squash multi-line rig cards inside the scrolling launch lists", () => {
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).toMatch(/\.start-list > \*,\s*\.start-list\.safe-rig-options > \* \{\s*flex-shrink: 0;/);
    expect(css).toMatch(/\.start-list\.safe-rig-options \{\s*grid-auto-rows: max-content;/);
  });
});
