import { describe, expect, it } from "vitest";
import { coursePloAttainment, cumulativePloAttainment } from "@/lib/obe/engine";
import { explainPlo, isUpcoming, neededScore, outlookAt, ploOutlook, type EvidenceCourse } from "@/lib/obe/evidence";

let nextId = 0;
type Row = [title: string, share: number, score: number | null, plos: [number, number][], upcoming?: boolean];
function course(code: string, sks: number, rows: Row[]): EvidenceCourse {
  return {
    offeringId: code,
    code,
    title: code,
    sks,
    semester: 1,
    period: "",
    assessments: rows.map(([title, gradeWeight, score, plos, upcoming = false]) => ({
      id: `a${nextId++}`,
      title,
      maxPoints: 50,
      score: score === null ? null : score / 2,
      gradeWeight,
      upcoming,
      plos: plos.map(([number, weight]) => ({ number, weight })),
    })),
  };
}

/** The value the rest of the app shows, computed by the engine. */
function engineValue(courses: EvidenceCourse[], plo: number, fillUpcoming?: number) {
  const entries = courses.flatMap((c) => {
    const scores = Object.fromEntries(
      c.assessments.map((a) => [a.id, a.score ?? (a.upcoming && fillUpcoming !== undefined ? (fillUpcoming / 100) * a.maxPoints : undefined)]),
    );
    const inputs = c.assessments.map((a) => ({ ...a, ploWeights: a.plos.map((p) => ({ plo: p.number, weight: p.weight })) }));
    return [...coursePloAttainment(inputs, scores)].map(([p, value]) => ({ plo: p, value, sks: c.sks }));
  });
  return cumulativePloAttainment(entries).get(plo) ?? null;
}

const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
function randomCourses(seed: number): EvidenceCourse[] {
  const r = random(seed);
  return Array.from({ length: 2 + Math.floor(r() * 5) }, (_, i) =>
    course(
      `C${i}`,
      1 + Math.floor(r() * 4),
      Array.from({ length: 1 + Math.floor(r() * 5) }, (_, j): Row => {
        const split = Math.round(r() * 100);
        const state = r();
        return [`A${j}`, r() < 0.15 ? 0 : Math.round(r() * 40), state < 0.6 ? Math.round(r() * 100) : null, [[1, split], [2, 100 - split]], state > 0.75];
      }),
    ),
  );
}
const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);

describe("explainPlo", () => {
  const courses = [
    course("CP", 4, [["Quiz", 10, 80, [[1, 100]]], ["Exam", 30, 60, [[1, 50], [6, 50]]]]),
    course("DSA", 2, [["Exam", 100, 90, [[1, 100]]], ["Lab", 0, 10, [[1, 100]]]]),
  ];

  it("splits a value into weights that total 1 and pulls that total the gap to the target", () => {
    const e = explainPlo(courses, 1, 70)!;
    // CP: effective weights 10 and 15 → 68; cumulative (68×4 + 90×2) / 6.
    expect(e.value).toBeCloseTo((68 * 4 + 90 * 2) / 6, 10);
    expect(e.courses.map((c) => c.code)).toEqual(["DSA", "CP"]);
    expect(e.courses[1].value).toBeCloseTo(68, 10);
    expect(e.courses[1].assessments.map((a) => a.weight)).toEqual([expect.closeTo((0.4 * 4) / 6, 10), expect.closeTo((0.6 * 4) / 6, 10)]);
  });

  it("leaves out an assessment without a share once the course has shares, like the engine", () => {
    expect(explainPlo(courses, 1, 70)!.courses[0].assessments.map((a) => a.title)).toEqual(["Exam"]);
  });

  it("names work the student has no score for, but not work still to come", () => {
    const e = explainPlo([course("X", 3, [["Quiz", 10, 80, [[1, 100]]], ["Lab", 10, null, [[1, 100]]], ["Final", 80, null, [[1, 100]], true]])], 1, 70)!;
    expect(e.courses[0].missing).toEqual(["Lab"]);
    expect(e.value).toBeCloseTo(80, 10);
  });

  it("returns null without evidence", () => {
    expect(explainPlo(courses, 9, 70)).toBeNull();
    expect(explainPlo([], 1, 70)).toBeNull();
  });

  it("always agrees with the engine (200 random transcripts)", () => {
    for (const seed of SEEDS) {
      const cs = randomCourses(seed);
      for (const plo of [1, 2]) {
        const expected = engineValue(cs, plo);
        const e = explainPlo(cs, plo, 70);
        if (expected === null) {
          expect(e).toBeNull();
          continue;
        }
        expect(e!.value).toBeCloseTo(expected, 8);
        const parts = e!.courses.flatMap((c) => c.assessments);
        expect(parts.reduce((s, a) => s + a.weight, 0)).toBeCloseTo(1, 8);
        expect(parts.reduce((s, a) => s + a.pull, 0)).toBeCloseTo(expected - 70, 8);
        expect(e!.courses.reduce((s, c) => s + c.pull, 0)).toBeCloseTo(expected - 70, 8);
      }
    }
  });
});

