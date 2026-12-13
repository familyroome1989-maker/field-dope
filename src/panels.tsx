import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { CALIBERS, COVERAGE_TIERS, GAME, GUNS, compatibleLoads, type Gun, type Load } from "./ballistics/catalog";
import { atDist, angularFactor, effectiveMv, fmt, muzzleEnergy, sightCorrection, turretClicks } from "./ballistics/solver";
import { VERDICT_COUNT_KEYS, evaluateSuitability, rowsForGameList, topRecommendedNames, verdictCounts, verdictTone } from "./ballistics/suitability";
import { TrajectoryChart } from "./components/TrajectoryChart";
import { MeasureField } from "./components/MeasureField";
import { WindCompass } from "./components/WindCompass";
import { applyNote, customMvFor, pairChrono, pairMoa, selectGun, useField, zeroFor, type SuitRow } from "./model";
import { isNativeApp, shareNativeCard } from "./native";
import { emptyNote, exportBackup, parseBackup, readLoadTune, writeLoadTune, type GunNote, type SafeData } from "./storage";
import { altLabel, displayAlt, displayDist, displayDrop, displayPressure, displayTemp, displayWind, distLabel, dropLabel, parseAlt, parseDist, parsePressure, parseTemp, parseWind, pressureLabel, tempLabel, windLabel } from "./units";
import { FieldError, describeConditions, loadFieldConditions } from "./weather";

function speedTag(safe: SafeData, gun: Gun, load: Load, tempF: number): string {
  const saved = pairChrono(safe, gun.id, load.id, safe.notes[gun.id]);
  const em = effectiveMv(gun, load, tempF, saved);
  return " · " + Math.round(em.mv) + " fps · " + (em.source === "saved" ? "Chrono" : "Est.");
}

function bandCovers(band: string, yd: number): boolean {
  const match = band.match(/(\d+)\s*[–-]\s*(\d+)/);
  if (!match) return false;
  return yd >= Number(match[1]) && yd <= Number(match[2]);
}

function topLine(rows: SuitRow[]): string {
  const top = rows.filter((r) => r.verdict.startsWith("Recommended")).slice(0, 3);
  if (top.length === 0) return "No recommended species for this load.";
  return "Top 3 → " + top.map((r, i) => "#" + (i + 1) + " " + r.name + " — " + r.band).join(" · ");
}

