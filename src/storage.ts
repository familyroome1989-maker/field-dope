import { GUNS, LOADS, POWER_SHOK_ID, XPR_ID, compatibleLoads, gunById, preferredLoad } from "./ballistics/catalog";
import type { AdjUnit, DistUnit, PressureUnit, TempUnit, WindUnit } from "./units";

export const SETTINGS_KEY = "field-dope-settings";
export const SAFE_KEY = "field-dope-safe";
export const SESSION_KEY = "field-dope-session";

export type ThemeChoice = "light" | "dark" | "dawn";
export type StartupMode = "last" | "blank";
export type ListMode = "safe" | "library";
export type GameMode = "mine" | "all";
export type TabId = "setup" | "dope" | "game" | "safe" | "settings";
export type DopeTool = "hold" | "chart" | "table" | "compare" | "sight";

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
};

export type GunNote = {
  zeroYd: string;
  sightHeightIn: string;
  customMv: string;
  clickValue: string;
  turretUnit: "" | "MOA" | "MIL";
  notes: string;
};

export type AppMode = "hunting" | "range";
export type LoadTune = { chronoMv?: string; moa?: string };

export type SafeData = {
  ownedIds: string[];
  caliber: string | null;
  notes: Record<string, GunNote>;
  myGameIds: string[];
  loadData: Record<string, Record<string, LoadTune>>;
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
};

export const DEFAULT_SETTINGS: Settings = {
  startup: "last",
  theme: "light",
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
  };

export function emptyNote(): GunNote {
  return { zeroYd: "", sightHeightIn: "", customMv: "", clickValue: "", turretUnit: "", notes: "" };
}

export function writeGunNote(notes: Record<string, GunNote>, id: string, patch: Partial<GunNote>): Record<string, GunNote> {
  return { ...notes, [id]: { ...(notes[id] ?? emptyNote()), ...patch } };
}

export const DEFAULT_SAFE: SafeData = { ownedIds: [], caliber: null, notes: {}, myGameIds: [], loadData: {} };

function sessionShape(gunId: string, loadId: string): Session {
  return {
    gunId,
    loadId,
    compareGunId: gunId,
    compareLoadId: loadId,
    wind: gunId ? "10" : "",
    shootingDeg: 0,
    windFromDeg: gunId ? 90 : 0,
    humidity: "50",
    incline: gunId ? "0" : "",
    temp: gunId ? "59" : "",
    alt: gunId ? "0" : "",
    pressure: gunId ? "29.92" : "",
    maxRange: "300",
    region: "All",
    recommendedOnly: false,
    quickRange: "185",
    vitalIn: "6",
    sightRange: "100",
    sightLow: "2.5",
    sightRight: "1",
    sightVert: "low",
    sightHoriz: "right",
    weatherOverride: false,
    compassOverride: false,
    tab: "setup",
    tool: "hold",
  };
}

export function filledSession(): Session {
  const gun = gunById(XPR_ID);
  const load = preferredLoad(gun);
  return sessionShape(gun.id, load.id);
}

export function blankSession(): Session {
  return sessionShape("", "");
}

const TABS: TabId[] = ["setup", "dope", "game", "safe", "settings"];
const TOOLS: DopeTool[] = ["hold", "chart", "table", "compare", "sight"];

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function loadSettings(): Settings {
  const raw = readJson<Partial<Settings>>(SETTINGS_KEY);
  const theme: ThemeChoice = raw?.theme === "dark" || raw?.theme === "dawn" || raw?.theme === "light" ? raw.theme : "light";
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
  };
}

