import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_SAFE, writeGunNote, type SafeData, type Session } from "./storage";
import { GUNS, compatibleLoads } from "./ballistics/catalog";
import { selectGun } from "./model";
import { applyLoadout, clearGunOpticNote, deleteLoadout, deletedRigClearsSelection, saveCurrentAsLoadout, type LoadoutDraft } from "./loadouts";
import { blankSession } from "./storage";

const gunA = GUNS.find((g) => !g.std && compatibleLoads(g).length >= 2)!;
const loadsA = compatibleLoads(gunA);
const sessionWith = (gunId: string, loadId: string): Session => ({ ...blankSession(), gunId, loadId });
const draft = (extra: Partial<LoadoutDraft> = {}): LoadoutDraft => ({ name: "", scopeName: "3-9x40 scope", sightHeightIn: 1.75, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "", ...extra });

function saveAndLoad(safe: SafeData, loadIdx: number, d: Partial<LoadoutDraft> = {}) {
  const r = saveCurrentAsLoadout(safe, sessionWith(gunA.id, loadsA[loadIdx].id), draft(d));
  if (!r.ok) throw new Error(r.reason);
  const applied = applyLoadout(r.safe, sessionWith("", ""), r.loadout.id);
  if (!applied.ok) throw new Error(applied.reason);
  return { safe: applied.safe, lo: r.loadout, session: { ...sessionWith("", ""), ...applied.session } as Session };
}

const opticFields = (note: SafeData["notes"][string] | undefined) => ({
  scopeId: note?.scopeId ?? "",
  scopeName: note?.scopeName ?? "",
  sightHeightIn: note?.sightHeightIn ?? "",
  zeroYd: note?.zeroYd ?? "",
  clickValue: note?.clickValue ?? "",
  turretUnit: note?.turretUnit ?? "",
  open: note?.opticKind === "open",
});
const blankOptic = { scopeId: "", scopeName: "", sightHeightIn: "", zeroYd: "", clickValue: "", turretUnit: "", open: false };

