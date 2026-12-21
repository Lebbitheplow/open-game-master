import { currentUser, unauthorized } from "@/lib/auth";
import { getWorkshopForEditor } from "@/lib/db/workshops";
import { removeCoauthor } from "@/lib/db/workshop-coauthors";
import { getUserById } from "@/lib/db/users";
import { notifyUsers } from "@/lib/db/notifications";
import { releaseAllFor } from "@/lib/workshop/editing-claims";
import { mayDo, refusalFor } from "@/lib/workshop/coauthors-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Takes one co-author out of a workshop, or withdraws an invite not yet
// answered. The owner removes anyone; a co-author removes only themselves
// (leaving). Their seat goes with it, and anything they held open in an
// editor is let go, so the next author is not kept waiting for it to lapse.
export async function DELETE(_request: Request, { params }: { params: Promise<{ workshopId: string; userId: string }> }) {
  const { workshopId, userId } = await params;
  const user = await currentUser();
  if (!user) return unauthorized();
  const workshop = getWorkshopForEditor(workshopId, user.id);
  if (!workshop) return Response.json({ error: "Workshop not found." }, { status: 404 });
  const self = userId === user.id;
  const action = self ? "leave" : "manage_coauthors";
  if (!mayDo(workshop.access, action)) {
    return Response.json({ error: refusalFor(action) }, { status: 403 });
  }
  if (!removeCoauthor(workshop.id, userId)) {
    return Response.json({ error: "They are not a co-author of this workshop." }, { status: 404 });
  }
  releaseAllFor(workshop.id, userId);
  if (self) {
    notifyUsers([workshop.ownerUserId], { kind: "workshop_left", body: `${user.username} left your workshop "${workshop.title}".` });
  } else if (getUserById(userId)) {
    notifyUsers([userId], { kind: "workshop_removed", body: `${user.username} took you off the workshop "${workshop.title}".` });
  }
  return Response.json({ ok: true });
}
