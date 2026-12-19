import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, MERGED_GUN_IDS, currentGunId, parseBackup, resolveStartupSession, sanitizeSafe } from "./storage";
import { GUNS, LOADS, compatibleLoads } from "./ballistics/catalog";
import { checkPair } from "./ballistics/safety";
import { SCOPES } from "./scopes";

const REMOVED = ["f-079", "f-055", "f-038"];
const KEPT = ["f-078", "f-054", "f-037"];
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
/** Firearm names compared without "Rifle" and "Gen II", which were the only differences between the merged pairs. */
const looseGunName = (s: string) => norm(s).replace(/\b(rifle|gen ii)\b/g, "").replace(/\s+/g, " ").trim();
const duplicates = (keys: string[]) => {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const k of keys) (seen.has(k) ? dup : seen).add(k);
  return [...dup];
};

const gun = (id: string) => GUNS.find((g) => g.id === id)!;
const loadFor = (id: string) => compatibleLoads(gun(id), LOADS).find((l) => !checkPair(gun(id), l).blocked)!;

describe("duplicate firearm cleanup", () => {
  it("removes the three duplicate Ruger American Ranch entries and keeps their matches", () => {
    const ids = GUNS.map((g) => g.id);
    for (const id of REMOVED) expect(ids).not.toContain(id);
    for (const id of KEPT) expect(ids).toContain(id);
    expect(GUNS).toHaveLength(119);
    expect(gun("f-078").name).toBe("Ruger American Ranch .450 Bushmaster");
    expect(gun("f-054").name).toBe("Ruger American Ranch .300 BLK");
    expect(gun("f-037").name).toBe("Ruger American Ranch 6.5 Grendel");
    expect([...MERGED_GUN_IDS.entries()]).toEqual([["f-079", "f-078"], ["f-055", "f-054"], ["f-038", "f-037"]]);
  });

  it("has no duplicate firearm names, load names per caliber, or scope labels", () => {
    expect(duplicates(GUNS.map((g) => norm(g.name)))).toEqual([]);
    expect(duplicates(GUNS.map((g) => g.cal + "|" + looseGunName(g.name)))).toEqual([]);
    expect(duplicates(LOADS.map((l) => l.cal + "|" + norm(l.name)))).toEqual([]);
    expect(duplicates(SCOPES.map((s) => norm(s.label)))).toEqual([]);
  });
});

describe("legacy id migration for merged firearms", () => {
  for (let i = 0; i < REMOVED.length; i++) {
    const oldId = REMOVED[i];
    const newId = KEPT[i];

    it("moves saved rigs, owned firearms, notes, and chrono speeds from " + oldId + " to " + newId, () => {
      const load = loadFor(newId);
      const safe = sanitizeSafe({
        ownedIds: [oldId],
        notes: { [oldId]: { zeroYd: "150", sightHeightIn: "1.75", customMv: "", clickValue: "", turretUnit: "MOA", notes: "range note", opticKind: "open" } },
        loadData: { [oldId]: { [load.id]: { chronoMv: "2150" } } },
        loadouts: [{ id: "lo-old1", name: "Saved setup", gunId: oldId, loadId: load.id, sightHeightIn: 1.75, zeroYd: 150, turretUnit: "MOA", clickSize: 0.25, updatedAt: 10 }],
        hpAccepted: [oldId],
      });
      expect(safe.ownedIds).toEqual([newId]);
      expect(Object.keys(safe.notes)).toEqual([newId]);
      expect(safe.notes[newId]).toMatchObject({ zeroYd: "150", sightHeightIn: "1.75", notes: "range note", opticKind: "open" });
      expect(safe.loadData[newId]?.[load.id]?.chronoMv).toBe("2150");
      expect(safe.loadData[oldId]).toBeUndefined();
      expect(safe.loadouts).toHaveLength(1);
      expect(safe.loadouts[0]).toMatchObject({ id: "lo-old1", name: "Saved setup", gunId: newId, loadId: load.id, zeroYd: 150 });
      expect(safe.hpAccepted).toEqual([]);
    });

    it("moves the active session firearm and Compare firearm from " + oldId + " to " + newId, () => {
      const load = loadFor(newId);
      const session = resolveStartupSession({ ...DEFAULT_SETTINGS, startup: "last" }, { gunId: oldId, loadId: load.id, compareGunId: oldId, compareLoadId: "" }, null);
      expect(session.gunId).toBe(newId);
      expect(session.loadId).toBe(load.id);
      expect(session.compareGunId).toBe(newId);
      const backup = parseBackup(JSON.stringify({ kind: "field-dope", settings: { ...DEFAULT_SETTINGS, startup: "last" }, safe: { ownedIds: [oldId] }, session: { gunId: oldId, loadId: load.id } }));
      expect(backup?.safe.ownedIds).toEqual([newId]);
      expect(backup?.session.gunId).toBe(newId);
    });
  }

  it("keeps each entry once and prefers data saved under the kept id when both copies exist", () => {
    const load = loadFor("f-078");
    const safe = sanitizeSafe({
      ownedIds: ["f-079", "f-078", "f-055"],
      notes: {
        "f-079": { zeroYd: "50", notes: "old copy" },
        "f-078": { zeroYd: "200", notes: "kept copy" },
        "f-038": { zeroYd: "75", notes: "only copy" },
      },
      loadData: { "f-079": { [load.id]: { chronoMv: "2000" } }, "f-078": { [load.id]: { chronoMv: "2100" } } },
    });
    expect(safe.ownedIds).toEqual(["f-078", "f-054"]);
    expect(safe.notes["f-078"]).toMatchObject({ zeroYd: "200", notes: "kept copy" });
    expect(safe.notes["f-037"]).toMatchObject({ zeroYd: "75", notes: "only copy" });
    expect(safe.notes["f-079"]).toBeUndefined();
    expect(safe.loadData["f-078"]?.[load.id]?.chronoMv).toBe("2100");
  });

  it("leaves other firearm ids and an intentionally blank Compare firearm alone", () => {
    expect(currentGunId("f-001")).toBe("f-001");
    expect(currentGunId("cg-1")).toBe("cg-1");
    const session = resolveStartupSession({ ...DEFAULT_SETTINGS, startup: "last" }, { gunId: "f-079", loadId: "", compareGunId: "" }, null);
    expect(session.gunId).toBe("f-078");
    expect(session.compareGunId).toBe("");
  });
});
