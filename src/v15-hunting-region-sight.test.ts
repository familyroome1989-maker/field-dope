import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, type SafeData } from "./storage";
import { GUNS, compatibleLoads } from "./ballistics/catalog";
import { saveCurrentAsLoadout } from "./loadouts";
import { FieldProvider } from "./model";
import { App } from "./App";
import { HoldPanel, RigPanel, SheetProvider } from "./screens";
import { GamePanel } from "./panels";

const data = new Map<string, string>();
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});
function seed(safe: Partial<SafeData>, session: object, settings: object = {}) {
  data.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", ...settings }));
  data.set(SAFE_KEY, JSON.stringify({ ...DEFAULT_SAFE, ...safe }));
  data.set(SESSION_KEY, JSON.stringify({ tab: "rig", rigView: "setup", ...session }));
}
const wrap = (node: Parameters<typeof createElement>[0]) =>
  renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(node))));
const src = (f: string) => readFileSync(new URL("./" + f, import.meta.url), "utf8");

const gun = GUNS.find((g) => g.id === "f-014")!;
const load = compatibleLoads(gun).find((l) => l.hunt)!;

function switchFn(): string {
  const model = src("model.tsx");
  const start = model.indexOf("switchAppMode: (mode) =>");
  return model.slice(start, model.indexOf("setHuntingWizardStep,", start));
}

