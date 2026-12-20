import { GAME, XPR_ID, compatibleLoads, gunById, chamberFromCalLabel, canonicalCaliber, customLoadSpeedCheck, is223Family, libraryGuns, libraryLoads, preferredLoad, type Chamber, type CustomGunData, type CustomLoadData, type LoadKind } from "./ballistics/catalog";
import { clampTo } from "./limits";
import { checkPair, savedSpeedBlock } from "./ballistics/safety";
import type { AdjUnit, DistUnit, PressureUnit, TempUnit, WindUnit } from "./units";

export const SETTINGS_KEY = "field-dope-settings";
export const SAFE_KEY = "field-dope-safe";
export const SESSION_KEY = "field-dope-session";

/** Auto follows the iPhone light or dark setting. "light" is shown as Sun, "dawn" as Red-night. */
export type ThemeChoice = "auto" | "light" | "dark" | "dawn";
export const THEME_CHOICES: ThemeChoice[] = ["auto", "light", "dark", "dawn"];
export type StartupMode = "last" | "blank";
export type ListMode = "safe" | "library";
export type GameMode = "mine" | "all";
export type TabId = "hold" | "card" | "rig" | "game" | "more";
/** Sub-screens on the Rig tab. */
export type RigView = "setup" | "safe" | "compare" | "sight";
/** Sub-screens on the Card tab (stored in Session.tool). */
export type CardView = "table" | "chart" | "reticle";
export type DopeTool = "hold" | "chart" | "table" | "compare" | "sight" | "reticle";

export type WeatherSource = "auto" | "manual";
export type WeatherRefreshMin = 0 | 5 | 10 | 15 | 30 | 60;

export const WEATHER_REFRESH_OPTIONS: WeatherRefreshMin[] = [0, 5, 10, 15, 30, 60];
export type CompassMode = "live" | "manual";

export type Settings = {
  startup: StartupMode;
  theme: ThemeChoice;
  firearmList: ListMode;
  gameList: GameMode;
  tempUnit: TempUnit;
  distUnit: DistUnit;
  adjUnit: AdjUnit;
  windUnit: WindUnit;
  pressureUnit: PressureUnit;
  weatherSource: WeatherSource;
  weatherRefreshMin: WeatherRefreshMin;
  compassMode: CompassMode;
  lockFirearm: boolean;
  lockWeather: boolean;
  lockCompass: boolean;
  appMode: AppMode;
  keepAwake: boolean;
  /** Highlight the next required field on Rig, Compare, and Sight-in. */
  guidedHighlights: boolean;
};

export type OpticKind = "open" | "scoped";

/** A saved loadout: firearm, ammo, optic/scope setup, and sight setup to restore in one tap. */
export type SavedLoadout = {
  id: string;
  name: string;
  gunId: string;
  loadId: string;
  opticKind?: OpticKind;
  scopeId?: string;
  scopeName?: string;
  sightHeightIn: number;
  zeroYd: number;
  turretUnit: "MOA" | "MIL";
  clickSize: number;
  notes?: string;
  updatedAt: number;
};

export type GunNote = {
  zeroYd: string;
  sightHeightIn: string;
  customMv: string;
  clickValue: string;
  turretUnit: "" | "MOA" | "MIL";
  notes: string;
  opticKind?: OpticKind;
  scopeId?: string;
  scopeName?: string;
};

export type AppMode = "hunting" | "range";
/** chronoMv: measured speed. trueMv: speed from truing (wins over chrono). Both are 59°F values. */
export type LoadTune = { chronoMv?: string; moa?: string; trueMv?: string; trueFrom?: string };

export type SafeData = {
  ownedIds: string[];
  caliber: string | null;
  notes: Record<string, GunNote>;
  myGameIds: string[];
  loadData: Record<string, Record<string, LoadTune>>;
  /** User-set minimum expansion speed (fps) per load id. */
  minExp: Record<string, string>;
  /** Custom firearms whose one-time high-pressure disclaimer was accepted (reserved for custom firearms). */
  hpAccepted: string[];
  customGuns: CustomGunData[];
  customLoads: CustomLoadData[];
  /** Saved loadouts: a named firearm + ammo + scope setup. */
  loadouts: SavedLoadout[];
};

export type Session = {
  gunId: string;
  loadId: string;
  compareGunId: string;
  compareLoadId: string;
  wind: string;
  shootingDeg: number;
  windFromDeg: number;
  humidity: string;
  incline: string;
  temp: string;
  alt: string;
  pressure: string;
  maxRange: string;
  region: string;
  recommendedOnly: boolean;
  quickRange: string;
  vitalIn: string;
  sightRange: string;
  sightLow: string;
  sightRight: string;
  sightVert: "high" | "low";
  sightHoriz: "right" | "left";
  weatherOverride: boolean;
  compassOverride: boolean;
  tab: TabId;
  tool: DopeTool;
  rigView: RigView;
  tableStep: string;
  distBasis: "los" | "horizontal";
  makerFilter: string;
  gunSearch: string;
  loadSearch: string;
  trueRange: string;
  trueObserved: string;
  trueKind: "angle" | "drop";
  /** The one animal chosen for today in Hunting mode, or "" for none. */
  targetGameId: string;
  /** The saved loadout last loaded, while its firearm and ammo are still the ones in use. */
  activeLoadoutId: string | null;
};

