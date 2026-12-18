import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, blankSession, resolveStartupSession, sanitizeCustomGuns, sanitizeCustomLoads } from "./storage";
import { GAME, GUNS, LOADS, compatibleLoads, customGun, customLoad } from "./ballistics/catalog";
import { atDist, expansionLimitYd, solveCard } from "./ballistics/solver";
import { expansionBand, expansionInfo } from "./ballistics/expansion";
import { evaluateSuitability, todayWarning } from "./ballistics/suitability";
import { firearmClass, huntingDefaultYd, rangeDefaultYd } from "./holdDefault";
import { inMySafe, savedSafeLoad } from "./model";
import { boreDistanceYd, boreSightOffset } from "./boreSight";
import { FieldProvider } from "./model";
import { HoldPanel, RigPanel, SheetProvider } from "./screens";
import { APP_BUILD, APP_VERSION } from "./version";

const data = new Map<string, string>();
function stub() {
  data.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
}
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});
function seed(safe: object, session: object, settings: object = {}) {
  stub();
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", ...settings }));
  data.set(SAFE_KEY, JSON.stringify(safe));
  data.set(SESSION_KEY, JSON.stringify({ temp: "59", alt: "0", pressure: "29.92", wind: "10", ...session }));
}
function render(panel: () => unknown) {
  return renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(panel as never))));
}
const gun = (id: string) => GUNS.find((g) => g.id === id)!;
const load = (id: string) => LOADS.find((l) => l.id === id)!;
const hunt = (g: ReturnType<typeof gun>, l: ReturnType<typeof load> | null, today: string | null = null) =>
  huntingDefaultYd({ gun: g, load: l, dopeOk: true, zeroYd: g.zero, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, customMv: null, inclineDeg: 0, headFps: 0, distBasis: "los", minExp: l ? { fps: l.minExp, user: false } : null, todayGame: today ? GAME.find((x) => x.name === today)! : null });

function holdDistance(html: string): number {
  const m = html.match(/class="dist-num"[^>]*value="(\d+)"/);
  return m ? Number(m[1]) : NaN;
}

describe("1.4 version", () => {
  it("is 1.4 build 11 everywhere", () => {
    expect(APP_VERSION).toBe("1.4");
    expect(APP_BUILD).toBe(11);
    expect(JSON.parse(readFileSync("package.json", "utf8")).version).toBe("1.4");
    const pbx = readFileSync("ios/App/App.xcodeproj/project.pbxproj", "utf8");
    expect(pbx.match(/MARKETING_VERSION = 1\.4;/g)?.length).toBe(2);
    expect(pbx.match(/CURRENT_PROJECT_VERSION = 11;/g)?.length).toBe(2);
  });
});

