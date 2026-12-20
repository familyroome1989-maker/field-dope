import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ALL_CALIBERS, CALIBERS, COVERAGE_TIERS, GAME, GUNS, SPECIES_ROWS, calibersMatch, canonicalCaliber, compatibleLoads, chamberFromCalLabel, customGun, customLoad, effectiveLoadKind, libraryLoads, customLoadSpeedCheck, type LoadSpeedCheck, is223Family, type Chamber, type CustomGunData, type CustomLoadData, type LoadKind, filterGuns, filterLoads, makerCompletion, makerCounts, type Gun, type Load } from "./ballistics/catalog";
import { expansionBand, expansionInfo, expansionSourceText, isTargetOnlyLoad, userMinCaution } from "./ballistics/expansion";
import { atDist, angularFactor, nearZeroYd, effectiveMv, headwindFps, fmt, losDistance, muzzleEnergy, pointBlankAtZero, sightCorrection, solveCard, trueMuzzleVelocity, turretClicks, type DopeRow } from "./ballistics/solver";
import { Reticle } from "./components/Reticle";
import { HP_DISCLAIMER, checkPair, savedSpeedBlock, speedEntryCheck } from "./ballistics/safety";
import { APP_VERSION } from "./version";
import { dopeCsv, dopeLegend, pointBlankText, shareText } from "./exporting";
import { VERDICT_COUNT_KEYS, evaluateSuitability, topRecommendedNames, verdictCounts, verdictTone } from "./ballistics/suitability";
import { TrajectoryChart } from "./components/TrajectoryChart";
import { MeasureField } from "./components/MeasureField";
import { InfoTip } from "./components/InfoTip";
import { InputRow, TextField } from "./components/Clear";
import { WindCompass } from "./components/WindCompass";
import { STABILITY_UNKNOWN_NOTE } from "./ballistics/stability";
import { BORE_MAX_YD, BORE_MIN_YD, boreDistanceYd, boreSightOffset, type BoreUnit } from "./boreSight";
import { applyNote, minExpFor, pairBaseMv, pairChrono, pairMoa, pairState, pairTrueMv, selectGun, useField, zeroFor, type SuitRow } from "./model";
import { isNativeApp, shareNativeCard } from "./native";
import { boreTargetPdf, pocketCardPdf, readPocketCard } from "./printPdf";
import { printPdfDocument } from "./printing";
import { TABLE_RANGES, TABLE_STEPS, type ThemeChoice, newCustomId, sanitizeCustomGuns, sanitizeCustomLoads, emptyNote, exportBackup, hasSafeBackupData, parseBackup, readLoadTune, writeLoadTune, type GunNote, type SafeData } from "./storage";
import { type DistUnit, altLabel, displayAlt, displayDist, displayDrop, displayPressure, displayTemp, displayWind, distLabel, displayBand, displayMaxDist, dropLabel, parseDrop, parseAlt, parseDist, parsePressure, parseTemp, parseWind, pressureLabel, tempLabel, windLabel } from "./units";
import { FieldError, loadFieldConditions } from "./weather";
import { deleteCustomItemWithRigs, guidedCompare, guidedSetup, guidedSight, savedRigsUsing } from "./loadouts";
import { ScopePicker } from "./components/ScopePicker";
import { SearchSuggestions, suggestionsActive } from "./components/SearchSuggestions";
import { ActiveSavedRigCard, SaveToSafeCard, SavedRigsSection } from "./loadoutsPanel";
import { AlternateRigCard, OutOfRegionNotice } from "./components/HuntingNotices";
import { defaultSightHeightIn, effectiveOpticKind, opticMissingFields } from "./scopes";

export function speedTag(safe: SafeData, gun: Gun, load: Load, tempF: number): string {
  const saved = pairChrono(safe, gun.id, load.id, safe.notes[gun.id]);
  const em = effectiveMv(gun, load, tempF, saved);
  return " · " + Math.round(em.mv) + " fps · " + (em.source === "saved" ? "Chrono" : "Est.");
}

export function bandCovers(band: string, yd: number): boolean {
  const match = band.match(/(\d+)\s*[–-]\s*(\d+)/);
  if (!match) return false;
  return yd >= Number(match[1]) && yd <= Number(match[2]);
}

function topMatches(rows: SuitRow[]): SuitRow[] {
  return rows.filter((r) => r.verdict.startsWith("Recommended")).slice(0, 3);
}

export function SetupPanel() {
  const field = useField();
  const { settings, session, gun, load, loads, ammoBlocked } = field;
  const zeros = [25, 50, 100, 200];
  // Always browse the full firearm catalog on Rig > Firearm (My Safe lives in its own sibling sub-tab).
  const catalogGuns = field.allGuns.filter((g) => !field.safe.caliber || calibersMatch(g.cal, field.safe.caliber));
  const hasCatalogFilter = Boolean(field.safe.caliber || session.makerFilter !== "All");

  // A loaded saved rig is read-only here; it is edited only in My Safe.
  if (field.activeLoadout) {
    return (
      <ActiveSavedRigCard
        notices={
          <>
            <PairNotice />
            {gun ? (
              <div className={gun.std ? "rule std" : "rule modern"} role="note">
                {gun.std ? "Std-Pressure Only. High-pressure, +P, and hyper-velocity loads stay hidden." : "Modern firearm. High-pressure loads are allowed."}
              </div>
            ) : null}
          </>
        }
      />
    );
  }

  const tune = gun && load ? readLoadTune(field.safe, gun.id, load.id) : null;
  const minExpUser = load ? Boolean(field.safe.minExp[load.id]) : false;
  const hasAdvanced = Boolean(tune?.chronoMv || tune?.moa || minExpUser);

  return (
    <section className="card" aria-labelledby="setup-heading">
      <h2 id="setup-heading">Build a rig</h2>

      <h3 className="section-head">1. Firearm</h3>
      <TextField
        type="search"
        label="Search firearms"
        value={session.gunSearch}
        placeholder="e.g. Ruger or 700"
        disabled={settings.lockFirearm}
        onChange={(gunSearch) => field.setSession({ gunSearch })}
        complete={(t) => makerCompletion(t, makerCounts(catalogGuns).map((m) => m.maker))}
      />
      {suggestionsActive(session.gunSearch, settings.lockFirearm) ? (
        <SearchSuggestions
          items={filterGuns(catalogGuns, session.makerFilter, session.gunSearch)}
          ariaLabel="Firearm suggestions"
          noun="firearms"
          labelOf={(g) => (g.custom ? "Custom · " : "") + g.name}
          onPick={(g) => {
            selectGun(field, g.id);
            field.setSession({ gunSearch: "" });
          }}
        />
      ) : null}
      <label className={guidedSetup(settings.guidedHighlights, !!gun, !!load) === "firearm" ? "field guided-next" : "field"}>
        <span>Firearm</span>
        <InputRow label="firearm" show={session.gunId !== ""} disabled={settings.lockFirearm} onClear={() => selectGun(field, "")}>
          <select
            value={session.gunId}
            onChange={(e) => {
              selectGun(field, e.target.value);
              if (e.target.value) field.setSession({ gunSearch: "" });
            }}
            disabled={settings.lockFirearm}
          >
            <option value="">Select a firearm…</option>
            {withCurrent(filterGuns(catalogGuns, session.makerFilter, session.gunSearch), gun ? catalogGuns.find((g) => g.id === gun.id) : undefined).map((g) => (
              <option key={g.id} value={g.id}>
                {g.custom ? "Custom · " : ""}{g.name}
              </option>
            ))}
          </select>
        </InputRow>
      </label>
      {session.gunSearch.trim() || session.makerFilter !== "All" ? (
        <p className="list-count">{filterGuns(catalogGuns, session.makerFilter, session.gunSearch).length} firearms match. Open the Firearm list to pick one.</p>
      ) : null}
      {catalogGuns.length === 0 ? <p className="rule std">No firearms match the current caliber filter. Choose All Calibers below.</p> : null}
      <details className="catalog-filters" open={hasCatalogFilter}>
        <summary className="filter-summary">
          Filter by caliber or manufacturer{hasCatalogFilter ? " (active)" : ""}
        </summary>
        <div className="filter-body">
          <CaliberSelect locked={settings.lockFirearm} />
          <MakerSelect guns={catalogGuns} locked={settings.lockFirearm} />
        </div>
      </details>

      <h3 className="section-head">2. Ammo</h3>
      <TextField
        type="search"
        label="Search ammo"
        value={session.loadSearch}
        placeholder="e.g. ELD-X"
        disabled={!gun || settings.lockFirearm}
        onChange={(loadSearch) => field.setSession({ loadSearch })}
        complete={(t) => makerCompletion(t, loadMakers(loads))}
      />
      {gun && !ammoBlocked && suggestionsActive(session.loadSearch, settings.lockFirearm) ? (
        <SearchSuggestions
          items={filterLoads(loads, session.loadSearch)}
          ariaLabel="Ammo suggestions"
          noun="loads"
          labelOf={(l) => l.name + speedTag(field.safe, gun, l, field.tempF)}
          onPick={(l) => field.setSession({ loadId: l.id, loadSearch: "" })}
        />
      ) : null}
      <label className={guidedSetup(settings.guidedHighlights, !!gun, !!load) === "ammo" ? "field guided-next" : "field"}>
        <span>Ammo</span>
        <InputRow label="ammo" show={session.loadId !== ""} disabled={settings.lockFirearm} onClear={() => field.setSession({ loadId: "" })}>
          <select
            value={session.loadId === "" ? "" : session.loadId}
            onChange={(e) => field.setSession({ loadId: e.target.value || "", ...(e.target.value ? { loadSearch: "" } : {}) })}
            disabled={!gun || ammoBlocked || settings.lockFirearm}
          >
            <option value="">Select ammo…</option>
            {(ammoBlocked ? [] : withCurrent(filterLoads(loads, session.loadSearch), load ?? undefined)).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}{gun ? speedTag(field.safe, gun, l, field.tempF) : ""}
              </option>
            ))}
          </select>
        </InputRow>
      </label>
      <p className="hint">
        {!gun ? "Choose a firearm to see compatible loads." : ammoBlocked ? "No ammo in the current caliber filter." : filterLoads(loads, session.loadSearch).length + " of " + loads.length + " compatible loads shown"}
      </p>
      <PairNotice />
      {gun && load && field.dopeOk ? (
        <button type="button" className="ghost small setup-go-hold" onClick={() => field.setSession({ tab: "hold" })}>
          Go to Hold
        </button>
      ) : null}
      {field.twistUnchecked ? <p className="hint" role="note">{STABILITY_UNKNOWN_NOTE}</p> : null}
      {gun ? (
        <div className={gun.std ? "rule std" : "rule modern"} role="note">
          {gun.std ? "Std-Pressure Only. High-pressure, +P, and hyper-velocity loads stay hidden." : "Modern firearm. High-pressure loads are allowed."}
        </div>
      ) : null}

      {gun ? (() => {
        const note = field.noteFor(gun.id);
        const opticKind = effectiveOpticKind(note);
        const defaultSh = defaultSightHeightIn(gun, opticKind);
        // Before a scope is chosen, show the firearm's own turret unit and click, which is what the solver uses
        // (applyNote falls back to gun.unit / gun.click), e.g. 0.125 MOA, 0.1 MIL, or 1.0 MOA on a handgun.
        const rawGun = field.allGuns.find((g) => g.id === gun.id) ?? gun;
        const shownTurretUnit = note.turretUnit === "MOA" || note.turretUnit === "MIL" ? note.turretUnit : rawGun.unit;
        const shownDefaultClick = rawGun.click;
        return (
          <div className="setup-optic-box">
            <h3 className="section-head">3. Optic &amp; zero</h3>
            <ScopePicker
              opticKind={opticKind}
              scopeId={note.scopeId ?? ""}
              scopeName={note.scopeName ?? ""}
              preferredAdjUnit={settings.adjUnit}
              locked={settings.lockFirearm}
              onChange={(sel) => {
                if (settings.lockFirearm) return;
                field.updateNote(gun.id, {
                  opticKind: sel.opticKind,
                  scopeId: sel.scopeId,
                  scopeName: sel.scopeName,
                  ...(sel.turretUnit ? { turretUnit: sel.turretUnit } : {}),
                  ...(sel.clickSize != null ? { clickValue: String(sel.clickSize) } : {}),
                });
              }}
            />
            <div className="split">
              <label className="field">
                <span>Sight height (in — default {defaultSh})</span>
                <InputRow label="sight height" show={note.sightHeightIn !== ""} disabled={settings.lockFirearm} onClear={() => field.updateNote(gun.id, { sightHeightIn: "" })}>
                  <input
                    inputMode="decimal"
                    value={note.sightHeightIn}
                    disabled={settings.lockFirearm}
                    placeholder={String(defaultSh)}
                    onChange={(e) => field.updateNote(gun.id, { sightHeightIn: e.target.value })}
                  />
                </InputRow>
              </label>
              <label className="field">
                <span>Zero ({distLabel(settings.distUnit)} — default {settings.distUnit === "m" ? Math.round(displayDist(gun.zero, "m")) : gun.zero})</span>
                <InputRow label="zero" show={note.zeroYd !== ""} disabled={settings.lockFirearm} onClear={() => field.updateNote(gun.id, { zeroYd: "" })}>
                  <input
                    inputMode="decimal"
                    value={note.zeroYd ? String(Math.round(displayDist(parseFloat(note.zeroYd) || gun.zero, settings.distUnit) * 10) / 10) : ""}
                    disabled={settings.lockFirearm}
                    placeholder={String(settings.distUnit === "m" ? Math.round(displayDist(gun.zero, "m")) : gun.zero)}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (!raw) {
                        field.updateNote(gun.id, { zeroYd: "" });
                        return;
                      }
                      const n = parseFloat(raw);
                      if (Number.isFinite(n) && n > 0) {
                        field.updateNote(gun.id, { zeroYd: String(Math.round(parseDist(n, settings.distUnit) * 10) / 10) });
                      }
                    }}
                  />
                </InputRow>
              </label>
            </div>
            <fieldset className="choice">
              <legend>Quick zero ({distLabel(settings.distUnit)})</legend>
              <div className="seg" role="group" aria-label="Zero range">
                {zeros.map((z) => (
                  <button key={z} type="button" aria-pressed={Math.round(field.zeroYd) === z} disabled={settings.lockFirearm} onClick={() => field.updateNote(gun.id, { zeroYd: String(z) })}>
                    {settings.distUnit === "m" ? Math.round(displayDist(z, "m")) : z}
                  </button>
                ))}
              </div>
            </fieldset>
            {opticKind === "scoped" ? (
              <div className="split">
                <label className="field">
                  <span>Turret unit</span>
                  <select
                    value={shownTurretUnit}
                    disabled={settings.lockFirearm}
                    onChange={(e) => field.updateNote(gun.id, { turretUnit: e.target.value === "MIL" ? "MIL" : "MOA" })}
                  >
                    <option value="MOA">MOA</option>
                    <option value="MIL">MIL</option>
                  </select>
                </label>
                <label className="field">
                  <span>Click size (default {shownDefaultClick})</span>
                  <InputRow label="click size" show={note.clickValue !== ""} disabled={settings.lockFirearm} onClear={() => field.updateNote(gun.id, { clickValue: "" })}>
                    <input
                      inputMode="decimal"
                      value={note.clickValue}
                      disabled={settings.lockFirearm}
                      placeholder={String(shownDefaultClick)}
                      onChange={(e) => field.updateNote(gun.id, { clickValue: e.target.value })}
                    />
                  </InputRow>
                </label>
              </div>
            ) : null}
          </div>
        );
      })() : null}

      {gun && load ? (
        <>
          <dl className="facts">
            <div>
              <dt>Firearm</dt>
              <dd>
                {gun.cal} · {gun.barrel} in barrel · 1:{gun.twist} twist · sight {fmt(gun.sh, 2)} in
              </dd>
            </div>
            <div>
              <dt>Optic</dt>
              <dd>
                {effectiveOpticKind(field.noteFor(gun.id)) === "open"
                  ? "Open sights (holdover only)"
                  : (field.noteFor(gun.id).scopeName ? field.noteFor(gun.id).scopeName + " · " : "") + gun.scope}
              </dd>
            </div>
            <div>
              <dt>Load</dt>
              <dd>
                {load.wt} gr · {load.drag} BC {fmt(load.drag === "G7" ? load.g7 : load.g1, 3)} · {load.type}
                {field.card ? " · " + fmt(field.card.em.mv, 0) + " fps · " + (field.card.em.source === "saved" ? "Chrono" : "Est.") : ""}
              </dd>
            </div>
          </dl>
          {!settings.lockFirearm ? (
            <details className="safe-secondary advanced-tuning" open={hasAdvanced}>
              <summary className="section-head">Advanced tuning (chrono, accuracy, expansion)</summary>
              <LoadTuneFields key={gun.id + "|" + load.id} gunId={gun.id} loadId={load.id} loads={loads} />
            </details>
          ) : null}
          <SaveToSafeCard />
        </>
      ) : null}
      <div className="setup-footer-reset">
        <ClearAllButton />
      </div>
    </section>
  );
}

