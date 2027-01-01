// What the exploration rules say about a check before it is rolled: whether
// the party's march allows it at all, and what it must beat when a creature
// contests it. request_roll (src/lib/dm/invoke-roll.ts), group_check and
// check_notice (src/lib/dm/check-tools.ts) ask here.
//
// SRD 5.1, Travel Pace: only a slow pace makes it possible to use stealth;
// a normal or fast pace does not.
// SRD 5.1, Contests: both sides make the check appropriate to their effort
// and compare totals; the higher wins, and a tie leaves the situation as it
// was. A monster's check uses its stat block: a skill it lists, else the
// ability's modifier. A character fighting on the other side (issue 503)
// makes the check as the character it is, the roll any check of theirs is
// (contest-roll.ts rollCharacterCheck: proficiency and expertise, its
// advantage and conditions, its features and effects).

import { recordRoll } from "@/lib/dm/roll-record";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { authoredStealthAtNormal, type AuthoredSheet } from "@/lib/srd/authored-effects";
import { resolveTargetFoe } from "@/lib/dm/sheet-foe";
import { isSheetFoe } from "@/lib/dm/combat-sides-logic";
import { rollCharacterCheck } from "@/lib/dm/contest-roll";
import { checkParts, checkSaid, saidCheckParts } from "@/lib/roll-parts";
import { observersDisadvantaged } from "@/lib/dm/genre-cc-a-checks";
import { charmedBy } from "@/lib/dm/enemy-profile";
import { getSheetById } from "@/lib/db/sheets";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { wornOnChecks } from "@/lib/dm/monster-abilities";
import type { Campaign } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { stealthyAlone } from "@/lib/dm/mt-srd-ranger";
import { getActiveEncounter, getEncounter, getEnemy, type EncounterEnemy } from "@/lib/db/encounters";
import type { DmTurn } from "@/lib/db/dm-turns";
import { d20Expression, rollExpression } from "@/lib/dice";
import { resolveMonster } from "@/lib/bestiary";
import { plannedOpponent } from "@/lib/dm/planned-foes";
import type { EnemyStats, SaveAbility } from "@/lib/bestiary/statblock";
import { mergeAdvantage, rollDerivation } from "@/lib/dm/condition-logic";
import { unknownEnemyRef } from "@/lib/dm/enemy-damage";
import { effectOutcome } from "@/lib/dm/effect-tools";
import { findSkill } from "@/lib/srd";
import type { ToolError } from "@/lib/dm/tool-errors";
import { nothingHidden } from "@/lib/dm/scheme-tools";
import { groundHere } from "@/lib/dm/roll-fields";
import { strictnessShift } from "@/lib/dm/safety-logic";
import { dcForDifficulty } from "@/lib/srd/dc";
import { nearestOpponent, trackedOpponent, unknownOpponent } from "@/lib/dm/tracked-opponent";

// The check a creature makes against a character's, by the character's
// skill: a lie is met by Insight, a sneak by Perception, a shove by
// Athletics. The character's own skill when nothing pairs better.
const OPPOSED: Record<string, string> = {
  deception: "insight",
  persuasion: "insight",
  intimidation: "insight",
  performance: "insight",
  stealth: "perception",
  sleight_of_hand: "perception",
  insight: "deception",
  perception: "stealth",
  investigation: "stealth",
  athletics: "athletics",
  acrobatics: "athletics",
};

