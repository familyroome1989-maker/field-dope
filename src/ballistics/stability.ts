import { LOADS, GUNS, canonicalCaliber, type Gun, type Load } from "./catalog";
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

/**
 * Bullet diameter for a caliber written by the user for a custom load, from the SAAMI / CIP nominal bullet
 * diameter. Only cartridges whose diameter is unambiguous are listed; anything else stays unknown.
 */
const KNOWN_DIAMETERS: Record<string, number> = {
  "17hmr": 0.172, "17hornet": 0.172, "17wsm": 0.172,
  "204ruger": 0.204,
  "22lr": 0.223, "22longrifle": 0.223, "22wmr": 0.224, "22magnum": 0.224, "22hornet": 0.224, "218bee": 0.224,
  "22-250": 0.224, "22250": 0.224, "222": 0.224, "222rem": 0.224, "223": 0.224, "223rem": 0.224, "556": 0.224, "556nato": 0.224,
  "224valkyrie": 0.224, "220swift": 0.224, "221fireball": 0.224, "2250": 0.224,
  "6mm": 0.243, "6mmrem": 0.243, "6mmcreedmoor": 0.243, "6mmbr": 0.243, "6mmbrnorma": 0.243, "6mmarc": 0.243, "6x47lapua": 0.243, "243": 0.243, "243win": 0.243, "240weatherby": 0.243,
  "257roberts": 0.257, "25-06": 0.257, "2506": 0.257, "2506rem": 0.257, "25wssm": 0.257, "257weatherby": 0.257, "257weatherbymagnum": 0.257,
  "65mm": 0.264, "65creedmoor": 0.264, "65prc": 0.264, "65grendel": 0.264, "65x55": 0.264, "65x55swedish": 0.264, "65x55se": 0.264, "65-284": 0.264, "65284": 0.264, "260": 0.264, "260rem": 0.264, "264winmag": 0.264, "264wm": 0.264,
  "68spc": 0.277, "68remspec": 0.277, "68remspc": 0.277, "270": 0.277, "270win": 0.277, "270wsm": 0.277, "270weatherby": 0.277, "270weatherbymag": 0.277, "270weatherbymagnum": 0.277,
  "7mm": 0.284, "7mm08": 0.284, "7-08": 0.284, "7mmremmag": 0.284, "7mmprc": 0.284, "7mmwsm": 0.284, "7mmweatherby": 0.284, "7stwm": 0.284, "7x57": 0.284, "7x64": 0.284, "280": 0.284, "280rem": 0.284, "280ai": 0.284, "280ackley": 0.284, "280ackleyimproved": 0.284, "28nosler": 0.284, "7mmbackcountry": 0.284,
  "30": 0.308, "308": 0.308, "308win": 0.308, "3006": 0.308, "3006sprg": 0.308, "3006springfield": 0.308, "3030": 0.308, "3030win": 0.308, "300wm": 0.308, "300winmag": 0.308, "300winchestermagnum": 0.308,
  "300wsm": 0.308, "300prc": 0.308, "300savage": 0.308, "300blk": 0.308, "300blackout": 0.308, "300weatherby": 0.308, "300weatherbymagnum": 0.308, "762x51": 0.308, "762nato": 0.308, "30nosler": 0.308, "300rum": 0.308, "300remingtonultramagnum": 0.308, "300remultramag": 0.308, "300wby": 0.308,
  "762x39": 0.310, "762x39soviet": 0.310,
  "303": 0.311, "303british": 0.311,
  "338": 0.338, "338winmag": 0.338, "338lapua": 0.338, "338lapuamag": 0.338, "338lapuamagnum": 0.338, "338lm": 0.338, "338federal": 0.338, "338rum": 0.338, "338norma": 0.338, "338weathery": 0.338, "338weatherby": 0.338, "338weatherbymagnum": 0.338,
  "9mm": 0.355, "9mmluger": 0.355, "350legend": 0.355, "357mag": 0.357, "357magnum": 0.357, "357sig": 0.355, "38special": 0.357,
  "35rem": 0.358, "35remington": 0.358, "35whelen": 0.358, "358win": 0.358, "360buckhammer": 0.358,
  "93x62": 0.366, "6.5x47lapua": 0.264, "762x54r": 0.311,
  "375hh": 0.375, "375h&h": 0.375, "375h&hmag": 0.375, "375holland&holland": 0.375, "375ruger": 0.375,
  "10mmauto": 0.400, "10mm": 0.400, "400legend": 0.4005,
  "405win": 0.411,
  "416rem": 0.416, "416remmag": 0.416, "416rigby": 0.416, "416weatherby": 0.416,
  "44mag": 0.429, "44magnum": 0.429, "44remmag": 0.429, "44special": 0.429, "444marlin": 0.429,
  "45acp": 0.451, "45auto": 0.451,
  "450bushmaster": 0.452,
  "45-70": 0.458, "4570": 0.458, "4570gov": 0.458, "4570government": 0.458, "458winmag": 0.458, "458lott": 0.458, "458socom": 0.458,
};

function calKeyLoose(cal: string): string {
  return cal.toLowerCase().replace(/[\s_]+/g, "").replace(/^\./, "");
}

/** Bullet diameter (in) for a load: the catalog value, else a catalog load of the same caliber, else a known diameter for the caliber text. 0 when unknown. */
export function diameterFor(load: Load): number {
  if (load.dia && load.dia > 0) return load.dia;
  const c = canonicalCaliber(load.cal);
  const same = LOADS.find((l) => canonicalCaliber(l.cal) === c && l.dia && l.dia > 0);
  if (same?.dia) return same.dia;
  const k = calKeyLoose(load.cal);
  const forms = [k, k.replace(/\./g, ""), k.replace(/[\s.\-_]/g, "")];
  for (const f of forms) if (KNOWN_DIAMETERS[f]) return KNOWN_DIAMETERS[f];
  return 0;
}

/** Stability for this firearm and load at this speed and air. Null when the twist or bullet diameter is unknown. */
export function stabilityFor(gun: Gun, load: Load, velocityFps: number, cond: StabilityConditions = STANDARD_CONDITIONS): Stability | null {
  const dia = diameterFor(load);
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
 * firearms the user added (whose twist the user entered), and any firearm with a slower twist than the factory
 * firearms of its caliber, are checked.
 */
export function stabilityApplies(gun: Gun, load: Load): boolean {
  if (load.custom || gun.custom) return true;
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

/** True when the twist check applies to this pair but the bullet diameter is unknown, so it could not be checked. */
export function stabilityUnknown(gun: Gun, load: Load): boolean {
  return stabilityApplies(gun, load) && gun.twist > 0 && load.wt > 0 && !(diameterFor(load) > 0);
}

export const STABILITY_UNKNOWN_NOTE = "Twist stability couldn't be checked: the bullet diameter for this caliber isn't known.";
