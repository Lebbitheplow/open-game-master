import { currentUser, unauthorized } from "@/lib/auth";
import { imagesAvailable } from "@/lib/capabilities";
import { getResident } from "@/lib/db/sanctuary-read";
import { queueCreaturePortrait } from "@/lib/sanctuary/creature-portrait";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "Paint a portrait": a fresh painting of the creature on the media queue,
// hung in place of its plate or its last picture when it is done.
export async function POST(_request: Request, { params }: { params: Promise<{ residentId: string }> }) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { residentId } = await params;
  const resident = getResident(residentId);
  if (!resident || resident.ownerId !== user.id) {
    return Response.json({ error: "That creature is not in this sanctuary." }, { status: 404 });
  }
  if (!(await imagesAvailable())) {
    return Response.json({ error: "This server has no image model to paint with. Upload a picture instead." }, { status: 409 });
  }
  queueCreaturePortrait({ id: resident.id, ownerId: user.id, campaignId: resident.campaignId, form: resident.form, name: resident.name, family: resident.family, creatureType: resident.creatureType });
  return Response.json({ ok: true }, { status: 202 });
}
