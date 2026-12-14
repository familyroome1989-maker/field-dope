import { isBlockedPair, type Gun, type Load } from "./catalog";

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

function is223Chamber(cal: string): boolean {
  return cal === ".223" || cal === ".223 Rem" || cal === ".223Rem";
}

export function checkPair(gun: Gun, load: Load, acceptedGunIds: readonly string[] = []): PairCheck {
  if (isBlockedPair(gun, load)) return { blocked: true, blockReason: BLOCK_REASON, needsDisclaimer: false, cautions: [] };
  const cautions: string[] = [];
  let needsDisclaimer = false;
  if (gun.custom && load.hp) {
    if (acceptedGunIds.includes(gun.id)) cautions.push("High-pressure load on a firearm you added. You confirmed it is rated for this ammunition.");
    else needsDisclaimer = true;
  }
  if (load.modernOnly) cautions.push("Loaded for modern lever actions only. Do not use in a Trapdoor Springfield or other older or weaker firearm. Confirm your firearm is rated for it.");
  if (gun.gasPistol && load.lead) cautions.push("Gas-operated pistol: the maker calls for jacketed or plated bullets only. Lead or lead-core bullets can clog the gas system.");
  if (is223Chamber(gun.cal) && load.cal === "5.56") cautions.push("5.56 NATO runs at higher pressure than .223 Rem. Use it only if your barrel is marked 5.56 or .223 Wylde.");
  return { blocked: false, blockReason: null, needsDisclaimer, cautions };
}

/** True when the app may compute and show DOPE for this pair. */
export function dopeAllowed(gun: Gun, load: Load, acceptedGunIds: readonly string[] = []): boolean {
  const c = checkPair(gun, load, acceptedGunIds);
  return !c.blocked && !c.needsDisclaimer;
}
