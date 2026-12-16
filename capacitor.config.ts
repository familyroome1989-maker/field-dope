import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.fielddope.app",
  appName: "Field DOPE",
  webDir: "dist",
  backgroundColor: "#0d100e",
  ios: {
    // Edge to edge. The shell keeps the top safe area outside the scroller.
    contentInset: "never",
    scrollEnabled: true,
    allowsLinkPreview: false,
    backgroundColor: "#0d100e",
  },
  plugins: {
    StatusBar: {
      overlaysWebView: true,
      style: "DEFAULT",
      backgroundColor: "#0d100e",
    },
  },
};

export default config;
