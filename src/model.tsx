import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  CALIBERS,
  COVERAGE_TIERS,
  GAME,
  GUNS,
  LOADS,
  REGIONS,
  compatibleLoads,
  gunById,
  preferredLoad,
  type Gun,
  type Load,
} from "./ballistics/catalog";
import { computeMpbr, dopeRows, driftWay, fmt, muzzleEnergy, num, relativeWindFrom, sightInClicks, solveCard, trajectorySeries, turretClicks, type DopeRow, type DriftWay } from "./ballistics/solver";
import { evaluateSuitability, verdictCounts, type SuitRow } from "./ballistics/suitability";
import { loadFieldConditions, sessionFromWeather, type FieldConditions } from "./weather";
import {
  emptyNote,
  loadSafe,
  loadSession,
  loadSettings,
  readLoadTune,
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
} from "./storage";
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
  if (!note) return gun;
  const sh = parseOptional(note.sightHeightIn);
  const click = parseOptional(note.clickValue);
  const unit = note.turretUnit === "MOA" || note.turretUnit === "MIL" ? note.turretUnit : gun.unit;
  const nextClick = click != null && click > 0 ? click : gun.click;
  return {
    ...gun,
    sh: sh != null && sh > 0 ? sh : gun.sh,
    click: nextClick,
    unit,
    scope: nextClick + " " + unit + " per click",
  };
}

export function zeroFor(gun: Gun, note: GunNote | undefined): number {
  const saved = note ? parseOptional(note.zeroYd) : null;
  if (saved != null && saved > 0) return saved;
  return gun.zero;
}

export function customMvFor(note: GunNote | undefined): number | null {
  const saved = note ? parseOptional(note.customMv) : null;
  return saved != null && saved > 0 ? saved : null;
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
};

const FieldContext = createContext<FieldValue | null>(null);

function inCaliber(cal: string, selected: string | null): boolean {
  if (!selected) return true;
  return cal === selected;
}

export function pairChrono(safe: SafeData, gunId: string, loadId: string, note: GunNote | undefined): number | null {
  const saved = parseOptional(readLoadTune(safe, gunId, loadId).chronoMv ?? "");
  if (saved != null && saved > 0) return saved;
  return customMvFor(note);
}

export function pairMoa(safe: SafeData, gunId: string, loadId: string): number | null {
  const saved = parseOptional(readLoadTune(safe, gunId, loadId).moa ?? "");
  return saved != null && saved > 0 ? saved : null;
}

