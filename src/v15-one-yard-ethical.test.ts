import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY } from "./storage";
import { GAME, GUNS, LOADS, compatibleLoads, isBlockedPair } from "./ballistics/catalog";
import { expansionBand, expansionInfo, isTargetOnlyLoad } from "./ballistics/expansion";
import { atDist, densityRatio, effectiveMv, expansionLimitWholeYd, muzzleEnergy, solveTrajectory, speedOfSound as speedOfSoundSafe } from "./ballistics/solver";
import { ethicalMaxText, evaluateSuitability, todayWarning } from "./ballistics/suitability";
import { bandCovers } from "./panels";
import { FieldProvider } from "./model";
import { HoldPanel, SheetProvider } from "./screens";

const gun = (id: string) => GUNS.find((g) => g.id === id)!;
const load = (id: string) => LOADS.find((l) => l.id === id)!;
const game = (name: string) => GAME.find((g) => g.name === name)!;
const yd = (y: number) => String(Math.round(y));

function trajFor(gunId: string, loadId: string) {
  const g = gun(gunId);
  const l = load(loadId);
  const rho = densityRatio(59, 0, 50);
  const mv = effectiveMv(g, l, 59, null).mv;
  const g7 = l.drag === "G7";
  return solveTrajectory(mv, g7 ? l.g7 : l.g1, g7, rho, speedOfSoundSafe(59), 100, g.sh, 1000, 0, 0).traj;
}

const data = new Map<string, string>();
function seed(gunId: string, loadId: string, gameId: string, quickRange: string) {
  data.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", appMode: "hunting" }));
  data.set(SAFE_KEY, JSON.stringify({ ...DEFAULT_SAFE }));
  data.set(SESSION_KEY, JSON.stringify({ gunId, loadId, tab: "hold", temp: "59", alt: "0", pressure: "29.92", wind: "0", targetGameId: gameId, quickRange }));
}
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});
const renderHold = () => renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(HoldPanel))));
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, " ");

