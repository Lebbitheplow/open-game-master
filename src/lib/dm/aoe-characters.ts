// aoe_damage on the characters an area catches: each rolls their own save
// from the real sheet (a published dice card), a failure lays the player
// spell's conditions and its riders, Evasion and Sculpt Spells apply, and the damage rides
// apply_damage so audit, undo and the death engine all run; the mount and the
// pets beside each character make their own saves. Split from
// aoe-damage.ts, which rolls the blast once and calls this with it.

import { petRef, petRefParts } from "@/lib/battlemap/pet-ref";
import { randomUUID } from "node:crypto";
import { actionUsed, effectUsed, featureUsed, namedUsed, saveSaid } from "@/lib/roll-parts";
import { cursedPart } from "@/lib/dm/creature-spell-hit";
import { maskKeepsOut } from "@/lib/dm/genre-cc-a-drones";
import { zoneRowFor } from "@/lib/battlemap/zones-spells";
import { droneEvades } from "@/lib/dm/genre-cc-a-drones";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getSheetById } from "@/lib/db/sheets";
import { getMounts } from "@/lib/db/mounts";
import type { SaveAbility } from "@/lib/bestiary/statblock";
import type { AoeSpellPlan } from "@/lib/dm/aoe-spell";
import { partsTaken, partsTotal, type DamagePart } from "@/lib/dm/aoe-parts";
import type { EnemyUse } from "@/lib/dm/enemy-casting";
import { rollCharacterSave } from "@/lib/dm/forced-save";
import { asPartOfAHit } from "@/lib/dm/acting-party";
import { openEffect } from "@/lib/dm/last-hit";
import { recordDamage } from "@/lib/dm/last-save";
import { harmSource, UNNAMED_HARM } from "@/lib/roll-sources";
import { applyDmMutation } from "@/lib/dm/mutations";
import { applyPcDamage } from "@/lib/dm/pc-damage";
import { handleSetCondition } from "@/lib/dm/set-condition";
import { HEIGHTENED_LINE } from "@/lib/dm/mt-srd-metamagic-logic";
import { getFoe } from "@/lib/dm/sheet-foe";
import { afterEnemySave, layOnEnemy, turnEndMark } from "@/lib/dm/spell-riders";
import type { spellConditionMeta } from "@/lib/dm/spell-effects";
import { defenseRiders } from "@/lib/srd/feature-effects";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { saveAgainst } from "@/lib/dm/roll-about";
import { spellSchoolFor } from "@/lib/content";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { areaOnMount } from "@/lib/dm/mount-area";
import { immuneLine, immuneToUse, settleSaveImmunity } from "@/lib/dm/save-immunity";
import { areaOnPets } from "@/lib/dm/pet-save";
import { spellAreaShape } from "@/lib/dm/aoe-shape";

