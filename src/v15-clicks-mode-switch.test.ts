import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, type SafeData } from "./storage";
import { FieldProvider } from "./model";
import { App } from "./App";
import { CardPanel, RigPanel, SheetProvider } from "./screens";
import { PocketCard } from "./panels";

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
  data.set(SESSION_KEY, JSON.stringify({ tab: "card", tool: "table", rigView: "setup", ...session }));
}
const render = (node: Parameters<typeof createElement>[0]) =>
  renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(node))));

const RIFLE_350 = { gunId: "f-014", loadId: "a-029" };
const src = (f: string) => readFileSync(new URL("./" + f, import.meta.url), "utf8");

/** Cell texts of the Clicks column for every row of the table whose header contains <th>Clicks</th>. */
function clicksColumns(html: string): string[][] {
  const out: string[][] = [];
  for (const table of html.match(/<table[\s\S]*?<\/table>/g) ?? []) {
    const heads = [...(table.match(/<thead>[\s\S]*?<\/thead>/)?.[0] ?? "").matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => m[1]);
    const idx = heads.findIndex((h) => h === "Clicks");
    if (idx < 0) continue;
    const body = table.match(/<tbody>[\s\S]*?<\/tbody>/)?.[0] ?? "";
    const col: string[] = [];
    for (const tr of body.match(/<tr[\s\S]*?<\/tr>/g) ?? []) {
      const cells = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
      if (cells[idx] != null) col.push(cells[idx]);
    }
    out.push(col);
  }
  return out;
}

describe("whole-number Clicks", () => {
  it("shows whole clicks in the compact and all-columns DOPE Card tables, never -0", () => {
    seed({}, { ...RIFLE_350, tableRange: "300" });
    const cols = clicksColumns(render(CardPanel));
    expect(cols.length).toBe(2);
    for (const col of cols) {
      expect(col.length).toBeGreaterThan(3);
      for (const c of col) expect(c).toMatch(/^-?\d+$/);
      expect(col).not.toContain("-0");
    }
    // MOA holds keep their decimals.
    expect(render(CardPanel)).toMatch(/class="num-elev">-?\d+\.\d\d</);
  });

  it("shows whole clicks on the Pocket Card", () => {
    seed({}, { ...RIFLE_350, tableRange: "300" });
    const cols = clicksColumns(render(PocketCard));
    expect(cols.length).toBe(1);
    for (const c of cols[0]) expect(c).toMatch(/^-?\d+$/);
    expect(cols[0]).not.toContain("-0");
  });

  it("shows whole sight-in clicks", () => {
    seed({}, { ...RIFLE_350, rigView: "sight", tab: "rig", sightRange: "100", sightLow: "3", sightRight: "2", sightVert: "low", sightHoriz: "right" });
    const html = render(RigPanel);
    const vals = [...html.matchAll(/<article><p>([^<]*)<\/p><h3>Dial /g)].map((m) => m[1]);
    expect(vals.length).toBe(2);
    for (const v of vals) expect(v).toMatch(/^\d+$/);
  });

  it("exports whole clicks in the CSV and rounds every clicks display", () => {
    const csv = src("exporting.ts");
    expect(csv).toContain("String(Math.round(turretClicks(elevTurret, gun.click)) || 0)");
    expect(csv).not.toContain("turretClicks(elevTurret, gun.click).toFixed(1)");
    expect(src("panels.tsx")).not.toMatch(/turretClicks\([^)]*\), 1\)/);
    expect(src("panels.tsx")).not.toMatch(/fmt\((up|side)\.clicks, 1\)/);
    expect(String(Math.round(-0.3) || 0)).toBe("0");
  });
});

describe("top-bar Range | Hunting switch", () => {
  it("renders the mode toggle in the header with the current mode pressed", () => {
    seed({}, { ...RIFLE_350, tab: "hold" }, { appMode: "hunting" });
    const html = render(App);
    const header = html.slice(html.indexOf('<header class="top">'), html.indexOf("</header>"));
    expect(header).toContain('class="mode-toggle" role="group" aria-label="App mode"');
    expect(header).toMatch(/aria-pressed="false"[^>]*>Range</);
    expect(header).toMatch(/aria-pressed="true"[^>]*>Hunting</);
    expect(header).not.toContain("top-title");
  });

  it("uses one smart switch for the top bar and the Mode control in More", () => {
    expect(src("App.tsx")).toContain("onClick={() => field.switchAppMode(mode)}");
    expect(src("panels.tsx")).toContain("onChange={(appMode) => field.switchAppMode(appMode)}");
    const model = src("model.tsx");
    const fn = model.slice(model.indexOf("switchAppMode: (mode) =>"), model.indexOf("setHuntingWizardStep,", model.indexOf("switchAppMode: (mode) =>")));
    expect(fn).toContain("if (mode === settings.appMode) return;");
    expect(fn).toMatch(/if \(hasRig\) \{\s*\/\/[^\n]*\n\s*setSessionState\(\(prev\) => \(\{ \.\.\.prev, tab: "game" \}\)\);/);
    expect(fn).toContain('setStartPromptInitialStep("region");');
    expect(fn).toContain('hasRig ? { ...prev, tab: "hold" } : { ...prev, tab: "rig", rigView: "setup" }');
  });
});
