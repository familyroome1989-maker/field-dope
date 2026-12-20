/**
 * Tiny vector PDF writer for the Print / Save PDF buttons.
 *
 * On iPhone the app runs in a Capacitor WKWebView, where window.print() does nothing. Instead the app
 * builds a self-contained PDF here (exact physical sizes, in points: 72 pt = 1 in) and hands it to the
 * native iOS print sheet, or to the share sheet as a fallback. Desktop browsers keep window.print().
 */

export const PT_PER_IN = 72;
export const LETTER_W = 612;
export const LETTER_H = 792;

type FontName = "Helvetica" | "Helvetica-Bold";

// Adobe Helvetica / Helvetica-Bold character widths (1/1000 em) for ASCII 32..126.
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const HELVETICA_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

/** Unicode characters the app uses that exist in WinAnsiEncoding, mapped to their byte. */
const WIN_ANSI: Record<string, number> = {
  "\u00b7": 0xb7, // middle dot
  "\u2022": 0x95, // bullet
  "\u00b0": 0xb0, // degree
  "\u2013": 0x96, // en dash
  "\u2014": 0x97, // em dash
  "\u2018": 0x91,
  "\u2019": 0x92,
  "\u201c": 0x93,
  "\u201d": 0x94,
  "\u00d7": 0x78, // multiplication sign -> x
  "\u2248": 0x7e, // almost equal -> ~
  "\u00a0": 0x20,
};

/** Text as WinAnsi bytes (one char per byte). Unknown characters become "?". */
export function winAnsi(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFC")) {
    const code = ch.charCodeAt(0);
    if (code >= 32 && code <= 126) out += ch;
    else if (code >= 160 && code <= 255) out += ch;
    else if (WIN_ANSI[ch] != null) out += String.fromCharCode(WIN_ANSI[ch]);
    else if (code === 10 || code === 9) out += " ";
    else out += "?";
  }
  return out;
}

function escapePdfString(bytes: string): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes.charCodeAt(i);
    const ch = bytes[i];
    if (ch === "(" || ch === ")" || ch === "\\") out += "\\" + ch;
    else if (c < 32 || c > 126) out += "\\" + c.toString(8).padStart(3, "0");
    else out += ch;
  }
  return out;
}

export function textWidth(text: string, size: number, bold = false): number {
  const table = bold ? HELVETICA_BOLD : HELVETICA;
  const bytes = winAnsi(text);
  let w = 0;
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes.charCodeAt(i);
    if (c >= 32 && c <= 126) w += table[c - 32];
    else if (c === 0xb7) w += 278;
    else w += 556;
  }
  return (w * size) / 1000;
}

