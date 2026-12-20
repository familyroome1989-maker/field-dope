import type { Load } from "./catalog";

/**
 * Bullet construction class, used for the species suitability matrix.
 * varmint: thin-jacket polymer-tip varmint bullets. standard: cup-and-core soft point or tipped.
 * premium: bonded, partitioned or monolithic copper. dgExpanding: heavy dangerous-game expanding.
 * solid: non-expanding solids. nonHunting: FMJ, target and match bullets.
 */
export type BulletClass = "varmint" | "standard" | "premium" | "dgExpanding" | "solid" | "nonHunting" | "rimfireSolid";

export type BulletLine = {
  id: string;
  label: string;
  cls: BulletClass;
  /** Slowest impact speed (fps) at which the line is expected to expand. 0 = not an expanding bullet. */
  floor: number;
  /** Upper end of the maker's published performance window, if any. */
  upper: number | null;
  /** true = maker publishes the figure; false = no maker figure, a conservative estimate. */
  published: boolean;
  source: string;
};

// Maker figures and sources. Where makers give two figures, the higher one is used.
// Hornady: 2026 Product Catalog "Ideal Performance Envelope"; ELD-X and V-MAX product pages.
// Federal: Terminal Ascent release ("as low as 1,400 fps"); product pages list "Terminal Performance Minimum
// Velocity" 1600 (Trophy Bonded Tip) and 1900 (Fusion). Barnes: "How to pick the best hunting bullet" blog
// (TTSX ~1800, recommends 1900-2000+; LRX ~1600, recommends 1700-1800+). Nosler: 2026 product guide (1800 fps
// minimum for hunting bullets; AccuBond Long Range 1300).
const L = (id: string, label: string, cls: BulletClass, floor: number, upper: number | null, published: boolean, source: string): BulletLine => ({ id, label, cls, floor, upper, published, source });

export const BULLET_LINES = {
  solid: L("solid", "Solid (non-expanding)", "solid", 0, null, true, "Non-expanding by design"),
  varmint: L("varmint", "Varmint polymer tip (V-MAX, NTX, varmint tip)", "varmint", 1600, 4000, true, "Hornady V-MAX page and 2026 catalog"),
  nonHunting: L("nonHunting", "FMJ / target / match", "nonHunting", 0, null, true, "Not a hunting bullet"),
  rimfire: L("rimfire", "Rimfire hollow or soft point", "standard", 1000, null, false, "No maker figure found (estimate)"),
  xtp: L("xtp", "Hornady XTP (handgun)", "standard", 800, 1800, true, "Hornady 2026 catalog"),
  handgun: L("handgun", "Handgun hollow or soft point", "standard", 900, null, false, "No maker figure found (estimate)"),
  terminalAscent: L("terminalAscent", "Federal Terminal Ascent", "premium", 1400, null, true, "Federal (as low as 1,400 fps)"),
  trophyBondedTip: L("trophyBondedTip", "Federal Trophy Bonded Tip", "premium", 1600, null, true, "Federal product page"),
  bearClaw: L("bearClaw", "Federal Trophy Bonded Bear Claw", "dgExpanding", 1800, null, false, "No maker figure found (estimate)"),
  aFrame: L("aFrame", "Swift A-Frame", "dgExpanding", 1800, null, false, "No maker figure found (estimate)"),
  dgx: L("dgx", "Hornady DGX Bonded", "dgExpanding", 1800, 2500, true, "Hornady 2026 catalog"),
  fusionTipped: L("fusionTipped", "Federal Fusion Tipped", "premium", 1900, null, false, "No maker figure found; Fusion figure used (estimate)"),
  fusion: L("fusion", "Federal Fusion", "premium", 1900, null, true, "Federal product page"),
  copper: L("copper", "Monolithic copper (Trophy Copper, Copper Extreme Point)", "premium", 2000, null, false, "No maker figure found (estimate)"),
  ttsx: L("ttsx", "Barnes TTSX", "premium", 1800, null, true, "Barnes (water-tank test; recommends 1,900-2,000+)"),
  lrx: L("lrx", "Barnes LRX", "premium", 1600, null, true, "Barnes (water-tank test; recommends 1,700-1,800+)"),
  tsx: L("tsx", "Barnes TSX / XFB / XPB", "premium", 2000, null, false, "No maker figure found (estimate)"),
  tactx: L("tactx", "Barnes TAC-TX (all-copper)", "premium", 2000, null, false, "Barnes: all-copper expanding bullet for short AR barrels; no velocity figure found (estimate)"),
  harvest: L("harvest", "Barnes Harvest", "standard", 2000, null, false, "No maker figure found (estimate)"),
  eldx: L("eldx", "Hornady ELD-X", "standard", 1800, 2800, true, "Hornady 2026 catalog"),
  sst: L("sst", "Hornady SST", "standard", 2000, 2800, true, "Hornady 2026 catalog"),
  cx: L("cx", "Hornady CX", "premium", 2300, 3000, true, "Hornady 2026 catalog"),
  monoflex: L("monoflex", "Hornady MonoFlex", "premium", 1600, 2300, true, "Hornady 2026 catalog"),
  interlock: L("interlock", "Hornady InterLock", "standard", 2000, 2800, true, "Hornady 2026 catalog"),
  ftx: L("ftx", "Hornady FTX", "standard", 1400, 2200, true, "Hornady 2026 catalog"),
  accubondLr: L("accubondLr", "Nosler AccuBond Long Range", "premium", 1300, null, true, "Nosler"),
  noslerPremium: L("noslerPremium", "Nosler AccuBond / Partition", "premium", 1800, null, true, "Nosler 2026 product guide"),
  ballisticTip: L("ballisticTip", "Nosler Ballistic Tip", "standard", 1800, null, true, "Nosler 2026 product guide"),
  berger: L("berger", "Berger hunting bullet", "standard", 2000, null, false, "No maker figure found (estimate)"),
  bonded: L("bonded", "Bonded soft point (Power Max, Federal Bonded)", "premium", 1900, null, false, "No maker figure found (estimate)"),
  softPoint: L("softPoint", "Cup-and-core soft point", "standard", 1800, null, false, "No maker figure found (estimate)"),
  rimfireSolid: L("rimfireSolid", "Rimfire solid (round nose, LRN, solid)", "rimfireSolid", 0, null, true, "Non-expanding; suitable for small game only"),
  straightWallSoftPoint: L("straightWallSoftPoint", "Traditional jacketed soft point (straight-wall cartridge)", "standard", 1500, null, false, "Estimate: straight-wall soft points typically begin opening near 1,500 fps; ~1,700 fps for full mushrooming."),
} as const satisfies Record<string, BulletLine>;

