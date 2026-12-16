import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY } from "./storage";
import { FieldProvider } from "./model";
import { CardPanel, GameScreen, HoldPanel, SheetProvider } from "./screens";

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

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const customModern = {
  customGuns: [{ id: "cg-new", maker: "New", model: "Bolt", cal: ".30-06", std: false }],
  customLoads: [{ id: "cl-hot", name: "Hot handload", cal: ".30-06", wt: 165, bc: 0.45, drag: "G1", mv: 2700, hp: true }],
};
const blockedStd = { ownedIds: [], loadData: { "f-007": { "a-017": { chronoMv: "4200" } } } };

describe("disclaimer pending: DOPE withheld is explained", () => {
  it("Hold and Card show the disclaimer notice and a card saying DOPE is withheld, with no numbers", () => {
    for (const panel of [HoldPanel, CardPanel]) {
      seed(customModern, { gunId: "cg-new", loadId: "cl-hot", tab: "hold" });
      const html = render(panel);
      expect(html).toContain("CAUTION: HIGH-PRESSURE LOAD");
      expect(html).toContain("I accept for this firearm");
      expect(html).toContain("Confirm to see DOPE");
      expect(html).toContain("DOPE is withheld until the high-pressure rating is confirmed in the notice above.");
      expect(html.indexOf("HIGH-PRESSURE LOAD")).toBeLessThan(html.indexOf("Confirm to see DOPE"));
      expect(html).not.toContain("hold-num");
      expect(html).not.toContain("<table");
    }
  });

  it("shows DOPE once the disclaimer is accepted for that firearm", () => {
    seed({ ...customModern, hpAccepted: ["cg-new"] }, { gunId: "cg-new", loadId: "cl-hot", tab: "hold" });
    const html = render(HoldPanel);
    expect(html).not.toContain("Confirm to see DOPE");
    expect(html).toContain("hold-num");
  });

  it("both switch-load buttons go to Rig > Firearm and clear the load", () => {
    const panels = readFileSync("src/panels.tsx", "utf8");
    expect(panels).toContain('onClick={() => field.setSession({ tab: "rig", rigView: "setup", loadId: "" })}>Pick another load</button>');
    const screens = readFileSync("src/screens.tsx", "utf8");
    const card = screens.slice(screens.indexOf("function DisclaimerPending()"), screens.indexOf("function PickPrompt("));
    expect(card).toContain('field.setSession({ tab: "rig", rigView: "setup", loadId: "" })');
  });
});

describe("Game tab withholds ratings like Hold and Card", () => {
  it("blocked pair: No solution, no game list, no misleading conditions prompt", () => {
    seed(blockedStd, { gunId: "f-007", loadId: "a-017", tab: "game" });
    const html = render(GameScreen);
    expect(html).toContain("BLOCKED");
    expect(html).toContain("No solution");
    expect(text(html)).not.toContain("Full Game Library");
    expect(text(html)).not.toContain("Choose My Game");
    expect(text(html)).not.toContain("Set wind and conditions");
  });

  it("disclaimer pending: the withheld card, no game list", () => {
    seed(customModern, { gunId: "cg-new", loadId: "cl-hot", tab: "game" });
    const html = render(GameScreen);
    expect(html).toContain("Confirm to see DOPE");
    expect(text(html)).not.toContain("Choose My Game");
  });

  it("allowed pair still shows the game list", () => {
    seed({}, { gunId: "f-014", loadId: "a-029", tab: "game" });
    const html = render(GameScreen);
    expect(text(html)).toContain("Full Game Library");
    expect(html).not.toContain("No solution");
  });
});

describe("v1.2 names in user-facing copy", () => {
  it("has no old tab names (Inputs, Settings tab) in app or support text", () => {
    for (const f of ["src/panels.tsx", "src/screens.tsx", "src/App.tsx", "public/support.html", "public/privacy.html"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/\b(on|in) Inputs\b|Inputs tab|in Settings\b(?! Choice)|\(Settings\)|DOPE tab\b|Safe tab\b|Locked in Settings/);
    }
    expect(readFileSync("public/support.html", "utf8")).toContain("Rig &gt; Firearm");
  });
});

describe("Card table step label", () => {
  it("shows the row spacing in the displayed unit", () => {
    seed({}, { gunId: "f-014", loadId: "a-029", tab: "card", tool: "table", tableStep: "25", maxRange: "300" }, { distUnit: "m" });
    const m = text(render(CardPanel));
    expect(m).toContain("every 23 m");
    expect(m).not.toContain("every 25 m");
    seed({}, { gunId: "f-014", loadId: "a-029", tab: "card", tool: "table", tableStep: "25", maxRange: "300" });
    expect(text(render(CardPanel))).toContain("every 25 yd");
  });
});

describe("status bar at cold start", () => {
  it("does not force white status-bar text before the theme is applied", () => {
    const cfg = readFileSync("capacitor.config.ts", "utf8");
    expect(cfg).toContain('style: "DEFAULT"');
    expect(cfg).not.toContain('style: "DARK"');
  });
});
