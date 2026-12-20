import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, SAFE_KEY, SESSION_KEY, SETTINGS_KEY, exportBackup, parseBackup, sanitizeSafe, sanitizeSettings, type SafeData } from "./storage";
import { GAME } from "./ballistics/catalog";
import { GamePanel, HuntingTodayPicker, gameSearchMatches } from "./panels";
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
function renderGame(initialSearch = "") {
  return renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(GamePanel as (p: { initialSearch?: string }) => React.ReactElement, { initialSearch }))));
}
function renderPicker() {
  return renderToStaticMarkup(createElement(FieldProvider, null, createElement(SheetProvider, null, createElement(HuntingTodayPicker))));
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
const pair = { gunId: "f-014", loadId: "a-029" };
const deer = GAME.find((g) => g.name === "Whitetail Deer")!;
const moose = GAME.find((g) => g.name === "Moose")!;
const cardNames = (html: string) => [...html.matchAll(/<(?:article|button)[^>]*class="species [^"]*"[^>]*><div class="species-top"><strong>([^<]+)<\/strong>/g)].map((m) => m[1]);
const quickNames = (html: string) => [...html.matchAll(/class="chip game-quick-pick-btn[^"]*"[^>]*>([^<]+)<\/button>/g)].map((m) => m[1]);

describe("Game tab: live Search game and no duplicate My Game list", () => {
  it("renders Search game at the top of the Game tab, above Hunting today", () => {
    seed({}, pair);
    const html = renderGame();
    expect(html).toContain('placeholder="e.g. deer, bear"');
    expect(html.indexOf("Search game")).toBeLessThan(html.indexOf("Hunting today"));
    expect(html.indexOf("Hunting today")).toBeLessThan(html.indexOf(">Region<"));
    expect(quickNames(html)).toEqual([]);
  });

  it('typing "deer" shows 1-tap pick buttons and filters the species cards', () => {
    seed({}, { ...pair, region: "North America" });
    const html = renderGame("deer");
    const picks = quickNames(html);
    expect(picks).toContain("Whitetail Deer");
    expect(picks).toContain("Mule Deer");
    expect(picks.every((n) => /deer/i.test(n))).toBe(true);
    expect(picks.every((n) => GAME.find((g) => g.name === n)!.region === "North America")).toBe(true);
    const cards = cardNames(html);
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.every((n) => /deer/i.test(n))).toBe(true);
    expect(cards).not.toContain("Moose");
    expect(html).toContain("Hunting today");
  });

  it("typing keeps today's animal pinned and filters Other ethical matches", () => {
    seed({}, { ...pair, region: "North America", targetGameId: moose.id });
    const html = renderGame("deer");
    expect(html).toContain("today-game-pinned");
    const summary = html.slice(html.indexOf("ethical-match-list"), html.indexOf("</ul>", html.indexOf("ethical-match-list")));
    if (html.includes("ethical-match-list")) expect([...summary.matchAll(/<li>([^<]+) · /g)].every((m) => /deer/i.test(m[1]))).toBe(true);
  });

  it("says when nothing matches in the region and offers Search all regions when other regions match", () => {
    const africa = GAME.find((g) => g.region.startsWith("Africa") && !GAME.some((n) => n.region === "North America" && n.name.toLowerCase().includes(g.name.toLowerCase())))!;
    seed({}, { ...pair, region: "North America" });
    const html = renderGame(africa.name);
    expect(text(html)).toContain('No game matches "' + africa.name + '" in North America.');
    expect(text(html)).toContain("Search all regions");
    const none = renderGame("zzzzqq");
    expect(text(none)).toContain('No game matches "zzzzqq" in North America.');
    expect(text(none)).not.toContain("Search all regions");
  });

  it("gameSearchMatches splits region and other-region hits", () => {
    const na = gameSearchMatches(GAME, "North America", "deer");
    expect(na.inRegion.every((g) => g.region === "North America")).toBe(true);
    expect(na.inRegion.length + na.otherRegions.length).toBe(GAME.filter((g) => /deer/i.test(g.name)).length);
    expect(gameSearchMatches(GAME, "All", "deer").otherRegions).toEqual([]);
  });

  it("no longer renders the My Game list or Choose My Game animals", () => {
    seed({ myGameIds: [deer.id] }, pair, { gameList: "mine" });
    const t = text(renderGame());
    expect(t).not.toContain("My Game list");
    expect(t).not.toContain("Choose My Game");
    expect(t).not.toContain("Full Game Library");
    expect(t).not.toContain("Select all game");
  });

  it("a saved My Game shortlist no longer hides animals on the Game tab or in Hunting today", () => {
    seed({ myGameIds: [deer.id] }, { ...pair, region: "North America" }, { gameList: "mine" });
    const cards = cardNames(renderGame());
    expect(cards).toContain("Moose");
    const picker = renderPicker();
    expect(picker).toContain("Moose");
    expect(picker).toContain("Whitetail Deer");
  });

  it("Hunting today lists only the chosen region plus today's animal from another region", () => {
    const africa = GAME.find((g) => g.region.startsWith("Africa"))!;
    seed({}, { ...pair, region: "North America" });
    let picker = renderPicker();
    expect(picker).toContain("Whitetail Deer");
    expect(picker).not.toContain('value="' + africa.id + '"');
    seed({}, { ...pair, region: "North America", targetGameId: africa.id });
    picker = renderPicker();
    expect(picker).toContain('<option value="' + africa.id + '" selected="">' + africa.name + "</option>");
  });

  it("legacy backups with myGameIds and gameList still parse cleanly", () => {
    const legacySafe = { ownedIds: [], myGameIds: [deer.id, moose.id] };
    const legacySettings = { ...DEFAULT_SETTINGS, gameList: "mine" };
    const backup = { kind: "field-dope", settings: legacySettings, safe: legacySafe, session: pair };
    const parsed = parseBackup(JSON.stringify(backup));
    expect(parsed).not.toBeNull();
    expect(parsed!.safe.myGameIds).toEqual([deer.id, moose.id]);
    expect(parsed!.settings.gameList).toBe("mine");
    expect(sanitizeSafe(legacySafe).myGameIds).toEqual([deer.id, moose.id]);
    expect(sanitizeSettings(legacySettings).gameList).toBe("mine");
    const round = parseBackup(JSON.stringify(exportBackup(parsed!.settings, parsed!.safe as SafeData, parsed!.session)));
    expect(round!.safe.myGameIds).toEqual([deer.id, moose.id]);
  });
});
