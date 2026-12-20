import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_SAFE, type SafeData } from "./storage";
import { GUNS, compatibleLoads } from "./ballistics/catalog";
import { otherSafeFirearms, saveCurrentAsLoadout, type LoadoutDraft } from "./loadouts";
import { blankSession } from "./storage";

const draft: LoadoutDraft = { name: "Rig", scopeName: "3-9x40 scope", sightHeightIn: 1.5, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "" };

describe("Hunting launch Other firearms in My Safe", () => {
  it("leaves out owned firearms that already have a saved rig, and keeps owned firearms without one", () => {
    const [a, b] = GUNS.filter((g) => !g.std && compatibleLoads(g).length > 0);
    let safe: SafeData = { ...DEFAULT_SAFE, ownedIds: [a.id, b.id] };
    const r = saveCurrentAsLoadout(safe, { ...blankSession(), gunId: a.id, loadId: compatibleLoads(a)[0].id }, draft);
    if (!r.ok) throw new Error(r.reason);
    safe = r.safe;
    const listed = otherSafeFirearms(GUNS, safe.ownedIds, safe.loadouts.map((lo) => lo.gunId)).map((g) => g.id);
    expect(listed).not.toContain(a.id);
    expect(listed).toContain(b.id);
  });

  it("lists nothing when every owned firearm has a saved rig, and never lists firearms that are not owned", () => {
    const guns = GUNS.slice(0, 3);
    expect(otherSafeFirearms(guns, [guns[0].id], [guns[0].id])).toEqual([]);
    expect(otherSafeFirearms(guns, [], [])).toEqual([]);
  });

  it("the Hunting launch rig step uses that list", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain("otherSafeFirearms(allGuns, field.safe.ownedIds, validLoadouts.map((lo) => lo.gunId))");
  });
});

describe("iOS export and print paths", () => {
  it("native exports and printing go through the native share / print sheet, never an <a download> in the app", () => {
    const exporting = readFileSync("src/exporting.ts", "utf8");
    expect(exporting).toMatch(/if \(isNativeApp\(\)\) \{[\s\S]*Filesystem\.writeFile[\s\S]*Share\.share/);
    const panels = readFileSync("src/panels.tsx", "utf8");
    expect(panels).toMatch(/if \(isNativeApp\(\)\) \{\s*const outcome = await shareNativeCard/);
    expect(panels).toMatch(/if \(isNativeApp\(\)\) \{\s*const pdf = boreTargetPdf/);
    const printing = readFileSync("src/printing.ts", "utf8");
    expect(printing).toContain("Printer.printPdf");
  });
});
