import { isBlockedPair, type Gun, type Load } from "./catalog";
import { isSpeedBlockedFor } from "./safety";
import { fToC } from "../units";
import { LIMITS } from "../limits";
import { DRAG } from "./drag";

export type Sample = { s: number; n: number; v: number; t: number };

export const STANDARD_PRESSURE_INHG = 29.92;
export const HUMIDITY_PERCENT = 50;

export function cdAt(mach: number, g7: boolean): number {
  const col = g7 ? 2 : 1;
  const last = DRAG.length - 1;
  if (mach <= DRAG[0][0]) return DRAG[0][col];
  if (mach >= DRAG[last][0]) return DRAG[last][col];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (DRAG[mid][0] <= mach) lo = mid;
    else hi = mid;
  }
  const a = DRAG[lo];
  const b = DRAG[hi];
  return a[col] + ((mach - a[0]) * (b[col] - a[col])) / (b[0] - a[0]);
}

/**
 * Density ratio versus ICAO sea-level standard air.
 * `pressureInHg` is sea-level barometric pressure. Station pressure is that
 * value times the standard-atmosphere lapse at `altFt`. At 29.92 inHg this
 * is the standard-atmosphere station pressure.
 */
export function densityRatio(tempF: number, altFt: number, rh: number, pressureInHg = STANDARD_PRESSURE_INHG): number {
  const p = pressureInHg * Math.pow(1 - 0.0000068756 * altFt, 5.2559);
  const c = fToC(tempF);
  const pv = 0.18034 * Math.exp((17.27 * c) / (c + 237.3));
  return ((p - 0.3783 * (rh / 100) * pv) / 29.92) * (518.67 / (tempF + 459.67));
}

/** Density altitude (ft) from the same air-density model the solver uses. */
export function densityAltitudeFt(tempF: number, altFt: number, rh: number, pressureInHg = STANDARD_PRESSURE_INHG): number {
  const sigma = densityRatio(tempF, altFt, rh, pressureInHg);
  if (!(sigma > 0)) return NaN;
  return 145442.16 * (1 - Math.pow(sigma, 0.234969));
}

export function speedOfSound(tempF: number): number {
  return 49.022 * Math.sqrt(tempF + 459.67);
}

// Distance-stepped Heun integration in the line-of-sight frame.
// inclineDeg is positive uphill. Zero uses level gravity; the fired path uses g·cos(incline) perpendicular to the line of sight and g·sin(incline) along it.
// headFps is the along-range wind (positive = headwind, negative = tailwind). Drag uses the air-relative speed;
// the returned speed v stays ground-relative, which is what a chronograph or the target sees.
export function integrate(mv: number, bc: number, rho: number, sos: number, theta: number, shIn: number, sMax: number, steps: number, g7: boolean, inclineDeg = 0, headFps = 0): Sample[] {
  const h = sMax / steps;
  const k = (0.00020855 * rho) / bc;
  const g = 32.174;
  const incline = (inclineDeg * Math.PI) / 180;
  const gPerp = g * Math.cos(incline);
  const gAlong = g * Math.sin(incline);
  let s = 0;
  let vs = mv * Math.cos(theta);
  let vn = mv * Math.sin(theta);
  let n = -shIn / 12;
  let t = 0;
  const head = Number.isFinite(headFps) ? headFps : 0;
  const out: Sample[] = [{ s: 0, n, v: mv, t: 0 }];
  for (let i = 0; i < steps; i++) {
    // Domain guard: stop if the bullet no longer moves forward along the line of sight.
    if (!(vs > 1) || !Number.isFinite(n)) break;
    const v0 = Math.hypot(vs + head, vn);
    const cd0 = cdAt(v0 / sos, g7);
    const aS = (-k * cd0 * v0 * (vs + head) - gAlong) / vs;
    const aN = (-k * cd0 * v0 * vn - gPerp) / vs;
    const vsp = vs + h * aS;
    const vnp = vn + h * aN;
    const vp = Math.hypot(vsp + head, vnp);
    const cdp = cdAt(vp / sos, g7);
    const bS = (-k * cdp * vp * (vsp + head) - gAlong) / vsp;
    const bN = (-k * cdp * vp * vnp - gPerp) / vsp;
    const vs2 = vs + (h / 2) * (aS + bS);
    const vn2 = vn + (h / 2) * (aN + bN);
    const n2 = n + (h / 2) * (vn / vs + vn2 / vs2);
    const t2 = t + (h / 2) * (1 / vs + 1 / vs2);
    s += h;
    vs = vs2;
    vn = vn2;
    n = n2;
    t = t2;
    out.push({ s, n, v: Math.hypot(vs, vn), t });
  }
  return out;
}

