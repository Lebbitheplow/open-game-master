// request_roll's arguments: the schema every caller parses them with, and the
// DC they come to at this table. Split from rolls.ts, which re-exports all
// three and resolves the roll itself.

import { z } from "zod";
import { normalizeAbility, normalizeSkill } from "@/lib/dm/arg-coerce";
import { dcForDifficulty, normalizeDifficulty } from "@/lib/srd/dc";
import { CREATURE_TYPES } from "@/lib/bestiary/creature-type";
import { CHECK_ABOUT, CHECK_LIGHTS, CHECK_SENSES, NATURAL_TERRAINS, NONE, SAVE_AGAINST } from "@/lib/dm/roll-about";
import { ADVANTAGE_SOURCES } from "@/lib/dm/pc-attack-options";
import { fittedText } from "@/lib/dm/fitted-text";
import { textKey } from "@/lib/language/text-logic";
import { findSkill } from "@/lib/srd";
import { ABILITIES } from "@/lib/schemas/abilities";
import { ABILITY_NAMES } from "@/lib/srd/legality/types";

// A check: what it is about, for the features keyed to it (Favored Enemy,
// Stonecunning, Stone Camouflage, Actor, Dungeon Delver...): the
// circumstance, the creature by its rules name (a type, or a humanoid race),
// the terrain, and the sense it needs (a blinded or deafened character fails
// it). src/lib/dm/roll-about.ts. request_roll's and group_check's.
export const CHECK_KEY_FIELDS = {
  about: z.enum([...CHECK_ABOUT, NONE]).optional(),
  creature: z.string().trim().max(40).optional(),
  terrain: z.enum([...NATURAL_TERRAINS, NONE]).optional(),
  by: z.enum([...CHECK_SENSES, NONE]).optional(),
  // The light on what a check by sight looks at, where it differs from the
  // roller's own (place-light.ts rollerLight).
  seenIn: z.enum(CHECK_LIGHTS).optional(),
};

// A call's `advantage`. A source written there ("other", beside the same word
// in advantageSource) says neither for nor against, so nothing is claimed; it
// cost the call its roll (arc run 2026-12-28, #76). The server reads what it
// knows of the moment either way. Kept out of pc-attack-options.ts, which the
// Hand loads in the browser.
export const ADVANTAGE_FIELD = z.preprocess(
  (value) => ((ADVANTAGE_SOURCES as readonly unknown[]).includes(value) ? "none" : value),
  z.enum(["none", "advantage", "disadvantage"]).optional(),
);

export const rollArgsSchema = z.object({
  // Who may read the result. Only a human DM sets anything but "public";
  // the AI DM is never offered it (src/lib/dm/viewer.ts).
  visibility: z.enum(["public", "dm", "blind", "self"]).optional(),
  characterId: z.string().optional(),
  kind: z.enum([
    "skill_check",
    "saving_throw",
    "ability_check",
    "attack",
    "damage",
    "initiative",
    "custom",
  ]),
  skill: z.preprocess(normalizeSkill, z.string().optional()),
  ability: z.preprocess(
    normalizeAbility,
    z.enum(["str", "dex", "con", "int", "wis", "cha"]).optional(),
  ),
  dc: z.coerce.number().int().min(1).max(40).optional(),
  // A difficulty tier the server turns into the canonical DC (very_easy 5 ..
  // nearly_impossible 30). When both are sent, an explicit dc wins.
  difficulty: z.preprocess(
    (value) => normalizeDifficulty(value) ?? value,
    z
      .enum(["very_easy", "easy", "moderate", "hard", "very_hard", "nearly_impossible"])
      .optional(),
  ),
  expression: z.string().max(60).optional(),
  advantage: ADVANTAGE_FIELD,
  // The circumstance behind an advantage or disadvantage the AI claims; with
  // none, or one the server decides itself, the claim is set aside
  // (src/lib/dm/pc-attack-options.ts claimedAdvantage).
  advantageSource: z.enum(ADVANTAGE_SOURCES).optional(),
  advantageReason: fittedText(120).optional(),
  // kind=damage only: the enemy this damage strikes; the server applies the
  // rolled total to that enemy the moment the dice resolve.
  // What made a repeated try at the same task harder than it was: without
  // it the task keeps the DC it had (src/lib/dm/check-memory-logic.ts).
  harder: fittedText(200).optional(),
  targetEnemyId: z.string().optional(),
  // kind=damage only: damage type, so resistances and immunities apply.
  damageType: z.string().optional(),
  reason: z.string().optional(),
  ...CHECK_KEY_FIELDS,
  // kind=saving_throw only: what the save resists, whether it is magic, and
  // a spell's caster's type, so defensive traits apply server-side: Brave
  // (frightened), Fey Ancestry (charmed), Dwarven and Stout Resilience
  // (poison), Gnome Cunning (magic, INT/WIS/CHA), Holy Nimbus.
  against: z.enum([...SAVE_AGAINST, NONE]).optional(),
  magical: z.boolean().optional(),
  casterType: z.enum(CREATURE_TYPES).optional(),
  // The full type of the creature forcing the save (roll-about.ts
  // SaveAgainst), set by the engine from the creature it knows; no tool
  // offers it.
  sourceType: z.string().max(120).optional(),
  // kind=ability_check only: the tool the check is made with ("thieves'
  // tools"); a character proficient in it adds their proficiency bonus.
  tool: z.string().max(40).optional(),
  // Spend the character's Inspiration (awarded by the DM) for advantage on
  // this roll. Refused when they hold none.
  useInspiration: z.preprocess((value) => (value === "false" ? false : value), z.coerce.boolean()).optional(),
  // Spend a luck point (Lucky): an extra d20 on this roll, the best kept.
  luck: z.preprocess((value) => (value === "false" ? false : value), z.coerce.boolean()).optional(),
  // A check contested by a creature (SRD 5.1, Contests): the server rolls
  // the creature's own check from its stat block, and a tie changes nothing
  // (src/lib/dm/roll-gates.ts). An enemy in the fight by id, or a
  // monster by name out of one; `contestSkill` names the creature's skill
  // when the usual pairing (Deception against Insight, Stealth against
  // Perception) is not the one wanted.
  againstEnemyId: z.string().max(80).optional(),
  againstMonster: z.string().max(80).optional(),
  contestSkill: z.string().max(40).optional(),
  // A pet's own check, with its owner in characterId (pet-check-roll.ts):
  // a familiar's or a companion's Perception, rolled from its block.
  petName: z.string().trim().max(60).optional(),
}).transform((args) => {
  // Fold a difficulty tier down into a concrete dc so every downstream
  // consumer (success computation, result text) sees one number. An explicit
  // dc always wins over the tier.
  if (args.dc === undefined && args.difficulty) {
    return { ...args, dc: dcForDifficulty(args.difficulty) };
  }
  return args;
});

