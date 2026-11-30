import "server-only";
import type { ClientSession, Model } from "mongoose";
import type { ZodType } from "zod";
import { HttpError } from "@/lib/auth/rbac";
import { hashPassword } from "@/lib/auth/password";
import { recomputeOffering } from "@/lib/obe/recompute";
import { recordAudit } from "@/lib/audit/record";
import {
  courseSchema,
  curriculumSchema,
  departmentSchema,
  facultySchema,
  offeringSchema,
  ploSchema,
  userCreateSchema,
  userUpdateSchema,
} from "@/lib/validators";
import {
  Assessment,
  Course,
  CourseAttainment,
  CourseOffering,
  Curriculum,
  Department,
  Enrollment,
  Faculty,
  Grade,
  Plo,
  User,
} from "@/models";

/**
 * Superadmin-managed resources, served by the generic /api/admin/[resource] routes.
 * Each entry declares validation, optional input transforms, delete guards and
 * side effects (attainment recalculation) so the routes stay uniform.
 */
export interface ResourceConfig {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  model: Model<any>;
  create: ZodType;
  update: ZodType;
  transform?: (data: Record<string, unknown>, mode: "create" | "update") => Promise<Record<string, unknown>>;
  /**
   * What depends on a record. `blocking` dependents prevent deletion (the message says why);
   * the others are removed with it. Shown in the delete confirmation before anything happens.
   */
  dependents?: (id: string) => Promise<Dependent[]>;
  /** Runs in the delete's transaction, before the record itself is removed. */
  beforeDelete?: (id: string, ctx: { session: ClientSession; actor: { id: string; name: string } }) => Promise<void>;
  /** Runs in the create's or update's transaction, after the record is written. */
  afterWrite?: (id: string, session: ClientSession) => Promise<void>;
}

export interface Dependent {
  /** Message key under admin.dependents (client side). */
  key: string;
  count: number;
  blocking: boolean;
  /** Server message when this dependent blocks a delete. */
  message?: string;
}

const dep = async (key: string, count: Promise<number>, blocking: boolean, message?: string): Promise<Dependent> => ({ key, count: await count, blocking, message });

/** Refuses a delete while any blocking dependent exists. */
export async function assertDeletable(config: ResourceConfig, id: string) {
  const blocker = (await config.dependents?.(id))?.find((d) => d.blocking && d.count > 0);
  if (blocker) throw new HttpError(409, blocker.message ?? "This record is still in use");
}

async function recomputeCourseOfferings(courseId: string, session: ClientSession) {
  const offerings = await CourseOffering.find({ course: courseId }, null, { session }).select("_id").lean();
  for (const o of offerings) await recomputeOffering(o._id, session);
}

/** Attainment rows store the PLO number, so renumbering a PLO must rebuild every class that uses it. */
async function recomputePloOfferings(ploId: string, session: ClientSession) {
  const offerings = await Assessment.find({ "ploWeights.plo": ploId }, null, { session }).distinct("offering");
  for (const o of offerings) await recomputeOffering(o, session);
}

const isStaff = (roles: string[]) => roles.some((r) => r === "lecturer" || r === "faculty_head");

/** Every id must belong to a lecturer (or a faculty head, who also teaches). */
async function assertLecturers(ids: unknown, message: string) {
  if (!Array.isArray(ids) || !ids.length) return;
  const unique = [...new Set(ids.map(String))];
  const staff = await User.countDocuments({ _id: { $in: unique }, roles: { $in: ["lecturer", "faculty_head"] } });
  if (staff !== unique.length) throw new HttpError(400, message);
}

/**
 * UC-02: a new class takes the program's default target unless one is given, and UC-03 7a: a
 * deactivated curriculum stays stored but is not offered for new classes.
 */
async function prepareOffering(data: Record<string, unknown>, mode: "create" | "update") {
  await assertLecturers(data.lecturers, "Only lecturers can be assigned to a class");
  if (data.threshold === null || data.threshold === undefined) delete data.threshold;
  if (mode === "create") {
    const course = await Course.findById(data.course).select("curriculum").lean();
    if (!course) throw new HttpError(400, "Course not found");
    const curriculum = await Curriculum.findById(course.curriculum).select("defaultThreshold isActive").lean();
    if (curriculum?.isActive === false) {
      throw new HttpError(400, "This course belongs to a deactivated curriculum, so no new classes can be opened for it");
    }
    data.threshold ??= curriculum?.defaultThreshold ?? 70;
  }
  return data;
}


