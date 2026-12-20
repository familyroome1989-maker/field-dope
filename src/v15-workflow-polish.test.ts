import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY } from "./storage";
import { GAME, GUNS, LOADS, compatibleLoads, isBlockedPair } from "./ballistics/catalog";
import { firearmClass, holdDistancePresets } from "./holdDefault";
import { FieldProvider } from "./model";
import { GamePanel, SafePanel, SetupPanel, SightTool, TableTool, TruingTool } from "./panels";
import { HoldPanel, SheetProvider } from "./screens";
import { TrajectoryChart } from "./components/TrajectoryChart";

const data = new Map<string, string>();
function seed(session: object, settings: object = {}, safe: object = DEFAULT_SAFE) {
  data.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", appMode: "hunting", ...settings }));
  data.set(SAFE_KEY, JSON.stringify(safe));
  data.set(SESSION_KEY, JSON.stringify({ temp: "59", alt: "0", pressure: "29.92", wind: "0", ...session }));
}
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});
const render = (el: React.ReactElement) => renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, el)));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const XPR = "f-014";
const PS350 = "a-029";
const deer = () => GAME.find((g) => g.name === "Whitetail Deer")!;
const gunOf = (c: string) => GUNS.find((g) => firearmClass(g as never) === c)!;
const loadFor = (gunId: string) => {
  const g = GUNS.find((x) => x.id === gunId)!;
  return compatibleLoads(g).find((l) => !isBlockedPair(g, l))!;
};

describe("1. Hold numbers above the fold", () => {
  it("pins only real alerts above the distance and moves the info notes and conditions below the stat row", () => {
    seed({ gunId: XPR, loadId: PS350, tab: "hold", targetGameId: deer().id, quickRange: "100" });
    const html = render(createElement(HoldPanel));
    const hero = html.indexOf('class="dist-hero"');
    const stat = html.indexOf('class="stat-row"');
    const info = html.indexOf("within the estimated range");
    expect(hero).toBeGreaterThan(0);
    expect(info).toBeGreaterThan(stat);
    const cond = Math.max(html.indexOf("std-cond-banner"), html.indexOf('class="cond-bar"'));
    expect(cond).toBeGreaterThan(stat);
    // Nothing informational between the optic chip and the distance.
    const before = html.slice(html.indexOf("optic-defaults-chip"), hero);
    expect(before).not.toContain("within the estimated range");
    expect(before).not.toContain("cond-bar");
  });

  it("keeps the marginal / not-expected expansion caution and today's animal warning above the distance", () => {
    seed({ gunId: XPR, loadId: PS350, tab: "hold", targetGameId: deer().id, quickRange: "300" });
    const html = render(createElement(HoldPanel));
    const hero = html.indexOf('class="dist-hero"');
    const warn = html.search(/role="alert"/);
    expect(warn).toBeGreaterThan(0);
    expect(warn).toBeLessThan(hero);
  });

  it("shows the default optic notice as one compact tappable chip that still lists the defaults", () => {
    seed({ gunId: XPR, loadId: PS350, tab: "hold", quickRange: "100" }, { distUnit: "m" });
    const html = render(createElement(HoldPanel));
    expect(html).toContain('class="optic-defaults-chip"');
    expect(html).not.toContain("optic-defaults-banner");
    expect(text(html)).toContain("Default optic specs: sight height (3.8 cm)");
  });
});