export const DEFAULT_SETTINGS: Settings = {
  startup: "last",
  theme: "auto",
  firearmList: "library",
  gameList: "all",
  tempUnit: "F",
  distUnit: "yd",
  adjUnit: "MOA",
  windUnit: "mph",
    pressureUnit: "inHg",
    weatherSource: "manual",
    weatherRefreshMin: 10,
    compassMode: "manual",
    lockFirearm: false,
    lockWeather: false,
    lockCompass: false,
    appMode: "hunting",
    keepAwake: false,
    guidedHighlights: true,
  };

export function emptyNote(): GunNote {
  return { zeroYd: "", sightHeightIn: "", customMv: "", clickValue: "", turretUnit: "", notes: "", opticKind: "scoped", scopeId: "", scopeName: "" };
}

export function writeGunNote(notes: Record<string, GunNote>, id: string, patch: Partial<GunNote>): Record<string, GunNote> {
  return { ...notes, [id]: { ...(notes[id] ?? emptyNote()), ...patch } };
}

/** True when My Safe holds anything worth exporting: a saved rig, an owned firearm, a custom firearm or load, a saved firearm note or setup, or load tuning. */
export function hasSafeBackupData(safe: SafeData): boolean {
  if (safe.loadouts.length > 0 || safe.ownedIds.length > 0 || safe.customGuns.length > 0 || safe.customLoads.length > 0) return true;
  if (safe.myGameIds.length > 0) return true;
  if (Object.values(safe.notes).some((n) => n && Object.values(n).some((v) => v !== undefined && v !== null && String(v).trim() !== ""))) return true;
  if (Object.values(safe.loadData).some((byLoad) => Object.values(byLoad ?? {}).some((t) => t && Object.values(t).some((v) => v !== undefined && String(v).trim() !== "")))) return true;
  return false;
}

export const DEFAULT_SAFE: SafeData = { ownedIds: [], caliber: null, notes: {}, myGameIds: [], loadData: {}, minExp: {}, hpAccepted: [], customGuns: [], customLoads: [], loadouts: [] };

export const TABLE_RANGES = [50, 100, 200, 300, 500, 600, 800, 1000];
export const TABLE_STEPS = [10, 25, 50, 100];

/**
 * A DOPE Card table choice made in Table options stays until the firearm changes or a different saved rig is loaded;
 * then the card goes back to auto ("") so the new firearm's smart default (50 / 100 / 200 yd) shows.
 * The Truing known distance and observed amount are cleared on the same switch.
 */
export function tableResetOnSwitch(prev: Pick<Session, "gunId" | "activeLoadoutId">, patch: Partial<Session>): Partial<Session> {
  if ("maxRange" in patch || "tableStep" in patch) return patch;
  const gunSwitched = "gunId" in patch && patch.gunId !== prev.gunId;
  // A loaded saved rig always carries its firearm and ammo; saving the current rig only sets its id and keeps the table choice.
  const rigLoaded = typeof patch.activeLoadoutId === "string" && patch.activeLoadoutId !== prev.activeLoadoutId && ("gunId" in patch || "loadId" in patch);
  // Truing entries belong to the firearm they were shot with, so they clear on the same switch.
  return gunSwitched || rigLoaded ? { ...patch, maxRange: "", tableStep: "", trueRange: "", trueObserved: "" } : patch;
}

function sessionShape(gunId: string, loadId: string): Session {
  return {
    gunId,
    loadId,
    compareGunId: gunId,
    // The second Compare round starts blank.
    compareLoadId: "",
    wind: gunId ? "10" : "",
    shootingDeg: 0,
    windFromDeg: gunId ? 90 : 0,
    humidity: "50",
    incline: gunId ? "0" : "",
    temp: gunId ? "59" : "",
    alt: gunId ? "0" : "",
    pressure: gunId ? "29.92" : "",
    // Empty = auto: the DOPE Card uses the active firearm's smart default (50 / 100 / 200 yd).
    maxRange: "",
    region: "All",
    recommendedOnly: false,
    // Empty: no distance chosen yet, so Hold shows the smart default for the mode and firearm.
    quickRange: "",
    vitalIn: "6",
    // Sight-in starts blank; the screen shows gray examples only.
    sightRange: "",
    sightLow: "",
    sightRight: "",
    sightVert: "low",
    sightHoriz: "right",
    weatherOverride: false,
    compassOverride: false,
    tab: gunId ? "hold" : "rig",
    tool: "table",
    rigView: "setup",
    // Empty = auto: 10 yd rows for handguns, 25 yd rows otherwise.
    tableStep: "",
    distBasis: "los",
    makerFilter: "All",
    gunSearch: "",
    loadSearch: "",
    // Blank by default: Truing shows a 1.5x-zero placeholder so a distance you did not shoot is never pre-filled.
    trueRange: "",
    trueObserved: "",
    trueKind: "angle",
    targetGameId: "",
    activeLoadoutId: null,
  };
}

