import { PocketCard, gameMatchesSearch } from "./panels";
import { GAME, compatibleLoads, libraryGuns, libraryLoads } from "./ballistics/catalog";
import { TextField } from "./components/Clear";
import { useEffect, useMemo, useState } from "react";
import { CardPanel, GameScreen, HoldPanel, MorePanel, RigPanel, SheetProvider } from "./screens";
import { CardIcon, GameIcon, HoldIcon, MoreIcon, RigIcon } from "./components/Icons";
import { FieldProvider, pairState, useField, type TabId } from "./model";
import { applyLoadout, checkLoadoutPair, clearGunOpticNote, rigDiffsFromPrimary, otherSafeFirearms, rigNameIncludesGun, rigOpticText, rigZeroText } from "./loadouts";
import { PrimaryRigTag, RigPiece } from "./loadoutsPanel";
import type { SafeData, SavedLoadout } from "./storage";
import { HUNTING_REGIONS, detectOfflineRegion, isOutOfRegion } from "./regionDetect";
import { topRecommendedGame } from "./huntingFlow";
import { effectiveOpticKind, isOpticComplete } from "./scopes";
import { AlternateRigCard, OutOfRegionNotice } from "./components/HuntingNotices";
import { headwindFps, relativeWindFrom } from "./ballistics/solver";
import type { ReactNode } from "react";
import { displayBand } from "./units";

/** The five tabs. Every older screen lives under one of these (see NAV_MAP in storage.ts). */
export const TABS: [TabId, string, () => ReactNode][] = [
  ["rig", "Rig", RigIcon],
  ["game", "Game", GameIcon],
  ["hold", "Hold", HoldIcon],
  ["card", "Card", CardIcon],
  ["more", "More", MoreIcon],
];



/** Scrolls the app back to the top. On phones the page scrolls inside .scroller; on wide screens inside .shell. */
export function scrollViewsToTop(): void {
  if (typeof document !== "undefined") {
    document.querySelectorAll<HTMLElement>(".scroller, .shell").forEach((el) => {
      el.scrollTop = 0;
    });
  }
  if (typeof window !== "undefined" && typeof window.scrollTo === "function") window.scrollTo(0, 0);
}

