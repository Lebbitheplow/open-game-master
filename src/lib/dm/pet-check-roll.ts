// A pet's own ability check, rolled and shown as a dice card: request_roll
// with its owner's characterId and petName (issue 1219). A player asked for
// their wolf's Perception before the party went on, and the AI told what the
// wolf noticed in prose: request_roll rolled only a party character, so a
// familiar's or a companion's check had no door at all.
//
// SRD 5.1, Find Familiar: the familiar "has the statistics of the chosen
// form", and it acts on its own, so it makes its own checks. Ranger's
// Companion: the ranger adds their proficiency bonus "to any saving throws
// and skills it is proficient in". The block is the one its saves read
// (pet-save-roll.ts): a story pet's workshop monster, a drake's own block,
// or its form in the SRD creature table. Rolled on the server's dice, as its
// saves and its attacks are.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { EnemyStats, SaveAbility } from "@/lib/bestiary/statblock";
import { recordRoll } from "@/lib/dm/roll-record";
import { petKeen } from "@/lib/dm/party-traits";
import { named } from "@/lib/dm/roll-about";
import { checkParts, checkSaid, keptTarget, saidCheckParts } from "@/lib/roll-parts";
import { d20Expression, rollExpression } from "@/lib/dice";
import { findTableMonster } from "@/lib/bestiary/homebrew-monsters";
import { findShapeForm } from "@/lib/srd/beast-forms";
import { findSkill, proficiencyBonus } from "@/lib/srd";
import { mergeAdvantage, rollDerivation } from "@/lib/dm/condition-logic";
import { assumedDc } from "@/lib/dm/check-memory";
import { outcomeMeans } from "@/lib/dm/check-outcome-logic";
import { creatureCheckMod, contestedBy, rollContest } from "@/lib/dm/roll-gates";
import { drakeCheckMod } from "@/lib/dm/pet-save-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { findPet, noPet } from "@/lib/dm/pet-tools";
import type { RollArgs } from "@/lib/dm/roll-args";
import { textKey } from "@/lib/language/text-logic";
import type { ToolResult } from "@/lib/dm/tool-errors";

// The pet's bonus on the check, and where it was read from.
export function petCheckMod(campaign: Campaign, owner: CharacterSheet, pet: CharacterSheet["pets"][number], skill: string | null, ability: SaveAbility): { mod: number; from: string } {
  if (pet.kind === "drake") {
    return { mod: drakeCheckMod(ability), from: "its drake block" };
  }
  const table = pet.kind === "other" ? findTableMonster(spellAuthorsFor(campaign), pet.form) : null;
  if (table) {
    return { mod: creatureCheckMod(table.draft.stats, skill, ability), from: `the ${table.draft.name} block` };
  }
  const form = findShapeForm(pet.form);
  // A companion keeps its skills with the ranger's bonus added since
  // summon_pet built it (pet-build.ts companionRolls), keyed by textKey.
  const kept = skill && pet.kind === "beast_companion" ? (pet.skills?.[textKey(skill)] ?? pet.skills?.[textKey(skill.replace(/_/g, " "))]) : undefined;
  if (typeof kept === "number") {
    return { mod: kept, from: `the ${form?.name ?? pet.form} block, with the ranger's proficiency bonus` };
  }
  if (!form) {
    return { mod: 0, from: "no block (+0)" };
  }
  const stats = { abilities: form.abilities, skills: form.skills } as unknown as EnemyStats;
  // One stored before its skills were kept: the bonus is added here.
  const listed = Boolean(skill && (form.skills?.[skill] !== undefined || form.skills?.[skill.replace(/_/g, " ")] !== undefined));
  const companion = pet.kind === "beast_companion" && listed ? proficiencyBonus(owner.level) : 0;
  return { mod: creatureCheckMod(stats, skill, ability) + companion, from: `the ${form.name} block${companion ? ", with the ranger's proficiency bonus" : ""}` };
}

// The skill a call names, by its SRD id, or null.
function skillOf(name: string | undefined): string | null {
  return name?.trim() ? (findSkill(textKey(name).replace(/[\s-]+/g, "_"))?.id ?? null) : null;
}

