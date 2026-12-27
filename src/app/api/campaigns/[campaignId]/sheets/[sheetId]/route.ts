import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { getSheetById } from "@/lib/db/sheets";
import { correctSheet } from "@/lib/dm/sheet-correction";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Party lead correction of ANY character's sheet, for when the AI DM gets
// a number wrong. Same clamps as self-edits, plus an audit trail entry so
// the table sees who changed what and why (src/lib/dm/sheet-correction.ts,
// which PATCH /sheet reaches too when the lead names a hero there).
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; sheetId: string }> },
) {
  const { campaignId, sheetId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);

  const sheet = getSheetById(sheetId);
  if (!sheet || sheet.campaignId !== campaignId) {
    return Response.json({ error: t("Character not found.") }, { status: 404 });
  }

  const raw = await request.json().catch(() => ({}));
  return correctSheet(context, sheet, raw, t);
}
