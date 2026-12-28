// A healing spell through the heal tool, worked out before anything is
// spent (SRD 5.1):
//
//   - the healing is derived first: the spell's dice (Cure Wounds 1d8 a slot
//     level), a number (Heal 70, +10 a slot level above 6th), or for a spell
//     the server cannot read, the amount sent. A spell with none of these is
//     refused with its slot unspent.
//   - the target is in the spell's reach (touch beside the caster, Healing
//     Word within 60 feet) on a mapped fight.
//   - a dead creature is healed by nothing but a revival spell, inside that
//     spell's window: Revivify a minute, Raise Dead ten days, Resurrection a
//     century, True Resurrection two hundred years.
//   - Spare the Dying stabilizes, it does not heal.
//   - one casting of Mass Healing Word, Mass Cure Wounds or Prayer of
//     Healing reaches six creatures, one entry each in heal's targets: the
//     later entries spend nothing (cast-guard.ts open casts in a fight, the
//     list's OneCasting out of one), and a list longer than one casting
//     reaches is refused before anything is spent.
//   - the modifier is the spellcasting ability of the class that carries
//     the spell; Disciple of Life adds 2 + the slot level; Supreme Healing
//     and Beacon of Hope make the dice their maximum.
//
// This module does not import mutations.ts: the cast is handed in.