/**
 * Linear interpolation of a trajectory at distance s (ft). Distances outside the computed samples are clamped to
 * the first or last sample (never extrapolated). An empty or one-sample trajectory returns that sample, or zeros.
 */
export function atDist(tr: Sample[], s: number): Sample {
  if (!tr.length) return { s, n: 0, v: 0, t: 0 };
  if (tr.length < 2) return { ...tr[0], s };
  const h = tr[1].s - tr[0].s;
  if (!(h > 0) || !Number.isFinite(s)) return { ...tr[0], s };
  const x = Math.min(Math.max(s, tr[0].s), tr[tr.length - 1].s);
  let i = Math.floor((x - tr[0].s) / h);
  if (i >= tr.length - 1) i = tr.length - 2;
  if (i < 0) i = 0;
  const a = tr[i];
  const b = tr[i + 1];
  const f = (x - a.s) / h;
  return { s, n: a.n + (b.n - a.n) * f, v: a.v + (b.v - a.v) * f, t: a.t + (b.t - a.t) * f };
}

export type Solution = { mv: number; bc: number; g7: boolean; traj: Sample[]; theta: number };

/** The zero is found in calm air (that is how the firearm was sighted in); the fired path then gets the along-range wind. */
export function solveTrajectory(mv: number, bc: number, g7: boolean, rho: number, sos: number, zeroYd: number, shIn: number, maxYd: number, inclineDeg = 0, headFps = 0): Solution {
  const zf = Math.max(1, zeroYd) * 3;
  const p1 = integrate(mv, bc, rho, sos, 0, shIn, zf, 100, g7, 0);
  let theta = Math.atan(-p1[p1.length - 1].n / zf);
  // Refine the bore angle until the path crosses the line of sight at the zero (|miss| < 0.0001 in).
  for (let pass = 0; pass < 6; pass++) {
    const p = integrate(mv, bc, rho, sos, theta, shIn, zf, 100, g7, 0);
    const miss = p[p.length - 1].n;
    theta = theta - miss / zf;
    if (Math.abs(miss) < 1e-5) break;
  }
  const far = Math.max(maxYd, zeroYd, 300);
  const steps = Math.max(300, Math.ceil(far / 2));
  const traj = integrate(mv, bc, rho, sos, theta, shIn, far * 3 + 3, steps, g7, inclineDeg, headFps);
  return { mv, bc, g7, traj, theta };
}

/** Saved muzzle velocity is the speed at 59°F. Temperature still applies the load's coefficient. */
export function effectiveMv(gun: Gun, load: Load, tempF: number, customMv?: number | null): { mv: number; source: "saved" | "catalog" } {
  if (customMv != null && Number.isFinite(customMv) && customMv > 0) {
    return { mv: customMv + (tempF - 59) * load.tc, source: "saved" };
  }
  const barrelAdj = load.ref > 0 ? (gun.barrel - load.ref) * 18 : 0;
  return { mv: load.mv + barrelAdj + (tempF - 59) * load.tc, source: "catalog" };
}

