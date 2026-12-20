import rawScopes from "./scopes.json";
import type { Gun } from "./ballistics/catalog";
import type { GunNote, OpticKind, SavedLoadout } from "./storage";
import { smartFilter } from "./search";

export type ScopeSpec = {
  id: string;
  maker: string;
  series: string;
  model: string;
  label: string;
  magnification: string;
  objectiveMm: number | null;
  tubeMm: number | null;
  focalPlane: "SFP" | "FFP" | "Digital" | "";
  opticType: "Daylight riflescope" | "Thermal riflescope" | "Ballistic/LRF riflescope";
  clickLabel: string;
  turretUnit: "MOA" | "MIL";
  clickSize: number;
  moaClick: number | null;
  milClick: number | null;
};

export const SCOPES: ScopeSpec[] = rawScopes as ScopeSpec[];

export const SCOPE_MAKERS: string[] = [...new Set(SCOPES.map((s) => s.maker))].sort((a, b) => a.localeCompare(b));

export function scopeById(id: string | undefined | null): ScopeSpec | null {
  if (!id) return null;
  return SCOPES.find((s) => s.id === id) ?? null;
}

/**
 * Resolves turret unit and click size for a pre-loaded scope.
 * Dual-version scopes (available in both MOA and MIL) automatically match the user's preferred More adjustment unit.
 */
export function resolveScopeDefaults(
  scope: ScopeSpec,
  preferredAdjUnit: "MOA" | "MIL",
): { scopeId: string; scopeName: string; turretUnit: "MOA" | "MIL"; clickSize: number } {
  if (preferredAdjUnit === "MIL" && scope.milClick != null) {
    return { scopeId: scope.id, scopeName: scope.label, turretUnit: "MIL", clickSize: scope.milClick };
  }
  if (preferredAdjUnit === "MOA" && scope.moaClick != null) {
    return { scopeId: scope.id, scopeName: scope.label, turretUnit: "MOA", clickSize: scope.moaClick };
  }
  return { scopeId: scope.id, scopeName: scope.label, turretUnit: scope.turretUnit, clickSize: scope.clickSize };
}

export function scopeSearchFields(s: ScopeSpec): string[] {
  return [s.label, s.maker, s.series, s.model, s.opticType];
}

export function filterScopes(maker: string, query: string): ScopeSpec[] {
  return smartFilter(SCOPES.filter((s) => !maker || maker === "All" || s.maker === maker), query, scopeSearchFields);
}

/**
 * Scope matches for the search box. When a brand filter hides every match, the search falls back to all brands
 * so typing a model name still finds it.
 */
export function scopeSearchResults(maker: string, query: string): { matches: ScopeSpec[]; fellBack: boolean } {
  const inBrand = filterScopes(maker, query);
  if (inBrand.length === 0 && maker && maker !== "All" && query.trim()) {
    const all = filterScopes("All", query);
    if (all.length > 0) return { matches: all, fellBack: true };
  }
  return { matches: inBrand, fellBack: false };
}

function hasPositiveNumber(v: string | undefined): boolean {
  if (!v) return false;
  const n = parseFloat(v.trim());
  return Number.isFinite(n) && n > 0;
}

/** Standard scoped sight height for rifles (inches above the bore). */
export const SCOPED_RIFLE_SIGHT_HEIGHT_IN = 1.5;
/** Standard open / iron sight height for traditional rifles (inches above the bore). */
export const OPEN_RIFLE_SIGHT_HEIGHT_IN = 0.75;

function isArPlatform(gun: Gun): boolean {
  return gun.sh >= 2.4 || /\b(ar-?15|m4)\b/i.test(gun.name);
}

function isHandgun(gun: Gun): boolean {
  return (
    gun.gasPistol ||
    gun.barrel <= 10 ||
    /\b(pistol|revolver|handgun|1911|glock|gp100|sp101|desert eagle|blackhawk|vaquero|redhawk)\b/i.test(gun.name)
  );
}

