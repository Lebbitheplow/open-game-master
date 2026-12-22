import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { getWorkshopForUser } from "@/lib/db/workshops";
import { listWorkshopSnapshots, restoreWorkshopSnapshot } from "@/lib/db/workshop-snapshots";
import { publishEphemeral } from "@/lib/events";
import { recordsChanged } from "@/lib/workshop/record-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ action: z.literal("restore") });

// Puts the workshop back as the safety copy holds it. A copy of the workshop
// as it is now is taken first and listed beside the others, so the restore
// is itself undone by restoring that one.
export async function POST(request: Request, { params }: { params: Promise<{ workshopId: string; snapshotId: string }> }) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { workshopId, snapshotId } = await params;
  if (!getWorkshopForUser(workshopId, user.id)) {
    return Response.json({ error: "Workshop not found." }, { status: 404 });
  }
  if (!bodySchema.safeParse(await request.json().catch(() => ({}))).success) {
    return Response.json({ error: "Say what to do with the safety copy." }, { status: 400 });
  }
  const done = restoreWorkshopSnapshot(workshopId, snapshotId);
  if (!done) {
    return Response.json({ error: "That safety copy is no longer kept. Pick another." }, { status: 404 });
  }
  // Every tool of the workshop refetches, in this tab and any other open.
  recordsChanged(workshopId, "lore", "location", "npc", "faction", "world");
  publishEphemeral(workshopId, "world_updated", { at: Date.now() });
  publishEphemeral(workshopId, "region_updated", {});
  return Response.json({ restored: done.restored, snapshots: listWorkshopSnapshots(workshopId) });
}
