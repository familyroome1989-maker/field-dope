import raw from "../catalog.json";
import { expansionInfo, inferLoadKind, nameImpliesLead, type LoadKind } from "./expansion";
import { calKeyText, saamiBlockCeiling, standardKey } from "./saamiLookup";
import { CARTRIDGE_STANDARDS } from "./standards";
import { smartFilter } from "../search";

export type { LoadKind };

export type BulletType = "expanding" | "solid" | "fmj" | "target";

export type Gun = {
  id: string;
  name: string;
  maker: string;
  cal: string;
  barrel: number;
  sh: number;
  zero: number;
  twist: number;
  unit: "MOA" | "MIL";
  click: number;
  scope: string;
  /** Std-Pressure Only: high-pressure loads are hard-blocked. */
  std: boolean;
  group: number;
  /** Gas-operated pistol: lead or exposed-lead bullets get a caution. */
  gasPistol: boolean;
  /** Added by the user (not part of the built-in library). */
  custom?: boolean;
  /** Barrel stamp for the .223 / 5.56 family. Only "556" and "wylde" accept 5.56 NATO ammunition. */
  chamber?: Chamber;
};

/** What the barrel is stamped, for the .223 / 5.56 family. */
export type Chamber = "223rem" | "556" | "wylde" | "unknown";

export type Load = {
  id: string;
  name: string;
  cal: string;
  wt: number;
  g1: number;
  g7: number;
  mv: number;
  ref: number;
  drag: "G1" | "G7";
  type: string;
  bullet: BulletType;
  hp: boolean;
  tc: number;
  hunt: boolean;
  vital: number;
  /** Lead or polymer-coated lead bullet (not copper jacketed or plated). */
  lead: boolean;
  /** Loaded for modern lever actions only (not older or weaker actions). */
  modernOnly: boolean;
  /** App default minimum expansion speed: the bullet line's maker floor (or estimate) plus a safety margin. 0 = not an expanding bullet. */
  minExp: number;
  /** Bullet diameter (in), for the twist-rate stability check. */
  dia?: number;
  custom?: boolean;
};

export type Species = {
  id: string;
  name: string;
  region: string;
  gameClass: string;
  vitalZoneIn: number;
};

export type SpeciesRow = [string, string, number, number, number, number, number, number];

/** Lower case, single spaces, no spaces next to dots or slashes: "5.56 NATO", "5.56nato" and " .223  Rem " compare equal to their plain forms. */
function normCal(cal: string): string {
  return calKeyText(cal);
}

const FAMILY_223 = new Set([".223", ".223 rem", ".223 remington", ".223rem", ".223 wylde", ".223wylde", "5.56", "5.56 nato", "5.56nato", "5.56x45", "5.56x45mm", "5.56 x 45", "5.56 x 45mm", "5.56 mm", "5.56mm"].map(normCal));

export function caliberFamily(cal: string): string {
  if (FAMILY_223.has(normCal(cal))) return "223/5.56";
  // Other spellings of a built-in cartridge (".30-06 Springfield", ".350 Legend") are the same caliber.
  return standardKey(cal);
}

/** The built-in spelling of a caliber label when it is a known cartridge, else the label trimmed. */
export function canonicalCaliber(cal: string): string {
  if (is223Family(cal)) return chamberFromCalLabel(cal) === "556" ? "5.56" : standardKey(cal) === ".223" ? ".223" : cal.trim();
  return standardKey(cal);
}

/** True for the .223 Rem / 5.56 NATO cartridge family. */
export function is223Family(cal: string): boolean {
  return FAMILY_223.has(normCal(cal));
}

/** Barrel stamp implied by a caliber label: "5.56" / "5.56 NATO" means 5.56 NATO, ".223 Wylde" means Wylde. null when the label says nothing. */
export function chamberFromCalLabel(cal: string): Chamber | null {
  const n = normCal(cal);
  if (!FAMILY_223.has(n)) return null;
  if (n.includes("wylde")) return "wylde";
  if (n.startsWith("5.56")) return "556";
  return null;
}

/**
 * 5.56 NATO ammunition in a chamber stamped only .223 Rem (or not known): SAAMI calls this an unsafe
 * combination (higher pressure). Only a 5.56 NATO or .223 Wylde chamber accepts 5.56 ammunition.
 */
