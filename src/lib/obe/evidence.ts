/**
 * Two questions a PLO percentage always raises, answered from the same formulas as engine.ts:
 *
 *  - Where does this number come from? `explainPlo` splits a cumulative PLO value into the courses
 *    and assessments behind it. The parts add up exactly to the value, and the pulls add up exactly
 *    to its distance from the target.
 *  - What would it take to reach the target? `ploOutlook` treats the score on work nobody has been
 *    graded on yet as one unknown x. The cumulative value is then a straight line in x, so the
 *    score needed has an exact answer instead of a guess.
 *
 * Pure functions: no database access.
 */
import { scorePercentage } from "./engine";

export interface EvidenceAssessment {
  id: string;
  title: string;
  maxPoints: number;
  score: number | null;
  gradeWeight: number;
  /** Still to come: a running class where most students have no grade for it yet (see isUpcoming). */
  upcoming: boolean;
  plos: { number: number; weight: number }[];
}

export interface EvidenceCourse {
  offeringId: string;
  code: string;
  title: string;
  sks: number;
  semester: number;
  period: string;
  assessments: EvidenceAssessment[];
}

/**
 * An assessment in a running class counts as still to come until at least half of the class has a
 * grade for it. After that a blank is missing work: classmates were graded and this student wasn't.
 */
export function isUpcoming(running: boolean, gradedStudents: number, enrolled: number): boolean {
  return running && gradedStudents * 2 < enrolled;
}

/** One assessment's effective weight on a PLO: share of the course grade × PLO weight (formula 2). */
function effectiveWeight(course: EvidenceCourse, a: EvidenceAssessment, plo: number): number {
  const useShares = course.assessments.some((x) => x.gradeWeight > 0);
  const share = useShares ? Math.max(0, a.gradeWeight) : 1;
  return share * a.plos.filter((p) => p.number === plo).reduce((s, p) => s + p.weight, 0);
}

export interface AssessmentPart {
  id: string;
  title: string;
  score: number;
  maxPoints: number;
  pct: number;
  /** Share of the cumulative PLO value decided by this assessment; every part together is 1. */
  weight: number;
  /** Points it moves the value away from the target: weight × (pct − target). */
  pull: number;
}

export interface CoursePart {
  offeringId: string;
  code: string;
  title: string;
  semester: number;
  period: string;
  sks: number;
  /** Course-level attainment PLO_c,k. */
  value: number;
  weight: number;
  pull: number;
  assessments: AssessmentPart[];
  /** Work mapped to this PLO that has no score for this student although classmates have one. It is not counted. */
  missing: string[];
}

export interface PloExplanation {
  value: number;
  totalSks: number;
  /** Largest effect first, in either direction. */
  courses: CoursePart[];
}

/** Splits one cumulative PLO value into its courses and assessments; null when there is no evidence. */
export function explainPlo(courses: EvidenceCourse[], plo: number, target: number): PloExplanation | null {
  const counted = courses.flatMap((course) => {
    if (!(course.sks > 0)) return [];
    const mapped = course.assessments.map((a) => ({ a, eff: effectiveWeight(course, a, plo) })).filter((x) => x.eff > 0);
    const graded = mapped.filter((x) => x.a.score !== null);
    const total = graded.reduce((s, x) => s + x.eff, 0);
    return total > 0 ? [{ course, mapped, graded, total }] : [];
  });
  const totalSks = counted.reduce((s, c) => s + c.course.sks, 0);
  if (!(totalSks > 0)) return null;

  const parts = counted.map(({ course, mapped, graded, total }): CoursePart => {
    const courseWeight = course.sks / totalSks;
    const assessments = graded.map(({ a, eff }): AssessmentPart => {
      const pct = scorePercentage(a.score!, a.maxPoints);
      const weight = (eff / total) * courseWeight;
      return { id: a.id, title: a.title, score: a.score!, maxPoints: a.maxPoints, pct, weight, pull: weight * (pct - target) };
    });
    const value = assessments.reduce((s, a) => s + a.pct * a.weight, 0) / courseWeight;
    return {
      offeringId: course.offeringId,
      code: course.code,
      title: course.title,
      semester: course.semester,
      period: course.period,
      sks: course.sks,
      value,
      weight: courseWeight,
      pull: courseWeight * (value - target),
      assessments,
      missing: mapped.filter((x) => x.a.score === null && !x.a.upcoming).map((x) => x.a.title),
    };
  });
  parts.sort((a, b) => Math.abs(b.pull) - Math.abs(a.pull));
  return { value: parts.reduce((s, p) => s + p.value * p.weight, 0), totalSks, courses: parts };
}

