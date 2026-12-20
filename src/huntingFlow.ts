import { GAME, compatibleLoads, libraryGuns, libraryLoads, type Gun, type Load } from "./ballistics/catalog";

export type Game = (typeof GAME)[number];
import { isTargetOnlyLoad } from "./ballistics/expansion";
import { evaluateSuitability, type SuitRow } from "./ballistics/suitability";
import { applyNote, customMvFor, pairState, zeroFor } from "./model";
import { readLoadTune, type SafeData, type SavedLoadout } from "./storage";
import { checkLoadoutPair } from "./loadouts";

export type HuntingConditions = {
  tempF: number;
  altFt: number;
  pressureInHg: number;
  inclineDeg: number;
  humidity: number;
  headFps?: number;
};

export type RecommendedGameHit = {
  game: Game;
  row: SuitRow;
};

export type AlternateRigOption = {
  gun: Gun;
  load: Load;
  row: SuitRow;
  inSafe: boolean;
  /** Set when this option is one of the user's Saved Rigs (so "Use rig" loads that saved rig). */
  loadoutId?: string;
  rigName?: string;
};

export type AlternateRigSuggestion = {
  tier: "safe" | "catalog";
  headline: string;
  options: AlternateRigOption[];
};

function effectiveLoadMv(gun: Gun, load: Load, safe: SafeData): number | null {
  const tune = readLoadTune(safe, gun.id, load.id);
  const tuned = tune.trueMv || tune.chronoMv;
  const parsed = tuned ? parseFloat(tuned) : NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return customMvFor(safe.notes[gun.id]);
}