export function rollPetCheck(campaign: Campaign, turn: DmTurn | null, owner: CharacterSheet, args: RollArgs): ToolResult {
  if (args.kind !== "skill_check" && args.kind !== "ability_check") {
    return {
      error: "petName rolls a pet's skill_check or ability_check. Its saving throws are rolled by the effect that forces them, and its attacks by pet_attack. Nothing was rolled.",
      retry: true,
    };
  }
  const pet = findPet(owner, args.petName);
  if (!pet) {
    return noPet(owner, args.petName);
  }
  if (pet.hp <= 0) {
    return { error: `${pet.name} is down at 0 hit points and makes no check. Nothing was rolled.`, refused: "rules" };
  }
  const skill = args.kind === "skill_check" ? skillOf(args.skill) : null;
  const ability = ((skill ? findSkill(skill)?.ability : args.ability) ?? null) as SaveAbility | null;
  if (!ability) {
    return { error: "Name the pet's skill (skill_check) or ability (ability_check). Nothing was rolled.", retry: true };
  }
  const derivation = rollDerivation([...(pet.conditions ?? [])], args.kind, ability);
  const parts = saidCheckParts(checkParts(skill ? { skill } : { ability }), checkSaid("asked"), keptTarget("pet", pet));
  if (derivation.autoFail) {
    return { ok: true, total: 0, autoFailed: true, ...(args.dc !== undefined ? { dc: args.dc, success: false } : {}), pet: pet.name, conditionEffects: derivation.notes };
  }
  // A contest against a creature: its side is rolled first and sets the DC,
  // as for a character's (roll-gates.ts rollContest).
  let dc = args.dc;
  let contest: string | null = null;
  let unknown: string | null = null;
  if (args.againstEnemyId || args.againstMonster) {
    const found = contestedBy(campaign, args, turn?.actor === "ai");
    if ("error" in found) {
      return found;
    }
    dc = found.dc ?? dc;
    unknown = found.note ?? null;
    const opponent = found.opponent;
    if (opponent) {
      const rolled = rollContest(campaign, turn, opponent, { ...(skill ? { skill } : {}), ability, contestSkill: args.contestSkill });
      dc = rolled.dc;
      contest = `${rolled.name}'s ${rolled.skill}: ${rolled.total}`;
    }
  }
  // No difficulty sent: the bar stands before the dice are read, as for a
  // hero's check (check-memory.ts assumedDc).
  const assumed = dc === undefined && turn?.actor === "ai" ? assumedDc(campaign, null) : null;
  dc = dc ?? assumed?.dc;
  // Its own keen senses (party-traits.ts): an owl's hearing and sight.
  const keen = skill === "perception" ? petKeen(campaign, owner, pet, named(args.by)) : null;
  const advantage = mergeAdvantage([...derivation.sources, ...(keen ? ["advantage" as const] : []), ...(args.advantage && args.advantage !== "none" ? [args.advantage] : [])]);
  const { mod, from } = petCheckMod(campaign, owner, pet, skill, ability);
  const outcome = rollExpression(d20Expression(mod, advantage), undefined, { purpose: { roller: "hero", kind: "check", who: pet.name } });
  recordRoll({
    campaignId: campaign.id,
    characterId: owner.id,
    requestedBy: "dm",
    kind: args.kind,
    parts,
    ...(dc !== undefined ? { dc } : {}),
    ...(advantage === "none" ? {} : { advantage }),
    result: outcome,
    turn,
    // Thrown here, on the server's dice.
    landing: null,
  });
  // What a miss gives and must not be told as, as a hero's check says it.
  const means = dc !== undefined ? outcomeMeans({ check: { skill, ability }, success: outcome.total >= dc, missesBefore: 0, guardsBeat: false }) : null;
  return {
    ok: true,
    pet: pet.name,
    total: outcome.total,
    dice: outcome.terms,
    ...(dc !== undefined ? { dc, success: outcome.total >= dc } : {}),
    ...(means ? { means } : {}),
    ...(assumed ? { difficultyNote: assumed.note } : {}),
    ...(contest ? { contest } : {}),
    ...(unknown ? { againstNote: unknown } : {}),
    ...(derivation.notes.length || keen ? { conditionEffects: [...derivation.notes, ...(keen ? [keen] : [])] } : {}),
    note: `${pet.name}'s check from ${from}.`,
  };
}