export function filledSession(): Session {
  const gun = gunById(XPR_ID);
  const load = preferredLoad(gun);
  return sessionShape(gun.id, load?.id ?? "");
}

export function blankSession(): Session {
  return sessionShape("", "");
}

const TABS: TabId[] = ["hold", "card", "rig", "game", "more"];
const TOOLS: DopeTool[] = ["hold", "chart", "table", "compare", "sight", "reticle"];
const RIG_VIEWS: RigView[] = ["setup", "safe", "compare", "sight"];

/**
 * Where each screen of the old five-tab layout (Inputs, DOPE and its tools, Game, Safe, Settings) lives now.
 * Used to move a saved session to the new tabs, and listed in the What's New notes.
 */
export const NAV_MAP: { old: string; tab: TabId; view?: RigView | CardView; label: string }[] = [
  { old: "Inputs: firearm, ammo, zero, chrono and accuracy", tab: "rig", view: "setup", label: "Rig > Firearm" },
  { old: "Inputs: wind, shot angle, weather, compass", tab: "hold", label: "Conditions sheet (Hold, Card, or Rig)" },
  { old: "DOPE > Hold", tab: "hold", label: "Hold" },
  { old: "DOPE > Chart", tab: "card", view: "chart", label: "Card > Chart" },
  { old: "DOPE > Table (pocket card, PDF, CSV)", tab: "card", view: "table", label: "Card > Table" },
  { old: "DOPE > Reticle", tab: "hold", label: "Hold > Reticle" },
  { old: "DOPE > Compare", tab: "rig", view: "compare", label: "Rig > Compare" },
  { old: "DOPE > Sight-in and truing", tab: "rig", view: "sight", label: "Rig > Sight-in" },
  { old: "Game", tab: "game", label: "Game" },
  { old: "Safe (My Safe, your own firearms and loads, coverage)", tab: "rig", view: "safe", label: "Rig > My Safe" },
  { old: "Settings (units, theme, locks, weather, backup)", tab: "more", label: "More" },
];

/** Moves a saved tab (old or new layout) to the new tabs. */
export function migrateNav(tab: unknown, tool: unknown, rigView?: unknown): { tab: TabId; tool: DopeTool; rigView: RigView } {
  const t = TOOLS.includes(tool as DopeTool) ? (tool as DopeTool) : "table";
  const rv: RigView = rigView === "loadouts" ? "safe" : RIG_VIEWS.includes(rigView as RigView) ? (rigView as RigView) : "setup";
  const card = (x: DopeTool): DopeTool => (x === "chart" || x === "table" || x === "reticle" ? x : "table");
  if (TABS.includes(tab as TabId)) return { tab: tab as TabId, tool: card(t), rigView: rv };
  switch (tab) {
    case "setup":
      return { tab: "rig", tool: card(t), rigView: "setup" };
    case "safe":
      return { tab: "rig", tool: card(t), rigView: "safe" };
    case "settings":
      return { tab: "more", tool: card(t), rigView: rv };
    case "dope":
      if (t === "compare" || t === "sight") return { tab: "rig", tool: "table", rigView: t };
      if (t === "hold") return { tab: "hold", tool: "table", rigView: rv };
      return { tab: "card", tool: t, rigView: rv };
    default:
      return { tab: "hold", tool: card(t), rigView: rv };
  }
}

/** The palette to paint: Auto follows the iPhone appearance. */
export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): "light" | "dark" | "dawn" {
  if (choice === "auto") return prefersDark ? "dark" : "light";
  return choice;
}

/** Set once settings have been saved by v1.2 or later; before that, Light was only the default, so it becomes Auto. */
export const THEME_MIGRATION_KEY = "field-dope-theme-v2";

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function asObject<T>(value: unknown): T | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as T) : null;
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : undefined);

export function loadSettings(): Settings {
  const settings = sanitizeSettings(readJson<unknown>(SETTINGS_KEY));
  let migrated = false;
  try {
    migrated = localStorage.getItem(THEME_MIGRATION_KEY) === "1";
  } catch {
    migrated = false;
  }
  return migrated ? settings : migrateTheme(settings);
}

/** Older versions saved Light as the default for everyone, so a saved Light from before v1.2 becomes Auto. */
export function migrateTheme(settings: Settings): Settings {
  return settings.theme === "light" ? { ...settings, theme: "auto" } : settings;
}