export function isChamberBlocked(gun: Partial<Pick<Gun, "cal" | "chamber">>, load: Partial<Pick<Load, "cal">>): boolean {
  // Any 5.56 spelling ("5.56", "5.56 NATO", "5.56x45", "5.56mm") counts as 5.56 NATO ammunition.
  if (load.cal == null || chamberFromCalLabel(load.cal) !== "556" || gun.cal == null || !is223Family(gun.cal)) return false;
  return !(gun.chamber === "556" || gun.chamber === "wylde");
}

export function calibersMatch(a: string, b: string): boolean {
  return caliberFamily(a) === caliberFamily(b);
}

/** Name-based fallback only. The catalog carries an explicit hunting flag per load. */
export function isHuntingLoad(name: string): boolean {
  return !/fmj|target|v-max|vmax|varmint|\bmatch\b|matchking|smk|\botm\b|subsonic|sub-x|automatch|gold medal|standard velocity|cprn|\bntx\b|\blrn\b/i.test(name);
}

function bulletLabel(bullet: BulletType): string {
  if (bullet === "fmj") return "FMJ";
  if (bullet === "target") return "Target";
  if (bullet === "solid") return "Solid (non-expanding)";
  return "Hunting";
}

export const GUNS: Gun[] = raw.firearms.map((g) => {
  const unit: "MOA" | "MIL" = g.turretUnit === "MIL" ? "MIL" : "MOA";
  return {
    id: g.id,
    name: g.name,
    maker: g.maker,
    cal: g.caliber,
    barrel: g.barrelIn,
    sh: g.sightHeightIn,
    zero: g.zeroYd,
    twist: g.twistIn,
    unit,
    click: g.clickValue,
    scope: g.clickValue + " " + unit + " per click",
    std: g.stdPressureOnly,
    group: g.groupMoa,
    gasPistol: g.gasOperatedPistol === true,
    ...(is223Family(g.caliber) ? { chamber: (g.caliber === "5.56" ? "556" : "223rem") as Chamber } : {}),
  };
});

export const LOADS: Load[] = raw.ammo.map((a) => {
  const bullet = a.bulletType as BulletType;
  const drag: "G1" | "G7" = a.preferredDrag === "G7" ? "G7" : "G1";
  return {
    id: a.id,
    name: a.name,
    cal: a.caliber,
    wt: a.weightGr,
    g1: a.bcG1,
    g7: a.bcG7,
    mv: a.mvFps,
    ref: a.refBarrelIn,
    drag,
    type: bulletLabel(bullet),
    bullet,
    hp: a.highPressure,
    tc: a.mvTempFpsPerF,
    hunt: a.hunting,
    vital: a.vitalZoneIn,
    lead: a.leadBullet,
    modernOnly: a.modernLeverOnly,
    minExp: expansionInfo({ name: a.name, cal: a.caliber, bullet }).appMin,
    dia: a.diameterIn,
  };
});

export const GAME: Species[] = raw.game.map((g) => ({
  id: g.id,
  name: g.name,
  region: g.region,
  gameClass: g.gameClass,
  vitalZoneIn: g.vitalZoneIn,
}));

export const SPECIES_ROWS: SpeciesRow[] = raw.game.map((g) => [
  g.name,
  g.region,
  g.minKeFtLb,
  g.minVelFps,
  g.vitalZoneIn,
  g.maxSensibleMeFtLb ?? 0,
  g.minBulletWeightGr,
  g.maxIdealImpactVelFps ?? 0,
]);

export const REGIONS = ["All", "North America", "Europe / Asia / Exotic", "Africa — Plains Game", "Africa — Dangerous Game"] as const;

export const CALIBERS = [...new Set(GUNS.map((g) => g.cal))].sort((a, b) => a.localeCompare(b));

export const COVERAGE_TIERS = ["Squirrel", "Coyote", "Whitetail Deer", "Elk", "Greater Kudu", "Cape Buffalo"] as const;

export const XPR_ID = GUNS.find((g) => g.name === "Winchester XPR .350 Legend (22\")")?.id ?? GUNS[0].id;
export const POWER_SHOK_ID = LOADS.find((l) => l.name === "Federal 180 Power-Shok (.350Leg)")?.id ?? LOADS[0].id;

export function gunById(id: string): Gun {
  return GUNS.find((g) => g.id === id) ?? GUNS.find((g) => g.id === XPR_ID) ?? GUNS[0];
}

export function loadById(id: string): Load | undefined {
  return LOADS.find((l) => l.id === id);
}

/**
 * Hard safety block: a Std-Pressure Only firearm (built-in, or a custom one the user marked
 * standard-pressure) never pairs with a high-pressure, +P, or hyper-velocity load.
 */
