/** True only inside the Capacitor iOS shell. The installed web app never sets this. */
export function isNativeApp(): boolean {
  const cap = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return typeof cap?.isNativePlatform === "function" && cap.isNativePlatform();
}

let barApply: (() => Promise<void>) | null = null;

/** Re-applies the status-bar text colour after the palette changes (no-op on the web). */
export async function refreshNativeBar(): Promise<void> {
  if (!isNativeApp() || !barApply) return;
  await barApply().catch(() => undefined);
}

export async function prepareNativeShell(): Promise<void> {
  if (!isNativeApp()) return;
  const { StatusBar, Style } = await import("@capacitor/status-bar");
  const { App } = await import("@capacitor/app");
  const apply = async () => {
    // Stay edge-to-edge so the tab bar can fill the home-indicator area.
    // The top inset shows the page background: Style.Dark is white text (dark and red palettes), Style.Light is dark text (Sun).
    const light = document.documentElement.dataset.theme === "light";
    await StatusBar.setOverlaysWebView({ overlay: true });
    await StatusBar.setStyle({ style: light ? Style.Light : Style.Dark });
    await StatusBar.setBackgroundColor({ color: light ? "#f2efe5" : document.documentElement.dataset.theme === "dawn" ? "#090000" : "#0d100e" }).catch(() => undefined);
  };
  barApply = apply;
  await apply();
  await App.addListener("appStateChange", (state) => {
    if (state.isActive) void apply();
  });
}

export type NativeShareResult = "shared" | "cancelled" | "fallback";

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the card image"));
    reader.readAsDataURL(blob);
  });
}

function cancelled(err: unknown): boolean {
  const name = err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : String(err ?? "");
  return name === "AbortError" || /cancel/i.test(message);
}

/**
 * Opens the iOS share sheet with the pocket-card image when this is the native app.
 * Returns "fallback" on the web so the existing browser share path stays unchanged.
 */
export async function shareNativeCard(blob: Blob, text: string): Promise<NativeShareResult> {
  if (!isNativeApp()) return "fallback";
  try {
    const { Share } = await import("@capacitor/share");
    const can = await Share.canShare();
    if (!can.value) return "fallback";
    const file = new File([blob], "field-dope.png", { type: "image/png" });
    const webPayload = { files: [file], title: "Field DOPE" };
    if (typeof navigator.share === "function" && (!navigator.canShare || navigator.canShare(webPayload))) {
      try {
        await navigator.share(webPayload);
        return "shared";
      } catch (err) {
        if (cancelled(err)) return "cancelled";
      }
    }
    const { Directory, Filesystem } = await import("@capacitor/filesystem");
    const path = "field-dope-card.png";
    await Filesystem.writeFile({ path, data: await blobToBase64(blob), directory: Directory.Cache });
    const saved = await Filesystem.getUri({ path, directory: Directory.Cache });
    await Share.share({ title: "Field DOPE", text, dialogTitle: "Field DOPE", files: [saved.uri] });
    return "shared";
  } catch (err) {
    if (cancelled(err)) return "cancelled";
    return "fallback";
  }
}

let wakeSentinel: { release: () => Promise<void> } | null = null;
let wakeWanted = false;

async function requestWebWakeLock(): Promise<boolean> {
  const nav = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } };
  if (!nav.wakeLock) return false;
  try {
    wakeSentinel = await nav.wakeLock.request("screen");
    return true;
  } catch {
    return false;
  }
}

/**
 * Keeps the screen on while the app is open (Settings toggle). Uses the Screen Wake Lock API,
 * which iOS WebViews and Safari support. The lock drops when the app is hidden, so it is
 * requested again when the app comes back. Returns a note when it is not available.
 */
export async function setKeepAwake(on: boolean): Promise<string | null> {
  wakeWanted = on;
  if (typeof document === "undefined") return null;
  if (!on) {
    const s = wakeSentinel;
    wakeSentinel = null;
    await s?.release().catch(() => undefined);
    return null;
  }
  const ok = await requestWebWakeLock();
  return ok ? null : "Keep screen awake isn't supported on this device. Set Auto-Lock longer in iPhone Settings instead.";
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (wakeWanted && document.visibilityState === "visible") void requestWebWakeLock();
  });
}
