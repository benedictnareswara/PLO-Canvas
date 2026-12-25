import "server-only";
import { cache } from "react";
import {
  Assessment,
  Course,
  CourseAttainment,
  CourseOffering,
  Curriculum,
  Enrollment,
  Grade,
  Plo,
  User,
  Types,
} from "@/models";
import { DEFAULT_THRESHOLD, assessedShare, isFullyAssessed, courseGrade, cumulativePloAttainment, letterGrade, resolveGradeScale, scorePercentage, type LetterScale } from "./engine";
import { NEWEST_PERIOD_FIRST, newestPeriodFirst, offeringPeriodLabel, periodIndex, semesterForStudent } from "./semesters";
import { isUpcoming, ploOutlook, type EvidenceCourse } from "./evidence";
import type { AttainmentRow, AttainmentSum, OutlookEntry, PackedSums, PloInfo, PloValues, StudentSummary } from "./types";
import { packSums } from "./aggregate";

const oid = (id: string) => new Types.ObjectId(id);

export async function getCurriculumForDepartment(departmentId: string | null) {
  const filter = departmentId ? { department: oid(departmentId), isActive: true } : { isActive: true };
  return (await Curriculum.findOne(filter).sort({ year: -1 }).lean()) ?? (await Curriculum.findOne().lean());
}

export async function getPlos(curriculumId: string | Types.ObjectId): Promise<PloInfo[]> {
  const plos = await Plo.find({ curriculum: curriculumId }).sort({ number: 1 }).lean();
  return plos.map((p) => ({
    id: String(p._id),
    number: p.number,
    code: p.code,
    shortLabel: p.shortLabel,
    description: p.description,
  }));
}

export function mapToPloValues(m: Map<number, number>, plos: PloInfo[]): PloValues {
  return Object.fromEntries(plos.map((p) => [p.number, m.get(p.number) ?? null]));
}

export async function getAttainmentRows(studentIds: Types.ObjectId[]): Promise<AttainmentRow[]> {
  const rows = await CourseAttainment.find({ student: { $in: studentIds } }).lean();
  const courses = await Course.find({ _id: { $in: [...new Set(rows.map((r) => String(r.course)))] } })
    .select("code")
    .lean();
  const codeOf = new Map(courses.map((c) => [String(c._id), c.code]));
  return rows.map((r) => ({
    student: String(r.student),
    offering: String(r.offering),
    courseCode: codeOf.get(String(r.course)) ?? "",
    ploNumber: r.ploNumber,
    value: r.value,
    sks: r.sks,
    studentSemester: r.studentSemester,
  }));
}

/**
 * Per-student, per-semester, per-PLO sums (see AttainmentSum), aggregated in MongoDB so a
 * department page ships a few numbers per student instead of every course-level row. Uses the
 * { student, studentSemester, ploNumber } index.
 */
export async function getAttainmentSums(studentIds: Types.ObjectId[]): Promise<AttainmentSum[]> {
  if (!studentIds.length) return [];
  const groups = await CourseAttainment.aggregate<{
    _id: { student: Types.ObjectId; studentSemester: number; ploNumber: number };
    sum: number;
    sks: number;
  }>([
    // Same exclusions as cumulativePloAttainment: positive SKS and a real number (NaN equals NaN in MongoDB).
    { $match: { student: { $in: studentIds }, sks: { $gt: 0 }, value: { $type: "number", $ne: NaN } } },
    {
      $group: {
        _id: { student: "$student", studentSemester: "$studentSemester", ploNumber: "$ploNumber" },
        sum: { $sum: { $multiply: ["$value", "$sks"] } },
        sks: { $sum: "$sks" },
      },
    },
  ]);
  return groups.map((g) => ({ student: String(g._id.student), studentSemester: g._id.studentSemester, ploNumber: g._id.ploNumber, sum: g.sum, sks: g.sks }));
}

export function cumulativeFromRows(rows: AttainmentRow[]): Map<number, number> {
  return cumulativePloAttainment(rows.map((r) => ({ plo: r.ploNumber, value: r.value, sks: r.sks })));
}

function toStudentSummary(u: {
  _id: Types.ObjectId;
  name: string;
  email: string;
  studentId?: string | null;
  cohortYear?: number | null;
}): StudentSummary {
  return {
    id: String(u._id),
    name: u.name,
    email: u.email,
    studentId: u.studentId ?? null,
    cohortYear: u.cohortYear ?? null,
  };
}

