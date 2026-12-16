import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { areFriends } from "@/lib/db/friends";
import { getResident, noteOwnerVisit, residentMemories, setResidentCare } from "@/lib/db/sanctuary-read";
import { mayReadMedia } from "@/lib/media-access";
import { isUploadedImagePath } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_FOUND = { error: "That creature is not in this sanctuary." };

// One resident's memories. Its owner's opening is remembered (when they were
// last here), and the answer says when that was before, so the page can
// greet a long absence warmly. A friend reads the moments only: the story's
// own words come from a table the friend never sat at.
export async function GET(_request: Request, { params }: { params: Promise<{ residentId: string }> }) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { residentId } = await params;
  const resident = getResident(residentId);
  const self = resident?.ownerId === user.id;
  if (!resident || (!self && !areFriends(user.id, resident.ownerId))) {
    return Response.json(NOT_FOUND, { status: 404 });
  }
  const lastVisitAt = self ? noteOwnerVisit(residentId, user.id) : null;
  return Response.json({ ...residentMemories(residentId, { self }), lastVisitAt });
}

const patchSchema = z
  .object({
    favorite: z.boolean().optional(),
    // Let go from the sanctuary: hidden for good, and never brought back by
    // the table, which may still hold it.
    released: z.literal(true).optional(),
    // An uploaded picture (POST /api/upload), or null for the plate again.
    portraitUrl: z.string().max(300).nullable().optional(),
  })
  .strict();

export async function PATCH(request: Request, { params }: { params: Promise<{ residentId: string }> }) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Send favorite, released or portraitUrl." }, { status: 400 });
  }
  const { portraitUrl } = parsed.data;
  if (portraitUrl && (!isUploadedImagePath(portraitUrl) || !mayReadMedia(user, portraitUrl))) {
    return Response.json({ error: "That picture is not one of your uploads." }, { status: 400 });
  }
  const { residentId } = await params;
  if (!setResidentCare(residentId, user.id, parsed.data)) {
    return Response.json(NOT_FOUND, { status: 404 });
  }
  return Response.json({ ok: true });
}
