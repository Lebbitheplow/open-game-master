import type { TurnTie } from "@/lib/dm/save-effect";

// How long a condition a monster lays lasts, as one choice in the monster
// editor (src/app/workshop/bestiary/LastsPicker.tsx): a number of rounds, a
// turn's start or end (a ghoul's paralysis "until the end of its next turn"
// is the target's, a shield's "until the start of its next turn" the
// creature's own), or a long rest (a succubus's kiss). The engine reads
// three fields for it (save-effect.ts rounds, until, untilLongRest); the
// editor offered only rounds, so a block written by hand could not say the
// other two, which the engine runs. Pure.

export type Lasting = { rounds?: number; until?: TurnTie; untilLongRest?: boolean };

export const LASTS_CHOICES = ["rounds", "start:source", "end:source", "start:target", "end:target", "longRest"] as const;
export type LastsChoice = (typeof LASTS_CHOICES)[number];

export function lastsChoice(value: Lasting): LastsChoice {
  if (value.untilLongRest) {
    return "longRest";
  }
  if (value.until) {
    return `${value.until.edge}:${value.until.whose}` as LastsChoice;
  }
  return "rounds";
}

// The fields a choice writes: the others cleared, so a block never says two
// ends at once. Rounds keep what was set.
export function lastsPatch(choice: LastsChoice, value: Lasting): Lasting {
  if (choice === "longRest") {
    return { rounds: undefined, until: undefined, untilLongRest: true };
  }
  if (choice === "rounds") {
    return { rounds: value.rounds, until: undefined, untilLongRest: undefined };
  }
  const [edge, whose] = choice.split(":") as [TurnTie["edge"], TurnTie["whose"]];
  return { rounds: undefined, until: { edge, whose }, untilLongRest: undefined };
}