const RIMFIRE = new Set([".22LR", ".22WMR", ".17HMR"]);
const HANDGUN = new Set(["9mm", ".45ACP", "10mm", ".357Mag", ".44Mag"]);
/** Straight-wall (and near straight-wall) rifle cartridges in the catalog. */
export const STRAIGHT_WALL = new Set([".350Leg", ".400Leg", ".450BM", ".444Marlin", ".45-70", ".360BH", ".44Mag", ".357Mag"]);

/** Names that mean a bullet that is not made for game: FMJ, ball, target, match, and cast or plain lead target bullets. */
const FMJ_NAME = /\bfmj\b|full[- ]metal|\bball\b|\bmatch\b|matchking|\bsmk\b|\botm\b|\btarget\b/i;
const CAST_NAME = /\bcast\b|\blead\b(?![- ]?free)|\blrn\b|\blswc\b|\bswc\b|wadcutter|\bwc\b|\blfn\b|gas[- ]check/i;
const SOLID_NAME = /solid core|sledgehammer|\bdgs\b|\bsolid\b/i;

/** What a custom load's name says about the bullet. FMJ / target names win over cast, cast over solid. */
export type LoadKind = "expanding" | "fmj" | "solid" | "cast";
export function inferLoadKind(name: string): LoadKind {
  if (FMJ_NAME.test(name)) return "fmj";
  if (CAST_NAME.test(name)) return "cast";
  if (SOLID_NAME.test(name)) return "solid";
  return "expanding";
}

/** Names that point to a lead (not jacketed or plated) bullet. */
export function nameImpliesLead(name: string): boolean {
  return CAST_NAME.test(name);
}