/**
 * Older or weaker firearm (Std-Pressure Only, or a custom firearm not answered modern) with a .45-70 load
 * marked for modern lever actions only (built-in modern-lever loads, or custom .45-70 loads not confirmed
 * as standard-pressure or faster than the standard-pressure factory loads).
 */
export function isModernLeverBlocked(gun: Pick<Gun, "std">, load: Partial<Pick<Load, "modernOnly">>): boolean {
  // Fail safe: anything not explicitly marked modern is treated as blocked.
  return gun.std !== false && load.modernOnly === true;
}

export function isBlockedPair(gun: Pick<Gun, "std"> & Partial<Pick<Gun, "cal" | "chamber">>, load: Pick<Load, "hp"> & Partial<Pick<Load, "cal" | "wt" | "mv" | "custom" | "modernOnly">>): boolean {
  return isPressureBlocked(gun, load) || isModernLeverBlocked(gun, load) || isSpeedBlocked(gun, load) || isChamberBlocked(gun, load);
}

/** A custom load is blocked on a Std-Pressure Only firearm when it is more than 5% faster than the fastest comparable factory load. */
export const SPEED_MARGIN = 1.05;
const REFERENCE_WEIGHT_WINDOW = 0.15;

/**
 * Fastest built-in factory load of a cartridge (standard-pressure only, unless includeHp) with a bullet weight
 * within 15% of wt. When none is that close, the loads nearest in weight are used. null when the cartridge has
 * no factory load of that kind.
 */
export function factoryReferenceSpeed(cal: string, wt: number, includeHp = false): number | null {
  const pool = LOADS.filter((l) => calibersMatch(l.cal, cal) && (includeHp || !l.hp) && l.mv > 0);
  if (!pool.length) return null;
  const near = pool.filter((l) => Math.abs(l.wt - wt) <= wt * REFERENCE_WEIGHT_WINDOW);
  if (near.length) return Math.max(...near.map((l) => l.mv));
  const gap = Math.min(...pool.map((l) => Math.abs(l.wt - wt)));
  return Math.max(...pool.filter((l) => Math.abs(l.wt - wt) <= gap + 5).map((l) => l.mv));
}

/**
 * Std-Pressure Only firearm with a custom load marked standard-pressure whose typed speed is more than 5% above
 * the fastest comparable standard-pressure factory load. Applies where SAAMI lists no velocity for the cartridge
 * Where SAAMI lists velocities, the load is blocked when its typed speed is above the SAAMI limit (listed speed
 * plus the 90 fps tolerance, with no short-barrel deduction). Applies to built-in Std-Pressure Only firearms and
 * to custom firearms answered standard-pressure only. A cartridge with no standard-pressure factory load at all is
 * blocked for custom loads on these firearms.
 */
export function isSpeedBlocked(gun: Pick<Gun, "std">, load: Partial<Pick<Load, "hp" | "cal" | "wt" | "mv" | "custom">>): boolean {
  if (gun.std === false || load.custom !== true || load.hp !== false || !load.cal) return false;
  const wt = load.wt ?? 0;
  const ceiling = saamiBlockCeiling(load.cal, wt);
  if (ceiling != null) return !(load.mv != null && load.mv > 0) || load.mv > ceiling;
  if (!(load.mv != null && load.mv > 0)) return true;
  const ref = factoryReferenceSpeed(load.cal, wt, false);
  return ref == null || load.mv > ref * SPEED_MARGIN;
}

export type LoadSpeedStatus = "ok" | "flagHighPressure" | "refuse";
export type LoadSpeedCheck = { status: LoadSpeedStatus; /** Speed limit for a standard-pressure load of this cartridge and weight, or null when nothing to compare with. */ limit: number | null; basis: "saami" | "factory" | null };

/**
 * Check the typed speed of a load being created, whatever gun it will be used in.
 * Limit: the SAAMI ceiling for the cartridge and bullet weight (listed speed plus 90 fps), or, where SAAMI lists no velocity,
 * 5% above the fastest standard-pressure factory load of similar weight.
 * - at or under the limit: ok.
 * - over the limit but within 5% of it: the load may not be saved as "not high pressure" (flagHighPressure), so every
 *   Std-Pressure Only firearm hard-blocks it.
 * - more than 5% over the limit: refuse (clearly impossible for a standard load). Where there is no SAAMI row, a load
 *   marked high-pressure is judged against the fastest factory load of any pressure level, so real +P loads can still be added.
 * No limit available (unknown cartridge): ok.
 */
