import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, type SafeData } from "./storage";
import { compatibleLoads, gunById } from "./ballistics/catalog";
import { saveCurrentAsLoadout } from "./loadouts";
import { FieldProvider } from "./model";
import { CardPanel, HoldPanel, RigPanel, RigStrip, SheetProvider } from "./screens";
import { ClearAllButton, GamePanel, SetupPanel } from "./panels";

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
  data.set(SESSION_KEY, JSON.stringify({ tab: "hold", rigView: "setup", ...session }));
}
const render = (el: React.ReactElement) =>
  renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, el)));

const gun = gunById("f-014")!; // Winchester XPR .350 Legend
const load = compatibleLoads(gun).find((l) => l.hunt)!;
const css = readFileSync("src/styles.css", "utf8");
const screens = readFileSync("src/screens.tsx", "utf8");

describe("Gemini r4 visual polish", () => {
  it("1. Hold and DOPE Card show one tappable standard-conditions bar (with wind) and no second conditions bar", () => {
    seed({}, { gunId: gun.id, loadId: load.id, temp: "", alt: "", pressure: "", wind: "0" }, { appMode: "range" });
    for (const el of [createElement(HoldPanel), createElement(CardPanel)]) {
      const html = render(el);
      expect(html.match(/std-cond-banner/g)?.length).toBe(1);
      expect(html).not.toContain("cond-bar");
      expect(html).toContain("Standard conditions · 0 mph · 59°F · 0 ft · 29.92 inHg");
      expect(html).toContain("Tap to change");
    }
  });

  it("1b. With real weather entered, Hold and DOPE Card keep the normal conditions bar and show no standard banner", () => {
    seed({}, { gunId: gun.id, loadId: load.id, temp: "45", alt: "800", pressure: "29.5", wind: "5" }, { appMode: "range" });
    for (const el of [createElement(HoldPanel), createElement(CardPanel)]) {
      const html = render(el);
      expect(html).not.toContain("std-cond-banner");
      expect(html).toContain("cond-bar");
      expect(html).toContain("45°F");
      expect(html).not.toMatch(/\d °[FC]/);
    }
  });

  it("1c. Temperature is written without a space before °F / °C in both conditions bars", () => {
    expect(screens).not.toMatch(/displayTemp\([^)]*\), 0\) \+ " " \+ tempLabel/);
    seed({}, { gunId: gun.id, loadId: load.id, temp: "", alt: "", pressure: "" }, { tempUnit: "C" });
    expect(render(createElement(CardPanel))).toContain("15°C");
  });

  it("2. Saved Rig next steps put Go to Hold full width with the secondary steps in one compact row", () => {
    const saved = saveCurrentAsLoadout(
      DEFAULT_SAFE,
      { gunId: gun.id, loadId: load.id },
      { name: "Deer Rig", opticKind: "scoped", scopeId: "sc-001", scopeName: "Leupold VX-6HD Gen 2", sightHeightIn: 1.5, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "" },
    );
    if (!saved.ok) throw new Error(saved.reason);
    for (const appMode of ["range", "hunting"] as const) {
      seed(saved.safe, { gunId: gun.id, loadId: load.id, activeLoadoutId: saved.loadout.id, tab: "rig", rigView: "setup" }, { appMode });
      const html = render(createElement(RigPanel));
      expect(html).toContain('class="active-saved-rig-next"');
      expect(html).not.toContain("split active-saved-rig-next");
      expect(html).toContain('class="primary active-saved-rig-go"');
      expect(html).toContain('class="active-saved-rig-next-row"');
      const row = html.slice(html.indexOf("active-saved-rig-next-row"));
      expect(row.indexOf(">Go to Hold</button>")).toBe(-1);
      expect(row).toContain(">DOPE Card</button>");
      if (appMode === "hunting") {
        expect(row).not.toContain(">Sight-in</button>");
        expect(row).toContain(">Game</button>");
      } else expect(row).toContain(">Sight-in</button>");
    }
    expect(css).toMatch(/\.active-saved-rig-next-row \{\s*display: grid;\s*grid-template-columns: repeat\(2/);
  });

  it("3. Game tab lists other ethical matches one per line without the 'Top 3' prefix", () => {
    seed({}, { gunId: gun.id, loadId: load.id, region: "North America" }, { appMode: "hunting" });
    const html = render(createElement(GamePanel));
    expect(html).not.toContain("Top 3 →");
    expect(html).toContain("ethical-match-list");
    const list = html.slice(html.indexOf("ethical-match-list"), html.indexOf("</ul>", html.indexOf("ethical-match-list")));
    const items = list.match(/<li>/g) ?? [];
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(3);
  });

  it("4. Clear all selections is hidden until something is selected, then shown", () => {
    seed({}, { gunId: "", loadId: "" }, { appMode: "range" });
    expect(render(createElement(ClearAllButton))).toBe("");
    expect(render(createElement(SetupPanel))).not.toContain("Clear all selections");
    seed({}, { gunId: gun.id, loadId: load.id }, { appMode: "range" });
    expect(render(createElement(ClearAllButton))).toContain("Clear all selections");
  });

  it("5. Switch rig picker open hides Wind and conditions; rig chip can wrap to 2 lines; Step 3 Game rows keep the right-hand text on one line", () => {
    seed({}, { gunId: gun.id, loadId: load.id, tab: "rig", rigView: "setup" }, { appMode: "range" });
    const rig = render(createElement(RigPanel));
    expect(rig).toContain('class="rig-setup-stack"');
    expect(rig).toContain("rig-wind-card");
    expect(css).toMatch(/\.rig-setup-stack:has\(\.switch-rig-picker\) \.rig-wind-card \{\s*display: none;/);

    const saved = saveCurrentAsLoadout(
      DEFAULT_SAFE,
      { gunId: gun.id, loadId: load.id },
      { name: "Deer Rig", opticKind: "scoped", scopeId: "sc-001", scopeName: "Leupold VX-6HD Gen 2", sightHeightIn: 1.5, zeroYd: 100, turretUnit: "MOA", clickSize: 0.25, notes: "" },
    );
    if (!saved.ok) throw new Error(saved.reason);
    seed(saved.safe, { gunId: gun.id, loadId: load.id, activeLoadoutId: saved.loadout.id }, { appMode: "range" });
    const strip = render(createElement(RigStrip));
    expect(strip).toContain('<span class="loadout-chip-part">Deer Rig</span>');
    expect(strip).toContain("Leupold VX-6HD Gen 2");
    expect(css).toMatch(/\.loadout-chip\.strip \{[^}]*flex: 1 1 100%;/);

    expect(css).toMatch(/\.start-animal \{[^}]*gap: 8px;/);
    expect(css).toMatch(/\.start-animal > span:last-child \{\s*white-space: nowrap;/);
  });
});
