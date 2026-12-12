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
}: {
  label: string;
  internal: string;
  digits: number;
  toDisplay: (n: number) => number;
  toInternal: (n: number) => number;
  onCommit: (internal: string) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const parsed = parseFloat(internal);
  const shown = draft ?? (internal.trim() === "" || !Number.isFinite(parsed) ? "" : trim(toDisplay(parsed), digits));
  return (
    <label className="field">
      <span>{label}</span>
      <input
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={shown}
        disabled={disabled}
        onFocus={() => setDraft(shown)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const text = (draft ?? "").trim();
          if (text === "" || text === "-" || text === ".") onCommit("");
          else {
            const n = parseFloat(text);
            onCommit(Number.isFinite(n) ? String(toInternal(n)) : "");
          }
          setDraft(null);
        }}
      />
    </label>
  );
}