export function customLoadSpeedCheck(cal: string, wt: number, mv: number, highPressure: boolean): LoadSpeedCheck {
  if (!cal || !(mv > 0) || !(wt > 0)) return { status: "ok", limit: null, basis: null };
  const saami = saamiBlockCeiling(cal, wt);
  if (saami != null) {
    const status: LoadSpeedStatus = mv <= saami ? "ok" : mv <= saami * 1.05 ? (highPressure ? "ok" : "flagHighPressure") : "refuse";
    return { status, limit: saami, basis: "saami" };
  }
  const std = factoryReferenceSpeed(cal, wt, false);
  const any = factoryReferenceSpeed(cal, wt, true);
  if (std == null && any == null) return { status: "ok", limit: null, basis: null };
  const limit = Math.round((std ?? any!) * SPEED_MARGIN);
  const hardLimit = Math.round((any ?? std!) * SPEED_MARGIN);
  if (mv > hardLimit * 1.05) return { status: "refuse", limit, basis: "factory" };
  if (mv > limit) return { status: highPressure ? "ok" : "flagHighPressure", limit, basis: "factory" };
  return { status: "ok", limit, basis: "factory" };
}

/** Std-Pressure Only firearm with a high-pressure, +P, or hyper-velocity load. */
export function isPressureBlocked(gun: Pick<Gun, "std">, load: Pick<Load, "hp">): boolean {
  // Fail safe: anything not explicitly marked modern / standard-pressure is treated as blocked.
  return gun.std !== false && load.hp !== false;
}

export function compatibleLoads(gun: Gun, pool: Load[] = LOADS): Load[] {
  // One predictable order everywhere ammo is listed: lightest bullet first, then by name.
  return pool
    .filter((l) => calibersMatch(l.cal, gun.cal) && !isBlockedPair(gun, l))
    .sort((a, b) => a.wt - b.wt || a.name.localeCompare(b.name));
}

/** Default pick: an expanding hunting bullet first, then any hunting load, then anything compatible. */
export function preferredLoad(gun: Gun, pool?: Load[]): Load | undefined {
  const opts = compatibleLoads(gun, pool);
  if (gun.id === XPR_ID) {
    const named = opts.find((l) => l.id === POWER_SHOK_ID);
    if (named) return named;
  }
  return opts.find((l) => l.bullet === "expanding" && !l.modernOnly && !(gun.gasPistol && l.lead)) ?? opts.find((l) => l.hunt) ?? opts[0];
}

export function speciesId(name: string): string | undefined {
  return GAME.find((g) => g.name === name)?.id;
}

export const MAKERS = [...new Set(GUNS.map((g) => g.maker))].sort((a, b) => a.localeCompare(b));

/** Makers present in a list, with counts, sorted by name. */
export function makerCounts(guns: Gun[]): { maker: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const g of guns) counts.set(g.maker, (counts.get(g.maker) ?? 0) + 1);
  return [...counts.entries()].map(([maker, count]) => ({ maker, count })).sort((a, b) => a.maker.localeCompare(b.maker));
}

/**
 * Type-ahead for maker names: the first maker (alphabetical) whose name starts with what was typed, ignoring case.
 * "R" gives Remington, "Ru" gives Ruger. null when nothing matches, the text is empty, or it already is the full name.
 */
export function makerCompletion(typed: string, makers: readonly string[] = MAKERS): string | null {
  const t = typed.replace(/^\s+/, "").toLowerCase();
  if (!t) return null;
  const hit = [...makers].sort((a, b) => a.localeCompare(b)).find((m) => m.toLowerCase().startsWith(t));
  return hit && hit.toLowerCase() !== t ? hit : null;
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim();
}

/** Every word typed must appear in the name, maker, or caliber. */
export function matchesSearch(text: string, query: string): boolean {
  const q = norm(query);
  if (!q) return true;
  const hay = norm(text);
  return q.split(" ").every((word) => hay.includes(word));
}

/** Caliber text plus its full cartridge name, so ".350Leg" is also found by "350 legend" and ".30-06" by "3006". */
export function caliberSearchText(cal: string): string {
  const key = standardKey(cal);
  const std = CARTRIDGE_STANDARDS[key];
  return [cal, key, std?.saami ?? ""].join(" ");
}

export function gunSearchFields(g: Gun): string[] {
  return [g.name, g.maker, caliberSearchText(g.cal)];
}

export function loadSearchFields(l: Load): string[] {
  return [l.name, caliberSearchText(l.cal), l.type];
}