export function SetupPanel() {
  const field = useField();
  const [banner, setBanner] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const { settings, session, gun, load, loads, guns, ammoBlocked } = field;
  const zeros = [25, 50, 100, 200];

  return (
    <section className="card" aria-labelledby="setup-heading">
      <h2 id="setup-heading">Inputs</h2>
      {banner ? <p className={banner.tone === "error" ? "banner error" : "banner info"} role={banner.tone === "error" ? "alert" : "status"}>{banner.text}</p> : null}
      <div className="lib-row" role="group" aria-label="Firearm library">
        <button type="button" className={settings.firearmList === "library" ? "seg-on" : "ghost"} onClick={() => field.setSettings({ firearmList: "library" })} disabled={settings.lockFirearm}>
          Full Firearm Library
        </button>
        <button type="button" className={settings.firearmList === "safe" ? "seg-on" : "ghost"} onClick={() => field.setSettings({ firearmList: "safe" })} disabled={settings.lockFirearm}>
          My Safe
        </button>
      </div>
      {settings.appMode === "hunting" ? (
      <div className="lib-row" role="group" aria-label="Game library">
        <button type="button" className={settings.gameList === "all" ? "seg-on" : "ghost"} onClick={() => field.setSettings({ gameList: "all" })}>
          Full Game Library
        </button>
        <button type="button" className={settings.gameList === "mine" ? "seg-on" : "ghost"} onClick={() => field.setSettings({ gameList: "mine" })}>
          My Game
        </button>
      </div>
      ) : null}
      <CaliberSelect locked={settings.lockFirearm} />
      {guns.length === 0 ? <p className="rule std">No firearms in this view. Choose All Calibers, or switch to the full library.</p> : null}

      <label className="field">
        <span>Firearm</span>
        <select value={session.gunId} onChange={(e) => selectGun(field, e.target.value)} disabled={settings.lockFirearm}>
          <option value="">Select a firearm…</option>
          {guns.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Ammo</span>
        <select value={session.loadId} onChange={(e) => field.setSession({ loadId: e.target.value })} disabled={!gun || ammoBlocked || settings.lockFirearm}>
          <option value="">Select ammo…</option>
          {(ammoBlocked ? [] : loads).map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}{gun ? speedTag(field.safe, gun, l, field.tempF) : ""}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">{!gun ? "Choose a firearm to see compatible loads." : ammoBlocked ? "No ammo in the current caliber filter." : loads.length + " compatible loads"}</p>
      {gun ? (
        <div className={gun.std ? "rule std" : "rule modern"} role="note">
          {gun.std ? "Std-Pressure Only. High-pressure, +P, and hyper-velocity loads stay hidden." : "Modern firearm. High-pressure loads are allowed."}
        </div>
      ) : null}

      {gun ? (
        <fieldset className="choice">
          <legend>Zero ({distLabel(settings.distUnit)})</legend>
          <div className="seg" role="group" aria-label="Zero range">
            {zeros.map((z) => (
              <button key={z} type="button" aria-pressed={Math.round(field.zeroYd) === z} disabled={settings.lockFirearm} onClick={() => field.updateNote(gun.id, { zeroYd: String(z) })}>
                {settings.distUnit === "m" ? Math.round(displayDist(z, "m")) : z}
              </button>
            ))}
            <button type="button" aria-pressed={![25, 50, 100, 200].includes(Math.round(field.zeroYd))} disabled={settings.lockFirearm} onClick={() => field.updateNote(gun.id, { zeroYd: String(field.zeroYd) })}>
              Custom
            </button>
          </div>
          {![25, 50, 100, 200].includes(Math.round(field.zeroYd)) ? (
            <MeasureField
              label={"Custom zero (" + distLabel(settings.distUnit) + ")"}
              internal={String(field.zeroYd)}
              digits={0}
              toDisplay={(n) => displayDist(n, settings.distUnit)}
              toInternal={(n) => parseDist(n, settings.distUnit)}
              onCommit={(zeroYd) => { if (!settings.lockFirearm) field.updateNote(gun.id, { zeroYd }); }}
              disabled={settings.lockFirearm}
            />
          ) : null}
        </fieldset>
      ) : null}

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
            <input
              inputMode="decimal"
              value={String(Math.min(45, Math.abs(field.incline) || 0))}
              onChange={(e) => {
                const mag = Math.max(0, Math.min(45, parseFloat(e.target.value) || 0));
                const sign = field.incline < 0 ? -1 : field.incline > 0 ? 1 : 0;
                field.setSession({ incline: String(sign * mag) });
              }}
            />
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
        {settings.lockFirearm || settings.lockWeather || settings.lockCompass ? <span className="lock-note">Locked in Settings</span> : null}
      </div>
      <p className="hint">
        Relative wind {fmt(field.windDeg, 0)}° · drift {field.drift}.
      </p>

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
      <MeasureField
        label={"Barometric pressure (" + pressureLabel(settings.pressureUnit) + ")"}
        internal={session.pressure}
        digits={settings.pressureUnit === "hPa" ? 0 : 2}
        toDisplay={(n) => displayPressure(n, settings.pressureUnit)}
        toInternal={(n) => parsePressure(n, settings.pressureUnit)}
        onCommit={(pressure) => field.editWeather({ pressure })}
        disabled={settings.lockWeather}
      />
      <p className="hint">29.92 inHg is standard sea-level pressure. Altitude still adjusts the air density.</p>
      <MeasureField
        label="Humidity (%)"
        internal={session.humidity}
        digits={0}
        toDisplay={(n) => n}
        toInternal={(n) => Math.max(0, Math.min(100, n))}
        onCommit={(humidity) => field.editWeather({ humidity })}
        disabled={settings.lockWeather}
      />
      {gun && load ? (
      <>
      <dl className="facts">
        <div>
          <dt>Rifle</dt>
          <dd>
            {gun.cal} · {gun.barrel} in barrel · 1:{gun.twist} twist · sight {fmt(gun.sh, 2)} in
          </dd>
        </div>
        <div>
          <dt>Turret</dt>
          <dd>{gun.scope}</dd>
        </div>
        <div>
          <dt>Load</dt>
          <dd>
            {load.wt} gr · {load.drag} BC {fmt(load.drag === "G7" ? load.g7 : load.g1, 3)} · {load.type}
            {field.card ? " · " + fmt(field.card.em.mv, 0) + " fps · " + (field.card.em.source === "saved" ? "Chrono" : "Est.") : ""}
          </dd>
        </div>
      </dl>
      {gun && load && !settings.lockFirearm ? (
        <LoadTuneFields gunId={gun.id} loadId={load.id} loads={loads} />
      ) : null}
      </>
      ) : null}
    </section>
  );
}

export function DopePanel() {
  const field = useField();
  const { settings, session, gun, load, card, mpbr, series } = field;
  if (!gun || !load) {
    return (
      <section className="card">
        <h2>DOPE</h2>
        <p>Select a firearm and a load on Inputs.</p>
      </section>
    );
  }
  const tools = [
    ["hold", "Hold"],
    ["chart", "Chart"],
    ["table", "Table"],
    ["compare", "Compare"],
    ["sight", "Sight-in"],
  ] as const;

  return (
    <section className="card" aria-labelledby="dope-heading">
      <h2 id="dope-heading">DOPE</h2>
      <p className="summary-bar">
        <strong>{gun.name}</strong>
        <span>
          {load.name} · zero {fmt(displayDist(field.zeroYd, settings.distUnit), 0)} {distLabel(settings.distUnit)}
          {field.card ? " · " + fmt(field.card.em.mv, 0) + " fps · " + (field.card.em.source === "saved" ? "Chrono" : "Est.") : ""}
          {field.incline ? " · " + fmt(field.incline, 0) + "° incline" : ""}
        </span>
      </p>
      {!field.ready ? <p className="rule std">Enter temperature, altitude, and pressure on Inputs, or use your location.</p> : null}
      <div className="tool-row" role="tablist" aria-label="DOPE tools">
        {tools.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={session.tool === id} onClick={() => field.setSession({ tool: id })}>
            {label}
          </button>
        ))}
      </div>
      {session.tool === "hold" ? <HoldTool /> : null}
      {session.tool === "chart" && series && card && settings.appMode === "hunting" ? (
        <div>
          <div className="split">
            <label className="field">
              <span>Vital zone (in)</span>
              <select value={session.vitalIn} onChange={(e) => field.setSession({ vitalIn: e.target.value })}>
                {["4", "6", "8", "10"].map((v) => (
                  <option key={v} value={v}>
                    ±{Number(v) / 2} in ({v} in)
                  </option>
                ))}
              </select>
            </label>
            <p className="metric-inline">
              <strong>{mpbr == null ? "—" : fmt(displayDist(mpbr, settings.distUnit), 0)}</strong>
              <span>Point-blank {distLabel(settings.distUnit)}</span>
            </p>
          </div>
          <TrajectoryChart points={series.points} floor={series.floor} ceiling={series.ceiling} zeroYd={field.zeroYd} maxYd={field.maxYd} vitalIn={field.vital} />
          <p className="hint">Shaded band is the vital zone around the line of sight. The dashed mark is your zero.</p>
        </div>
      ) : null}
      {session.tool === "chart" && series && card && settings.appMode === "range" ? (
        <TrajectoryChart points={series.points} floor={series.floor} ceiling={series.ceiling} zeroYd={field.zeroYd} maxYd={field.maxYd} />
      ) : null}
      {session.tool === "table" ? <TableTool /> : null}
      {session.tool === "compare" ? <CompareTool /> : null}
      {session.tool === "sight" ? <SightTool /> : null}
      <p className="hint">Holds use {settings.adjUnit}. Clicks use this rifle’s {gun.click} {gun.unit} turret.</p>
    </section>
  );
}

