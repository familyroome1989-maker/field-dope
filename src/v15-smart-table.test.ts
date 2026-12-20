import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, TABLE_RANGES, blankSession, parseBackup, tableResetOnSwitch, type SafeData, type Session } from "./storage";
import { customGun, gunById } from "./ballistics/catalog";
import { defaultTableRangeForGun, defaultTableStepForGun } from "./holdDefault";
import { applyLoadout, saveCurrentAsLoadout } from "./loadouts";
import { FieldProvider, useField } from "./model";
type FieldValue = ReturnType<typeof useField>;
import { CardPanel, SheetProvider } from "./screens";

const data = new Map<string, string>();
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});
function seed(safe: Partial<SafeData>, session: object) {
  data.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last" }));
  data.set(SAFE_KEY, JSON.stringify({ ...DEFAULT_SAFE, ...safe }));
  data.set(SESSION_KEY, JSON.stringify({ tab: "card", tool: "table", rigView: "setup", ...session }));
}

let field!: FieldValue;
function Probe() {
  field = useField();
  return createElement(CardPanel);
}
const render = () => renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(Probe))));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&[a-z]+;|&#\d+;/g, " ").replace(/\s+/g, " ");

function rowDistances(html: string): number[] {
  const body = html.slice(html.indexOf("<tbody"), html.indexOf("</tbody>"));
  return [...body.matchAll(/<tr[^>]*>\s*<td[^>]*>([^<]*)<\/td>/g)].map((m) => Number(m[1].replace(/,/g, "")));
}

const RIFLE_350 = { gunId: "f-014", loadId: "a-029" }; // Winchester XPR .350 Legend (straight-wall)
const HANDGUN_9 = { gunId: "f-011", loadId: "a-031" }; // Glock 17 9mm
const RIMFIRE_22 = { gunId: "f-015", loadId: "a-039" }; // Ruger 10/22 .22 LR

