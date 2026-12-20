import { canonicalCaliber, type Gun, type Load } from "./ballistics/catalog";
import { expansionBand, expansionInfo, isTargetOnlyLoad } from "./ballistics/expansion";
import { atDist, expansionLimitYd, losDistance, muzzleEnergy, solveCard, type DistBasis } from "./ballistics/solver";
import { evaluateSuitability, todayWarning } from "./ballistics/suitability";
import type { AppMode } from "./storage";

/** Same band test as the Hold screen (bandCovers in panels.tsx). */
function bandCovers(band: string, yd: number): boolean {
  const match = band.match(/(\d+)\s*[–-]\s*(\d+)/);
  if (!match) return false;
  return yd >= Number(match[1]) && yd <= Number(match[2]);
}

export type FirearmClass = "centerfire" | "rimfire" | "handgun";

const RIMFIRE_CALS = new Set([".22LR", ".22WMR", ".17HMR", ".17WSM", ".22Short", ".22Long"]);

/** Rimfire by caliber; handgun when the barrel is shorter than 10 in (pistols and revolvers); otherwise centerfire rifle. */
export function firearmClass(gun: Pick<Gun, "cal" | "barrel" | "gasPistol">): FirearmClass {
  // Rimfire first, so a rimfire pistol or revolver counts as rimfire (50 yd).
  if (RIMFIRE_CALS.has(canonicalCaliber(gun.cal))) return "rimfire";
  if (gun.barrel < 10 || gun.gasPistol) return "handgun";
  return "centerfire";
}

/** Hold distance preset chips by firearm class (display units: yards, or meters in Metric). */
export function holdDistancePresets(gun: Pick<Gun, "cal" | "barrel" | "gasPistol"> | null | undefined): number[] {
  const c = gun ? firearmClass(gun) : "centerfire";
  if (c === "handgun") return [10, 25, 50, 75, 100];
  if (c === "rimfire") return [25, 50, 75, 100, 150];
  return [100, 200, 300, 400, 500];
}

/** Range-mode berm distance for a firearm class: 100 yd centerfire rifle, 50 yd rimfire, 25 yd handgun. */
/**
 * Smart DOPE Card defaults, about twice the firearm's usual zero:
 * handgun 50 yd out in 10 yd rows, rimfire 100 yd in 25 yd rows, centerfire rifle (incl. straight-wall) 200 yd in 25 yd rows.
 * No firearm selected yet: 200 yd in 25 yd rows.
 */
export function defaultTableRangeForGun(gun: Pick<Gun, "cal" | "barrel" | "gasPistol"> | null | undefined): number {
  if (!gun) return 200;
  const c = firearmClass(gun);
  return c === "handgun" ? 50 : c === "rimfire" ? 100 : 200;
}

export function defaultTableStepForGun(gun: Pick<Gun, "cal" | "barrel" | "gasPistol"> | null | undefined): number {
  return gun && firearmClass(gun) === "handgun" ? 10 : 25;
}

export function rangeDefaultYd(gun: Pick<Gun, "cal" | "barrel" | "gasPistol"> | null): number {
  if (!gun) return 100;
  const c = firearmClass(gun);
  return c === "handgun" ? 25 : c === "rimfire" ? 50 : 100;
}

export const HUNTING_CAP_YD = 300;
export const HUNTING_FLOOR_YD = 25;

export type HuntingDefaultInput = {
  gun: Gun;
  load: Load | null;
  /** False when the pair is blocked or waiting on the high-pressure disclaimer (no DOPE). */
  dopeOk: boolean;
  zeroYd: number;
  tempF: number;
  altFt: number;
  pressureInHg: number;
  humidity: number;
  customMv: number | null;
  inclineDeg: number;
  headFps: number;
  distBasis: DistBasis;
  minExp: { fps: number; user: boolean } | null;
  todayGame: { name: string } | null;
};

/**
 * Hunting-mode Hold distance: the load's highest warning-free whole-yard distance, capped at 300 yd.
 * Warning-free means the expansion note is not "marginal" or "not expected" there and, when today's animal is set,
 * that animal shows no warning there. Loads with no expansion figure (non-expanding / target loads) and pairs
 * without DOPE fall back to the firearm-class range default (100 / 50 / 25 yd).
 */
export function huntingDefaultYd(a: HuntingDefaultInput): number {
  const fallback = rangeDefaultYd(a.gun);
  const { gun, load } = a;
  if (!load || !a.dopeOk) return fallback;
  const info = expansionInfo(load);
  if (!info.expands || isTargetOnlyLoad(load) || !a.minExp || !(a.minExp.fps > 0)) return fallback;
  const card = solveCard({ gun, load, tempF: a.tempF, altFt: a.altFt, pressureInHg: a.pressureInHg, zeroYd: a.zeroYd, maxYd: 500, windMph: a.headFps / 1.46667, windDirDeg: 0, unit: gun.unit, customMv: a.customMv, inclineDeg: a.inclineDeg, humidity: a.humidity });
  if (!card) return fallback;
  const traj = card.sol.traj;
  const limit = expansionLimitYd(traj, a.minExp.fps);
  let top = Number.isFinite(limit) ? Math.floor(limit + 1e-9) : HUNTING_CAP_YD;
  top = Math.min(top, HUNTING_CAP_YD);
  const userMin = a.minExp.user ? a.minExp.fps : null;
  const suit = a.todayGame ? evaluateSuitability(gun, load, a.tempF, a.altFt, a.zeroYd, a.pressureInHg, a.customMv, a.inclineDeg, a.humidity, userMin, a.headFps) : [];
  const row = a.todayGame ? suit.find((r) => r.name === a.todayGame!.name) : undefined;
  const clean = (yd: number) => {
    const losYd = losDistance(yd, a.inclineDeg, a.distBasis);
    const p = atDist(traj, losYd * 3);
    const band = expansionBand(info, p.v, userMin).band;
    if (band === "marginal" || band === "notExpected") return false;
    if (a.todayGame) {
      const warn = todayWarning({ game: a.todayGame, load, row, energyFtLb: muzzleEnergy(load.wt, p.v), atDist: String(yd), coversBand: !!row && bandCovers(row.band, losYd) });
      if (warn) return false;
    }
    return true;
  };
  for (let yd = top; yd >= HUNTING_FLOOR_YD; yd--) if (clean(yd)) return yd;
  // The Hold slider starts at 25 yd, so a shorter warning-free ceiling still opens at 25 yd.
  return HUNTING_FLOOR_YD;
}

/** Hold distance to show when the session has none stored (fresh launch, or after a change that resets it). */
export function smartDefaultYd(mode: AppMode, hunting: HuntingDefaultInput | null, gun: Gun | null): number {
  if (mode === "hunting" && hunting) return huntingDefaultYd(hunting);
  return rangeDefaultYd(gun);
}
