// What a running spell does at the start of a creature's turn (SRD 5.1):
//
//   Spirit Guardians: an enemy that starts its turn within 15 feet of the
//     caster makes a Wisdom save or takes 3d8 radiant (+1d8 a slot level
//     above 3rd), half on a success. Read off the battle map; with no map
//     there is no distance to hold it to, and the table narrates.
//   Phantasmal Killer: the frightened target saves at the start of each of
//     its turns or takes 4d10 psychic; a success ends the spell for it.
//   Heroism: the target gains temporary hit points equal to the caster's
//     spellcasting modifier at the start of each of its turns.
//   Black Tentacles: a creature it holds takes 3d6 at the start of its turn.
//   Confusion: the confused creature rolls a d10 for what it does.
//   Regenerate: the target regains 1 hit point.
// What comes at the END of the target's turn is src/lib/dm/spell-turn-end.ts.
//
// Called from condition-tick.ts startTurnConditions with the combatants
// whose turns are starting. An enemy's damage lands through the enemy
// damage path (hurtEnemy below), a character's through the character's.

import { lashOut } from "@/lib/dm/confusion";
import type { CombatSide } from "@/lib/dm/combat-sides-logic";
import { sideOf } from "@/lib/dm/combatant";
import { sheetSpellAuthors } from "@/lib/dm/spell-authors";
import { sheetAttacker, wordedCard, wordedDmRoll } from "@/lib/dm/roll-card";
import type { Campaign } from "@/lib/db/campaigns";
import { getEnemy, listEnemies, patchEnemyConditions, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { patchSheetAudited } from "@/lib/dm/audited-patch";
import { publishPersisted } from "@/lib/events";
import { computeSheetDerived, spellSaveDcFor } from "@/lib/srd";
import { spellMechanicsFor } from "@/lib/content";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { addDice } from "@/lib/srd/spell-scaling";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import { rollCharacterSave, rollEnemySave } from "@/lib/dm/forced-save";
import { instancesOf, removeConditionInstances, withTempHpClaim, type ConditionMetaMap, type SaveAbilityId } from "@/lib/dm/condition-logic";
import { closeStandInTurn, openStandInTurn } from "@/lib/db/dm-turns";
import type { RollAttacker } from "@/lib/db/rolls";
import { applyPcDamage } from "@/lib/dm/pc-damage";
import { applyEnemyDamage } from "@/lib/dm/enemy-damage";
import { withOpportunityTurn } from "@/lib/dm/opportunity-strike";
import { healDeathHook } from "@/lib/dm/death";
import { regainBlockedBy } from "@/lib/dm/vitals-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { effectiveMaxHp } from "@/lib/dm/condition-logic";
import { castParts, foeTarget, hitterTarget, ownDieParts, saveSaid, sheetTarget, spellUsed } from "@/lib/roll-parts";
import { textKey } from "@/lib/language/text-logic";
import { withActor, withMeans } from "@/lib/dm/acting-party";
import { runningSpellKill } from "@/lib/dm/ar-ws-harvest";
import { fallLines } from "@/lib/dm/foe-falls";
import { runningItemSpell } from "@/lib/srd/item-cast-credit";

const FEET_PER_TILE = 5;

// Damage from a running spell (or a feature's lasting harm) landing on an
// enemy, through the one enemy damage path (enemy-damage.ts applyEnemyDamage):
// its resistances and absorption, a Polymorph's form, Undead Fortitude, a
// troll's fall at 0 (down, to regenerate), concentration, death and the
// token. This path once wrote the hit points itself and killed at 0
// outright: a zombie Acid Arrow's second burn dropped got no Undead
// Fortitude, and a troll Spirit Guardians dropped was dead, not down
// (audit 2026-11-13). The fight's end waits for the next GM turn, as after
// an opportunity attack. Returns the line for the table.
export function hurtEnemy(campaign: Campaign, encounter: Encounter, enemy: EncounterEnemy, amount: number, type: string, why: string, mundane = false): string {
  const before = getEnemy(enemy.id) ?? enemy;
  const sheets = listSheets(campaign.id);
  const out = withOpportunityTurn(campaign.id, (turn) =>
    withMeans(why, () =>
      applyEnemyDamage(campaign, turn, encounter, before, amount, sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])), type || undefined, {
        // Gear on the ground (caltrops) is no spell and no magic (zones-gear.ts).
        magical: !mundane,
        spell: !mundane,
        holdVictory: true,
      }),
    ),
  );
  if ("error" in out) {
    return `${before.displayName} takes no damage from ${why}.`;
  }
  const after = getEnemy(enemy.id);
  const absorbed = typeof out.absorbed === "number" ? out.absorbed : 0;
  if (absorbed > 0) {
    return `${before.displayName} absorbs the ${type} from ${why} and regains ${absorbed} hit points.`;
  }
  // What it took: the hit points it lost, or, from a form that broke, the
  // beast's and the excess.
  const dealt = typeof out.damageApplied === "number" ? out.damageApplied : Math.max(0, before.currentHp - (after?.currentHp ?? before.currentHp));
  if (dealt <= 0 && !out.formEnded && !out.undeadFortitude) {
    return `${before.displayName} takes no damage from ${why}.`;
  }
  const took = `${before.displayName} takes ${dealt}${type ? ` ${type}` : ""} damage from ${why}`;
  const fell = out.dead ? " and falls." : out.down ? " and falls at 0 hit points, not dead: it regenerates at the start of its turn unless what stops it has landed." : ".";
  const extras = [out.formEnded, out.undeadFortitude, out.concentrationBroken, out.concentration, out.swallowedFreed, ...fallLines(out)].filter((line): line is string => typeof line === "string" && line.length > 0);
  return [`${took}${fell}`, ...extras].join(" ");
}

