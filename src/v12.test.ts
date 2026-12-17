import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { compatibleLoads, gunById } from "./ballistics/catalog";
import { DEFAULT_SETTINGS, NAV_MAP, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, THEME_CHOICES, THEME_MIGRATION_KEY, loadSettings, migrateNav, resolveStartupSession, resolveTheme, sanitizeSettings, saveSettings } from "./storage";
import { FieldProvider } from "./model";
import { CardPanel, HoldPanel, SheetProvider, holdState } from "./screens";
import { APP_BUILD, APP_VERSION } from "./version";

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) { return this.data.has(k) ? this.data.get(k)! : null; }
  setItem(k: string, v: string) { this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
  clear() { this.data.clear(); }
  key(i: number) { return [...this.data.keys()][i] ?? null; }
  get length() { return this.data.size; }
}

function stubStorage(): MemoryStorage {
  const s = new MemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = s;
  return s;
}

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe("v1.2 navigation: every older screen has a home", () => {
  it("maps the old five tabs and six DOPE tools onto Hold, Card, Rig, Game, More", () => {
    expect(migrateNav("setup", "hold")).toMatchObject({ tab: "rig", rigView: "setup" });
    expect(migrateNav("safe", "hold")).toMatchObject({ tab: "rig", rigView: "safe" });
    expect(migrateNav("settings", "hold")).toMatchObject({ tab: "more" });
    expect(migrateNav("game", "hold")).toMatchObject({ tab: "game" });
    expect(migrateNav("dope", "hold")).toMatchObject({ tab: "hold" });
    expect(migrateNav("dope", "table")).toMatchObject({ tab: "card", tool: "table" });
    expect(migrateNav("dope", "chart")).toMatchObject({ tab: "card", tool: "chart" });
    expect(migrateNav("dope", "reticle")).toMatchObject({ tab: "card", tool: "reticle" });
    expect(migrateNav("dope", "compare")).toMatchObject({ tab: "rig", rigView: "compare" });
    expect(migrateNav("dope", "sight")).toMatchObject({ tab: "rig", rigView: "sight" });
  });

  it("keeps new values and falls back safely on junk", () => {
    expect(migrateNav("card", "chart", "setup")).toMatchObject({ tab: "card", tool: "chart" });
    expect(migrateNav("rig", "table", "compare")).toMatchObject({ tab: "rig", rigView: "compare" });
    expect(migrateNav("nope", 7, null).tab).toMatch(/^(hold|rig)$/);
    expect(["table", "chart", "reticle"]).toContain(migrateNav("card", "hold").tool);
  });

  it("lists every old screen in NAV_MAP with a new tab", () => {
    const tabs = new Set(["hold", "card", "rig", "game", "more"]);
    const olds = ["Inputs", "DOPE > Hold", "DOPE > Chart", "DOPE > Table", "DOPE > Compare", "DOPE > Sight-in", "DOPE > Reticle", "Game", "Safe", "Settings"];
    for (const old of olds) {
      const hit = NAV_MAP.find((m) => m.old.startsWith(old));
      expect(hit, old).toBeTruthy();
      expect(tabs.has(hit!.tab)).toBe(true);
    }
  });

  it("puts the tabs in the app in the order Rig, Game, Hold, Card, More, with icons and labels", () => {
    const src = readFileSync("src/App.tsx", "utf8");
    const order = ["\"rig\", \"Rig\"", "\"game\", \"Game\"", "\"hold\", \"Hold\"", "\"card\", \"Card\"", "\"more\", \"More\""].map((s) => src.indexOf(s));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(src).toContain("<Icon />");
  });

  it("starts a blank session on Rig and a remembered one on Hold", () => {
    expect(resolveStartupSession({ ...DEFAULT_SETTINGS, startup: "blank" }, null).tab).toBe("rig");
    const s = resolveStartupSession({ ...DEFAULT_SETTINGS, startup: "last" }, { gunId: "f-014", tab: "dope" as never, tool: "hold" });
    expect(s.tab).toBe("hold");
  });
});

