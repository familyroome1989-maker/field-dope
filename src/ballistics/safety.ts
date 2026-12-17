import { factoryReferenceSpeed, isChamberBlocked, isModernLeverBlocked, isPressureBlocked, isSpeedBlocked, SPEED_MARGIN, type Gun, type Load } from "./catalog";

import { CARTRIDGE_STANDARDS } from "./standards";
import { saamiCeiling, SAAMI_WEIGHT_WINDOW, saamiBlockCeiling, standardKey } from "./saamiLookup";

/** True when the speed block on this load comes from the SAAMI ceiling rather than the factory-speed comparison. */
function speedBlockIsSaami(load: Partial<Pick<Load, "cal" | "wt">>): boolean {
  return !!load.cal && saamiBlockCeiling(load.cal, load.wt ?? 0) != null;
}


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

export const SAAMI_SPEED_BLOCK_REASON =
  "Std-Pressure Only firearm: this custom load is faster than the limit from the fastest speed SAAMI lists for this cartridge and bullet weight, so it could be a hot load. Re-check the speed, or use a standard-pressure factory load.";

export const MODERN_LEVER_BLOCK_REASON =
  "Std-Pressure Only firearm: .45-70 loads made for modern lever actions only are blocked. They are too powerful for a Trapdoor Springfield or other older or weaker .45-70 firearm. Use a standard-pressure .45-70 load.";

export const CHAMBER_BLOCK_REASON =
  "5.56 NATO ammunition in a chamber marked .223 Rem: SAAMI calls this an unsafe combination (higher pressure). Use .223 Rem ammunition, or a firearm whose barrel is stamped 5.56 NATO or .223 Wylde.";

/** Why a pair is hard-blocked, or null. The pressure rule is checked first. */
export function blockReasonFor(gun: Gun, load: Load): string | null {
  if (isPressureBlocked(gun, load)) return BLOCK_REASON;
  if (isModernLeverBlocked(gun, load)) return MODERN_LEVER_BLOCK_REASON;
  if (isSpeedBlocked(gun, load)) return speedBlockIsSaami(load) ? SAAMI_SPEED_BLOCK_REASON : SPEED_BLOCK_REASON;
  if (isChamberBlocked(gun, load)) return gun.custom ? CHAMBER_BLOCK_REASON + " Set your firearm's barrel stamp if it is 5.56 NATO or .223 Wylde." : CHAMBER_BLOCK_REASON;
  return null;
}

/** Reason a custom load is speed-blocked on a Std-Pressure Only firearm. */
export function speedBlockReasonFor(load: Partial<Pick<Load, "cal" | "wt">>): string {
  return speedBlockIsSaami(load) ? SAAMI_SPEED_BLOCK_REASON : SPEED_BLOCK_REASON;
}

/** Catalog speed at 59 F for a gun's barrel (same barrel adjustment as the solver's catalog estimate). */
export function catalogSpeed59(gun: Gun, load: Load): number {
  return load.mv + (load.ref > 0 ? (gun.barrel - load.ref) * 18 : 0);
}

export type SpeedBlock = { limit: number; reason: string };

/**
 * Std-Pressure Only firearm with a speed the user saved, measured, or trued (or any speed being entered) that is too fast.
 * The limit is barrel-adjusted, because the speed comes from the user's own barrel.
 * - Custom load: blocked above the SAAMI ceiling for the cartridge and bullet weight. Where SAAMI lists no velocity, blocked
 *   more than 5% above the fastest comparable factory load.
 * - Factory catalog load: blocked more than 5% above the SAAMI ceiling (up to 5% over stays a STRONG CAUTION, since
 *   barrels and chronographs vary). Where SAAMI lists no velocity, blocked more than 10% above the catalog speed.
 * null when not blocked (modern firearm, or speed within the limit).
 */
export function savedSpeedBlock(gun: Gun, load: Load, speedFps: number): SpeedBlock | null {
  if (gun.std === false || !(speedFps > 0)) return null;
  const v = Math.round(speedFps);
  let limit: number | null = null;
  let basis = "";
  const c = saamiCeiling(load.cal, load.wt, gun.barrel);
  if (c) {
    limit = load.custom === true ? c.ceiling : Math.round(c.ceiling * SPEED_MARGIN);
    basis = "the fastest speed SAAMI lists for " + c.cartridge + " with a bullet near " + Math.round(load.wt) + " gr, adjusted for your " + gun.barrel + " in barrel";
  } else if (load.custom === true) {
    const ref = factoryReferenceSpeed(load.cal, load.wt, load.hp);
    limit = ref == null ? 0 : Math.round(ref * SPEED_MARGIN);
    basis = ref == null ? "the factory loads for this cartridge (none to compare with)" : "5% above the fastest factory load of similar weight in this cartridge";
  } else {
    const cat = catalogSpeed59(gun, load);
    if (cat > 0) {
      limit = Math.round(cat * 1.1);
      basis = "10% above this load's catalog speed (SAAMI lists no velocity for it)";
    }
  }
  if (limit == null || v <= limit) return null;
  return {
    limit,
    reason: "Blocked on a Std-Pressure Only firearm: " + v + " fps is above the " + limit + " fps limit (" + basis + "). This is too fast for an older firearm, or a typing or chronograph error. Check the speed. No DOPE is shown for this pair.",
  };
}

/** Inline check for a speed being typed into a speed field: a block (not saved) or a caution (saved, shown under the field). */
export function speedEntryCheck(gun: Gun, load: Load, speedFps: number): { block: string | null; caution: string | null } {
  const b = savedSpeedBlock(gun, load, speedFps);
  if (b) return { block: "Not saved. " + b.reason, caution: null };
  return { block: null, caution: speedCaution(gun, load, speedFps, catalogSpeed59(gun, load)) };
}

/**
 * True when a Std-Pressure Only firearm (built-in, or custom and answered standard-pressure only) is paired with a
 * load whose speed is too fast for it. A custom load's typed speed (usually load-manual data from a test barrel) uses the
 * limit without a barrel deduction. A speed the user saved, measured, or trued on their own barrel uses the barrel-adjusted
 * limit, for custom and factory loads alike (see savedSpeedBlock).
 */
export function isSpeedBlockedFor(gun: Gun, load: Load, speedFps: number | null = null): boolean {
  if (gun.std === false) return false;
  if (load.custom === true && isSpeedBlocked(gun, load)) return true;
  return speedFps != null && speedFps > 0 && savedSpeedBlock(gun, load, speedFps) != null;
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

export { SAAMI_VELOCITY_TOLERANCE_FPS, SHORT_BARREL_FPS_PER_IN, saamiCeiling, type SaamiCeiling } from "./saamiLookup";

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
  const s = CARTRIDGE_STANDARDS[standardKey(cal)];
  if (!s) return null;
  const cipPsi = s.pmaxBar != null ? Math.round(s.pmaxBar * 14.5038) : null;
  const vals = [s.mapPsi, cipPsi].filter((x): x is number => x != null);
  return { saamiPsi: s.mapPsi, cipBar: s.pmaxBar, cipPsi, stricterPsi: vals.length ? Math.min(...vals) : null, saami: s.saami, cip: s.cip };
}
