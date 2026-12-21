import { currentUser, unauthorized } from "@/lib/auth";
import { getWorkshopForUser } from "@/lib/db/workshops";
import { listWorkshopSnapshots } from "@/lib/db/workshop-snapshots";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The workshop's safety copies, newest first (src/lib/db/workshop-snapshots.ts):
// each taken by the server before a step that changes much of the workshop
// at once. The workshop's owner only, as every workshop route.
export async function GET(_request: Request, { params }: { params: Promise<{ workshopId: string }> }) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { workshopId } = await params;
  if (!getWorkshopForUser(workshopId, user.id)) {
    return Response.json({ error: "Workshop not found." }, { status: 404 });
  }
  return Response.json({ snapshots: listWorkshopSnapshots(workshopId) });
}