// Spirit Guardians and its kind, around every caster holding one.
// The casters whose ring hurts a creature of the other side only: a
// creature the party dominates is one the cleric designates unaffected, and
// a companion that turned on the party is no longer (src/lib/dm/combatant.ts).
function auraCasters(campaign: Campaign, encounter: Encounter, targetSide: CombatSide): CharacterSheet[] {
  return listSheets(campaign.id)
    .map((stale) => getSheetById(stale.id) ?? stale)
    .filter((caster) => caster.currentHp > 0 && !caster.deathSaves?.dead && sideOf(encounter, "sheet", caster.id, caster) !== targetSide);
}

function auraHits(campaign: Campaign, encounter: Encounter, enemy: EncounterEnemy, lines: string[]) {
  for (const caster of auraCasters(campaign, encounter, sideOf(encounter, "enemy", enemy.id, enemy))) {
    const meta = caster.conditionMeta as ConditionMetaMap;
    for (const condition of caster.conditions) {
      const spell = meta[condition]?.spell ?? (condition.toLowerCase() === "spirit guardians" ? "Spirit Guardians" : null);
      const aura = spell ? spellMechanicsFor({ spell, userIds: sheetSpellAuthors(caster) }) : null;
      if (!aura?.mech.aura) {
        continue;
      }
      const ring = aura.mech.aura;
      const apart = tilesBetween(encounter.id, caster.id, enemy.id);
      if (apart === null || apart > Math.floor(ring.radiusFeet / FEET_PER_TILE)) {
        continue;
      }
      const live = getEnemy(enemy.id);
      if (!live || live.status !== "alive") {
        return;
      }
      const dc = spellSaveDcFor(caster, aura.name) ?? 13;
      const slot = meta[condition]?.slotLevel ?? ring.baseLevel;
      const dice = ring.perSlotLevel ? addDice(ring.dice, ring.perSlotLevel, Math.max(0, slot - ring.baseLevel)) : ring.dice;
      const save = rollEnemySave(campaign.id, live, ring.save, dc, {
        magical: true,
        record: { save: saveSaid("against", aura.name) },
      });
      // Each creature's damage is its own roll, and its own card.
      const rolled = wordedCard(campaign, null, caster.id, "damage", castParts(aura.name, foeTarget(live)), dice, sheetAttacker(caster)).total;
      const amount = save.success ? (ring.halfOnSave ? Math.floor(rolled / 2) : 0) : rolled;
      lines.push(
        `${live.displayName} starts its turn in ${caster.name}'s ${aura.name}: ${ring.save.toUpperCase()} save ${save.success ? "made" : "failed"} (DC ${dc}).`,
      );
      if (amount > 0) {
        lines.push(withActor({ kind: "sheet", ref: caster.id }, () => hurtEnemy(campaign, encounter, live, amount, ring.type, aura.name)));
        lines.push(...runningSpellKill(campaign, encounter, live, caster.id, { spell: aura.name, slotLevel: slot }));
      }
    }
  }
}

