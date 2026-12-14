import { latestEventOfType, publishPersisted } from "@/lib/events";
import { curtainFrom, type TableCurtain } from "@/lib/dm/table-curtain-logic";

export type { TableCurtain };

// The GM's standby screen (the curtain). While it is down, the TV view and
// the players' boards show a standby card in place of the board and the
// scene, so the GM can lay out the next map, move figures and set up a fight
// without the table watching it happen.
//
// It is a curtain, not a secret: what the GM must keep from the players
// stays hidden the way it always has (a hidden token, src/lib/dm/board.ts),
// and the players' own sheets, chat and story stay open behind it. Persisted
// as `table_curtain`, so a late joiner and a reloaded TV find it down.

export function curtainOn(campaignId: string): TableCurtain | null {
  return curtainFrom(latestEventOfType(campaignId, ["table_curtain"])?.payload);
}

// Lowering a lowered curtain changes nothing, and nor does raising a raised one.
export function setCurtain(campaignId: string, down: boolean, by: string): TableCurtain | null {
  const current = curtainOn(campaignId);
  if (Boolean(current) === down) {
    return current;
  }
  const at = Date.now();
  publishPersisted(campaignId, "table_curtain", { down, at, by });
  return down ? { at, by } : null;
}
