import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { nativeCompassAvailable, startNativeCompass } from "./compass";
import {
  CALIBERS,
  COVERAGE_TIERS,
  GAME,
  GUNS,
  LOADS,
  REGIONS,
  calibersMatch,
  compatibleLoads,
  gunById,
  findGun,
  libraryGuns,
  libraryLoads,
  type Gun,
  type Load,
} from "./ballistics/catalog";
import { pointBlankAtZero, densityAltitudeFt, effectiveMv, headwindFps, dopeRows, driftWay, expansionLimitWholeYd, fmt, losDistance, muzzleEnergy, num, relativeWindFrom, sightInClicks, solveCard, trajectorySeries, turretClicks, type DopeRow, type DriftWay, type PointBlank } from "./ballistics/solver";
import { checkPair, savedSpeedBlock, speedCaution, withSpeedCaution, type PairCheck } from "./ballistics/safety";
import { stabilityCaution, stabilityUnknown } from "./ballistics/stability";
import { expansionInfo, userMinCaution, type ExpansionInfo } from "./ballistics/expansion";
import { clampReport, clampTo } from "./limits";
import { defaultTableRangeForGun, defaultTableStepForGun, firearmClass, huntingDefaultYd, rangeDefaultYd } from "./holdDefault";
import { refreshNativeBar, setKeepAwake } from "./native";
import { detectOfflineRegion } from "./regionDetect";
import { evaluateSuitability, verdictCounts, type SuitRow } from "./ballistics/suitability";
import { FieldError, describeConditions, loadFieldConditions, sessionFromWeather, type FieldConditions } from "./weather";
import {
  emptyNote,
  clearedSafe,
  clearedSelections,
  startupSafe,
  loadSafe,
  loadSession,
  loadSettings,
  readLoadTune,
  resolveTheme,
  saveSafe,
  saveSession,
  saveSettings,
  writeGunNote,
  type DopeTool,
  type GunNote,
  type SafeData,
  type Session,
  type Settings,
  type TabId,
  TABLE_RANGES,
  TABLE_STEPS,
  tableResetOnSwitch,
  type SavedLoadout,
} from "./storage";
import { activeLoadout as findActiveLoadout, clearGunOpticNote } from "./loadouts";
import { defaultSightHeightIn, effectiveOpticKind } from "./scopes";
import {
  displayAlt,
  displayDist,
  displayDrop,
  displayPressure,
  displayTemp,
  displayWind,
  parseAlt,
  parseDist,
  parsePressure,
  parseTemp,
  parseWind,
  type AdjUnit,
} from "./units";

function parseOptional(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "-" || trimmed === "." || trimmed === "-.") return null;
  const n = parseFloat(trimmed);
  return Number.isFinite(n) ? n : null;
}

export function applyNote(gun: Gun, note: GunNote | undefined): Gun {
  const shRaw = note ? parseOptional(note.sightHeightIn) : null;
  const clickRaw = note ? parseOptional(note.clickValue) : null;
  const sh = shRaw != null && shRaw > 0 ? clampTo("sightHeightIn", shRaw) : null;
  const click = clickRaw != null && clickRaw > 0 ? clampTo("clickValue", clickRaw) : null;
  const unit = note && (note.turretUnit === "MOA" || note.turretUnit === "MIL") ? note.turretUnit : gun.unit;
  const nextClick = click != null && click > 0 ? click : gun.click;
  return {
    ...gun,
    // Blank sight height falls back to the default for the selected optic kind (0.75 in for rifle open sights, 1.5 in for scoped rifles).
    sh: sh != null && sh > 0 ? sh : defaultSightHeightIn(gun, effectiveOpticKind(note)),
    click: nextClick,
    unit,
    scope: nextClick + " " + unit + " per click",
  };
}

export function zeroFor(gun: Gun, note: GunNote | undefined): number {
  const saved = note ? parseOptional(note.zeroYd) : null;
  if (saved != null && saved > 0) return clampTo("zeroYd", saved);
  return gun.zero;
}

export function customMvFor(note: GunNote | undefined): number | null {
  const saved = note ? parseOptional(note.customMv) : null;
  return saved != null && saved > 0 ? clampTo("muzzleFps", saved) : null;
}

