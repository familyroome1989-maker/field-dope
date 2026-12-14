import { angularFactor, turretClicks, type DopeRow } from "./ballistics/solver";
import type { Gun, Load } from "./ballistics/catalog";
import { expansionBand, expansionInfo } from "./ballistics/expansion";
import { isNativeApp } from "./native";
import { altLabel, displayAlt, displayDist, displayDrop, displayPressure, displayTemp, displayWind, distLabel, dropLabel, pressureLabel, tempLabel, windLabel, type DistUnit, type PressureUnit, type TempUnit, type WindUnit } from "./units";

type CsvSource = {
  gun: Gun | null;
  load: Load | null;
  rows: DopeRow[];
  settings: { adjUnit: "MOA" | "MIL"; appMode?: "hunting" | "range"; distUnit?: DistUnit; tempUnit?: TempUnit; windUnit?: WindUnit; pressureUnit?: PressureUnit };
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

/**
 * The DOPE table as CSV text. Distances, altitude, temperature, wind, and pressure follow the user's unit settings
 * (yards, inches, F, mph, inHg when no setting is given). Velocity stays in fps and energy in ft-lb.
 * Elevation and wind holds use the chosen adjustment unit; clicks are the turret's own clicks, labelled with the turret's unit.
 */
export function dopeCsv(f: CsvSource): string {
  if (!f.gun || !f.load) return "";
  const gun = f.gun;
  const unit = f.settings.adjUnit;
  const du: DistUnit = f.settings.distUnit ?? "yd";
  const tu: TempUnit = f.settings.tempUnit ?? "F";
  const wu: WindUnit = f.settings.windUnit ?? "mph";
  const pu: PressureUnit = f.settings.pressureUnit ?? "inHg";
  const d1 = distLabel(du);
  const drop = dropLabel(du);
  const lines: string[] = [];
  lines.push(cell("Field DOPE") + "," + cell(gun.name) + "," + cell(f.load.name));
  lines.push(cell("Zero " + Math.round(displayDist(f.zeroYd, du)) + " " + d1 + "; " + Math.round(displayTemp(f.tempF, tu)) + " " + tempLabel(tu) + "; " + Math.round(displayAlt(f.altFt, du)) + " " + altLabel(du) + "; " + (pu === "hPa" ? Math.round(displayPressure(f.pressure, pu)) : f.pressure.toFixed(2)) + " " + pressureLabel(pu) + "; RH " + Math.round(f.humidity) + "%; wind " + Math.round(displayWind(f.windMph, wu)) + " " + windLabel(wu) + "; angle " + Math.round(f.incline) + " deg; distances " + (f.distBasis === "horizontal" ? "horizontal" : "line of sight")));
  for (const c of f.pair?.cautions ?? []) lines.push(cell("CAUTION: " + c));
  lines.push([(du === "m" ? "Meters" : "Yards"), "LOS " + (du === "m" ? "meters" : "yards"), "Velocity fps", "Energy ft-lb", "Drop " + drop, "Elevation " + unit, "Clicks (" + gun.click + " " + gun.unit + ")", "Drift " + drop, "Wind " + unit, "Time s", "Expansion"].join(","));
  const info = expansionInfo(f.load);
  const userMin = f.minExp?.user ? f.minExp.fps : null;
  for (const r of f.rows) {
    const elevTurret = (r.elev * angularFactor(gun.unit)) / angularFactor(unit);
    const b = expansionBand(info, r.velocity, userMin);
    const expands = f.settings.appMode === "range" || b.band === "na" ? "" : b.band === "notExpected" ? "not expected" : b.band === "marginal" ? "marginal" : info.estimate ? "within estimated range" : "within maker's range";
    lines.push([Math.round(displayDist(r.yards, du)), displayDist(r.losYd, du).toFixed(1), r.velocity.toFixed(0), r.energy.toFixed(0), displayDrop(r.dropIn, du).toFixed(2), r.elev.toFixed(2), turretClicks(elevTurret, gun.click).toFixed(1), displayDrop(r.driftIn, du).toFixed(2), r.windHold.toFixed(2), r.time.toFixed(3), expands].map(cell).join(","));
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