/** Along-range wind in ft/s from the relative wind direction (0° = from the target = headwind, 180° = tailwind). */
export function headwindFps(windMph: number, windDirDeg: number): number {
  if (!Number.isFinite(windMph) || !Number.isFinite(windDirDeg)) return 0;
  const h = windMph * 1.46667 * Math.cos((windDirDeg * Math.PI) / 180);
  return Math.abs(h) < 1e-9 ? 0 : h;
}

export function muzzleEnergy(weightGr: number, velocityFps: number): number {
  return (weightGr * velocityFps * velocityFps) / 450240;
}

/**
 * Near zero (yards): the first distance where the bullet rises up through the line of sight on its way to the main
 * (far) zero. Sample.s is in feet and Sample.n is in feet above the line of sight (negative below it).
 * Returns null when the path never crosses before the far zero, when the crossing is within 5 yd of the far zero,
 * or when the path never rises meaningfully (more than 0.05 in) above the line of sight between the two crossings
 * (short or tangent zeros, where the bullet is still climbing or only crosses once).
 */
export function nearZeroYd(traj: Sample[], zeroYd: number): number | null {
  if (traj.length < 2 || !Number.isFinite(zeroYd) || !(zeroYd > 0)) return null;
  const farFt = zeroYd * 3;
  let cross: number | null = null;
  for (let i = 1; i < traj.length; i++) {
    const a = traj[i - 1];
    const b = traj[i];
    if (a.s >= farFt) break;
    if (a.n < 0 && b.n >= 0) {
      cross = a.s + ((b.s - a.s) * -a.n) / (b.n - a.n);
      break;
    }
  }
  if (cross == null || !(cross > 0) || cross >= farFt - 15) return null;
  let peak = -Infinity;
  for (const p of traj) {
    if (p.s <= cross) continue;
    if (p.s >= farFt) break;
    if (p.n > peak) peak = p.n;
  }
  if (!(peak * 12 > 0.05)) return null;
  return cross / 3;
}

export type CardInput = {
  gun: Gun;
  load: Load;
  tempF: number;
  altFt: number;
  pressureInHg: number;
  zeroYd: number;
  maxYd: number;
  windMph: number;
  windDirDeg: number;
  unit: "MOA" | "MIL";
  customMv?: number | null;
  inclineDeg?: number;
  humidity?: number;
  /** Table spacing in yards (10, 25, 50, or 100). */
  stepYd?: number;
  /** "horizontal": row distances are horizontal; the solve uses the longer line-of-sight distance. */
  distBasis?: DistBasis;
};

export type DistBasis = "los" | "horizontal";

/** Line-of-sight distance for a distance given on the chosen basis. */
export function losDistance(yd: number, inclineDeg: number, basis: DistBasis = "los"): number {
  if (basis !== "horizontal") return yd;
  const c = Math.cos((Math.abs(inclineDeg) * Math.PI) / 180);
  return c > 0.05 ? yd / c : yd;
}

export type CardSolution = {
  rho: number;
  sos: number;
  em: { mv: number; source: string };
  bc: number;
  g7: boolean;
  sol: Solution;
};

/** The displayed card integrates at least to 500 yd, level-zeroed, then fired at the incline. */
/** Inputs the solver can handle. The UI clamps fields; this protects direct calls. */
export function cardInputValid(input: CardInput): boolean {
  const bc = input.load.drag === "G7" ? input.load.g7 : input.load.g1;
  const ok = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  return ok(input.zeroYd) && input.zeroYd > 0 && ok(bc) && bc > 0 && ok(input.load.mv) && input.load.mv > 0 && ok(input.tempF) && input.tempF > -450 && ok(input.altFt) && input.altFt < 100000 && ok(input.pressureInHg) && input.pressureInHg > 0 && ok(input.maxYd) && input.maxYd > 0 && Math.abs(input.inclineDeg ?? 0) < 89 && (input.customMv == null || (ok(input.customMv) && input.customMv > 0));
}

