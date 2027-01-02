// Which of a character's reactions answer a hit itself, as the calls that
// take them name them: the stop that asks before the damage is rolled
// (reaction-at-hit.ts), the stop before the GM's next call (reaction-stop.ts)
// and the engine's refusal of one already let go (reaction-tools.ts) read the
// one table (reaction-kinds.ts) through here.

import type { Campaign } from "@/lib/db/campaigns";
import { spellEngineName, spellFactsFor } from "@/lib/content";
import { answerKey } from "@/lib/dm/last-hit";
import { atTheHit, atTheHitDoes } from "@/lib/dm/reaction-kinds";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { authoredReactionNamed, heldReaction } from "@/lib/srd/authored-effects";

// The reaction's name when it answers the hit itself, or null. An authored one
// is read by what it does, and a table's own copy of a spell as the spell it
// runs as, which is how the Hand's cards know them too.
export function hitAnswer(campaign: Campaign, sheet: CharacterSheet, feature: string): string | null {
  const name = feature.trim();
  const authored = heldReaction(sheet, name) ?? authoredReactionNamed(name.replace(/\s*\(.*$/, ""));
  if (authored) {
    return atTheHitDoes(authored.reaction.does) ? authored.reaction.name : null;
  }
  const authors = spellAuthorsFor(campaign);
  const spell = spellFactsFor(name, authors);
  const runsAs = spell?.castingTime === "reaction" ? spellEngineName(spell.name, authors) : name;
  return atTheHit(runsAs) ? runsAs : null;
}

// How a swing keeps that this reaction was offered at the hit
// (last-hit.ts SwingRecord.asked).
export function askedKey(reaction: string, holderId: string): string {
  return answerKey(textKey(reaction), holderId);
}
