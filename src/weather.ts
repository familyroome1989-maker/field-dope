import { isNativeApp } from "./native";
import { hpaToInHg, metersToFeetExact } from "./units";

/** The weather lookup gives up after this long so a weak signal can't leave it hanging. */
export const WEATHER_TIMEOUT_MS = 8000;

export async function fetchWithTimeout(url: URL | string, ms = WEATHER_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** About 0.02° is 1–2 miles. Weather requests use this grid, not the raw GPS fix. */
export function roundCoordinate(value: number, step = 0.02): number {
  if (!Number.isFinite(value)) return value;
  return Math.round(value / step) * step;
}

export class FieldError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FieldError";
  }
}

export type AltitudeSource = "gps" | "elevation" | "none";

export type FieldConditions = {
  latitude: number;
  longitude: number;
  altitudeFt: number | null;
  altitudeSource: AltitudeSource;
  offline: boolean;
  tempF: number | null;
  windMph: number | null;
  windFromDeg: number | null;
  humidity: number | null;
  pressureInHg: number | null;
  /** Set when GPS worked but weather did not. */
  weatherNote: string | null;
};

type Forecast = {
  elevation?: number;
  current?: {
    temperature_2m?: number;
    wind_speed_10m?: number;
    wind_direction_10m?: number;
    relative_humidity_2m?: number;
    pressure_msl?: number;
    surface_pressure?: number;
  };
};

function positionError(err: GeolocationPositionError, offline: boolean): FieldError {
  if (offline && err.code !== err.PERMISSION_DENIED) {
    return new FieldError("You're offline, and GPS did not return a fix. Enter temperature, altitude, pressure, and wind yourself. The card still solves.");
  }
  if (err.code === err.PERMISSION_DENIED) {
    return new FieldError("Location permission denied. Allow location for this site in Settings, or enter temperature, altitude, pressure, and wind yourself.");
  }
  if (err.code === err.TIMEOUT) {
    return new FieldError("GPS timed out. Step into the open and try again, or enter the conditions yourself.");
  }
  return new FieldError("GPS position is unavailable. Enter the conditions yourself.");
}

function readWebPosition(offline: boolean): Promise<GeolocationPosition> {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return Promise.reject(new FieldError("This browser has no GPS. Enter the conditions yourself."));
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, (err) => reject(positionError(err, offline)), {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 0,
    });
  });
}

async function readNativePosition(offline: boolean): Promise<GeolocationPosition | null> {
  if (!isNativeApp()) return null;
  try {
    const { Geolocation } = await import("@capacitor/geolocation");
    const perm = await Geolocation.requestPermissions();
    if (perm.location !== "granted") {
      throw new FieldError(
        offline
          ? "You're offline, and location permission was not granted. Enter temperature, altitude, pressure, and wind yourself. The card still solves."
          : "Location permission denied. Allow location for Field DOPE in Settings, or enter temperature, altitude, pressure, and wind yourself.",
      );
    }
    const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    return {
      timestamp: pos.timestamp,
      coords: {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        altitude: pos.coords.altitude,
        accuracy: pos.coords.accuracy,
        altitudeAccuracy: pos.coords.altitudeAccuracy ?? null,
        heading: pos.coords.heading,
        speed: pos.coords.speed,
      },
    } as GeolocationPosition;
  } catch (err) {
    if (err instanceof FieldError) throw err;
    // Fall back to web geolocation only when the native plugin itself is missing.
    if (nativePluginMissing(err)) return null;
    throw nativePositionError(err, offline);
  }
}

/** True when the native Geolocation plugin (or the method) is not installed, so web geolocation can be tried. */
function nativePluginMissing(err: unknown): boolean {
  const code = err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
  const msg = err instanceof Error ? err.message : "";
  return code === "UNIMPLEMENTED" || /not implemented/i.test(msg);
}

