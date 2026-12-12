import type { Gun, Load } from "./catalog";
import { DRAG } from "./drag";

export type Sample = { s: number; n: number; v: number; t: number };

export const STANDARD_PRESSURE_INHG = 29.92;
export const HUMIDITY_PERCENT = 50;

/** hPa (millibar) → inches of mercury. 1013.25 hPa = 29.92 inHg. */
export function hPaToInHg(hPa: number): number {
  return hPa * 0.029529983071445;
}

/** Meters → feet. */
export function metersToFeet(meters: number): number {
  return meters * 3.280839895013123;
}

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
  const c = ((tempF - 32) * 5) / 9;
  const pv = 0.18034 * Math.exp((17.27 * c) / (c + 237.3));
  return ((p - 0.3783 * (rh / 100) * pv) / 29.92) * (518.67 / (tempF + 459.67));
}

export function speedOfSound(tempF: number): number {
  return 49.022 * Math.sqrt(tempF + 459.67);
}

// Distance-stepped Heun integration in the line-of-sight frame.
// inclineDeg is positive uphill. Zero uses level gravity; the fired path uses g·cos(incline) perpendicular to the line of sight and g·sin(incline) along it.
export function integrate(mv: number, bc: number, rho: number, sos: number, theta: number, shIn: number, sMax: number, steps: number, g7: boolean, inclineDeg = 0): Sample[] {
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
  const out: Sample[] = [{ s: 0, n, v: mv, t: 0 }];
  for (let i = 0; i < steps; i++) {
    const v0 = Math.hypot(vs, vn);
    const cd0 = cdAt(v0 / sos, g7);
    const aS = (-k * cd0 * v0 * vs - gAlong) / vs;
    const aN = (-k * cd0 * v0 * vn - gPerp) / vs;
    const vsp = vs + h * aS;
    const vnp = vn + h * aN;
    const vp = Math.hypot(vsp, vnp);
    const cdp = cdAt(vp / sos, g7);
    const bS = (-k * cdp * vp * vsp - gAlong) / vsp;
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

export function atDist(tr: Sample[], s: number): Sample {
  const h = tr[1].s - tr[0].s;
  let i = Math.floor(s / h);
  if (i >= tr.length - 1) i = tr.length - 2;
  if (i < 0) i = 0;
  const a = tr[i];
  const b = tr[i + 1];
  const f = (s - a.s) / h;
  return { s, n: a.n + (b.n - a.n) * f, v: a.v + (b.v - a.v) * f, t: a.t + (b.t - a.t) * f };
}

export type Solution = { mv: number; bc: number; g7: boolean; traj: Sample[]; theta: number };

export function solveTrajectory(mv: number, bc: number, g7: boolean, rho: number, sos: number, zeroYd: number, shIn: number, maxYd: number, inclineDeg = 0): Solution {
  const zf = zeroYd * 3;
  const p1 = integrate(mv, bc, rho, sos, 0, shIn, zf, 100, g7, 0);
  let theta = Math.atan(-p1[p1.length - 1].n / zf);
  const p2 = integrate(mv, bc, rho, sos, theta, shIn, zf, 100, g7, 0);
  theta = theta - p2[p2.length - 1].n / zf;
  const far = Math.max(maxYd, zeroYd, 300);
  const steps = Math.max(300, Math.ceil(far / 2));
  const traj = integrate(mv, bc, rho, sos, theta, shIn, far * 3 + 3, steps, g7, inclineDeg);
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

export function muzzleEnergy(weightGr: number, velocityFps: number): number {
  return (weightGr * velocityFps * velocityFps) / 450240;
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
};

export type CardSolution = {
  rho: number;
  sos: number;
  em: { mv: number; source: string };
  bc: number;
  g7: boolean;
  sol: Solution;
};

/** The displayed card integrates at least to 500 yd, level-zeroed, then fired at the incline. */
export function solveCard(input: CardInput): CardSolution {
  const rho = densityRatio(input.tempF, input.altFt, input.humidity ?? HUMIDITY_PERCENT, input.pressureInHg);
  const sos = speedOfSound(input.tempF);
  const em = effectiveMv(input.gun, input.load, input.tempF, input.customMv);
  const g7 = input.load.drag === "G7";
  const bc = g7 ? input.load.g7 : input.load.g1;
  const sol = solveTrajectory(em.mv, bc, g7, rho, sos, input.zeroYd, input.gun.sh, Math.max(input.maxYd, 500), input.inclineDeg ?? 0);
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
};

export function angularFactor(unit: "MOA" | "MIL"): number {
  return unit === "MOA" ? (60 * 180) / Math.PI : 1000;
}

export function dopeRows(input: CardInput, card: CardSolution): DopeRow[] {
  const cross = input.windMph * Math.sin((input.windDirDeg * Math.PI) / 180);
  const ang = angularFactor(input.unit);
  const rows: DopeRow[] = [];
  for (let r = 25; r <= input.maxYd; r += 25) {
    const p = atDist(card.sol.traj, r * 3);
    const dropIn = p.n * 12;
    const distIn = r * 36;
    const elev = Math.atan(-p.n / (r * 3)) * ang;
    const lag = p.t - (r * 3) / card.em.mv;
    const driftIn = cross * 1.46667 * lag * 12;
    const windHold = Math.atan(driftIn / distIn) * ang;
    const energy = muzzleEnergy(input.load.wt, p.v);
    rows.push({ yards: r, velocity: p.v, energy, dropIn, elev, driftIn, windHold, time: p.t });
  }
  return rows;
}

export type ChartPoint = { yards: number; dropIn: number; label: string };

export function trajectorySeries(card: CardSolution, maxYd: number): { points: ChartPoint[]; floor: number; ceiling: number } {
  const chartStep = maxYd > 300 ? 10 : 5;
  const labelEvery = maxYd / 5;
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

// Max point-blank range for a vital zone: find the far zero whose trajectory peak equals +vital/2,
// then the distance past the far zero where the path falls to -vital/2.
export function computeMpbr(gun: Gun, load: Load, tempF: number, altFt: number, vital: number, pressureInHg = STANDARD_PRESSURE_INHG): number {
  const rho = densityRatio(tempF, altFt, HUMIDITY_PERCENT, pressureInHg);
  const sos = speedOfSound(tempF);
  const em = effectiveMv(gun, load, tempF);
  const g7 = load.drag === "G7";
  const bc = g7 ? load.g7 : load.g1;
  const halfFt = vital / 2 / 12;
  const peakOf = (zeroYd: number): { peak: number; traj: Sample[] } => {
    const sol = solveTrajectory(em.mv, bc, g7, rho, sos, zeroYd, gun.sh, 600);
    let peak = -Infinity;
    for (const p of sol.traj) if (p.n > peak) peak = p.n;
    return { peak, traj: sol.traj };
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
  const traj = peakOf(lo).traj;
  let far = 0;
  let seenPeak = false;
  for (let i = 1; i < traj.length; i++) {
    if (traj[i].n >= halfFt * 0.5) seenPeak = true;
    if (seenPeak && traj[i - 1].n >= -halfFt && traj[i].n < -halfFt) {
      const f = (traj[i - 1].n + halfFt) / (traj[i - 1].n - traj[i].n);
      far = (traj[i - 1].s + f * (traj[i].s - traj[i - 1].s)) / 3;
      break;
    }
  }
  return far;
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
