import { factoryReferenceSpeed, isChamberBlocked, isPressureBlocked, isSpeedBlocked, SPEED_MARGIN, type Gun, type Load } from "./catalog";
import { CARTRIDGE_STANDARDS } from "./standards";
import { SAAMI_WEIGHT_WINDOW, saamiListed } from "./saamiLookup";

export { SAAMI_WEIGHT_WINDOW };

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

export const SPEED_BLOCK_REASON =
  "Std-Pressure Only firearm: this custom load is faster than comparable factory loads for this cartridge (more than 5% over the fastest standard-pressure factory speed), so it could be a hot load. Re-check the speed, or use a standard-pressure factory load.";

export const CHAMBER_BLOCK_REASON =
  "5.56 NATO ammunition in a chamber marked .223 Rem: SAAMI calls this an unsafe combination (higher pressure). Use .223 Rem ammunition, or a firearm whose barrel is stamped 5.56 NATO or .223 Wylde.";

/** Why a pair is hard-blocked, or null. The pressure rule is checked first. */
export function blockReasonFor(gun: Gun, load: Load): string | null {
  if (isPressureBlocked(gun, load)) return BLOCK_REASON;
  if (isSpeedBlocked(gun, load)) return SPEED_BLOCK_REASON;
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

export type SaamiCeiling = { ceiling: number; listedFps: number; testBarrelIn: number; cartridge: string };

/**
 * Speed ceiling for a cartridge and bullet weight: the highest SAAMI nominal velocity within +/-8% of the
 * bullet weight, plus SAAMI's 90 fps tolerance, minus 35 fps per inch the barrel is shorter than the SAAMI
 * test barrel. No credit for a longer barrel. A weight between two listed rows uses the faster neighbour.
 * null when SAAMI lists no velocity for it.
 */
export function saamiCeiling(cal: string, weightGr: number, barrelIn: number): SaamiCeiling | null {
  const l = saamiListed(cal, weightGr);
  if (!l) return null;
  const short = Number.isFinite(barrelIn) && barrelIn > 0 && barrelIn < l.testBarrelIn ? l.testBarrelIn - barrelIn : 0;
  return { ceiling: Math.round(l.listedFps + SAAMI_VELOCITY_TOLERANCE_FPS - SHORT_BARREL_FPS_PER_IN * short), listedFps: l.listedFps, testBarrelIn: l.testBarrelIn, cartridge: l.cartridge };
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
  if (load.custom) {
    // No SAAMI figure: compare with the fastest comparable factory load (any pressure level when the load is marked high-pressure).
    const ref = factoryReferenceSpeed(load.cal, load.wt, load.hp);
    if (ref == null) return "CAUTION: Neither SAAMI nor a factory load gives a speed to compare with for this custom load, so the app cannot check your speed of " + v + " fps. Confirm it against a reliable load source. " + SPEED_NOTE;
    if (v <= ref * SPEED_MARGIN) return null;
    const body = "Your speed of " + v + " fps is more than 5% above the fastest factory load of similar weight in this cartridge (" + Math.round(ref) + " fps), and SAAMI lists no velocity for it. It may be a hotter load than intended, or a typing or chronograph error. Re-check it before firing. ";
    return (gun.std ? "STRONG CAUTION: Std-Pressure Only firearm. Do not fire this load until you have checked it. " : "CAUTION: ") + body + SPEED_NOTE;
  }
  if (!(catalogMv59 > 0) || v <= catalogMv59 * 1.1) return null;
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
