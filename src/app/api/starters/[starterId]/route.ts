import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { deleteUserStarter, renameUserStarter } from "@/lib/db/user-starters";
import { STARTER_NAME_MAX } from "@/lib/workshop/starters/saved-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Rename or delete one of the signed-in GM's own starters. Both match the
// id and the owner together, so one person's id never reaches another's.
const renameSchema = z.object({ name: z.string().trim().min(1).max(STARTER_NAME_MAX) });

export async function PATCH(request: Request, { params }: { params: Promise<{ starterId: string }> }) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { starterId } = await params;
  const parsed = renameSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "A starter's name is 1 to 80 letters." }, { status: 400 });
  }
  const renamed = renameUserStarter(user.id, starterId, parsed.data.name);
  if (!renamed) {
    return Response.json({ error: "No such starter of yours." }, { status: 404 });
  }
  return Response.json({ starter: renamed });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ starterId: string }> }) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { starterId } = await params;
  if (!deleteUserStarter(user.id, starterId)) {
    return Response.json({ error: "No such starter of yours." }, { status: 404 });
  }
  return Response.json({ ok: true });
}
