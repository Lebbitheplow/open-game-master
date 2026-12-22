import { textKey } from "@/lib/language/text-logic";
import type { SpellMech } from "@/lib/srd/spell-mech-types";
import type { TriggerOn, TriggerSpec } from "@/lib/srd/trigger-table";
import type { SummonSpell } from "@/lib/srd/summon-spells";

// A workshop feature's actions (research report "Feature actions composed
// from engine primitives"): a feat's "Searing Lash", a species trait's breath,
// a subclass feature's healing word of its own, an option pool's strike, a
// magic item's blast. A homebrew feature could carry limited uses with one
// effect (workshop-uses.ts) and standing effects (workshop-effects.ts), and
// nothing else it did was more than words for the GM.
//
// An author composes an action from the pieces the engine already resolves
// for spells: how it is activated, what it costs, its range and target or
// area, and its resolutions in order (an attack or a saving throw, damage,
// healing, temporary hit points, a condition laid or ended, a push or a pull,
// a creature summoned). An action compiles to one spell mechanics block
// (spell-mech-types.ts), and the table plays it through the spell tools
// (cast_at_enemy, pc_attack, aoe_damage, heal, cast_buff) by its name, with
// the action's own numbers and cost in place of a spellcaster's
// (src/lib/dm/feature-action-cast.ts): one resolver, never a second.
//
// No scripting: every field is a pick among what the engine runs. Pure and
// client-safe: the editor, the Hand, the server and the tests read it alike.

export const ACTION_ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
export type ActionAbility = (typeof ACTION_ABILITIES)[number];
// "spell": the holder's own spellcasting numbers.
export type ActionNumberAbility = ActionAbility | "spell";

export const ACTION_ACTIVATIONS = ["action", "bonus", "reaction", "minute", "hour", "special"] as const;
export type ActionActivation = (typeof ACTION_ACTIVATIONS)[number];

export const ACTION_DAMAGE_TYPES = [
  "acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic",
  "piercing", "poison", "psychic", "radiant", "slashing", "thunder",
] as const;
export type ActionDamageType = (typeof ACTION_DAMAGE_TYPES)[number];

