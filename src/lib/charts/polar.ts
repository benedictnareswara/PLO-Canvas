// Geometry of the PLO spider chart. Pure functions, so the "no evidence" rule is unit-tested.

export interface Point {
  x: number;
  y: number;
}

/** Position of a value (0–100) on axis `i` of `n`. Axis 0 points up; the rest follow clockwise. */
export function axisPoint(i: number, n: number, value: number, radius: number): Point {
  const angle = (i / n) * 2 * Math.PI - Math.PI / 2;
  const r = (Math.max(0, Math.min(100, value)) / 100) * radius;
  return { x: r * Math.cos(angle), y: r * Math.sin(angle) };
}

/**
 * Pairs of neighbouring axes that both have a value: the only places where an edge may be drawn.
 * An axis without evidence leaves a gap. Drawing it at the centre instead would show a missing
 * value as 0%, the worst possible result.
 */
export function connectedPairs(values: (number | null)[]): [number, number][] {
  const n = values.length;
  if (n < 2) return [];
  const pairs: [number, number][] = [];
  // Two axes share a single edge; from three on, the last axis also connects back to the first.
  for (let i = 0; i < (n === 2 ? 1 : n); i++) {
    const j = (i + 1) % n;
    if (values[i] !== null && values[j] !== null) pairs.push([i, j]);
  }
  return pairs;
}

const fmt = (p: Point) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`;

/** SVG path of a series' outline: one segment per connected pair. */
export function outlinePath(values: (number | null)[], radius: number): string {
  const at = (i: number) => axisPoint(i, values.length, values[i]!, radius);
  let last = -1;
  return connectedPairs(values)
    .map(([i, j]) => {
      const d = i === last ? `L${fmt(at(j))}` : `M${fmt(at(i))}L${fmt(at(j))}`;
      last = j;
      return d;
    })
    .join("");
}

/** SVG path of a series' tint: a wedge from the centre per connected pair. */
export function areaPath(values: (number | null)[], radius: number): string {
  const at = (i: number) => axisPoint(i, values.length, values[i]!, radius);
  return connectedPairs(values)
    .map(([i, j]) => `M0,0L${fmt(at(i))}L${fmt(at(j))}Z`)
    .join("");
}

/** Closed polygon at one value on every axis (grid rings and the target line). */
export function ringPath(n: number, value: number, radius: number): string {
  return `${Array.from({ length: n }, (_, i) => `${i ? "L" : "M"}${fmt(axisPoint(i, n, value, radius))}`).join("")}Z`;
}

/**
 * Vertical step for each dot in a lane, so dots closer than `gap` don't hide each other:
 * 0 on the line, then alternately above and below it. Results follow the input order.
 */
export function laneOffsets(values: number[], gap: number): number[] {
  const STEPS = [0, -1, 1, -2, 2];
  const lastAt = STEPS.map(() => -Infinity);
  const out = values.map(() => 0);
  for (const i of values.map((_, k) => k).sort((a, b) => values[a] - values[b])) {
    let level = lastAt.findIndex((v) => values[i] - v >= gap);
    // More dots than levels: reuse the level whose last dot is furthest away.
    if (level < 0) level = lastAt.indexOf(Math.min(...lastAt));
    lastAt[level] = values[i];
    out[i] = STEPS[level];
  }
  return out;
}

/**
 * Lower end of a lane chart's scale: the 10 below the smallest value or the target, whichever is
 * lower, so differences around the target can be seen. The axis is labelled, and lanes use dots
 * rather than bars because their scale doesn't start at 0.
 */
export function laneStart(values: number[], target: number): number {
  return Math.max(0, Math.floor((Math.min(target, ...values) - 2) / 10) * 10);
}
