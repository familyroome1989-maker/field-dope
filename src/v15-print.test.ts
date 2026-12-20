import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LETTER_H, boreTargetPdf, pocketCardPdf, readPocketCard, textWidth, winAnsi, wrapText } from "./printPdf";
import { printPdfDocument, type PrintDeps } from "./printing";

const latin1 = (b: Uint8Array) => Array.from(b, (x) => String.fromCharCode(x)).join("");

/** Checks the xref offsets point at "N 0 obj". */
function xrefValid(pdf: string): boolean {
  const m = /startxref\n(\d+)\n/.exec(pdf);
  if (!m || !pdf.startsWith("%PDF-1.4")) return false;
  const xref = pdf.slice(Number(m[1]));
  const entries = [...xref.matchAll(/^(\d{10}) 00000 n $/gm)].map((e) => Number(e[1]));
  return entries.length > 0 && entries.every((off, i) => pdf.startsWith(i + 1 + " 0 obj", off));
}

describe("Print / Save PDF documents", () => {
  it("builds a valid 1:1 bore-sight target PDF with the marks the true offset apart", () => {
    const pdf = latin1(boreTargetPdf({ summary: "Test rifle \u00b7 sight height 1.50 in \u00b7 bore-sight distance 15 ft \u00b7 planned zero 100 yd", offsetIn: 1.5, below: false, offText: "1.50 in", cm: false }));
    expect(xrefValid(pdf)).toBe(true);
    expect(pdf).toContain("/MediaBox [0 0 612 792]");
    expect(pdf).toContain("(Bore-sight target \\(1:1\\))");
    expect(pdf).toContain("\\267"); // middle dot encoded as WinAnsi
    // Horizontal mark lines are 3 in (216 pt) long, starting 1.5 in from the 0.4 in margin.
    const horiz = [...pdf.matchAll(/^(?:\[4 3\] 0 d )?1.5 w ([\d.]+) ([\d.]+) m ([\d.]+) \2 l S(?: \[\] 0 d)?$/gm)].map((m) => ({ x1: Number(m[1]), y: Number(m[2]), x2: Number(m[3]) }));
    expect(horiz.length).toBe(2);
    for (const h of horiz) {
      expect(h.x1).toBeCloseTo(0.4 * 72 + 1.5 * 72, 3);
      expect(h.x2 - h.x1).toBeCloseTo(3 * 72, 3);
    }
    expect(Math.abs(horiz[0].y - horiz[1].y)).toBeCloseTo(1.5 * 72, 3);
    // Reference bar is exactly 1.00 inch wide.
    const bar = /0 g ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re f/.exec(pdf);
    expect(bar).not.toBeNull();
    expect(Number(bar![3])).toBeCloseTo(72, 3);
    expect(pdf).toContain("1.00 inch reference bar");
  });

  it("uses a 2.5 cm reference bar for metric and swaps labels when the crosshair goes below", () => {
    const pdf = latin1(boreTargetPdf({ summary: "Rifle", offsetIn: -2, below: true, offText: "5.1 cm", cm: true }));
    const bar = /0 g ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re f/.exec(pdf);
    expect(Number(bar![3])).toBeCloseTo((2.5 / 2.54) * 72, 2);
    expect(pdf).toContain("2.5 cm reference bar");
    expect(pdf).toContain("(CROSSHAIR)");
    expect(pdf).toContain("below");
    expect(xrefValid(pdf)).toBe(true);
  });

  it("keeps a large offset on one Letter page", () => {
    const pdf = latin1(boreTargetPdf({ summary: "Rifle", offsetIn: 6, below: false, offText: "6.00 in", cm: false }));
    const bar = /0 g ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re f/.exec(pdf);
    expect(Number(bar![2])).toBeGreaterThan(0);
    expect(LETTER_H).toBe(792);
  });

  it("builds the DOPE pocket card PDF and adds pages for long tables", () => {
    const rows = Array.from({ length: 90 }, (_, i) => [String(i * 25), "2500", "1.25", "5.0", "0.4", "0.31"]);
    const pdf = latin1(pocketCardPdf({ title: "Field DOPE", paragraphs: ["Rifle \u00b7 Load", "Zero 100 yd"], headers: ["yd", "fps", "MOA", "Clicks", "Drift in", "TOF s"], rows, legend: "Drop and drift in inches." }));
    expect(xrefValid(pdf)).toBe(true);
    expect((pdf.match(/\/Type \/Page\b/g) || []).length).toBeGreaterThan(1);
    expect(pdf).toContain("(Field DOPE)");
    expect(pdf).toContain("(CLICKS)");
    const short = latin1(pocketCardPdf({ title: "Field DOPE", paragraphs: [], headers: ["yd"], rows: [["100"]], legend: "" }));
    expect((short.match(/\/Type \/Page\b/g) || []).length).toBe(1);
  });

  it("reads the pocket card content and escapes PDF string characters", () => {
    expect(readPocketCard(null)).toBeNull();
    expect(winAnsi("a \u00b7 b (c) \\ d \u4e2d")).toBe("a \u00b7 b (c) \\ d ?");
    const pdf = latin1(pocketCardPdf({ title: "A (B) \\ C", paragraphs: [], headers: [], rows: [], legend: "" }));
    expect(pdf).toContain("(A \\(B\\) \\\\ C)");
    expect(textWidth("100", 10)).toBeGreaterThan(textWidth("10", 10));
    expect(wrapText("one two three four five", 30, 10).length).toBeGreaterThan(1);
  });
});