export function loadSafe(): SafeData {
  const raw = readJson<Partial<SafeData>>(SAFE_KEY);
  const ownedIds = Array.isArray(raw?.ownedIds) ? raw.ownedIds.filter((id) => GUNS.some((g) => g.id === id)) : [];
  const myGameIds = Array.isArray(raw?.myGameIds) ? raw.myGameIds.filter((id) => typeof id === "string") : [];
  const legacyCalibers = (raw as { calibers?: unknown } | null)?.calibers;
  let caliber: string | null = null;
  if (typeof raw?.caliber === "string" && raw.caliber) caliber = raw.caliber;
  else if (Array.isArray(legacyCalibers) && legacyCalibers.length === 1 && typeof legacyCalibers[0] === "string") caliber = legacyCalibers[0];
  const notes: Record<string, GunNote> = {};
  if (raw?.notes && typeof raw.notes === "object") {
    for (const [id, note] of Object.entries(raw.notes)) {
      if (!GUNS.some((g) => g.id === id) || !note) continue;
      notes[id] = { ...emptyNote(), ...note, turretUnit: note.turretUnit === "MOA" || note.turretUnit === "MIL" ? note.turretUnit : "" };
    }
  }
  const loadData: SafeData["loadData"] = {};
  if (raw?.loadData && typeof raw.loadData === "object") {
    for (const [gunId, tunes] of Object.entries(raw.loadData)) {
      if (!tunes || typeof tunes !== "object") continue;
      loadData[gunId] = {};
      for (const [loadId, tune] of Object.entries(tunes)) {
        if (!tune || typeof tune !== "object") continue;
        loadData[gunId][loadId] = {
          chronoMv: typeof tune.chronoMv === "string" ? tune.chronoMv : undefined,
          moa: typeof tune.moa === "string" ? tune.moa : undefined,
        };
      }
    }
  }
  return { ownedIds, caliber, notes, myGameIds, loadData };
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

export function resolveStartupSession(settings: Settings, stored: Partial<Session> | null): Session {
  if (settings.startup === "blank") return blankSession();
  if (!stored?.gunId || !GUNS.some((g) => g.id === stored.gunId)) return blankSession();
  const gun = GUNS.find((g) => g.id === stored.gunId)!;
  const loads = compatibleLoads(gun);
  const load = loads.find((l) => l.id === stored.loadId) ?? preferredLoad(gun);
  const compareGun = GUNS.find((g) => g.id === stored.compareGunId) ?? gun;
  const compareLoads = compatibleLoads(compareGun);
  const compareLoad = compareLoads.find((l) => l.id === stored.compareLoadId) ?? preferredLoad(compareGun);
  const legacyHour = (stored as { windHour?: number }).windHour;
  const legacyWind = typeof stored.windFromDeg === "number" ? stored.windFromDeg : clockHourToDeg(Number(legacyHour));
  return {
    ...sessionShape(gun.id, load.id),
    ...stored,
    gunId: gun.id,
    loadId: load.id,
    compareGunId: compareGun.id,
    compareLoadId: compareLoad.id,
    shootingDeg: wrapDeg(stored.shootingDeg, 0),
    windFromDeg: wrapDeg(legacyWind, 90),
    humidity: typeof stored.humidity === "string" ? stored.humidity : "50",
    sightVert: stored.sightVert === "high" ? "high" : "low",
    sightHoriz: stored.sightHoriz === "left" ? "left" : "right",
    tab: TABS.includes(stored.tab as TabId) ? (stored.tab as TabId) : "setup",
    tool: TOOLS.includes(stored.tool as DopeTool) ? (stored.tool as DopeTool) : "hold",
    recommendedOnly: stored.recommendedOnly === true,
    weatherOverride: stored.weatherOverride === true,
    compassOverride: stored.compassOverride === true,
    region: typeof stored.region === "string" ? stored.region : "All",
  };
}

function clockHourToDeg(hour: number): number {
  if (!Number.isFinite(hour)) return 90;
  const h = ((Math.round(hour) % 12) + 12) % 12;
  return h * 30;
}

export function loadSession(settings: Settings): Session {
  return resolveStartupSession(settings, readJson<Partial<Session>>(SESSION_KEY));
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be blocked in private mode.
  }
}

export function saveSafe(safe: SafeData): void {
  try {
    localStorage.setItem(SAFE_KEY, JSON.stringify(safe));
  } catch {
    // Ignore quota errors; the in-memory safe still works.
  }
}

export function saveSession(session: Session): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore quota errors.
  }
}

export type BackupFile = { kind: "field-dope"; settings: Settings; safe: SafeData; session: Session };

export function exportBackup(settings: Settings, safe: SafeData, session: Session): BackupFile {
  return { kind: "field-dope", settings, safe, session };
}

export function parseBackup(text: string): BackupFile | null {
  try {
    const raw = JSON.parse(text) as Partial<BackupFile>;
    if (raw.kind !== "field-dope" || !raw.settings || !raw.safe || !raw.session) return null;
    return raw as BackupFile;
  } catch {
    return null;
  }
}

export const POWER_SHOK = POWER_SHOK_ID;
export const ANY_LOAD = LOADS;
