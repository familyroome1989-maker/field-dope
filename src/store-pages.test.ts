import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isNativeApp } from "./native";

function page(name: string): string {
  return readFileSync(new URL("../public/" + name, import.meta.url), "utf8");
}

// Private-word guard: patterns are stored encoded so the words themselves never appear in the source.
const dec = (b64: string) => Buffer.from(b64, "base64").toString();
const banned = [new RegExp(dec("ZXJpYw=="), "i"), new RegExp(dec("cm9vbWU=").replace(/\./g, "\\."), "i"), new RegExp(dec("d29ya2Jvb2s=").replace(/\./g, "\\."), "i"), new RegExp(dec("djEwLjE2").replace(/\./g, "\\."), "i"), new RegExp(dec("cHJvdG90eXBl").replace(/\./g, "\\."), "i"), new RegExp(dec("c2VyaWFs").replace(/\./g, "\\."), "i")];

describe("store pages", () => {
  it("keeps the privacy and support pages free of private notes", () => {
    const privacy = page("privacy.html");
    const support = page("support.html");
    expect(privacy).toMatch(/local storage on this device/);
    expect(privacy).toMatch(/no user accounts/);
    expect(privacy).toMatch(/does not use analytics/);
    expect(privacy).toMatch(/nothing is sold/);
    expect(privacy).toMatch(/Open-Meteo/);
    expect(privacy).toMatch(/0\.02/);
    expect(support).toMatch(/Std-Pressure Only/);
    expect(support).toMatch(/Privacy Policy|privacy policy/);
    for (const text of [privacy, support]) {
      for (const pattern of banned) expect(text).not.toMatch(pattern);
    }
    expect(isNativeApp()).toBe(false);
  });
});