// The same ring around a character of the other side (a companion turned on
// the party starting its turn beside the party's cleric): the character's
// own save, and the damage through the character's damage path.
function characterAuraHits(campaign: Campaign, encounter: Encounter, target: CharacterSheet, lines: string[]) {
  for (const caster of auraCasters(campaign, encounter, sideOf(encounter, "sheet", target.id, target))) {
    const meta = caster.conditionMeta as ConditionMetaMap;
    for (const condition of caster.conditions) {
      const spell = meta[condition]?.spell ?? (condition.toLowerCase() === "spirit guardians" ? "Spirit Guardians" : null);
      const aura = spell ? spellMechanicsFor({ spell, userIds: sheetSpellAuthors(caster) }) : null;
      const apart = aura?.mech.aura ? tilesBetween(encounter.id, caster.id, target.id) : null;
      if (!aura?.mech.aura || apart === null || apart > Math.floor(aura.mech.aura.radiusFeet / FEET_PER_TILE)) {
        continue;
      }
      const live = getSheetById(target.id);
      if (!live || live.currentHp <= 0 || live.deathSaves?.dead) {
        return;
      }
      const ring = aura.mech.aura;
      const dc = spellSaveDcFor(caster, aura.name) ?? 13;
      const slot = meta[condition]?.slotLevel ?? ring.baseLevel;
      const dice = ring.perSlotLevel ? addDice(ring.dice, ring.perSlotLevel, Math.max(0, slot - ring.baseLevel)) : ring.dice;
      const turn = openStandInTurn(campaign.id);
      try {
        const save = rollCharacterSave(campaign, turn, live, ring.save, dc, saveSaid("against", aura.name), { magical: true });
        const rolled = wordedCard(campaign, turn, live.id, "damage", castParts(aura.name, sheetTarget(live)), dice, sheetAttacker(caster)).total;
        const amount = save.success ? (ring.halfOnSave ? Math.floor(rolled / 2) : 0) : rolled;
        lines.push(`${live.name} starts their turn in ${caster.name}'s ${aura.name}: ${ring.save.toUpperCase()} save ${save.success ? "made" : "failed"} (DC ${dc}).`);
        if (amount > 0) {
          applyPcDamage(campaign, turn.id, live, { amount, type: ring.type, magical: true, spell: true, reason: aura.name });
        }
      } finally {
        closeStandInTurn(turn);
      }
    }
  }
}

// The spells holding a creature that hurt it as its turn starts (Black
// Tentacles' crushing grip): each casting once, read from every instance of
// every condition (condition-logic.ts), cast by a character or a creature.
type TurnStartHold = {
  tag: string;
  // The conditions the casting keeps on the creature (restrained).
  held: string[];
  spell: string;
  save: SaveAbilityId | undefined;
  noSave: boolean;
  dice: string;
  type: string;
  dc: number;
  attacker: RollAttacker;
  casterSheetId: string | null;
};

