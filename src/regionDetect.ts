import { readGpsCoordinates } from "./weather";

export const HUNTING_REGIONS = [
  "North America",
  "Europe / Asia / Exotic",
  "Africa — Plains Game",
  "Africa — Dangerous Game",
] as const;

export type HuntingRegion = (typeof HUNTING_REGIONS)[number];

/**
 * Pure offline coarse coordinate-to-region mapping.
 * Zero network calls — stays 100% on-device to preserve "Data Not Collected".
 */
export function regionFromCoords(lat: number, lon: number): HuntingRegion | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }
  // North America (including Alaska, Canada, US, Mexico, Central America, Hawaii)
  if ((lat >= 7 && lat <= 84 && lon >= -170 && lon <= -50) || (lat >= 18 && lat <= 23 && lon >= -161 && lon <= -154)) {
    return "North America";
  }
  // Africa (mainland & Madagascar)
  if (lat >= -36 && lat <= 37.5 && lon >= -20 && lon <= 52) {
    // Exclude southern Europe & Middle East above the Mediterranean / Red Sea
    const isMediterraneanEurope = lat > 35 && lon >= -10 && lon <= 36;
    const isArabianPeninsula = lat > 12 && lon > 34 && !(lat < 31 && lon < 35);
    if (!isMediterraneanEurope && !isArabianPeninsula) {
      return "Africa — Plains Game";
    }
  }
  // Europe, Asia, Oceania, South America -> catalog's "Europe / Asia / Exotic" bucket
  if (lat >= -56 && lat <= 75) {
    return "Europe / Asia / Exotic";
  }
  return null;
}

/**
 * Returns true when the user has selected a specific hunting region (not "All")
 * and the chosen animal belongs to a different catalog region.
 */
export function isOutOfRegion(selectedRegion: string, animalRegion: string): boolean {
  if (!selectedRegion || selectedRegion === "All") return false;
  return animalRegion !== selectedRegion;
}

/**
 * On-device GPS region detection. Uses only local GPS coordinates and offline bounding boxes;
 * never transmits coordinates or calls any network endpoint.
 */
export async function detectOfflineRegion(): Promise<{ region: HuntingRegion | null; note: string }> {
  try {
    const coords = await readGpsCoordinates();
    const region = regionFromCoords(coords.latitude, coords.longitude);
    if (!region) {
      return { region: null, note: "GPS fix obtained, but couldn't match a hunting region. Pick one manually." };
    }
    return { region, note: `Detected ${region} from on-device GPS.` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "GPS unavailable.";
    return { region: null, note: `${msg} Pick a region manually.` };
  }
}