export function aoeOnCharacters(input: {
  campaign: Campaign;
  turn: DmTurn;
  pcTargets: CharacterSheet[];
  // The pets the area holds on squares of their own (pet-ref.ts), and whether
  // one beside its owner is held with them (aoe-damage.ts).
  petRefs?: readonly string[];
  petAtHeel?: (refId: string) => boolean;
  plan: AoeSpellPlan | null;
  enemyUse: EnemyUse | null;
  // What a failed save lays, recorded with the spell and caster.
  conditionMeta: ReturnType<typeof spellConditionMeta> | null;
  ability: SaveAbility;
  dc: number;
  halfOnSave: boolean;
  // The blast as it lands, by damage type, and its whole.
  blast: DamagePart[];
  total: number;
  type?: string;
  spell?: string;
  reason?: string;
  // The character's feature the area is (Piercing Arrow), by its stored
  // name: the saves are said to be against it, and the harm is put down to it.
  feature?: string;
  sheets: CharacterSheet[];
  sheetsById: Map<string, CharacterSheet>;
  // The cover each character has against the area's origin, for a DEX save.
  coverOf?: (refId: string) => number;
  // The one creature Heightened Spell gives disadvantage (aoe-damage.ts).
  heightenedId?: string | null;
  // The condition the caller named for an effect with no spell and no
  // creature (a net, a gas), with its rounds: aoe-damage.ts lays it on the
  // characters who failed, and the pets beside them take it the same way.
  named?: { condition: string; rounds?: number } | null;
}): Array<Record<string, unknown>> {
  const { campaign, turn, pcTargets, plan, enemyUse, conditionMeta, ability, halfOnSave, blast, sheets, sheetsById } = input;
  const results: Array<Record<string, unknown>> = [];
  // The one throw of the area's damage, shared by everybody it catches.
  const throwId = randomUUID();
  for (const sheet of pcTargets) {
    // Sculpt Spells: the evoker's chosen allies succeed and take nothing.
    if (plan?.sculpted.includes(sheet.id)) {
      results.push({ target: sheet.name, success: true, damage: 0, sculpted: `${plan.caster.name}'s Sculpt Spells shapes the spell around them.` });
      continue;
    }
    // Beaked Mask: a poison gas the plague doctor would breathe passes them by (genre-cc-a-drones.ts).
    const gasRow = input.spell ? zoneRowFor(input.spell) : null;
    if (gasRow && maskKeepsOut(sheet, gasRow.gas === true, input.type ?? gasRow.trigger?.type, gasRow.trigger?.condition, gasRow.trigger?.losesAction)) {
      results.push({ target: sheet.name, success: true, damage: 0, masked: `${sheet.name}'s beaked mask keeps out ${input.spell}.` });
      continue;
    }
    // Withstood this creature's use before: immune to it for the while its
    // block says, so no save is asked and nothing lands (save-immunity.ts).
    if (enemyUse && immuneToUse(getSheetById(sheet.id) ?? sheet, enemyUse)) {
      results.push({ target: sheet.name, success: true, damage: 0, immune: immuneLine(sheet.name, enemyUse) });
      continue;
    }
    // The save a requested roll would be: conditions, a paladin's aura,
    // lasting effects, exhaustion and an inspiration die all count
    // (src/lib/dm/forced-save.ts).
    // Careful Spell: "A chosen creature automatically succeeds on its saving
    // throw against the spell" (mt-srd-metamagic.ts). No die is thrown, and
    // a spell that deals half on a success still deals it.
    const careful = plan?.careful.includes(sheet.id) ?? false;
    const save = careful ? { success: true, autoFailed: false, total: null, notes: [] as string[] } : rollCharacterSave(
      campaign,
      turn,
      sheet,
      ability,
      input.dc,
      saveSaid("vs", input.feature ? featureUsed(input.feature) : effectUsed("area")),
      // What the save resists, so a trait keyed to it applies (a dwarf
      // against poison, a gnome against a spell); an enemy's spell names its
      // caster's type (Holy Nimbus).
      saveAgainst({
        damageType: input.type,
        magical: Boolean(input.spell),
        spellBy: input.spell && enemyUse ? enemyUse.enemy.stats.type : undefined,
        // The spell's school (a duergar's resilience against illusions).
        school: input.spell ? spellSchoolFor(input.spell, spellAuthorsFor(campaign)) : null,
      }),
      enemyUse?.enemy ?? null,
      input.heightenedId === sheet.id ? { advantage: "disadvantage", reason: HEIGHTENED_LINE } : null,
      false,
      { cover: input.coverOf?.(sheet.id) ?? 0, ...(input.spell ? { area: input.spell } : {}) },
    );
    // An automatic failure (a paralyzed creature's DEX save) is settled as
    // any failure: the spell's conditions land and Evasion still halves.
    const success = save.autoFailed ? false : save.success;
    const immune = enemyUse && !careful ? settleSaveImmunity(campaign.id, sheet.id, enemyUse, success) && success : false;
    // A player's spell that binds lays its conditions on a character who
    // fails, recorded with the spell (an ally caught in a Slow).
    // What landed and what a trait refused are both reported, so the
    // narration never binds an immune character.
    const bound: string[] = [];
    const refused: string[] = [];
    if (!success && plan?.conditions.length && conditionMeta) {
      for (const condition of plan.conditions) {
        const applied = handleSetCondition(campaign, turn.id, getSheetById(sheet.id) ?? sheet, { condition }, `${plan.spell} cast by ${plan.caster.name}`, {
          spellEffect: conditionMeta,
        });
        if ("error" in applied) {
          refused.push(String(applied.error));
        } else {
          bound.push(condition);
        }
      }
      // The spell's save at the end of each of their turns (Weird), as on an
      // enemy it catches (spell-riders.ts layAreaConditions).
      const mark = bound.length ? turnEndMark(plan.mech?.condition, { spell: plan.spell, casterId: plan.caster.id, slotLevel: plan.slotLevel }, sheet.id) : null;
      if (mark) {
        layOnEnemy(sheet.id, [mark]);
      }
    }
    // Evasion: on a Dexterity save for half, a made save takes nothing and a
    // failed one takes half. Only for DEX saves against effects that would
    // deal half on a success at all.
    // Evasive Subroutines: a rigger's drone, "half damage from area effects,
    // none on a successful DEX save" (genre-cc-a-drones.ts).
    const evasive = droneEvades(sheet);
    const evasion =
      ability === "dex" &&
      halfOnSave &&
      (evasive || defenseRiders({ class: sheet.class, level: sheet.level, features: sheet.features }).evasion);
    const taken = partsTaken(blast, evasion ? (success ? "none" : "half") : success ? (halfOnSave ? "half" : "none") : evasive ? "half" : "full");
    // Bestow Curse's die on a spell of the creature that cursed them.
    const cursed = input.spell && partsTotal(taken) > 0 ? cursedPart(campaign, turn, enemyUse, sheet) : null;
    const damageTaken = partsTotal(taken) + (cursed?.amount ?? 0);
    const row: Record<string, unknown> = {
      target: sheet.name,
      ...(careful ? { careful: `${plan?.caster.name}'s Careful Spell: they succeed on the save.` } : save.autoFailed ? { autoFailed: save.notes.join("; ") } : { save: save.total }),
      success,
      damage: damageTaken,
      ...(input.heightenedId === sheet.id ? { heightened: HEIGHTENED_LINE } : {}),
      ...(evasion ? { evasion: success ? "no damage" : "half damage" } : {}),
      ...(bound.length ? { conditionApplied: bound.join(", ") } : {}),
      ...(refused.length ? { conditionRefused: refused.join(" ") } : {}),
      ...(immune && enemyUse ? { immune: immuneLine(sheet.name, enemyUse) } : {}),
    };
    const hpBefore = getSheetById(sheet.id)?.currentHp ?? sheet.currentHp;
    const parts: DamagePart[] = cursed ? [...taken, cursed] : taken;
    const landing = parts.filter((entry) => entry.amount > 0);
    const reason = (input.reason ?? input.feature ?? "area effect").slice(0, 200);
    // Two types are one wound, each meeting its own defences. Landed one type
    // at a time, the second was a hit at 0 hit points: a death-save failure no
    // blow earned, no massive damage where the whole would kill, and a second
    // concentration save for the one spell.
    // On record as one effect with the creature that rolled it, for the
    // reactions to damage taken and to a creature's damage roll
    // (last-hit.ts openEffect), so apply_damage keeps none of its own.
    const effect = landing.length ? openEffect(campaign.id, sheet.id) : null;
    const blows: Array<Record<string, unknown>> = asPartOfAHit(() =>
      landing.length > 1
        ? [
            applyPcDamage(campaign, turn.id, getSheetById(sheet.id) ?? sheet, {
              amount: damageTaken,
              parts: landing.map((part) => ({ amount: part.amount, type: part.type ?? "" })),
              ...(input.spell ? { spell: true, magical: true } : {}),
              reason,
            }),
          ]
        : landing.map((part) =>
            applyDmMutation(
              campaign,
              turn.id,
              "apply_damage",
              JSON.stringify({
                characterId: sheet.id,
                amount: part.amount,
                type: part.type,
                // A spell's damage is magical: "from nonmagical attacks" on a
                // beast form's block does not cover Ice Storm's hail.
                ...(input.spell ? { spell: input.spell, magical: true } : {}),
                reason,
              }),
              sheets,
              sheetsById,
            ).result,
          ),
    );
    effect?.close({
      raw: damageTaken,
      type: landing.length > 1 ? "" : (landing[0]?.type ?? ""),
      by: harmSource(input.spell, reason, UNNAMED_HARM),
      ...(enemyUse?.enemy ? { dealer: { id: enemyUse.enemy.id, name: enemyUse.enemy.displayName, rolled: input.total, throwId } } : {}),
    });
    for (const applied of blows) {
      if (typeof applied.hp === "string") {
        row.hp = applied.hp;
      }
      // What landed, beside what the save left (aoe-damage.ts says why).
      if (typeof applied.damageApplied === "number" && applied.damageApplied !== damageTaken) {
        row.damageApplied = applied.damageApplied;
      }
      if (applied.damageByType) {
        row.damageByType = applied.damageByType;
      }
      // Why it differs: the GM narrated the save's figure with no word of it.
      if (typeof applied.resistance === "string") {
        row.resistance = applied.resistance;
      }
      if (applied.dying) {
        row.dying = applied.dying;
      }
      // A ridden steed named by the area, gone under its rider: the row
      // said nothing of the rider's fall the engine had already laid.
      if (Array.isArray(applied.riderFall)) {
        row.riderFall = applied.riderFall;
      }
      if (applied.dead) {
        row.dead = true;
      }
      if (applied.note) {
        row.note = applied.note;
      }
    }
    // The creature's damage is kept for the reactions that answer "a creature
    // damages you" (last-save.ts recordDamage): a dragon's breath left no
    // record, so Feedback Loop and Hellish Rebuke had nothing to answer.
    const landed = typeof row.damageApplied === "number" ? row.damageApplied : damageTaken;
    if (enemyUse?.enemy && landed > 0) {
      recordDamage(campaign.id, sheet.id, { id: enemyUse.enemy.id, name: enemyUse.enemy.displayName }, landed, input.type ?? landing.map((part) => part.type ?? "").filter(Boolean).join(" and "), Boolean(input.spell));
    }
    // What a failed save leaves beyond the damage and the condition
    // (Thunderwave's push, Stinking Cloud's lost action, Divine Word's
    // tiers) lands on a character the area caught as on an enemy, through
    // the character's foe view (sheet-foe.ts). A turncoat or an ally in the
    // party's Thunderwave was left standing where it was.
    const view = plan && !success ? getFoe(sheet.id) : null;
    if (plan && view) {
      const effects = afterEnemySave({
        campaign,
        turn,
        mech: plan.mech,
        spell: plan.spell,
        caster: plan.caster,
        enemy: view,
        saved: false,
        taken: Math.max(0, hpBefore - (getSheetById(sheet.id)?.currentHp ?? hpBefore)),
        dc: input.dc,
        sheets,
        sheetsById,
      });
      if (effects.length) {
        row.effects = effects;
      }
    }
    // The mount under them stands in the same square (mount-area.ts), and is
    // caught once: a creature mount the call also names (an independent one
    // is in the order, so the model names it) has its own row here, and was
    // struck a second time under its rider.
    const underneath = getMounts(campaign.id)[sheet.id]?.sheetId;
    const ridden = underneath && pcTargets.some((target) => target.id === underneath) ? null : areaOnMount({ campaign, turn, rider: getSheetById(sheet.id) ?? sheet, ability, dc: input.dc, halfOnSave, total: partsTotal(blast), parts: blast, spell: Boolean(input.spell), magical: Boolean(enemyUse?.magical), reason, said: saveSaid("vs", input.feature ? featureUsed(input.feature) : input.reason !== undefined ? namedUsed(reason) : effectUsed("area")), sheets, sheetsById });
    if (ridden) {
      row.mount = ridden;
    }
    results.push(row);
  }
  // The pets it holds, each making its own save (pet-save.ts): those found on
  // its squares, and one beside a character it caught. Not one beside the
  // targets of a spell that names them (Chain Lightning's four). Every
  // character above left one row, in order, sculpted and masked ones
  // included: the evoker's choice and the mask spare the character, not the
  // creature beside them, whose row rides on theirs. A pet out on its own has
  // a row of its own.
  const area = !input.spell || Boolean(spellAreaShape(input.spell, spellAuthorsFor(campaign)));
  const held = new Set(input.petRefs ?? []);
  const strike = (owner: CharacterSheet, caught: (refId: string) => boolean) =>
    areaOnPets({
      campaign,
      turn,
      owner,
      caught: (pet) => caught(petRef(owner.id, pet.name)),
      ability,
      dc: input.dc,
      halfOnSave,
      blast,
      magical: Boolean(input.spell) || Boolean(enemyUse?.magical),
      // The area by the GM's own words for it, the spell it is, the
      // creature's use, or the engine's name for one nothing names.
      said: saveSaid("vs", input.feature ? featureUsed(input.feature) : input.reason !== undefined ? namedUsed(input.reason.slice(0, 120)) : (input.spell ?? (enemyUse ? actionUsed({ name: enemyUse.name }) : effectUsed("the_area")))),
      spell: input.spell,
      // What a failure lays, as on the character beside them.
      lays: {
        spell: plan?.conditions.length && conditionMeta ? { conditions: plan.conditions, meta: conditionMeta } : null,
        use: plan ? null : enemyUse,
        named: input.named ?? null,
      },
    });
  pcTargets.forEach((sheet, index) => {
    const pets = strike(sheet, (refId) => held.has(refId) || (area && (input.petAtHeel?.(refId) ?? true)));
    if (pets && results[index]) {
      results[index].pets = pets;
    }
  });
  const alone = new Set([...held].flatMap((refId) => petRefParts(refId)?.ownerId ?? []).filter((id) => !pcTargets.some((sheet) => sheet.id === id)));
  for (const ownerId of alone) {
    const owner = getSheetById(ownerId);
    for (const { pet, ...row } of (owner ? strike(owner, (refId) => held.has(refId)) : null) ?? []) {
      results.push({ target: pet, owner: owner?.name, ...row });
    }
  }
  return results;
}
