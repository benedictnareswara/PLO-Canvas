/**
 * Pure OBE calculation engine (DIKTI / IABEE conventions).
 * No database access here so every formula is unit-testable.
 */

export const DEFAULT_THRESHOLD = 70;

export interface PloWeight<K extends string | number = string> {
  plo: K;
  weight: number;
}

export interface AssessmentInput<K extends string | number = string> {
  id: string;
  maxPoints: number;
  gradeWeight?: number;
  ploWeights: PloWeight<K>[];
}

/** (1) Score Percentage = score / maxPoints × 100, clamped to [0, 100]. */
export function scorePercentage(score: number, maxPoints: number): number {
  if (!(maxPoints > 0) || !Number.isFinite(score)) return 0;
  return Math.min(100, Math.max(0, (score / maxPoints) * 100));
}

/**
 * Weight of one assessment's PLO mapping: effective weight = share of course grade × PLO weight
 * (proposal §1.3, step 2). The share (`gradeWeight`) only takes part when the course has shares
 * configured at all; if no assessment has a share, every assessment counts with share 1, so
 * courses that only use PLO weights keep working.
 */
function shareOf<K extends string | number>(a: AssessmentInput<K>, useShares: boolean): number {
  return useShares ? Math.max(0, a.gradeWeight ?? 0) : 1;
}

function sharesConfigured<K extends string | number>(assessments: AssessmentInput<K>[]): boolean {
  return assessments.some((a) => (a.gradeWeight ?? 0) > 0);
}

/**
 * (2) Course-level PLO attainment for one student (proposal §1.3, steps 2 and 3):
 *   effective weight_a,k = share_a × PLO weight_a,k
 *   PLO_c,k = Σ_a (effective weight_a,k × ScorePct_a) / Σ_a effective weight_a,k
 *
 * Only *graded* assessments take part, in both the numerator and the denominator, so an
 * in-progress course is judged on what has been assessed so far and is not penalized.
 * An assessment without a share counts as 0 once any assessment in the course has a share.
 *
 * @param scores assessmentId → raw score (missing/undefined = not graded)
 * @returns PLO key → attainment (0–100); PLOs with no graded evidence are omitted
 */
export function coursePloAttainment<K extends string | number>(
  assessments: AssessmentInput<K>[],
  scores: Map<string, number | undefined> | Record<string, number | undefined>,
): Map<K, number> {
  const get = (id: string) => (scores instanceof Map ? scores.get(id) : scores[id]);
  const useShares = sharesConfigured(assessments);
  const acc = new Map<K, { sum: number; weight: number }>();
  for (const a of assessments) {
    const score = get(a.id);
    if (score === undefined || score === null || Number.isNaN(score)) continue;
    const pct = scorePercentage(score, a.maxPoints);
    const share = shareOf(a, useShares);
    for (const { plo, weight } of a.ploWeights) {
      const eff = share * weight;
      if (!(eff > 0)) continue;
      const cur = acc.get(plo) ?? { sum: 0, weight: 0 };
      cur.sum += pct * eff;
      cur.weight += eff;
      acc.set(plo, cur);
    }
  }
  const out = new Map<K, number>();
  for (const [plo, { sum, weight }] of acc) {
    if (weight > 0) out.set(plo, sum / weight);
  }
  return out;
}

/**
 * Effective weight of each assessment per PLO, scaled so that Σ_a w_a,k = 100 for every PLO k
 * (share × PLO weight, then normalized). This is what the Assessments tab shows lecturers.
 */