/** Six decimals: far below display precision, and half the JSON of a full double. */
const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/* ------------------------------ Remaining work ----------------------------- */

/**
 * Ids of the assessments still to come in the given classes (see isUpcoming). A class is running
 * when its term is the newest one with any results, or later. That is read from the data, so it
 * needs no calendar and no "current term" setting.
 */
async function findUpcoming(offerings: { _id: Types.ObjectId; academicYear: number; term: string }[]): Promise<Set<string>> {
  const newest = await CourseAttainment.findOne().sort(NEWEST_PERIOD_FIRST).select("academicYear term").lean();
  const now = newest ? periodIndex(newest.academicYear, newest.term) : 0;
  const running = offerings.filter((o) => periodIndex(o.academicYear, o.term) >= now).map((o) => o._id);
  if (!running.length) return new Set();
  const [assessments, graded, enrolled] = await Promise.all([
    Assessment.find({ offering: { $in: running } }).select("offering").lean(),
    Grade.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { offering: { $in: running } } }, { $group: { _id: "$assessment", n: { $sum: 1 } } }]),
    Enrollment.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { offering: { $in: running } } }, { $group: { _id: "$offering", n: { $sum: 1 } } }]),
  ]);
  const nGraded = new Map(graded.map((g) => [String(g._id), g.n]));
  const nEnrolled = new Map(enrolled.map((e) => [String(e._id), e.n]));
  return new Set(
    assessments.filter((a) => isUpcoming(true, nGraded.get(String(a._id)) ?? 0, nEnrolled.get(String(a.offering)) ?? 0)).map((a) => String(a._id)),
  );
}

/**
 * Outlook line (see evidence.ts) of every student and PLO with work still to come. Finished
 * classes enter as one total per student and PLO; only classes with work left are read in detail.
 */
export async function getOutlooks(studentIds: Types.ObjectId[]): Promise<Record<string, OutlookEntry[]>> {
  const enrollments = await Enrollment.find({ student: { $in: studentIds } }).select("student offering").lean();
  const offerings = await CourseOffering.find({ _id: { $in: [...new Set(enrollments.map((e) => String(e.offering)))] } })
    .select("course academicYear term")
    .lean();
  const upcoming = await findUpcoming(offerings);
  if (!upcoming.size) return {};
  const openIds = (await Assessment.find({ _id: { $in: [...upcoming] } }).distinct("offering")) as Types.ObjectId[];
  const open = new Set(openIds.map(String));

  const [assessments, grades, courses, finished] = await Promise.all([
    Assessment.find({ offering: { $in: openIds } }).select("offering title maxPoints gradeWeight ploWeights").lean(),
    Grade.find({ offering: { $in: openIds }, student: { $in: studentIds } }).select("student assessment score").lean(),
    Course.find({ _id: { $in: offerings.filter((o) => open.has(String(o._id))).map((o) => o.course) } }).select("sks").lean(),
    CourseAttainment.aggregate<{ _id: { s: Types.ObjectId; p: number }; sum: number; sks: number }>([
      { $match: { student: { $in: studentIds }, offering: { $nin: openIds }, sks: { $gt: 0 } } },
      { $group: { _id: { s: "$student", p: "$ploNumber" }, sum: { $sum: { $multiply: ["$value", "$sks"] } }, sks: { $sum: "$sks" } } },
    ]),
  ]);
  const plos = await Plo.find({ _id: { $in: [...new Set(assessments.flatMap((a) => a.ploWeights.map((w) => String(w.plo))))] } }).select("number").lean();
  const ploNumber = new Map(plos.map((p) => [String(p._id), p.number]));
  const sksOf = new Map(courses.map((c) => [String(c._id), c.sks]));
  const courseOf = new Map(offerings.map((o) => [String(o._id), String(o.course)]));
  const scoreOf = new Map(grades.map((g) => [`${g.student}:${g.assessment}`, g.score]));
  const before = new Map(finished.map((f) => [`${f._id.s}:${f._id.p}`, { sum: f.sum, sks: f.sks }]));
  const byOffering = new Map<string, typeof assessments>();
  for (const a of assessments) byOffering.set(String(a.offering), [...(byOffering.get(String(a.offering)) ?? []), a]);

  const coursesByStudent = new Map<string, EvidenceCourse[]>();
  for (const e of enrollments) {
    const offering = String(e.offering);
    const student = String(e.student);
    if (!open.has(offering)) continue;
    const list = coursesByStudent.get(student) ?? [];
    list.push({
      offeringId: offering,
      code: "",
      title: "",
      sks: sksOf.get(courseOf.get(offering)!) ?? 0,
      semester: 0,
      period: "",
      assessments: (byOffering.get(offering) ?? []).map((a) => ({
        id: String(a._id),
        title: a.title,
        maxPoints: a.maxPoints,
        score: scoreOf.get(`${student}:${a._id}`) ?? null,
        gradeWeight: a.gradeWeight ?? 0,
        upcoming: upcoming.has(String(a._id)),
        plos: a.ploWeights.map((w) => ({ number: ploNumber.get(String(w.plo)) ?? 0, weight: w.weight })),
      })),
    });
    coursesByStudent.set(student, list);
  }

  const out: Record<string, OutlookEntry[]> = {};
  for (const [student, own] of coursesByStudent) {
    const numbers = new Set(own.flatMap((c) => c.assessments.flatMap((a) => a.plos.map((p) => p.number))));
    const entries = [...numbers].flatMap((plo): OutlookEntry[] => {
      const o = ploOutlook(own, plo, before.get(`${student}:${plo}`));
      return o ? [[plo, round6(o.base), round6(o.slope)]] : [];
    });
    if (entries.length) out[student] = entries;
  }
  return out;
}

