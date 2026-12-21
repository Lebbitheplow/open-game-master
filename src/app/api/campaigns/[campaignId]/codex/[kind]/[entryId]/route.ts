import { z } from "zod";
import { isErrorResponse, requireMember, requireStoryAuthority, seesStorytellerSecrets, steersStory } from "@/lib/campaign-api";
import { readCodexEntry } from "@/lib/codex/codex";
import { setCodexMark } from "@/lib/db/codex";
import { getLocation } from "@/lib/db/locations";
import { getNpcById } from "@/lib/db/npcs";
import { publishEphemeral } from "@/lib/events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const kindSchema = z.enum(["person", "place"]);

// One codex entry as this seat may read it: what the party knows, the lore
// it may open, its bonds, where and when it was seen. A player asking for an
// entry it may not read is answered as if there were none.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string; kind: string; entryId: string }> }) {
  const { campaignId, kind, entryId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsedKind = kindSchema.safeParse(kind);
  if (!parsedKind.success) {
    return Response.json({ error: "There is no such entry." }, { status: 404 });
  }
  const entry = readCodexEntry(
    context.campaign,
    { userId: context.user.id, steersStory: steersStory(context), storyteller: seesStorytellerSecrets(context) },
    parsedKind.data,
    entryId,
  );
  return entry ? Response.json({ entry }) : Response.json({ error: "There is no such entry." }, { status: 404 });
}

const markSchema = z
  .object({ pinned: z.boolean().optional(), hidden: z.boolean().optional() })
  .refine((body) => body.pinned !== undefined || body.hidden !== undefined, "Say what to change.");

// Whoever runs the story pins an entry to the top of everyone's codex, or
// keeps it out of the players' codex (a passer-by not worth an entry).
export async function PATCH(request: Request, { params }: { params: Promise<{ campaignId: string; kind: string; entryId: string }> }) {
  const { campaignId, kind, entryId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsedKind = kindSchema.safeParse(kind);
  const body = markSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsedKind.success || !body.success) {
    return Response.json({ error: "Say whether to pin or hide the entry." }, { status: 400 });
  }
  const exists =
    parsedKind.data === "person" ? getNpcById(entryId)?.campaignId === campaignId : getLocation(entryId)?.campaignId === campaignId;
  if (!exists) {
    return Response.json({ error: "There is no such entry." }, { status: 404 });
  }
  const mark = setCodexMark(campaignId, parsedKind.data, entryId, body.data);
  publishEphemeral(campaignId, "codex_updated", {});
  return Response.json({ mark });
}
