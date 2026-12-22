// What follows a character's level out of their own sheet, once a level-up
// has landed: the standing companions they made (standing-summons-level.ts)
// and the infusions they laid, in whoever's hands (infuse-item.ts). The
// level-up builder (src/lib/srd/level-up.ts) writes only the sheet it
// levels, so these waited for the next time each was built or laid. Called
// by the player's level-up (POST /api/campaigns/[id]/sheet) and a
// companion's (src/lib/dm/mutations.ts award_xp). Returns a line for each
// companion whose numbers moved.

import { feedItemGrowth } from "@/lib/dm/item-growth";
import type { Campaign } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { getSheetById } from "@/lib/db/sheets";
import { refreshInfusionLevels, settleInfusions } from "@/lib/dm/infuse-item";
import { rescaleStandingSummons } from "@/lib/dm/standing-summons-level";
import { classLevelOf } from "@/lib/srd/trait-rules";

export function afterLevelUp(campaign: Campaign, sheetId: string): string[] {
  const sheet = getSheetById(sheetId);
  if (!sheet) {
    return [];
  }
  const lines = rescaleStandingSummons(campaign, sheet);
  // A growing item fed by its holder's levels (src/lib/dm/item-growth.ts).
  for (const grown of feedItemGrowth(campaign, sheet.id, { on: "level", levels: 1 })) {
    if (grown.reached) lines.push(`${grown.reached} grows.`);
  }
  if (classLevelOf(sheet, "artificer") > 0) {
    refreshInfusionLevels(campaign, sheet);
    // A level may trade an infusion the artificer knew for another: the one
    // forgotten ends now, not at the clock's next move.
    const now = getClock(campaign.id).instant;
    settleInfusions(campaign, now, now);
  }
  return lines;
}
