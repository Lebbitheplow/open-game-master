// What each level of fatigue and strife does, and rattled and doomed, as rows
// of the one condition registry (src/lib/srd/condition-effects.ts). One row a
// level, each holding everything the levels under it do, so the engines read
// a level as they read any other condition. The effects are Level Up:
// Advanced 5th Edition's (a5e.tools, CC BY 4.0): fatigue wears the body, as
// strife does the mind.
//
// Two levels bring something a row cannot hold, and src/lib/dm/level-up-tracks.ts
// brings it as the level is reached: strife 5 and 7 a madness, fatigue 7 doom.
// Types are imported as types only, so the files do not load each other.

import type { ConditionEffectRow, SaveAbilityId } from "@/lib/srd/condition-effect-types";
import { DOOMED, RATTLED, TRACK_MAX, type LevelTrack } from "@/lib/srd/level-up-logic";

const BODY: SaveAbilityId[] = ["str", "dex", "con"];
const MIND: SaveAbilityId[] = ["int", "wis", "cha"];

type Step = { says: string; does: Partial<ConditionEffectRow> };
type RollKind = "check" | "attack" | "save";

const worse = (kinds: RollKind[], abilities: SaveAbilityId[]): NonNullable<ConditionEffectRow["disadvantageOn"]> =>
  kinds.flatMap((kind) => abilities.map((ability) => ({ kind, ability })));

const FATIGUE: Step[] = [
  { says: "cannot Dash", does: { noDash: true } },
  { says: "disadvantage on Strength, Dexterity and Constitution checks", does: { disadvantageOn: worse(["check"], BODY) } },
  { says: "speed halved, no fast travel pace", does: { speedMultiplier: 0.5, paceCap: "normal" } },
  { says: "disadvantage on attack rolls and saves with Strength, Dexterity or Constitution, no pace but a slow one", does: { disadvantageOn: worse(["check", "attack", "save"], BODY), paceCap: "slow" } },
  { says: "half their hit dice cannot be spent", does: { halvedHitDice: true } },
  { says: "speed 5 feet, no travel on foot", does: { speedCap: 5, paceCap: "none" } },
  { says: "doomed", does: {} },
];

const STRIFE: Step[] = [
  { says: "disadvantage on Intelligence, Wisdom and Charisma checks", does: { disadvantageOn: worse(["check"], MIND) } },
  { says: "disadvantage on saves to keep concentration", does: { concentrationDisadvantage: true } },
  { says: "an action or a bonus action each turn, not both", does: { eitherAction: true } },
  { says: "disadvantage on attack rolls and saves with Intelligence, Wisdom or Charisma", does: { disadvantageOn: worse(["check", "attack", "save"], MIND) } },
  { says: "a short-term madness as the level is reached", does: {} },
  { says: "casts no spell but a cantrip", does: { cantripsOnly: true } },
  { says: "an indefinite madness as the level is reached", does: {} },
];

const TITLES: Record<LevelTrack, string> = { fatigue: "Fatigue", strife: "Strife" };

function rows(track: LevelTrack, steps: Step[]): ConditionEffectRow[] {
  return steps.slice(0, TRACK_MAX).map((_, index) => {
    const reached = steps.slice(0, index + 1);
    return {
      id: `${track}_${index + 1}`,
      match: [`${track} ${index + 1}`],
      summary: `${TITLES[track]} ${index + 1} of ${TRACK_MAX}: ${reached.map((step) => step.says).join("; ")}.`,
      ...Object.assign({}, ...reached.map((step) => step.does)),
    };
  });
}

export const LEVEL_UP_CONDITION_EFFECTS: ConditionEffectRow[] = [
  ...rows("fatigue", FATIGUE),
  ...rows("strife", STRIFE),
  {
    id: "rattled",
    match: [RATTLED],
    summary: "Rattled: cannot take reactions.",
    noReactions: true,
  },
  {
    id: "doomed",
    match: [DOOMED],
    summary: "Doomed: they die when the time runs out, unless magic as strong as a 7th-level spell ends it first.",
  },
];
