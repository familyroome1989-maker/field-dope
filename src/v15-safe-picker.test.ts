import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, blankSession, emptyNote, type SafeData, type Session } from "./storage";
import { GUNS, compatibleLoads } from "./ballistics/catalog";
import { applyLoadout, quickLoadChipLabels, safeRigChoices, saveCurrentAsLoadout, type LoadoutDraft } from "./loadouts";
import { FieldProvider } from "./model";
import { SheetProvider } from "./screens";
import { NoteFields, SafePanel, SetupPanel } from "./panels";
import { QuickLoadBar } from "./loadoutsPanel";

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
const gunC = GUNS.find((g) => g.id !== gunA.id && g.id !== gunB.id && !g.std && compatibleLoads(g).length > 0)!;
const safeWith = (extra: Partial<SafeData> = {}): SafeData => ({ ...DEFAULT_SAFE, ...extra });
const sessionWith = (gunId: string, loadId: string): Session => ({ ...blankSessionSafe(), gunId, loadId });
function blankSessionSafe(): Session {
  return blankSession();
}
const draft = (extra: Partial<LoadoutDraft> = {}): LoadoutDraft => ({ name: "Rig", scopeName: "3-9x40 scope", sightHeightIn: 1.75, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "", ...extra });

/** Five rigs on the same firearm that differ only by ammo, plus one with another scope and one with another zero. */
function nearMatchSafe() {
  let safe = safeWith({ ownedIds: [gunA.id, gunB.id, gunC.id] });
  const ids: string[] = [];
  const add = (gunId: string, loadId: string, d: Partial<LoadoutDraft>) => {
    const r = saveCurrentAsLoadout(safe, sessionWith(gunId, loadId), draft(d));
    if (!r.ok) throw new Error("save failed: " + r.reason);
    safe = r.safe;
    ids.push(r.loadout.id);
  };
  for (let i = 0; i < 5; i++) add(gunA.id, loadsA[i % loadsA.length].id, { name: "Rig " + (i + 1) });
  add(gunA.id, loadsA[0].id, { name: "Scope Rig", scopeName: "4-16x50 scope" });
  add(gunA.id, loadsA[0].id, { name: "Long Zero Rig", zeroYd: 200 });
  return { safe, ids };
}

describe("My Safe rig picker on Rig > Firearm", () => {
  it("lists every near-match saved rig for the same firearm as its own option with ammo, optic, and zero", () => {
    const { safe } = nearMatchSafe();
    const choices = safeRigChoices(safe, { caliber: "", maker: "All", gunSearch: "", loadSearch: "" });
    expect(choices.rigs).toHaveLength(7);
    expect(choices.rigs.filter((c) => c.gun.id === gunA.id)).toHaveLength(7);
    expect(choices.firearmOnly.map((g) => g.id).sort()).toEqual([gunB.id, gunC.id].sort());

    seed(safe, { gunId: "", loadId: "" });
    const html = render(SetupPanel);
    expect(html).toContain('aria-label="Saved rigs and firearms in My Safe"');
    expect(html).not.toContain("Select a firearm");
    for (let i = 1; i <= 5; i++) expect(html).toContain(">Rig " + i + "</span>");
    expect(html).toContain(">Scope Rig</span>");
    expect(html).toContain(">Long Zero Rig</span>");
    expect(html).toContain("4-16x50 scope · 100 yd zero");
    expect(html).toContain("3-9x40 scope · 200 yd zero");
    for (const l of loadsA.slice(0, 3)) expect(html).toContain("Ammo: " + l.name);
    expect(html).toContain("Firearm only - no saved rig yet");
    expect(html).toContain(gunB.name);
  });

  it("applying the chosen near-match rig brings in its firearm, ammo, optic, sight height, and zero", () => {
    const { safe, ids } = nearMatchSafe();
    const target = safe.loadouts.find((l) => l.id === ids[6])!;
    const res = applyLoadout(safe, sessionWith("", ""), target.id);
    if (!res.ok) throw new Error("apply failed");
    expect(res.session.gunId).toBe(gunA.id);
    expect(res.session.loadId).toBe(target.loadId);
    expect(res.session.activeLoadoutId).toBe(target.id);
    expect(res.safe.notes[gunA.id].zeroYd).toBe("200");
    expect(res.safe.notes[gunA.id].sightHeightIn).toBe("1.75");
    const scoped = safe.loadouts.find((l) => l.id === ids[5])!;
    const res2 = applyLoadout(safe, sessionWith("", ""), scoped.id);
    if (!res2.ok) throw new Error("apply failed");
    expect(res2.safe.notes[gunA.id].scopeName).toBe("4-16x50 scope");
  });

  it("filters saved rigs by ammo search and hides firearms without a saved rig while searching ammo", () => {
    const { safe } = nearMatchSafe();
    const ammo = loadsA[1];
    const choices = safeRigChoices(safe, { caliber: "", maker: "All", gunSearch: "", loadSearch: ammo.name });
    expect(choices.rigs.length).toBeGreaterThan(0);
    expect(choices.rigs.every((c) => c.load.name.toLowerCase().includes(ammo.name.toLowerCase().split(" ")[0]))).toBe(true);
    expect(choices.firearmOnly).toHaveLength(0);
    const other = safeRigChoices(safe, { caliber: "", maker: "All", gunSearch: gunB.name, loadSearch: "" });
    expect(other.rigs).toHaveLength(0);
    expect(other.firearmOnly.map((g) => g.id)).toEqual([gunB.id]);
  });

  it("keeps the Full Firearm Library dropdown unchanged", () => {
    const { safe } = nearMatchSafe();
    seed(safe, { gunId: "", loadId: "" }, { firearmList: "library" });
    const html = render(SetupPanel);
    expect(html).toContain("Select a firearm");
    expect(html).not.toContain("Saved rigs in My Safe");
  });

  it("disables the My Safe choices under Field lock", () => {
    const { safe } = nearMatchSafe();
    seed(safe, { gunId: "", loadId: "" }, { lockFirearm: true });
    const html = render(SetupPanel);
    expect(html).toMatch(/<button type="button" class="safe-rig-option" disabled="">/);
    expect(html).toContain("Field lock is on");
  });
});