/** A native GPS failure (timeout, permission, unavailable) becomes the same FieldError as a web GPS failure. */
function nativePositionError(err: unknown, offline: boolean): FieldError {
  const code = err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
  const msg = err instanceof Error ? err.message : "";
  const denied = /-(0003|0008)$/.test(code) || /denied|restricted|permission/i.test(msg);
  const timedOut = /-0010$/.test(code) || /time(d)? ?out|in time/i.test(msg);
  if (offline && !denied) {
    return new FieldError("You're offline, and GPS did not return a fix. Enter temperature, altitude, pressure, and wind yourself. The card still solves.");
  }
  if (denied) {
    return new FieldError("Location permission denied. Allow location for Field DOPE in Settings, or enter temperature, altitude, pressure, and wind yourself.");
  }
  if (timedOut) {
    return new FieldError("GPS timed out. Step into the open and try again, or enter the conditions yourself.");
  }
  return new FieldError("GPS position is unavailable. Enter the conditions yourself.");
}

async function readPosition(offline: boolean): Promise<GeolocationPosition> {
  const native = await readNativePosition(offline);
  if (native) return native;
  return readWebPosition(offline);
}

/** Reads coarse on-device GPS coordinates only. Makes zero network calls. */
export async function readGpsCoordinates(): Promise<{ latitude: number; longitude: number }> {
  const pos = await readPosition(true);
  return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
}

/** Sea-level pressure from a station (surface) pressure, undoing the standard-atmosphere lapse. */
export function seaLevelFromSurface(surfaceInHg: number, altFt: number): number {
  const factor = Math.pow(1 - 0.0000068756 * altFt, 5.2559);
  if (!(factor > 0.05)) return surfaceInHg;
  return surfaceInHg / factor;
}

/**
 * GPS fix plus Open-Meteo current conditions.
 * Barometric pressure is sea-level (`pressure_msl`) so altitude still applies
 * in the density model. Surface pressure is used only if sea-level pressure
 * is missing, and is converted back to sea level first.
 */
export async function loadFieldConditions(): Promise<FieldConditions> {
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  const pos = await readPosition(offline);
  const latitude = roundCoordinate(pos.coords.latitude);
  const longitude = roundCoordinate(pos.coords.longitude);
  let altitudeFt: number | null = null;
  let altitudeSource: AltitudeSource = "none";
  if (pos.coords.altitude != null && Number.isFinite(pos.coords.altitude)) {
    altitudeFt = metersToFeetExact(pos.coords.altitude);
    altitudeSource = "gps";
  }

  const partial = {
    latitude,
    longitude,
    altitudeFt,
    altitudeSource,
    tempF: null,
    windMph: null,
    windFromDeg: null,
    humidity: null,
    pressureInHg: null,
  };

  if (offline) {
    return { ...partial, offline: true, weatherNote: null };
  }

  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set("current", "temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,pressure_msl,surface_pressure");
  url.searchParams.set("temperature_unit", "fahrenheit");
  url.searchParams.set("wind_speed_unit", "mph");

  let body: Forecast;
  try {
    const res = await fetchWithTimeout(url);
    if (!res.ok) {
      return {
        ...partial,
        offline: false,
        weatherNote: "Weather service didn't respond (" + res.status + "). " + (altitudeFt == null ? "Conditions were left as entered." : "Altitude was updated from GPS. Temperature, wind, and pressure were left as entered."),
      };
    }
    body = (await res.json()) as Forecast;
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "AbortError";
    return {
      ...partial,
      offline: false,
      weatherNote: (timedOut ? "The weather service took too long to answer (weak signal?). " : "The weather service could not be reached. ") + (altitudeFt == null ? "Conditions were left as entered." : "Altitude was updated from GPS. Temperature, wind, and pressure were left as entered."),
    };
  }

  if (altitudeFt == null && typeof body.elevation === "number" && Number.isFinite(body.elevation)) {
    altitudeFt = metersToFeetExact(body.elevation);
    altitudeSource = "elevation";
  }

  const current = body.current;
  const tempF = current?.temperature_2m;
  const windMph = current?.wind_speed_10m;
  const windFromDeg = current?.wind_direction_10m;
  if (typeof tempF !== "number" || typeof windMph !== "number" || typeof windFromDeg !== "number") {
    const altNote =
      altitudeFt == null
        ? "Conditions were left as entered."
        : altitudeSource === "elevation"
          ? "Altitude was set from Open-Meteo elevation. Other fields were left as entered."
          : "Altitude was updated from GPS. Other fields were left as entered.";
    return {
      ...partial,
      altitudeFt,
      altitudeSource,
      offline: false,
      weatherNote: "Weather service returned an incomplete reading. " + altNote,
    };
  }

  let pressureInHg: number | null = null;
  if (typeof current?.pressure_msl === "number" && Number.isFinite(current.pressure_msl)) {
    pressureInHg = hpaToInHg(current.pressure_msl);
  } else if (typeof current?.surface_pressure === "number" && Number.isFinite(current.surface_pressure)) {
    const surface = hpaToInHg(current.surface_pressure);
    pressureInHg = altitudeFt == null ? surface : seaLevelFromSurface(surface, altitudeFt);
  }
  if (pressureInHg == null) {
    return {
      ...partial,
      offline: false,
      latitude,
      longitude,
      altitudeFt,
      altitudeSource,
      tempF,
      windMph,
      windFromDeg,
      humidity: typeof current?.relative_humidity_2m === "number" ? current.relative_humidity_2m : null,
      weatherNote: "Weather service did not include barometric pressure. Pressure was left as entered.",
    };
  }

  return {
    latitude,
    longitude,
    altitudeFt,
    altitudeSource,
    offline: false,
    tempF,
    windMph,
    windFromDeg,
    humidity: typeof current?.relative_humidity_2m === "number" ? current.relative_humidity_2m : null,
    pressureInHg,
    weatherNote: null,
  };
}

