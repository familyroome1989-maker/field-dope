import rawScopes from "./scopes.json";
import type { Gun } from "./ballistics/catalog";
import type { GunNote, OpticKind, SavedLoadout } from "./storage";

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

export function filterScopes(maker: string, query: string): ScopeSpec[] {
  const q = query.trim().toLowerCase();
  return SCOPES.filter((s) => {
    if (maker && maker !== "All" && s.maker !== maker) return false;
    if (!q) return true;
    return (
      s.label.toLowerCase().includes(q) ||
      s.maker.toLowerCase().includes(q) ||
      s.series.toLowerCase().includes(q) ||
      s.model.toLowerCase().includes(q) ||
      s.opticType.toLowerCase().includes(q)
    );
  });
}

function hasPositiveNumber(v: string | undefined): boolean {
  if (!v) return false;
  const n = parseFloat(v.trim());
  return Number.isFinite(n) && n > 0;
}

/** Resolves effective optic kind for a firearm note (defaults to "scoped" unless explicitly "open"). */
export function effectiveOpticKind(note: GunNote | undefined): OpticKind {
  return note?.opticKind === "open" ? "open" : "scoped";
}

/**
 * Returns the list of required optic/sight fields still missing for a My Safe firearm.
 * - Open sights requires: Sight height, Zero distance.
 * - Scoped / Optic requires: Scope, Sight height, Zero distance, Turret unit, Click size.
 */
export function opticMissingFields(note: GunNote | undefined): string[] {
  const kind = effectiveOpticKind(note);
  const missing: string[] = [];
  if (kind === "scoped") {
    const hasScope = Boolean(note?.scopeId || note?.scopeName?.trim());
    if (!hasScope) missing.push("Scope");
  }
  if (!hasPositiveNumber(note?.sightHeightIn)) missing.push("Sight height");
  if (!hasPositiveNumber(note?.zeroYd)) missing.push("Zero distance");
  if (kind === "scoped") {
    if (note?.turretUnit !== "MOA" && note?.turretUnit !== "MIL") missing.push("Click unit");
    if (!hasPositiveNumber(note?.clickValue)) missing.push("Click size");
  }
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
): { usingDefaults: boolean; items: string[] } {
  if (!gun || loadout) return { usingDefaults: false, items: [] };
  const kind = effectiveOpticKind(note);
  const items: string[] = [];
  if (!hasPositiveNumber(note?.sightHeightIn)) {
    items.push(`sight height (${gun.sh} in)`);
  }
  if (!hasPositiveNumber(note?.zeroYd)) {
    items.push(`zero (${gun.zero} yd)`);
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
