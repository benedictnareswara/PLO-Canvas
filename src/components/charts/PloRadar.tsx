"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle } from "lucide-react";
import { isAtRisk } from "@/lib/obe/engine";
import { areaPath, axisPoint, outlinePath, ringPath } from "@/lib/charts/polar";
import type { PloInfo, PloValues } from "@/lib/obe/types";
import { AtRiskBadge, formatPct } from "@/components/AtRiskBadge";
import { Table, Td, Th, cn } from "@/components/ui";
import { Marker } from "./Marker";
import { SERIES, TARGET_COLOR } from "./series";

export interface RadarSeries {
  key: string;
  label: string;
  values: PloValues;
}

const RADIUS = 150;
/** Half the drawing's width and height: the radius plus room for the axis labels. */
const HALF_W = 216;
const HALF_H = 184;
const RINGS = [20, 40, 60, 80, 100];

/**
 * PLO spider chart, drawn as plain SVG so it is in the page from the server (and in print) without
 * a chart library. Series differ by colour, dash and marker; the legend focuses one. An axis
 * without evidence leaves a gap in the shape and is greyed out: it is never drawn as 0%.
 */
export function PloRadar({
  plos,
  series,
  threshold,
  showTable = true,
  onSelect,
  className,
}: {
  plos: PloInfo[];
  series: RadarSeries[];
  threshold: number;
  showTable?: boolean;
  /** Click on an axis. Only a shortcut: offer the same action on a real button near the chart. */
  onSelect?: (plo: number) => void;
  className?: string;
}) {
  const t = useTranslations("radar");
  const [focus, setFocus] = useState<string | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const shown = series.slice(0, SERIES.length);
  const n = plos.length;
  const valuesOf = (s: RadarSeries) => plos.map((p) => s.values[p.number] ?? null);
  const measured = plos.map((p) => shown.some((s) => (s.values[p.number] ?? null) !== null));
  const missing = shown.flatMap((s) => {
    const empty = plos.filter((p) => (s.values[p.number] ?? null) === null).map((p) => p.code);
    if (!empty.length) return [];
    return [shown.length > 1 ? `${empty.join(", ")} (${s.label})` : empty.join(", ")];
  });
  const dim = (key: string) => focus !== null && focus !== key;
  const tip = hover === null ? null : axisPoint(hover, n, 100, RADIUS);

  return (
    <div className={className}>
      <div className="relative mx-auto max-w-[30rem]" onPointerLeave={() => setHover(null)}>
        <svg
          viewBox={`${-HALF_W} ${-HALF_H} ${HALF_W * 2} ${HALF_H * 2}`}
          className="block h-auto w-full"
          role="img"
          aria-label={t("chartLabel", { series: shown.map((s) => s.label).join(", ") })}
        >
          {RINGS.map((v) => (
            <path key={v} d={ringPath(n, v, RADIUS)} fill="none" stroke="var(--chart-grid)" strokeWidth={1} />
          ))}
          {plos.map((p, i) => {
            const end = axisPoint(i, n, 100, RADIUS);
            const label = axisPoint(i, n, 100, RADIUS + 13);
            const side = Math.abs(label.x) < 12 ? "middle" : label.x > 0 ? "start" : "end";
            return (
              <g key={p.id}>
                <line x1={0} y1={0} x2={end.x} y2={end.y} stroke={hover === i ? "var(--chart-tick)" : "var(--chart-grid)"} strokeDasharray={measured[i] ? undefined : "2 5"} />
                <text
                  x={label.x}
                  y={label.y}
                  textAnchor={side}
                  dominantBaseline={side === "middle" ? (label.y < 0 ? "auto" : "hanging") : "central"}
                  fill={measured[i] ? "var(--chart-axis)" : "var(--chart-tick)"}
                  fontSize={12}
                  fontWeight={measured[i] ? 600 : 400}
                >
                  {p.code}
                </text>
              </g>
            );
          })}
          <path d={ringPath(n, threshold, RADIUS)} fill="none" stroke={TARGET_COLOR} strokeWidth={1.5} strokeDasharray="6 4" />
          {shown.map((s, i) => {
            const style = SERIES[i];
            const values = valuesOf(s);
            return (
              <g key={s.key} opacity={dim(s.key) ? 0.2 : 1}>
                <path d={areaPath(values, RADIUS)} fill={style.color} fillOpacity={shown.length > 1 ? 0.05 : 0.14} />
                <path d={outlinePath(values, RADIUS)} fill="none" stroke={style.color} strokeWidth={focus === s.key ? 2.75 : 2} strokeDasharray={style.dash} strokeLinejoin="round" />
              </g>
            );
          })}
          {/* The scale sits beside the first axis, above the lines, on a halo of the card colour. */}
          {[40, 80].map((v) => (
            <text key={v} x={5} y={-(v / 100) * RADIUS - 3} fontSize={10} fill="var(--chart-tick)" stroke="var(--surface)" strokeWidth={3} paintOrder="stroke">
              {v}%
            </text>
          ))}
          {shown.map((s, i) => (
            <g key={s.key} opacity={dim(s.key) ? 0.2 : 1}>
              {valuesOf(s).map((v, j) => {
                if (v === null) return null;
                const at = axisPoint(j, n, v, RADIUS);
                const risk = shown.length === 1 && isAtRisk(v, threshold);
                return <Marker key={j} shape={SERIES[i].marker} x={at.x} y={at.y} r={hover === j || risk ? 5 : 4} color={risk ? "var(--risk)" : SERIES[i].color} />;
              })}
            </g>
          ))}
          {/* One invisible wedge per axis takes the pointer, so nobody has to hit a 4px dot. */}
          {plos.map((p, i) => {
            const a = axisPoint(i - 0.5, n, 100, RADIUS + 45);
            const b = axisPoint(i + 0.5, n, 100, RADIUS + 45);
            return (
              <path
                key={p.id}
                d={`M0,0L${a.x},${a.y}L${b.x},${b.y}Z`}
                fill="transparent"
                className={cn(onSelect && measured[i] && "cursor-pointer")}
                onPointerEnter={() => setHover(i)}
                onPointerDown={() => setHover(i)}
                onClick={onSelect && measured[i] ? () => onSelect(p.number) : undefined}
              />
            );
          })}
        </svg>
        {hover !== null && tip && plos[hover] && (
          <div
            className="no-print pointer-events-none absolute z-10 w-60 max-w-[80%] rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-e3"
            // On the far side of the centre from the axis, so the card never covers the point it describes.
            style={{ [tip.x > 0 ? "left" : "right"]: 0, [tip.y > 0 ? "top" : "bottom"]: 0 }}
          >
            <div className="font-semibold">
              {plos[hover].code} · {plos[hover].shortLabel}
            </div>
            <div className="mt-1.5 space-y-1">
              {shown.map((s, i) => {
                const v = s.values[plos[hover].number] ?? null;
                return (
                  <div key={s.key} className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <svg width="10" height="10" aria-hidden className="shrink-0">
                        <Marker shape={SERIES[i].marker} x={5} y={5} r={4} color={SERIES[i].color} />
                      </svg>
                      <span className="truncate">{s.label}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 font-medium tabular">
                      {v === null ? <span className="font-normal text-muted">{t("noEvidence")}</span> : formatPct(v, threshold)}
                      {isAtRisk(v, threshold) && <AlertTriangle className="size-3.5 text-risk" aria-label={t("atRisk")} />}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <ul className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs" aria-label={t("legend")}>
        {shown.map((s, i) => {
          const style = SERIES[i];
          return (
            <li key={s.key}>
              <button
                type="button"
                aria-pressed={focus === s.key}
                onClick={() => setFocus((f) => (f === s.key ? null : s.key))}
                className={cn(
                  "flex items-center gap-1.5 rounded px-1.5 py-1 text-foreground enabled:hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand",
                  dim(s.key) && "opacity-50",
                )}
                title={shown.length > 1 ? t("focusHint") : undefined}
                disabled={shown.length < 2}
              >
                <svg width="26" height="10" aria-hidden>
                  <line x1="1" y1="5" x2="25" y2="5" stroke={style.color} strokeWidth="2" strokeDasharray={style.dash} />
                  <Marker shape={style.marker} x={13} y={5} r={3.5} color={style.color} />
                </svg>
                {s.label}
              </button>
            </li>
          );
        })}
        <li className="flex items-center gap-1.5 px-1.5 text-muted">
          <svg width="26" height="10" aria-hidden>
            <line x1="1" y1="5" x2="25" y2="5" stroke={TARGET_COLOR} strokeWidth="1.5" strokeDasharray="6 4" />
          </svg>
          {t("targetLine", { value: threshold })}
        </li>
      </ul>

      {missing.length > 0 && <p className="mx-auto mt-1 max-w-prose text-center text-xs text-muted">{t("missing", { list: missing.join("; ") })}</p>}
      {showTable && <PloValuesTable plos={plos} series={shown} threshold={threshold} />}
    </div>
  );
}

/** Accessible table view of the same numbers shown on the radar. */
export function PloValuesTable({ plos, series, threshold }: { plos: PloInfo[]; series: RadarSeries[]; threshold: number }) {
  const t = useTranslations("radar");
  return (
    <details className="mt-3 rounded-lg border border-border">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-muted hover:text-foreground">{t("showTable")}</summary>
      <Table label={t("tableLabel")}>
        <thead>
          <tr>
            <Th>PLO</Th>
            {series.map((s) => (
              <Th key={s.key} className="text-right">
                {s.label}
              </Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {plos.map((p) => (
            <tr key={p.id}>
              <Td title={p.description}>
                <span className="font-medium">{p.code}</span> <span className="text-muted">{p.shortLabel}</span>
              </Td>
              {series.map((s) => (
                <Td key={s.key} className="text-right">
                  <AtRiskBadge value={s.values[p.number] ?? null} threshold={threshold} />
                </Td>
              ))}
            </tr>
          ))}
        </tbody>
      </Table>
    </details>
  );
}