export function sessionFromWeather(conditions: FieldConditions): {
  temp?: string;
  wind?: string;
  pressure?: string;
  alt?: string;
  humidity?: string;
  windFromDeg?: number;
} {
  const patch: {
    temp?: string;
    wind?: string;
    pressure?: string;
    alt?: string;
    humidity?: string;
    windFromDeg?: number;
  } = {};
  if (conditions.tempF != null) patch.temp = String(Math.round(conditions.tempF * 10) / 10);
  if (conditions.windMph != null) patch.wind = String(Math.round(conditions.windMph * 10) / 10);
  if (conditions.pressureInHg != null) patch.pressure = conditions.pressureInHg.toFixed(2);
  if (conditions.altitudeFt != null) patch.alt = String(Math.round(conditions.altitudeFt));
  if (conditions.humidity != null) patch.humidity = String(Math.round(conditions.humidity));
  if (conditions.windFromDeg != null) patch.windFromDeg = Math.round(conditions.windFromDeg);
  return patch;
}

export function describeConditions(c: FieldConditions): string {
  const where = c.latitude.toFixed(3) + "°, " + c.longitude.toFixed(3) + "°";
  if (c.offline) {
    if (c.altitudeFt == null) {
      return "You're offline. Weather was not updated, and GPS had no altitude. Enter temperature, altitude, pressure, and wind yourself.";
    }
    return "You're offline, so temperature, wind, and pressure stayed as entered. Altitude set to " + Math.round(c.altitudeFt) + " ft from GPS (" + where + ").";
  }
  if (c.weatherNote && (c.tempF == null || c.pressureInHg == null)) {
    return c.weatherNote + " (" + where + ")";
  }
  const alt =
    c.altitudeSource === "gps" && c.altitudeFt != null
      ? "Altitude " + Math.round(c.altitudeFt) + " ft from GPS."
      : c.altitudeSource === "elevation" && c.altitudeFt != null
        ? "GPS altitude was unavailable. Altitude set to " + Math.round(c.altitudeFt) + " ft from Open-Meteo elevation."
        : "Altitude was unavailable from GPS and from Open-Meteo, so that field was left as entered.";
  const temp = c.tempF == null ? "" : c.tempF.toFixed(1) + " °F";
  const wind = c.windMph == null || c.windFromDeg == null ? "" : c.windMph.toFixed(1) + " mph from " + Math.round(c.windFromDeg) + "°";
  const baro = c.pressureInHg == null ? "" : c.pressureInHg.toFixed(2) + " inHg";
  return "Updated from your location (" + where + "). " + [temp, wind, baro].filter(Boolean).join(", ") + ". " + alt + " Angle to the shot was left unchanged — 90° is still full-value crosswind.";
}
