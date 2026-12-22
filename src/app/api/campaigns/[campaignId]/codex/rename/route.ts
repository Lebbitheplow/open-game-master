import { z } from "zod";
import { isErrorResponse, requireStoryAuthority, seesStorytellerSecrets } from "@/lib/campaign-api";
import { applyRename, previewRename } from "@/lib/codex/rename";
import { MAX_RENAME, RENAME_GROUPS } from "@/lib/codex/rename-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  kind: z.enum(["person", "place"]),
  id: z.string().min(1).max(64),
  to: z.string().max(MAX_RENAME * 2),
  // Absent or false: what would change, grouped and sampled. True: change it.
  apply: z.boolean().default(false),
  // The groups the GM unticked in the preview.
  skip: z.array(z.enum(RENAME_GROUPS)).max(RENAME_GROUPS.length).default([]),
  // Sent by a dialog that lists WorldForge's own texts as a group of their
  // own. Without it (an app built before that group) they are changed and
  // counted with the entries, which that dialog has words for.
  worldGroup: z.boolean().default(false),
});

// Rename everywhere: the preview first, then the change in one transaction.
// Only whoever runs the story renames, as only they curate the people and
// places of the world.
export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Say who or what to rename, and the new name." }, { status: 400 });
  }
  const { kind, id, to, apply, skip, worldGroup } = parsed.data;
  const storyteller = seesStorytellerSecrets(context);
  const result = apply
    ? applyRename({ campaignId, kind, id, to, skip, userId: context.user.id, storyteller, worldGroup })
    : previewRename(campaignId, kind, id, to, { userId: context.user.id, storyteller, worldGroup });
  if ("error" in result) {
    return Response.json({ error: result.error }, { status: 400 });
  }
  return Response.json(apply ? { done: result } : { preview: result });
}
