import { createContext, useContext, useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { fmt, muzzleEnergy, nearZeroYd, relativeWindFrom, turretClicks } from "./ballistics/solver";
import { isTargetOnlyLoad } from "./ballistics/expansion";
import { ethicalMaxText, minEthicalEnergy, todayWarning } from "./ballistics/suitability";
import { useField, type CardView, type RigView } from "./model";
import { firearmClass, holdDistancePresets } from "./holdDefault";
import { LoadoutChip, requestSwitchRigOpen } from "./loadoutsPanel";
import { effectiveOpticKind } from "./scopes";
import {
  ChartTool,
  CompareTool,
  ConditionsFields,
  ExpansionNote,
  GamePanel,
  PairNotice,
  PointBlankLine,
  ReticleTool,
  SafePanel,
  SettingsPanel,
  SetupPanel,
  SightTool,
  BoreSightAssistant,
  TableTool,
  TruingTool,
  HuntingTodayPicker,
  LockedVitalZone,
  VitalZoneField,
  bandCovers,
  holdAt,
} from "./panels";
import { windHour } from "./components/WindCompass";
import { WindIcon } from "./components/Icons";
import { InfoTip } from "./components/InfoTip";
import { AlternateRigCard, OpticDefaultsNotice, OutOfRegionNotice } from "./components/HuntingNotices";
import { altLabel, displayAlt, displayDist, displayDrop, displayPressure, displayTemp, displayWind, distLabel, displayBand, displayMaxDist, dropLabel, parseDist, pressureLabel, tempLabel, windLabel } from "./units";

/** What the Hold screen shows. A blocked pair never reaches "solution", so no hold numbers can render for it. */
export type HoldState = "pick-gun" | "pick-load" | "blocked" | "disclaimer" | "conditions" | "solution";

export function holdState(x: { hasGun: boolean; hasLoad: boolean; blocked: boolean; needsDisclaimer: boolean; ready: boolean }): HoldState {
  if (!x.hasGun) return "pick-gun";
  if (!x.hasLoad) return "pick-load";
  if (x.blocked) return "blocked";
  if (x.needsDisclaimer) return "disclaimer";
  if (!x.ready) return "conditions";
  return "solution";
}

function useHoldState(): HoldState {
  const field = useField();
  return holdState({
    hasGun: !!field.gun,
    hasLoad: !!field.load,
    blocked: !!field.pair?.blocked,
    needsDisclaimer: !!field.pair?.needsDisclaimer,
    ready: field.ready && field.dopeOk,
  });
}

// ---------- Conditions sheet ----------

const SheetContext = createContext<{ openConditions: () => void }>({ openConditions: () => undefined });

export function useSheet() {
  return useContext(SheetContext);
}

export function SheetProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <SheetContext.Provider value={{ openConditions: () => setOpen(true) }}>
      {children}
      {open ? <ConditionsSheet onClose={() => setOpen(false)} /> : null}
    </SheetContext.Provider>
  );
}