type FieldValue = {
  settings: Settings;
  safe: SafeData;
  session: Session;
  setSettings: (patch: Partial<Settings>) => void;
  setSafe: (patch: Partial<SafeData> | ((prev: SafeData) => SafeData)) => void;
  setSession: (patch: Partial<Session>) => void;
  noteFor: (id: string) => GunNote;
  updateNote: (id: string, patch: Partial<GunNote>) => void;
  gun: Gun | null;
  load: Load | null;
  loads: Load[];
  ammoBlocked: boolean;
  guns: Gun[];
  compareGun: Gun | null;
  compareLoad: Load | null;
  compareLoads: Load[];
  ready: boolean;
  /** True when temperature, altitude, or pressure is using standard atmosphere defaults (59°F, 0 ft, 29.92 inHg). */
  usingStandardConditions: boolean;
  /** Reset atmosphere and wind to standard sea-level conditions (59°F, 0 ft, 29.92 inHg, 50% RH, 0 wind, level). */
  useStandardConditions: () => void;
  tempF: number;
  altFt: number;
  pressure: number;
  windMph: number;
  incline: number;
  zeroYd: number;
  maxYd: number;
  quickYd: number;
  vital: number;
  windDeg: number;
  drift: DriftWay;
  humidity: number;
  card: ReturnType<typeof solveCard> | null;
  rows: DopeRow[];
  suit: SuitRow[];
  counts: Record<string, number>;
  mpbr: number | null;
  series: ReturnType<typeof trajectorySeries> | null;
  compareCard: ReturnType<typeof solveCard> | null;
  compareSuit: SuitRow[];
  compareMpbr: number | null;
  compassTracking: boolean;
  enableLiveCompass: () => Promise<string | null>;
  editWeather: (patch: Partial<Session>) => void;
  editShooting: (deg: number) => void;
  editWindFrom: (deg: number) => void;
  resumeWeather: () => void;
  resumeCompass: () => void;
  applyWeather: (conditions: import("./weather").FieldConditions) => void;
  restoreAll: (settings: Settings, safe: SafeData, session: Session) => void;
  pair: PairCheck | null;
  /** Twist check applies but the bullet diameter is unknown: a short neutral note, not a caution. */
  twistUnchecked: boolean;
  dopeOk: boolean;
  /** Point-blank range at the user's own zero and vital zone. */
  mpbrDetail: PointBlank | null;
  /** Clear all: caliber filter, firearm, ammo, maker filter, and searches. Saved data and settings stay. */
  clearAll: () => void;
  densityAlt: number | null;
  minExp: { fps: number; user: boolean } | null;
  /** Bullet line, maker floor (or estimate) and app default for the selected load. */
  expInfo: ExpansionInfo | null;
  expLimitYd: number;
  stepYd: number;
  distBasis: "los" | "horizontal";
  clampedFields: string[];
  saveError: boolean;
  dismissSaveError: () => void;
  wakeNote: string | null;
  /** Why live weather was not updated at launch (auto weather only), or null. */
  launchWeatherNote: string | null;
  /** Shared weather status shown under the weather button in More and in Wind and conditions. */
  weatherNote: string | null;
  weatherTone: "info" | "error";
  reportWeather: (note: string | null, tone: "info" | "error") => void;
  /** The one animal chosen for today (Hunting mode), or null. */
  targetGame: (typeof GAME)[number] | null;
  /** Animals offered for "Hunting today": My Game when chosen and not empty, else the full library. */
  todayGame: typeof GAME;
  /** Start blank: true until the range-or-hunting question is answered this launch. */
  startPrompt: boolean;
  startPromptInitialStep: "mode" | "region" | "game";
  /** Switches Range/Hunting from the top bar or More and lands on the right screen for that mode. */
  switchAppMode: (mode: Settings["appMode"]) => void;
  answerStartPrompt: () => void;
  /** When the hunter tapped "Build a new rig" in Hunting wizard Step 2, keeps Step 2/3 continuity on Rig > Firearm. */
  huntingWizardStep: null | "rig";
  setHuntingWizardStep: (step: null | "rig") => void;
  /** Re-opens the Hunting launch wizard straight to Step 3 (Game) after building a new rig. */
  openHuntingGameStep: () => void;
  dismissLaunchWeatherNote: () => void;
  allGuns: Gun[];
  allLoads: Load[];
  comparePair: PairCheck | null;
  compareOk: boolean;
  /** The loaded saved loadout, only while it still matches the firearm and ammo in use. */
  activeLoadout: SavedLoadout | null;
};

const FieldContext = createContext<FieldValue | null>(null);

/** Browser bar and status-bar band colour for each painted palette (matches --bg in styles.css). */
export const THEME_BAR: Record<"light" | "dark" | "dawn", string> = { light: "#f2efe5", dark: "#0d100e", dawn: "#090000" };

function inCaliber(cal: string, selected: string | null): boolean {
  if (!selected) return true;
  return calibersMatch(cal, selected);
}

/** Saved speed before truing: chrono for this gun+load, else the rifle's saved speed. */
export function pairBaseMv(safe: SafeData, gunId: string, loadId: string, note: GunNote | undefined): number | null {
  const saved = parseOptional(readLoadTune(safe, gunId, loadId).chronoMv ?? "");
  if (saved != null && saved > 0) return clampTo("muzzleFps", saved);
  return customMvFor(note);
}

export function pairTrueMv(safe: SafeData, gunId: string, loadId: string): number | null {
  const trued = parseOptional(readLoadTune(safe, gunId, loadId).trueMv ?? "");
  return trued != null && trued > 0 ? clampTo("muzzleFps", trued) : null;
}

/** Every speed the user saved for this gun and load: trued, chrono, and the rifle's saved speed (all 59 F values). */
export function pairSavedSpeeds(safe: SafeData, gunId: string, loadId: string, note: GunNote | undefined): number[] {
  const tune = readLoadTune(safe, gunId, loadId);
  const out: number[] = [];
  for (const raw of [tune.trueMv ?? "", tune.chronoMv ?? "", note?.customMv ?? ""]) {
    const n = parseOptional(raw);
    if (n != null && n > 0) out.push(clampTo("muzzleFps", n));
  }
  return out;
}

/** Speed used for the solve: trued speed, else chrono, else the rifle's saved speed. */
export function pairChrono(safe: SafeData, gunId: string, loadId: string, note: GunNote | undefined): number | null {
  return pairTrueMv(safe, gunId, loadId) ?? pairBaseMv(safe, gunId, loadId, note);
}

export function pairMoa(safe: SafeData, gunId: string, loadId: string): number | null {
  const saved = parseOptional(readLoadTune(safe, gunId, loadId).moa ?? "");
  return saved != null && saved > 0 ? clampTo("moa", saved) : null;
}

/** Minimum expansion speed: the user's value for this load, else the load's default. */
/**
 * One gate for every place that shows DOPE (main card, Compare): hard block, custom high-pressure
 * disclaimer, and cautions including a saved speed far above the catalog on a Std-Pressure gun.
 */
