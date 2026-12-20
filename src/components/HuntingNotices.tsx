import { useMemo } from "react";
import { useField } from "../model";
import { activeOpticDefaults } from "../scopes";
import { isOutOfRegion } from "../regionDetect";
import { suggestAlternateRigs } from "../huntingFlow";
import { headwindFps, relativeWindFrom } from "../ballistics/solver";
import { applyLoadout } from "../loadouts";
import { displayBand } from "../units";

/**
 * Non-blocking accuracy warning shown on Hold and DOPE Card when the active manual setup
 * is falling back to catalog/app defaults instead of user-entered sight/optic specs.
 */
export function OpticDefaultsNotice() {
  const field = useField();
  const note = field.gun ? field.noteFor(field.gun.id) : undefined;
  const check = useMemo(
    () => activeOpticDefaults(field.gun, note, field.activeLoadout, field.settings.distUnit),
    [field.gun, note, field.activeLoadout, field.settings.distUnit],
  );
  if (!check.usingDefaults || !field.gun) return null;
  return (
    <div className="banner info optic-defaults-banner" role="status">
      <strong>Using default optic values:</strong> {check.items.join(", ")}. DOPE may be inaccurate until you enter your actual sight height, zero, and optic specs in{" "}
      <button
        type="button"
        className="link-btn"
        onClick={() => field.setSession({ tab: "rig", rigView: "setup" })}
      >
        Rig &gt; Firearm
      </button>{" "}
      or{" "}
      <button
        type="button"
        className="link-btn"
        onClick={() => field.setSession({ tab: "rig", rigView: "safe" })}
      >
        My Safe
      </button>
      .
    </div>
  );
}

/** Non-blocking flag when the chosen animal is outside the user's selected hunting region. */
export function OutOfRegionNotice({
  selectedRegion,
  animalName,
  animalRegion,
}: {
  selectedRegion: string;
  animalName: string;
  animalRegion: string;
}) {
  if (!isOutOfRegion(selectedRegion, animalRegion)) return null;
  return (
    <p className="rule caution region-flag" role="status">
      <strong>Outside selected region:</strong> {animalName} is listed under {animalRegion}, while your region is set to {selectedRegion}. Override is allowed.
    </p>
  );
}

/**
 * Two-tier alternate rig suggestion card when the active rig is not ethically Recommended for the chosen animal.
 * Tier 1: My Safe firearms first. Tier 2: 1–3 best-fit options from the full catalog.
 */
export function AlternateRigCard({
  onPicked,
}: {
  onPicked?: () => void;
}) {
  const field = useField();
  const { targetGame, gun, load, safe, session, settings } = field;

  const suggestion = useMemo(() => {
    if (!targetGame || !gun) return null;
    const head = headwindFps(field.windMph, relativeWindFrom(session.shootingDeg, session.windFromDeg));
    return suggestAlternateRigs(targetGame, gun.id, load?.id ?? "", safe, {
      tempF: field.tempF,
      altFt: field.altFt,
      pressureInHg: field.pressure,
      inclineDeg: field.incline,
      humidity: field.humidity,
      headFps: head,
    });
  }, [
    targetGame,
    gun,
    load,
    safe,
    field.tempF,
    field.altFt,
    field.pressure,
    field.incline,
    field.humidity,
    field.windMph,
    session.shootingDeg,
    session.windFromDeg,
  ]);

  if (!suggestion) return null;

  return (
    <div className="alt-rig-card" role="region" aria-label="Alternate rig recommendation">
      <p className="alt-rig-headline">
        <strong>{suggestion.tier === "safe" ? "Recommended rig from My Safe" : "Alternate rig suggestion"}:</strong>{" "}
        {suggestion.headline}
      </p>
      <ul className="alt-rig-list">
        {suggestion.options.map((opt) => (
          <li key={opt.gun.id + "::" + opt.load.id} className="alt-rig-item">
            <div className="alt-rig-meta">
              <strong>
                {opt.rigName ? opt.rigName + " · " : ""}{opt.gun.name} ({opt.gun.cal})
              </strong>
              <span>
                {opt.load.name} · {opt.row.verdict} · {displayBand(opt.row.band, settings.distUnit)}
              </span>
            </div>
            <button
              type="button"
              className="ghost alt-rig-btn"
              disabled={settings.lockFirearm}
              onClick={() => {
                const res = opt.loadoutId ? applyLoadout(field.safe, field.session, opt.loadoutId) : null;
                if (res && res.ok) {
                  field.setSafe(res.safe);
                  field.setSession(res.session);
                } else {
                  field.setSession({
                    gunId: opt.gun.id,
                    loadId: opt.load.id,
                    activeLoadoutId: null,
                  });
                }
                onPicked?.();
              }}
            >
              {settings.lockFirearm ? "Locked" : "Use rig"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