// The conditions a hit or a failed save lays on a creature, the ones the
// engine runs (the workshop uses' own list, src/lib/srd/workshop-uses.ts).
export const ACTION_FOE_CONDITIONS = ["blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "paralyzed", "poisoned", "prone", "restrained", "stunned"] as const;
// What an action gives its user or an ally, as cast_buff lays it: unseen
// (the attack rules read "invisible") or blessed (Bless's d4).
export const ACTION_ALLY_CONDITIONS = ["invisible", "blessed"] as const;
// What an action can end on its user or an ally (cure-spell.ts).
export const ACTION_ENDS = ["blinded", "charmed", "deafened", "frightened", "paralyzed", "poisoned", "restrained", "stunned", "exhaustion"] as const;

export const ACTION_SHAPES = ["sphere", "cube", "cone", "line", "cylinder"] as const;
export type ActionShape = (typeof ACTION_SHAPES)[number];

// The reactions' triggers, among those the engine already records and
// checks (trigger-table.ts TriggerOn): a picked id stands for its record.
export const ACTION_TRIGGERS = {
  damaged: { on: { kind: "damaged" }, aimsAt: true },
  missed: { on: { kind: "missed" }, aimsAt: true },
  missed_melee: { on: { kind: "missed", melee: true }, aimsAt: true },
  ally_hit: { on: { kind: "hit_seen", rangeFt: 30 }, aimsAt: true },
  own_hit: { on: { kind: "own_hit" }, aimsAt: true },
  foe_turn_end: { on: { kind: "turn_end", rangeFt: 5, enemy: true }, aimsAt: true },
  moved_near: { on: { kind: "moved_near", rangeFt: 5 }, aimsAt: true },
  cast_at_you: { on: { kind: "cast", atHolder: true }, aimsAt: true },
  save_forced: { on: { kind: "save_on_self" }, aimsAt: true },
  death_near: { on: { kind: "death", rangeFt: 30 }, aimsAt: false },
} as const satisfies Record<string, { on: TriggerOn; aimsAt: boolean }>;
export type ActionTrigger = keyof typeof ACTION_TRIGGERS;
export const ACTION_TRIGGER_IDS = Object.keys(ACTION_TRIGGERS) as ActionTrigger[];

// What a reaction answers, in the words the trigger table's `what` reads.
export const ACTION_TRIGGER_WHAT: Record<ActionTrigger, string> = {
  damaged: "damage a creature has just dealt them",
  missed: "an attack that has just missed them",
  missed_melee: "a melee attack that has just missed them",
  ally_hit: "a creature within 30 feet of them that has just been hit",
  own_hit: "a creature they have hit with an attack this turn",
  foe_turn_end: "an enemy ending its turn within 5 feet of them",
  moved_near: "a creature moving to within 5 feet of them",
  cast_at_you: "a spell a creature has just cast at them",
  save_forced: "a saving throw a creature has just forced on them",
  death_near: "a creature dying within 30 feet of them",
};

export type ActionCost =
  | { kind: "none" }
  // One of the feature's own limited uses (workshop-uses.ts); an item's charge.
  | { kind: "use" }
  // Points from a counter the sheet holds (ki, sorcery points, a workshop feature's uses).
  | { kind: "points"; resource: string; amount: number }
  // A spell slot of this level or higher.
  | { kind: "slot"; level: number };

export type ActionRange = { kind: "self" } | { kind: "touch" } | { kind: "feet"; feet: number };

export type ActionTarget =
  | { kind: "self" }
  // Creatures the user picks, up to `count`.
  | { kind: "creature"; count: number }
  // Everyone in an area: around the user (range self) or laid at a point.
  | { kind: "area"; shape: ActionShape; feet: number }
  // A point in range, for what is summoned there.
  | { kind: "point" };

export type ActionStep =
  // `wielded`: a weapon attack made with the weapon the user carries, at
  // its own roll and damage, the action's damage riding the hit (as
  // Booming Blade's does): an ordinary weapon attack in every rule, Sneak
  // Attack and Divine Smite included. Without it a weapon attack is a
  // natural one at the numbers below (a claw, a bite).
  | { kind: "attack"; reach: "melee" | "ranged"; style: "weapon" | "spell"; ability: ActionNumberAbility; proficient: boolean; wielded?: true }
  | { kind: "save"; ability: ActionAbility; dc: { from: ActionNumberAbility } | { fixed: number }; onSuccess: "half" | "none" }
  | { kind: "damage"; dice: string; type: ActionDamageType; addAbility?: ActionNumberAbility; perSlot?: string }
  | { kind: "heal"; dice: string; addAbility?: ActionNumberAbility; perSlot?: string }
  | { kind: "temp_hp"; dice: string }
  | { kind: "condition"; condition: string; rounds: number; saveEnds?: boolean }
  | { kind: "end_condition"; conditions: string[] }
  | { kind: "move"; direction: "push" | "pull"; feet: number }
  | { kind: "summon"; creature: string; count: number; rounds: number };
export type ActionStepKind = ActionStep["kind"];

export type FeatureAction = {
  name: string;
  activation: ActionActivation;
  // A reaction's trigger.
  trigger?: ActionTrigger;
  cost: ActionCost;
  range: ActionRange;
  target: ActionTarget;
  steps: ActionStep[];
};

export const ACTION_LIMITS = {
  perFeature: 6,
  steps: 6,
  name: 60,
  // A die is a d12 at most (a d20 rolls attacks, not damage), and the best
  // roll stays within the SRD's biggest blasts (Meteor Swarm's 40d6).
  dieMax: 12,
  bestMax: 240,
  rangeFeet: 600,
  areaFeet: 120,
  targets: 10,
  rounds: 14_400,
  moveFeet: 60,
  summonCount: 8,
  dcMax: 30,
  points: 20,
} as const;

// A minute in rounds, the default lifetime of what an action lays.
export const MINUTE_ROUNDS = 10;

// The checks a save runs (checkFeatureAction and the rest) live in
// src/lib/srd/feature-actions-check.ts: the table page plays actions with
// what follows here and never loads the checker or the dice grammar.

// ---- what the engine resolves ----

const stepOf = <K extends ActionStepKind>(action: FeatureAction, kind: K) => action.steps.find((step): step is Extract<ActionStep, { kind: K }> => step.kind === kind);

// The slot level an action is cast at (its cost's), 0 for one with no slot.
export const actionLevel = (action: FeatureAction): number => (action.cost.kind === "slot" ? action.cost.level : 0);

// The one spell block the action plays as.
export function actionMech(action: FeatureAction): SpellMech {
  const level = actionLevel(action);
  const attack = stepOf(action, "attack");
  const save = stepOf(action, "save");
  const damage = stepOf(action, "damage");
  const heal = stepOf(action, "heal");
  const temp = stepOf(action, "temp_hp");
  const condition = stepOf(action, "condition");
  const ends = stepOf(action, "end_condition");
  const move = stepOf(action, "move");
  const summon = stepOf(action, "summon");
  const shape = action.target.kind === "area" ? { area: true, areaFeet: action.target.feet, areaShape: action.target.shape } : {};
  const targets = action.target.kind === "creature" && action.target.count > 1 ? { targets: { count: action.target.count } } : {};
  const dice = damage ? { dice: { base: damage.dice, baseLevel: level, ...(damage.perSlot ? { perSlotLevel: damage.perSlot } : {}) }, damageType: damage.type } : { noDamage: true };
  const riders = move ? { riders: move.direction === "push" ? { pushFeet: move.feet } : { pullFeet: move.feet } } : {};
  const friendly = condition && (ACTION_ALLY_CONDITIONS as readonly string[]).includes(condition.condition);
  const laid = condition && !friendly ? { condition: { name: condition.condition, rounds: condition.rounds, ...(condition.saveEnds ? { saveEnds: true } : {}) } } : {};
  if (summon) {
    return { resolution: "summon", noDamage: true };
  }
  if (heal || temp || ends || friendly) {
    const ally = action.target.kind === "self" ? "self" : action.target.kind === "area" || (action.target.kind === "creature" && action.target.count > 1) ? "allies" : "ally";
    if (heal) {
      return {
        resolution: "heal",
        dice: { base: heal.dice, baseLevel: level, ...(heal.perSlot ? { perSlotLevel: heal.perSlot } : {}) },
        ...(heal.addAbility ? {} : { healNoModifier: true }),
        ...(ends ? { cures: { conditions: ends.conditions } } : {}),
        ...targets,
      };
    }
    if (temp || friendly) {
      return {
        resolution: "buff",
        noDamage: true,
        buff: {
          condition: friendly ? condition!.condition : textKey(action.name),
          target: ally,
          rounds: friendly ? condition!.rounds : MINUTE_ROUNDS * 60,
          ...(temp ? { tempHp: { base: 0, dice: temp.dice } } : {}),
        },
        ...(ends ? { cures: { conditions: ends.conditions } } : {}),
        ...targets,
      };
    }
    return { resolution: "utility", noDamage: true, cures: { conditions: ends!.conditions }, ...targets };
  }
  if (attack?.wielded) {
    // Swung through the weapon the user carries (pc-attack-weapon-spell.ts):
    // the weapon's dice and the action's riding them on a hit.
    const extra = damage ? { extra: { type: damage.type, tiers: [[1, damage.dice]] as Array<[number, string]> } } : {};
    return { resolution: "attack", attack: attack.reach, weapon: { reach: attack.reach, ...extra }, noDamage: true, ...(damage ? { damageType: damage.type } : {}), ...laid, ...riders };
  }
  if (attack) {
    return { resolution: "attack", attack: attack.reach, ...dice, ...laid, ...riders, ...targets };
  }
  if (save) {
    return { resolution: "save", save: save.ability, halfOnSave: save.onSuccess === "half" && Boolean(damage), ...dice, ...laid, ...riders, ...shape, ...targets };
  }
  return { resolution: "auto", ...dice, ...riders, ...shape, ...targets };
}

// What a hit of the action is in the rules that ride hits (SRD 5.1): a
// weapon attack with the weapon the user carries is one in every rule; a
// weapon attack at the action's own numbers is a natural weapon's, a melee
// one a melee weapon attack (Divine Smite rides it) but with no finesse or
// ranged weapon in it (Sneak Attack does not); a spell attack is neither.
export type ActionStrike = "wielded" | "natural" | "spell" | null;
export function actionStrike(action: FeatureAction): ActionStrike {
  const attack = stepOf(action, "attack");
  return !attack ? null : attack.wielded ? "wielded" : attack.style === "weapon" ? "natural" : "spell";
}

// ---- the holder's numbers ----

export type ActionNumbersIn = {
  abilityMods: Record<ActionAbility, number>;
  proficiencyBonus: number;
  // The holder's spellcasting numbers, null for none.
  spellSaveDc: number | null;
  spellAttack: number | null;
};

export type ActionNumbers = { saveDc?: number; attackBonus?: number; damageBonus?: number; healBonus?: number; ability?: ActionNumberAbility };

const modOf = (ability: ActionNumberAbility, input: ActionNumbersIn): number =>
  ability === "spell" ? (input.spellSaveDc !== null ? input.spellSaveDc - 8 - input.proficiencyBonus : 0) : (input.abilityMods[ability] ?? 0);

// What the action's roll and dice are for this holder: the save's DC (8 +
// proficiency + the ability's modifier, or the number the author fixed), the
// attack's bonus (the ability's modifier, plus proficiency when proficient),
// and what an ability adds to the damage or the healing.
export function actionNumbers(action: FeatureAction, input: ActionNumbersIn): ActionNumbers {
  const out: ActionNumbers = {};
  const attack = stepOf(action, "attack");
  const save = stepOf(action, "save");
  const damage = stepOf(action, "damage");
  const heal = stepOf(action, "heal");
  if (attack && !attack.wielded) {
    out.ability = attack.ability;
    out.attackBonus = attack.ability === "spell" && input.spellAttack !== null ? input.spellAttack : modOf(attack.ability, input) + (attack.proficient ? input.proficiencyBonus : 0);
  }
  if (save) {
    out.saveDc = "fixed" in save.dc ? save.dc.fixed : save.dc.from === "spell" && input.spellSaveDc !== null ? input.spellSaveDc : 8 + input.proficiencyBonus + modOf(save.dc.from, input);
    if (!out.ability && "from" in save.dc) out.ability = save.dc.from;
  }
  if (damage?.addAbility) out.damageBonus = modOf(damage.addAbility, input);
  if (heal?.addAbility) {
    out.healBonus = modOf(heal.addAbility, input);
    // The heal tool reads a spell's modifier back out of its DC
    // (heal-bonus.ts healModifier), and an action with no save has none:
    // the DC its healing ability would set stands in, so the modifier lands.
    out.saveDc ??= 8 + input.proficiencyBonus + out.healBonus;
  }
  return out;
}

// ---- the action as a spell row ----

const ACTIVATION_WORDS: Record<ActionActivation, string> = {
  action: "1 action",
  bonus: "1 bonus action",
  reaction: "1 reaction",
  minute: "1 minute",
  hour: "1 hour",
  special: "1 action",
};

export function rangeWords(range: ActionRange): string {
  return range.kind === "self" ? "Self" : range.kind === "touch" ? "Touch" : `${range.feet} feet`;
}

// What the content layer answers for the action's name (src/lib/content/
// index.ts findSpellByName): a row with no components, no school and no
// class, so nothing that keys a spell by its school, its class list or its
// components reads it as one (Empowered Evocation, a silenced caster).
export function actionSpellData(action: FeatureAction, desc: string): Record<string, unknown> {
  return {
    desc,
    casting_time: ACTIVATION_WORDS[action.activation],
    range: rangeWords(action.range),
    components: "",
    duration: "Instantaneous",
    mech: actionMech(action),
    featureAction: true,
  };
}

// What a reaction action answers, as the trigger table holds a feature's
// (trigger-table.ts TriggerSpec): the Hand deals its card while one is open,
// and use_reaction refuses it while none is.
export function actionTriggerSpec(action: FeatureAction): TriggerSpec | null {
  if (action.activation !== "reaction" || !action.trigger) return null;
  const row = ACTION_TRIGGERS[action.trigger];
  return { on: [row.on], what: ACTION_TRIGGER_WHAT[action.trigger], ...(row.aimsAt ? { aimsAt: true } : {}) };
}

// The summoning an action makes, in the words the summon tools read
// (summon-spells.ts SummonSpell): the one creature it names, so many of them,
// for so long, acting together on a turn of their own. Null for an action
// that summons nothing.
export function actionSummonSpell(action: FeatureAction): SummonSpell | null {
  const summon = stepOf(action, "summon");
  if (!summon) return null;
  return {
    name: action.name,
    school: "",
    level: actionLevel(action),
    concentration: false,
    rounds: summon.rounds,
    forms: [summon.creature],
    countByForm: { [summon.creature]: summon.count },
    initiative: "group",
    note: `${action.name} brings ${summon.count === 1 ? "a" : summon.count} ${summon.creature}${summon.count === 1 ? "" : "s"} for ${summon.rounds} rounds.`,
  };
}