/* ----------------------------- Student profile ---------------------------- */

export interface StudentCourseView {
  offeringId: string;
  code: string;
  title: string;
  sks: number;
  period: string;
  semester: number;
  threshold: number;
  grade: number | null;
  letter: string;
  /** Share of the course grade assessed so far (0–100); below 100 the grade is provisional. */
  assessed: number;
  assessments: {
    id: string;
    title: string;
    maxPoints: number;
    score: number | null;
    pct: number | null;
    gradeWeight: number;
    /** Still to be graded for (most of) the class; a blank that isn't upcoming is missing work. */
    upcoming: boolean;
    plos: { number: number; weight: number }[];
  }[];
  plo: PloValues;
}

export interface StudentProfileData {
  student: StudentSummary;
  curriculumName: string | null;
  plos: PloInfo[];
  threshold: number;
  rows: AttainmentRow[];
  courses: StudentCourseView[];
  /** Curriculum courses the student hasn't taken yet, by planned semester. */
  notTaken: { code: string; semester: number; plos: number[] }[];
}

/** Cached per request: generateMetadata and the page share one load. */
export const getStudentProfile = cache(async (studentId: string): Promise<StudentProfileData | null> => {
  const student = await User.findById(studentId).lean();
  if (!student) return null;
  const advisor = student.advisor ? await User.findById(student.advisor).select("name").lean() : null;
  const curriculum = student.curriculum
    ? await Curriculum.findById(student.curriculum).lean()
    : await getCurriculumForDepartment(student.department ? String(student.department) : null);
  const plos = curriculum ? await getPlos(curriculum._id) : [];
  const ploNumberById = new Map(plos.map((p) => [p.id, p.number]));
  const threshold = curriculum?.defaultThreshold ?? DEFAULT_THRESHOLD;

  const enrollments = await Enrollment.find({ student: student._id }).lean();
  const offerings = await CourseOffering.find({ _id: { $in: enrollments.map((e) => e.offering) } }).lean();
  const courses = await Course.find({ _id: { $in: offerings.map((o) => o.course) } }).lean();
  const courseById = new Map(courses.map((c) => [String(c._id), c]));
  // Each course is graded on its own curriculum's letter scale.
  const scaleByCurriculum = new Map(
    (await Curriculum.find({ _id: { $in: [...new Set(courses.map((c) => String(c.curriculum)))] } }).select("gradeScale").lean()).map(
      (c) => [String(c._id), resolveGradeScale(c.gradeScale)],
    ),
  );
  const [assessments, grades, rows, upcoming, catalogue] = await Promise.all([
    Assessment.find({ offering: { $in: offerings.map((o) => o._id) } }).sort({ createdAt: 1 }).lean(),
    Grade.find({ student: student._id }).lean(),
    getAttainmentRows([student._id]),
    findUpcoming(offerings),
    curriculum ? Course.find({ curriculum: curriculum._id, _id: { $nin: [...courseById.keys()] } }).select("code semester plos").sort({ semester: 1, code: 1 }).lean() : [],
  ]);
  const scoreOf = new Map(grades.map((g) => [String(g.assessment), g.score]));

  const courseViews: StudentCourseView[] = offerings.map((o) => {
    const course = courseById.get(String(o.course))!;
    const own = assessments.filter((a) => String(a.offering) === String(o._id));
    const inputs = own.map((a) => ({
      id: String(a._id),
      maxPoints: a.maxPoints,
      gradeWeight: a.gradeWeight ?? 0,
      ploWeights: [],
    }));
    const scores = Object.fromEntries(own.map((a) => [String(a._id), scoreOf.get(String(a._id))]));
    const grade = courseGrade(inputs, scores);
    const ploMap = new Map(
      rows.filter((r) => r.offering === String(o._id)).map((r) => [r.ploNumber, r.value] as [number, number]),
    );
    return {
      offeringId: String(o._id),
      code: course.code,
      title: course.title,
      sks: course.sks,
      period: offeringPeriodLabel(o.academicYear, o.term),
      semester: semesterForStudent(student.cohortYear, o.academicYear, o.term, course.semester),
      threshold: o.threshold ?? DEFAULT_THRESHOLD,
      grade,
      letter: letterGrade(grade, scaleByCurriculum.get(String(course.curriculum))),
      assessed: assessedShare(inputs, scores),
      assessments: own.map((a) => {
        const score = scoreOf.get(String(a._id));
        return {
          id: String(a._id),
          title: a.title,
          maxPoints: a.maxPoints,
          score: score ?? null,
          pct: score === undefined ? null : scorePercentage(score, a.maxPoints),
          gradeWeight: a.gradeWeight ?? 0,
          upcoming: upcoming.has(String(a._id)),
          plos: a.ploWeights
            .map((w) => ({ number: ploNumberById.get(String(w.plo)) ?? 0, weight: w.weight }))
            .sort((x, y) => x.number - y.number),
        };
      }),
      plo: mapToPloValues(ploMap, plos),
    };
  });
  courseViews.sort((a, b) => b.semester - a.semester || a.code.localeCompare(b.code));

  return {
    student: { ...toStudentSummary(student), advisorName: advisor?.name ?? null },
    curriculumName: curriculum?.name ?? null,
    plos,
    threshold,
    rows,
    courses: courseViews,
    notTaken: catalogue.map((c) => ({ code: c.code, semester: c.semester, plos: c.plos.map((p) => ploNumberById.get(String(p)) ?? 0) })),
  };
});

