import type { Role } from "@/models";

/**
 * Demo mode (DEMO_MODE=1): for a public copy of the app with the made-up seed data. Visitors pick a
 * role instead of typing a password, and every request that would change data is refused in
 * `apiHandler`, so one visitor can't spoil it for the next. Off unless set, and never for real use:
 * with it on, anyone can open every record in the database.
 */
export const isDemo = (): boolean => process.env.DEMO_MODE === "1";

/** Seed accounts behind the role buttons. The student has PLOs below target, so there is something to look into. */
export const DEMO_ACCOUNTS = {
  faculty_head: "head.cs@my.sampoernauniversity.ac.id",
  lecturer: "lecturer1@my.sampoernauniversity.ac.id",
  student: "student5@my.sampoernauniversity.ac.id",
  superadmin: "admin@my.sampoernauniversity.ac.id",
} as const satisfies Record<Role, string>;

export const DEMO_ROLES = Object.keys(DEMO_ACCOUNTS) as (keyof typeof DEMO_ACCOUNTS)[];

/** Requests that only read. Everything else is refused in demo mode unless its route opts in. */
export const isReadOnlyMethod = (method: string): boolean => method === "GET" || method === "HEAD";