function ConditionsSheet({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grab" aria-hidden="true" />
        <div className="sheet-head">
          <h2 id="sheet-title" className="sheet-title">Wind and conditions</h2>
          <button type="button" className="primary small" onClick={onClose}>Done</button>
        </div>
        <div className="sheet-body">
          <ConditionsFields />
          <button type="button" className="primary reset sheet-done-bottom" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}

/** Tappable summary of wind and weather. Opens the Conditions sheet. */
function ConditionsPills() {
  const field = useField();
  const { settings } = field;
  const sheet = useSheet();
  const hour = windHour(relativeWindFrom(field.session.shootingDeg, field.session.windFromDeg));
  const items = [
    fmt(displayWind(field.windMph, settings.windUnit), 0) + " " + windLabel(settings.windUnit) + (field.windMph > 0 ? " · " + hour + " o'clock" : ""),
    fmt(displayTemp(field.tempF, settings.tempUnit), 0) + tempLabel(settings.tempUnit),
    fmt(displayAlt(field.altFt, settings.distUnit), 0) + " " + altLabel(settings.distUnit),
    fmt(displayPressure(field.pressure, settings.pressureUnit), settings.pressureUnit === "hPa" ? 0 : 2) + " " + pressureLabel(settings.pressureUnit),
  ];
  if (field.incline) items.push(fmt(field.incline, 0) + "° angle");
  return (
    <button type="button" className="cond-bar" onClick={sheet.openConditions} aria-label={"Wind and conditions: " + items.join(", ") + ". Tap to change."}>
      <WindIcon />
      <span className="cond-items">
        {items.map((t) => (
          <span key={t} className="cond-pill">{t}</span>
        ))}
      </span>
      <span className="cond-edit">Edit</span>
    </button>
  );
}

// ---------- shared pieces ----------

/** Firearm and load on one line, with a shortcut to change them. */
/**
 * One tappable conditions bar shown on Hold and DOPE Card while standard sea-level conditions are in use
 * (59°F, 0 ft, 29.92 inHg). It includes the wind, so the separate conditions bar is not repeated below it.
 */
function StandardConditionsBanner() {
  const field = useField();
  const sheet = useSheet();
  if (!field.usingStandardConditions) return null;
  const { settings } = field;
  const hour = windHour(relativeWindFrom(field.session.shootingDeg, field.session.windFromDeg));
  const w = fmt(displayWind(field.windMph, settings.windUnit), 0) + " " + windLabel(settings.windUnit) + (field.windMph > 0 ? " · " + hour + " o'clock" : "");
  const t = fmt(displayTemp(field.tempF, settings.tempUnit), 0) + tempLabel(settings.tempUnit);
  const a = fmt(displayAlt(field.altFt, settings.distUnit), 0) + " " + altLabel(settings.distUnit);
  const p = fmt(displayPressure(field.pressure, settings.pressureUnit), settings.pressureUnit === "hPa" ? 0 : 2) + " " + pressureLabel(settings.pressureUnit);
  const parts = ["Standard conditions", w, t, a, p];
  if (field.incline) parts.push(fmt(field.incline, 0) + "° angle");
  return (
    <button
      type="button"
      className="std-cond-banner"
      onClick={sheet.openConditions}
      aria-label={parts.join(", ") + ". Tap to change."}
    >
      <span className="std-cond-text">{parts.join(" · ")}</span>
      <span className="std-cond-cta">Tap to change</span>
    </button>
  );
}

export function RigStrip({ showNearZero = false }: { showNearZero?: boolean }) {
  const field = useField();
  const { gun, load, settings } = field;
  void showNearZero;
  return (
    <div className="rig-strip">
      <div className="rig-text">
        <strong>{gun ? gun.name : "No firearm chosen"}</strong>
        <span>
          {load ? load.name : gun ? "No load chosen" : "Pick a firearm and load to start"}
          {gun && load ? " · zero " + fmt(displayDist(field.zeroYd, settings.distUnit), 0) + " " + distLabel(settings.distUnit) : ""}
          {field.card && field.dopeOk ? " · " + fmt(field.card.em.mv, 0) + " fps " + (field.card.em.source === "saved" ? "chrono" : "est.") : ""}
        </span>
      </div>
      {field.activeLoadout ? (
        <span className="loadout-chip strip">
          <span className="loadout-chip-part">{field.activeLoadout.name}</span>
          {field.activeLoadout.scopeName ? <span className="loadout-chip-part">{field.activeLoadout.scopeName}</span> : null}
        </span>
      ) : null}
      {gun ? (
        <button
          type="button"
          className="ghost small"
          onClick={() => {
            if (field.activeLoadout) requestSwitchRigOpen();
            field.setSession({ tab: "rig", rigView: "setup" });
          }}
        >
          Switch rig
        </button>
      ) : null}
    </div>
  );
}

function NoSolution() {
  const field = useField();
  return (
    <section className="card nosol" aria-live="polite">
      <p className="nosol-title">No solution</p>
      <p>This load is blocked in this firearm for safety. The reason is in the red notice above.</p>
      <p className="hint">No holds, clicks, table, or chart are shown for this pair. If a saved speed caused this, check it in Rig.</p>
      <button type="button" className="primary" onClick={() => field.setSession({ tab: "rig", rigView: "setup", loadId: "" })}>
        Choose another load
      </button>
    </section>
  );
}

/** Shown while a custom modern firearm's high-pressure disclaimer is unaccepted: DOPE is withheld until the notice above is accepted. */
function DisclaimerPending() {
  const field = useField();
  return (
    <section className="card nosol withhold" aria-live="polite">
      <p className="nosol-title">Confirm to see DOPE</p>
      <p>DOPE is withheld until the high-pressure rating is confirmed in the notice above.</p>
      <p className="hint">No holds, clicks, table, chart, or game ratings are shown for this pair until then.</p>
      <button type="button" className="primary" onClick={() => field.setSession({ tab: "rig", rigView: "setup", loadId: "" })}>
        Choose another load
      </button>
    </section>
  );
}

function PickPrompt({ state }: { state: "pick-gun" | "pick-load" }) {
  const field = useField();
  return (
    <section className="card empty-state">
      <p className="nosol-title">{state === "pick-gun" ? "Pick your firearm" : "Pick your load"}</p>
      <p className="hint">{state === "pick-gun" ? "Choose a firearm and the ammo you shoot. Field DOPE only lists loads that are safe for it." : "Choose the ammo you shoot in this firearm."}</p>
      <button type="button" className="primary" onClick={() => field.setSession({ tab: "rig", rigView: "setup" })}>
        {state === "pick-gun" ? "Choose firearm and load" : "Choose a load"}
      </button>
    </section>
  );
}

function NeedConditions() {
  const sheet = useSheet();
  return (
    <section className="card empty-state">
      <p className="nosol-title">Set the conditions</p>
      <p className="hint">Enter temperature, altitude, and pressure, or use your location.</p>
      <button type="button" className="primary" onClick={sheet.openConditions}>
        Set conditions
      </button>
    </section>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className={options.length >= 5 ? "segbar many" : "segbar"} role="tablist" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  );
}

// ---------- distance hero ----------

const PX_PER_UNIT = 1.6;
// Keeps a tick label near either end of the distance tape (e.g. 200) from being clipped by the tape edge.
const RULER_LABEL_INSET = 16;

function DistanceHero() {
  const field = useField();
  const { settings, quickYd } = field;
  const unit = settings.distUnit;
  // Handguns can use the 10 yd preset, so their tape starts at 10 yd.
  const lo = unit === "m" || (field.gun && firearmClass(field.gun) === "handgun") ? 10 : 25;
  const hi = unit === "m" ? 900 : 1000;
  const shown = Math.round(displayDist(quickYd, unit));
  const [draft, setDraft] = useState<string | null>(null);
  const dragRef = useRef<{ x: number; v: number } | null>(null);

  const set = (d: number) => {
    const v = Math.min(hi, Math.max(lo, Math.round(d)));
    field.setSession({ quickRange: String(parseDist(v, unit)) });
  };
  const commit = () => {
    if (draft != null) {
      const n = parseFloat(draft);
      if (Number.isFinite(n) && n > 0) set(n);
    }
    setDraft(null);
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    dragRef.current = { x: e.clientX, v: shown };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    set(dragRef.current.v - (e.clientX - dragRef.current.x) / PX_PER_UNIT);
  };
  const up = () => {
    dragRef.current = null;
  };
  const labels: number[] = [];
  for (let v = Math.ceil((shown - 160) / 50) * 50; v <= shown + 160; v += 50) if (v >= 0) labels.push(v);
  // Presets follow the firearm class (same classes as the smart DOPE Card defaults).
  const presets = holdDistancePresets(field.gun);

  return (
    <section className="dist-hero" aria-label="Distance">
      <div className="dist-row">
        <button type="button" className="step" aria-label={"Minus 5 " + distLabel(unit)} onClick={() => set(shown - 5)}>
          −
        </button>
        <label className="dist-read">
          <span className="sr-only">{"Distance (" + distLabel(unit) + ")"}</span>
          <input
            className="dist-num"
            inputMode="numeric"
            value={draft ?? String(shown)}
            onFocus={(e) => { setDraft(String(shown)); e.currentTarget.select(); }}
            onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ""))}
            onBlur={commit}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          />
          <span className="dist-unit">{unit === "m" ? "METERS" : "YARDS"}{field.distBasis === "horizontal" ? " · HORIZONTAL" : ""}</span>
        </label>
        <button type="button" className="step" aria-label={"Plus 5 " + distLabel(unit)} onClick={() => set(shown + 5)}>
          +
        </button>
      </div>
      <div
        className="ruler"
        role="slider"
        tabIndex={0}
        aria-label={"Distance in " + distLabel(unit) + ". Drag or use arrow keys."}
        aria-valuemin={lo}
        aria-valuemax={hi}
        aria-valuenow={shown}
        style={{ backgroundPosition: "calc(50% - " + shown * PX_PER_UNIT + "px) 100%, calc(50% - " + shown * PX_PER_UNIT + "px) 100%" }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); set(shown + 5); }
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); set(shown - 5); }
        }}
      >
        {labels.map((v) => (
          <span key={v} className="ruler-label" style={{ left: "clamp(" + RULER_LABEL_INSET + "px, calc(50% + " + (v - shown) * PX_PER_UNIT + "px), calc(100% - " + RULER_LABEL_INSET + "px))" }}>
            {v}
          </span>
        ))}
        <span className="ruler-mark" aria-hidden="true" />
      </div>
      <div className="preset-row">
        {presets.map((p) => (
          <button key={p} type="button" className="chip" aria-pressed={shown === p} onClick={() => set(p)}>
            {p}
          </button>
        ))}
      </div>
    </section>
  );
}