/* ------------------------------ Offering view ----------------------------- */

export interface OfferingAssessmentView {
  id: string;
  title: string;
  maxPoints: number;
  gradeWeight: number;
  canvasId: string | null;
  source: string;
  ploWeights: { plo: string; number: number; weight: number }[];
}

export interface OfferingDetail {
  id: string;
  code: string;
  title: string;
  sks: number;
  period: string;
  academicYear: number;
  term: string;
  threshold: number;
  lecturers: { id: string; name: string }[];
  coursePloNumbers: number[];
  curriculumName: string | null;
  plos: PloInfo[];
  assessments: OfferingAssessmentView[];
  students: StudentSummary[];
  grades: Record<string, Record<string, number>>;
  attainment: Record<string, PloValues>;
  courseGrades: Record<string, { pct: number | null; letter: string }>;
  /** The curriculum's letter scale, so the gradebook's live preview letters match the saved ones. */
  gradeScale: LetterScale;
}

/**
 * Everything a class page needs. Wrapped in React `cache` so generateMetadata and the page share
 * one load per request. After the offering itself, the course and every per-offering collection
 * load in parallel, each projected to the fields used here.
 */
export const getOfferingDetail = cache(async (offeringId: string): Promise<OfferingDetail | null> => {
  const offering = await CourseOffering.findById(offeringId).lean();
  if (!offering) return null;
  const [course, lecturers, assessments, enrollments, grades, attainment] = await Promise.all([
    Course.findById(offering.course).select("curriculum code title sks plos").lean(),
    User.find({ _id: { $in: offering.lecturers } }).select("name").lean(),
    Assessment.find({ offering: offering._id }).sort({ createdAt: 1 }).select("title maxPoints gradeWeight canvasId source ploWeights").lean(),
    Enrollment.find({ offering: offering._id }).select("student").lean(),
    Grade.find({ offering: offering._id }).select("student assessment score").lean(),
    CourseAttainment.find({ offering: offering._id }).select("student ploNumber value").lean(),
  ]);
  if (!course) return null;
  const [plos, curriculum, students] = await Promise.all([
    getPlos(course.curriculum),
    Curriculum.findById(course.curriculum).select("name gradeScale").lean(),
    User.find({ _id: { $in: enrollments.map((e) => e.student) } })
      .select("name email studentId cohortYear")
      .sort({ name: 1 })
      .lean(),
  ]);
  const ploNumberById = new Map(plos.map((p) => [p.id, p.number]));
  const gradeScale = resolveGradeScale(curriculum?.gradeScale);

  const gradeMatrix: Record<string, Record<string, number>> = {};
  for (const g of grades) {
    (gradeMatrix[String(g.student)] ??= {})[String(g.assessment)] = g.score;
  }

  const attainmentByStudent: Record<string, PloValues> = {};
  for (const s of students) attainmentByStudent[String(s._id)] = mapToPloValues(new Map(), plos);
  for (const r of attainment) {
    const sid = String(r.student);
    if (attainmentByStudent[sid]) attainmentByStudent[sid][r.ploNumber] = r.value;
  }

  const inputs = assessments.map((a) => ({
    id: String(a._id),
    maxPoints: a.maxPoints,
    gradeWeight: a.gradeWeight ?? 0,
    ploWeights: [],
  }));
  const courseGrades: OfferingDetail["courseGrades"] = {};
  for (const s of students) {
    const scores = gradeMatrix[String(s._id)] ?? {};
    const pct = courseGrade(inputs, scores);
    // A letter only once the whole grade is assessed; until then the percentage is a grade so far.
    courseGrades[String(s._id)] = { pct, letter: isFullyAssessed(assessedShare(inputs, scores)) ? letterGrade(pct, gradeScale) : "–" };
  }

  return {
    id: String(offering._id),
    code: course.code,
    title: course.title,
    sks: course.sks,
    period: offeringPeriodLabel(offering.academicYear, offering.term),
    academicYear: offering.academicYear,
    term: offering.term,
    threshold: offering.threshold ?? DEFAULT_THRESHOLD,
    lecturers: lecturers.map((l) => ({ id: String(l._id), name: l.name })),
    coursePloNumbers: course.plos.map((p) => ploNumberById.get(String(p)) ?? 0).filter(Boolean).sort((a, b) => a - b),
    curriculumName: curriculum?.name ?? null,
    plos,
    assessments: assessments.map((a) => ({
      id: String(a._id),
      title: a.title,
      maxPoints: a.maxPoints,
      gradeWeight: a.gradeWeight ?? 0,
      canvasId: a.canvasId ?? null,
      source: a.source ?? "manual",
      ploWeights: a.ploWeights.map((w) => ({
        plo: String(w.plo),
        number: ploNumberById.get(String(w.plo)) ?? 0,
        weight: w.weight,
      })),
    })),
    students: students.map(toStudentSummary),
    grades: gradeMatrix,
    attainment: attainmentByStudent,
    courseGrades,
    gradeScale,
  };
});

