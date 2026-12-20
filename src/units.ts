export type TempUnit = "F" | "C";
export type DistUnit = "yd" | "m";
export type WindUnit = "mph" | "kmh";
export type PressureUnit = "inHg" | "hPa";
export type AdjUnit = "MOA" | "MIL";

export function fToC(f: number): number {
  return ((f - 32) * 5) / 9;
}

export function cToF(c: number): number {
  return (c * 9) / 5 + 32;
}

export function yardsToMeters(yd: number): number {
  return yd * 0.9144;
}

export function metersToYards(m: number): number {
  return m / 0.9144;
}

export function mphToKmh(mph: number): number {
  return mph * 1.609344;
}

export function kmhToMph(kmh: number): number {
  return kmh / 1.609344;
}

export function inHgToHpa(inHg: number): number {
  return inHg / 0.029529983071445;
}

export function hpaToInHg(hPa: number): number {
  return hPa * 0.029529983071445;
}

export function inchesToCm(inches: number): number {
  return inches * 2.54;
}

export function cmToInches(cm: number): number {
  return cm / 2.54;
}

/** A drop or offset typed in the display unit (inches, or centimeters when distances are in meters) as inches. */
export function parseDrop(value: number, unit: DistUnit): number {
  return unit === "m" ? cmToInches(value) : value;
}

export function feetToMeters(ft: number): number {
  return ft * 0.3048;
}

export function metersToFeetExact(m: number): number {
  return m / 0.3048;
}

export function displayTemp(f: number, unit: TempUnit): number {
  return unit === "C" ? fToC(f) : f;
}

export function parseTemp(value: number, unit: TempUnit): number {
  return unit === "C" ? cToF(value) : value;
}

export function displayDist(yd: number, unit: DistUnit): number {
  return unit === "m" ? yardsToMeters(yd) : yd;
}

/**
 * Displayed maximum distance (ethical max, expansion limit, band upper bound): whole yards as-is; in meters,
 * floored so the displayed maximum never sits past the true limit (181 yd = 165.5 m shows 165 m, not 166 m).
 */
export function displayMaxDist(yd: number, unit: DistUnit): number {
  return unit === "m" ? Math.floor(yardsToMeters(yd) + 1e-9) : Math.round(yd);
}

/**
 * Displayed minimum distance of an ethical band (its lower bound): whole yards as-is; in meters, rounded up
 * (0 stays 0) so the displayed band always starts inside the true ethical window.
 */
export function displayMinDist(yd: number, unit: DistUnit): number {
  if (unit !== "m") return Math.round(yd);
  return yd <= 0 ? 0 : Math.ceil(yardsToMeters(yd) - 1e-9);
}

/**
 * A suitability band string ("76–294 yd", "0–170 yd", "None", "—") shown in the chosen distance unit.
 * Yards are returned unchanged. In meters the lower bound rounds up and the upper bound rounds down.
 */
export function displayBand(band: string, unit: DistUnit): string {
  if (unit !== "m") return band;
  const m = band.match(/^(\d+)\s*([–-])\s*(\d+)\s*yd$/);
  if (!m) return band;
  const lo = displayMinDist(Number(m[1]), unit);
  const hi = displayMaxDist(Number(m[3]), unit);
  if (lo > hi) return "None";
  return lo + m[2] + hi + " m";
}

export function parseDist(value: number, unit: DistUnit): number {
  return unit === "m" ? metersToYards(value) : value;
}

export function displayDrop(inches: number, unit: DistUnit): number {
  return unit === "m" ? inchesToCm(inches) : inches;
}

export function displayAlt(ft: number, unit: DistUnit): number {
  return unit === "m" ? feetToMeters(ft) : ft;
}

export function parseAlt(value: number, unit: DistUnit): number {
  return unit === "m" ? metersToFeetExact(value) : value;
}

export function displayWind(mph: number, unit: WindUnit): number {
  return unit === "kmh" ? mphToKmh(mph) : mph;
}

export function parseWind(value: number, unit: WindUnit): number {
  return unit === "kmh" ? kmhToMph(value) : value;
}

export function displayPressure(inHg: number, unit: PressureUnit): number {
  return unit === "hPa" ? inHgToHpa(inHg) : inHg;
}

export function parsePressure(value: number, unit: PressureUnit): number {
  return unit === "hPa" ? hpaToInHg(value) : value;
}

export function distLabel(unit: DistUnit): string {
  return unit === "m" ? "m" : "yd";
}

export function dropLabel(unit: DistUnit): string {
  return unit === "m" ? "cm" : "in";
}

export function altLabel(unit: DistUnit): string {
  return unit === "m" ? "m" : "ft";
}

export function windLabel(unit: WindUnit): string {
  return unit === "kmh" ? "km/h" : "mph";
}

export function tempLabel(unit: TempUnit): string {
  return unit === "C" ? "°C" : "°F";
}

export function pressureLabel(unit: PressureUnit): string {
  return unit === "hPa" ? "hPa" : "inHg";
}
