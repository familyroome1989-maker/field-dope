import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, NAV_MAP, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, loadSafe, loadSession, resolveStartupSession, sanitizeSafe, startupSafe } from "./storage";
import { GAME, customLoad } from "./ballistics/catalog";
import { diameterFor } from "./ballistics/stability";
import { ChartTool, CompareTool, ConditionsFields, GamePanel, HuntingTodayPicker, SettingsPanel, SetupPanel, gameGroups, gameMatchesSearch, vitalZoneLabel } from "./panels";
import { FieldProvider, launchSession } from "./model";
import { CardPanel, HoldPanel, RigPanel, SheetProvider } from "./screens";
import { App, TABS } from "./App";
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
    seed({}, { gunId: "f-001", loadId: "a-014" });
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
    expect(src).not.toContain("atLaunch && session.weatherOverride");
    const saved = resolveStartupSession({ ...DEFAULT_SETTINGS, startup: "last" }, { gunId: "f-014", loadId: "a-029", weatherOverride: true });
    expect(saved.weatherOverride).toBe(true);
    expect(launchSession({ weatherSource: "auto" }, saved).weatherOverride).toBe(false);
    // Manual weather keeps the saved flag as it was.
    expect(launchSession({ weatherSource: "manual" }, saved).weatherOverride).toBe(true);
  });

  it("is version 1.4 build 11", () => {
    expect(APP_VERSION).toBe("1.4");
    expect(APP_BUILD).toBe(11);
  });
});


describe("1.2.1 simulator feedback", () => {
  const pair = { gunId: "f-014", loadId: "a-029" };

  it("orders the tabs Rig, Game, Hold, Card, More; Range mode drops Game", () => {
    expect(TABS.map((t) => t[1])).toEqual(["Rig", "Game", "Hold", "Card", "More"]);
    seed({}, pair, { appMode: "range" });
    const html = render(App);
    const bar = html.slice(html.indexOf("tabbar"));
    const labels = [...bar.matchAll(/<span>([^<]+)<\/span>/g)].map((m) => m[1]);
    expect(labels).toEqual(["Rig", "Hold", "Card", "More"]);
    seed({}, pair, { appMode: "hunting" });
    const hunt = render(App);
    const huntBar = hunt.slice(hunt.indexOf("tabbar"));
    expect([...huntBar.matchAll(/<span>([^<]+)<\/span>/g)].map((m) => m[1])).toEqual(["Rig", "Game", "Hold", "Card", "More"]);
  });

  it("keeps the Full/My game toggle on the Game tab only", () => {
    seed({}, pair);
    expect(render(SetupPanel)).not.toContain("Full Game Library");
    expect(render(SetupPanel)).toContain("Full Firearm Library");
    expect(render(GamePanel)).toContain("Full Game Library");
  });

  it("offers global Select all game and Clear all game instead of Reset to All Game", () => {
    seed({}, pair);
    const html = render(GamePanel);
    expect(html).toContain("Select all game");
    expect(html).toContain("Clear all game");
    expect(html).not.toContain("Reset to All Game");
  });

  it("sorts animals alphabetically inside each region group", () => {
    for (const group of gameGroups(GAME, "")) {
      const names = group.animals.map((a) => a.name);
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    }
  });

  it("sorts the Game tab cards alphabetically and shows each vital zone size", () => {
    seed({}, pair);
    const html = render(GamePanel);
    const cards = html.slice(html.indexOf("game-cards"));
    const names = [...cards.matchAll(/<strong>([^<]+)<\/strong>/g)].map((m) => m[1]);
    expect(names.length).toBe(53);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    expect(cards).toContain("in vital");
    expect(vitalZoneLabel("Squirrel")).toBe("1.5 in vital");
    expect(GAME.every((g) => /^[0-9.]+ in vital$/.test(vitalZoneLabel(g.name)))).toBe(true);
  });

  it("pins each region's Select all / Clear all while the list scrolls", () => {
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).toMatch(/\.game-group-head \{[^}]*position: sticky/);
  });
});