describe("Quick-load chip near-match details", () => {
  it("adds ammo, and optic or zero when they differ, only for rigs that share a firearm", () => {
    const { safe, ids } = nearMatchSafe();
    let s2 = safe;
    const solo = saveCurrentAsLoadout(s2, sessionWith(gunB.id, compatibleLoads(gunB)[0].id), draft({ name: "Solo Rig" }));
    if (!solo.ok) throw new Error("save failed");
    s2 = solo.safe;
    const labels = quickLoadChipLabels(s2, s2.loadouts, "yd");
    expect(labels.get(solo.loadout.id)).toBe("Solo Rig · 3-9x40 scope");
    expect(labels.get(ids[0])).toContain(loadsA[0].name);
    expect(labels.get(ids[5])).toContain("4-16x50 scope");
    expect(labels.get(ids[6])).toContain("200 yd zero");
    expect(labels.get(ids[0])).toContain("100 yd zero");
    const metric = quickLoadChipLabels(s2, s2.loadouts, "m");
    expect(metric.get(ids[6])).toContain("m zero");

    seed(s2, { gunId: "", loadId: "" });
    const html = render(QuickLoadBar);
    expect(html).toContain("200 yd zero");
    expect(html).toContain(loadsA[0].name);
  });

  it("adds the firearm when different firearms share a rig name", () => {
    let safe = safeWith();
    const a = saveCurrentAsLoadout(safe, sessionWith(gunA.id, loadsA[0].id), draft({ name: "Deer Rig" }));
    if (!a.ok) throw new Error("save failed");
    safe = a.safe;
    const b = saveCurrentAsLoadout(safe, sessionWith(gunB.id, compatibleLoads(gunB)[0].id), draft({ name: "Deer Rig" }));
    if (!b.ok) throw new Error("save failed");
    const labels = quickLoadChipLabels(b.safe, b.safe.loadouts, "yd");
    expect(labels.get(a.loadout.id)).toContain(gunA.name);
    expect(labels.get(b.loadout.id)).toContain(gunB.name);
  });
});

describe("My Safe owned firearms optic editor", () => {
  const props = { catalogZero: gunA.zero, catalogSh: gunA.sh, catalogClick: gunA.click, catalogUnit: gunA.unit };
  it("hides the duplicate optic, sight height, zero, and click fields when the firearm has saved rigs, keeping speed and notes", () => {
    const { safe } = nearMatchSafe();
    seed(safe, {});
    const html = renderToStaticMarkup(
      createElement(FieldProvider, null, createElement(NoteFields, { gunId: gunA.id, note: { ...emptyNote(), customMv: "2800", notes: "cold bore" }, ...props, managedBySavedRigs: true })),
    );
    expect(html).toContain("managed on its saved rigs above");
    expect(html).not.toContain("Sight height");
    expect(html).not.toContain("Zero distance");
    expect(html).not.toContain("Click size");
    expect(html).not.toContain("Save optic &amp; zero setup");
    expect(html).toContain("Saved muzzle velocity");
    expect(html).toContain("Cold-bore / range notes");
    expect(html).toContain("Save muzzle velocity &amp; notes");
  });

  it("keeps the optic editor for a firearm with no saved rigs", () => {
    seed(safeWith({ ownedIds: [gunB.id] }), {});
    const html = renderToStaticMarkup(createElement(FieldProvider, null, createElement(NoteFields, { gunId: gunB.id, note: emptyNote(), ...props })));
    expect(html).toContain("Sight height");
    expect(html).toContain("Zero distance");
    expect(html).toContain("Save optic &amp; zero setup");
    expect(html).not.toContain("managed on its saved rigs above");
    seed(safeWith({ ownedIds: [gunB.id] }), { rigView: "safe" });
    expect(render(SafePanel)).toContain("My Safe");
  });

  it("wires the owned-firearm editor to check for saved rigs", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/panels.tsx", "utf8")).toContain("managedBySavedRigs={safe.loadouts.some((lo) => lo.gunId === editing.id)}");
  });
});
