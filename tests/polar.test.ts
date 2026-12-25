import { describe, expect, it } from "vitest";
import { areaPath, axisPoint, connectedPairs, laneOffsets, laneStart, outlinePath, ringPath } from "@/lib/charts/polar";

describe("spider chart geometry", () => {
  it("puts the first axis on top and goes clockwise", () => {
    expect(axisPoint(0, 4, 100, 10)).toEqual({ x: expect.closeTo(0), y: expect.closeTo(-10) });
    expect(axisPoint(1, 4, 50, 10)).toEqual({ x: expect.closeTo(5), y: expect.closeTo(0) });
  });

  it("connects every neighbour, and the last axis to the first, when all have evidence", () => {
    expect(connectedPairs([1, 2, 3])).toEqual([[0, 1], [1, 2], [2, 0]]);
    expect(connectedPairs([1, 2])).toEqual([[0, 1]]);
  });

  it("leaves a gap at an axis without evidence instead of passing through 0%", () => {
    expect(connectedPairs([80, null, 70, 60])).toEqual([[2, 3], [3, 0]]);
    expect(outlinePath([80, null, 70, 60], 100)).not.toMatch(/[ML]-?0\.00,-?0\.00(?!\d)/);
  });

  it("draws no line for a single measured PLO", () => {
    expect(outlinePath([null, 68, null, null], 100)).toBe("");
    expect(areaPath([null, 68, null, null], 100)).toBe("");
  });

  it("keeps a real 0% as a value", () => {
    expect(connectedPairs([0, 50, 50])).toHaveLength(3);
  });

  it("closes the grid rings", () => {
    expect(ringPath(3, 100, 10)).toMatch(/^M.*L.*L.*Z$/);
  });
});

describe("lane scale", () => {
  it("moves dots that would hide each other off the line, in input order", () => {
    expect(laneOffsets([75.3, 60, 75.1, 75.2], 1)).toEqual([1, 0, 0, -1]);
    expect(laneOffsets([10, 20], 1)).toEqual([0, 0]);
    expect(laneOffsets(Array(12).fill(50), 1)).toHaveLength(12);
  });

  it("starts below the lowest value or the target, on a multiple of 10", () => {
    expect(laneStart([72, 76, 69], 70)).toBe(60);
    expect(laneStart([90], 70)).toBe(60);
    expect(laneStart([41.9, 85], 70)).toBe(30);
    expect(laneStart([1], 70)).toBe(0);
    expect(laneStart([], 70)).toBe(60);
  });
});
