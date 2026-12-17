import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { isNativeApp } from "./native";

/** Heading event from the native iOS compass plugin (CompassPlugin.swift). */
export type NativeHeading = { heading: number; trueNorth: boolean; accuracy: number };

interface CompassPlugin {
  start(): Promise<{ available: boolean }>;
  stop(): Promise<void>;
  addListener(eventName: "heading", listener: (data: NativeHeading) => void): Promise<PluginListenerHandle>;
}

const Compass = registerPlugin<CompassPlugin>("Compass");

/** True when the native iOS compass plugin can be used (inside the iOS app). */
export function nativeCompassAvailable(): boolean {
  return isNativeApp();
}

/**
 * Starts the native compass and calls onHeading with each heading (0..<360, True North when available).
 * Returns a cleanup function that stops the compass and removes the listener.
 * onUnavailable is called when the device has no compass, so the web listener can take over.
 */
export async function startNativeCompass(onHeading: (heading: number) => void, onUnavailable?: () => void): Promise<() => void> {
  let handle: PluginListenerHandle | null = null;
  try {
    handle = await Compass.addListener("heading", (data) => {
      if (typeof data?.heading === "number" && Number.isFinite(data.heading)) onHeading(data.heading);
    });
    const result = await Compass.start();
    if (result && result.available === false) {
      await handle.remove();
      onUnavailable?.();
      return () => undefined;
    }
  } catch {
    await handle?.remove().catch(() => undefined);
    onUnavailable?.();
    return () => undefined;
  }
  return () => {
    void handle?.remove().catch(() => undefined);
    void Compass.stop().catch(() => undefined);
  };
}
