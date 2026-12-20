import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("v1.2 polish: launch screen", () => {
  const dir = "ios/App/App/Assets.xcassets/Splash.imageset/";
  it("has a light splash and a dark splash, picked by the phone appearance", () => {
    const c = JSON.parse(readFileSync(dir + "Contents.json", "utf8"));
    const dark = c.images.filter((i: { appearances?: { value: string }[] }) => i.appearances?.some((a) => a.value === "dark"));
    const light = c.images.filter((i: { appearances?: unknown }) => !i.appearances);
    expect(dark.map((i: { scale: string }) => i.scale).sort()).toEqual(["1x", "2x", "3x"]);
    expect(light.map((i: { scale: string }) => i.scale).sort()).toEqual(["1x", "2x", "3x"]);
    for (const i of [...dark, ...light]) {
      const png = readFileSync(dir + i.filename);
      expect(png.readUInt32BE(16)).toBe(2732);
      expect(png.readUInt32BE(20)).toBe(2732);
    }
  });

  it("uses the v1.2 background colours behind the splash", () => {
    const sb = readFileSync("ios/App/App/Base.lproj/LaunchScreen.storyboard", "utf8");
    expect(sb).toContain('name="LaunchBackground"');
    // Light #f2efe5 and dark #0d100e.
    expect(sb).toContain('red="0.949020" green="0.937255" blue="0.898039"');
    expect(sb).toContain('red="0.050980" green="0.062745" blue="0.054902"');
    expect(sb).not.toContain("0.117647");
  });
});

describe("v1.2 polish: Red-night controls", () => {
  const css = readFileSync("src/styles.css", "utf8");
  it("draws checkboxes, radios, and dropdown arrows in the Red-night palette", () => {
    expect(css).toContain('[data-theme="dawn"] input[type="checkbox"]');
    expect(css).toContain('[data-theme="dawn"] select {');
    expect(css).toContain("stroke='%23ff3b3b'");
  });
});

describe("v1.2 polish: Card table comes first", () => {
  it("puts the options row above the table so long tables don't bury it, and the options in a closed panel", () => {
    const src = readFileSync("src/panels.tsx", "utf8");
    const a = src.indexOf("export function TableTool() {");
    const b = src.indexOf("export function CompareTool(");
    const t = src.slice(a, b);
    const table = t.indexOf('className="table-scroll compact-table"');
    const bar = t.indexOf('className="table-bar"');
    const opts = t.indexOf('id="table-options"');
    expect(table).toBeGreaterThan(0);
    expect(bar).toBeLessThan(table);
    expect(opts).toBeGreaterThan(bar);
    expect(t).toContain("const [opts, setOpts] = useState(false);");
    expect(t).toContain("{opts ? (");
    // Every option is still there.
    for (const s of ["Table out to (", "Table step", "Print / Save PDF", "Export CSV", "<BasisToggle />"]) expect(t).toContain(s);
  });
});
