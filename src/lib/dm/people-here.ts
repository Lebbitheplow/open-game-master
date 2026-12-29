// The living people of the story in the party's scene. `near`: whoever travels
// with it, or was named in the last telling or by a player since, with no other
// place on record. The rest are only placed where the party is, which may be a
// whole town of them. Asked by a spell that takes everyone in its area
// (story-saves.ts) and by a sense that reads who is about (sense-beings.ts).
// Companions fight and save as the characters they are, so they are not here.
import { getCurrentLocation } from "@/lib/db/locations";
import { listRecentMessages } from "@/lib/db/messages";
import { listNpcs, type Npc } from "@/lib/db/npcs";
import { personIsHere } from "@/lib/dm/cast-foes-logic";
import { isNarration } from "@/lib/dm/ooc-question";
import { containsPhrase, textKey } from "@/lib/language/text-logic";

export function peopleHere(campaignId: string): Array<{ npc: Npc; near: boolean }> {
  const place = getCurrentLocation(campaignId)?.name ?? "";
  const messages = listRecentMessages(campaignId, 40);
  const told = messages
    .slice(Math.max(0, messages.findLastIndex(isNarration)))
    .map((message) => message.content)
    .join("\n");
  return listNpcs(campaignId).flatMap((npc) => {
    if (npc.archived || npc.companionSheetId || npc.state.condition === "dead") {
      return [];
    }
    const names = [npc.name, ...npc.aliases];
    if (!npc.state.withParty && !personIsHere({ names, location: npc.location }, place, told)) {
      return [];
    }
    return [{ npc, near: npc.state.withParty || names.some((name) => Boolean(textKey(name)) && containsPhrase(told, name)) }];
  });
}