const skillId = (text: string | undefined) => (text ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");

// Whether a tie goes to the character. A tie leaves the situation as it was
// (SRD 5.1, Contests), so whoever wants something from the contest has to
// beat the other side: a lie is not seen through, a hider is not found, a
// guard is not fooled. A character who hides is the one it leaves as they
// are: hidden, as the Hide action and the ambush read it (combat-actions.ts,
// encounter-open.ts). Insight was given the tie, and a 10 against a 10 told
// the table what the person was keeping back (#25).
function tieGoesToCharacter(mine: string | null): boolean {
  return mine === "stealth";
}

// Whether the party's march forbids stealth right now: a normal or fast
// pace on the clock, and no fight running. The refusal sentence, or null.
export function marchStealthProblem(
  campaignId: string,
  skill: string | undefined,
  // The one rolling and the land the check names, for a ranger travelling
  // alone in their favored terrain (mt-srd-ranger.ts, Natural Explorer).
  alone?: { roller: { id?: string; name: string; features?: ReadonlyArray<{ name: string }> } | null; terrain?: string },
): ToolError | null {
  if (skillId(skill) !== "stealth") {
    return null;
  }
  const clock = getClock(campaignId);
  const pace = clock.travelPace;
  if (!pace || pace === "slow" || getActiveEncounter(campaignId)) {
    return null;
  }
  // The land is the place's when the call names none (roll-fields.ts).
  if (pace === "normal" && alone && stealthyAlone(alone.roller, alone.terrain ?? groundHere(campaignId)?.terrain, clock.marched ?? [])) {
    return null;
  }
  // The Wolf's aspect moves stealthily at a normal pace (authored "travel").
  if (pace === "normal" && alone?.roller && authoredStealthAtNormal(alone.roller as AuthoredSheet)) {
    return null;
  }
  // Every way the march ends is named, the arrival first: told only of
  // pass_time and a rest, a model whose party had reached the goblin camp
  // called neither and explained the rule to the table for two turns
  // (play-test 2026-12-19).
  return { error: `The party is marching at a ${pace} pace, which leaves no room for stealth (SRD 5.1, Travel Pace). Travel at a slow pace to move stealthily, or let the march end before the Stealth check: move_party to the place they have reached, pass_time or a rest ends it.`, refused: "rules" };
}

// A creature's modifier for a check: the skill its block lists, else the
// ability's modifier.
export function creatureCheckMod(stats: EnemyStats, skill: string | null, ability: SaveAbility): number {
  if (skill) {
    const listed = stats.skills?.[skill.replace(/_/g, " ")] ?? stats.skills?.[skill];
    if (typeof listed === "number") {
      return listed;
    }
  }
  const score = stats.abilities?.[ability];
  if (typeof score === "number") {
    return Math.floor((score - 10) / 2);
  }
  return ability === "dex" ? stats.dexMod ?? 0 : 0;
}

// `own`: the block is theirs, not one lent to somebody with none.
export type Opponent = { name: string; stats: EnemyStats; conditions: string[]; enemyId?: string; sheetId?: string; own?: true };

// The creature a contest names: an enemy of the running fight, or out of one
// a monster by name from the bestiary, or a person the story tracks.
export function contestOpponent(
  campaign: Campaign,
  ref: { enemyId?: string; monster?: string },
): Opponent | ToolError {
  if (ref.enemyId) {
    const encounter = getActiveEncounter(campaign.id);
    const enemy: EncounterEnemy | null = encounter ? resolveTargetFoe(encounter.campaignId, encounter, ref.enemyId) : null;
    if (!enemy) {
      return encounter
        ? unknownEnemyRef(encounter.id, "againstEnemyId", ref.enemyId, "Out of a fight, send againstMonster with the creature's name.")
        : { error: "No fight is running: againstEnemyId names an enemy of a fight. Out of one, send againstMonster with the creature's name.", retry: true };
    }
    if (enemy.status !== "alive") {
      return { error: `${enemy.displayName} is ${enemy.status} and contests nothing.`, retry: true };
    }
    return { name: enemy.displayName, stats: enemy.stats, conditions: enemy.conditions, enemyId: enemy.id, ...(isSheetFoe(enemy) ? { sheetId: enemy.id } : {}) };
  }
  return namedOpponent(campaign, ref.monster ?? "") ?? unknownOpponent(campaign, ref.monster ?? "");
}

// Who a name out of a fight means, or null when nobody known bears it.
function namedOpponent(campaign: Campaign, name: string): Opponent | null {
  const monster = resolveMonster(name, campaign.gameSettings, { userIds: spellAuthorsFor(campaign) });
  if (monster) {
    return { name: monster.reskinName ?? monster.baseName, stats: monster.stats, conditions: [], own: true };
  }
  // A foe the story's plan names answers as the creature made for it: the
  // same one start_encounter fields by that name, so a contest before the
  // fight is rolled against what the party will meet (planned-foes.ts).
  // Someone the story tracks is rolled as the person they are, with or
  // without a stat block of their own (tracked-opponent.ts), which reads the
  // plan's block too: one the plan and the Cast both know answers with both.
  const tracked = trackedOpponent(campaign, name);
  const planned = tracked ? null : plannedOpponent(campaign, name);
  return tracked ?? (planned ? { name: planned.name, stats: planned.stats, conditions: [], own: true } : null);
}

// A contest as the storyteller asked for it, where nobody known bears the
// name it sent. The call was sent back, four times in one campaign for
// "garrison sentry", "sentry", "the watchers on the dune line" and
// "night-walker" (arc run 2026-12-28, #76), for a check the server could
// judge: the person the name nearly has answers it, and with nobody near it
// is rolled against the difficulty sent, moderate when none was, and says so.
// A person at the console is still asked who they meant.
export function contestedBy(
  campaign: Campaign,
  ref: { againstEnemyId?: string; againstMonster?: string; dc?: number },
  byAi: boolean,
): { opponent?: Opponent; dc?: number; note?: string } | ToolError {
  // An enemy's id sent with no fight running names who it was in the fight
  // that had them, and a name sent there is the name it is: with nobody of
  // either on record the check is judged by its DC, as an unknown name is.
  const id = ref.againstEnemyId?.trim() ?? "";
  const inFight = Boolean(id && getActiveEncounter(campaign.id));
  const met = byAi && id && !inFight ? getEnemy(id) : null;
  if (met && getEncounter(met.encounterId)?.campaignId === campaign.id) {
    return { opponent: { name: met.displayName, stats: met.stats, conditions: met.conditions } };
  }
  const name = ref.againstMonster?.trim() || (inFight ? "" : id);
  if (!byAi || inFight || !name) {
    const opponent = contestOpponent(campaign, { enemyId: ref.againstEnemyId, monster: ref.againstMonster });
    return "error" in opponent ? opponent : { opponent };
  }
  const opponent = namedOpponent(campaign, name) ?? nearestOpponent(campaign, name);
  if (opponent) {
    return { opponent };
  }
  const dc = ref.dc ?? dcForDifficulty("moderate", strictnessShift(campaign.gameSettings.gm?.strictness ?? "standard"));
  return {
    dc,
    note: `Nobody known is called "${name}", so nothing rolled against this: it was judged at ${ref.dc === undefined ? "moderate, " : ""}DC ${dc}. For a contest, send againstMonster with a tracked person's exact name, or the nearest bestiary creature (a guard, a noble, a spy).`,
  };
}

export type ContestRoll = { name: string; skill: string; total: number; dc: number; answering: boolean };

// What a tie in the contest leaves, in the words the answer gives it.
export function tieMeans(contest: Pick<ContestRoll, "answering" | "skill">): string {
  if (contest.answering) {
    return "a tie goes to the character";
  }
  return contest.skill === "Deception" ? "the character must beat it: on a tie they cannot tell" : "the character must beat it";
}

// The character a contest is against, as charm reads them.
// `class`, `classes` and `features`: what the roller holds that changes the
// opponent's side (Patient Hands, src/lib/dm/genre-cc-a-checks.ts).
export type Charmable = { name: string; conditions: string[]; conditionMeta?: unknown; class?: string; classes?: CharacterSheet["classes"]; features?: CharacterSheet["features"] };
type CharmMeta = Parameters<typeof charmedBy>[1];

// Rolls the opponent's side of a contest and returns the DC the character's
// check must reach: the opponent's total, plus one when the tie is the
// opponent's (a tie leaves things as they were: tieGoesToCharacter).
export function rollContest(
  campaign: Campaign,
  turn: DmTurn | null,
  opponent: Opponent,
  // `roller`: the character on the other side of the contest, whose charm
  // by the opponent gives the opponent's social check advantage.
  input: { skill?: string; ability?: SaveAbility; contestSkill?: string; hiding?: boolean; roller?: Charmable | null },
): ContestRoll {
  const mine = skillId(input.skill) || null;
  const theirs = skillId(input.contestSkill) || (input.hiding ? "stealth" : mine ? OPPOSED[mine] ?? mine : null);
  const ability = ((theirs ? findSkill(theirs)?.ability : null) ?? input.ability ?? "str") as SaveAbility;
  const label = theirs ? (findSkill(theirs)?.name ?? theirs) : ability.toUpperCase();
  const answering = tieGoesToCharacter(mine);
  // "The charmer has advantage on any ability check to interact socially
  // with the creature" (SRD 5.1, Charmed): the opponent's Charisma side of
  // the contest, when it charmed the character it contests. Before, only
  // the character's own check against a creature they charmed counted.
  const opponentRef = opponent.sheetId ?? opponent.enemyId;
  const charmer = Boolean(input.roller && opponentRef && charmedBy(input.roller.conditions, input.roller.conditionMeta as CharmMeta, opponentRef));
  // Patient Hands: the creature watching the grifter's hands rolls at disadvantage.
  const hardToCatch = observersDisadvantaged(input.roller, mine);
  const asSheet = opponent.sheetId ? getSheetById(opponent.sheetId) : null;
  if (asSheet) {
    const checked = rollCharacterCheck(
      campaign,
      asSheet,
      { ...(theirs ? { skill: theirs } : { ability }), ...(charmer && input.roller ? { charmedTarget: input.roller.name } : {}), ...(hardToCatch ? { advantage: "disadvantage" as const } : {}) },
      checkSaid(theirs ? "contest" : "contest_ability", { named: true }),
      turn,
    );
    const total = checked.autoFailed ? 0 : checked.total;
    return { name: opponent.name, skill: label, total, dc: Math.max(1, answering ? total : total + 1), answering };
  }
  const derivation = rollDerivation(opponent.conditions, "skill_check", ability);
  // Exhaustion's first level costs every ability check disadvantage, a
  // creature's as a character's (src/lib/dm/monster-abilities.ts).
  const worn = wornOnChecks(opponent.conditions, ability);
  // A check effect set on an enemy of the fight (set_effect) rides its side.
  const effect = opponent.enemyId ? effectOutcome(campaign.id, { kind: "enemy", id: opponent.enemyId }, "check") : null;
  const advantage = mergeAdvantage([
    ...derivation.sources,
    ...(charmer && ability === "cha" ? ["advantage" as const] : []),
    ...(worn ? ["disadvantage" as const] : []),
    ...(hardToCatch ? ["disadvantage" as const] : []),
    ...(effect?.advantage ? ["advantage" as const] : []),
    ...(effect?.disadvantage ? ["disadvantage" as const] : []),
  ]);
  const modifier = creatureCheckMod(opponent.stats, theirs, ability) + (effect?.bonus ?? 0);
  // A creature of the fight's side is tagged as its check (a watch stop's
  // number, foresight-saves.ts); a named person outside it is not watched.
  const outcome = derivation.autoFail ? null : rollExpression(d20Expression(modifier, advantage), undefined, opponent.enemyId ? { purpose: { roller: "enemy", kind: "check", who: opponent.name } } : {});
  const total = outcome?.total ?? 0;
  if (outcome) {
    // Behind the screen: sent whole to the seats that may read it and to no
    // other, and kept in the log every seat may replay with its number taken
    // out (src/lib/table-delivery.ts).
    recordRoll({
      campaignId: campaign.id,
      characterId: null,
      requestedBy: "dm",
      kind: "skill_check",
      // A creature of the fight by its id; a monster named out of one by its
      // name alone.
      parts: saidCheckParts(checkParts(theirs ? { skill: theirs } : { ability }), checkSaid(theirs ? "contest" : "contest_ability"), { kind: "enemy", ...(opponent.enemyId ? { id: opponent.enemyId } : {}), name: opponent.name }),
      ...(advantage === "none" ? {} : { advantage }),
      result: outcome,
      visibility: "dm",
      turn,
      // Thrown here, on the server's dice.
      landing: null,
    });
  }
  return { name: opponent.name, skill: label, total, dc: Math.max(1, answering ? total : total + 1), answering };
}

type GatedArgs = {
  kind: string;
  skill?: string;
  ability?: SaveAbility;
  dc?: number;
  againstEnemyId?: string;
  againstMonster?: string;
  contestSkill?: string;
  terrain?: string;
};

// request_roll's gate: a Stealth check refused during a normal or fast
// march, and the creature a contested check is against, found but not yet
// rolled. Its side is thrown by throwGatedContest once nothing can refuse the
// character's own roll: thrown here, it was on the table and on the turn
// before the later refusals, so a refused call ("Nothing was rolled") the
// model sent again threw the creature's die again, and the character's own
// check never landed (issue 1028).
export function applyRollGates<A extends GatedArgs>(
  campaign: Campaign,
  args: A,
  // The character rolling, for a ranger travelling alone (Natural Explorer).
  roller: (Charmable & { id?: string; features?: ReadonlyArray<{ name: string }> }) | null = null,
  // The storyteller's call (contestedBy).
  byAi = false,
): { args: A; opponent?: Opponent; note?: string } | ToolError {
  if (args.kind === "skill_check") {
    const marching = marchStealthProblem(campaign.id, args.skill, { roller, terrain: args.terrain });
    if (marching) {
      return marching;
    }
  }
  if (!args.againstEnemyId && !args.againstMonster) {
    return { args };
  }
  // An attack asked for as a roll against a creature. Told only that a contest
  // is a skill check, a model asked to cut a sleeping sentry's throat sent the
  // same call three times and then told the killing with no dice (issue 1686).
  if (args.kind === "attack" || args.kind === "damage") {
    return {
      error: getActiveEncounter(campaign.id)
        ? "An attack on a creature in the fight is pc_attack, which rolls to hit and deals the damage. Nothing was rolled."
        : `An attack on ${args.againstMonster ?? "a creature"} starts a fight, even on someone asleep or unaware: call start_encounter with them in enemies (ambush "party" when the heroes strike from hiding), then the attack is pc_attack. Nothing was rolled, and no blow has landed.`,
      retry: true,
    };
  }
  if (args.kind !== "skill_check" && args.kind !== "ability_check") {
    return { error: "A contest is a skill or ability check: send kind skill_check (or ability_check) with againstEnemyId or againstMonster.", retry: true };
  }
  const found = contestedBy(campaign, args, byAi);
  if ("error" in found) {
    return found;
  }
  // Insight on someone who hides nothing is no contest: there is no lie to
  // set a Deception against, and an honest person who rolled well was told as
  // hiding something (#25). Read against the DC sent, moderate when none was.
  if (byAi && found.opponent && !args.againstEnemyId && skillId(args.skill) === "insight" && !skillId(args.contestSkill) && nothingHidden(campaign, found.opponent.name)) {
    const dc = args.dc ?? dcForDifficulty("moderate", strictnessShift(campaign.gameSettings.gm?.strictness ?? "standard"));
    return {
      args: { ...args, dc },
      note: `Nothing on record says ${found.opponent.name} hides anything, so this was read against DC ${dc}, with no Deception rolled. If they are lying now, send contestSkill "deception".`,
    };
  }
  return { args: found.dc !== undefined ? { ...args, dc: found.dc } : args, ...(found.opponent ? { opponent: found.opponent } : {}), ...(found.note ? { note: found.note } : {}) };
}

// The opponent's side of the contest applyRollGates found, thrown once the
// character's roll is sure to be made, and the DC it sets for that roll.
export function throwGatedContest<A extends GatedArgs>(
  campaign: Campaign,
  turn: DmTurn | null,
  args: A,
  opponent: Opponent,
  // The character rolling, whose charm by the opponent gives its social check advantage.
  roller: Charmable | null = null,
): { args: A; contest: ContestRoll } {
  const contest = rollContest(campaign, turn, opponent, {
    skill: args.kind === "skill_check" ? args.skill : undefined,
    ability: args.ability,
    contestSkill: args.contestSkill,
    roller,
  });
  return { args: { ...args, dc: contest.dc }, contest };
}
