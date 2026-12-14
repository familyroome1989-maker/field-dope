import raw from "../catalog.json";
import { expansionInfo } from "./expansion";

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
  custom?: boolean;
};

export type Species = {
  id: string;
  name: string;
  region: string;
  gameClass: string;
};

export type SpeciesRow = [string, string, number, number, number, number, number, number];

const FAMILY_223 = new Set([".223", ".223 Rem", ".223Rem", "5.56"]);

export function caliberFamily(cal: string): string {
  if (FAMILY_223.has(cal)) return "223/5.56";
  return cal;
}

/** True for the .223 Rem / 5.56 NATO cartridge family. */
export function is223Family(cal: string): boolean {
  return FAMILY_223.has(cal);
}

/**
 * 5.56 NATO ammunition in a chamber stamped only .223 Rem (or not known): SAAMI calls this an unsafe
 * combination (higher pressure). Only a 5.56 NATO or .223 Wylde chamber accepts 5.56 ammunition.
 */
export function isChamberBlocked(gun: Partial<Pick<Gun, "cal" | "chamber">>, load: Partial<Pick<Load, "cal">>): boolean {
  if (load.cal !== "5.56" || gun.cal == null || !FAMILY_223.has(gun.cal)) return false;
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
    ...(FAMILY_223.has(g.caliber) ? { chamber: (g.caliber === "5.56" ? "556" : "223rem") as Chamber } : {}),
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
  };
});

export const GAME: Species[] = raw.game.map((g) => ({
  id: g.id,
  name: g.name,
  region: g.region,
  gameClass: g.gameClass,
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
export function isBlockedPair(gun: Pick<Gun, "std"> & Partial<Pick<Gun, "cal" | "chamber">>, load: Pick<Load, "hp"> & Partial<Pick<Load, "cal">>): boolean {
  return isPressureBlocked(gun, load) || isChamberBlocked(gun, load);
}

/** Std-Pressure Only firearm with a high-pressure, +P, or hyper-velocity load. */
export function isPressureBlocked(gun: Pick<Gun, "std">, load: Pick<Load, "hp">): boolean {
  // Fail safe: anything not explicitly marked modern / standard-pressure is treated as blocked.
  return gun.std !== false && load.hp !== false;
}

export function compatibleLoads(gun: Gun, pool: Load[] = LOADS): Load[] {
  return pool.filter((l) => calibersMatch(l.cal, gun.cal) && !isBlockedPair(gun, l));
}

/** Default pick: an expanding hunting bullet first, then any hunting load, then anything compatible. */
export function preferredLoad(gun: Gun, pool?: Load[]): Load {
  const opts = compatibleLoads(gun, pool);
  if (gun.id === XPR_ID) {
    const named = opts.find((l) => l.id === POWER_SHOK_ID);
    if (named) return named;
  }
  const pick = opts.find((l) => l.bullet === "expanding" && !l.modernOnly && !(gun.gasPistol && l.lead)) ?? opts.find((l) => l.hunt) ?? opts[0];
  if (!pick) throw new Error("No compatible load for " + gun.name);
  return pick;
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

export function filterGuns(guns: Gun[], maker: string, query: string): Gun[] {
  return guns.filter((g) => (!maker || maker === "All" || g.maker === maker) && matchesSearch(g.name + " " + g.maker + " " + g.cal, query));
}

export function filterLoads(loads: Load[], query: string): Load[] {
  return loads.filter((l) => matchesSearch(l.name + " " + l.cal + " " + l.type, query));
}

/** A firearm the user added. Stored locally and in backups. */
export type CustomGunData = { id: string; maker: string; model: string; cal: string; barrel: number; twist: number; sh: number; click: number; unit: "MOA" | "MIL"; zero: number; std: boolean; chamber?: Chamber };
/** A load or handload the user added. */
export type CustomLoadData = { id: string; name: string; cal: string; wt: number; bc: number; drag: "G1" | "G7"; mv: number; hp: boolean };

export function customGun(d: CustomGunData): Gun {
  return { id: d.id, name: (d.maker + " " + d.model).trim(), maker: d.maker || "Custom", cal: d.cal, barrel: d.barrel, sh: d.sh, zero: d.zero, twist: d.twist, unit: d.unit, click: d.click, scope: d.click + " " + d.unit + " per click", std: d.std !== false, group: 1.5, gasPistol: false, custom: true, ...(FAMILY_223.has(d.cal) ? { chamber: d.chamber ?? "unknown" } : {}) };
}

export function customLoad(d: CustomLoadData): Load {
  return { id: d.id, name: d.name, cal: d.cal, wt: d.wt, g1: d.drag === "G1" ? d.bc : d.bc * 2, g7: d.drag === "G7" ? d.bc : d.bc / 2, mv: d.mv, ref: 0, drag: d.drag, type: "Custom", bullet: "expanding", hp: d.hp !== false, tc: 0.5, hunt: true, vital: 8, lead: false, modernOnly: false, minExp: expansionInfo({ name: d.name, cal: d.cal, bullet: "expanding" }).appMin, custom: true };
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
