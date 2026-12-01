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
import { FAMILIAR as CLOCKWORK_FAMILIAR, JUGGERNAUT } from "@/lib/dm/genre-gb-familiars";

// `standsAs`: what the companion becomes for a while and is still out as.
// The Great Work Walks merges the clockwork familiars into its juggernaut for
// 10 minutes, and building them again would take the juggernaut off the
// board (genre-gb-familiars.ts).
const STANDING: Array<{ name: string; standsAs?: string }> = [
  { name: STEEL_DEFENDER },
  { name: BONDED_BEAST },
  { name: DRONES },
  { name: DIRE_RAT },
  { name: CLOCKWORK_FAMILIAR, standsAs: JUGGERNAUT },
];

export const STANDING_SUMMONS = STANDING.map((entry) => entry.name);

// One GAME STATE line for each standing companion the sheet's features make
// and none of which is out.
export function owedSummonLines(sheet: CharacterSheet): string[] {
  const out = (spell: string | undefined) => Boolean(spell) && summonsOf(sheet.campaignId, sheet.id, spell).length > 0;
  return STANDING.filter((entry) => authoredSpendFor(sheet, entry.name) && !out(entry.name) && !out(entry.standsAs)).map(
    ({ name }) =>
      `  ${name}: ${sheet.name} has none out yet. It is made out of a fight with use_resource "${name}", which spends no use: at the next calm moment ask the player, then make it before narrating it.`,
  );
}
