import { isValidExpression } from "@/lib/dice";
import { bestRoll } from "@/lib/dice-best";
import { textKey } from "@/lib/language/text-logic";
import {
  ACTION_ABILITIES,
  ACTION_ACTIVATIONS,
  ACTION_DAMAGE_TYPES,
  ACTION_FOE_CONDITIONS,
  ACTION_ALLY_CONDITIONS,
  ACTION_ENDS,
  ACTION_SHAPES,
  ACTION_TRIGGERS,
  ACTION_TRIGGER_WHAT,
  ACTION_TRIGGER_IDS,
  ACTION_LIMITS,
  MINUTE_ROUNDS,
  type ActionNumberAbility,
  type ActionCost,
  type ActionRange,
  type ActionTarget,
  type ActionStep,
  type ActionStepKind,
  type FeatureAction,
} from "@/lib/srd/feature-actions";

// A workshop feature's actions checked at the one save door
// (src/lib/homebrew/feature-action-data.ts) and by the editors: every field
// against the engine primitives and limits in feature-actions.ts, a refusal
// naming what to fix. Apart from what the table plays (feature-actions.ts),
// so the table page does not load the checker or the dice grammar. Pure.

type Raw = Record<string, unknown>;
const oneOf = <T extends string>(value: unknown, list: readonly T[]): T | null => ((list as readonly string[]).includes(String(value)) ? (value as T) : null);
const whole = (value: unknown, min: number, max: number): number | null => {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && typeof value !== "boolean" && value !== null && value !== "" ? Math.min(max, Math.max(min, number)) : null;
};
const numberAbility = (value: unknown): ActionNumberAbility | null => (value === "spell" ? "spell" : oneOf(value, ACTION_ABILITIES));

// Why dice are not something an action may roll, or null: the engine's own
// grammar, a d12 at most, and the best roll within the biggest blast. The
// same rule a workshop weapon's damage is held to (item-data.ts
// damageProblem), with an action's larger ceiling.
export function actionDiceProblem(dice: string): string | null {
  const clean = dice.replace(/\s+/g, "");
  if (!clean || !isValidExpression(clean)) {
    return `"${dice}" is not dice the table can roll (2d6, or 1d8+2).`;
  }
  const { best, sides } = bestRoll(clean);
  if (sides > ACTION_LIMITS.dieMax) {
    return `an action's die is a d${ACTION_LIMITS.dieMax} at most, and "${dice}" rolls a d${sides}.`;
  }
  if (best < 1) {
    return `"${dice}" never rolls more than 0.`;
  }
  return best > ACTION_LIMITS.bestMax ? `an action rolls ${ACTION_LIMITS.bestMax} at most on its best roll, and "${dice}" can roll ${best}.` : null;
}

type Checked<T> = { ok: T } | { error: string };

function checkDice(raw: unknown, where: string): Checked<string> {
  const dice = String(raw ?? "").replace(/\s+/g, "").toLowerCase();
  const problem = actionDiceProblem(dice);
  return problem ? { error: `${where}: ${problem}` } : { ok: dice };
}

