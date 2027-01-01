// A spell that reads hit points and asks no save, cast on people of the story
// with no fight on: Sleep and Color Spray, whose one roll is spent from the
// fewest hit points up, the words of power, and the dances and mazes that ask
// nothing as they begin (SRD 5.1). The answer used to be that the server keeps
// no hit points of theirs, so the slot went and a storyteller decided who slept
// (epic run 2027-01-01, #21). They have the hit points of the block they would
// stand in a fight with (tracked-opponent.ts).
//
// The door is rollStoryCast (story-saves.ts), once the casting is paid for.
import { creatureTypeOf } from "@/lib/bestiary/creature-type";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import type { Campaign } from "@/lib/db/campaigns";
import { getNpcByName, setNpcState } from "@/lib/db/npcs";
import { getSheetById } from "@/lib/db/sheets";
import { hitPointsNow } from "@/lib/dm/creature-word";
import { immuneToCondition } from "@/lib/dm/damage-logic";
import { endMindsByHarm, layMindHolds } from "@/lib/dm/mind-hold";
import { extendedMeta } from "@/lib/dm/mt-srd-metamagic-logic";
import { wordedCard } from "@/lib/dm/roll-card";
import type { Opponent } from "@/lib/dm/roll-gates";
import { conditionImmunity, handleSetCondition } from "@/lib/dm/set-condition";
import { poolConditionMeta, poolDurationLine } from "@/lib/dm/spell-effects";
import { sheetCreatureType } from "@/lib/dm/summon-rules";
import { describeDuration } from "@/lib/dm/calendar";
import { textKey } from "@/lib/language/text-logic";
import { dieParts, dieSaid, spellUsed } from "@/lib/roll-parts";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { addDice } from "@/lib/srd/spell-scaling";
import type { SpellMech } from "@/lib/srd/spell-mech-types";

export type HitPointPerson = Pick<Opponent, "name" | "stats" | "conditions" | "sheetId"> & { as?: string };

// What a spell with no opening save settles by, or null for one that asks one.
export function settlesUnsaved(mech: SpellMech | null | undefined): "pool" | "hit points" | "at once" | null {
  if (mech?.hitPointPool) {
    return "pool";
  }
  if (mech?.condition?.hpAtMost !== undefined || (mech?.resolution === "auto" && mech.riders?.hpTiers)) {
    return "hit points";
  }
  return mech?.condition?.noInitialSave ? "at once" : null;
}

const sheetOf = (person: HitPointPerson) => (person.sheetId ? getSheetById(person.sheetId) : null);

export function hitPointsOf(person: HitPointPerson): number {
  const sheet = sheetOf(person);
  return sheet ? hitPointsNow(sheet) : Math.max(1, (person.stats as EnemyStats).maxHp ?? 1);
}

const numbersOf = (person: HitPointPerson) => `${hitPointsOf(person)} hit points${person.as ? ` as a ${person.as}` : ""}`;

// Why a spell passes somebody over, or null: their kind, a condition they
// already have, or one they cannot have.
function sparedBecause(campaign: Campaign, casterId: string, person: HitPointPerson, rule: { types?: readonly string[]; skip?: readonly string[]; cannotBe: readonly string[] }): string | null {
  const sheet = sheetOf(person);
  const state = sheet ? null : getNpcByName(campaign.id, person.name)?.state;
  const type = textKey(sheet ? sheetCreatureType(sheet) : creatureTypeOf(person.stats as EnemyStats));
  const kind = rule.types?.find((each) => type.includes(each));
  if (kind) {
    return `is ${kind}`;
  }
  const conditions = [...(sheet?.conditions ?? person.conditions ?? []), ...(state?.condition === "unconscious" || state?.minds?.some((hold) => hold.kind === "asleep") ? ["unconscious"] : [])];
  const already = rule.skip?.find((each) => conditions.some((held) => isConditionNamed(held, each)));
  if (already) {
    return `is already ${already}`;
  }
  for (const condition of rule.cannotBe) {
    const immune = sheet ? conditionImmunity(campaign, sheet, condition, true, casterId) : immuneToCondition({ stats: person.stats as EnemyStats }, condition) ? "immune" : null;
    if (immune) {
      return `cannot be ${condition}`;
    }
  }
  return null;
}

export type UnsavedCast = { spell: string; mech: SpellMech; spellLevel: number; slotLevel: number | null; dc: number };

// The lines of the casting, and what it keeps on those it took.
export function settleUnsaved(campaign: Campaign, turnId: string, caster: CharacterSheet, people: readonly HitPointPerson[], cast: UnsavedCast): { lines: string[]; keeps: string[]; took: string[] } {
  return cast.mech.hitPointPool ? spendPool(campaign, turnId, caster, people, cast, cast.mech.hitPointPool) : byWord(campaign, caster, people, cast);
}

