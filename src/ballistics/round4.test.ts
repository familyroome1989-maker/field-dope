import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { LOADS, calibersMatch, compatibleLoads, customGun, customLoad, gunById, is223Family, isChamberBlocked, type CustomGunData } from "./catalog";
import { computeMpbrDetail, solveCard, trueMuzzleVelocity, dopeRows, type CardInput } from "./solver";
import { evaluateSuitability } from "./suitability";
import { saamiCeiling } from "./safety";
import { sanitizeCustomGuns } from "../storage";
import { dopeCsv } from "../exporting";
import { DEFAULT_SETTINGS } from "../storage";

const rem742 = gunById("f-007");
const cl = (mv: number) => customLoad({ id: "cl-r4", name: "150 gr handload", cal: ".30-06", wt: 150, bc: 0.4, drag: "G1", mv, hp: false, kind: "expanding", lead: false });
const nato = LOADS.find((l) => l.cal === "5.56")!;
const base: Omit<CustomGunData, "id" | "cal"> = { maker: "A", model: "B", barrel: 16, twist: 8, sh: 1.5, click: 0.25, unit: "MOA", zero: 100, std: false };

describe("direct entry points also refuse a custom load whose measured speed is too fast", () => {
  const ok = cl(2900);
  const short = saamiCeiling(".30-06", 150, 22)!.ceiling;
  const measured = short + 30;
  const cin = (customMv: number | null): CardInput => ({ gun: rem742, load: ok, zeroYd: 100, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, maxYd: 300, inclineDeg: 0, windMph: 0, windDirDeg: 0, unit: "MOA", customMv });
  it("blocks solveCard, computeMpbrDetail, trueMuzzleVelocity, and evaluateSuitability", () => {
    expect(solveCard(cin(null))).not.toBeNull();
    expect(solveCard(cin(measured))).toBeNull();
    expect(computeMpbrDetail(rem742, ok, 59, 0, 6)).not.toBeNull();
    expect(computeMpbrDetail(rem742, ok, 59, 0, 6, 29.92, measured)).toBeNull();
    const t = { gun: rem742, load: ok, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, zeroYd: 100, rangeYd: 300, observed: 5, unit: "MOA" as const };
    expect(trueMuzzleVelocity({ ...t, customMv: measured })).toBeNull();
    const rows = evaluateSuitability(rem742, ok, 59, 0, 100, 29.92, measured);
    expect(rows.every((r) => r.verdict === "Unsafe (Fast Custom Load)")).toBe(true);
    expect(rows[0].note).toMatch(/SAAMI/);
    expect(evaluateSuitability(rem742, ok, 59, 0, 100).every((r) => r.verdict !== "Unsafe (Fast Custom Load)")).toBe(true);
  });
  it("does not block the same measured speed on a modern firearm", () => {
    const modern = gunById(LOADS.length ? "f-001" : "");
    expect(modern.std).toBe(false);
    expect(computeMpbrDetail(modern, ok, 59, 0, 6, 29.92, 3600)).not.toBeNull();
  });
});

describe(".223 / 5.56 caliber labels", () => {
  it("recognises Wylde and NATO spellings regardless of case and spacing", () => {
    for (const c of [".223 Wylde", ".223 wylde", ".223Wylde", "5.56 NATO", "5.56nato", "5.56 x 45", " 5.56 ", ".223 REM"]) {
      expect(is223Family(c), c).toBe(true);
      expect(calibersMatch(c, ".223"), c).toBe(true);
      expect(calibersMatch(c, "5.56"), c).toBe(true);
    }
    expect(is223Family(".222Rem")).toBe(false);
    expect(is223Family(".22-250")).toBe(false);
  });

  it("defaults the chamber from the label, and keeps an explicit Not sure blocked", () => {
    const [wylde, natoGun, notSure, plain, unsureWylde] = sanitizeCustomGuns([
      { id: "cg-w", cal: ".223 Wylde", ...base },
      { id: "cg-n", cal: "5.56 NATO", ...base },
      { id: "cg-u", cal: "5.56 NATO", chamber: "unknown", ...base },
      { id: "cg-p", cal: ".223", ...base },
      { id: "cg-wu", cal: ".223 Wylde", chamber: "unknown", ...base },
    ]);
    expect(wylde.chamber).toBe("wylde");
    expect(natoGun.chamber).toBe("556");
    expect(notSure.chamber).toBe("unknown");
    expect(plain.chamber).toBe("unknown");
    expect(unsureWylde.chamber).toBe("unknown");
    expect(isChamberBlocked(customGun(wylde), nato)).toBe(false);
    expect(isChamberBlocked(customGun(natoGun), nato)).toBe(false);
    expect(isChamberBlocked(customGun(notSure), nato)).toBe(true);
    expect(isChamberBlocked(customGun(plain), nato)).toBe(true);
    expect(isChamberBlocked(customGun(unsureWylde), nato)).toBe(true);
    expect(compatibleLoads(customGun(wylde)).some((l) => l.cal === "5.56")).toBe(true);
    expect(compatibleLoads(customGun(natoGun)).some((l) => l.cal === ".223")).toBe(true);
  });
});

describe("CSV units and clicks label", () => {
  const gun = gunById("f-001");
  const load = compatibleLoads(gun)[0];
  const cin: CardInput = { gun, load, zeroYd: 100, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, maxYd: 300, inclineDeg: 0, windMph: 10, windDirDeg: 90, unit: "MOA" };
  const card = solveCard(cin)!;
  const rows = dopeRows(cin, card);
  const src = (settings: object) => ({ gun, load, card, rows, settings: { ...DEFAULT_SETTINGS, ...settings }, zeroYd: 100, tempF: 59, altFt: 1000, pressure: 29.92, humidity: 50, windMph: 10, incline: 0, distBasis: "los", minExp: null, pair: null }) as never;
  it("keeps US units by default and labels clicks with the turret unit", () => {
    const csv = dopeCsv(src({}));
    expect(csv).toContain("Yards,LOS yards");
    expect(csv).toContain("Zero 100 yd; 59 °F; 1000 ft; 29.92 inHg");
    expect(csv).toContain("Clicks (" + gun.click + " " + gun.unit + ")");
  });
  it("follows metric settings", () => {
    const csv = dopeCsv(src({ distUnit: "m", tempUnit: "C", windUnit: "kmh", pressureUnit: "hPa" }));
    expect(csv).toContain("Meters,LOS meters");
    expect(csv).toContain("Drop cm");
    expect(csv).toContain("Zero 91 m; 15 °C; 305 m; 1013 hPa");
    expect(csv).toContain("wind 16 km/h");
    const first = csv.split("\n")[3].split(",");
    expect(Number(first[0])).toBe(Math.round(rows[0].yards * 0.9144));
  });
  it("labels clicks with the turret unit even when the display unit differs", () => {
    const milGun = { ...gun, unit: "MIL" as const, click: 0.1 };
    const csv = dopeCsv({ ...(src({ adjUnit: "MOA" }) as object), gun: milGun } as never);
    expect(csv).toContain("Clicks (0.1 MIL)");
  });
  it("uses metric labels on the pocket card source", () => {
    const src2 = readFileSync("src/panels.tsx", "utf8");
    expect(src2).toMatch(/Drift \{dropLabel\(settings\.distUnit\)\}/);
  });
});
