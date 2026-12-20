import { useRef, useState } from "react";
import { InputRow } from "./Clear";

/** Keeps a number inside [min, max]; clamped says whether it had to change. */
export function clampToRange(n: number, range: readonly [number, number]): { value: number; clamped: boolean } {
  const value = Math.max(range[0], Math.min(range[1], n));
  return { value, clamped: value !== n };
}

/** Short note when a typed value was kept inside the allowed range, e.g. "Kept within 2–24 in: 1 became 2." */
export function clampNote(typed: number, range: readonly [number, number], unit = ""): string | null {
  const c = clampToRange(typed, range);
  if (!c.clamped) return null;
  const u = unit ? " " + unit : "";
  return "Kept within " + range[0] + "–" + range[1] + u + ": " + typed + " became " + c.value + ".";
}

function trim(n: number, digits: number): string {
  return n.toFixed(digits).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

export function MeasureField({
  label,
  internal,
  digits,
  toDisplay,
  toInternal,
  onCommit,
  disabled = false,
  check,
  range,
  rangeUnit = "",
  clearable = true,
  placeholder,
  clearKeepsFocus = false,
  onLeaveEmpty,
}: {
  label: string;
  internal: string;
  digits: number;
  toDisplay: (n: number) => number;
  toInternal: (n: number) => number;
  onCommit: (internal: string) => void;
  disabled?: boolean;
  /**
   * Optional safety check on the internal value. A block message means the value is not saved (the field goes back to
   * the last saved value and the message stays under it); a caution message is shown under the field while the value is saved.
   */
  check?: (internal: string) => { block?: string | null; caution?: string | null } | null;
  /** Allowed range in display units. Shown as a hint by the label; a typed value outside it is clamped with a short note. */
  range?: readonly [number, number];
  rangeUnit?: string;
  /** Show a ✕ that clears the field (default on). */
  clearable?: boolean;
  /** Gray example text shown while the field is empty. */
  placeholder?: string;
  /** The X clears the text without leaving the field, so a blank stays blank until the user moves on. */
  clearKeepsFocus?: boolean;
  /** Called when the field is left (blur) while it is empty. */
  onLeaveEmpty?: () => void;
}) {
  const [rangeMsg, setRangeMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [rejected, setRejected] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const parsed = parseFloat(internal);
  const shown = draft ?? (internal.trim() === "" || !Number.isFinite(parsed) ? "" : trim(toDisplay(parsed), digits));
  const liveText = (draft ?? "").trim();
  const liveN = parseFloat(liveText);
  const verdict = check ? (draft != null ? (Number.isFinite(liveN) ? check(String(toInternal(liveN))) : null) : Number.isFinite(parsed) && internal.trim() !== "" ? check(internal) : null) : null;
  const message = rejected ?? verdict?.block ?? verdict?.caution ?? rangeMsg ?? null;
  const isBlock = rejected != null || Boolean(verdict?.block);
  return (
    <label className="field">
      <span>{label}{range ? <em className="range-hint"> ({range[0]}–{range[1]}{rangeUnit ? " " + rangeUnit : ""})</em> : null}</span>
      <InputRow label={label} show={clearable && shown !== ""} disabled={disabled || !clearable} keepFocus={clearKeepsFocus} onClear={() => {
        setRejected(null);
        setRangeMsg(null);
        onCommit("");
        // Cleared with X while the field was not being edited: there is no later blur, so a blank-on-leave field resets now.
        if (clearKeepsFocus && onLeaveEmpty && document.activeElement !== inputRef.current) {
          setDraft(null);
          onLeaveEmpty();
          return;
        }
        if (clearKeepsFocus) setDraft("");
        else setDraft(null);
      }}>
      <input
        ref={inputRef}
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={shown}
        placeholder={placeholder}
        disabled={disabled}
        onFocus={() => { setDraft(shown); setRejected(null); }}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          setRejected(null);
          setRangeMsg(null);
          // Commit the typed value as it is typed, so tapping a button right after typing on the iOS decimal
          // keypad (which has no Return key) never runs with the previous value if blur has not committed yet.
          // Range clamping and its note still happen on blur.
          const text = next.trim();
          if (text === "" || text === "-" || text === "." || text === "-.") {
            onCommit("");
            return;
          }
          const n = parseFloat(text);
          if (!Number.isFinite(n)) return;
          const value = String(toInternal(n));
          if (check?.(value)?.block) return;
          onCommit(value);
        }}
        onBlur={() => {
          const text = (draft ?? "").trim();
          if (text === "" || text === "-" || text === ".") onCommit("");
          else {
            let n = parseFloat(text);
            if (range && Number.isFinite(n)) {
              setRangeMsg(clampNote(n, range, rangeUnit));
              n = clampToRange(n, range).value;
            }
            const value = Number.isFinite(n) ? String(toInternal(n)) : "";
            const blocked = value !== "" ? check?.(value)?.block ?? null : null;
            if (blocked) setRejected(blocked);
            else onCommit(value);
          }
          if ((text === "" || text === "-" || text === ".") && onLeaveEmpty) onLeaveEmpty();
          setDraft(null);
        }}
        aria-invalid={isBlock || undefined}
      />
      </InputRow>
      {message ? <small className={isBlock ? "entry-note blocked" : "entry-note"} role={isBlock ? "alert" : undefined}>{message}</small> : null}
    </label>
  );
}
