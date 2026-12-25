// The made-up student drawn on the sign-in page: labels from the CS 2024 curriculum, invented scores.
import cs2024 from "../../../scripts/data/cs2024.json";
import { DEFAULT_THRESHOLD } from "@/lib/obe/engine";
import { explainPlo, type EvidenceCourse } from "@/lib/obe/evidence";
import type { PloInfo, PloValues } from "@/lib/obe/types";

export const EXAMPLE_PLOS: PloInfo[] = cs2024.plos.map((p) => ({ id: String(p.number), code: `PLO ${p.number}`, ...p }));

/** The outcome the example sentence is about. */
export const EXAMPLE_PLO = 3;

const plos = [{ number: EXAMPLE_PLO, weight: 100 }];
const exam = (id: string, title: string, gradeWeight: number, score: number | null) => ({ id, title, gradeWeight, score, maxPoints: 100, upcoming: score === null, plos });

/** One finished course and one half graded: enough for a real "what do I still need" answer. */
export const EXAMPLE_COURSES: EvidenceCourse[] = [
  { offeringId: "1", code: "COMP2316", title: "", sks: 3, semester: 4, period: "", assessments: [exam("a", "Project", 100, 66)] },
  { offeringId: "2", code: "COMP3311", title: "", sks: 3, semester: 5, period: "", assessments: [exam("b", "UTS", 40, 61), exam("c", "UAS", 60, null)] },
];

/** Two outcomes have no evidence yet, as for most students partway through the program. */
export const EXAMPLE_VALUES: PloValues = {
  1: 82.4,
  2: 77.1,
  [EXAMPLE_PLO]: explainPlo(EXAMPLE_COURSES, EXAMPLE_PLO, DEFAULT_THRESHOLD)!.value,
  4: 74.8,
  5: null,
  6: 71.9,
  7: 88.2,
  8: null,
  9: 91.5,
  10: 84,
};
