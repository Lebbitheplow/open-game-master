// A sheet corrected by whoever runs the story: the party lead of a table the
// AI narrates, the Game Master of a table a person runs. One function for
// both doors that reach it: PATCH /sheets/[sheetId] (the sheet's Adjust
// dialog) and PATCH /sheet with a hero's characterId, the door the players'
// refusal names ("Ask the party lead to adjust other stats"). The lead who
// sent that request for another hero was told "That is not one of your
// characters" (arc run, F19), so the only door the message pointed at was
// shut to the one person it sent there. A request with no characterId stays
// a player's own, held to a player's rules, whoever sends it.
//
// Same clamps as every sheet write, and an audit row, so the table sees who
// changed what and why.
import type { MemberContext } from "@/lib/campaign-api";
import { refusal } from "@/lib/characters/admit";
import { giverName, withGifts } from "@/lib/characters/extra-feats";
import { correctionsField } from "@/lib/correction-reasons";
import { allocateSeq, campaignSeats } from "@/lib/db/campaigns";
import { getDatabase } from "@/lib/db/core";
import { insertSheetAudit, type SheetAuditEntry } from "@/lib/db/sheet-audit";
import { patchSheet, sheetIsAway } from "@/lib/db/sheets";
import { auditRowCorrected, recordTurnCorrection } from "@/lib/db/turn-ledger";
import { coherentCorrection } from "@/lib/dm/correction-rules";
import { sheetForViewer } from "@/lib/dm/sheet-view";
import { publishPersisted } from "@/lib/events";
import { layOver } from "@/lib/schemas/parse-keeping-valid";
import { requestProblem } from "@/lib/schemas/request-problem-logic";
import { ignoredField, unreadFields } from "@/lib/schemas/unread-fields-logic";
import { fullPatchSheetSchema, type CharacterSheet } from "@/lib/schemas/sheet";
import { giftChangeSchema } from "@/lib/srd/extra-feats";

// What a correction may hold beside the sheet's own fields: whose it is, why,
// and the feats given. `extraFeats` is the record gifts write, dropped below.
const BESIDE = ["characterId", "sheetId", "reason", "gifts", "extraFeats"];

type Translate = (key: string, vars?: Record<string, string | number>) => string;

// `context` is a member the caller has already found to run the story, and
// `sheet` a sheet of this campaign. `body` is the request as sent; the keys
// that only address the sheet (characterId, sheetId) are not fields of it and
// are dropped by the schema.
export function correctSheet(context: MemberContext, sheet: CharacterSheet, body: unknown, t: Translate): Response {
  const campaignId = context.campaign.id;
  const raw = body && typeof body === "object" ? ({ ...body } as Record<string, unknown>) : {};
  const reason = typeof raw.reason === "string" ? raw.reason.slice(0, 300) : "";
  // A field no sheet has ("hp" for currentHp) is said, never dropped in
  // silence (unread-fields-logic.ts).
  const unread = unreadFields(raw, [...Object.keys(fullPatchSheetSchema.shape), ...BESIDE]);
  if (unread.length && unread.length === unreadFields(raw, BESIDE).length) {
    return Response.json(
      { error: t("No sheet has a field called {fields}, so nothing was changed. The fields are: {known}.", { fields: unread.join(", "), known: Object.keys(fullPatchSheetSchema.shape).join(", ") }) },
      { status: 400 },
    );
  }
  // The spell lists an edit leaves out keep their stored value: a client
  // built before the cantrip, pending and spellbook lists (or the per-class
  // casters) sends only prepared and known, and must not wipe the rest.
  if (raw.spellcasting && typeof raw.spellcasting === "object") {
    raw.spellcasting = layOver(sheet.spellcasting ?? {}, raw.spellcasting);
  }
  // A feat beyond what was earned is asked for as `gifts` (issue 1542), so
  // its picks are judged and what it adds is the server's to write; the
  // record itself is never taken from a request.
  const gifts = giftChangeSchema.optional().safeParse(raw.gifts ?? undefined);
  if (!gifts.success) {
    return Response.json({ error: t("Those feats could not be read.") }, { status: 400 });
  }
  delete raw.extraFeats;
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
    ...ignoredField(unread),
    ...correctionsField(correctionId ? [correctionId] : []),
  });
}
