import { NextResponse } from "next/server";
import { apiHandler, assertOfferingAccess, DEMO_READ_ONLY, HttpError, requireApiUser } from "@/lib/auth/rbac";
import { canvasImportSchema } from "@/lib/validators";
import { runCanvasImport } from "@/lib/canvas/import";
import { isDemo } from "@/lib/demo";

type Ctx = { params: Promise<{ id: string }> };

/** Canvas CSV import. `dryRun: true` returns the student-matching report without writing. */
export const POST = apiHandler<Ctx>(
  async (req, { params }) => {
    const { id } = await params;
    const user = await requireApiUser();
    await assertOfferingAccess(user, id, "write");
    const payload = canvasImportSchema.parse(await req.json());
    // The demo shows the whole wizard up to the check; only the final write is refused.
    if (isDemo() && !payload.dryRun) throw new HttpError(403, DEMO_READ_ONLY);
    return NextResponse.json(await runCanvasImport(id, payload, user));
  },
  { allowInDemo: true },
);