function checkStep(raw: Raw, where: string): Checked<ActionStep> {
  switch (raw.kind) {
    case "attack": {
      const ability = numberAbility(raw.ability) ?? "str";
      return {
        ok: {
          kind: "attack",
          reach: raw.reach === "ranged" ? "ranged" : "melee",
          style: raw.style === "spell" ? "spell" : "weapon",
          ability,
          proficient: raw.proficient !== false,
          ...(raw.wielded === true && raw.style !== "spell" ? { wielded: true as const } : {}),
        },
      };
    }
    case "save": {
      const ability = oneOf(raw.ability, ACTION_ABILITIES);
      if (!ability) return { error: `${where}: pick the ability the target saves with.` };
      const dcRaw = (raw.dc ?? {}) as Raw;
      const fixed = dcRaw.fixed !== undefined ? whole(dcRaw.fixed, 1, ACTION_LIMITS.dcMax) : null;
      const from = numberAbility(dcRaw.from);
      if (fixed === null && !from) return { error: `${where}: pick what sets the save's DC, an ability or a number.` };
      return { ok: { kind: "save", ability, dc: fixed !== null ? { fixed } : { from: from! }, onSuccess: raw.onSuccess === "none" ? "none" : "half" } };
    }
    case "damage": {
      const dice = checkDice(raw.dice, `${where}'s damage`);
      if ("error" in dice) return dice;
      const type = oneOf(raw.type, ACTION_DAMAGE_TYPES);
      if (!type) return { error: `${where}: pick the damage's type.` };
      const per = raw.perSlot ? checkDice(raw.perSlot, `${where}'s damage per slot level`) : null;
      if (per && "error" in per) return per;
      const addAbility = numberAbility(raw.addAbility);
      return { ok: { kind: "damage", dice: dice.ok, type, ...(addAbility ? { addAbility } : {}), ...(per ? { perSlot: per.ok } : {}) } };
    }
    case "heal": {
      const dice = checkDice(raw.dice, `${where}'s healing`);
      if ("error" in dice) return dice;
      const per = raw.perSlot ? checkDice(raw.perSlot, `${where}'s healing per slot level`) : null;
      if (per && "error" in per) return per;
      const addAbility = numberAbility(raw.addAbility);
      return { ok: { kind: "heal", dice: dice.ok, ...(addAbility ? { addAbility } : {}), ...(per ? { perSlot: per.ok } : {}) } };
    }
    case "temp_hp": {
      const dice = checkDice(raw.dice, `${where}'s temporary hit points`);
      return "error" in dice ? dice : { ok: { kind: "temp_hp", dice: dice.ok } };
    }
    case "condition": {
      const condition = oneOf(raw.condition, [...ACTION_FOE_CONDITIONS, ...ACTION_ALLY_CONDITIONS]);
      if (!condition) return { error: `${where}: pick a condition the engine runs.` };
      const rounds = whole(raw.rounds, 1, ACTION_LIMITS.rounds) ?? MINUTE_ROUNDS;
      return { ok: { kind: "condition", condition, rounds, ...(raw.saveEnds === true ? { saveEnds: true } : {}) } };
    }
    case "end_condition": {
      const list = Array.isArray(raw.conditions) ? raw.conditions : [];
      const conditions = [...new Set(list.map((entry) => oneOf(entry, ACTION_ENDS)).filter((entry): entry is (typeof ACTION_ENDS)[number] => Boolean(entry)))];
      return conditions.length ? { ok: { kind: "end_condition", conditions } } : { error: `${where}: pick at least one condition it ends.` };
    }
    case "move": {
      const feet = whole(raw.feet, 5, ACTION_LIMITS.moveFeet) ?? 10;
      return { ok: { kind: "move", direction: raw.direction === "pull" ? "pull" : "push", feet: Math.round(feet / 5) * 5 } };
    }
    case "summon": {
      const creature = String(raw.creature ?? "").trim().slice(0, 80);
      if (!creature) return { error: `${where}: pick the creature it summons.` };
      return {
        ok: {
          kind: "summon",
          creature,
          count: whole(raw.count, 1, ACTION_LIMITS.summonCount) ?? 1,
          rounds: whole(raw.rounds, 1, ACTION_LIMITS.rounds) ?? MINUTE_ROUNDS * 60,
        },
      };
    }
    default:
      return { error: `${where}: "${String(raw.kind)}" is not something an action does.` };
  }
}

const ROLLS: ReadonlySet<ActionStepKind> = new Set(["attack", "save"]);
const ON_FOES: ReadonlySet<ActionStepKind> = new Set(["attack", "save", "damage", "move"]);
const ON_FRIENDS: ReadonlySet<ActionStepKind> = new Set(["heal", "temp_hp", "end_condition"]);