export function sanitizeSettings(input: unknown): Settings {
  const raw = asObject<Partial<Settings>>(input);
  const theme: ThemeChoice = THEME_CHOICES.includes(raw?.theme as ThemeChoice) ? (raw!.theme as ThemeChoice) : "auto";
  return {
    startup: raw?.startup === "blank" ? "blank" : "last",
    theme,
    firearmList: raw?.firearmList === "safe" ? "safe" : "library",
    gameList: raw?.gameList === "mine" ? "mine" : "all",
    tempUnit: raw?.tempUnit === "C" ? "C" : "F",
    distUnit: raw?.distUnit === "m" ? "m" : "yd",
    adjUnit: raw?.adjUnit === "MIL" ? "MIL" : "MOA",
    windUnit: raw?.windUnit === "kmh" ? "kmh" : "mph",
    pressureUnit: raw?.pressureUnit === "hPa" ? "hPa" : "inHg",
    weatherSource: raw?.weatherSource === "auto" ? "auto" : "manual",
    weatherRefreshMin: WEATHER_REFRESH_OPTIONS.includes(Number(raw?.weatherRefreshMin) as WeatherRefreshMin) ? (Number(raw?.weatherRefreshMin) as WeatherRefreshMin) : 10,
    compassMode: raw?.compassMode === "live" ? "live" : "manual",
    lockFirearm: raw?.lockFirearm === true,
    lockWeather: raw?.lockWeather === true,
    lockCompass: raw?.lockCompass === true,
    appMode: raw?.appMode === "range" ? "range" : "hunting",
    keepAwake: raw?.keepAwake === true,
    // On unless the user turned it off; older saves and backups have no value.
    guidedHighlights: raw?.guidedHighlights !== false,
  };
}

/**
 * Built-in firearms that were listed twice and later merged into one entry.
 * Saved data that still points at a removed id is moved to the kept id when it is loaded.
 */
export const MERGED_GUN_IDS: ReadonlyMap<string, string> = new Map([["f-079", "f-078"], ["f-055", "f-054"], ["f-038", "f-037"]]);

export function currentGunId(id: string): string {
  return MERGED_GUN_IDS.get(id) ?? id;
}

const isMergedGunId = (id: string): boolean => MERGED_GUN_IDS.has(id);

export function loadSafe(): SafeData {
  return sanitizeSafe(readJson<unknown>(SAFE_KEY));
}

export function sanitizeSafe(input: unknown): SafeData {
  const raw = asObject<Partial<SafeData>>(input);
  const customGuns = sanitizeCustomGuns(raw?.customGuns);
  const customLoads = sanitizeCustomLoads(raw?.customLoads);
  const known = libraryGuns({ customGuns });
  const ownedIds = Array.isArray(raw?.ownedIds)
    ? [...new Set(raw.ownedIds.map((id) => (typeof id === "string" ? currentGunId(id) : id)).filter((id) => known.some((g) => g.id === id)))]
    : [];
  const myGameIds = Array.isArray(raw?.myGameIds) ? [...new Set(raw.myGameIds.filter((id): id is string => typeof id === "string" && GAME.some((g) => g.id === id)))] : [];
  const legacyCalibers = (raw as { calibers?: unknown } | null)?.calibers;
  let caliber: string | null = null;
  if (typeof raw?.caliber === "string" && raw.caliber) caliber = raw.caliber;
  else if (Array.isArray(legacyCalibers) && legacyCalibers.length === 1 && typeof legacyCalibers[0] === "string") caliber = legacyCalibers[0];
  const notes: Record<string, GunNote> = {};
  if (raw?.notes && typeof raw.notes === "object") {
    // Entries saved under a kept id are read first, so they win over a merged copy of the same firearm.
    const noteEntries = Object.entries(raw.notes).sort(([a], [b]) => Number(isMergedGunId(a)) - Number(isMergedGunId(b)));
    for (const [rawId, value] of noteEntries) {
      const id = currentGunId(rawId);
      const note = asObject<Record<string, unknown>>(value);
      if (!known.some((g) => g.id === id) || !note || notes[id]) continue;
      notes[id] = {
        zeroYd: str(note.zeroYd) ?? "",
        sightHeightIn: str(note.sightHeightIn) ?? "",
        customMv: str(note.customMv) ?? "",
        clickValue: str(note.clickValue) ?? "",
        turretUnit: note.turretUnit === "MOA" || note.turretUnit === "MIL" ? note.turretUnit : "",
        notes: str(note.notes) ?? "",
        opticKind: note.opticKind === "open" ? "open" : "scoped",
        scopeId: cleanLoadoutText(note.scopeId, 32),
        scopeName: cleanLoadoutText(note.scopeName, 60),
      };
    }
  }
  const loadData: SafeData["loadData"] = {};
  if (raw?.loadData && typeof raw.loadData === "object") {
    const tuneEntries = Object.entries(raw.loadData).sort(([a], [b]) => Number(isMergedGunId(a)) - Number(isMergedGunId(b)));
    for (const [rawGunId, tunes] of tuneEntries) {
      if (!tunes || typeof tunes !== "object") continue;
      const gunId = currentGunId(rawGunId);
      if (loadData[gunId]) continue;
      loadData[gunId] = {};
      for (const [loadId, value] of Object.entries(tunes as Record<string, unknown>)) {
        const tune = asObject<Record<string, unknown>>(value);
        if (!tune) continue;
        loadData[gunId][loadId] = {
          chronoMv: str(tune.chronoMv),
          moa: str(tune.moa),
          trueMv: str(tune.trueMv),
          trueFrom: str(tune.trueFrom),
        };
      }
    }
  }
  const minExp: Record<string, string> = {};
  const rawMin = asObject<Record<string, unknown>>(raw?.minExp);
  if (rawMin) for (const [id, v] of Object.entries(rawMin)) if (libraryLoads({ customLoads }).some((l) => l.id === id) && str(v) != null) minExp[id] = str(v)!;
  // Only custom firearms can carry a disclaimer acceptance; built-in firearms never do.
  // Only modern custom firearms can carry a disclaimer acceptance; built-in or standard-pressure ones never do.
  const hpAccepted = Array.isArray(raw?.hpAccepted)
    ? [...new Set(raw.hpAccepted.map((id) => (typeof id === "string" ? currentGunId(id) : id)).filter((id): id is string => typeof id === "string" && customGuns.some((g) => g.id === id && g.std === false)))]
    : [];
  const base: SafeData = { ownedIds, caliber, notes, myGameIds, loadData, minExp, hpAccepted, customGuns, customLoads, loadouts: [] };
  const rawLoadouts = (raw as { loadouts?: unknown } | null)?.loadouts;
  const loadouts = Array.isArray(rawLoadouts)
    ? rawLoadouts.map((item) => {
        const r = asObject<Record<string, unknown>>(item);
        return r && typeof r.gunId === "string" && isMergedGunId(r.gunId) ? { ...r, gunId: currentGunId(r.gunId) } : item;
      })
    : rawLoadouts;
  return { ...base, loadouts: sanitizeLoadouts(loadouts, base) };
}