describe("smart DOPE Card defaults by firearm class", () => {
  it("adds 50 to the Table options lengths", () => {
    expect(TABLE_RANGES).toEqual([50, 100, 200, 300, 500, 600, 800, 1000]);
  });

  it("classifies built-in firearms: handgun 50/10, rimfire 100/25, straight-wall and centerfire 200/25", () => {
    for (const id of ["f-011", "f-012", "f-013", "f-083", "f-111"]) {
      expect(defaultTableRangeForGun(gunById(id)), id).toBe(50);
      expect(defaultTableStepForGun(gunById(id)), id).toBe(10);
    }
    for (const id of ["f-015", "f-018", "f-021", "f-080"]) {
      expect(defaultTableRangeForGun(gunById(id)), id).toBe(100);
      expect(defaultTableStepForGun(gunById(id)), id).toBe(25);
    }
    for (const id of ["f-009", "f-014", "f-073", "f-076", "f-077", "f-078", "f-104"]) {
      expect(defaultTableRangeForGun(gunById(id)), id).toBe(200);
      expect(defaultTableStepForGun(gunById(id)), id).toBe(25);
    }
    for (const id of ["f-001", "f-002", "f-008", "f-058", "f-081", "f-114", "f-116"]) {
      expect(defaultTableRangeForGun(gunById(id)), id).toBe(200);
      expect(defaultTableStepForGun(gunById(id)), id).toBe(25);
    }
    expect(defaultTableRangeForGun(null)).toBe(200);
    expect(defaultTableStepForGun(null)).toBe(25);
  });

  it("classifies custom firearms the same way", () => {
    const base = { maker: "Custom", model: "Test", twist: 10, sh: 1.5, click: 0.25, unit: "MOA" as const, zero: 100, std: true };
    const pistol = customGun({ ...base, id: "cg-p", cal: "9mm", barrel: 4.5, zero: 25 });
    const rim = customGun({ ...base, id: "cg-r", cal: ".22 LR", barrel: 18, zero: 50 });
    const sw = customGun({ ...base, id: "cg-s", cal: ".350 Legend", barrel: 20 });
    const cf = customGun({ ...base, id: "cg-c", cal: ".308 Win", barrel: 22 });
    expect([defaultTableRangeForGun(pistol), defaultTableStepForGun(pistol)]).toEqual([50, 10]);
    expect([defaultTableRangeForGun(rim), defaultTableStepForGun(rim)]).toEqual([100, 25]);
    expect([defaultTableRangeForGun(sw), defaultTableStepForGun(sw)]).toEqual([200, 25]);
    expect([defaultTableRangeForGun(cf), defaultTableStepForGun(cf)]).toEqual([200, 25]);
  });

  it("fresh sessions start on auto", () => {
    expect(blankSession().maxRange).toBe("");
    expect(blankSession().tableStep).toBe("");
  });

  it("a handgun card goes out to 50 yd in 10 yd rows, with 50 and 10 highlighted", () => {
    seed({}, HANDGUN_9);
    const html = render();
    expect(text(html)).toContain("Out to 50 yd · every 10 yd");
    expect(rowDistances(html)).toEqual([10, 20, 30, 40, 50]);
  });

  it("a rimfire card goes out to 100 yd in 25 yd rows", () => {
    seed({}, RIMFIRE_22);
    const html = render();
    expect(text(html)).toContain("Out to 100 yd · every 25 yd");
    expect(rowDistances(html)).toEqual([25, 50, 75, 100]);
  });

  it(".350 Legend and .308 Win cards go out to 200 yd in 25 yd rows", () => {
    for (const s of [RIFLE_350, { gunId: "f-001", loadId: "a-014" }]) {
      seed({}, s);
      const html = render();
      expect(text(html)).toContain("Out to 200 yd · every 25 yd");
      expect(rowDistances(html)).toEqual([25, 50, 75, 100, 125, 150, 175, 200]);
    }
  });

  it("a manual Table options choice applies and stays highlighted until the firearm or rig changes", () => {
    seed({}, { ...RIFLE_350, maxRange: "500", tableStep: "50" });
    const html = render();
    expect(text(html)).toContain("Out to 500 yd · every 50 yd");
    // Same firearm again, or swapping ammo on it, keeps the choice.
    expect(tableResetOnSwitch({ gunId: "f-014", activeLoadoutId: null }, { gunId: "f-014" })).toEqual({ gunId: "f-014" });
    expect(tableResetOnSwitch({ gunId: "f-014", activeLoadoutId: null }, { loadId: "a-030" })).toEqual({ loadId: "a-030" });
    // Saving the current rig keeps the choice.
    expect(tableResetOnSwitch({ gunId: "f-014", activeLoadoutId: null }, { activeLoadoutId: "lo-new" })).toEqual({ activeLoadoutId: "lo-new" });
  });

  it("switching from a rifle to a handgun shows 50 yd / 10 yd, and back to a rifle shows 200 yd / 25 yd", () => {
    seed({}, { ...RIFLE_350, maxRange: "800" });
    render();
    expect(field.maxYd).toBe(800);
    // Static rendering cannot click, so apply the same session change selectGun makes, through tableResetOnSwitch.
    const rifle = { ...blankSession(), ...RIFLE_350, maxRange: "800", tableStep: "50" } as Session;
    const toPistol = { ...rifle, ...tableResetOnSwitch(rifle, { gunId: "f-011", loadId: "" }) };
    expect(toPistol.maxRange).toBe("");
    seed({}, { ...toPistol, loadId: "a-031" });
    let html = render();
    expect([field.maxYd, field.stepYd]).toEqual([50, 10]);
    expect(text(html)).toContain("Out to 50 yd · every 10 yd");
    const pistol = { ...toPistol, loadId: "a-031" } as Session;
    const backToRifle = { ...pistol, ...tableResetOnSwitch(pistol, { gunId: "f-014", loadId: "a-029" }) };
    seed({}, backToRifle);
    html = render();
    expect([field.maxYd, field.stepYd]).toEqual([200, 25]);
    expect(text(html)).toContain("Out to 200 yd · every 25 yd");
    // Clearing the firearm goes back to auto.
    expect(tableResetOnSwitch(rifle, { gunId: "", loadId: "" })).toMatchObject({ maxRange: "", tableStep: "" });
  });

  it("loading a different saved rig returns to that rig's smart default", () => {
    const saved = saveCurrentAsLoadout({ ...DEFAULT_SAFE }, { ...blankSession(), ...HANDGUN_9 } as Session, { name: "Range pistol" } as never);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    seed(saved.safe, { ...RIFLE_350, maxRange: "500", tableStep: "50" });
    render();
    const res = applyLoadout(field.safe, field.session, saved.loadout.id);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const before = { ...field.session };
    const loaded = { ...before, ...tableResetOnSwitch(before, { ...res.session, tab: "hold" }) };
    seed(saved.safe, loaded);
    const html = render();
    expect([field.maxYd, field.stepYd]).toEqual([50, 10]);
    expect(text(html)).toContain("Out to 50 yd");
  });

  it("an upgraded session that still holds the old 300 yd default keeps it until the firearm changes", () => {
    seed({}, { ...RIFLE_350, maxRange: "300", tableStep: "25" });
    render();
    expect(field.maxYd).toBe(300);
    const before = { ...field.session };
    seed({}, { ...before, ...tableResetOnSwitch(before, { gunId: "f-015", loadId: "a-039" }) });
    render();
    expect([field.maxYd, field.stepYd]).toEqual([100, 25]);
  });

  it("the Table options pills highlight the effective range and step, and every session change goes through the switch reset", () => {
    const panels = readFileSync("src/panels.tsx", "utf8");
    expect(panels).toContain("aria-pressed={field.maxYd === r}");
    expect(panels).toContain("aria-pressed={field.stepYd === s}");
    expect(panels).toContain('displayDist(field.maxYd, settings.distUnit)');
    expect(panels).not.toContain("parseFloat(session.maxRange)");
    expect(readFileSync("src/model.tsx", "utf8")).toContain("tableResetOnSwitch(prev, patch)");
  });

  it("backups keep 50 and treat junk table settings as auto", () => {
    const ok = parseBackup(JSON.stringify({ kind: "field-dope", session: { gunId: "f-011", maxRange: "50", tableStep: "10" } }))!;
    expect(ok.session.maxRange).toBe("50");
    expect(ok.session.tableStep).toBe("10");
    const junk = parseBackup(JSON.stringify({ kind: "field-dope", session: { gunId: "f-011", maxRange: "9999", tableStep: "7" } }))!;
    expect(junk.session.maxRange).toBe("");
    expect(junk.session.tableStep).toBe("");
  });
});
