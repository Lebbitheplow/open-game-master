// A player's spell through aoe_damage: the caster pays for it and the
// spell's own numbers apply (SRD 5.1). Split out of the aoe_damage handler
// (encounter-tools-extra.ts), which keeps the saves and the damage.
//
// What this module decides, all before anything is spent:
//   - a spell named with no player caster is refused (aoe_damage is not a
//     free Fireball; an enemy's spell names casterEnemyId instead);
//   - how many creatures one casting may take (Slow: six);
//   - that every creature caught is within the spell's reach: its range
//     plus the size of its area, or the area itself for a Self spell;
//   - the cast through the one guard, a concentration spell's later turns
//     included (Call Lightning's next bolt spends no slot);
//   - the save, the DC, the dice, the type, the half, the conditions a
//     failed save lays down, and the caster's own damage riders.
//
// Imports mutations (for the slot spend) and must never be imported by it.

import { heldActionNumbers } from "@/lib/srd";
import { spendRealityRend } from "@/lib/dm/genre-a-cyberpunk-spends";
import { markAffinityCast } from "@/lib/dm/affinity-cast";
import { areaAtSlot } from "@/lib/battlemap/area-shape";
import { areaProblem, spellAreaShape } from "@/lib/dm/aoe-shape";
import type { Campaign } from "@/lib/db/campaigns";
import type { EncounterEnemy } from "@/lib/db/encounters";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getSheetById } from "@/lib/db/sheets";
import { spellSaveDcFor } from "@/lib/srd";
import { textKey } from "@/lib/language/text-logic";
import { spellDamageFor, spellFactsFor, spellMechanicsFor, spellSchoolFor } from "@/lib/content";
import { castInStorm } from "@/lib/dm/cast-storm";
import { sheetDiceTarget } from "@/lib/dm/summon-rules";
import { castShares, type SpellMech } from "@/lib/srd/spell-mechanics";
import { spellDamageRiders } from "@/lib/srd/spell-damage-riders";
import { applyDmMutation, canonicalCondition } from "@/lib/dm/mutations";
import { isPrismaticSpray } from "@/lib/dm/prismatic";
import { resolveSheetRef } from "@/lib/dm/rolls";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { castDamageType } from "@/lib/dm/ar-ws-awakened";
import { spellReachProblem } from "@/lib/dm/cast-reach";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { SaveAbilityId } from "@/lib/srd/condition-effects";
import { castRedirect } from "@/lib/dm/cast-redirect";
import { CAST_ON_THEMSELF, selfSpellRefusal } from "@/lib/dm/self-spell";
import { overchannelProblem, payOverchannel, sculptedIds } from "@/lib/dm/caster-features";
import { carefulIds, factsAsCast } from "@/lib/dm/mt-srd-metamagic";
import { maximumOf } from "@/lib/dm/heal-spell";
import { areaEffectProblem, splitDamageExpression } from "@/lib/dm/aoe-parts";
import { toolError, type ToolError } from "@/lib/dm/tool-errors";
import { spellHeldProblem } from "@/lib/dm/cast-rules";
import { genreCastsAtMaximum } from "@/lib/dm/genre-a-casts";

const FEET_PER_TILE = 5;

export type AoeSpellPlan = {
  caster: CharacterSheet;
  spell: string;
  // The published spell a table's workshop copy runs as (its area, Prismatic
  // Spray's rays); absent for a published spell.
  runsAs?: string;
  mech: SpellMech | null;
  // Null when the spell deals no damage (Entangle, Hypnotic Pattern).
  damage: string | null;
  // Added once to the rolled total (Empowered Evocation).
  flat: number;
  // Added once to a two-type spell's second type (Elemental Affinity's cold).
  flatSecond: number;
  // Added to the first creature's damage alone, to the first type or the
  // second (Radiant Soul: "against one of its targets"), before its save halves.
  oneTarget: { first: number; second: number };
  // A two-type spell's dice by type, each with the riders' dice it earned,
  // or null for a spell of one type.
  damageParts: [string, string] | null;
  saveAbility: SaveAbilityId;
  dc: number;
  halfOnSave: boolean;
  type?: string;
  // The second type of a two-type spell, the caster's pick where the row
  // offers one (Destructive Wave's radiant or necrotic).
  secondType?: string;
  // The conditions a failed save lays down, the first being the spell's own.
  conditions: string[];
  spellLevel: number;
  slotLevel: number | null;
  noSave: boolean;
  corrections: string[];
  // A creature's Counterspell that failed to stop the casting.
  counterspell?: string;
  // Characters an evoker's Sculpt Spells spares (src/lib/dm/caster-features.ts).
  sculpted: string[];
  // Characters a sorcerer's Careful Spell protects: they succeed on the save
  // without rolling it (src/lib/dm/mt-srd-metamagic.ts).
  careful: string[];
};