/**
 * Default sight height (inches) when the user leaves Sight height blank, based on the optic kind.
 * - Open sights: AR-15 platform keeps its catalog height (2.6), handguns keep their handgun height, all other rifles use 0.75.
 * - Scoped: AR-15 platform keeps its catalog height (2.6); iron-sight rifles and handguns below 1.2 use 1.5; other rifles use their catalog height.
 * A value the user types always takes priority over this default.
 */
export function defaultSightHeightIn(gun: Gun, opticKind: OpticKind): number {
  if (isArPlatform(gun)) return gun.sh;
  if (opticKind === "open") return isHandgun(gun) ? gun.sh : OPEN_RIFLE_SIGHT_HEIGHT_IN;
  if (gun.sh < 1.2) return SCOPED_RIFLE_SIGHT_HEIGHT_IN;
  return gun.sh;
}

/** Resolves effective optic kind for a firearm note (defaults to "scoped" unless explicitly "open"). */
export function effectiveOpticKind(note: GunNote | undefined): OpticKind {
  return note?.opticKind === "open" ? "open" : "scoped";
}

/** True when a field was left blank (the shown default is used); false when it holds a value. */
function isBlank(v: string | undefined): boolean {
  return !v || v.trim() === "";
}

/**
 * Returns the list of optic/sight fields that block saving a rig to My Safe.
 * Sight height, Zero distance, Click unit, and Click size all show a default and fall back to it when left blank,
 * so a blank field never blocks saving. Only a scoped setup with no scope picked (there is no default scope),
 * or a typed value that is not a positive number, is reported as missing.
 * - Open sights: nothing is required.
 * - Scoped: Scope is required.
 */
export function opticMissingFields(note: GunNote | undefined): string[] {
  const kind = effectiveOpticKind(note);
  const missing: string[] = [];
  if (kind === "scoped") {
    const hasScope = Boolean(note?.scopeId || note?.scopeName?.trim());
    if (!hasScope) missing.push("Scope");
  }
  const badNumber = (v: string | undefined) => !isBlank(v) && !hasPositiveNumber(v);
  if (badNumber(note?.sightHeightIn)) missing.push("Sight height");
  if (badNumber(note?.zeroYd)) missing.push("Zero distance");
  if (kind === "scoped" && badNumber(note?.clickValue)) missing.push("Click size");
  return missing;
}

export function isOpticComplete(note: GunNote | undefined): boolean {
  return opticMissingFields(note).length === 0;
}

/**
 * Checks whether the active rig is falling back to catalog/app defaults instead of user-entered sight/optic specs.
 * Used to display a clear, non-blocking accuracy warning on Hold and DOPE Card during manual/quick setups.
 */
export function activeOpticDefaults(
  gun: Gun | null,
  note: GunNote | undefined,
  loadout: SavedLoadout | null,
  distUnit: "yd" | "m" = "yd",
): { usingDefaults: boolean; items: string[] } {
  if (!gun || loadout) return { usingDefaults: false, items: [] };
  const kind = effectiveOpticKind(note);
  const items: string[] = [];
  if (!hasPositiveNumber(note?.sightHeightIn)) {
    const sh = defaultSightHeightIn(gun, kind);
    items.push(distUnit === "m" ? `sight height (${Math.round(sh * 2.54 * 10) / 10} cm)` : `sight height (${sh} in)`);
  }
  if (!hasPositiveNumber(note?.zeroYd)) {
    items.push(distUnit === "m" ? `zero (${Math.round(gun.zero * 0.9144)} m)` : `zero (${gun.zero} yd)`);
  }
  if (kind === "scoped") {
    const missingUnit = note?.turretUnit !== "MOA" && note?.turretUnit !== "MIL";
    const missingClick = !hasPositiveNumber(note?.clickValue);
    if (missingUnit || missingClick) {
      items.push(`turret (${gun.click} ${gun.unit})`);
    }
  }
  return { usingDefaults: items.length > 0, items };
}
