import { DopePanel, GamePanel, PocketCard, SafePanel, SettingsPanel, SetupPanel } from "./panels";
import { FieldProvider, useField, type TabId } from "./model";

const TABS: [TabId, string][] = [
  ["setup", "Inputs"],
  ["dope", "DOPE"],
  ["game", "Game"],
  ["safe", "Safe"],
  ["settings", "Settings"],
];

function Shell() {
  const field = useField();
  const tab = field.session.tab;
  return (
    <>
      <div className="app no-print">
        <div className="scroller">
          <header className="top">
            <div className="brand">
              <span className="mark" aria-hidden="true" />
              <div>
                <p className="eyebrow">Range card</p>
                <h1>Field DOPE</h1>
              </div>
            </div>
          </header>
          {field.saveError ? (
            <div className="banner error save-banner" role="alert">
              Couldn't save to this phone's storage. Your changes work for now but may be lost when the app closes. Export a backup from Settings.{" "}
              <button type="button" className="ghost" onClick={() => field.dismissSaveError()}>Dismiss</button>
            </div>
          ) : null}
          <main className="shell">
            <div className="shell-inner">
              {tab === "setup" ? <SetupPanel /> : null}
              {tab === "dope" ? <DopePanel /> : null}
              {tab === "game" ? <GamePanel /> : null}
              {tab === "safe" ? <SafePanel /> : null}
              {tab === "settings" ? <SettingsPanel /> : null}
              <p className="footer">
                Trajectory is a model. Confirm zero on paper before you hunt. Humidity {Math.round(field.humidity)}%{" "}
                {field.settings.weatherSource === "auto" && !field.session.weatherOverride ? "from live weather" : "entered by hand"}.
              </p>
            </div>
          </main>
        </div>
        <nav className="tabbar" aria-label="Sections">
          {TABS.filter(([id]) => field.settings.appMode === "hunting" || id !== "game").map(([id, label]) => (
            <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => field.setSession({ tab: id })}>
              {label}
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
      <Shell />
    </FieldProvider>
  );
}