function turnStartHolds(campaign: Campaign, conditions: string[], meta: ConditionMetaMap): TurnStartHold[] {
  const holds: TurnStartHold[] = [];
  const seen = new Set<string>();
  for (const condition of conditions) {
    for (const entry of instancesOf(meta[condition])) {
      if (!entry.spell || !entry.source) {
        continue;
      }
      const tag = `${textKey(entry.spell)}|${entry.source}`;
      if (seen.has(tag)) {
        holds.find((hold) => hold.tag === tag)?.held.push(condition);
        continue;
      }
      seen.add(tag);
      const resolved = spellMechanicsFor({ spell: entry.spell, userIds: spellAuthorsFor(campaign) });
      const hurt = resolved?.mech.condition?.turnStart;
      const casterSheet = getSheetById(entry.source);
      const casterEnemy = casterSheet ? null : getEnemy(entry.source);
      if (!resolved || !hurt || (!casterSheet && !casterEnemy) || (!hurt.noSave && !resolved.mech.save)) {
        continue;
      }
      const slot = entry.slotLevel ?? hurt.baseLevel;
      holds.push({
        tag,
        held: [condition],
        spell: resolved.name,
        save: resolved.mech.save,
        noSave: Boolean(hurt.noSave),
        dice: hurt.perSlotLevel ? addDice(hurt.dice, hurt.perSlotLevel, Math.max(0, slot - hurt.baseLevel)) : hurt.dice,
        type: hurt.type,
        dc: casterSheet ? (spellSaveDcFor(casterSheet, resolved.name) ?? 13) : (casterEnemy?.stats.spellcasting?.dc ?? 13),
        attacker: casterSheet ? sheetAttacker(casterSheet) : { kind: "enemy", id: casterEnemy!.id, name: casterEnemy!.displayName },
        casterSheetId: casterSheet?.id ?? null,
      });
    }
  }
  return holds;
}

// The conditions one casting holds on a creature, taken off (a save ended it).
function withoutHold(conditions: string[], meta: ConditionMetaMap, tag: string) {
  let next = { conditions, meta };
  for (const name of conditions) {
    const result = removeConditionInstances(next.conditions, next.meta, name, (entry) => Boolean(entry.spell) && `${textKey(entry.spell ?? "")}|${entry.source ?? ""}` === tag);
    next = { conditions: result.conditions, meta: result.meta };
  }
  return next;
}

// Phantasmal Killer and its kind: damage at the start of the target's turn
// unless it saves, a save ending the spell for it. Black Tentacles crushes
// what it holds, no save to escape the damage.
function turnStartDamage(campaign: Campaign, encounter: Encounter, enemy: EncounterEnemy, lines: string[]) {
  for (const hold of turnStartHolds(campaign, enemy.conditions, enemy.conditionMeta as ConditionMetaMap)) {
    const live = getEnemy(enemy.id);
    if (!live || live.status !== "alive") {
      return;
    }
    if (!hold.noSave && hold.save) {
      const save = rollEnemySave(campaign.id, live, hold.save, hold.dc, {
        magical: true,
        against: hold.held,
        record: { save: saveSaid("against", hold.spell) },
      });
      if (save.success) {
        const cleared = withoutHold(live.conditions, live.conditionMeta as ConditionMetaMap, hold.tag);
        patchEnemyConditions(live.id, cleared.conditions, cleared.meta);
        lines.push(`${live.displayName} masters its terror: ${hold.spell} ends for it (${hold.save.toUpperCase()} save vs DC ${hold.dc}).`);
        continue;
      }
    }
    const rolled = wordedCard(campaign, null, hold.casterSheetId, "damage", castParts(hold.spell, foeTarget(live)), hold.dice, hold.attacker).total;
    lines.push(withActor(hold.casterSheetId ? { kind: "sheet", ref: hold.casterSheetId } : null, () => hurtEnemy(campaign, encounter, live, rolled, hold.type, hold.spell)));
    lines.push(...runningSpellKill(campaign, encounter, live, hold.casterSheetId, { spell: hold.spell }));
  }
}