export function solveCard(input: CardInput): CardSolution | null {
  // Final safety guard: a blocked gun/load pair never produces DOPE, even when called directly.
  if (isBlockedPair(input.gun, input.load) || isSpeedBlockedFor(input.gun, input.load, input.customMv ?? null)) return null;
  if (!cardInputValid(input)) return null;
  const rho = densityRatio(input.tempF, input.altFt, input.humidity ?? HUMIDITY_PERCENT, input.pressureInHg);
  const sos = speedOfSound(input.tempF);
  const em = effectiveMv(input.gun, input.load, input.tempF, input.customMv);
  const g7 = input.load.drag === "G7";
  const bc = g7 ? input.load.g7 : input.load.g1;
  const sol = solveTrajectory(em.mv, bc, g7, rho, sos, input.zeroYd, input.gun.sh, Math.max(input.maxYd, 500), input.inclineDeg ?? 0, headwindFps(input.windMph, input.windDirDeg));
  return { rho, sos, em, bc, g7, sol };
}

export type DopeRow = {
  yards: number;
  velocity: number;
  energy: number;
  dropIn: number;
  elev: number;
  driftIn: number;
  windHold: number;
  time: number;
  /** Line-of-sight distance actually solved for this row. */
  losYd: number;
};

export function angularFactor(unit: "MOA" | "MIL"): number {
  return unit === "MOA" ? (60 * 180) / Math.PI : 1000;
}

export function dopeRows(input: CardInput, card: CardSolution): DopeRow[] {
  const cross = input.windMph * Math.sin((input.windDirDeg * Math.PI) / 180);
  const ang = angularFactor(input.unit);
  const rows: DopeRow[] = [];
  const step = [10, 25, 50, 100].includes(input.stepYd ?? 25) ? (input.stepYd ?? 25) : 25;
  for (let label = step; label <= input.maxYd + 1e-9; label += step) {
    const r = losDistance(label, input.inclineDeg ?? 0, input.distBasis);
    const p = atDist(card.sol.traj, r * 3);
    const dropIn = p.n * 12;
    const distIn = r * 36;
    const elev = Math.atan(-p.n / (r * 3)) * ang;
    const lag = p.t - (r * 3) / card.em.mv;
    const driftIn = cross * 1.46667 * lag * 12;
    const windHold = Math.atan(driftIn / distIn) * ang;
    const energy = muzzleEnergy(input.load.wt, p.v);
    rows.push({ yards: label, velocity: p.v, energy, dropIn, elev, driftIn, windHold, time: p.t, losYd: r });
  }
  return rows;
}

/** A round label spacing (a multiple of the chart step) giving about 4–6 labels for any range. */
export function chartLabelStep(maxYd: number): number {
  const candidates = maxYd > 300 ? [50, 100, 200, 250, 500] : [25, 50, 100];
  return candidates.find((c) => maxYd / c <= 6) ?? candidates[candidates.length - 1];
}

export type ChartPoint = { yards: number; dropIn: number; label: string };

export function trajectorySeries(card: CardSolution, maxYd: number): { points: ChartPoint[]; floor: number; ceiling: number } {
  const chartStep = maxYd > 300 ? 10 : 5;
  const labelEvery = chartLabelStep(maxYd);
  const points: ChartPoint[] = [];
  for (let r = 0; r <= maxYd; r += chartStep) {
    const p = atDist(card.sol.traj, r * 3);
    points.push({
      yards: r,
      dropIn: Math.round(p.n * 12 * 100) / 100,
      label: r % labelEvery === 0 ? String(r) : "",
    });
  }
  const vals = points.map((c) => c.dropIn);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const floor = Math.floor(lo - Math.max(1, (hi - lo) * 0.05));
  const ceiling = Math.ceil(hi + Math.max(0.5, (hi - lo) * 0.08));
  return { points, floor, ceiling };
}

export type MpbrResult = { farYd: number; nearYd: number; bestZeroYd: number; nearZeroYd: number; peakYd: number; peakIn: number };