function minExpOverrideFor(load: Load, safe: SafeData): number | null {
  const raw = safe.minExp[load.id];
  if (!raw) return null;
  const n = parseFloat(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Returns the Top N (default 3) ethically recommended animals for the given region and rig.
 * Strictly honors all safety hard blocks and excludes non-hunting (FMJ/target/match/cast-lead) loads.
 */
export function topRecommendedGame(
  gun: Gun | null,
  load: Load | null,
  region: string,
  safe: SafeData,
  cond: HuntingConditions,
  limit = 3,
): RecommendedGameHit[] {
  if (!gun || !load) return [];
  if (isTargetOnlyLoad(load) || !load.hunt) return [];
  const note = safe.notes[gun.id];
  const state = pairState(gun, load, safe, note);
  if (!state.ok) return [];

  const shaped = applyNote(gun, note);
  const zeroYd = zeroFor(gun, note);
  const mv = effectiveLoadMv(gun, load, safe);
  const minExp = minExpOverrideFor(load, safe);

  const rows = evaluateSuitability(
    shaped,
    load,
    cond.tempF,
    cond.altFt,
    zeroYd,
    cond.pressureInHg,
    mv,
    cond.inclineDeg,
    cond.humidity,
    minExp,
    cond.headFps ?? 0,
  );

  const hits: RecommendedGameHit[] = [];
  for (const row of rows) {
    if (!row.verdict.startsWith("Recommended")) continue;
    const game = GAME[row.idx];
    if (!game) continue;
    if (region && region !== "All" && game.region !== region) continue;
    hits.push({ game, row });
  }

  hits.sort((a, b) => {
    const aAll = a.row.verdict === "Recommended (All-Range)" ? 0 : 1;
    const bAll = b.row.verdict === "Recommended (All-Range)" ? 0 : 1;
    if (aAll !== bAll) return aAll - bAll;
    if (a.row.sortKey !== b.row.sortKey) return a.row.sortKey - b.row.sortKey;
    return a.game.name.localeCompare(b.game.name);
  });

  return hits.slice(0, Math.max(0, limit));
}

function parseMaxEthYd(maxEth: string): number {
  const m = maxEth.match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 0;
}

function bestEthicalOptionForGun(
  gun: Gun,
  targetIdx: number,
  safe: SafeData,
  allLoads: Load[],
  cond: HuntingConditions,
  inSafe: boolean,
  skipLoadId?: string,
): AlternateRigOption | null {
  const note = safe.notes[gun.id];
  const shaped = applyNote(gun, note);
  const zeroYd = zeroFor(gun, note);
  const loads = compatibleLoads(gun, allLoads);

  let best: AlternateRigOption | null = null;
  let bestScore = -1;

  for (const load of loads) {
    if (skipLoadId && load.id === skipLoadId) continue;
    if (isTargetOnlyLoad(load) || !load.hunt) continue;
    const state = pairState(gun, load, safe, note);
    if (!state.ok) continue;

    const mv = effectiveLoadMv(gun, load, safe);
    const minExp = minExpOverrideFor(load, safe);
    const rows = evaluateSuitability(
      shaped,
      load,
      cond.tempF,
      cond.altFt,
      zeroYd,
      cond.pressureInHg,
      mv,
      cond.inclineDeg,
      cond.humidity,
      minExp,
      cond.headFps ?? 0,
    );
    const row = rows[targetIdx];
    if (!row || !row.verdict.startsWith("Recommended")) continue;

    const allRangeBonus = row.verdict === "Recommended (All-Range)" ? 2000 : 0;
    const maxEthYd = parseMaxEthYd(row.maxEth);
    const score = allRangeBonus + maxEthYd - row.sortKey / 10000;
    if (score > bestScore) {
      bestScore = score;
      best = { gun, load, row, inSafe };
    }
  }
  return best;
}

function sortOptions(options: AlternateRigOption[]): void {
  options.sort((a, b) => {
    const aAll = a.row.verdict === "Recommended (All-Range)" ? 0 : 1;
    const bAll = b.row.verdict === "Recommended (All-Range)" ? 0 : 1;
    if (aAll !== bAll) return aAll - bAll;
    const dEth = parseMaxEthYd(b.row.maxEth) - parseMaxEthYd(a.row.maxEth);
    if (dEth !== 0) return dEth;
    return a.row.sortKey - b.row.sortKey;
  });
}

/**
 * Evaluates one Saved Rig exactly as saved (its firearm, its ammo, its sight height and zero).
 * Returns null unless the saved pair passes every safety rule and is ethically Recommended for the animal.
 */
function savedRigOption(lo: SavedLoadout, targetIdx: number, safe: SafeData, allGuns: Gun[], allLoads: Load[], cond: HuntingConditions): AlternateRigOption | null {
  if (!checkLoadoutPair(safe, lo.gunId, lo.loadId).ok) return null;
  const gun = allGuns.find((g) => g.id === lo.gunId);
  const load = allLoads.find((l) => l.id === lo.loadId);
  if (!gun || !load) return null;
  if (!compatibleLoads(gun, allLoads).some((l) => l.id === load.id)) return null;
  if (isTargetOnlyLoad(load) || !load.hunt) return null;
  const note = safe.notes[gun.id];
  if (!pairState(gun, load, safe, note).ok) return null;
  const shaped = applyNote(gun, note);
  const withRig = { ...shaped, sh: lo.sightHeightIn > 0 ? lo.sightHeightIn : shaped.sh };
  const rows = evaluateSuitability(
    withRig,
    load,
    cond.tempF,
    cond.altFt,
    lo.zeroYd > 0 ? lo.zeroYd : zeroFor(gun, note),
    cond.pressureInHg,
    effectiveLoadMv(gun, load, safe),
    cond.inclineDeg,
    cond.humidity,
    minExpOverrideFor(load, safe),
    cond.headFps ?? 0,
  );
  const row = rows[targetIdx];
  if (!row || !row.verdict.startsWith("Recommended")) return null;
  return { gun, load, row, inSafe: true, loadoutId: lo.id, rigName: lo.name };
}

/**
 * Two-tier alternate rig recommendation when the user picks an animal that is not
 * ethically Recommended for their active firearm + load.
 *
 * Tier 1: Checks firearms in My Safe first (safe, non-blocked, ethical hunting pairs only).
 * Tier 2: If nothing in My Safe fits ethically, returns 1–3 distinct-caliber best-fit options from the full catalog.
 */
export function suggestAlternateRigs(
  targetGame: Game | null,
  currentGunId: string,
  currentLoadId: string,
  safe: SafeData,
  cond: HuntingConditions,
): AlternateRigSuggestion | null {
  if (!targetGame) return null;
  const targetIdx = GAME.findIndex((g) => g.id === targetGame.id);
  if (targetIdx < 0) return null;

  const allGuns = libraryGuns(safe);
  const allLoads = libraryLoads(safe);
  const currentGun = allGuns.find((g) => g.id === currentGunId) ?? null;
  const currentLoad = allLoads.find((l) => l.id === currentLoadId) ?? null;

  // If the current rig is already safe and Recommended for this animal, no alternate is needed.
  if (currentGun && currentLoad && !isTargetOnlyLoad(currentLoad) && currentLoad.hunt) {
    const note = safe.notes[currentGun.id];
    const state = pairState(currentGun, currentLoad, safe, note);
    if (state.ok) {
      const shaped = applyNote(currentGun, note);
      const rows = evaluateSuitability(
        shaped,
        currentLoad,
        cond.tempF,
        cond.altFt,
        zeroFor(currentGun, note),
        cond.pressureInHg,
        effectiveLoadMv(currentGun, currentLoad, safe),
        cond.inclineDeg,
        cond.humidity,
        minExpOverrideFor(currentLoad, safe),
        cond.headFps ?? 0,
      );
      if (rows[targetIdx]?.verdict.startsWith("Recommended")) return null;
    }
  }

  // Tier 1a: the user's Saved Rigs, exactly as saved (saved firearm + saved ammo), before any catalog scan.
  const rigOptions: AlternateRigOption[] = [];
  const seenRig = new Set<string>();
  for (const lo of safe.loadouts) {
    if (lo.gunId === currentGunId && lo.loadId === currentLoadId) continue;
    const key = lo.gunId + "::" + lo.loadId;
    if (seenRig.has(key)) continue;
    const opt = savedRigOption(lo, targetIdx, safe, allGuns, allLoads, cond);
    if (!opt) continue;
    seenRig.add(key);
    rigOptions.push(opt);
  }
  sortOptions(rigOptions);
  if (rigOptions.length > 0) {
    const top = rigOptions[0];
    return {
      tier: "safe",
      headline: `Based on your saved rigs in My Safe, consider using your saved rig "${top.rigName}" (${top.gun.name} (${top.gun.cal}) with ${top.load.name}) for ${targetGame.name}.`,
      options: rigOptions.slice(0, 3),
    };
  }

  // Tier 1b: My Safe firearms
  const safeSet = new Set(safe.ownedIds);
  const safeGuns = allGuns.filter((g) => safeSet.has(g.id));
  const safeOptions: AlternateRigOption[] = [];
  for (const g of safeGuns) {
    const opt = bestEthicalOptionForGun(g, targetIdx, safe, allLoads, cond, true, g.id === currentGunId ? currentLoadId : undefined);
    if (opt) safeOptions.push(opt);
  }
  safeOptions.sort((a, b) => {
    const aAll = a.row.verdict === "Recommended (All-Range)" ? 0 : 1;
    const bAll = b.row.verdict === "Recommended (All-Range)" ? 0 : 1;
    if (aAll !== bAll) return aAll - bAll;
    const dEth = parseMaxEthYd(b.row.maxEth) - parseMaxEthYd(a.row.maxEth);
    if (dEth !== 0) return dEth;
    return a.row.sortKey - b.row.sortKey;
  });

  if (safeOptions.length > 0) {
    const top = safeOptions[0];
    const gunTitle = `${top.gun.name} (${top.gun.cal})`;
    return {
      tier: "safe",
      headline: `Based on the firearms in your safe, consider using your ${gunTitle} with ${top.load.name} for ${targetGame.name}.`,
      options: safeOptions.slice(0, 3),
    };
  }

  // Tier 2: Full catalog fallback (1–3 distinct-caliber best-fit options)
  const catalogOptions: AlternateRigOption[] = [];
  const seenCal = new Set<string>();
  for (const g of allGuns) {
    if (g.id === currentGunId && currentLoad && !isTargetOnlyLoad(currentLoad) && currentLoad.hunt) {
      // Still allow current gun if a different hunting load works, handled below
    }
    const opt = bestEthicalOptionForGun(g, targetIdx, safe, allLoads, cond, false, g.id === currentGunId ? currentLoadId : undefined);
    if (opt) catalogOptions.push(opt);
  }
  catalogOptions.sort((a, b) => {
    const aAll = a.row.verdict === "Recommended (All-Range)" ? 0 : 1;
    const bAll = b.row.verdict === "Recommended (All-Range)" ? 0 : 1;
    if (aAll !== bAll) return aAll - bAll;
    const dEth = parseMaxEthYd(b.row.maxEth) - parseMaxEthYd(a.row.maxEth);
    if (dEth !== 0) return dEth;
    return a.row.sortKey - b.row.sortKey;
  });

  const picked: AlternateRigOption[] = [];
  for (const opt of catalogOptions) {
    if (seenCal.has(opt.gun.cal)) continue;
    seenCal.add(opt.gun.cal);
    picked.push(opt);
    if (picked.length >= 3) break;
  }

  if (picked.length === 0) return null;

  const hasSafe = safeGuns.length > 0;
  return {
    tier: "catalog",
    headline: hasSafe
      ? `None of the firearms currently in your safe are rated as an ethical match for ${targetGame.name}. Consider one of these setups for this hunt:`
      : `Your current rig isn't rated as an ethical match for ${targetGame.name}. Consider one of these setups for this hunt:`,
    options: picked,
  };
}