export function planAoeSpell(
  campaign: Campaign,
  turn: DmTurn,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  input: {
    encounterId: string;
    spell: string;
    casterCharacterId?: string;
    level?: number;
    damage: string | number | undefined;
    laysZone: boolean;
    // Overchannel: the spell's maximum damage.
    overchannel?: boolean;
    // Sculpt Spells: the characters to spare (every one caught when absent).
    sparedCharacterIds?: string[];
    // Optional: the spell's own save and the caster's DC are used; the
    // caller's numbers count only where neither is known.
    saveAbility?: SaveAbilityId;
    dc?: number;
    halfOnSave?: boolean;
    type?: string;
    reason?: string;
    enemies: EncounterEnemy[];
    characters: CharacterSheet[];
    // Where the caller placed the area (atX/atY, towardX/towardY).
    at?: { x: number; y: number };
    toward?: { x: number; y: number };
    // The engine caught the creatures from that placement itself
    // (aoe-shape.ts creaturesInBlast), so they fit it by construction.
    caughtByArea?: boolean;
  },
): AoeSpellPlan | ToolError {
  if (!input.casterCharacterId) {
    return {
      error: `aoe_damage names ${input.spell} but no caster. A player's spell needs casterCharacterId (the server spends the slot and uses the spell's own numbers); an enemy's needs casterEnemyId; a trap or a breath weapon names no spell.`,
      retry: true,
    };
  }
  const stale = resolveSheetRef(input.casterCharacterId, sheets, sheetsById);
  const caster = stale ? (getSheetById(stale.id) ?? stale) : null;
  if (!caster) {
    return { error: `casterCharacterId "${input.casterCharacterId}" is not a character in GAME STATE; nothing was cast.`, retry: true };
  }
  const authors = spellAuthorsFor(campaign);
  const resolved = spellMechanicsFor({ spell: input.spell, userIds: authors });
  // The range as this caster casts it (Distant Spell: mt-srd-metamagic.ts).
  const facts = factsAsCast(caster, spellFactsFor(input.spell, authors));
  const mech = resolved?.mech ?? null;
  const name = resolved?.name ?? facts?.name ?? input.spell;
  const spellLevel = resolved?.spellLevel ?? facts?.level ?? 1;
  // A spell that summons, heals or grants a buff has no area to save in
  // (Animate Objects makes creatures; it is no blast of damage).
  if (mech && mech.resolution !== "save" && mech.resolution !== "auto") {
    return { error: `${castRedirect(resolved, "save")?.error ?? `${name} is not resolved with aoe_damage.`} Nothing was spent.`, retry: true };
  }
  const request = {
    characterId: caster.id,
    spell: input.spell,
    ...(input.level ? { level: input.level } : {}),
    ...(input.type ? { swapType: input.type } : {}),
    via: "aoe",
    reason: (input.reason ?? "").slice(0, 200),
  };
  const preview = applyDmMutation(campaign, turn.id, "use_spell_slot", JSON.stringify({ ...request, dryRun: true }), sheets, sheetsById).result;
  if (typeof preview.error === "string") {
    return toolError(preview);
  }
  // The save and the DC come from the spell and the caster's sheet; only a
  // spell the server has no row for needs the caller's, refused before any
  // slot is spent when they are missing.
  // A name the server does not know is read against the sheet first: a typo
  // or another language is fixed from the caster's list, not sent a save.
  const unheld = !mech && !facts ? spellHeldProblem(caster, input.spell, null) : null;
  if (unheld) {
    return { ...unheld, error: `${unheld.error} Nothing was spent.` };
  }
  // A Self spell catches nobody but its caster (self-spell.ts).
  const others = input.enemies.length > 0 || input.characters.some((entry) => entry.id !== caster.id);
  const alone = others ? selfSpellRefusal(caster.name, name, authors, CAST_ON_THEMSELF) : null;
  if (alone) {
    return alone;
  }
  if (mech?.resolution !== "auto" && !mech?.save && !input.saveAbility) {
    return { error: `The server does not know which save ${name} forces; send saveAbility (and dc) with it. Nothing was spent.`, retry: true };
  }
  if (mech?.resolution !== "auto" && !input.dc && !spellSaveDcFor(caster, input.spell)) {
    return { error: `${caster.name} has no spell save DC on their sheet for ${name}; send dc with it. Nothing was spent.`, retry: true };
  }
  if (input.overchannel) {
    const problem = overchannelProblem(caster, facts, !mech?.noDamage);
    if (problem) {
      return { ...problem, error: `${problem.error} Nothing was spent.` };
    }
  }

  // One casting of Slow takes six creatures; more is refused before the slot.
  const caught = input.enemies.length + input.characters.length;
  if (mech?.targets) {
    const most = castShares(mech, {
      spellLevel,
      slotLevel: input.level ?? null,
      casterLevel: caster.level,
    });
    if (caught > most) {
      return {
        error: `${name} from a level ${input.level ?? spellLevel} slot affects at most ${most} creatures; ${caught} were named; name ${most} or fewer. Ask the player which, unless they named them. Nothing was spent.`,
        retry: true,
      };
    }
  }

  // Acid Splash: a second creature must stand within 5 feet of the first.
  const cluster = mech?.riders?.clusterFeet;
  if (cluster && input.enemies.length + input.characters.length > 1) {
    const ids = [...input.enemies.map((enemy) => enemy.id), ...input.characters.map((sheet) => sheet.id)];
    const apart = tilesBetween(input.encounterId, ids[0], ids[1]);
    if (apart !== null && apart > Math.floor(cluster / FEET_PER_TILE)) {
      return {
        error: `${name}'s two targets must stand within ${cluster} feet of each other; these are ${apart * FEET_PER_TILE} feet apart; name one of them. Ask the player which, unless they named one. Nothing was spent.`,
        retry: true,
      };
    }
  }

  // Everyone caught must be where the spell can reach: a Self spell's own
  // area around the caster, anything else its range plus its area's size.
  const everyone = [
    ...input.enemies.map((enemy) => ({ id: enemy.id, name: enemy.displayName })),
    ...input.characters.map((sheet) => ({ id: sheet.id, name: sheet.name })),
  ].filter((entry) => entry.id !== caster.id);
  for (const target of everyone) {
    if (facts?.range.kind === "self") {
      const reach = spellReachProblem({
        encounterId: input.encounterId,
        casterId: caster.id,
        casterName: caster.name,
        targetId: target.id,
        targetName: target.name,
        facts,
      });
      if (reach) {
        return reach;
      }
      continue;
    }
    if (facts?.range.kind !== "feet" || !mech?.areaFeet) {
      continue;
    }
    const apart = tilesBetween(input.encounterId, caster.id, target.id);
    const reachTiles = Math.floor((facts.range.feet + mech.areaFeet) / FEET_PER_TILE);
    if (apart !== null && apart > reachTiles) {
      return {
        error: `${target.name} is ${apart * FEET_PER_TILE} ft from ${caster.name}: ${name} reaches ${facts.range.feet} ft and its area ${mech.areaFeet} ft more, so it cannot catch them. Leave them out or move closer. Nothing was spent.`,
        retry: true,
      };
    }
  }

  // Everyone caught must fit one placement of the spell's shape
  // (src/lib/dm/aoe-shape.ts): one sphere, one cone, one line.
  const printed = input.caughtByArea ? null : spellAreaShape(input.spell, authors);
  const area = printed ? areaAtSlot(printed, input.level) : null;
  if (area && !(cluster && everyone.length <= 2)) {
    const problem = areaProblem({
      encounterId: input.encounterId,
      casterId: caster.id,
      casterName: caster.name,
      label: name,
      area: { ...area, self: area.self || facts?.range.kind === "self" },
      rangeFeet: facts?.range.kind === "feet" ? facts.range.feet : null,
      creatures: everyone,
      ...(input.at ? { at: input.at } : {}),
      ...(input.toward ? { toward: input.toward } : {}),
    });
    if (problem) {
      return problem;
    }
  }

  // The guard knows the effective slot even on a repeat or an item cast.
  // Check the dice we will actually use, before a refusal can cost a slot,
  // the turn's action or the field the caster was concentrating on.
  const slotLevel = typeof preview.slotLevel === "number" ? preview.slotLevel : null;
  const scaled = !mech || mech.noDamage
    ? null
    : spellDamageFor({
        spell: input.spell,
        userIds: authors,
        casterLevel: caster.level,
        slotLevel: slotLevel ?? undefined,
        // A one-creature spell's die can follow its target's hit points (issue 1539).
        target: caught === 1 ? (input.enemies[0] ?? sheetDiceTarget(input.characters[0])) : null,
        storm: castInStorm(campaign.id, caster, name, Boolean(preview.repeat)),
      });
  const runsAs = resolved?.runsAs ?? facts?.runsAs;
  const dice = mech?.noDamage ? undefined : scaled?.dice ?? input.damage;
  // The pool and the rays each have their own resolver.
  if (!mech?.hitPointPool && !isPrismaticSpray(runsAs ?? name)) {
    const problem = areaEffectProblem(dice, Boolean(mech?.condition || mech?.riders || input.laysZone));
    if (problem) {
      return problem;
    }
  }
  const cast = applyDmMutation(campaign, turn.id, "use_spell_slot", JSON.stringify(request), sheets, sheetsById).result;
  if (typeof cast.error === "string") {
    return toolError(cast);
  }
  const corrections: string[] = [];
  if (cast.repeat) {
    corrections.push(String(cast.repeat));
  }
  if (cast.hiding) {
    corrections.push(String(cast.hiding));
  }
  if (cast.metamagic) {
    corrections.push(String(cast.metamagic));
  }
  let damage = dice === undefined ? null : String(dice);
  // An "auto" spell rolls no save; the ability is a placeholder nobody rolls.
  let saveAbility: SaveAbilityId = input.saveAbility ?? mech?.save ?? "dex";
  let halfOnSave = input.halfOnSave ?? true;
  let type = input.type;
  // The type of the dice the creature caught adds (target-dice-logic.ts).
  let bonusType: string | undefined;
  if (mech && (mech.resolution === "save" || mech.resolution === "auto")) {
    if (scaled) {
      // An action's damage adds the ability its author picked
      // (src/lib/srd/feature-actions.ts).
      const actionDamage = heldActionNumbers(caster, input.spell)?.damageBonus;
      damage = actionDamage ? `${scaled.dice}${actionDamage > 0 ? "+" : ""}${actionDamage}` : scaled.dice;
      corrections.push(scaled.note);
      bonusType = scaled.secondType;
    }
    if (mech.save && mech.save !== saveAbility) {
      corrections.push(`${name} forces a ${mech.save.toUpperCase()} save; the server rolled the real one.`);
      saveAbility = mech.save;
    }
    halfOnSave = Boolean(mech.halfOnSave);
    if (mech.damageType) {
      type = castDamageType(caster, cast, { name, asked: input.type, own: mech.damageType, second: mech.secondType, level: facts?.level ?? null, authors });
    }
  }
  // A second type the caster picks (Destructive Wave's radiant or necrotic,
  // "your choice"), named as the damage type; the row's default otherwise.
  // Always radiant before: a paladin who chose necrotic could not say so.
  const secondType = mech?.secondTypeChoice?.find((choice) => textKey(choice) === textKey(input.type ?? "")) ?? mech?.secondType ?? bonusType;
  // Multiclass: the DC follows the class whose list carries the spell.
  let dc = input.dc ?? 0;
  const realDc = spellSaveDcFor(caster, input.spell);
  if (realDc && input.dc === undefined) {
    dc = realDc;
  } else if (realDc && realDc !== dc) {
    corrections.push(`Save DC ${realDc} from ${caster.name}'s sheet.`);
    dc = realDc;
  }
  if (cast.cost) {
    corrections.push(`${caster.name} spent ${cast.cost} casting ${name}.`);
  }
  const riders = damage
    ? spellDamageRiders(caster, {
        school: spellSchoolFor(input.spell, authors),
        damageType: type,
        secondType,
        level: spellLevel,
        classes: facts?.classes,
      })
    : { flat: 0, flatSecond: 0, dice: [] as string[], diceSecond: [] as string[], oneTarget: { first: 0, second: 0 }, potentCantrip: false, notes: [] as string[] };
  // A bonus for one target leaves what every creature shares (Radiant Soul).
  const oneTarget = riders.oneTarget;
  // A spell of two types rolls each type's dice on its own (aoe-damage.ts).
  // Split here, before a rider's die joins: appended to the whole, Enhanced
  // Bond's d8 read as the second type's dice and Ice Storm's cold as hail.
  const ownSplit = damage ? splitDamageExpression(damage, mech?.secondType ?? bonusType) : null;
  let damageParts: [string, string] | null = ownSplit ? [[ownSplit[0], ...riders.dice].join("+"), [ownSplit[1], ...riders.diceSecond].join("+")] : null;
  // A subclass feature's die rides the spell's one damage roll (Enhanced
  // Bond, Arcane Firearm): src/lib/srd/spell-damage-riders.ts.
  if (damage && (riders.dice.length || riders.diceSecond.length)) {
    damage = damageParts ? damageParts.join("+") : [damage, ...riders.dice, ...riders.diceSecond].join("+");
  }
  corrections.push(...riders.notes);
  // A spell of a Draconic sorcerer's dragon's type opens Elemental Affinity's
  // resistance (src/lib/dm/affinity-cast.ts).
  if (damage) {
    markAffinityCast(campaign, caster, type);
    markAffinityCast(campaign, caster, secondType);
  }
  if (riders.potentCantrip && !halfOnSave) {
    halfOnSave = true;
    corrections.push("Potent Cantrip: a successful save still takes half.");
  }
  // Overchannel: the dice at their maximum, and its price after the cast.
  // Reality Rend: the next damaging psionic at its maximum (genre-a-cyberpunk-spends.ts).
  const rend = damage && !input.overchannel ? spendRealityRend(campaign, caster) : null;
  if ((input.overchannel || rend) && damage) {
    damageParts = damageParts ? [String(maximumOf(damageParts[0])), String(maximumOf(damageParts[1]))] : null;
    damage = damageParts ? damageParts.join("+") : String(maximumOf(damage));
    corrections.push(rend ?? payOverchannel(campaign, turn, caster.id, spellLevel));
  }
  // Their Power, Your Hands: the stigmata it pays for at its maximum (genre-a-casts.ts).
  const genreMaximum = !input.overchannel && damage ? genreCastsAtMaximum(caster, spellLevel) : null;
  if (genreMaximum && damage) {
    damageParts = damageParts ? [String(maximumOf(damageParts[0])), String(maximumOf(damageParts[1]))] : null;
    damage = damageParts ? damageParts.join("+") : String(maximumOf(damage));
    corrections.push(`${genreMaximum}: the spell deals its maximum damage.`);
  }
  const condition = mech?.condition ?? null;
  return {
    caster,
    spell: name,
    ...(runsAs ? { runsAs } : {}),
    mech,
    damage,
    flat: riders.flat - oneTarget.first,
    flatSecond: riders.flatSecond - oneTarget.second,
    oneTarget,
    damageParts,
    saveAbility,
    dc,
    halfOnSave,
    ...(type ? { type } : {}),
    ...(secondType ? { secondType } : {}),
    conditions: condition ? [condition.name, ...(condition.also ?? [])].map(canonicalCondition) : [],
    spellLevel,
    slotLevel,
    noSave: mech?.resolution === "auto" || Boolean(condition?.noInitialSave),
    corrections,
    ...(typeof cast.counterspell === "string" ? { counterspell: cast.counterspell } : {}),
    sculpted: sculptedIds(
      caster,
      spellSchoolFor(input.spell, authors),
      slotLevel ?? spellLevel,
      input.characters.map((sheet) => sheet.id),
      input.sparedCharacterIds,
    ),
    // Read off the caster as they stood before the cast, which used the mark.
    careful: mech?.resolution === "auto" ? [] : carefulIds(caster, input.characters.map((sheet) => sheet.id), input.sparedCharacterIds),
  };
}