/** Class mean PLO attainment per offering, computed from the materialized rows. */
async function classMeans(offeringIds: Types.ObjectId[]): Promise<Map<string, Map<number, number>>> {
  const agg = await CourseAttainment.aggregate<{ _id: { o: Types.ObjectId; p: number }; mean: number }>([
    { $match: { offering: { $in: offeringIds } } },
    { $group: { _id: { o: "$offering", p: "$ploNumber" }, mean: { $avg: "$value" } } },
  ]);
  const out = new Map<string, Map<number, number>>();
  for (const { _id, mean } of agg) {
    const key = String(_id.o);
    if (!out.has(key)) out.set(key, new Map());
    out.get(key)!.set(_id.p, mean);
  }
  return out;
}

export interface OfferingListItem {
  id: string;
  code: string;
  title: string;
  sks: number;
  academicYear: number;
  term: string;
  period: string;
  threshold: number;
  lecturers: string[];
  studentCount: number;
  assessmentCount: number;
  plo: PloValues;
  /** PLO numbers the curriculum maps to this course. */
  coursePloNumbers: number[];
}

export async function listOfferings(filter: { lecturer?: string; departmentId?: string | null }): Promise<{
  offerings: OfferingListItem[];
  plos: PloInfo[];
}> {
  const curriculum = await getCurriculumForDepartment(filter.departmentId ?? null);
  const plos = curriculum ? await getPlos(curriculum._id) : [];
  const ploNumberById = new Map(plos.map((p) => [p.id, p.number]));
  const courseFilter = filter.departmentId
    ? { curriculum: { $in: await Curriculum.find({ department: oid(filter.departmentId) }).distinct("_id") } }
    : {};
  const courses = await Course.find(courseFilter).lean();
  const courseById = new Map(courses.map((c) => [String(c._id), c]));

  const query: Record<string, unknown> = { course: { $in: courses.map((c) => c._id) } };
  if (filter.lecturer) query.lecturers = oid(filter.lecturer);
  const offerings = await CourseOffering.find(query).sort(NEWEST_PERIOD_FIRST).lean();
  const ids = offerings.map((o) => o._id);

  const [enrollCounts, assessmentCounts, means, lecturers] = await Promise.all([
    Enrollment.aggregate<{ _id: Types.ObjectId; n: number }>([
      { $match: { offering: { $in: ids } } },
      { $group: { _id: "$offering", n: { $sum: 1 } } },
    ]),
    Assessment.aggregate<{ _id: Types.ObjectId; n: number }>([
      { $match: { offering: { $in: ids } } },
      { $group: { _id: "$offering", n: { $sum: 1 } } },
    ]),
    classMeans(ids),
    User.find({ _id: { $in: offerings.flatMap((o) => o.lecturers) } }).select("name").lean(),
  ]);
  const nEnroll = new Map(enrollCounts.map((x) => [String(x._id), x.n]));
  const nAssess = new Map(assessmentCounts.map((x) => [String(x._id), x.n]));
  const lecturerName = new Map(lecturers.map((l) => [String(l._id), l.name]));

  return {
    plos,
    offerings: offerings
      .map((o) => {
        const course = courseById.get(String(o.course))!;
        return {
          id: String(o._id),
          code: course.code,
          title: course.title,
          sks: course.sks,
          academicYear: o.academicYear,
          term: o.term,
          period: offeringPeriodLabel(o.academicYear, o.term),
          threshold: o.threshold ?? DEFAULT_THRESHOLD,
          lecturers: o.lecturers.map((l) => lecturerName.get(String(l)) ?? "—"),
          studentCount: nEnroll.get(String(o._id)) ?? 0,
          assessmentCount: nAssess.get(String(o._id)) ?? 0,
          plo: mapToPloValues(means.get(String(o._id)) ?? new Map(), plos),
          coursePloNumbers: course.plos
            .map((p) => ploNumberById.get(String(p)) ?? 0)
            .filter(Boolean)
            .sort((a, b) => a - b),
        };
      })
      .sort((a, b) => newestPeriodFirst(a, b) || a.code.localeCompare(b.code)),
  };
}