describe("1.4 smart Hold default: Hunting mode", () => {
  it(".350 Legend opens at or below 174 yd with no expansion warning", () => {
    // 20 in bolt gun with Federal 180 Power-Shok.
    const g = gun("f-009");
    const l = load("a-029");
    const d = hunt(g, l);
    const card = solveCard({ gun: g, load: l, tempF: 59, altFt: 0, pressureInHg: 29.92, zeroYd: g.zero, maxYd: 500, windMph: 0, windDirDeg: 90, unit: g.unit })!;
    const limit = expansionLimitYd(card.sol.traj, l.minExp);
    expect(d).toBeLessThanOrEqual(174);
    expect(d).toBe(Math.floor(limit));
    expect(expansionBand(expansionInfo(l), atDist(card.sol.traj, d * 3).v).band).toBe("within");
    expect(expansionBand(expansionInfo(l), atDist(card.sol.traj, (d + 1) * 3).v).band).not.toBe("within");
  });

  it(".308 Win is capped at 300 yd", () => {
    expect(hunt(gun("f-001"), load("a-014"))).toBe(300);
    expect(hunt(gun("f-008"), load("a-121"))).toBeLessThanOrEqual(300);
  });

  it("respects today's animal recommended range and ethical energy", () => {
    const g = gun("f-001");
    const l = load("a-014");
    const plain = hunt(g, l);
    const elk = hunt(g, l, "Elk");
    expect(elk).toBeLessThanOrEqual(plain);
    const card = solveCard({ gun: g, load: l, tempF: 59, altFt: 0, pressureInHg: 29.92, zeroYd: g.zero, maxYd: 500, windMph: 0, windDirDeg: 90, unit: g.unit })!;
    const suit = evaluateSuitability(g, l, 59, 0, g.zero);
    const row = suit.find((r) => r.name === "Elk");
    const warn = (yd: number) => {
      const m = row?.band.match(/(\d+)\s*[–-]\s*(\d+)/);
      const covers = !!m && yd >= Number(m[1]) && yd <= Number(m[2]);
      return todayWarning({ game: { name: "Elk" }, load: l, row, energyFtLb: (l.wt * atDist(card.sol.traj, yd * 3).v ** 2) / 450240, atDist: String(yd), coversBand: covers });
    };
    expect(warn(elk)).toBeNull();
    if (elk < 300) expect(warn(elk + 1)).not.toBeNull();
  });

  it("non-hunting loads and no ammo fall back to the firearm-class default", () => {
    const g = gun("f-001");
    const fmj = compatibleLoads(g).find((x) => x.bullet !== "expanding" && x.bullet !== "solid")!;
    expect(hunt(g, fmj)).toBe(100);
    expect(hunt(g, null)).toBe(100);
    expect(hunt(gun("f-015"), null)).toBe(50);
  });

  it("a fresh Hunting launch shows the smart distance, and a distance the user set is kept", () => {
    seed({}, { gunId: "f-014", loadId: "a-029", tab: "hold" }, { appMode: "hunting" });
    const d = holdDistance(render(HoldPanel));
    expect(d).toBe(hunt(gun("f-014"), load("a-029")));
    seed({}, { gunId: "f-014", loadId: "a-029", tab: "hold", quickRange: "120" }, { appMode: "hunting" });
    expect(holdDistance(render(HoldPanel))).toBe(120);
  });

  it("switching firearm or ammo in Hunting mode resets to the smart default", () => {
    const src = readFileSync("src/model.tsx", "utf8");
    expect(src).toContain('const reset = settings.appMode === "hunting" ? true : gunChanged && prev.cls != null && currentCls != null && prev.cls !== currentCls;');
  });
});

describe("1.4 smart Hold default: Range mode", () => {
  it("classifies firearms", () => {
    expect(firearmClass(gun("f-001"))).toBe("centerfire");
    expect(firearmClass(gun("f-015"))).toBe("rimfire");
    expect(firearmClass(gun("f-018"))).toBe("rimfire");
    expect(firearmClass(gun("f-021"))).toBe("rimfire");
    expect(firearmClass(gun("f-011"))).toBe("handgun");
    expect(firearmClass(gun("f-083"))).toBe("handgun");
    expect(firearmClass(gun("f-114"))).toBe("centerfire");
    expect(rangeDefaultYd(null)).toBe(100);
  });

  it("opens at 100 yd centerfire, 50 yd rimfire, 25 yd handgun", () => {
    for (const [gid, lid, want] of [["f-001", "a-014", 100], ["f-015", "", 50], ["f-011", "", 25]] as const) {
      const l = lid || compatibleLoads(gun(gid))[0].id;
      seed({}, { gunId: gid, loadId: l, tab: "hold" }, { appMode: "range" });
      expect(holdDistance(render(HoldPanel))).toBe(want);
    }
  });

  it("keeps the berm distance when swapping ammo on the same firearm, and never uses the old 185 starter", () => {
    seed({}, { gunId: "f-001", loadId: "a-016", tab: "hold", quickRange: "200" }, { appMode: "range" });
    expect(holdDistance(render(HoldPanel))).toBe(200);
    expect(blankSession().quickRange).toBe("");
    expect(resolveStartupSession({ ...DEFAULT_SETTINGS, startup: "last" }, { gunId: "f-001", loadId: "a-014" }).quickRange).toBe("");
    expect(resolveStartupSession({ ...DEFAULT_SETTINGS, startup: "last" }, { gunId: "f-001", loadId: "a-014", quickRange: "185" }).quickRange).toBe("185");
  });
});