describe("1.2.1 shared launch weather status", () => {
  it("keeps the weather status in the shared model and shows it under the button in More and Wind and conditions", () => {
    const model = readFileSync("src/model.tsx", "utf8");
    const panels = readFileSync("src/panels.tsx", "utf8");
    expect(model).toContain("reportWeather(weatherUpdatedText(conditions)");
    expect(panels).toContain("note: field.weatherNote, tone: field.weatherTone");
    expect(panels.match(/weather\.note \? <p/g)?.length).toBe(2);
    expect(model).toContain("LAUNCH_WEATHER_RETRY_MS");
  });

  it("formats the status with the local time", async () => {
    const { weatherUpdatedText } = await import("./model");
    const text = weatherUpdatedText({ latitude: 42, longitude: -83, offline: true, altitudeFt: null } as never, new Date(2026, 11, 16, 20, 14));
    expect(text.startsWith("Not updated (8:14 PM) — ")).toBe(true);
  });
});

describe("1.2.1 Sight-in only in Range mode", () => {
  const todayPair = { gunId: "f-014", loadId: "a-029" };
  it("hides Sight-in on Rig while hunting and shows it at the range", () => {
    seed({}, todayPair, { appMode: "hunting" });
    expect(render(RigPanel)).not.toContain("Sight-in");
    seed({}, todayPair, { appMode: "range" });
    expect(render(RigPanel)).toContain("Sight-in");
  });

  it("falls back to Firearm if Sight-in was open when hunting", () => {
    seed({}, { ...todayPair, rigView: "sight" }, { appMode: "hunting" });
    const html = render(RigPanel);
    expect(html).not.toContain("sight-heading");
    expect(html).toContain("Full Firearm Library");
  });
});

describe("1.2.1 start blank prompt", () => {
  const todayPair = { gunId: "f-014", loadId: "a-029" };
  it("asks range or hunting only when startup is Start blank", () => {
    seed({}, todayPair, { startup: "blank" });
    const html = render(App);
    expect(html).toContain("Going to the range or hunting today?");
    expect(html).toContain(">Range</button>");
    expect(html).toContain(">Hunting</button>");
    seed({}, todayPair, { startup: "last" });
    expect(render(App)).not.toContain("Going to the range or hunting today?");
  });
});

describe("1.2.1 Hunting today and locked vital zone", () => {
  const todayPair = { gunId: "f-014", loadId: "a-029" };
  const deer = GAME.find((g) => g.name === "Whitetail Deer")!;

  it("saves and restores today's animal, dropping unknown ids", () => {
    expect(resolveStartupSession({ ...DEFAULT_SETTINGS, startup: "last" }, { gunId: "f-014", targetGameId: deer.id }).targetGameId).toBe(deer.id);
    expect(resolveStartupSession({ ...DEFAULT_SETTINGS, startup: "last" }, { gunId: "f-014", targetGameId: "nope" }).targetGameId).toBe("");
    expect(resolveStartupSession({ ...DEFAULT_SETTINGS, startup: "blank" }, { gunId: "f-014", targetGameId: deer.id }).targetGameId).toBe("");
  });

  it("locks the Hold and Chart vital zone to today's animal", () => {
    seed({}, { ...todayPair, targetGameId: deer.id, vitalIn: "6" }, { appMode: "hunting" });
    const hold = render(HoldPanel);
    expect(hold).toContain("Hunting today");
    expect(hold).toContain("Whitetail Deer");
    expect(hold).toContain(deer.vitalZoneIn + " in vital zone");
    expect(hold).not.toContain("Vital zone size (in)");
    const chart = render(ChartTool);
    expect(chart).toContain("Vital zone:</strong> " + deer.vitalZoneIn + " in (Whitetail Deer)");
    expect(chart).not.toContain("Vital zone size (in)");
  });

  it("keeps the editable vital zone and asks for today's animal when none is picked", () => {
    seed({}, { ...todayPair, vitalIn: "6" }, { appMode: "hunting" });
    const hold = render(HoldPanel);
    expect(hold).toContain("Vital zone size (in)");
    expect(hold).toContain("Pick today&#x27;s animal above");
    expect(render(ChartTool)).toContain("Vital zone size (in)");
  });

  it("uses the only My Game animal as today's game", () => {
    seed({ myGameIds: [deer.id] }, todayPair, { appMode: "hunting", gameList: "mine" });
    expect(render(ChartTool)).toContain("(Whitetail Deer)");
  });

  it("does not lock the vital zone in Range mode", () => {
    seed({}, { ...todayPair, targetGameId: deer.id }, { appMode: "range" });
    expect(render(HoldPanel)).not.toContain("Hunting today");
  });

  it("offers Hunting today on the Game tab", () => {
    seed({}, todayPair, { appMode: "hunting" });
    expect(render(GamePanel)).toContain("Hunting today");
  });
});

