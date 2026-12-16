import type { ReactNode } from "react";

/** Simple line icons for the tab bar and buttons. Stroke uses currentColor so every palette tints them. */
function Svg({ children, size = 26 }: { children: ReactNode; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

export function HoldIcon() {
  return (
    <Svg>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function CardIcon() {
  return (
    <Svg>
      <rect x="4" y="3" width="16" height="18" rx="2.5" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </Svg>
  );
}

export function RigIcon() {
  return (
    <Svg>
      <path d="M2.5 13.5h12l2-2.5h5v3h-3l-1.5 2h-3.5l-1 4h-3l1-4H4.5z" />
      <path d="M7 10.5h5M9.5 8v2.5" />
    </Svg>
  );
}

export function GameIcon() {
  return (
    <Svg>
      <path d="M8 3.5c0 2 1 3.5 2.5 4.5M16 3.5c0 2-1 3.5-2.5 4.5M5.5 5.5c.5 1.5 1.8 2.5 3.5 3M18.5 5.5c-.5 1.5-1.8 2.5-3.5 3" />
      <path d="M9 9.5c-1 1.5-1.5 3-1.5 4.5 0 3 2 6 4.5 6s4.5-3 4.5-6c0-1.5-.5-3-1.5-4.5z" />
    </Svg>
  );
}

export function MoreIcon() {
  return (
    <Svg>
      <circle cx="5.5" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="12" r="1.6" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function WindIcon({ size = 20 }: { size?: number }) {
  return (
    <Svg size={size}>
      <path d="M3 8.5h11a2.5 2.5 0 1 0-2.5-2.5M3 12.5h15a2.5 2.5 0 1 1-2.5 2.5M3 16.5h7" />
    </Svg>
  );
}

export function InfoIcon({ size = 18 }: { size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5v.01" />
    </Svg>
  );
}