/** Word-wraps text to a maximum width in points. */
export function wrapText(text: string, maxWidth: number, size: number, bold = false): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? line + " " + word : word;
    if (line && textWidth(next, size, bold) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

const n = (v: number) => (Math.round(v * 1000) / 1000).toString();

export type PdfPage = {
  width: number;
  height: number;
  ops: string[];
};

export class PdfDoc {
  pages: PdfPage[] = [];

  addPage(width = LETTER_W, height = LETTER_H): PdfPage {
    const page = { width, height, ops: [] as string[] };
    this.pages.push(page);
    return page;
  }

  /** Draws text with its baseline at (x, y). align positions the text relative to x. */
  text(page: PdfPage, text: string, x: number, y: number, size: number, opts: { bold?: boolean; align?: "left" | "right" | "center"; gray?: number } = {}) {
    const bold = !!opts.bold;
    const w = textWidth(text, size, bold);
    const left = opts.align === "right" ? x - w : opts.align === "center" ? x - w / 2 : x;
    const font: FontName = bold ? "Helvetica-Bold" : "Helvetica";
    const g = opts.gray ?? 0;
    page.ops.push(n(g) + " g BT /" + (font === "Helvetica-Bold" ? "F2" : "F1") + " " + n(size) + " Tf " + n(left) + " " + n(y) + " Td (" + escapePdfString(winAnsi(text)) + ") Tj ET 0 g");
  }

  line(page: PdfPage, x1: number, y1: number, x2: number, y2: number, width: number, dashed = false) {
    page.ops.push((dashed ? "[4 3] 0 d " : "") + n(width) + " w " + n(x1) + " " + n(y1) + " m " + n(x2) + " " + n(y2) + " l S" + (dashed ? " [] 0 d" : ""));
  }

  rect(page: PdfPage, x: number, y: number, w: number, h: number, fillGray: number) {
    page.ops.push(n(fillGray) + " g " + n(x) + " " + n(y) + " " + n(w) + " " + n(h) + " re f 0 g");
  }

  /** Serializes the document. Content is plain ASCII (WinAnsi bytes escaped), so string length = byte length. */
  build(): Uint8Array {
    const objects: string[] = [];
    const pageIds: number[] = [];
    // 1 catalog, 2 pages, 3 F1, 4 F2, then pages + contents.
    objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    let next = 5;
    for (const page of this.pages) {
      const pageId = next++;
      const contentId = next++;
      pageIds.push(pageId);
      const stream = page.ops.join("\n") + "\n";
      objects[pageId] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + n(page.width) + " " + n(page.height) + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + contentId + " 0 R >>";
      objects[contentId] = "<< /Length " + stream.length + " >>\nstream\n" + stream + "endstream";
    }
    objects[2] = "<< /Type /Pages /Kids [" + pageIds.map((id) => id + " 0 R").join(" ") + "] /Count " + pageIds.length + " >>";
    let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    const offsets: number[] = [];
    for (let id = 1; id < next; id++) {
      offsets[id] = out.length;
      out += id + " 0 obj\n" + objects[id] + "\nendobj\n";
    }
    const xref = out.length;
    out += "xref\n0 " + next + "\n0000000000 65535 f \n";
    for (let id = 1; id < next; id++) out += String(offsets[id]).padStart(10, "0") + " 00000 n \n";
    out += "trailer\n<< /Size " + next + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  }
}

export function pdfToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x2000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
  return btoa(bin);
}

// ---------- Bore-sight target (1:1) ----------

export type BoreTargetSpec = {
  /** Summary line under the title. */
  summary: string;
  /** Absolute crosshair-to-bore offset in inches (drawn at true size). */
  offsetIn: number;
  /** True when the bullet is already above the line of sight, so the crosshair goes below the bore mark. */
  below: boolean;
  /** Offset text shown on the crosshair label, e.g. "1.50 in". */
  offText: string;
  /** Metric users get a 2.5 cm reference bar instead of 1.00 inch. */
  cm: boolean;
};

/**
 * 1:1 bore-sight target, laid out like the on-screen print view: 0.4 in margin, title, summary,
 * the two marks the true offset apart, and a reference bar to check the print scale with a ruler.
 */
export function boreTargetPdf(spec: BoreTargetSpec): Uint8Array {
  const doc = new PdfDoc();
  const page = doc.addPage();
  const margin = 0.4 * PT_PER_IN;
  const left = margin;
  let top = margin; // distance down from the top edge of the page, in pt
  // Title
  doc.text(page, "Bore-sight target (1:1)", left, LETTER_H - top - 16, 16, { bold: true });
  top += 16 + 4;
  for (const line of wrapText(spec.summary, LETTER_W - 2 * margin, 10)) {
    doc.text(page, line, left, LETTER_H - top - 10, 10);
    top += 12;
  }
  top += 12;
  const off = Math.abs(spec.offsetIn);
  const marksTop = top; // top edge of the .bore-marks box
  const firstTopIn = spec.below ? 0.6 : off + 0.6; // solid mark (.bore-mark)
  const secondTopIn = spec.below ? off + 0.6 : 0.6; // dashed mark (.bore-top)
  const drawMark = (topIn: number, dashed: boolean, label: string) => {
    const y = LETTER_H - (marksTop + topIn * PT_PER_IN);
    const x1 = left + 1.5 * PT_PER_IN;
    const x2 = x1 + 3 * PT_PER_IN;
    doc.line(page, x1, y, x2, y, 1.5, dashed);
    doc.line(page, x1, y - 0.25 * PT_PER_IN, x1, y + 0.25 * PT_PER_IN, 1.5);
    doc.line(page, x2, y - 0.25 * PT_PER_IN, x2, y + 0.25 * PT_PER_IN, 1.5);
    doc.text(page, label, left + 4.7 * PT_PER_IN, y - 3.5, 10, { bold: true });
  };
  drawMark(firstTopIn, false, spec.below ? "CROSSHAIR" : "BORE / LASER");
  drawMark(secondTopIn, true, (spec.below ? "BORE / LASER" : "CROSSHAIR") + " \u00b7 " + spec.offText + " " + (spec.below ? "below" : "above"));
  const marksHeight = (off + 1.2) * PT_PER_IN;
  top = marksTop + marksHeight + 0.3 * PT_PER_IN;
  // Reference bar
  const barW = spec.cm ? (2.5 / 2.54) * PT_PER_IN : 1 * PT_PER_IN;
  const barH = 0.15 * PT_PER_IN;
  // Very large offsets: keep the reference bar on the page.
  if (top + barH > LETTER_H - margin) top = LETTER_H - margin - barH;
  doc.rect(page, left, LETTER_H - top - barH, barW, barH, 0);
  doc.text(page, (spec.cm ? "2.5 cm" : "1.00 inch") + " reference bar. Measure this bar with a ruler before use. Print at 100% / Actual Size (no Fit to Page).", left + barW + 8, LETTER_H - top - barH + 1, 10);
  return doc.build();
}