/** Wind, shot angle, compass, and weather. Lives in the Conditions sheet (opened from Hold, Card, and Rig). */
export function ConditionsFields() {
  const field = useField();
  const [banner, setBanner] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const weather = useWeatherFetch();
  const { settings, session } = field;
  return (
    <div className="conditions">
      {banner ? <p className={banner.tone === "error" ? "banner error" : "banner info"} role={banner.tone === "error" ? "alert" : "status"}>{banner.text}</p> : null}
      <div className="split cond-quick-actions">
        <button type="button" className="primary locate" onClick={() => void weather.run()} disabled={weather.locating || settings.lockWeather} aria-busy={weather.locating}>
          {weather.locating ? "Reading GPS and weather…" : settings.weatherSource === "manual" ? "Update weather now" : "Use My Location & Weather"}
        </button>
        <button
          type="button"
          className="ghost"
          disabled={settings.lockWeather}
          onClick={() => {
            field.useStandardConditions();
            setBanner({ tone: "info", text: "Using standard conditions (59°F, 0 ft, 29.92 inHg, 50% RH, 0 wind)." });
          }}
        >
          Use standard conditions
        </button>
      </div>
      {weather.note ? <p className={weather.tone === "error" ? "banner error" : "banner info"} role={weather.tone === "error" ? "alert" : "status"}>{weather.note}</p> : null}

      <h3 className="section-head">Atmosphere</h3>
      <div className="split">
        <div>
          <MeasureField
            label={"Temperature (" + tempLabel(settings.tempUnit) + ")"}
            internal={session.temp}
            digits={1}
            toDisplay={(n) => displayTemp(n, settings.tempUnit)}
            toInternal={(n) => parseTemp(n, settings.tempUnit)}
            onCommit={(temp) => field.editWeather({ temp })}
            disabled={settings.lockWeather}
          />
          <button type="button" className="ghost" disabled={settings.lockWeather} onClick={() => field.editWeather({ temp: session.temp.trim() === "" ? "-0" : String(-parseFloat(session.temp || "0")) })}>
            ± below zero
          </button>
        </div>
        <MeasureField
          label={"Altitude (" + altLabel(settings.distUnit) + ")"}
          internal={session.alt}
          digits={0}
          toDisplay={(n) => displayAlt(n, settings.distUnit)}
          toInternal={(n) => parseAlt(n, settings.distUnit)}
          onCommit={(alt) => field.editWeather({ alt })}
          disabled={settings.lockWeather}
        />
      </div>
      <div className="split">
        <MeasureField
          label={"Barometric pressure (" + pressureLabel(settings.pressureUnit) + ")"}
          internal={session.pressure}
          digits={settings.pressureUnit === "hPa" ? 0 : 2}
          toDisplay={(n) => displayPressure(n, settings.pressureUnit)}
          toInternal={(n) => parsePressure(n, settings.pressureUnit)}
          onCommit={(pressure) => field.editWeather({ pressure })}
          disabled={settings.lockWeather}
        />
        <MeasureField
          label="Humidity (%)"
          internal={session.humidity}
          digits={0}
          toDisplay={(n) => n}
          toInternal={(n) => Math.max(0, Math.min(100, n))}
          onCommit={(humidity) => field.editWeather({ humidity })}
          disabled={settings.lockWeather}
        />
      </div>
      <p className="hint">
        Blank atmosphere fields default to standard sea-level conditions (59°F, 0 ft, 29.92 inHg).
        {field.densityAlt != null && Number.isFinite(field.densityAlt) ? " Density altitude " + fmt(displayAlt(field.densityAlt, settings.distUnit), 0) + " " + altLabel(settings.distUnit) + "." : ""}
      </p>
      {field.clampedFields.length ? <p className="hint">Limited to a sane range: {field.clampedFields.join(", ")}.</p> : null}

      <h3 className="section-head">Wind &amp; shot angle</h3>
      <div className="split">
        <MeasureField
          label={"Wind speed (" + windLabel(settings.windUnit) + ")"}
          internal={session.wind}
          digits={1}
          toDisplay={(n) => displayWind(n, settings.windUnit)}
          toInternal={(n) => parseWind(n, settings.windUnit)}
          onCommit={(wind) => field.editWeather({ wind })}
          disabled={settings.lockWeather}
        />
        <div>
          <fieldset className="choice">
            <legend>Shot angle</legend>
            <div className="seg" role="group" aria-label="Uphill or downhill">
              {(["down", "level", "up"] as const).map((side) => (
                <button
                  key={side}
                  type="button"
                  aria-pressed={(side === "level" && field.incline === 0) || (side === "up" && field.incline > 0) || (side === "down" && field.incline < 0)}
                  onClick={() => {
                    const mag = Math.min(45, Math.abs(field.incline) || 15);
                    field.setSession({ incline: side === "level" ? "0" : side === "up" ? String(mag) : String(-mag) });
                  }}
                >
                  {side === "down" ? "Downhill" : side === "level" ? "Level" : "Uphill"}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="field">
            <span>Angle 0–45°</span>
            <InputRow label="angle" show={field.incline !== 0} onClear={() => field.setSession({ incline: "0" })}>
              <input
                inputMode="decimal"
                value={String(Math.min(45, Math.abs(field.incline) || 0))}
                onChange={(e) => {
                  const mag = Math.max(0, Math.min(45, parseFloat(e.target.value) || 0));
                  const sign = field.incline < 0 ? -1 : field.incline > 0 ? 1 : 0;
                  field.setSession({ incline: String(sign * mag) });
                }}
              />
            </InputRow>
          </label>
        </div>
      </div>
      <input className="slider" type="range" min={-45} max={45} value={field.incline} onChange={(e) => field.setSession({ incline: e.target.value })} aria-label="Shot angle from downhill to uphill" />
      <p className="hint">{field.incline < 0 ? "Downhill " + fmt(field.incline, 0) + "° (treestand)." : field.incline > 0 ? "Uphill +" + fmt(field.incline, 0) + "°." : "Level shot."} Drop uses cos of the angle.</p>
      <WindCompass
        shooting={session.shootingDeg}
        windFrom={session.windFromDeg}
        onShooting={(deg) => field.editShooting(deg)}
        onWindFrom={(deg) => field.editWindFrom(deg)}
        lockShooting={settings.lockCompass}
        lockWind={settings.lockWeather}
        showEnable={settings.compassMode === "live" && !session.compassOverride && !field.compassTracking}
        onEnable={() => {
          field.enableLiveCompass().then((message) => {
            if (message) setBanner({ tone: "error", text: message });
          });
        }}
      />
      <div className="badge-row">
        {settings.compassMode === "live" && session.compassOverride ? (
          <>
            <span className="pill warn">Manual Override</span>
            <button type="button" className="ghost" onClick={() => field.resumeCompass()} disabled={settings.lockCompass}>Resume Live</button>
          </>
        ) : null}
        {settings.weatherSource === "auto" && session.weatherOverride ? (
          <>
            <span className="pill warn">Manual Override</span>
            <button type="button" className="ghost" onClick={() => field.resumeWeather()} disabled={settings.lockWeather}>Resume Live</button>
          </>
        ) : null}
        {settings.lockFirearm || settings.lockWeather || settings.lockCompass ? <span className="lock-note">Locked in More</span> : null}
      </div>
      <p className="hint">
        Relative wind {fmt(field.windDeg, 0)}° · drift {field.drift}.
      </p>
      <BasisToggle />
    </div>
  );
}

/** Trajectory chart with the vital zone and point-blank range (hunting), or the plain curve (range mode). */
export function ChartTool() {
  const field = useField();
  const { settings, card, mpbr, series } = field;
  if (!series || !card) return null;
  if (settings.appMode !== "hunting") {
    return <TrajectoryChart points={series.points} floor={series.floor} ceiling={series.ceiling} zeroYd={field.zeroYd} maxYd={field.maxYd} distUnit={settings.distUnit} />;
  }
  return (
    <div>
      <div className="split">
        {field.targetGame ? <LockedVitalZone /> : <VitalZoneField />}
        <p className="metric-inline">
          <strong>{mpbr == null ? "—" : (field.mpbrDetail?.capped ? "> " : "") + fmt(displayDist(mpbr, settings.distUnit), 0)}</strong>
          <span>Point-blank {distLabel(settings.distUnit)} (your zero)</span>
        </p>
      </div>
      <TrajectoryChart points={series.points} floor={series.floor} ceiling={series.ceiling} zeroYd={field.zeroYd} maxYd={field.maxYd} vitalIn={field.vital} distUnit={settings.distUnit} />
      <PointBlankLine />
      <p className="hint">Shaded band is the vital zone around the line of sight. The dashed mark is your zero.</p>
    </div>
  );
}

/** Expansion verdict at the impact speed. Never promises expansion. */
/**
 * part "alert": render only the marginal / not-expected cautions (pinned above the Hold distance).
 * part "info": render only the non-warning notes (within range, not applicable, small game not required), shown lower on Hold.
 */
export function ExpansionNote({ impactFps, atYd, part = "all" }: { impactFps: number; atYd?: number; part?: "all" | "alert" | "info" }) {
  const field = useField();
  const info = field.expInfo;
  const du = field.settings.distUnit;
  if (!info) return null;
  const b = expansionBand(info, impactFps, field.minExp?.user ? field.minExp.fps : null);
  const v = fmt(impactFps, 0);
  const at = atYd != null ? " at " + fmt(displayDist(atYd, du), 0) + " " + distLabel(du) : "";
  // Today's animal that does not need bullet expansion (Squirrel, Rabbit, other small game): no marginal or
  // not-expected expansion caution, which would contradict its ethical range. Warnings stay for game that needs
  // expansion and when no animal is picked.
  const today = field.settings.appMode === "hunting" ? field.targetGame : null;
  const todaySp = today ? SPECIES_ROWS.find((r) => r[0] === today.name) : undefined;
  if (today && todaySp && todaySp[3] === 0 && b.band !== "na") {
    if (part === "alert") return null;
    return <p className="hint"><strong>Expansion:</strong> not required for {today.name}.</p>;
  }
  const alert = b.band === "notExpected" || b.band === "marginal";
  if (part === "alert" && !alert) return null;
  if (part === "info" && alert) return null;
  if (b.band === "na") return <p className="hint"><strong>Expansion:</strong> not an expanding bullet, so expansion does not apply.</p>;
  const limit = field.minExp && field.minExp.fps > 0 ? (Number.isFinite(field.expLimitYd) ? " Expansion limit about " + fmt(displayMaxDist(field.expLimitYd, du), 0) + " " + distLabel(du) + "." : " Above the expansion speed for the whole table.") : "";
  const who = info.estimate ? "conservative estimate (no maker figure)" : "maker's minimum";
  if (b.band === "notExpected") return <p className="rule std"><strong>Expansion{at}:</strong> not expected. {v} fps impact is below the {who} of {fmt(info.floor, 0)} fps.{limit}</p>;
  if (b.band === "marginal") return <p className="rule caution"><strong>Expansion{at}:</strong> marginal. {v} fps impact is close to the {who} of {fmt(info.floor, 0)} fps. The bullet may not open reliably.{limit}</p>;
  return <p className="hint"><strong>Expansion{at}:</strong> {b.label.toLowerCase()} at {v} fps impact.{limit} Lab-tested figure; expansion is never guaranteed in an animal.</p>;
}

/** Today's animal and its built-in vital zone, shown in place of the editable vital zone. */
export function LockedVitalZone() {
  const game = useField().targetGame;
  if (!game) return null;
  return <p className="summary locked-vital"><strong>Vital zone:</strong> {game.vitalZoneIn} in ({game.name})</p>;
}

/** "Hunting today": pick the one animal hunted today. Its vital zone is used on Hold and Chart. */
export function HuntingTodayPicker() {
  const field = useField();
  const region = field.session.region;
  // Only animals in the chosen region are listed; today's animal stays listed even when it is from another region.
  const inRegion = region === "All" ? field.todayGame : field.todayGame.filter((g) => g.region === region);
  const pool = field.targetGame && !inRegion.some((g) => g.id === field.targetGame!.id) ? [...inRegion, field.targetGame] : inRegion;
  const choices = [...pool].sort((a, b) => a.name.localeCompare(b.name));
  const value = field.targetGame?.id ?? "";
  return (
    <label className="field hunting-today">
      <span>Hunting today</span>
      <select value={value} onChange={(e) => field.setSession({ targetGameId: e.target.value })}>
        <option value="">Choose today's animal…</option>
        {choices.map((g) => (
          <option key={g.id} value={g.id}>{g.name}</option>
        ))}
      </select>
    </label>
  );
}

/** Vital zone size with its 2–24 in range shown, and a note when a typed value is kept inside it. */
export function VitalZoneField() {
  const field = useField();
  // The field may stay blank while editing or after its X; a blank left on blur goes back to the 6 in default.
  return <MeasureField label="Vital zone size (in)" internal={field.session.vitalIn} digits={1} toDisplay={(n) => n} toInternal={(n) => Math.max(2, Math.min(24, n))} range={[2, 24]} rangeUnit="in" placeholder="6" clearKeepsFocus onCommit={(vitalIn) => field.setSession({ vitalIn })} onLeaveEmpty={() => field.setSession({ vitalIn: "6" })} />;
}

export function PointBlankLine() {
  const field = useField();
  const pb = field.mpbrDetail;
  if (!pb) return <p className="hint pb-line">Point-blank range shows once a firearm, load, and conditions are set.</p>;
  return <p className="summary pb-line"><strong>Point-blank:</strong> {pointBlankText(pb, field.vital, field.settings.distUnit)}</p>;
}

export function TableTool() {
  const field = useField();
  const { rows, gun, settings } = field;
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const [opts, setOpts] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  if (!gun) return null;
  const isOpenSights = field.activeLoadout ? field.activeLoadout.opticKind === "open" : effectiveOpticKind(field.noteFor(gun.id)) === "open";
  // Expansion only matters on game: no shading in range (paper / steel) mode.
  const shadeFps = field.minExp && field.expInfo ? Math.max(field.expInfo.appMin, field.minExp.user && field.minExp.fps > 0 ? field.minExp.fps : 0) : 0;
  const beyond = (row: DopeRow) => settings.appMode === "hunting" && shadeFps > 0 && row.velocity < shadeFps;
  return (
    <div>
      <div className="table-bar table-bar-top">
        <span className="table-summary">
          {"Out to " + fmt(displayDist(field.maxYd, settings.distUnit), 0) + " " + distLabel(settings.distUnit) + " · every " + fmt(displayDist(field.stepYd, settings.distUnit), 0) + " " + distLabel(settings.distUnit)}
        </span>
        <span className="table-bar-actions">
          <button type="button" className="ghost small" aria-expanded={opts} aria-controls="table-options" onClick={() => setOpts((v) => !v)}>{opts ? "Done" : "Table options"}</button>
          <button type="button" className="ghost small" aria-pressed={full} onClick={() => setFull((v) => !v)}>{full ? "Fewer columns" : "All columns"}</button>
        </span>
      </div>
      {opts ? (
        <div className="table-options" id="table-options">
        <fieldset className="choice">
          <legend>Table out to ({distLabel(settings.distUnit)})</legend>
          <div className="seg wrap" role="group" aria-label="Table length">
            {TABLE_RANGES.map((r) => (
              <button key={r} type="button" aria-pressed={field.maxYd === r} onClick={() => field.setSession({ maxRange: String(r) })}>
                {settings.distUnit === "m" ? Math.round(displayDist(r, "m")) : r}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="choice">
          <legend>Step</legend>
          <div className="seg" role="group" aria-label="Table step">
            {TABLE_STEPS.map((s) => (
              <button key={s} type="button" aria-pressed={field.stepYd === s} onClick={() => field.setSession({ tableStep: String(s) })}>
                {settings.distUnit === "m" ? fmt(displayDist(s, "m"), 0) : s}
              </button>
            ))}
          </div>
        </fieldset>
        <BasisToggle />
        <div className="split">
          <button type="button" className="ghost" onClick={() => setOpen(true)}>
            Print / Save PDF
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              const csv = dopeCsv({ ...field, openSights: isOpenSights });
              void shareText(csv, "field-dope-table.csv", "text/csv").then((r) => setNote(r === "copied" ? "Copied the table as CSV." : r === "failed" ? "Couldn't export. Try Print / Save PDF." : null));
            }}
          >
            Export CSV
          </button>
        </div>
        {note ? <p className="hint">{note}</p> : null}
        {open ? <PocketModal onClose={() => setOpen(false)} /> : null}
        </div>
      ) : null}
      {!full ? (
        <div className="table-scroll compact-table">
          <table>
            <thead>
              <tr>
                <th>{distLabel(settings.distUnit)}</th>
                <th>Up {settings.adjUnit}</th>
                {!isOpenSights ? <th>Clicks</th> : null}
                <th>Wind {settings.adjUnit}</th>
                <th>fps</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const elevTurret = (row.elev * angularFactor(gun.unit)) / angularFactor(settings.adjUnit);
                const zero = Math.abs(row.yards - field.zeroYd) < 0.5;
                return (
                  <tr key={row.yards} className={[beyond(row) ? "beyond-exp" : "", zero ? "zero-row" : ""].join(" ").trim() || undefined}>
                    <td>{fmt(displayDist(row.yards, settings.distUnit), 0)}</td>
                    <td className="num-elev">{fmt(row.elev, 2)}</td>
                    {!isOpenSights ? <td>{fmt(turretClicks(elevTurret, gun.click), 0)}</td> : null}
                    <td className="num-wind">{fmt(row.windHold, 2)}</td>
                    <td>{fmt(row.velocity, 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className={full ? "table-scroll dope-table open" : "table-scroll dope-table"}>
        <table>
          <thead>
            <tr>
              <th>{distLabel(settings.distUnit)}</th>
              <th>fps</th>
              <th>ft-lb</th>
              <th>Drop</th>
              <th>{settings.adjUnit}</th>
              {!isOpenSights ? <th>Clicks</th> : null}
              <th>Drift</th>
              <th>Wind</th>
              <th>TOF s</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const elevTurret = (row.elev * angularFactor(gun.unit)) / angularFactor(settings.adjUnit);
              return (
                <tr key={row.yards} className={beyond(row) ? "beyond-exp" : undefined}>
                  <td>{fmt(displayDist(row.yards, settings.distUnit), 0)}</td>
                  <td>{fmt(row.velocity, 1)}</td>
                  <td>{fmt(row.energy, 0)}</td>
                  <td>{fmt(displayDrop(row.dropIn, settings.distUnit), 2)}</td>
                  <td>{fmt(row.elev, 2)}</td>
                  {!isOpenSights ? <td>{fmt(turretClicks(elevTurret, gun.click), 0)}</td> : null}
                  <td>{fmt(displayDrop(row.driftIn, settings.distUnit), 2)}</td>
                  <td>{fmt(row.windHold, 2)}</td>
                  <td>{fmt(row.time, 3)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {settings.appMode === "hunting" && field.minExp && field.minExp.fps > 0 ? <p className="hint"><strong>Expansion limit {Number.isFinite(field.expLimitYd) ? "about " + fmt(displayMaxDist(field.expLimitYd, settings.distUnit), 0) + " " + distLabel(settings.distUnit) : "beyond the table"}.</strong> Shaded rows are below {fmt(shadeFps, 0)} fps, {field.minExp.user && field.expInfo && field.minExp.fps > field.expInfo.appMin ? "the minimum expansion speed you set" : field.expInfo?.estimate ? "a conservative estimate plus a safety margin (no maker figure)" : "the bullet maker's minimum plus a safety margin"}.</p> : null}
      <p className="hint">{dopeLegend({ distUnit: settings.distUnit, adjUnit: settings.adjUnit, click: gun.click, turretUnit: gun.unit, energy: true, shaded: settings.appMode === "hunting" && field.minExp != null && field.minExp.fps > 0, openSights: isOpenSights })}</p>
    </div>
  );
}


export function CompareTool({ onOpenConditions }: { onOpenConditions?: () => void } = {}) {
  const field = useField();
  const { compareGun, compareLoad, compareLoads, compareCard, compareSuit, compareMpbr, card, suit, mpbr, gun, load, settings, maxYd } = field;
  if (!gun || !load) return <p>Select a firearm and ammo in Rig &gt; Firearm, then pick a second firearm to compare.</p>;
  // The current firearm and load are always the first round; the second round starts blank and is never auto-filled.
  // Same firearm: the load already in use is left out of the second list; a different firearm may use the same ammo.
  const secondLoads = compareGun && compareGun.id === gun.id ? compareLoads.filter((l) => l.id !== load.id) : compareLoads;
  const second = compareLoad && secondLoads.includes(compareLoad) ? compareLoad : null;
  const clearCompare = () => field.setSession({ compareGunId: "", compareLoadId: "" });

  // When weather hasn't been entered yet (e.g. Start blank in Manual mode), solve Compare at ICAO standard air
  // (59 °F, sea level, 29.92 inHg) so the table still shows useful numbers instead of dashes.
  const usingStdAir = !field.ready && field.dopeOk;
  const stdTemp = 59;
  const stdAlt = 0;
  const stdPressure = 29.92;
  const stdHumidity = 50;
  const effTemp = usingStdAir ? stdTemp : field.tempF;
  const effWind = usingStdAir ? 0 : field.windMph;
  const effHead = usingStdAir ? 0 : headwindFps(field.windMph, field.windDeg);

  const tunedMain = (() => {
    const moa = pairMoa(field.safe, gun.id, load.id);
    return moa ? { ...gun, group: moa } : gun;
  })();
  const tunedSecond = (() => {
    if (!compareGun || !second) return compareGun;
    const moa = pairMoa(field.safe, compareGun.id, second.id);
    return moa ? { ...compareGun, group: moa } : compareGun;
  })();
  const mainMv = pairChrono(field.safe, gun.id, load.id, field.safe.notes[gun.id]);
  const secondMv = compareGun && second ? pairChrono(field.safe, compareGun.id, second.id, field.safe.notes[compareGun.id]) : null;
  const mainZero = zeroFor(gun, field.safe.notes[gun.id]);
  const secondZero = compareGun ? zeroFor(compareGun, field.safe.notes[compareGun.id]) : 100;

  const effCard = usingStdAir
    ? solveCard({
        gun: tunedMain,
        load,
        tempF: stdTemp,
        altFt: stdAlt,
        pressureInHg: stdPressure,
        zeroYd: mainZero,
        maxYd: Math.ceil(losDistance(maxYd, field.incline, field.distBasis)),
        windMph: 0,
        windDirDeg: field.windDeg,
        unit: settings.adjUnit,
        customMv: mainMv,
        inclineDeg: field.incline,
        humidity: stdHumidity,
      })
    : card;

  const effCompareCard = usingStdAir
    ? (field.compareOk && compareGun && second
        ? solveCard({
            gun: tunedSecond ?? compareGun,
            load: second,
            tempF: stdTemp,
            altFt: stdAlt,
            pressureInHg: stdPressure,
            zeroYd: secondZero,
            maxYd: Math.ceil(losDistance(maxYd, field.incline, field.distBasis)),
            windMph: 0,
            windDirDeg: field.windDeg,
            unit: settings.adjUnit,
            customMv: secondMv,
            inclineDeg: field.incline,
            humidity: stdHumidity,
          })
        : null)
    : compareCard;

  const effSuit = usingStdAir
    ? (() => {
        const me = minExpFor(field.safe, load);
        return evaluateSuitability(tunedMain, load, stdTemp, stdAlt, mainZero, stdPressure, mainMv, field.incline, stdHumidity, me.user ? me.fps : null, effHead);
      })()
    : suit;

  const effCompareSuit = usingStdAir
    ? (field.compareOk && compareGun && second
        ? (() => {
            const me = minExpFor(field.safe, second);
            return evaluateSuitability(tunedSecond ?? compareGun, second, stdTemp, stdAlt, secondZero, stdPressure, secondMv, field.incline, stdHumidity, me.user ? me.fps : null, effHead);
          })()
        : [])
    : compareSuit;

  const effMpbr = usingStdAir
    ? pointBlankAtZero(gun, load, stdTemp, stdAlt, field.vital, mainZero, stdPressure, mainMv, stdHumidity, effHead)?.farYd ?? null
    : mpbr;

  const effCompareMpbr = usingStdAir
    ? (field.compareOk && compareGun && second
        ? pointBlankAtZero(compareGun, second, stdTemp, stdAlt, field.vital, secondZero, stdPressure, secondMv, stdHumidity, effHead)?.farYd ?? null
        : null)
    : compareMpbr;

  const row = (solved: NonNullable<typeof card> | null, wt: number, at: number) => {
    if (!solved) return null;
    const p = atDist(solved.sol.traj, at * 3);
    const cross = effWind * Math.sin((field.windDeg * Math.PI) / 180);
    const lag = p.t - (at * 3) / solved.em.mv;
    return { drop: p.n * 12, drift: cross * 1.46667 * lag * 12, energy: muzzleEnergy(wt, p.v) };
  };
  const yard = Math.min(maxYd, 300);
  // The trajectory is along the line of sight; convert the shown distance the same way the DOPE table does.
  const yardLos = losDistance(yard, field.incline, field.distBasis);
  const a = effCard ? row(effCard, load.wt, yardLos) : null;
  const b = effCompareCard ? row(effCompareCard, second?.wt ?? 0, yardLos) : null;
  const cp = field.comparePair;
  const top = (rows: SuitRow[]) => {
    // Always the full game library: a saved My Game shortlist no longer narrows Compare.
    const result = topRecommendedNames(rows, "all", NO_GAME_FILTER);
    if (result.note) return result.note;
    if (!result.names.length) return "None";
    return (
      <>
        {result.names.map((n, i) => (
          <div key={n}>{i + 1}. {n}</div>
        ))}
      </>
    );
  };
  return (
    <div>
      <p className="hint">First: {gun.name} · {load.name}</p>
      <label className={guidedCompare(settings.guidedHighlights, true, !!compareGun, !!second) === "compare-firearm" ? "field guided-next" : "field"}>
        <span>Compare firearm</span>
        <InputRow label="compare firearm" show={!!compareGun} onClear={clearCompare}>
        <select value={compareGun?.id ?? ""} onChange={(e) => {
          // Changing the firearm clears the compare ammo; nothing is filled in for you.
          field.setSession({ compareGunId: e.target.value, compareLoadId: "" });
        }}>
          <option value="">Select a firearm…</option>
          {field.allGuns.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        </InputRow>
      </label>
      <label className={guidedCompare(settings.guidedHighlights, true, !!compareGun, !!second) === "compare-ammo" ? "field guided-next" : "field"}>
        <span>Compare ammo</span>
        <InputRow label="compare ammo" show={!!second} onClear={() => field.setSession({ compareLoadId: "" })}>
        <select value={second?.id ?? ""} disabled={!compareGun} onChange={(e) => field.setSession({ compareLoadId: e.target.value || "" })}>
          <option value="">Select ammo…</option>
          {compareGun ? secondLoads.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}{speedTag(field.safe, compareGun, l, field.tempF)}
            </option>
          )) : null}
        </select>
        </InputRow>
      </label>
      <button type="button" className="ghost clear-all" onClick={clearCompare} disabled={!compareGun && !second}>
        ✕ Clear compare
      </button>
      {!compareGun ? <p className="hint">Pick a firearm to compare.</p> : !second ? <p className="hint">Pick ammo to compare.</p> : (
      <>
      {cp?.blocked ? (
        <div className="alert block" role="alert">
          <p className="alert-head"><span aria-hidden="true">⛔</span> BLOCKED · NO SOLUTION</p>
          <p>{withNoDope(cp.blockReason)}</p>
        </div>
      ) : null}
      {cp && !cp.blocked && cp.needsDisclaimer ? (
        <div className="alert caution" role="alert">
          <p className="alert-head"><span aria-hidden="true">⚠</span> CAUTION: HIGH-PRESSURE LOAD</p>
          <p>This is a high-pressure, +P, or hyper-velocity load on a firearm you added. The app can't know what your firearm is rated for. No comparison is shown until you accept.</p>
          <p>{HP_DISCLAIMER}</p>
          <button type="button" className="danger" onClick={() => field.setSafe((prev) => ({ ...prev, hpAccepted: [...new Set([...prev.hpAccepted, compareGun.id])] }))}>I accept for this firearm</button>
        </div>
      ) : null}
      {cp && !cp.blocked && !cp.needsDisclaimer && cp.cautions.length ? (
        <div className="alert caution" role="note">
          <p className="alert-head"><span aria-hidden="true">⚠</span> CAUTION ({compareGun.name})</p>
          {cp.cautions.map((c) => (
            <p key={c}>{c}</p>
          ))}
        </div>
      ) : null}
      {usingStdAir ? (
        <p className="hint">
          Using standard air (59 °F, sea level, 29.92 inHg).{" "}
          {onOpenConditions ? <button type="button" className="link" onClick={onOpenConditions}>Set conditions</button> : null}
        </p>
      ) : null}
      <div className="table-scroll" style={{ display: "block" }}>
        <table className="compare">
          <thead>
            <tr>
              <th></th>
              <th>{gun.name}</th>
              <th>{compareGun.name}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Load</td>
              <td>{load.name}{speedTag(field.safe, gun, load, effTemp)}</td>
              <td>{second.name}{speedTag(field.safe, compareGun, second, effTemp)}</td>
            </tr>
            <tr>
              <td>Drop ({dropLabel(settings.distUnit)}) at {fmt(displayDist(yard, settings.distUnit), 0)} {distLabel(settings.distUnit)}{field.incline && field.distBasis === "horizontal" ? " (horizontal)" : ""}</td>
              <td>{a ? fmt(displayDrop(a.drop, settings.distUnit), 2) : "—"}</td>
              <td>{b ? fmt(displayDrop(b.drop, settings.distUnit), 2) : "—"}</td>
            </tr>
            <tr>
              <td>Drift ({dropLabel(settings.distUnit)})</td>
              <td>{a ? fmt(displayDrop(a.drift, settings.distUnit), 2) : "—"}</td>
              <td>{b ? fmt(displayDrop(b.drift, settings.distUnit), 2) : "—"}</td>
            </tr>
            <tr>
              <td>Energy (ft-lb)</td>
              <td>{a ? fmt(a.energy, 0) : "—"}</td>
              <td>{b ? fmt(b.energy, 0) : "—"}</td>
            </tr>
            {settings.appMode === "hunting" ? (
            <tr>
              <td>Point-blank ({distLabel(settings.distUnit)})</td>
              <td>{effMpbr == null ? "—" : fmt(displayDist(effMpbr, settings.distUnit), 0)}</td>
              <td>{effCompareMpbr == null ? "—" : fmt(displayDist(effCompareMpbr, settings.distUnit), 0)}</td>
            </tr>
            ) : null}
            {settings.appMode === "hunting" ? (
            <tr>
              <td>Top 3</td>
              <td>{top(effSuit)}</td>
              <td>{top(effCompareSuit)}</td>
            </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      </>
      )}
    </div>
  );
}

export function SightTool() {
  const field = useField();
  const { session, gun, settings } = field;
  if (!gun) return null;
  // session.sightRange is stored in yards (the field above converts for display).
  const rangeYd = parseFloat(session.sightRange) || 100;
  // Offsets are typed in the display unit (cm when distances are in meters) and worked in inches.
  const vertical = parseDrop(Math.abs(parseFloat(session.sightLow) || 0), settings.distUnit);
  const horizontal = parseDrop(Math.abs(parseFloat(session.sightRight) || 0), settings.distUnit);
  // No click advice until all three fields are filled in (they start blank, with gray examples only).
  const filled = (v: string) => v.trim() !== "" && Number.isFinite(parseFloat(v));
  // A blank offset counts as 0 once the group distance and at least one offset (vertical or horizontal) are entered,
  // so a single-axis miss does not need a typed 0 on the other axis.
  const sightReady = filled(session.sightRange) && parseFloat(session.sightRange) > 0 && (filled(session.sightLow) || filled(session.sightRight));
  const cm = dropLabel(settings.distUnit) === "cm";
  const nextSight = guidedSight(settings.guidedHighlights, true, session.sightRange, session.sightLow, session.sightRight);
  const up = sightCorrection(session.sightVert, vertical, rangeYd, gun.click, gun.unit);
  const side = sightCorrection(session.sightHoriz, horizontal, rangeYd, gun.click, gun.unit);
  // Open sights have no turrets: show the measured offsets and iron-sight guidance instead of dial clicks.
  const isOpenSights = field.activeLoadout ? field.activeLoadout.opticKind === "open" : effectiveOpticKind(field.noteFor(gun.id)) === "open";
  const unitLabel = dropLabel(settings.distUnit);
  const vShown = fmt(displayDrop(vertical, settings.distUnit), 1);
  const hShown = fmt(displayDrop(horizontal, settings.distUnit), 1);
  const wantVert = session.sightVert === "high" ? "down" : "up";
  const wantHoriz = session.sightHoriz === "right" ? "left" : "right";
  return (
    <div>
      <p className="hint">{isOpenSights ? "Enter where the group hit the target. The card shows how far to move your sights." : "Enter where the group hit the target. The card tells you which way to dial."}</p>
      <div className={nextSight === "sight-distance" ? "guided-next" : undefined}>
      <MeasureField
        label={"Group distance (" + distLabel(settings.distUnit) + ")"}
        internal={session.sightRange}
        digits={0}
        toDisplay={(n) => displayDist(n, settings.distUnit)}
        toInternal={(n) => parseDist(n, settings.distUnit)}
        onCommit={(sightRange) => field.setSession({ sightRange })}
        placeholder="e.g. 100"
      />
      </div>
      <div className="split sight-offset-row">
        <label className={nextSight === "sight-vertical" ? "field guided-next" : "field"}>
          <span>Vertical offset ({dropLabel(settings.distUnit)})</span>
          <InputRow label="vertical miss" show={session.sightLow !== ""} onClear={() => field.setSession({ sightLow: "" })}><input inputMode="decimal" value={session.sightLow} placeholder={cm ? "e.g. 6" : "e.g. 2.5"} onChange={(e) => field.setSession({ sightLow: e.target.value.replace("-", "") })} /></InputRow>
        </label>
        <div className="seg" role="group" aria-label="High or low">
          <button type="button" aria-pressed={session.sightVert === "high"} onClick={() => field.setSession({ sightVert: "high" })}>High</button>
          <button type="button" aria-pressed={session.sightVert === "low"} onClick={() => field.setSession({ sightVert: "low" })}>Low</button>
        </div>
      </div>
      <div className="split sight-offset-row">
        <label className={nextSight === "sight-horizontal" ? "field guided-next" : "field"}>
          <span>Horizontal offset ({dropLabel(settings.distUnit)})</span>
          <InputRow label="horizontal miss" show={session.sightRight !== ""} onClear={() => field.setSession({ sightRight: "" })}><input inputMode="decimal" value={session.sightRight} placeholder={cm ? "e.g. 2.5" : "e.g. 1"} onChange={(e) => field.setSession({ sightRight: e.target.value.replace("-", "") })} /></InputRow>
        </label>
        <div className="seg" role="group" aria-label="Right or left">
          <button type="button" aria-pressed={session.sightHoriz === "right"} onClick={() => field.setSession({ sightHoriz: "right" })}>Right</button>
          <button type="button" aria-pressed={session.sightHoriz === "left"} onClick={() => field.setSession({ sightHoriz: "left" })}>Left</button>
        </div>
      </div>
      {!sightReady ? <p className="hint">{isOpenSights ? "Fill in the group distance and at least one offset to see your sight adjustment." : "Fill in the group distance and at least one offset to see your clicks."} A blank offset counts as 0.</p> : isOpenSights ? (
      <div className="open-sight-adjust">
        <div className="hero-holds">
          <article>
            <p>{vShown} {unitLabel}</p>
            <h3>{vertical < 0.05 ? "On vertically" : session.sightVert === "high" ? "High" : "Low"} · move impact {wantVert}</h3>
          </article>
          <article>
            <p>{hShown} {unitLabel}</p>
            <h3>{horizontal < 0.05 ? "On horizontally" : session.sightHoriz === "right" ? "Right" : "Left"} · move impact {wantHoriz}</h3>
          </article>
        </div>
        <p className="hint" role="note">Open sights: move rear sight in the direction you want impact to move (or front sight opposite) — no turret clicks.</p>
      </div>
      ) : (
      <div className="hero-holds">
        <article>
          <p>{fmt(up.clicks, 0)}</p>
          <h3>Dial {up.dial} · {gun.click} {gun.unit}</h3>
        </article>
        <article>
          <p>{fmt(side.clicks, 0)}</p>
          <h3>Dial {side.dial} · {gun.click} {gun.unit}</h3>
        </article>
      </div>
      )}
    </div>
  );
}

/**
 * Short-range bore-sighting assistant (Range mode, Sight-in). Shows how far above the bore / laser mark the
 * crosshair goes at a short indoor distance so the rifle is on paper for the planned zero.
 */
export function BoreSightAssistant() {
  const field = useField();
  const { gun, load, settings } = field;
  const metric = settings.distUnit === "m";
  const [dist, setDist] = useState(metric ? "5" : "15");
  const [unit, setUnit] = useState<BoreUnit>(metric ? "m" : "ft");
  const [printing, setPrinting] = useState(false);
  const [printNote, setPrintNote] = useState<string | null>(null);
  useEffect(() => {
    if (!printing) return;
    document.body.classList.add("print-bore");
    const done = () => setPrinting(false);
    window.addEventListener("afterprint", done);
    window.print();
    const t = window.setTimeout(done, 60000);
    return () => {
      window.removeEventListener("afterprint", done);
      window.clearTimeout(t);
      document.body.classList.remove("print-bore");
    };
  }, [printing]);
  if (!gun) return null;
  const units: BoreUnit[] = metric ? ["m", "cm"] : ["ft", "yd"];
  const useUnit: BoreUnit = units.includes(unit) ? unit : units[0];
  const typed = parseFloat(dist);
  const distYd = Number.isFinite(typed) && typed > 0 ? boreDistanceYd(typed, useUnit) : NaN;
  const inRange = Number.isFinite(distYd) && distYd >= BORE_MIN_YD - 1e-9 && distYd <= BORE_MAX_YD + 1e-9;
  const activeLoad = load && field.dopeOk ? load : null;
  const res = inRange ? boreSightOffset({ gun, zeroYd: field.zeroYd, distYd, load: activeLoad, tempF: field.tempF, altFt: field.altFt, pressureInHg: field.pressure, humidity: field.humidity, customMv: activeLoad ? pairChrono(field.safe, gun.id, activeLoad.id, field.safe.notes[gun.id]) : null }) : null;
  const cm = dropLabel(settings.distUnit) === "cm";
  const offText = res ? (cm ? fmt(res.offsetIn * 2.54, 1) + " cm" : fmt(res.offsetIn, 2) + " in") : "";
  const dUnit = (yd: number) => fmt(displayDist(yd, settings.distUnit), settings.distUnit === "m" ? 1 : 0) + " " + distLabel(settings.distUnit);
  const distText = fmt(typed, useUnit === "yd" || useUnit === "m" ? 1 : 0).replace(/\.0$/, "") + " " + useUnit;
  const zeroText = dUnit(field.zeroYd);
  const shText = cm ? fmt(gun.sh * 2.54, 1) + " cm" : fmt(gun.sh, 2) + " in";
  const below = res != null && res.offsetIn < 0;
  const summary = gun.name + " · sight height " + shText + " · bore-sight distance " + distText + " · planned zero " + zeroText + (activeLoad ? " · " + activeLoad.name : "");
  return (
    <div className="bore-assist">
      <h3>Bore-sighting assistant</h3>
      <p className="hint">For bore-sighting at a short distance indoors or in the shop. Uses this firearm's sight height ({shText}) and planned zero ({zeroText}){activeLoad ? ", with the " + activeLoad.name + " trajectory" : ""}{activeLoad ? "" : " Pick ammo to include its trajectory; without ammo the offset uses sight height and zero only."}</p>
      <div className="split">
        <label className="field">
          <span>Bore-sight distance ({useUnit})</span>
          <InputRow label="bore-sight distance" show={dist !== ""} onClear={() => setDist("")}><input inputMode="decimal" value={dist} placeholder={metric ? "e.g. 5" : "e.g. 15"} onChange={(e) => setDist(e.target.value.replace(/[^0-9.]/g, ""))} /></InputRow>
        </label>
        <div className="seg" role="group" aria-label="Bore-sight distance unit">
          {units.map((u) => (
            <button key={u} type="button" aria-pressed={useUnit === u} onClick={() => setUnit(u)}>{u}</button>
          ))}
        </div>
      </div>
      {!res ? <p className="hint">Enter a bore-sight distance from 5 ft to 100 yd.</p> : (
        <>
          <div className="hero-holds">
            <article>
              <p>{offText}</p>
              <h3>Crosshair {below ? "below" : "above"} bore mark</h3>
            </article>
          </div>
          <p className="summary">
            {below
              ? "At " + distText + " the bullet is already above the line of sight for your " + zeroText + " zero. Put your bore laser/dot on the top mark, then set your scope crosshair " + offText.replace("-", "") + " directly below it (bottom mark)."
              : "Put your bore laser/dot on the bottom mark, then dial your scope crosshair " + offText + " directly above it (top mark). That gets you on paper for your " + zeroText + " zero."}
          </p>
          <button
            type="button"
            className="ghost reset"
            onClick={() => {
              setPrintNote(null);
              // iPhone app: window.print() does nothing in WKWebView, so build a 1:1 PDF and open the native print sheet.
              if (isNativeApp()) {
                const pdf = boreTargetPdf({ summary, offsetIn: res.offsetIn, below, offText, cm });
                void printPdfDocument(pdf, "field-dope-bore-sight-target.pdf", "Bore-sight target").then((r) => setPrintNote(r === "failed" ? "Couldn't open Print / Save PDF. Try again." : null));
                return;
              }
              setPrinting(true);
            }}
          >
            Print / Save PDF 1:1 Bore-Sight Target
          </button>
          {printNote ? <p className="hint">{printNote}</p> : null}
          {printing ? createPortal(
            <div className="bore-print" aria-hidden="true">
              <h2>Bore-sight target (1:1)</h2>
              <p className="bore-summary">{summary}</p>
              <div className="bore-marks" style={{ height: Math.abs(res.offsetIn) + 1.2 + "in" }}>
                <div className="bore-mark" style={{ top: (below ? 0.6 : Math.abs(res.offsetIn) + 0.6) + "in" }}>
                  <span className="bore-line" />
                  <span className="bore-label">{below ? "CROSSHAIR" : "BORE / LASER"}</span>
                </div>
                <div className="bore-mark bore-top" style={{ top: (below ? Math.abs(res.offsetIn) + 0.6 : 0.6) + "in" }}>
                  <span className="bore-line" />
                  <span className="bore-label">{below ? "BORE / LASER" : "CROSSHAIR"} · {offText} {below ? "below" : "above"}</span>
                </div>
              </div>
              <div className="bore-scale">
                <span className="bore-bar" style={{ width: cm ? "2.5cm" : "1in" }} />
                <span>{cm ? "2.5 cm" : "1.00 inch"} reference bar. Measure this bar with a ruler before use. Print at 100% / Actual Size (no Fit to Page).</span>
              </div>
            </div>,
            document.body,
          ) : null}
        </>
      )}
    </div>
  );
}

/** Case-insensitive name match for the game search box; an empty box matches everything. */
export function gameMatchesSearch(name: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  return q === "" || name.toLowerCase().includes(q);
}

/** Game animals grouped by region, keeping only those whose name matches the search. Empty groups are dropped. */
export function gameGroups<T extends { name: string; region: string }>(animals: T[], query: string): { region: string; animals: T[] }[] {
  const groups: { region: string; animals: T[] }[] = [];
  for (const animal of animals) {
    if (!gameMatchesSearch(animal.name, query)) continue;
    const group = groups.find((g) => g.region === animal.region);
    if (group) group.animals.push(animal);
    else groups.push({ region: animal.region, animals: [animal] });
  }
  // Animals are listed alphabetically inside each region.
  for (const group of groups) group.animals.sort((a, b) => a.name.localeCompare(b.name));
  return groups;
}

/** "6 in vital" for a game animal, from its catalog vital zone size. */
export function vitalZoneLabel(name: string): string {
  const row = SPECIES_ROWS.find((r) => r[0] === name);
  return row ? String(row[4]) + " in vital" : "";
}

function formatSpeciesRange(row: SuitRow, unit: DistUnit): string {
  if (row.band === "None" || row.maxEth === "—") return "Not ethical with this load";
  return "Ethical range " + displayBand(row.band, unit);
}

/** "Below min energy" -> "Limit: below min energy" (plain reason the ethical range ends). */
function limitLabel(limit: string): string {
  if (!limit || limit === "—") return "";
  return "Limit: " + limit.charAt(0).toLowerCase() + limit.slice(1);
}

function speciesDetail(row: SuitRow): string {
  if (!row.verdict.startsWith("Recommended")) return row.note;
  const limit = limitLabel(row.limit);
  return limit ? row.note + " · " + limit : row.note;
}

/** Live Game tab search: matching animals in the chosen region, plus matches in other regions. */
export function gameSearchMatches<T extends { name: string; region: string }>(animals: T[], region: string, query: string): { inRegion: T[]; otherRegions: T[] } {
  const hits = animals.filter((g) => gameMatchesSearch(g.name, query)).sort((a, b) => a.name.localeCompare(b.name));
  if (region === "All") return { inRegion: hits, otherRegions: [] };
  return { inRegion: hits.filter((g) => g.region === region), otherRegions: hits.filter((g) => g.region !== region) };
}

export function GamePanel({ initialSearch = "" }: { initialSearch?: string } = {}) {
  const field = useField();
  const { suit, session } = field;
  const [gameSearch, setGameSearch] = useState(initialSearch);
  const searching = gameSearch.trim() !== "";
  if (field.dopeOk && field.load && isTargetOnlyLoad(field.load)) {
    return (
      <section className="card" aria-labelledby="game-heading">
        <h2 id="game-heading">Game</h2>
        <HuntingTodayPicker />
        {field.targetGame ? (
          <>
            <OutOfRegionNotice selectedRegion={session.region} animalName={field.targetGame.name} animalRegion={field.targetGame.region} />
            <AlternateRigCard />
          </>
        ) : null}
        <article className="species all">
          <div className="species-top">
            <strong>Paper and steel targets</strong>
            <span className="pill all">Suitable</span>
          </div>
          <p>{field.load.name} is a target load.</p>
        </article>
        <p className="rule std" role="note">Not for hunting: FMJ, target, and match bullets are not made to expand, so no game is rated. This load still works normally for Hold, Table, Chart, and the other tools.</p>
      </section>
    );
  }
  const todayRow = field.targetGame ? suit.find((r) => r.name === field.targetGame!.name) : undefined;
  // Always the full catalog for the chosen region; a saved My Game shortlist no longer narrows the Game tab.
  const scoped = suit
    .filter((r) => {
      if (session.region !== "All" && r.region !== session.region) return false;
      if (session.recommendedOnly && !r.verdict.startsWith("Recommended")) return false;
      if (searching && !gameMatchesSearch(r.name, gameSearch)) return false;
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const summaryPool = suit.filter((r) => {
    if (session.region !== "All" && r.region !== session.region) return false;
    if (searching && !gameMatchesSearch(r.name, gameSearch)) return false;
    return true;
  });
  // Top ethical matches exclude Today's animal when it is already pinned right above.
  const otherSummaryPool = field.targetGame ? summaryPool.filter((r) => r.name !== field.targetGame!.name) : summaryPool;
  const matches = gameSearchMatches(GAME, session.region, gameSearch);
  const pickToday = (id: string) => {
    field.setSession({ targetGameId: id });
    setGameSearch("");
  };

  // Once today's animal is picked, the rest of the species list tucks into a collapsed "Browse other game" section
  // unless the user is searching. Today's animal is already shown pinned above, so it is left out of "other game".
  const collapseOthers = Boolean(field.targetGame) && !searching;
  const otherCards = field.targetGame ? scoped.filter((r) => r.name !== field.targetGame!.name) : scoped;

  // Region sits above the other-game list (and above the collapsed "Browse other game" section) so hunters can
  // switch regions without expanding the list.
  const regionSelect = (
    <label className="field game-region-field">
      <span>Region</span>
      <InputRow label="region" show={session.region !== "All"} onClear={() => field.setSession({ region: "All" })}>
        <select value={session.region} onChange={(e) => field.setSession({ region: e.target.value })}>
          {["All", "North America", "Europe / Asia / Exotic", "Africa — Plains Game", "Africa — Dangerous Game"].map((region) => (
            <option key={region}>{region}</option>
          ))}
        </select>
      </InputRow>
    </label>
  );

  // The Recommended only filter, ethical matches, verdict counts, and game cards render the same
  // whether the other-game list is open or tucked inside the collapsed "Browse other game" section.
  const otherGameBody = (
    <>
      <div className="split filters game-filter-row">
        <label className="switch">
          <input type="checkbox" checked={session.recommendedOnly} onChange={(e) => field.setSession({ recommendedOnly: e.target.checked })} />
          <span>Recommended only</span>
        </label>
      </div>

      {field.gun && field.load ? (
        <>
          <div className="ethical-matches">
            <p className="summary">
              {field.targetGame ? "Other ethical matches" + (session.region !== "All" ? " in " + session.region : "") : "Top ethical matches"}
            </p>
            {topMatches(otherSummaryPool).length === 0 ? (
              <p className="hint">No recommended species for this load{searching ? " matching \"" + gameSearch.trim() + "\"" : ""}.</p>
            ) : (
              <ul className="ethical-match-list">
                {topMatches(otherSummaryPool).map((r) => (
                  <li key={r.name}>
                    {r.name} · {displayBand(r.band, field.settings.distUnit)}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="counts">{VERDICT_COUNT_KEYS.map((k) => k + ": " + (verdictCounts(summaryPool)[k] ?? 0)).join(" · ")}</p>
        </>
      ) : null}

      <div className="game-cards">
        {otherCards.map((row) => {
          const species = GAME.find((g) => g.name === row.name);
          const body = (
            <>
              <div className="species-top">
                <strong>{row.name}</strong>
                <span className={"pill " + verdictTone(row.verdict)}>{row.verdict}</span>
              </div>
              <p>
                {row.region} · {formatSpeciesRange(row, field.settings.distUnit)} · {vitalZoneLabel(row.name)}
              </p>
              <p>{speciesDetail(row)}</p>
            </>
          );
          // Tapping a species card makes it today's animal.
          return species ? (
            <button key={row.name} type="button" className={"species game-card-pick " + verdictTone(row.verdict)} aria-label={"Hunt " + row.name + " today"} aria-pressed={field.targetGame?.id === species.id} onClick={() => pickToday(species.id)}>
              {body}
            </button>
          ) : (
            <article key={row.name} className={"species " + verdictTone(row.verdict)}>{body}</article>
          );
        })}
        {searching && otherCards.length === 0 && matches.inRegion.length > 0 ? (
          <p className="hint">No matching game is rated here with the current filters.</p>
        ) : null}
      </div>
    </>
  );

  return (
    <section className="card" aria-labelledby="game-heading">
      <h2 id="game-heading">Game</h2>
      <TextField type="search" label="Search game" value={gameSearch} placeholder="e.g. deer, bear" onChange={setGameSearch} />
      {searching ? (
        <div className="game-quick-pick" role="group" aria-label="Matching game">
          {matches.inRegion.length > 0 ? (
            <>
              <p className="hint">Tap an animal to make it today&apos;s animal.</p>
              <div className="game-quick-pick-list">
                {matches.inRegion.map((g) => (
                  <button key={g.id} type="button" className={"chip game-quick-pick-btn" + (field.targetGame?.id === g.id ? " seg-on" : "")} aria-pressed={field.targetGame?.id === g.id} onClick={() => pickToday(g.id)}>
                    {g.name}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <p className="hint">No game matches &quot;{gameSearch.trim()}&quot;{session.region !== "All" ? " in " + session.region : ""}.</p>
              {matches.otherRegions.length > 0 ? (
                <button type="button" className="ghost" onClick={() => field.setSession({ region: "All" })}>
                  Search all regions ({matches.otherRegions.length} {matches.otherRegions.length === 1 ? "match" : "matches"})
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
      <HuntingTodayPicker />
      {!field.gun || !field.load ? (
        <p className="hint">Pick a firearm and ammo on Rig to rate game.</p>
      ) : null}
      {field.targetGame ? (
        <div className="today-game-pinned">
          <p className="wizard-label">Today&apos;s animal</p>
          {todayRow ? (
            <article className={"species today-card " + verdictTone(todayRow.verdict)}>
              <div className="species-top">
                <strong>{todayRow.name}</strong>
                <span className={"pill " + verdictTone(todayRow.verdict)}>{todayRow.verdict}</span>
              </div>
              <p>
                {todayRow.region} · {formatSpeciesRange(todayRow, field.settings.distUnit)} · {vitalZoneLabel(todayRow.name)}
              </p>
              <p>{speciesDetail(todayRow)}</p>
            </article>
          ) : null}
          <OutOfRegionNotice selectedRegion={session.region} animalName={field.targetGame.name} animalRegion={field.targetGame.region} />
          <AlternateRigCard />
        </div>
      ) : null}

      {regionSelect}

      {collapseOthers ? (
        <details className="safe-secondary browse-other-game">
          <summary className="section-head">{"Browse other game" + (session.region !== "All" ? " in " + session.region : "") + " (" + otherCards.length + ")"}</summary>
          <div className="browse-other-game-body">{otherGameBody}</div>
        </details>
      ) : (
        otherGameBody
      )}
    </section>
  );
}

/** Longest firearm list shown at once in My Safe; typing narrows it. */
const LIST_CAP = 60;

function hasSavedSettings(note: GunNote | undefined): boolean {
  if (!note) return false;
  return Boolean(note.zeroYd || note.sightHeightIn || note.customMv || note.clickValue || note.turretUnit || note.notes);
}

export function SafePanel() {
  const field = useField();
  const { safe, ready, tempF, altFt, pressure, incline } = field;
  const [editingGunId, setEditingGunId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [browse, setBrowse] = useState(false);
  const editing = field.allGuns.find((g) => g.id === editingGunId) ?? null;
  const note = editing ? field.noteFor(editing.id) : emptyNote();
  const inCal = GUNS.filter((g) => !safe.caliber || calibersMatch(g.cal, safe.caliber));
  const visible = filterGuns(inCal, field.session.makerFilter, field.session.gunSearch);
  // The library list stays hidden until the user types a search or taps Browse (or picks a caliber or maker).
  const listOpen = browse || field.session.gunSearch.trim() !== "";
  // Include firearms from Saved Rigs so the owned count never contradicts Saved Rigs above.
  const ownedIdSet = new Set<string>([...safe.ownedIds, ...safe.loadouts.map((lo) => lo.gunId)]);
  const ownedGuns = [...Array.from(ownedIdSet).map((id) => GUNS.find((g) => g.id === id)).filter((g): g is (typeof GUNS)[number] => g != null), ...field.allGuns.filter((g) => g.custom)];
  const matrix = useMemo(() => {
    if (!ready) return [];
    return ownedGuns.map((g) => g.id).map((id) => {
      const raw = field.allGuns.find((g) => g.id === id);
      if (!raw) return null;
      const shaped = applyNote(raw, safe.notes[id]);
      const loads = compatibleLoads(shaped, field.allLoads).filter((l) => l.hunt && !checkPair(shaped, l, safe.hpAccepted).needsDisclaimer && pairState(shaped, l, safe, safe.notes[id]).ok);
      const covered: Record<string, boolean> = {};
      for (const tier of COVERAGE_TIERS) covered[tier] = false;
      for (const load of loads) {
        const me = minExpFor(safe, load);
        const suit = evaluateSuitability(shaped, load, tempF, altFt, zeroFor(raw, safe.notes[id]), pressure, pairChrono(safe, id, load.id, safe.notes[id]), incline, field.humidity, me.user ? me.fps : null, headwindFps(field.windMph, field.windDeg));
        for (const tier of COVERAGE_TIERS) {
          const row = suit.find((r) => r.name === tier);
          if (row?.verdict.startsWith("Recommended")) covered[tier] = true;
        }
      }
      return { id, name: raw.name, covered };
    }).filter((row): row is { id: string; name: string; covered: Record<string, boolean> } => row != null);
  }, [ready, ownedGuns, safe, field.allGuns, field.allLoads, tempF, altFt, pressure, incline, field.humidity, field.windMph, field.windDeg]);

  return (
    <section className="card" aria-labelledby="safe-heading">
      <h2 id="safe-heading">My Safe</h2>
      <SavedRigsSection />
      <hr className="safe-divider" />
      <details className="safe-secondary">
        <summary className="section-head">Owned firearms &amp; quick checklist ({ownedGuns.length})</summary>
        <p className="step-hint">Find and check firearms you own, or edit per-firearm defaults and chrono speeds.</p>
        <h3 className="section-head">1. Find firearms you own</h3>
      <p className="hint">{GUNS.length} firearms in the library. Pick a caliber or manufacturer, or type a name, then check the ones you own.</p>
      <CaliberSelect locked={field.settings.lockFirearm} onClear={() => setEditingGunId(null)} onPick={() => setBrowse(true)} />
      <MakerSelect guns={inCal} locked={field.settings.lockFirearm} onPick={() => setBrowse(true)} />
      <TextField type="search" label="Search firearms" value={field.session.gunSearch} placeholder="e.g. Ruger or 742" disabled={field.settings.lockFirearm} onChange={(gunSearch) => field.setSession({ gunSearch })} complete={(t) => makerCompletion(t, makerCounts(inCal).map((m) => m.maker))} />
      {listOpen ? (
        <>
          <p className="list-count" role="status">{visible.length === 0 ? "No firearms match." : visible.length + (visible.length === 1 ? " firearm matches" : " firearms match") + (visible.length > LIST_CAP ? "; showing the first " + LIST_CAP + ". Type more to narrow it." : ".")}</p>
          <div className="gun-list">
            {visible.slice(0, LIST_CAP).map((g) => {
              const owned = safe.ownedIds.includes(g.id);
              return (
                <div key={g.id} className={editingGunId === g.id ? "gun-row active" : "gun-row"}>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={owned}
                      onChange={() => {
                        if (owned) {
                          field.setSafe({ ownedIds: safe.ownedIds.filter((id) => id !== g.id) });
                          if (editingGunId === g.id) {
                            setEditingGunId(null);
                            setConfirmRemove(false);
                          }
                        } else {
                          field.setSafe({ ownedIds: [...safe.ownedIds, g.id] });
                          setConfirmRemove(false);
                          setEditingGunId(g.id);
                          // Picked: hide the list again.
                          setBrowse(false);
                          field.setSession({ gunSearch: "" });
                        }
                      }}
                    />
                    <span>
                      {g.name}
                      {g.std ? " · Std-Pressure" : ""}
                    </span>
                  </label>
                </div>
              );
            })}
          </div>
          <button type="button" className="ghost list-toggle" onClick={() => { setBrowse(false); field.setSession({ gunSearch: "" }); }}>Hide list</button>
        </>
      ) : (
        <button type="button" className="ghost list-toggle" onClick={() => setBrowse(true)}>Browse {visible.length} firearms</button>
      )}
      <h3 className="section-head">2. In your safe</h3>
      {ownedGuns.length === 0 ? <p className="hint">No firearms are checked yet.</p> : <p className="hint">Tap Edit to change a firearm's saved settings.</p>}
      <div className="gun-list">
        {filterGuns(ownedGuns, field.session.makerFilter, "").map((g) => (
          <div key={g.id} className="gun-row">
            <div className="check-row">
              <span>{g.name}</span>
              {g.custom ? <span className="pill warn">Custom</span> : hasSavedSettings(safe.notes[g.id]) ? <span className="pill warn">Saved</span> : null}
              <button type="button" className="ghost" onClick={() => { setConfirmRemove(false); setEditingGunId(g.id); }}>Edit</button>
            </div>
          </div>
        ))}
      </div>
      <h3 className="section-head">Saved settings</h3>
      {editing ? (
        <>
          <p className="editing-head">Editing: {editing.name}</p>
          <p className="hint">{safe.loadouts.some((lo) => lo.gunId === editing.id) ? "Saved muzzle velocity and notes are stored when you tap Save muzzle velocity & notes." : "Optic, zero, saved muzzle velocity, and notes are stored when you tap Save optic & zero setup."}</p>
          <button type="button" className="ghost reset" onClick={() => setEditingGunId(null)}>Done</button>
          <NoteFields key={editing.id} gunId={editing.id} note={note} catalogZero={editing.zero} catalogSh={editing.sh} catalogClick={editing.click} catalogUnit={editing.unit} locked={field.settings.lockFirearm} managedBySavedRigs={safe.loadouts.some((lo) => lo.gunId === editing.id)} />
          <LoadTuneFields key={editing.id} gunId={editing.id} loads={compatibleLoads(editing, field.allLoads)} />
          {editing.custom ? (
            <p className="hint">To remove a firearm you added, use Delete under "3. Your own firearms and loads".</p>
          ) : confirmRemove ? (
            <div className="rule std">
              <p>Remove {editing.name} from My Safe?</p>
              <div className="split">
                <button type="button" className="danger" onClick={() => { field.setSafe({ ownedIds: safe.ownedIds.filter((id) => id !== editing.id) }); setEditingGunId(null); setConfirmRemove(false); }}>Confirm Remove</button>
                <button type="button" className="ghost" onClick={() => setConfirmRemove(false)}>Cancel</button>
              </div>
            </div>
          ) : (
            <button type="button" className="danger reset" onClick={() => setConfirmRemove(true)}>Remove from Safe</button>
          )}
        </>
      ) : (
        <p className="hint">Tap Edit on a firearm in your safe to change its saved settings.</p>
      )}
      </details>
      <hr className="safe-divider" />
      <details className="safe-secondary">
        <summary className="section-head">Custom firearms &amp; handloads</summary>
        <CustomSection />
      </details>
      <hr className="safe-divider" />
      <details className="safe-secondary">
        <summary className="section-head">{hasSafeBackupData(field.safe) ? "Backups (Export & Import)" : "Backups (Import)"}</summary>
        <BackupsSection />
      </details>
      {field.settings.appMode === "hunting" ? (
      <>
      <h2>Coverage</h2>
      <p className="hint">FMJ and target bullets are left out of the coverage matrix.</p>
      {!ready ? <p className="hint">Set wind and conditions to score coverage.</p> : null}
      {matrix.length === 0 ? <p className="hint">Check off firearms to see which game they cover.</p> : null}
      {matrix.length > 0 ? (
        <div className="table-scroll" style={{ display: "block" }}>
          <table className="matrix">
            <thead>
              <tr>
                <th>Firearm</th>
                {COVERAGE_TIERS.map((tier) => (
                  <th key={tier}>{tier}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.map((row) => (
                <tr key={row.id}>
                  <td>{row.name}</td>
                  {COVERAGE_TIERS.map((tier) => (
                    <td key={tier} className={row.covered[tier] ? "hit" : "gap"}>
                      {row.covered[tier] ? "Covered" : "Gap"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      </>
      ) : null}
    </section>
  );
}

export function NoteFields({
  gunId,
  note,
  catalogZero,
  catalogSh,
  catalogClick,
  catalogUnit,
  locked = false,
  managedBySavedRigs = false,
}: {
  gunId: string;
  note: GunNote;
  catalogZero: number;
  catalogSh: number;
  catalogClick: number;
  catalogUnit: "MOA" | "MIL";
  locked?: boolean;
  /** True when this firearm has saved rigs: optic, sight height, and zero are edited on those rigs instead. */
  managedBySavedRigs?: boolean;
}) {
  const field = useField();
  const base = note ?? emptyNote();
  const [draft, setDraft] = useState<GunNote>(() => ({
    ...emptyNote(),
    ...base,
    opticKind: effectiveOpticKind(base),
    turretUnit: base.turretUnit || catalogUnit,
  }));
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  const patchDraft = (p: Partial<GunNote>) => {
    setSavedMsg(null);
    setSaveErr(null);
    setDraft((prev) => ({ ...prev, ...p }));
  };

  const opticKind = effectiveOpticKind(draft);
  const noteGun = field.allGuns.find((g) => g.id === gunId);
  const defaultSh = noteGun ? defaultSightHeightIn(noteGun, opticKind) : catalogSh;
  const missing = opticMissingFields(draft);

  // Same rule as the speed field: a speed too fast for every load of this firearm is never saved.
  const draftSpeedBlock = (internal: string): string | null => {
    const g = field.allGuns.find((x) => x.id === gunId);
    const v = parseFloat(internal);
    if (!g || !(v > 0)) return null;
    const checks = compatibleLoads(g, field.allLoads).map((l) => speedEntryCheck(g, l, v));
    if (checks.length && checks.every((c) => c.block)) return checks[0].block ?? null;
    return null;
  };

  const commitOptic = () => {
    if (locked) return;
    const req = managedBySavedRigs ? [] : opticMissingFields(draft);
    if (req.length > 0) {
      setSaveErr("Complete required fields before saving to My Safe: " + req.join(", ") + ".");
      setSavedMsg(null);
      return;
    }
    const mvBlock = draftSpeedBlock(draft.customMv);
    if (mvBlock) {
      setSaveErr(mvBlock);
      setSavedMsg(null);
      return;
    }
    // When saved rigs manage the optic and zero, keep the stored optic values untouched and save only speed and notes.
    if (managedBySavedRigs) field.updateNote(gunId, { customMv: draft.customMv, notes: draft.notes });
    else field.updateNote(gunId, draft);
    setSaveErr(null);
    setSavedMsg(managedBySavedRigs ? "Saved muzzle velocity and notes." : "Saved optic, zero, and speed setup.");
  };

  if (managedBySavedRigs) {
    return (
      <div className="safe-optic-form safe-optic-managed">
        <p className="hint" role="note">Optic, sight height, and zero for this firearm are managed on its saved rigs above.</p>
        <MeasureField
          label="Saved muzzle velocity (fps at 59°F)"
          internal={draft.customMv}
          digits={0}
          toDisplay={(n) => n}
          toInternal={(n) => n}
          disabled={locked}
          onCommit={(customMv) => patchDraft({ customMv })}
          check={(internal) => {
            const g = field.allGuns.find((x) => x.id === gunId);
            const v = parseFloat(internal);
            if (!g || !(v > 0)) return null;
            const checks = compatibleLoads(g, field.allLoads).map((l) => speedEntryCheck(g, l, v));
            if (checks.length && checks.every((c) => c.block)) return { block: checks[0].block };
            return { caution: checks.find((c) => c.caution)?.caution ?? null };
          }}
        />
        <label className="field">
          <span>Cold-bore / range notes</span>
          <textarea rows={3} value={draft.notes} disabled={locked} onChange={(e) => patchDraft({ notes: e.target.value })} />
        </label>
        {saveErr ? <p className="banner error" role="alert">{saveErr}</p> : null}
        {savedMsg ? <p className="banner info" role="status">{savedMsg}</p> : null}
        <button type="button" className="primary reset" disabled={locked} onClick={commitOptic}>
          Save muzzle velocity &amp; notes
        </button>
      </div>
    );
  }

  return (
    <div className="safe-optic-form">
      <ScopePicker
        opticKind={opticKind}
        scopeId={draft.scopeId ?? ""}
        scopeName={draft.scopeName ?? ""}
        preferredAdjUnit={field.settings.adjUnit}
        locked={locked}
        onChange={(sel) =>
          patchDraft({
            opticKind: sel.opticKind,
            scopeId: sel.scopeId,
            scopeName: sel.scopeName,
            ...(sel.turretUnit ? { turretUnit: sel.turretUnit } : {}),
            ...(sel.clickSize != null ? { clickValue: String(sel.clickSize) } : {}),
          })
        }
      />

      <div className="split">
        <label className="field">
          <span>Sight height (in — default {defaultSh})</span>
          <InputRow label="sight height" show={draft.sightHeightIn !== ""} disabled={locked} onClear={() => patchDraft({ sightHeightIn: "" })}>
            <input inputMode="decimal" value={draft.sightHeightIn} disabled={locked} placeholder={String(defaultSh)} onChange={(e) => patchDraft({ sightHeightIn: e.target.value })} />
          </InputRow>
        </label>
        <label className="field">
          <span>Zero distance (yd — default {catalogZero})</span>
          <InputRow label="zero" show={draft.zeroYd !== ""} disabled={locked} onClear={() => patchDraft({ zeroYd: "" })}>
            <input inputMode="decimal" value={draft.zeroYd} disabled={locked} placeholder={String(catalogZero)} onChange={(e) => patchDraft({ zeroYd: e.target.value })} />
          </InputRow>
        </label>
      </div>

      {opticKind === "scoped" ? (
        <div className="split">
          <label className="field">
            <span>Click unit</span>
            <select value={draft.turretUnit || catalogUnit} disabled={locked} onChange={(e) => patchDraft({ turretUnit: e.target.value === "MIL" ? "MIL" : "MOA" })}>
              <option value="MOA">MOA</option>
              <option value="MIL">MIL</option>
            </select>
          </label>
          <label className="field">
            <span>Click size (default {catalogClick})</span>
            <InputRow label="click size" show={draft.clickValue !== ""} disabled={locked} onClear={() => patchDraft({ clickValue: "" })}>
              <input inputMode="decimal" value={draft.clickValue} disabled={locked} placeholder={String(catalogClick)} onChange={(e) => patchDraft({ clickValue: e.target.value })} />
            </InputRow>
          </label>
        </div>
      ) : null}

      <div className={missing.length === 0 ? "optic-status ok" : "optic-status warn"} role="status">
        {missing.length === 0 ? "Optic setup complete for accurate DOPE." : "Required to save: " + missing.join(", ")}
      </div>

      <MeasureField
        label="Saved muzzle velocity (fps at 59°F)"
        internal={draft.customMv}
        digits={0}
        toDisplay={(n) => n}
        toInternal={(n) => n}
        disabled={locked}
        // Kept in the same draft as the optic and zero fields; stored only when "Save optic & zero setup" is tapped.
        onCommit={(customMv) => patchDraft({ customMv })}
        check={(internal) => {
          // This speed applies to whichever load is picked: not saved when it is too fast for every load of this gun.
          const g = field.allGuns.find((x) => x.id === gunId);
          const v = parseFloat(internal);
          if (!g || !(v > 0)) return null;
          const checks = compatibleLoads(g, field.allLoads).map((l) => speedEntryCheck(g, l, v));
          if (checks.length && checks.every((c) => c.block)) return { block: checks[0].block };
          return { caution: checks.find((c) => c.caution)?.caution ?? null };
        }}
      />

      <label className="field">
        <span>Cold-bore / range notes</span>
        <textarea rows={3} value={draft.notes} disabled={locked} onChange={(e) => patchDraft({ notes: e.target.value })} />
      </label>

      {saveErr ? <p className="banner error" role="alert">{saveErr}</p> : null}
      {savedMsg ? <p className="banner info" role="status">{savedMsg}</p> : null}

      <button type="button" className="primary reset" disabled={locked} onClick={commitOptic}>
        Save optic &amp; zero setup
      </button>
    </div>
  );
}

/** Export and import backups (lives in My Safe alongside Saved Rigs, Owned firearms, and Custom items). */
function BackupsSection() {
  const field = useField();
  const [message, setMessage] = useState<string | null>(null);

  async function download() {
    const outcome = await shareText(JSON.stringify(exportBackup(field.settings, field.safe, field.session), null, 2), BACKUP_FILE_NAME, "application/json");
    setMessage(outcome === "copied" ? "Copied the backup text. Paste it into a note or file to keep it." : outcome === "failed" ? "Couldn't export the backup. Try again." : null);
  }

  return (
    <div className="backups-box">
      <div className="split">
        {hasSafeBackupData(field.safe) ? (
          <button type="button" className="primary" onClick={() => void download()}>
            Export backup
          </button>
        ) : null}
        <label className={(hasSafeBackupData(field.safe) ? "ghost" : "primary") + " file-button"}>
          Import backup
          <input
            type="file"
            accept="application/json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              const parsed = parseBackup(await file.text());
              if (!parsed) {
                setMessage("That file is not a Field DOPE backup.");
                return;
              }
              field.restoreAll(parsed.settings, parsed.safe, parsed.session);
              // parseBackup already re-checked every firearm, load, and safety rule.
              setMessage("Backup restored.");
            }}
          />
        </label>
      </div>
      {message ? <p className="hint">{message}</p> : null}
      <p className="hint">The backup holds My Safe, saved rigs, notes, caliber filters, and your settings. It stays on this phone until you export it.</p>
    </div>
  );
}

export function SettingsPanel() {
  const field = useField();
  const { settings } = field;
  const [message, setMessage] = useState<string | null>(null);
  const weather = useWeatherFetch();

  return (
    <div className="settings-groups">
      <section className="card" aria-labelledby="settings-session-heading">
        <h2 id="settings-session-heading">Session &amp; Startup</h2>
        <Choice
          label="Startup"
          value={settings.startup}
          options={[
            ["last", "Remember last used"],
            ["blank", "Blank fields"],
          ]}
          onChange={(startup) => field.setSettings({ startup: startup as SettingsChoice })}
        />
        <Choice
          label="Mode"
          value={settings.appMode}
          options={[
            ["range", "Range"],
            ["hunting", "Hunting"],
          ]}
          onChange={(appMode) => field.switchAppMode(appMode)}
        />
      </section>

      <section className="card" aria-labelledby="settings-units-heading">
        <h2 id="settings-units-heading">Units &amp; Display</h2>
        <Choice
          label="Theme"
          value={settings.theme}
          options={[
            ["auto", "Auto"],
            ["light", "Sun"],
            ["dark", "Dark"],
            ["dawn", "Red-night"],
          ]}
          onChange={(theme) => field.setSettings({ theme: theme as ThemeChoice })}
        />
        <p className="hint">Auto follows your iPhone&apos;s light or dark setting. Sun is high contrast for bright daylight. Red-night keeps your night vision.</p>
        <Choice label="Distance" value={settings.distUnit} options={[["yd", "Yards"], ["m", "Meters"]]} onChange={(distUnit) => field.setSettings({ distUnit: distUnit as "yd" | "m" })} />
        <Choice label="Temperature" value={settings.tempUnit} options={[["F", "°F"], ["C", "°C"]]} onChange={(tempUnit) => field.setSettings({ tempUnit: tempUnit as "F" | "C" })} />
        <Choice label="Adjustments" value={settings.adjUnit} options={[["MOA", "MOA"], ["MIL", "MIL"]]} onChange={(adjUnit) => field.setSettings({ adjUnit: adjUnit as "MOA" | "MIL" })} />
        <Choice label="Wind" value={settings.windUnit} options={[["mph", "mph"], ["kmh", "km/h"]]} onChange={(windUnit) => field.setSettings({ windUnit: windUnit as "mph" | "kmh" })} />
        <Choice label="Pressure" value={settings.pressureUnit} options={[["inHg", "inHg"], ["hPa", "hPa"]]} onChange={(pressureUnit) => field.setSettings({ pressureUnit: pressureUnit as "inHg" | "hPa" })} />
        <label className="switch">
          <input type="checkbox" checked={settings.keepAwake} onChange={(e) => field.setSettings({ keepAwake: e.target.checked })} />
          <span>Keep screen awake while the app is open</span>
        </label>
        {settings.keepAwake && field.wakeNote ? <p className="hint">{field.wakeNote}</p> : null}
        <Choice
          label="Guided highlights"
          value={settings.guidedHighlights ? "on" : "off"}
          options={[
            ["on", "On"],
            ["off", "Off"],
          ]}
          onChange={(v) => field.setSettings({ guidedHighlights: v === "on" })}
        />
        <p className="hint">Highlight the next required field on Rig, Compare, and Sight-in.</p>
      </section>

      <section className="card" aria-labelledby="settings-weather-heading">
        <h2 id="settings-weather-heading">Weather &amp; Compass</h2>
        <Choice
          label="Default weather source"
          value={settings.weatherSource}
          options={[
            ["auto", "Auto-fetch via location"],
            ["manual", "Manual input"],
          ]}
          onChange={(weatherSource) => field.setSettings({ weatherSource: weatherSource as "auto" | "manual" })}
        />
        <Choice
          label="Weather refresh"
          value={String(settings.weatherRefreshMin)}
          options={[
            ["5", "5 min"],
            ["10", "10 min"],
            ["15", "15 min"],
            ["30", "30 min"],
            ["60", "60 min"],
            ["0", "Launch only"],
          ]}
          onChange={(value) => field.setSettings({ weatherRefreshMin: Number(value) as 0 | 5 | 10 | 15 | 30 | 60 })}
        />
        <button type="button" className="primary locate" onClick={() => void weather.run()} disabled={weather.locating || settings.lockWeather} aria-busy={weather.locating}>
          {weather.locating ? "Reading GPS and weather…" : settings.weatherSource === "manual" ? "Update weather now" : "Use My Location & Weather"}
        </button>
        <p className="hint">Location is only used while the app is open. Location sent to the weather service is rounded to about a mile. Altitude stays from your GPS. Every field still works offline.</p>
        {weather.note ? <p className={weather.tone === "error" ? "banner error" : "banner info"} role={weather.tone === "error" ? "alert" : "status"}>{weather.note}</p> : null}
        <Choice
          label="Shooting direction"
          value={settings.compassMode}
          options={[
            ["live", "Use iPhone Compass (Live)"],
            ["manual", "Manual"],
          ]}
          onChange={(compassMode) => {
            if (compassMode === "manual") {
              field.setSettings({ compassMode: "manual" });
              return;
            }
            field.enableLiveCompass().then((msg) => {
              if (msg) setMessage(msg);
            });
          }}
        />
        {message ? <p className="hint">{message}</p> : null}
      </section>

      <section className="card" aria-labelledby="settings-lock-heading">
        <h2 id="settings-lock-heading">Field Lock</h2>
        <p className="hint">Stop cold-glove taps from changing the card. Live weather and live compass still update when those modes are on.</p>
        <button
          type="button"
          className="ghost reset"
          onClick={() => {
            const lock = !(settings.lockFirearm && settings.lockWeather && settings.lockCompass);
            field.setSettings({ lockFirearm: lock, lockWeather: lock, lockCompass: lock });
          }}
        >
          {settings.lockFirearm && settings.lockWeather && settings.lockCompass ? "Unlock all" : "Lock all"}
        </button>
        <label className="switch">
          <input type="checkbox" checked={settings.lockFirearm} onChange={(e) => field.setSettings({ lockFirearm: e.target.checked })} />
          <span>Firearm and zero</span>
        </label>
        <label className="switch">
          <input type="checkbox" checked={settings.lockWeather} onChange={(e) => field.setSettings({ lockWeather: e.target.checked })} />
          <span>Weather and wind</span>
        </label>
        <label className="switch">
          <input type="checkbox" checked={settings.lockCompass} onChange={(e) => field.setSettings({ lockCompass: e.target.checked })} />
          <span>Compass and shooting direction</span>
        </label>
      </section>

      <section className="card" aria-labelledby="settings-about-heading">
        <h2 id="settings-about-heading">About</h2>
        <p className="version">Field DOPE {APP_VERSION}</p>
        <p className="hint">One purchase unlocks every feature. No account, no ads, and it works offline.</p>
        <p className="hint">Numbers are set in Barlow Condensed by The Barlow Project Authors, used under the SIL Open Font License 1.1. The font is built into the app.</p>
        <p className="legal-links">
          <a href="/privacy.html">Privacy Policy</a>
          <a href="/support.html">Support</a>
        </p>
      </section>
    </div>
  );
}

type SettingsChoice = "last" | "blank";

export const BACKUP_FILE_NAME = "field-dope-backup.json";

/** Reads GPS and weather into the conditions. Shared by Settings and the Conditions sheet. */
function useWeatherFetch() {
  const field = useField();
  const [locating, setLocating] = useState(false);
  async function run() {
    setLocating(true);
    field.reportWeather(null, "info");
    try {
      // applyWeather writes the shared status line, so launch and button updates read the same.
      field.applyWeather(await loadFieldConditions());
    } catch (err) {
      field.reportWeather(err instanceof FieldError ? err.message : "Location could not be read. Enter the conditions yourself.", "error");
    } finally {
      setLocating(false);
    }
  }
  return { locating, note: field.weatherNote, tone: field.weatherTone, run };
}

/** No My Game narrowing: Compare lists top recommended species from the full library. */
const NO_GAME_FILTER: ReadonlySet<string> = new Set<string>();

export function selectedGameNames(ids: string[]): Set<string> {
  const want = new Set(ids);
  return new Set(GAME.filter((animal) => want.has(animal.id)).map((animal) => animal.name));
}

function CaliberSelect({ locked = false, onClear, onPick }: { locked?: boolean; onClear?: () => void; onPick?: () => void }) {
  const field = useField();
  return (
    <label className="field">
      <span>Caliber</span>
      <InputRow label="caliber" show={field.safe.caliber != null} disabled={locked} onClear={() => { field.setSafe({ caliber: null }); onClear?.(); }}>
      <select
        value={field.safe.caliber ?? ""}
        disabled={locked}
        onChange={(e) => {
          const value = e.target.value;
          field.setSafe({ caliber: value || null });
          if (!value) onClear?.();
          else onPick?.();
        }}
      >
        <option value="">All Calibers</option>
        {CALIBERS.map((cal) => (
          <option key={cal} value={cal}>
            {cal}
          </option>
        ))}
      </select>
      </InputRow>
    </label>
  );
}

function LoadTuneFields({ gunId, loads, loadId }: { gunId: string; loads: Load[]; loadId?: string }) {
  const field = useField();
  const fixed = Boolean(loadId);
  const [picked, setPicked] = useState(loadId && loads.some((l) => l.id === loadId) ? loadId : loads[0]?.id ?? "");
  const chosen = fixed ? loadId ?? "" : picked;
  const active = loads.some((l) => l.id === chosen) ? chosen : loads[0]?.id ?? "";
  const tune = readLoadTune(field.safe, gunId, active);
  if (!loads.length || !active) return null;
  const tuneGun = field.allGuns.find((g) => g.id === gunId);
  const tuneLoad = loads.find((l) => l.id === active);
  // Under the box: a too-fast speed on a Std-Pressure Only firearm is not saved; other high speeds get a caution.
  const speedCheck = (internal: string) => {
    const v = parseFloat(internal);
    return tuneGun && tuneLoad && v > 0 ? speedEntryCheck(tuneGun, tuneLoad, v) : null;
  };
  return (
    <div>
      {fixed ? null : (
        <label className="field">
          <span>Load</span>
          <select value={active} onChange={(e) => setPicked(e.target.value)}>
            {loads.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <MeasureField
        label="Chrono MV (fps)"
        internal={tune.chronoMv ?? ""}
        digits={0}
        toDisplay={(n) => n}
        toInternal={(n) => n}
        disabled={field.settings.lockFirearm}
        onCommit={(chronoMv) => field.setSafe((prev) => writeLoadTune(prev, gunId, active, { chronoMv }))}
        check={speedCheck}
      />
      <MeasureField
        label="Accuracy (MOA)"
        internal={tune.moa ?? ""}
        digits={2}
        toDisplay={(n) => n}
        toInternal={(n) => n}
        disabled={field.settings.lockFirearm}
        onCommit={(moa) => field.setSafe((prev) => writeLoadTune(prev, gunId, active, { moa }))}
      />
      <MinExpField loadId={active} loads={loads} />
    </div>
  );
}

function pocketLines(): string[] {
  const card = document.getElementById("pocket-card");
  if (!card) return ["Field DOPE"];
  return card.innerText.split("\n").map((line) => line.trim()).filter(Boolean);
}

function renderPocketPng(): Promise<Blob | null> {
  const lines = pocketLines();
  const scale = Math.max(2, Math.round(window.devicePixelRatio || 2));
  const width = 900;
  const height = Math.max(160, 72 + lines.length * 36);
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.scale(scale, scale);
  ctx.fillStyle = "#fffdf8";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#172016";
  ctx.font = "600 28px sans-serif";
  lines.forEach((line, index) => {
    ctx.font = index === 0 ? "700 30px sans-serif" : "20px sans-serif";
    ctx.fillText(line.slice(0, 72), 32, 48 + index * 36);
  });
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
}

function PocketModal({ onClose }: { onClose: () => void }) {
  const [image, setImage] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // Frees the previous preview's blob URL when it is replaced or the modal closes (avoids leaks on repeated saves).
  useEffect(() => () => {
    if (image) URL.revokeObjectURL(image);
  }, [image]);
  async function saveImage() {
    const blob = await renderPocketPng();
    if (!blob) {
      setNote("Couldn't create the card image. Take a screenshot or try Print.");
      return;
    }
    const url = URL.createObjectURL(blob);
    setImage(url);
    if (isNativeApp()) {
      const outcome = await shareNativeCard(blob, pocketLines().join("\n"));
      if (outcome === "shared" || outcome === "cancelled") return;
      // The <a download> below does nothing in the iPhone app's web view, so never fall through to it there.
      setNote("Sharing isn't available on this device. Take a screenshot or try Print.");
      return;
    }
    const link = document.createElement("a");
    link.href = url;
    link.download = "field-dope.png";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
  async function share() {
    const blob = await renderPocketPng();
    if (!blob) return;
    const native = await shareNativeCard(blob, pocketLines().join("\n"));
    if (native === "shared" || native === "cancelled") return;
    const file = new File([blob], "field-dope.png", { type: "image/png" });
    const payload = { files: [file], title: "Field DOPE" };
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare(payload))) {
        await navigator.share(payload);
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(pocketLines().join("\n"));
      setNote("Copied the card. Paste it into a message or note.");
    } catch {
      setNote("Sharing isn't available. Use Save Image (PNG) instead.");
    }
  }
  return createPortal(
    <div className="modal no-print" role="dialog" aria-modal="true" aria-labelledby="pocket-title">
      <div className="modal-card">
        <h2 id="pocket-title">Pocket card</h2>
        <PocketCard labelled={false} />
        <div className="split no-print">
          <button
            type="button"
            className="primary"
            onClick={() => {
              // iPhone app: window.print() does nothing in WKWebView, so build a PDF of the pocket card and open the native print sheet.
              if (isNativeApp()) {
                const content = readPocketCard(document.getElementById("pocket-card"));
                if (content) {
                  setNote(null);
                  void printPdfDocument(pocketCardPdf(content), "field-dope-card.pdf", "Field DOPE card").then((r) => setNote(r === "failed" ? "Couldn't open Print. Try Share / AirPrint (iOS) instead." : null));
                  return;
                }
              }
              window.print();
            }}
          >
            Print
          </button>
          <button type="button" className="ghost" onClick={() => void share()}>Share / AirPrint (iOS)</button>
        </div>
        <button type="button" className="ghost reset no-print" onClick={() => void saveImage()}>Save Image (PNG)</button>
        {image ? <img className="pocket-preview" src={image} alt="Pocket DOPE card" /> : null}
        {note ? <p className="hint">{note}</p> : null}
        <button type="button" className="ghost reset no-print" onClick={onClose}>Close</button>
      </div>
    </div>,
    document.body,
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div className="seg wrap" role="group" aria-label={label}>
        {options.map(([id, text]) => (
          <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function PocketCard({ labelled = true }: { labelled?: boolean }) {
  const field = useField();
  const { gun, load, rows, settings, card } = field;
  if (!gun || !load) return null;
  const moa = pairMoa(field.safe, gun.id, load.id);
  const near = card ? nearZeroYd(card.sol.traj, field.zeroYd) : null;
  const isOpenSights = field.activeLoadout ? field.activeLoadout.opticKind === "open" : effectiveOpticKind(field.noteFor(gun.id)) === "open";
  return (
    <article className="pocket" id={labelled ? "pocket-card" : undefined}>
      <h1>Field DOPE</h1>
      <p>
        {gun.name} · {load.name}
      </p>
      {field.activeLoadout ? <p>Saved rig: {field.activeLoadout.name}{field.activeLoadout.opticKind === "open" ? " · Open sights" : field.activeLoadout.scopeName ? " · Scope: " + field.activeLoadout.scopeName : ""}</p> : null}
      <p>
        Zero {fmt(displayDist(field.zeroYd, settings.distUnit), 0)} {distLabel(settings.distUnit)}{near != null ? " (near ~" + fmt(displayDist(near, settings.distUnit), 0) + " " + distLabel(settings.distUnit) + ")" : ""} · {fmt(displayTemp(field.tempF, settings.tempUnit), 0)} {tempLabel(settings.tempUnit)} · {fmt(displayAlt(field.altFt, settings.distUnit), 0)} {altLabel(settings.distUnit)} · {fmt(displayPressure(field.pressure, settings.pressureUnit), settings.pressureUnit === "hPa" ? 0 : 2)} {pressureLabel(settings.pressureUnit)} · RH {fmt(field.humidity, 0)}% · wind {fmt(displayWind(field.windMph, settings.windUnit), 0)} {windLabel(settings.windUnit)} · {field.drift}
        {card ? " · " + fmt(card.em.mv, 0) + " fps · " + (card.em.source === "saved" ? "Chrono" : "Est.") : ""}
        {moa ? " · " + fmt(moa, 2) + " MOA" : ""}
      </p>
      {field.noteFor(gun.id).notes ? <p>{field.noteFor(gun.id).notes}</p> : null}
      {field.pair?.cautions.map((c) => <p key={c}>CAUTION: {c}</p>)}
      {field.distBasis === "horizontal" ? <p>Distances are horizontal.</p> : null}
      <table>
        <thead>
          <tr>
            <th>{distLabel(settings.distUnit)}</th>
            <th>fps</th>
            <th>{settings.adjUnit}</th>
            {!isOpenSights ? <th>Clicks</th> : null}
            <th>Drift {dropLabel(settings.distUnit)}</th>
            <th>TOF s</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const elevTurret = (row.elev * angularFactor(gun.unit)) / angularFactor(settings.adjUnit);
            return (
              <tr key={row.yards}>
                <td>{fmt(displayDist(row.yards, settings.distUnit), 0)}</td>
                <td>{fmt(row.velocity, 0)}</td>
                <td>{fmt(row.elev, 2)}</td>
                {!isOpenSights ? <td>{fmt(turretClicks(elevTurret, gun.click), 0)}</td> : null}
                <td>{fmt(displayDrop(row.driftIn, settings.distUnit), 1)}</td>
                <td>{fmt(row.time, 2)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="legend">{dopeLegend({ distUnit: settings.distUnit, adjUnit: settings.adjUnit, click: gun.click, turretUnit: gun.unit, openSights: isOpenSights }).replace("Drop and drift", "Drift")}</p>
    </article>
  );
}

/** One tap clears caliber filter, maker, firearm, ammo, and both searches. Saved firearms, loads, notes, and settings stay. */
export function ClearAllButton({ onClear }: { onClear?: () => void }) {
  const field = useField();
  const s = field.session;
  const anything = Boolean(field.safe.caliber || s.gunId || s.loadId || s.makerFilter !== "All" || s.gunSearch || s.loadSearch || (field.settings.appMode !== "hunting" && (s.sightRange || s.sightLow || s.sightRight)));
  // Nothing selected yet (cold start): hide the disabled button and its explanation to save space.
  if (!anything) return null;
  return (
    <>
      <button type="button" className="ghost clear-all" onClick={() => { field.clearAll(); onClear?.(); }} disabled={field.settings.lockFirearm || !anything}>
        ✕ Clear all selections
      </button>
      <p className="hint">Clears caliber, manufacturer, firearm, ammo, and searches. Your saved firearms, loads, notes, and settings stay.</p>
    </>
  );
}

/** Ammo maker names (first word of each load name) for the ammo search type-ahead. */
function loadMakers(loads: Load[]): string[] {
  return [...new Set(loads.map((l) => l.name.split(/\s+/)[0]).filter((w) => w.length > 1 && /^[A-Za-z]/.test(w)))];
}

function withCurrent<T extends { id: string }>(list: T[], current: T | undefined): T[] {
  if (!current || list.some((x) => x.id === current.id)) return list;
  return [current, ...list];
}

function MakerSelect({ guns, locked = false, onPick }: { guns: Gun[]; locked?: boolean; onPick?: () => void }) {
  const field = useField();
  const makers = makerCounts(guns);
  const value = makers.some((m) => m.maker === field.session.makerFilter) ? field.session.makerFilter : "All";
  return (
    <label className="field">
      <span>Manufacturer</span>
      <InputRow label="manufacturer" show={value !== "All"} disabled={locked} onClear={() => field.setSession({ makerFilter: "All" })}>
      <select value={value} disabled={locked} onChange={(e) => { field.setSession({ makerFilter: e.target.value }); if (e.target.value !== "All") onPick?.(); }}>
        <option value="All">All ({guns.length})</option>
        {makers.map((m) => (
          <option key={m.maker} value={m.maker}>
            {m.maker} ({m.count})
          </option>
        ))}
      </select>
      </InputRow>
    </label>
  );
}

/** Block reason, ending with the no-DOPE sentence once (some reasons already include it). */
function withNoDope(reason: string | null | undefined): string {
  const r = reason ?? "";
  return r.includes("No DOPE is shown for this pair.") ? r : (r + " No DOPE is shown for this pair.").trim();
}

/** True when any caution is a strong one (a speed near or over the limit). */
export function strongCaution(cautions: string[]): boolean {
  return cautions.some((c) => /^STRONG CAUTION/.test(c));
}

/**
 * The safety banner. Blocked pairs, the custom high-pressure disclaimer, and every caution show here, at the top of
 * Hold, Card, and Rig, above any answer. It is never collapsed or hidden behind an info button.
 */
export function PairNotice() {
  const field = useField();
  const pair = field.pair;
  if (!pair) return null;
  if (pair.blocked) {
    return (
      <div className="alert block" role="alert">
        <p className="alert-head"><span aria-hidden="true">⛔</span> BLOCKED · NO SOLUTION</p>
        <p>{withNoDope(pair.blockReason)}</p>
      </div>
    );
  }
  if (pair.needsDisclaimer && field.gun) {
    const gunId = field.gun.id;
    return (
      <div className="alert caution" role="alert">
        <p className="alert-head"><span aria-hidden="true">⚠</span> CAUTION: HIGH-PRESSURE LOAD</p>
        <p>This is a high-pressure, +P, or hyper-velocity load on a firearm you added. The app can't know what your firearm is rated for.</p>
        <p>{HP_DISCLAIMER}</p>
        <div className="split">
          <button type="button" className="danger" onClick={() => field.setSafe((prev) => ({ ...prev, hpAccepted: [...new Set([...prev.hpAccepted, gunId])] }))}>I accept for this firearm</button>
          <button type="button" className="ghost" onClick={() => field.setSession({ tab: "rig", rigView: "setup", loadId: "" })}>Pick another load</button>
        </div>
      </div>
    );
  }
  if (!pair.cautions.length) return null;
  return (
    <div className={strongCaution(pair.cautions) ? "alert caution strong" : "alert caution"} role="note">
      <p className="alert-head"><span aria-hidden="true">⚠</span> {strongCaution(pair.cautions) ? "STRONG CAUTION" : "CAUTION"}</p>
      {pair.cautions.map((c) => (
        <p key={c}>{c.replace(/^(STRONG CAUTION|CAUTION):\s*/, "")}</p>
      ))}
    </div>
  );
}

export function BasisToggle() {
  const field = useField();
  return (
    <fieldset className="choice">
      <legend>Distance is</legend>
      <div className="seg" role="group" aria-label="Distance basis">
        <button type="button" aria-pressed={field.distBasis === "los"} onClick={() => field.setSession({ distBasis: "los" })}>Line of sight</button>
        <button type="button" aria-pressed={field.distBasis === "horizontal"} onClick={() => field.setSession({ distBasis: "horizontal" })}>Horizontal</button>
      </div>
      <InfoTip label="About distance basis">Line of sight is what a plain rangefinder reads. Horizontal is an angle-compensated or map distance.{field.incline ? "" : " On a level shot both are the same."}</InfoTip>
    </fieldset>
  );
}

export function holdAt(field: ReturnType<typeof useField>, yd: number) {
  const { card, gun, settings } = field;
  if (!card || !gun) return null;
  const losYd = losDistance(yd, field.incline, field.distBasis);
  const p = atDist(card.sol.traj, losYd * 3);
  const dropIn = p.n * 12;
  const elev = Math.atan(-p.n / (losYd * 3)) * angularFactor(settings.adjUnit);
  const elevTurret = Math.atan(-p.n / (losYd * 3)) * angularFactor(gun.unit);
  const cross = field.windMph * Math.sin((field.windDeg * Math.PI) / 180);
  const lag = p.t - (losYd * 3) / card.em.mv;
  const driftIn = cross * 1.46667 * lag * 12;
  const windHold = Math.atan(driftIn / (losYd * 36)) * angularFactor(settings.adjUnit);
  const windTurret = Math.atan(driftIn / (losYd * 36)) * angularFactor(gun.unit);
  return { p, dropIn, elev, elevTurret, driftIn, windHold, windTurret, losYd };
}

export function ReticleTool({ showDistance = true }: { showDistance?: boolean }) {
  const field = useField();
  const { settings, session, quickYd } = field;
  const h = holdAt(field, quickYd);
  if (!h) return null;
  const windSide = h.windHold > 0.005 ? "hold right" : h.windHold < -0.005 ? "hold left" : "no wind hold";
  return (
    <div>
      {showDistance ? <MeasureField
        label={"Distance (" + distLabel(settings.distUnit) + ")"}
        internal={session.quickRange.trim() === "" ? String(Math.round(quickYd)) : session.quickRange}
        digits={0}
        toDisplay={(n) => displayDist(n, settings.distUnit)}
        toInternal={(n) => parseDist(n, settings.distUnit)}
        onCommit={(quickRange) => field.setSession({ quickRange })}
      /> : null}
      <Reticle unit={settings.adjUnit} elev={h.elev} wind={h.windHold} />
      <p className="summary">
        Put the target on the circle, so the crosshair sits above it and into the wind: {fmt(Math.abs(h.elev), 1)} {settings.adjUnit} {h.elev >= 0 ? "hold over" : "hold under"} · {fmt(Math.abs(h.windHold), 1)} {settings.adjUnit} {windSide}.
      </p>
      <p className="hint">Plain, unbranded {settings.adjUnit} hash reticle with marks every {settings.adjUnit === "MIL" ? "0.5 MIL" : "2 MOA"}. Holds assume a second-focal-plane scope at the magnification where its marks are true, or any first-focal-plane scope. Switch MOA/MIL in More.</p>
    </div>
  );
}

/** Suggested Truing known distance in the display unit: 1.5x the zero, rounded to the nearest 5, always past the zero. */
export function truingSuggestedDistance(zeroYd: number, distUnit: Parameters<typeof displayDist>[1]): number {
  const zero = displayDist(zeroYd, distUnit);
  let suggested = Math.round((zero * 1.5) / 5) * 5;
  while (suggested <= zero) suggested += 5;
  return suggested;
}

export function TruingTool() {
  const field = useField();
  const { gun, load, settings, session } = field;
  const [msg, setMsgText] = useState<string | null>(null);
  const [msgBlocked, setMsgBlocked] = useState(false);
  const setMsg = (text: string | null, blocked = false) => { setMsgText(text); setMsgBlocked(blocked); };
  if (!gun || !load || !field.ready) return null;
  const tune = readLoadTune(field.safe, gun.id, load.id);
  const trued = pairTrueMv(field.safe, gun.id, load.id);
  const baseMv = pairBaseMv(field.safe, gun.id, load.id, field.safe.notes[gun.id]);
  // session.trueRange is stored in yards; the field below converts for display.
  const rangeYd = parseFloat(session.trueRange) || 0;
  // Suggested known distance: about 1.5x this firearm's zero, rounded to the nearest 5 in the display unit, always past the zero.
  const suggested = truingSuggestedDistance(field.zeroYd, settings.distUnit);
  function run() {
    if (!gun || !load) return;
    if (!(rangeYd > 0)) {
      setMsg("Enter the known distance you shot at (past your zero).", true);
      return;
    }
    const obs = parseFloat(session.trueObserved);
    if (!Number.isFinite(obs) || obs <= 0) {
      setMsg("Enter how much you had to come up (or how far it dropped).", true);
      return;
    }
    const observed = session.trueKind === "angle" ? obs : Math.atan(parseDrop(obs, settings.distUnit) / (losDistance(rangeYd, field.incline, field.distBasis) * 36)) * angularFactor(settings.adjUnit);
    const res = trueMuzzleVelocity({ gun, load, tempF: field.tempF, altFt: field.altFt, pressureInHg: field.pressure, humidity: field.humidity, zeroYd: field.zeroYd, rangeYd, observed, unit: settings.adjUnit, customMv: baseMv, inclineDeg: field.incline, distBasis: field.distBasis, headFps: headwindFps(field.windMph, field.windDeg) });
    if (!res) {
      setMsg("No sensible speed matches that. Check the distance (it must be past your zero) and the amount.", true);
      return;
    }
    // A trued speed that is too fast for a Std-Pressure Only firearm is not saved.
    const tooFast = savedSpeedBlock(gun, load, res.mv59);
    if (tooFast) {
      setMsg("Not saved. Truing gave " + fmt(res.mv59, 0) + " fps. " + tooFast.reason + " Check the distance and the amount you entered.", true);
      return;
    }
    const from = fmt(displayDist(rangeYd, settings.distUnit), 0) + " " + distLabel(settings.distUnit) + " · " + fmt(observed, 2) + " " + settings.adjUnit;
    field.setSafe((prev) => writeLoadTune(prev, gun.id, load.id, { trueMv: String(Math.round(res.mv59)), trueFrom: from }));
    setMsg("Before: " + fmt(res.beforeMv59, 0) + " fps (" + fmt(res.beforeElev, 2) + " " + settings.adjUnit + "). After: " + fmt(res.mv59, 0) + " fps (" + fmt(observed, 2) + " " + settings.adjUnit + ").");
  }
  return (
    <div>
      <h3>Truing</h3>
      <p className="hint">Shoot at a known distance past your zero, then enter what it really took. The app adjusts this firearm and load's muzzle speed (stored as a 59°F value) to match. About 1.5 times your zero is a good start, and farther past your zero gives a cleaner speed read.</p>
      <MeasureField label={"Known distance (" + distLabel(settings.distUnit) + ")"} internal={session.trueRange} digits={0} toDisplay={(n) => displayDist(n, settings.distUnit)} toInternal={(n) => parseDist(n, settings.distUnit)} onCommit={(trueRange) => field.setSession({ trueRange })} disabled={settings.lockFirearm} placeholder={"e.g. " + suggested} />
      {(() => {
        // Model prediction at the known distance, so a wrong unit or typo shows up before truing.
        if (!(rangeYd > 0) || !field.card || !field.dopeOk) return null;
        const pred = holdAt(field, rangeYd);
        if (!pred) return null;
        const at = fmt(displayDist(rangeYd, settings.distUnit), 0) + " " + distLabel(settings.distUnit);
        const drop = fmt(displayDrop(Math.abs(pred.dropIn), settings.distUnit), 1) + " " + dropLabel(settings.distUnit);
        const dir = Math.abs(pred.elev) < 0.005 ? "on zero" : pred.elev > 0 ? "come-up" : "hold-under";
        return (
          <p className="hint truing-prediction" role="status">
            {"Model predicts at " + at + ": " + fmt(Math.abs(pred.elev), 2) + " " + settings.adjUnit + (dir === "on zero" ? " (on zero)" : " " + dir) + " · drop " + (pred.dropIn < 0 ? "-" : "") + drop + "."}
            {rangeYd <= field.zeroYd ? " Truing needs a distance past your zero." : ""}
          </p>
        );
      })()}
      <div className="seg two truing-kind" role="group" aria-label="What you measured">
        <button type="button" aria-pressed={session.trueKind === "angle"} onClick={() => field.setSession({ trueKind: "angle" })}>Come-up ({settings.adjUnit})</button>
        <button type="button" aria-pressed={session.trueKind === "drop"} onClick={() => field.setSession({ trueKind: "drop" })}>Drop ({dropLabel(settings.distUnit)})</button>
      </div>
      <MeasureField label={session.trueKind === "angle" ? "Come-up that hit (" + settings.adjUnit + ")" : "Drop below aim (" + dropLabel(settings.distUnit) + ")"} internal={session.trueObserved} digits={2} toDisplay={(n) => n} toInternal={(n) => Math.abs(n)} onCommit={(trueObserved) => field.setSession({ trueObserved })} disabled={settings.lockFirearm} />
      {msg ? <p className={msgBlocked ? "entry-note blocked" : "summary"} role={msgBlocked ? "alert" : "status"}>{msg}</p> : null}
      <div className="split">
        <button type="button" className="primary" onClick={run} disabled={settings.lockFirearm}>True it</button>
        <button type="button" className="ghost" disabled={settings.lockFirearm || (trued == null && session.trueObserved === "" && session.trueRange === "")} onClick={() => { field.setSafe((prev) => writeLoadTune(prev, gun.id, load.id, { trueMv: undefined, trueFrom: undefined })); field.setSession({ trueRange: "", trueObserved: "", trueKind: "angle" }); setMsg("Truing reset."); }}>Reset truing</button>
      </div>
      <p className="hint">{trued != null ? "Trued: " + fmt(trued, 0) + " fps from " + (tune.trueFrom ?? "a field check") + "." : "Not trued yet."} Without truing: {baseMv != null ? fmt(baseMv, 0) + " fps (saved)" : "catalog estimate"}.</p>
    </div>
  );
}

function MinExpField({ loadId, loads }: { loadId: string; loads: Load[] }) {
  const field = useField();
  const load = loads.find((l) => l.id === loadId);
  if (!load) return null;
  const me = minExpFor(field.safe, load);
  const info = expansionInfo(load);
  const low = userMinCaution(info, me.user ? me.fps : null);
  return (
    <div>
      <MeasureField
        label={"Min expansion speed (fps, default " + (load.minExp > 0 ? load.minExp : "n/a") + (info.expands && info.estimate ? ", estimate" : "") + ")"}
        internal={field.safe.minExp[load.id] ?? ""}
        digits={0}
        toDisplay={(n) => n}
        toInternal={(n) => Math.max(0, Math.min(3500, n))}
        disabled={field.settings.lockFirearm}
        onCommit={(value) =>
          field.setSafe((prev) => {
            const next = { ...prev.minExp };
            if (value === "") delete next[load.id];
            else next[load.id] = value;
            return { ...prev, minExp: next };
          })
        }
      />
      <p className="hint">{expansionSourceText(info)}</p>
      {low ? <p className="rule caution">CAUTION: {low}</p> : null}
      <p className="hint">{me.user ? "A higher value replaces the default in the game verdicts for this load. A lower value never extends game ranges past the default." : "Leave blank for the default."}</p>
    </div>
  );
}

function loadSpeedMessage(c: LoadSpeedCheck, mv: number, highPressure: boolean): string {
  const v = Math.round(mv);
  const why = c.basis === "saami" ? "the SAAMI limit for this cartridge and bullet weight (the fastest speed SAAMI lists plus its 90 fps tolerance)" : "5% above the fastest standard-pressure factory load of similar weight";
  if (c.status === "refuse") return "Can't be saved: " + v + " fps is more than 5% above " + why + " (" + c.limit + " fps), too fast for a real load in this cartridge. Check the speed, bullet weight, and caliber for a typo.";
  return v + " fps is above " + why + " (" + c.limit + " fps). " + (highPressure ? "" : "It can't be saved as not high pressure, so it will be saved as a high-pressure load and blocked on standard-pressure firearms. ") + "Check the speed for a typo.";
}

type GunDraft = { maker: string; model: string; cal: string; barrel: string; twist: string; sh: string; click: string; unit: "MOA" | "MIL"; zero: string; std: "" | "yes" | "no"; chamber: "" | Chamber };
type LoadDraft = { name: string; cal: string; wt: string; bc: string; drag: "G1" | "G7"; mv: string; hp: "" | "yes" | "no"; kind: "" | LoadKind; jacket: "" | "yes" | "no" | "unsure"; modern: "" | "yes" | "no" };
const CHAMBER_LABEL: Record<Chamber, string> = { "223rem": ".223 Rem", "556": "5.56 NATO", wylde: ".223 Wylde", unknown: "Not sure" };
const EMPTY_GUN: GunDraft = { maker: "", model: "", cal: "", barrel: "22", twist: "10", sh: "1.5", click: "0.25", unit: "MOA", zero: "100", std: "", chamber: "" };
const EMPTY_LOAD: LoadDraft = { name: "", cal: "", wt: "", bc: "", drag: "G1", mv: "", hp: "", kind: "", jacket: "", modern: "" };

/** Caliber picker for the add forms: a plain list of known calibers plus "Other (type it)". */
function CaliberPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const known = ALL_CALIBERS.includes(value);
  const [other, setOther] = useState(value !== "" && !known);
  const typing = other || (value !== "" && !known);
  return (
    <>
      <label className="field">
        <span>Caliber</span>
        <InputRow label="caliber" show={value !== "" || typing} onClear={() => { setOther(false); onChange(""); }}>
          <select
            value={typing ? OTHER_CAL : value}
            onChange={(e) => {
              if (e.target.value === OTHER_CAL) { setOther(true); onChange(""); }
              else { setOther(false); onChange(e.target.value); }
            }}
          >
            <option value="">Choose a caliber…</option>
            <option value={OTHER_CAL}>Other (type it)</option>
            {ALL_CALIBERS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </InputRow>
      </label>
      {typing ? <TextField label="Type the caliber" value={value} onChange={onChange} placeholder="e.g. .257 Roberts" /> : <p className="hint">Tap to pick from the list. Not listed? Choose Other (type it).</p>}
    </>
  );
}
const OTHER_CAL = "__other__";

function CustomSection() {
  const field = useField();
  const { safe } = field;
  const locked = field.settings.lockFirearm;
  const [gun, setGun] = useState<GunDraft | null>(null);
  const [load, setLoad] = useState<LoadDraft | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const tg = (k: keyof GunDraft) => (e: { target: { value: string } }) => setGun((d) => (d ? { ...d, [k]: e.target.value } : d));
  const tl = (k: keyof LoadDraft) => (e: { target: { value: string } }) => setLoad((d) => (d ? { ...d, [k]: e.target.value } : d));
  const gv = (k: keyof GunDraft) => (v: string) => setGun((d) => (d ? { ...d, [k]: v } : d));
  const lv = (k: keyof LoadDraft) => (v: string) => setLoad((d) => (d ? { ...d, [k]: v } : d));
  // Ids of the saved custom firearm / load being edited (null while adding a new one). Edits keep the same id.
  const [editGunId, setEditGunId] = useState<string | null>(null);
  const [editLoadId, setEditLoadId] = useState<string | null>(null);
  // Custom firearm / load waiting for delete confirmation (deleting also removes saved rigs that used it).
  const [confirmDelete, setConfirmDelete] = useState<{ kind: "gun" | "load"; id: string } | null>(null);
  function clearActiveIfRemoved(removedRigIds: string[]) {
    if (field.session.activeLoadoutId && removedRigIds.includes(field.session.activeLoadoutId)) field.setSession({ activeLoadoutId: null });
  }
  function deleteCustomGun(id: string) {
    if (locked) return;
    if (editGunId === id) closeForms();
    // Compute the removal from the current safe up front so the active-rig cleanup never reads a deferred updater result.
    const res = deleteCustomItemWithRigs(safe, { gunId: id });
    field.setSafe(res.safe);
    clearActiveIfRemoved(res.removedRigIds);
    if (field.session.gunId === id) field.setSession({ gunId: "", loadId: "" });
    if (field.session.compareGunId === id) field.setSession({ compareGunId: "", compareLoadId: "" });
    setConfirmDelete(null);
  }
  function deleteCustomLoad(id: string) {
    if (locked) return;
    if (editLoadId === id) closeForms();
    // Compute the removal from the current safe up front so the active-rig cleanup never reads a deferred updater result.
    const res = deleteCustomItemWithRigs(safe, { loadId: id });
    field.setSafe(res.safe);
    clearActiveIfRemoved(res.removedRigIds);
    if (field.session.loadId === id) field.setSession({ loadId: "" });
    if (field.session.compareLoadId === id) field.setSession({ compareLoadId: "" });
    setConfirmDelete(null);
  }
  const liveSpeed = load ? customLoadSpeedCheck(load.cal.trim(), parseFloat(load.wt), parseFloat(load.mv), load.hp === "yes") : { status: "ok" as const, limit: null, basis: null };
  function startEditGun(g: CustomGunData) {
    setMsg(null);
    setLoad(null);
    setEditLoadId(null);
    setEditGunId(g.id);
    setGun({ maker: g.maker, model: g.model, cal: g.cal, barrel: String(g.barrel), twist: String(g.twist), sh: String(g.sh), click: String(g.click), unit: g.unit, zero: String(g.zero), std: g.std ? "yes" : "no", chamber: g.chamber ?? "" });
  }
  function startEditLoad(l: CustomLoadData) {
    setMsg(null);
    setGun(null);
    setEditGunId(null);
    setEditLoadId(l.id);
    setLoad({
      name: l.name,
      cal: l.cal,
      wt: String(l.wt),
      bc: String(l.bc),
      drag: l.drag,
      mv: String(l.mv),
      hp: l.hp ? "yes" : "no",
      kind: l.kind ?? effectiveLoadKind(l),
      jacket: l.lead === false ? "yes" : l.lead === true ? "no" : "unsure",
      modern: l.modernOnly === false ? "no" : "yes",
    });
  }
  function closeForms() {
    setGun(null);
    setLoad(null);
    setEditGunId(null);
    setEditLoadId(null);
  }
  function saveGun() {
    if (!gun) return;
    if (!gun.model.trim() || !gun.cal.trim()) return setMsg("Enter at least a model and a caliber.");
    if (!gun.std) return setMsg("Answer the standard-pressure question.");
    if (is223Family(gun.cal.trim()) && chamberFromCalLabel(gun.cal.trim()) == null && !gun.chamber) return setMsg("Answer the barrel stamp question.");
    const editingId = editGunId && safe.customGuns.some((g) => g.id === editGunId) ? editGunId : null;
    const data = sanitizeCustomGuns([{ id: editingId ?? newCustomId("cg"), maker: gun.maker, model: gun.model, cal: gun.cal, barrel: gun.barrel, twist: gun.twist, sh: gun.sh, click: gun.click, unit: gun.unit, zero: gun.zero, std: gun.std === "yes", chamber: gun.chamber || chamberFromCalLabel(gun.cal.trim()) || "unknown" }])[0] as CustomGunData | undefined;
    if (!data) return setMsg("Check the entries.");
    if (editingId) {
      // Same id, so saved notes, chrono speeds, My Safe membership, and the current selection stay attached.
      field.setSafe((prev) => {
        const before = prev.customGuns.find((g) => g.id === editingId);
        // Changing the standard-pressure answer to "No" (modern) needs the one-time high-pressure disclaimer again.
        const becameModern = before != null && before.std !== false && data.std === false;
        return { ...prev, customGuns: prev.customGuns.map((g) => (g.id === editingId ? data : g)), hpAccepted: becameModern ? prev.hpAccepted.filter((x) => x !== editingId) : prev.hpAccepted };
      });
      // If the edited firearm is selected and its ammo no longer fits it, clear the ammo.
      const shaped = customGun(data);
      const fits = (id: string) => !id || compatibleLoads(shaped, libraryLoads(safe)).some((l) => l.id === id);
      if (field.session.gunId === editingId && !fits(field.session.loadId)) field.setSession({ loadId: "" });
      if (field.session.compareGunId === editingId && !fits(field.session.compareLoadId)) field.setSession({ compareLoadId: "" });
    } else {
      field.setSafe((prev) => ({ ...prev, customGuns: [...prev.customGuns, data] }));
    }
    closeForms();
    setMsg((editingId ? "Saved " : "Added ") + data.maker + " " + data.model + ".");
  }
  function saveLoad() {
    if (!load) return;
    if (!load.name.trim() || !load.cal.trim() || !(parseFloat(load.wt) > 0) || !(parseFloat(load.bc) > 0) || !(parseFloat(load.mv) > 0)) return setMsg("Enter name, caliber, weight, BC, and velocity.");
    if (!load.hp) return setMsg("Answer the high-pressure question.");
    const speed = customLoadSpeedCheck(load.cal.trim(), parseFloat(load.wt), parseFloat(load.mv), load.hp === "yes");
    if (speed.status === "refuse") return setMsg(loadSpeedMessage(speed, parseFloat(load.mv), load.hp === "yes"));
    if (!load.kind) return setMsg("Choose the bullet type.");
    if (!load.jacket) return setMsg("Answer the jacket question.");
    if (canonicalCaliber(load.cal) === ".45-70" && !load.modern) return setMsg("Answer the modern lever action question.");
    const editingId = editLoadId && safe.customLoads.some((l) => l.id === editLoadId) ? editLoadId : null;
    const data = sanitizeCustomLoads([{ id: editingId ?? newCustomId("cl"), name: load.name, cal: load.cal, wt: load.wt, bc: load.bc, drag: load.drag, mv: load.mv, hp: load.hp === "yes" || speed.status !== "ok", kind: load.kind, lead: load.jacket !== "yes", ...(canonicalCaliber(load.cal) === ".45-70" ? { modernOnly: load.modern !== "no" } : {}) }])[0] as CustomLoadData | undefined;
    if (!data) return setMsg("Check the entries.");
    if (editingId) {
      // Same id, so a saved minimum expansion speed and saved chrono / trued speeds stay attached.
      field.setSafe((prev) => ({ ...prev, customLoads: prev.customLoads.map((l) => (l.id === editingId ? data : l)) }));
      // If the edited load is selected and no longer fits its firearm (for example a caliber change), clear the ammo.
      const shaped = customLoad(data);
      const fits = (gunId: string) => {
        const g = gunId ? field.allGuns.find((x) => x.id === gunId) : undefined;
        return !g || compatibleLoads(g, [shaped]).some((l) => l.id === editingId);
      };
      if (field.session.loadId === editingId && !fits(field.session.gunId)) field.setSession({ loadId: "" });
      if (field.session.compareLoadId === editingId && !fits(field.session.compareGunId)) field.setSession({ compareLoadId: "" });
    } else {
      field.setSafe((prev) => ({ ...prev, customLoads: [...prev.customLoads, data] }));
    }
    closeForms();
    setMsg((editingId ? "Saved " : "Added ") + data.name + ".");
  }
  return (
    <div>
      <h3 className="section-head">3. Your own firearms and loads</h3>
      <p className="hint">For a firearm or load that isn't in the library. Added items are marked Custom, stay on this phone, and are included in backups. All safety rules apply.</p>
      <div className="gun-list">
        {safe.customGuns.map((g) => (
          <div key={g.id} className="gun-row"><div className="check-row">
            <span>{g.maker} {g.model} · {g.cal}{g.chamber ? " · " + CHAMBER_LABEL[g.chamber] : ""}{g.std ? " · Std-Pressure" : ""}</span>
            <span className="pill warn">Custom</span>
            <button type="button" className="ghost" disabled={locked} onClick={() => startEditGun(g)}>Edit</button>
            <button type="button" className="ghost" disabled={locked} aria-expanded={confirmDelete?.kind === "gun" && confirmDelete.id === g.id} onClick={() => { if (locked) return; setConfirmDelete(confirmDelete?.kind === "gun" && confirmDelete.id === g.id ? null : { kind: "gun", id: g.id }); }}>Delete</button>
          </div>
          {confirmDelete?.kind === "gun" && confirmDelete.id === g.id ? (() => {
            const rigs = savedRigsUsing(safe, { gunId: g.id }).length;
            return (
              <div className="rule std custom-delete-confirm" role="alert">
                <p>Delete {g.maker} {g.model}?{rigs > 0 ? " Also removes " + rigs + " saved rig" + (rigs === 1 ? "" : "s") + " using this firearm." : ""}</p>
                <div className="split">
                  <button type="button" className="danger" disabled={locked} onClick={() => deleteCustomGun(g.id)}>Confirm delete</button>
                  <button type="button" className="ghost" onClick={() => setConfirmDelete(null)}>Cancel</button>
                </div>
              </div>
            );
          })() : null}
          </div>
        ))}
        {safe.customLoads.map((l) => (
          <div key={l.id} className="gun-row"><div className="check-row">
            <span>{l.name} · {l.cal} · {l.wt} gr · {l.drag} {l.bc} · {l.mv} fps{l.hp ? " · High-pressure" : ""}</span>
            <span className="pill warn">Custom</span>
            <button type="button" className="ghost" disabled={locked} onClick={() => startEditLoad(l)}>Edit</button>
            <button type="button" className="ghost" disabled={locked} aria-expanded={confirmDelete?.kind === "load" && confirmDelete.id === l.id} onClick={() => { if (locked) return; setConfirmDelete(confirmDelete?.kind === "load" && confirmDelete.id === l.id ? null : { kind: "load", id: l.id }); }}>Delete</button>
          </div>
          {confirmDelete?.kind === "load" && confirmDelete.id === l.id ? (() => {
            const rigs = savedRigsUsing(safe, { loadId: l.id }).length;
            return (
              <div className="rule std custom-delete-confirm" role="alert">
                <p>Delete {l.name}?{rigs > 0 ? " Also removes " + rigs + " saved rig" + (rigs === 1 ? "" : "s") + " using this load." : ""}</p>
                <div className="split">
                  <button type="button" className="danger" disabled={locked} onClick={() => deleteCustomLoad(l.id)}>Confirm delete</button>
                  <button type="button" className="ghost" onClick={() => setConfirmDelete(null)}>Cancel</button>
                </div>
              </div>
            );
          })() : null}
          </div>
        ))}
      </div>
      {gun ? (
        <div className="card-inset">
          <h3>{editGunId ? "Edit firearm" : "Add a firearm"}</h3>
          <div className="split">
            <TextField label="Maker" value={gun.maker} onChange={gv("maker")} complete={(t) => makerCompletion(t)} />
            <TextField label="Model" value={gun.model} onChange={gv("model")} />
          </div>
          <CaliberPicker value={gun.cal} onChange={gv("cal")} />
          <div className="split">
            <TextField label="Barrel (in)" inputMode="decimal" value={gun.barrel} onChange={gv("barrel")} />
            <TextField label="Twist (1 in …)" inputMode="decimal" value={gun.twist} onChange={gv("twist")} />
          </div>
          <div className="split">
            <TextField label="Sight height (in)" inputMode="decimal" value={gun.sh} onChange={gv("sh")} />
            <TextField label="Zero (yd)" inputMode="decimal" value={gun.zero} onChange={gv("zero")} />
          </div>
          <div className="split">
            <TextField label="Click size" inputMode="decimal" value={gun.click} onChange={gv("click")} />
            <label className="field"><span>Click unit</span><select value={gun.unit} onChange={tg("unit")}><option value="MOA">MOA</option><option value="MIL">MIL</option></select></label>
          </div>
          {is223Family(gun.cal.trim()) ? (
            <fieldset className="choice">
              <legend>What is stamped on the barrel?</legend>
              <div className="seg wrap" role="group">
                {(["223rem", "556", "wylde", "unknown"] as const).map((c) => (
                  <button key={c} type="button" aria-pressed={gun.chamber === c} onClick={() => setGun({ ...gun, chamber: c })}>{CHAMBER_LABEL[c]}</button>
                ))}
              </div>
              <p className="hint">5.56 NATO ammunition in a .223 Rem chamber is an unsafe combination (SAAMI). 5.56 NATO loads stay blocked unless the barrel is stamped 5.56 NATO or .223 Wylde. If you pick "Not sure", 5.56 NATO loads stay blocked. .223 Rem ammunition is fine in all of them.</p>
            </fieldset>
          ) : null}
          <fieldset className="choice">
            <legend>Is this an older firearm that should use standard-pressure ammunition only?</legend>
            <div className="seg" role="group">
              <button type="button" aria-pressed={gun.std === "yes"} onClick={() => setGun({ ...gun, std: "yes" })}>Yes</button>
              <button type="button" aria-pressed={gun.std === "no"} onClick={() => setGun({ ...gun, std: "no" })}>No</button>
            </div>
            <p className="hint">Yes blocks high-pressure, +P, and hyper-velocity loads, the same as the built-in older firearms. No allows them only after you accept a one-time disclaimer.</p>
          </fieldset>
          <div className="split">
            <button type="button" className="primary" onClick={saveGun}>{editGunId ? "Save changes" : "Save firearm"}</button>
            <button type="button" className="ghost" onClick={closeForms}>Cancel</button>
          </div>
        </div>
      ) : null}
      {load ? (
        <div className="card-inset">
          <h3>{editLoadId ? "Edit load or handload" : "Add a load or handload"}</h3>
          <TextField label="Name" value={load.name} onChange={lv("name")} placeholder="e.g. 165 gr handload" />
          <CaliberPicker value={load.cal} onChange={lv("cal")} />
          <div className="split">
            <TextField label="Bullet weight (gr)" inputMode="decimal" value={load.wt} onChange={lv("wt")} />
            <TextField
              label="Muzzle velocity (fps)"
              inputMode="decimal"
              value={load.mv}
              onChange={lv("mv")}
              invalid={liveSpeed.status === "refuse"}
              note={liveSpeed.status !== "ok" ? <small className="entry-note blocked" role="alert">{loadSpeedMessage(liveSpeed, parseFloat(load.mv), load.hp === "yes")}</small> : null}
            />
          </div>
          <div className="split">
            <TextField label="BC" inputMode="decimal" value={load.bc} onChange={lv("bc")} />
            <label className="field"><span>Drag model</span><select value={load.drag} onChange={tl("drag")}><option value="G1">G1</option><option value="G7">G7</option></select></label>
          </div>
          <fieldset className="choice">
            <legend>Is this a high-pressure, +P, or hyper-velocity load?</legend>
            <div className="seg" role="group">
              <button type="button" aria-pressed={load.hp === "yes"} onClick={() => setLoad({ ...load, hp: "yes" })}>Yes</button>
              <button type="button" aria-pressed={load.hp === "no"} onClick={() => setLoad({ ...load, hp: "no" })}>No</button>
            </div>
            <p className="hint">If unsure, answer Yes. High-pressure loads never show on standard-pressure firearms.</p>
          </fieldset>
          <fieldset className="choice">
            <legend>Bullet type</legend>
            <div className="seg" role="group">
              <button type="button" aria-pressed={load.kind === "expanding"} onClick={() => setLoad({ ...load, kind: "expanding" })}>Expanding</button>
              <button type="button" aria-pressed={load.kind === "fmj"} onClick={() => setLoad({ ...load, kind: "fmj" })}>FMJ / target</button>
              <button type="button" aria-pressed={load.kind === "solid"} onClick={() => setLoad({ ...load, kind: "solid" })}>Solid</button>
              <button type="button" aria-pressed={load.kind === "cast"} onClick={() => setLoad({ ...load, kind: "cast" })}>Cast lead</button>
            </div>
            <p className="hint">FMJ, target, match, and cast lead bullets are never recommended for game. A name such as FMJ, Match, SMK, or Cast is treated the same way, whatever you pick.</p>
          </fieldset>
          <fieldset className="choice">
            <legend>Is the bullet copper-jacketed or plated (not bare lead)?</legend>
            <div className="seg" role="group">
              <button type="button" aria-pressed={load.jacket === "yes"} onClick={() => setLoad({ ...load, jacket: "yes" })}>Yes</button>
              <button type="button" aria-pressed={load.jacket === "no"} onClick={() => setLoad({ ...load, jacket: "no" })}>No</button>
              <button type="button" aria-pressed={load.jacket === "unsure"} onClick={() => setLoad({ ...load, jacket: "unsure" })}>Not sure</button>
            </div>
            <p className="hint">Gas-operated pistols need jacketed or plated bullets. Anything but Yes is treated as lead.</p>
          </fieldset>
          {canonicalCaliber(load.cal) === ".45-70" ? (
            <fieldset className="choice">
              <legend>Is this a modern lever action only .45-70 load?</legend>
              <div className="seg" role="group">
                <button type="button" aria-pressed={load.modern === "yes"} onClick={() => setLoad({ ...load, modern: "yes" })}>Yes</button>
                <button type="button" aria-pressed={load.modern === "no"} onClick={() => setLoad({ ...load, modern: "no" })}>No</button>
              </div>
              <p className="hint">If unsure, answer Yes. Loads faster than standard factory .45-70 are treated as modern-lever-only either way.</p>
            </fieldset>
          ) : null}
          <div className="split">
            <button type="button" className="primary" onClick={saveLoad}>{editLoadId ? "Save changes" : "Save load"}</button>
            <button type="button" className="ghost" onClick={closeForms}>Cancel</button>
          </div>
        </div>
      ) : null}
      {!gun && !load ? (
        <div className="split">
          <button type="button" className="ghost" disabled={locked} onClick={() => { closeForms(); setMsg(null); setGun({ ...EMPTY_GUN }); }}>Add firearm</button>
          <button type="button" className="ghost" disabled={locked} onClick={() => { closeForms(); setMsg(null); setLoad({ ...EMPTY_LOAD }); }}>Add load</button>
        </div>
      ) : null}
      {msg ? <p className="hint">{msg}</p> : null}
    </div>
  );
}