describe("1.2.1 reticle on Hold, today's animal warnings, Hunting today list", () => {
  const pair = { gunId: "f-014", loadId: "a-029" };
  const deer = GAME.find((g) => g.name === "Whitetail Deer")!;
  const moose = GAME.find((g) => g.name === "Moose")!;

  it("shows the Reticle on Hold and only Table and Chart on Card", () => {
    seed({}, { ...pair, tool: "reticle" }, { appMode: "hunting" });
    const hold = render(HoldPanel);
    expect(hold).toContain('id="reticle-heading">Reticle</h2>');
    expect(hold).toContain("Put the target on the circle");
    const card = render(CardPanel);
    expect(card).toContain(">Table</button>");
    expect(card).toContain(">Chart</button>");
    expect(card).not.toContain(">Reticle</button>");
    expect(card).not.toContain("Put the target on the circle");
    expect(card).toContain("<table");
  });

  it("warns at the top of Hold when impact energy is below today's animal's ethical minimum", () => {
    seed({}, { ...pair, targetGameId: deer.id, quickRange: "400" }, { appMode: "hunting" });
    const hold = render(HoldPanel);
    expect(hold).toMatch(/role="alert">Below ethical energy for Whitetail Deer at 400 yd: [\d,]+ ft-lb \(needs 1,000 ft-lb\)\./);
    expect(hold.indexOf('role="alert"')).toBeLessThan(hold.indexOf("hold-card"));
  });

  it("warns at the top of Hold when a target load is paired with today's animal", () => {
    seed({}, { gunId: "f-014", loadId: "a-022", targetGameId: deer.id, quickRange: "100" }, { appMode: "hunting" });
    expect(render(HoldPanel)).toContain("Not for hunting Whitetail Deer.");
  });

  it("warns when the distance is past today's animal's recommended range, and stays quiet when the load fits", () => {
    seed({}, { ...pair, targetGameId: deer.id, quickRange: "200" }, { appMode: "hunting" });
    expect(render(HoldPanel)).toContain("Outside the recommended range for Whitetail Deer at 200 yd.");
    seed({}, { ...pair, targetGameId: deer.id, quickRange: "100" }, { appMode: "hunting" });
    expect(render(HoldPanel)).not.toContain('role="alert"');
    seed({}, { ...pair, targetGameId: deer.id, quickRange: "400" }, { appMode: "range" });
    expect(render(HoldPanel)).not.toContain("Below ethical energy");
  });

  it("keeps today's animal in the Hunting today list when it is outside My Game", () => {
    seed({ myGameIds: [deer.id] }, { ...pair, targetGameId: moose.id }, { appMode: "hunting", gameList: "mine" });
    const html = render(HuntingTodayPicker);
    expect(html).toContain('<option value="' + moose.id + '" selected="">Moose</option>');
    expect(html).toContain("Whitetail Deer");
  });

  it("keeps saved My Game picks through a Start blank launch and offers them first", () => {
    seed({ myGameIds: [deer.id], caliber: ".350Leg" }, pair, { startup: "blank", gameList: "all" });
    expect(loadSafe().myGameIds).toEqual([deer.id]);
    expect(startupSafe({ startup: "blank" }, loadSafe()).myGameIds).toEqual([deer.id]);
    expect(readFileSync("src/App.tsx", "utf8")).toContain('useState<"mine" | "all">(field.safe.myGameIds.length > 0 ? "mine" : "all")');
  });
});

