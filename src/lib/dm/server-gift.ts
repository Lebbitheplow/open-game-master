import { allocateSeq, type Campaign } from "@/lib/db/campaigns";
import { insertItemProposal } from "@/lib/db/item-proposals";
import { listSheets } from "@/lib/db/sheets";
import { applyDmMutation } from "@/lib/dm/mutations";
import { shouldProposeItemChange } from "@/lib/dm/proposal-logic";
import { publicItemProposal } from "@/lib/dm/proposal-view";
import { publishPersisted } from "@/lib/events";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// What the server itself puts in a character's pack or purse: a rank's gift, a
// quest's pay, a hoard's share. Through the same mutations as a call of the
// GM's, so the sheet's history and its undo hold it; and where the table has
// its players approve what reaches them, an offer the player answers.
export type ServerGift = { toolName: "grant_item" | "modify_gold"; args: Record<string, unknown>; summary: string; reason: string };

export function giveFromServer(
  campaign: Campaign,
  sheet: CharacterSheet,
  gift: ServerGift,
  options: { turnId?: string | null; ownerOnly?: boolean } = {},
): "given" | "offered" | { error: string } {
  const args = { characterId: sheet.id, ...gift.args, reason: gift.reason };
  if (shouldProposeItemChange(campaign.gameSettings.inventoryApprovals, gift.toolName, sheet)) {
    const proposal = insertItemProposal({
      campaignId: campaign.id,
      turnId: options.turnId ?? null,
      characterId: sheet.id,
      userId: sheet.userId,
      toolName: gift.toolName,
      argsJson: JSON.stringify(args),
      summary: gift.summary,
      reason: gift.reason,
      seq: allocateSeq(campaign.id),
      ownerOnly: options.ownerOnly ?? false,
    });
    publishPersisted(campaign.id, "item_proposal_added", { proposal: publicItemProposal(proposal) });
    return "offered";
  }
  // As the sheets stand: a gift of this same moment may have changed them.
  const sheets = listSheets(campaign.id);
  const { result } = applyDmMutation(campaign, options.turnId ?? "", gift.toolName, JSON.stringify(args), sheets, new Map(sheets.map((entry) => [entry.id, entry])));
  return "error" in result ? { error: String(result.error) } : "given";
}
