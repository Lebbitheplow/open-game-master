import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { undoRename } from "@/lib/codex/rename";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Undo a rename everywhere: every text it changed reads as it did, unless it
// was edited since, which keeps the edit.
export async function DELETE(request: Request, { params }: { params: Promise<{ campaignId: string; renameId: string }> }) {
  const { campaignId, renameId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const result = undoRename(campaignId, renameId);
  if ("error" in result) {
    return Response.json({ error: result.error }, { status: 400 });
  }
  return Response.json({ undone: result });
}