// The same at the start of a character's turn, whoever cast it: a monster's
// Black Tentacles crushes the character it holds as it crushes a monster.
function characterTurnStartDamage(campaign: Campaign, sheet: CharacterSheet, lines: string[]) {
  const holds = turnStartHolds(campaign, sheet.conditions, sheet.conditionMeta as ConditionMetaMap);
  if (!holds.length) {
    return;
  }
  const turn = openStandInTurn(campaign.id);
  try {
    for (const hold of holds) {
      const live = getSheetById(sheet.id);
      if (!live || live.deathSaves?.dead) {
        return;
      }
      if (!hold.noSave && hold.save) {
        const save = rollCharacterSave(campaign, turn, live, hold.save, hold.dc, saveSaid("against", hold.spell), { magical: true });
        if (save.success) {
          const cleared = withoutHold(live.conditions, live.conditionMeta as ConditionMetaMap, hold.tag);
          patchSheetAudited(campaign.id, live.id, { conditions: cleared.conditions, conditionMeta: cleared.meta }, {
            kind: "clear_condition",
            reason: `a save broke the hold as their turn started`,
            delta: { condition: hold.spell },
          });
          lines.push(`${live.name} breaks ${hold.spell}'s hold (${hold.save.toUpperCase()} save vs DC ${hold.dc}).`);
          continue;
        }
      }
      const amount = wordedCard(campaign, turn, live.id, "damage", castParts(hold.spell, sheetTarget(live)), hold.dice, hold.attacker).total;
      applyPcDamage(campaign, turn.id, live, { amount, type: hold.type, magical: true, spell: true, reason: hold.spell });
      lines.push(`${live.name} takes ${amount} ${hold.type} damage from ${hold.spell}.`);
    }
  } finally {
    closeStandInTurn(turn);
  }
}

// Heroism: the caster's spellcasting modifier in temporary hit points, which
// do not stack; the higher value stands.
function heroism(campaign: Campaign, sheet: CharacterSheet) {
  const meta = sheet.conditionMeta as ConditionMetaMap;
  let best = 0;
  let owner: { name: string; spell: string; source: string } | null = null;
  for (const condition of sheet.conditions) {
    const entry = meta[condition];
    const resolved = entry?.spell ? spellMechanicsFor({ spell: entry.spell, userIds: spellAuthorsFor(campaign) }) : null;
    if (!resolved?.mech.buff?.tempHpEachTurn || !entry?.source || !entry.spell) {
      continue;
    }
    const caster = getSheetById(entry.source);
    const ability = caster?.spellcasting?.ability;
    // From a Ring of Spell Storing, the original caster's modifier (SRD 5.1:
    // "the spellcasting ability of the original caster"): read off the
    // wearer's own sheet, a fighter casting a cleric's Heroism gave none.
    const fromItem = caster ? runningItemSpell(caster, entry.spell)?.abilityMod : undefined;
    const each = fromItem ?? (caster && ability ? computeSheetDerived(caster).abilityMods[ability] : 0);
    if (each > best) {
      best = each;
      owner = { name: condition, spell: entry.spell, source: entry.source };
    }
  }
  if (best > sheet.tempHp && owner) {
    // Audited, as the pointer's every sheet write is: reverting the turn that
    // moved it takes the pool back (issue #622).
    patchSheetAudited(campaign.id, sheet.id, { tempHp: best }, { kind: "grant_temp_hp", reason: `${owner.spell}, as their turn starts`, delta: { tempHp: best } });
    // Heroism's pool goes when Heroism does (SRD 5.1; sheets.ts).
    const granted = getSheetById(sheet.id);
    if (granted) {
      patchSheetAudited(campaign.id, sheet.id, { conditionMeta: withTempHpClaim(granted.conditionMeta as ConditionMetaMap, owner.name, owner, best) }, {
        kind: "condition_clock",
        reason: `${owner.spell} holds the temporary hit points it gave`,
        delta: { ended: [], added: [] },
      });
    }
  }
}

