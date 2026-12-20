import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GUNS, LOADS, ALL_CALIBERS, calibersMatch, canonicalCaliber, customLoad, customLoadSpeedCheck, isChamberBlocked } from "./ballistics/catalog";
import { saamiBlockCeiling, standardKey } from "./ballistics/saamiLookup";
import { cmToInches, parseDrop } from "./units";
import { sanitizeCustomGuns, sanitizeCustomLoads, sanitizeSafe } from "./storage";

const read = (p: string) => readFileSync(p, "utf8");

describe("5.56 NATO ammunition under any spelling is blocked in a .223 Rem chamber", () => {
  const rem223 = { cal: ".223", chamber: "223rem" as const };
  it("blocks every 5.56 spelling", () => {
    for (const c of ["5.56", "5.56 NATO", "5.56nato", "5.56x45", "5.56x45mm", "5.56 x 45", "5.56 mm", "5.56mm", " 5.56 NATO "]) {
      expect(isChamberBlocked(rem223, { cal: c }), c).toBe(true);
      expect(isChamberBlocked({ cal: ".223", chamber: "unknown" }, { cal: c }), c).toBe(true);
    }
  });
  it("does not block .223 ammunition or 5.56 in a 5.56 / Wylde chamber", () => {
    for (const c of [".223", ".223 Rem", ".223 Wylde"]) expect(isChamberBlocked(rem223, { cal: c }), c).toBe(false);
    expect(isChamberBlocked({ cal: "5.56", chamber: "556" }, { cal: "5.56 NATO" })).toBe(false);
    expect(isChamberBlocked({ cal: ".223", chamber: "wylde" }, { cal: "5.56x45" })).toBe(false);
    expect(isChamberBlocked({ cal: ".308", chamber: undefined }, { cal: "5.56 NATO" })).toBe(false);
  });
  it("a saved custom load labelled 5.56 NATO is stored as 5.56 and blocked", () => {
    const saved = sanitizeCustomLoads([{ id: "cl-n", name: "my 5.56 load", cal: "5.56 NATO", wt: 55, bc: 0.25, drag: "G1", mv: 3100, hp: false }])[0];
    expect(saved.cal).toBe("5.56");
    const load = customLoad(saved);
    const gun = GUNS.find((g) => g.cal === ".223" && g.chamber === "223rem")!;
    expect(gun).toBeTruthy();
    expect(isChamberBlocked(gun, load)).toBe(true);
  });
});

describe("caliber spellings map to the built-in cartridge", () => {
  it("leaves every built-in caliber unchanged", () => {
    for (const c of ALL_CALIBERS) expect(canonicalCaliber(c), c).toBe(c);
    for (const l of LOADS) expect(standardKey(l.cal), l.cal).toBe(l.cal);
  });
  it("maps .223 spellings to .223 and 5.56 spellings to 5.56", () => {
    for (const c of [".223 Rem", ".223 Remington", ".223 Wylde", "223 rem"]) expect(canonicalCaliber(c), c).toBe(".223");
    for (const c of ["5.56 NATO", "5.56x45", "5.56mm"]) expect(canonicalCaliber(c), c).toBe("5.56");
  });
  it(".223 spellings use the .223 SAAMI limit", () => {
    const base = saamiBlockCeiling(".223", 55);
    expect(base).toBeGreaterThan(3000);
    for (const c of [".223 Rem", ".223 Remington", ".223 Wylde"]) expect(saamiBlockCeiling(c, 55), c).toBe(base);
    expect(customLoadSpeedCheck(".223 Rem", 55, 3350, false)).toMatchObject({ basis: "saami", limit: base });
  });
  it("5.56 spellings keep the 5.56 logic (no SAAMI velocity rows)", () => {
    expect(saamiBlockCeiling("5.56", 55)).toBeNull();
    expect(saamiBlockCeiling("5.56 NATO", 55)).toBeNull();
    expect(customLoadSpeedCheck("5.56 NATO", 55, 3300, false)).toEqual(customLoadSpeedCheck("5.56", 55, 3300, false));
  });
  it("other aliases use the same limits and pair with the same firearms", () => {
    for (const [alias, key] of [[".30-06 Springfield", ".30-06"], ["30-06", ".30-06"], [".308 Win", ".308"], [".308 Winchester", ".308"], ["6.5 Creedmoor", "6.5CM"], [".350 Legend", ".350Leg"], ["9mm Luger", "9mm"], [".45 ACP", ".45ACP"], [".300 Win Mag", ".300WM"]]) {
      expect(canonicalCaliber(alias), alias).toBe(key);
      expect(saamiBlockCeiling(alias, 150), alias).toBe(saamiBlockCeiling(key, 150));
      expect(customLoadSpeedCheck(alias, 150, 4500, false), alias).toEqual(customLoadSpeedCheck(key, 150, 4500, false));
      expect(calibersMatch(alias, key), alias).toBe(true);
    }
    expect(customLoadSpeedCheck(".30-06 Springfield", 150, 4500, false).status).toBe("refuse");
  });
  it("unknown cartridges are kept as typed", () => {
    expect(canonicalCaliber(" .257 Roberts ")).toBe(".257 Roberts");
    expect(calibersMatch(".257 Roberts", ".25-06")).toBe(false);
  });
  it("custom firearms keep the barrel stamp implied by the typed label", () => {
    const g = sanitizeCustomGuns([{ id: "cg-w", maker: "a", model: "b", cal: ".223 Wylde", barrel: 20, twist: 8, sh: 2, click: 0.25, unit: "MOA", zero: 100, std: false }])[0];
    expect(g.chamber).toBe("wylde");
    const n = sanitizeCustomGuns([{ id: "cg-n", maker: "a", model: "b", cal: "5.56 NATO", barrel: 20, twist: 8, sh: 2, click: 0.25, unit: "MOA", zero: 100, std: false }])[0];
    expect(n.chamber).toBe("556");
    expect(n.cal).toBe("5.56");
    const safe = sanitizeSafe({ customLoads: [{ id: "cl-s", name: "x", cal: ".30-06 Springfield", wt: 150, bc: 0.4, drag: "G1", mv: 2900, hp: false }] });
    expect(safe.customLoads[0].cal).toBe(".30-06");
  });
});

