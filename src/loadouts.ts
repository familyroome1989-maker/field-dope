import { calibersMatch, compatibleLoads, libraryGuns, libraryLoads, matchesSearch, type Gun, type Load } from "./ballistics/catalog";
import { clampTo } from "./limits";
import { applyNote, pairState, zeroFor } from "./model";
import { newCustomId, writeGunNote, type GunNote, type OpticKind, type SafeData, type SavedLoadout, type Session } from "./storage";
import { defaultSightHeightIn } from "./scopes";
import { displayDist } from "./units";


export const MAX_LOADOUTS = 60;
export const LOADOUT_NAME_MAX = 40;
export const SCOPE_NAME_MAX = 60;
export const LOADOUT_NOTES_MAX = 200;

export type TurretUnit = "MOA" | "MIL";

/** What the user types in the save or edit form. */
export type LoadoutDraft = {
  name: string;
  opticKind?: OpticKind;
  scopeId?: string;
  scopeName?: string;
  sightHeightIn: number;
  zeroYd: number;
  turretUnit: TurretUnit;
  clickSize: number;
  notes?: string;
};

export type LoadoutCheck = { ok: true; gun: Gun; load: Load } | { ok: false; reason: string };

function cleanText(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function posNumber(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Short number text for note fields (no trailing zeros). */
export function numText(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

export type PlatformGroup = "rifle" | "handgun";

/** Groups firearms into Rifles or Handguns for My Safe (ready for Crossbows in v1.6). */
export function gunPlatform(gun: Gun | undefined | null): PlatformGroup {
  if (!gun) return "rifle";
  if (
    gun.gasPistol ||
    gun.barrel <= 10 ||
    /\b(pistol|revolver|handgun|1911|glock|gp100|sp101|desert eagle|blackhawk|vaquero|redhawk)\b/i.test(gun.name)
  ) {
    return "handgun";
  }
  return "rifle";
}

export function newLoadoutId(): string {
  return "lo" + newCustomId("cg").slice(2);
}

/** Short firearm base name used for default rig names, e.g. "Winchester .350Leg". */
export function rigBaseName(gun: Pick<Gun, "maker" | "cal"> | null | undefined): string {
  return gun ? cleanText(gun.maker + " " + gun.cal, LOADOUT_NAME_MAX) : "";
}

/**
 * Default rig name when the rig name is left blank on save: "<Short firearm base name> #<N>", e.g.
 * "Winchester .350Leg #1", "#2", "#3"... The scope name is never part of the default name.
 * N is 1 when the firearm has no saved rigs yet. Otherwise N is the smallest positive integer not already used in a
 * "#N" suffix on that firearm's rig names, or the number of that firearm's saved rigs + 1 when that is higher, so
 * default names never repeat even after deletions or when some rigs have custom nicknames. No cap on rigs per firearm.
 */
export function nextDefaultRigName(safe: Pick<SafeData, "loadouts">, gun: (Pick<Gun, "maker" | "cal"> & { id: string }) | null | undefined): string {
  const base = rigBaseName(gun) || "Rig";
  const mine = gun ? safe.loadouts.filter((lo) => lo.gunId === gun.id) : [];
  let n = 1;
  if (mine.length > 0) {
    const used = new Set<number>();
    for (const lo of mine) {
      const m = /#(\d+)\s*$/.exec(lo.name.trim());
      if (m) used.add(parseInt(m[1], 10));
    }
    let smallest = 1;
    while (used.has(smallest)) smallest++;
    n = Math.max(smallest, mine.length + 1);
    // Never reuse a number that is already taken (for example #1 and #3 left after #2 was deleted).
    while (used.has(n)) n++;
  }
  const suffix = " #" + n;
  return base.slice(0, Math.max(1, LOADOUT_NAME_MAX - suffix.length)).trim() + suffix;
}

export type RigDiffs = {
  isPrimary: boolean;
  hasPeers: boolean;
  ammoDiffers: boolean;
  opticDiffers: boolean;
  zeroDiffers: boolean;
};

function opticKey(lo: SavedLoadout): string {
  if (lo.opticKind === "open") return "open";
  return "scoped|" + (lo.scopeId ?? "").trim() + "|" + (lo.scopeName ?? "").trim().toLowerCase();
}

/**
 * Compares a saved rig with the primary rig (#1) for the same firearm. Saved rigs are grouped by gunId in saved order,
 * and the first rig for a firearm is its primary rig. The primary rig (or a firearm's only rig) never differs.
 * For #2 and later, ammoDiffers when the ammo differs, opticDiffers when the optic kind, scope, or scope name differs,
 * and zeroDiffers when the zero differs by more than 0.001 yd.
 */
export function rigDiffsFromPrimary(lo: SavedLoadout, allRigs: SavedLoadout[]): RigDiffs {
  const peers = allRigs.filter((r) => r.gunId === lo.gunId);
  const primary = peers[0];
  const hasPeers = peers.length > 1;
  const none = { ammoDiffers: false, opticDiffers: false, zeroDiffers: false };
  if (!primary || primary.id === lo.id) return { isPrimary: true, hasPeers, ...none };
  return {
    isPrimary: false,
    hasPeers,
    ammoDiffers: lo.loadId !== primary.loadId,
    opticDiffers: opticKey(lo) !== opticKey(primary),
    zeroDiffers: !(Math.abs(lo.zeroYd - primary.zeroYd) <= 0.001),
  };
}

/**
 * The one safety gate for loadouts. A firearm + ammo pair may be saved, applied, or restored as a loadout only when
 * both still exist, the ammo fits the firearm and is not hidden by a hard block, and the pair passes every safety rule
 * (hard blocks and the pending high-pressure confirmation), including speeds saved for that pair.
 */
export function checkLoadoutPair(safe: SafeData, gunId: string, loadId: string): LoadoutCheck {
  const gun = gunId ? libraryGuns(safe).find((g) => g.id === gunId) : undefined;
  if (!gun) return { ok: false, reason: "The firearm saved in this loadout is no longer available (it may have been deleted)." };
  const load = loadId ? libraryLoads(safe).find((l) => l.id === loadId) : undefined;
  if (!load) return { ok: false, reason: "The ammo saved in this loadout is no longer available (it may have been deleted)." };
  if (!compatibleLoads(gun, libraryLoads(safe)).some((l) => l.id === load.id)) {
    const state = pairState(gun, load, safe, safe.notes[gun.id]);
    if (state.pair.blocked) return { ok: false, reason: "This firearm and ammo are blocked by a safety rule. " + (state.pair.blockReason ?? "") };
    return { ok: false, reason: "The ammo saved in this loadout does not fit this firearm." };
  }
  const state = pairState(gun, load, safe, safe.notes[gun.id]);
  if (state.pair.blocked) return { ok: false, reason: "This firearm and ammo are blocked by a safety rule. " + (state.pair.blockReason ?? "") };
  if (state.pair.needsDisclaimer) return { ok: false, reason: "This high-pressure load needs the one-time confirmation on Rig > Firearm before this loadout can be used." };
  if (!state.ok) return { ok: false, reason: "This firearm and ammo cannot be used together." };
  return { ok: true, gun, load };
}

/** Current setup as a draft, for "Save current setup". */
export function currentSetupDraft(safe: SafeData, session: Pick<Session, "gunId" | "loadId">): LoadoutDraft | null {
  const gun = libraryGuns(safe).find((g) => g.id === session.gunId);
  if (!gun || !session.loadId) return null;
  const note = safe.notes[gun.id];
  const shaped = applyNote(gun, note);
  const opticKind: OpticKind = note?.opticKind === "open" ? "open" : "scoped";
  const scopeId = opticKind === "open" ? "" : (note?.scopeId ?? "");
  const scopeName = opticKind === "open" ? "" : (note?.scopeName ?? "");
  return {
    name: nextDefaultRigName(safe, gun),
    opticKind,
    scopeId,
    scopeName,
    sightHeightIn: shaped.sh,
    zeroYd: zeroFor(gun, note),
    turretUnit: shaped.unit,
    clickSize: shaped.click,
    notes: "",
  };
}

function clampDraft(draft: LoadoutDraft, gun: Gun) {
  const sight = posNumber(draft.sightHeightIn);
  const zero = posNumber(draft.zeroYd);
  const click = posNumber(draft.clickSize);
  const opticKind: OpticKind = draft.opticKind === "open" ? "open" : "scoped";
  return {
    name: cleanText(draft.name, LOADOUT_NAME_MAX),
    opticKind,
    scopeId: opticKind === "open" ? "" : cleanText(draft.scopeId, 32),
    scopeName: opticKind === "open" ? "" : cleanText(draft.scopeName, SCOPE_NAME_MAX),
    // Blank sight height saves the same default the app uses (0.75 in for rifle open sights, 1.5 in for scoped rifles).
    sightHeightIn: clampTo("sightHeightIn", sight ?? defaultSightHeightIn(gun, opticKind)),
    zeroYd: clampTo("zeroYd", zero ?? gun.zero),
    turretUnit: (draft.turretUnit === "MIL" ? "MIL" : draft.turretUnit === "MOA" ? "MOA" : gun.unit) as TurretUnit,
    clickSize: clampTo("clickValue", click ?? gun.click),
    notes: cleanText(draft.notes, LOADOUT_NOTES_MAX),
  };
}

export type LoadoutResult = { ok: true; safe: SafeData; loadout: SavedLoadout } | { ok: false; reason: string };

/** Saves the current firearm + ammo with the draft values. Refuses when there is no valid pair or the pair fails a safety rule. */
export function saveCurrentAsLoadout(safe: SafeData, session: Pick<Session, "gunId" | "loadId">, draft: LoadoutDraft, now = Date.now()): LoadoutResult {
  if (!session.gunId || !session.loadId) return { ok: false, reason: "Pick a firearm and ammo on Rig > Firearm first, then save them as a loadout." };
  const check = checkLoadoutPair(safe, session.gunId, session.loadId);
  if (!check.ok) return { ok: false, reason: "This setup can't be saved as a loadout. " + check.reason };
  if (safe.loadouts.length >= MAX_LOADOUTS) return { ok: false, reason: "You have " + MAX_LOADOUTS + " loadouts. Delete one before saving another." };
  const c = clampDraft(draft, check.gun);
  const loadout: SavedLoadout = {
    id: newLoadoutId(),
    name: c.name || nextDefaultRigName(safe, check.gun),
    gunId: check.gun.id,
    loadId: check.load.id,
    ...(c.opticKind === "open" ? { opticKind: "open" } : {}),
    ...(c.scopeId ? { scopeId: c.scopeId } : {}),
    ...(c.scopeName ? { scopeName: c.scopeName } : {}),
    sightHeightIn: c.sightHeightIn,
    zeroYd: c.zeroYd,
    turretUnit: c.turretUnit,
    clickSize: c.clickSize,
    ...(c.notes ? { notes: c.notes } : {}),
    updatedAt: now,
  };
  const ownedIds = !check.gun.custom && !safe.ownedIds.includes(check.gun.id) ? [...safe.ownedIds, check.gun.id] : safe.ownedIds;
  return { ok: true, safe: { ...safe, ownedIds, loadouts: [...safe.loadouts, loadout] }, loadout };
}

/** Edits a loadout's label and setup values. The firearm and ammo stay the same. */
export function editLoadout(safe: SafeData, id: string, draft: LoadoutDraft, now = Date.now()): LoadoutResult {
  const current = safe.loadouts.find((l) => l.id === id);
  if (!current) return { ok: false, reason: "That loadout is no longer saved." };
  const gun = libraryGuns(safe).find((g) => g.id === current.gunId);
  const fallbackGun = gun ?? ({ sh: current.sightHeightIn, zero: current.zeroYd, unit: current.turretUnit, click: current.clickSize } as Gun);
  const c = clampDraft(draft, fallbackGun);
  const next: SavedLoadout = {
    id: current.id,
    name: c.name || current.name,
    gunId: current.gunId,
    loadId: current.loadId,
    ...(c.opticKind === "open" ? { opticKind: "open" } : {}),
    ...(c.scopeId ? { scopeId: c.scopeId } : {}),
    ...(c.scopeName ? { scopeName: c.scopeName } : {}),
    sightHeightIn: c.sightHeightIn,
    zeroYd: c.zeroYd,
    turretUnit: c.turretUnit,
    clickSize: c.clickSize,
    ...(c.notes ? { notes: c.notes } : {}),
    updatedAt: now,
  };
  return { ok: true, safe: { ...safe, loadouts: safe.loadouts.map((l) => (l.id === id ? next : l)) }, loadout: next };
}

/**
 * Clears only the working optic/sight fields stored for a firearm (written when a saved rig was loaded).
 * Saved muzzle velocity and plain notes are kept; the entry is dropped when nothing else is stored.
 * Saved rigs are never changed.
 */
export function clearGunOpticNote(safe: SafeData, gunId: string): SafeData {
  const note = safe.notes[gunId];
  if (!gunId || !note) return safe;
  const notes = { ...safe.notes };
  if (!note.customMv && !note.notes) {
    delete notes[gunId];
  } else {
    notes[gunId] = { ...note, opticKind: "scoped", scopeId: "", scopeName: "", sightHeightIn: "", zeroYd: "", clickValue: "", turretUnit: "" };
  }
  return { ...safe, notes };
}

export const clearOpticFromNote = clearGunOpticNote;

function numEq(text: string | undefined, n: number): boolean {
  const v = parseFloat(text ?? "");
  return Number.isFinite(v) && Math.abs(v - n) <= 0.001;
}

/** True when the firearm's working note still holds the optic/sight values of this saved rig. */
function noteMatchesRigOptic(note: GunNote | undefined, lo: SavedLoadout): boolean {
  if (!note) return false;
  const kind = note.opticKind === "open" ? "open" : "scoped";
  const loKind = lo.opticKind === "open" ? "open" : "scoped";
  if (kind !== loKind) return false;
  if (loKind === "scoped" && !sameScope(lo, note)) return false;
  return numEq(note.sightHeightIn, lo.sightHeightIn) && numEq(note.zeroYd, lo.zeroYd);
}

export function deleteLoadout(safe: SafeData, id: string): SafeData {
  const lo = safe.loadouts.find((l) => l.id === id);
  if (!lo) return safe;
  const next: SafeData = { ...safe, loadouts: safe.loadouts.filter((l) => l.id !== id) };
  const others = next.loadouts.filter((l) => l.gunId === lo.gunId);
  // No saved rigs left for this firearm: its working optic copy is stale, so start fresh, and the firearm
  // also leaves My Safe so it does not reappear under "Other firearms in My Safe".
  if (others.length === 0) {
    const cleared = clearGunOpticNote(next, lo.gunId);
    return { ...cleared, ownedIds: cleared.ownedIds.filter((id) => id !== lo.gunId) };
  }
  // Other rigs remain: only clear the working copy when it still matches the deleted rig and no remaining rig uses it.
  const note = next.notes[lo.gunId];
  if (noteMatchesRigOptic(note, lo) && !others.some((o) => noteMatchesRigOptic(note, o))) return clearGunOpticNote(next, lo.gunId);
  return next;
}

/**
 * True when deleting this saved rig should also clear the firearm and ammo selected on Rig > Firearm:
 * it is the active rig, or no rig is active but the current firearm and ammo are exactly this rig's.
 */
export function deletedRigClearsSelection(session: Pick<Session, "gunId" | "loadId" | "activeLoadoutId">, lo: SavedLoadout): boolean {
  if (session.activeLoadoutId === lo.id) return true;
  return !session.activeLoadoutId && Boolean(lo.gunId) && session.gunId === lo.gunId && session.loadId === lo.loadId;
}

export type ApplyResult =
  | { ok: true; safe: SafeData; session: Partial<Session>; loadout: SavedLoadout }
  | { ok: false; reason: string };

/**
 * Loads a saved loadout: firearm, ammo, sight height, zero, turret unit, and click size, and marks it active.
 * Refuses (and changes nothing) when the firearm or ammo was deleted or the pair fails a safety rule.
 */
export function applyLoadout(safe: SafeData, session: Session, id: string): ApplyResult {
  const lo = safe.loadouts.find((l) => l.id === id);
  if (!lo) return { ok: false, reason: "That loadout is no longer saved." };
  const check = checkLoadoutPair(safe, lo.gunId, lo.loadId);
  if (!check.ok) return { ok: false, reason: "\"" + lo.name + "\" was not loaded. " + check.reason };
  const nextSafe: SafeData = {
    ...safe,
    notes: writeGunNote(safe.notes, lo.gunId, {
      opticKind: lo.opticKind === "open" ? "open" : "scoped",
      scopeId: lo.opticKind === "open" ? "" : (lo.scopeId ?? ""),
      scopeName: lo.opticKind === "open" ? "" : (lo.scopeName ?? ""),
      sightHeightIn: numText(clampTo("sightHeightIn", lo.sightHeightIn)),
      zeroYd: numText(clampTo("zeroYd", lo.zeroYd)),
      clickValue: numText(clampTo("clickValue", lo.clickSize)),
      turretUnit: lo.turretUnit,
    }),
  };
  const patch: Partial<Session> = {
    gunId: lo.gunId,
    loadId: lo.loadId,
    activeLoadoutId: lo.id,
    ...(session.gunId !== lo.gunId ? { compareGunId: lo.gunId, compareLoadId: "" } : {}),
  };
  return { ok: true, safe: nextSafe, session: patch, loadout: lo };
}

/**
 * The active loadout, but only while it still matches the firearm and ammo in use and still passes every safety rule.
 * Anything else returns null, so a stale loadout name is never shown.
 */
export function activeLoadout(safe: SafeData, session: Pick<Session, "gunId" | "loadId" | "activeLoadoutId">): SavedLoadout | null {
  if (!session.activeLoadoutId) return null;
  const lo = safe.loadouts.find((l) => l.id === session.activeLoadoutId);
  if (!lo || lo.gunId !== session.gunId || lo.loadId !== session.loadId) return null;
  return checkLoadoutPair(safe, lo.gunId, lo.loadId).ok ? lo : null;
}

const MATCH_TOLERANCE = 0.001;

function near(a: number, b: number): boolean {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= MATCH_TOLERANCE;
}

function sameScope(lo: SavedLoadout, note: GunNote | undefined): boolean {
  const loId = (lo.scopeId ?? "").trim();
  const noteId = (note?.scopeId ?? "").trim();
  if (loId && noteId) return loId === noteId;
  return (lo.scopeName ?? "").trim().toLowerCase() === (note?.scopeName ?? "").trim().toLowerCase();
}

/**
 * Returns the saved rig in My Safe that the current manual setup already matches (same firearm, ammo, optic kind,
 * scope, sight height, and zero; plus turret unit and click size for scoped rigs), or null when the setup is new
 * or has been changed. Blank sight/zero/click fields use the same defaults the app uses for the DOPE card.
 * Used to hide "Save to My Safe" until the setup differs from what is already saved.
 */
export function matchesSavedLoadout(safe: SafeData, gun: Gun | null | undefined, load: Load | null | undefined, note: GunNote | undefined): SavedLoadout | null {
  if (!gun || !load) return null;
  const kind: OpticKind = note?.opticKind === "open" ? "open" : "scoped";
  const shaped = applyNote(gun, note);
  const zero = zeroFor(gun, note);
  for (const lo of safe.loadouts) {
    if (lo.gunId !== gun.id || lo.loadId !== load.id) continue;
    const loKind: OpticKind = lo.opticKind === "open" ? "open" : "scoped";
    if (loKind !== kind) continue;
    if (!near(lo.sightHeightIn, shaped.sh) || !near(lo.zeroYd, zero)) continue;
    if (kind === "scoped") {
      if (!sameScope(lo, note)) continue;
      if (lo.turretUnit !== shaped.unit || !near(lo.clickSize, shaped.click)) continue;
    }
    if (!checkLoadoutPair(safe, lo.gunId, lo.loadId).ok) continue;
    return lo;
  }
  return null;
}

/** Short label for the active loadout chip, e.g. "Deer Rig · Leupold VX-3HD". */
export function loadoutLabel(lo: SavedLoadout): string {
  if (lo.opticKind === "open") return lo.name + " · Open sights";
  return lo.scopeName && lo.scopeName !== lo.name ? lo.name + " · " + lo.scopeName : lo.name;
}

// ---------- Guided next-step highlights ----------

export type GuidedTarget = "firearm" | "ammo" | "compare-firearm" | "compare-ammo" | "sight-distance" | "sight-vertical" | "sight-horizontal" | null;

function filledNumber(v: string, positive = false): boolean {
  const t = v.trim();
  if (t === "") return false;
  const n = parseFloat(t);
  return Number.isFinite(n) && (!positive || n > 0);
}

/** Rig > Firearm: firearm first, then ammo. */
export function guidedSetup(enabled: boolean, hasGun: boolean, hasLoad: boolean): GuidedTarget {
  if (!enabled) return null;
  if (!hasGun) return "firearm";
  if (!hasLoad) return "ammo";
  return null;
}

/** Rig > Compare: compare firearm first, then compare ammo. */
export function guidedCompare(enabled: boolean, hasMainPair: boolean, hasCompareGun: boolean, hasCompareLoad: boolean): GuidedTarget {
  if (!enabled || !hasMainPair) return null;
  if (!hasCompareGun) return "compare-firearm";
  if (!hasCompareLoad) return "compare-ammo";
  return null;
}

/** Rig > Sight-in: group distance, then vertical offset, then horizontal offset. */
export function guidedSight(enabled: boolean, hasGun: boolean, sightRange: string, sightLow: string, sightRight: string): GuidedTarget {
  if (!enabled || !hasGun) return null;
  if (!filledNumber(sightRange, true)) return "sight-distance";
  if (!filledNumber(sightLow)) return "sight-vertical";
  if (!filledNumber(sightRight)) return "sight-horizontal";
  return null;
}

// ---------- Custom firearm / load deletion and saved rigs ----------

/** Saved rigs that use a custom firearm (by gunId) or a custom load (by loadId). */
export function savedRigsUsing(safe: Pick<SafeData, "loadouts">, ref: { gunId?: string; loadId?: string }): SavedLoadout[] {
  return safe.loadouts.filter((lo) => (ref.gunId != null && lo.gunId === ref.gunId) || (ref.loadId != null && lo.loadId === ref.loadId));
}

/**
 * Removes a custom firearm or custom load together with every saved rig that used it, so My Safe never keeps
 * orphaned rig cards. Returns the cleaned safe and the ids of the removed saved rigs.
 */
export function deleteCustomItemWithRigs(safe: SafeData, ref: { gunId?: string; loadId?: string }): { safe: SafeData; removedRigIds: string[] } {
  const removedRigIds = savedRigsUsing(safe, ref).map((lo) => lo.id);
  const loadouts = safe.loadouts.filter((lo) => !removedRigIds.includes(lo.id));
  if (ref.gunId != null) {
    const id = ref.gunId;
    const notes = { ...safe.notes };
    delete notes[id];
    const loadData = { ...safe.loadData };
    delete loadData[id];
    return {
      safe: { ...safe, customGuns: safe.customGuns.filter((x) => x.id !== id), hpAccepted: safe.hpAccepted.filter((x) => x !== id), ownedIds: safe.ownedIds.filter((x) => x !== id), notes, loadData, loadouts },
      removedRigIds,
    };
  }
  if (ref.loadId != null) {
    const id = ref.loadId;
    const minExp = { ...safe.minExp };
    delete minExp[id];
    return { safe: { ...safe, customLoads: safe.customLoads.filter((x) => x.id !== id), minExp, loadouts }, removedRigIds };
  }
  return { safe, removedRigIds };
}

// ---------- My Safe rig choices and near-match labels ----------

/** Optic text for a saved rig: the scope name, or "Open sights". */
export function rigOpticText(lo: Pick<SavedLoadout, "opticKind" | "scopeName">): string {
  if (lo.opticKind === "open") return "Open sights";
  return (lo.scopeName ?? "").trim() || "Scope";
}

/** Zero text for a saved rig in the user's distance unit, e.g. "100 yd zero". */
export function rigZeroText(zeroYd: number, distUnit: "yd" | "m"): string {
  return String(Math.round(displayDist(zeroYd, distUnit) * 10) / 10) + " " + distUnit + " zero";
}

export type SafeRigFilters = { caliber: string; maker: string; gunSearch: string; loadSearch: string };
export type SafeRigChoice = { lo: SavedLoadout; gun: Gun; load: Load };

/**
 * Everything Rig > Firearm lists when My Safe is chosen: every valid saved rig (passes the safety gate) that matches
 * the caliber, maker, firearm search, and ammo search, plus owned firearms that have no saved rig yet and match the
 * same filters. Each near-match saved rig is its own choice, so the right one can be picked.
 */
export function safeRigChoices(safe: SafeData, filters: SafeRigFilters): { rigs: SafeRigChoice[]; firearmOnly: Gun[] } {
  const guns = libraryGuns(safe);
  const makerOk = (g: Gun) => !filters.maker || filters.maker === "All" || g.maker === filters.maker;
  const calOk = (g: Gun) => !filters.caliber || calibersMatch(g.cal, filters.caliber);
  const rigs: SafeRigChoice[] = [];
  for (const lo of safe.loadouts) {
    const check = checkLoadoutPair(safe, lo.gunId, lo.loadId);
    if (!check.ok) continue;
    const { gun, load } = check;
    if (!calOk(gun) || !makerOk(gun)) continue;
    if (!matchesSearch(lo.name + " " + gun.name + " " + gun.maker + " " + gun.cal + " " + (lo.scopeName ?? ""), filters.gunSearch)) continue;
    if (!matchesSearch(load.name + " " + load.cal + " " + load.type, filters.loadSearch)) continue;
    rigs.push({ lo, gun, load });
  }
  // A firearm counts as having a saved rig when any of its rigs passes the safety gate.
  const gunsWithRigs = new Set(safe.loadouts.filter((lo) => checkLoadoutPair(safe, lo.gunId, lo.loadId).ok).map((lo) => lo.gunId));
  const firearmOnly = guns.filter(
    (g) =>
      (g.custom || safe.ownedIds.includes(g.id)) &&
      !gunsWithRigs.has(g.id) &&
      calOk(g) &&
      makerOk(g) &&
      matchesSearch(g.name + " " + g.maker + " " + g.cal, filters.gunSearch) &&
      // An ammo search looks for saved ammo; firearms without a saved rig have none.
      !filters.loadSearch.trim(),
  );
  return { rigs, firearmOnly };
}

/**
 * Hunting launch "Other firearms in My Safe": owned firearms that have no valid saved rig yet.
 * A firearm with a saved rig is already offered above as a Saved Rig (with its scope, sight height, and zero),
 * so listing it again would duplicate it and load it with default optic values.
 */
export function otherSafeFirearms<T extends { id: string }>(guns: T[], ownedIds: readonly string[], rigGunIds: readonly string[]): T[] {
  const withRigs = new Set(rigGunIds);
  return guns.filter((g) => ownedIds.includes(g.id) && !withRigs.has(g.id));
}

/** True when the rig name already names the firearm, so repeating the firearm would be redundant. */
export function rigNameIncludesGun(name: string, gunName: string): boolean {
  const n = name.trim().toLowerCase();
  const g = gunName.trim().toLowerCase();
  return !!g && n.includes(g);
}

/**
 * Labels for the Quick-load chips. When two or more valid rigs share the same firearm (or the same name), each label
 * adds the ammo, plus the optic or zero when those differ among that firearm's rigs, plus the firearm when the same
 * name is used on different firearms, so near matches can be told apart at a glance.
 */
export function quickLoadChipLabels(safe: SafeData, rigs: SavedLoadout[], distUnit: "yd" | "m"): Map<string, string> {
  const guns = libraryGuns(safe);
  const loads = libraryLoads(safe);
  const out = new Map<string, string>();
  const nameKey = (lo: SavedLoadout) => lo.name.trim().toLowerCase();
  for (const lo of rigs) {
    const base = loadoutLabel(lo);
    const sameGun = rigs.filter((r) => r.gunId === lo.gunId);
    const sameName = rigs.filter((r) => nameKey(r) === nameKey(lo));
    if (sameGun.length < 2 && sameName.length < 2) {
      out.set(lo.id, base);
      continue;
    }
    const parts = [base];
    const gun = guns.find((g) => g.id === lo.gunId);
    if (sameName.some((r) => r.gunId !== lo.gunId) && gun && !rigNameIncludesGun(lo.name, gun.name)) parts.push(gun.name);
    const load = loads.find((l) => l.id === lo.loadId);
    if (load) parts.push(load.name);
    if (sameGun.length >= 2) {
      const optics = new Set(sameGun.map(rigOpticText));
      const optic = rigOpticText(lo);
      if (optics.size > 1 && !base.includes(optic)) parts.push(optic);
      if (new Set(sameGun.map((r) => r.zeroYd)).size > 1) parts.push(rigZeroText(lo.zeroYd, distUnit));
    }
    out.set(lo.id, parts.join(" · "));
  }
  return out;
}
