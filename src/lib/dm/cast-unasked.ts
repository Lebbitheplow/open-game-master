// A player's hero does not cast a spell nobody asked for (full arc run
// 2026-12-28, #62): Wren's player wrote "I look at the plates in the frames
// as we pass", and the GM had her lay Guidance on Ode, a spell cast the turn
// before by its player's own card. Out of a fight only: in one, the hero's
// own turn is held to its player's words already (player-word.ts
// characterCallUnasked).
//
// Refused once a turn for each spell. Words that ask for magic without naming
// it ("I pray over her wounds") are the model's to read, so a call sent again
// with them as its reason stands (the same call word for word is answered as
// any repeat is: refused-calls-logic.ts sameCallAnswer). A player who wrote
// nothing since the GM spoke is not this either, since the scene may have been
// carried on for them.
import { spellFactsFor } from "@/lib/content";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { aiPlaysSheet } from "@/lib/dm/companion-command";
import { spellNamesAt } from "@/lib/dm/cast-asked";
import { spellHeldProblem } from "@/lib/dm/cast-rules";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import type { ToolError } from "@/lib/dm/tool-errors";
import { playerLinesSinceDm } from "@/lib/dm/turn-context";
import { containsPhrase, textKey, words } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

const ASKS_FOR_MAGIC = /(?<!\p{L})(?:cast|spell|magic|heal|bless|pray|prayer|chant|ritual|conjur|summon|enchant|incant|invoke|mend|cure)\p{L}*/iu;

// "Yes, do it." answers what the GM just offered, a spell as much as anything.
const SHORT_ANSWER = 5;

export function castUnasked(campaign: Campaign, turn: Pick<DmTurn, "actor" | "conversation" | "createdAt">, sheet: CharacterSheet | undefined, spell: string): ToolError | null {
  const fight = getActiveEncounter(campaign.id);
  if (turn.actor !== "ai" || !sheet || !spell.trim() || campaign.gameSettings.tableLanguage !== "english" || aiPlaysSheet(campaign, sheet) || (fight && fight.kind !== "scene")) {
    return null;
  }
  // A feature sent as a spell, and a spell the hero does not have, have a more
  // useful answer of their own.
  const facts = spellFactsFor(spell, spellAuthorsFor(campaign));
  if (!facts || spellHeldProblem(sheet, spell, facts)) {
    return null;
  }
  const lines = playerLinesSinceDm(campaign.id).filter((line) => Date.parse(line.createdAt) <= Date.parse(turn.createdAt));
  const own = lines.filter((line) => line.characterId === sheet.id);
  const names = spellNamesAt(campaign, spell);
  if (!own.length || own.some((line) => line.intent || words(line.content).length <= SHORT_ANSWER || ASKS_FOR_MAGIC.test(line.content)) || lines.some((line) => (line.intent?.spell && textKey(line.intent.spell) === textKey(spell)) || names.some((name) => containsPhrase(line.content, name)))) {
    return null;
  }
  const refusal = `${sheet.name}'s player did not ask for ${spell}, so it was not cast and nothing was spent.`;
  if (turn.conversation.some((message) => message.role === "tool" && String(message.content).includes(JSON.stringify(refusal).slice(1, -1)))) {
    return null;
  }
  return { error: `${refusal} What a hero casts is their player's to choose: tell what they did write, and never that ${sheet.name} cast it. If their words do ask for this magic in another way, send it again with those words as the reason.`, retry: true };
}