// `school`: the school of the spell a save resists (Duergar Resilience
// against illusions), named by the engines that know the spell
// (roll-about.ts saveAgainst), never asked of a call.
export type RollArgs = z.infer<typeof rollArgsSchema> & { school?: string };

// A saving throw has no skill: it is an ability's (SRD 5.1, Saving Throws).
// A call of kind saving_throw that names a real skill is that skill's check
// sent under the wrong kind. It rolled the save and dropped the skill, so an
// "Arcana check on the sigil" was an Intelligence save (audit of 2026-12-06,
// B12). Read from the skill field alone, never from the reason's words. For
// an AI GM's own call (invoke-roll.ts): a person at the console picked the
// kind on the form, whatever its skill box still holds.
export function saveNamingSkill(args: RollArgs): RollArgs {
  const skill = args.kind === "saving_throw" && args.skill ? findSkill(textKey(args.skill).replace(/[\s-]+/g, "_")) : null;
  return skill ? { ...args, kind: "skill_check" } : args;
}

// The roll an AI GM's call means where its kind and its fields do not fit
// together (epic run 2027-01-01, S4). Each was sent back with nothing rolled,
// though the sheet and the call between them already said what to roll:
//   - a skill_check that names no skill and an ability ("ability": "str"), or
//     an ability where the skill goes, is that ability's check; an
//     ability_check that names only a skill is the skill's;
//   - a custom roll for a character that names a skill or an ability is their
//     check, rolled from the sheet and not with a modifier made up for it;
//   - a custom roll with a difficulty and no dice is a d20 against it;
//   - only a check is contested, so the creature on any other roll is left out.
// `note` says what was read, for the answer.
export function rollMeant(args: RollArgs): { args: RollArgs; note: string | null } {
  const skill = args.skill ? (findSkill(textKey(args.skill).replace(/[\s-]+/g, "_")) ?? null) : null;
  const inSkill = args.skill && !skill ? ABILITIES.find((id) => id === normalizeAbility(args.skill)) : undefined;
  const ability = args.ability ?? inSkill;
  const asSkill = () => ({ args: { ...args, kind: "skill_check" as const, expression: undefined }, note: `Rolled as the ${skill!.name} check it names.` });
  const asAbility = () => ({ args: { ...args, kind: "ability_check" as const, skill: undefined, ability, expression: undefined }, note: `Rolled as the ${ABILITY_NAMES[ability!]} check it names: no skill was named.` });
  if (args.kind === "skill_check" && !skill && ability) {
    return asAbility();
  }
  if (args.kind === "ability_check" && !ability && skill) {
    return asSkill();
  }
  const dice = args.expression?.trim() ?? "";
  if (args.kind === "custom" && args.characterId?.trim() && (!dice || /d20(?!\d)/i.test(dice)) && (skill || ability)) {
    return skill ? asSkill() : asAbility();
  }
  const contested = Boolean(args.againstEnemyId || args.againstMonster) && (args.kind === "custom" || args.kind === "saving_throw" || args.kind === "initiative");
  const alone = contested ? { ...args, againstEnemyId: undefined, againstMonster: undefined, contestSkill: undefined } : args;
  const left = contested ? "Nobody rolled against it: only a skill_check or an ability_check is contested." : null;
  if (args.kind === "custom" && !dice && args.dc !== undefined) {
    return { args: { ...alone, expression: "1d20" }, note: [`No dice were named, so a plain d20 was rolled against DC ${args.dc} with nothing added: name a skill or an ability for a character's own bonus.`, left].filter(Boolean).join(" ") };
  }
  return { args: alone, note: left };
}

// The DC of a request_roll at this table. A named difficulty moves with the
// table's strictness (two points a step, docs/rules-coverage.md), as it does
// for group_check and check_notice; a DC given as a number is the number.
// `raw` is the call as it was sent, which is where "given as a number" can
// still be told from "folded down from the tier".
export function rollDcFor(args: RollArgs, raw: unknown, shift: number): number | undefined {
  const sent = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const explicit = sent.dc !== undefined && sent.dc !== null && sent.dc !== "";
  if (explicit || !args.difficulty) {
    return args.dc;
  }
  return dcForDifficulty(args.difficulty, shift);
}
