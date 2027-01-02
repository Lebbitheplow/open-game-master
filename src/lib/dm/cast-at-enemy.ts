// cast_at_enemy at one creature: a save or automatic spell a player casts.
// The server spends the slot through the one cast guard, rolls the enemy's
// save from its block against the caster's DC, and applies the damage and
// the spell's conditions, each recording the spell and its caster
// (spell-effects.ts). An area or multi-target spell is resolved one creature
// at a time for one slot (cast-guard.ts open casts): the model's call lists
// them all (cast-at-enemy-targets.ts) and each comes here. Split out
// of cast-tools.ts, which re-exports it; this module imports mutations (for
// the slot spend) and must never be imported by it.

import { hitDiceOf } from "@/lib/bestiary/hit-points-logic";
import { targetUnits } from "@/lib/dm/cast-materials";
import { withstoodMark, withstoodProblem } from "@/lib/dm/spell-withstood";
import { castMarked, markCast } from "@/lib/dm/cast-bonus";
import { outsider } from "@/lib/dm/cast-foes";
import { noFightRefusal } from "@/lib/dm/cast-foes-scene";
import { asksStorySave } from "@/lib/dm/story-saves";
import { heldActionNamed } from "@/lib/srd/workshop-actions";
import { heldActionNumbers } from "@/lib/srd";
import { saveSaid } from "@/lib/roll-parts";
import { sparedByIntelligence } from "@/lib/dm/spell-spares-logic";
import { READ_THOUGHTS, isSuggestion, thoughtsReadBy } from "@/lib/dm/read-thoughts";
import { isConditionNamed, isNamed } from "@/lib/srd/feature-names";
import { shieldAgainstMagicMissile } from "@/lib/dm/enemy-reactions";
import { extendedMeta, factsAsCast, heightenedSave, secondTargetProblem } from "@/lib/dm/mt-srd-metamagic";
import { spendRealityRend } from "@/lib/dm/genre-a-cyberpunk-spends";
import { magicImmunityNote } from "@/lib/dm/monster-traits";
import { describeConditionDuration, removeConditions, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { immuneToCondition } from "@/lib/dm/damage-logic";
import { z } from "zod";
import { placeSpellZone } from "@/lib/dm/zone-cast";
import { commitZoneMove, planZoneMove } from "@/lib/dm/zone-move";
import { zoneRowFor } from "@/lib/battlemap/zones-spells";
import { coverFor } from "@/lib/dm/attack-spatial";
import { schematicSaveCover } from "@/lib/dm/genre-b-steampunk-cover";
import { zoneArgsSchema, zonePlacement } from "@/lib/dm/zone-args";
import { bindsWorthResisting } from "@/lib/dm/legendary-logic";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, patchEnemyConditions, recordEncounterTarget } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import type { DmTurn } from "@/lib/db/dm-turns";
import { isValidExpression } from "@/lib/dice";
import { spellSaveDcFor, castsSpells } from "@/lib/srd";
import { spellDamageFor, spellFactsFor, spellMechanicsFor } from "@/lib/content";
import { asTakenWillingly, unwillingSaveFor } from "@/lib/srd/unwilling-saves";
import { castRedirect } from "@/lib/dm/cast-redirect";
import { CAST_ON_THEMSELF, onThemselvesProblem, selfSpellRefusal } from "@/lib/dm/self-spell";
import { castInStorm } from "@/lib/dm/cast-storm";
import { beamHeld, beamProblem, noteBeamAction } from "@/lib/dm/witch-bolt";

