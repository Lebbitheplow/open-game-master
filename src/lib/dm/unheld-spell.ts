// A spell a player casts in their own words that their hero does not have
// (full arc run 2026-12-28, #63): "Ode casts Detect Magic if she has it" got
// no answer in the story, or one about lists and sheets in the story's voice.
// The server says it plainly at the table, and the narrator is told that it
// did, so the telling only goes on. Nothing here for a card, whose refusal the
// engine words, nor for a scroll, an item or a feature that casts it.
//
// The names are read in English, as sheets and the content store hold them,
// after the English word or, at another table, wherever the line casts it.
import { cardAlone } from "@/lib/dm/typed-words-logic";
import { spellFactsFor } from "@/lib/content";
import type { Campaign } from "@/lib/db/campaigns";
import type { CampaignMessage } from "@/lib/db/messages";
import { spellNamesAt } from "@/lib/dm/cast-asked";
import { spellHeldProblem } from "@/lib/dm/cast-rules";
import { tableT } from "@/lib/dm/lend-character";
import { isOocAnswer } from "@/lib/dm/ooc-question";
import { onlyAsksOrListens } from "@/lib/dm/player-word-logic";
import { castElsewhere } from "@/lib/dm/sheet-name-logic";
import { castDeclared } from "@/lib/dm/slotless-cast-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { containsPhrase } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

const CASTS = /(?<!\p{L})cast(?:s|ing)?\s+(?:an?\s+|the\s+|my\s+|her\s+|his\s+|their\s+)?/giu;
const LONGEST_NAME = 5;

function namedAfterCast(text: string, authors: string[]): string[] {
  return [...text.matchAll(CASTS)].flatMap((match) => {
    const words = /^[^.!?,;:"“”\n]*/u.exec(text.slice(match.index + match[0].length))?.[0].trim().split(/\s+/).slice(0, LONGEST_NAME) ?? [];
    for (let length = words.length; length > 0; length -= 1) {
      const facts = spellFactsFor(words.slice(0, length).join(" "), authors);
      if (facts) {
        return [facts.name];
      }
    }
    return [];
  });
}

export type UnheldSpell = { name: string; spell: string };

export function unheldSpells(campaign: Campaign, sheetsById: ReadonlyMap<string, CharacterSheet>, lines: readonly CampaignMessage[]): UnheldSpell[] {
  const authors = spellAuthorsFor(campaign);
  const found: UnheldSpell[] = [];
  for (const line of lines) {
    const sheet = line.characterId ? sheetsById.get(line.characterId) : undefined;
    if (!sheet || cardAlone(line.intent) || isOocAnswer(line.content) || onlyAsksOrListens(line.content)) {
      continue;
    }
    for (const spell of new Set(namedAfterCast(line.content, authors))) {
      const facts = spellFactsFor(spell, authors);
      const lacks = (ritual: boolean) => {
        const problem = spellHeldProblem(sheet, spell, facts, { ritual });
        return problem !== null && "refused" in problem;
      };
      const carried = castElsewhere(sheet, spell, spell) || sheet.equipment.some((item) => containsPhrase(item.name, spell));
      if (facts && !carried && lacks(false) && (!facts.ritual || lacks(true)) && castDeclared(spellNamesAt(campaign, spell), [line], "english") && !found.some((entry) => entry.name === sheet.name && entry.spell === spell)) {
        found.push({ name: sheet.name, spell });
      }
    }
  }
  return found;
}

export const unheldLine = (campaign: Campaign, { name, spell }: UnheldSpell) => tableT(campaign)("{name} does not have {spell} ready, so it is not cast and nothing is spent.", { name, spell });

export function unheldNote(spells: readonly UnheldSpell[]): string {
  const each = spells.map(({ name, spell }) => `${name} does not have ${spell}`).join("; ");
  return `[System] A spell a player named is not on their sheet: ${each}. The table has been told so and nothing is spent. Do not cast it and do not explain it in the story: tell what comes of the rest of what they did, or of what they do without it.`;
}