export function filterGuns(guns: Gun[], maker: string, query: string): Gun[] {
  return smartFilter(guns.filter((g) => !maker || maker === "All" || g.maker === maker), query, gunSearchFields);
}

export function filterLoads(loads: Load[], query: string): Load[] {
  return smartFilter(loads, query, loadSearchFields);
}

/** A firearm the user added. Stored locally and in backups. */
export type CustomGunData = { id: string; maker: string; model: string; cal: string; barrel: number; twist: number; sh: number; click: number; unit: "MOA" | "MIL"; zero: number; std: boolean; chamber?: Chamber };
/** A load or handload the user added. */
export type CustomLoadData = {
  id: string; name: string; cal: string; wt: number; bc: number; drag: "G1" | "G7"; mv: number; hp: boolean;
  /** Bullet type the user chose. Missing (older saves): decided from the name. */
  kind?: LoadKind;
  /** false = copper-jacketed or plated; anything else is treated as lead. */
  lead?: boolean;
  /** .45-70 only: true = for modern lever actions only. */
  modernOnly?: boolean;
};

/** Most restrictive wins: FMJ / target / match, then cast lead, then solid, then expanding. */
const KIND_RANK: Record<LoadKind, number> = { expanding: 0, solid: 1, cast: 2, fmj: 3 };

/** The bullet type used for a custom load: the user's answer, or the name when the name points to a more restrictive type. */
export function effectiveLoadKind(d: Pick<CustomLoadData, "name" | "kind">): LoadKind {
  const given: LoadKind = d.kind ?? "expanding";
  const named = inferLoadKind(d.name);
  return KIND_RANK[named] > KIND_RANK[given] ? named : given;
}

/** Fastest .45-70 factory load that is not marked modern-lever-only. Custom .45-70 loads faster than this are treated as modern-lever-only. */
const STANDARD_4570_MAX_FPS = Math.max(0, ...LOADS.filter((l) => l.cal === ".45-70" && !l.modernOnly).map((l) => l.mv));

export function customGun(d: CustomGunData): Gun {
  return { id: d.id, name: (d.maker + " " + d.model).trim(), maker: d.maker || "Custom", cal: d.cal, barrel: d.barrel, sh: d.sh, zero: d.zero, twist: d.twist, unit: d.unit, click: d.click, scope: d.click + " " + d.unit + " per click", std: d.std !== false, group: 1.5, gasPistol: false, custom: true, ...(is223Family(d.cal) ? { chamber: d.chamber ?? chamberFromCalLabel(d.cal) ?? "unknown" } : {}) };
}

export function customLoad(d: CustomLoadData): Load {
  const kind = effectiveLoadKind(d);
  const bullet: BulletType = kind === "expanding" ? "expanding" : kind === "solid" ? "solid" : kind === "fmj" ? "fmj" : "target";
  const lead = d.lead !== false || kind === "cast" || nameImpliesLead(d.name);
  const modernOnly = canonicalCaliber(d.cal) === ".45-70" && (d.modernOnly !== false || d.mv > STANDARD_4570_MAX_FPS);
  return { id: d.id, name: d.name, cal: d.cal, wt: d.wt, g1: d.drag === "G1" ? d.bc : d.bc * 2, g7: d.drag === "G7" ? d.bc : d.bc / 2, mv: d.mv, ref: 0, drag: d.drag, type: "Custom", bullet, hp: d.hp !== false, tc: 0.5, hunt: kind === "expanding" || kind === "solid", vital: 8, lead, modernOnly, minExp: expansionInfo({ name: d.name, cal: d.cal, bullet }).appMin, dia: LOADS.find((l) => canonicalCaliber(l.cal) === canonicalCaliber(d.cal))?.dia, custom: true };
}

type CustomHolder = { customGuns?: CustomGunData[]; customLoads?: CustomLoadData[] };

export function libraryGuns(safe?: CustomHolder | null): Gun[] {
  return safe?.customGuns?.length ? [...GUNS, ...safe.customGuns.map(customGun)] : GUNS;
}

export function libraryLoads(safe?: CustomHolder | null): Load[] {
  return safe?.customLoads?.length ? [...LOADS, ...safe.customLoads.map(customLoad)] : LOADS;
}

export function findGun(id: string, safe?: CustomHolder | null): Gun | undefined {
  return libraryGuns(safe).find((g) => g.id === id);
}

export const ALL_CALIBERS = [...new Set([...GUNS.map((g) => g.cal), ...LOADS.map((l) => l.cal)])].sort((a, b) => a.localeCompare(b));
