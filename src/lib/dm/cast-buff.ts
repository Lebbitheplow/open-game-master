// cast_buff: a spell that grants an ongoing effect to the caster or allies
// (Bless, Haste, Aid, Spirit Guardians, Hunter's Mark). The server spends the
// slot through the one cast guard, applies the effect as a tracked condition
// with its real mechanics and duration, and records the spell, the caster
// and the slot on it (src/lib/dm/spell-effects.ts), so concentration ends
// only this casting and an aura rolls this slot's dice.
//
// Split out of cast-tools.ts, which re-exports it. Imports mutations (for
// the slot spend) and must never be imported by it.

import { handlePcAttack } from "@/lib/dm/pc-attack";
import { spellNamesAt } from "@/lib/dm/cast-asked";
import { linesThisTurn } from "@/lib/dm/player-word";
import { castDeclared } from "@/lib/dm/slotless-cast-logic";
import { castAgainProblem } from "@/lib/dm/cast-again-logic";
import { clearSpellConditionsByName } from "@/lib/dm/concentration";
import { heldActionNamed } from "@/lib/srd/workshop-actions";
import { recordCast } from "@/lib/dm/last-save";
import { shareSpell } from "@/lib/dm/pet-command";
import { rollOwnDice } from "@/lib/dm/character-roll";
import { dieParts, dieSaid, healedTarget, sheetTarget, spellUsed, tempHpParts } from "@/lib/roll-parts";
import { z } from "zod";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import type { DmTurn } from "@/lib/db/dm-turns";
import { publishPersisted } from "@/lib/events";
import { findSpellByName, spellEngineName, spellFactsFor, spellMechanicsFor } from "@/lib/content";
import { beastFormsHolding, findShapeForm, formatCr, wildShapeRecord } from "@/lib/srd/beast-forms";
import { attackSummary } from "@/lib/srd/creature-attacks";
import { speedWords } from "@/lib/srd/srd-creatures";
import { findFormFor, formDefenses, formsOf, shapedAbilities, shapedForm, shapeOffer, shapeProblem, shapeRuleFor } from "@/lib/srd/shape-rules";
import { conditionEffectsFor } from "@/lib/srd/condition-effects";
import { conditionMarksCreature } from "@/lib/srd/condition-effect-queries";
import { applyDmMutation, castBarred } from "@/lib/dm/mutations";
import { resolveTargetFoe } from "@/lib/dm/sheet-foe";
import { unknownCombatantRef } from "@/lib/dm/combatant";
import { isSheetFoe } from "@/lib/dm/combat-sides-logic";
import { resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { extendedRounds, factsAsCast, twinExtra } from "@/lib/dm/mt-srd-metamagic";
import { lifetimeAtSlot } from "@/lib/dm/spell-effects";
import { withTempHpClaim, type ConditionMeta, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { healDeathHook } from "@/lib/dm/death";
import { neutralizeOnePoison, neutralizesPoison } from "@/lib/dm/poison-neutralize";
import { castToNoEffect, spellReachProblemAll, spellWardOn } from "@/lib/dm/cast-reach";
import { castShares } from "@/lib/srd/spell-mechanics";
import { castRedirect } from "@/lib/dm/cast-redirect";
import { passageRuleFor } from "@/lib/realms/passage-logic";
import { castElsewhere } from "@/lib/dm/sheet-name-logic";
import { castCure } from "@/lib/dm/cure-spell";
import { handleSetCondition } from "@/lib/dm/set-condition";
import { handleDispelMagic } from "@/lib/dm/dispel";
import { summonSpellFor } from "@/lib/srd/summon-spells";
import { castSummon } from "@/lib/dm/summon-cast";
import { commandsUndead, commandUndead } from "@/lib/dm/undead-command";
import { castFindFamiliar, isFindFamiliar } from "@/lib/dm/familiar-cast";
import { castShapeAtEnemy, enemyShapeSpellFor } from "@/lib/dm/enemy-polymorph";
import { unnamedRecipients } from "@/lib/dm/buff-party";
import { makeRoom } from "@/lib/dm/mount-space";
import { allyRowRefusal, allyRowsOf, layBuffOnRows } from "@/lib/dm/cast-buff-allies";
import { unwillingFoe, unwillingResist } from "@/lib/dm/hostile-buffs";
import { onThemselvesProblem } from "@/lib/dm/self-spell";
import { asTakenWillingly } from "@/lib/srd/unwilling-saves";
import { badArguments, holdingHint, invalidArguments, noneNamed, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { heldByCompanion } from "@/lib/dm/companion-question";
import { zoneArgsSchema, zonePlacement } from "@/lib/dm/zone-args";
import { moveMarkByCast } from "@/lib/dm/mark-move";
import { textKey } from "@/lib/language/text-logic";
import { isNamed, nameChoice } from "@/lib/srd/feature-names";
import { castsSpells } from "@/lib/srd";
import { grantedCastOf } from "@/lib/dm/cast-rules";
import type { FreeLimit } from "@/lib/srd/counter-casts";
import { paidByItem } from "@/lib/srd/item-cast-credit";
import { itemCastOpen } from "@/lib/dm/item-casts";
import type { CastingSheet } from "@/lib/srd";
import { armorBarsBuff } from "@/lib/dm/armor-donned-logic";

// Temporary hit points a chosen variant grants on top of its condition.
const VARIANT_TEMP_HP: Record<string, string> = {
  "enhance ability (bear's endurance)": "2d6",
};

// More than any table seats.
const ANY_NUMBER = 99;

const castBuffSchema = z.object({
  characterId: z.string(),
  spell: z.string().max(80),
  level: z.coerce.number().int().min(1).max(9).optional(),
  targetCharacterIds: z.array(z.string()).max(12).optional(),
  // A mark's quarry, Dispel Magic's or a shape spell's target, or an ally creature.
  targetEnemyId: z.string().max(80).optional(),
  variant: z.string().max(40).optional(),
  // Dispel Magic: the spell to end on the target, when it holds several.
  endSpell: z.string().max(80).optional(),
  // A summoning spell: fewer creatures than the slot allows.
  count: z.coerce.number().int().min(1).max(40).optional(),
  // A summoning spell whose targets each take their own form (Animate Dead's
  // skeletons and zombies, Animate Objects' sizes): each form and how many.
  mix: z.array(z.object({ variant: z.string().trim().min(1).max(40), count: z.coerce.number().int().min(1).max(40) })).min(1).max(6).optional(),
  // A summoning ritual (Find Familiar, Unseen Servant, Phantom Steed) cast as
  // one: no slot, ten minutes longer.
  ritual: z.boolean().optional(),
  // What its caster calls the creature it makes ("Ledger" for an imp).
  name: z.string().trim().max(60).optional(),
  // What a Find Steed or Find Familiar creature is instead of its own kind
  // (SRD 5.1: celestial, fey or fiend, the caster's choice).
  kind: z.enum(["celestial", "fey", "fiend"]).optional(),
  // Cast it though it still runs on the target from this caster
  // (cast-again-logic.ts).
  renew: z.boolean().optional(),
  reason: z.string().optional(),
  // Where a buff that leaves something on the board appears (Spiritual
  // Weapon's weapon, issue 659): the Hand's board pick carried these, and
  // the schema dropped them, so the weapon appeared beside its caster.
  ...zoneArgsSchema,
});

// A creature's kind picked apart from it (the console's Kind, the model's
// kind) joins its name as the engine reads a kind said with it ("fey
// warhorse": summon-spells.ts chosenKind, familiar-forms.ts familiarKindOf).
function withKind(kind: string | undefined, variant: string | undefined): string | undefined {
  return kind && variant ? `${kind} ${variant}` : variant;
}

// The four placement arguments the call named, passed on to the cast
// guard, which lays the area (src/lib/dm/zone-cast.ts).
function placementArgs(args: { atX?: number; atY?: number; towardX?: number; towardY?: number }) {
  return Object.fromEntries((["atX", "atY", "towardX", "towardY"] as const).flatMap((key) => (args[key] === undefined ? [] : [[key, args[key]]])));
}

// The creatures a summoning names, whose side the called ones come to: the
// caster in the list only says who casts.
function summonBeside(campaign: Campaign, args: z.infer<typeof castBuffSchema>, casterId: string, sheets: CharacterSheet[], sheetsById: Map<string, CharacterSheet>): string[] {
  const encounter = args.targetEnemyId ? getActiveEncounter(campaign.id) : null;
  const foe = encounter ? resolveTargetFoe(campaign.id, encounter, args.targetEnemyId!) : null;
  const friends = (args.targetCharacterIds ?? []).map((ref) => resolveSheetRef(ref, sheets, sheetsById)?.id);
  return [foe?.id, ...friends].filter((id): id is string => Boolean(id) && id !== casterId);
}

export function handleCastBuff(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  // Each bad field is named with zod's reason: one error for every mistake
  // ("needs characterId and spell") sent the model back to resend the same
  // call.
  let raw: unknown;
  try {
    raw = JSON.parse(rawArguments || "{}");
  } catch (error) {
    return badArguments("Invalid arguments: cast_buff needs characterId and spell.", error, rawArguments);
  }
  const parsed = castBuffSchema.safeParse(raw);
  if (!parsed.success) {
    return invalidArguments("Invalid arguments: cast_buff needs characterId and spell.", parsed.error, raw);
  }
  let args: z.infer<typeof castBuffSchema> = parsed.data;
  const staleSheet = resolveSheetRef(args.characterId, sheets, sheetsById);
  const sheet = staleSheet ? (getSheetById(staleSheet.id) ?? staleSheet) : null;
  if (!sheet) {
    return unknownSheetRef("characterId", args.characterId, sheets);
  }
  // A reaction spell is asked by the cast guard's reaction gate instead,
  // which judges one answering the hit that dropped the caster as they stood
  // before it (issue 233).
  if (sheet.currentHp <= 0 && spellFactsFor(args.spell, spellAuthorsFor(campaign))?.castingTime !== "reaction") {
    return { error: `${sheet.name} is at 0 HP and cannot cast.`, refused: "rules" };
  }
  // A spell an item paid for needs no Spellcasting feature, as it runs on too.
  // So does a later target of a casting an item made this turn (item-casts.ts).
  // A species' or feat's own spell (a duergar's Enlarge/Reduce, a tiefling
  // fighter's Darkness) needs none either: cast-rules.ts judges its use.
  const grantedSpell = grantedCastOf(sheet, args.spell ?? "", spellFactsFor(args.spell ?? "", spellAuthorsFor(campaign)));
  // And a workshop feature's action is its holder's (src/lib/srd/workshop-actions.ts).
  if (!castsSpells(sheet) && !grantedSpell && !heldActionNamed(sheet, args.spell ?? "") && !paidByItem(sheet, args.spell ?? "") && !itemCastOpen(campaign.id, sheet, args.spell ?? "")) {
    // Second Wind sent here is the fighter's own feature (sheet-name-logic.ts).
    const elsewhere = castElsewhere(sheet, args.spell ?? "", spellFactsFor(args.spell ?? "", spellAuthorsFor(campaign))?.name ?? null);
    if (elsewhere) {
      return elsewhere;
    }
    const refusal: ToolError = { error: `${sheet.name} cannot cast spells.`, refused: "rules" };
    // A companion's offer answered with a yes is theirs to cast (issue 1214).
    return heldByCompanion(campaign, turn.id, sheet, args.spell ?? "", spellFactsFor(args.spell ?? "", spellAuthorsFor(campaign)), refusal) ?? refusal;
  }
  // Animate Dead's and Create Undead's command is the spell's bonus action,
  // no casting: asked before the cast guard, which would refuse a 1-minute
  // casting in a fight (undead-command.ts).
  const commanding = summonSpellFor(spellEngineName(args.spell, spellAuthorsFor(campaign)));
  if (commanding && commandsUndead(commanding, args.variant)) {
    return commandUndead(campaign, sheet, commanding, findSpellByName(args.spell, spellAuthorsFor(campaign))?.name ?? args.spell);
  }
  const authors = spellAuthorsFor(campaign);
  const spellFacts = spellFactsFor(args.spell, authors);
  const known = spellMechanicsFor({ spell: args.spell, userIds: authors });
  // Levitate and Resilient Sphere at a willing creature: the effect with no
  // save (unwilling-saves.ts). At a foe they stay cast_at_enemy's, whose save
  // it is; a character of the other side named here makes it all the same.
  const willing = known && !args.targetEnemyId ? asTakenWillingly(known.runsAs ?? known.name, known.mech) : null;
  const resolvedMech = known && willing ? { ...known, mech: willing } : known;
  // Asked as a ritual only of a spell that has the tag: a stray `ritual` on
  // Mage Armor stays the slot cast it always was.
  const asRitual = args.ritual === true && spellFacts?.ritual === true;
  // A local narrator sends a utility spell (Detect Magic, Identify, Disguise
  // Self) here as a buff on the caster (PR 1245). The server holds no effect
  // of it to lay, so the call is the plain cast use_spell_slot makes, and it
  // is made there: the one guard asks the consent, the list, the ritual
  // rules, the time and concentration, and a refusal comes back as its own.
  // Told to send it again, a small model narrated the spell with nothing cast.
  // A self-range spell aimed at somebody else is a mistake in the call, and
  // stays one.
  const aimedPastSelf = spellFacts?.range.kind === "self" && (args.targetCharacterIds ?? []).some((ref) => resolveSheetRef(ref, sheets, sheetsById)?.id !== sheet.id);
  if (
    spellFacts && !resolvedMech && !spellFacts.castThrough && !summonSpellFor(spellFacts.runsAs ?? spellFacts.name) &&
    !isFindFamiliar(spellFacts.runsAs ?? spellFacts.name) &&
    args.targetEnemyId === undefined && args.variant === undefined && args.endSpell === undefined &&
    args.count === undefined && args.mix === undefined && args.kind === undefined &&
    !aimedPastSelf
  ) {
    // `ritual` goes as it was sent: the guard says so of a spell without the tag.
    return applyDmMutation(campaign, turn.id, "use_spell_slot", JSON.stringify({
      characterId: sheet.id, spell: spellFacts.name, ...(args.level ? { level: args.level } : {}), ...(args.ritual ? { ritual: true } : {}), reason: (args.reason ?? "").slice(0, 200), ...placementArgs(args),
    }), sheets, sheetsById).result;
  }
  // A mark whose creature has fallen moves to the one named here, with no slot
  // (mark-move.ts): asked before the slots are, which may all be spent.
  const markedNow = args.targetEnemyId && conditionMarksCreature(resolvedMech?.mech.buff?.condition) ? getActiveEncounter(campaign.id) : null;
  const newQuarry = markedNow && args.targetEnemyId ? resolveTargetFoe(campaign.id, markedNow, args.targetEnemyId) : null;
  const markMoved = newQuarry?.status === "alive" && resolvedMech ? moveMarkByCast(campaign.id, sheet, resolvedMech.name, args.level, newQuarry) : null;
  if (markMoved) {
    return markMoved;
  }
  // The reason goes to the check too: a travel spell reads its plane there
  // (Plane Shift attunes a bare rod to the plane it names), and without it a
  // live table's three casts naming the Plane of Fire were asked which plane.
  const barred = castBarred(campaign, turn.id, { characterId: sheet.id, spell: args.spell, ...(args.level ? { level: args.level } : {}), via: "buff", ...(asRitual ? { ritual: true } : {}), ...(args.reason ? { reason: args.reason.slice(0, 200) } : {}) }, sheets, sheetsById);
  if (barred) {
    return barred;
  }
  // The published spell a table's workshop copy runs as, for every rule
  // keyed by a spell's name: a renamed Conjure Animals still calls its
  // beasts, a renamed Polymorph still turns its target. The copy is cast
  // and held under its own name.
  const engine = spellEngineName(args.spell, authors);
  const castAs = findSpellByName(args.spell, authors)?.name ?? args.spell;
  // A spell that makes creatures brings them in with their stat blocks
  // (src/lib/dm/summon-cast.ts); `variant` names the creature.
  const summoning = summonSpellFor(engine);
  if (summoning) {
    return castSummon(
      campaign,
      { caster: sheet, spell: summoning, castAs, level: args.level, variant: withKind(args.kind, args.variant), count: args.count, mix: args.mix, ritual: args.ritual, name: args.name, reason: args.reason, at: zonePlacement(args).at, besideRefs: summonBeside(campaign, args, sheet.id, sheets, sheetsById) },
      (cast) => applyDmMutation(campaign, turn.id, "use_spell_slot", JSON.stringify(cast), sheets, sheetsById).result,
    );
  }
  // Find Familiar binds a pet once the casting is paid (familiar-cast.ts).
  if (isFindFamiliar(engine)) {
    return castFindFamiliar(campaign, { caster: sheet, castAs, variant: withKind(args.kind, args.variant), level: args.level, name: args.name, ritual: args.ritual, reason: args.reason, sheets, sheetsById }, (cast) =>
      applyDmMutation(campaign, turn.id, "use_spell_slot", JSON.stringify(cast), sheets, sheetsById).result,
    );
  }
  if (!resolvedMech) {
    // Past the guard above the caster holds it: a spell of this name the
    // server has no facts of is a table's own, cast with use_spell_slot.
    return {
      error: spellFacts
        ? `${spellFacts.name} has no effect cast_buff applies${aimedPastSelf ? `, and its range is self: ${sheet.name} casts it on themselves only` : ""}. Nothing was cast or spent. Cast it with use_spell_slot${asRitual ? " (ritual: true)" : ""} and narrate it only once that succeeds.`
        : `The server does not know "${args.spell}", so it cannot apply its effect. Nothing was cast or spent. Cast it with use_spell_slot and narrate it only once that succeeds; a human GM can set a story condition from the console.`,
      retry: true,
    };
  }
  if (resolvedMech.mech.dispel) {
    const encounter = getActiveEncounter(campaign.id);
    // Any combatant (src/lib/dm/combatant.ts): an enemy, or a character
    // fighting on the other side, whose spells are a sheet's.
    const enemy = args.targetEnemyId && encounter ? resolveTargetFoe(campaign.id, encounter, args.targetEnemyId) : null;
    const ally = args.targetCharacterIds?.[0] ? resolveSheetRef(args.targetCharacterIds[0], sheets, sheetsById) : null;
    if (!enemy && !ally) {
      return { error: `${resolvedMech.name} needs a target: targetEnemyId or one targetCharacterIds entry.`, retry: true };
    }
    return handleDispelMagic(campaign, turn, sheets, sheetsById, {
      caster: sheet,
      spell: resolvedMech.name,
      level: args.level,
      target: enemy ? { kind: isSheetFoe(enemy) ? "sheet" : "enemy", id: enemy.id } : { kind: "sheet", id: ally!.id },
      endSpell: args.endSpell,
      reason: args.reason,
    });
  }
  // Polymorph or True Polymorph at a creature of the fight: its WIS save and
  // the beast's block in place of its own (src/lib/dm/enemy-polymorph.ts).
  if (args.targetEnemyId && enemyShapeSpellFor(engine)) {
    const encounter = getActiveEncounter(campaign.id);
    const enemy = encounter ? resolveTargetFoe(campaign.id, encounter, args.targetEnemyId) : null;
    if (!enemy) {
      return encounter
        ? unknownCombatantRef(campaign.id, encounter, "targetEnemyId", args.targetEnemyId, "Nothing was spent.")
        : { error: "No fight is running: targetEnemyId names an enemy of a fight. Nothing was spent.", retry: true };
    }
    // A character's shape is its sheet's beast form: the path below, with the
    // save an unwilling creature makes (hostile-buffs.ts).
    if (isSheetFoe(enemy)) {
      args = { ...args, targetCharacterIds: [enemy.id], targetEnemyId: undefined };
    } else return castShapeAtEnemy(
      campaign,
      turn,
      { caster: sheet as CastingSheet<CharacterSheet>, enemy, spell: resolvedMech.name, runsAs: engine, variant: args.variant, level: args.level, reason: args.reason, authors },
      (cast) => applyDmMutation(campaign, turn.id, "use_spell_slot", JSON.stringify(cast), sheets, sheetsById).result,
    );
  }
  // A travel spell sent here with no enemy is its travel mode (issue 1352):
  // the slot path spends it and leaves the passage the next move lands. A
  // live table's 20B model cast Plane Shift through cast_buff with the
  // willing travellers named, and the attack redirect below sent the
  // party's journey to pc_attack, the spell's banishing mode.
  // A party member named as the "enemy" is a willing traveller all the
  // same: the live table's next try put Kara in targetEnemyId.
  const foeNamed = Boolean(args.targetEnemyId) && !resolveSheetRef(args.targetEnemyId!, sheets, sheetsById);
  if (!foeNamed && passageRuleFor(resolvedMech.name)) {
    return applyDmMutation(
      campaign,
      turn.id,
      "use_spell_slot",
      JSON.stringify({ characterId: sheet.id, spell: resolvedMech.name, ...(args.level ? { level: args.level } : {}), reason: (args.reason ?? "").slice(0, 200) }),
      sheets,
      sheetsById,
    ).result;
  }
  const redirect = castRedirect(resolvedMech, "buff");
  if (redirect) {
    return redirect;
  }
  // A spell for a friend or a foe, with nobody named: on its caster only when
  // that is all it reaches, and asked for otherwise.
  if (willing && !args.targetCharacterIds?.length && !onThemselvesProblem(sheet, args.spell, resolvedMech.name, authors)) {
    return {
      error: `${resolvedMech.name} needs its creature: a willing one, the caster included, in targetCharacterIds, or a foe with cast_at_enemy, which saves. Ask the player which, unless they said. Nothing was spent.`,
      retry: true,
    };
  }
  // Only a mark (Hunter's Mark, Hex) names an enemy here, or a creature on
  // the caster's side (cast-buff-allies.ts); any other buff given an enemy
  // would land on the caster instead, so it is refused unspent.
  const marking = conditionMarksCreature(resolvedMech.mech.buff?.condition);
  // A spell that makes something which strikes as it is cast (Spiritual
  // Weapon, Arcane Sword: `withActivation`) names the creature it strikes
  // here, and the strike is made with the casting below. Arc run F189: the
  // enemy was refused, the weapon was laid with no attack, and the table was
  // told the strike would cost an action later.
  const strikeWith = marking ? null : (conditionEffectsFor(resolvedMech.mech.buff?.condition ?? "")?.grantedAttack ?? null);
  const strikes = strikeWith?.withActivation ? strikeWith : null;
  const fightNow = strikes && args.targetEnemyId ? getActiveEncounter(campaign.id) : null;
  const struck = fightNow && args.targetEnemyId ? resolveTargetFoe(campaign.id, fightNow, args.targetEnemyId) : null;
  // A spell whose text lets an unwilling creature save (Enlarge/Reduce) may
  // be cast at a creature of the other side: it lands on its row or sheet, and
  // the creature saves below (hostile-buffs.ts).
  const unwilling = args.targetEnemyId && !marking ? unwillingFoe(campaign.id, sheet, engine, args.targetEnemyId) : null;
  if (unwilling && "error" in unwilling) {
    return unwilling;
  }
  if (unwilling?.sheet) {
    args = { ...args, targetCharacterIds: [...(args.targetCharacterIds ?? []), unwilling.sheet], targetEnemyId: undefined };
  }
  const allies = allyRowsOf(campaign.id, sheet.id, marking ? [] : [...(args.targetCharacterIds ?? []), ...(args.targetEnemyId && !struck ? [args.targetEnemyId] : [])]);
  if (unwilling?.row) {
    allies.rows.push(unwilling.row);
    allies.rest = allies.rest.filter((ref) => ref !== args.targetEnemyId);
  }
  const sheetRefs = (marking ? (args.targetCharacterIds ?? []) : allies.rest).filter((ref) => ref !== args.targetEnemyId);
  if (args.targetEnemyId && !marking && allies.rest.includes(args.targetEnemyId)) {
    return {
      error: `${resolvedMech.name} cannot be cast on an enemy through cast_buff; name the caster or allies in targetCharacterIds, or cast a spell that targets enemies with cast_at_enemy. Nothing was spent.`,
      retry: true,
    };
  }
  // Restoration ends a condition rather than laying one (cure-spell.ts).
  const cures = resolvedMech.mech.cures;
  if (cures) {
    const named = args.targetCharacterIds?.[0] ? resolveSheetRef(args.targetCharacterIds[0], sheets, sheetsById) : null;
    return castCure(campaign, turn, { caster: sheet, target: named ?? sheet, resolved: resolvedMech, cures, variant: args.variant, level: args.level, reason: args.reason }, (cast) =>
      applyDmMutation(campaign, turn.id, "use_spell_slot", JSON.stringify(cast), sheets, sheetsById).result,
    );
  }
  const buff = resolvedMech.mech.buff;
  if (!buff) {
    return {
      error: `${resolvedMech.name} carries no enforceable effect; spend the slot with use_spell_slot and narrate it.`,
      retry: true,
    };
  }
  const plannedSlot = resolvedMech.spellLevel >= 1 ? Math.max(resolvedMech.spellLevel, args.level ?? 0) : null;

  // The condition applied: the spell's own, or the variant named whole or by
  // what its brackets hold ("fire" for "protection from energy (fire)"),
  // which a spell with variants needs; the slot may then buy a stronger one
  // (Magic Weapon +2 from a 4th level slot).
  let condition = buff.condition;
  if (buff.variants?.length) {
    // A free casting with one choice of its own (Duergar Magic: enlarge) makes
    // it when the call names none (counter-casts.ts FreeLimit variant).
    const wanted = textKey(args.variant ?? grantedSpell?.freeLimit?.variant ?? "");
    const picked = buff.variants.find((entry) => [entry, nameChoice(entry) ?? ""].some((spelling) => textKey(spelling) === wanted));
    if (!picked) {
      return wanted
        ? noneNamed(`${resolvedMech.name} has no variant called`, (args.variant ?? "").trim(), buff.variants)
        : { error: `${resolvedMech.name} needs its variant: ${buff.variants.join(", ")}. Ask the player which, unless they named one. Nothing was spent.`, retry: true };
    }
    condition = picked;
  }

  // Polymorph, Animal Shapes, True Polymorph and Shapechange: the variant
  // names the form and the server applies its whole stat block as a
  // transformation (the wildShape machinery: the form's HP pool, stat
  // override, natural attacks, defenses). Resolved before the slot spends.
  // A beast spell named another creature finds it all the same, so the
  // refusal below can say it is no beast.
  const shapeRule = shapeRuleFor(engine);
  const namedForm = condition === "polymorphed" ? (findFormFor(shapeRule, args.variant ?? "") ?? findShapeForm(args.variant ?? "")) : null;
  const polymorphForm = namedForm ? shapedForm(shapeRule, namedForm) : null;
  // A marking spell names its quarry among the enemies.
  const encounterNow = getActiveEncounter(campaign.id);
  const quarry =
    conditionMarksCreature(buff.condition) && args.targetEnemyId && encounterNow
      ? resolveTargetFoe(campaign.id, encounterNow, args.targetEnemyId)
      : null;
  if (conditionMarksCreature(buff.condition) && args.targetEnemyId && !quarry) {
    return encounterNow
      ? unknownCombatantRef(campaign.id, encounterNow, "targetEnemyId", args.targetEnemyId, "Nothing was spent.")
      : { error: "No fight is running: a mark's targetEnemyId names an enemy of a fight. Nothing was spent.", retry: true };
  }

  // What reaches a character through the sheet has no place on a row.
  const rowRefusal = allyRowRefusal(resolvedMech.name, allies.rows, { sheetOnly: Boolean(polymorphForm || buff.maxHp || buff.tempHp || resolvedMech.mech.maxHpDice) });
  if (rowRefusal) return rowRefusal;
  // Resolve the recipients: self-only spells ignore stray targets.
  const targetSheets: CharacterSheet[] = [];
  const targetRows = buff.target === "self" ? [] : allies.rows;
  // The range as this caster casts it (Distant Spell, mt-srd-metamagic.ts).
  const printed = factsAsCast(sheet, spellFactsFor(args.spell, authors));
  const facts = printed && buff.withinFeet && printed.range.kind === "self" ? { ...printed, range: { ...printed.range, areaFeet: buff.withinFeet } } : printed;
  const granted = grantedCastOf(sheet, args.spell, spellFactsFor(args.spell, authors));
  // Nobody named, for a spell worded for several: the party (buff-party.ts).
  const namedIds = sheetRefs.flatMap((ref) => resolveSheetRef(ref, sheets, sheetsById)?.id ?? []);
  const unnamed =
    targetRows.length || granted?.selfOnly || condition === "polymorphed" || namedIds.length < sheetRefs.length
      ? []
      : unnamedRecipients(campaign, sheet, resolvedMech.name, namedIds, buff, (one) =>
          !encounterNow || !spellReachProblemAll({ encounterId: encounterNow.id, casterId: sheet.id, casterName: sheet.name, facts, targets: [{ id: one.id, name: one.name }] }),
        );
  if (unnamed.length) {
    sheetRefs.splice(0, sheetRefs.length, ...unnamed);
  }
  if (buff.target === "self" || (!sheetRefs.length && !targetRows.length)) {
    targetSheets.push(sheet);
  } else {
    for (const ref of sheetRefs) {
      const found = resolveSheetRef(ref, sheets, sheetsById);
      const fresh = found ? (getSheetById(found.id) ?? found) : null;
      if (fresh && !fresh.deathSaves?.dead && !targetSheets.some((entry) => entry.id === fresh.id)) {
        targetSheets.push(fresh);
      }
    }
    if (!targetSheets.length && !targetRows.length) {
      // Everyone named is dead: the spell used to land on its caster instead,
      // slot and all.
      const dead = sheetRefs.flatMap((ref) => resolveSheetRef(ref, sheets, sheetsById)?.name ?? []);
      if (dead.length) {
        return { error: `${[...new Set(dead)].join(" and ")} ${new Set(dead).size === 1 ? "is" : "are"} DEAD, and ${resolvedMech.name} does nothing for the dead. Nothing was spent.`, refused: "rules" };
      }
      targetSheets.push(sheet);
    }
  }
  if (buff.withCaster && !targetSheets.some((target) => target.id === sheet.id)) {
    targetSheets.push(sheet);
  }
  // SRD 5.1, Armor of Shadows: "You can cast mage armor on yourself at
  // will": an invocation's self-only spell lands on the warlock alone.
  // So does an item that casts on its wearer (self-spell.ts).
  const aside = targetRows.length || targetSheets.some((target) => target.id !== sheet.id) ? onThemselvesProblem(sheet, args.spell, resolvedMech.name, authors) : null;
  if (aside) {
    return aside;
  }
  const armored = targetSheets.find((target) => armorBarsBuff(condition, target.equipment ?? []));
  if (armored) {
    return { error: `${armored.name} is wearing armor, and ${resolvedMech.name} touches a creature who isn't. Nothing was spent.`, refused: "rules" };
  }
  // How many creatures one casting touches: Bless three, one more for each
  // slot level above 1st; Aid three; a single-target buff one, or one more
  // a slot level where the spell says so (Fly, Enhance Ability).
  const shares = resolvedMech.mech.targets
    ? castShares(resolvedMech.mech, {
        spellLevel: resolvedMech.spellLevel,
        slotLevel: plannedSlot,
        casterLevel: sheet.level,
      })
    : null;
  // Twinned Spell's second creature for a spell that takes one
  // (mt-srd-metamagic.ts). "Any number of creatures" (Beacon of Hope) and "each
  // creature you choose" (Pass without Trace, Holy Aura) have no count.
  const own = buff.target === "self" ? 1 : (shares ?? (buff.target === "ally" ? 1 : ANY_NUMBER));
  const most = own + (buff.target === "self" ? 0 : twinExtra(sheet, { facts, shares: own, slotLevel: plannedSlot ?? null }));
  if (targetSheets.length + targetRows.length > most) {
    if (unnamed.length) {
      return {
        error: `${resolvedMech.name} from a level ${plannedSlot ?? resolvedMech.spellLevel} slot reaches ${most} creature${most === 1 ? "" : "s"}, nobody was named, and ${unnamed.length} are in reach: ${targetSheets.map((target) => target.name).join(", ")}. Name the ${most} in targetCharacterIds; ask the player which, unless they said. Nothing was spent.`,
        retry: true,
      };
    }
    return {
      error: `${resolvedMech.name} from a level ${plannedSlot ?? resolvedMech.spellLevel} slot affects at most ${most} creature${most === 1 ? "" : "s"}; ${targetSheets.length + targetRows.length} were named. Name ${most} or fewer, or cast it from a higher slot. Ask the player which. Nothing was spent.`,
      retry: true,
    };
  }
  // 5e: the new form's CR may not exceed the target's level (Polymorph,
  // True Polymorph), 4 and Large (Animal Shapes), or the caster's level
  // (Shapechange), and a beast spell gives a beast: src/lib/srd/shape-rules.ts.
  if (condition === "polymorphed" && !polymorphForm) {
    const asked = args.variant?.trim()
      ? `The ${shapeRule.anyCreature ? "form" : "beast-form"} table holds no "${args.variant.trim()}"`
      : `${resolvedMech.name} needs the ${shapeRule.anyCreature ? "form" : "beast"} in variant`;
    const hint = args.variant?.trim() ? holdingHint(args.variant, beastFormsHolding(args.variant, formsOf(shapeRule)).map((form) => form.name)) : "";
    return {
      error: `${asked}; ${targetSheets[0].name} can become: ${shapeOffer(shapeRule, targetSheets[0], sheet.level)}.${hint} Ask the player which, unless they named one. Nothing was spent.`,
      retry: true,
    };
  }
  if (polymorphForm) {
    for (const target of targetSheets) {
      const problem = shapeProblem(shapeRule, polymorphForm, target, sheet.level);
      if (problem) {
        return { ...problem, error: `${problem.error.replace(`CR ${polymorphForm.cr}`, `CR ${formatCr(polymorphForm.cr)}`)} Within it: ${shapeOffer(shapeRule, target, sheet.level)}. Nothing was spent.` };
      }
    }
  }
  // On a mapped fight each recipient must be within the spell's range with
  // a clear path: a touch spell reaches only the creature beside the caster.
  // A recipient inside a ward (src/lib/dm/cast-reach.ts spellWardOn) is
  // targeted all the same, and the spell does nothing to them.
  const warded = new Map<string, string>();
  if (encounterNow) {
    const named = [...targetSheets, ...targetRows.map((row) => ({ id: row.id, name: row.displayName }))];
    // Every creature named, in one answer (cast-reach.ts spellReachProblemAll).
    // A mark is laid on its caster and cast on its quarry, who has to be in
    // range: Hunter's Mark was taken at 100 ft of its 90.
    const aimedAt = quarry ? [...named, { id: quarry.id, name: quarry.displayName }] : named;
    const reach = spellReachProblemAll({ encounterId: encounterNow.id, casterId: sheet.id, casterName: sheet.name, facts, targets: aimedAt });
    if (reach) {
      return reach;
    }
    for (const target of named) {
      const near = { encounterId: encounterNow.id, casterId: sheet.id, targetId: target.id, targetName: target.name, facts };
      const ward = spellWardOn(near);
      if (ward) {
        warded.set(target.id, ward);
      }
    }
    // A quarry no spell reaches: the mark its caster would carry is never laid.
    const shielded = quarry ? spellWardOn({ encounterId: encounterNow.id, casterId: sheet.id, targetId: quarry.id, targetName: quarry.displayName, facts }) : null;
    if (shielded) {
      warded.set(sheet.id, shielded);
    }
  }

  // Still running on everyone named, from this caster: said, not paid for
  // twice (cast-again-logic.ts). Asked only of a casting that spends a slot:
  // a cantrip, a ritual and an at-will casting cost nothing to repeat, a
  // mark moves, a new form is a new spell, and temporary hit points are
  // cast again once they are gone.
  // Nor of a casting the caster's own player asked for this turn, in words
  // or by a card: playing it again is their choice to make.
  const askedFor = () => castDeclared(spellNamesAt(campaign, resolvedMech.name), linesThisTurn(campaign.id, sheet.id), campaign.gameSettings.tableLanguage);
  if (!args.renew && resolvedMech.spellLevel >= 1 && !asRitual && !granted && !marking && !polymorphForm && !buff.tempHp && !VARIANT_TEMP_HP[condition.toLowerCase()] && !askedFor()) {
    const again = castAgainProblem({
      caster: sheet,
      spell: resolvedMech.name,
      condition,
      slotLevel: plannedSlot,
      targets: [
        ...targetSheets.map((target) => ({ name: target.name, conditions: target.conditions, conditionMeta: target.conditionMeta as ConditionMetaMap })),
        ...targetRows.map((row) => ({ name: row.displayName, conditions: row.conditions, conditionMeta: row.conditionMeta as ConditionMetaMap })),
      ],
    });
    if (again) {
      return { error: again, refused: "rules" };
    }
  }

  // The cast, through the one guard (src/lib/dm/cast-guard.ts): the list,
  // the slot of the spell's own level when none is named (a warlock's pact
  // level), the turn, the material and concentration (a second
  // concentration spell ends the first and its effects).
  const cast = applyDmMutation(
    campaign,
    turn.id,
    "use_spell_slot",
    JSON.stringify({
      characterId: sheet.id,
      spell: args.spell,
      ...(args.level ? { level: args.level } : {}),
      via: "buff",
      // Water Breathing or Water Walk asked as a ritual: ten minutes longer
      // and no slot (SRD 5.1). The flag was dropped here and a slot paid.
      ...(asRitual ? { ritual: true } : {}),
      ...(granted?.freeLimit && !withinFreeLimit(granted.freeLimit, sheet.id, targetSheets, targetRows.length, polymorphForm, condition) ? { freeFits: false } : {}),
      reason: (args.reason ?? "").slice(0, 200),
      ...placementArgs(args),
    }),
    sheets,
    sheetsById,
  ).result;
  if ("error" in cast) {
    return cast;
  }
  // The casting at each creature it targets, on record (last-save.ts): what
  // answers a spell aimed at an ally (Voice of Authority) reads it.
  recordCast(campaign.id, { id: sheet.id, name: sheet.name }, resolvedMech.name, typeof cast.slotLevel === "number" ? cast.slotLevel : resolvedMech.spellLevel, targetSheets.map((target) => target.id));
  // A target fighting against the caster saves as an unwilling creature.
  for (const [id, line] of unwillingResist(campaign, turn, sheet as CastingSheet<CharacterSheet>, { name: resolvedMech.name, engine }, targetSheets.filter((target) => !warded.has(target.id)), targetRows.filter((row) => !warded.has(row.id)))) warded.set(id, line);
  const slotLevel = typeof cast.slotLevel === "number" ? cast.slotLevel : null;
  const above = Math.max(0, (slotLevel ?? resolvedMech.spellLevel) - resolvedMech.spellLevel);
  if (buff.bySlot?.length) {
    for (const [atLevel, variant] of buff.bySlot) {
      if ((slotLevel ?? resolvedMech.spellLevel) >= atLevel) {
        condition = variant;
      }
    }
  }
  // Aid raises the maximum and the current hit points; the amount rides in
  // the condition's name so the spell's end gives back exactly that.
  const maxHpGain = buff.maxHp ? buff.maxHp.base + (buff.maxHp.perSlotLevel ?? 0) * above : 0;
  if (maxHpGain) {
    condition = `${condition} (+${maxHpGain})`;
  }

  // The spell's own duration, from the slot it was cast from (Hex from a
  // 3rd-level slot: eight hours; until dispelled has no count). Rounds tick
  // in a fight and on the clock outside one (src/lib/dm/condition-tick.ts),
  // so Mage Armor's eight hours are eight hours.
  // Extended Spell paid for this cast doubles it (mt-srd-metamagic.ts).
  const lasts = extendedRounds(sheet, lifetimeAtSlot(resolvedMech.name, buff.rounds, slotLevel, authors));
  const rounds = lasts === null ? null : Math.max(1, lasts);
  // Past a day it stays the spell's own: whole days as days, else minutes,
  // the clock ending it (a table's ten-day ward was written as 1,440 minutes).
  const duration =
    rounds === null
      ? {}
      : rounds <= 100
        ? { rounds }
        : rounds % 600 === 0 && rounds / 600 <= 24
          ? { hours: rounds / 600 }
          : rounds % 14400 === 0
            ? { days: rounds / 14400 }
            : { minutes: Math.ceil(rounds / 10) };
  const spellMeta: ConditionMeta = {
    spell: resolvedMech.name,
    source: sheet.id,
    ...(slotLevel ? { slotLevel } : {}),
    ...(quarry ? { quarry: quarry.id } : {}),
  };
  if (buff.onlyLatest) {
    clearSpellConditionsByName(campaign, resolvedMech.name, sheet.userId, sheet.id);
  }
  const applied: string[] = [];
  const neutralized: string[] = [];
  for (const target of targetSheets) {
    if (warded.has(target.id)) {
      continue;
    }
    const fresh = getSheetById(target.id) ?? target;
    // Heroes' Feast rolls each diner's 2d10; it rides in the name as Aid's does.
    // The caster's own dice, as the temporary hit points below are
    // (character-roll.ts rollOwnDice): whoever they are for.
    const feast = resolvedMech.mech.maxHpDice ? rollOwnDice(campaign, sheet, dieParts(dieSaid("hp_maximum", { from: spellUsed(args.spell), of: sheetTarget(target) })), resolvedMech.mech.maxHpDice, { turn }).total : 0;
    const outcome = handleSetCondition(
      campaign,
      turn.id,
      fresh,
      { condition: feast ? `${condition} (+${feast})` : condition, ...duration },
      `${resolvedMech.name} cast by ${sheet.name}`,
      { spellEffect: spellMeta },
    );
    if ("error" in outcome) {
      continue;
    }
    applied.push(target.name);
    // Protection from Poison ends one poisoning as it lands (poison-neutralize.ts).
    const cured = neutralizesPoison(condition) ? neutralizeOnePoison(campaign.id, target.id, resolvedMech.name) : null;
    if (cured) {
      neutralized.push(cured);
    }
    // The maximum (and the current hit points with it) follows the
    // condition from here: src/lib/db/sheets.ts patchSheet, maxHpRiders.
    if (polymorphForm) {
      // The whole stat block lands: beast HP pool, every ability score
      // (a polymorphed mind is the beast's), speed, and natural attacks.
      // Damage past the pool reverts the form (mutations.ts apply_damage).
      const shaped = patchSheet(target.id, {
        wildShape: wildShapeRecord(polymorphForm, {
          kind: "polymorph",
          keepsTraining: shapeRule.keepsTraining,
          abilities: shapedAbilities(shapeRule, polymorphForm, fresh.abilities),
        }),
      });
      if (shaped) {
        makeRoom(campaign.id, target.id);
        publishPersisted(campaign.id, "sheet_updated", { sheet: shaped });
      }
    }
    // Temporary hit points ride the cast (False Life, Bear's Endurance); 5e
    // temp HP never stacks, the higher value stands.
    const tempDice = VARIANT_TEMP_HP[condition.toLowerCase()];
    const tempHp = buff.tempHp
      ? buff.tempHp.base +
        (buff.tempHp.perSlotLevel ?? 0) * above +
        (buff.tempHp.dice ? rollOwnDice(campaign, sheet, tempHpParts(spellUsed(args.spell), healedTarget(sheet, target)), buff.tempHp.dice, { turn }).total : 0)
      : tempDice
        ? rollOwnDice(campaign, sheet, tempHpParts(condition, healedTarget(sheet, target)), tempDice, { turn }).total
        : 0;
    if (tempHp > 0) {
      const now = getSheetById(target.id);
      if (now && now.tempHp < tempHp) {
        applyDmMutation(
          campaign,
          turn.id,
          "heal",
          JSON.stringify({
            characterId: target.id,
            amount: tempHp,
            temp: true,
            reason: `${resolvedMech.name}: ${tempHp} temporary hit points`,
          }),
          sheets,
          sheetsById,
        );
        // The pool is the spell's: it goes when the spell does (sheets.ts).
        const granted = getSheetById(target.id);
        const laid = granted?.conditions.find((name) => name.toLowerCase() === condition.toLowerCase());
        if (granted && laid && granted.tempHp === tempHp) {
          patchSheet(target.id, { conditionMeta: withTempHpClaim(granted.conditionMeta as ConditionMetaMap, laid, { spell: resolvedMech.name, source: sheet.id }, tempHp) });
        }
      }
    }
    // Aid or Heroes' Feast lifting a dying creature's hit points above 0: it
    // is no longer dying (death.ts healDeathHook, as healing settles it).
    healDeathHook(campaign, turn.id, fresh);
  }
  applied.push(...layBuffOnRows(campaign, targetRows.filter((row) => !warded.has(row.id)), condition, spellMeta, rounds));
  const noEffect = [...warded.values()].join(" ");
  if (!applied.length && noEffect) {
    return { ok: true, spell: resolvedMech.name, targets: [], ...(cast.slot ? { slot: cast.slot } : {}), ...castToNoEffect(noEffect) };
  }
  if (!applied.length) {
    return { error: `${resolvedMech.name} landed on no valid target.`, retry: true };
  }

  // The strike that comes with the casting, at the creature named: the
  // attack the spell's later bonus action repeats, made now at no further
  // cost (pc-attack-profile.ts grantedWithActivation). Made inside this call,
  // it never waits on a player's dice (pc-attack.ts `mayWait`).
  const firstStrike =
    strikes && struck && applied.includes(sheet.name)
      ? handlePcAttack(campaign, turn, JSON.stringify({ characterId: sheet.id, targetEnemyId: struck.id, weapon: strikes.name, reason: (args.reason ?? "").slice(0, 200) }), sheets, sheetsById, new Set(), null)
      : null;
  const later = strikes ? `on later turns the strike is ${strikes.bonusAction ? "a bonus action" : "an action"}, never more (pc_attack, weapon '${strikes.name}')` : "";
  const strikeNote = !strikes
    ? null
    : firstStrike
      ? `The first strike was made with the casting; ${later}.`
      : `${strikes.name} may strike once as part of this casting, at no further cost: pc_attack with weapon '${strikes.name}' and the targetEnemyId, this turn; ${later}.`;

  // Share Spells: a spell the Beast Master cast on themselves lands on their
  // companion too (src/lib/dm/pet-command.ts shareSpell).
  const shared = targetSheets.some((target) => target.id === sheet.id) && !warded.has(sheet.id) ? shareSpell(campaign, sheet, condition) : null;
  const summary = conditionEffectsFor(condition)?.summary;
  return {
    ok: true,
    spell: resolvedMech.name,
    applied: condition,
    targets: applied,
    ...(shared ? { companion: shared } : {}),
    ...(noEffect ? { noEffect } : {}),
    ...(neutralized.length ? { poisonNeutralized: neutralized } : {}),
    ...(quarry ? { quarry: quarry.displayName } : {}),
    ...(firstStrike ? { firstStrike } : {}),
    ...(strikeNote ? { strike: strikeNote } : {}),
    ...(maxHpGain ? { hitPoints: `+${maxHpGain} to the maximum and current hit points of each` } : {}),
    ...(polymorphForm
      ? {
          form: `${polymorphForm.name} (${polymorphForm.type}, CR ${formatCr(polymorphForm.cr)}): ${polymorphForm.hp} HP, AC ${polymorphForm.ac}, speed ${speedWords(polymorphForm.speeds)}`,
          formAttacks: polymorphForm.attacks.length ? polymorphForm.attacks.map(attackSummary).join(", ") : "none: this form has no attack",
          ...(formDefenses(polymorphForm) ? { formDefenses: formDefenses(polymorphForm) } : {}),
          ...(polymorphForm.traits ? { formTraits: polymorphForm.traits } : {}),
          ...(shapeRule.seenOnly ? { seen: shapeRule.seenOnly } : {}),
        }
      : {}),
    duration:
      "hours" in duration
        ? `${duration.hours} hour${duration.hours === 1 ? "" : "s"}`
        : "days" in duration
          ? `${duration.days} days`
          : "minutes" in duration
          ? `${duration.minutes} minutes`
          : rounds === null
            ? "until dispelled"
            : `${rounds} round${rounds === 1 ? "" : "s"}`,
    ...(cast.cost ? { cost: cast.cost } : {}),
    ...(cast.slot ? { slot: cast.slot } : {}),
    ...(cast.droppedConcentration ? { droppedConcentration: cast.droppedConcentration } : {}),
    // A weapon put away to free a hand for the casting (cast-guard.ts).
    ...(cast.stowed ? { stowed: cast.stowed } : {}),
    ...(cast.hiding ? { hiding: cast.hiding } : {}),
    ...(unnamed.length > 1 ? { chosen: "Nobody was named, so the spell took in the party in its reach." } : {}),
    ...(cast.metamagic ? { metamagic: cast.metamagic } : {}),
    // The receipt of a ritual the table reads under the passage (ritual-outcome.ts).
    ...(cast.ritualOutcome ? { ritualOutcome: cast.ritualOutcome } : {}),
    ...(summary ? { effect: summary } : {}),
    ...(resolvedMech.mech.note ? { spellNote: resolvedMech.mech.note } : {}),
    ...(resolvedMech.concentration ? { concentration: `${sheet.name} is concentrating on ${resolvedMech.name}.` } : {}),
    note: "The server applied the effect; narrate exactly this.",
  };
}

// Whether a casting stays inside a free grant's limits (Shapechanger: only
// the wizard, into a beast of challenge rating 1 or lower); outside them the
// cast guard has a slot pay (src/lib/dm/cast-guard.ts freeFits).
// Duergar Magic's enlarge is the one choice its free casting makes: reduce is
// outside it.
function withinFreeLimit(limit: FreeLimit, casterId: string, targets: ReadonlyArray<{ id: string }>, rows: number, form: { cr: number } | null, condition: string): boolean {
  if (limit.selfOnly && (rows > 0 || targets.some((target) => target.id !== casterId))) {
    return false;
  }
  if (limit.variant && !isNamed(condition, limit.variant)) {
    return false;
  }
  return limit.maxCr === undefined || !form || form.cr <= limit.maxCr;
}
