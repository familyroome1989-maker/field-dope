import { isChamberBlocked, isPressureBlocked, type Gun, type Load } from "./catalog";
import { CARTRIDGE_STANDARDS } from "./standards";

export type PairCheck = {
  /** Clearly dangerous: never selectable, never matched, no DOPE. */
  blocked: boolean;
  blockReason: string | null;
  /** Custom modern firearm with a high-pressure load: needs the one-time disclaimer first. */
  needsDisclaimer: boolean;
  /** Borderline cases: shown as CAUTION, the user decides. */
  cautions: string[];
};

export const HP_DISCLAIMER =
  "You confirm this firearm is rated for this ammunition. Using ammunition beyond a firearm's rating can cause serious injury or death. Use at your own risk.";

export const BLOCK_REASON = "Std-Pressure Only firearm: high-pressure, +P, and hyper-velocity loads are blocked.";

export const CHAMBER_BLOCK_REASON =
  "5.56 NATO ammunition in a chamber marked .223 Rem: SAAMI calls this an unsafe combination (higher pressure). Use .223 Rem ammunition, or a firearm whose barrel is stamped 5.56 NATO or .223 Wylde.";

/** Why a pair is hard-blocked, or null. The pressure rule is checked first. */
export function blockReasonFor(gun: Gun, load: Load): string | null {
  if (isPressureBlocked(gun, load)) return BLOCK_REASON;
  if (isChamberBlocked(gun, load)) return gun.custom ? CHAMBER_BLOCK_REASON + " Set your firearm's barrel stamp if it is 5.56 NATO or .223 Wylde." : CHAMBER_BLOCK_REASON;
  return null;
}

export function checkPair(gun: Gun, load: Load, acceptedGunIds: readonly string[] = []): PairCheck {
  const reason = blockReasonFor(gun, load);
  if (reason) return { blocked: true, blockReason: reason, needsDisclaimer: false, cautions: [] };
  const cautions: string[] = [];
  let needsDisclaimer = false;
  if (gun.custom && load.hp) {
    if (acceptedGunIds.includes(gun.id)) cautions.push("High-pressure load on a firearm you added. You confirmed it is rated for this ammunition.");
    else needsDisclaimer = true;
  }
  if (load.modernOnly) cautions.push("Loaded for modern lever actions only. Do not use in a Trapdoor Springfield or other older or weaker firearm. Confirm your firearm is rated for it.");
  if (gun.gasPistol && load.lead) cautions.push("Gas-operated pistol: the maker calls for jacketed or plated bullets only. Lead or lead-core bullets can clog the gas system.");
  return { blocked: false, blockReason: null, needsDisclaimer, cautions };
}

/** True when the app may compute and show DOPE for this pair. */
export function dopeAllowed(gun: Gun, load: Load, acceptedGunIds: readonly string[] = []): boolean {
  const c = checkPair(gun, load, acceptedGunIds);
  return !c.blocked && !c.needsDisclaimer;
}

/** SAAMI tolerance on nominal velocity for ammunition tested after manufacture (Z299.4). */
export const SAAMI_VELOCITY_TOLERANCE_FPS = 90;
/** Barrel shorter than the SAAMI test barrel: lower the ceiling by this much per inch (high end of 25-35 fps/in). */
export const SHORT_BARREL_FPS_PER_IN = 35;
/** Weight window around the bullet weight when looking up SAAMI rows. */
export const SAAMI_WEIGHT_WINDOW = 0.08;

export type SaamiCeiling = { ceiling: number; listedFps: number; testBarrelIn: number; cartridge: string };

/**
 * Speed ceiling for a cartridge and bullet weight: the highest SAAMI nominal velocity within +/-8% of the
 * bullet weight, plus SAAMI's 90 fps tolerance, minus 35 fps per inch the barrel is shorter than the SAAMI
 * test barrel. No credit for a longer barrel. null when SAAMI lists no velocity for it.
 */
