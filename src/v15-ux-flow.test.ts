import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, type SafeData } from "./storage";
import { GAME, GUNS, compatibleLoads, gunById } from "./ballistics/catalog";
import { saveCurrentAsLoadout } from "./loadouts";
import { FieldProvider } from "./model";
import { HoldPanel, RigPanel, SheetProvider, CardPanel } from "./screens";
import { ConditionsFields, GamePanel, SafePanel, SettingsPanel, SetupPanel } from "./panels";
import { StartPrompt } from "./App";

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
function seed(safe: Partial<SafeData>, session: object, settings: object = {}) {
  stub();
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", ...settings }));
  data.set(SAFE_KEY, JSON.stringify({ ...DEFAULT_SAFE, ...safe }));
  data.set(SESSION_KEY, JSON.stringify({ tab: "hold", rigView: "setup", ...session }));
}
const render = (el: React.ReactElement) =>
  renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, el)));

const gun = gunById("f-014")!; // Winchester XPR .350 Legend
const load = compatibleLoads(gun).find((l) => l.hunt)!;

describe("v1.5 UX flow cleanup", () => {
  it("1. Active Saved Rig card shows Go to Hold, Sight-in, and DOPE Card in Range mode, and Go to Hold, Game, and DOPE Card in Hunting mode", () => {
    const saved = saveCurrentAsLoadout(
      DEFAULT_SAFE,
      { gunId: gun.id, loadId: load.id },
      { name: "Deer Rig", opticKind: "scoped", scopeId: "sc-001", scopeName: "Leupold VX-6HD", sightHeightIn: 1.5, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "" },
    );
    if (!saved.ok) throw new Error(saved.reason);

    for (const appMode of ["range", "hunting"] as const) {
      seed(saved.safe, { gunId: gun.id, loadId: load.id, activeLoadoutId: saved.loadout.id, tab: "rig", rigView: "setup" }, { appMode });
      const html = render(createElement(RigPanel));
      expect(html).toContain(">Go to Hold</button>");
      if (appMode === "range") expect(html).toContain(">Sight-in</button>");
      else {
        expect(html).not.toContain(">Sight-in</button>");
        expect(html).toContain(">Game</button>");
      }
      expect(html).toContain(">DOPE Card</button>");
      expect(html).toContain(">Switch rig</button>");
      expect(html).toContain(">Edit in My Safe</button>");
      expect(html).toContain(">Adjust for this session</button>");
    }
  });

  it("2. Hold and Card solve immediately with standard atmosphere when weather fields are blank (no SET THE CONDITIONS wall)", () => {
    seed({}, { gunId: gun.id, loadId: load.id, temp: "", alt: "", pressure: "", wind: "0", tab: "hold" }, { appMode: "range" });
    const holdHtml = render(createElement(HoldPanel));
    expect(holdHtml).not.toContain("Set the conditions");
    expect(holdHtml).toContain("Standard conditions");
    expect(holdHtml).toContain("Tap to change");
    expect(holdHtml).toContain("Elevation");

    const cardHtml = render(createElement(CardPanel));
    expect(cardHtml).not.toContain("Set the conditions");
    expect(cardHtml).toContain("Standard conditions");
  });

  it("3. Conditions sheet puts Atmosphere (Temperature, Altitude, Pressure, Humidity) and Use standard conditions before Wind & Shot angle", () => {
    seed({}, { gunId: gun.id, loadId: load.id, temp: "", alt: "", pressure: "" });
    const html = render(createElement(ConditionsFields));
    expect(html).toContain("Use standard conditions");
    const iTemp = html.indexOf("Temperature");
    const iAlt = html.indexOf("Altitude");
    const iPress = html.indexOf("Barometric pressure");
    const iHum = html.indexOf("Humidity");
    const iWind = html.indexOf("Wind speed");
    expect(iTemp).toBeGreaterThan(-1);
    expect(iAlt).toBeGreaterThan(iTemp);
    expect(iPress).toBeGreaterThan(iAlt);
    expect(iHum).toBeGreaterThan(iPress);
    expect(iWind).toBeGreaterThan(iHum);
  });

  it("4. Hunting Step 3 honors the chosen Region and Hunting wizard keeps Step 2/3 continuity", () => {
    const appSrc = readFileSync("src/App.tsx", "utf8");
    expect(appSrc).toContain('field.setHuntingWizardStep("rig")');
    expect(appSrc).toContain("setShowAllRegions(false)");
    const screensSrc = readFileSync("src/screens.tsx", "utf8");
    expect(screensSrc).toContain("Hunting Setup · Step 2 of 3: Build your rig");
    expect(screensSrc).toContain("Next: Choose Game");
    expect(screensSrc).toContain("field.openHuntingGameStep()");
  });

  it("5. Game tab rates species immediately with blank weather, pins Today's animal at the top, and uses plain English", () => {
    const deer = GAME.find((g) => g.name === "Whitetail Deer")!;
    seed({}, { gunId: gun.id, loadId: load.id, temp: "", alt: "", pressure: "", region: "North America", targetGameId: deer.id, tab: "game" }, { appMode: "hunting" });
    const html = render(createElement(GamePanel));
    expect(html).not.toContain("Set wind and conditions to score game.");
    expect(html).toContain("Today&#x27;s animal");
    expect(html).toContain("Whitetail Deer");
    expect(html).not.toContain("prime None");
    expect(html).not.toContain("max ethical —");
    expect(html).not.toContain("Hit % &lt; Req");
  });

  it("6. Sight-in is Range-only: Hunting hides it on Rig and Hold", () => {
    seed({}, { gunId: gun.id, loadId: load.id, tab: "rig", rigView: "sight" }, { appMode: "hunting" });
    const rigHtml = render(createElement(RigPanel));
    expect(rigHtml).not.toContain("Sight-in");
    expect(rigHtml).not.toContain("Bore-sighting");

    const holdHtml = render(createElement(HoldPanel));
    expect(holdHtml).not.toContain("hold-sight-in");
  });

  it("7. Rig > Firearm has clean step order, collapsible Advanced tuning, no duplicate My Safe toggle, and the pre-scope turret default matches the firearm's own unit and click", () => {
    const milGun = GUNS.find((g) => g.unit === "MIL") ?? gun;
    const milLoad = compatibleLoads(milGun)[0];
    seed({}, { gunId: milGun.id, loadId: milLoad.id, tab: "rig", rigView: "setup" }, { appMode: "range" });
    const html = render(createElement(SetupPanel));
    expect(html).toContain("1. Firearm");
    expect(html).toContain("2. Ammo");
    expect(html).toContain("3. Optic &amp; zero");
    expect(html).toContain("Advanced tuning (chrono, accuracy, expansion)");
    expect(html).not.toContain("Full Firearm Library");
    // Before a scope is picked, the shown default is the firearm's own turret (what the solver uses).
    expect(html).toContain("default " + milGun.click);
    expect(html).toContain('<option value="' + milGun.unit + '" selected="">' + milGun.unit + "</option>");
  });

  it("8. Continue always opens Hold when a rig is loaded, and RigStrip uses Switch rig", () => {
    seed({}, { gunId: gun.id, loadId: load.id, tab: "card" }, { appMode: "hunting", startup: "last" });
    const startHtml = render(createElement(StartPrompt));
    expect(startHtml).toContain("Continue Hunting");
    const appSrc = readFileSync("src/App.tsx", "utf8");
    expect(appSrc).toContain('field.setSession(field.gun && field.load ? { tab: "hold" } : { tab: "rig", rigView: "setup" });');

    const holdHtml = render(createElement(HoldPanel));
    expect(holdHtml).toContain(">Switch rig</button>");
    expect(holdHtml).not.toContain(">Change</button>");
  });

  it("9. My Safe includes Backups, accurate Owned firearms count, and no Clear all; More is grouped and About hides internal build number", () => {
    const saved = saveCurrentAsLoadout(
      DEFAULT_SAFE,
      { gunId: gun.id, loadId: load.id },
      { name: "Deer Rig", opticKind: "scoped", scopeId: "sc-001", scopeName: "Leupold VX-6HD", sightHeightIn: 1.5, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "" },
    );
    if (!saved.ok) throw new Error(saved.reason);
    seed({ ...saved.safe, ownedIds: [] }, { gunId: gun.id, loadId: load.id, tab: "rig", rigView: "safe" });
    const safeHtml = render(createElement(SafePanel));
    expect(safeHtml).toContain("Owned firearms &amp; quick checklist (1)");
    expect(safeHtml).toContain("Backups (Export &amp; Import)");
    expect(safeHtml).toContain("Export backup");
    expect(safeHtml).not.toContain("Clear all selections");

    const moreHtml = render(createElement(SettingsPanel));
    expect(moreHtml).toContain("Session &amp; Startup");
    expect(moreHtml).toContain("Units &amp; Display");
    expect(moreHtml).toContain("Weather &amp; Compass");
    expect(moreHtml).toContain("Field Lock");
    expect(moreHtml).toContain("About");
    expect(moreHtml).toContain("Field DOPE 1.5</p>");
    expect(moreHtml).not.toContain("Field DOPE 1.5 (12)");
    expect(moreHtml).not.toContain("Export backup");
  });
});
