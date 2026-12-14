import { CARTRIDGE_STANDARDS } from "./standards";

/** Weight window around the bullet weight when looking up SAAMI rows. */
export const SAAMI_WEIGHT_WINDOW = 0.08;

export type SaamiListed = { listedFps: number; testBarrelIn: number; cartridge: string };

/**
 * Highest SAAMI nominal velocity that applies to a bullet weight, or null when SAAMI lists no velocity.
 * Rows within +/-8% of the weight count. A weight that falls between two listed rows (for example 110 gr
 * between 100 gr and 115 gr rows) also takes the faster of the nearest lighter and nearest heavier row, so
 * factory ammunition is not flagged only because a lighter row sits just outside the window.
 */
export function saamiListed(cal: string, weightGr: number): SaamiListed | null {
  const std = CARTRIDGE_STANDARDS[cal];
  if (!std || !std.rows.length || std.testBarrelIn == null || !std.saami || !(weightGr > 0)) return null;
  const lo = weightGr * (1 - SAAMI_WEIGHT_WINDOW);
  const hi = weightGr * (1 + SAAMI_WEIGHT_WINDOW);
  let listed = 0;
  for (const [a, b, fps] of std.rows) if (b >= lo && a <= hi && fps > listed) listed = fps;
  if (!std.rows.some(([a, b]) => weightGr >= a && weightGr <= b)) {
    let lightW = -1;
    let lightFps = 0;
    let heavyW = Infinity;
    let heavyFps = 0;
    for (const [a, b, fps] of std.rows) {
      if (b < weightGr) {
        if (b > lightW) { lightW = b; lightFps = fps; } else if (b === lightW && fps > lightFps) lightFps = fps;
      } else if (a > weightGr) {
        if (a < heavyW) { heavyW = a; heavyFps = fps; } else if (a === heavyW && fps > heavyFps) heavyFps = fps;
      }
    }
    if (lightW >= 0 && heavyW < Infinity) listed = Math.max(listed, lightFps, heavyFps);
  }
  if (!(listed > 0)) return null;
  return { listedFps: listed, testBarrelIn: std.testBarrelIn, cartridge: std.saami };
}
