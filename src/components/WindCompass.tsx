import { type PointerEvent } from "react";
import { driftWay, relativeWindFrom } from "../ballistics/solver";

const POINTS: [string, number][] = [
  ["N", 0],
  ["NE", 45],
  ["E", 90],
  ["SE", 135],
  ["S", 180],
  ["SW", 225],
  ["W", 270],
  ["NW", 315],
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

export function WindCompass({ shooting, windFrom, onShooting, onWindFrom, lockShooting, lockWind, showEnable, onEnable }: Props) {
  const relative = relativeWindFrom(shooting, windFrom);
  const blow = (relative + 180) % 360;
  const tipX = 120 + Math.sin((blow * Math.PI) / 180) * 70;
  const tipY = 120 - Math.cos((blow * Math.PI) / 180) * 70;

  function drag(event: PointerEvent<SVGElement>, which: "shoot" | "wind") {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left - rect.width / 2;
    const y = event.clientY - rect.top - rect.height / 2;
    const deg = wrap(Math.round((Math.atan2(x, -y) * 180) / Math.PI));
    if (which === "shoot") onShooting(deg);
    else onWindFrom(deg);
  }

  return (
    <div className="clock-wrap">
      <svg className="clock" viewBox="0 0 240 240" role="img" aria-label={"Wind compass. Drift " + driftWay(relative) + "."}>
        <circle className="clock-face" cx="120" cy="120" r="108" />
        <text x="120" y="28" textAnchor="middle" className="clock-num">Target</text>
        {POINTS.map(([label, deg]) => {
          const shown = wrap(deg - shooting);
          const x = 120 + Math.sin((shown * Math.PI) / 180) * 88;
          const y = 120 - Math.cos((shown * Math.PI) / 180) * 88;
          return (
            <text key={label} x={x} y={y + 4} textAnchor="middle" className="clock-num" onClick={() => { if (!lockShooting) onShooting(deg); }}>
              {label}
            </text>
          );
        })}
        <line className="clock-hand" x1="120" y1="120" x2={tipX} y2={tipY} />
        <circle className="clock-hub" cx="120" cy="120" r="5" />
        <rect x="0" y="0" width="240" height="240" fill="transparent" onPointerDown={(event) => { if (!lockWind) drag(event, "wind"); }} onPointerMove={(event) => { if (!lockWind && event.buttons === 1) drag(event, "wind"); }} />
      </svg>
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
      <p className="hint">Up on the dial is your line of fire. The arrow is the direction the wind blows. Drag the dial to set wind-from, or tap a cardinal to face that way.</p>
    </div>
  );
}