describe("Ethical ranges in 1 yd steps, aligned with the Hold expansion note", () => {
  it(".350 Legend bolt gun + 180 gr Power-Shok on Whitetail Deer ends at 170 yd, the last yard before expansion turns marginal", () => {
    const row = evaluateSuitability(gun("f-009"), load("a-029"), 59, 0, 100).find((r) => r.name === "Whitetail Deer")!;
    expect(row.band).toBe("0–170 yd");
    expect(row.ethical).toMatchObject({ maxYd: 170, vmin: 1650, expansion: true });
    expect(ethicalMaxText(row, yd, "yd")).toBe("Max ethical 170 yd — limited by bullet expansion (1,650 fps)");
    const traj = trajFor("f-009", "a-029");
    const info = expansionInfo(load("a-029"));
    expect(expansionBand(info, atDist(traj, 170 * 3).v).band).toBe("within");
    expect(expansionBand(info, atDist(traj, 171 * 3).v).band).toBe("marginal");
    expect(expansionLimitWholeYd(traj, info.appMin)).toBe(170);
  });

  it(".350 Legend bolt gun + 180 gr Power-Shok on Black Bear ends at 73 yd on ethical energy", () => {
    const row = evaluateSuitability(gun("f-009"), load("a-029"), 59, 0, 100).find((r) => r.name === "Black Bear")!;
    expect(row.band).toBe("0–73 yd");
    expect(ethicalMaxText(row, yd, "yd")).toBe("Max ethical 73 yd — limited by 1,500 ft-lb ethical energy");
    expect(row.ethical!.maxYd % 25).not.toBe(0);
  });

  it("Hold shows the same 170 yd at the top (exp. yd) and the bottom (max ethical) for Whitetail Deer", () => {
    seed("f-009", "a-029", game("Whitetail Deer").id, "170");
    const at = text(renderHold());
    expect(at).toContain("Max ethical 170 yd — limited by bullet expansion (1,650 fps)");
    expect(at).toMatch(/170\s*exp\. yd/);
    expect(at).not.toContain("marginal");
    expect(at).not.toMatch(/Outside the recommended range|Below ethical energy/);
    seed("f-009", "a-029", game("Whitetail Deer").id, "171");
    const past = text(renderHold());
    expect(past).toContain("marginal");
    expect(past).toContain("Outside the recommended range for Whitetail Deer at 171 yd. Recommended range 0–170 yd.");
  });

  it("a user minimum can raise the expansion threshold but never lowers it below the app default", () => {
    const base = evaluateSuitability(gun("f-009"), load("a-029"), 59, 0, 100).find((r) => r.name === "Whitetail Deer")!;
    const lower = evaluateSuitability(gun("f-009"), load("a-029"), 59, 0, 100, 29.92, null, 0, 50, 1500).find((r) => r.name === "Whitetail Deer")!;
    const higher = evaluateSuitability(gun("f-009"), load("a-029"), 59, 0, 100, 29.92, null, 0, 50, 1800).find((r) => r.name === "Whitetail Deer")!;
    expect(lower.ethical!.maxYd).toBe(base.ethical!.maxYd);
    expect(higher.ethical!.maxYd).toBeLessThan(base.ethical!.maxYd);
    expect(higher.ethical!.vmin).toBe(1800);
  });

  it("every recommended catalog row agrees yard for yard with the expansion note, exp. yd, and today's-animal warning", () => {
    let checked = 0;
    let expansionLimited = 0;
    let offGrid = 0;
    for (const g of GUNS) {
      for (const l of compatibleLoads(g)) {
        if (isBlockedPair(g, l) || isTargetOnlyLoad(l)) continue;
        const info = expansionInfo(l);
        const rho = densityRatio(59, 0, 50);
        const mv = effectiveMv(g, l, 59, null).mv;
        const g7 = l.drag === "G7";
        const traj = solveTrajectory(mv, g7 ? l.g7 : l.g1, g7, rho, speedOfSoundSafe(59), 100, g.sh, 1000, 0, 0).traj;
        const whole = expansionLimitWholeYd(traj, info.appMin);
        for (const row of evaluateSuitability(g, l, 59, 0, 100)) {
          if (!row.verdict.startsWith("Recommended") || !row.ethical) continue;
          const m = row.band.match(/(\d+)\s*[–-]\s*(\d+)/);
          if (!m) continue;
          const maxE = Number(m[2]);
          const sp = game(row.name);
          const warn = (d: number) => todayWarning({ game: sp, load: l, row, energyFtLb: muzzleEnergy(l.wt, atDist(traj, d * 3).v), atDist: d + " yd", coversBand: bandCovers(row.band, d) });
          const label = g.id + " " + l.id + " " + row.name + " " + row.band;
          expect(warn(maxE), label).toBeNull();
          if (maxE < 1000) expect(warn(maxE + 1), label).not.toBeNull();
          if (maxE % 25 !== 0) offGrid++;
          if (row.ethical.expansion && info.expands && row.ethical.vmin === info.appMin) {
            expansionLimited++;
            expect(expansionBand(info, atDist(traj, maxE * 3).v).band, label).toBe("within");
            if (!row.ethical.energy && !row.ethical.hit && maxE < 1000) expect(expansionBand(info, atDist(traj, (maxE + 1) * 3).v).band, label).not.toBe("within");
            if (Number.isFinite(whole)) expect(whole, label).toBe(maxE);
          }
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(expansionLimited).toBeGreaterThan(100);
    expect(offGrid).toBeGreaterThan(100);
  });

  it("whole-yard expansion limit is the last yard at or above the expansion speed", () => {
    const traj = trajFor("f-009", "a-029");
    expect(expansionLimitWholeYd(traj, 1650)).toBe(170);
    expect(expansionLimitWholeYd(traj, 0)).toBe(Infinity);
    expect(expansionLimitWholeYd([], 1650)).toBe(Infinity);
  });
});