export function pairState(gun: Gun, load: Load, safe: SafeData, note?: GunNote | null): { pair: PairCheck; ok: boolean } {
  // Only speeds the user saved, measured, or trued (or typed for a custom load) get the SAAMI speed check.
  // Every saved speed counts, not only the one used for the solve, so a trued speed can't hide a too-fast chrono.
  const saved = pairSavedSpeeds(safe, gun.id, load.id, note ?? undefined);
  const userMv = saved.length || load.custom ? Math.max(0, ...saved, load.custom ? load.mv : 0) : null;
  const me = minExpFor(safe, load);
  let pair = withSpeedCaution(withSpeedCaution(checkPair(gun, load, safe.hpAccepted), speedCaution(gun, load, userMv, effectiveMv(gun, load, 59).mv)), userMinCaution(expansionInfo(load), me.user ? me.fps : null));
  // Std-Pressure Only firearm with a custom load whose saved, measured, or trued speed is too fast: hard block.
  // Std-Pressure Only firearm with a saved, measured, or trued speed that is too fast: hard block, no DOPE, no cautions.
  if (!pair.blocked) {
    for (const s of saved.sort((a, b) => b - a)) {
      const b = savedSpeedBlock(gun, load, s);
      if (b) { pair = { blocked: true, blockReason: b.reason, needsDisclaimer: false, cautions: [] }; break; }
    }
  }
  return { pair, ok: !pair.blocked && !pair.needsDisclaimer };
}

export function minExpFor(safe: SafeData, load: Load): { fps: number; user: boolean } {
  const saved = parseOptional(safe.minExp[load.id] ?? "");
  if (saved != null && saved >= 0) return { fps: clampTo("minExpFps", saved), user: true };
  return { fps: load.minExp, user: false };
}

/** Wait before the one launch retry when the first location or weather read fails. */
const LAUNCH_WEATHER_RETRY_MS = 2500;

/**
 * A hand-entered weather override lasts for the session only. With auto weather, a saved override is dropped at
 * launch so the launch fetch runs.
 */
/** "Updated at 8:14 PM — ..." status line for a weather read, or "Not updated (8:14 PM) — ..." when it was offline or failed. */
export function weatherUpdatedText(conditions: FieldConditions, at = new Date()): string {
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const failed = conditions.offline || (conditions.weatherNote != null && (conditions.tempF == null || conditions.pressureInHg == null));
  if (failed) return "Not updated (" + time + ") — " + describeConditions(conditions);
  return "Updated at " + time + " — " + describeConditions(conditions);
}

export function launchSession(settings: Pick<Settings, "weatherSource">, session: Session): Session {
  return {
    ...session,
    ...(settings.weatherSource === "auto" && session.weatherOverride ? { weatherOverride: false } : {}),
    // Compare is a temporary scratchpad: even with "Remember last used", clear the second firearm and ammo on launch.
    compareGunId: "",
    compareLoadId: "",
  };
}

