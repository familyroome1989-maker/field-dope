import { PocketCard } from "./panels";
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
              <span className="mark" aria-hidden="true" />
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
      <PocketCard />
    </>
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
