// How many of the thing the buyer's words still ask for (count-asked-logic.ts),
// said in a purchase's own answer while the turn can still buy it.

import type { Campaign } from "@/lib/db/campaigns";
import { getDmTurn } from "@/lib/db/dm-turns";
import { listAuditSince } from "@/lib/db/sheet-audit";
import { listSheets } from "@/lib/db/sheets";
import { countAsked } from "@/lib/dm/count-asked-logic";
import { currentTurnId } from "@/lib/dm/job-control";
import { sceneSheets } from "@/lib/dm/party-split";
import { exchangeWords } from "@/lib/dm/story-moves";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { lineNamed } from "@/lib/srd/item-row";

export function stillToBuy(campaign: Campaign, buyer: CharacterSheet, item: string): { stillToBuy?: string } {
  const turnId = currentTurnId();
  const turn = turnId ? getDmTurn(turnId) : null;
  if (!turn || turn.actor !== "ai") {
    return {};
  }
  const party = sceneSheets(campaign.id, listSheets(campaign.id)).filter((sheet) => !sheet.summon);
  const said = exchangeWords(campaign.id, party, turn.createdAt).find((entry) => entry.characterId === buyer.id)?.text ?? "";
  const asked = said ? countAsked(said, item, party.length, campaign.gameSettings.tableLanguage) : null;
  if (!asked) {
    return {};
  }
  // Whoever of the party a call named the buyer: one each is four as well.
  const bought = listAuditSince(campaign.id, turn.createdAt)
    .filter((entry) => entry.kind === "purchase" && !entry.revertedAt && entry.delta.action === "buy" && lineNamed([{ name: String(entry.delta.item ?? "") }], item) >= 0)
    .reduce((sum, entry) => sum + Number(entry.delta.qty ?? 1), 0);
  const left = asked - bought;
  return left > 0
    ? { stillToBuy: `${buyer.name}'s words ask for ${asked} of ${item} and ${bought} ${bought === 1 ? "is" : "are"} bought: send purchase again with qty ${left}, or tell why there are no more. Those meant for the others change packs with handle_item hand.` }
    : {};
}
