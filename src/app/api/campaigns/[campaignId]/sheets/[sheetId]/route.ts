import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { allocateSeq, campaignSeats } from "@/lib/db/campaigns";
import { correctionsField } from "@/lib/correction-reasons";
import { getDatabase } from "@/lib/db/core";
import { coherentCorrection } from "@/lib/dm/correction-rules";
import { sheetForViewer } from "@/lib/dm/sheet-view";
import { refusal } from "@/lib/characters/admit";
import { giverName, withGifts } from "@/lib/characters/extra-feats";
import { giftChangeSchema } from "@/lib/srd/extra-feats";
import { getSheetById, patchSheet, sheetIsAway } from "@/lib/db/sheets";
import { insertSheetAudit, type SheetAuditEntry } from "@/lib/db/sheet-audit";
import { auditRowCorrected, recordTurnCorrection } from "@/lib/db/turn-ledger";
import { fullPatchSheetSchema } from "@/lib/schemas/sheet";
import { layOver } from "@/lib/schemas/parse-keeping-valid";
import { publishPersisted } from "@/lib/events";
import { requestT } from "@/lib/request-locale";
import { requestProblem } from "@/lib/schemas/request-problem-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Party lead correction of ANY character's sheet, for when the AI DM gets
// a number wrong. Same clamps as self-edits, plus an audit trail entry so
// the table sees who changed what and why.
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
  const reason = typeof raw?.reason === "string" ? raw.reason.slice(0, 300) : "";
  // The spell lists an edit leaves out keep their stored value: a client
  // built before the cantrip, pending and spellbook lists (or the per-class
  // casters) sends only prepared and known, and must not wipe the rest.
  if (raw && typeof raw === "object" && raw.spellcasting && typeof raw.spellcasting === "object") {
    raw.spellcasting = layOver(sheet.spellcasting ?? {}, raw.spellcasting);
  }
  // A feat beyond what was earned is asked for as `gifts` (issue 1542), so
  // its picks are judged and what it adds is the server's to write; the
  // record itself is never taken from a request.
  const gifts = giftChangeSchema.optional().safeParse(raw?.gifts ?? undefined);
  if (!gifts.success) {
    return Response.json({ error: t("Those feats could not be read.") }, { status: 400 });
  }
  if (raw && typeof raw === "object") {
    delete raw.extraFeats;
  }
  const parsed = fullPatchSheetSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: requestProblem(parsed.error, raw, t, t("Invalid sheet update.")) },
      { status: 400 },
    );
  }

  // Permissive, and still a sheet: a counter cannot hold more spent than it
  // has (src/lib/dm/correction-rules.ts). What was held is said in the
  // answer, and the audit row records what was stored.
  const { patch: corrected, held } = coherentCorrection(parsed.data);
  const gifted = withGifts(sheet, corrected, gifts.data, { by: giverName(context.user.id), campaignId });
  if (!gifted.ok) {
    return refusal(gifted.problems);
  }
  const patch = gifted.patch;
  // The fields this edit really changes: a dialog that sends the whole sheet
  // corrects only what differs. The newest AI change that wrote one of them
  // is what the correction ledger counts as fixed (issue #460).
  const changed = Object.keys(patch).filter(
    (field) => JSON.stringify((patch as Record<string, unknown>)[field]) !== JSON.stringify((sheet as unknown as Record<string, unknown>)[field]),
  );
  const saved = getDatabase().transaction(() => {
    const fixes = auditRowCorrected(campaignId, sheet.id, changed);
    const updated = patchSheet(sheet.id, patch);
    if (!updated) {
      return null;
    }
    const entry: SheetAuditEntry = insertSheetAudit({
      campaignId,
      characterId: sheet.id,
      turnId: null,
      actor: "lead",
      kind: "lead_edit",
      delta: patch as Record<string, unknown>,
      reason: reason || `Corrected by ${context.user.username}`,
      seq: allocateSeq(campaignId),
      before: sheet,
      patch: patch as Record<string, unknown>,
    });
    const correctionId = fixes
      ? recordTurnCorrection({
          campaignId,
          turnId: fixes.turnId,
          attribution: "direct",
          kind: "sheet_edit",
          auditId: fixes.auditId,
          tool: fixes.tool,
          userId: context.user.id,
        })
      : null;
    return { updated, entry, correctionId };
  })();
  if (!saved) {
    return Response.json({ error: t("Character not found.") }, { status: 404 });
  }
  const { updated, entry, correctionId } = saved;
  publishPersisted(campaignId, "sheet_audit", { entry, characterName: sheet.name });
  // A character whose player left the table (issue 997) is edited from the
  // Gone list, to hand on something the party needs. Its card is not at the
  // table, and a sheet_updated would put it back on every screen.
  if (!sheetIsAway(sheet.id)) {
    publishPersisted(campaignId, "sheet_updated", { sheet: updated });
  }

  // The lead corrects numbers; the owner's notes are still the owner's.
  return Response.json({
    sheet: sheetForViewer(updated, campaignSeats(context.campaign), context.user.id),
    ...(held.length ? { held } : {}),
    ...correctionsField(correctionId ? [correctionId] : []),
  });
}
