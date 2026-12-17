import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compatibleLoads, customGun, customLoad, gunById, isBlockedPair, loadById, type Gun } from "./ballistics/catalog";
import { MODERN_LEVER_BLOCK_REASON, blockReasonFor, checkPair, dopeAllowed } from "./ballistics/safety";
import { evaluateSuitability } from "./ballistics/suitability";
import { solveCard } from "./ballistics/solver";
import { APP_BUILD, APP_VERSION } from "./version";

const trapdoor = (std: boolean): Gun => customGun({ id: "cg-trap", maker: "Old", model: "Trapdoor", cal: ".45-70", barrel: 32, twist: 22, sh: 1.0, click: 0.25, unit: "MOA", zero: 100, std });
const MODERN_IDS = ["a-083", "a-084", "a-175"];
const STD_IDS = ["a-134", "a-135"];

describe("1.2.2 modern-lever-only .45-70 loads on older firearms", () => {
  it("hard-blocks modern-lever .45-70 loads on a custom Std-Pressure Only .45-70 firearm", () => {
    const old = trapdoor(true);
    const ids = compatibleLoads(old).map((l) => l.id);
    for (const id of MODERN_IDS) {
      const l = loadById(id)!;
      expect(isBlockedPair(old, l)).toBe(true);
      expect(blockReasonFor(old, l)).toBe(MODERN_LEVER_BLOCK_REASON);
      expect(checkPair(old, l).blocked).toBe(true);
      expect(dopeAllowed(old, l)).toBe(false);
      expect(ids).not.toContain(id);
      expect(solveCard({ gun: old, load: l, zeroYd: 100, tempF: 59, altFt: 0 } as never)).toBeNull();
      expect(evaluateSuitability(old, l, 59, 0, 100).every((r) => r.verdict === "Unsafe (Modern-Lever .45-70 Load)")).toBe(true);
    }
  });

  it("hard-blocks custom .45-70 loads that are modern-lever-only on an older firearm", () => {
    const old = trapdoor(true);
    const unanswered = customLoad({ id: "cl-1", name: "405 gr", cal: ".45-70", wt: 405, bc: 0.25, drag: "G1", mv: 1330, hp: false });
    const fast = customLoad({ id: "cl-2", name: "300 gr", cal: ".45-70", wt: 300, bc: 0.2, drag: "G1", mv: 2100, hp: false, modernOnly: false });
    const slowStd = customLoad({ id: "cl-3", name: "405 gr std", cal: ".45-70", wt: 405, bc: 0.25, drag: "G1", mv: 1330, hp: false, modernOnly: false });
    expect(checkPair(old, unanswered).blocked).toBe(true);
    expect(checkPair(old, fast).blocked).toBe(true);
    expect(checkPair(old, slowStd).blocked).toBe(false);
  });

  it("keeps standard-pressure .45-70 loads allowed on older firearms", () => {
    const old = trapdoor(true);
    const ids = compatibleLoads(old).map((l) => l.id);
    for (const id of STD_IDS) {
      expect(ids).toContain(id);
      expect(checkPair(old, loadById(id)!).blocked).toBe(false);
      expect(dopeAllowed(old, loadById(id)!)).toBe(true);
    }
  });

  it("keeps modern lever-action .45-70 firearms allowed with modern-lever loads (caution only)", () => {
    for (const gun of [gunById("f-076"), gunById("f-077"), trapdoor(false)]) {
      const ids = compatibleLoads(gun).map((l) => l.id);
      for (const id of MODERN_IDS) {
        const c = checkPair(gun, loadById(id)!);
        expect(c.blocked).toBe(false);
        expect(c.cautions.join(" ")).toMatch(/modern lever/);
        expect(ids).toContain(id);
      }
    }
  });

  it("does not block other calibers on Std-Pressure Only firearms", () => {
    expect(isBlockedPair(gunById("f-007"), loadById("a-134")!)).toBe(false);
  });
});

describe("1.2.2 version", () => {
  it("is version 1.2.2 build 9 everywhere", () => {
    expect(APP_VERSION).toBe("1.2.2");
    expect(APP_BUILD).toBe(9);
    const pbx = readFileSync("ios/App/App.xcodeproj/project.pbxproj", "utf8");
    expect(pbx.match(/MARKETING_VERSION = 1\.2\.2;/g)?.length).toBe(2);
    expect(pbx.match(/CURRENT_PROJECT_VERSION = 9;/g)?.length).toBe(2);
  });
});
