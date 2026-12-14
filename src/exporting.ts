import { angularFactor, turretClicks, type DopeRow } from "./ballistics/solver";
import type { Gun, Load } from "./ballistics/catalog";
import { expansionBand, expansionInfo } from "./ballistics/expansion";
import { isNativeApp } from "./native";

type CsvSource = {
  gun: Gun | null;
  load: Load | null;
  rows: DopeRow[];
  settings: { adjUnit: "MOA" | "MIL"; appMode?: "hunting" | "range" };
  zeroYd: number;
  tempF: number;
  altFt: number;
  pressure: number;
  humidity: number;
  windMph: number;
  incline: number;
  distBasis: "los" | "horizontal";
  minExp: { fps: number; user?: boolean } | null;
  pair: { cautions: string[] } | null;
};

function cell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** The DOPE table as CSV text (yards, inches, fps, ft-lb, and the chosen adjustment unit). */
export function dopeCsv(f: CsvSource): string {
  if (!f.gun || !f.load) return "";
  const gun = f.gun;
  const unit = f.settings.adjUnit;
  const lines: string[] = [];
  lines.push(cell("Field DOPE") + "," + cell(gun.name) + "," + cell(f.load.name));
  lines.push(cell("Zero " + Math.round(f.zeroYd) + " yd; " + Math.round(f.tempF) + " F; " + Math.round(f.altFt) + " ft; " + f.pressure.toFixed(2) + " inHg; RH " + Math.round(f.humidity) + "%; wind " + Math.round(f.windMph) + " mph; angle " + Math.round(f.incline) + " deg; distances " + (f.distBasis === "horizontal" ? "horizontal" : "line of sight")));
  for (const c of f.pair?.cautions ?? []) lines.push(cell("CAUTION: " + c));
  lines.push(["Yards", "LOS yards", "Velocity fps", "Energy ft-lb", "Drop in", "Elevation " + unit, "Clicks (" + gun.click + " " + unit + ")", "Drift in", "Wind " + unit, "Time s", "Expansion"].join(","));
  const info = expansionInfo(f.load);
  const userMin = f.minExp?.user ? f.minExp.fps : null;
  for (const r of f.rows) {
    const elevTurret = (r.elev * angularFactor(gun.unit)) / angularFactor(unit);
    const b = expansionBand(info, r.velocity, userMin);
    const expands = f.settings.appMode === "range" || b.band === "na" ? "" : b.band === "notExpected" ? "not expected" : b.band === "marginal" ? "marginal" : info.estimate ? "within estimated range" : "within maker's range";
    lines.push([r.yards, r.losYd.toFixed(1), r.velocity.toFixed(0), r.energy.toFixed(0), r.dropIn.toFixed(2), r.elev.toFixed(2), turretClicks(elevTurret, gun.click).toFixed(1), r.driftIn.toFixed(2), r.windHold.toFixed(2), r.time.toFixed(3), expands].map(cell).join(","));
  }
  return lines.join("\n") + "\n";
}

/** Shares a text file (iOS share sheet in the app, Web Share or a download on the web). */
export async function shareText(text: string, fileName: string, mime: string): Promise<"shared" | "downloaded" | "copied" | "failed"> {
  try {
    if (isNativeApp()) {
      const { Directory, Encoding, Filesystem } = await import("@capacitor/filesystem");
      const { Share } = await import("@capacitor/share");
      await Filesystem.writeFile({ path: fileName, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
      const saved = await Filesystem.getUri({ path: fileName, directory: Directory.Cache });
      await Share.share({ title: "Field DOPE", dialogTitle: "Field DOPE", files: [saved.uri] });
      return "shared";
    }
    const file = new File([text], fileName, { type: mime });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: "Field DOPE" });
      return "shared";
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return "downloaded";
  } catch (err) {
    if (err instanceof Error && (err.name === "AbortError" || /cancel/i.test(err.message))) return "shared";
    try {
      await navigator.clipboard.writeText(text);
      return "copied";
    } catch {
      return "failed";
    }
  }
}