function HoldTool() {
  const field = useField();
  const { card, gun, load, settings, session, suit, quickYd } = field;
  if (!card || !gun || !load) return null;
  const p = atDist(card.sol.traj, quickYd * 3);
  const dropIn = p.n * 12;
  const elev = Math.atan(-p.n / (quickYd * 3)) * angularFactor(settings.adjUnit);
  const elevTurret = Math.atan(-p.n / (quickYd * 3)) * angularFactor(gun.unit);
  const cross = field.windMph * Math.sin((field.windDeg * Math.PI) / 180);
  const lag = p.t - (quickYd * 3) / card.em.mv;
  const driftIn = cross * 1.46667 * lag * 12;
  const windHold = Math.atan(driftIn / (quickYd * 36)) * angularFactor(settings.adjUnit);
  const windTurret = Math.atan(driftIn / (quickYd * 36)) * angularFactor(gun.unit);
  const inside = Math.abs(dropIn) <= field.vital / 2;
  const scoped = rowsForGameList(suit, settings.gameList, selectedGameNames(field.safe.myGameIds));
  const game = scoped.note ? null : scoped.rows.find((r) => r.verdict.startsWith("Recommended") && bandCovers(r.band, quickYd));
  const gameText = scoped.note
    ? scoped.note
    : game
      ? game.name + " · " + game.verdict + " · " + game.band
      : settings.gameList === "mine"
        ? "None of the selected My Game species cover this distance."
        : "No recommended species covers this exact distance.";
  return (
    <div>
      <MeasureField
        label={"Exact distance (" + distLabel(settings.distUnit) + ")"}
        internal={session.quickRange}
        digits={0}
        toDisplay={(n) => displayDist(n, settings.distUnit)}
        toInternal={(n) => parseDist(n, settings.distUnit)}
        onCommit={(quickRange) => field.setSession({ quickRange })}
      />
      <input
        className="slider"
        type="range"
        min={settings.distUnit === "m" ? 10 : 25}
        max={settings.distUnit === "m" ? 900 : 1000}
        value={Math.round(displayDist(quickYd, settings.distUnit))}
        onChange={(e) => field.setSession({ quickRange: String(parseDist(Number(e.target.value), settings.distUnit)) })}
      />
      <div className="hero-holds">
        <article>
          <p>{fmt(elev, 2)}</p>
          <h3>
            {settings.adjUnit} elevation · {fmt(turretClicks(elevTurret, gun.click), 1)} clicks {elev >= 0 ? "up" : "down"}
          </h3>
        </article>
        <article>
          <p>{fmt(windHold, 2)}</p>
          <h3>
            {settings.adjUnit} wind · {fmt(turretClicks(windTurret, gun.click), 1)} clicks
          </h3>
        </article>
      </div>
      <div className="metrics">
        <article>
          <p>{fmt(p.v, 0)}</p>
          <h3>Impact fps</h3>
        </article>
        <article>
          <p>{fmt(muzzleEnergy(load.wt, p.v), 0)}</p>
          <h3>Energy ft-lb</h3>
        </article>
        <article>
          <p>{fmt(displayDrop(dropIn, settings.distUnit), 1)}</p>
          <h3>Drop {dropLabel(settings.distUnit)}</h3>
        </article>
        <article>
          <p>{fmt(displayDrop(driftIn, settings.distUnit), 1)}</p>
          <h3>Drift {dropLabel(settings.distUnit)}</h3>
        </article>
      </div>
      <p className={inside ? "rule modern" : "rule std"}>{settings.appMode === "hunting" ? (inside ? "Inside the vital zone — point and shoot." : "Outside the vital zone — hold over.") : "Hold for drop and wind. Confirm on paper."}</p>
      <p className="summary">{settings.appMode === "hunting" ? gameText : ""}</p>
      <p className="hint">{settings.appMode === "hunting" ? (settings.gameList === "mine" ? "Showing My Game only. " : "Showing the full game library. ") : ""}Drift is {field.drift}.</p>
    </div>
  );
}

