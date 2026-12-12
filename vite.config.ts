import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";

function precache(): Plugin {
  return {
    name: "field-dope-precache",
    apply: "build",
    closeBundle() {
      const dist = path.resolve("dist");
      const files: string[] = [];
      const walk = (dir: string, prefix: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.name === "precache.json") continue;
          const rel = prefix + entry.name;
          if (entry.isDirectory()) walk(path.join(dir, entry.name), rel + "/");
          else files.push("/" + rel);
        }
      };
      walk(dist, "");
      fs.writeFileSync(path.join(dist, "precache.json"), JSON.stringify(files));
    },
  };
}

export default defineConfig({
  plugins: [react(), precache()],
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
});
