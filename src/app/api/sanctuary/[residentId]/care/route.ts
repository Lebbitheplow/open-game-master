import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { areFriends } from "@/lib/db/friends";
import { notifyUsers } from "@/lib/db/notifications";
import { careFor, getResident, noteVisit } from "@/lib/db/sanctuary-read";
import { CARE_ACTIONS } from "@/lib/sanctuary/sanctuary-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const careSchema = z.object({ action: z.enum(CARE_ACTIONS) }).strict();

// A pat, a treat, a brush, a game. From its owner, the day's first few
// deepen the bond (careFor); from a friend, the owner hears they came by,
// once a day per creature. The words of the creature's answer are the
// page's (sanctuary-logic.ts REACTIONS), so they read in the reader's
// language.
export async function POST(request: Request, { params }: { params: Promise<{ residentId: string }> }) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const parsed = careSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Send an action: pet, treat, groom or play." }, { status: 400 });
  }
  const { residentId } = await params;
  const resident = getResident(residentId);
  if (!resident) {
    return Response.json({ error: "That creature is not in this sanctuary." }, { status: 404 });
  }
  if (resident.ownerId === user.id) {
    const outcome = careFor(residentId, user.id);
    return outcome ? Response.json(outcome) : Response.json({ error: "That creature is not in this sanctuary." }, { status: 404 });
  }
  if (!areFriends(user.id, resident.ownerId)) {
    return Response.json({ error: "That creature is not in this sanctuary." }, { status: 404 });
  }
  if (noteVisit(residentId, user.id, parsed.data.action)) {
    notifyUsers([resident.ownerId], { kind: "sanctuary_visit", body: `${user.username} visited ${resident.name} in your sanctuary.` });
  }
  return Response.json({ visited: true });
}