describe("1.2.1 compare load filter and Hold animal line", () => {
  const pair = { gunId: "f-014", loadId: "a-029" };
  const deer = GAME.find((g) => g.name === "Whitetail Deer")!;
  const ammoList = (html: string) => {
    const at = html.indexOf("<span>Compare ammo</span>");
    return html.slice(at, html.indexOf("</select>", at));
  };

  it("leaves the load already in use out of Compare ammo for the same firearm, but keeps it for a different firearm", () => {
    seed({}, { ...pair, compareGunId: "f-014", compareLoadId: "a-027" });
    const same = ammoList(render(CompareTool));
    expect(same).toContain('value="a-027" selected=""');
    expect(same).not.toContain('value="a-029"');
    seed({}, { ...pair, compareGunId: "f-009", compareLoadId: "a-029" });
    const other = ammoList(render(CompareTool));
    expect(other).toContain('value="a-029" selected=""');
    expect(render(CompareTool)).toContain("<table");
    // A saved duplicate of the current pair in the same firearm is treated as no compare ammo.
    seed({}, { ...pair, compareGunId: "f-014", compareLoadId: "a-029" });
    const dup = render(CompareTool);
    expect(ammoList(dup)).not.toContain('value="a-029"');
    expect(dup).toContain("Pick ammo to compare.");
    expect(dup).not.toContain("<table");
  });

  it("shows today's animal once in Game at this distance, and the general game line only before one is picked", () => {
    seed({}, { ...pair, targetGameId: deer.id, quickRange: "100" }, { appMode: "hunting" });
    const picked = render(HoldPanel);
    const card = picked.slice(picked.indexOf("Game at this distance"), picked.indexOf("Point-blank range"));
    expect(card).toContain("Whitetail Deer");
    expect(card.match(/class="summary"/g)?.length).toBe(1);
    expect(card).toContain("in vital zone");
    seed({}, { ...pair, targetGameId: "", quickRange: "100" }, { appMode: "hunting" });
    const none = render(HoldPanel);
    const card2 = none.slice(none.indexOf("Game at this distance"), none.indexOf("Point-blank range"));
    expect(card2.match(/class="summary"/g)?.length).toBe(1);
  });
});

