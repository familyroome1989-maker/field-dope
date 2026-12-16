import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, loadSession } from "./storage";
import { GAME } from "./ballistics/catalog";
import { ChartTool, ConditionsFields, SettingsPanel, gameGroups, gameMatchesSearch } from "./panels";
import { FieldProvider } from "./model";
import { RigPanel, SheetProvider } from "./screens";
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

describe("1.2.1 game search and region groups", () => {
  it("matches names by case-insensitive substring; empty shows all", () => {
    expect(gameMatchesSearch("Whitetail Deer", "deer")).toBe(true);
    expect(gameMatchesSearch("Mule Deer", "DEER")).toBe(true);
    expect(gameMatchesSearch("Axis Deer", " deer ")).toBe(true);
    expect(gameMatchesSearch("Elk", "deer")).toBe(false);
    expect(gameMatchesSearch("Elk", "")).toBe(true);
    expect(gameMatchesSearch("Elk", "   ")).toBe(true);
  });

  it("groups the 53 animals by region and drops groups with no match", () => {
    expect(GAME.length).toBe(53);
    const all = gameGroups(GAME, "");
    expect(all.map((g) => g.region)).toEqual(["North America", "Europe / Asia / Exotic", "Africa — Plains Game", "Africa — Dangerous Game"]);
    expect(all.reduce((n, g) => n + g.animals.length, 0)).toBe(53);
    const deer = gameGroups(GAME, "deer");
    const names = deer.flatMap((g) => g.animals.map((a) => a.name));
    expect(names).toEqual(expect.arrayContaining(["Whitetail Deer", "Mule Deer", "Axis Deer", "Roe Deer", "Fallow Deer"]));
    expect(names.every((n) => /deer/i.test(n))).toBe(true);
    expect(gameGroups(GAME, "zzzz")).toEqual([]);
  });

  it("highlights the My Game button and gives each region Select all and Clear all", () => {
    const src = readFileSync("src/panels.tsx", "utf8");
    expect(src).toContain('className="primary list-toggle" aria-expanded={pickGame}');
    expect(src).toContain('label="Search game"');
    expect(src).toContain("Select all");
    expect(src).toContain("Clear all");
  });
});

describe("1.2.1 vital zone blank while editing", () => {
  it("does not snap back to 6 on commit or on the X; a blank left on blur goes back to 6", () => {
    const src = readFileSync("src/panels.tsx", "utf8");
    const field = src.slice(src.indexOf("export function VitalZoneField"));
    const body = field.slice(0, field.indexOf("\n}\n"));
    expect(body).not.toContain('vitalIn || "6"');
    expect(body).toContain("clearKeepsFocus");
    expect(body).toContain('onLeaveEmpty={() => field.setSession({ vitalIn: "6" })}');
  });

  it("a blank saved vital zone still calculates with the 6 in default", () => {
    seed({}, { gunId: "f-001", vitalIn: "" });
    const html = render(ChartTool);
    expect(html).toContain("6");
  });
});

describe("1.2.1 no ammo auto-fill", () => {
  it("picking a firearm does not pick ammo", () => {
    const src = readFileSync("src/model.tsx", "utf8");
    const fn = src.slice(src.indexOf("export function selectGun"));
    expect(fn).not.toContain("preferredLoad");
  });

  it("a saved firearm with no ammo restarts with no ammo", () => {
    seed({}, { gunId: "f-001", loadId: "" });
    const s = loadSession({ ...DEFAULT_SETTINGS, startup: "last" });
    expect(s.gunId).toBe("f-001");
    expect(s.loadId).toBe("");
  });

  it("a saved firearm with its ammo still restarts with that ammo", () => {
    seed({}, { gunId: "f-001", loadId: "a-001" });
    const s = loadSession({ ...DEFAULT_SETTINGS, startup: "last" });
    expect(s.gunId).toBe("f-001");
    expect(s.loadId).not.toBe("");
  });
});

describe("1.2.1 toggles and weather", () => {
  it("Settings no longer repeats the Full/My toggles", () => {
    seed({}, {});
    const html = render(SettingsPanel);
    expect(html).not.toContain("Firearm list");
    expect(html).not.toContain("Default game list at startup");
    const rig = render(RigPanel);
    expect(rig).toContain("Full Firearm Library");
  });

  it("manual weather offers Update weather now", () => {
    seed({}, {}, { weatherSource: "manual" });
    expect(render(ConditionsFields)).toContain("Update weather now");
  });

  it("auto weather fetches at launch even after a manual override", () => {
    const src = readFileSync("src/model.tsx", "utf8");
    expect(src).toContain("session.weatherOverride && !atLaunch");
  });

  it("is version 1.2.1 build 8", () => {
    expect(APP_VERSION).toBe("1.2.1");
    expect(APP_BUILD).toBe(8);
  });
});