// Confusion: at the start of its turn the creature rolls a d10. 1: it moves
// at random and takes no action; 2 to 6: it neither moves nor acts; 7 or 8:
// it spends its action attacking a creature in reach at random, which the
// engine picks with its own die (src/lib/dm/confusion.ts); 9 or 10: it acts
// as it chooses. What it may not do is laid down until its turn ends. A
// character rolls the same (its die shown to the table).
function confusionRoll(campaign: Campaign, encounter: Encounter, who: { kind: "sheet" | "enemy"; id: string; name: string }, lines: string[]) {
  const holder = who.kind === "enemy" ? getEnemy(who.id) : getSheetById(who.id);
  const meta = (holder?.conditionMeta ?? {}) as ConditionMetaMap;
  const entry = meta.confused;
  if (!holder || !holder.conditions.includes("confused") || !entry) {
    return;
  }
  // The creature's own roll: the DM sees an enemy's die, the table a
  // character's; everyone sees what it does.
  const roll = who.kind === "enemy"
    ? wordedDmRoll(campaign.id, null, "custom", ownDieParts(spellUsed("Confusion"), hitterTarget(who)), "1d10").total
    : wordedCard(campaign, null, who.id, "custom", ownDieParts(spellUsed("Confusion"), hitterTarget(who)), "1d10", null).total;
  const lost = roll === 1 ? "wandering" : roll <= 6 ? "halted" : null;
  if (lost && !holder.conditions.includes(lost)) {
    // Until the end of this turn, which has begun (src/lib/dm/turn-end.ts reads
    // the mark): without `turnBegun` it waited for the next one and took that too.
    const next: ConditionMetaMap = { ...meta, [lost]: { spell: entry.spell, source: entry.source, untilTurnEndOf: who.id, turnBegun: true } };
    if (who.kind === "enemy") {
      patchEnemyConditions(who.id, [...holder.conditions, lost], next);
    } else {
      patchSheetAudited(campaign.id, who.id, { conditions: [...holder.conditions, lost], conditionMeta: next }, {
        kind: "set_condition",
        reason: "Confusion, as their turn starts",
        delta: { condition: lost },
      });
    }
  }
  lines.push(
    roll === 7 || roll === 8
      ? `${who.name} is confused and rolls ${roll} on the d10. ${lashOut(campaign, encounter, who.kind, who.id, who.name)}`
      : `${who.name} is confused and rolls ${roll} on the d10: ${
          roll === 1 ? "it moves in a random direction and takes no action" : roll <= 6 ? "it does not move and takes no action" : "it acts as it chooses"
        }.`,
  );
}

// Bestow Curse's will curse: a WIS save against the caster's DC at the start
// of each of its turns; on a failure it wastes its action until the turn ends.
function curseOfWill(campaign: Campaign, enemy: EncounterEnemy, lines: string[]) {
  const meta = enemy.conditionMeta as ConditionMetaMap;
  const entry = meta["cursed (will)"];
  const caster = entry?.source ? (getSheetById(entry.source) ?? getEnemy(entry.source)) : null;
  if (!enemy.conditions.includes("cursed (will)") || !caster) {
    return;
  }
  const dc = curseDc(caster);
  const save = rollEnemySave(campaign.id, enemy, "wis", dc, { magical: true, record: { save: saveSaid("against", "Bestow Curse") } });
  if (save.success || enemy.conditions.includes("dazed")) {
    return;
  }
  patchEnemyConditions(enemy.id, [...enemy.conditions, "dazed"], {
    ...meta,
    dazed: { spell: entry?.spell ?? "Bestow Curse", source: caster.id, untilTurnEndOf: enemy.id, turnBegun: true },
  });
  lines.push(`${enemy.displayName} fails its WIS save against Bestow Curse and wastes its action.`);
}

// The DC the curse's saves are made against: a character's for the spell, or
// the one a creature's own spellcasting prints.
function curseDc(caster: CharacterSheet | EncounterEnemy): number {
  return ("stats" in caster ? caster.stats.spellcasting?.dc : spellSaveDcFor(caster, "Bestow Curse")) ?? 13;
}

