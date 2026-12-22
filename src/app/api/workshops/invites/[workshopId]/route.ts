import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { answerInvite } from "@/lib/db/workshop-coauthors";
import { getCampaignById } from "@/lib/db/campaigns";
import { notifyUsers } from "@/lib/db/notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The invited person's answer to a co-author invite. Accepted, the workshop
// joins their own list, marked as shared with them; declined, the invite is
// forgotten and the owner hears so.
const answerSchema = z.object({ accept: z.boolean() });

export async function POST(request: Request, { params }: { params: Promise<{ workshopId: string }> }) {
  const { workshopId } = await params;
  const user = await currentUser();
  if (!user) return unauthorized();
  if (user.mustChangePassword) {
    return Response.json({ error: "Set a new password to continue." }, { status: 403 });
  }
  const parsed = answerSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Say whether you accept the invite." }, { status: 400 });
  }
  if (!answerInvite(workshopId, user.id, parsed.data.accept)) {
    return Response.json({ error: "There is no invite to that workshop waiting for you." }, { status: 404 });
  }
  const workshop = getCampaignById(workshopId);
  if (workshop) {
    notifyUsers([workshop.ownerUserId], {
      kind: parsed.data.accept ? "workshop_invite_accepted" : "workshop_invite_declined",
      body: parsed.data.accept
        ? `${user.username} accepted your invite and can now edit "${workshop.title}".`
        : `${user.username} declined your invite to "${workshop.title}".`,
    });
  }
  return Response.json({ ok: true, accepted: parsed.data.accept, workshopId });
}
