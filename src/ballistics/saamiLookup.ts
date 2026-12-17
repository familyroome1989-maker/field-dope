import { CARTRIDGE_STANDARDS } from "./standards";

/**
 * Cartridge key for looking up SAAMI data. Built-in keys are returned unchanged. Other spellings of the same cartridge
 * (typed with "Other (type it)", or from an older save or backup) map to the built-in key: ".223 Rem", ".223 Remington"
 * and ".223 Wylde" to ".223"; "5.56 NATO", "5.56x45" and "5.56 mm" to "5.56" (which keeps its own logic); full names such as
 * ".30-06 Springfield", ".308 Winchester", "6.5 Creedmoor" or ".350 Legend" to their built-in key. Anything unknown is
 * returned trimmed as typed.
 */
export function standardKey(cal: string): string {
  if (cal in CARTRIDGE_STANDARDS) return cal;
  const n = calKeyText(cal);
  if (n in ALIASES) return ALIASES[n];
  const bare = n.replace(/^[.\s]+/, "");
  if (bare in ALIASES) return ALIASES[bare];
  return cal.trim();
}

/**
 * Lower case, single spaces, no spaces around dots, slashes or dashes, and no period at the end of a word
 * (".308 Win." and "300 Win. Mag." read like ".308 Win" and "300 Win Mag"). A leading dot (".308") and a decimal
 * point ("6.5") stay.
 */
