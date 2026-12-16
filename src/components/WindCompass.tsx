import { type PointerEvent } from "react";
import { driftWay, relativeWindFrom } from "../ballistics/solver";

const POINTS: [string, number][] = [
  ["N", 0],
  ["E", 90],
  ["S", 180],
  ["W", 270],
];

type Props = {
  shooting: number;
  windFrom: number;
  onShooting: (deg: number) => void;
  onWindFrom: (deg: number) => void;
  lockShooting?: boolean;
  lockWind?: boolean;
  showEnable?: boolean;
  onEnable?: () => void;
};

function wrap(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Clock hour (1 to 12) the wind comes from, with 12 o'clock toward the target. */
export function windHour(relativeFrom: number): number {
  const h = Math.round(wrap(relativeFrom) / 30) % 12;
  return h === 0 ? 12 : h;
}

/**
 * Wind clock. 12 o'clock is the target (your line of fire). Tap an hour, or drag, to set where the wind comes from.
 * The arrow shows the wind blowing in from that hour. Compass letters show which way you face.
 */
export function WindCompass({ shooting, windFrom, onShooting, onWindFrom, lockShooting, lockWind, showEnable, onEnable }: Props) {
  const relative = relativeWindFrom(shooting, windFrom);
  const rad = (relative * Math.PI) / 180;
  const tailX = 120 + Math.sin(rad) * 76;
  const tailY = 120 - Math.cos(rad) * 76;
  const tipX = 120 + Math.sin(rad) * 22;
  const tipY = 120 - Math.cos(rad) * 22;
  const hour = windHour(relative);

  function drag(event: PointerEvent<SVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left - rect.width / 2;
    const y = event.clientY - rect.top - rect.height / 2;
    const rel = wrap(Math.round((Math.atan2(x, -y) * 180) / Math.PI));
    onWindFrom(wrap(shooting + rel));
  }

  return (
    <div className="clock-wrap">
      <svg className="clock" viewBox="0 0 240 240" role="img" aria-label={"Wind clock. Wind from " + hour + " o'clock. Drift " + driftWay(relative) + "."}>
        <defs>
          <marker id="wind-head" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" className="clock-head" />
          </marker>
        </defs>
        <circle className="clock-face" cx="120" cy="120" r="112" />
        <circle className="clock-inner" cx="120" cy="120" r="60" />
        {POINTS.map(([label, deg]) => {
          const shown = wrap(deg - shooting);
          const x = 120 + Math.sin((shown * Math.PI) / 180) * 44;
          const y = 120 - Math.cos((shown * Math.PI) / 180) * 44;
          return (
            <text key={label} x={x} y={y + 4} textAnchor="middle" className="clock-card">
              {label}
            </text>
          );
        })}
        <rect x="0" y="0" width="240" height="240" fill="transparent" onPointerDown={(event) => { if (!lockWind) drag(event); }} onPointerMove={(event) => { if (!lockWind && event.buttons === 1) drag(event); }} />
        <line className="clock-hand" x1={tailX} y1={tailY} x2={tipX} y2={tipY} markerEnd="url(#wind-head)" />
        <path className="clock-target" d="M120 112v-10M120 128v10M112 120h-10M128 120h10" />
        {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => {
          const deg = h * 30;
          const x = 120 + Math.sin((deg * Math.PI) / 180) * 94;
          const y = 120 - Math.cos((deg * Math.PI) / 180) * 94;
          const on = h === hour;
          return (
            <g key={h} className="clock-hit" role="button" aria-label={"Wind from " + h + " o'clock"} aria-pressed={on} onClick={() => { if (!lockWind) onWindFrom(wrap(shooting + deg)); }}>
              <circle className={on ? "clock-node on" : "clock-node"} cx={x} cy={y} r="15" />
              <text x={x} y={y + 5} textAnchor="middle" className={on ? "clock-num on" : "clock-num"}>
                {h}
              </text>
            </g>
          );
        })}
        <text x="120" y="76" textAnchor="middle" className="clock-label">TARGET</text>
      </svg>
      <p className="clock-caption">
        <strong>From {hour} o'clock</strong> · drift {driftWay(relative)}
      </p>
      <div className="split">
        <label className="field">
          <span>Shooting direction (°)</span>
          <input inputMode="decimal" value={String(Math.round(shooting))} disabled={lockShooting} onChange={(e) => onShooting(wrap(parseFloat(e.target.value) || 0))} />
        </label>
        <label className="field">
          <span>Wind from (°)</span>
          <input inputMode="decimal" value={String(Math.round(windFrom))} disabled={lockWind} onChange={(e) => onWindFrom(wrap(parseFloat(e.target.value) || 0))} />
        </label>
      </div>
      {showEnable ? <button type="button" className="ghost reset" onClick={onEnable}>Enable Live Compass</button> : null}
    </div>
  );
}
