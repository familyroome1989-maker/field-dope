import { registerPlugin } from "@capacitor/core";
import { isNativeApp } from "./native";
import { pdfToBase64 } from "./printPdf";

interface PrinterPlugin {
  /** Opens the native iOS print sheet (AirPrint, or the share button to Save to Files as PDF). */
  printPdf(options: { data: string; jobName: string }): Promise<{ presented: boolean }>;
}

const Printer = registerPlugin<PrinterPlugin>("Printer");

export type PrintOutcome = "printed" | "shared" | "cancelled" | "browser" | "failed";

export type PrintDeps = {
  native: () => boolean;
  nativePrint: (data: string, jobName: string) => Promise<unknown>;
  sharePdf: (bytes: Uint8Array, fileName: string, jobName: string) => Promise<"shared" | "cancelled" | "failed">;
  browserPrint: () => void;
};

function wasCancelled(err: unknown): boolean {
  const name = err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : String(err ?? "");
  return name === "AbortError" || /cancel/i.test(message);
}

/** Shares a PDF through the iOS share sheet (Save to Files, Print, Mail) in the app. */
async function sharePdfNative(bytes: Uint8Array, fileName: string, jobName: string): Promise<"shared" | "cancelled" | "failed"> {
  try {
    const { Share } = await import("@capacitor/share");
    const { Directory, Filesystem } = await import("@capacitor/filesystem");
    await Filesystem.writeFile({ path: fileName, data: pdfToBase64(bytes), directory: Directory.Cache });
    const saved = await Filesystem.getUri({ path: fileName, directory: Directory.Cache });
    await Share.share({ title: jobName, dialogTitle: jobName, files: [saved.uri] });
    return "shared";
  } catch (err) {
    return wasCancelled(err) ? "cancelled" : "failed";
  }
}

const defaultDeps: PrintDeps = {
  native: isNativeApp,
  nativePrint: (data, jobName) => Printer.printPdf({ data, jobName }),
  sharePdf: sharePdfNative,
  browserPrint: () => window.print(),
};

/**
 * Prints a document.
 * - Desktop / web browser: the browser print dialog (unchanged).
 * - iPhone app: the native iOS print sheet with the generated PDF. If the native printer isn't in this
 *   build yet, the iOS share sheet opens with the PDF instead (Save to Files / Print).
 */
export async function printPdfDocument(bytes: Uint8Array, fileName: string, jobName: string, browserPrint?: () => void, deps: PrintDeps = defaultDeps): Promise<PrintOutcome> {
  const web = browserPrint ?? deps.browserPrint;
  if (!deps.native()) {
    web();
    return "browser";
  }
  try {
    await deps.nativePrint(pdfToBase64(bytes), jobName);
    return "printed";
  } catch {
    // Older native build without the Printer plugin, or the print sheet could not open.
  }
  return deps.sharePdf(bytes, fileName, jobName);
}