describe("v1.5 Range to Hunting region auto-detect", () => {
  it("sets North America right away when region is All or empty, lands on Game, then applies on-device GPS", () => {
    const fn = switchFn();
    expect(fn).toContain('const needsRegion = !session.region || session.region === "All";');
    expect(fn).toMatch(/tab: "game",\s*\.\.\.\(!prev\.region \|\| prev\.region === "All" \? \{ region: "North America" \} : \{\}\),/);
    expect(fn).toMatch(/if \(needsRegion\) \{\s*const seq = regionPickSeq\.current;\s*void detectOfflineRegion\(\)\.then/);
    expect(fn).toContain("prev.region === res.region ? prev : { ...prev, region: res.region as string }");
    expect(src("model.tsx")).toContain('import { detectOfflineRegion } from "./regionDetect";');
  });

  it("never overrides a region the user picked while GPS was still checking", () => {
    const fn = switchFn();
    expect(fn).toContain("if (!res.region || regionPickSeq.current !== seq) return;");
    expect(src("model.tsx")).toContain('if ("region" in patch) regionPickSeq.current += 1;');
  });

  it("opens the Hunting setup at Step 1 Region when no rig is loaded, defaulting to North America with the GPS button", () => {
    expect(switchFn()).toContain('setStartPromptInitialStep("region");');
    const app = src("App.tsx");
    expect(app).toContain('{field.startPrompt ? <StartPrompt /> : null}');
    expect(app).toContain('(field.session.region && field.session.region !== "All" ? field.session.region : "North America")');
    seed({}, { gunId: "", loadId: "", region: "All" }, { appMode: "hunting" });
    // The switch opens the prompt; render the launch prompt path by checking the region step source.
    expect(app).toContain("Step 1 of 3 · Region");
    expect(app).toContain('"Use on-device GPS region"');
  });

  it("Game tab Region selector is bound to session.region, so it shows the auto-detected region", () => {
    seed({}, { gunId: gun.id, loadId: load.id, region: "Europe / Asia / Exotic", tab: "game" }, { appMode: "hunting" });
    const html = wrap(GamePanel);
    expect(html).toMatch(/<option selected="">Europe \/ Asia \/ Exotic<\/option>/);
    seed({}, { gunId: gun.id, loadId: load.id, region: "North America", tab: "game" }, { appMode: "hunting" });
    expect(wrap(GamePanel)).toMatch(/<option selected="">North America<\/option>/);
  });
});

describe("v1.5 Sight-in stays in Range mode", () => {
  it("Hunting Rig sub-tabs are Firearm, My Safe, Compare; rigView sight falls back to Firearm", () => {
    seed({}, { gunId: gun.id, loadId: load.id, tab: "rig", rigView: "sight" }, { appMode: "hunting" });
    const html = wrap(RigPanel);
    const tabs = [...html.matchAll(/role="tab"[^>]*>([^<]+)<\/button>/g)].map((m) => m[1]);
    expect(tabs).toEqual(["Firearm", "My Safe", "Compare"]);
    expect(html).toContain('id="setup-heading"');
    expect(html).not.toContain('id="sight-heading"');
    expect(html).not.toContain(">Sight-in</button>");
  });

  it("Hunting Rig > Firearm next steps show Go to Hold, Game, DOPE Card, with no Sight-in", () => {
    seed({}, { gunId: gun.id, loadId: load.id, tab: "rig", rigView: "setup" }, { appMode: "hunting" });
    const html = wrap(RigPanel);
    const bar = html.slice(html.indexOf('class="card next-step-bar"'));
    expect(bar).toContain(">Go to Hold</button>");
    expect(bar).toContain(">Game</button>");
    expect(bar).toContain(">DOPE Card</button>");
    expect(bar.slice(0, bar.indexOf("</section>"))).not.toContain("Sight-in");
  });

  it("Hunting Saved Rig next steps are Go to Hold plus Game and DOPE Card in the 2-column row", () => {
    const saved = saveCurrentAsLoadout(
      DEFAULT_SAFE,
      { gunId: gun.id, loadId: load.id },
      { name: "Deer Rig", opticKind: "scoped", scopeId: "sc-001", scopeName: "Leupold VX-6HD", sightHeightIn: 1.5, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "" },
    );
    if (!saved.ok) throw new Error(saved.reason);
    seed(saved.safe, { gunId: gun.id, loadId: load.id, activeLoadoutId: saved.loadout.id, tab: "rig", rigView: "setup" }, { appMode: "hunting" });
    const html = wrap(RigPanel);
    expect(html).toContain('class="primary active-saved-rig-go"');
    expect(html).toContain('class="active-saved-rig-next-row"');
    const row = html.slice(html.indexOf("active-saved-rig-next-row"), html.indexOf("</div>", html.indexOf("active-saved-rig-next-row")));
    expect(row).toContain(">Game</button>");
    expect(row).toContain(">DOPE Card</button>");
    expect(row).not.toContain("Sight-in");
  });

  it("Hunting Hold has no Sight-in chip", () => {
    seed({}, { gunId: gun.id, loadId: load.id, tab: "hold" }, { appMode: "hunting" });
    expect(wrap(HoldPanel)).not.toContain("hold-sight-in");
  });

  it("Range mode keeps Sight-in on Rig tabs, next steps, and Hold, ordered Bore-sighting, Sight-in, True your speed", () => {
    seed({}, { gunId: gun.id, loadId: load.id, tab: "rig", rigView: "setup" }, { appMode: "range" });
    let html = wrap(RigPanel);
    expect([...html.matchAll(/role="tab"[^>]*>([^<]+)<\/button>/g)].map((m) => m[1])).toEqual(["Firearm", "My Safe", "Sight-in", "Compare"]);
    expect(html).toContain(">Sight-in</button>");

    seed({}, { gunId: gun.id, loadId: load.id, tab: "hold" }, { appMode: "range" });
    expect(wrap(HoldPanel)).toContain("hold-sight-in");

    seed({}, { gunId: gun.id, loadId: load.id, tab: "rig", rigView: "sight" }, { appMode: "range" });
    html = wrap(RigPanel);
    const bore = html.indexOf('id="bore-heading"');
    const sight = html.indexOf('id="sight-heading"');
    const truing = html.indexOf('id="truing-heading"');
    expect(bore).toBeGreaterThan(-1);
    expect(sight).toBeGreaterThan(bore);
    expect(truing).toBeGreaterThan(sight);
    expect(html).toMatch(/<details class="card safe-secondary bore-card"(?![^>]*\sopen)/);
  });

  it("renders the app without errors", () => {
    seed({}, { gunId: gun.id, loadId: load.id, tab: "game" }, { appMode: "hunting" });
    expect(wrap(App).length).toBeGreaterThan(100);
  });
});
