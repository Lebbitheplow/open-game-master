import { resolveMonster } from "@/lib/bestiary";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, listEnemies } from "@/lib/db/encounters";
import { listHomebrew, tableAuthors } from "@/lib/db/homebrew";
import { languagesBlock, languagesInPlay } from "@/lib/dm/table-languages-logic";
import { monsterStatsLanguages } from "@/lib/homebrew/data-refs";
import { readLanguage } from "@/lib/homebrew/language-data";
import { textKey } from "@/lib/language/text-logic";

// The table's own languages that bear on this turn, for the GM
// (table-languages-logic.ts says when). A table that keeps none is done
// after one read of its shelf.
export function languagesBlockFor(
  campaign: Campaign,
  input: {
    heroes: Array<{ name: string; proficiencies: { languages: string[] } }>;
    text: string;
    npcs: Array<{ name: string; location?: string | null; statBlock?: string | null }>;
    place: string;
    // An out-of-character answer is read by everyone, so it is not told who
    // here speaks what.
    forTable: boolean;
  },
): string {
  const authors = tableAuthors(campaign.id);
  const seen = new Set<string>();
  const languages = authors
    .flatMap((author) => listHomebrew(author, "language"))
    .filter((entry) => !seen.has(textKey(entry.name)) && Boolean(seen.add(textKey(entry.name))))
    .map((entry) => ({ name: entry.name, ...readLanguage(entry.data) }));
  if (!languages.length) {
    return "";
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
  return languagesBlock(
    languagesInPlay({ languages, text: input.text, here: [...foes, ...cast] }),
    input.heroes.map((hero) => ({ name: hero.name, languages: hero.proficiencies.languages })),
  );
}