import { regainHitPoints } from "@/lib/dm/regain";
import { controlledDosage } from "@/lib/dm/genre-cc-a-dark-fantasy-more";
import { spellBreaker } from "@/lib/dm/spell-breaker";
import { healDiceFloor } from "@/lib/dm/genre-a-cyberpunk-programs";
import { genreBHealed } from "@/lib/dm/genre-b-spell-hits";
import { mendedHide } from "@/lib/dm/genre-b-post-apocalyptic-beast";
import { allocateSeq, type Campaign } from "@/lib/db/campaigns";
import { recordCast } from "@/lib/dm/last-save";
import { endHealCures, endPetCures } from "@/lib/dm/heal-cures";
// The credits live in the database on the server (src/lib/db/item-cast-credits.ts).
import "@/lib/db/item-cast-credits";
import { itemCastNumbers, runningItemSpell } from "@/lib/srd/item-cast-credit";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { insertSheetAudit } from "@/lib/db/sheet-audit";
import { rollOwnDiceStored } from "@/lib/dm/character-roll";
import { dicedParts, sheetTarget, spellUsed } from "@/lib/roll-parts";
import { authoredHealMax } from "@/lib/srd/authored-economy";
import { noteHealingRoll } from "@/lib/dm/ar-ws-empowered-healing";
import { castingAbilityMod, discipleOfLife, healAdditions, healModifier } from "@/lib/dm/heal-bonus";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { openJoinerBonds } from "@/lib/dm/party-bonds";
import { computeSheetDerived, spellSaveDcFor } from "@/lib/srd";
import { formulaMods } from "@/lib/srd/proficiency";
import { findSpellByName, spellDamageFor, spellFactsFor, spellMechanicsFor } from "@/lib/content";
import { factsAsCast, twinExtra } from "@/lib/dm/mt-srd-metamagic";
import { castShares } from "@/lib/srd/spell-mechanics";
import type { OneCasting } from "@/lib/dm/action-parts-logic";
import { castToNoEffect, spellReachProblem, spellWardOn } from "@/lib/dm/cast-reach";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { spellHeldProblem } from "@/lib/dm/cast-rules";
import { handleStabilize } from "@/lib/dm/stabilize";
import { effectiveMaxHp, removeConditions } from "@/lib/dm/condition-logic";
import { wakeConditions } from "@/lib/dm/vitals-logic";
import { describeMinutes, minutesSinceDeath } from "@/lib/dm/revival";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { storeBudget } from "@/lib/dm/turn-budget";
import { toolError, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { holdsFeature } from "@/lib/srd/feature-names";
import { DOOMED, tracksEased } from "@/lib/srd/level-up-logic";

type Cast = (args: Record<string, unknown>) => ToolResult;

export type HealSpellOutcome =
  // Heal this much; the cast is paid.
  | { amount: number; note: string }
  // The spell did its own thing (a revival, a stabilize): return this.
  | { done: Record<string, unknown> }
  | ToolError;

// The most a dice expression can roll: "2d8+3" is 19.
export function maximumOf(expression: string): number {
  let total = 0;
  for (const term of expression.replace(/\s+/g, "").split(/(?=[+-])/)) {
    const sign = term.startsWith("-") ? -1 : 1;
    const bare = term.replace(/^[+-]/, "");
    const dice = /^(\d*)d(\d+)$/i.exec(bare);
    total += sign * (dice ? Number(dice[1] || 1) * Number(dice[2]) : Number(bare) || 0);
  }
  return total;
}

export function castHealingSpell(
  campaign: Campaign,
  turnId: string,
  input: {
    target: CharacterSheet;
    caster: CharacterSheet;
    spell: string;
    level?: number;
    amount?: number;
    reason: string;
    // The casting a heal list's entries share (action-parts-logic.ts).
    casting?: OneCasting;
    // The target stands in for a pet of its owner (pet-heal.ts): the reach
    // is the owner's, and nothing below writes to the owner's sheet.
    pet?: boolean;
  },
  cast: Cast,
): HealSpellOutcome | null {
  const authors = spellAuthorsFor(campaign);
  // The caster as they stand now, with the Metamagic they paid for this
  // spell: Distant Spell's range and Twinned Spell's second creature
  // (mt-srd-metamagic.ts).
  const paying = getSheetById(input.caster.id) ?? input.caster;
  const facts = factsAsCast(paying, spellFactsFor(input.spell, authors));
  if (!facts) {
    // Not a spell anybody published or the table wrote. One on the caster's
    // own list (a line written in by hand) heals by the amount, as before.
    // Any other name (a typo, the table's language) gets the cast tools' own
    // answer, with the caster's list to pick from (cast-rules.ts): heal said
    // "needs a spell name to roll" of the spell name it had been sent, then
    // healed from dice with no slot spent (audit of 2026-12-06, C1).
    return spellHeldProblem(paying, input.spell, null);
  }
  const { target, caster } = input;
  const resolved = spellMechanicsFor({ spell: input.spell, userIds: authors });
  const mech = resolved?.mech ?? null;
  const name = resolved?.name ?? facts.name;

  // Spare the Dying stabilizes a dying creature and heals nothing (a table's
  // workshop copy of it too, by the spell it runs as).
  if (textKey(resolved?.runsAs ?? facts.runsAs ?? name) === "spare the dying") {
    return { done: handleStabilize(campaign, turnId, target, caster, { method: "spell", reason: input.reason }) };
  }
  // Only a spell that restores hit points heals: Fireball's dice are damage,
  // and Light with an amount is no healing spell either.
  if (mech ? mech.resolution !== "heal" : !speaksOfHealing(input.spell, authors)) {
    return {
      error: `${name} does not restore hit points, so heal cannot cast it. Nothing was spent. Cast it with its own tool (cast_at_enemy, aoe_damage, pc_attack, cast_buff), or send heal with an amount and no spell for healing that is not a spell.`,
      refused: "rules",
    };
  }

  // Reach first: nothing is spent on a creature the spell cannot reach.
  const encounter = getActiveEncounter(campaign.id);
  let ward: string | null = null;
  if (encounter && target.id !== caster.id) {
    const near = { encounterId: encounter.id, casterId: caster.id, targetId: target.id, targetName: target.name, facts };
    const reach = spellReachProblem({ ...near, casterName: caster.name });
    if (reach) {
      return reach;
    }
    ward = spellWardOn(near);
  }

  if (mech?.revive) {
    return revive(campaign, turnId, input, name, mech.revive, cast);
  }
  if (target.deathSaves?.dead) {
    return {
      error: `${target.name} is DEAD. Healing cannot help: only a spell that returns the dead (Revivify within a minute, Raise Dead within ten days) or the party lead can reverse a death.`,
      refused: "rules",
    };
  }

  // The healing is known before the slot is: dice, a number, or the amount
  // for a spell whose text the server cannot read.
  const plannedSlot = Math.max(facts.level, input.level ?? facts.level);
  const dice = mech?.healing || mech?.healPool
    ? null
    : spellDamageFor({ spell: input.spell, userIds: authors, casterLevel: caster.level, slotLevel: plannedSlot });
  if (mech?.healPool && !(input.amount && input.amount > 0)) {
    return { error: `${name} divides ${mech.healPool} hit points among its targets: send heal with the amount this creature takes. Nothing was spent.`, retry: true };
  }
  const readable = Boolean(mech?.healing || mech?.healPool || dice);
  if (!readable && !(input.amount && input.amount > 0)) {
    return {
      error: `${name} is not a healing spell the server can roll, so it was not cast. Nothing was spent. Cast it with its own tool, or send heal with an amount for healing that is not a spell.`,
      retry: true,
    };
  }

  // A heal list's creatures under one casting: what the casting reaches is
  // asked before it is paid, and out of a fight the later entries ride the
  // first one's payment.
  const { casting } = input;
  const units = mech?.healPool ? (input.amount ?? 0) : 1;
  if (casting && !casting.paid) {
    const asked = mech?.healPool ? casting.hitPoints : casting.creatures;
    const own = castShares(mech, { spellLevel: facts.level, slotLevel: plannedSlot, casterLevel: caster.level });
    const reach = own + (mech?.healPool ? 0 : twinExtra(paying, { facts, shares: own, slotLevel: plannedSlot }));
    if (asked > reach) {
      return {
        error: `One casting of ${name} reaches ${reach} ${mech?.healPool ? "hit points" : reach === 1 ? "creature" : "creatures"}, and heal's targets ask ${asked}. Nothing was spent. List what one casting reaches; another casting is its own heal call.`,
        retry: true,
      };
    }
  }
  if (casting?.paid && casting.left < units) {
    return { error: `This casting of ${name} has nothing left for ${target.name}. Nothing more was spent.`, refused: "rules" };
  }
  const paid = casting?.paid
    ? { ok: true, slotLevel: casting.paid.slotLevel, uses: units, continuing: `${name}: more of the same casting (${casting.left - units} left); nothing more is spent.` }
    : cast({
        characterId: caster.id,
        spell: input.spell,
        ...(input.level !== undefined ? { level: input.level } : {}),
        via: "heal",
        ...(mech?.healPool ? { uses: input.amount } : {}),
        reason: input.reason || `${input.spell} on ${target.name}`,
      });
  if (typeof paid.error === "string") {
    return toolError(paid);
  }
  // In a fight the open cast holds the rest of the casting (it answers with
  // sharesLeft); out of one, the list does.
  if (casting && !casting.paid && typeof paid.sharesLeft !== "number") {
    casting.paid = paid;
    casting.left = mech?.healPool ? casting.hitPoints : casting.creatures;
  }
  if (casting?.paid) {
    casting.left -= units;
  }
  // A ward around the target: the spell is cast, and spent, and heals
  // nothing.
  if (ward) {
    return { done: { ok: true, spell: name, target: target.name, healed: 0, ...(paid.slot ? { slot: paid.slot } : {}), ...castToNoEffect(ward) } };
  }
  const slotLevel = typeof paid.slotLevel === "number" ? paid.slotLevel : facts.level;
  // The casting at the creature it heals, on record (last-save.ts): what
  // answers a spell aimed at an ally (Voice of Authority) reads it.
  recordCast(campaign.id, { id: caster.id, name: caster.name }, name, slotLevel ?? 0, [target.id]);
  // What it ends besides (Heal's and Mass Heal's blindness, deafness and
  // diseases: heal-cures.ts).
  const ended = !mech?.cures
    ? []
    : input.pet
      ? endPetCures(campaign, turnId, { caster, owner: target, pet: target.name, spell: name, cures: mech.cures })
      : endHealCures(campaign, turnId, { caster, target, spell: name, cures: mech.cures });
  const ends = ended.length ? ` It also ends ${ended.join(", ")} on ${target.name}.` : "";
  // Life's features on a spell of a set number (one of dice: below).
  const disciple = discipleOfLife(caster, slotLevel);
  const blessing = () => (input.pet || target.id !== caster.id ? blessedHealer(campaign, caster, name, slotLevel, Boolean(paid.continuing), casting) : null);
  const lifeNote = () => [disciple ? `Disciple of Life +${disciple}` : null, blessing()].filter(Boolean).join(", ");
  if (mech?.healPool) {
    // What is left of the pool bounds this share (cast-guard.ts open casts).
    const amount = typeof paid.uses === "number" ? paid.uses : (input.amount ?? 0);
    const life = lifeNote();
    return { amount: amount + disciple, note: `${name}: ${amount} of its ${mech.healPool} hit points.${life ? ` ${life}.` : ""}${ends}` };
  }
  const shared = `${paid.continuing ? ` ${String(paid.continuing)}` : paid.shares ? ` ${String(paid.shares)}` : ""}${paid.metamagic ? ` ${String(paid.metamagic)}` : ""}`;

  if (mech?.healing) {
    const amount = mech.healing.flat + (mech.healing.perSlotLevel ?? 0) * Math.max(0, slotLevel - facts.level);
    const life = lifeNote();
    return { amount: amount + disciple, note: `${name}: ${amount} hit points.${life ? ` ${life}.` : ""}${shared}${ends}` };
  }
  if (!readable) {
    return { amount: input.amount ?? 0, note: `${name}: ${input.amount} hit points as sent.${shared}` };
  }
  const scaled =
    slotLevel === plannedSlot
      ? dice
      : spellDamageFor({ spell: input.spell, userIds: authors, casterLevel: caster.level, slotLevel });
  const expression = scaled?.dice ?? dice?.dice ?? "0";
  // The modifier of the class whose list carries the spell (a cleric's
  // Wisdom, not the wizard side's Intelligence): its save DC less 8 and the
  // proficiency bonus.
  const derived = computeSheetDerived(caster);
  const dc = spellSaveDcFor(caster, input.spell);
  // Regenerate's 4d8 + 15 carries its own bonus: no modifier rides it.
  // A spell a ring stored keeps its original caster's modifier.
  // The modifier, Disciple of Life and an authored feature's die (Enhanced
  // Bond, Alchemical Savant) are heal-bonus.ts's, which the Hand's healing
  // cards print from too.
  const fromItem = itemCastNumbers(caster.id, input.spell) ?? runningItemSpell(caster, input.spell);
  const modifier = healModifier({
    dc,
    proficiencyBonus: derived.proficiencyBonus,
    noModifier: mech?.healNoModifier,
    abilityMod: fromItem?.abilityMod ?? (fromItem?.saveDc ? undefined : castingAbilityMod(caster, input.spell, derived.abilityMods)),
  });
  const added = healAdditions(caster, slotLevel, formulaMods(derived));
  const riders: string[] = [...added.notes];
  // Signed: a WIS 8 cleric's Cure Wounds is 1d8 - 1 (the floor is on the total).
  const bonus = modifier + added.flat;
  const maximize =
    (slotLevel >= 1 && holdsFeature(caster, "supreme healing")) ||
    // Circle of Mortality: on a creature at 0 hit points (authored-effects.ts).
    authoredHealMax(caster, target) !== null ||
    target.conditions.some((entry) => entry.toLowerCase() === "beacon of hope");
  const withBond = healDiceFloor(caster, [expression, ...added.dice].join("+"));
  const full = bonus > 0 ? `${withBond}+${bonus}` : bonus < 0 ? `${withBond}-${-bonus}` : withBond;
  let amount: number;
  if (maximize) {
    amount = maximumOf(full);
    riders.push("the dice at their maximum");
  } else {
    // The caster's own dice, whoever is healed: on physical dice their
    // player rolls them (src/lib/dm/character-roll.ts), as they roll a
    // spell's damage, and the card joins the turn's (issue 902). One casting
    // over a list of creatures asks for each creature's roll in turn, inside
    // the one call the list is (mutations.ts healList). A list split into a
    // call for each entry (one that sends its own dice, a spell only this
    // table wrote) is still thrown here: those calls share what the first
    // one paid, in memory (action-parts-logic.ts OneCasting), and a call held
    // for a roll is run again alone, without it.
    const { outcome, roll } = rollOwnDiceStored(campaign, caster, dicedParts(spellUsed(name), full, sheetTarget(target)), full, {
      flatCard: true,
      mayWait: !casting || casting.creatures < 2 || casting.oneCall === true,
    });
    // The dice Empowered Healing may roll again (ar-ws-empowered-healing.ts).
    if (roll && !input.pet) noteHealingRoll(campaign, { roll, caster, target, spell: name });
    amount = outcome.total;
  }
  // Regenerate goes on healing at the start of each of the target's turns
  // (src/lib/dm/spell-aura.ts reads the mark).
  if (mech?.regainEachTurn && !input.pet) {
    markRegenerating(campaign, target.id, name, caster.id);
    riders.push(`${mech.regainEachTurn} more at the start of each of their turns for an hour`);
  }
  const blessed = blessing();
  if (blessed) {
    riders.push(blessed);
  }
  // Spell Breaker (Arcana 6): one spell of the slot's level or lower ends.
  const broken = input.pet ? null : spellBreaker(campaign, caster, target.id, slotLevel);
  if (broken) {
    riders.push(broken);
  }
  // Catalyst Stone's die is spent, Baptism of Ash blesses (genre-b-spell-hits.ts).
  if (!input.pet) riders.push(...genreBHealed(campaign, caster, target, effectiveMaxHp(target) > 0 && target.currentHp * 2 < effectiveMaxHp(target)));
  // Controlled Dosage: a plague doctor's remedy cures a poison or a disease too.
  const dosed = input.pet ? null : controlledDosage(campaign, caster, target);
  if (dosed) {
    riders.push(dosed);
  }
  // Mended Hide: a packmaster's healing on their own beast is doubled.
  const mended = mendedHide(caster, target);
  if (mended) {
    amount *= 2;
    riders.push(mended);
  }
  return {
    amount: Math.max(1, amount),
    note: `${name}: ${scaled?.note ?? expression}${riders.length ? ` (${riders.join(", ")})` : ""}, ${Math.max(1, amount)} hit points.${shared}`,
  };
}

// Blessed Healer (Life 6): "When you cast a spell of 1st level or higher that
// restores hit points to a creature other than you, you regain hit points equal
// to 2 + the spell's level." Once for the casting, whoever else it heals: given
// for each creature, a Mass Healing Word on six healed the cleric six times.
// A list out of a fight keeps it on its casting, a fight on the turn's budget.
function blessedHealer(campaign: Campaign, caster: CharacterSheet, spell: string, slotLevel: number, continuing: boolean, casting: OneCasting | undefined): string | null {
  if (slotLevel < 1 || !holdsFeature(caster, "blessed healer")) {
    return null;
  }
  const encounter = getActiveEncounter(campaign.id);
  const budget = encounter?.turnBudget ?? null;
  const mark = `blessed-healer|${textKey(spell)}`;
  if (casting?.paid ? casting.blessed : continuing && budget?.oncePerTurn.includes(mark)) {
    return null;
  }
  if (casting?.paid) {
    casting.blessed = true;
  } else if (encounter && budget && !budget.oncePerTurn.includes(mark)) {
    storeBudget(encounter, { ...budget, oncePerTurn: [...budget.oncePerTurn, mark] });
  }
  const self = getSheetById(caster.id) ?? caster;
  // Through the healing door (regain.ts): a cursed or chilled cleric regains
  // nothing.
  const regained = self.currentHp > 0 ? regainHitPoints(campaign, null, self, 2 + slotLevel, "Blessed Healer") : 0;
  return regained > 0 ? `Blessed Healer: ${caster.name} regains ${regained}` : null;
}

// A spell with no mechanics row heals only when its own text says it
// restores hit points (a table's mender whose dice the server cannot read).
function speaksOfHealing(spell: string, authors: string[]): boolean {
  const desc = String(findSpellByName(spell, authors)?.data.desc ?? "");
  return /\b(regains?|restores?|heals?)\b[^.]{0,80}\bhit points?\b/i.test(desc);
}

// The mark Regenerate leaves: an hour of it, the spell and caster recorded.
function markRegenerating(campaign: Campaign, targetId: string, spell: string, casterId: string) {
  const sheet = getSheetById(targetId);
  if (!sheet) {
    return;
  }
  const name = "regenerating";
  const conditions = sheet.conditions.includes(name) ? sheet.conditions : [...sheet.conditions, name];
  const updated = patchSheet(sheet.id, {
    conditions,
    conditionMeta: { ...sheet.conditionMeta, [name]: { rounds: 600, spell, source: casterId } },
  });
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  }
}

