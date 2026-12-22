import { translate } from "@/lib/messages-logic";
import {
  ACTION_TRIGGER_WHAT,
  actionMech,
  actionStrike,
  rangeWords,
  type ActionNumbers,
  type ActionNumberAbility,
  type ActionStep,
  type FeatureAction,
} from "@/lib/srd/feature-actions";

// "What the table resolves" for a workshop feature's action
// (src/lib/srd/feature-actions.ts): the lines the workshop's preview shows,
// the Hand's card opens with and the sheet's summary hands the storyteller,
// read from the one block the engine resolves, so the words never promise
// what the table does not roll. Pure; the words go through the caller's
// translator, English by default.

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

const ABILITY_WORDS: Record<ActionNumberAbility, string> = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
  spell: "spellcasting",
};

export function abilityWord(ability: ActionNumberAbility, t: T = enT): string {
  return t(ABILITY_WORDS[ability]);
}

function ROUND_WORDS(rounds: number, t: T): string {
  if (rounds % 600 === 0) return rounds === 600 ? t("an hour") : t("{count} hours", { count: rounds / 600 });
  if (rounds % 10 === 0) return rounds === 10 ? t("a minute") : t("{count} minutes", { count: rounds / 10 });
  return rounds === 1 ? t("a round") : t("{count} rounds", { count: rounds });
}

function activationLine(action: FeatureAction, t: T): string {
  switch (action.activation) {
    case "action":
      return t("Takes an action");
    case "bonus":
      return t("Takes a bonus action");
    case "reaction":
      return t("Takes a reaction, answering {what}", { what: t(ACTION_TRIGGER_WHAT[action.trigger ?? "damaged"]) });
    case "minute":
      return t("Takes a minute");
    case "hour":
      return t("Takes an hour");
    case "special":
      return t("Takes no part of the turn; the GM says when");
  }
}

function costLine(action: FeatureAction, t: T, resourceName?: (id: string) => string): string {
  switch (action.cost.kind) {
    case "none":
      return t("Costs nothing: at will");
    case "use":
      return t("Spends one of the feature's uses");
    case "points":
      return t("Spends {amount} {counter}", { amount: action.cost.amount, counter: resourceName?.(action.cost.resource) ?? action.cost.resource.replace(/_/g, " ") });
    case "slot":
      return t("Spends a spell slot of level {level} or higher", { level: action.cost.level });
  }
}

function targetLine(action: FeatureAction, t: T): string {
  const range = rangeWords(action.range);
  switch (action.target.kind) {
    case "self":
      return t("On its user");
    case "point":
      return t("At a point within {range}", { range });
    case "area":
      return action.range.kind === "self"
        ? t("Everyone in a {feet}-foot {shape} from its user", { feet: action.target.feet, shape: t(action.target.shape) })
        : t("Everyone in a {feet}-foot {shape} within {range}", { feet: action.target.feet, shape: t(action.target.shape), range });
    case "creature":
      return action.target.count > 1
        ? t("Up to {count} creatures within {range}", { count: action.target.count, range })
        : action.range.kind === "touch"
          ? t("A creature it touches")
          : t("One creature within {range}", { range });
  }
}

const signed = (value: number) => `${value >= 0 ? "+" : ""}${value}`;