export function readLoadTune(safe: SafeData, gunId: string, loadId: string): LoadTune {
  return safe.loadData[gunId]?.[loadId] ?? {};
}

export function writeLoadTune(safe: SafeData, gunId: string, loadId: string, patch: LoadTune): SafeData {
  const current = safe.loadData[gunId]?.[loadId] ?? {};
  return {
    ...safe,
    loadData: {
      ...safe.loadData,
      [gunId]: { ...(safe.loadData[gunId] ?? {}), [loadId]: { ...current, ...patch } },
    },
  };
}

function wrapDeg(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return ((n % 360) + 360) % 360;
}

export function resolveStartupSession(settings: Settings, input: Partial<Session> | null, safe?: Pick<SafeData, "customGuns" | "customLoads"> | null): Session {
  if (settings.startup === "blank") return blankSession();
  const storedInput = asObject<Partial<Session>>(input);
  const stored: Partial<Session> | null = storedInput
    ? {
        ...storedInput,
        ...(typeof storedInput.gunId === "string" ? { gunId: currentGunId(storedInput.gunId) } : {}),
        ...(typeof storedInput.compareGunId === "string" ? { compareGunId: currentGunId(storedInput.compareGunId) } : {}),
      }
    : storedInput;
  const guns = libraryGuns(safe);
  const pool = libraryLoads(safe);
  if (!stored?.gunId || !guns.some((g) => g.id === stored.gunId)) return blankSession();
  const gun = guns.find((g) => g.id === stored.gunId)!;
  const loads = compatibleLoads(gun, pool);
  // An empty saved ammo stays empty: picking a firearm no longer fills in ammo.
  // A saved ammo that no longer fits stays empty: ammo is never filled in for the user.
  const load = typeof stored.loadId === "string" ? loads.find((l) => l.id === stored.loadId) : loads[0];
  if (!load && stored.loadId !== "") return { ...blankSession(), gunId: gun.id, compareGunId: gun.id };
  // An intentionally cleared Compare (compareGunId "") stays blank; only a missing value falls back to the firearm.
  const compareGun = stored.compareGunId === "" ? undefined : guns.find((g) => g.id === stored.compareGunId) ?? gun;
  const compareLoads = compareGun ? compatibleLoads(compareGun, pool) : [];
  // Older builds auto-filled Compare with the current pair; that copy is dropped so the second round starts blank.
  const autoFilled = load != null && compareGun?.id === gun.id && stored.compareLoadId === load.id;
  const compareLoad = autoFilled ? undefined : compareLoads.find((l) => l.id === stored.compareLoadId);
  const legacyHour = (stored as { windHour?: number }).windHour;
  const legacyWind = typeof stored.windFromDeg === "number" ? stored.windFromDeg : clockHourToDeg(Number(legacyHour));
  return {
    ...sessionShape(gun.id, load?.id ?? ""),
    ...stored,
    gunId: gun.id,
    loadId: load?.id ?? "",
    compareGunId: compareGun?.id ?? "",
    compareLoadId: compareLoad?.id ?? "",
    shootingDeg: wrapDeg(stored.shootingDeg, 0),
    windFromDeg: wrapDeg(legacyWind, 90),
    humidity: typeof stored.humidity === "string" ? stored.humidity : "50",
    sightVert: stored.sightVert === "high" ? "high" : "low",
    sightHoriz: stored.sightHoriz === "left" ? "left" : "right",
    ...migrateNav(stored.tab, stored.tool, stored.rigView),
    recommendedOnly: stored.recommendedOnly === true,
    weatherOverride: stored.weatherOverride === true,
    compassOverride: stored.compassOverride === true,
    region: typeof stored.region === "string" ? stored.region : "All",
    wind: str(stored.wind) ?? "10",
    incline: str(stored.incline) ?? "0",
    temp: str(stored.temp) ?? "59",
    alt: str(stored.alt) ?? "0",
    pressure: str(stored.pressure) ?? "29.92",
    maxRange: TABLE_RANGES.includes(Number(stored.maxRange)) ? String(Number(stored.maxRange)) : "",
    tableStep: TABLE_STEPS.includes(Number(stored.tableStep)) ? String(Number(stored.tableStep)) : "",
    distBasis: stored.distBasis === "horizontal" ? "horizontal" : "los",
    makerFilter: typeof stored.makerFilter === "string" ? stored.makerFilter : "All",
    gunSearch: typeof stored.gunSearch === "string" ? stored.gunSearch : "",
    loadSearch: typeof stored.loadSearch === "string" ? stored.loadSearch : "",
    quickRange: str(stored.quickRange) ?? "",
    vitalIn: str(stored.vitalIn) ?? "6",
    ...sightInFields(stored),
    trueRange: str(stored.trueRange) ?? "",
    trueObserved: str(stored.trueObserved) ?? "",
    trueKind: stored.trueKind === "drop" ? "drop" : "angle",
    targetGameId: typeof stored.targetGameId === "string" && GAME.some((g) => g.id === stored.targetGameId) ? stored.targetGameId : "",
    activeLoadoutId: typeof stored.activeLoadoutId === "string" && /^lo-[a-z0-9-]{1,40}$/i.test(stored.activeLoadoutId) ? stored.activeLoadoutId : null,
  };
}

