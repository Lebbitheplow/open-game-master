import { resolveMonster } from "@/lib/bestiary";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, listEnemies } from "@/lib/db/encounters";
import { tableAuthors } from "@/lib/db/homebrew";
import { languagesInPlay, languagesParts } from "@/lib/dm/table-languages-logic";
import { blockText, type BlockParts } from "@/lib/dm/block-parts-logic";
import { monsterStatsLanguages } from "@/lib/homebrew/data-refs";
import { readLanguage } from "@/lib/homebrew/language-data";
import { languagesOnShelves } from "@/lib/language/table-dictionaries";
import { textKey } from "@/lib/language/text-logic";
import type { Listener } from "@/lib/language/understands-logic";

// The table's own languages that bear on this turn, for the GM
// (table-languages-logic.ts says when). A table that keeps none is done
// after one read of its shelf.
export function languagesBlockFor(campaign: Campaign, input: Parameters<typeof languagesPartsFor>[1]): string {
  const parts = languagesPartsFor(campaign, input);
  return parts ? blockText(parts) : "";
}

// The same block in its parts (block-parts-logic.ts).
export function languagesPartsFor(
  campaign: Campaign,
  input: {
    heroes: Array<Listener & { name: string }>;
    text: string;
    npcs: Array<{ name: string; location?: string | null; statBlock?: string | null }>;
    place: string;
    // An out-of-character answer is read by everyone, so it is not told who
    // here speaks what.
    forTable: boolean;
  },
): BlockParts | null {
  const authors = tableAuthors(campaign.id);
  const languages = languagesOnShelves(authors).map((entry) => ({ name: entry.name, ...readLanguage(entry.data) }));
  if (!languages.length) {
    return null;
  }
  const encounter = input.forTable ? null : getActiveEncounter(campaign.id);
  const foes = encounter
    ? listEnemies(encounter.id)
        .filter((enemy) => enemy.status === "alive")
        .map((enemy) => ({ name: enemy.displayName, line: monsterStatsLanguages(enemy.stats) }))
    : [];
  const cast = input.forTable
    ? []
    : input.npcs
        .filter((npc) => npc.statBlock && npc.location && textKey(npc.location) === textKey(input.place))
        .map((npc) => ({ name: npc.name, line: monsterStatsLanguages(resolveMonster(npc.statBlock ?? "", campaign.gameSettings, { userIds: authors })?.stats) }));
  return languagesParts(
    languagesInPlay({ languages, text: input.text, here: [...foes, ...cast] }),
    input.heroes,
  );
}
