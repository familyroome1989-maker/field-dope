import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, blankSession, clearedSafe, clearedSelections, writeGunNote, type SafeData, type Session } from "./storage";
import { applyLoadout, clearGunOpticNote } from "./loadouts";
import { GUNS, compatibleLoads } from "./ballistics/catalog";
import { saveCurrentAsLoadout, type LoadoutDraft } from "./loadouts";
import { FieldProvider } from "./model";
import { SheetProvider } from "./screens";
import { App } from "./App";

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
  data.set(SESSION_KEY, JSON.stringify({ temp: "59", alt: "0", pressure: "29.92", wind: "10", tab: "more", rigView: "safe", ...session }));
}
function renderApp() {
  return renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(App))));
}

const gunA = GUNS.find((g) => !g.std && compatibleLoads(g).length >= 1)!;
const loadA = compatibleLoads(gunA)[0];
const draft: LoadoutDraft = { name: "Range Rig", scopeName: "3-9x40 scope", sightHeightIn: 1.75, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "" };

function savedRig(): { safe: SafeData; id: string } {
  const session: Session = { ...blankSession(), gunId: gunA.id, loadId: loadA.id };
  const r = saveCurrentAsLoadout({ ...DEFAULT_SAFE }, session, draft);
  if (!r.ok) throw new Error("save failed");
  return { safe: r.safe, id: r.loadout.id };
}

const app = readFileSync("src/App.tsx", "utf8");

describe("Launch prompt with Remember last used", () => {
  it("shows Continue plus Range and Hunting when Remember last used restored a rig", () => {
    const { safe, id } = savedRig();
    seed(safe, { gunId: gunA.id, loadId: loadA.id, activeLoadoutId: id }, { startup: "last", appMode: "range" });
    const html = renderApp();
    expect(html).toContain("Going to the range or hunting today?");
    expect(html).toContain("Continue Range");
    expect(html).toContain("Range Rig");
    expect(html).toContain(loadA.name);
    expect(html).toContain("Or start a new session");
    expect(html).toContain(">Range</button>");
    expect(html).toContain(">Hunting</button>");
  });

  it("labels Continue with the last mode and the firearm when no saved rig is active", () => {
    seed({}, { gunId: gunA.id, loadId: loadA.id }, { startup: "last", appMode: "hunting" });
    const html = renderApp();
    expect(html).toContain("Continue Hunting");
    expect(html).not.toContain("Continue Range");
    expect(html).toContain(gunA.name);
  });

  it("Continue jumps to Hold with a full rig, or Rig setup without ammo, never to My Safe or Settings", () => {
    expect(app).toMatch(/className="primary start-continue"[\s\S]*?field\.setSession\(field\.gun && field\.load \? \{ tab: "hold" \} : \{ tab: "rig", rigView: "setup" \}\);\s*field\.answerStartPrompt\(\);/);
    expect(app).toContain("{field.startPrompt ? <StartPrompt /> : null}");
  });

  it("shows only Range and Hunting with Remember last used when no firearm was restored", () => {
    seed({}, { gunId: "", loadId: "" }, { startup: "last" });
    const html = renderApp();
    expect(html).toContain("Going to the range or hunting today?");
    expect(html).toContain(">Range</button>");
    expect(html).toContain(">Hunting</button>");
    expect(html).not.toContain("Continue Range");
    expect(html).not.toContain("Continue Hunting");
  });

  it("clears fields with Blank fields and shows only Range and Hunting", () => {
    seed({}, { gunId: gunA.id, loadId: loadA.id }, { startup: "blank" });
    const html = renderApp();
    expect(html).toContain("Going to the range or hunting today?");
    expect(html).toContain(">Range</button>");
    expect(html).toContain(">Hunting</button>");
    expect(html).not.toContain("Continue Range");
    expect(html).not.toContain("Continue Hunting");
    expect(html).not.toContain(loadA.name);
  });
});