export function FieldProvider({ children }: { children: ReactNode }) {
  const [settings, setSettingsState] = useState<Settings>(() => loadSettings());
  const [safe, setSafeState] = useState<SafeData>(() => startupSafe(loadSettings(), loadSafe()));
  const [session, setSessionState] = useState<Session>(() => launchSession(loadSettings(), loadSession(loadSettings(), loadSafe())));
  const [compassTracking, setCompassTracking] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [launchWeatherNote, setLaunchWeatherNote] = useState<string | null>(null);
  const [weatherNote, setWeatherNote] = useState<string | null>(null);
  const [weatherTone, setWeatherTone] = useState<"info" | "error">("info");
  const [startPrompt, setStartPrompt] = useState(true);
  const [startPromptInitialStep, setStartPromptInitialStep] = useState<"mode" | "region" | "game">("mode");
  const [huntingWizardStep, setHuntingWizardStep] = useState<null | "rig">(null);
  // Counts explicit region picks so a late GPS region result never overrides a region the user chose meanwhile.
  const regionPickSeq = useRef(0);
  const reportWeather = (note: string | null, tone: "info" | "error") => {
    setWeatherNote(note);
    setWeatherTone(tone);
  };
  const launchWeather = useRef(true);
  const [wakeNote, setWakeNote] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setKeepAwake(settings.keepAwake).then((note) => {
      if (alive) setWakeNote(note);
    });
    return () => {
      alive = false;
    };
  }, [settings.keepAwake]);

  useEffect(() => {
    if (!saveSettings(settings)) setSaveError(true);
  }, [settings]);

  // Paint the chosen palette. Auto follows the iPhone light or dark appearance and changes with it.
  useEffect(() => {
    const query = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    const paint = () => {
      const mode = resolveTheme(settings.theme, query?.matches ?? false);
      document.documentElement.dataset.theme = mode;
      document.documentElement.dataset.themeChoice = settings.theme;
      document.getElementById("theme-color")?.setAttribute("content", THEME_BAR[mode]);
      void refreshNativeBar();
    };
    paint();
    if (settings.theme !== "auto" || !query) return;
    query.addEventListener("change", paint);
    return () => query.removeEventListener("change", paint);
  }, [settings.theme]);

  useEffect(() => {
    if (!saveSafe(safe)) setSaveError(true);
  }, [safe]);

  useEffect(() => {
    if (!saveSession(session)) setSaveError(true);
  }, [session]);


  // Clear Hunting wizard Step 2 banner if the user switches to Range mode.
  useEffect(() => {
    if (settings.appMode === "range" && huntingWizardStep) {
      setHuntingWizardStep(null);
    }
  }, [settings.appMode, huntingWizardStep]);

  useEffect(() => {
    if (settings.appMode === "range" && session.tab === "game") {
      setSessionState((prev) => (prev.tab === "game" ? { ...prev, tab: "hold" } : prev));
    }
  }, [settings.appMode, session.tab]);

  useEffect(() => {
    // A manual override lasts for the session only. The saved override is cleared once, before the first render
    // (launchSession), so auto weather always fetches fresh conditions at launch.
    if (settings.weatherSource !== "auto") {
      // Starting in Manual: a later switch to Automatic is not a launch.
      launchWeather.current = false;
      return;
    }
    if (session.weatherOverride) return;
    const atLaunch = launchWeather.current;
    launchWeather.current = false;
    let cancel = false;
    let retry: number | undefined;
    const pull = (attempt: number) => {
      loadFieldConditions()
        .then((conditions) => {
          if (cancel) return;
          const patch = sessionFromWeather(conditions);
          setSessionState((prev) => (prev.weatherOverride ? prev : { ...prev, ...patch }));
          const partial = conditions.offline || (conditions.weatherNote != null && (conditions.tempF == null || conditions.pressureInHg == null));
          reportWeather(weatherUpdatedText(conditions), partial ? "error" : "info");
          // At launch, a temporary weather-service failure (network blip or timeout) gets one more try.
          if (atLaunch && attempt === 0 && conditions.weatherNote != null && !conditions.offline && conditions.tempF == null) {
            retry = window.setTimeout(() => pull(1), LAUNCH_WEATHER_RETRY_MS);
            return;
          }
          if (atLaunch) {
            const problem = conditions.offline
              ? "Live weather was not updated because this device is offline. The last entered conditions are shown."
              : conditions.weatherNote;
            setLaunchWeatherNote(problem ? "At launch: " + problem : null);
          }
        })
        .catch((err: unknown) => {
          if (cancel) return;
          // At launch, location can be slow to answer right after the app opens, so try once more before giving up.
          if (atLaunch && attempt === 0) {
            retry = window.setTimeout(() => pull(1), LAUNCH_WEATHER_RETRY_MS);
            return;
          }
          // Later refreshes stay quiet; a failed launch fetch says why, so old values are not mistaken for live ones.
          if (atLaunch) {
            const why = err instanceof FieldError ? err.message : "Location could not be read.";
            setLaunchWeatherNote("Live weather was not updated at launch. " + why);
            reportWeather("Live weather was not updated at launch. " + why, "error");
          }
        });
    };
    pull(0);
    if (settings.weatherRefreshMin === 0) {
      return () => {
        cancel = true;
        window.clearTimeout(retry);
      };
    }
    const timer = window.setInterval(() => pull(0), settings.weatherRefreshMin * 60 * 1000);
    return () => {
      cancel = true;
      window.clearTimeout(retry);
      window.clearInterval(timer);
    };
  }, [settings.weatherSource, settings.weatherRefreshMin, session.weatherOverride]);


  useEffect(() => {
    if (settings.compassMode !== "live" || session.compassOverride) {
      setCompassTracking(false);
      return;
    }
    let alive = true;
    const apply = (heading: number) => {
      if (!alive) return;
      setCompassTracking(true);
      const next = Math.round(((heading % 360) + 360) % 360);
      setSessionState((prev) => (prev.compassOverride ? prev : { ...prev, shootingDeg: next }));
    };
    // Web / browser path (and fallback): deviceorientation events.
    const listenWeb = () => {
      const handler = (event: DeviceOrientationEvent) => {
        const webkit = (event as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
        const heading = typeof webkit === "number" ? webkit : event.absolute && event.alpha != null ? (360 - event.alpha + 360) % 360 : null;
        if (heading == null || !Number.isFinite(heading)) return;
        apply(heading);
      };
      window.addEventListener("deviceorientation", handler);
      return () => window.removeEventListener("deviceorientation", handler);
    };
    // Native iOS: CoreLocation heading (True North, starts without a tap). Web listener only if the device has no compass.
    if (nativeCompassAvailable()) {
      let stopNative: (() => void) | null = null;
      let stopWeb: (() => void) | null = null;
      void startNativeCompass(apply, () => {
        if (alive && !stopWeb) stopWeb = listenWeb();
      }).then((cleanup) => {
        if (alive) stopNative = cleanup;
        else cleanup();
      });
      return () => {
        alive = false;
        stopNative?.();
        stopWeb?.();
      };
    }
    const stopWeb = listenWeb();
    return () => {
      alive = false;
      stopWeb();
    };
  }, [settings.compassMode, session.compassOverride]);


  const noteFor = (id: string) => safe.notes[id] ?? emptyNote();

  const allGuns = useMemo(() => libraryGuns(safe), [safe.customGuns]);

  // Smart Hold default: forget the stored Hold distance when the mode's rule says the default should show again.
  // Hunting: whenever the firearm or ammo changes. Range: when the firearm changes to a different class
  // (centerfire rifle / rimfire / handgun); swapping ammo on the same firearm keeps the berm distance.
  const lastPair = useRef<{ gunId: string; loadId: string; cls: string | null; appMode: string } | null>(null);
  const gunClassOf = (id: string) => {
    const g = id ? allGuns.find((x) => x.id === id) : undefined;
    return g ? firearmClass(g) : null;
  };
  const currentCls = gunClassOf(session.gunId);
  useEffect(() => {
    const prev = lastPair.current;
    lastPair.current = { gunId: session.gunId, loadId: session.loadId, cls: currentCls, appMode: settings.appMode };
    if (!prev) return;
    // Switching Range <-> Hunting shows the new mode's smart default right away.
    if (prev.appMode !== settings.appMode) {
      setSessionState((s) => (s.quickRange === "" ? s : { ...s, quickRange: "" }));
      return;
    }
    const gunChanged = prev.gunId !== session.gunId;
    const loadChanged = prev.loadId !== session.loadId;
    if (!gunChanged && !loadChanged) return;
    const reset = settings.appMode === "hunting" ? true : gunChanged && prev.cls != null && currentCls != null && prev.cls !== currentCls;
    if (reset) setSessionState((s) => (s.quickRange === "" ? s : { ...s, quickRange: "" }));
  }, [session.gunId, session.loadId, currentCls, settings.appMode]);
  const allLoads = useMemo(() => libraryLoads(safe), [safe.customLoads]);
  const rawGun = allGuns.find((g) => g.id === session.gunId) ?? null;
  const activeNote = rawGun ? safe.notes[rawGun.id] : undefined;
  const gun = useMemo(() => (rawGun ? applyNote(rawGun, activeNote) : null), [rawGun, activeNote]);
  const zeroYd = rawGun ? zeroFor(rawGun, activeNote) : 100;
  const customMv = gun ? pairChrono(safe, gun.id, session.loadId, activeNote) : null;
  const moa = gun && session.loadId ? pairMoa(safe, gun.id, session.loadId) : null;
  const tunedGun = gun && moa ? { ...gun, group: moa } : gun;

  const loads = useMemo(() => {
    if (!gun) return [];
    const all = compatibleLoads(gun, allLoads);
    if (!safe.caliber) return all;
    return all.filter((l) => calibersMatch(l.cal, safe.caliber!));
  }, [gun, safe.caliber, allLoads]);
  const ammoBlocked = gun != null && loads.length === 0;
  // An empty loadId means the user cleared Ammo (or picked "Select ammo…"): no load, so no DOPE. A saved id that no
  // longer fits (for example a deleted custom load or a caliber change) also means no load: ammo is never filled in.
  const load = gun && session.loadId ? (loads.find((l) => l.id === session.loadId) ?? null) : null;
  const mainState = gun && load ? pairState(gun, load, safe, activeNote) : null;
  const pair = mainState?.pair ?? null;
  const dopeOk = mainState?.ok ?? false;

  const guns = useMemo(() => {
    return allGuns.filter((g) => inCaliber(g.cal, safe.caliber)).filter((g) => settings.firearmList === "library" || g.custom || safe.ownedIds.includes(g.id));
  }, [safe.caliber, safe.ownedIds, settings.firearmList, allGuns]);

  const compareRaw = allGuns.find((g) => g.id === session.compareGunId) ?? null;
  const compareGun = compareRaw ? applyNote(compareRaw, safe.notes[compareRaw.id]) : null;
  const compareMoa = compareRaw && session.compareLoadId ? pairMoa(safe, compareRaw.id, session.compareLoadId) : null;
  const tunedCompare = compareGun && compareMoa ? { ...compareGun, group: compareMoa } : compareGun;
  const compareLoads = compareGun ? compatibleLoads(compareGun, allLoads) : [];
  // Same as the main Ammo field: an empty compareLoadId means no compare ammo was picked.
  const compareLoad = compareGun && session.compareLoadId ? (compareLoads.find((l) => l.id === session.compareLoadId) ?? null) : null;

  const clampedFields: string[] = [];
  const clampField = (label: string, key: Parameters<typeof clampReport>[0], v: number | null) => {
    const r = clampReport(key, v);
    if (r.clamped) clampedFields.push(label);
    return r.value;
  };
  const tempN = clampField("temperature", "tempF", parseOptional(session.temp));
  const altN = clampField("altitude", "altFt", parseOptional(session.alt));
  const pressureN = clampField("pressure", "pressureInHg", parseOptional(session.pressure));
  const windN = clampField("wind", "windMph", parseOptional(session.wind));
  const inclineN = parseOptional(session.incline);
  const humidityN = parseOptional(session.humidity);
  // Always solve immediately once firearm + ammo are valid, using standard atmosphere (59°F, 0 ft, 29.92 inHg) when weather is blank.
  const usingStandardConditions = tempN == null || altN == null || pressureN == null;
  const ready = gun != null && load != null && dopeOk;
  const tempF = tempN ?? 59;
  const altFt = altN ?? 0;
  const pressure = pressureN ?? 29.92;
  const windMph = windN ?? 0;
  const incline = Math.max(-45, Math.min(45, inclineN ?? 0));
  const humidity = humidityN == null ? 50 : Math.max(0, Math.min(100, humidityN));
  // Empty (auto) Table options follow the active firearm: 50 yd / 10 yd handgun, 100 yd / 25 yd rimfire, 200 yd / 25 yd rifle.
  const maxYd = TABLE_RANGES.includes(parseInt(session.maxRange, 10)) ? parseInt(session.maxRange, 10) : defaultTableRangeForGun(gun);
  const stepYd = TABLE_STEPS.includes(parseInt(session.tableStep, 10)) ? parseInt(session.tableStep, 10) : defaultTableStepForGun(gun);
  const distBasis = session.distBasis === "horizontal" ? "horizontal" : "los";
  const storedQuickYd = parseOptional(session.quickRange);
  // Hunting today always lists the full game catalog; a saved My Game shortlist no longer narrows it or picks today's animal.
  const todayGame = GAME;
  const targetGame = settings.appMode === "hunting" ? (GAME.find((g) => g.id === session.targetGameId) ?? null) : null;
  // Hunting with today's animal picked: the vital zone is that animal's built-in size, with no manual override.
  const vital = targetGame ? targetGame.vitalZoneIn : clampTo("vitalIn", parseOptional(session.vitalIn) ?? 6);
  const windDeg = relativeWindFrom(session.shootingDeg || 0, session.windFromDeg || 0);
  const drift = driftWay(windDeg);
  const headFps = headwindFps(windMph, windDeg);
  // Hold distance: the user's own distance once they set one; otherwise the smart default. Hunting: the load's
  // highest warning-free distance (capped at 300 yd). Range: 100 yd centerfire rifle, 50 yd rimfire, 25 yd handgun.
  const quickYd = useMemo(() =>
    storedQuickYd != null
      ? clampTo("distanceYd", storedQuickYd)
      : settings.appMode === "hunting" && gun
        ? huntingDefaultYd({ gun: tunedGun ?? gun, load, dopeOk, zeroYd, tempF, altFt, pressureInHg: pressure, humidity, customMv, inclineDeg: incline, headFps, distBasis, minExp: load ? minExpFor(safe, load) : null, todayGame: targetGame })
        : rangeDefaultYd(gun),
    [storedQuickYd, settings.appMode, tunedGun, gun, load, dopeOk, zeroYd, tempF, altFt, pressure, humidity, customMv, incline, headFps, distBasis, safe.minExp, targetGame],
  );
  // Twist-rate check: a caution only (never a block, never hides DOPE), at today's speed and air.
  const stabilityCond = { tempF, altFt, pressureInHg: pressure, rh: humidity };
  const twistUnchecked = !!(gun && load && pair && !pair.blocked && !pair.needsDisclaimer && stabilityUnknown(gun, load));
  const pairShown = pair && gun && load && !pair.blocked ? withSpeedCaution(pair, stabilityCaution(gun, load, effectiveMv(gun, load, tempF, customMv).mv, stabilityCond)) : pair;

  const card = useMemo(() => {
    if (!ready || !gun || !load) return null;
    return solveCard({
      gun: tunedGun!,
      load,
      tempF,
      altFt,
      pressureInHg: pressure,
      zeroYd,
      maxYd: Math.ceil(losDistance(Math.max(maxYd, quickYd), incline, distBasis)),
      windMph,
      windDirDeg: windDeg,
      unit: settings.adjUnit,
      customMv,
      inclineDeg: incline,
      humidity,
    });
  }, [ready, tunedGun, load, tempF, altFt, pressure, zeroYd, maxYd, quickYd, windMph, windDeg, settings.adjUnit, customMv, incline, humidity, distBasis]);

  const rows = useMemo(() => {
    if (!card || !gun || !load) return [];
    return dopeRows(
      { gun, load, tempF, altFt, pressureInHg: pressure, zeroYd, maxYd, windMph, windDirDeg: windDeg, unit: settings.adjUnit, customMv, inclineDeg: incline, humidity, stepYd, distBasis },
      card,
    );
  }, [card, gun, load, tempF, altFt, pressure, zeroYd, maxYd, windMph, windDeg, settings.adjUnit, customMv, incline, humidity, stepYd, distBasis]);

  const suit = useMemo(() => {
    if (!ready || !tunedGun || !load) return [];
    const me = minExpFor(safe, load);
    return evaluateSuitability(tunedGun, load, tempF, altFt, zeroYd, pressure, customMv, incline, humidity, me.user ? me.fps : null, headFps);
  }, [ready, tunedGun, load, tempF, altFt, zeroYd, pressure, customMv, incline, humidity, safe.minExp, headFps]);

  const counts = useMemo(() => verdictCounts(suit), [suit]);
  const mpbrDetail = useMemo(() => (ready && dopeOk && gun && load ? pointBlankAtZero(gun, load, tempF, altFt, vital, zeroYd, pressure, customMv, humidity, headFps) : null), [ready, dopeOk, gun, load, tempF, altFt, vital, zeroYd, pressure, customMv, humidity, headFps]);
  const mpbr = mpbrDetail ? mpbrDetail.farYd : null;
  const series = useMemo(() => (card ? trajectorySeries(card, maxYd) : null), [card, maxYd]);
  const densityAlt = ready ? densityAltitudeFt(tempF, altFt, humidity, pressure) : null;
  const minExp = load ? minExpFor(safe, load) : null;
  // Last whole yard still at or above the expansion note's "within" speed (app default, or a higher user minimum),
  // so exp. yd matches the last yard before the note turns marginal and the ethical range's expansion limit.
  const withinFps = minExp && load ? Math.max(expansionInfo(load).appMin, minExp.user && minExp.fps > 0 ? minExp.fps : 0) : 0;
  const expLimitYd = card && minExp ? expansionLimitWholeYd(card.sol.traj, withinFps) : Infinity;

  // Same gate as the main card: blocked pairs and unaccepted custom high-pressure pairs get no DOPE.
  const compareState = compareGun && compareLoad && compareRaw ? pairState(compareGun, compareLoad, safe, safe.notes[compareRaw.id]) : null;
  const compareChecked = compareState?.pair ?? null;
  const comparePair = compareChecked && compareGun && compareLoad && compareRaw && !compareChecked.blocked
    ? withSpeedCaution(compareChecked, stabilityCaution(compareGun, compareLoad, effectiveMv(compareGun, compareLoad, tempF, pairChrono(safe, compareRaw.id, compareLoad.id, safe.notes[compareRaw.id])).mv, stabilityCond))
    : compareChecked;
  const compareOk = compareState?.ok ?? false;

  const compareCard = useMemo(() => {
    if (!ready || !compareOk || !compareGun || !compareLoad || !compareRaw) return null;
    return solveCard({
      gun: tunedCompare ?? compareGun,
      load: compareLoad,
      tempF,
      altFt,
      pressureInHg: pressure,
      zeroYd: zeroFor(compareRaw, safe.notes[compareRaw.id]),
      maxYd: Math.ceil(losDistance(maxYd, incline, distBasis)),
      windMph,
      windDirDeg: windDeg,
      unit: settings.adjUnit,
      customMv: pairChrono(safe, compareRaw.id, compareLoad.id, safe.notes[compareRaw.id]),
      inclineDeg: incline,
      humidity,
    });
  }, [ready, compareOk, tunedCompare, compareGun, compareLoad, compareRaw, safe.notes, safe.loadData, tempF, altFt, pressure, maxYd, windMph, windDeg, settings.adjUnit, incline, humidity, distBasis]);

  const compareSuit = useMemo(() => {
    if (!ready || !compareOk || !compareGun || !compareLoad || !compareRaw) return [];
    const me = minExpFor(safe, compareLoad);
    return evaluateSuitability(tunedCompare ?? compareGun, compareLoad, tempF, altFt, zeroFor(compareRaw, safe.notes[compareRaw.id]), pressure, pairChrono(safe, compareRaw.id, compareLoad.id, safe.notes[compareRaw.id]), incline, humidity, me.user ? me.fps : null, headFps);
  }, [ready, compareOk, tunedCompare, compareGun, compareLoad, compareRaw, safe.notes, safe.loadData, safe.minExp, tempF, altFt, pressure, incline, humidity, headFps]);

  const activeLoadout = findActiveLoadout(safe, session);
  // Forget the loaded loadout once the firearm or ammo changes, is deleted, or the loadout is removed.
  useEffect(() => {
    if (!session.activeLoadoutId || activeLoadout) return;
    setSessionState((prev) => (prev.activeLoadoutId ? { ...prev, activeLoadoutId: null } : prev));
  }, [session.activeLoadoutId, activeLoadout]);

  const compareMpbr = useMemo(
    () => (ready && compareOk && compareGun && compareLoad && compareRaw ? pointBlankAtZero(compareGun, compareLoad, tempF, altFt, vital, zeroFor(compareRaw, safe.notes[compareRaw.id]), pressure, pairChrono(safe, compareRaw.id, compareLoad.id, safe.notes[compareRaw.id]), humidity, headFps)?.farYd ?? null : null),
    [ready, compareOk, compareGun, compareLoad, compareRaw, safe, tempF, altFt, vital, pressure, humidity, headFps],
  );

  const value: FieldValue = {
    settings,
    safe,
    session,
    setSettings: (patch) => setSettingsState((prev) => ({ ...prev, ...patch })),
    setSafe: (patch) => setSafeState((prev) => (typeof patch === "function" ? patch(prev) : { ...prev, ...patch })),
    setSession: (patch) => {
      if ("region" in patch) regionPickSeq.current += 1;
      setSessionState((prev) => ({ ...prev, ...tableResetOnSwitch(prev, patch) }));
    },
    noteFor,
    updateNote: (id, patch) =>
      setSafeState((prev) => ({ ...prev, notes: writeGunNote(prev.notes, id, patch) })),
    gun,
    load,
    loads,
    ammoBlocked,
    guns,
    compareGun,
    compareLoad,
    compareLoads,
    ready,
    usingStandardConditions,
    useStandardConditions: () => {
      setSessionState((prev) => ({
        ...prev,
        temp: "",
        alt: "",
        pressure: "",
        humidity: "50",
        wind: "0",
        incline: "0",
        weatherOverride: true,
      }));
    },
    tempF,
    altFt,
    pressure,
    windMph,
    incline,
    zeroYd,
    maxYd,
    quickYd,
    vital,
    windDeg,
    drift,
    humidity,
    card,
    rows,
    suit,
    counts,
    mpbr,
    series,
    compareCard,
    compareSuit,
    compareMpbr,
    compassTracking,
    enableLiveCompass: async () => {
      // Native iOS uses CoreLocation heading, which needs no DeviceOrientation permission tap.
      const orientation = DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
      if (!nativeCompassAvailable() && typeof orientation.requestPermission === "function") {
        const result = await orientation.requestPermission();
        if (result !== "granted") return "Compass permission was denied. Set the shooting direction on the dial.";
      }
      setSettingsState((prev) => ({ ...prev, compassMode: "live" }));
      setSessionState((prev) => ({ ...prev, compassOverride: false }));
      return null;
    },
    editWeather: (patch) => {
      if (settings.lockWeather) return;
      setSessionState((prev) => ({ ...prev, ...patch, weatherOverride: settings.weatherSource === "auto" ? true : prev.weatherOverride }));
    },
    editShooting: (deg) => {
      if (settings.lockCompass) return;
      setSessionState((prev) => ({ ...prev, shootingDeg: deg, compassOverride: settings.compassMode === "live" ? true : prev.compassOverride }));
    },
    editWindFrom: (deg) => {
      if (settings.lockWeather) return;
      setSessionState((prev) => ({ ...prev, windFromDeg: deg, weatherOverride: settings.weatherSource === "auto" ? true : prev.weatherOverride }));
    },
    resumeWeather: () => setSessionState((prev) => ({ ...prev, weatherOverride: false })),
    resumeCompass: () => setSessionState((prev) => ({ ...prev, compassOverride: false })),
    applyWeather: (conditions: FieldConditions) => {
      setSessionState((prev) => ({ ...prev, ...sessionFromWeather(conditions), weatherOverride: false }));
      setLaunchWeatherNote(null);
      const partial = conditions.offline || (conditions.weatherNote != null && (conditions.tempF == null || conditions.pressureInHg == null));
      reportWeather(weatherUpdatedText(conditions), partial ? "error" : "info");
    },
    restoreAll: (nextSettings, nextSafe, nextSession) => {
      setSettingsState(nextSettings);
      setSafeState(nextSafe);
      setSessionState(nextSession);
    },
    pair: pairShown,
    twistUnchecked,
    dopeOk,
    mpbrDetail,
    clearAll: () => {
      // Also drop the working optic/sight copy of the firearm being cleared so starting fresh is truly fresh.
      // Saved rigs, saved muzzle velocity, and plain notes stay.
      const clearedGunId = session.gunId;
      setSessionState((prev) => ({ ...prev, ...clearedSelections(), sightRange: "", sightLow: "", sightRight: "", activeLoadoutId: null }));
      setSafeState((prev) => (clearedGunId ? clearGunOpticNote(clearedSafe(prev), clearedGunId) : clearedSafe(prev)));
    },
    densityAlt,
    minExp,
    expInfo: load ? expansionInfo(load) : null,
    expLimitYd,
    stepYd,
    distBasis,
    clampedFields,
    saveError,
    dismissSaveError: () => setSaveError(false),
    wakeNote,
    launchWeatherNote,
    dismissLaunchWeatherNote: () => setLaunchWeatherNote(null),
    weatherNote,
    weatherTone,
    reportWeather,
    targetGame,
    todayGame,
    startPrompt,
    startPromptInitialStep,
    answerStartPrompt: () => {
      setStartPrompt(false);
      setStartPromptInitialStep("mode");
    },
    huntingWizardStep,
    switchAppMode: (mode) => {
      if (mode === settings.appMode) return;
      const hasRig = Boolean(gun && load);
      setSettingsState((prev) => ({ ...prev, appMode: mode }));
      setHuntingWizardStep(null);
      if (mode === "hunting") {
        if (hasRig) {
          // Keep the rig just used and go straight to picking today's animal.
          // Range mode leaves region at "All"; Hunting needs a real region so Game never opens with every region mixed.
          const needsRegion = !session.region || session.region === "All";
          setSessionState((prev) => ({
            ...prev,
            tab: "game",
            ...(!prev.region || prev.region === "All" ? { region: "North America" } : {}),
          }));
          if (needsRegion) {
            const seq = regionPickSeq.current;
            void detectOfflineRegion().then((res) => {
              if (!res.region || regionPickSeq.current !== seq) return;
              setSessionState((prev) => (prev.region === res.region ? prev : { ...prev, region: res.region as string }));
            });
          }
        } else {
          // No rig yet: open the 3-step Hunting setup (Region, Rig, Game).
          setStartPromptInitialStep("region");
          setStartPrompt(true);
        }
        return;
      }
      setSessionState((prev) => (hasRig ? { ...prev, tab: "hold" } : { ...prev, tab: "rig", rigView: "setup" }));
    },
    setHuntingWizardStep,
    openHuntingGameStep: () => {
      setHuntingWizardStep(null);
      setStartPromptInitialStep("game");
      setStartPrompt(true);
    },
    allGuns,
    allLoads,
    comparePair,
    compareOk,
    activeLoadout,
  };

  return <FieldContext.Provider value={value}>{children}</FieldContext.Provider>;
}

