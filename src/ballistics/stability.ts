import { GUNS, canonicalCaliber, type Gun, type Load } from "./catalog";
import { densityRatio, HUMIDITY_PERCENT, STANDARD_PRESSURE_INHG } from "./solver";

/**
 * Gyroscopic stability (Miller twist rule) with Miller's velocity correction and an air-density correction.
 * Bullet length is not in the catalog, so it is estimated on the long side from weight, diameter, and bullet type
 * (a longer bullet gives a lower, more cautious stability number). The result only ever adds a caution: it never
 * blocks a pair and never hides DOPE.
 */

export const SG_CAUTION = 1.3;
export const SG_STRONG = 1.0;

/** All-copper (monolithic) bullets are longer for their weight than lead-core bullets. */
const MONO = /\b(T?TSX|LRX|CX|TAC-TX|XFB|XPB|MonoFlex|E-Tip|GMX|Hammer|Triple-Shock|Trophy Copper|Copper (Impact|Extreme|HP|Solid)|Core-Lokt Copper|All-Copper)\b/i;
/** A polymer tip adds length with little weight. */
const TIP = /\b(V-MAX|ELD|SST|FTX|NTX|Tipped|Ballistic (Tip|Silvertip)|AccuBond|Terminal Ascent|TTSX|LRX|Scirocco|Extreme Point|Deer Season|E-Tip|GMX|A-Tip|Varmint Tip|Hybrid)\b/i;

export function isMonolithic(name: string): boolean {
  return MONO.test(name);
}

/** Round-nose, flat-nose, and most rimfire and handgun bullets have a short, blunt nose. */
const BLUNT = /\b(RN|LRN|FN|FP|CPHP|JHP|JSP|SP|Flat|Round|Wadcutter|SWC|CPRN|Sub-X|Solid|XTP|JHP|HP Copper Plated|Mini-Mag|Velocitor|Stinger|Maxi-Mag|AutoMatch|Gold Medal Target|Champion|Game-Shok|Standard Velocity|Hydra-Shok|HST|Gold Dot|LeverEvolution|MonoFlex|Power-Point|InterLock FP|DGS|DGX|Bonded Soft Point|Core-Lokt JSP|Core-Lokt Soft Point|Core-Lokt RN)\b/i;

/** Unjacketed lead and plated rimfire bullets are a little denser than jacketed lead-core bullets. */
const BARE_LEAD = /\b(LRN|CPRN|CPHP|Copper Plated|Mini-Mag|Velocitor|Stinger|Standard Velocity|AutoMatch|Gold Medal Target|Cast|Lead)\b/i;

/**
 * Estimated metal length of the bullet (in), polymer tip not counted (Miller's rule is for the metal body; a light
 * plastic tip adds little to the tipping force). The estimate is a nose (ogive) plus a straight body holding the rest
 * of the weight: copper 8.9 g/cc, jacketed lead-core 10.9 g/cc, bare or plated lead 11.2 g/cc. Pointed bullets get a
 * 2-caliber nose, blunt ones a 1.2-caliber nose.
 */
export function estimateBulletLengthIn(wtGr: number, diaIn: number, name: string): number {
  if (!(wtGr > 0) || !(diaIn > 0)) return 0;
  const mono = isMonolithic(name);
  const gcc = mono ? 8.9 : BARE_LEAD.test(name) ? 11.2 : 10.9;
  const volumeCal = wtGr / (gcc * 252.9 * diaIn * diaIn * diaIn);
  const equivalentCylinder = (volumeCal * 4) / Math.PI;
  const blunt = BLUNT.test(name) && !TIP.test(name);
  const nose = blunt ? 1.2 : 2.0;
  const noseFill = blunt ? 0.6 : 0.45;
  const body = Math.max(0.3, equivalentCylinder - nose * noseFill);
  return (nose + body) * diaIn;
}

/** Miller stability factor at standard air (59°F, 29.92 inHg) and 2,800 fps. */
export function millerSg(wtGr: number, diaIn: number, lengthIn: number, twistIn: number): number {
  if (!(wtGr > 0) || !(diaIn > 0) || !(lengthIn > 0) || !(twistIn > 0)) return Infinity;
  const t = twistIn / diaIn;
  const l = lengthIn / diaIn;
  return (30 * wtGr) / (t * t * diaIn * diaIn * diaIn * l * (1 + l * l));
}

export type Stability = { sg: number; lengthIn: number; estimated: true; level: "ok" | "marginal" | "low" };

export type StabilityConditions = { tempF: number; altFt: number; pressureInHg: number; rh?: number };

export const STANDARD_CONDITIONS: StabilityConditions = { tempF: 59, altFt: 0, pressureInHg: STANDARD_PRESSURE_INHG, rh: HUMIDITY_PERCENT };

/** Stability for this firearm and load at this speed and air. Null when the twist or bullet diameter is unknown. */
export function stabilityFor(gun: Gun, load: Load, velocityFps: number, cond: StabilityConditions = STANDARD_CONDITIONS): Stability | null {
  const dia = load.dia ?? 0;
  if (!(gun.twist > 0) || !(dia > 0) || !(load.wt > 0) || !(velocityFps > 0)) return null;
  const lengthIn = estimateBulletLengthIn(load.wt, dia, load.name);
  const base = millerSg(load.wt, dia, lengthIn, gun.twist);
  const rho = densityRatio(cond.tempF, cond.altFt, cond.rh ?? HUMIDITY_PERCENT, cond.pressureInHg);
  const sg = (base * Math.cbrt(velocityFps / 2800)) / (rho > 0 ? rho : 1);
  if (!Number.isFinite(sg)) return null;
  return { sg, lengthIn, estimated: true, level: sg < SG_STRONG ? "low" : sg < SG_CAUTION ? "marginal" : "ok" };
}

/** Slowest twist (in) among the built-in factory firearms of this caliber, or 0 when none are listed. */
export function factoryTwistFor(cal: string): number {
  const c = canonicalCaliber(cal);
  let slowest = 0;
  for (const g of GUNS) if (canonicalCaliber(g.cal) === c && g.twist > slowest) slowest = g.twist;
  return slowest;
}

/**
 * Whether the check applies. Factory ammunition in a barrel with a factory twist for its caliber is made to stabilize
 * there, and the length estimate is too rough to second-guess the maker, so that pair is not flagged. Custom loads,
 * and any firearm with a slower twist than the factory rifles of its caliber, are checked.
 */
export function stabilityApplies(gun: Gun, load: Load): boolean {
  if (load.custom) return true;
  const factory = factoryTwistFor(gun.cal);
  return !(factory > 0 && gun.twist <= factory + 1e-9);
}

/** Caution text for the banner, or null when stability looks fine or the check does not apply. */
export function stabilityCaution(gun: Gun, load: Load, velocityFps: number, cond: StabilityConditions = STANDARD_CONDITIONS): string | null {
  if (!stabilityApplies(gun, load)) return null;
  const s = stabilityFor(gun, load, velocityFps, cond);
  if (!s || s.level === "ok") return null;
  const sg = s.sg.toFixed(2);
  const twist = "1:" + String(Math.round(gun.twist * 100) / 100);
  if (s.level === "low") {
    return "Twist may be too slow: this bullet may not stabilize in a " + twist + " twist (stability " + sg + ", bullet length estimated). It may tumble or key-hole and lose accuracy and penetration. Check on paper before hunting.";
  }
  return "Marginal twist: stability is " + sg + " in a " + twist + " twist (bullet length estimated). Accuracy may suffer, more so in cold or dense air. Check your group on paper.";
}
