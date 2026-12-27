// Whose turn it is as a DM turn's narration is stored, for the narration's
// own turn calls to be held to (src/lib/dm/turn-call-logic.ts).

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { dmPlaysTurn } from "@/lib/dm/companion-command";
import { turnStuck } from "@/lib/dm/encounter-tools";

// The name of the combatant the pointer rests on and will rest on once this
// turn closes, or null when it is about to move. Only end_turn moves the
// pointer (encounter-tools.ts advanceAfterNarration), and a model's end_turn
// has moved it already, so a hero's turn their own player takes stays theirs.
// The close of the turn still moves on from a turn its owner cannot take
// (down, incapacitated, surprised), from one this DM turn ended, and from a
// companion nobody commands, whom the server plays: then nobody is named.
export function turnCallHolder(campaign: Campaign, turn: Pick<DmTurn, "resolvedCharacterIds">): string | null {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || !encounter.orderReady || encounter.kind === "scene") {
    return null;
  }
  const current = encounter.order[encounter.turnIndex];
  if (current?.kind !== "pc" || turn.resolvedCharacterIds.includes(current.characterId) || dmPlaysTurn(campaign, current) || turnStuck(campaign)) {
    return null;
  }
  return current.name;
}
