import raw from "../catalog.json";

export type Gun = {
  id: string;
  name: string;
  cal: string;
  barrel: number;
  sh: number;
  zero: number;
  twist: number;
  unit: "MOA" | "MIL";
  click: number;
  scope: string;
  std: boolean;
  group: number;
};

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
  hp: boolean;
  tc: number;
  hunt: boolean;
  vital: number;
};

export type Species = {
  id: string;
  name: string;
  region: string;
  gameClass: string;
};

export type SpeciesRow = [string, string, number, number, number, number, number, number];

const RIMFIRE_223 = new Set([".223", ".223 Rem", ".223Rem", "5.56"]);

export function caliberFamily(cal: string): string {
  if (RIMFIRE_223.has(cal)) return "223/5.56";
  return cal;
}

export function calibersMatch(a: string, b: string): boolean {
  return caliberFamily(a) === caliberFamily(b);
}

export function isHuntingLoad(name: string): boolean {
  return !/fmj|target|v-max|vmax|varmint|\bmatch\b|smk|\botm\b|subsonic|sub-x|automatch|gold medal|standard velocity|cprn|\bntx\b/i.test(name);
}

function bulletType(name: string, hunt: boolean): string {
  if (!hunt) return /fmj/i.test(name) ? "FMJ" : "Target";
  return "Hunting";
}

export const GUNS: Gun[] = raw.firearms.map((g) => {
  const unit: "MOA" | "MIL" = g.turretUnit === "MIL" ? "MIL" : "MOA";
  return {
    id: g.id,
    name: g.name,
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
  };
});

export const LOADS: Load[] = raw.ammo.map((a) => {
  const hunt = isHuntingLoad(a.name);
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
    type: bulletType(a.name, hunt),
    hp: a.highPressure,
    tc: a.mvTempFpsPerF,
    hunt,
    vital: a.vitalZoneIn,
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

export function compatibleLoads(gun: Gun, pool: Load[] = LOADS): Load[] {
  return pool.filter((l) => calibersMatch(l.cal, gun.cal) && !(gun.std && l.hp));
}

export function preferredLoad(gun: Gun, pool?: Load[]): Load {
  const opts = compatibleLoads(gun, pool);
  if (gun.id === XPR_ID) {
    const named = opts.find((l) => l.id === POWER_SHOK_ID);
    if (named) return named;
  }
  const hunting = opts.find((l) => l.hunt);
  const pick = hunting ?? opts[0];
  if (!pick) throw new Error("No compatible load for " + gun.name);
  return pick;
}

export function speciesId(name: string): string | undefined {
  return GAME.find((g) => g.name === name)?.id;
}