export function useField(): FieldValue {
  const value = useContext(FieldContext);
  if (!value) throw new Error("Field DOPE is not ready");
  return value;
}

export function selectGun(field: FieldValue, id: string): void {
  if (!id) {
    field.setSession({ gunId: "", loadId: "", compareGunId: "", compareLoadId: "" });
    return;
  }
  const next = findGun(id, field.safe) ?? gunById(id);
  const note = field.safe.notes[next.id];
  const shaped = applyNote(next, note);
  const pool = libraryLoads(field.safe);
  const opts = compatibleLoads(shaped, pool).filter((l) => !field.safe.caliber || calibersMatch(l.cal, field.safe.caliber));
  const any = opts.length ? opts : compatibleLoads(shaped, pool);
  // Same firearm: keep the current ammo while it still fits. Switching to any other firearm always clears Ammo
  // to "Select ammo…" — ammo is never auto-picked.
  const sameGun = shaped.id === field.session.gunId;
  const pick = sameGun ? any.find((l) => l.id === field.session.loadId) : undefined;
  field.setSession({
    gunId: shaped.id,
    loadId: pick?.id ?? "",
    // A new firearm clears the Compare ammo; the second round is never auto-filled.
    compareGunId: shaped.id === field.session.gunId ? field.session.compareGunId || shaped.id : shaped.id,
    compareLoadId: shaped.id === field.session.gunId ? field.session.compareLoadId : "",
  });
}

export { CALIBERS, COVERAGE_TIERS, GAME, GUNS, LOADS, REGIONS, fmt, muzzleEnergy, num, sightInClicks, turretClicks, displayAlt, displayDist, displayDrop, displayPressure, displayTemp, displayWind, parseAlt, parseDist, parsePressure, parseTemp, parseWind };
export type { AdjUnit, DopeRow, DopeTool, Gun, Load, Session, Settings, SuitRow, TabId };
export type { CardView, RigView, ThemeChoice } from "./storage";