/** The onClick body of the launch-prompt button whose label is the given text. */
function choiceHandler(label: string): string {
  const at = app.search(new RegExp("\\n\\s*" + label + "\\s*\\n\\s*</button>"));
  if (at < 0) throw new Error("no " + label + " button");
  const start = app.lastIndexOf("onClick={() => {", at);
  return app.slice(start, at);
}

describe("Starting a new session from the launch prompt", () => {
  it("Range clears the restored firearm, ammo, active saved rig, and working optic before the fresh Range flow", () => {
    const range = choiceHandler("Range");
    expect(range).toMatch(/if \(showContinue\) field\.clearAll\(\);[\s\S]*?field\.setSettings\(\{ appMode: "range" \}\);[\s\S]*?setStep\("range-rig"\)/);
  });

  it("Hunting clears the restored firearm, ammo, active saved rig, and working optic before Region", () => {
    const hunting = choiceHandler("Hunting");
    expect(hunting).toMatch(/if \(showContinue\) field\.clearAll\(\);[\s\S]*?field\.setSettings\(\{ appMode: "hunting" \}\);[\s\S]*?setStep\("region"\)/);
  });

  it("Continue keeps the restored session (never clears)", () => {
    const at = app.indexOf('className="primary start-continue"');
    const cont = app.slice(at, app.indexOf("</button>", at));
    expect(cont).not.toContain("clearAll");
    const { safe, id } = savedRig();
    seed(safe, { gunId: gunA.id, loadId: loadA.id, activeLoadoutId: id }, { startup: "last", appMode: "range" });
    const html = renderApp();
    expect(html).toContain("Continue Range");
    expect(html).toContain(loadA.name);
  });

  it("what clearAll drops and what it keeps: firearm, ammo, and active rig go; saved rigs, muzzle velocity, and notes stay", () => {
    const model = readFileSync("src/model.tsx", "utf8");
    expect(model).toMatch(/clearAll: \(\) => \{[\s\S]*?\.\.\.clearedSelections\(\),[\s\S]*?activeLoadoutId: null[\s\S]*?clearGunOpticNote\(clearedSafe\(prev\), clearedGunId\)/);
    const cleared = clearedSelections();
    expect(cleared.gunId).toBe("");
    expect(cleared.loadId).toBe("");
    const { safe: saved, id } = savedRig();
    const loaded = applyLoadout(saved, { ...blankSession() }, id);
    if (!loaded.ok) throw new Error(loaded.reason);
    const safe = loaded.safe;
    const withKept = { ...safe, notes: writeGunNote(safe.notes, gunA.id, { customMv: "2050", notes: "keep" }) };
    expect(withKept.notes[gunA.id]?.scopeName).toBe("3-9x40 scope");
    const after = clearGunOpticNote(clearedSafe(withKept), gunA.id);
    expect(after.notes[gunA.id]?.scopeName ?? "").toBe("");
    expect(after.notes[gunA.id]?.zeroYd ?? "").toBe("");
    expect(after.loadouts).toHaveLength(1);
    expect(after.notes[gunA.id]?.customMv).toBe("2050");
    expect(after.notes[gunA.id]?.notes).toBe("keep");
  });

  it("Back from the Range rig picker or Hunting Region returns to the mode step, where Continue hides once the session is cleared", () => {
    // Range rig picker Back is unchanged; Hunting Region Back still falls through to setStep("mode") at launch
    // (it only returns to Range setup when the Region step was opened by the in-app switch to Hunting).
    const backs = app.match(/<button type="button" className="ghost" onClick=\{\(\) => setStep\("mode"\)\}>/g) ?? [];
    expect(backs.length).toBeGreaterThanOrEqual(1);
    expect(app).toMatch(/field\.startPromptInitialStep === "region"[\s\S]*?return;\s*\}\s*setStep\("mode"\);/);
    expect(app).toContain('const showContinue = field.settings.startup === "last" && field.gun != null;');
  });
});
