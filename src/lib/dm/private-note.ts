import { campaignSeats, type Campaign } from "@/lib/db/campaigns";
import { insertWhisper } from "@/lib/db/dm-whispers";
import { currentTurnId } from "@/lib/dm/job-control";
import { hasHumanDm } from "@/lib/dm/viewer";
import { whisperReaders } from "@/lib/dm/whispers";
import { publishEphemeral } from "@/lib/events";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// What the server has to say to one character's player and to nobody else at
// the table: a god's regard for them (faction-ranks.ts). It travels as a
// whisper does, so it can only be read by the seats it was written to, and
// the shared stream carries a ping without a word of it. A person in the GM's
// seat gets the same note; the AI storyteller reads it back among the
// whispers its prompt lists.
export function privateNote(campaign: Campaign, sheet: CharacterSheet, content: string) {
  if (campaign.kind === "workshop") {
    return;
  }
  const readers = whisperReaders(sheet);
  insertWhisper(campaign.id, currentTurnId(), readers.map((userId) => ({ userId, characterId: sheet.id, characterName: sheet.name })), content);
  const seats = campaignSeats(campaign);
  if (hasHumanDm(seats) && seats.humanDmUserId && !readers.includes(seats.humanDmUserId)) {
    insertWhisper(campaign.id, null, [{ userId: seats.humanDmUserId, characterId: "", characterName: "the GM" }], content);
  }
  publishEphemeral(campaign.id, "whisper_activity", {});
}
