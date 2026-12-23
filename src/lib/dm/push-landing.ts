import type { Campaign } from "@/lib/db/campaigns";
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { getActiveBoard } from "@/lib/db/encounters";
import type { XY } from "@/lib/battlemap/types";
import { pushedIntoPit, settleDrops } from "@/lib/dm/drops";
import { partsAfterMove } from "@/lib/dm/moving-parts";

// What the ground does to a creature a push, a pull or a throw has just set
// down: an open pit is fallen into, a plate, a rotten floor or a trapdoor goes
// off as it would under a step, and the drop takes whoever is out over it.
// The pit first, before a trapdoor opens one under them and drops them
// itself. `path`: the squares it was shoved across along the ground, for a
// trapdoor on the way; absent, only where it came down counts.
export function landPush(campaign: Campaign, refId: string, from: XY, path?: XY[]): string[] {
  const board = getActiveBoard(campaign.id);
  const map = board ? getBattleMapForEncounter(board.id) : null;
  const token = map ? getTokenByRef(map.id, refId) : null;
  if (!token) {
    return settleDrops(campaign);
  }
  return [
    ...pushedIntoPit(campaign, refId, from),
    ...partsAfterMove(campaign, { kind: token.refId === refId ? token.kind : "enemy", refId }, from, path ?? [{ x: token.x, y: token.y }], { forced: true }),
    ...settleDrops(campaign),
  ];
}