export const RESOURCES: Record<string, ResourceConfig> = {
  faculties: {
    model: Faculty,
    create: facultySchema,
    update: facultySchema.partial(),
    dependents: async (id) => [await dep("departments", Department.countDocuments({ faculty: id }), true, "Faculty still has departments")],
  },
  departments: {
    model: Department,
    create: departmentSchema,
    update: departmentSchema.partial(),
    dependents: (id) =>
      Promise.all([
        dep("curricula", Curriculum.countDocuments({ department: id }), true, "Department still has curricula"),
        dep("users", User.countDocuments({ department: id }), true, "Department still has users"),
      ]),
  },
  curricula: {
    model: Curriculum,
    create: curriculumSchema,
    update: curriculumSchema.partial(),
    dependents: (id) =>
      Promise.all([
        dep("courses", Course.countDocuments({ curriculum: id }), true, "Curriculum still has courses"),
        dep("plos", Plo.countDocuments({ curriculum: id }), true, "Curriculum still has PLOs"),
      ]),
  },
  plos: {
    model: Plo,
    create: ploSchema,
    update: ploSchema.partial(),
    transform: async (data) => (typeof data.number === "number" ? { ...data, code: `PLO ${data.number}` } : data),
    afterWrite: recomputePloOfferings,
    dependents: (id) =>
      Promise.all([
        dep("courseMappings", Course.countDocuments({ plos: id }), true, "PLO is mapped to courses"),
        dep("assessmentMappings", Assessment.countDocuments({ "ploWeights.plo": id }), true, "PLO is mapped to assessments"),
      ]),
  },
  courses: {
    model: Course,
    create: courseSchema,
    update: courseSchema.partial(),
    dependents: async (id) => [await dep("offerings", CourseOffering.countDocuments({ course: id }), true, "Course has offerings; delete them first")],
    afterWrite: recomputeCourseOfferings,
  },
  offerings: {
    model: CourseOffering,
    create: offeringSchema,
    update: offeringSchema.partial(),
    transform: prepareOffering,
    dependents: (id) =>
      Promise.all([
        dep("enrollments", Enrollment.countDocuments({ offering: id }), false),
        dep("assessments", Assessment.countDocuments({ offering: id }), false),
        dep("grades", Grade.countDocuments({ offering: id }), false),
      ]),
    beforeDelete: async (id, { session, actor }) => {
      // Cascade: an offering owns its enrollments, assessments, grades and attainment rows. All of it
      // goes in one transaction with the offering, and the deletion itself is recorded.
      const offering = await CourseOffering.findById(id, "course academicYear term section", { session }).lean();
      const course = offering ? await Course.findById(offering.course, "code", { session }).lean() : null;
      const [enrollments, assessments, grades] = await Promise.all([
        Enrollment.deleteMany({ offering: id }, { session }),
        Assessment.deleteMany({ offering: id }, { session }),
        Grade.deleteMany({ offering: id }, { session }),
        CourseAttainment.deleteMany({ offering: id }, { session }),
      ]);
      await recordAudit(
        [
          {
            action: "offering.delete",
            before: {
              course: course?.code ?? null,
              academicYear: offering?.academicYear ?? null,
              term: offering?.term ?? null,
              section: offering?.section ?? null,
              enrollments: enrollments.deletedCount,
              assessments: assessments.deletedCount,
              grades: grades.deletedCount,
            },
          },
        ],
        { offering: id, actor },
        session,
      );
    },
    afterWrite: (id, session) => recomputeOffering(id, session).then(() => undefined),
  },
  users: {
    model: User,
    create: userCreateSchema,
    update: userUpdateSchema,
    transform: async (data) => {
      const { password, ...rest } = data as { password?: string };
      for (const k of ["department", "curriculum", "advisor", "studentId", "cohortYear", "staffId"]) {
        if (rest[k as keyof typeof rest] === "") (rest as Record<string, unknown>)[k] = null;
      }
      // UC-01 / FR-07: an academic advisor is a lecturer.
      const advisor = (rest as Record<string, unknown>).advisor;
      if (advisor) await assertLecturers([advisor], "The academic advisor must be a lecturer");
      return password ? { ...rest, passwordHash: await hashPassword(password), passwordChangedAt: new Date() } : rest;
    },
    dependents: (id) =>
      Promise.all([
        dep("userEnrollments", Enrollment.countDocuments({ student: id }), true, "User has enrollments; deactivate the account instead"),
        dep("classesTaught", CourseOffering.countDocuments({ lecturers: id }), true, "User teaches classes; deactivate the account instead"),
        dep("advisees", User.countDocuments({ advisor: id }), false),
      ]),
    // Advisees of a deleted lecturer lose the dangling advisor link.
    beforeDelete: async (id, { session }) => {
      await User.updateMany({ advisor: id }, { $unset: { advisor: 1 } }, { session });
    },
    afterWrite: async (id, session) => {
      // Cohort year drives semester numbering, so refresh the student's attainment rows.
      const offerings = await Enrollment.find({ student: id }, null, { session }).distinct("offering");
      for (const o of offerings) await recomputeOffering(o, session);
      // Clear advisor links that point at a user who is no longer a lecturer.
      const user = await User.findById(id, null, { session }).select("roles").lean();
      if (user && !isStaff(user.roles)) {
        await User.updateMany({ advisor: id }, { $unset: { advisor: 1 } }, { session });
      }
    },
  },
};

export function getResource(name: string): ResourceConfig {
  const config = RESOURCES[name];
  if (!config) throw new HttpError(404, `Unknown resource "${name}"`);
  return config;
}
