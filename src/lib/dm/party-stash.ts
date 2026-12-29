import type { Campaign } from "@/lib/db/campaigns";
import { allocateSeq } from "@/lib/db/campaigns";
import { insertCharacterEvent } from "@/lib/db/character-events";
import { getDatabase } from "@/lib/db/core";
import { insertCampaignMessage } from "@/lib/db/messages";
import { getParty, updateParty } from "@/lib/db/party";
import { insertSheetAudit } from "@/lib/db/sheet-audit";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import type { AuditActor } from "@/lib/dm/audited-patch";
import { capacityProblem } from "@/lib/dm/load-rules";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import type { PartyItem, PartyState } from "@/lib/dm/party-logic";
import { computeStashMove, stashNote, stashThings, type StashLine, type StashMove, type StashRefusal } from "@/lib/dm/party-stash-logic";
import { publishEphemeral, publishPersisted, publishWithSeq } from "@/lib/events";
import type { CharacterSheet, FullPatchSheetInput } from "@/lib/schemas/sheet";

// Carrying out a move between a character and the party stash. The two
// records change in one transaction: coin leaving a purse arrives in the
// common one, and a thing put away has left the hands that held it, or
// neither happened.
export function moveStash(
  campaign: Campaign,
  who: Pick<CharacterSheet, "id">,
  move: StashMove,
  actor: AuditActor,
): { party: PartyState; put: StashLine[]; took: StashLine[] } | StashRefusal {
  const outcome = getDatabase().transaction(() => {
    // Read here: a caller's sheet may be the turn's opening snapshot, and two
    // players may press at once.
    const sheet = getSheetById(who.id);
    if (!sheet || sheet.campaignId !== campaign.id) {
      return { key: "That character is not at this table.", vars: {}, tool: { error: "That character is not at this table. Nothing changed.", refused: "rules" as const } };
    }
    const before = getParty(campaign.id);
    const moved = computeStashMove(sheet, before, move);
    if ("tool" in moved) {
      return moved;
    }
    // Strength x 15 is all they can carry, as a grant holds it (load-rules.ts).
    const took = stashThings(moved.took, move.takeCp);
    const tooHeavy = capacityProblem(sheet, moved.sheet.equipment, took, moved.sheet);
    if (tooHeavy) {
      return { key: "{name} cannot carry that much.", vars: { name: sheet.name }, tool: { ...tooHeavy, error: `${tooHeavy.error} It stays in the party's pack.` } };
    }
    // The party first: a write to the sheet may itself reach into the shared
    // pack (a pact weapon that vanishes, mt-srd-pact.ts vanishStrays).
    updateParty(campaign.id, (party) => ({ ...party, inventory: moved.inventory, copper: moved.copper }));
    const items = move.put.length + move.take.length > 0;
    const coins = move.putCp !== move.takeCp;
    const patch: FullPatchSheetInput = {
      ...(items ? { equipment: moved.sheet.equipment } : {}),
      ...(coins ? { gold: moved.sheet.gold, copper: moved.sheet.copper } : {}),
    };
    patchSheet(sheet.id, patch);
    const put = stashThings(moved.put, move.putCp);
    const summary = stashNote(sheet.name, put, took);
    // No pre-image: the undo of one row puts back the sheet alone, and the
    // thing would then be in the pack and in the stash. Moving it back is the
    // undo. A GM turn's own revert restores both (turn-journal.ts).
    const entry = insertSheetAudit({
      campaignId: campaign.id,
      characterId: sheet.id,
      kind: "party_stash",
      delta: { put: moved.put, putCp: move.putCp, took: moved.took, takeCp: move.takeCp },
      reason: summary,
      seq: allocateSeq(campaign.id),
      actor,
      patch: patch as Record<string, unknown>,
    });
    insertCharacterEvent({
      libraryCharacterId: sheet.libraryCharacterId,
      campaignCharacterId: sheet.id,
      campaignId: campaign.id,
      seq: allocateSeq(campaign.id),
      kind: "item",
      summary,
    });
    return { sheet, moved, entry, summary, items };
  })();
  if ("tool" in outcome) {
    return outcome;
  }

  const { sheet, moved, entry, summary, items } = outcome;
  const party = getParty(campaign.id);
  publishPersisted(campaign.id, "sheet_audit", { entry, characterName: sheet.name });
  publishPersisted(campaign.id, "sheet_updated", { sheet: getSheetById(sheet.id) ?? sheet });
  publishPersisted(campaign.id, "party_updated", { party });
  const net = move.takeCp - move.putCp;
  if (net !== 0) {
    publishEphemeral(campaign.id, "coins", { characterId: sheet.id, direction: net > 0 ? "in" : "out", amountCp: Math.abs(net), at: Date.now() });
  }
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: items ? "cue-bell" : "cue-coin", content: summary });
  publishWithSeq(campaign.id, seq, "message_added", { message });
  return { party, put: moved.put, took: moved.took };
}

// Rewrites the shared pack's lines through `change` (null: the line is gone)
// and returns the lines that went. What sweeps every carried item for a mark
// that ends (an infusion, a pact weapon, an Arcane Abeyance bead) sweeps the
// pack too: it keeps those marks, and an infusion left in it never ended.
export function rewriteStash(campaignId: string, change: (row: PartyItem) => PartyItem | null): PartyItem[] {
  const before = getParty(campaignId);
  const changed = before.inventory.map(change);
  if (changed.every((row, at) => row === before.inventory[at])) {
    return [];
  }
  const party = updateParty(campaignId, (current) => ({ ...current, inventory: changed.filter((row): row is PartyItem => row !== null) }));
  publishPersisted(campaignId, "party_updated", { party });
  return before.inventory.filter((_, at) => changed[at] === null);
}
