import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { getWorkshopForEditor } from "@/lib/db/workshops";
import { inviteCoauthor, listCoauthors } from "@/lib/db/workshop-coauthors";
import { areFriends } from "@/lib/db/friends";
import { getUserById } from "@/lib/db/users";
import { notifyUsers } from "@/lib/db/notifications";
import { checkLogin, recordLoginFailure } from "@/lib/login-throttle";
import { mayDo, refusalFor } from "@/lib/workshop/coauthors-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A workshop's co-authors: who writes in it beside its owner, and the
// owner's invites (src/lib/db/workshop-coauthors.ts). Every editor reads the
// list; only the owner invites (rules: src/lib/workshop/coauthors-logic.ts).
// An invite names a friend picked from the owner's friends, or an account
// typed by name; a typed name costs a strike on the same meter the friends
// route uses, so the answer cannot be used to find which names exist.

const inviteSchema = z.union([
  z.object({ userId: z.string().trim().min(1).max(80) }),
  z.object({ username: z.string().trim().min(1).max(64) }),
]);

async function resolve(workshopId: string) {
  const user = await currentUser();
  if (!user) return { error: unauthorized() };
  const workshop = getWorkshopForEditor(workshopId, user.id);
  if (!workshop) return { error: Response.json({ error: "Workshop not found." }, { status: 404 }) };
  return { user, workshop };
}

function listing(workshop: { id: string; ownerUserId: string; access: "owner" | "coauthor" }, me: string) {
  return {
    me,
    owner: { userId: workshop.ownerUserId, username: getUserById(workshop.ownerUserId)?.username ?? "" },
    coauthors: listCoauthors(workshop.id),
    canManage: mayDo(workshop.access, "manage_coauthors"),
  };
}

export async function GET(_request: Request, { params }: { params: Promise<{ workshopId: string }> }) {
  const { workshopId } = await params;
  const resolved = await resolve(workshopId);
  if (resolved.error) return resolved.error;
  return Response.json(listing(resolved.workshop, resolved.user.id));
}

export async function POST(request: Request, { params }: { params: Promise<{ workshopId: string }> }) {
  const { workshopId } = await params;
  const resolved = await resolve(workshopId);
  if (resolved.error) return resolved.error;
  const { user, workshop } = resolved;
  if (!mayDo(workshop.access, "manage_coauthors")) {
    return Response.json({ error: refusalFor("manage_coauthors") }, { status: 403 });
  }
  const parsed = inviteSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Pick a friend, or enter the name they sign in with." }, { status: 400 });
  }
  let username: string;
  if ("userId" in parsed.data) {
    const friend = areFriends(user.id, parsed.data.userId) ? getUserById(parsed.data.userId) : null;
    if (!friend) {
      return Response.json({ error: "Pick someone from your friends, or enter the name they sign in with." }, { status: 400 });
    }
    username = friend.username;
  } else {
    const throttle = `coauthor:${user.id}`;
    const gate = checkLogin(throttle);
    if (gate.blocked) {
      return Response.json(
        { error: `Too many invites by name. Try again in ${gate.retryAfterSec}s.` },
        { status: 429, headers: { "Retry-After": String(gate.retryAfterSec) } },
      );
    }
    recordLoginFailure(throttle);
    username = parsed.data.username;
  }
  const outcome = inviteCoauthor(workshop.id, user.id, username);
  if ("error" in outcome) {
    return Response.json({ error: outcome.error }, { status: outcome.status });
  }
  notifyUsers([outcome.invited.userId], {
    kind: "workshop_invite",
    body: `${user.username} invited you to co-author the workshop "${workshop.title}". Open your workshops to answer.`,
  });
  return Response.json({ ...listing(workshop, user.id), invited: outcome.invited }, { status: 201 });
}
