// The one place an effect leaves the server. Handlers plan with
// src/lib/battlemap/fx-plan.ts and call publishFx; nothing else publishes
// the `fx` event type, so the projection rule lives in one function:
// numbers ride only for seats allowed real numbers, and the client applies
// the redaction per viewer through its caps (useCampaignStream.ts).
import { publishEphemeral } from "@/lib/events";
import { getActiveBattleMap } from "@/lib/battlemap/view";
import { getTokenByRef } from "@/lib/db/battle-maps";
import { noteSound, playBlow } from "@/lib/dm/table-sounds";
import type { FxEvent } from "@/lib/battlemap/fx-plan";
import type { XY } from "@/lib/battlemap/types";

export function publishFx(campaignId: string, fx: FxEvent | null | undefined) {
  if (!fx) {
    return;
  }
  if (fx.sting) {
    noteSound(campaignId, fx.sting);
  }
  publishEphemeral(campaignId, "fx", fx);
}

// The same effect where there is no board to draw it on: its sound alone. A
// fight told without a map was fought in silence. Nothing when a board is up:
// what was not drawn there was kept from the table on purpose (a hidden
// attacker), and its sound would tell of it. `plan` is the effect as the
// board would have it, which also keeps a roll in secret silent.
export function soundOffBoard(campaignId: string, plan: (nowhere: XY) => FxEvent | null) {
  if (getActiveBattleMap(campaignId)) {
    return;
  }
  const sting = plan({ x: 0, y: 0 })?.sting;
  if (sting) {
    playBlow(campaignId, sting);
  }
}

// Where a combatant stands on the live board, by its sheet or enemy id, or
// null when there is no board or the combatant has no token. Handlers use
// this to give the planner tiles; an effect with no tiles is not drawn,
// because a theatre-of-the-mind fight has no board (soundOffBoard above is
// what the table gets of it).
export function tokenPosition(
  campaignId: string,
  refId: string,
): { at: XY; tokenId: string; hidden: boolean } | null {
  const map = getActiveBattleMap(campaignId);
  if (!map) {
    return null;
  }
  const token = getTokenByRef(map.id, refId);
  if (!token) {
    return null;
  }
  return { at: { x: token.x, y: token.y }, tokenId: token.id, hidden: token.hidden };
}
