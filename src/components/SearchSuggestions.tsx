export const SUGGESTION_MIN_CHARS = 2;
export const SUGGESTION_LIMIT = 8;

/** True when a search box has enough typed text to show live suggestions. */
export function suggestionsActive(query: string, locked = false): boolean {
  return !locked && query.trim().length >= SUGGESTION_MIN_CHARS;
}

/**
 * Compact list of tappable matches shown right under a search box.
 * Shows up to 8 matches, plus a hint when more match.
 */
export function SearchSuggestions<T extends { id: string }>({
  items,
  labelOf,
  onPick,
  ariaLabel,
  noun,
  note,
}: {
  items: readonly T[];
  labelOf: (item: T) => string;
  onPick: (item: T) => void;
  ariaLabel: string;
  noun: string;
  note?: string;
}) {
  const shown = items.slice(0, SUGGESTION_LIMIT);
  const more = items.length - shown.length;
  return (
    <div className="search-suggestions" role="group" aria-label={ariaLabel}>
      {note ? <p className="search-suggestions-note">{note}</p> : null}
      {shown.length === 0 ? (
        <p className="search-suggestions-note">No {noun} match. Try fewer letters or check the spelling.</p>
      ) : (
        <ul>
          {shown.map((item) => (
            <li key={item.id}>
              <button type="button" className="search-suggestion" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(item)}>
                {labelOf(item)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {more > 0 ? (
        <p className="search-suggestions-note">
          {more} more {more === 1 ? noun.replace(/s$/, "") : noun} {more === 1 ? "matches" : "match"}. Keep typing to narrow, or open the list below.
        </p>
      ) : null}
    </div>
  );
}