function Shell() {
  const field = useField();
  const tab = field.session.tab;
  // Start each tab, Rig view, and Range | Hunting mode at the top instead of wherever the previous screen was scrolled.
  const rigView = field.session.rigView;
  const appMode = field.settings.appMode;
  useEffect(() => {
    scrollViewsToTop();
  }, [tab, rigView, appMode]);
  const tabs = TABS.filter(([id]) => field.settings.appMode === "hunting" || id !== "game");
  return (
    <>
      {/* While the launch prompt is open, the app behind it can't be tapped or focused. */}
      <div className="app no-print" inert={field.startPrompt ? true : undefined} aria-hidden={field.startPrompt ? true : undefined}>
        <div className="scroller">
          <header className="top">
            <div className="brand">
              <img className="mark" src="/icons/icon-192.png" alt="" width={44} height={44} aria-hidden="true" />
              <h1>
                Field <span>DOPE</span>
              </h1>
            </div>
            <div className="mode-toggle" role="group" aria-label="App mode">
              {(["range", "hunting"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={field.settings.appMode === mode}
                  onClick={() => field.switchAppMode(mode)}
                >
                  {mode === "range" ? "Range" : "Hunting"}
                </button>
              ))}
            </div>
          </header>
          {field.saveError ? (
            <div className="banner error save-banner" role="alert">
              Couldn't save to this phone's storage. Your changes work for now but may be lost when the app closes. Export a backup from My Safe.{" "}
              <button type="button" className="ghost" onClick={() => field.dismissSaveError()}>Dismiss</button>
            </div>
          ) : null}
          {field.launchWeatherNote ? (
            <div className="banner info save-banner" role="status">
              {field.launchWeatherNote}{" "}
              <button type="button" className="ghost" onClick={() => field.dismissLaunchWeatherNote()}>Dismiss</button>
            </div>
          ) : null}
          <main className="shell">
            <div className="shell-inner">
              {tab === "hold" ? <HoldPanel /> : null}
              {tab === "card" ? <CardPanel /> : null}
              {tab === "rig" ? <RigPanel /> : null}
              {tab === "game" ? <GameScreen /> : null}
              {tab === "more" ? <MorePanel /> : null}
              <p className="footer">
                Trajectory is a model. {field.settings.appMode === "range" ? "Confirm zero on paper." : "Confirm zero on paper before you hunt."} Humidity {Math.round(field.humidity)}%{" "}
                {field.settings.weatherSource === "auto" && !field.session.weatherOverride ? "from live weather" : "entered by hand"}.
              </p>
            </div>
          </main>
        </div>
        <nav className="tabbar" aria-label="Sections" style={{ gridTemplateColumns: "repeat(" + tabs.length + ", 1fr)" }}>
          {tabs.map(([id, label, Icon]) => (
            <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => field.setSession({ tab: id })}>
              <Icon />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>
      {field.startPrompt ? <StartPrompt /> : null}
      <PocketCard />
    </>
  );
}

/**
 * One saved rig as a launch choice, showing the rig name, the firearm (when the name does not already say it), the
 * ammo, the optic, and the zero, so near-match rigs that differ only by ammo, scope, or zero are easy to tell apart.
 */
function SavedRigDetails({
  safe,
  lo,
  distUnit,
  allRigs,
}: {
  safe: SafeData;
  lo: SavedLoadout;
  distUnit: "yd" | "m";
  allRigs: SavedLoadout[];
}) {
  const gun = libraryGuns(safe).find((g) => g.id === lo.gunId);
  const load = libraryLoads(safe).find((l) => l.id === lo.loadId);
  const diffs = rigDiffsFromPrimary(lo, allRigs);
  return (
    <>
      <span className="safe-rig-title">
        {lo.name}
        <PrimaryRigTag diffs={diffs} />
      </span>
      {gun && !rigNameIncludesGun(lo.name, gun.name) ? <span className="safe-rig-detail">{(gun.custom ? "Custom · " : "") + gun.name}</span> : null}
      <span className="safe-rig-detail">
        <RigPiece differs={diffs.ammoDiffers}>Ammo: {load ? load.name : "Missing ammo"}</RigPiece>
      </span>
      <span className="safe-rig-detail">
        <RigPiece differs={diffs.opticDiffers}>{rigOpticText(lo)}</RigPiece> ·{" "}
        <RigPiece differs={diffs.zeroDiffers}>{rigZeroText(lo.zeroYd, distUnit)}</RigPiece>
      </span>
    </>
  );
}

/**
 * Launch flow (shown on every cold start, with both "Remember last used" and "Blank fields"):
 * Step 1: Range or Hunting. With "Remember last used" and a restored firearm, a 1-tap Continue button sits above them.
 * For Hunting: Step 2 Region (offline GPS or manual) -> Step 3 Rig (Loadout, My Safe, or Manual) -> Step 4 Game (Top 3 for Region + Rig, plus manual override & Alternate Rig suggestion).
 * Every Hunting step is skippable so the user is never trapped.
 */
export function StartPrompt() {
  const field = useField();
  const [step, setStep] = useState<"mode" | "range-rig" | "region" | "rig" | "game">(field.startPromptInitialStep);
  const [regionChoice, setRegionChoice] = useState<string>(
    field.startPromptInitialStep === "game"
      ? (field.session.region || "North America")
      : (field.session.region && field.session.region !== "All" ? field.session.region : "North America"),
  );
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);

  // Step 3 (Rig) state
  const [safeGunId, setSafeGunId] = useState<string>("");
  const [safeLoadId, setSafeLoadId] = useState<string>("");
  const [rigError, setRigError] = useState<string | null>(null);

  // Step 4 (Game) state
  const [showAllRegions, setShowAllRegions] = useState(false);
  const [search, setSearch] = useState("");
  const [pickedGameId, setPickedGameId] = useState<string>("");

  const allGuns = useMemo(() => libraryGuns(field.safe), [field.safe]);
  const allLoads = useMemo(() => libraryLoads(field.safe), [field.safe]);
  const validLoadouts = useMemo(
    () => field.safe.loadouts.filter((lo) => checkLoadoutPair(field.safe, lo.gunId, lo.loadId).ok),
    [field.safe],
  );
  // "Other firearms in My Safe" lists only owned firearms that have no saved rig yet; firearms with a saved rig
  // are already offered above as Saved Rigs (with their scope, sight height, and zero), so listing them again as
  // "Optic specs incomplete" duplicated them and loaded them with default optic values.
  const safeGuns = useMemo(
    () => otherSafeFirearms(allGuns, field.safe.ownedIds, validLoadouts.map((lo) => lo.gunId)),
    [allGuns, field.safe.ownedIds, validLoadouts],
  );

  const selectedSafeGun = safeGuns.find((g) => g.id === safeGunId) ?? null;
  const safeCompatibleLoads = useMemo(() => {
    if (!selectedSafeGun) return [];
    const note = field.safe.notes[selectedSafeGun.id];
    return compatibleLoads(selectedSafeGun, allLoads).filter((l) => pairState(selectedSafeGun, l, field.safe, note).ok);
  }, [selectedSafeGun, allLoads, field.safe]);

  const headFps = headwindFps(field.windMph, relativeWindFrom(field.session.shootingDeg, field.session.windFromDeg));
  const cond = useMemo(
    () => ({
      tempF: field.tempF,
      altFt: field.altFt,
      pressureInHg: field.pressure,
      inclineDeg: field.incline,
      humidity: field.humidity,
      headFps,
    }),
    [field.tempF, field.altFt, field.pressure, field.incline, field.humidity, headFps],
  );

  const top3 = useMemo(
    () => topRecommendedGame(field.gun, field.load, regionChoice, field.safe, cond, 3),
    [field.gun, field.load, regionChoice, field.safe, cond],
  );

  const otherPool = useMemo(() => {
    const base = !showAllRegions && regionChoice !== "All" ? GAME.filter((g) => g.region === regionChoice) : GAME;
    return base.filter((g) => gameMatchesSearch(g.name, search)).sort((a, b) => a.name.localeCompare(b.name));
  }, [showAllRegions, regionChoice, search]);

  const pickedGame = GAME.find((g) => g.id === pickedGameId) ?? null;

  // With "Remember last used", a restored firearm can be picked up in one tap from the launch prompt.
  const showContinue = field.settings.startup === "last" && field.gun != null;
  const continueRigText = [field.activeLoadout ? field.activeLoadout.name : field.gun?.name, field.load?.name]
    .filter((t): t is string => Boolean(t))
    .join(" · ");

  async function runOfflineGps() {
    setGpsBusy(true);
    setGpsStatus("Checking on-device GPS…");
    const res = await detectOfflineRegion();
    setGpsBusy(false);
    setGpsStatus(res.note);
    if (res.region) setRegionChoice(res.region);
  }

  // Starting a fresh manual setup should not carry a previously loaded saved rig's optic/sight values.
  function startFreshManual() {
    const gunId = field.session.gunId;
    if (gunId && (field.session.activeLoadoutId || field.settings.startup === "blank")) {
      field.setSafe((prev) => clearGunOpticNote(prev, gunId));
    }
    field.setSession({ activeLoadoutId: null });
  }

  function finishToApp(targetTab?: TabId, rigView?: "setup" | "safe") {
    field.setSession({
      region: regionChoice || "All",
      ...(pickedGameId ? { targetGameId: pickedGameId } : {}),
      ...(targetTab ? { tab: targetTab } : { tab: field.session.gunId && field.session.loadId ? "hold" : "rig" }),
      ...(rigView ? { rigView } : {}),
    });
    field.answerStartPrompt();
  }

  function pickGameAndFinish(gameId: string) {
    const game = GAME.find((g) => g.id === gameId);
    if (!game) return;
    const isTop = top3.some((t) => t.game.id === gameId);
    const outRegion = isOutOfRegion(regionChoice, game.region);
    field.setSession({ targetGameId: gameId, region: regionChoice || "All" });
    if (isTop && !outRegion) {
      field.setSession({ tab: field.session.gunId && field.session.loadId ? "hold" : "rig" });
      field.answerStartPrompt();
    } else {
      // Let the user see any out-of-region flag or alternate-rig suggestion before continuing
      setPickedGameId(gameId);
    }
  }

  return (
    <div className="modal start-prompt">
      <div className="modal-card start-wizard" role="dialog" aria-modal="true" aria-labelledby="start-title">
        {step === "mode" ? (
          <>
            <h2 id="start-title">Going to the range or hunting today?</h2>
            {showContinue ? (
              <button
                type="button"
                className="primary start-continue"
                onClick={() => {
                  // Pick up the restored session on Hold, or on Rig setup when the restored firearm has no ammo yet.
                  field.setHuntingWizardStep(null);
                  field.setSession(field.gun && field.load ? { tab: "hold" } : { tab: "rig", rigView: "setup" });
                  field.answerStartPrompt();
                }}
              >
                <span className="start-continue-title">{field.settings.appMode === "hunting" ? "Continue Hunting" : "Continue Range"}</span>
                <span className="start-continue-rig">{continueRigText}</span>
              </button>
            ) : null}
            {showContinue ? <p className="start-or">Or start a new session</p> : null}
            <div className="start-choices">
              <button
                type="button"
                className="primary"
                onClick={() => {
                  // A new session starts blank: drop the restored firearm, ammo, active saved rig, and its working optic.
                  // Saved rigs in My Safe, saved muzzle velocity, and plain notes stay.
                  if (showContinue) field.clearAll();
                  field.setSettings({ appMode: "range" });
                  // With saved rigs in My Safe, offer a 1-tap rig picker; otherwise go straight to manual setup.
                  if (validLoadouts.length > 0) {
                    setRigError(null);
                    setStep("range-rig");
                    return;
                  }
                  field.setSession({ tab: "rig", rigView: "setup" });
                  field.answerStartPrompt();
                }}
              >
                Range
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  // A new session starts blank: drop the restored firearm, ammo, active saved rig, and its working optic.
                  if (showContinue) field.clearAll();
                  field.setSettings({ appMode: "hunting" });
                  setShowAllRegions(false);
                  if (regionChoice === "All") setRegionChoice("North America");
                  setStep("region");
                }}
              >
                Hunting
              </button>
            </div>
          </>
        ) : step === "range-rig" ? (
          <>
            <h2 id="start-title">Choose your rig for the range</h2>
            {rigError ? <p className="banner error" role="alert">{rigError}</p> : null}
            <div className="start-list safe-rig-options" role="group" aria-label="Saved rigs in My Safe">
              {validLoadouts.map((lo) => (
                <button
                  key={lo.id}
                  type="button"
                  className="safe-rig-option start-rig-option"
                  onClick={() => {
                    const res = applyLoadout(field.safe, field.session, lo.id);
                    if (!res.ok) {
                      setRigError(res.reason);
                      return;
                    }
                    field.setSafe(res.safe);
                    field.setSession({ ...res.session, tab: "hold" });
                    setRigError(null);
                    field.answerStartPrompt();
                  }}
                >
                  <SavedRigDetails safe={field.safe} lo={lo} distUnit={field.settings.distUnit} allRigs={validLoadouts} />
                </button>
              ))}
            </div>
            <div className="wizard-actions">
              <button type="button" className="ghost" onClick={() => setStep("mode")}>
                Back
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  startFreshManual();
                  field.setSession({ tab: "rig", rigView: "setup" });
                  field.answerStartPrompt();
                }}
              >
                Build a new rig
              </button>
            </div>
          </>
        ) : step === "region" ? (
          <>
            <p className="wizard-step">Step 1 of 3 · Region</p>
            <h2 id="start-title">Where are you hunting today?</h2>
            <button type="button" className="ghost wizard-gps-btn" disabled={gpsBusy} onClick={runOfflineGps}>
              {gpsBusy ? "Checking GPS…" : "Use on-device GPS region"}
            </button>
            {gpsStatus ? <p className="hint">{gpsStatus}</p> : null}
            <div className="wizard-region-list" role="radiogroup" aria-label="Hunting region">
              {[...HUNTING_REGIONS, "All"].map((reg) => (
                <button
                  key={reg}
                  type="button"
                  className={regionChoice === reg ? "seg-on" : "ghost"}
                  onClick={() => setRegionChoice(reg)}
                >
                  {reg === "All" ? "All regions" : reg}
                </button>
              ))}
            </div>
            <div className="wizard-actions">
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  if (field.startPromptInitialStep === "region") {
                    // Opened by switching to Hunting with no rig: go back to Range setup instead of the launch question.
                    field.setSettings({ appMode: "range" });
                    field.setSession({ tab: "rig", rigView: "setup" });
                    field.answerStartPrompt();
                    return;
                  }
                  setStep("mode");
                }}
              >
                Back
              </button>
              <button type="button" className="ghost" onClick={() => finishToApp("rig", "setup")}>Skip</button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  field.setSession({ region: regionChoice || "North America" });
                  setShowAllRegions(false);
                  setStep("rig");
                }}
              >
                Next: Rig
              </button>
            </div>
          </>
        ) : step === "rig" ? (
          <>
            <p className="wizard-step">Step 2 of 3 · Rig ({regionChoice === "All" ? "All regions" : regionChoice})</p>
            <h2 id="start-title">Choose your rig</h2>
            {rigError ? <p className="banner error" role="alert">{rigError}</p> : null}

            {validLoadouts.length > 0 ? (
              <div className="wizard-section">
                <p className="wizard-label">Saved Rigs in My Safe</p>
                <div className="start-list">
                  {validLoadouts.map((lo) => (
                    <button
                      key={lo.id}
                      type="button"
                      className="safe-rig-option start-rig-option"
                      onClick={() => {
                        const res = applyLoadout(field.safe, field.session, lo.id);
                        if (!res.ok) {
                          setRigError(res.reason);
                          return;
                        }
                        field.setSafe(res.safe);
                        field.setSession({ ...res.session, region: regionChoice || "All" });
                        setRigError(null);
                        setPickedGameId("");
                        setShowAllRegions(false);
                        setStep("game");
                      }}
                    >
                      <SavedRigDetails safe={field.safe} lo={lo} distUnit={field.settings.distUnit} allRigs={validLoadouts} />
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {safeGuns.length > 0 ? (
              <div className="wizard-section">
                <p className="wizard-label">Other firearms in My Safe</p>
                <label className="field">
                  <span>Firearm</span>
                  <select
                    value={safeGunId}
                    onChange={(e) => {
                      setSafeGunId(e.target.value);
                      setSafeLoadId("");
                      setRigError(null);
                    }}
                  >
                    <option value="">Choose from My Safe…</option>
                    {safeGuns.map((g) => {
                      const note = field.safe.notes[g.id];
                      const kind = effectiveOpticKind(note);
                      const tag = isOpticComplete(note)
                        ? kind === "open"
                          ? "Open sights"
                          : note?.scopeName || "Scoped"
                        : "Optic specs incomplete";
                      return (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.cal}) — {tag}
                        </option>
                      );
                    })}
                  </select>
                </label>

                {selectedSafeGun ? (
                  <label className="field">
                    <span>Ammo</span>
                    <select value={safeLoadId} onChange={(e) => setSafeLoadId(e.target.value)}>
                      <option value="">Choose compatible ammo…</option>
                      {safeCompatibleLoads.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                {selectedSafeGun && safeLoadId ? (
                  <button
                    type="button"
                    className="primary reset"
                    onClick={() => {
                      field.setSession({
                        gunId: selectedSafeGun.id,
                        loadId: safeLoadId,
                        activeLoadoutId: null,
                        region: regionChoice || "All",
                      });
                      setPickedGameId("");
                      setShowAllRegions(false);
                      setStep("game");
                    }}
                  >
                    Use this rig &amp; see Top 3 game
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="wizard-section">
              <p className="wizard-label">Or enter manually</p>
              <button
                type="button"
                className="ghost reset"
                onClick={() => {
                  startFreshManual();
                  field.setHuntingWizardStep("rig");
                  finishToApp("rig", "setup");
                }}
              >
                Build a new rig
              </button>
              <p className="hint">Manual setups can move forward with default sight/optic values (labeled clearly on Hold and Card).</p>
            </div>

            <div className="wizard-actions">
              <button type="button" className="ghost" onClick={() => setStep("region")}>Back</button>
              <button type="button" className="ghost" onClick={() => finishToApp("rig", "setup")}>Skip</button>
            </div>
          </>
        ) : (
          <>
            <p className="wizard-step">Step 3 of 3 · Game ({regionChoice === "All" ? "All regions" : regionChoice})</p>
            <h2 id="start-title">Recommended game for your rig</h2>
            {field.gun && field.load ? (
              <p className="hint">
                Rig: {field.gun.name} ({field.gun.cal}) · {field.load.name}
              </p>
            ) : null}

            {top3.length > 0 ? (
              <div className="wizard-section">
                <p className="wizard-label">Top {top3.length} ethical matches</p>
                <div className="start-list">
                  {top3.map(({ game, row }, idx) => (
                    <button
                      key={game.id}
                      type="button"
                      className="ghost start-animal top-pick"
                      onClick={() => pickGameAndFinish(game.id)}
                    >
                      <span>
                        <strong>#{idx + 1} {game.name}</strong>
                      </span>
                      <span className="hint">{displayBand(row.band, field.settings.distUnit)} · {game.vitalZoneIn} in vital</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="rule caution">
                No ethically rated game matches this rig in {regionChoice === "All" ? "the catalog" : regionChoice}. Pick an animal below to see alternate rig recommendations.
              </p>
            )}

            {pickedGame ? (
              <div className="wizard-section">
                <OutOfRegionNotice
                  selectedRegion={regionChoice}
                  animalName={pickedGame.name}
                  animalRegion={pickedGame.region}
                />
                <AlternateRigCard onPicked={() => setPickedGameId("")} />
                <button
                  type="button"
                  className="primary reset"
                  onClick={() => finishToApp("hold")}
                >
                  Continue with {pickedGame.name}
                </button>
              </div>
            ) : null}

            <div className="wizard-section">
              <div className="lib-row" role="group" aria-label="Game region filter">
                <button type="button" className={!showAllRegions ? "seg-on" : "ghost"} onClick={() => setShowAllRegions(false)}>
                  {regionChoice === "All" ? "All regions" : "In " + regionChoice}
                </button>
                {regionChoice !== "All" ? (
                  <button type="button" className={showAllRegions ? "seg-on" : "ghost"} onClick={() => setShowAllRegions(true)}>
                    All regions (override)
                  </button>
                ) : null}
              </div>
              <TextField type="search" label="Choose another animal" value={search} placeholder="e.g. deer, elk" onChange={setSearch} />
              <div className="start-list">
                {otherPool.map((g) => {
                  const out = isOutOfRegion(regionChoice, g.region);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      className={pickedGameId === g.id ? "seg-on start-animal" : "ghost start-animal"}
                      onClick={() => pickGameAndFinish(g.id)}
                    >
                      <span>
                        {g.name}
                        {out ? " (Outside region)" : ""}
                      </span>
                      <span className="hint">{g.vitalZoneIn} in vital</span>
                    </button>
                  );
                })}
                {otherPool.length === 0 ? <p className="hint">No game matches "{search.trim()}".</p> : null}
              </div>
            </div>

            <div className="wizard-actions">
              <button type="button" className="ghost" onClick={() => { setPickedGameId(""); setStep("rig"); }}>Back</button>
              <button type="button" className="ghost" onClick={() => finishToApp()}>Skip for now</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function App() {
  return (
    <FieldProvider>
      <SheetProvider>
        <Shell />
      </SheetProvider>
    </FieldProvider>
  );
}