describe("1.4 edit custom firearms and loads", () => {
  const panels = readFileSync("src/panels.tsx", "utf8");
  it("offers Edit next to Delete on custom firearms and custom loads", () => {
    expect(panels).toContain('onClick={() => startEditGun(g)}>Edit</button>');
    expect(panels).toContain('onClick={() => startEditLoad(l)}>Edit</button>');
    expect(panels).toContain("Cancel</button>");
  });

  it("saving an edit keeps the id and updates the values through the same sanitizer", () => {
    expect(panels).toContain("id: editingId ?? newCustomId(\"cg\")");
    expect(panels).toContain("id: editingId ?? newCustomId(\"cl\")");
    const g0 = sanitizeCustomGuns([{ id: "cg-abc-1", maker: "Test", model: "Rifle", cal: ".308", barrel: 22, twist: 10, sh: 1.5, click: 0.25, unit: "MOA", zero: 100, std: true }])[0];
    const g1 = sanitizeCustomGuns([{ ...g0, id: g0.id, model: "Rifle Mk2", sh: 1.8 }])[0];
    expect(g1.id).toBe(g0.id);
    expect(g1.model).toBe("Rifle Mk2");
    expect(g1.sh).toBe(1.8);
    const l0 = sanitizeCustomLoads([{ id: "cl-abc-1", name: "Handload", cal: ".308", wt: 168, bc: 0.45, drag: "G1", mv: 2650, hp: false, kind: "expanding", lead: false }])[0];
    const l1 = sanitizeCustomLoads([{ ...l0, mv: 2600 }])[0];
    expect(l1.id).toBe(l0.id);
    expect(l1.mv).toBe(2600);
  });

  it("edits still run the speed check and safety rules", () => {
    expect(panels).toContain('if (speed.status === "refuse") return setMsg(loadSpeedMessage(speed, parseFloat(load.mv), load.hp === "yes"));');
    expect(panels).toContain('hp: load.hp === "yes" || speed.status !== "ok"');
    // Changing a custom firearm to "No" (modern) drops its earlier high-pressure disclaimer acceptance.
    expect(panels).toContain("const becameModern = before != null && before.std !== false && data.std === false;");
    const tooFast = sanitizeCustomLoads([{ id: "cl-fast-1", name: "Hot", cal: ".308", wt: 150, bc: 0.4, drag: "G1", mv: 3600, hp: false, kind: "expanding", lead: false }])[0];
    expect(tooFast.hp).toBe(true);
    const cast = customLoad(sanitizeCustomLoads([{ id: "cl-cast-1", name: "Cast", cal: ".44Mag", wt: 240, bc: 0.2, drag: "G1", mv: 1200, hp: false, kind: "cast", lead: true }])[0]);
    expect(cast.hunt).toBe(false);
    const std = customGun(sanitizeCustomGuns([{ id: "cg-std-1", maker: "Old", model: "Lever", cal: ".45-70", std: true }])[0]);
    expect(std.std).toBe(true);
  });
});

describe("1.4 ammo on firearm switch", () => {
  const g1 = gun("f-001");
  const loads = compatibleLoads(g1);
  const safe = { ...DEFAULT_SAFE, ownedIds: [g1.id], loadData: { [g1.id]: { [loads[1].id]: { chronoMv: "2780" } } } };

  it("pre-selects the one saved load of a My Safe firearm", () => {
    expect(inMySafe(safe, g1)).toBe(true);
    expect(savedSafeLoad(safe, g1, loads)?.id).toBe(loads[1].id);
  });

  it("leaves ammo blank for a firearm outside My Safe, a My Safe firearm with no saved load, or several saved loads", () => {
    expect(savedSafeLoad({ ...safe, ownedIds: [] }, g1, loads)).toBeUndefined();
    expect(savedSafeLoad({ ...safe, loadData: {} }, g1, loads)).toBeUndefined();
    const two = { ...safe, loadData: { [g1.id]: { [loads[0].id]: { moa: "1.2" }, [loads[1].id]: { trueMv: "2750" } } } };
    expect(savedSafeLoad(two, g1, loads)).toBeUndefined();
    // A saved load that no longer fits the firearm is not picked.
    expect(savedSafeLoad(safe, g1, loads.filter((l) => l.id !== loads[1].id))).toBeUndefined();
  });

  it("custom firearms count as My Safe, and empty saved values do not count", () => {
    const cg = customGun(sanitizeCustomGuns([{ id: "cg-x-1", maker: "Mine", model: "Rifle", cal: ".308", std: false }])[0]);
    const s = { ...DEFAULT_SAFE, loadData: { [cg.id]: { [loads[0].id]: { moa: "1" } } } };
    expect(savedSafeLoad(s, cg, loads)?.id).toBe(loads[0].id);
    expect(savedSafeLoad({ ...safe, loadData: { [g1.id]: { [loads[1].id]: { chronoMv: "" } } } }, g1, loads)).toBeUndefined();
  });

  it("selectGun keeps the current ammo when the firearm did not change", () => {
    const src = readFileSync("src/model.tsx", "utf8");
    expect(src).toContain("const pick = sameGun ? any.find((l) => l.id === field.session.loadId) : savedSafeLoad(field.safe, shaped, any);");
  });
});

