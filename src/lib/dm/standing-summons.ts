// The companions a feature keeps on the board as summoned allies, made once
// out of a fight by the feature's own free spend (use_resource) and kept until
// they fall or are rebuilt: the Battle Smith's steel defender
// (summon-defender.ts), the packmaster's bonded beast
// (genre-b-post-apocalyptic-beast.ts), the rigger's drones, the vermin lord's
// dire rat (genre-a-summons.ts) and the machinist's clockwork familiar
// (genre-gb-familiars.ts). GAME STATE showed one only once it existed, so a
// character made with the feature went without it, and without the reactions
// and cards that need it, until a player thought to ask. Each name is both
// the spend that makes it and the summon record it leaves.

import { authoredSpendFor } from "@/lib/srd/authored-effects";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { summonsOf } from "@/lib/dm/summon-store";
import { STEEL_DEFENDER } from "@/lib/dm/summon-defender";
import { BONDED_BEAST } from "@/lib/dm/genre-b-post-apocalyptic-beast";
import { DIRE_RAT, DRONES } from "@/lib/dm/genre-a-summons";
import { FAMILIAR as CLOCKWORK_FAMILIAR } from "@/lib/dm/genre-gb-familiars";

export const STANDING_SUMMONS = [STEEL_DEFENDER, BONDED_BEAST, DRONES, DIRE_RAT, CLOCKWORK_FAMILIAR];

// One GAME STATE line for each standing companion the sheet's features make
// and none of which is out.
export function owedSummonLines(sheet: CharacterSheet): string[] {
  return STANDING_SUMMONS.filter((name) => authoredSpendFor(sheet, name) && summonsOf(sheet.campaignId, sheet.id, name).length === 0).map(
    (name) =>
      `  ${name}: ${sheet.name} has none out yet. It is made out of a fight with use_resource "${name}", which spends no use: at the next calm moment ask the player, then make it before narrating it.`,
  );
}
