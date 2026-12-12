const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

function place(hour: number, radius: number): { x: number; y: number } {
  const deg = ((hour % 12) * 30 - 90) * (Math.PI / 180);
  return { x: 120 + Math.cos(deg) * radius, y: 120 + Math.sin(deg) * radius };
}

export function WindClock({ hour, onChange }: { hour: number; onChange: (hour: number) => void }) {
  const active = place(hour, 0);
  const tip = place(hour, 78);
  return (
    <div className="clock-wrap">
      <svg className="clock" viewBox="0 0 240 240" role="group" aria-label="Wind clock. 12 is headwind, 3 and 9 are full-value crosswind.">
        <circle className="clock-face" cx="120" cy="120" r="108" />
        <line className="clock-hand" x1="120" y1="120" x2={tip.x} y2={tip.y} />
        <circle className="clock-hub" cx={active.x === 0 ? 120 : 120} cy="120" r="5" />
        {HOURS.map((h) => {
          const p = place(h, 86);
          const on = h === hour;
          return (
            <g key={h} onClick={() => onChange(h)} className="clock-hit">
              <circle cx={p.x} cy={p.y} r="16" className={on ? "clock-node on" : "clock-node"} />
              <text x={p.x} y={p.y + 4} textAnchor="middle" className={on ? "clock-num on" : "clock-num"}>
                {h}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="hint clock-caption">
        {hour === 12 ? "12 — headwind" : hour === 6 ? "6 — tailwind" : hour === 3 ? "3 — full-value from the right" : hour === 9 ? "9 — full-value from the left" : hour + " o'clock"}
      </p>
    </div>
  );
}
