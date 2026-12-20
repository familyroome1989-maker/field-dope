import { GAME, SPECIES_ROWS, isBlockedPair, isModernLeverBlocked, isPressureBlocked, isSpeedBlocked, type Gun, type Load, type SpeciesRow } from "./catalog";
import { isSpeedBlockedFor, speedBlockReasonFor } from "./safety";
import { classUnsuitable, expansionInfo, gameGroup, isTargetOnlyLoad } from "./expansion";
import { displayBand, type DistUnit } from "../units";
import { HUMIDITY_PERCENT, STANDARD_PRESSURE_INHG, atDist, densityRatio, effectiveMv, integrate, muzzleEnergy, solveTrajectory, speedOfSound, type Solution } from "./solver";

export type SuitRow = {
  idx: number;
  name: string;
  region: string;
  verdict: string;
  note: string;
  band: string;
  maxEth: string;
  limit: string;
  sortKey: number;
  rank: string;
  /** What ends the ethical range (see EthicalLimit). Absent on blocked pairs and hand-built rows. */
  ethical?: EthicalLimit;
};

/**
 * Why a species' ethical range ends for a load, from the same 1 yd scan that sets band and maxEth.
 * maxYd: last whole yard that meets energy, expansion speed, and hit probability (1,000 if none fails).
 * vmin: expansion / impact speed floor used by the scan (fps). beyondTable: every checkpoint to 1,000 yd passes.
 */
export type EthicalLimit = {
  maxYd: number;
  ke: number;
  vmin: number;
  beyondTable: boolean;
  energy: boolean;
  expansion: boolean;
  hit: boolean;
};

// Abramowitz & Stegun 7.1.26 approximation of the error function (|error| < 1.5e-7).
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}