describe("1.2.1 review fixes", () => {
  const read = (p: string) => readFileSync(p, "utf8");

  it("uses the 6.5 mm bullet diameter for .264 Win Mag and finds 6.8 Rem SPC and .338 Weatherby", () => {
    const mk = (cal: string) => customLoad({ id: "u-x", name: "130 gr handload", cal, wt: 130, bc: 0.45, drag: "G1", mv: 3000, kind: "expanding" } as Parameters<typeof customLoad>[0]);
    expect(diameterFor(mk(".264 Win Mag"))).toBe(0.264);
    expect(diameterFor(mk(".264 Win. Mag."))).toBe(0.264);
    expect(diameterFor(mk("6.8 Rem SPC"))).toBe(0.277);
    expect(diameterFor(mk(".338 Weatherby"))).toBe(0.338);
  });

  it("sight-in reads the stored group distance in yards, without converting meters twice", () => {
    const src = read("src/panels.tsx");
    expect(src).toContain("const rangeYd = parseFloat(session.sightRange) || 100;");
    expect(src).not.toContain("parseDist(parseFloat(session.sightRange)");
  });

  it("checks the Hold recommended range against the line-of-sight distance", () => {
    const src = read("src/screens.tsx");
    expect(src).toContain("bandCovers(todayRow.band, losYd)");
    expect(src).toContain("bandCovers(r.band, losYd)");
    expect(src).not.toContain("bandCovers(todayRow.band, quickYd)");
    expect(src).not.toContain("bandCovers(r.band, quickYd)");
  });

  it("Hold says hold under when the bullet is high, and is not green while today's animal has a warning", () => {
    const src = read("src/screens.tsx");
    expect(src).toContain('dropIn > 0 ? "Outside the vital zone — hold under." : "Outside the vital zone — hold over."');
    expect(src).toContain('inside && !todayWarn ? "status-line ok"');
    const deer = GAME.find((g) => g.name === "Whitetail Deer")!;
    seed({ myGameIds: [deer.id] }, { gunId: "f-014", loadId: "a-029", targetGameId: deer.id, quickRange: "100" }, { appMode: "hunting", gameList: "mine" });
    const hold = render(HoldPanel);
    if (hold.includes("Outside the vital zone")) expect(hold).toMatch(/Outside the vital zone — hold (over|under)\./);
    if (hold.includes('role="alert"') && hold.includes("Inside the vital zone")) {
      expect(hold).toContain("Inside the vital zone, but see the warning above.");
      expect(hold).not.toContain("Inside the vital zone — point and shoot.");
    }
  });

  it("a saved ammo that no longer fits leaves Ammo empty instead of filling in the first load", () => {
    seed({}, { gunId: "f-001", loadId: "cl-deleted" });
    expect(loadSession({ ...DEFAULT_SETTINGS, startup: "last" }).loadId).toBe("");
    seed({}, { gunId: "f-001", loadId: "a-001" });
    expect(loadSession({ ...DEFAULT_SETTINGS, startup: "last" }).loadId).toBe("");
    seed({}, { gunId: "f-001", loadId: "a-014" });
    expect(loadSession({ ...DEFAULT_SETTINGS, startup: "last" }).loadId).toBe("a-014");
    const src = read("src/model.tsx");
    expect(src).toContain("loads.find((l) => l.id === session.loadId) ?? null");
  });

  it("a failed launch weather read also fills the shared weather status, and Manual startup disarms the launch flag", () => {
    const src = read("src/model.tsx");
    expect(src).toContain('reportWeather("Live weather was not updated at launch. " + why, "error");');
    expect(src).toMatch(/if \(settings\.weatherSource !== "auto"\) \{\s*\/\/ Starting in Manual[^\n]*\n\s*launchWeather\.current = false;/);
  });

  it("clearing the vital zone with X while it is not being edited puts back 6 in", () => {
    const src = read("src/components/MeasureField.tsx");
    expect(src).toContain("document.activeElement !== inputRef.current");
    expect(src).toContain("ref={inputRef}");
  });

  it("drops unknown or repeated My Game ids from saved data", () => {
    const deer = GAME.find((g) => g.name === "Whitetail Deer")!;
    expect(sanitizeSafe({ myGameIds: [deer.id, "g-999", deer.id, 7] }).myGameIds).toEqual([deer.id]);
    expect(sanitizeSafe({ myGameIds: ["g-999"] }).myGameIds).toEqual([]);
  });

  it("More labels the weather button Update weather now in Manual mode, and NAV_MAP points Reticle to Hold", () => {
    seed({}, {}, { weatherSource: "manual" });
    expect(render(SettingsPanel)).toContain("Update weather now");
    seed({}, {}, { weatherSource: "auto" });
    expect(render(SettingsPanel)).toContain("Use My Location &amp; Weather");
    expect(NAV_MAP.find((m) => m.old === "DOPE > Reticle")).toMatchObject({ tab: "hold", label: "Hold > Reticle" });
  });
});
