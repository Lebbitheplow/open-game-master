import { z } from "zod";
import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { songEnded } from "@/lib/dm/ambience-tools";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A device at the table came to the end of its song (issue 1683). Any
// member's may say so, because the person running the story may have the
// sound off or be away; it only ever moves the table from the song named to
// the one after it. The answer is where the table is now.
const bodySchema = z.object({
  layer: z.enum(["bed", "music"]),
  // Which playing of the song ended (table-song-logic.ts TableSong.at).
  after: z.number().int().nonnegative(),
});

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: requestT(request)("Name the layer and the song that ended.") }, { status: 400 });
  }
  return Response.json({ ambience: songEnded(context.campaign, parsed.data.layer, parsed.data.after) });
}