export { castRedirect };
import { conditionEffectsFor } from "@/lib/srd/condition-effects";
import type { SaveAbility } from "@/lib/bestiary/statblock";
import { applyDmMutation, canonicalCondition, castBarred } from "@/lib/dm/mutations";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { getFoe, resolveTargetFoe } from "@/lib/dm/sheet-foe";
import { hostileTo, standingFoesLine, unknownCombatantRef } from "@/lib/dm/combatant";
import { isSheetFoe } from "@/lib/dm/combat-sides-logic";
import { resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import { normalizeAbility } from "@/lib/dm/arg-coerce";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { planSpellFx } from "@/lib/battlemap/fx-plan";
import { soundOffBoard, tokenPosition } from "@/lib/dm/fx";
import { captureDirectFx, publishDirectFx } from "@/lib/dm/resolved-area-fx";
import { rollEnemySave, settleFailedSave } from "@/lib/dm/forced-save";
import { charmedBy } from "@/lib/dm/enemy-profile";
import { beguilingBroken } from "@/lib/dm/mt-fb-arrow-riders";
import { duelBroken } from "@/lib/dm/compelled-duel";
import { majestyFailsSave } from "@/lib/dm/ar-wbf-bard-casting-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { castDamageType } from "@/lib/dm/ar-ws-awakened";
import { castToNoEffect, spellReachProblem, spellWardOn } from "@/lib/dm/cast-reach";
import { landSpellDamage } from "@/lib/dm/cast-at-enemy-damage";
import { spellConditionMeta } from "@/lib/dm/spell-effects";
import { textKey } from "@/lib/language/text-logic";
import { areaShareProblem, markRepeatStruck, openAreaCast, recordAreaShare, repeatStrikeProblem } from "@/lib/dm/area-casting";
import { castShares } from "@/lib/srd/spell-mechanics";
// What the spell does beyond damage and condition (src/lib/dm/spell-riders.ts).
import { afterEnemySave, chosenCondition, conditionMetaFor, heatMetalGrip, layOnEnemy, spellAutoSave, spellSaveOptions, turnEndMark } from "@/lib/dm/spell-riders";
import { sleepPool } from "@/lib/dm/spell-pool";
import { handleDispelMagic } from "@/lib/dm/dispel";
import { overchannelProblem, payOverchannel } from "@/lib/dm/caster-features";
import { castingHold } from "@/lib/dm/spell-planes";
import { castShapeAtEnemy, enemyShapeSpellFor } from "@/lib/dm/enemy-polymorph";
import { handleCastBuff } from "@/lib/dm/cast-buff";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";
import { spellHeldProblem, grantedCastOf } from "@/lib/dm/cast-rules";
import { paidByItem } from "@/lib/srd/item-cast-credit";
import { itemCastOpen } from "@/lib/dm/item-casts";
import { scrollNumbers } from "@/lib/dm/consumables";
import { conditionNameRefusal } from "@/lib/dm/set-condition";
import { swallowCover } from "@/lib/dm/swallow";
import { genreCastsAtMaximum } from "@/lib/dm/genre-a-casts";
import { proofUnresisted } from "@/lib/dm/genre-gh-proof";

const castArgsSchema = z.object({
  characterId: z.string(),
  targetEnemyId: z.string(),
  spell: z.string().max(80),
  saveAbility: z.preprocess(normalizeAbility, z.enum(["str", "dex", "con", "int", "wis", "cha"])).optional(),
  level: z.coerce.number().int().min(1).max(9).optional(),
  damage: z.string().max(30).optional(),
  damageType: z.string().max(30).optional(),
  halfOnSave: z.coerce.boolean().optional(),
  condition: z.string().max(40).optional(),
  rounds: z.coerce.number().int().min(1).max(100).optional(),
  // Magic Missile: how many of the casting's darts strike this target.
  darts: z.coerce.number().int().min(1).max(20).optional(),
  // Dispel Magic: the spell to end on the target, when it holds several.
  endSpell: z.string().max(80).optional(),
  // A wizard's Overchannel: the spell's maximum damage (caster-features.ts).
  overchannel: z.coerce.boolean().optional(),
  // Polymorph and True Polymorph: the beast the creature becomes.
  variant: z.string().max(40).optional(),
  reason: z.string().optional(),
  ...zoneArgsSchema,
});

// Suggestion on a guard at the gate, sent here because it asks a save: he is in
// no fight, and starting one is not what the player asked for. It was refused
// and then cast through use_spell_slot with nobody rolling (arc run 2026-12-28,
// #9), so the call is carried there, where his save is rolled (story-saves.ts).
function castOnPerson(campaign: Campaign, turn: DmTurn, sheet: CharacterSheet, args: z.infer<typeof castArgsSchema>, sheets: CharacterSheet[], sheetsById: Map<string, CharacterSheet>): ToolResult | null {
  const person = asksStorySave(campaign, args.spell) ? outsider(campaign.id, getActiveEncounter(campaign.id), args.targetEnemyId) : null;
  if (!person) {
    return null;
  }
  return applyDmMutation(campaign, turn.id, "use_spell_slot", JSON.stringify({ characterId: sheet.id, spell: args.spell, onNpc: person.name, ...(args.level ? { level: args.level } : {}) }), sheets, sheetsById).result;
}

function noFight(campaign: Campaign, rawArguments: string, storySave = false): ToolResult {
  const other = storySave ? " For somebody of the story and no fight, send use_spell_slot with onNpc naming them: the server rolls their save." : "";
  return noFightRefusal(campaign.id, `No active encounter: cast_at_enemy aims at an enemy in a fight. Call start_encounter first.${other}`, rawArguments);
}

export function handleCastAtEnemy(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  // Hellish Rebuke resolved by use_reaction once its trigger is checked
  // (src/lib/dm/reaction-spells.ts), which spends the reaction itself.
  options: { asReaction?: boolean } = {},
): ToolResult {
  const via = options.asReaction ? "reaction" : "enemy";
  const encounter = getActiveEncounter(campaign.id);
  let args: z.infer<typeof castArgsSchema>;
  try {
    args = castArgsSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    if (!encounter) {
      return noFight(campaign, rawArguments);
    }
    return badArguments("Invalid arguments: cast_at_enemy needs characterId, targetEnemyId, spell, and saveAbility.", error, rawArguments);
  }
  const staleSheet = resolveSheetRef(args.characterId, sheets, sheetsById);
  const sheet = staleSheet ? (getSheetById(staleSheet.id) ?? staleSheet) : null;
  if (!sheet) {
    return unknownSheetRef("characterId", args.characterId, sheets);
  }
  const story = castOnPerson(campaign, turn, sheet, args, sheets, sheetsById);
  if (story) {
    return story;
  }
  if (!encounter) {
    return noFight(campaign, rawArguments, asksStorySave(campaign, args.spell));
  }
  // A reaction spell is asked by the cast guard's reaction gate instead,
  // which judges one answering the hit that dropped the caster as they stood
  // before it (issue 233).
  if (sheet.currentHp <= 0 && spellFactsFor(args.spell, spellAuthorsFor(campaign))?.castingTime !== "reaction") {
    return { error: `${sheet.name} is at 0 HP and cannot cast.`, refused: "rules" };
  }
  // A race's spell is cast with no Spellcasting feature (a tiefling
  // fighter's Infernal Legacy, src/lib/srd/granted-casts.ts), and so is one
  // an item paid for, as it runs on (a fighter with a wand or a stored spell).
  // So is a later target of a casting an item made this turn (item-casts.ts).
  const itemPaid = paidByItem(sheet, args.spell ?? "") ?? itemCastOpen(campaign.id, sheet, args.spell ?? "");
  // A workshop feature's action is its holder's to use, caster or not
  // (src/lib/srd/workshop-actions.ts).
  const heldAction = heldActionNamed(sheet, args.spell ?? "");
  if (!castsSpells(sheet) && !itemPaid && !heldAction && !grantedCastOf(sheet, args.spell ?? "", spellFactsFor(args.spell ?? "", spellAuthorsFor(campaign)))) {
    return { error: `${sheet.name} cannot cast spells.`, refused: "rules" };
  }
  // Multiclass: the DC follows the class whose list carries the spell; a
  // race's spell, the ability the race names.
  // An item that names no DC (a Wand of Magic Missiles, whose spell asks no
  // save) in the hands of someone with no spell DC of their own: a scroll's.
  const dc = spellSaveDcFor(sheet, args.spell ?? "") ?? (itemPaid ? scrollNumbers(itemPaid.level).saveDc : null);
  if (dc === null) {
    return { error: `${sheet.name} cannot cast spells.`, refused: "rules" };
  }
  // The target is any combatant (src/lib/dm/combatant.ts): an enemy, or a
  // character fighting on the other side, who saves and takes the spell as
  // the character it is (sheet-foe.ts).
  const enemy = resolveTargetFoe(campaign.id, encounter, args.targetEnemyId);
  if (!enemy) {
    return unknownCombatantRef(campaign.id, encounter, "targetEnemyId", args.targetEnemyId);
  }
  // Swallowed: from inside, only the creature that swallowed them; into one,
  // nothing from outside (swallow.ts).
  // Dispel Magic reaches a sphere or a prison and ends it.
  const dispels = Boolean(spellMechanicsFor({ spell: args.spell, userIds: spellAuthorsFor(campaign) })?.mech.dispel);
  const inside = swallowCover({ kind: "sheet", id: sheet.id }, { kind: isSheetFoe(enemy) ? "sheet" : "enemy", id: enemy.id }, dispels);
  if (inside) {
    return { error: `${inside} Nothing was spent.`, refused: "rules" };
  }
  if (isSheetFoe(enemy) && !hostileTo(encounter, { kind: "sheet", id: sheet.id }, { kind: "sheet", id: enemy.id })) {
    // Levitate or Resilient Sphere at a friend, who is willing: cast_buff lays
    // it with no save (unwilling-saves.ts).
    const known = spellMechanicsFor({ spell: args.spell, userIds: spellAuthorsFor(campaign) });
    if (known && asTakenWillingly(known.runsAs ?? known.name, known.mech)) {
      return handleCastBuff(campaign, turn, JSON.stringify({ characterId: sheet.id, spell: args.spell, targetCharacterIds: [enemy.id], level: args.level, reason: args.reason }), sheets, sheetsById);
    }
    return { error: `${enemy.displayName} fights on ${sheet.name}'s side: cast_at_enemy does not aim at an ally. Nothing was spent.`, refused: "rules" };
  }
  // A casting that reaches its caster alone (Ascendant Step, Boots of Levitation).
  const aside = onThemselvesProblem(sheet, args.spell, args.spell, spellAuthorsFor(campaign));
  if (aside) {
    return aside;
  }
  // Imprisonment's component is priced by the Hit Dice of the creature it is
  // cast at, which its own block or sheet tells.
  const units = targetUnits(spellFactsFor(args.spell, spellAuthorsFor(campaign)), (isSheetFoe(enemy) ? sheetsById.get(enemy.id)?.level : undefined) ?? hitDiceOf(enemy.stats).count);
  const barred = castBarred(campaign, turn.id, { characterId: sheet.id, spell: args.spell, ...(args.level ? { level: args.level } : {}), ...(args.damageType ? { swapType: args.damageType } : {}), ...units, via }, sheets, sheetsById);
  if (barred) {
    return barred;
  }
  if (enemy.status !== "alive") {
    const standing = standingFoesLine(campaign.id, encounter);
    return { error: `${enemy.displayName} is already ${enemy.status}.${standing ? ` Still standing: ${standing}.` : ""} Ask the player which living enemy to target instead.`, retry: true };
  }
  // SRD 5.1, Charmed: no harmful magic at the charmer (monsters workstream).
  if (charmedBy(sheet.conditions, sheet.conditionMeta, enemy.id)) {
    return { error: `${sheet.name} is charmed by ${enemy.displayName} and cannot target it with harmful magic. Nothing was spent; pick another target.`, refused: "rules" };
  }
  // A caster Etherealness or Maze took away reaches nobody here (spell-planes.ts).
  const away = castingHold(sheet);
  if (away) {
    return away;
  }
  // The content pack decides how a known spell resolves; the model's
  // arguments are corrected rather than trusted. Unknown spells resolve only
  // when the table's own homebrew defines them (src/lib/dm/spell-authors.ts).
  const authors = spellAuthorsFor(campaign);
  const asKnown = spellMechanicsFor({ spell: args.spell, userIds: authors });
  // Witch Bolt's beam: while it holds, its damage lands by itself and only on
  // what it is connected to (src/lib/dm/witch-bolt.ts).
  const beam = asKnown && beamHeld(sheet, asKnown.name, asKnown.mech) ? asKnown.mech.repeatDice : undefined;
  if (beam && asKnown) {
    const cut = beamProblem(campaign, turn.id, sheet, encounter.id, enemy, asKnown.name, spellFactsFor(args.spell, authors));
    if (cut) {
      return cut;
    }
  }
  const resolvedMech = asKnown && beam ? { ...asKnown, mech: { ...asKnown.mech, resolution: "auto" as const } } : asKnown;
  if (resolvedMech?.mech.dispel) {
    return handleDispelMagic(campaign, turn, sheets, sheetsById, {
      caster: sheet,
      spell: resolvedMech.name,
      level: args.level,
      target: { kind: isSheetFoe(enemy) ? "sheet" : "enemy", id: enemy.id },
      endSpell: args.endSpell,
      reason: args.reason,
    });
  }
  // A spell the engine casts on characters as a buff (Polymorph, Enlarge/
  // Reduce), at a character on the other side: its own path on the sheet,
  // with the save an unwilling creature makes (hostile-buffs.ts).
  if (resolvedMech?.mech.buff && isSheetFoe(enemy)) {
    const asBuff = { characterId: sheet.id, spell: args.spell, targetCharacterIds: [enemy.id], variant: args.variant, level: args.level, reason: args.reason };
    return handleCastBuff(campaign, turn, JSON.stringify(asBuff), sheets, sheetsById);
  }
  // Polymorph and True Polymorph: the beast in variant (enemy-polymorph.ts).
  // A table's workshop copy turns its target by the spell it runs as.
  if (resolvedMech && enemyShapeSpellFor(resolvedMech.runsAs ?? resolvedMech.name) && castsSpells(sheet)) {
    const spell = resolvedMech.name;
    const spend = (cast: Record<string, unknown>) => applyDmMutation(campaign, turn.id, "use_spell_slot", JSON.stringify(cast), sheets, sheetsById).result;
    const shaped = castShapeAtEnemy(campaign, turn, { caster: sheet, enemy, spell, runsAs: resolvedMech.runsAs, variant: args.variant, level: args.level, reason: args.reason, authors }, spend);
    if (!("error" in shaped)) {
      beguilingBroken(campaign.id, sheet.id, enemy.id);
    }
    return shaped;
  }
  // Enlarge/Reduce at a creature on a stat block: cast_buff lays it, with the
  // creature's save (hostile-buffs.ts).
  if (resolvedMech?.mech.buff && unwillingSaveFor(resolvedMech.runsAs ?? resolvedMech.name)) {
    const asBuff = { characterId: sheet.id, spell: args.spell, targetEnemyId: enemy.id, variant: args.variant ?? args.condition, level: args.level, reason: args.reason };
    return handleCastBuff(campaign, turn, JSON.stringify(asBuff), sheets, sheetsById);
  }
  const redirect = castRedirect(resolvedMech, "save");
  if (redirect) {
    return redirect;
  }
  // The range as this caster casts it (Distant Spell: mt-srd-metamagic.ts).
  const facts = factsAsCast(sheet, spellFactsFor(args.spell, authors));
  const mech = resolvedMech?.mech ?? null;
  const corrections: string[] = [];
  // A name the server does not know is read against the sheet first: a typo
  // or another language is fixed from the caster's list, not sent a save.
  const unheld = !mech && !facts ? spellHeldProblem(sheet, args.spell, null) : null;
  if (unheld) {
    return { ...unheld, error: `${unheld.error} Nothing was spent.` };
  }
  // A Self spell with no rules of the engine's (Misty Step) took the save and
  // the damage the call sent and struck the target with them.
  const alone = selfSpellRefusal(sheet.name, facts?.name ?? args.spell, authors, CAST_ON_THEMSELF);
  if (alone) {
    return alone;
  }
  if (!mech?.save && !args.saveAbility && mech?.resolution !== "auto") {
    return { error: "cast_at_enemy needs saveAbility for a spell the server does not know.", retry: true };
  }
  let ability = (mech?.save ?? args.saveAbility ?? "wis") as SaveAbility;
  if (mech?.save && args.saveAbility && mech.save !== args.saveAbility) {
    corrections.push(
      `${resolvedMech?.name} forces a ${mech.save.toUpperCase()} save, not ${args.saveAbility.toUpperCase()}; the server rolled the real one.`,
    );
    ability = mech.save;
  }
  const autoHit = mech?.resolution === "auto";
  const pool = mech?.hitPointPool ?? null;
  const halfOnSave = mech ? Boolean(mech.halfOnSave) : Boolean(args.halfOnSave);
  if (mech && args.halfOnSave !== undefined && Boolean(args.halfOnSave) !== Boolean(mech.halfOnSave) && !autoHit) {
    corrections.push(
      mech.halfOnSave
        ? "A successful save halves the damage (the pack says so)."
        : "A successful save means no effect (the pack says so).",
    );
  }
  let damageType = mech?.damageType ?? args.damageType;
  const spellName = resolvedMech?.name ?? facts?.name ?? args.spell;
  const spellLevel = resolvedMech?.spellLevel ?? facts?.level ?? 1;
  // What the spell rolls from the slot the caller named; checked here so a
  // cast that could not resolve spends nothing. A spell that deals no damage
  // takes none, whatever dice the caller sends.
  const rolled = beam
    ? { dice: beam, note: `${beam} from the beam`, spellLevel: asKnown?.spellLevel ?? 1 }
    : spellDamageFor({
        spell: args.spell,
        userIds: authors,
        casterLevel: sheet.level,
        slotLevel: args.level,
        ...(args.darts ? { darts: args.darts } : {}),
        // Toll the Dead's d12 at a creature missing hit points (issue 1539),
        // Divine Retribution's extra d8 at a fiend.
        target: enemy,
      });
  // An action's damage adds the ability its author picked.
  const actionDamage = heldAction ? heldActionNumbers(sheet, heldAction.action.name)?.damageBonus : undefined;
  const named = rolled && actionDamage ? { ...rolled, dice: `${rolled.dice}${actionDamage > 0 ? "+" : ""}${actionDamage}` } : rolled;
  const callerDice = mech?.noDamage ? undefined : args.damage;
  // The spell's own condition wins over the model's guess; the caster
  // chooses among a spell's variants (Blindness/Deafness).
  const mechCondition = mech?.condition ?? null;
  const wanted = args.condition ? canonicalCondition(args.condition) : null;
  const misnamed = !mechCondition && args.condition ? conditionNameRefusal(args.condition) : null;
  if (misnamed) {
    return misnamed;
  }
  // Command's word, Eyebite's form: the caller's pick among what the spell
  // offers (src/lib/dm/spell-riders.ts).
  const picked = mechCondition ? chosenCondition(mechCondition, args.condition ?? null) : null;
  if (picked && "error" in picked) {
    return picked;
  }
  const conditions = pool
    ? [canonicalCondition(pool.condition)]
    : picked
      ? [canonicalCondition(picked.name), ...(mechCondition?.also ?? []).map(canonicalCondition), ...picked.extra]
      : wanted
        ? [wanted]
        : [];
  if (!pool && !(named?.dice ?? callerDice) && !conditions.length && !mech?.riders) {
    return { error: "cast_at_enemy needs damage and/or condition; otherwise nothing happens.", retry: true };
  }
  const guessed = named?.dice ?? callerDice;
  if (guessed && !isValidExpression(guessed)) {
    return { error: `Invalid damage expression "${guessed}".`, retry: true };
  }
  const pickedWord = picked && (picked.extra.length || picked.name !== mechCondition?.name);
  if (mechCondition && wanted && !conditions.includes(wanted) && !pickedWord) {
    corrections.push(
      `${resolvedMech?.name} applies ${conditions.join(" and ")}, not ${args.condition}; the server used the real one.`,
    );
  }
  const main = conditions[0] ?? null;
  // Suggestion and Irresistible Dance hold nothing that cannot be charmed,
  // and stone takes no poisoning (damage-logic.ts immuneToCondition).
  const immuneTo = [main, mech?.immuneIfImmuneTo].find(
    (name): name is string => Boolean(name && immuneToCondition(enemy, name)),
  );
  // A spell that only lays the condition is cast, and spent, and does
  // nothing; one that also deals damage deals it, the condition dropped
  // where it is laid (src/lib/dm/spell-riders.ts layOnEnemy).
  const immune = immuneTo && !pool && !guessed ? `${enemy.displayName} is immune to ${immuneTo}: ${spellName} has no effect on it.` : null;
  // Hold Person holds a humanoid and nothing else.
  const creatureType = (enemy.stats.type ?? "").toLowerCase();
  // A stat block that names no type is not refused on a guess.
  if (creatureType && mech?.targetTypes?.length && !mech.targetTypes.some((type) => creatureType.includes(type))) {
    return {
      error: `${spellName} affects only ${mech.targetTypes.join(" or ")} creatures, and ${enemy.displayName} is ${creatureType ? `a ${creatureType}` : "not one"}. Nothing was spent; pick another target or another spell.`,
      refused: "rules",
    };
  }
  // A free casting held to some creatures (a serpentfolk's animal friendship
  // "on snakes only", counter-casts.ts FreeLimit onlyOn): another beast is
  // refused with nothing spent, unless the caster's own slots cast it too,
  // when a slot pays as for any casting (cast-guard.ts freeFits).
  const grant = grantedCastOf(sheet, spellName, facts);
  const onlyOn = grant?.freeLimit?.onlyOn;
  const outsideFree = Boolean(onlyOn?.length) && !freeLimitHolds(onlyOn!, enemy);
  if (outsideFree && !grant?.slotsToo) {
    return {
      error: `${sheet.name} casts ${spellName} through ${grant!.source} only ${grant!.freeLimit!.words}, and ${enemy.displayName} is not one. Nothing was spent; pick another target or another spell.`,
      retry: true,
    };
  }
  // Hold Monster and Command on the undead, Blight on a construct: cast, and
  // spent, to no effect (SRD 5.1).
  // Hideous Laughter on a creature of Intelligence 4 or less: "isn't
  // affected" (SRD 5.1), cast and spent the same way. It laughed a wolf to
  // the ground.
  const spared =
    (creatureType && mech?.immuneTypes?.some((type) => creatureType.includes(type)) ? `${spellName} has no effect on ${creatureType} creatures, and ${enemy.displayName} is one.` : null) ??
    sparedByIntelligence(spellName, mech?.sparesIntAtMost, { name: enemy.displayName, int: enemy.stats.abilities?.int });
  if (args.overchannel) {
    const problem = overchannelProblem(sheet, facts, Boolean(named?.dice ?? callerDice));
    if (problem) {
      return { ...problem, error: `${problem.error} Nothing was spent.` };
    }
  }
  // A held spell coming again with no new casting (issue 659): one that
  // moves its area (Flaming Sphere's ram, Moonbeam's beam) is measured from
  // the area, within the spell's own move; Heat Metal's heat strikes what it
  // already heats, wherever it is now. Neither is held to the range from the
  // caster a new casting is.
  const held = Boolean(mech?.repeat) && textKey(sheet.concentratingOn ?? "") === textKey(spellName);
  const withstood = withstoodProblem(campaign, { spell: spellName, caster: sheet, target: { name: enemy.displayName, conditions: enemy.conditions, conditionMeta: enemy.conditionMeta }, holding: held });
  if (withstood) {
    return withstood;
  }
  const zoneRow = zoneRowFor({ spell: spellName, ...(resolvedMech?.runsAs ?? facts?.runsAs ? { runsAs: resolvedMech?.runsAs ?? facts?.runsAs ?? undefined } : {}) });
  const zoneMove = held && mech?.repeat ? planZoneMove({ encounter, caster: sheet, spell: spellName, runsAs: resolvedMech?.runsAs ?? facts?.runsAs, repeatCost: mech.repeat, toward: { refId: enemy.id } }) : null;
  if (zoneMove && "refused" in zoneMove) {
    return zoneMove.refused;
  }
  const heatsWhatItHeld = held && !zoneRow && mech?.resolution === "auto";
  const reach = zoneMove || heatsWhatItHeld ? null : spellReachProblem({
    encounterId: encounter.id,
    casterId: sheet.id,
    casterName: sheet.name,
    targetId: enemy.id,
    targetName: enemy.displayName,
    facts,
  });
  if (reach) {
    return reach;
  }
  const ward = spellWardOn({ encounterId: encounter.id, casterId: sheet.id, targetId: enemy.id, targetName: enemy.displayName, facts });
  // A concentration area coming again strikes a creature once a turn, on an
  // event; another creature of one area casting fits its one placement
  // (src/lib/dm/area-casting.ts).
  const target = { id: enemy.id, name: enemy.displayName };
  const repeating = mech?.repeat === "free" && textKey(sheet.concentratingOn ?? "") === textKey(spellName);
  const area = repeating
    ? repeatStrikeProblem(encounter, { spell: spellName, casterId: sheet.id, target })
    : areaShareProblem({ encounter, caster: sheet, spell: spellName, authors, rangeFeet: facts?.range.kind === "feet" ? facts.range.feet : null, rangeSelf: facts?.range.kind === "self", target, ...(args.atX !== undefined && args.atY !== undefined ? { at: { x: args.atX, y: args.atY } } : {}) });
  if (area) {
    return area;
  }
  // A casting that takes one creature and holds one more (Twinned Spell)
  // takes a second creature, never the first again (mt-srd-metamagic.ts).
  const again = repeating ? null : secondTargetProblem(openAreaCast(encounter, sheet.id, spellName), castShares(mech, { spellLevel, slotLevel: args.level ?? null, casterLevel: sheet.level }), spellName, target);
  if (again) {
    return again;
  }

  // The cast itself, through the one guard (src/lib/dm/cast-guard.ts): who
  // may cast, what they hold, the slot of the spell's own level when none is
  // named, the turn, the material and concentration. A refusal refuses.
  const cast = applyDmMutation(
    campaign,
    turn.id,
    "use_spell_slot",
    JSON.stringify({
      characterId: sheet.id,
      spell: args.spell,
      ...(args.level ? { level: args.level } : {}),
      // Magic Missile: the darts named, or every dart the casting holds.
      ...(mech?.darts ? { uses: args.darts ?? 20 } : {}),
      // A Scribe's damage type swap is the guard's to judge (ar-ws-awakened.ts).
      ...(args.damageType ? { swapType: args.damageType } : {}),
      ...(outsideFree ? { freeFits: false } : {}),
      ...units,
      via,
      reason: (args.reason ?? "").slice(0, 200),
    }),
    sheets,
    sheetsById,
  ).result;
  if ("error" in cast) {
    return cast;
  }
  // A Beguiling Arrow's charm ends when the ally it charmed the creature by
  // casts at it: harm or a save either way (mt-fb-arrow-riders.ts). A cast
  // refused above has done neither.
  beguilingBroken(campaign.id, sheet.id, enemy.id);
  // Nor is a duel one with somebody else (compelled-duel.ts).
  const duelEnded = duelBroken(campaign, turn.id, sheet.id, [enemy.id]);
  if (beam) {
    noteBeamAction(campaign.id, sheet.id);
  }
  damageType = castDamageType(sheet, cast, { name: spellName, asked: args.damageType, own: mech?.damageType, second: mech?.secondType, level: facts?.level ?? null, authors });
  const slotLevel = typeof cast.slotLevel === "number" ? cast.slotLevel : undefined;
  // The darts this call throws: what the casting still held, in a fight.
  const darts = mech?.darts && typeof cast.uses === "number" ? cast.uses : args.darts;
  // A bolt of Call Lightning called in a storm, or a later one of its casting.
  const storm = Boolean(mech?.stormDice) && castInStorm(campaign.id, sheet, spellName, Boolean(cast.repeat));
  const scaled =
    beam || (slotLevel === args.level && darts === args.darts && !storm)
      ? named
      : spellDamageFor({
          spell: args.spell,
          userIds: authors,
          casterLevel: sheet.level,
          slotLevel,
          ...(darts ? { darts } : {}),
          target: enemy,
          storm,
        });
  const base: Record<string, unknown> = {
    spell: spellName,
    caster: sheet.name,
    target: enemy.displayName,
    ...(cast.cost ? { cost: cast.cost } : {}),
    ...(cast.slot ? { slot: cast.slot } : {}),
    ...(cast.repeat ? { repeat: cast.repeat } : {}),
    // A creature's Counterspell that failed to stop it.
    ...(cast.counterspell ? { counterspell: cast.counterspell } : {}),
    ...(cast.droppedConcentration ? { droppedConcentration: cast.droppedConcentration } : {}),
    // A weapon put away to free a hand for the casting (cast-guard.ts).
    ...(cast.stowed ? { stowed: cast.stowed } : {}),
    ...(cast.hiding ? { hiding: cast.hiding } : {}),
    ...(cast.shares ? { shares: cast.shares } : {}),
    ...(cast.continuing ? { continuing: cast.continuing } : {}),
    // What a Metamagic option paid did to this cast (mt-srd-metamagic.ts).
    ...(cast.metamagic ? { metamagic: cast.metamagic } : {}),
  };
  // A Flaming Sphere is cast onto the board, not at a creature: it appears
  // beside the one named, and nobody saves until a creature ends its turn
  // within 5 feet of it or a later bonus action rams it (SRD 5.1, issue
  // 659). It rolled a save at its target as it was cast.
  if (zoneRow?.moves?.rams && !held) {
    const laid = placeSpellZone(campaign, { spell: spellName, runsAs: resolvedMech?.runsAs ?? facts?.runsAs, caster: { kind: "pc", id: sheet.id, name: sheet.name }, slotLevel: slotLevel ?? null, dc, beside: enemy.id, paidBy: sheet });
    return {
      ok: true,
      ...base,
      ...(laid ? { area: laid } : {}),
      note: `${spellName} appears beside ${enemy.displayName}; it deals no damage as it is cast. The server rolls the save of a creature that ends its turn within 5 feet of it; a bonus action on a later turn rams it into a creature with cast_at_enemy and the spell again. Narrate exactly this.`,
    };
  }
  // A ward around the target, an immunity to the spell's condition or
  // creature type, or Limited Magic Immunity (the rakshasa, src/lib/dm/monster-traits.ts): the
  // spell is cast, and spent, and does nothing to it (SRD 5.1).
  // Shield takes every Magic Missile dart, raised now if it is not up yet
  // (enemy-reactions.ts), read on the live fight so its reaction counts.
  const live = getActiveEncounter(campaign.id);
  const noEffect = ward ?? immune ?? spared ?? magicImmunityNote(enemy, spellName, slotLevel ?? facts?.level ?? 0) ?? (isNamed(spellName, "magic missile") && live && !isSheetFoe(enemy) ? shieldAgainstMagicMissile(live, enemy) : null);
  if (noEffect) {
    return { ok: true, ...base, ...castToNoEffect(noEffect) };
  }
  const source = { spell: spellName, casterId: sheet.id, slotLevel: slotLevel ?? null };

  if (pool) {
    return {
      ...base,
      ...sleepPool(campaign, encounter.id, sheet, enemy, spellName, pool, {
        spellLevel,
        slotLevel: slotLevel ?? spellLevel,
        continuing: Boolean(cast.continuing),
        source,
        note: mech?.note,
      }),
    };
  }
  const damageExpression = mech?.noDamage ? undefined : (scaled?.dice ?? args.damage);
  // Overchannel: the dice at their maximum, and its price after the cast. The
  // dice stay written (landSpellDamage maximizes them) so a spell of two types
  // keeps both: collapsed to one number here, Ice Storm landed all as hail.
  // Darts sent out a call at a time are one overchanneled spell, paid once.
  const channeling = Boolean(cast.continuing) && castMarked(campaign.id, sheet.id, spellName, "overchannel");
  const overchannel = Boolean((args.overchannel || channeling) && damageExpression);
  // Their Power, Your Hands: the stigmata it pays for at its maximum (genre-a-casts.ts).
  const genreMaximum = Boolean(damageExpression) && genreCastsAtMaximum(sheet, spellLevel) !== null;
  if (overchannel && !channeling) {
    base.overchannel = payOverchannel(campaign, turn, sheet.id, spellLevel);
    markCast(campaign.id, sheet.id, spellName, "overchannel");
  }
  // Reality Rend: the next damaging psionic at its maximum (genre-a-cyberpunk-spends.ts).
  const rend = damageExpression ? spendRealityRend(campaign, sheet) : null;
  if (rend) {
    base.realityRend = rend;
  }

  // The enemy's save, from its real stat block with its conditions and
  // lasting effects (src/lib/dm/forced-save.ts). Auto-hit spells (Magic
  // Missile, Heat Metal) and spells that allow none (Power Word Stun) skip it.
  let saved = false;
  // Read Thoughts: "The target automatically fails its saving throw against
  // the spell", and the reading ends with the casting (read-thoughts.ts).
  const readFails = isSuggestion(spellName) && thoughtsReadBy(enemy, sheet.id);
  if (readFails) {
    const reading = enemy.conditions.find((entry) => isConditionNamed(entry, READ_THOUGHTS)) ?? READ_THOUGHTS;
    const cleared = removeConditions(enemy.conditions, enemy.conditionMeta as ConditionMetaMap, [reading]);
    patchEnemyConditions(enemy.id, cleared.conditions, cleared.meta as typeof enemy.conditionMeta);
    base.readThoughts = `${enemy.displayName}, whose thoughts ${sheet.name} reads, fails the save against ${spellName}.`;
  }
  const noSave = autoHit || readFails || Boolean(mechCondition?.noInitialSave) || mechCondition?.hpAtMost !== undefined;
  // Stinking Cloud cannot touch a creature immune to poison.
  const untouched = spellAutoSave(mech, enemy);
  // Mantle of Majesty: the creature the bard charmed rolls no save.
  const majesty = majestyFailsSave(sheet, spellName, charmedBy(enemy.conditions, enemy.conditionMeta as Parameters<typeof charmedBy>[1], sheet.id));
  if (noSave) {
    base.autoHit = true;
  } else if (untouched) {
    saved = true;
    Object.assign(base, { saved: true, dc, note: untouched });
  } else if (majesty) {
    Object.assign(base, { autoFailed: majesty, dc, saved: false });
  } else {
    // A legendary creature spends a resistance on a failure that would bind
    // it, decided at the save so the damage follows the success too
    // (src/lib/dm/legendary-logic.ts bindsWorthResisting).
    const resist = bindsWorthResisting(conditions, Boolean(mechCondition?.endsWith));
    const save = rollEnemySave(campaign.id, enemy, ability, dc, {
      magical: true,
      // Proof's spell is not resisted by Legendary Resistance (genre-gh-proof.ts).
      resist: proofUnresisted(resist, sheet),
      against: conditions,
      // Cover between the caster and the target counts on a DEX save,
      // unless the spell says it does not (Sacred Flame): SRD 5.1, Cover.
      // Precision Engineering's schematic counts less of it (genre-b-steampunk-cover.ts).
      cover: mech?.ignoresCover ? 0 : schematicSaveCover(sheet, coverFor(encounter.id, sheet.id, enemy.id)),
      // Corona of Light leans only against fire and radiant spells.
      ...(damageType ? { damageType } : {}),
      ...spellSaveOptions(mech, enemy),
      // Heightened Spell paid for this cast (mt-srd-metamagic.ts).
      ...heightenedSave(campaign, sheet.id),
      record: { turn, save: saveSaid("against", spellName) },
    });
    saved = save.success;
    Object.assign(base, {
      ...(save.autoFailed ? { autoFailed: save.notes.join("; ") } : { save: save.total }),
      dc,
      saved,
      ...(save.legendaryResistance ? { legendaryResistance: "spent: the failed save becomes a success" } : {}),
      ...(save.notes.length && !save.autoFailed ? { saveNotes: save.notes } : {}),
    });
  }
  if (corrections.length) {
    base.corrected = corrections;
  }
  if (duelEnded) {
    base.duelEnded = duelEnded;
  }
  const beyondReach = mechCondition?.hpAtMost !== undefined && enemy.currentHp > mechCondition.hpAtMost;
  if (beyondReach) {
    base.note = `${enemy.displayName} has more than ${mechCondition?.hpAtMost} hit points; ${spellName} has no effect on it.`;
  }

  const hpBefore = enemy.currentHp;
  // The dice, the riders, the save's share and the kill (cast-at-enemy-damage.ts).
  // A later creature of one area casting takes its one roll.
  const openShare = cast.continuing ? openAreaCast(getActiveEncounter(campaign.id) ?? encounter, sheet.id, spellName) : null;
  // A spell whose dice follow its target (Toll the Dead twinned at a wounded
  // creature and a whole one) rolls each creature its own: the first one's
  // roll may be of another die, or hold dice this one does not take. So do
  // darts: two sent after one dealt that one's roll.
  const ownDice = Boolean(scaled?.wounded || scaled?.bonus || mech?.darts);
  const sharedRoll = ownDice ? undefined : openShare?.roll;
  const sharedSecond = ownDice ? undefined : openShare?.rollSecond;
  // Only a known public spell, resolved as such. A workshop action or
  // caller-supplied fallback can deal the same damage without being that spell.
  const direct = !heldAction && !beam && !mech?.area && facts && !facts.homebrew &&
    !facts.runsAs && asKnown?.name === facts.name && !asKnown.runsAs
    ? captureDirectFx(campaign, facts.name, sheet.id, enemy.id)
    : undefined;
  const landed = damageExpression
    ? landSpellDamage({
        campaign,
        turn,
        encounter,
        sheet,
        enemy,
        spell: args.spell,
        spellName,
        authors,
        // Dice this creature adds, of a type of their own (Salt Lash's
        // necrotic at a plant), land as a two-type spell's second part.
        mech: mech && scaled?.secondType ? { ...mech, secondType: scaled.secondType } : mech,
        facts,
        scaled,
        damageExpression,
        damageType,
        spellLevel,
        slotLevel,
        halfOnSave,
        saved,
        base,
        sheets,
        sheetsById,
        ...(sharedRoll !== undefined ? { sharedRoll } : {}),
        ...(sharedSecond !== undefined ? { sharedSecond } : {}),
        ...(overchannel || rend || genreMaximum ? { atMaximum: true } : {}),
      })
    : null;
  const damageDealt = landed?.dealt ?? 0;

  // The beam and burst on the board, coloured by the damage type, and the
  // target line for the round. Nothing to draw without a board.
  {
    const from = tokenPosition(campaign.id, sheet.id);
    const to = tokenPosition(campaign.id, enemy.id);
    if (from && to) {
      recordEncounterTarget(encounter.id, encounter.round, sheet.id, enemy.id);
    }
    // No beam at a creature the GM keeps off the board: it would draw every
    // seat its square and hand them its token's id (attack-swing.ts
    // attackStage).
    const stage = direct ?? (from && to && !to.hidden
      ? { from: from.at, to: to.at, fromTokenId: from.tokenId, toTokenId: to.tokenId }
      : null);
    if (stage && !direct?.tableHides?.includes(stage.toTokenId)) {
      publishDirectFx(
        campaign.id,
        planSpellFx({
          ...stage,
          resolution: autoHit ? "auto" : "save",
          saved,
          halfOnSave,
          ...(damageDealt > 0 ? { damage: damageDealt } : {}),
          ...(damageType ? { damageType } : {}),
          secretNumbers: true,
        }),
        direct,
      );
    } else if (!stage) {
      soundOffBoard(campaign.id, (nowhere) => planSpellFx({ to: nowhere, resolution: autoHit ? "auto" : "save", saved, halfOnSave, ...(damageType ? { damageType } : {}) }));
    }
  }

  const binds = conditions.length && !saved && !beyondReach && !base.dead && !base.encounterOver;
  // Heat Metal: the object held or worn (src/lib/dm/spell-riders.ts).
  const grip = autoHit && !base.dead ? heatMetalGrip(campaign, turn, mech, enemy, source, dc, /armou?r|worn|wear/i.test(args.condition ?? "")) : null;
  if (grip) {
    base.grip = grip;
  }
  // What the failure cost, for a legendary_resist that answers it later:
  // the hit points a success would have spared it.
  if (!saved && !noSave && damageDealt > 0) {
    const spared = mech?.riders?.damageIgnoresSave ? 0 : halfOnSave ? damageDealt - Math.floor(damageDealt / 2) : damageDealt;
    settleFailedSave(campaign.id, enemy.id, { spell: spellName, source: sheet.id, refund: spared });
  }
  if (binds && !saved) {
    const rounds = mechCondition ? undefined : args.rounds;
    // Extended Spell paid for this cast doubles what it lays (mt-srd-metamagic.ts).
    const meta = extendedMeta(sheet, mechCondition
      ? conditionMetaFor(mechCondition, picked?.rules ?? {}, source, { ability, dc }, enemy.id)
      : spellConditionMeta({ rounds, saveEnds: !rounds }, source, { ability, dc }));
    // A word's extra condition lasts as that condition does, not as the
    // spell: Grovel's prone until it stands, Halt's stop to the end of the
    // creature's next turn.
    const entries: Array<[string, typeof meta]> = conditions.map((name) =>
      picked?.extra.includes(name)
        ? [name, { spell: source.spell, source: source.casterId, ...(name === "halted" ? { untilTurnEndOf: enemy.id } : {}) }]
        : [name, meta],
    );
    const mark = turnEndMark(mechCondition ?? undefined, source, enemy.id);
    const landed = layOnEnemy(enemy.id, mark ? [...entries, mark] : entries).filter((name) => name !== mark?.[0]);
    if (!noSave) {
      settleFailedSave(campaign.id, enemy.id, { conditions: landed, spell: spellName, source: sheet.id });
    }
    if (landed.length) {
      publishEncounter(campaign.id);
      base.conditionApplied = landed.join(", ");
      const summary = conditionEffectsFor(landed[0])?.summary;
      if (summary) {
        base.conditionEffect = summary;
      }
      base.duration = meta.saveEnds
        ? `until it succeeds on a ${ability.toUpperCase()} save (DC ${dc}) at the end of one of its turns${meta.rounds ? `, and at most ${describeConditionDuration(meta.rounds)}` : ""}`
        : meta.rounds
          ? `${meta.rounds} round${meta.rounds === 1 ? "" : "s"}`
          : "until the spell ends";
    }
  }
  if (saved && main && !untouched) {
    base.note = `${enemy.displayName} resists: no ${main}.`;
  }
  const leaves = saved && !base.dead && !base.encounterOver ? withstoodMark(campaign, spellName, sheet.id) : null;
  if (leaves) {
    layOnEnemy(enemy.id, [leaves]);
  }
  // What a failed save leaves beyond damage and condition: a push, a
  // shrunken maximum, a lost action, Divine Word's tiers.
  const aftermath = afterEnemySave({
    campaign,
    turn,
    mech,
    spell: spellName,
    caster: sheet,
    enemy,
    saved: saved || beyondReach,
    taken: Math.max(0, hpBefore - (getFoe(enemy.id)?.currentHp ?? hpBefore)),
    dc,
    sheets,
    sheetsById,
  });
  if (aftermath.length) {
    base.effects = aftermath;
  }
  if (mech?.note) {
    base.spellNote = mech.note;
  }
  // A spell that stays on the ground is laid around its target (src/lib/dm/zone-cast.ts).
  // A later share of the same casting (a second creature in the web) leaves it where it is.
  // A free repeat is the caster moving the area over the creature it names
  // (Moonbeam's beam), keeping who it struck this turn.
  // A held area that moves goes where the call took it, keeping its rounds
  // (src/lib/dm/zone-move.ts); one that does not stays where it is.
  const moved = zoneMove && "move" in zoneMove ? commitZoneMove(encounter, sheet, zoneMove.move) : null;
  const zone = cast.continuing || zoneMove ? null : placeSpellZone(campaign, { spell: spellName, runsAs: resolvedMech?.runsAs ?? facts?.runsAs, caster: { kind: "pc", id: sheet.id, name: sheet.name }, slotLevel: slotLevel ?? null, dc, caught: [enemy.id], repeat: held, ...(held ? {} : { paidBy: sheet }), ...zonePlacement(args) });
  // What the next call of this casting must agree with: who the area has
  // caught and its one roll; a recurring area's strike for this turn.
  recordAreaShare(campaign.id, sheet.id, spellName, enemy.id, landed?.rolled ?? null, landed?.rolledSecond ?? null);
  if (mech?.repeat === "free") {
    markRepeatStruck(campaign, spellName, sheet.id, [enemy.id]);
  }
  return { ok: true, ...base, ...(zone ? { area: zone } : moved ? { area: moved } : {}) };
}

// Whether the creature is one a free casting held to these bestiary rows
// reaches, read from the row it was made from (its slug), never its name: a
// "Hissing Viper" made from the poisonous snake is a snake.
function freeLimitHolds(slugs: readonly string[], enemy: { slug?: string }): boolean {
  return Boolean(enemy.slug) && slugs.includes(enemy.slug!);
}