/** Which bullet line a load belongs to (by bullet type, caliber, and name). Unknown loads get the conservative soft-point estimate. */
export function bulletLineFor(load: Pick<Load, "name" | "cal" | "bullet">): BulletLine {
  const n = load.name;
  const B = BULLET_LINES;
  // Names that say FMJ, match, target or cast lead decide the class whatever the bullet type says.
  if (FMJ_NAME.test(n) || CAST_NAME.test(n)) return RIMFIRE.has(load.cal) ? B.rimfireSolid : B.nonHunting;
  if (load.bullet === "solid" || /solid core|sledgehammer|\bdgs\b/i.test(n)) return RIMFIRE.has(load.cal) ? B.rimfireSolid : B.solid;
  if (/v-max|vmax|\bntx\b|varmint/i.test(n)) return B.varmint;
  if (load.bullet === "fmj" || load.bullet === "target") return RIMFIRE.has(load.cal) ? B.rimfireSolid : B.nonHunting;
  if (RIMFIRE.has(load.cal)) return B.rimfire;
  if (HANDGUN.has(load.cal)) {
    if (/fusion/i.test(n)) return /fusion tipped/i.test(n) ? B.fusionTipped : B.fusion;
    // Traditional jacketed soft points in .357 Mag / .44 Mag use the straight-wall soft-point estimate.
    if (STRAIGHT_WALL.has(load.cal) && !/fusion|tip|bonded/i.test(n) && /\bjsp\b|soft point|\bsp\b|\bsprn\b/i.test(n) && !/hollow|\bjhp\b|\bsjhp\b/i.test(n)) return B.straightWallSoftPoint;
    return /\bxtp\b/i.test(n) ? B.xtp : B.handgun;
  }
  if (/terminal ascent/i.test(n)) return B.terminalAscent;
  if (/trophy bonded tip/i.test(n)) return B.trophyBondedTip;
  if (/bear claw/i.test(n)) return B.bearClaw;
  if (/a-frame/i.test(n)) return B.aFrame;
  if (/\bdgx\b/i.test(n)) return B.dgx;
  if (/fusion tipped/i.test(n)) return B.fusionTipped;
  if (/fusion/i.test(n)) return B.fusion;
  if (/trophy copper|copper extreme/i.test(n)) return B.copper;
  if (/ttsx/i.test(n)) return B.ttsx;
  if (/\blrx\b/i.test(n)) return B.lrx;
  if (/tac-tx/i.test(n)) return B.tactx;
  if (/\btsx\b|triple[- ]shock|\bxfb\b|\bxpb\b/i.test(n)) return B.tsx;
  if (/harvest/i.test(n)) return B.harvest;
  if (/eld-x/i.test(n)) return B.eldx;
  if (/\bsst\b/i.test(n)) return B.sst;
  if (/\bcx\b/i.test(n)) return B.cx;
  if (/monoflex/i.test(n)) return B.monoflex;
  if (/interlock/i.test(n)) return B.interlock;
  if (/\bftx\b/i.test(n)) return B.ftx;
  if (/accubond (long range|lr)|\bablr\b/i.test(n)) return B.accubondLr;
  if (/accubond|partition/i.test(n)) return B.noslerPremium;
  if (/ballistic tip/i.test(n)) return B.ballisticTip;
  if (/berger/i.test(n)) return B.berger;
  if (/bonded|power max/i.test(n)) return B.bonded;
  // Traditional (plain, not tipped) jacketed soft points in straight-wall cartridges: estimated 1,500 fps.
  if (STRAIGHT_WALL.has(load.cal) && !/tip|deer season|hollow|\bhp\b/i.test(n)) return B.straightWallSoftPoint;
  return B.softPoint;
}

/** FMJ, target, and match loads (not rimfire solids): rated for paper and steel only, never for game. */
export function isTargetOnlyLoad(load: Pick<Load, "name" | "cal" | "bullet">): boolean {
  return bulletLineFor(load).cls === "nonHunting";
}

/** Safety margin above the maker floor: the larger of 100 fps and 10%, rounded up to the next 50 fps. */
export function appMinFor(floor: number): number {
  if (!(floor > 0)) return 0;
  return Math.ceil((floor + Math.max(100, floor * 0.1)) / 50) * 50;
}

export type ExpansionInfo = {
  line: BulletLine;
  /** Maker floor (or conservative estimate). Below this: expansion not expected. */
  floor: number;
  /** App default minimum expansion speed: floor plus the safety margin. */
  appMin: number;
  /** false for solids, FMJ, target and match bullets. */
  expands: boolean;
  estimate: boolean;
};