// Whether the steps make one thing the engine resolves, or why not, in the
// words the editor shows. An action is one of: a roll against creatures (an
// attack or a save first, then damage, a condition, a push or a pull); damage
// with no roll; healing or temporary hit points with the conditions it ends;
// a condition laid on the user or an ally; a summoning. What a spell block
// can say in one casting is what an action can do.
export function stepsProblem(name: string, steps: ActionStep[], target: ActionTarget): string | null {
  if (!steps.length) return `${name} does nothing yet: add what it does.`;
  const kinds = steps.map((step) => step.kind);
  const count = (kind: ActionStepKind) => kinds.filter((entry) => entry === kind).length;
  for (const kind of new Set(kinds)) {
    if (count(kind) > 1) return `${name} has two "${kind.replace("_", " ")}" steps: an action resolves each kind once.`;
  }
  const rolls = kinds.filter((kind) => ROLLS.has(kind));
  if (rolls.length > 1) return `${name} makes one roll, an attack or a saving throw, not both.`;
  if (rolls.length && !ROLLS.has(kinds[0])) return `${name}'s ${rolls[0]} comes first: what it does on a hit or a failed save follows it.`;
  if (kinds.includes("summon") && kinds.length > 1) return `${name} summons and does nothing else: make another action for the rest.`;
  const foes = kinds.some((kind) => ON_FOES.has(kind));
  const friends = kinds.some((kind) => ON_FRIENDS.has(kind));
  if (foes && friends) return `${name} both harms and helps: make one action for each.`;
  if (kinds.includes("move") && !rolls.length) return `${name} pushes or pulls on a hit or a failed save: add an attack or a save first.`;
  const condition = steps.find((step): step is Extract<ActionStep, { kind: "condition" }> => step.kind === "condition");
  if (condition) {
    const friendly = (ACTION_ALLY_CONDITIONS as readonly string[]).includes(condition.condition);
    if (friendly && (foes || target.kind === "area")) return `${name} lays ${condition.condition} on its user or an ally, never on a creature it attacks.`;
    if (!friendly && !rolls.length) return `${name} lays ${condition.condition} on a creature that fails a save or is hit: add a save or an attack first.`;
    if (condition.saveEnds && !rolls.some((kind) => kind === "save")) return `${name}'s ${condition.condition} ends on a repeated save, so the action needs a save to repeat.`;
  }
  if (target.kind === "self" && foes) return `${name} targets its user, but it attacks or forces a save: pick a creature or an area.`;
  if (target.kind === "point" && !kinds.includes("summon")) return `${name} is aimed at a point, which only a summoning uses.`;
  if (kinds.includes("summon") && target.kind !== "point" && target.kind !== "self") return `${name} summons at a point in range, or beside its user.`;
  if (target.kind === "area" && kinds[0] === "attack") return `${name} attacks one creature at a time: an area takes a saving throw.`;
  const attack = steps.find((step): step is Extract<ActionStep, { kind: "attack" }> => step.kind === "attack");
  if (attack?.wielded && target.kind === "creature" && target.count > 1) return `${name} strikes with its user's weapon, at one creature: make the action one attack.`;
  return null;
}

function checkCost(raw: unknown, where: string): Checked<ActionCost> {
  const source = (raw ?? {}) as Raw;
  switch (source.kind) {
    case "use":
      return { ok: { kind: "use" } };
    case "points": {
      const resource = String(source.resource ?? "").trim().slice(0, 40);
      if (!resource) return { error: `${where}: pick the counter it spends points from.` };
      return { ok: { kind: "points", resource, amount: whole(source.amount, 1, ACTION_LIMITS.points) ?? 1 } };
    }
    case "slot":
      return { ok: { kind: "slot", level: whole(source.level, 1, 9) ?? 1 } };
    default:
      return { ok: { kind: "none" } };
  }
}

function checkRange(raw: unknown): ActionRange {
  const source = (raw ?? {}) as Raw;
  if (source.kind === "self") return { kind: "self" };
  if (source.kind === "touch") return { kind: "touch" };
  const feet = whole(source.feet, 5, ACTION_LIMITS.rangeFeet) ?? 30;
  return { kind: "feet", feet: Math.round(feet / 5) * 5 };
}

function checkTarget(raw: unknown): ActionTarget {
  const source = (raw ?? {}) as Raw;
  switch (source.kind) {
    case "self":
      return { kind: "self" };
    case "point":
      return { kind: "point" };
    case "area": {
      const feet = whole(source.feet, 5, ACTION_LIMITS.areaFeet) ?? 15;
      return { kind: "area", shape: oneOf(source.shape, ACTION_SHAPES) ?? "sphere", feet: Math.round(feet / 5) * 5 };
    }
    default:
      return { kind: "creature", count: whole(source.count, 1, ACTION_LIMITS.targets) ?? 1 };
  }
}

function withoutUpcast(step: ActionStep): ActionStep {
  if (!("perSlot" in step) || !step.perSlot) return step;
  const copy = { ...step };
  delete copy.perSlot;
  return copy;
}

function withoutAbility(step: Extract<ActionStep, { kind: "damage" }>): ActionStep {
  const copy = { ...step };
  delete copy.addAbility;
  return copy;
}