// The same curse on a character, whoever laid it: their own save as their turn
// starts, and the action of the turn that has begun lost on a failure.
function characterCurseOfWill(campaign: Campaign, sheet: CharacterSheet, lines: string[]) {
  const entry = (sheet.conditionMeta as ConditionMetaMap)["cursed (will)"];
  const caster = entry?.source ? (getSheetById(entry.source) ?? getEnemy(entry.source)) : null;
  if (!sheet.conditions.includes("cursed (will)") || !caster || sheet.currentHp <= 0) {
    return;
  }
  const turn = openStandInTurn(campaign.id);
  try {
    const save = rollCharacterSave(campaign, turn, sheet, "wis", curseDc(caster), saveSaid("against", "Bestow Curse"), { magical: true }, "stats" in caster ? caster : null);
    const live = getSheetById(sheet.id) ?? sheet;
    if (save.success || live.conditions.includes("dazed")) {
      return;
    }
    const dazed = { spell: entry?.spell ?? "Bestow Curse", source: caster.id, untilTurnEndOf: sheet.id, turnBegun: true };
    patchSheetAudited(campaign.id, sheet.id, { conditions: [...live.conditions, "dazed"], conditionMeta: { ...(live.conditionMeta as ConditionMetaMap), dazed } }, {
      kind: "set_condition",
      reason: "Bestow Curse, as their turn starts",
      delta: { condition: "dazed" },
    });
    lines.push(`${sheet.name} fails their WIS save against Bestow Curse and wastes their action.`);
  } finally {
    closeStandInTurn(turn);
  }
}

// Regenerate: 1 hit point at the start of each of the target's turns while
// the spell lasts, and only while they are up (a dying creature is healed by
// the heal tool, which also wakes it).
// Regenerate's hit point at the start of each of the target's turns: a
// creature at 0 still living gets it, and with it is no longer dying (the
// heal tool's settlement, death.ts healDeathHook); the dead and a creature
// that cannot regain hit points get nothing.
function regenerate(campaign: Campaign, sheet: CharacterSheet) {
  const entry = (sheet.conditionMeta as ConditionMetaMap).regenerating;
  if (!sheet.conditions.includes("regenerating") || !entry?.spell || sheet.deathSaves?.dead || regainBlockedBy(sheet)) {
    return;
  }
  const each = spellMechanicsFor({ spell: entry.spell, userIds: spellAuthorsFor(campaign) })?.mech.regainEachTurn ?? 0;
  const currentHp = Math.min(effectiveMaxHp(sheet), Math.max(0, sheet.currentHp) + each);
  if (currentHp > sheet.currentHp) {
    patchSheetAudited(campaign.id, sheet.id, { currentHp }, {
      kind: "heal",
      reason: `${entry.spell}, as their turn starts`,
      delta: { amount: currentHp - sheet.currentHp, newHp: currentHp },
    });
    healDeathHook(campaign, null, sheet);
    const now = getSheetById(sheet.id);
    if (now) {
      publishPersisted(campaign.id, "sheet_updated", { sheet: now });
    }
  }
}

export function spellTurnStart(campaign: Campaign, encounter: Encounter, combatantIds: string[]): string[] {
  const lines: string[] = [];
  const enemies = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  for (const id of combatantIds) {
    const enemy = enemies.get(id);
    if (enemy) {
      if (enemy.status !== "alive") {
        continue;
      }
      auraHits(campaign, encounter, enemy, lines);
      const live = getEnemy(enemy.id);
      if (live?.status === "alive") {
        turnStartDamage(campaign, encounter, live, lines);
      }
      const after = getEnemy(enemy.id);
      if (after?.status === "alive") {
        confusionRoll(campaign, encounter, { kind: "enemy", id: after.id, name: after.displayName }, lines);
      }
      const cursed = getEnemy(enemy.id);
      if (cursed?.status === "alive") {
        curseOfWill(campaign, cursed, lines);
      }
      continue;
    }
    const sheet = getSheetById(id);
    if (sheet && !sheet.deathSaves?.dead) {
      characterAuraHits(campaign, encounter, sheet, lines);
      const standing = getSheetById(id);
      if (standing && standing.currentHp > 0) {
        confusionRoll(campaign, encounter, { kind: "sheet", id, name: standing.name }, lines);
      }
      characterCurseOfWill(campaign, getSheetById(id) ?? sheet, lines);
      heroism(campaign, getSheetById(id) ?? sheet);
      characterTurnStartDamage(campaign, getSheetById(id) ?? sheet, lines);
      regenerate(campaign, getSheetById(id) ?? sheet);
    }
  }
  return lines;
}
