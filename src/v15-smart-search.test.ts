import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { GUNS, LOADS, compatibleLoads, filterGuns, filterLoads } from "./ballistics/catalog";
import { SCOPES, filterScopes, scopeSearchResults } from "./scopes";
import { queryTokens, searchScore, searchText, smartFilter } from "./search";
import { DEFAULT_SAFE, DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY } from "./storage";
import { FieldProvider } from "./model";
import { SheetProvider } from "./screens";
import { SetupPanel } from "./panels";
import { ScopePicker } from "./components/ScopePicker";

describe("smart search matching", () => {
  it("ignores punctuation and spacing", () => {
    expect(queryTokens("  .350  Leg ")).toEqual(["350", "leg"]);
    expect(searchText(["Leupold VX-5HD"]).compact).toBe("leupoldvx5hd");
    expect(searchText(["Leupold VX-5HD"]).loose).toBe("leupold vx 5hd");
  });

  it("scopes: elim, vx5, and burris 6 find the right scopes", () => {
    expect(filterScopes("All", "elim").map((s) => s.label)).toContain("Burris Eliminator 6 4-20x52");
    const vx5 = filterScopes("All", "vx5");
    expect(vx5.length).toBeGreaterThan(0);
    expect(vx5.every((s) => /VX-5HD/.test(s.label))).toBe(true);
    expect(filterScopes("All", "burris 6").map((s) => s.label)).toContain("Burris Eliminator 6 4-20x52");
  });

  it("firearms: 350 leg, 350 legend, 3006, and win 350 match without a leading dot", () => {
    const legend = GUNS.filter((g) => g.cal === ".350Leg").map((g) => g.id);
    expect(legend.length).toBeGreaterThan(0);
    for (const q of ["350 leg", "350 legend"]) {
      const ids = filterGuns(GUNS, "All", q).map((g) => g.id);
      for (const id of legend) expect(ids).toContain(id);
    }
    const o6 = filterGuns(GUNS, "All", "3006");
    expect(o6.length).toBeGreaterThan(0);
    expect(o6.every((g) => g.cal === ".30-06")).toBe(true);
    const win = filterGuns(GUNS, "All", "win 350");
    expect(win.map((g) => g.name)).toContain('Winchester XPR .350 Legend (22")');
  });

  it("ammo: eldx, 180 power, and 350 leg match", () => {
    const eldx = filterLoads(LOADS, "eldx");
    expect(eldx.length).toBeGreaterThan(0);
    expect(eldx.every((l) => /ELD-X/.test(l.name))).toBe(true);
    const power = filterLoads(LOADS, "180 power").map((l) => l.name);
    expect(power.some((n) => /180 Power-Point/.test(n))).toBe(true);
    expect(power.some((n) => /180 Power-Shok/.test(n))).toBe(true);
    const legend = LOADS.filter((l) => l.cal === ".350Leg").map((l) => l.id);
    const ids = filterLoads(LOADS, "350 leg").map((l) => l.id);
    expect(legend.length).toBeGreaterThan(0);
    for (const id of legend) expect(ids).toContain(id);
  });

  it("ranks word-start matches ahead of matches in the middle of a word", () => {
    const items = ["Remington Core", "Accucore", "Core-Lokt"];
    expect(smartFilter(items, "core", (s) => [s])).toEqual(["Core-Lokt", "Remington Core", "Accucore"]);
    expect(searchScore(searchText(["Accucore"]), "core")).toBe(1);
  });

  it("keeps maker filters and returns everything for an empty query", () => {
    expect(filterGuns(GUNS, "Remington", "700").every((g) => g.maker === "Remington")).toBe(true);
    expect(filterGuns(GUNS, "All", "").length).toBe(GUNS.length);
    expect(filterScopes("Leupold", "").every((s) => s.maker === "Leupold")).toBe(true);
    expect(filterScopes("All", "").length).toBe(SCOPES.length);
  });

  it("scope brand filter falls back to all brands when it hides every match", () => {
    const other = SCOPES.find((s) => s.maker !== "Burris")!.maker;
    const r = scopeSearchResults(other, "elim");
    expect(r.fellBack).toBe(true);
    expect(r.matches.map((s) => s.label)).toContain("Burris Eliminator 6 4-20x52");
    const same = scopeSearchResults("Burris", "elim");
    expect(same.fellBack).toBe(false);
    expect(scopeSearchResults(other, "").fellBack).toBe(false);
  });
});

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
  data.set(SESSION_KEY, JSON.stringify({ temp: "59", alt: "0", pressure: "29.92", wind: "10", tab: "setup", ...session }));
}
function renderSetup() {
  return renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(SetupPanel))));
}
function renderScopes(props: { initialQuery?: string; locked?: boolean }) {
  return renderToStaticMarkup(
    createElement(ScopePicker, { opticKind: "scoped", scopeId: "", scopeName: "", preferredAdjUnit: "MOA", onChange: () => {}, ...props }),
  );
}
const buttons = (html: string) => [...html.matchAll(/class="search-suggestion"[^>]*>([^<]*)</g)].map((m) => m[1]);