describe("2. Hold distance presets by firearm class and tappable max ethical", () => {
  it("uses handgun, rimfire, and centerfire presets", () => {
    expect(holdDistancePresets(gunOf("handgun"))).toEqual([10, 25, 50, 75, 100]);
    expect(holdDistancePresets(gunOf("rimfire"))).toEqual([25, 50, 75, 100, 150]);
    expect(holdDistancePresets(GUNS.find((g) => g.id === XPR))).toEqual([100, 200, 300, 400, 500]);
    expect(holdDistancePresets(null)).toEqual([100, 200, 300, 400, 500]);
  });

  it("renders the class presets on Hold, and a handgun can reach 10 yd", () => {
    const hg = gunOf("handgun");
    seed({ gunId: hg.id, loadId: loadFor(hg.id).id, tab: "hold", quickRange: "30" }, { appMode: "range" });
    const html = render(createElement(HoldPanel));
    const row = text(html.slice(html.indexOf("preset-row"), html.indexOf("preset-row") + 700));
    expect(row).toContain("10 25 50 75 100");
    expect(html).toContain('aria-valuemin="10"');
    const rf = gunOf("rimfire");
    seed({ gunId: rf.id, loadId: loadFor(rf.id).id, tab: "hold", quickRange: "30" }, { appMode: "range" });
    const h2 = render(createElement(HoldPanel));
    expect(text(h2.slice(h2.indexOf("preset-row"), h2.indexOf("preset-row") + 700))).toContain("25 50 75 100 150");
  });

  it("makes Max ethical a tappable chip when today's animal has a finite ethical max", () => {
    seed({ gunId: XPR, loadId: PS350, tab: "hold", targetGameId: deer().id, quickRange: "100" });
    const html = render(createElement(HoldPanel));
    expect(html).toMatch(/<button[^>]*ethical-max-jump[^>]*>/);
    expect(text(html)).toContain("Max ethical 181 yd");
    expect(text(html)).toContain("Tap to go there");
  });
});

describe("3. Rig > Firearm to Hold, and pre-scope turret defaults", () => {
  it("shows a slim Go to Hold right under the pair notice for a valid pair", () => {
    seed({ gunId: XPR, loadId: PS350, tab: "rig", rigView: "setup" }, { appMode: "range" });
    const html = render(createElement(SetupPanel));
    const btn = html.indexOf("setup-go-hold");
    expect(btn).toBeGreaterThan(0);
    expect(btn).toBeLessThan(html.indexOf("3. Optic"));
  });

  it("hides it when no ammo is picked or the pair is blocked", () => {
    seed({ gunId: XPR, loadId: "", tab: "rig", rigView: "setup" }, { appMode: "range" });
    expect(render(createElement(SetupPanel))).not.toContain("setup-go-hold");
    let blocked: { g: string; l: string } | null = null;
    for (const g of GUNS) for (const l of LOADS) if (isBlockedPair(g, l) && compatibleLoads(g).some((x) => x.id === l.id)) { blocked = { g: g.id, l: l.id }; break; }
    if (blocked) {
      seed({ gunId: blocked.g, loadId: blocked.l, tab: "rig", rigView: "setup" }, { appMode: "range" });
      expect(render(createElement(SetupPanel))).not.toContain("setup-go-hold");
    }
  });

  it("shows each firearm's own turret unit and click before a scope is picked", () => {
    for (const g of [gunOf("handgun"), ...GUNS.filter((x) => x.unit === "MIL").slice(0, 2), GUNS.find((x) => x.id === XPR)!]) {
      seed({ gunId: g.id, loadId: loadFor(g.id).id, tab: "rig", rigView: "setup" }, { appMode: "range" });
      const html = render(createElement(SetupPanel));
      if (!html.includes("Click size (default")) continue;
      expect(html, g.name).toContain("Click size (default " + g.click + ")");
      expect(html, g.name).toContain('<option value="' + g.unit + '" selected="">' + g.unit + "</option>");
    }
  });
});

describe("4. Game tab taps", () => {
  it("puts Region above the collapsed Browse other game section", () => {
    seed({ gunId: XPR, loadId: PS350, tab: "game", targetGameId: deer().id, region: "North America" });
    const html = render(createElement(GamePanel));
    const region = html.indexOf("<span>Region</span>");
    const details = html.indexOf("browse-other-game");
    expect(region).toBeGreaterThan(0);
    expect(details).toBeGreaterThan(region);
    expect(html.indexOf("<span>Region</span>", region + 1)).toBe(-1);
  });

  it("makes species cards tappable to set today's animal", () => {
    seed({ gunId: XPR, loadId: PS350, tab: "game", region: "North America" });
    const html = render(createElement(GamePanel));
    expect(html).toMatch(/<button[^>]*class="species game-card-pick [^"]*"[^>]*aria-label="Hunt Elk today"/);
  });
});