function TableTool() {
  const field = useField();
  const { rows, gun, settings, session } = field;
  const [open, setOpen] = useState(false);
  const ranges = [100, 200, 300, 500];
  if (!gun) return null;
  return (
    <div>
      <div className="seg" role="group" aria-label="Table length">
        {ranges.map((r) => (
          <button key={r} type="button" aria-pressed={session.maxRange === String(r)} onClick={() => field.setSession({ maxRange: String(r) })}>
            {settings.distUnit === "m" ? Math.round(displayDist(r, "m")) : r}
          </button>
        ))}
      </div>
      <button type="button" className="ghost reset" onClick={() => setOpen(true)}>
        Print pocket card
      </button>
      {open ? <PocketModal onClose={() => setOpen(false)} /> : null}
      <div className="dope-cards">
        {rows.map((row) => (
          <RangeCard key={row.yards} row={row} />
        ))}
      </div>
      <div className="table-scroll dope-table">
        <table>
          <thead>
            <tr>
              <th>{distLabel(settings.distUnit)}</th>
              <th>fps</th>
              <th>ft-lb</th>
              <th>Drop</th>
              <th>{settings.adjUnit}</th>
              <th>Clicks</th>
              <th>Drift</th>
              <th>Wind</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const elevTurret = (row.elev * angularFactor(gun.unit)) / angularFactor(settings.adjUnit);
              return (
                <tr key={row.yards}>
                  <td>{fmt(displayDist(row.yards, settings.distUnit), 0)}</td>
                  <td>{fmt(row.velocity, 1)}</td>
                  <td>{fmt(row.energy, 0)}</td>
                  <td>{fmt(displayDrop(row.dropIn, settings.distUnit), 2)}</td>
                  <td>{fmt(row.elev, 2)}</td>
                  <td>{fmt(turretClicks(elevTurret, gun.click), 1)}</td>
                  <td>{fmt(displayDrop(row.driftIn, settings.distUnit), 2)}</td>
                  <td>{fmt(row.windHold, 2)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RangeCard({ row }: { row: { yards: number; velocity: number; energy: number; dropIn: number; elev: number; driftIn: number; windHold: number } }) {
  const field = useField();
  const { settings, gun } = field;
  if (!gun) return null;
  const elevTurret = (row.elev * angularFactor(gun.unit)) / angularFactor(settings.adjUnit);
  return (
    <article className="range-card">
      <h3>
        {fmt(displayDist(row.yards, settings.distUnit), 0)} {distLabel(settings.distUnit)}
      </h3>
      <dl>
        <div>
          <dt>Velocity</dt>
          <dd>{fmt(row.velocity, 1)} fps</dd>
        </div>
        <div>
          <dt>Drop</dt>
          <dd>
            {fmt(displayDrop(row.dropIn, settings.distUnit), 2)} {dropLabel(settings.distUnit)}
          </dd>
        </div>
        <div>
          <dt>{settings.adjUnit}</dt>
          <dd>{fmt(row.elev, 2)}</dd>
        </div>
        <div>
          <dt>Clicks</dt>
          <dd>{fmt(turretClicks(elevTurret, gun.click), 1)}</dd>
        </div>
        <div>
          <dt>Drift</dt>
          <dd>
            {fmt(displayDrop(row.driftIn, settings.distUnit), 2)} {dropLabel(settings.distUnit)}
          </dd>
        </div>
        <div>
          <dt>Energy</dt>
          <dd>{fmt(row.energy, 0)} ft-lb</dd>
        </div>
      </dl>
    </article>
  );
}

function CompareTool() {
  const field = useField();
  const { compareGun, compareLoad, compareLoads, compareCard, compareSuit, compareMpbr, card, suit, mpbr, gun, load, settings, maxYd } = field;
  if (!gun || !load || !compareGun || !compareLoad) return <p>Select a firearm on Inputs, then pick a second rifle to compare.</p>;
  const row = (solved: NonNullable<typeof card> | null, at: number) => {
    if (!solved) return null;
    const p = atDist(solved.sol.traj, at * 3);
    const cross = field.windMph * Math.sin((field.windDeg * Math.PI) / 180);
    const lag = p.t - (at * 3) / solved.em.mv;
    return { drop: p.n * 12, drift: cross * 1.46667 * lag * 12, energy: muzzleEnergy(at === 0 ? 0 : 0, 0) + (solved === card ? load.wt : compareLoad.wt) * p.v * p.v / 450240 };
  };
  const yard = Math.min(maxYd, 300);
  const a = card ? row(card, yard) : null;
  const b = compareCard ? row(compareCard, yard) : null;
  const names = selectedGameNames(field.safe.myGameIds);
  const top = (rows: SuitRow[]) => {
    const result = topRecommendedNames(rows, settings.gameList, names);
    return result.note ?? (result.names.join(", ") || "None");
  };
  return (
    <div>
      <label className="field">
        <span>Compare firearm</span>
        <select value={compareGun.id} onChange={(e) => field.setSession({ compareGunId: e.target.value })}>
          {GUNS.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Compare ammo</span>
        <select value={compareLoad.id} onChange={(e) => field.setSession({ compareLoadId: e.target.value })}>
          {compareLoads.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}{speedTag(field.safe, compareGun, l, field.tempF)}
            </option>
          ))}
        </select>
      </label>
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
              <td>{load.name}{speedTag(field.safe, gun, load, field.tempF)}</td>
              <td>{compareLoad.name}{speedTag(field.safe, compareGun, compareLoad, field.tempF)}</td>
            </tr>
            <tr>
              <td>Drop at {fmt(displayDist(yard, settings.distUnit), 0)}</td>
              <td>{a ? fmt(displayDrop(a.drop, settings.distUnit), 2) : "—"}</td>
              <td>{b ? fmt(displayDrop(b.drop, settings.distUnit), 2) : "—"}</td>
            </tr>
            <tr>
              <td>Drift</td>
              <td>{a ? fmt(displayDrop(a.drift, settings.distUnit), 2) : "—"}</td>
              <td>{b ? fmt(displayDrop(b.drift, settings.distUnit), 2) : "—"}</td>
            </tr>
            <tr>
              <td>Energy</td>
              <td>{a ? fmt(a.energy, 0) : "—"}</td>
              <td>{b ? fmt(b.energy, 0) : "—"}</td>
            </tr>
            {settings.appMode === "hunting" ? (
            <tr>
              <td>Point-blank</td>
              <td>{mpbr == null ? "—" : fmt(displayDist(mpbr, settings.distUnit), 0)}</td>
              <td>{compareMpbr == null ? "—" : fmt(displayDist(compareMpbr, settings.distUnit), 0)}</td>
            </tr>
            ) : null}
            {settings.appMode === "hunting" ? (
            <tr>
              <td>Top 3</td>
              <td>{top(suit)}</td>
              <td>{top(compareSuit)}</td>
            </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SightTool() {
  const field = useField();
  const { session, gun, settings } = field;
  if (!gun) return null;
  const rangeYd = parseDist(parseFloat(session.sightRange) || 100, settings.distUnit);
  const vertical = Math.abs(parseFloat(session.sightLow) || 0);
  const horizontal = Math.abs(parseFloat(session.sightRight) || 0);
  const up = sightCorrection(session.sightVert, vertical, rangeYd, gun.click, gun.unit);
  const side = sightCorrection(session.sightHoriz, horizontal, rangeYd, gun.click, gun.unit);
  return (
    <div>
      <p className="hint">Enter where the group hit the target. The card tells you which way to dial.</p>
      <MeasureField
        label={"Group distance (" + distLabel(settings.distUnit) + ")"}
        internal={session.sightRange}
        digits={0}
        toDisplay={(n) => displayDist(n, settings.distUnit)}
        toInternal={(n) => parseDist(n, settings.distUnit)}
        onCommit={(sightRange) => field.setSession({ sightRange })}
      />
      <div className="split">
        <label className="field">
          <span>Vertical offset (in)</span>
          <input inputMode="decimal" value={session.sightLow} onChange={(e) => field.setSession({ sightLow: e.target.value.replace("-", "") })} />
        </label>
        <div className="seg" role="group" aria-label="High or low">
          <button type="button" aria-pressed={session.sightVert === "high"} onClick={() => field.setSession({ sightVert: "high" })}>High</button>
          <button type="button" aria-pressed={session.sightVert === "low"} onClick={() => field.setSession({ sightVert: "low" })}>Low</button>
        </div>
      </div>
      <div className="split">
        <label className="field">
          <span>Horizontal offset (in)</span>
          <input inputMode="decimal" value={session.sightRight} onChange={(e) => field.setSession({ sightRight: e.target.value.replace("-", "") })} />
        </label>
        <div className="seg" role="group" aria-label="Right or left">
          <button type="button" aria-pressed={session.sightHoriz === "right"} onClick={() => field.setSession({ sightHoriz: "right" })}>Right</button>
          <button type="button" aria-pressed={session.sightHoriz === "left"} onClick={() => field.setSession({ sightHoriz: "left" })}>Left</button>
        </div>
      </div>
      <div className="hero-holds">
        <article>
          <p>{fmt(up.clicks, 1)}</p>
          <h3>Dial {up.dial} · {gun.click} {gun.unit}</h3>
        </article>
        <article>
          <p>{fmt(side.clicks, 1)}</p>
          <h3>Dial {side.dial} · {gun.click} {gun.unit}</h3>
        </article>
      </div>
    </div>
  );
}

export function GamePanel() {
  const field = useField();
  const { suit, settings, session, safe } = field;
  const mine = new Set(safe.myGameIds);
  const scoped = suit.filter((r) => {
    if (session.region !== "All" && r.region !== session.region) return false;
    if (settings.gameList === "mine") {
      const id = GAME.find((g) => g.name === r.name)?.id;
      if (!id || !mine.has(id)) return false;
    }
    if (session.recommendedOnly && !r.verdict.startsWith("Recommended")) return false;
    return true;
  });
  const summaryPool = suit.filter((r) => {
    if (session.region !== "All" && r.region !== session.region) return false;
    if (settings.gameList === "mine") {
      const id = GAME.find((g) => g.name === r.name)?.id;
      return !!id && mine.has(id);
    }
    return true;
  });
  return (
    <section className="card" aria-labelledby="game-heading">
      <h2 id="game-heading">Game</h2>
      <div className="lib-row" role="group" aria-label="Game library">
        <button type="button" className={settings.gameList === "all" ? "seg-on" : "ghost"} onClick={() => field.setSettings({ gameList: "all" })}>
          Full Game Library
        </button>
        <button type="button" className={settings.gameList === "mine" ? "seg-on" : "ghost"} onClick={() => field.setSettings({ gameList: "mine" })}>
          My Game
        </button>
      </div>
      <button
        type="button"
        className="ghost reset"
        onClick={() => {
          field.setSettings({ gameList: "all" });
          field.setSafe({ myGameIds: GAME.map((animal) => animal.id) });
        }}
      >
        Reset to All Game
      </button>
      {!field.ready ? <p className="rule std">Enter conditions on Inputs to score game.</p> : null}
      <div className="split filters">
        <label className="field">
          <span>Region</span>
          <select value={session.region} onChange={(e) => field.setSession({ region: e.target.value })}>
            {["All", "North America", "Europe / Asia / Exotic", "Africa — Plains Game", "Africa — Dangerous Game"].map((region) => (
              <option key={region}>{region}</option>
            ))}
          </select>
        </label>
        <label className="switch">
          <input type="checkbox" checked={session.recommendedOnly} onChange={(e) => field.setSession({ recommendedOnly: e.target.checked })} />
          <span>Recommended only</span>
        </label>
      </div>
      <p className="summary">{topLine(summaryPool)}</p>
      <p className="counts">{VERDICT_COUNT_KEYS.map((k) => k + ": " + (verdictCounts(summaryPool)[k] ?? 0)).join(" · ")}</p>
      <div className="check-scroll">
        {GAME.map((animal) => (
          <label key={animal.id} className="check-row">
            <input
              type="checkbox"
              checked={mine.has(animal.id)}
              onChange={() => {
                const myGameIds = mine.has(animal.id) ? safe.myGameIds.filter((id) => id !== animal.id) : [...safe.myGameIds, animal.id];
                field.setSafe({ myGameIds });
              }}
            />
            <span>{animal.name}</span>
          </label>
        ))}
      </div>
      <div className="game-cards">
        {scoped.map((row) => (
          <article key={row.name} className={"species " + verdictTone(row.verdict)}>
            <div className="species-top">
              <strong>{row.name}</strong>
              <span className={"pill " + verdictTone(row.verdict)}>{row.verdict}</span>
            </div>
            <p>
              {row.region} · prime {row.band} · max ethical {row.maxEth}
            </p>
            <p>{row.verdict.startsWith("Recommended") ? row.note + " · " + row.limit : row.note}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function hasSavedSettings(note: GunNote | undefined): boolean {
  if (!note) return false;
  return Boolean(note.zeroYd || note.sightHeightIn || note.customMv || note.clickValue || note.turretUnit || note.notes);
}

export function SafePanel() {
  const field = useField();
  const { safe, ready, tempF, altFt, pressure, incline } = field;
  const [editingGunId, setEditingGunId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const editing = GUNS.find((g) => g.id === editingGunId) ?? null;
  const note = editing ? field.noteFor(editing.id) : emptyNote();
  const visible = GUNS.filter((g) => !safe.caliber || g.cal === safe.caliber);
  const ownedGuns = safe.ownedIds.map((id) => GUNS.find((g) => g.id === id)).filter((g): g is (typeof GUNS)[number] => g != null);
  const matrix = useMemo(() => {
    if (!ready) return [];
    return safe.ownedIds.map((id) => {
      const raw = GUNS.find((g) => g.id === id);
      if (!raw) return null;
      const shaped = applyNote(raw, safe.notes[id]);
      const loads = compatibleLoads(shaped).filter((l) => l.hunt).slice(0, 8);
      const covered: Record<string, boolean> = {};
      for (const tier of COVERAGE_TIERS) covered[tier] = false;
      for (const load of loads) {
        const suit = evaluateSuitability(shaped, load, tempF, altFt, zeroFor(raw, safe.notes[id]), pressure, customMvFor(safe.notes[id]), incline);
        for (const tier of COVERAGE_TIERS) {
          const row = suit.find((r) => r.name === tier);
          if (row?.verdict.startsWith("Recommended")) covered[tier] = true;
        }
      }
      return { id, name: raw.name, covered };
    }).filter((row): row is { id: string; name: string; covered: Record<string, boolean> } => row != null);
  }, [ready, safe.ownedIds, safe.notes, tempF, altFt, pressure, incline]);

  return (
    <section className="card" aria-labelledby="safe-heading">
      <h2 id="safe-heading">My Safe</h2>
      <p className="hint">{GUNS.length} firearms in the library. Check the ones you own.</p>
      <CaliberSelect locked={field.settings.lockFirearm} onClear={() => setEditingGunId(null)} />
      <div className="gun-list">
        {visible.map((g) => {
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
      <h2>In your safe</h2>
      {ownedGuns.length === 0 ? <p className="hint">No firearms are checked yet.</p> : null}
      <div className="gun-list">
        {ownedGuns.map((g) => (
          <div key={g.id} className="gun-row">
            <div className="check-row">
              <span>{g.name}</span>
              {hasSavedSettings(safe.notes[g.id]) ? <span className="pill warn">Custom</span> : null}
              <button type="button" className="ghost" onClick={() => { setConfirmRemove(false); setEditingGunId(g.id); }}>Edit</button>
            </div>
          </div>
        ))}
      </div>
      <h2>Saved settings</h2>
      {editing ? (
        <>
          <p className="editing-head">Editing: {editing.name}</p>
          <p className="hint">Changes save automatically.</p>
          <button type="button" className="ghost reset" onClick={() => setEditingGunId(null)}>Done</button>
          <NoteFields gunId={editing.id} note={note} catalogZero={editing.zero} catalogSh={editing.sh} catalogClick={editing.click} catalogUnit={editing.unit} locked={field.settings.lockFirearm} />
          <LoadTuneFields key={editing.id} gunId={editing.id} loads={compatibleLoads(editing)} />
          {confirmRemove ? (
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
        <p className="hint">Select a firearm to edit its saved settings.</p>
      )}
      {field.settings.appMode === "hunting" ? (
      <>
      <h2>Coverage</h2>
      <p className="hint">FMJ and target bullets are left out of the coverage matrix.</p>
      {!ready ? <p className="hint">Enter conditions on Inputs to score coverage.</p> : null}
      {matrix.length === 0 ? <p className="hint">Check off firearms to see which game they cover.</p> : null}
      {matrix.length > 0 ? (
        <div className="table-scroll" style={{ display: "block" }}>
          <table className="matrix">
            <thead>
              <tr>
                <th>Rifle</th>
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

function NoteFields({
  gunId,
  note,
  catalogZero,
  catalogSh,
  catalogClick,
  catalogUnit,
  locked = false,
}: {
  gunId: string;
  note: GunNote;
  catalogZero: number;
  catalogSh: number;
  catalogClick: number;
  catalogUnit: "MOA" | "MIL";
  locked?: boolean;
}) {
  const field = useField();
  const current = note ?? emptyNote();
  return (
    <div>
      <label className="field">
        <span>Zero (yd, blank uses {catalogZero})</span>
        <input value={current.zeroYd} disabled={locked} onChange={(e) => field.updateNote(gunId, { zeroYd: e.target.value })} />
      </label>
      <div className="split">
        <label className="field">
          <span>Sight height (in, blank uses {catalogSh})</span>
          <input value={current.sightHeightIn} disabled={locked} onChange={(e) => field.updateNote(gunId, { sightHeightIn: e.target.value })} />
        </label>
        <label className="field">
          <span>Saved muzzle velocity (fps at 59°F)</span>
          <input value={current.customMv} disabled={locked} onChange={(e) => field.updateNote(gunId, { customMv: e.target.value })} />
        </label>
      </div>
      <div className="split">
        <label className="field">
          <span>Click size (blank uses {catalogClick})</span>
          <input value={current.clickValue} disabled={locked} onChange={(e) => field.updateNote(gunId, { clickValue: e.target.value })} />
        </label>
        <label className="field">
          <span>Click unit</span>
          <select value={current.turretUnit || catalogUnit} disabled={locked} onChange={(e) => field.updateNote(gunId, { turretUnit: e.target.value === "MIL" ? "MIL" : "MOA" })}>
            <option value="MOA">MOA</option>
            <option value="MIL">MIL</option>
          </select>
        </label>
      </div>
      <label className="field">
        <span>Cold-bore / range notes</span>
        <textarea rows={3} value={current.notes} disabled={locked} onChange={(e) => field.updateNote(gunId, { notes: e.target.value })} />
      </label>
    </div>
  );
}

export function SettingsPanel() {
  const field = useField();
  const { settings } = field;
  const [message, setMessage] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [weatherNote, setWeatherNote] = useState<string | null>(null);
  const [weatherTone, setWeatherTone] = useState<"info" | "error">("info");

  async function fetchWeather() {
    setLocating(true);
    setWeatherNote(null);
    try {
      const conditions = await loadFieldConditions();
      field.applyWeather(conditions);
      const partial = conditions.weatherNote != null && (conditions.tempF == null || conditions.pressureInHg == null);
      setWeatherTone(partial || conditions.offline ? "error" : "info");
      setWeatherNote(describeConditions(conditions));
    } catch (err) {
      setWeatherTone("error");
      setWeatherNote(err instanceof FieldError ? err.message : "Location could not be read. Enter the conditions yourself.");
    } finally {
      setLocating(false);
    }
  }

  function download() {
    const blob = new Blob([JSON.stringify(exportBackup(field.settings, field.safe, field.session), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "field-dope-backup.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="card" aria-labelledby="settings-heading">
      <h2 id="settings-heading">Settings</h2>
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
          ["hunting", "Hunting"],
          ["range", "At the Range"],
        ]}
        onChange={(appMode) => field.setSettings({ appMode })}
      />
      <Choice
        label="Theme"
        value={settings.theme}
        options={[
          ["light", "Light"],
          ["dark", "Dark"],
          ["dawn", "Red-light"],
        ]}
        onChange={(theme) => field.setSettings({ theme: theme as "light" | "dark" | "dawn" })}
      />
      <Choice
        label="Firearm list"
        value={settings.firearmList}
        options={[
          ["library", "Full library"],
          ["safe", "My Safe"],
        ]}
        onChange={(firearmList) => field.setSettings({ firearmList: firearmList as "safe" | "library" })}
      />
      {settings.appMode === "hunting" ? (
      <Choice
        label="Default game list at startup"
        value={settings.gameList}
        options={[
          ["all", "Full Game Library"],
          ["mine", "My Game"],
        ]}
        onChange={(gameList) => field.setSettings({ gameList: gameList as "mine" | "all" })}
      />
      ) : null}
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
          field.enableLiveCompass().then((message) => {
            if (message) setMessage(message);
          });
        }}
      />
      <h2>Field lock</h2>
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
      <Choice label="Temperature" value={settings.tempUnit} options={[["F", "°F"], ["C", "°C"]]} onChange={(tempUnit) => field.setSettings({ tempUnit: tempUnit as "F" | "C" })} />
      <Choice label="Distance" value={settings.distUnit} options={[["yd", "Yards"], ["m", "Meters"]]} onChange={(distUnit) => field.setSettings({ distUnit: distUnit as "yd" | "m" })} />
      <Choice label="Adjustments" value={settings.adjUnit} options={[["MOA", "MOA"], ["MIL", "MIL"]]} onChange={(adjUnit) => field.setSettings({ adjUnit: adjUnit as "MOA" | "MIL" })} />
      <Choice label="Wind" value={settings.windUnit} options={[["mph", "mph"], ["kmh", "km/h"]]} onChange={(windUnit) => field.setSettings({ windUnit: windUnit as "mph" | "kmh" })} />
      <Choice label="Pressure" value={settings.pressureUnit} options={[["inHg", "inHg"], ["hPa", "hPa"]]} onChange={(pressureUnit) => field.setSettings({ pressureUnit: pressureUnit as "inHg" | "hPa" })} />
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
      <button type="button" className="primary locate" onClick={fetchWeather} disabled={locating || settings.lockWeather} aria-busy={locating}>
        {locating ? "Reading GPS and weather…" : "Use My Location & Weather"}
      </button>
      <p className="hint">Location sent to the weather service is rounded to about a mile. Altitude stays from your GPS. Every field still works offline.</p>
      {weatherNote ? <p className={weatherTone === "error" ? "banner error" : "banner info"} role={weatherTone === "error" ? "alert" : "status"}>{weatherNote}</p> : null}
      <div className="split">
        <button type="button" className="primary" onClick={download}>
          Export backup
        </button>
        <label className="ghost file-button">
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
              setMessage("Backup restored.");
            }}
          />
        </label>
      </div>
      {message ? <p className="hint">{message}</p> : null}
      <p className="hint">The backup holds My Safe, notes, My Game, caliber filters, and these settings. It stays on this phone until you export it.</p>
      <p className="legal-links">
        <a href="/privacy.html">Privacy Policy</a>
        <a href="/support.html">Support</a>
      </p>
    </section>
  );
}

type SettingsChoice = "last" | "blank";

function selectedGameNames(ids: string[]): Set<string> {
  const want = new Set(ids);
  return new Set(GAME.filter((animal) => want.has(animal.id)).map((animal) => animal.name));
}

function CaliberSelect({ locked = false, onClear }: { locked?: boolean; onClear?: () => void }) {
  const field = useField();
  return (
    <label className="field">
      <span>Caliber</span>
      <select
        value={field.safe.caliber ?? ""}
        disabled={locked}
        onChange={(e) => {
          const value = e.target.value;
          field.setSafe({ caliber: value || null });
          if (!value) onClear?.();
        }}
      >
        <option value="">All Calibers</option>
        {CALIBERS.map((cal) => (
          <option key={cal} value={cal}>
            {cal}
          </option>
        ))}
      </select>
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
  async function saveImage() {
    const blob = await renderPocketPng();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    setImage(url);
    if (isNativeApp()) {
      const outcome = await shareNativeCard(blob, pocketLines().join("\n"));
      if (outcome === "shared" || outcome === "cancelled") return;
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
          <button type="button" className="primary" onClick={() => window.print()}>Print</button>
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
  return (
    <article className="pocket" id={labelled ? "pocket-card" : undefined}>
      <h1>Field DOPE</h1>
      <p>
        {gun.name} · {load.name}
      </p>
      <p>
        Zero {fmt(field.zeroYd, 0)} yd · {fmt(field.tempF, 0)} °F · {fmt(field.altFt, 0)} ft · {fmt(field.pressure, 2)} inHg · RH {fmt(field.humidity, 0)}% · wind {fmt(field.windMph, 0)} mph · {field.drift}
        {card ? " · " + fmt(card.em.mv, 0) + " fps · " + (card.em.source === "saved" ? "Chrono" : "Est.") : ""}
        {moa ? " · " + fmt(moa, 2) + " MOA" : ""}
      </p>
      {field.noteFor(gun.id).notes ? <p>{field.noteFor(gun.id).notes}</p> : null}
      <table>
        <thead>
          <tr>
            <th>yd</th>
            <th>fps</th>
            <th>{settings.adjUnit}</th>
            <th>Clicks</th>
            <th>Drift in</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const elevTurret = (row.elev * angularFactor(gun.unit)) / angularFactor(settings.adjUnit);
            return (
              <tr key={row.yards}>
                <td>{row.yards}</td>
                <td>{fmt(row.velocity, 0)}</td>
                <td>{fmt(row.elev, 2)}</td>
                <td>{fmt(turretClicks(elevTurret, gun.click), 1)}</td>
                <td>{fmt(row.driftIn, 1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </article>
  );
}
