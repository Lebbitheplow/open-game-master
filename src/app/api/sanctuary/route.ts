import { currentUser, unauthorized } from "@/lib/auth";
import { imagesAvailable } from "@/lib/capabilities";
import { areFriends } from "@/lib/db/friends";
import { adoptCurrentCreatures } from "@/lib/db/sanctuary";
import { listResidents } from "@/lib/db/sanctuary-read";
import { getUserById } from "@/lib/db/users";
import { isPainting } from "@/lib/sanctuary/creature-portrait";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A player's sanctuary: their own, or with `?friend=<userId>` a friend's,
// which is open to the friend's friends alone (src/app/sanctuary). The
// creatures their characters hold right now are brought in first, so ones
// bound before the sanctuary existed are there on the first visit.
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const friendId = new URL(request.url).searchParams.get("friend")?.trim() || "";
  const visiting = Boolean(friendId) && friendId !== user.id;
  if (visiting && !areFriends(user.id, friendId)) {
    return Response.json({ error: "Only a friend's sanctuary can be visited." }, { status: 404 });
  }
  const ownerId = visiting ? friendId : user.id;
  const owner = visiting ? getUserById(ownerId) : user;
  if (!owner) {
    return Response.json({ error: "Only a friend's sanctuary can be visited." }, { status: 404 });
  }
  if (!visiting) {
    adoptCurrentCreatures(user.id);
  }
  const residents = listResidents(ownerId, { self: !visiting }).map((resident) => ({ ...resident, painting: !visiting && isPainting(resident.id) }));
  return Response.json({
    owner: { userId: owner.id, username: owner.username, self: !visiting },
    imagesReady: visiting ? false : await imagesAvailable(),
    residents,
  });
}