describe("1.4 bore-sighting assistant", () => {
  const g = { ...gun("f-001"), sh: 1.5 };
  const base = { gun: g, tempF: 59, altFt: 0, pressureInHg: 29.92, humidity: 50, customMv: null, load: null };

  it("geometry: 15 ft, 1.5 in sight height, 100 yd zero is about 1.42 in", () => {
    const r = boreSightOffset({ ...base, zeroYd: 100, distYd: boreDistanceYd(15, "ft") })!;
    expect(r.offsetIn).toBeGreaterThan(1.41);
    expect(r.offsetIn).toBeLessThan(1.44);
    expect(r.fromTrajectory).toBe(false);
  });

  it("with a load the trajectory gives nearly the same offset, and the offset shrinks as the distance nears zero", () => {
    const l = load("a-014");
    const r = boreSightOffset({ ...base, load: l, zeroYd: 100, distYd: 5 })!;
    expect(r.fromTrajectory).toBe(true);
    // The real bore angle includes gravity drop out to the 100 yd zero, so the trajectory offset (about 1.31 in)
    // is a little under the straight-line geometry figure (about 1.42 in).
    const geo = boreSightOffset({ ...base, zeroYd: 100, distYd: 5 })!;
    expect(geo.offsetIn).toBeGreaterThan(1.42);
    expect(geo.offsetIn).toBeLessThan(1.43);
    expect(r.offsetIn).toBeGreaterThan(1.28);
    expect(r.offsetIn).toBeLessThan(geo.offsetIn);
    const near = boreSightOffset({ ...base, load: l, zeroYd: 100, distYd: 1 })!;
    expect(near.offsetIn).toBeGreaterThan(r.offsetIn);
    expect(near.offsetIn).toBeLessThan(1.5);
    const far = boreSightOffset({ ...base, load: l, zeroYd: 100, distYd: 25 })!;
    expect(far.offsetIn).toBeLessThan(r.offsetIn);
    const z200 = boreSightOffset({ ...base, load: l, zeroYd: 200, distYd: 25 })!;
    // A longer planned zero needs a steeper bore angle, so the crosshair sits closer to the bore mark.
    expect(z200.offsetIn).toBeLessThan(far.offsetIn);
    expect(z200.offsetIn).toBeLessThan(1.5);
  });

  it("converts units", () => {
    expect(boreDistanceYd(15, "ft")).toBe(5);
    expect(boreDistanceYd(91.44, "cm")).toBeCloseTo(1, 6);
    expect(boreDistanceYd(0.9144, "m")).toBeCloseTo(1, 6);
  });

  it("shows only in Range mode Sight-in, with a 1:1 printable target and scale bar", () => {
    seed({}, { gunId: "f-001", loadId: "a-014", tab: "rig", rigView: "sight" }, { appMode: "range" });
    const html = render(RigPanel);
    expect(html).toContain("Bore-sighting assistant");
    expect(html).toContain("Print / Save PDF 1:1 Bore-Sight Target");
    seed({}, { gunId: "f-001", loadId: "a-014", tab: "rig", rigView: "sight" }, { appMode: "hunting" });
    expect(render(RigPanel)).not.toContain("Bore-sighting assistant");
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).toContain("body.print-bore .bore-print");
    expect(readFileSync("src/panels.tsx", "utf8")).toContain("Print at 100% / Actual Size (no Fit to Page)");
  });
});

