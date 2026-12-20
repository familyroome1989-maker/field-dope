import { useEffect, useRef, useState } from "react";
import type { ChartPoint } from "../ballistics/solver";
import { displayDist, displayDrop, dropLabel } from "../units";

type Props = {
  points: ChartPoint[];
  floor: number;
  ceiling: number;
  zeroYd: number;
  maxYd: number;
  vitalIn?: number;
  distUnit?: "yd" | "m";
};

export function TrajectoryChart({ points, floor, ceiling, zeroYd, maxYd, vitalIn = 0, distUnit = "yd" }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(340);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const apply = () => {
      const next = Math.max(280, Math.round(el.clientWidth));
      setWidth((prev) => (prev === next ? prev : next));
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const w = width;
  const h = w < 520 ? 250 : 300;
  const pad = { l: 58, r: 12, t: 16, b: 44 };
  const innerW = w - pad.l - pad.r;
  const innerH = h - pad.t - pad.b;
  const span = Math.max(1, ceiling - floor);
  const xOf = (yards: number) => pad.l + (yards / Math.max(maxYd, 1)) * innerW;
  const yOf = (drop: number) => pad.t + ((ceiling - drop) / span) * innerH;
  const line = points.map((p, i) => `${i === 0 ? "M" : "L"} ${xOf(p.yards).toFixed(1)} ${yOf(p.dropIn).toFixed(1)}`).join(" ");
  const ticks = Array.from({ length: 5 }, (_, i) => floor + (span * i) / 4);
  const xLabels = points.filter((p) => p.label !== "");
  const zeroY = yOf(0);
  const showZero = zeroY >= pad.t && zeroY <= pad.t + innerH;
  const end = points[points.length - 1];

  return (
    <div className="chart-host" ref={host}>
      <svg className="chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-labelledby="traj-title traj-desc">
        <title id="traj-title">Bullet path relative to the line of sight</title>
        <desc id="traj-desc">
          Drop in {distUnit === "m" ? "centimeters" : "inches"} from the muzzle to {distUnit === "m" ? Math.round(displayDist(maxYd, "m")) + " meters" : maxYd + " yards"}.
          {end ? (distUnit === "m" ? ` At ${Math.round(displayDist(maxYd, "m"))} meters the path is ${displayDrop(end.dropIn, "m").toFixed(2)} centimeters.` : ` At ${maxYd} yards the path is ${end.dropIn.toFixed(2)} inches.`) : ""}
        </desc>
        {vitalIn > 0 ? (
          <rect className="vital-band" x={pad.l} y={yOf(vitalIn / 2)} width={innerW} height={Math.max(0, yOf(-vitalIn / 2) - yOf(vitalIn / 2))} />
        ) : null}
        {ticks.map((tick) => {
          const y = yOf(tick);
          return (
            <g key={tick}>
              <line className="grid" x1={pad.l} x2={w - pad.r} y1={y} y2={y} />
              <text className="axis" x={pad.l - 8} y={y + 4} textAnchor="end">
                {distUnit === "m" ? Math.round(displayDrop(tick, "m")) : Math.round(tick)}
              </text>
            </g>
          );
        })}
        {showZero ? (
          <g>
            <line className="los" x1={pad.l} x2={w - pad.r} y1={zeroY} y2={zeroY} />
            <text className="los-label" x={w - pad.r} y={Math.max(pad.t + 12, zeroY - 6)} textAnchor="end">
              Line of sight
            </text>
          </g>
        ) : null}
        <line className="zero-mark" x1={xOf(zeroYd)} x2={xOf(zeroYd)} y1={pad.t} y2={pad.t + innerH} />
        <path className="trace" d={line} />
        {xLabels.map((p) => (
          <text key={p.yards} className="axis" x={xOf(p.yards)} y={h - 26} textAnchor="middle">
            {distUnit === "m" ? Math.round(displayDist(p.yards, "m")) : p.label}
          </text>
        ))}
        <text className="axis-title" x={14} y={pad.t + innerH / 2} transform={`rotate(-90 14 ${pad.t + innerH / 2})`} textAnchor="middle">
          Drop ({dropLabel(distUnit)})
        </text>
        <text className="axis-title" x={pad.l + innerW / 2} y={h - 8} textAnchor="middle">
          Distance ({distUnit})
        </text>
      </svg>
    </div>
  );
}
