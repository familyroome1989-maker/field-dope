import { useId, useState, type ReactNode } from "react";
import { InfoIcon } from "./Icons";

/** Help text behind a small info button. Never used for safety notices, which always show in full. */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="infotip">
      <button type="button" className="info-btn" aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        <InfoIcon />
        <span>{open ? "Hide help" : "Help"}</span>
      </button>
      {open ? (
        <p id={id} className="info-text">
          {children}
        </p>
      ) : null}
    </div>
  );
}
