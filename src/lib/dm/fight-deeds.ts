// The deeds the players had declared as a fight broke out, set aside on the
// fight for each hero's first turn and told to the table (kept-deeds.ts says
// why, and reads them back).

import type { Campaign } from "@/lib/db/campaigns";
import { saveEncounter, type Encounter } from "@/lib/db/encounters";
import { insertCampaignMessage } from "@/lib/db/messages";
import { aiPlaysSheet } from "@/lib/dm/companion-command";
import { shownDeed } from "@/lib/dm/kept-deeds";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { linesSinceDm, playerWord } from "@/lib/dm/player-word";
import { publishWithSeq } from "@/lib/events";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// Keeps what the players of these heroes said they do, where it is something
// done in a fight. Returns what start_encounter's result tells the GM, or null
// when nobody had said anything.
export function keepDeeds(campaign: Campaign, encounter: Encounter, sheets: readonly CharacterSheet[]): string | null {
  const said = sheets.flatMap((sheet) => {
    if (aiPlaysSheet(campaign, sheet) || !playerWord(campaign.id, sheet.id).declares) {
      return [];
    }
    const lines = linesSinceDm(campaign.id, sheet.id);
    const deed = shownDeed(lines);
    return deed ? [{ sheet, deed, ids: lines.map((line) => line.id) }] : [];
  });
  if (!said.length) {
    return null;
  }
  encounter.legendary.kept = Object.fromEntries(said.map(({ sheet, ids }) => [sheet.id, ids]));
  saveEncounter(encounter);
  // The one up first, with nothing before them, does it in this same reply.
  const current = encounter.orderReady && !encounter.legendary.due?.length ? encounter.order[encounter.turnIndex] : null;
  const first = current?.kind === "pc" ? current.characterId : null;
  const later = said.filter(({ sheet }) => sheet.id !== first);
  if (later.length) {
    const seq = tableNoteSeq(campaign.id);
    const message = insertCampaignMessage({
      campaignId: campaign.id,
      seq,
      authorType: "system",
      glyph: "cue-battle",
      content: `The fight goes by turns now. Kept for their own turn (say go when it comes): ${later.map(({ sheet, deed }) => `${sheet.name}, “${deed}”`).join("; ")}`,
    });
    publishWithSeq(campaign.id, seq, "message_added", { message });
  }
  return `Said as the fight broke out, and not done yet, so tell none of it as done: ${said.map(({ sheet, deed }) => `${sheet.name}, “${deed}”`).join("; ")}. The server keeps each for that hero's first turn, and the players were told so. Play one only when its turn comes.`;
}
