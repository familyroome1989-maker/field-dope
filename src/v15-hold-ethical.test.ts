import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY } from "./storage";
import { GAME, GUNS, LOADS, SPECIES_ROWS, compatibleLoads, isBlockedPair } from "./ballistics/catalog";
import { isTargetOnlyLoad } from "./ballistics/expansion";
import { ethicalMaxText, evaluateSuitability, minEthicalEnergy } from "./ballistics/suitability";
import { FieldProvider } from "./model";
import { HoldPanel, SheetProvider } from "./screens";

const data = new Map<string, string>();
function seed(gunId: string, loadId: string, gameId: string, settings: object = {}, session: object = {}) {
  data.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", appMode: "hunting", ...settings }));
  data.set(SAFE_KEY, JSON.stringify({ ...DEFAULT_SAFE }));
  data.set(SESSION_KEY, JSON.stringify({ gunId, loadId, tab: "hold", temp: "59", alt: "0", pressure: "29.92", wind: "10", targetGameId: gameId, quickRange: "50", ...session }));
}
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});
const renderHold = () => renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(HoldPanel))));
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, " ");

const bear = GAME.find((g) => g.name === "Black Bear")!;
const xpr = GUNS.find((g) => g.id === "f-014")!;
const powerShok = LOADS.find((l) => l.id === "a-029")!;
const henry = GUNS.find((g) => g.id === "f-077")!;
const ftx325 = LOADS.find((l) => l.id === "a-083")!;
const yd = (y: number) => String(Math.round(y));

describe("Hold: ethical energy floor and max-range reason for today's animal", () => {
  it("shows Black Bear's minimum ethical energy on Game at this distance", () => {
    seed(xpr.id, powerShok.id, bear.id);
    const html = renderHold();
    expect(html).toContain("hold-num");
    expect(minEthicalEnergy(bear)).toBe(1500);
    expect(text(html)).toMatch(/Black Bear · Recommended[^·]* · [^·]* · 1,500 ft-lb min · \d+ in vital zone/);
  });

  it("explains an energy-limited max ethical range", () => {
    const row = evaluateSuitability(xpr, powerShok, 59, 0, 100).find((r) => r.name === bear.name)!;
    expect(row.band).toBe("0–83 yd");
    expect(row.limit).toBe("Below min energy");
    expect(row.ethical).toMatchObject({ maxYd: 83, energy: true, expansion: false });
    seed(xpr.id, powerShok.id, bear.id);
    expect(text(renderHold())).toContain("Max ethical 83 yd — limited by 1,500 ft-lb ethical energy");
  });

  it("explains an expansion-limited max ethical range", () => {
    const row = evaluateSuitability(henry, ftx325, 59, 0, 100).find((r) => r.name === bear.name)!;
    expect(row.limit).toBe("Below expansion velocity");
    expect(row.ethical!.expansion).toBe(true);
    expect(row.ethical!.energy).toBe(false);
    seed(henry.id, ftx325.id, bear.id);
    const t = text(renderHold());
    expect(t).toContain("Max ethical " + row.ethical!.maxYd + " yd — limited by bullet expansion (" + row.ethical!.vmin.toLocaleString("en-US") + " fps)");
  });

  it("shows distances in meters when the distance unit is meters", () => {
    seed(xpr.id, powerShok.id, bear.id, { distUnit: "m" });
    expect(text(renderHold())).toContain("Max ethical 75 m — limited by 1,500 ft-lb ethical energy");
  });

  it("target-only loads keep the target-only notice and show no ethical range or energy floor", () => {
    let found: { gunId: string; loadId: string } | null = null;
    for (const gun of GUNS) {
      const load = compatibleLoads(gun).find((l) => isTargetOnlyLoad(l) && !isBlockedPair(gun, l));
      if (load) { found = { gunId: gun.id, loadId: load.id }; break; }
    }
    expect(found).toBeTruthy();
    seed(found!.gunId, found!.loadId, bear.id);
    const t = text(renderHold());
    expect(t).toContain("target load, not for hunting");
    expect(t).not.toContain("ft-lb min");
    expect(t).not.toContain("Max ethical");
    expect(t).not.toContain("No ethical range");
  });

  it("every catalog reason matches the suitability limit, and ties name every failing factor", () => {
    let checked = 0;
    let tieSeen = 0;
    for (const gun of GUNS) for (const load of compatibleLoads(gun)) {
      if (isBlockedPair(gun, load)) continue;
      for (const row of evaluateSuitability(gun, load, 59, 0, 100)) {
        const t = ethicalMaxText(row, yd, "yd");
        if (row.verdict.startsWith("Not") || row.verdict.startsWith("Uns")) { expect(t).toBeNull(); continue; }
        expect(t).toBeTruthy();
        const f = row.ethical!;
        expect(String(f.maxYd)).toBe(row.maxEth.replace(/[^\d]/g, ""));
        if (row.limit === "Below min energy") expect(f.energy).toBe(true);
        if (row.limit === "Below expansion velocity") { expect(f.energy).toBe(false); expect(f.expansion).toBe(true); }
        if (row.limit === "Below ethical hit probability") { expect(f.energy).toBe(false); expect(f.expansion).toBe(false); expect(f.hit).toBe(true); }
        expect(t!.includes(f.ke.toLocaleString("en-US") + " ft-lb ethical energy")).toBe(f.energy && !f.beyondTable);
        expect(t!.includes("bullet expansion")).toBe(f.expansion && !f.beyondTable);
        expect(t!.includes("hit probability")).toBe((f.hit && !f.beyondTable) || f.beyondTable);
        if (!f.beyondTable && f.maxYd > 0) expect(t!.startsWith("Max ethical " + f.maxYd + " yd — limited by ")).toBe(true);
        if ((f.energy ? 1 : 0) + (f.expansion ? 1 : 0) + (f.hit ? 1 : 0) > 1) tieSeen++;
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(tieSeen).toBeGreaterThan(0);
    expect(SPECIES_ROWS.length).toBeGreaterThan(0);
  });
});