describe("live search suggestions", () => {
  it("firearm suggestions appear at 2+ characters and hide when empty, short, or locked", () => {
    seed({ gunId: "f-001", gunSearch: "350 leg" });
    const html = renderSetup();
    expect(html).toContain('aria-label="Firearm suggestions"');
    expect(buttons(html).some((b) => b.includes(".350 Legend"))).toBe(true);
    seed({ gunId: "f-001", gunSearch: "" });
    expect(renderSetup()).not.toContain("search-suggestions");
    seed({ gunId: "f-001", gunSearch: "3" });
    expect(renderSetup()).not.toContain("search-suggestions");
    seed({ gunId: "f-001", gunSearch: "350 leg" }, { lockFirearm: true });
    expect(renderSetup()).not.toContain("search-suggestions");
  });

  it("firearm suggestions work on Rig > Firearm even if legacy firearmList was safe", () => {
    seed({ gunId: "f-001", gunSearch: "350 leg" }, { firearmList: "safe" });
    expect(renderSetup()).toContain('aria-label="Firearm suggestions"');
  });

  it("shows at most 8 suggestions plus a count hint", () => {
    seed({ gunId: "f-001", gunSearch: "winchester" });
    const html = renderSetup();
    const total = filterGuns(GUNS, "All", "winchester").length;
    expect(total).toBeGreaterThan(8);
    expect(buttons(html).length).toBe(8);
    expect(html).toContain((total - 8) + " more firearms match");
  });

  it("ammo suggestions appear for a selected firearm and never show safety-blocked loads", () => {
    const gun = GUNS.find((g) => g.id === "f-007")!;
    expect(gun.std).toBe(true);
    const ok = compatibleLoads(gun);
    expect(ok.some((l) => l.id === "a-018")).toBe(false);
    seed({ gunId: gun.id, loadSearch: "sst" });
    const sst = renderSetup();
    expect(buttons(sst).some((b) => b.includes("Hornady 165 SST"))).toBe(false);
    seed({ gunId: gun.id, loadSearch: "30 06" });
    const all = renderSetup();
    expect(all).toContain('aria-label="Ammo suggestions"');
    const shown = buttons(all);
    expect(shown.length).toBeGreaterThan(0);
    for (const b of shown) expect(ok.some((l) => b.startsWith(l.name))).toBe(true);
  });

  it("ammo suggestions hide when no firearm is selected", () => {
    seed({ gunId: "", loadSearch: "eldx" });
    expect(renderSetup()).not.toContain('aria-label="Ammo suggestions"');
  });

  it("scope suggestions appear at 2+ characters and hide when empty or locked", () => {
    const html = renderScopes({ initialQuery: "elim" });
    expect(html).toContain('aria-label="Scope suggestions"');
    expect(buttons(html).some((b) => b.includes("Burris Eliminator 6 4-20x52"))).toBe(true);
    expect(renderScopes({})).not.toContain("search-suggestions");
    expect(renderScopes({ initialQuery: "e" })).not.toContain("search-suggestions");
    expect(renderScopes({ initialQuery: "elim", locked: true })).not.toContain("search-suggestions");
  });
});