describe("Print / Save PDF platform dispatch", () => {
  function deps(native: boolean, nativeOk: boolean, share: "shared" | "cancelled" | "failed" = "shared") {
    const calls: string[] = [];
    const d: PrintDeps = {
      native: () => native,
      nativePrint: async (data) => {
        calls.push("native:" + atob(data).slice(0, 5));
        if (!nativeOk) throw new Error("not implemented");
      },
      sharePdf: async () => {
        calls.push("share");
        return share;
      },
      browserPrint: () => calls.push("browser"),
    };
    return { d, calls };
  }
  const pdf = boreTargetPdf({ summary: "Rifle", offsetIn: 1, below: false, offText: "1.00 in", cm: false });

  it("uses the browser print dialog on desktop / web", async () => {
    const { d, calls } = deps(false, true);
    expect(await printPdfDocument(pdf, "a.pdf", "A", undefined, d)).toBe("browser");
    expect(calls).toEqual(["browser"]);
  });

  it("opens the native iOS print sheet with the PDF in the iPhone app", async () => {
    const { d, calls } = deps(true, true);
    expect(await printPdfDocument(pdf, "a.pdf", "A", undefined, d)).toBe("printed");
    expect(calls).toEqual(["native:%PDF-"]);
  });

  it("falls back to the iOS share sheet with the PDF when the native printer is missing", async () => {
    const { d, calls } = deps(true, false);
    expect(await printPdfDocument(pdf, "a.pdf", "A", undefined, d)).toBe("shared");
    expect(calls).toEqual(["native:%PDF-", "share"]);
  });

  it("ships the native Printer plugin, registered in the bridge view controller", () => {
    const vc = readFileSync("ios/App/App/FieldDOPEViewController.swift", "utf8");
    expect(vc).toContain("public class PrinterPlugin: CAPPlugin, CAPBridgedPlugin");
    expect(vc).toContain('public let jsName = "Printer"');
    expect(vc).toContain("UIPrintInteractionController.shared");
    expect(vc).toContain("bridge?.registerPluginInstance(PrinterPlugin())");
    expect(readFileSync("ios/App/App.xcodeproj/project.pbxproj", "utf8").match(/FieldDOPEViewController\.swift in Sources/g)?.length).toBe(2);
    const panels = readFileSync("src/panels.tsx", "utf8");
    expect(panels).toContain("boreTargetPdf({ summary, offsetIn: res.offsetIn, below, offText, cm })");
    expect(panels).toContain('readPocketCard(document.getElementById("pocket-card"))');
  });
});