describe("metric truing and sight-in offsets", () => {
  it("converts centimeters to inches", () => {
    expect(cmToInches(25.4)).toBeCloseTo(10, 9);
    expect(parseDrop(25.4, "m")).toBeCloseTo(10, 9);
    expect(parseDrop(10, "yd")).toBe(10);
  });
  it("truing in drop mode reads the typed value as cm, not the other way round", () => {
    const src = read("src/panels.tsx");
    expect(src).toContain("parseDrop(obs, settings.distUnit)");
    expect(src).not.toContain("inchesToCm(obs)");
  });
  it("sight-in offsets follow the shown unit", () => {
    const src = read("src/panels.tsx");
    expect(src).toContain("parseDrop(Math.abs(parseFloat(session.sightLow) || 0), settings.distUnit)");
    expect(src).toContain("Vertical offset ({dropLabel(settings.distUnit)})");
  });
});

describe("clearing Ammo means no load", () => {
  it("an empty loadId gives no load", () => {
    expect(read("src/model.tsx")).toContain("const load = gun && session.loadId ? (loads.find((l) => l.id === session.loadId) ?? null) : null;");
  });
  it("choosing Select ammo… clears it too, and picking a firearm still picks a load", () => {
    const src = read("src/panels.tsx");
    expect(src).toContain('loadId: e.target.value || ""');
    expect(read("src/model.tsx")).toContain("loadId: pick?.id ?? \"\",");
  });
});

describe("smaller review fixes", () => {
  const src = read("src/panels.tsx");
  it("the target-only Game card needs a pair that is allowed DOPE", () => {
    expect(src).toContain("if (field.dopeOk && field.load && isTargetOnlyLoad(field.load)) {");
  });
  it("custom firearms do not show Remove from Safe", () => {
    expect(src).toContain("{editing.custom ? (");
  });
  it("the Inputs chrono fields reset when the firearm or load changes, and the Safe search respects the lock", () => {
    expect(src).toContain('<LoadTuneFields key={gun.id + "|" + load.id}');
    expect(src).toContain('placeholder="e.g. Ruger or 742" disabled={field.settings.lockFirearm}');
  });
  it("coverage uses every compatible hunting load, and My Safe no longer places Clear all selections inside Owned firearms", () => {
    expect(src).not.toContain(".slice(0, 8)");
    const safeSec = src.slice(src.indexOf("export function SafePanel()"), src.indexOf("export function NoteFields("));
    expect(safeSec).not.toContain("<ClearAllButton");
  });
});