export function effectivePloWeights<K extends string | number>(
  assessments: AssessmentInput<K>[],
): Map<K, Map<string, number>> {
  const useShares = sharesConfigured(assessments);
  const raw = (a: AssessmentInput<K>, weight: number) => shareOf(a, useShares) * weight;
  const totals = new Map<K, number>();
  for (const a of assessments)
    for (const { plo, weight } of a.ploWeights) {
      const eff = raw(a, weight);
      if (eff > 0) totals.set(plo, (totals.get(plo) ?? 0) + eff);
    }

  const out = new Map<K, Map<string, number>>();
  for (const a of assessments) {
    for (const { plo, weight } of a.ploWeights) {
      const eff = raw(a, weight);
      const total = totals.get(plo);
      if (!(eff > 0) || !total) continue;
      if (!out.has(plo)) out.set(plo, new Map());
      out.get(plo)!.set(a.id, (eff / total) * 100);
    }
  }
  return out;
}

/** Overall course grade (%) = Σ ScorePct × gradeWeight / Σ gradeWeight over graded assessments. */
export function courseGrade(
  assessments: AssessmentInput<string | number>[],
  scores: Map<string, number | undefined> | Record<string, number | undefined>,
): number | null {
  const get = (id: string) => (scores instanceof Map ? scores.get(id) : scores[id]);
  const graded = assessments.filter((a) => {
    const s = get(a.id);
    return s !== undefined && s !== null && !Number.isNaN(s);
  });
  if (graded.length === 0) return null;
  const totalWeight = graded.reduce((s, a) => s + (a.gradeWeight ?? 0), 0);
  // Fall back to an unweighted mean when no grade weights are configured.
  if (totalWeight <= 0) {
    return graded.reduce((s, a) => s + scorePercentage(get(a.id)!, a.maxPoints), 0) / graded.length;
  }
  return (
    graded.reduce((s, a) => s + scorePercentage(get(a.id)!, a.maxPoints) * (a.gradeWeight ?? 0), 0) /
    totalWeight
  );
}

/**
 * Share of the course grade already assessed (0–100): Σ gradeWeight of graded assessments ÷
 * Σ gradeWeight of all assessments. Without shares, graded count ÷ assessment count. A course
 * grade with less than 100% assessed is a grade "so far", not a final one.
 */
export function assessedShare(
  assessments: AssessmentInput<string | number>[],
  scores: Map<string, number | undefined> | Record<string, number | undefined>,
): number {
  if (!assessments.length) return 0;
  const get = (id: string) => (scores instanceof Map ? scores.get(id) : scores[id]);
  const isGraded = (a: AssessmentInput<string | number>) => {
    const s = get(a.id);
    return s !== undefined && s !== null && !Number.isNaN(s);
  };
  const total = assessments.reduce((s, a) => s + (a.gradeWeight ?? 0), 0);
  if (total <= 0) return (assessments.filter(isGraded).length / assessments.length) * 100;
  return (assessments.filter(isGraded).reduce((s, a) => s + (a.gradeWeight ?? 0), 0) / total) * 100;
}

/** A course is complete for grading once (almost) its whole grade is assessed. */
export const isFullyAssessed = (share: number) => share >= 99.95;

export type LetterScale = { letter: string; min: number }[];

/**
 * The American University of Indonesia's default letter scale (minimum percentage for each letter). Each curriculum
 * stores its own copy in `gradeScale`, which the admin can edit; this is used when none is set.
 */
export const DEFAULT_GRADE_SCALE = "A 90, B 80, C 70, D 60, F 0";

/**
 * Parses a scale written as "A 90, B 80, C 70, D 60, F 0" (a letter and its minimum %, comma or
 * newline separated; "A=90" and "A: 90" also work). Returns null when it is not a usable scale:
 * every letter once, minimums 0–100 strictly decreasing, and the last one 0 so every grade gets a letter.
 */