/** The part of a course that is already graded and the part still to come, for one PLO. */
export interface OpenCourse {
  sks: number;
  /** Σ effective weight × score % over graded assessments. */
  gradedSum: number;
  gradedWeight: number;
  upcomingWeight: number;
}

/**
 * Cumulative PLO value as a function of the average score x (0–100) on the remaining work:
 * value(x) = base + slope × x.
 */
export interface Outlook {
  base: number;
  slope: number;
}

/**
 * @param closed Σ(value × SKS) and Σ SKS over the courses with nothing left to assess for this PLO
 * @returns null when no remaining work is mapped to the PLO
 */
export function outlookLine(closed: { sum: number; sks: number }, open: OpenCourse[]): Outlook | null {
  const live = open.filter((c) => c.sks > 0 && c.upcomingWeight > 0);
  if (!live.length) return null;
  let sum = closed.sum;
  let sks = closed.sks;
  let slope = 0;
  for (const c of live) {
    const weight = c.gradedWeight + c.upcomingWeight;
    sum += (c.gradedSum / weight) * c.sks;
    slope += (c.upcomingWeight / weight) * c.sks;
    sks += c.sks;
  }
  return { base: sum / sks, slope: slope / sks };
}

export interface PloOutlook extends Outlook {
  /** What is still to be assessed for the PLO. */
  upcoming: { code: string; titles: string[] }[];
}

/**
 * Reads the closed and open parts of a student's courses for one PLO and builds its outlook line.
 * @param before Σ(value × SKS) and Σ SKS of further courses that are finished, when `courses` leaves them out
 */
export function ploOutlook(courses: EvidenceCourse[], plo: number, before = { sum: 0, sks: 0 }): PloOutlook | null {
  const closed = { ...before };
  const open: OpenCourse[] = [];
  const upcoming: PloOutlook["upcoming"] = [];
  for (const course of courses) {
    if (!(course.sks > 0)) continue;
    const part: OpenCourse = { sks: course.sks, gradedSum: 0, gradedWeight: 0, upcomingWeight: 0 };
    const titles: string[] = [];
    for (const a of course.assessments) {
      const eff = effectiveWeight(course, a, plo);
      if (!(eff > 0)) continue;
      if (a.score !== null) {
        part.gradedSum += eff * scorePercentage(a.score, a.maxPoints);
        part.gradedWeight += eff;
      } else if (a.upcoming) {
        part.upcomingWeight += eff;
        titles.push(a.title);
      }
    }
    if (part.upcomingWeight > 0) {
      open.push(part);
      upcoming.push({ code: course.code, titles });
    } else if (part.gradedWeight > 0) {
      closed.sum += (part.gradedSum / part.gradedWeight) * course.sks;
      closed.sks += course.sks;
    }
  }
  const line = outlookLine(closed, open);
  return line && { ...line, upcoming };
}

export const outlookAt = (o: Outlook, score: number): number => o.base + o.slope * score;

/**
 * Average score needed on the remaining work to reach the target, rounded up to 0.1 so that scoring
 * exactly that much is enough. 0 means the target is safe whatever happens; null means that even
 * 100% on everything left is not enough.
 */
export function neededScore(o: Outlook, target: number): number | null {
  const x = (target - o.base) / o.slope;
  if (x <= 0) return 0;
  if (x > 100 + 1e-5) return null;
  return Math.min(100, Math.ceil(x * 10 - 1e-4) / 10);
}