function revive(
  campaign: Campaign,
  turnId: string,
  input: { target: CharacterSheet; caster: CharacterSheet; spell: string; level?: number; reason: string },
  name: string,
  rule: { hp: "one" | "all"; withinMinutes: number; ordeal?: boolean },
  cast: Cast,
): HealSpellOutcome {
  const { target } = input;
  if (!target.deathSaves?.dead) {
    return {
      error: `${target.name} is not dead; ${name} returns the dead to life. Heal them with a healing spell instead. Nothing was spent.`,
      refused: "rules",
    };
  }
  const since = minutesSinceDeath(campaign.id, target.id);
  if (since !== null && since > rule.withinMinutes) {
    return {
      error: `${target.name} died ${describeMinutes(since)} ago, longer than ${name} reaches back (${describeMinutes(rule.withinMinutes)}). The spell would fail, so it was not cast. Nothing was spent.`,
      refused: "rules",
    };
  }
  const paid = cast({
    characterId: input.caster.id,
    spell: input.spell,
    ...(input.level !== undefined ? { level: input.level } : {}),
    via: "heal",
    // Who is returned to life: Warrior of the Gods asks it (cast-guard.ts).
    revives: target.id,
    reason: input.reason || `${name} on ${target.name}`,
  });
  if (typeof paid.error === "string") {
    return toolError(paid);
  }
  const back = returnToLife(campaign, turnId, target, { hp: rule.hp, ordeal: rule.ordeal === true, name, reason: `${name} cast by ${input.caster.name}` });
  const { hp, fresh, ordeal, lifted, exhaustion } = back;
  return {
    done: {
      ok: true,
      revived: target.name,
      spell: name,
      hp: `${hp}/${effectiveMaxHp(fresh)}`,
      ...(paid.slot ? { slot: paid.slot } : {}),
      ...(paid.material ? { material: paid.material } : {}),
      ...(ordeal ? { ordeal: "-4 to attack rolls and saving throws, one less after each long rest" } : {}),
      ...(lifted ? { exhaustion: `one level lighter for coming back: now ${exhaustion}` } : {}),
      note: `${target.name} returns to life with ${hp} hit point${hp === 1 ? "" : "s"}; narrate it.`,
    },
  };
}