describe("1.4 Gemini audit cleanups", () => {
  const panels = readFileSync("src/panels.tsx", "utf8");
  const model = readFileSync("src/model.tsx", "utf8");

  it("editing a custom load to a caliber that no longer fits clears the active and Compare ammo", () => {
    // The saveLoad edit path checks the edited load against the active and Compare firearms and clears a stale pick.
    const save = panels.slice(panels.indexOf("function saveLoad()"), panels.indexOf("function saveLoad()") + 4000);
    expect(save).toContain("const shaped = customLoad(data);");
    expect(save).toContain("compatibleLoads(g, [shaped])");
    expect(save).toContain('if (field.session.loadId === editingId && !fits(field.session.gunId)) field.setSession({ loadId: "" });');
    expect(save).toContain('if (field.session.compareLoadId === editingId && !fits(field.session.compareGunId)) field.setSession({ compareLoadId: "" });');
    // Compatibility itself: a .308 custom load fits a .308 rifle; changed to .243 it no longer does.
    const g308 = gun("f-001");
    const l308 = customLoad(sanitizeCustomLoads([{ id: "cl-edit-1", name: "Handload", cal: ".308", wt: 168, bc: 0.45, drag: "G1", mv: 2650, hp: false, kind: "expanding", lead: false }])[0]);
    expect(compatibleLoads(g308, [l308]).some((l) => l.id === "cl-edit-1")).toBe(true);
    const l243 = customLoad(sanitizeCustomLoads([{ id: "cl-edit-1", name: "Handload", cal: ".243", wt: 95, bc: 0.4, drag: "G1", mv: 3000, hp: false, kind: "expanding", lead: false }])[0]);
    expect(compatibleLoads(g308, [l243]).some((l) => l.id === "cl-edit-1")).toBe(false);
    // Editing without changing caliber keeps the ammo: the id is unchanged and it still fits.
    const same = customLoad(sanitizeCustomLoads([{ id: "cl-edit-1", name: "Handload 2", cal: ".308", wt: 168, bc: 0.45, drag: "G1", mv: 2600, hp: false, kind: "expanding", lead: false }])[0]);
    expect(compatibleLoads(g308, [same]).some((l) => l.id === "cl-edit-1")).toBe(true);
  });

  it("switching between Range and Hunting resets quickRange so the new mode's smart default applies", () => {
    expect(model).toContain("cls: string | null; appMode: string");
    expect(model).toContain("appMode: settings.appMode };");
    const eff = model.slice(model.indexOf("const currentCls = gunClassOf(session.gunId);"), model.indexOf("const allLoads = useMemo"));
    expect(eff).toContain("if (prev.appMode !== settings.appMode) {");
    expect(eff).toContain('setSessionState((s) => (s.quickRange === "" ? s : { ...s, quickRange: "" }));');
    // With quickRange blank, each mode shows its own default for the same firearm and load.
    seed({}, { gunId: "f-001", loadId: "a-014", tab: "hold" }, { appMode: "range" });
    expect(holdDistance(render(HoldPanel))).toBe(100);
    seed({}, { gunId: "f-001", loadId: "a-014", tab: "hold" }, { appMode: "hunting" });
    expect(holdDistance(render(HoldPanel))).toBe(hunt(gun("f-001"), load("a-014")));
    // A stored distance is what the mode switch clears.
    seed({}, { gunId: "f-001", loadId: "a-014", tab: "hold", quickRange: "250" }, { appMode: "hunting" });
    expect(holdDistance(render(HoldPanel))).toBe(250);
  });

  it("memoizes the smart Hold default on its inputs", () => {
    expect(model).toContain("const quickYd = useMemo(() =>");
    expect(model).toContain("[storedQuickYd, settings.appMode, tunedGun, gun, load, dopeOk, zeroYd, tempF, altFt, pressure, humidity, customMv, incline, headFps, distBasis, safe.minExp, targetGame],");
  });
});
