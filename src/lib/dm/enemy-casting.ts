import type { Campaign } from "@/lib/db/campaigns";
import { heldBySlow, slowHoldsEnemyCast } from "@/lib/dm/slow-cast";
import { getActiveEncounter, getEnemy, saveEncounter, setEnemyConcentration, turnKey, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { clearSpellConditionsByName } from "@/lib/dm/concentration";
import type { EnemyAttack, SaveAbility } from "@/lib/bestiary/statblock";
import { splitDamageExpression } from "@/lib/dm/aoe-parts";
import type { SpellCondition, SpellMech } from "@/lib/srd/spell-mech-types";
import type { SaveEffect, TurnTie } from "@/lib/dm/save-effect";
import { spellDamageFor, spellFactsFor, spellMechanicsFor } from "@/lib/content";
import { castShares } from "@/lib/srd/spell-mechanics";
import { givenAway } from "@/lib/dm/enemy-given-away";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { getSheetById } from "@/lib/db/sheets";
import { stormOverhead } from "@/lib/dm/cast-storm";
import { sheetDiceTarget } from "@/lib/dm/summon-rules";
import { type DiceTarget } from "@/lib/srd/target-dice-logic";
import { canEnemyAct, markEnemyBonus } from "@/lib/dm/can-act";
import { spendEnemyAction } from "@/lib/dm/enemy-approach";
import { enemyTurnEntry, recordEnemyTurn, routineUseLeft } from "@/lib/dm/enemy-turn-logic";
import { castingHold } from "@/lib/dm/spell-planes";
import { heldTurnRefusal } from "@/lib/dm/flee-logic";
import { brokenRefusal } from "@/lib/dm/morale";
import type { DmTurn } from "@/lib/db/dm-turns";
import { antimagicProblem } from "@/lib/dm/zone-rules";
import { resolveEnemyRef, unknownEnemyRef } from "@/lib/dm/enemy-damage";
import { charmedBy } from "@/lib/dm/enemy-profile";
import {
  abilityKey,
  abilityNames,
  abilityRefusal,
  findMonsterAbility,
  findMonsterSpell,
  multiattackAbilities,
  slotFor,
  spellUsesLeft,
  spendAbility,
  spendSlot,
  spendSpellUse,
  type AbilityLedger,
} from "@/lib/dm/monster-abilities";
import { selfSpellRefusal } from "@/lib/dm/self-spell";
import { toolError, type ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { conditionCantripsOnly } from "@/lib/srd/condition-effect-queries";
import type { Strain } from "@/lib/dm/save-strain";
import { spellNamesOf } from "@/lib/srd/spell-facts";
import { spellWasStolen } from "@/lib/srd/stolen-spells";

// An enemy's special action or spell aimed at the party (cast_at_player and
// aoe_damage with casterEnemyId): it is the creature's action for the round
// (or the legendary action bought for it), its numbers are the block's, its
// recharge, daily uses and spell slots are spent, and it is refused for a
// creature that cannot act, a spell the block does not list, a slot it no
// longer has, and a target that charmed it. The caller rolls and applies;
// this decides what may be rolled.

export type EnemyUse = {
  enemy: EncounterEnemy;
  // What was used, for the result and the dice cards.
  name: string;
  save?: SaveAbility;
  dc?: number;
  damage?: string;
  damageType?: string;
  // The second type of a spell that deals two at once (a mage's Ice Storm):
  // the last dice of `damage` deal it.
  secondType?: string;
  halfOnSave?: boolean;
  condition?: string;
  rounds?: number;
  // The turn the condition lasts until, the target's or the creature's own
  // (save-effect.ts SaveEffect.until).
  until?: TurnTie;
  // The condition ends on a save at the end of each of the holder's turns.
  saveEnds?: boolean;
  // The block gives it no count and no save: a long rest or a cure ends it.
  untilLongRest?: boolean;
  lasting?: boolean;
  // More conditions the same failure lays, a condition that ends when the
  // creature takes damage, and one a failure by a margin adds
  // (src/lib/dm/save-effect.ts).
  also?: string[];
  endsOnDamage?: boolean;
  failBy?: { margin: number; condition: string };
  // Fatigue, strife or rattled, laid when the table plays the Level Up add-on.
  strain?: Strain[];
  // The second save the same use forces, by the ability it is read as
  // (src/lib/dm/ability-entries.ts): the result names it for the DM.
  followUp?: string;
  // A spell or a magical ability, which Magic Resistance answers.
  magical: boolean;
  // A creature that made the save is immune to this use for a while, by
  // the block (save-effect.ts immuneAfter): save-immunity.ts holds it.
  immuneAfter?: SaveEffect["immuneAfter"];
  // The numbers are the block's (or the spell's): the caller's are ignored.
  // False only for a creature whose block lists nothing to match (a
  // synthesized enemy), which keeps the caller's numbers.
  fromBlock: boolean;
  // A concentration spell the enemy now holds.
  spell?: string;
  // The spell's own condition rules, so what it lays on a character records
  // the spell and its caster and ends with the enemy's concentration.
  spellCondition?: SpellCondition;
  slotLevel?: number;
  // The effect of a spell it already holds, coming again: no new casting.
  repeats?: boolean;
  // Sleep's and Color Spray's pool of hit points, rolled instead of a save
  // (src/lib/dm/enemy-spell-pool.ts), and the spell's own level it scales from.
  hitPointPool?: NonNullable<SpellMech["hitPointPool"]>;
  spellLevel?: number;
  // How many attack rolls one casting makes (Scorching Ray's three, one more
  // a slot level above 2nd; Eldritch Blast's beams by the caster's level).
  attacks?: number;
  // The numbers the caller sent that the block overrode.
  corrections: string[];
  // Spends the action (or the legendary purchase), the recharge, the use
  // or the slot. Called once the effect resolves. What it answers, when it
  // answers, is the whole result: Slow holds the spell back until the
  // creature's next turn (slow-cast.ts), and nothing of it resolves now.
  commit: () => ReturnType<typeof slowHoldsEnemyCast>;
};

function ledgerOf(encounter: Encounter, enemyId: string): AbilityLedger | undefined {
  return encounter.legendary.abilities?.[enemyId];
}

// What a legendary action bought and has not yet spent (legendary-tools.ts):
// an ability by its key, or "cantrip".
export function boughtByLegendary(encounter: Encounter, enemyId: string): string[] {
  return ledgerOf(encounter, enemyId)?.bought ?? [];
}

type Input = {
  casterEnemyId: string;
  enemyAbility?: string;
  spell?: string;
  source?: string;
  targetIds: string[];
  // It is aimed at a creature `targetIds` does not name: a pet, another foe.
  atOthers?: boolean;
  // What the caller sent, compared with the block for the corrections line.
  sent: { save?: string; dc?: number; damage?: string };
  // The turn the call is made in, for a rule the engine holds only the AI to
  // (morale.ts brokenRefusal); a caller with none is held to no such rule.
  turn?: Pick<DmTurn, "actor">;
  // Cast with an attack roll: enemy_attack says what the attack gives away,
  // once it has rolled from where the caster hid.
  byAttack?: boolean;
};

// The creature a one-target spell's dice are rolled at. One roll serves every
// target of a use, so the least hurt of several stands for them: they count
// as wounded only when each is. Dice against one kind of creature need one
// target.
function diceTargetOf(targetIds: string[]): DiceTarget | null {
  const targets = targetIds.map((id): DiceTarget | null => {
    const sheet = getSheetById(id);
    if (sheet) {
      return sheetDiceTarget(sheet);
    }
    return getEnemy(id);
  });
  if (targets.length === 1) {
    return targets[0];
  }
  const share = (target: DiceTarget) => target.currentHp / Math.max(1, target.maxHp);
  const known = targets.filter((target): target is DiceTarget => target !== null);
  if (!known.length || known.length < targets.length) {
    return null;
  }
  const { currentHp, maxHp } = known.reduce((best, target) => (share(target) > share(best) ? target : best));
  return { currentHp, maxHp };
}

function describe(enemy: EncounterEnemy): string {
  const names = abilityNames(enemy.stats);
  const spells = enemy.stats.spells ?? [];
  const parts = [
    ...(names.length ? [`abilities: ${names.join(", ")}`] : []),
    ...(spells.length ? [`spells: ${spells.join(", ")}`] : []),
  ];
  return parts.length ? ` Its block lists ${parts.join("; ")}.` : "";
}

export function prepareEnemyUse(campaign: Campaign, input: Input): EnemyUse | ToolError {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return { error: "No active encounter; casterEnemyId names an enemy in a fight.", retry: true };
  }
  const enemy = resolveEnemyRef(encounter.id, input.casterEnemyId);
  if (!enemy) {
    return unknownEnemyRef(encounter.id, "casterEnemyId", input.casterEnemyId);
  }
  for (const targetId of input.targetIds) {
    if (charmedBy(enemy.conditions, enemy.conditionMeta, targetId)) {
      return { error: `${enemy.displayName} is charmed by that character and cannot target them with a harmful ability. It may target someone else.`, retry: true };
    }
  }
  const bought = boughtByLegendary(encounter, enemy.id);
  let legendary: string | null = null;
  let partOf = false;
  // An ability printed among the Bonus Actions is the creature's bonus action.
  let bonus = false;
  // An ability its Multiattack folds in (a dragon's Frightful Presence): its
  // key, so the routine's attacks and this use are one action
  // (monster-abilities.ts multiattackAbilities).
  let routineKey: string | null = null;
  const use: Omit<EnemyUse, "commit"> = { enemy, name: "", magical: false, fromBlock: false, corrections: [] };
  let slowed: Parameters<typeof slowHoldsEnemyCast>[2] | null = null;
  let spend: (ledger: AbilityLedger | undefined) => AbilityLedger | undefined = (ledger) => ledger;

  const spellName = (input.spell ?? "").trim();
  const abilityName = (input.enemyAbility ?? "").trim() || (!spellName ? (input.source ?? "").trim() : "");
  const hasBlock = abilityNames(enemy.stats).length > 0 || Boolean(enemy.stats.spells?.length) || Boolean(enemy.stats.spellcasting);

  if (spellName) {
    const casting = enemy.stats.spellcasting;
    const names = spellNamesOf(spellName);
    const listed = findMonsterSpell(casting, names);
    const known = listed ?? (enemy.stats.spells ?? []).find((name) => names.some((other) => textKey(name) === textKey(other)));
    if (!known) {
      return {
        error: `${enemy.displayName} cannot cast ${spellName}: it is not on its stat block.${describe(enemy)} Use one of those, or its attacks.`,
        retry: true,
      };
    }
    const authors = spellAuthorsFor(campaign);
    // Misty Step or Shield at a hero: the caller's own save and damage went
    // through under the spell's name (self-spell.ts).
    const alone = input.targetIds.length || input.atOthers ? selfSpellRefusal(enemy.displayName, spellName, authors, "it may cast another spell or take another action.") : null;
    if (alone) {
      return alone;
    }
    const resolved = spellMechanicsFor({ spell: spellName, userIds: authors });
    const facts = spellFactsFor(spellName, authors);
    const level = listed?.level ?? resolved?.spellLevel ?? facts?.level ?? 0;
    const strained = level > 0 ? conditionCantripsOnly(enemy.conditions) : null;
    if (strained) {
      return { error: `${enemy.displayName} is at ${strained} and can cast nothing but cantrips. It can cast one, use an ability, or attack.`, retry: true };
    }
    use.name = resolved?.name ?? facts?.name ?? spellName;
    use.magical = true;
    if (resolved?.concentration) {
      use.spell = use.name;
    }
    // A legendary action that buys a cantrip, or a spell "using a spell
    // slot as normal" (a sphinx's Cast a Spell): the slot is spent below as
    // for any casting, and the creature's own action is not.
    if (level === 0 && bought.includes("cantrip")) {
      legendary = "cantrip";
    } else if (bought.includes("spell")) {
      legendary = "spell";
    }
    const ledger = ledgerOf(encounter, enemy.id);
    let slot: number | null = null;
    // A casting Slow held back on its last turn, completed by this one: the
    // use or the slot is already spent.
    const held = heldBySlow(enemy, use.name);
    // Eyebite turned on another creature "on each of your turns until the
    // spell ends" (SRD 5.1): its action, and no new casting, so no use is
    // spent and what the casting holds stays held.
    use.repeats = Boolean(resolved?.mech.sparesSaved) && textKey(enemy.concentration ?? "") === textKey(use.name);
    // Stolen by Spell Thief: a new casting of it is refused for 8 hours; one
    // already holding goes on.
    if (!use.repeats && spellWasStolen(enemy.conditions, [...names, use.name])) {
      return { error: `${use.name} was stolen from ${enemy.displayName} (Spell Thief), and it cannot cast it until the 8 hours are up. It can cast another spell, use an ability, or attack. Nothing was spent.`, retry: true };
    }
    slowed = use.repeats ? null : { spell: use.name, slotLevel: null, action: facts?.castingTime === "action", completes: Boolean(held) };
    if (use.repeats) {
      slot = null;
    } else if (held) {
      slot = held.slotLevel;
    } else if (listed && listed.perDay) {
      if (spellUsesLeft(ledger, listed) <= 0) {
        return { error: `${enemy.displayName} has cast ${use.name} as many times as it can today.${describe(enemy)}`, retry: true };
      }
      spend = (next) => spendSpellUse(next, use.name);
    } else if (level > 0 && listed && listed.level !== null && casting && Object.keys(casting.slots).length) {
      slot = slotFor(casting, ledger, level);
      if (slot === null) {
        return { error: `${enemy.displayName} has no spell slot of level ${level} or higher left for ${use.name}. It can cast a lower-level spell, a cantrip, or attack.`, retry: true };
      }
      const chosen = slot;
      spend = (next) => spendSlot(next, chosen);
    }
    if (slowed) {
      slowed.slotLevel = slot;
    }
    const mech = resolved?.mech;
    use.fromBlock = Boolean(mech);
    if (mech?.save) {
      use.save = mech.save as SaveAbility;
    }
    if (mech) {
      use.halfOnSave = Boolean(mech.halfOnSave);
    }
    if (mech?.damageType) {
      use.damageType = mech.damageType;
    }
    if (mech?.secondType) {
      use.secondType = mech.secondType;
    }
    if (mech?.hitPointPool) {
      use.hitPointPool = mech.hitPointPool;
      use.spellLevel = level || 1;
      use.slotLevel = slot ?? (level || undefined);
    }
    if (mech?.condition) {
      use.spellCondition = mech.condition;
      use.slotLevel = slot ?? (level || undefined);
      use.condition = mech.condition.name;
      use.rounds = mech.condition.saveEnds ? undefined : mech.condition.rounds;
      use.saveEnds = Boolean(mech.condition.saveEnds);
    }
    const dice = spellDamageFor({
      spell: spellName,
      userIds: authors,
      casterLevel: casting?.casterLevel ?? Math.max(1, Math.ceil(enemy.cr)),
      ...(slot ? { slotLevel: slot } : {}),
      // A lich's Toll the Dead at a wounded hero rolls d12s (issue 1539).
      target: diceTargetOf(input.targetIds),
      storm: stormOverhead(campaign.id),
    });
    if (dice) {
      use.damage = dice.dice;
      if (dice.secondType) {
        use.secondType = dice.secondType;
      }
    }
    if (mech?.attacks) {
      use.attacks = castShares(mech, { spellLevel: level, slotLevel: slot, casterLevel: casting?.casterLevel ?? Math.max(1, Math.ceil(enemy.cr)) });
    }
    if (casting?.dc) {
      use.dc = casting.dc;
    }
  } else if (abilityName) {
    const ability = findMonsterAbility(enemy.stats, abilityName);
    const now = { turn: turnKey(encounter), round: encounter.round };
    if (!ability) {
      if (hasBlock) {
        return { error: `${enemy.displayName} has no ability called ${abilityName}.${describe(enemy)}`, retry: true };
      }
      use.name = abilityName;
    } else {
      use.name = ability.name;
      const key = abilityKey(ability.name);
      // Bought by a legendary action: its own line (Wing Attack), or an
      // action of the block's the line uses (the kraken's Lightning Storm,
      // the mummy lord's Dreadful Glare), which then spends the legendary
      // action and not the creature's own.
      if (bought.includes(key)) {
        legendary = key;
      } else if (ability.legendaryCost) {
        return { error: `${ability.name} is one of ${enemy.displayName}'s legendary actions: spend it with legendary_action at the end of another creature's turn first.`, retry: true };
      }
      const refusal = abilityRefusal(enemy.displayName, ability, ledgerOf(encounter, enemy.id), now);
      if (refusal) {
        return refusal;
      }
      // A second save rides on the use it belongs to: no action of its own.
      if (ability.partOf) {
        partOf = true;
      } else if (ability.bonusAction) {
        bonus = true;
      } else if (!legendary && multiattackAbilities(enemy.stats).includes(key)) {
        routineKey = key;
      }
      spend = (next) => spendAbility(ability, next, now);
      const second = (enemy.stats.specials ?? []).find((entry) => entry.partOf && abilityKey(entry.partOf) === key);
      use.fromBlock = true;
      Object.assign(use, {
        ...(ability.save ? { save: ability.save } : {}),
        ...(ability.dc ? { dc: ability.dc } : {}),
        ...(ability.damage ? { damage: ability.damage } : {}),
        ...(ability.damageType ? { damageType: ability.damageType } : {}),
        ...(ability.halfOnSave !== undefined ? { halfOnSave: ability.halfOnSave } : { halfOnSave: false }),
        ...(ability.condition ? { condition: ability.condition } : {}),
        ...(ability.rounds ? { rounds: ability.rounds } : {}),
        ...(ability.until ? { until: ability.until } : {}),
        ...(ability.repeatSave ? { saveEnds: true } : {}),
        ...(ability.untilLongRest ? { untilLongRest: true } : {}),
        ...(ability.lasting ? { lasting: true } : {}),
        ...(ability.also?.length ? { also: ability.also } : {}),
        ...(ability.endsOnDamage ? { endsOnDamage: true } : {}),
        ...(ability.failBy ? { failBy: ability.failBy } : {}),
        ...(ability.strain ? { strain: ability.strain } : {}),
        ...(second ? { followUp: second.name } : {}),
        ...(ability.immuneAfter ? { immuneAfter: ability.immuneAfter } : {}),
        magical: Boolean(ability.magical),
      });
    }
  } else if (hasBlock) {
    return {
      error: `Name what ${enemy.displayName} uses: enemyAbility (a name from its block) or spell (one it knows).${describe(enemy)}`,
      retry: true,
    };
  }

  // The creature's action, or the legendary action that bought this; a
  // second save is part of the action already taken, so it is held only to
  // what stops any act (incapacitated, surprised).
  const allowed = canEnemyAct({ enemy, encounter, kind: legendary || partOf ? "legendary" : bonus ? "bonus" : "action" });
  // After its Multiattack's attacks, the ability the routine folds in is
  // still that action's, once.
  const routineFree = !allowed.ok && allowed.reason === "already_acted" && routineKey !== null && routineUseLeft(enemyTurnEntry(encounter, enemy.id), routineKey);
  if (!allowed.ok && !routineFree) {
    return toolError(allowed);
  }
  // Its own turn spent on Command's word or Fear's flight has no spell or
  // ability in it (flee-logic.ts, issue #621); a legendary action is another
  // creature's turn.
  const commanded = legendary || partOf ? null : heldTurnRefusal(enemy, "use");
  if (commanded) {
    return { error: commanded, refused: "rules" };
  }
  // Nor has the turn of a creature whose nerve broke (issue 1501, morale.ts).
  const nerve = legendary || partOf || !input.turn ? null : brokenRefusal(enemy, input.turn, "spell or ability");
  if (nerve) {
    return nerve;
  }
  // Feeblemind, Maze, Fear's flight stop a creature's spells (spell-planes.ts).
  const unable = input.spell ? (castingHold({ name: enemy.displayName, conditions: enemy.conditions }) ?? antimagicProblem(campaign.id, enemy.id, enemy.displayName)) : null;
  // The enemy is the DM's to play: what it cannot do is another action to
  // pick, not a refusal to narrate.
  if (unable) {
    return { error: unable.error, retry: true };
  }
  if (use.save && input.sent.save && use.save !== input.sent.save) {
    use.corrections.push(`${use.name} forces a ${use.save.toUpperCase()} save; the server rolled that one.`);
  }
  if (use.dc && input.sent.dc && use.dc !== input.sent.dc) {
    use.corrections.push(`${use.name} is DC ${use.dc} on ${enemy.displayName}'s block.`);
  }
  if (use.damage && input.sent.damage && use.damage !== input.sent.damage) {
    use.corrections.push(`${use.name} deals ${use.damage}, not ${input.sent.damage}.`);
  }
  return {
    ...use,
    commit: () => {
      const live = getActiveEncounter(campaign.id);
      if (!live) {
        return null;
      }
      const abilities = { ...(live.legendary.abilities ?? {}) };
      let ledger = spend(abilities[enemy.id]);
      if (legendary) {
        const rest = (ledger?.bought ?? []).filter((entry, index, list) => entry !== legendary || list.indexOf(entry) !== index);
        ledger = { ...(ledger ?? {}), bought: rest };
      } else if (bonus) {
        markEnemyBonus(live, enemy.id);
      } else if (!partOf) {
        if (!routineFree) {
          spendEnemyAction(live, enemy.id);
        }
        if (routineKey) {
          recordEnemyTurn(live, enemy.id, { routineUses: [...(enemyTurnEntry(live, enemy.id).routineUses ?? []), routineKey] });
        }
      }
      if (ledger) {
        abilities[enemy.id] = ledger;
      }
      live.legendary.abilities = abilities;
      saveEncounter(live);
      const waits = slowed ? slowHoldsEnemyCast(campaign, enemy.id, slowed) : null;
      if (waits) {
        return waits;
      }
      // A new casting of a concentration spell ends the one the creature
      // holds, an earlier casting of the same spell too (SRD 5.1,
      // Concentration), before this casting's own effects land: each commit
      // is one casting, and its targets all come after it. Ended afterwards,
      // and only for a different spell, a hag's second Hold Person kept the
      // first one's hero paralyzed beside the new one's.
      const held = use.spell && !use.repeats ? getEnemy(enemy.id)?.concentration : null;
      if (held) {
        setEnemyConcentration(enemy.id, null);
        clearSpellConditionsByName(campaign, held, undefined, enemy.id);
      }
      // The spoken spell or the breath is heard and seen (enemy-given-away.ts).
      // An effect it already holds coming again, or the second save of a use
      // already made, is no new act.
      if (!input.byAttack && !partOf && !use.repeats) {
        const verbal = !spellName || spellFactsFor(spellName, spellAuthorsFor(campaign))?.verbal !== false;
        const shown = givenAway(enemy.id, { did: `used ${use.name}`, loud: verbal, ends: Boolean(spellName) });
        if (shown) {
          use.corrections.push(shown);
        }
      }
      return null;
    },
  };
}

// A spell from its list cast with an attack roll (Ray of Frost, Fire Bolt,
// Guiding Bolt): what enemy_attack rolls it as, the spell attack bonus its
// spellcasting prints (or the DC's less 8, the same proficiency and
// modifier), the dice and type the spell deals at its caster level, and the
// use that pays for it as any casting is paid (its action, the legendary
// action that bought it, a slot). cast_at_player and aoe_damage roll saves
// only, so an attack spell had no way to be cast (issue 685 audit: a lich's
// legendary Cantrip).
export function enemySpellAttack(
  campaign: Campaign,
  enemy: EncounterEnemy,
  spell: string,
  targetId: string,
): { attack: EnemyAttack; use: EnemyUse } | ToolError {
  const authors = spellAuthorsFor(campaign);
  const mech = spellMechanicsFor({ spell, userIds: authors })?.mech;
  if (!mech?.attack) {
    return { error: `${spell} is not cast with an attack roll: cast it with cast_at_player or aoe_damage and spell. Nothing was spent.`, retry: true };
  }
  const use = prepareEnemyUse(campaign, { casterEnemyId: enemy.id, spell, targetIds: [targetId], sent: {}, byAttack: true });
  if ("error" in use) {
    return use;
  }
  const casting = enemy.stats.spellcasting;
  const toHit = casting?.attack ?? (casting?.dc ? casting.dc - 8 : null);
  if (toHit === null) {
    return { error: `${enemy.displayName}'s block prints no spell attack bonus for ${use.name}. Nothing was spent.`, retry: true };
  }
  const range = spellFactsFor(spell, authors)?.range;
  const feet = range?.kind === "feet" ? range.feet : 5;
  // A spell of two types: its last dice ride the hit under their own type,
  // as a block's "plus 2d6 fire" does (enemy-hit.ts), so each meets the
  // character's resistance on its own. The whole sum landed as the first.
  const [, secondDice] = use.damage ? (splitDamageExpression(use.damage, use.secondType) ?? []) : [];
  return {
    use,
    attack: {
      name: use.name,
      toHit,
      damage: use.damage ?? "0",
      type: use.damageType ?? "force",
      ...(secondDice && use.secondType ? { riders: [{ dice: secondDice, type: use.secondType }] } : {}),
      mode: mech.attack === "melee" ? "melee" : "ranged",
      ...(mech.attack === "melee" ? { reach: feet } : { range: { normal: feet, long: feet } }),
      spellAttack: true,
    },
  };
}