/** Older builds seeded 100 / 2.5 / 1 into Sight-in. That untouched seed is dropped; anything the user typed stays. */
function sightInFields(stored: Partial<Session>): Pick<Session, "sightRange" | "sightLow" | "sightRight"> {
  const range = str(stored.sightRange) ?? "";
  const low = str(stored.sightLow) ?? "";
  const right = str(stored.sightRight) ?? "";
  if (range === "100" && low === "2.5" && right === "1") return { sightRange: "", sightLow: "", sightRight: "" };
  return { sightRange: range, sightLow: low, sightRight: right };
}

function clockHourToDeg(hour: number): number {
  if (!Number.isFinite(hour)) return 90;
  const h = ((Math.round(hour) % 12) + 12) % 12;
  return h * 30;
}

export function loadSession(settings: Settings, safe?: SafeData): Session {
  return resolveStartupSession(settings, readJson<Partial<Session>>(SESSION_KEY), safe);
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Private mode or a full disk. The caller shows a warning.
    return false;
  }
}

export function saveSettings(settings: Settings): boolean {
  const ok = write(SETTINGS_KEY, settings);
  if (ok) {
    try {
      localStorage.setItem(THEME_MIGRATION_KEY, "1");
    } catch {
      // Ignored: the settings themselves were saved.
    }
  }
  return ok;
}

export function saveSafe(safe: SafeData): boolean {
  return write(SAFE_KEY, safe);
}

export function saveSession(session: Session): boolean {
  return write(SESSION_KEY, session);
}

export type BackupFile = { kind: "field-dope"; settings: Settings; safe: SafeData; session: Session };

export function exportBackup(settings: Settings, safe: SafeData, session: Session): BackupFile {
  return { kind: "field-dope", settings, safe, session };
}

/**
 * Reads a backup file and runs every part through the same checks as app startup, so an old,
 * partial, or hand-edited backup cannot crash the app or restore a blocked gun/load pair.
 */
export function parseBackup(text: string): BackupFile | null {
  let raw: Record<string, unknown> | null;
  try {
    raw = asObject<Record<string, unknown>>(JSON.parse(text));
  } catch {
    return null;
  }
  if (!raw || raw.kind !== "field-dope") return null;
  if (!raw.settings && !raw.safe && !raw.session) return null;
  const settings = sanitizeSettings(raw.settings);
  const safe = sanitizeSafe(raw.safe);
  const session = resolveStartupSession({ ...settings, startup: "last" }, asObject<Partial<Session>>(raw.session), safe);
  return { kind: "field-dope", settings, safe, session };
}