export function expansionInfo(load: Pick<Load, "name" | "cal" | "bullet">): ExpansionInfo {
  const line = bulletLineFor(load);
  return { line, floor: line.floor, appMin: appMinFor(line.floor), expands: line.floor > 0, estimate: !line.published };
}

export type ExpansionBand = "notExpected" | "marginal" | "within" | "na";

/**
 * Expansion verdict for an impact speed. Never promises expansion.
 * userMin (if set) raises the "within" threshold; it never lowers the "not expected" line below the maker floor.
 */
export function expansionBand(info: ExpansionInfo, impactFps: number, userMin: number | null = null): { band: ExpansionBand; label: string } {
  if (!info.expands) return { band: "na", label: "Not an expanding bullet" };
  const within = Math.max(info.appMin, userMin != null && userMin > 0 ? userMin : 0);
  if (impactFps < info.floor) return { band: "notExpected", label: "Expansion not expected" };
  if (impactFps < within) return { band: "marginal", label: "Marginal expansion" };
  if (info.line.upper != null && impactFps > info.line.upper) return { band: "within", label: info.estimate ? "Within the estimated range (above the usual window: may break up)" : "Within the maker's range (above the ideal window: may break up)" };
  return { band: "within", label: info.estimate ? "Within the estimated range (estimate)" : "Within the maker's range" };
}

/** Plain words describing where the default comes from, for the UI. */
export function expansionSourceText(info: ExpansionInfo): string {
  if (!info.expands) return info.line.label + ": not an expanding bullet.";
  const what = info.estimate ? (info.line.id === "straightWallSoftPoint" ? info.line.source : "Estimate: no maker figure found. Conservative " + info.floor + " fps used") : "Maker's minimum " + info.floor + " fps (" + info.line.source + ")";
  return info.line.label + ". " + what + "; app default " + info.appMin + " fps adds a safety margin. Expansion is tested in gel or water and is never guaranteed in an animal.";
}

/** Caution when a user-set minimum is below the maker floor (or estimate). */
export function userMinCaution(info: ExpansionInfo, userMin: number | null): string | null {
  if (!info.expands || userMin == null || !(userMin >= 0) || userMin >= info.floor) return null;
  return "Your minimum expansion speed (" + Math.round(userMin) + " fps) is below " + (info.estimate ? "the conservative estimate" : "the bullet maker's minimum") + " of " + info.floor + " fps for " + info.line.label + ". Below that speed expansion is not expected. Game ranges keep the app default.";
}

/** Species groups for the bullet-class matrix (Hornady size classes; dangerous game split out). */
export type GameGroup = "small" | "medium" | "large" | "dangerous" | "heavyDangerous";

export function gameGroup(gameClass: string): GameGroup {
  const c = gameClass.toLowerCase();
  if (c.includes("dangerous game (heavy)")) return "heavyDangerous";
  if (c.includes("dangerous")) return "dangerous";
  if (c.startsWith("large game") || c.includes("very large") || c.includes("plains game (large)") || c.includes("plains game (tough)") || c.includes("plains game (very large)")) return "large";
  if (c.includes("medium big game") || c.startsWith("medium game") || c.includes("large predator") || c.includes("plains game (small)") || c.includes("medium-large")) return "medium";
  return "small";
}

/** Reason a bullet class is unsuitable for a species group at any velocity, or null. */
/** Species small enough for a non-expanding rimfire solid (squirrel and rabbit/hare size or smaller). */
export const SMALL_RIMFIRE_GAME = new Set(["Squirrel", "Rabbit / Hare", "Weasel", "Mink"]);

export function classUnsuitable(cls: BulletClass, group: GameGroup, speciesName?: string): string | null {
  if (cls === "rimfireSolid" && !SMALL_RIMFIRE_GAME.has(speciesName ?? "")) return "Rimfire solid (non-expanding): suitable only for squirrel and rabbit/hare-sized game";
  if (cls === "nonHunting") return "FMJ, target, match, or cast lead bullet: not made for game";
  if (cls === "varmint" && group !== "small") return "Varmint bullet: built to break up fast, not enough penetration for this animal";
  if (cls === "standard" && (group === "dangerous" || group === "heavyDangerous")) return "Standard cup-and-core bullet: not built for dangerous game";
  if (cls === "solid" && group !== "heavyDangerous") return "Solid (non-expanding) bullet: meant for heavy dangerous game only";
  return null;
}