function stepLine(step: ActionStep, numbers: ActionNumbers | null, t: T, wielded = false): string {
  switch (step.kind) {
    case "attack": {
      if (step.wielded) {
        return step.reach === "melee" ? t("Strikes with its user's melee weapon, at the weapon's own roll and damage") : t("Shoots or throws its user's ranged weapon, at the weapon's own roll and damage");
      }
      const bonus = numbers?.attackBonus !== undefined ? ` (${signed(numbers.attackBonus)})` : "";
      const kind = step.style === "spell" ? (step.reach === "melee" ? t("a melee spell attack") : t("a ranged spell attack")) : step.reach === "melee" ? t("a melee weapon attack") : t("a ranged weapon attack");
      return t("Rolls {kind} with {ability}{proficient}{bonus}", {
        kind,
        ability: abilityWord(step.ability, t),
        proficient: step.ability === "spell" ? "" : step.proficient ? t(", proficient") : t(", not proficient"),
        bonus,
      });
    }
    case "save": {
      const dc = numbers?.saveDc !== undefined ? t("DC {dc}", { dc: numbers.saveDc }) : "fixed" in step.dc ? t("DC {dc}", { dc: step.dc.fixed }) : t("DC 8 + proficiency + {ability}", { ability: abilityWord(step.dc.from, t) });
      return t("The target makes a {ability} save, {dc}; {success}", {
        ability: abilityWord(step.ability, t),
        dc,
        success: step.onSuccess === "half" ? t("half damage on a success") : t("nothing on a success"),
      });
    }
    case "damage": {
      const plus = step.addAbility ? (numbers?.damageBonus !== undefined ? ` ${signed(numbers.damageBonus)}` : t(" + {ability}", { ability: abilityWord(step.addAbility, t) })) : "";
      if (wielded) return t("Adds {dice} {type} damage to the weapon's on a hit", { dice: step.dice, type: t(step.type) });
      return t("Deals {dice}{plus} {type} damage{upcast}", { dice: step.dice, plus, type: t(step.type), upcast: step.perSlot ? t(", +{dice} per slot level above", { dice: step.perSlot }) : "" });
    }
    case "heal": {
      const plus = step.addAbility ? (numbers?.healBonus !== undefined ? ` ${signed(numbers.healBonus)}` : t(" + {ability}", { ability: abilityWord(step.addAbility, t) })) : "";
      return t("Heals {dice}{plus} hit points{upcast}", { dice: step.dice, plus, upcast: step.perSlot ? t(", +{dice} per slot level above", { dice: step.perSlot }) : "" });
    }
    case "temp_hp":
      return t("Gives {dice} temporary hit points", { dice: step.dice });
    case "condition":
      return t("Lays {condition} for {time}{ends}", { condition: t(step.condition), time: ROUND_WORDS(step.rounds, t), ends: step.saveEnds ? t(", a save at the end of each of its turns ends it") : "" });
    case "end_condition":
      return t("Ends {conditions}", { conditions: step.conditions.map((entry) => t(entry)).join(", ") });
    case "move":
      return step.direction === "push" ? t("Pushes the target {feet} feet away", { feet: step.feet }) : t("Pulls the target {feet} feet closer", { feet: step.feet });
    case "summon":
      return t("Summons {count} {creature} for {time}", { count: step.count, creature: step.creature, time: ROUND_WORDS(step.rounds, t) });
  }
}

// Which of the rules that ride a weapon's hit ride this one (SRD 5.1:
// Sneak Attack wants a finesse or a ranged weapon, Divine Smite a melee
// weapon attack), said where the author builds it and the player reads it.
function strikeLine(action: FeatureAction, t: T): string | null {
  const melee = action.steps.some((step) => step.kind === "attack" && step.reach === "melee");
  switch (actionStrike(action)) {
    case "wielded":
      return t("A weapon attack with the weapon in hand: Sneak Attack (a finesse or ranged weapon) and Divine Smite (a melee hit) ride it as they ride any swing");
    case "natural":
      return melee
        ? t("A melee weapon attack at its own numbers: Divine Smite rides it; Sneak Attack does not, as no finesse or ranged weapon is in it")
        : t("A ranged weapon attack at its own numbers: Sneak Attack does not ride it, as no ranged weapon is in it, nor Divine Smite, which wants a melee hit");
    case "spell":
      return t("A spell attack, not a weapon attack: Sneak Attack and Divine Smite do not ride it");
    default:
      return null;
  }
}

// When the roll's effects land: "on a hit" or "on a failed save".
function landsLine(action: FeatureAction, t: T): string | null {
  const mech = actionMech(action);
  if (mech.resolution === "attack") return t("On a hit, the rest lands; a miss does nothing.");
  if (mech.resolution === "save" && mech.condition) return t("On a failed save, the condition lands too.");
  return null;
}

// The lines, in the order the table resolves them. `numbers`: the holder's,
// when a sheet is known (the Hand, the storyteller); the workshop shows the
// formula instead.
// `strike`: the line on what rides a hit; the storyteller's summary leaves
// it out, as the engine applies those rules without the model.
export function describeAction(action: FeatureAction, options: { numbers?: ActionNumbers | null; t?: T; resourceName?: (id: string) => string; strike?: boolean } = {}): string[] {
  const t = options.t ?? enT;
  const numbers = options.numbers ?? null;
  const wielded = actionStrike(action) === "wielded";
  const lines = [activationLine(action, t), costLine(action, t, options.resourceName), targetLine(action, t), ...action.steps.map((step) => stepLine(step, numbers, t, wielded))];
  const lands = landsLine(action, t);
  const strike = options.strike === false ? null : strikeLine(action, t);
  return [...lines, ...(lands ? [lands] : []), ...(strike ? [strike] : [])];
}

// One line for the storyteller's sheet summary: name, turn, roll and dice.
export function actionSummary(action: FeatureAction, numbers: ActionNumbers | null): string {
  const lines = describeAction(action, { numbers, strike: false });
  return `${action.name}: ${lines.slice(2).join("; ")} (${lines[0].toLowerCase()}; ${lines[1].toLowerCase()})`;
}