describe("ploOutlook", () => {
  it("solves for the score needed on the remaining work", () => {
    // Half of the only course is graded at 60%: the other half has to average 80%.
    const o = ploOutlook([course("X", 3, [["UTS", 50, 60, [[1, 100]]], ["UAS", 50, null, [[1, 100]], true]])], 1)!;
    expect(neededScore(o, 70)).toBe(80);
    expect(o.upcoming).toEqual([{ code: "X", titles: ["UAS"] }]);
  });

  it("counts a course's SKS once its first PLO evidence arrives", () => {
    const o = ploOutlook([course("OLD", 3, [["Exam", 100, 60, [[1, 100]]]]), course("NEW", 1, [["Project", 100, null, [[1, 100]], true]])], 1)!;
    expect(outlookAt(o, 100)).toBeCloseTo((60 * 3 + 100) / 4, 10);
    expect(neededScore(o, 70)).toBe(100);
    expect(neededScore(o, 70.1)).toBeNull();
  });

  it("says when the target is already safe", () => {
    const o = ploOutlook([course("X", 3, [["UTS", 90, 100, [[1, 100]]], ["Quiz", 10, null, [[1, 100]], true]])], 1)!;
    expect(neededScore(o, 70)).toBe(0);
  });

  it("has no outlook when nothing is left to assess for the PLO", () => {
    expect(ploOutlook([course("X", 3, [["UTS", 50, 60, [[1, 100]]], ["Lab", 50, null, [[1, 100]]]])], 1)).toBeNull();
    expect(ploOutlook([course("X", 3, [["UTS", 50, 60, [[1, 100]]], ["UAS", 50, null, [[2, 100]], true]])], 1)).toBeNull();
  });

  it("takes finished courses as a total instead of course by course", () => {
    const old = course("OLD", 3, [["Exam", 100, 60, [[1, 100]]]]);
    const running = course("X", 4, [["UTS", 50, 65, [[1, 100]]], ["UAS", 50, null, [[1, 100]], true]]);
    const whole = ploOutlook([old, running], 1)!;
    const split = ploOutlook([running], 1, { sum: 60 * 3, sks: 3 })!;
    expect(split.base).toBeCloseTo(whole.base, 10);
    expect(split.slope).toBeCloseTo(whole.slope, 10);
  });

  it("treats an assessment as still to come until half of a running class is graded", () => {
    expect(isUpcoming(true, 0, 8)).toBe(true);
    expect(isUpcoming(true, 3, 8)).toBe(true);
    expect(isUpcoming(true, 4, 8)).toBe(false);
    expect(isUpcoming(false, 0, 8)).toBe(false);
  });

  it("predicts exactly what the engine gives once the remaining work is graded (200 random transcripts)", () => {
    let solved = 0;
    for (const seed of SEEDS) {
      const cs = randomCourses(seed);
      const o = ploOutlook(cs, 1);
      if (!o) continue;
      for (const x of [0, 37, 100]) expect(outlookAt(o, x)).toBeCloseTo(engineValue(cs, 1, x)!, 8);
      const need = neededScore(o, 70);
      if (need === null) expect(engineValue(cs, 1, 100)!).toBeLessThan(70);
      else {
        solved++;
        expect(engineValue(cs, 1, need)!).toBeGreaterThanOrEqual(70 - 1e-4);
        if (need > 0.1) expect(engineValue(cs, 1, need - 0.1)!).toBeLessThan(70);
      }
    }
    expect(solved).toBeGreaterThan(50);
  });
});
