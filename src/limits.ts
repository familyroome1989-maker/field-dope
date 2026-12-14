/** Sane input ranges. Values outside are clamped so the card never shows NaN or absurd numbers. */
export const LIMITS = {
  zeroYd: [10, 1000],
  tempF: [-40, 130],
  altFt: [-1500, 15000],
  pressureInHg: [15, 32.5],
  windMph: [0, 60],
  humidity: [0, 100],
  muzzleFps: [300, 5000],
  bc: [0.02, 1.2],
  sightHeightIn: [0.1, 6],
  clickValue: [0.01, 2],
  distanceYd: [1, 1000],
  vitalIn: [2, 24],
  minExpFps: [0, 3500],
  moa: [0.1, 10],
  barrelIn: [1, 40],
  twistIn: [1, 60],
  bulletGr: [10, 1000],
} as const satisfies Record<string, readonly [number, number]>;

export type LimitKey = keyof typeof LIMITS;

export function clampTo(key: LimitKey, value: number): number {
  const [lo, hi] = LIMITS[key];
  if (!Number.isFinite(value)) return lo;
  return Math.min(hi, Math.max(lo, value));
}

/** Clamps when a value is present; reports whether it had to change. */
export function clampReport(key: LimitKey, value: number | null): { value: number | null; clamped: boolean } {
  if (value == null) return { value: null, clamped: false };
  const next = clampTo(key, value);
  return { value: next, clamped: next !== value };
}