describe("5. Sight-in", () => {
  it("treats a blank offset as 0 once the distance and one offset are entered", () => {
    seed({ gunId: XPR, loadId: PS350, tab: "rig", rigView: "sight", sightRange: "100", sightLow: "2" }, { appMode: "range" });
    const t = text(render(createElement(SightTool)));
    expect(t).toContain("Dial");
    expect(t).not.toContain("at least one offset to see");
    seed({ gunId: XPR, loadId: PS350, tab: "rig", rigView: "sight", sightRange: "100" }, { appMode: "range" });
    expect(text(render(createElement(SightTool)))).toContain("Fill in the group distance and at least one offset");
  });

  it("keeps High/Low and Right/Left inline beside the offsets below 420 px", () => {
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).toMatch(/\.sight-offset-row \{\s*grid-template-columns: minmax\(0, 1fr\) auto;/);
    seed({ gunId: XPR, loadId: PS350, tab: "rig", rigView: "sight" }, { appMode: "range" });
    expect(render(createElement(SightTool)).match(/sight-offset-row/g)?.length).toBe(2);
  });
});

describe("6. Truing", () => {
  it("shows the model's prediction under Known distance", () => {
    seed({ gunId: XPR, loadId: PS350, tab: "rig", rigView: "sight", trueRange: "200" }, { appMode: "range" });
    const t = text(render(createElement(TruingTool)));
    expect(t).toMatch(/Model predicts at 200 yd: [\d.]+ MOA come-up/);
  });

  it("commits MeasureField values as they are typed so an iOS keypad tap cannot drop the last digit", () => {
    const src = readFileSync("src/components/MeasureField.tsx", "utf8");
    const change = src.slice(src.indexOf("onChange={(e) => {"), src.indexOf("onBlur={() => {"));
    expect(change).toContain("onCommit(");
  });
});

describe("7. Chart, table, and backups", () => {
  const pts = [
    { yards: 0, dropIn: -1.5, label: "0" },
    { yards: 100, dropIn: 0, label: "100" },
    { yards: 200, dropIn: -10, label: "200" },
  ];
  it("labels the chart Y axis in cm in Metric and inches otherwise", () => {
    const m = renderToStaticMarkup(createElement(TrajectoryChart, { points: pts, floor: -12, ceiling: 2, zeroYd: 100, maxYd: 200, distUnit: "m" }));
    expect(m).toContain("Drop (cm)");
    expect(m).not.toContain("Drop (in)");
    const yd = renderToStaticMarkup(createElement(TrajectoryChart, { points: pts, floor: -12, ceiling: 2, zeroYd: 100, maxYd: 200 }));
    expect(yd).toContain("Drop (in)");
  });

  it("puts the table summary and options bar above the table", () => {
    seed({ gunId: XPR, loadId: PS350, tab: "card" }, { appMode: "range" });
    const html = render(createElement(TableTool));
    expect(html.indexOf("table-bar")).toBeLessThan(html.indexOf("table-scroll"));
  });

  it("styles Import backup as ghost when Export backup shows, primary when the safe is empty", () => {
    seed({}, { appMode: "range" });
    const empty = render(createElement(SafePanel));
    expect(empty).toContain('class="primary file-button"');
    seed({}, { appMode: "range" }, { ...DEFAULT_SAFE, ownedIds: [XPR] });
    const full = render(createElement(SafePanel));
    expect(full).toContain("Export backup");
    expect(full).toContain('class="ghost file-button"');
  });
});
