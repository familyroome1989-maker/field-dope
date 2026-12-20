import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, hasSafeBackupData, type SafeData } from "./storage";
import { GAME, GUNS } from "./ballistics/catalog";
import { GamePanel, SafePanel } from "./panels";
import { scrollViewsToTop } from "./App";
import { FieldProvider } from "./model";
import { SheetProvider } from "./screens";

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
  data.set(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, startup: "last", appMode: "hunting", ...settings }));
  data.set(SAFE_KEY, JSON.stringify(safe));
  data.set(SESSION_KEY, JSON.stringify({ temp: "59", alt: "0", pressure: "29.92", wind: "10", ...session }));
}
const render = (el: React.ReactElement) => renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, el)));

describe("My Safe: Export backup only when there is something saved", () => {
  it("hasSafeBackupData is false for an empty safe and true once anything is saved", () => {
    expect(hasSafeBackupData({ ...DEFAULT_SAFE })).toBe(false);
    expect(hasSafeBackupData({ ...DEFAULT_SAFE, caliber: "30-06" })).toBe(false);
    expect(hasSafeBackupData({ ...DEFAULT_SAFE, notes: { g1: { zeroYd: "", sightHeightIn: "", customMv: "", clickValue: "", turretUnit: "", notes: "" } } })).toBe(false);
    expect(hasSafeBackupData({ ...DEFAULT_SAFE, ownedIds: [GUNS[0].id] })).toBe(true);
    expect(hasSafeBackupData({ ...DEFAULT_SAFE, loadouts: [{ id: "r1" } as never] })).toBe(true);
    expect(hasSafeBackupData({ ...DEFAULT_SAFE, customGuns: [{ id: "c1" } as never] })).toBe(true);
    expect(hasSafeBackupData({ ...DEFAULT_SAFE, customLoads: [{ id: "cl1" } as never] })).toBe(true);
    expect(hasSafeBackupData({ ...DEFAULT_SAFE, notes: { g1: { zeroYd: "100", sightHeightIn: "", customMv: "", clickValue: "", turretUnit: "", notes: "" } } } as SafeData)).toBe(true);
    expect(hasSafeBackupData({ ...DEFAULT_SAFE, loadData: { g1: { l1: { chronoMv: "2700" } } } })).toBe(true);
  });

  it("an empty safe shows Import backup but not Export backup", () => {
    seed({}, { tab: "rig", rigView: "safe" });
    const html = render(createElement(SafePanel));
    expect(html).toContain("Import backup");
    expect(html).not.toContain("Export backup");
  });

  it("a safe with an owned firearm shows both Export backup and Import backup", () => {
    seed({ ownedIds: [GUNS[0].id] }, { tab: "rig", rigView: "safe" });
    const html = render(createElement(SafePanel));
    expect(html).toContain("Export backup");
    expect(html).toContain("Import backup");
  });
});

describe("Scroll to top when switching tabs, Rig views, or Range | Hunting mode", () => {
  it("resets the scroll containers and the window, and is safe without a DOM", () => {
    const a = { scrollTop: 420 };
    const b = { scrollTop: 90 };
    let called = 0;
    const g = globalThis as Record<string, unknown>;
    const prevDoc = g.document;
    const prevWin = g.window;
    try {
      g.document = { querySelectorAll: () => [a, b] };
      g.window = { scrollTo: () => void called++ };
      scrollViewsToTop();
      expect(a.scrollTop).toBe(0);
      expect(b.scrollTop).toBe(0);
      expect(called).toBe(1);
      delete g.document;
      delete g.window;
      expect(() => scrollViewsToTop()).not.toThrow();
    } finally {
      if (prevDoc === undefined) delete g.document; else g.document = prevDoc;
      if (prevWin === undefined) delete g.window; else g.window = prevWin;
    }
  });

  it("the app shell re-runs the reset when the tab, Rig view, or mode changes", () => {
    const src = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
    expect(src).toContain("useEffect(() => {");
    expect(src).toContain("scrollViewsToTop();");
    expect(src).toContain("}, [tab, rigView, appMode]);");
  });
});

describe("Game tab: other game collapses once today's animal is picked", () => {
  const deer = GAME.find((g) => g.name === "Whitetail Deer")!;
  const pair = { gunId: "f-014", loadId: "a-029" };
  const renderGame = (initialSearch = "") =>
    renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(GamePanel as (p: { initialSearch?: string }) => React.ReactElement, { initialSearch }))));
  const cardNames = (html: string) => [...html.matchAll(/<(?:article|button)[^>]*class="species [^"]*"[^>]*><div class="species-top"><strong>([^<]+)<\/strong>/g)].map((m) => m[1]);

  it("with today's animal picked and no search, the other game sits in a collapsed + section", () => {
    seed({}, { ...pair, region: "North America", targetGameId: deer.id });
    const html = renderGame();
    expect(html).toContain("today-game-pinned");
    expect(html).toMatch(/<details class="safe-secondary browse-other-game">/);
    expect(html).not.toMatch(/<details class="safe-secondary browse-other-game" open/);
    expect(html).toMatch(/Browse other game in North America \(\d+\)/);
    const details = html.slice(html.indexOf("browse-other-game"));
    expect(cardNames(details).length).toBeGreaterThan(0);
    expect(cardNames(details)).not.toContain("Whitetail Deer");
    const count = Number(details.match(/Browse other game in North America \((\d+)\)/)![1]);
    expect(count).toBe(cardNames(details).length);
  });

  it("with today's animal picked while searching, the list is open (not collapsed)", () => {
    seed({}, { ...pair, region: "North America", targetGameId: deer.id });
    const html = renderGame("elk");
    expect(html).not.toContain("browse-other-game");
    expect(html).not.toContain("Browse other game");
    expect(cardNames(html).some((n) => /elk/i.test(n))).toBe(true);
  });

  it("with no animal picked, the species list is open", () => {
    seed({}, { ...pair, region: "North America" });
    const html = renderGame();
    expect(html).not.toContain("browse-other-game");
    expect(html).not.toContain("<details");
    expect(cardNames(html).length).toBeGreaterThan(1);
  });
});