// ---------- Hold ----------

export function HoldPanel() {
  const field = useField();
  const { gun, load } = field;
  const state = useHoldState();
  return (
    <>
      <RigStrip />
      {gun && load && field.settings.appMode === "range" ? (
        <div className="hold-shortcuts">
          <button type="button" className="ghost small hold-sight-in" onClick={() => field.setSession({ tab: "rig", rigView: "sight" })}>
            Sight-in
          </button>
        </div>
      ) : null}
      <PairNotice />
      <OpticDefaultsNotice />
      {state === "pick-gun" || state === "pick-load" ? <PickPrompt state={state} /> : null}
      {state === "blocked" ? <NoSolution /> : null}
      {state === "disclaimer" ? <DisclaimerPending /> : null}
      {state === "conditions" ? <NeedConditions /> : null}
      {state === "solution" && field.card ? <HoldSolution /> : null}
    </>
  );
}

function HoldSolution() {
  const field = useField();
  const sheet = useSheet();
  const { gun, load, settings, suit, quickYd } = field;
  const h = holdAt(field, quickYd);
  if (!h || !gun || !load) return null;
  const { p, dropIn, elev, elevTurret, driftIn, windHold, windTurret, losYd } = h;
  const hunting = settings.appMode === "hunting";
  const inside = Math.abs(dropIn) <= field.vital / 2;
  // Always the full game library: a saved My Game shortlist no longer narrows this card.
  const targetOnly = isTargetOnlyLoad(load);
  const game = targetOnly ? null : suit.find((r) => r.verdict.startsWith("Recommended") && bandCovers(r.band, losYd));
  const gameText = targetOnly
    ? "Target load (FMJ, target, or match): paper and steel only. Not for hunting."
    : game
      ? game.name + " · " + game.verdict + " · " + displayBand(game.band, settings.distUnit)
      : "No recommended species covers this exact distance.";
  const today = field.targetGame;
  const todayRow = today ? suit.find((r) => r.name === today.name) : undefined;
  const todayMinKe = today && !targetOnly ? minEthicalEnergy(today) : null;
  const todayText = today
    ? today.name + (todayRow && !targetOnly ? " · " + todayRow.verdict + " · " + displayBand(todayRow.band, settings.distUnit) : targetOnly ? " · target load, not for hunting" : "") + (todayMinKe != null ? " · " + todayMinKe.toLocaleString("en-US") + " ft-lb min" : "") + " · " + today.vitalZoneIn + " in vital zone"
    : "";
  // Why today's animal's ethical range ends where it does (from the same suitability scan as the band).
  const todayMaxText = today && !targetOnly ? ethicalMaxText(todayRow, (yd) => fmt(displayMaxDist(yd, settings.distUnit), 0), distLabel(settings.distUnit)) : null;
  const isOpenSights = field.activeLoadout ? field.activeLoadout.opticKind === "open" : effectiveOpticKind(field.noteFor(gun.id)) === "open";
  const elevClicks = turretClicks(elevTurret, gun.click);
  const windClicks = turretClicks(windTurret, gun.click);
  const elevDir = Math.abs(elev) < 0.05 ? "ON ZERO" : elev >= 0 ? "UP" : "DOWN";
  const windDir = Math.abs(windHold) < 0.05 ? "NONE" : windHold > 0 ? "RIGHT" : "LEFT";
  const hour = windHour(relativeWindFrom(field.session.shootingDeg, field.session.windFromDeg));
  const expLimit = field.minExp && field.minExp.fps > 0 ? (Number.isFinite(field.expLimitYd) ? fmt(displayMaxDist(field.expLimitYd, settings.distUnit), 0) : "≥ table") : "n/a";
  // Hunting with today's animal: warn at the top when this load is not right for it at this distance.
  const todayWarn = hunting && today
    ? todayWarning({ game: today, load, row: todayRow, energyFtLb: muzzleEnergy(load.wt, p.v), atDist: fmt(displayDist(losYd, settings.distUnit), 0) + " " + distLabel(settings.distUnit), coversBand: !!todayRow && bandCovers(todayRow.band, losYd), distUnit: settings.distUnit })
    : null;

  return (
    <>
      {/* Only real alerts stay above the distance, so the Elevation and Wind holds sit above the fold. */}
      {todayWarn ? <p className="rule std" role="alert">{todayWarn}</p> : null}
      {hunting ? <ExpansionNote impactFps={p.v} atYd={quickYd} part="alert" /> : null}
      <DistanceHero />
      <article className="hold-card elev" aria-label={"Elevation " + elevDir + " " + fmt(Math.abs(elev), 1) + " " + settings.adjUnit}>
        <div className="hold-top">
          <span className="hold-tag">Elevation</span>
          <span className="hold-dir">{elevDir}</span>
        </div>
        <p className="hold-main">
          <span className="hold-num">{fmt(Math.abs(elev), 1)}</span>
          <span className="hold-unit">{settings.adjUnit}</span>
        </p>
        <p className="hold-clicks">
          {isOpenSights ? (
            <>Open sights — hold {Math.abs(dropIn) < 0.05 ? "dead on" : fmt(displayDrop(Math.abs(dropIn), settings.distUnit), 1) + " " + dropLabel(settings.distUnit) + (dropIn < 0 ? " over" : " under")} (no turret clicks)</>
          ) : (
            <><strong>{fmt(Math.abs(elevClicks), 0)}</strong> clicks {elev >= 0 ? "up" : "down"} · {gun.click} {gun.unit} turret</>
          )}
        </p>
      </article>
      <article className="hold-card wind" aria-label={"Wind hold " + windDir + " " + fmt(Math.abs(windHold), 1) + " " + settings.adjUnit}>
        <div className="hold-top">
          <span className="hold-tag">Wind</span>
          <span className="hold-dir">{windDir}</span>
        </div>
        <p className="hold-main">
          <span className="hold-num">{fmt(Math.abs(windHold), 1)}</span>
          <span className="hold-unit">{settings.adjUnit}</span>
        </p>
        <p className="hold-clicks">
          {isOpenSights ? (
            <>Open sights — hold {Math.abs(driftIn) < 0.05 ? "dead on" : fmt(displayDrop(Math.abs(driftIn), settings.distUnit), 1) + " " + dropLabel(settings.distUnit) + (windHold >= 0 ? " right" : " left")} ·{" "}</>
          ) : (
            <><strong>{fmt(Math.abs(windClicks), 0)}</strong> clicks {windHold >= 0 ? "right" : "left"} ·{" "}</>
          )}
          <button type="button" className="link" onClick={sheet.openConditions}>
            {fmt(displayWind(field.windMph, settings.windUnit), 0)} {windLabel(settings.windUnit)}{field.windMph > 0 ? " from " + hour + " o'clock" : ""}
          </button>
        </p>
      </article>
      <div className="stat-row">
        <div className="stat"><b>{fmt(p.v, 0)}</b><span>fps</span></div>
        <div className="stat"><b>{fmt(muzzleEnergy(load.wt, p.v), 0)}</b><span>ft-lb</span></div>
        <div className="stat"><b>{fmt(p.t, 2)}</b><span>sec</span></div>
        {hunting ? (
          <div className="stat"><b>{expLimit}</b><span>exp. {distLabel(settings.distUnit)}</span></div>
        ) : (
          <div className="stat"><b>{fmt(displayDrop(dropIn, settings.distUnit), 1)}</b><span>drop {dropLabel(settings.distUnit)}</span></div>
        )}
      </div>
      {hunting ? <ExpansionNote impactFps={p.v} atYd={quickYd} part="info" /> : null}
      <StandardConditionsBanner />
      {field.usingStandardConditions ? null : <ConditionsPills />}
      <section className="card" aria-labelledby="reticle-heading">
        <h2 id="reticle-heading">Reticle</h2>
        <ReticleTool showDistance={false} />
      </section>
      <p className="stat-sub">
        Drop {fmt(displayDrop(dropIn, settings.distUnit), 1)} {dropLabel(settings.distUnit)} · Drift {fmt(displayDrop(driftIn, settings.distUnit), 1)} {dropLabel(settings.distUnit)} · {field.drift}
      </p>
      {field.distBasis === "horizontal" && field.incline ? (
        <p className="hint">Horizontal {fmt(displayDist(quickYd, settings.distUnit), 0)} {distLabel(settings.distUnit)} = line of sight {fmt(displayDist(losYd, settings.distUnit), 0)} {distLabel(settings.distUnit)} at {fmt(Math.abs(field.incline), 0)}°.</p>
      ) : null}
      <p className={inside && !todayWarn ? "status-line ok" : "status-line caution"}>
        {hunting ? (inside ? (todayWarn ? "Inside the vital zone, but see the warning above." : "Inside the vital zone — point and shoot.") : dropIn > 0 ? "Outside the vital zone — hold under." : "Outside the vital zone — hold over.") : "Hold for drop and wind. Confirm on paper."}
      </p>
      {hunting ? (
        <section className="card one-job">
          <h2>Game at this distance</h2>
          <div className="region-chip-row">
            <button type="button" className="chip region-chip" aria-label={"Region: " + field.session.region + ". Tap to change region or game."} onClick={() => field.setSession({ tab: "game" })}>
              Region: {field.session.region}
            </button>
          </div>
          <HuntingTodayPicker />
          {field.targetGame ? (
            <>
              <OutOfRegionNotice selectedRegion={field.session.region} animalName={field.targetGame.name} animalRegion={field.targetGame.region} />
              <p className="summary">{todayText}</p>
              {todayMaxText ? (
                todayRow?.ethical && todayRow.ethical.maxYd > 0 && !todayRow.verdict.startsWith("Not") && !todayRow.verdict.startsWith("Uns") ? (
                  <button
                    type="button"
                    className="hint ethical-max ethical-max-jump"
                    aria-label={todayMaxText + ". Tap to set the Hold distance to the max ethical distance."}
                    onClick={() => field.setSession({ quickRange: String(todayRow.ethical!.maxYd) })}
                  >
                    <span>{todayMaxText}</span>
                    <span className="ethical-max-cta">Tap to go there</span>
                  </button>
                ) : (
                  <p className="hint ethical-max">{todayMaxText}</p>
                )
              ) : null}
              <AlternateRigCard />
            </>
          ) : null}
          {field.targetGame ? null : <p className="hint">Pick today's animal above to use its vital zone. Until then, a 6 in vital zone is used.</p>}
          {field.targetGame ? null : <p className="summary">{gameText}</p>}
        </section>
      ) : null}
      {hunting ? (
        <section className="card one-job" aria-labelledby="pb-heading">
          <h2 id="pb-heading">Point-blank range</h2>
          {field.targetGame ? <LockedVitalZone /> : <VitalZoneField />}
          <PointBlankLine />
        </section>
      ) : null}
      <InfoTip label="How to read the holds">
        {isOpenSights
          ? "Holds use " + settings.adjUnit + ". Open sights — holdover only (no turret clicks). UP means hold over; RIGHT means hold into the wind on the right. Trajectory is a model, so confirm on paper."
          : "Holds use " + settings.adjUnit + ". Clicks use this firearm's " + gun.click + " " + gun.unit + " turret. UP means dial up or hold over; RIGHT means dial right or hold into the wind on the right. Trajectory is a model, so confirm on paper."}
      </InfoTip>
    </>
  );
}

// ---------- Card ----------

export function CardPanel() {
  const field = useField();
  const state = useHoldState();
  const { settings, session, gun } = field;
  const view: CardView = session.tool === "chart" ? "chart" : "table";
  return (
    <>
      <RigStrip showNearZero />
      <PairNotice />
      <OpticDefaultsNotice />
      {state === "pick-gun" || state === "pick-load" ? <PickPrompt state={state} /> : null}
      {state === "blocked" ? <NoSolution /> : null}
      {state === "disclaimer" ? <DisclaimerPending /> : null}
      {state === "conditions" ? <NeedConditions /> : null}
      {state === "solution" ? (
        <>
          <StandardConditionsBanner />
          {field.usingStandardConditions ? null : <ConditionsPills />}
          <Segmented<CardView>
            label="Card views"
            value={view}
            options={[
              ["table", "Table"],
              ["chart", "Chart"],
            ]}
            onChange={(tool) => field.setSession({ tool })}
          />
          <section className="card" aria-label={view === "table" ? "DOPE table" : "Trajectory chart"}>
            {view === "table" ? <TableTool /> : null}
            {view === "chart" ? <ChartTool /> : null}
            {gun ? (() => {
              const near = field.card && field.dopeOk ? nearZeroYd(field.card.sol.traj, field.zeroYd) : null;
              return (
                <p className="hint">
                  {(field.activeLoadout ? field.activeLoadout.opticKind === "open" : effectiveOpticKind(field.noteFor(gun.id)) === "open")
                    ? "Holds use " + settings.adjUnit + ". Open sights — holdover only (no turret clicks)."
                    : "Holds use " + settings.adjUnit + ". Clicks use this firearm's " + gun.click + " " + gun.unit + " turret."}
                  {near != null ? " Near zero is about " + fmt(displayDist(near, settings.distUnit), 0) + " " + distLabel(settings.distUnit) + "." : ""}
                </p>
              );
            })() : null}
          </section>
        </>
      ) : null}
    </>
  );
}

// ---------- Rig ----------


export function RigPanel() {
  const field = useField();
  const sheet = useSheet();
  const range = field.settings.appMode === "range";
  const rawView = field.session.rigView as string | undefined;
  const mappedView: RigView = rawView === "loadouts" ? "safe" : ((rawView as RigView) ?? "setup");
  // Sight-in (Bore-sighting, Sight-in, True your speed) lives in Range mode only; Hunting falls back to Firearm.
  const view: RigView = !range && mappedView === "sight" ? "setup" : mappedView;
  const { gun, load } = field;
  const validPair = !!gun && !!load && field.dopeOk;
  const inHuntingWizard = !range && field.huntingWizardStep === "rig";
  return (
    <>
      <Segmented<RigView>
        label="Rig views"
        value={view}
        options={
          range
            ? [
                ["setup", "Firearm"],
                ["safe", "My Safe"],
                ["sight", "Sight-in"],
                ["compare", "Compare"],
              ]
            : [
                ["setup", "Firearm"],
                ["safe", "My Safe"],
                ["compare", "Compare"],
              ]
        }
        onChange={(rigView) => field.setSession({ rigView })}
      />
      {view === "setup" ? (
        <div className="rig-setup-stack">
          {inHuntingWizard ? (
            <section className="card hunting-wizard-bar" aria-label="Hunting setup progress">
              <div className="hunting-wizard-head">
                <div>
                  <p className="wizard-step">Hunting Setup · Step 2 of 3: Build your rig</p>
                  <p className="hint">Region: {field.session.region === "All" ? "All regions" : field.session.region}</p>
                </div>
                <button type="button" className="ghost small" onClick={() => field.setHuntingWizardStep(null)}>
                  Dismiss
                </button>
              </div>
              <button
                type="button"
                className="primary reset"
                disabled={!validPair}
                onClick={() => field.openHuntingGameStep()}
              >
                Next: Choose Game
              </button>
              {!validPair ? <p className="hint">Pick a firearm and compatible ammo below to continue to Step 3: Game.</p> : null}
            </section>
          ) : null}
          {field.activeLoadout ? null : <LoadoutChip />}
          <SetupPanel />
          {!field.activeLoadout && validPair ? (
            <section className="card next-step-bar" aria-label="Next steps">
              <div className="split">
                <button type="button" className="primary" onClick={() => field.setSession({ tab: "hold" })}>
                  Go to Hold
                </button>
                {range ? (
                  <button type="button" className="ghost" onClick={() => field.setSession({ rigView: "sight" })}>
                    Sight-in
                  </button>
                ) : null}
                {!range ? (
                  <button type="button" className="ghost" onClick={() => field.setSession({ tab: "game" })}>
                    Game
                  </button>
                ) : null}
                <button type="button" className="ghost" onClick={() => field.setSession({ tab: "card", tool: "table" })}>
                  DOPE Card
                </button>
              </div>
            </section>
          ) : null}
          <section className="card one-job rig-wind-card">
            <h2>Wind and conditions</h2>
            <ConditionsPills />
            <button type="button" className="ghost reset" onClick={sheet.openConditions}>Edit wind and conditions</button>
          </section>
        </div>
      ) : null}
      {view === "safe" ? <SafePanel /> : null}
      {view === "compare" ? (
        <section className="card" aria-labelledby="compare-heading">
          <h2 id="compare-heading">Compare</h2>
          {gun && load ? <CompareTool onOpenConditions={sheet.openConditions} /> : <p className="hint">Pick a firearm and load first, then compare them with another pair.</p>}
        </section>
      ) : null}
      {view === "sight" ? (
        <>
          <PairNotice />
          {gun ? (
            <details className="card safe-secondary bore-card" aria-labelledby="bore-heading">
              <summary>
                <span className="bore-summary-text">
                  <h2 id="bore-heading">Bore-sighting</h2>
                  <span className="hint">New scope or first time on paper</span>
                </span>
              </summary>
              <BoreSightAssistant />
            </details>
          ) : null}
          <section className="card" aria-labelledby="sight-heading">
            <h2 id="sight-heading">Sight-in</h2>
            {gun ? <SightTool /> : <p className="hint">Pick a firearm first.</p>}
          </section>
          {gun && load && field.ready && field.dopeOk ? (
            <section className="card" aria-labelledby="truing-heading">
              <h2 id="truing-heading">True your speed</h2>
              <TruingTool />
            </section>
          ) : null}
        </>
      ) : null}
    </>
  );
}

// ---------- Game and More ----------

export function GameScreen() {
  const state = useHoldState();
  const withheld = state === "blocked" || state === "disclaimer";
  return (
    <>
      <RigStrip />
      <PairNotice />
      {state === "blocked" ? <NoSolution /> : null}
      {state === "disclaimer" ? <DisclaimerPending /> : null}
      {withheld ? null : <GamePanel />}
    </>
  );
}

export function MorePanel() {
  return <SettingsPanel />;
}
