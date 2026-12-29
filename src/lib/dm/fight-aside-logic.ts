// A line said out of turn in a fight.
//
// Tables let a player shout a line while somebody else acts: "Louder, lass!
// It hates that!" was refused "It is Ilvane Merrow's turn in the initiative
// order. Use OOC for table talk" (arc run 2026-12-26, F190), and table talk
// is not what the hero says. The maintainer's ruling: a short spoken line,
// speech only, is taken out of turn, shown to the table, spends nothing and
// starts no GM turn of its own. The GM reads it with the next turn that
// runs, as a thing said.
//
// It is stored as the player's line with a mark on it (`aside`, on the
// reaction intent a typed reaction already carries, intent-logic.ts), so
// every reader that passes over a reaction passes over it too: it is no word
// on the speaker's own turn, no card to resolve or give back, and nothing a
// turn waits on.
//
// Pure: the names helper and nothing else.
import { isConditionNamed } from "@/lib/srd/feature-names";

// Short enough to be a breath, long enough for a sentence or two.
export const ASIDE_MAX_CHARS = 200;

export const ASIDE_INTENT = { card: "reaction", aside: true } as const;

// The conditions under which nobody speaks (SRD 5.1, Conditions: a paralyzed
// or petrified creature "can't move or speak", an unconscious one is unaware
// of its surroundings; a stunned one "can speak only falteringly", which is
// still speech).
const SPEECHLESS = ["unconscious", "paralyzed", "petrified"];

export type AsideProblem = "not_in_fight" | "down" | "speechless" | "long";

// Why this hero cannot say a line out of turn now, or null when they can.
export function asideProblem(input: { inFight: boolean; currentHp: number; conditions: readonly string[]; length: number }): AsideProblem | null {
  if (!input.inFight) {
    return "not_in_fight";
  }
  if (input.currentHp <= 0) {
    return "down";
  }
  if (input.conditions.some((entry) => SPEECHLESS.some((name) => isConditionNamed(entry, name)))) {
    return "speechless";
  }
  return input.length > ASIDE_MAX_CHARS ? "long" : null;
}

// What the GM reads under the line (intent-logic.ts describeIntent).
export function asideNote(characterId: string | null): string {
  return `[Said out of turn${characterId ? ` by characterId=${characterId}` : ""}: speech only. It is no action and spends nothing; whoever it was said to has heard it.]`;
}