function spendPool(campaign: Campaign, turnId: string, caster: CharacterSheet, people: readonly HitPointPerson[], cast: UnsavedCast, pool: NonNullable<SpellMech["hitPointPool"]>) {
  const dice = addDice(pool.dice, pool.perSlotLevel, Math.max(0, (cast.slotLevel ?? cast.spellLevel) - cast.spellLevel));
  const rolled = wordedCard(campaign, null, caster.id, "custom", dieParts(dieSaid("can_affect", { from: spellUsed(cast.spell) })), dice, null).total;
  const source = { spell: cast.spell, casterId: caster.id, slotLevel: cast.slotLevel };
  const sleeps = pool.condition === "unconscious";
  const does = sleeps ? "falls asleep" : `is ${pool.condition}`;
  const took: HitPointPerson[] = [];
  const lines = [`${dice}: ${rolled} hit points of creatures, the fewest first.`];
  let left = rolled;
  for (const person of [...people].sort((a, b) => hitPointsOf(a) - hitPointsOf(b))) {
    const spared = sparedBecause(campaign, caster.id, person, { types: pool.immuneTypes, skip: pool.skipConditions, cannotBe: [...(pool.immuneCondition ? [pool.immuneCondition] : []), pool.condition] });
    if (spared) {
      lines.push(`${person.name} ${spared}: ${cast.spell} passes them over.`);
      continue;
    }
    const hp = hitPointsOf(person);
    if (hp > left) {
      lines.push(`${person.name} is UNAFFECTED (${numbersOf(person)}, more than the ${left} left).`);
      continue;
    }
    left -= hp;
    took.push(person);
    lines.push(`${person.name} ${does.toUpperCase()} (${numbersOf(person)}; ${left} left).`);
    const sheet = sheetOf(person);
    if (sheet) {
      handleSetCondition(campaign, turnId, sheet, { condition: pool.condition }, cast.spell, { spellEffect: extendedMeta(caster, poolConditionMeta(pool, source)) });
    }
  }
  const story = took.filter((person) => !person.sheetId).map((person) => person.name);
  const rounds = extendedMeta(caster, { rounds: pool.rounds }).rounds ?? pool.rounds;
  const keeps = !story.length
    ? []
    : sleeps
      ? layMindHolds(campaign, caster, story, { spell: cast.spell, rule: { kind: "asleep" }, rounds, slotLevel: cast.slotLevel ?? cast.spellLevel })
      : [`It lasts ${poolDurationLine(pool, "")}.`];
  return { lines, keeps, took: took.map((person) => person.name) };
}

// Each on their own hit points, or with nothing asked at all.
function byWord(campaign: Campaign, caster: CharacterSheet, people: readonly HitPointPerson[], cast: UnsavedCast) {
  const { mech, spell } = cast;
  const condition = mech.condition;
  const took: string[] = [];
  const lines = people.map((person) => {
    const spared = sparedBecause(campaign, caster.id, person, { cannotBe: [...(mech.immuneIfImmuneTo ? [mech.immuneIfImmuneTo] : []), ...(condition ? [condition.name] : [])] });
    if (spared) {
      return `${person.name} ${spared}: ${spell} does nothing to them.`;
    }
    const hp = hitPointsOf(person);
    const tier = mech.riders?.hpTiers?.find((each) => hp <= each.atMost);
    const most = condition?.hpAtMost ?? (mech.riders?.hpTiers ? Math.max(...mech.riders.hpTiers.map((each) => each.atMost)) : null);
    if (most !== null && hp > most) {
      return `${person.name} is UNAFFECTED (${numbersOf(person)}, more than ${most}).`;
    }
    took.push(person.name);
    if (tier?.dies) {
      return `${person.name} DIES, at ${numbersOf(person)}${markDead(campaign, person)}.`;
    }
    const again = condition?.escapeSave ?? (condition?.saveEnds ? mech.save : undefined);
    return `${person.name} is ${(condition?.name ?? tier?.conditions.join(", ") ?? "affected").toUpperCase()}${most !== null ? ` (${numbersOf(person)})` : ""}, with no save as it begins${
      condition?.escapeDc ? `; an ${(condition.escape?.[0] ?? "int").toUpperCase()} check of DC ${condition.escapeDc}, as an action, gets them out` : again ? `; a ${again.toUpperCase()} save against DC ${cast.dc} ${condition?.escapeSave ? "as an action" : "at the end of each of their turns"} ends it` : ""
    }.`;
  });
  return { lines, keeps: [], took };
}

export type HitPointTiers = NonNullable<NonNullable<SpellMech["riders"]>["hpTiers"]>;

// What a failed save against a word such as Divine Word does to them.
export function tierWords(campaign: Campaign, person: HitPointPerson, tiers: HitPointTiers): string {
  const hp = hitPointsOf(person);
  const tier = tiers.find((each) => hp <= each.atMost);
  if (!tier) {
    return `has ${hp} hit points, too many for it to take hold`;
  }
  return tier.dies ? `has ${hp} hit points and DIES${markDead(campaign, person)}` : `has ${hp} hit points and is ${tier.conditions.join(", ")}${tier.rounds ? ` for ${describeDuration(Math.max(1, Math.round(tier.rounds / 10)))}` : ""}`;
}

function markDead(campaign: Campaign, person: HitPointPerson): string {
  const npc = person.sheetId ? null : getNpcByName(campaign.id, person.name);
  if (!npc) {
    return "";
  }
  setNpcState(npc.id, { ...npc.state, condition: "dead" });
  endMindsByHarm({ ...npc, state: { ...npc.state, condition: "dead" } }, true);
  return " (their record says so)";
}