// Max point-blank range for a vital zone: find the far zero whose trajectory peak equals +vital/2,
// then the distance past the far zero where the path falls to -vital/2.
export function computeMpbrDetail(gun: Gun, load: Load, tempF: number, altFt: number, vital: number, pressureInHg = STANDARD_PRESSURE_INHG, customMv?: number | null, rh = HUMIDITY_PERCENT, headFps = 0): MpbrResult | null {
  if (isBlockedPair(gun, load) || isSpeedBlockedFor(gun, load, customMv ?? null)) return null;
  // Same input checks as solveCard: bad numbers give no result rather than a wrong one.
  const g7 = load.drag === "G7";
  const bc = g7 ? load.g7 : load.g1;
  const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (!(fin(vital) && vital > 0 && fin(bc) && bc > 0 && fin(load.mv) && load.mv > 0 && fin(tempF) && tempF > -450 && fin(altFt) && altFt < 100000 && fin(pressureInHg) && pressureInHg > 0 && fin(rh) && fin(gun.sh) && fin(gun.zero) && (customMv == null || (fin(customMv) && customMv > 0)))) return null;
  const rho = densityRatio(tempF, altFt, rh, pressureInHg);
  const sos = speedOfSound(tempF);
  const em = effectiveMv(gun, load, tempF, customMv);
  const halfFt = vital / 2 / 12;
  const peakOf = (zeroYd: number): { peak: number; peakS: number; traj: Sample[] } => {
    const sol = solveTrajectory(em.mv, bc, g7, rho, sos, zeroYd, gun.sh, 1000, 0, headFps);
    let peak = -Infinity;
    let peakS = 0;
    for (const p of sol.traj) if (p.n > peak) { peak = p.n; peakS = p.s; }
    return { peak, peakS, traj: sol.traj };
  };
  let lo = 10;
  let hi = 600;
  if (peakOf(hi).peak < halfFt) lo = hi;
  else {
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (peakOf(mid).peak > halfFt) hi = mid;
      else lo = mid;
    }
  }
  const best = peakOf(lo);
  const traj = best.traj;
  let far = 0;
  let near = 0;
  let nearZero = 0;
  let seenPeak = false;
  for (let i = 1; i < traj.length; i++) {
    const a = traj[i - 1];
    const b = traj[i];
    if (near === 0 && a.n < -halfFt && b.n >= -halfFt) near = (a.s + ((-halfFt - a.n) / (b.n - a.n)) * (b.s - a.s)) / 3;
    if (nearZero === 0 && a.n < 0 && b.n >= 0) nearZero = (a.s + (-a.n / (b.n - a.n)) * (b.s - a.s)) / 3;
    // The far end is only looked for after the path's highest point, so a wide vital zone or a slow load
    // (a low arc) is not skipped.
    if (b.s >= best.peakS) seenPeak = true;
    if (seenPeak && a.n >= -halfFt && b.n < -halfFt) {
      const f = (a.n + halfFt) / (a.n - b.n);
      far = (a.s + f * (b.s - a.s)) / 3;
      break;
    }
  }
  // Never left the vital zone within the computed range: report the end of that range, not 0.
  if (far === 0 && traj.length > 1 && traj[traj.length - 1].n >= -halfFt) far = traj[traj.length - 1].s / 3;
  return { farYd: far, nearYd: near, bestZeroYd: lo, nearZeroYd: nearZero, peakYd: best.peakS / 3, peakIn: best.peak * 12 };
}

/** How far the trajectory is computed for the point-blank range at the user's zero. */
export const POINT_BLANK_MAX_YD = 1500;