// One dead creature returned to life, every way the table does it (a spell's
// revive here, Hand of Ultimate Mercy in src/lib/dm/ultimate-mercy.ts): the
// exhaustion level death lifts, the conditions it wakes from, the hit points
// it comes back with, the audit row and the bonds it missed. `hp` is "one",
// "all" (Resurrection) or a number already rolled.
export function returnToLife(
  campaign: Campaign,
  turnId: string,
  target: CharacterSheet,
  rule: { hp: "one" | "all" | number; ordeal: boolean; name: string; reason: string },
): { hp: number; fresh: CharacterSheet; ordeal: string | null; lifted: boolean; exhaustion: number } {
  const name = rule.name;
  const before = getSheetById(target.id) ?? target;
  // "Being raised from the dead reduces a creature's exhaustion level by 1"
  // (SRD 5.1, Conditions, Exhaustion), so one who died of the sixth level
  // comes back at the fifth. The maximum below is read at the new level.
  const exhaustion = Math.max(0, (before.exhaustion ?? 0) - 1);
  const fresh = { ...before, exhaustion };
  const risen = wakeConditions(fresh);
  // Level Up's tracks ease a level with it, and a doom has had its due.
  const met = removeConditions(risen.conditions, risen.conditionMeta, [DOOMED]);
  const eased = tracksEased(met.conditions);
  const woke = { conditions: eased?.conditions ?? met.conditions, conditionMeta: met.meta };
  const hp = rule.hp === "all" ? effectiveMaxHp(fresh) : rule.hp === "one" ? 1 : Math.max(1, Math.min(effectiveMaxHp(fresh), rule.hp));
  // Coming back is an ordeal (Raise Dead, Resurrection): -4 to attack rolls
  // and saving throws, one less after each long rest.
  const ordeal = rule.ordeal ? "returned from death (-4)" : null;
  const conditions = ordeal && !woke.conditions.includes(ordeal) ? [...woke.conditions, ordeal] : woke.conditions;
  const lifted = (before.exhaustion ?? 0) > exhaustion;
  // SRD 5.1, Attunement: "A creature's attunement to an item ends if ... the
  // creature dies." Back among the living they attune again with a short
  // rest; carried through, a revived hero's cloak still gave its +1.
  const unattuned = before.equipment.some((item) => item.attuned || item.attuning)
    ? before.equipment.map((item) => {
        const { attuned: _held, attuning: _waiting, ...rest } = item;
        void _held;
        void _waiting;
        return rest;
      })
    : null;
  const patch = { deathSaves: null, currentHp: hp, conditions, conditionMeta: woke.conditionMeta, ...(lifted ? { exhaustion } : {}), ...(unattuned ? { equipment: unattuned } : {}) };
  const updated = patchSheet(fresh.id, patch);
  const entry = insertSheetAudit({
    campaignId: campaign.id,
    characterId: fresh.id,
    turnId,
    kind: "death_state",
    delta: { revived: name, currentHp: hp, ...(lifted ? { exhaustion } : {}) },
    reason: rule.reason,
    seq: allocateSeq(campaign.id),
    before,
    patch,
  });
  publishPersisted(campaign.id, "sheet_audit", { entry, characterName: fresh.name });
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
    // Back among the living, they know whoever the party met while they lay
    // dead (issue 657): those bonds opened for the living heroes only.
    if (openJoinerBonds(campaign, updated)) {
      publishEphemeral(campaign.id, "relationships_updated", {});
    }
  }
  return { hp, fresh, ordeal, lifted, exhaustion };
}
