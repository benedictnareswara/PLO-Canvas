import { NextResponse } from "next/server";
import { apiHandler, HttpError, requireApiUser } from "@/lib/auth/rbac";
import { assertDeletable, getResource } from "@/lib/admin/resources";
import { objectId } from "@/lib/validators";
import { runInTransaction } from "@/lib/transaction";

type Ctx = { params: Promise<{ resource: string; id: string }> };

export const PATCH = apiHandler<Ctx>(async (req, { params }) => {
  const user = await requireApiUser("superadmin");
  const { resource, id } = await params;
  objectId.parse(id);
  const config = getResource(resource);
  let data = config.update.parse(await req.json()) as Record<string, unknown>;
  if (config.transform) data = await config.transform(data, "update");
  if (resource === "users" && id === user.id && Array.isArray(data.roles) && !data.roles.includes("superadmin")) {
    throw new HttpError(400, "You cannot remove your own superadmin role");
  }
  // The change and the recalculation it triggers are saved together, or not at all.
  await runInTransaction(async (session) => {
    const res = await config.model.updateOne({ _id: id }, data, { runValidators: true, session });
    if (!res.matchedCount) throw new HttpError(404, "Not found");
    await config.afterWrite?.(id, session);
  });
  return NextResponse.json({ ok: true });
});

/** `?dependents=1`: what deleting this record would affect (for the confirmation dialog). */
export const GET = apiHandler<Ctx>(async (req, { params }) => {
  await requireApiUser("superadmin");
  const { resource, id } = await params;
  objectId.parse(id);
  if (new URL(req.url).searchParams.get("dependents") !== "1") throw new HttpError(400, "Only ?dependents=1 is supported");
  const config = getResource(resource);
  const dependents = (await config.dependents?.(id)) ?? [];
  return NextResponse.json({ dependents: dependents.map(({ key, count, blocking }) => ({ key, count, blocking })) });
});

export const DELETE = apiHandler<Ctx>(async (_req, { params }) => {
  const user = await requireApiUser("superadmin");
  const { resource, id } = await params;
  objectId.parse(id);
  if (resource === "users" && id === user.id) throw new HttpError(400, "You cannot delete your own account");
  const config = getResource(resource);
  await assertDeletable(config, id);
  // The record and everything it takes with it go together, or not at all.
  await runInTransaction(async (session) => {
    await config.beforeDelete?.(id, { session, actor: user });
    const res = await config.model.deleteOne({ _id: id }, { session });
    if (!res.deletedCount) throw new HttpError(404, "Not found");
  });
  return NextResponse.json({ ok: true });
});
