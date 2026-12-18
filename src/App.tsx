import { PocketCard, gameMatchesSearch } from "./panels";
import { GAME } from "./ballistics/catalog";
import { TextField } from "./components/Clear";
import { useState } from "react";
import { CardPanel, GameScreen, HoldPanel, MorePanel, RigPanel, SheetProvider } from "./screens";
import { CardIcon, GameIcon, HoldIcon, MoreIcon, RigIcon } from "./components/Icons";
import { FieldProvider, useField, type TabId } from "./model";
import type { ReactNode } from "react";

/** The five tabs. Every older screen lives under one of these (see NAV_MAP in storage.ts). */
export const TABS: [TabId, string, () => ReactNode][] = [
  ["rig", "Rig", RigIcon],
  ["game", "Game", GameIcon],
  ["hold", "Hold", HoldIcon],
  ["card", "Card", CardIcon],
  ["more", "More", MoreIcon],
];

const TITLES: Record<TabId, string> = { hold: "Hold", card: "DOPE card", rig: "Rig", game: "Game", more: "More" };

function Shell() {
  const field = useField();
  const tab = field.session.tab;
  const tabs = TABS.filter(([id]) => field.settings.appMode === "hunting" || id !== "game");
  return (
    <>
      <div className="app no-print">
        <div className="scroller">
          <header className="top">
            <div className="brand">
              <img className="mark" src="/icons/icon-192.png" alt="" width={44} height={44} aria-hidden="true" />
              <h1>
                Field <span>DOPE</span>
              </h1>
            </div>
            <p className="top-title">{TITLES[tab]}</p>
          </header>
          {field.saveError ? (
            <div className="banner error save-banner" role="alert">
              Couldn't save to this phone's storage. Your changes work for now but may be lost when the app closes. Export a backup from More.{" "}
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
                Trajectory is a model. Confirm zero on paper before you hunt. Humidity {Math.round(field.humidity)}%{" "}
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
      {field.startPrompt && field.settings.startup === "blank" ? <StartPrompt /> : null}
      <PocketCard />
    </>
  );
}

/** Start blank: ask range or hunting, then (for hunting) which one animal is hunted today. */
export function StartPrompt() {
  const field = useField();
  const [step, setStep] = useState<"mode" | "game">("mode");
  const [list, setList] = useState<"mine" | "all">(field.safe.myGameIds.length > 0 ? "mine" : "all");
  const [search, setSearch] = useState("");
  const pool = list === "mine" ? GAME.filter((g) => field.safe.myGameIds.includes(g.id)) : GAME;
  const shown = pool.filter((g) => gameMatchesSearch(g.name, search)).sort((a, b) => a.name.localeCompare(b.name));
  const hasMine = field.safe.myGameIds.length > 0;
  return (
    <div className="modal start-prompt">
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="start-title">
        {step === "mode" ? (
          <>
            <h2 id="start-title">Going to the range or hunting today?</h2>
            <div className="start-choices">
              <button type="button" className="primary" onClick={() => {
                field.setSettings({ appMode: "range" });
                field.setSession({ tab: "rig", rigView: "setup" });
                field.answerStartPrompt();
              }}>Range</button>
              <button type="button" className="primary" onClick={() => {
                field.setSettings({ appMode: "hunting" });
                setStep("game");
              }}>Hunting</button>
            </div>
          </>
        ) : (
          <>
            <h2 id="start-title">What are you hunting today?</h2>
            {hasMine ? (
              <div className="lib-row" role="group" aria-label="Game list">
                <button type="button" className={list === "all" ? "seg-on" : "ghost"} onClick={() => setList("all")}>Full Game Library</button>
                <button type="button" className={list === "mine" ? "seg-on" : "ghost"} onClick={() => setList("mine")}>My Game</button>
              </div>
            ) : null}
            <TextField type="search" label="Search game" value={search} placeholder="e.g. deer" onChange={setSearch} />
            <div className="start-list">
              {shown.map((g) => (
                <button key={g.id} type="button" className="ghost start-animal" onClick={() => {
                  field.setSession({ targetGameId: g.id, tab: field.session.gunId ? "hold" : "rig" });
                  field.answerStartPrompt();
                }}>
                  <span>{g.name}</span>
                  <span className="hint">{g.vitalZoneIn} in vital</span>
                </button>
              ))}
              {shown.length === 0 ? <p className="hint">No game matches "{search.trim()}".</p> : null}
            </div>
            <button type="button" className="ghost" onClick={() => setStep("mode")}>Back</button>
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