function commas(n: number): string {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function verdictTone(v: string): "all" | "fast" | "warn" | "bad" | "neutral" {
  if (v === "Recommended (All-Range)") return "all";
  if (v.startsWith("Recommended")) return "fast";
  if (v.startsWith("Overkill") || v === "Underpowered") return "warn";
  if (v.startsWith("Not") || v.startsWith("Unsafe")) return "bad";
  return "neutral";
}

// 1 yd scan from 0 to 1,000 yd, so bands and max ethical ranges are exact to the yard.
export function evaluateSuitability(gun: Gun, load: Load, tempF: number, altFt: number, zeroYd: number, pressureInHg = STANDARD_PRESSURE_INHG, customMv?: number | null, inclineDeg = 0, rh = HUMIDITY_PERCENT, minExpOverride: number | null = null, headFps = 0): SuitRow[] {
  if (isBlockedPair(gun, load) || isSpeedBlockedFor(gun, load, customMv ?? null)) {
    // Safety guard: no trajectory is computed for a blocked pair.
    const pressure = isPressureBlocked(gun, load);
    const modern = !pressure && isModernLeverBlocked(gun, load);
    const speed = !pressure && !modern && (isSpeedBlocked(gun, load) || isSpeedBlockedFor(gun, load, customMv ?? null));
    const verdict = pressure ? "Unsafe (High-Pressure)" : modern ? "Unsafe (Modern-Lever .45-70 Load)" : speed ? "Unsafe (Fast Custom Load)" : "Unsafe (5.56 in .223 Chamber)";
    const note = pressure ? "High-pressure load on Std-Pressure Only firearm" : modern ? "Modern lever action only .45-70 load on Std-Pressure Only firearm" : speed ? speedBlockReasonFor(load) : "5.56 NATO ammunition in a chamber marked .223 Rem";
    return SPECIES_ROWS.map((sp, idx) => ({ idx, name: sp[0], region: sp[1], verdict, note, band: "—", maxEth: "—", limit: "—", sortKey: 600000 + (idx + 1) / 10000, rank: "—" }));
  }
  const rho = densityRatio(tempF, altFt, rh, pressureInHg);
  const sos = speedOfSound(tempF);
  const mv = effectiveMv(gun, load, tempF, customMv).mv;
  const g7 = load.drag === "G7";
  const bc = g7 ? load.g7 : load.g1;
  const sol: Solution = solveTrajectory(mv, bc, g7, rho, sos, zeroYd, gun.sh, 1000, inclineDeg, headFps);
  const fast = integrate(mv + 50, bc, rho, sos, sol.theta, gun.sh, 1000 * 3 + 3, 500, g7, inclineDeg, headFps);
  type TRow = { yd: number; s: number; v: number; n: number; t: number; n2: number; sigV: number; sigH: number; e: number };
  const rows: TRow[] = [];
  for (let yd = 0; yd <= 1000; yd++) {
    const p = atDist(sol.traj, yd * 3);
    const p2 = atDist(fast, yd * 3);
    rows.push({ yd, s: yd * 3, v: p.v, n: p.n * 12, t: p.t, n2: p2.n * 12, sigV: 0, sigH: 0, e: muzzleEnergy(load.wt, p.v) });
  }
  const sg = gun.group / 2.7;
  for (let i = 0; i < rows.length; i++) {
    const rw = rows[i];
    let slope = 0;
    if (i === rows.length - 1) slope = (rw.n - rows[i - 1].n) / (rw.s - rows[i - 1].s);
    else if (i > 0) slope = (rows[i + 1].n - rows[i - 1].n) / (rows[i + 1].s - rows[i - 1].s);
    const lag = rw.t - rw.s / mv;
    const dmv = (rw.n2 - rw.n) / 50;
    const grp = sg * (rw.s / 3 / 100) * 1.047198;
    rw.sigV = Math.sqrt(grp * grp + Math.pow(10 * dmv, 2) + Math.pow(Math.max(3, 0.03 * rw.s) * Math.abs(slope), 2));
    rw.sigH = Math.sqrt(grp * grp + Math.pow(2 * 17.6 * lag, 2));
  }
  const muzzleE = rows[0].e;
  const shape = Math.sqrt(Math.PI) / 2;
  const exp = expansionInfo(load);
  const out: SuitRow[] = SPECIES_ROWS.map((sp: SpeciesRow, idx: number): SuitRow => {
    const ke = sp[2];
    // Game that needs expansion: impact speed must stay at or above the same "within" threshold the Hold
    // expansion note uses (the app default, maker floor plus safety margin). A user-set minimum can raise
    // that threshold; a lower one never lowers it, so the ethical range never runs past the expansion limit.
    const expFloor = Math.max(exp.appMin, minExpOverride != null && minExpOverride > 0 ? minExpOverride : 0);
    const vmin = sp[3] > 0 && exp.expands ? Math.max(sp[3], expFloor) : sp[3];
    const wrongClass = classUnsuitable(exp.line.cls, gameGroup(GAME[idx]?.gameClass ?? ""), sp[0]);
    const maxMz = sp[5];
    const minWt = sp[6];
    const cap = sp[7];
    const k = sp[4] * shape;
    let firstFail = 0;
    let failFlags = { energy: false, expansion: false, hit: false };
    for (let i = 0; i < rows.length; i++) {
      const rw = rows[i];
      const hit = rw.yd === 0 ? 100 : 100 * erf(k / (2 * Math.max(rw.sigH, 1e-4) * Math.SQRT2)) * erf(k / (2 * Math.max(rw.sigV, 1e-4) * Math.SQRT2));
      if (!(rw.e >= ke && rw.v >= vmin && hit >= 90)) {
        firstFail = i + 1;
        // Every condition that fails at the first failing checkpoint (ties included).
        failFlags = { energy: rw.e < ke, expansion: rw.v < vmin, hit: hit < 90 };
        break;
      }
    }
    let maxE = 0;
    if (firstFail === 0) maxE = 1000;
    else if (firstFail > 1) maxE = rows[firstFail - 2].yd;
    let limit = "Beyond table max";
    if (firstFail > 0) {
      const fr = rows[firstFail - 1];
      limit = fr.e < ke ? "Below min energy" : fr.v < vmin ? "Below expansion velocity" : "Below ethical hit probability";
    }
    let clean = 0;
    if (!(cap <= 0 || mv <= cap)) {
      let nIdx = 0;
      for (let i = 0; i < rows.length; i++) if (-rows[i].v <= -cap) nIdx = i + 1;
      if (nIdx === 0) nIdx = 1;
      if (rows[nIdx - 1].v <= cap) clean = rows[nIdx - 1].yd;
      else if (nIdx >= rows.length) clean = 1e9;
      else clean = rows[nIdx].yd;
    }
    let verdict = "";
    if (wrongClass || (ke >= 1000 && !load.hunt)) verdict = "Not Recommended (Wrong Bullet)";
    else if (load.wt < minWt) verdict = "Not Recommended (Bullet Too Light)";
    else if ((maxMz > 0 && muzzleE > maxMz) || (cap > 0 && muzzleE > 3.5 * ke)) verdict = "Overkill";
    else if (maxE <= 0) verdict = "Underpowered";
    else if (clean <= 100 && maxE - clean >= 25) verdict = "Recommended (All-Range)";
    else if (clean <= 200 && maxE - clean >= 25) verdict = "Recommended (Fast Close-In)";
    else if (clean <= 100 || clean >= maxE) verdict = "Underpowered";
    else verdict = "Overkill (Too Fast Close-In)";

    let note = "";
    if (verdict === "Unsafe (High-Pressure)") note = "High-pressure load on Std-Pressure Only firearm";
    else if (verdict === "Not Recommended (Wrong Bullet)") note = wrongClass ?? "FMJ, varmint, or target bullet on game that needs at least 1,000 ft-lb";
    else if (verdict === "Not Recommended (Bullet Too Light)") note = "Bullet " + load.wt + " gr < " + minWt + " gr minimum";
    else if (verdict === "Underpowered") {
      if (maxE <= 0) note = "Insufficient " + (limit === "Below min energy" ? "energy" : limit === "Below expansion velocity" ? "expansion velocity" : "hit probability") + " even at close range";
      else if (clean >= maxE) note = "Ethical 0–" + Math.round(maxE) + " yd, but >" + commas(cap) + " fps until " + (clean >= 1e9 ? "beyond table" : Math.round(clean) + " yd");
      else note = "Clean ethical window only " + Math.round(clean) + "–" + Math.round(maxE) + " yd";
    } else if (verdict === "Overkill") note = "Excessive energy (" + commas(muzzleE) + " ft-lb at muzzle)";
    else if (verdict === "Overkill (Too Fast Close-In)") note = clean >= 1e9 ? "Never slows below " + commas(cap) + " fps within the table" : "Clean-meat only past " + Math.round(clean) + " yd (>" + commas(cap) + " fps)";
    else if (clean === 0) note = "Clean from muzzle";
    else note = (ke >= 1500 ? "Splash / penetration risk" : "Bloodshot risk") + " (0–" + Math.round(clean) + " yd, >" + commas(cap) + " fps)";

    const bad = verdict.startsWith("Uns") || verdict.startsWith("Not");
    const band = bad ? "—" : maxE > 0 && clean < maxE ? Math.round(clean) + "–" + Math.round(maxE) + " yd" : "None";
    const maxEth = bad ? "—" : firstFail === 0 ? "≥ " + Math.round(maxE) : String(Math.round(maxE));
    const lim = bad ? "—" : limit;
    const tie = (idx + 1) / 10000;
    let sortKey: number;
    if (verdict.startsWith("Recommended")) {
      const width = maxE - clean;
      sortKey = (verdict === "Recommended (All-Range)" ? 100000 : 200000) - Math.max(width, 0) * 10 - maxE / 100 + tie;
    } else {
      sortKey = (verdict.startsWith("Overkill") ? 300000 : verdict === "Underpowered" ? 400000 : verdict.startsWith("Not") ? 500000 : verdict.startsWith("Unsafe") ? 600000 : 700000) + tie;
    }
    const ethical: EthicalLimit = { maxYd: maxE, ke, vmin, beyondTable: firstFail === 0, ...failFlags };
    return { idx, name: sp[0], region: sp[1], verdict, note, band, maxEth, limit: lim, sortKey, rank: "—", ethical };
  });
  out.sort((a, b) => a.sortKey - b.sortKey);
  let recCount = 0;
  out.forEach((r) => {
    if (r.verdict.startsWith("Recommended")) {
      recCount++;
      r.rank = recCount <= 3 ? "#" + recCount : String(recCount);
    }
  });
  return out;
}

export function verdictCounts(rows: SuitRow[]): Record<string, number> {
  const counts: Record<string, number> = {};
  rows.forEach((r) => {
    const key = r.verdict.startsWith("Overkill") ? "Overkill" : r.verdict.startsWith("Not") || r.verdict.startsWith("Unsafe") ? "Not Recommended / Unsafe" : r.verdict;
    counts[key] = (counts[key] ?? 0) + 1;
  });
  return counts;
}

export const VERDICT_COUNT_KEYS = ["Recommended (All-Range)", "Recommended (Fast Close-In)", "Overkill", "Underpowered", "Not Recommended / Unsafe"] as const;

export type GameListMode = "all" | "mine";

export function rowsForGameList(rows: SuitRow[], mode: GameListMode, selectedNames: ReadonlySet<string>): { rows: SuitRow[]; note: string | null } {
  if (mode !== "mine") return { rows, note: null };
  if (selectedNames.size === 0) return { rows: [], note: "My Game has no species checked." };
  return { rows: rows.filter((row) => selectedNames.has(row.name)), note: null };
}

export function topRecommendedNames(rows: SuitRow[], mode: GameListMode, selectedNames: ReadonlySet<string>): { names: string[]; note: string | null } {
  const scoped = rowsForGameList(rows, mode, selectedNames);
  if (scoped.note) return { names: [], note: scoped.note };
  const names = scoped.rows.filter((row) => row.verdict.startsWith("Recommended")).slice(0, 3).map((row) => row.name);
  if (mode === "mine" && names.length === 0) return { names: [], note: "None of the selected My Game species are recommended." };
  return { names, note: null };
}

/** Minimum ethical impact energy (ft-lb) for a game animal, from the catalog. */
export function minEthicalEnergy(game: { name: string }): number | null {
  const sp = SPECIES_ROWS.find((r) => r[0] === game.name);
  return sp ? sp[2] : null;
}

/**
 * Hunting warning for today's animal at the current distance, or null when the load is fine there.
 * Order: target load, impact energy below the ethical minimum, then the suitability verdict or band.
 */
export function todayWarning(a: { game: { name: string }; load: Load; row: SuitRow | undefined; energyFtLb: number; atDist: string; coversBand: boolean; distUnit?: DistUnit }): string | null {
  const name = a.game.name;
  if (isTargetOnlyLoad(a.load)) return "Target load (FMJ, target, or match): paper and steel only. Not for hunting " + name + ".";
  const min = minEthicalEnergy(a.game);
  if (min != null && a.energyFtLb < min) return "Below ethical energy for " + name + " at " + a.atDist + ": " + commas(a.energyFtLb) + " ft-lb (needs " + commas(min) + " ft-lb).";
  const row = a.row;
  if (!row) return null;
  const why = row.note ? " " + row.note + (/[.]$/.test(row.note) ? "" : ".") : "";
  if (!row.verdict.startsWith("Recommended")) return row.verdict + " for " + name + "." + why;
  if (!a.coversBand) {
    const where = row.band && row.band !== "None" && row.band !== "\u2014" ? " Recommended range " + displayBand(row.band, a.distUnit ?? "yd") + "." : "";
    return "Outside the recommended range for " + name + " at " + a.atDist + "." + where + (row.limit && row.limit !== "Beyond table max" ? " Limit: " + row.limit + "." : "");
  }
  return null;
}

/**
 * Hold, Hunting, today's animal: plain-English reason the ethical range ends where it does, or null when there is
 * no ethical range to explain (blocked, wrong bullet, bullet too light, or no limit detail).
 * Distances are shown in the chosen unit. The limiting factors come from the suitability scan itself.
 */
export function ethicalMaxText(row: SuitRow | undefined, dist: (yd: number) => string, unit: string): string | null {
  if (!row || !row.ethical) return null;
  if (row.verdict.startsWith("Not") || row.verdict.startsWith("Uns")) return null;
  const f = row.ethical;
  const d = (yd: number) => dist(yd) + " " + unit;
  if (f.beyondTable) return "Max ethical " + "\u2265" + " " + d(f.maxYd) + " — still meets energy, expansion, and hit probability at the " + d(1000) + " table limit";
  const reasons: string[] = [];
  if (f.energy) reasons.push(commas(f.ke) + " ft-lb ethical energy");
  if (f.expansion) reasons.push("bullet expansion (" + commas(f.vmin) + " fps)");
  if (f.hit) reasons.push("ethical hit probability");
  const joined = reasons.length > 2 ? reasons.slice(0, -1).join(", ") + ", and " + reasons[reasons.length - 1] : reasons.join(" and ");
  const why = reasons.length ? "limited by " + joined : "limited by the next yard";
  if (f.maxYd <= 0) return "No ethical range for " + row.name + " — " + why + " from the muzzle";
  return "Max ethical " + d(f.maxYd) + " — " + why;
}