export type PointBlank = {
  /** The user's zero (yd) the range is based on. */
  zeroYd: number;
  /** Half the vital zone (in): the bullet stays within this much above or below the aim point. */
  halfIn: number;
  /** Hold dead-on from nearYd to farYd (line of sight, yd). nearYd is 0 when the bullet is inside the zone from the muzzle. */
  nearYd: number;
  farYd: number;
  /** Which way the bullet leaves the zone at farYd: "high" (rises above it), "low" (drops below it), or "none" (still inside at the end of the computed range). */
  exit: "high" | "low" | "none";
  /** true when the bullet is still inside the zone at POINT_BLANK_MAX_YD: the range is "beyond" farYd. */
  capped: boolean;
  /** Highest point of the path above the line of sight inside the range (in), and where (yd). */
  peakIn: number;
  peakYd: number;
  /**
   * When the bullet rises above the zone (exit "high") and comes back into it: the stretch it is too high
   * (highFromYd..highToYd, up to highPeakIn), and where it finally drops below the zone (backInToYd; capped if never).
   */
  rejoin?: { highFromYd: number; highToYd: number; highPeakIn: number; backInToYd: number; capped: boolean };
};

/**
 * Point-blank range at the user's own zero (no re-zero suggestion): the distances where the bullet stays within half the
 * vital zone above or below the line of sight, starting from the muzzle side. Level shot. null for a blocked pair or bad
 * input, or when the bullet is never inside the zone.
 */
export function pointBlankAtZero(gun: Gun, load: Load, tempF: number, altFt: number, vital: number, zeroYd: number, pressureInHg = STANDARD_PRESSURE_INHG, customMv?: number | null, rh = HUMIDITY_PERCENT, headFps = 0): PointBlank | null {
  if (isBlockedPair(gun, load) || isSpeedBlockedFor(gun, load, customMv ?? null)) return null;
  const g7 = load.drag === "G7";
  const bc = g7 ? load.g7 : load.g1;
  const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (!(fin(vital) && vital > 0 && fin(zeroYd) && zeroYd > 0 && fin(bc) && bc > 0 && fin(load.mv) && load.mv > 0 && fin(tempF) && tempF > -450 && fin(altFt) && altFt < 100000 && fin(pressureInHg) && pressureInHg > 0 && fin(rh) && fin(gun.sh) && (customMv == null || (fin(customMv) && customMv > 0)))) return null;
  const rho = densityRatio(tempF, altFt, rh, pressureInHg);
  const sos = speedOfSound(tempF);
  const em = effectiveMv(gun, load, tempF, customMv);
  const half = vital / 2 / 12;
  const traj = solveTrajectory(em.mv, bc, g7, rho, sos, zeroYd, gun.sh, POINT_BLANK_MAX_YD, 0, headFps).traj;
  if (traj.length < 2) return null;
  const inside = (n: number) => Math.abs(n) <= half + 1e-9;
  const cross = (a: Sample, b: Sample, level: number) => (a.s + ((level - a.n) / (b.n - a.n)) * (b.s - a.s)) / 3;
  let start = traj.findIndex((p) => inside(p.n));
  if (start < 0) return null;
  const near = start === 0 ? 0 : cross(traj[start - 1], traj[start], traj[start - 1].n > half ? half : -half);
  let far = traj[traj.length - 1].s / 3;
  let exit: PointBlank["exit"] = "none";
  let peak = -Infinity;
  let peakS = 0;
  for (let i = start; i < traj.length; i++) {
    const p = traj[i];
    if (!inside(p.n)) {
      exit = p.n > half ? "high" : "low";
      far = cross(traj[i - 1], p, exit === "high" ? half : -half);
      break;
    }
    if (p.n > peak) { peak = p.n; peakS = p.s; }
  }
  const capped = exit === "none" && far >= POINT_BLANK_MAX_YD - 1;
  let rejoin: PointBlank["rejoin"];
  if (exit === "high") {
    let i = traj.findIndex((p) => p.s / 3 > far);
    let highPeak = -Infinity;
    for (; i > 0 && i < traj.length && traj[i].n > half; i++) highPeak = Math.max(highPeak, traj[i].n);
    if (i > 0 && i < traj.length) {
      const highTo = cross(traj[i - 1], traj[i], half);
      let backIn = traj[traj.length - 1].s / 3;
      let stillIn = true;
      for (; i < traj.length; i++) {
        if (traj[i].n < -half) { backIn = cross(traj[i - 1], traj[i], -half); stillIn = false; break; }
      }
      rejoin = { highFromYd: far, highToYd: highTo, highPeakIn: highPeak * 12, backInToYd: backIn, capped: stillIn && backIn >= POINT_BLANK_MAX_YD - 1 };
    }
  }
  return { zeroYd, halfIn: vital / 2, nearYd: near, farYd: far, exit, capped, peakIn: peak * 12, peakYd: peakS / 3, ...(rejoin ? { rejoin } : {}) };
}

