/**
 * Where the hold circle goes, in reticle units from the crosshair (x right, y down, screen axes).
 * The circle marks where the bullet lands relative to the crosshair, which is where the TARGET is placed.
 * Positive elev (hold over) puts it below center; positive wind (hold right, wind from the right pushes the
 * bullet left) puts it left of center, so the crosshair itself ends up right of the target, into the wind.
 */
export function holdOffset(elev: number, wind: number): { x: number; y: number } {
  return { x: -wind, y: elev };
}

/** Plain, unbranded hash reticle. Draws the hold point for the current distance. */
export function Reticle({ unit, elev, wind }: { unit: "MOA" | "MIL"; elev: number; wind: number }) {
  // Hash spacing and span in reticle units.
  const minor = unit === "MIL" ? 0.5 : 2;
  const major = unit === "MIL" ? 1 : 4;
  const need = Math.max(Math.abs(elev), Math.abs(wind));
  const span = unit === "MIL" ? (need <= 5 ? 5 : need <= 10 ? 10 : 15) : need <= 16 ? 16 : need <= 32 ? 32 : 48;
  const size = 300;
  const c = size / 2;
  const scale = (c - 14) / span;
  const ticks: number[] = [];
  for (let v = minor; v <= span + 1e-9; v += minor) ticks.push(v);
  // Hold point = where the bullet lands relative to the crosshair (below for drop, toward the drift).
  const ho = holdOffset(Math.max(-span, Math.min(span, elev)), Math.max(-span, Math.min(span, wind)));
  const hx = c + ho.x * scale;
  const hy = c + ho.y * scale;
  const off = Math.abs(elev) > span || Math.abs(wind) > span;
  return (
    <svg className="reticle" viewBox={"0 0 " + size + " " + size} role="img" aria-label={"Reticle hold " + elev.toFixed(1) + " " + unit + " elevation, " + wind.toFixed(1) + " " + unit + " wind"}>
      <circle cx={c} cy={c} r={c - 4} className="ret-ring" />
      <line x1={8} x2={size - 8} y1={c} y2={c} className="ret-line" />
      <line y1={8} y2={size - 8} x1={c} x2={c} className="ret-line" />
      {ticks.map((v) => {
        const big = Math.abs(v / major - Math.round(v / major)) < 1e-6;
        const len = big ? 7 : 4;
        return (
          <g key={v}>
            <line x1={c + v * scale} x2={c + v * scale} y1={c - len} y2={c + len} className="ret-line" />
            <line x1={c - v * scale} x2={c - v * scale} y1={c - len} y2={c + len} className="ret-line" />
            <line y1={c + v * scale} y2={c + v * scale} x1={c - len} x2={c + len} className="ret-line" />
            <line y1={c - v * scale} y2={c - v * scale} x1={c - len} x2={c + len} className="ret-line" />
            {big && v % (major * 2) === 0 ? (
              <text x={c + 10} y={c + v * scale + 4} className="ret-num">{v}</text>
            ) : null}
          </g>
        );
      })}
      <circle cx={hx} cy={hy} r={7} className="ret-hold" />
      <circle cx={hx} cy={hy} r={2} className="ret-hold-dot" />
      {off ? <text x={c} y={size - 20} textAnchor="middle" className="ret-num">Hold is past the reticle: dial instead</text> : null}
    </svg>
  );
}
