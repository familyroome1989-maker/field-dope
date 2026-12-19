/**
 * Smart catalog search: ignores punctuation and spacing, matches every typed word in any order,
 * and ranks word-start matches ahead of matches in the middle of a word.
 */

export type SearchText = {
  /** Lower case, punctuation turned into spaces, single spaces. */
  loose: string;
  /** Lower case with all spaces and punctuation removed. */
  compact: string;
  /** Each loose word joined with the words after it, used to spot matches that start at a word. */
  wordStarts: string[];
};

const PUNCT = /[.\-/_()'"\u2018\u2019\u201c\u201d,;:+*&#]+/g;

function looseOf(s: string): string {
  return s
    .toLowerCase()
    .replace(/\u00d7/g, "x")
    .replace(PUNCT, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function searchText(fields: readonly (string | null | undefined)[]): SearchText {
  const loose = looseOf(fields.filter((f): f is string => Boolean(f)).join(" | "));
  const words = loose ? loose.split(" ").filter((w) => w !== "|") : [];
  const wordStarts: string[] = [];
  for (let i = 0; i < words.length; i++) wordStarts.push(words.slice(i).join(""));
  return { loose: words.join(" "), compact: words.join(""), wordStarts };
}

/** Splits a query into normalized words. Empty when nothing searchable was typed. */
export function queryTokens(query: string): string[] {
  const loose = looseOf(query).replace(/\|/g, " ").trim();
  return loose ? loose.split(" ").filter(Boolean) : [];
}

/**
 * Match quality for one typed word: 3 when a word starts with it, 2 when it starts at a word boundary once
 * spaces are removed (for example "vx5" in "vx 5hd"), 1 for a match in the middle of a word, null when it does not match.
 */
function tokenScore(text: SearchText, token: string): number | null {
  const compactToken = token.replace(/ /g, "");
  if (!compactToken) return 0;
  if (text.loose.split(" ").some((w) => w.startsWith(compactToken))) return 3;
  if (text.wordStarts.some((w) => w.startsWith(compactToken))) return 2;
  if (text.loose.includes(token) || text.compact.includes(compactToken)) return 1;
  return null;
}

/** Score for an item, or null when any typed word is missing. Higher is a better match. An empty query scores 0. */
export function searchScore(text: SearchText, query: string): number | null {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return 0;
  let total = 0;
  for (const token of tokens) {
    const s = tokenScore(text, token);
    if (s == null) return null;
    total += s;
  }
  // The whole typed text starting the item's first field is the strongest signal.
  const whole = tokens.join("");
  if (text.wordStarts.length && text.wordStarts[0].startsWith(whole)) total += 1;
  return total;
}

export function smartMatches(fields: readonly (string | null | undefined)[], query: string): boolean {
  return searchScore(searchText(fields), query) != null;
}

/**
 * Keeps the items that match every typed word and sorts the best matches first.
 * Ties keep the original order. An empty query returns the items unchanged.
 */
export function smartFilter<T>(items: readonly T[], query: string, fieldsOf: (item: T) => readonly (string | null | undefined)[]): T[] {
  if (queryTokens(query).length === 0) return [...items];
  const scored: { item: T; score: number; i: number }[] = [];
  items.forEach((item, i) => {
    const score = searchScore(searchText(fieldsOf(item)), query);
    if (score != null) scored.push({ item, score, i });
  });
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  return scored.map((s) => s.item);
}