export function computeMpbr(gun: Gun, load: Load, tempF: number, altFt: number, vital: number, pressureInHg = STANDARD_PRESSURE_INHG, customMv?: number | null, rh = HUMIDITY_PERCENT, headFps = 0): number {
  return computeMpbrDetail(gun, load, tempF, altFt, vital, pressureInHg, customMv, rh, headFps)?.farYd ?? 0;
}

/** Farthest distance (yd, line of sight) where the bullet is still at or above minExp fps. Infinity if never below within the trajectory. */
export function expansionLimitYd(traj: Sample[], minExp: number): number {
  if (!(minExp > 0)) return Infinity;
  for (let i = 1; i < traj.length; i++) {
    if (traj[i].v < minExp) {
      const a = traj[i - 1];
      const b = traj[i];
      if (a.v < minExp) return a.s / 3;
      const f = (a.v - minExp) / (a.v - b.v);
      return (a.s + f * (b.s - a.s)) / 3;
    }
  }
  return Infinity;
}

/**
 * Last whole yard (line of sight) where the bullet is still at or above minExp fps: the last yard the Hold
 * expansion note still calls "within". Infinity if the bullet never drops below minExp within the trajectory.
 */
export function expansionLimitWholeYd(traj: Sample[], minExp: number): number {
  const limit = expansionLimitYd(traj, minExp);
  if (!Number.isFinite(limit)) return limit;
  let yd = Math.max(0, Math.floor(limit + 1e-9));
  // Guard against interpolation rounding right at a whole yard.
  while (yd > 0 && atDist(traj, yd * 3).v < minExp) yd--;
  while (atDist(traj, (yd + 1) * 3).v >= minExp && yd + 1 <= limit + 1) yd++;
  return yd;
}

export type TruingInput = {
  gun: Gun;
  load: Load;
  tempF: number;
  altFt: number;
  pressureInHg: number;
  humidity: number;
  zeroYd: number;
  rangeYd: number;
  /** Observed come-up at rangeYd, in unit (positive = dial up / hold over). */
  observed: number;
  /** Shot angle of the observed shot (degrees, + uphill). */
  inclineDeg?: number;
  /** Whether rangeYd is line of sight or horizontal. */
  distBasis?: DistBasis;
  unit: "MOA" | "MIL";
  customMv?: number | null;
  /** Along-range wind on the day of the truing shot (ft/s, + headwind), so the wind isn't baked into the trued speed. */
  headFps?: number;
};

/** Elevation (in unit) needed at rangeYd for a given muzzle velocity (actual, at temperature). */
function elevAt(mv: number, t: TruingInput): number {
  const rho = densityRatio(t.tempF, t.altFt, t.humidity, t.pressureInHg);
  const sos = speedOfSound(t.tempF);
  const g7 = t.load.drag === "G7";
  const bc = g7 ? t.load.g7 : t.load.g1;
  const los = losDistance(t.rangeYd, t.inclineDeg ?? 0, t.distBasis);
  const sol = solveTrajectory(mv, bc, g7, rho, sos, t.zeroYd, t.gun.sh, Math.max(Math.ceil(los), 300), t.inclineDeg ?? 0, t.headFps ?? 0);
  const p = atDist(sol.traj, los * 3);
  return Math.atan(-p.n / (los * 3)) * angularFactor(t.unit);
}

/**
 * Truing: finds the muzzle velocity that reproduces the observed come-up at a known distance.
 * Returns the trued velocity as a 59°F value (same convention as saved chrono speeds), or null if no
 * velocity between 40% and 160% of the current one fits.
 */
