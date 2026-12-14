import { useState } from "react";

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
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [rejected, setRejected] = useState<string | null>(null);
  const parsed = parseFloat(internal);
  const shown = draft ?? (internal.trim() === "" || !Number.isFinite(parsed) ? "" : trim(toDisplay(parsed), digits));
  const liveText = (draft ?? "").trim();
  const liveN = parseFloat(liveText);
  const verdict = check ? (draft != null ? (Number.isFinite(liveN) ? check(String(toInternal(liveN))) : null) : Number.isFinite(parsed) && internal.trim() !== "" ? check(internal) : null) : null;
  const message = rejected ?? verdict?.block ?? verdict?.caution ?? null;
  const isBlock = rejected != null || Boolean(verdict?.block);
  return (
    <label className="field">
      <span>{label}</span>
      <input
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={shown}
        disabled={disabled}
        onFocus={() => { setDraft(shown); setRejected(null); }}
        onChange={(e) => { setDraft(e.target.value); setRejected(null); }}
        onBlur={() => {
          const text = (draft ?? "").trim();
          if (text === "" || text === "-" || text === ".") onCommit("");
          else {
            const n = parseFloat(text);
            const value = Number.isFinite(n) ? String(toInternal(n)) : "";
            const blocked = value !== "" ? check?.(value)?.block ?? null : null;
            if (blocked) setRejected(blocked);
            else onCommit(value);
          }
          setDraft(null);
        }}
        aria-invalid={isBlock || undefined}
      />
      {message ? <small className={isBlock ? "entry-note blocked" : "entry-note"} role={isBlock ? "alert" : undefined}>{message}</small> : null}
    </label>
  );
}
