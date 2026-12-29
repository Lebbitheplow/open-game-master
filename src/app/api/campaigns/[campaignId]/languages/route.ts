import { isErrorResponse, requireMember, steersStory } from "@/lib/campaign-api";
import { loreReaderFor } from "@/lib/dm/lore-reader";
import { languageBooks } from "@/lib/language/table-dictionaries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The dictionaries and notes of the table's own languages (issue #1609) that
// this seat may open: the ones a hero of theirs reads, by the rule a page
// written in one opens by, and all of them for whoever steers the story.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const reader = loreReaderFor(campaignId, context.user.id);
  return Response.json({ languages: languageBooks(campaignId, steersStory(context) ? () => true : (language) => reader.reads?.(language) ?? false) });
}