export function trueMuzzleVelocity(t: TruingInput): { mv59: number; beforeMv59: number; beforeElev: number } | null {
  if (isBlockedPair(t.gun, t.load) || isSpeedBlockedFor(t.gun, t.load, t.customMv ?? null)) return null;
  if (!(t.rangeYd > t.zeroYd) || !Number.isFinite(t.observed) || !(Math.abs(t.inclineDeg ?? 0) < 89)) return null;
  const now = effectiveMv(t.gun, t.load, t.tempF, t.customMv).mv;
  const tempAdj = (t.tempF - 59) * t.load.tc;
  // Search only speeds the app accepts once stored as a 59°F value.
  const [minFps, maxFps] = LIMITS.muzzleFps;
  let lo = Math.max(minFps + tempAdj, now * 0.4);
  let hi = Math.min(maxFps + tempAdj, now * 1.6);
  if (!(hi > lo)) return null;
  const fLo = elevAt(lo, t) - t.observed;
  const fHi = elevAt(hi, t) - t.observed;
  if (!(fLo >= 0 && fHi <= 0)) return null;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (elevAt(mid, t) - t.observed > 0) lo = mid;
    else hi = mid;
  }
  const mv = (lo + hi) / 2;
  return { mv59: mv - tempAdj, beforeMv59: now - tempAdj, beforeElev: elevAt(now, t) };
}

/** Degrees clockwise from the line of fire to the direction the wind comes from. 90° is from the shooter's right. */
export function relativeWindFrom(shootingDeg: number, windFromDeg: number): number {
  const d = (windFromDeg - shootingDeg) % 360;
  return (d + 360) % 360;
}

export type DriftWay = "Right-to-Left" | "Left-to-Right" | "Head/tail";

/** Positive crosswind (wind from the right) pushes the bullet left. */
export function driftWay(relativeFromDeg: number): DriftWay {
  const s = Math.sin((relativeFromDeg * Math.PI) / 180);
  if (Math.abs(s) < 1e-9) return "Head/tail";
  return s > 0 ? "Right-to-Left" : "Left-to-Right";
}

export function clockToDeg(hour: number): number {
  const h = ((Math.round(hour) % 12) + 12) % 12;
  return h * 30;
}

/** Positive vertical offset is impact low (dial up). Positive horizontal offset is impact right (dial left). */
export function sightInClicks(offsetIn: number, rangeYd: number, click: number, unit: "MOA" | "MIL"): number {
  if (!(rangeYd > 0) || !(click > 0) || !Number.isFinite(offsetIn)) return NaN;
  const angle = Math.atan(offsetIn / (rangeYd * 36)) * angularFactor(unit);
  return angle / click;
}

export type HitSide = "high" | "low" | "right" | "left";

/** Clicks to correct a group that hit high, low, right, or left of the aim point. */
export function sightCorrection(where: HitSide, inches: number, rangeYd: number, click: number, unit: "MOA" | "MIL"): { clicks: number; dial: "Up" | "Down" | "Left" | "Right" } {
  const clicks = Math.abs(sightInClicks(Math.abs(inches), rangeYd, click, unit));
  const dial = where === "high" ? "Down" : where === "low" ? "Up" : where === "right" ? "Left" : "Right";
  return { clicks, dial };
}

export function turretClicks(hold: number, click: number): number {
  if (!(click > 0) || !Number.isFinite(hold)) return NaN;
  return hold / click;
}

export function fmt(x: number, d: number): string {
  if (!isFinite(x)) return "—";
  const v = Math.abs(x) < 0.5 * Math.pow(10, -d) ? 0 : x;
  return v.toFixed(d);
}

export function num(s: string, fallback: number, lo: number, hi: number): number {
  const v = parseFloat(s);
  if (!isFinite(v)) return fallback;
  return Math.min(hi, Math.max(lo, v));
}