export function saamiCeiling(cal: string, weightGr: number, barrelIn: number): SaamiCeiling | null {
  const std = CARTRIDGE_STANDARDS[cal];
  if (!std || !std.rows.length || std.testBarrelIn == null || !std.saami || !(weightGr > 0)) return null;
  const lo = weightGr * (1 - SAAMI_WEIGHT_WINDOW);
  const hi = weightGr * (1 + SAAMI_WEIGHT_WINDOW);
  let listed = 0;
  for (const [a, b, fps] of std.rows) if (b >= lo && a <= hi && fps > listed) listed = fps;
  if (!(listed > 0)) return null;
  const short = Number.isFinite(barrelIn) && barrelIn > 0 && barrelIn < std.testBarrelIn ? std.testBarrelIn - barrelIn : 0;
  return { ceiling: Math.round(listed + SAAMI_VELOCITY_TOLERANCE_FPS - SHORT_BARREL_FPS_PER_IN * short), listedFps: listed, testBarrelIn: std.testBarrelIn, cartridge: std.saami };
}

const SPEED_NOTE = "A chronograph can't measure pressure, and a speed under this limit doesn't prove a load is safe.";

/**
 * Speed check for speeds the user saved, measured, or trued (and the speed typed for a custom load).
 * Built-in factory loads at their catalog speed are not checked.
 * Above the SAAMI ceiling: CAUTION. More than 5% over, or on a Std-Pressure Only firearm: STRONG CAUTION.
 * Where SAAMI lists no velocity: the older 10%-over-catalog check (not for custom loads).
 */
export function speedCaution(gun: Gun, load: Load, userMv: number | null, catalogMv59: number): string | null {
  if (userMv == null || !(userMv > 0)) return null;
  const v = Math.round(userMv);
  const c = saamiCeiling(load.cal, load.wt, gun.barrel);
  if (c) {
    if (v <= c.ceiling) return null;
    const strong = v > c.ceiling * 1.05 || gun.std;
    const adj = c.testBarrelIn > gun.barrel ? ", lowered for your " + gun.barrel + " in barrel" : "";
    const body = "Your speed of " + v + " fps is above " + c.ceiling + " fps, the limit from the fastest speed SAAMI lists for " + c.cartridge + " with a bullet near " + Math.round(load.wt) + " gr (" + c.listedFps + " fps in a " + c.testBarrelIn + " in test barrel, plus SAAMI's 90 fps allowance" + adj + "). The load may be over the cartridge's pressure limit. Re-check the chronograph or truing, and use only published loads.";
    return strong ? "STRONG CAUTION: " + (gun.std ? "Std-Pressure Only firearm. " : "") + "Do not fire this load until you have checked it. " + body + " " + SPEED_NOTE : body + " " + SPEED_NOTE;
  }
  if (load.custom || !(catalogMv59 > 0) || v <= catalogMv59 * 1.1) return null;
  const body = "Your speed of " + v + " fps is more than 10% above this load's " + Math.round(catalogMv59) + " fps catalog speed (SAAMI lists no velocity for this cartridge and bullet weight). It may be a hotter load than intended, or a chronograph error. Re-check, and confirm the ammunition.";
  return gun.std ? "STRONG CAUTION: Std-Pressure Only firearm. Do not fire this load until you have checked it. " + body + " " + SPEED_NOTE : body + " " + SPEED_NOTE;
}

/** Adds a caution (if any) to a pair check. */
export function withSpeedCaution(check: PairCheck, caution: string | null): PairCheck {
  return caution && !check.blocked ? { ...check, cautions: [...check.cautions, caution] } : check;
}

/** SAAMI and CIP pressure limits for a cartridge, for reference only (never used in the speed math). */
export function pressureLimits(cal: string): { saamiPsi: number | null; cipBar: number | null; cipPsi: number | null; stricterPsi: number | null; saami: string | null; cip: string | null } | null {
  const s = CARTRIDGE_STANDARDS[cal];
  if (!s) return null;
  const cipPsi = s.pmaxBar != null ? Math.round(s.pmaxBar * 14.5038) : null;
  const vals = [s.mapPsi, cipPsi].filter((x): x is number => x != null);
  return { saamiPsi: s.mapPsi, cipBar: s.pmaxBar, cipPsi, stricterPsi: vals.length ? Math.min(...vals) : null, saami: s.saami, cip: s.cip };
}