export function parseGradeScale(text: string): LetterScale | null {
  const parts = text.split(/[,\n;]+/).map((p) => p.trim()).filter(Boolean);
  if (!parts.length || parts.length > 20) return null;
  const scale: LetterScale = [];
  for (const part of parts) {
    const m = /^([A-Za-z][A-Za-z+-]{0,2})\s*[:=]?\s*(\d+(?:\.\d+)?)\s*%?$/.exec(part);
    if (!m) return null;
    scale.push({ letter: m[1].toUpperCase(), min: Number(m[2]) });
  }
  if (new Set(scale.map((s) => s.letter)).size !== scale.length) return null;
  for (let i = 0; i < scale.length; i++) {
    if (scale[i].min < 0 || scale[i].min > 100) return null;
    if (i > 0 && scale[i].min >= scale[i - 1].min) return null;
  }
  if (scale[scale.length - 1].min !== 0) return null;
  return scale;
}

export const LETTER_SCALE: LetterScale = parseGradeScale(DEFAULT_GRADE_SCALE)!;

/** The curriculum's scale, or the default when it is unset or unreadable. */
export function resolveGradeScale(text: string | null | undefined): LetterScale {
  return (text && parseGradeScale(text)) || LETTER_SCALE;
}

export function letterGrade(pct: number | null, scale: LetterScale = LETTER_SCALE): string {
  if (pct === null || Number.isNaN(pct)) return "–";
  return scale.find((l) => pct >= l.min)?.letter ?? scale[scale.length - 1]?.letter ?? "–";
}

export interface CourseAttainmentEntry<K extends string | number = number> {
  plo: K;
  value: number;
  sks: number;
}

/**
 * (3) Multi-semester cumulative PLO attainment, SKS-weighted:
 *   Cumulative PLO_k = Σ_c (PLO_c,k × SKS_c) / Σ_c SKS_c
 * The denominator only includes courses that produced a value for PLO k.
 */
export function cumulativePloAttainment<K extends string | number>(
  entries: CourseAttainmentEntry<K>[],
): Map<K, number> {
  const acc = new Map<K, { sum: number; sks: number }>();
  for (const { plo, value, sks } of entries) {
    if (!(sks > 0) || !Number.isFinite(value)) continue;
    const cur = acc.get(plo) ?? { sum: 0, sks: 0 };
    cur.sum += value * sks;
    cur.sks += sks;
    acc.set(plo, cur);
  }
  const out = new Map<K, number>();
  for (const [plo, { sum, sks }] of acc) out.set(plo, sum / sks);
  return out;
}

export interface CohortStat {
  mean: number;
  n: number;
  min: number;
  max: number;
}

/**
 * (4) Cohort aggregate: mean of each student's cumulative PLO_k.
 * N counts only students who have evidence for PLO k.
 */
export function cohortAggregate<K extends string | number>(perStudent: Map<K, number>[]): Map<K, CohortStat> {
  const acc = new Map<K, number[]>();
  for (const m of perStudent)
    for (const [plo, v] of m) {
      if (!acc.has(plo)) acc.set(plo, []);
      acc.get(plo)!.push(v);
    }
  const out = new Map<K, CohortStat>();
  for (const [plo, vals] of acc) {
    out.set(plo, {
      mean: vals.reduce((s, v) => s + v, 0) / vals.length,
      n: vals.length,
      min: Math.min(...vals),
      max: Math.max(...vals),
    });
  }
  return out;
}

/** (5) At-risk flag: PLO_k < threshold. Missing values are not flagged (no evidence yet). */
export function isAtRisk(value: number | null | undefined, threshold = DEFAULT_THRESHOLD): boolean {
  return value !== null && value !== undefined && Number.isFinite(value) && value < threshold;
}

/**
 * A percentage as text with one decimal. Given a target, a value just below it never rounds up
 * onto it: 69.97 reads "69.9", because "70.0, at risk" would contradict itself.
 */
export function attainmentText(value: number, target?: number): string {
  const text = value.toFixed(1);
  return target !== undefined && value < target && Number(text) >= target ? (Math.floor(value * 10) / 10).toFixed(1) : text;
}

export function round1(v: number | null | undefined): number | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  return Math.round(v * 10) / 10;
}