describe("v1.2 theme: Auto is the default and choices persist", () => {
  it("defaults to Auto and offers Auto, Sun, Dark, Red-night", () => {
    expect(DEFAULT_SETTINGS.theme).toBe("auto");
    expect(sanitizeSettings(null).theme).toBe("auto");
    expect(sanitizeSettings({ theme: "purple" }).theme).toBe("auto");
    expect(THEME_CHOICES).toEqual(["auto", "light", "dark", "dawn"]);
    const src = readFileSync("src/panels.tsx", "utf8");
    for (const label of ["\"Auto\"", "\"Sun\"", "\"Dark\"", "\"Red-night\""]) expect(src).toContain(label);
  });

  it("Auto follows the phone; the others are fixed", () => {
    expect(resolveTheme("auto", true)).toBe("dark");
    expect(resolveTheme("auto", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("dawn", false)).toBe("dawn");
  });

  it("saves and reloads every choice", () => {
    stubStorage();
    expect(loadSettings().theme).toBe("auto");
    for (const theme of THEME_CHOICES) {
      expect(saveSettings({ ...DEFAULT_SETTINGS, theme })).toBe(true);
      expect(loadSettings().theme).toBe(theme);
    }
  });

  it("moves the old default (light) to Auto once, then keeps a picked Sun", () => {
    const store = stubStorage();
    store.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, theme: "light" }));
    expect(loadSettings().theme).toBe("auto");
    store.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, theme: "dark" }));
    expect(loadSettings().theme).toBe("dark");
    saveSettings({ ...DEFAULT_SETTINGS, theme: "light" });
    expect(store.getItem(THEME_MIGRATION_KEY)).toBe("1");
    expect(loadSettings().theme).toBe("light");
  });
});

describe("v1.2 Hold: a blocked pair shows No solution and no numbers", () => {
  it("holdState never reaches solution for a blocked or unaccepted pair", () => {
    const base = { hasGun: true, hasLoad: true, blocked: false, needsDisclaimer: false, ready: true };
    expect(holdState(base)).toBe("solution");
    expect(holdState({ ...base, blocked: true })).toBe("blocked");
    expect(holdState({ ...base, blocked: true, ready: false })).toBe("blocked");
    expect(holdState({ ...base, needsDisclaimer: true })).toBe("disclaimer");
    expect(holdState({ ...base, ready: false })).toBe("conditions");
    expect(holdState({ ...base, hasLoad: false })).toBe("pick-load");
    expect(holdState({ ...base, hasGun: false })).toBe("pick-gun");
  });

  function seed(chronoMv: string) {
    const store = stubStorage();
    const gun = gunById("f-007");
    const load = compatibleLoads(gun)[0];
    store.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last" }));
    store.setItem(SAFE_KEY, JSON.stringify({ ownedIds: ["f-007"], loadData: { "f-007": { [load.id]: { chronoMv } } } }));
    store.setItem(SESSION_KEY, JSON.stringify({ gunId: "f-007", loadId: load.id, tab: "hold", temp: "59", alt: "0", pressure: "29.92", quickRange: "200" }));
    return { gun, load };
  }

  function render(panel: typeof HoldPanel) {
    return renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(panel))));
  }

  it("renders the solution for a normal speed on the Std-Pressure firearm", () => {
    const { load } = seed("");
    expect(load).toBeTruthy();
    const html = render(HoldPanel);
    expect(html).not.toContain("No solution");
    expect(html).toContain("hold-num");
  });

  it("renders No solution with the reason and no hold numbers for a too-fast chrono speed", () => {
    seed("4200");
    for (const panel of [HoldPanel, CardPanel]) {
      const html = render(panel);
      expect(html).toContain("No solution");
      expect(html).toContain("BLOCKED");
      expect(html).toContain("Blocked on a Std-Pressure Only firearm");
      expect(html).not.toContain("hold-num");
      expect(html).not.toContain("hold-card");
      expect(html).not.toContain("<table");
      expect(html).not.toMatch(/clicks (up|down|right|left)/);
    }
    // The banner sits above the answer.
    const html = render(HoldPanel);
    expect(html.indexOf("BLOCKED")).toBeLessThan(html.indexOf("No solution"));
  });
});

describe("v1.2 release hygiene", () => {
  it("is version 1.2.1 build 8 everywhere", () => {
    expect(APP_VERSION).toBe("1.2.1");
    expect(APP_BUILD).toBe(8);
    const pbx = readFileSync("ios/App/App.xcodeproj/project.pbxproj", "utf8");
    expect(pbx.match(/MARKETING_VERSION = 1\.2\.1;/g)?.length).toBe(2);
    expect(pbx.match(/CURRENT_PROJECT_VERSION = 8;/g)?.length).toBe(2);
  });

  it("bundles Barlow Condensed with its license and credits it", () => {
    expect(readFileSync("src/assets/fonts/OFL.txt", "utf8")).toContain("SIL OPEN FONT LICENSE");
    expect(readFileSync("src/styles.css", "utf8")).toContain("BarlowCondensed-Bold.woff");
    expect(readFileSync("src/panels.tsx", "utf8")).toContain("SIL Open Font License 1.1");
  });

  it("has no subscription, in-app purchase, or limited-time wording in the new screens", () => {
    for (const f of ["src/screens.tsx", "src/App.tsx", "src/panels.tsx", "src/components/InfoTip.tsx", "src/components/WindCompass.tsx"]) {
      const src = readFileSync(f, "utf8").toLowerCase();
      expect(src, f).not.toMatch(/subscri(be|ption)|in-app purchase|limited time|free trial/);
    }
  });
});