export function FieldProvider({ children }: { children: ReactNode }) {
  const [settings, setSettingsState] = useState<Settings>(() => loadSettings());
  const [safe, setSafeState] = useState<SafeData>(() => loadSafe());
  const [session, setSessionState] = useState<Session>(() => loadSession(loadSettings()));
  const [compassTracking, setCompassTracking] = useState(false);

  useEffect(() => {
    saveSettings(settings);
    const mode = settings.theme;
    document.documentElement.dataset.theme = mode;
    const color = mode === "dawn" ? "#140000" : mode === "dark" ? "#101510" : "#1e2a1c";
    document.getElementById("theme-color")?.setAttribute("content", color);
  }, [settings]);

  useEffect(() => {
    saveSafe(safe);
  }, [safe]);

  useEffect(() => {
    saveSession(session);
  }, [session]);

  useEffect(() => {
    if (settings.appMode === "range" && session.tab === "game") {
      setSessionState((prev) => (prev.tab === "game" ? { ...prev, tab: "dope" } : prev));
    }
  }, [settings.appMode, session.tab]);

  useEffect(() => {
    if (settings.weatherSource !== "auto" || session.weatherOverride) return;
    let cancel = false;
    const pull = () => {
      loadFieldConditions()
        .then((conditions) => {
          if (cancel) return;
          const patch = sessionFromWeather(conditions);
          setSessionState((prev) => (prev.weatherOverride ? prev : { ...prev, ...patch }));
        })
        .catch(() => {
          // Offline or a denied location leaves the manual fields as they are.
        });
    };
    pull();
    if (settings.weatherRefreshMin === 0) {
      return () => {
        cancel = true;
      };
    }
    const timer = window.setInterval(pull, settings.weatherRefreshMin * 60 * 1000);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, [settings.weatherSource, settings.weatherRefreshMin, session.weatherOverride]);

  useEffect(() => {
    if (settings.compassMode !== "live" || session.compassOverride) {
      setCompassTracking(false);
      return;
    }
    let alive = true;
    const handler = (event: DeviceOrientationEvent) => {
      if (!alive) return;
      const webkit = (event as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
      const heading = typeof webkit === "number" ? webkit : event.absolute && event.alpha != null ? (360 - event.alpha + 360) % 360 : null;
      if (heading == null || !Number.isFinite(heading)) return;
      setCompassTracking(true);
      const next = Math.round(((heading % 360) + 360) % 360);
      setSessionState((prev) => (prev.compassOverride ? prev : { ...prev, shootingDeg: next }));
    };
    window.addEventListener("deviceorientation", handler);
    return () => {
      alive = false;
      window.removeEventListener("deviceorientation", handler);
    };
  }, [settings.compassMode, session.compassOverride]);

  const noteFor = (id: string) => safe.notes[id] ?? emptyNote();

  const rawGun = GUNS.find((g) => g.id === session.gunId) ?? null;
  const activeNote = rawGun ? safe.notes[rawGun.id] : undefined;
  const gun = useMemo(() => (rawGun ? applyNote(rawGun, activeNote) : null), [rawGun, activeNote]);
  const zeroYd = rawGun ? zeroFor(rawGun, activeNote) : 100;
  const customMv = gun ? pairChrono(safe, gun.id, session.loadId, activeNote) : null;
  const moa = gun && session.loadId ? pairMoa(safe, gun.id, session.loadId) : null;
  const tunedGun = gun && moa ? { ...gun, group: moa } : gun;

  const loads = useMemo(() => {
    if (!gun) return [];
    const all = compatibleLoads(gun);
    if (!safe.caliber) return all;
    return all.filter((l) => l.cal === safe.caliber);
  }, [gun, safe.caliber]);
  const ammoBlocked = gun != null && loads.length === 0;
  const load = gun ? (loads.find((l) => l.id === session.loadId) ?? loads[0] ?? null) : null;

  const guns = useMemo(() => {
    return GUNS.filter((g) => inCaliber(g.cal, safe.caliber)).filter((g) => settings.firearmList === "library" || safe.ownedIds.includes(g.id));
  }, [safe.caliber, safe.ownedIds, settings.firearmList]);

  const compareRaw = GUNS.find((g) => g.id === session.compareGunId) ?? null;
  const compareGun = compareRaw ? applyNote(compareRaw, safe.notes[compareRaw.id]) : null;
  const compareMoa = compareRaw && session.compareLoadId ? pairMoa(safe, compareRaw.id, session.compareLoadId) : null;
  const tunedCompare = compareGun && compareMoa ? { ...compareGun, group: compareMoa } : compareGun;
  const compareLoads = compareGun ? compatibleLoads(compareGun) : [];
  const compareLoad = compareGun ? (compareLoads.find((l) => l.id === session.compareLoadId) ?? compareLoads[0] ?? null) : null;

  const tempN = parseOptional(session.temp);
  const altN = parseOptional(session.alt);
  const pressureN = parseOptional(session.pressure);
  const windN = parseOptional(session.wind);
  const inclineN = parseOptional(session.incline);
  const humidityN = parseOptional(session.humidity);
  const ready = gun != null && load != null && tempN != null && altN != null && pressureN != null;
  const tempF = tempN ?? 59;
  const altFt = altN ?? 0;
  const pressure = pressureN ?? 29.92;
  const windMph = windN ?? 0;
  const incline = Math.max(-45, Math.min(45, inclineN ?? 0));
  const humidity = humidityN == null ? 50 : Math.max(0, Math.min(100, humidityN));
  const maxYd = [100, 200, 300, 500].includes(parseInt(session.maxRange, 10)) ? parseInt(session.maxRange, 10) : 300;
  const quickYd = Math.min(1000, Math.max(1, parseOptional(session.quickRange) ?? 100));
  const vital = Math.min(20, Math.max(2, parseOptional(session.vitalIn) ?? 6));
  const windDeg = relativeWindFrom(session.shootingDeg || 0, session.windFromDeg || 0);
  const drift = driftWay(windDeg);

  const card = useMemo(() => {
    if (!ready || !gun || !load) return null;
    return solveCard({
      gun: tunedGun!,
      load,
      tempF,
      altFt,
      pressureInHg: pressure,
      zeroYd,
      maxYd: Math.max(maxYd, quickYd),
      windMph,
      windDirDeg: windDeg,
      unit: settings.adjUnit,
      customMv,
      inclineDeg: incline,
      humidity,
    });
  }, [ready, tunedGun, load, tempF, altFt, pressure, zeroYd, maxYd, quickYd, windMph, windDeg, settings.adjUnit, customMv, incline, humidity]);

  const rows = useMemo(() => {
    if (!card || !gun || !load) return [];
    return dopeRows(
      { gun, load, tempF, altFt, pressureInHg: pressure, zeroYd, maxYd, windMph, windDirDeg: windDeg, unit: settings.adjUnit, customMv, inclineDeg: incline, humidity },
      card,
    );
  }, [card, gun, load, tempF, altFt, pressure, zeroYd, maxYd, windMph, windDeg, settings.adjUnit, customMv, incline, humidity]);

  const suit = useMemo(() => {
    if (!ready || !tunedGun || !load) return [];
    return evaluateSuitability(tunedGun, load, tempF, altFt, zeroYd, pressure, customMv, incline, humidity);
  }, [ready, tunedGun, load, tempF, altFt, zeroYd, pressure, customMv, incline, humidity]);

  const counts = useMemo(() => verdictCounts(suit), [suit]);
  const mpbr = useMemo(() => (ready && gun && load ? computeMpbr(gun, load, tempF, altFt, vital, pressure) : null), [ready, gun, load, tempF, altFt, vital, pressure]);
  const series = useMemo(() => (card ? trajectorySeries(card, maxYd) : null), [card, maxYd]);

  const compareCard = useMemo(() => {
    if (!ready || !compareGun || !compareLoad || !compareRaw) return null;
    return solveCard({
      gun: tunedCompare ?? compareGun,
      load: compareLoad,
      tempF,
      altFt,
      pressureInHg: pressure,
      zeroYd: zeroFor(compareRaw, safe.notes[compareRaw.id]),
      maxYd,
      windMph,
      windDirDeg: windDeg,
      unit: settings.adjUnit,
      customMv: pairChrono(safe, compareRaw.id, compareLoad.id, safe.notes[compareRaw.id]),
      inclineDeg: incline,
      humidity,
    });
  }, [ready, tunedCompare, compareGun, compareLoad, compareRaw, safe.notes, safe.loadData, tempF, altFt, pressure, maxYd, windMph, windDeg, settings.adjUnit, incline, humidity]);

  const compareSuit = useMemo(() => {
    if (!ready || !compareGun || !compareLoad || !compareRaw) return [];
    return evaluateSuitability(tunedCompare ?? compareGun, compareLoad, tempF, altFt, zeroFor(compareRaw, safe.notes[compareRaw.id]), pressure, pairChrono(safe, compareRaw.id, compareLoad.id, safe.notes[compareRaw.id]), incline, humidity);
  }, [ready, tunedCompare, compareGun, compareLoad, compareRaw, safe.notes, safe.loadData, tempF, altFt, pressure, incline, humidity]);

  const compareMpbr = useMemo(
    () => (ready && compareGun && compareLoad ? computeMpbr(compareGun, compareLoad, tempF, altFt, vital, pressure) : null),
    [ready, compareGun, compareLoad, tempF, altFt, vital, pressure],
  );

  const value: FieldValue = {
    settings,
    safe,
    session,
    setSettings: (patch) => setSettingsState((prev) => ({ ...prev, ...patch })),
    setSafe: (patch) => setSafeState((prev) => (typeof patch === "function" ? patch(prev) : { ...prev, ...patch })),
    setSession: (patch) => setSessionState((prev) => ({ ...prev, ...patch })),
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
      const orientation = DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
      if (typeof orientation.requestPermission === "function") {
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
    },
    restoreAll: (nextSettings, nextSafe, nextSession) => {
      setSettingsState(nextSettings);
      setSafeState(nextSafe);
      setSessionState(nextSession);
    },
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
    field.setSession({ gunId: "", loadId: "" });
    return;
  }
  const next = gunById(id);
  const note = field.safe.notes[next.id];
  const shaped = applyNote(next, note);
  const opts = compatibleLoads(shaped).filter((l) => !field.safe.caliber || l.cal === field.safe.caliber);
  const pick = opts.find((l) => l.id === field.session.loadId) ?? preferredLoad(shaped, opts.length ? opts : undefined);
  field.setSession({
    gunId: shaped.id,
    loadId: pick.id,
    compareGunId: field.session.compareGunId || shaped.id,
    compareLoadId: field.session.compareLoadId || pick.id,
  });
}

export { CALIBERS, COVERAGE_TIERS, GAME, GUNS, LOADS, REGIONS, fmt, muzzleEnergy, num, sightInClicks, turretClicks, displayAlt, displayDist, displayDrop, displayPressure, displayTemp, displayWind, parseAlt, parseDist, parsePressure, parseTemp, parseWind };
export type { AdjUnit, DopeRow, DopeTool, Gun, Load, Session, Settings, SuitRow, TabId };
