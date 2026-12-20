import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY } from "./storage";
import { GUNS, compatibleLoads } from "./ballistics/catalog";
import { FieldProvider } from "./model";
import { RigPanel, SheetProvider } from "./screens";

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
function seed(session: object, settings: object = {}) {
  stub();
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", ...settings }));
  data.set(SAFE_KEY, JSON.stringify(DEFAULT_SAFE));
  data.set(SESSION_KEY, JSON.stringify({ tab: "rig", rigView: "sight", ...session }));
}
const render = () =>
  renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(RigPanel))));

const gun = GUNS.find((g) => g.id === "f-014")!;
const load = compatibleLoads(gun).find((l) => l.hunt)!;

describe("v1.5 Sight-in tab order", () => {
  for (const appMode of ["range"]) {
    it(`lists Bore-sighting, then Sight-in, then True your speed (${appMode})`, () => {
      seed({ gunId: gun.id, loadId: load.id }, { appMode });
      const html = render();
      const bore = html.indexOf('id="bore-heading"');
      const sight = html.indexOf('id="sight-heading"');
      const truing = html.indexOf('id="truing-heading"');
      expect(bore).toBeGreaterThan(-1);
      expect(sight).toBeGreaterThan(bore);
      expect(truing).toBeGreaterThan(sight);
    });
  }

  it("does not show Bore-sighting, Sight-in, or True your speed in Hunting mode", () => {
    seed({ gunId: gun.id, loadId: load.id }, { appMode: "hunting" });
    const html = render();
    expect(html).not.toContain('id="bore-heading"');
    expect(html).not.toContain('id="sight-heading"');
    expect(html).not.toContain('id="truing-heading"');
  });

  it("keeps Bore-sighting collapsed by default with a short hint, and shows the assistant inside it", () => {
    seed({ gunId: gun.id, loadId: load.id }, { appMode: "range" });
    const html = render();
    const m = html.match(/<details class="card safe-secondary bore-card"[^>]*>/);
    expect(m).not.toBeNull();
    expect(m![0]).not.toMatch(/\sopen(=|\s|>)/);
    expect(html).toContain("New scope or first time on paper");
    const start = html.indexOf(m![0]);
    const end = html.indexOf("</details>", start);
    expect(html.indexOf("Bore-sighting assistant")).toBeGreaterThan(start);
    expect(html.indexOf("Bore-sighting assistant")).toBeLessThan(end);
  });

});