/* ------------------------- Advisees & cohorts (raw) ------------------------ */

export interface StudentsWithRows {
  students: StudentSummary[];
  /** Packed for transport; use useStudentSums / unpackSums. */
  sums: PackedSums;
  /** Student id → what the remaining work can still change, per PLO. Empty unless asked for (`withOutlooks`). */
  outlooks: Record<string, OutlookEntry[]>;
  plos: PloInfo[];
  threshold: number;
  /** "CS Curriculum 2024", for report headers. */
  curriculumName: string | null;
}

export async function getStudentsWithRows(filter: { advisor?: string; departmentId?: string | null; withOutlooks?: boolean }): Promise<StudentsWithRows> {
  const query: Record<string, unknown> = { roles: "student" };
  if (filter.advisor) query.advisor = oid(filter.advisor);
  if (filter.departmentId) query.department = oid(filter.departmentId);
  const students = await User.find(query).sort({ cohortYear: 1, name: 1 }).lean();
  const curriculum = await getCurriculumForDepartment(filter.departmentId ?? null);
  const plos = curriculum ? await getPlos(curriculum._id) : [];
  const ids = students.map((s) => s._id);
  const [sums, outlooks] = await Promise.all([getAttainmentSums(ids), filter.withOutlooks ? getOutlooks(ids) : {}]);
  return {
    students: students.map(toStudentSummary),
    sums: packSums(sums),
    outlooks,
    plos,
    threshold: curriculum?.defaultThreshold ?? DEFAULT_THRESHOLD,
    curriculumName: curriculum?.name ?? null,
  };
}
