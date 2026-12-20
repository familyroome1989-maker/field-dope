import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, type SafeData } from "./storage";
import { GAME, GUNS, LOADS, compatibleLoads } from "./ballistics/catalog";
import { deleteLoadout, otherSafeFirearms, saveCurrentAsLoadout, type LoadoutDraft } from "./loadouts";
import { topRecommendedNames, type SuitRow } from "./ballistics/suitability";
import { FieldProvider } from "./model";
import { HoldPanel, SheetProvider } from "./screens";

const draft = (extra: Partial<LoadoutDraft> = {}): LoadoutDraft => ({ name: "", scopeName: "3-9x40 scope", sightHeightIn: 1.75, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "", ...extra });
function save(safe: SafeData, gunId: string, loadId: string, d: Partial<LoadoutDraft> = {}): SafeData {
  const r = saveCurrentAsLoadout(safe, { gunId, loadId }, draft(d));
  if (!r.ok) throw new Error(r.reason);
  return r.safe;
}
const gunA = GUNS.find((g) => !g.custom && !g.std && compatibleLoads(g).length >= 2)!;
const gunB = GUNS.find((g) => !g.custom && g.id !== gunA.id && compatibleLoads(g).length >= 1)!;
const loadsA = compatibleLoads(gunA);

describe("deleting a saved rig also removes the firearm from My Safe when no rig is left", () => {
  it("deleting the last saved rig for a firearm removes it from ownedIds and from Other firearms in My Safe", () => {
    let safe = save({ ...DEFAULT_SAFE }, gunA.id, loadsA[0].id);
    safe = save(safe, gunB.id, compatibleLoads(gunB)[0].id);
    expect(safe.ownedIds).toContain(gunA.id);
    const rigA = safe.loadouts.find((l) => l.gunId === gunA.id)!;
    const gone = deleteLoadout(safe, rigA.id);
    expect(gone.ownedIds).not.toContain(gunA.id);
    expect(gone.ownedIds).toContain(gunB.id);
    expect(otherSafeFirearms(GUNS, gone.ownedIds, gone.loadouts.map((l) => l.gunId)).map((g) => g.id)).not.toContain(gunA.id);
  });

  it("deleting one of two saved rigs for the same firearm keeps it in ownedIds", () => {
    let safe = save({ ...DEFAULT_SAFE }, gunA.id, loadsA[0].id);
    safe = save(safe, gunA.id, loadsA[1].id, { scopeName: "4-16x50 scope", zeroYd: 200 });
    expect(safe.loadouts).toHaveLength(2);
    const after = deleteLoadout(safe, safe.loadouts[0].id);
    expect(after.loadouts).toHaveLength(1);
    expect(after.ownedIds).toContain(gunA.id);
    const last = deleteLoadout(after, after.loadouts[0].id);
    expect(last.loadouts).toHaveLength(0);
    expect(last.ownedIds).not.toContain(gunA.id);
  });

  it("deleting an unknown rig changes nothing", () => {
    const safe = save({ ...DEFAULT_SAFE }, gunA.id, loadsA[0].id);
    expect(deleteLoadout(safe, "missing")).toBe(safe);
  });
});

describe("compatible ammo lists are sorted by bullet weight, then name", () => {
  const sorted = (list: { wt: number; name: string }[]) =>
    list.every((l, i) => i === 0 || list[i - 1].wt < l.wt || (list[i - 1].wt === l.wt && list[i - 1].name.localeCompare(l.name) <= 0));

  it("sorts every firearm's compatible loads by grain weight ascending, then name", () => {
    let checked = 0;
    for (const gun of GUNS) {
      const list = compatibleLoads(gun);
      expect(sorted(list), gun.name).toBe(true);
      checked += list.length > 1 ? 1 : 0;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it("keeps same-caliber ties alphabetical and does not change which loads are offered", () => {
    const pool = [...LOADS].reverse();
    const list = compatibleLoads(gunA, pool);
    expect(sorted(list)).toBe(true);
    const expected = LOADS.filter((l) => list.some((x) => x.id === l.id)).map((l) => l.id).sort();
    expect(list.map((l) => l.id).sort()).toEqual(expected);
  });
});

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
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", appMode: "hunting", ...settings }));
  data.set(SAFE_KEY, JSON.stringify(safe));
  data.set(SESSION_KEY, JSON.stringify({ temp: "59", alt: "0", pressure: "29.92", wind: "10", ...session }));
}
function render(panel: () => unknown) {
  return renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(panel as never))));
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
const pair = { gunId: "f-014", loadId: "a-029", compareGunId: "f-014" };
const deer = GAME.find((g) => g.name === "Whitetail Deer")!;

describe("a saved My Game shortlist no longer filters Hold or Compare", () => {
  it("Hold shows the same Game at this distance card with gameList mine as with all", () => {
    const card = (html: string) => {
      const t = text(html);
      const i = t.indexOf("Game at this distance");
      return i < 0 ? "" : t.slice(i, t.indexOf("Point-blank range", i));
    };
    seed({ myGameIds: [deer.id] }, pair, { gameList: "all" });
    const all = card(render(HoldPanel));
    seed({ myGameIds: [deer.id] }, pair, { gameList: "mine" });
    const mineHtml = render(HoldPanel);
    const mine = card(mineHtml);
    expect(all).not.toBe("");
    expect(mine).toBe(all);
    expect(text(mineHtml)).not.toContain("Showing My Game only.");
    expect(text(mineHtml)).not.toContain("My Game");
  });

  it("Hold with an empty saved My Game list still shows a recommended species instead of a My Game note", () => {
    seed({ myGameIds: [] }, pair, { gameList: "mine" });
    const t = text(render(HoldPanel));
    expect(t).not.toContain("My Game has no species checked.");
    expect(t).not.toContain("Showing My Game only.");
  });

  it("Compare no longer reads the saved gameList or My Game shortlist", () => {
    // Compare starts blank on every launch, so check the source: Top 3 always uses the full library.
    const src = readFileSync("src/panels.tsx", "utf8");
    expect(src).toContain('topRecommendedNames(rows, "all", NO_GAME_FILTER)');
    expect(src).not.toContain("settings.gameList");
    expect(src).not.toContain("selectedGameNames(field.safe.myGameIds)");
  });

  it("top recommended names from the full library are not narrowed by a My Game shortlist", () => {
    const rows = [
      { name: "Pronghorn Antelope", verdict: "Recommended (All-Range)" },
      { name: "Whitetail Deer", verdict: "Recommended (All-Range)" },
      { name: "Mule Deer", verdict: "Recommended (All-Range)" },
    ] as unknown as SuitRow[];
    expect(topRecommendedNames(rows, "all", new Set([deer.name])).names).toEqual(["Pronghorn Antelope", "Whitetail Deer", "Mule Deer"]);
    expect(topRecommendedNames(rows, "all", new Set()).names).toEqual(["Pronghorn Antelope", "Whitetail Deer", "Mule Deer"]);
  });
});