const numIn = (v: unknown, key: Parameters<typeof clampTo>[0], fallback: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? clampTo(key, n) : fallback;
};
const text = (v: unknown, max = 60): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, "").trim().slice(0, max) : "");

/** Custom firearms: ids must be "cg-…"; missing standard-pressure answer is treated as standard-pressure (blocked). */
export function sanitizeCustomGuns(input: unknown): CustomGunData[] {
  if (!Array.isArray(input)) return [];
  const out: CustomGunData[] = [];
  for (const item of input) {
    const g = asObject<Record<string, unknown>>(item);
    if (!g || typeof g.id !== "string" || !/^cg-[a-z0-9-]{1,40}$/i.test(g.id) || out.some((x) => x.id === g.id)) continue;
    const rawCal = text(g.cal, 30);
    const cal = canonicalCaliber(rawCal);
    if (!cal) continue;
    out.push({
      id: g.id,
      maker: text(g.maker) || "Custom",
      model: text(g.model) || "Firearm",
      cal,
      barrel: numIn(g.barrel, "barrelIn", 22),
      twist: numIn(g.twist, "twistIn", 10),
      sh: numIn(g.sh, "sightHeightIn", 1.5),
      click: numIn(g.click, "clickValue", 0.25),
      unit: g.unit === "MIL" ? "MIL" : "MOA",
      zero: numIn(g.zero, "zeroYd", 100),
      std: g.std !== false,
      // .223 / 5.56 family: barrel stamp; anything missing or unknown keeps 5.56 NATO blocked.
      // A caliber labelled exactly "5.56" (5.56 NATO) with no stamp answer defaults to 556; ".223" and the rest stay unknown.
      ...(is223Family(cal) ? { chamber: (["223rem", "556", "wylde"].includes(g.chamber as string) ? g.chamber : g.chamber === undefined ? chamberFromCalLabel(rawCal) ?? "unknown" : "unknown") as Chamber } : {}),
    });
  }
  return out.slice(0, 200);
}

/** Custom loads: ids must be "cl-…"; missing high-pressure answer is treated as high-pressure. */
export function sanitizeCustomLoads(input: unknown): CustomLoadData[] {
  if (!Array.isArray(input)) return [];
  const out: CustomLoadData[] = [];
  for (const item of input) {
    const l = asObject<Record<string, unknown>>(item);
    if (!l || typeof l.id !== "string" || !/^cl-[a-z0-9-]{1,40}$/i.test(l.id) || out.some((x) => x.id === l.id)) continue;
    const cal = canonicalCaliber(text(l.cal, 30));
    if (!cal) continue;
    out.push({
      id: l.id,
      name: text(l.name) || "Custom load",
      cal,
      wt: numIn(l.wt, "bulletGr", 150),
      bc: numIn(l.bc, "bc", 0.4),
      drag: l.drag === "G7" ? "G7" : "G1",
      mv: numIn(l.mv, "muzzleFps", 2700),
      // A load faster than the limit for its cartridge cannot be "not high pressure" (older saves and restored backups too).
      hp: l.hp !== false || customLoadSpeedCheck(cal, numIn(l.wt, "bulletGr", 150), numIn(l.mv, "muzzleFps", 2700), false).status !== "ok",
      // Bullet type, jacket, and modern-lever answers. Older saves have none: the name decides the type, and the
      // bullet is treated as lead (a caution on gas-operated pistols only).
      ...(l.kind === "expanding" || l.kind === "fmj" || l.kind === "solid" || l.kind === "cast" ? { kind: l.kind as LoadKind } : {}),
      ...(typeof l.lead === "boolean" ? { lead: l.lead } : {}),
      ...(typeof l.modernOnly === "boolean" ? { modernOnly: l.modernOnly } : {}),
    });
  }
  return out.slice(0, 300);
}

/** At startup with "Blank fields", the caliber filter starts cleared too (it is stored with the safe data for backups). */
export function startupSafe(settings: Pick<Settings, "startup">, safe: SafeData): SafeData {
  return settings.startup === "blank" && safe.caliber != null ? { ...safe, caliber: null } : safe;
}

/** "Clear all": the selections and searches only. Saved guns, loads, notes, and settings are untouched. */
export function clearedSelections(): Pick<Session, "gunId" | "loadId" | "compareGunId" | "compareLoadId" | "makerFilter" | "gunSearch" | "loadSearch"> {
  return { gunId: "", loadId: "", compareGunId: "", compareLoadId: "", makerFilter: "All", gunSearch: "", loadSearch: "" };
}

/** The safe data after "Clear all": only the caliber filter changes. */
export function clearedSafe(safe: SafeData): SafeData {
  return safe.caliber == null ? safe : { ...safe, caliber: null };
}

