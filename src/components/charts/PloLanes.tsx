import { laneOffsets, laneStart } from "@/lib/charts/polar";
import { isAtRisk } from "@/lib/obe/engine";
import type { PloInfo } from "@/lib/obe/types";
import { formatPct } from "@/components/AtRiskBadge";
import { Marker } from "./Marker";
import type { MarkerShape } from "./series";

export interface LanePoint {
  key: string;
  label: string;
  value: number;
  color?: string;
  marker?: MarkerShape;
}

/**
 * One horizontal lane per PLO with a dot per cohort or per student, against the target line. It
 * shows what a radar can't: how far apart values are, and who is on which side of the target.
 * Without a colour, dots are tinted by whether they reach the target.
 */
export function PloLanes({
  plos,
  points,
  threshold,
  label,
  empty,
}: {
  plos: PloInfo[];
  points: (plo: number) => LanePoint[];
  threshold: number;
  label: string;
  empty: string;
}) {
  const rows = plos.map((p) => ({ plo: p, points: points(p.number) }));
  const start = laneStart(rows.flatMap((r) => r.points.map((x) => x.value)), threshold);
  const at = (v: number) => `${((Math.max(start, Math.min(100, v)) - start) / (100 - start)) * 100}%`;
  const ticks = Array.from({ length: (100 - start) / 10 + 1 }, (_, i) => start + i * 10).filter((v) => (100 - start <= 50 ? true : (100 - v) % 20 === 0));
  return (
    <div role="group" aria-label={label} className="text-xs">
      <ul>
        {rows.map(({ plo, points: own }) => {
          const offsets = laneOffsets(own.map((x) => x.value), (100 - start) * 0.025);
          return (
            <li key={plo.id} className="grid grid-cols-[3.25rem_minmax(0,1fr)] items-center gap-3" title={plo.description}>
              <span className={own.length ? "font-medium" : "text-muted"}>{plo.code}</span>
              <div className="relative h-8 border-l border-border">
                <span aria-hidden className="absolute inset-x-0 top-1/2 border-t border-border" />
                <span aria-hidden className="absolute inset-y-0 border-l-[1.5px] border-dashed border-(--chart-target)" style={{ left: at(threshold) }} />
                {own.length === 0 && <span className="absolute top-1/2 left-2 -translate-y-1/2 bg-surface px-1 text-muted">{empty}</span>}
                {own.map((x, i) => {
                  const text = `${x.label}: ${formatPct(x.value, threshold)}`;
                  return (
                    <span key={x.key} role="img" aria-label={text} title={text} className="absolute top-1/2 size-3.5 -translate-1/2 hover:z-10 hover:scale-125" style={{ left: at(x.value), marginTop: offsets[i] * 6 }}>
                      <svg viewBox="0 0 14 14" aria-hidden className="size-full">
                        <Marker shape={x.marker ?? "circle"} x={7} y={7} r={4.5} color={x.color ?? (isAtRisk(x.value, threshold) ? "var(--risk)" : "var(--chart-1)")} />
                      </svg>
                    </span>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
      <div aria-hidden className="mt-1 ml-[4rem] text-muted tabular">
        <div className="relative h-4">
          {ticks.map((v) => (
            <span key={v} className="absolute -translate-x-1/2 last:-translate-x-full" style={{ left: at(v) }}>
              {v}
              {v === 100 && "%"}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
