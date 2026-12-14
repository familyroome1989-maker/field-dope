import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ALL_CALIBERS, calibersMatch, canonicalCaliber, customLoad, is223Family, chamberFromCalLabel } from "./ballistics/catalog";
import { calKeyText, saamiBlockCeiling, standardKey } from "./ballistics/saamiLookup";
import { sanitizeCustomGuns, sanitizeCustomLoads } from "./storage";

const read = (p: string) => readFileSync(p, "utf8");

describe(".45-70 spellings get the modern-lever-only rules", () => {
  it("maps the common .45-70 spellings", () => {
    for (const c of ["45-70 Govt", ".45-70 Government", "45-70 Govt.", ".45-70 Gov't", "45 70"]) expect(canonicalCaliber(c), c).toBe(".45-70");
  });
  it("the add-load form asks the modern lever question for any .45-70 spelling", () => {
    const src = read("src/panels.tsx");
    expect(src).not.toContain('load.cal.trim() === ".45-70"');
    expect(src.split('canonicalCaliber(load.cal) === ".45-70"').length - 1).toBe(3);
  });
  it("a custom load stored under a .45-70 spelling is modern-lever-only unless answered No", () => {
    const mk = (cal: string, modernOnly?: boolean) => customLoad(sanitizeCustomLoads([{ id: "cl-a", name: "x", cal, wt: 405, bc: 0.25, drag: "G1", mv: 1330, hp: false, ...(modernOnly != null ? { modernOnly } : {}) }])[0]);
    expect(mk("45-70 Govt").modernOnly).toBe(true);
    expect(mk(".45-70 Government", false).modernOnly).toBe(false);
    expect(mk(".308").modernOnly).toBe(false);
  });
});

describe("periods at the end of a word", () => {
  it("are dropped, while leading dots and decimals stay", () => {
    expect(calKeyText(".308 Win.")).toBe(".308 win");
    expect(calKeyText("300 Win. Mag.")).toBe("300 win mag");
    expect(calKeyText(".308")).toBe(".308");
    expect(calKeyText("6.5 Creedmoor")).toBe("6.5 creedmoor");
    expect(calKeyText("5.56")).toBe("5.56");
  });
  it("abbreviated spellings find the built-in cartridge", () => {
    for (const [alias, key] of [[".308 Win.", ".308"], ["300 Win. Mag.", ".300WM"], ["22-250 Rem.", ".22-250"], [".223 Rem.", ".223"], ["5.56 NATO.", "5.56"], [".22 L.R.", ".22LR"], [".45 ACP.", ".45ACP"], [".30-06 Sprg.", ".30-06"], ["6.5 Creedmoor.", "6.5CM"]]) {
      expect(standardKey(alias), alias).toBe(key);
      expect(canonicalCaliber(alias), alias).toBe(key);
      expect(calibersMatch(alias, key), alias).toBe(true);
      expect(saamiBlockCeiling(alias, 150), alias).toBe(saamiBlockCeiling(key, 150));
    }
    expect(saamiBlockCeiling(".308 Win.", 150)).not.toBeNull();
  });
  it(".223 and 5.56 spellings with periods stay in the family, and 5.56 is still read as 5.56", () => {
    expect(is223Family(".223 Rem.")).toBe(true);
    expect(is223Family("5.56 NATO.")).toBe(true);
    expect(chamberFromCalLabel("5.56 NATO.")).toBe("556");
    expect(chamberFromCalLabel(".223 Wylde.")).toBe("wylde");
    expect(canonicalCaliber("5.56 NATO.")).toBe("5.56");
  });
  it("built-in calibers are unchanged", () => {
    for (const c of ALL_CALIBERS) expect(canonicalCaliber(c), c).toBe(c);
  });
  it("a custom firearm typed as .223 Wylde. keeps its Wylde stamp", () => {
    const g = sanitizeCustomGuns([{ id: "cg-w", maker: "a", model: "b", cal: ".223 Wylde.", barrel: 20, twist: 8, sh: 2, click: 0.25, unit: "MOA", zero: 100, std: false }])[0];
    expect(g.chamber).toBe("wylde");
  });
  it("a custom firearm typed as .223 Wylde is stored as .223 with the Wylde stamp shown", () => {
    const g = sanitizeCustomGuns([{ id: "cg-w", maker: "a", model: "b", cal: ".223 Wylde", barrel: 20, twist: 8, sh: 2, click: 0.25, unit: "MOA", zero: 100, std: false }])[0];
    expect(g.cal).toBe(".223");
    expect(g.chamber).toBe("wylde");
    expect(read("src/panels.tsx")).toContain('g.chamber ? " · " + CHAMBER_LABEL[g.chamber] : ""');
  });
});

describe("Compare ammo", () => {
  it("an empty compare ammo id means no compare ammo", () => {
    expect(read("src/model.tsx")).toContain("const compareLoad = compareGun && session.compareLoadId ?");
  });
  it("the Compare picker offers Select ammo… and still shows the pickers when none is picked", () => {
    const src = read("src/panels.tsx");
    const cmp = src.slice(src.indexOf("<span>Compare ammo</span>"), src.indexOf("<span>Compare ammo</span>") + 400);
    expect(cmp).toContain('<option value="">Select ammo…</option>');
    expect(src).toContain("Pick ammo to compare.");
  });
});

describe("smaller review fixes", () => {
  it("saved settings fields reset when another firearm is edited", () => {
    expect(read("src/panels.tsx")).toContain("<NoteFields key={editing.id}");
  });
  it("Compare rows show their units", () => {
    const src = read("src/panels.tsx");
    expect(src).toContain("<td>Drift ({dropLabel(settings.distUnit)})</td>");
    expect(src).toContain("<td>Energy (ft-lb)</td>");
    expect(src).toContain("<td>Point-blank ({distLabel(settings.distUnit)})</td>");
    expect(src).toContain("<td>Drop ({dropLabel(settings.distUnit)}) at ");
  });
});