/**
 * Edit a saved custom firearm's barrel stamp (.223 / 5.56 family) and standard-pressure-only answer.
 * Changing the answer to "No" (modern) needs the one-time high-pressure disclaimer again, so the earlier acceptance is dropped.
 * Changing it to "Yes" blocks high-pressure loads at once. Anything else about the firearm is unchanged.
 */
export function updateCustomGun(safe: SafeData, id: string, patch: { chamber?: Chamber; std?: boolean }): SafeData {
  const current = safe.customGuns.find((g) => g.id === id);
  if (!current) return safe;
  const next = sanitizeCustomGuns([{ ...current, ...(patch.std != null ? { std: patch.std } : {}), ...(patch.chamber && is223Family(current.cal) ? { chamber: patch.chamber } : {}) }])[0];
  if (!next) return safe;
  const becameModern = current.std !== false && next.std === false;
  return {
    ...safe,
    customGuns: safe.customGuns.map((g) => (g.id === id ? next : g)),
    hpAccepted: becameModern ? safe.hpAccepted.filter((x) => x !== id) : safe.hpAccepted,
  };
}

export function newCustomId(prefix: "cg" | "cl"): string {
  return prefix + "-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e6).toString(36);
}

export const MAX_LOADOUTS = 60;

function cleanLoadoutText(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function positiveNumber(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** True when a firearm + ammo pair is hard-blocked by a safety rule (including a saved speed that is too fast). */
function loadoutPairHardBlocked(safe: SafeData, gun: ReturnType<typeof libraryGuns>[number], load: ReturnType<typeof libraryLoads>[number]): boolean {
  if (checkPair(gun, load, safe.hpAccepted).blocked) return true;
  const tune = safe.loadData[gun.id]?.[load.id] ?? {};
  for (const raw of [tune.trueMv ?? "", tune.chronoMv ?? "", safe.notes[gun.id]?.customMv ?? ""]) {
    const n = positiveNumber(raw);
    if (n != null && savedSpeedBlock(gun, load, clampTo("muzzleFps", n))) return true;
  }
  return false;
}

/**
 * Reads saved loadouts from storage or a backup. Drops malformed entries and pairs that are hard-blocked by a safety
 * rule, clamps numbers, and trims text. A loadout whose firearm or ammo was deleted is kept, so loading it can show a
 * clear notice instead of silently disappearing.
 */
export function sanitizeLoadouts(input: unknown, safe: SafeData): SavedLoadout[] {
  if (!Array.isArray(input)) return [];
  const guns = libraryGuns(safe);
  const loads = libraryLoads(safe);
  const out: SavedLoadout[] = [];
  for (const item of input) {
    const r = asObject<Record<string, unknown>>(item);
    if (!r || typeof r.id !== "string" || !/^lo-[a-z0-9-]{1,40}$/i.test(r.id) || out.some((x) => x.id === r.id)) continue;
    if (typeof r.gunId !== "string" || typeof r.loadId !== "string" || !r.gunId || !r.loadId) continue;
    const gun = guns.find((g) => g.id === r.gunId);
    const load = loads.find((l) => l.id === r.loadId);
    if (gun && load && loadoutPairHardBlocked(safe, gun, load)) continue;
    const opticKind: OpticKind = r.opticKind === "open" ? "open" : "scoped";
    const scopeId = opticKind === "open" ? "" : cleanLoadoutText(r.scopeId, 32);
    const scopeName = opticKind === "open" ? "" : cleanLoadoutText(r.scopeName, 60);
    const notes = cleanLoadoutText(r.notes, 200);
    const sight = positiveNumber(r.sightHeightIn);
    const zero = positiveNumber(r.zeroYd);
    const click = positiveNumber(r.clickSize);
    const unit: "MOA" | "MIL" = r.turretUnit === "MIL" ? "MIL" : r.turretUnit === "MOA" ? "MOA" : gun?.unit ?? "MOA";
    const fallbackName = gun ? cleanLoadoutText(gun.maker + " " + gun.cal, 40) : "";
    out.push({
      id: r.id,
      name: cleanLoadoutText(r.name, 40) || fallbackName || "Loadout",
      gunId: r.gunId,
      loadId: r.loadId,
      ...(opticKind === "open" ? { opticKind: "open" } : {}),
      ...(scopeId ? { scopeId } : {}),
      ...(scopeName ? { scopeName } : {}),
      sightHeightIn: clampTo("sightHeightIn", sight ?? gun?.sh ?? 1.5),
      zeroYd: clampTo("zeroYd", zero ?? gun?.zero ?? 100),
      turretUnit: unit,
      clickSize: clampTo("clickValue", click ?? gun?.click ?? 0.25),
      ...(notes ? { notes } : {}),
      updatedAt: typeof r.updatedAt === "number" && Number.isFinite(r.updatedAt) && r.updatedAt >= 0 ? r.updatedAt : 0,
    });
    if (out.length >= MAX_LOADOUTS) break;
  }
  return out;
}
