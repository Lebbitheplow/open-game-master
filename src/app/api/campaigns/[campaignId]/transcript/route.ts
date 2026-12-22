import { z } from "zod";
import { isErrorResponse, requireMember, steersStory } from "@/lib/campaign-api";
import { searchTranscript, speakerDirectory, transcriptPage } from "@/lib/voice/transcript-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The table's voice transcript, one session at a time (Story > Transcript).
// Every member reads it: they were there, or they are catching up on what
// was said. `q` searches every session at once instead.
const querySchema = z.object({
  session: z.coerce.number().int().min(1).max(100_000).optional().catch(undefined),
  q: z.string().trim().max(200).optional().catch(undefined),
});

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const search = new URL(request.url).searchParams;
  const query = querySchema.parse({ session: search.get("session") ?? undefined, q: search.get("q") ?? undefined });
  const viewer = { userId: context.user.id, steersStory: steersStory(context) };
  const page = transcriptPage(campaignId, viewer, query.session ?? null);
  const found = query.q ? searchTranscript(campaignId, viewer, query.q) : null;
  const heard = [...new Set(page.sessions.flatMap((session) => session.speakers.map((speaker) => speaker.name)))];
  return Response.json({
    ...page,
    ...(found ? { search: { query: query.q, ...found } } : {}),
    canEdit: viewer.steersStory,
    // The names a speaker can be corrected to, for the GM's picker only.
    speakerChoices: viewer.steersStory ? speakerDirectory(context.campaign, heard).choices : [],
    transcribing: context.campaign.gameSettings.voice.enabled && context.campaign.gameSettings.voice.transcribe,
  });
}
