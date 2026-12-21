import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { getLoreEntry } from "@/lib/db/lore";
import { loreSubject, rerollInline } from "@/lib/db/inline-rolls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/campaigns/:id/lore/:entryId/roll { index }
//
// The GM rolls one [[die]] written in a lore entry at the table, on the
// server's dice. The roll goes on record (theirs to see) and its total is
// kept with the entry, so the storyteller reads the same number from then
// on (src/lib/db/inline-rolls.ts). A workshop is prep and keeps nothing:
// its reader tries a roll in the page instead.
const rollSchema = z.object({ index: z.number().int().min(0).max(200) });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; entryId: string }> },
) {
  const { campaignId, entryId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  if (context.campaign.kind === "workshop") {
    return Response.json({ error: "A workshop keeps no rolls. Roll it at a table." }, { status: 400 });
  }
  const entry = getLoreEntry(entryId);
  // The id comes from the URL, so the campaign check is what keeps one
  // table's GM off another table's lore.
  if (!entry || entry.campaignId !== campaignId) {
    return Response.json({ error: "No such lore entry." }, { status: 404 });
  }
  const parsed = rollSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Say which die to roll." }, { status: 400 });
  }
  const total = rerollInline(campaignId, loreSubject(entry.id), entry.title, entry.body, parsed.data.index);
  if (total === null) {
    return Response.json({ error: "That entry has no die there to roll." }, { status: 400 });
  }
  return Response.json({ total });
}
