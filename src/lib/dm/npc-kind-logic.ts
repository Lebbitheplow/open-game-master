// The creature the record says a tracked NPC is, when they are no person
// (issue 1785): a manticore that joined the party had no stat block of its
// own, so it took the field as the soldier the party's level calls for and
// struck with a sword and a dagger. What they are is read from the table's
// own words: the role, the note on them, or their name.
//
// Pure, so scripts/test-npc-creature.mjs can drive it. The database half is
// src/lib/dm/npc-creature.ts.

import { textKey } from "../language/text-logic.ts";

export type NamedCreature = { name: string; type: string };

// Kinds whose names people go by all the same: Raven the thief, Halvar the
// Wolf, a sergeant called Ghost, "a stubborn old goat". One of these counts
// only where the words say an animal or a companion is meant.
const PEOPLE_GO_BY = new Set(["beast", "undead", "fiend", "fey", "celestial"]);
const KEPT_WORDS = new Set(["tame", "tamed", "trained", "wild", "awakened", "riding", "pet", "companion", "mount", "steed", "familiar", "animal"]);
// What may stand after the creature and leave it one: a griffon mount, a
// manticore cub. A griffon rider is a rider.
const AFTER = new Set(["companion", "mount", "steed", "pet", "familiar", "friend", "ally", "cub", "pup", "guardian"]);
// Where the noun ends and what is said of it begins.
const NOUN_ENDS = /[;:.()]|\s[-\u2013\u2014]\s|\b(?:of|from|by|in|on|at|with|without|who|whose|which|that|made|bound|sworn|to|for)\b/i;

const ARTICLES = new Set(["a", "an", "the", "his", "her", "their", "its", "my", "our"]);

// The creature a run of words ends with, the longest name first, or null:
// "a proud young manticore", "the party's tamed griffon mount". An article
// further in means the words say what somebody does ("keeps a pet wolf",
// "once killed a young red dragon"), not what they are.
function endsWith<Creature extends NamedCreature>(text: string, creatures: readonly Creature[]): Creature | null {
  const said = textKey(text).split(" ").filter(Boolean);
  if (said.some((word, index) => index > 0 && ARTICLES.has(word))) {
    return null;
  }
  while (said.length > 1 && AFTER.has(said.at(-1)!)) {
    said.pop();
  }
  const phrase = ` ${said.join(" ")}`;
  let best: Creature | null = null;
  for (const creature of creatures) {
    const name = textKey(creature.name);
    if (name && phrase.endsWith(` ${name}`) && (!best || name.length > textKey(best.name).length)) {
      best = creature;
    }
  }
  return best;
}

// Read in order: what they do, what is noted of them, what they are called.
// `creatures` is every creature the table knows that is no humanoid.
export function creatureSaidOf<Creature extends NamedCreature>(
  npc: { name: string; aliases?: readonly string[]; role?: string; trait?: string },
  creatures: readonly Creature[],
): Creature | null {
  const role = endsWith((npc.role ?? "").split(NOUN_ENDS)[0], creatures);
  if (role) {
    return role;
  }
  const kept = textKey([npc.role, npc.trait, npc.name].join(" ")).split(" ").some((word) => KEPT_WORDS.has(word));
  // A note runs through its adjectives before it comes to the noun ("proud,
  // battle-scarred manticore").
  // A name may end in it ("Bristle the Manticore").
  const names = [npc.name, ...(npc.aliases ?? [])].map((name) => textKey(name).split(" the ").at(-1) ?? "");
  const said = [...(npc.trait ?? "").split(NOUN_ENDS)[0].split(","), ...names];
  for (const text of said) {
    const found = endsWith(text, creatures);
    if (found && (kept || !PEOPLE_GO_BY.has(found.type))) {
      return found;
    }
  }
  return null;
}
