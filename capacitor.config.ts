import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.fielddope.app",
  appName: "Field DOPE",
  webDir: "dist",
  backgroundColor: "#1e2a1c",
  ios: {
    // The web layout already pads for the notch and home indicator.
    contentInset: "never",
    scrollEnabled: true,
    allowsLinkPreview: false,
    backgroundColor: "#1e2a1c",
  },
  plugins: {
    StatusBar: {
      overlaysWebView: true,
      style: "DARK",
      backgroundColor: "#1e2a1c",
    },
  },
};

export default config;
