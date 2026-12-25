import { NextResponse } from "next/server";
import { z } from "zod";
import { apiHandler, HttpError } from "@/lib/auth/rbac";
import { SESSION_COOKIE, homeForRoles, sessionCookieOptions, signSession } from "@/lib/auth/session";
import { DEMO_ACCOUNTS, isDemo } from "@/lib/demo";
import { User, type Role } from "@/models";

const schema = z.object({ role: z.enum(["faculty_head", "lecturer", "student", "superadmin"]) });

/** Signs a visitor in as one of the seed accounts, without a password. Exists only in demo mode. */
export const POST = apiHandler(
  async (req) => {
    if (!isDemo()) throw new HttpError(404, "Not found");
    const { role } = schema.parse(await req.json());
    const user = await User.findOne({ email: DEMO_ACCOUNTS[role] }).lean();
    if (!user || user.isActive === false) throw new HttpError(503, "The demo data is not loaded. Run npm run seed.");
    const roles = user.roles as Role[];
    const res = NextResponse.json({ redirect: homeForRoles(roles) });
    res.cookies.set(SESSION_COOKIE, await signSession({ sub: String(user._id), email: user.email, name: user.name, roles }), sessionCookieOptions);
    return res;
  },
  { allowInDemo: true },
);