export function calKeyText(cal: string): string {
  return cal.toLowerCase().replace(/×/g, "x").replace(/['’]/g, "").replace(/\s+/g, " ").trim().replace(/\s*([./-])\s*/g, "$1").replace(/([a-z])\.(?=[a-z])/g, "$1 ").replace(/([a-z0-9])\.(?=\s|$)/g, "$1").replace(/\s+/g, " ");
}

const ALIASES: Readonly<Record<string, string>> = (() => {
  const out: Record<string, string> = {};
  const norm = calKeyText;
  for (const [key, std] of Object.entries(CARTRIDGE_STANDARDS)) {
    if (!std.saami) continue;
    const full = norm(std.saami);
    out[full] = key;
    out[full.replace(/^[.\s]+/, "")] = key;
  }
  for (const a of [".223 rem", ".223 remington", ".223rem", ".223 wylde", ".223wylde", "223 rem", "223"]) out[a] = ".223";
  for (const a of ["5.56 nato", "5.56nato", "5.56x45", "5.56x45mm", "5.56 x 45", "5.56 x 45mm", "5.56 mm", "5.56mm", "5.56 nato mm"]) out[a] = "5.56";
  Object.assign(out, {
    "30-06": ".30-06", "30-06 springfield": ".30-06", "30-06 sprg": ".30-06", ".30-06 sprg": ".30-06",
    "308 win": ".308", "308 winchester": ".308", "300 win mag": ".300WM", "300 winchester magnum": ".300WM", "300 win magnum": ".300WM",
    "7mm rem mag": "7mmRM", "7mm remington magnum": "7mmRM", "7mm-08 rem": "7mm-08", "6.5 creedmoor": "6.5CM", "6.5creedmoor": "6.5CM",
    "350 legend": ".350Leg", "400 legend": ".400Leg", "300 blackout": ".300BLK", "300 blk": ".300BLK", "300 aac blackout": ".300BLK", "300aac": ".300BLK",
    "270 win": ".270", "243 win": ".243", "30-30 win": ".30-30", "22-250 rem": ".22-250", "22-250 remington": ".22-250", "243 winchester": ".243", "270 winchester": ".270", "30-30 winchester": ".30-30", "45-70 govt": ".45-70", "45-70 gov": ".45-70", "45-70 government": ".45-70", "45 70": ".45-70",
    "357 magnum": ".357Mag", "44 magnum": ".44Mag", "44 rem mag": ".44Mag", "22 long rifle": ".22LR", "22 lr": ".22LR", ".22 lr": ".22LR", "22 l r": ".22LR", ".22 l r": ".22LR", "22 magnum": ".22WMR", "22 wmr": ".22WMR",
    "17 hmr": ".17HMR", "9mm luger": "9mm", "9x19": "9mm", "9mm para": "9mm", "45 auto": ".45ACP", "45 acp": ".45ACP", ".45 acp": ".45ACP", "10mm auto": "10mm",
    "6.5 grendel": "6.5Grendel", "6mm creedmoor": "6mmCM", "7.62x39mm": "7.62x39", "7.62 x 39": "7.62x39", "303 british": ".303Brit", "450 bushmaster": ".450BM",
    "6.8 spc": "6.8SPC", "6.5 prc": "6.5PRC", "300 prc": ".300PRC", "7mm prc": "7mmPRC", "338 lapua": ".338LM", "338 lapua mag": ".338LM", "338 lapua magnum": ".338LM", "224 valkyrie": ".224Valk", "6mm arc": "6mmARC",
    "35 whelen": ".35Whelen", "35 remington": ".35Rem", "300 savage": ".300Sav", "338 win mag": ".338WM", "264 win mag": ".264WM", "264 winchester magnum": ".264WM", "300 rum": ".300RUM", "300 remington ultra magnum": ".300RUM", "300 rem ultra mag": ".300RUM", "300 ultra mag": ".300RUM", "375 h&h": ".375H&H", "375 h&h magnum": ".375H&H",
  });
  delete out[""];
  return out;
})();

/** Weight window around the bullet weight when looking up SAAMI rows. */
export const SAAMI_WEIGHT_WINDOW = 0.08;

export type SaamiListed = { listedFps: number; testBarrelIn: number; cartridge: string };

/**
 * Highest SAAMI nominal velocity that applies to a bullet weight, or null when SAAMI lists no velocity.
 * Rows within +/-8% of the weight count. A weight that falls between two listed rows (for example 110 gr
 * between 100 gr and 115 gr rows) also takes the faster of the nearest lighter and nearest heavier row, so
 * factory ammunition is not flagged only because a lighter row sits just outside the window.
 */
export function saamiListed(cal: string, weightGr: number): SaamiListed | null {
  const std = CARTRIDGE_STANDARDS[standardKey(cal)];
  if (!std || !std.rows.length || std.testBarrelIn == null || !std.saami || !(weightGr > 0)) return null;
  const lo = weightGr * (1 - SAAMI_WEIGHT_WINDOW);
  const hi = weightGr * (1 + SAAMI_WEIGHT_WINDOW);
  let listed = 0;
  for (const [a, b, fps] of std.rows) if (b >= lo && a <= hi && fps > listed) listed = fps;
  if (!std.rows.some(([a, b]) => weightGr >= a && weightGr <= b)) {
    let lightW = -1;
    let lightFps = 0;
    let heavyW = Infinity;
    let heavyFps = 0;
    for (const [a, b, fps] of std.rows) {
      if (b < weightGr) {
        if (b > lightW) { lightW = b; lightFps = fps; } else if (b === lightW && fps > lightFps) lightFps = fps;
      } else if (a > weightGr) {
        if (a < heavyW) { heavyW = a; heavyFps = fps; } else if (a === heavyW && fps > heavyFps) heavyFps = fps;
      }
    }
    if (lightW >= 0 && heavyW < Infinity) listed = Math.max(listed, lightFps, heavyFps);
  }
  if (!(listed > 0)) return null;
  return { listedFps: listed, testBarrelIn: std.testBarrelIn, cartridge: std.saami };
}

/** SAAMI tolerance on nominal velocity for ammunition tested after manufacture (Z299.4). */
export const SAAMI_VELOCITY_TOLERANCE_FPS = 90;
/** Barrel shorter than the SAAMI test barrel: lower the ceiling by this much per inch (high end of 25-35 fps/in). */
export const SHORT_BARREL_FPS_PER_IN = 35;

export type SaamiCeiling = { ceiling: number; listedFps: number; testBarrelIn: number; cartridge: string };

/**
 * Speed ceiling for a cartridge and bullet weight: the highest SAAMI nominal velocity within +/-8% of the
 * bullet weight, plus SAAMI's 90 fps tolerance, minus 35 fps per inch the barrel is shorter than the SAAMI
 * test barrel. No credit for a longer barrel. A weight between two listed rows uses the faster neighbour.
 * null when SAAMI lists no velocity for it.
 */
export function saamiCeiling(cal: string, weightGr: number, barrelIn: number): SaamiCeiling | null {
  const l = saamiListed(cal, weightGr);
  if (!l) return null;
  const short = Number.isFinite(barrelIn) && barrelIn > 0 && barrelIn < l.testBarrelIn ? l.testBarrelIn - barrelIn : 0;
  return { ceiling: Math.round(l.listedFps + SAAMI_VELOCITY_TOLERANCE_FPS - SHORT_BARREL_FPS_PER_IN * short), listedFps: l.listedFps, testBarrelIn: l.testBarrelIn, cartridge: l.cartridge };
}

/**
 * Higher limit used only when blocking a custom load on a Std-Pressure Only firearm: like saamiCeiling, but with
 * no deduction for a short barrel. A short barrel lowers speed, not pressure, so this avoids blocking a normal
 * handload only because the barrel is short.
 */
export function saamiBlockCeiling(cal: string, weightGr: number): number | null {
  const l = saamiListed(cal, weightGr);
  return l ? Math.round(l.listedFps + SAAMI_VELOCITY_TOLERANCE_FPS) : null;
}