describe("starting fresh clears leftover saved-rig optic values", () => {
  it("deleting the last saved rig for a firearm clears its leftover scope, sight height, zero, click, and turret but keeps muzzle velocity and notes", () => {
    const base: SafeData = { ...DEFAULT_SAFE, ownedIds: [gunA.id] };
    const { safe, lo } = saveAndLoad(base, 0);
    expect(safe.notes[gunA.id]?.scopeName).toBe("3-9x40 scope");
    const withKept = { ...safe, notes: writeGunNote(safe.notes, gunA.id, { customMv: "2100", notes: "cold bore high" }) };
    const gone = deleteLoadout(withKept, lo.id);
    expect(gone.loadouts).toHaveLength(0);
    expect(opticFields(gone.notes[gunA.id])).toEqual(blankOptic);
    expect(gone.notes[gunA.id]?.customMv).toBe("2100");
    expect(gone.notes[gunA.id]?.notes).toBe("cold bore high");
    // Deleting the last saved rig for a firearm also removes it from My Safe.
    expect(gone.ownedIds).toEqual([]);
  });

  it("drops the note entry entirely when nothing but optic values was stored", () => {
    const { safe, lo } = saveAndLoad({ ...DEFAULT_SAFE, ownedIds: [gunA.id] }, 0);
    expect(deleteLoadout(safe, lo.id).notes[gunA.id]).toBeUndefined();
  });

  it("deleting one of several saved rigs leaves the remaining saved rigs intact", () => {
    let s: SafeData = { ...DEFAULT_SAFE, ownedIds: [gunA.id] };
    const first = saveAndLoad(s, 0);
    s = first.safe;
    const second = saveAndLoad(s, 1, { scopeName: "4-16x50 scope", zeroYd: 200 });
    s = second.safe;
    expect(s.loadouts).toHaveLength(2);
    // The second rig is loaded, so deleting the first keeps the working optic of the second.
    const afterFirst = deleteLoadout(s, first.lo.id);
    expect(afterFirst.loadouts.map((l) => l.id)).toEqual([second.lo.id]);
    expect(afterFirst.loadouts[0]).toEqual(second.lo);
    expect(afterFirst.notes[gunA.id]?.scopeName).toBe("4-16x50 scope");
    // Deleting the loaded second rig while the first remains clears the stale working copy of the deleted rig.
    const afterSecond = deleteLoadout(s, second.lo.id);
    expect(afterSecond.loadouts.map((l) => l.id)).toEqual([first.lo.id]);
    expect(opticFields(afterSecond.notes[gunA.id])).toEqual(blankOptic);
  });

  it("clearGunOpticNote only touches optic/sight fields and never saved rigs", () => {
    const { safe } = saveAndLoad({ ...DEFAULT_SAFE, ownedIds: [gunA.id] }, 0);
    const withKept = { ...safe, notes: writeGunNote(safe.notes, gunA.id, { customMv: "2050", notes: "keep" }) };
    const cleared = clearGunOpticNote(withKept, gunA.id);
    expect(opticFields(cleared.notes[gunA.id])).toEqual(blankOptic);
    expect(cleared.notes[gunA.id]?.customMv).toBe("2050");
    expect(cleared.notes[gunA.id]?.notes).toBe("keep");
    expect(cleared.loadouts).toBe(withKept.loadouts);
    expect(clearGunOpticNote(withKept, "")).toBe(withKept);
  });

  it("Clear all selections clears the active firearm's working optic while keeping saved rigs, muzzle velocity, and notes", () => {
    const src = readFileSync("src/model.tsx", "utf8");
    expect(src).toMatch(/clearAll: \(\) => \{[\s\S]*?activeLoadoutId: null[\s\S]*?clearGunOpticNote\(clearedSafe\(prev\), clearedGunId\)/);
    const { safe } = saveAndLoad({ ...DEFAULT_SAFE, ownedIds: [gunA.id] }, 0);
    const withKept = { ...safe, notes: writeGunNote(safe.notes, gunA.id, { customMv: "2050", notes: "keep" }) };
    // What clearAll does to the safe for the active firearm:
    const after = clearGunOpticNote(withKept, gunA.id);
    expect(opticFields(after.notes[gunA.id])).toEqual(blankOptic);
    expect(after.loadouts).toHaveLength(1);
    expect(after.notes[gunA.id]?.customMv).toBe("2050");
    expect(after.notes[gunA.id]?.notes).toBe("keep");
  });

  it("selecting the firearm again after deleting its saved rigs shows blank scope/optic fields (no ghost scope)", () => {
    const { safe, lo } = saveAndLoad({ ...DEFAULT_SAFE, ownedIds: [gunA.id] }, 0);
    const gone = deleteLoadout(safe, lo.id);
    let picked = "";
    const field = {
      safe: gone,
      session: sessionWith("", ""),
      allLoads: compatibleLoads(gunA),
      setSession: (p: Partial<Session>) => {
        if (p.gunId) picked = p.gunId;
      },
    } as unknown as Parameters<typeof selectGun>[0];
    selectGun(field, gunA.id);
    expect(picked).toBe(gunA.id);
    expect(opticFields(gone.notes[picked])).toEqual(blankOptic);
    // Also after Clear all selections following the delete.
    const afterClear = clearGunOpticNote(gone, gunA.id);
    expect(opticFields(afterClear.notes[gunA.id])).toEqual(blankOptic);
  });

  it("deleting the saved rig in use also clears the firearm and ammo selected on Rig > Firearm", () => {
    const { lo, session } = saveAndLoad({ ...DEFAULT_SAFE, ownedIds: [gunA.id] }, 0);
    expect(session.activeLoadoutId).toBe(lo.id);
    expect(deletedRigClearsSelection(session, lo)).toBe(true);
    // Same firearm and ammo selected with no rig marked active.
    expect(deletedRigClearsSelection({ gunId: lo.gunId, loadId: lo.loadId, activeLoadoutId: null }, lo)).toBe(true);
    // A different rig is active: leave the selection alone.
    expect(deletedRigClearsSelection({ gunId: lo.gunId, loadId: lo.loadId, activeLoadoutId: "lo-other" }, lo)).toBe(false);
    // Unrelated selection.
    expect(deletedRigClearsSelection({ gunId: "other", loadId: lo.loadId, activeLoadoutId: null }, lo)).toBe(false);
    const src = readFileSync("src/loadoutsPanel.tsx", "utf8");
    expect(src).toMatch(/function remove\(lo: SavedLoadout\) \{[\s\S]*?deleteLoadout\(safe, lo\.id\)[\s\S]*?deletedRigClearsSelection\(session, lo\)[\s\S]*?gunId: "", loadId: "", activeLoadoutId: null/);
  });

  it("Build a new rig and Manual setup on Rig > Firearm start fresh from a loaded saved rig", () => {
    const src = readFileSync("src/App.tsx", "utf8");
    expect(src).toMatch(/function startFreshManual\(\)[\s\S]*?clearGunOpticNote\(prev, gunId\)/);
    expect(src).toMatch(/startFreshManual\(\);[\s\S]*?Build a new rig/);
    expect(src).toMatch(/startFreshManual\(\);[\s\S]*?Build a new rig/);
  });
});
