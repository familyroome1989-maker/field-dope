import type { ReactNode } from "react";

/** Small clear button (✕) beside a field. Hidden (but keeps its space) when there is nothing to clear. */
export function ClearX({ label, onClear, show = true, disabled = false, keepFocus = false }: { label: string; onClear: () => void; show?: boolean; disabled?: boolean; keepFocus?: boolean }) {
  return (
    <button
      type="button"
      className="clear-x"
      aria-label={"Clear " + label}
      title={"Clear " + label}
      onClick={onClear}
      onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
      disabled={disabled || !show}
      style={show ? undefined : { visibility: "hidden" }}
    >
      ✕
    </button>
  );
}

/** A field control with a ✕ beside it. */
export function InputRow({ children, label, onClear, show, disabled, keepFocus = false }: { children: ReactNode; label: string; onClear: () => void; show: boolean; disabled?: boolean; keepFocus?: boolean }) {
  return (
    <div className="input-row">
      <span className="input-box">{children}</span>
      <ClearX label={label} onClear={onClear} show={show} disabled={disabled} keepFocus={keepFocus} />
    </div>
  );
}

/** The rest of a type-ahead suggestion after what was typed, or "" when it does not continue the typed text. */
export function completionRest(typed: string, completion: string | null): string {
  const t = typed.replace(/^\s+/, "");
  if (!completion || !t || !completion.toLowerCase().startsWith(t.toLowerCase())) return "";
  return completion.slice(t.length);
}

/**
 * Text or search field with a ✕ clear button. With complete(), a greyed inline completion is shown after the typed text
 * (for example "R" shows "emington"); Return or tapping the suggestion accepts it.
 */
export function TextField({
  label,
  value,
  onChange,
  inputMode,
  placeholder,
  type = "text",
  disabled = false,
  complete,
  invalid = false,
  note,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  inputMode?: "decimal" | "numeric" | "text" | "search";
  placeholder?: string;
  type?: "text" | "search";
  disabled?: boolean;
  complete?: (typed: string) => string | null;
  invalid?: boolean;
  note?: ReactNode;
}) {
  const completion = complete && !disabled ? complete(value) : null;
  const rest = completionRest(value, completion);
  const accept = () => {
    if (completion && rest) onChange(completion);
  };
  return (
    <label className="field">
      <span>{label}</span>
      <InputRow label={label} onClear={() => onChange("")} show={value !== ""} disabled={disabled}>
        <input
          type={type}
          inputMode={inputMode}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          placeholder={rest ? undefined : placeholder}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          enterKeyHint={rest ? "done" : undefined}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (rest && (e.key === "Enter" || e.key === "Tab" || e.key === "ArrowRight")) {
              if (e.key !== "Tab") e.preventDefault();
              accept();
            }
          }}
        />
        {rest ? (
          <span className="ghost-complete" aria-hidden="true">
            <span className="ghost-typed">{value}</span>
            <span className="ghost-rest">{rest}</span>
          </span>
        ) : null}
      </InputRow>
      {rest && completion ? (
        <button type="button" className="suggest" onClick={accept} aria-label={"Use " + completion}>
          Use “{completion}” (Return)
        </button>
      ) : null}
      {note}
    </label>
  );
}