// One action as stored, or why it cannot be: every pick is one the engine
// runs, and a block it cannot run is refused whole, never half kept.
export function checkFeatureAction(raw: unknown, index = 0): Checked<FeatureAction> {
  const source = (raw ?? {}) as Raw;
  const name = String(source.name ?? "").replace(/\s+/g, " ").trim().slice(0, ACTION_LIMITS.name);
  const where = name || `Action ${index + 1}`;
  if (!name) return { error: `${where} needs a name: it is the card's name at the table.` };
  if (/[:()]/.test(name)) return { error: `${where}: an action's name has no colon or brackets, which the table reads as a feature's option or source.` };
  const activation = oneOf(source.activation, ACTION_ACTIVATIONS) ?? "action";
  const trigger = activation === "reaction" ? oneOf(source.trigger, ACTION_TRIGGER_IDS) : null;
  if (activation === "reaction" && !trigger) return { error: `${where} is a reaction: pick what it answers.` };
  const cost = checkCost(source.cost, where);
  if ("error" in cost) return cost;
  const range = checkRange(source.range);
  const target = checkTarget(source.target);
  const rawSteps = Array.isArray(source.steps) ? source.steps.slice(0, ACTION_LIMITS.steps) : [];
  const steps: ActionStep[] = [];
  for (const [at, step] of rawSteps.entries()) {
    const checked = checkStep((step ?? {}) as Raw, `${where}, step ${at + 1}`);
    if ("error" in checked) return checked;
    steps.push(checked.ok);
  }
  // A slot's upcast only reads with a slot to pay. A strike with the user's
  // weapon adds the weapon's own modifier, and its riding dice are fixed.
  const wielded = steps.some((step) => step.kind === "attack" && step.wielded);
  const slotless = (cost.ok.kind === "slot" && !wielded ? steps : steps.map(withoutUpcast)).map((step) => (wielded && step.kind === "damage" && step.addAbility ? withoutAbility(step) : step));
  const problem = stepsProblem(where, slotless, target);
  if (problem) return { error: problem };
  // A reaction answers the moment that called it: on the creature it
  // answers, several creatures nearest it, or an area laid on its user or on
  // that creature (src/lib/dm/feature-action-reaction.ts, feature-action-
  // reach.ts). A summoning or a cure has no creature or square to take from
  // its trigger, so it stays an action of its own.
  if (activation === "reaction" && (target.kind === "point" || slotless.some((step) => step.kind === "summon" || step.kind === "end_condition"))) {
    return { error: `${where} is a reaction: it answers on a creature, several creatures or an area, never with a summoning or a cure. Make those an action of their own.` };
  }
  if (activation === "reaction" && trigger && target.kind === "area" && range.kind !== "self" && !ACTION_TRIGGERS[trigger].aimsAt) {
    return { error: `${where} lays its area on the creature it answers, and "${ACTION_TRIGGER_WHAT[trigger]}" names none it could be laid on: make the area start from its user (range Self).` };
  }
  // A melee strike with the user's weapon reaches as far as the weapon does.
  return { ok: { name, activation, ...(trigger ? { trigger } : {}), cost: cost.ok, range: wielded && slotless.some((step) => step.kind === "attack" && step.reach === "melee") ? { kind: "touch" } : range, target, steps: slotless } };
}

// A feature's actions as stored, or the first one's problem. Two actions of
// one name would be one card and one spell to the table.
export function checkFeatureActions(raw: unknown): Checked<FeatureAction[]> {
  if (raw === undefined || raw === null) return { ok: [] };
  if (!Array.isArray(raw)) return { error: "A feature's actions are a list." };
  if (raw.length > ACTION_LIMITS.perFeature) return { error: `A feature has ${ACTION_LIMITS.perFeature} actions at most.` };
  const out: FeatureAction[] = [];
  for (const [index, entry] of raw.entries()) {
    const checked = checkFeatureAction(entry, index);
    if ("error" in checked) return checked;
    if (out.some((action) => textKey(action.name) === textKey(checked.ok.name))) return { error: `Two actions are named "${checked.ok.name}": each needs a name of its own.` };
    out.push(checked.ok);
  }
  return { ok: out };
}

// The actions as stored with no error to give: what a reader of a row saved
// by an older or hand-edited hand keeps (the table reader, the snapshot).
export function readFeatureActions(raw: unknown): FeatureAction[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry, index) => {
    const checked = checkFeatureAction(entry, index);
    return "ok" in checked ? [checked.ok] : [];
  });
}

