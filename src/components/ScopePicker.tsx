import { useMemo, useState } from "react";
import { InputRow } from "./Clear";
import { SCOPE_MAKERS, resolveScopeDefaults, scopeById, scopeSearchResults } from "../scopes";
import { SearchSuggestions, suggestionsActive } from "./SearchSuggestions";
import type { OpticKind } from "../storage";

export type ScopeSelection = {
  opticKind: OpticKind;
  scopeId: string;
  scopeName: string;
  turretUnit?: "MOA" | "MIL";
  clickSize?: number;
};

export function ScopePicker({
  opticKind,
  scopeId,
  scopeName,
  preferredAdjUnit,
  locked = false,
  initialQuery = "",
  onChange,
}: {
  opticKind: OpticKind;
  scopeId: string;
  scopeName: string;
  preferredAdjUnit: "MOA" | "MIL";
  locked?: boolean;
  /** Starting text in Search scopes. */
  initialQuery?: string;
  onChange: (patch: ScopeSelection) => void;
}) {
  const [maker, setMaker] = useState("All");
  const [query, setQuery] = useState(initialQuery);
  const [customMode, setCustomMode] = useState(() => opticKind === "scoped" && !scopeId && Boolean(scopeName.trim()));

  const selectedScope = useMemo(() => scopeById(scopeId), [scopeId]);
  const search = useMemo(() => scopeSearchResults(maker, query), [maker, query]);
  const matches = search.matches;
  const showSuggestions = opticKind === "scoped" && suggestionsActive(query, locked);

  const setKind = (nextKind: OpticKind) => {
    if (nextKind === "open") {
      onChange({ opticKind: "open", scopeId: "", scopeName: "" });
    } else {
      onChange({ opticKind: "scoped", scopeId, scopeName });
    }
  };

  const pickPreloaded = (id: string) => {
    if (id === "__custom__") {
      setCustomMode(true);
      onChange({ opticKind: "scoped", scopeId: "", scopeName: scopeName && !selectedScope ? scopeName : "" });
      return;
    }
    if (!id) {
      setCustomMode(false);
      onChange({ opticKind: "scoped", scopeId: "", scopeName: "" });
      return;
    }
    const sc = scopeById(id);
    if (!sc) return;
    setCustomMode(false);
    const resolved = resolveScopeDefaults(sc, preferredAdjUnit);
    onChange({
      opticKind: "scoped",
      scopeId: resolved.scopeId,
      scopeName: resolved.scopeName,
      turretUnit: resolved.turretUnit,
      clickSize: resolved.clickSize,
    });
  };

  const selectValue = customMode ? "__custom__" : scopeId || "";

  return (
    <div className="optic-picker">
      <div className="field">
        <span>Optic / sights</span>
        <div className="lib-row" role="group" aria-label="Optic type">
          <button
            type="button"
            disabled={locked}
            className={opticKind === "scoped" ? "seg-on" : "ghost"}
            onClick={() => setKind("scoped")}
          >
            Scoped / Optic
          </button>
          <button
            type="button"
            disabled={locked}
            className={opticKind === "open" ? "seg-on" : "ghost"}
            onClick={() => setKind("open")}
          >
            Open sights
          </button>
        </div>
      </div>

      {opticKind === "scoped" ? (
        <>
          <div className="split">
            <label className="field">
              <span>Scope brand</span>
              <select value={maker} disabled={locked} onChange={(e) => setMaker(e.target.value)}>
                <option value="All">All brands ({SCOPE_MAKERS.length})</option>
                {SCOPE_MAKERS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Search scopes</span>
              <InputRow label="search scopes" show={query !== ""} disabled={locked} onClear={() => setQuery("")}>
                <input
                  type="search"
                  value={query}
                  disabled={locked}
                  placeholder="e.g. VX-5HD, Razor"
                  onChange={(e) => setQuery(e.target.value)}
                />
              </InputRow>
            </label>
          </div>

          {showSuggestions ? (
            <SearchSuggestions
              items={matches}
              ariaLabel="Scope suggestions"
              noun="scopes"
              note={search.fellBack ? "No match in " + maker + "; showing all brands." : undefined}
              labelOf={(sc) => sc.label + " (" + sc.clickLabel + ")"}
              onPick={(sc) => {
                pickPreloaded(sc.id);
                setQuery("");
              }}
            />
          ) : null}

          <label className="field">
            <span>Pre-loaded scope ({matches.length} shown)</span>
            <select value={selectValue} disabled={locked} onChange={(e) => pickPreloaded(e.target.value)}>
              <option value="">Choose a scope…</option>
              <option value="__custom__">Custom scope / optic…</option>
              {selectedScope && !matches.some((s) => s.id === selectedScope.id) ? (
                <option value={selectedScope.id}>
                  {selectedScope.label} ({selectedScope.clickLabel})
                </option>
              ) : null}
              {matches.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.label} ({sc.clickLabel})
                </option>
              ))}
            </select>
          </label>

          {selectedScope && !customMode ? (
            <p className="hint optic-spec-line">
              {selectedScope.opticType}
              {selectedScope.focalPlane ? " · " + selectedScope.focalPlane : ""}
              {selectedScope.tubeMm ? " · " + selectedScope.tubeMm + " mm tube" : ""}
              {" · "}
              {selectedScope.clickLabel}
              {selectedScope.moaClick != null && selectedScope.milClick != null
                ? " (matched to " + preferredAdjUnit + "; editable below)"
                : " (editable below)"}
            </p>
          ) : null}

          {customMode || (!selectedScope && scopeName.trim() !== "") ? (
            <label className="field">
              <span>Custom scope / optic name</span>
              <InputRow
                label="custom scope name"
                show={scopeName !== ""}
                disabled={locked}
                onClear={() => onChange({ opticKind: "scoped", scopeId: "", scopeName: "" })}
              >
                <input
                  type="text"
                  maxLength={60}
                  value={scopeName}
                  disabled={locked}
                  placeholder="e.g. 3-9x40 hunting scope or Red dot"
                  autoComplete="off"
                  onChange={(e) => onChange({ opticKind: "scoped", scopeId: "", scopeName: e.target.value })}
                />
              </InputRow>
            </label>
          ) : null}
        </>
      ) : (
        <p className="hint">Open / iron sights selected — enter sight height and zero distance below.</p>
      )}
    </div>
  );
}