// ---------- DOPE pocket card ----------

export type PocketCardContent = {
  title: string;
  paragraphs: string[];
  headers: string[];
  rows: string[][];
  legend: string;
};

/** Reads the hidden print-only pocket card (#pocket-card) so the PDF matches what desktop printing shows. */
export function readPocketCard(card: Element | null): PocketCardContent | null {
  if (!card) return null;
  const text = (el: Element) => (el.textContent || "").replace(/\s+/g, " ").trim();
  const title = card.querySelector("h1");
  const paragraphs = Array.from(card.children).filter((el) => el.tagName === "P" && !el.classList.contains("legend")).map(text);
  const headers = Array.from(card.querySelectorAll("thead th")).map(text);
  const rows = Array.from(card.querySelectorAll("tbody tr")).map((tr) => Array.from(tr.querySelectorAll("td")).map(text));
  const legend = card.querySelector(".legend");
  return { title: title ? text(title) : "Field DOPE", paragraphs, headers, rows, legend: legend ? text(legend) : "" };
}

/** DOPE pocket card as a PDF (Letter, extra pages added when the table is long). */
export function pocketCardPdf(card: PocketCardContent): Uint8Array {
  const doc = new PdfDoc();
  const margin = 36;
  const width = LETTER_W - 2 * margin;
  let page = doc.addPage();
  let y = LETTER_H - margin;
  const newPageIfNeeded = (need: number) => {
    if (y - need < margin) {
      page = doc.addPage();
      y = LETTER_H - margin;
      return true;
    }
    return false;
  };
  doc.text(page, card.title, margin, y - 20, 20, { bold: true });
  y -= 28;
  for (const p of card.paragraphs) {
    for (const line of wrapText(p, width, 10)) {
      newPageIfNeeded(13);
      doc.text(page, line, margin, y - 10, 10);
      y -= 13;
    }
    y -= 3;
  }
  y -= 6;
  const cols = Math.max(1, card.headers.length);
  const colW = width / cols;
  const rowH = 18;
  const drawHeader = () => {
    card.headers.forEach((h, i) => {
      const x = i === 0 ? margin : margin + colW * (i + 1) - 6;
      doc.text(page, h.toUpperCase(), x, y - 12, 8, { bold: true, align: i === 0 ? "left" : "right", gray: 0.3 });
    });
    y -= rowH;
    doc.line(page, margin, y, margin + width, y, 0.75);
  };
  if (card.headers.length) {
    newPageIfNeeded(rowH * 3);
    drawHeader();
  }
  for (const row of card.rows) {
    if (newPageIfNeeded(rowH)) drawHeader();
    row.forEach((cell, i) => {
      const x = i === 0 ? margin : margin + colW * (i + 1) - 6;
      doc.text(page, cell, x, y - 12, 10, { align: i === 0 ? "left" : "right" });
    });
    y -= rowH;
    doc.line(page, margin, y, margin + width, y, 0.4);
  }
  if (card.legend) {
    y -= 6;
    for (const line of wrapText(card.legend, width, 8)) {
      newPageIfNeeded(11);
      doc.text(page, line, margin, y - 8, 8, { gray: 0.25 });
      y -= 11;
    }
  }
  return doc.build();
}
