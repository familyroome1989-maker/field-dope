import type { Gun, Load } from "./ballistics/catalog";
import { atDist, densityRatio, effectiveMv, solveTrajectory, speedOfSound } from "./ballistics/solver";

export type BoreUnit = "ft" | "yd" | "m" | "cm";

/** Bore-sight distance in yards. */
export function boreDistanceYd(value: number, unit: BoreUnit): number {
  if (unit === "ft") return value / 3;
  if (unit === "m") return value / 0.9144;
  if (unit === "cm") return value / 91.44;
  return value;
}

/** Allowed bore-sight distance: 5 ft to 100 yd. */
export const BORE_MIN_YD = 5 / 3;
export const BORE_MAX_YD = 100;

export type BoreSightInput = {
  gun: Gun;
  /** Planned zero (yd). */
  zeroYd: number;
  /** Bore-sight distance (yd). */
  distYd: number;
  /** Active load, when one is picked and allowed; without it the offset is pure sight-height / zero geometry. */
  load: Load | null;
  tempF: number;
  altFt: number;
  pressureInHg: number;
  humidity: number;
  customMv: number | null;
};

export type BoreSightResult = {
  /** How far above the bore mark the crosshair goes (in). Positive = above. */
  offsetIn: number;
  /** True when the trajectory of the active load was used. */
  fromTrajectory: boolean;
};

/**
 * Crosshair-over-bore offset at a short bore-sight distance.
 * With a load: the bullet path from the solver is below the line of sight by -n there, and the bore line sits on the
 * bullet path (the laser is in the bore), so the offset is -n, which includes sight height, zero angle, and the tiny drop.
 * Without a load: straight-line geometry, sight height x (1 - distance / zero).
 */
export function boreSightOffset(a: BoreSightInput): BoreSightResult | null {
  const { gun } = a;
  if (!(a.distYd > 0) || !(a.zeroYd > 0) || !(gun.sh > 0)) return null;
  if (a.load) {
    const rho = densityRatio(a.tempF, a.altFt, a.humidity, a.pressureInHg);
    const sos = speedOfSound(a.tempF);
    const em = effectiveMv(gun, a.load, a.tempF, a.customMv);
    const g7 = a.load.drag === "G7";
    const bc = g7 ? a.load.g7 : a.load.g1;
    if (bc > 0 && em.mv > 0) {
      const sol = solveTrajectory(em.mv, bc, g7, rho, sos, a.zeroYd, gun.sh, Math.max(300, a.zeroYd));
      const n = atDist(sol.traj, a.distYd * 3).n;
      return { offsetIn: -n * 12, fromTrajectory: true };
    }
  }
  return { offsetIn: gun.sh * (1 - a.distYd / a.zeroYd), fromTrajectory: false };
}
