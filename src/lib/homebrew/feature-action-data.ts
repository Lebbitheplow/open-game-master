import { textKey } from "@/lib/language/text-logic";
import { type FeatureAction } from "@/lib/srd/feature-actions";
import { checkFeatureActions } from "@/lib/srd/feature-actions-check";
import { bundledSpellFacts } from "@/lib/srd/spell-facts";
import type { HomebrewKind } from "@/lib/schemas/homebrew";
import creatureNames from "@/lib/srd/srd-creature-names.json";

// Where each kind keeps its features' actions (src/lib/srd/feature-actions.ts),
// checked at the one save door (gear.ts normalizeHomebrewData) after the
// kind's own normalizer, which rebuilds its rows and would drop a key it does
// not name:
//   feat          data.actions
//   background    data.featureActions, its one feature's
//   race          data.traitActions: [{ trait, actions }], one per trait
//   class         data.levels[level][row].actions
//   archetype     the same
//   option_pool   data.options[option].actions
//   item          data.actions, the item's own (its snapshot carries them)
// Pure: the editor, the routes and a bundle's arrivals agree on it.

type Raw = Record<string, unknown>;
type Outcome = { data: Raw } | { error: string };

// Why an action's name cannot be used, or null. Its name is the spell name
// the table plays it by (src/lib/content/index.ts), so a name a spell
// answers to would cast that spell instead. `spellNamed`: the author's
// catalog, published spells and their own; the bundled ones are always asked.
export function actionNameClash(actions: readonly FeatureAction[], spellNamed?: (name: string) => boolean): string | null {
  for (const action of actions) {
    if (bundledSpellFacts(action.name) || spellNamed?.(action.name)) {
      return `"${action.name}" is a spell's name, and the table would cast the spell: give the action a name of its own.`;
    }
  }
  return null;
}

// The creatures an action may summon: the bestiary's SRD stat blocks, which
// the summon tools stand up (src/lib/srd/summon-forms.ts), by the names the
// browser's pickers hold, and the author's own workshop bestiary creatures,
// which only the save route can see (summonsNamed below) and the table
// finds on its GMs' shelves (src/lib/content/index.ts actionSpellEntry).
export const SUMMONABLE: readonly string[] = [...creatureNames.beasts, ...creatureNames.others];
const SUMMONABLE_KEYS = new Map(SUMMONABLE.map((name) => [textKey(name), name]));

// An SRD creature's name as the bestiary spells it, or null for any other.
export const srdSummonable = (name: string): string | null => SUMMONABLE_KEYS.get(textKey(name)) ?? null;

function checked(raw: unknown, where: string): { actions: FeatureAction[] } | { error: string } {
  const result = checkFeatureActions(raw);
  if ("error" in result) return { error: `${where}: ${result.error}` };
  const actions: FeatureAction[] = [];
  for (const action of result.ok) {
    const summon = action.steps.find((step) => step.kind === "summon");
    const named = summon && summon.kind === "summon" ? srdSummonable(summon.creature) : null;
    actions.push(summon && named ? { ...action, steps: action.steps.map((step) => (step === summon ? { ...summon, creature: named } : step)) } : action);
  }
  return { actions };
}

// Every summoning in the entry names a creature its author can see: an SRD
// one, or one of their own workshop bestiary's (`monsterOf`, the name as
// their shelf spells it, or null), written as it is spelled there. The
// first creature neither holds is the refusal. Rewrites the entry's steps.
export function summonsNamed(kind: HomebrewKind, data: Raw, monsterOf: (name: string) => string | null): string | null {
  for (const action of entryActions(kind, data)) {
    for (const step of action.steps) {
      if (step.kind !== "summon" || srdSummonable(step.creature)) continue;
      const own = monsterOf(step.creature);
      if (!own) return `${action.name} summons "${step.creature}", which is no creature in the bestiary or in your workshop's Bestiary; pick one from the list.`;
      step.creature = own;
    }
  }
  return null;
}

// A workshop creature renamed: the author's actions that summon it follow.
export function renameSummoned(kind: HomebrewKind, data: Raw, from: string, to: string): boolean {
  let changed = false;
  for (const action of entryActions(kind, data)) {
    for (const step of action.steps) {
      if (step.kind === "summon" && textKey(step.creature) === textKey(from) && step.creature !== to) {
        step.creature = to;
        changed = true;
      }
    }
  }
  return changed;
}

// An action that spends one of its feature's uses needs a feature with uses
// (an item's: charges), or the table has nothing to count it with.
function usesProblem(actions: readonly FeatureAction[], hasUses: boolean, where: string, item = false): string | null {
  const spender = hasUses ? null : actions.find((action) => action.cost.kind === "use");
  return spender
    ? item
      ? `${spender.name} spends a charge of ${where}, which has none: give the item charges, or pick another cost.`
      : `${spender.name} spends a use of ${where}, which has no limited uses: give it uses under "Limited use", or pick another cost.`
    : null;
}

const rowsOf = (raw: unknown): Raw[] => (Array.isArray(raw) ? raw.filter((row): row is Raw => Boolean(row) && typeof row === "object") : []);

// A class's or a subclass's level table with each row's actions, matched by
// the row's name among the rows the editor sent for that level.
function levelsWithActions(raw: Raw, data: Raw): Outcome {
  const sent = (raw.levels ?? {}) as Raw;
  const kept = (data.levels ?? {}) as Record<string, unknown>;
  const levels: Record<string, unknown> = {};
  for (const [level, rows] of Object.entries(kept)) {
    const from = rowsOf(sent[level]).length ? rowsOf(sent[level]) : rowsOf(Object.entries(sent).find(([key]) => Number(key) === Number(level))?.[1]);
    const out: Raw[] = [];
    for (const row of rowsOf(rows)) {
      const source = from.find((entry) => textKey(String(entry.n ?? "")) === textKey(String(row.n ?? "")));
      const result = checked(source?.actions, String(row.n ?? "A feature"));
      if ("error" in result) return result;
      const noUses = usesProblem(result.actions, Boolean(row.uses), String(row.n ?? "the feature"));
      if (noUses) return { error: noUses };
      out.push(result.actions.length ? { ...row, actions: result.actions } : row);
    }
    levels[level] = out;
  }
  return { data: { ...data, levels } };
}

// Every action an entry's data holds, for the name check and the readers.
// A growing item's stages, each with its actions checked whole.
function stagesWithActions(source: Raw, data: Raw): Outcome {
  const growth = data.growth as { stages?: Raw[] } | undefined;
  if (!growth?.stages?.length) return { data };
  const sent = rowsOf((source.growth as Raw | undefined)?.stages);
  let charged = Boolean(data.charges);
  const stages: Raw[] = [];
  for (const stage of growth.stages) {
    const from = sent.find((entry) => Number(entry.at) === Number(stage.at));
    const where = `The stage at ${String(stage.at)}`;
    charged ||= Number(stage.charges) > 0;
    const result = checked(from?.actions, where);
    if ("error" in result) return result;
    const noUses = usesProblem(result.actions, charged, `the item by its stage at ${String(stage.at)}`, true);
    if (noUses) return { error: noUses };
    const rest: Raw = { ...stage };
    delete rest.actions;
    stages.push(result.actions.length ? { ...rest, actions: result.actions } : rest);
  }
  return { data: { ...data, growth: { ...growth, stages } } };
}

export function entryActions(kind: HomebrewKind, data: Raw): FeatureAction[] {
  switch (kind) {
    case "feat":
    case "enhancement":
      return (data.actions as FeatureAction[] | undefined) ?? [];
    case "item":
      return [
        ...((data.actions as FeatureAction[] | undefined) ?? []),
        ...rowsOf((data.growth as Raw | undefined)?.stages).flatMap((stage) => (stage.actions as FeatureAction[] | undefined) ?? []),
      ];
    case "background":
      return (data.featureActions as FeatureAction[] | undefined) ?? [];
    case "race":
      return rowsOf(data.traitActions).flatMap((entry) => (entry.actions as FeatureAction[] | undefined) ?? []);
    case "class":
    case "archetype":
      return Object.values((data.levels ?? {}) as Raw).flatMap((rows) => rowsOf(rows).flatMap((row) => (row.actions as FeatureAction[] | undefined) ?? []));
    case "option_pool":
      return rowsOf(data.options).flatMap((option) => (option.actions as FeatureAction[] | undefined) ?? []);
    default:
      return [];
  }
}

// The kind's normalized data with the actions the editor sent, checked, or
// the first problem. Two actions of one name in one entry are one spell to
// the table, so they are refused across the entry's features too.
export function withFeatureActions(kind: HomebrewKind, raw: unknown, data: Raw): Outcome {
  const source = (raw ?? {}) as Raw;
  let out: Outcome;
  switch (kind) {
    case "feat":
    case "item": {
      const result = checked(source.actions, kind === "feat" ? "The feat" : "The item");
      if ("error" in result) return result;
      const noUses = usesProblem(result.actions, Boolean(kind === "feat" ? data.uses : data.charges), kind === "feat" ? "the feat" : "the item", kind === "item");
      if (noUses) return { error: noUses };
      out = { data: result.actions.length ? { ...data, actions: result.actions } : data };
      // A growing item's stages carry actions of their own
      // (src/lib/homebrew/item-growth.ts), checked as the item's are; one
      // that spends a charge needs charges by its stage.
      if (kind === "item" && "data" in out) {
        const staged = stagesWithActions(source, out.data);
        if ("error" in staged) return staged;
        out = staged;
      }
      break;
    }
    case "enhancement": {
      const result = checked(source.actions, "The enhancement");
      if ("error" in result) return result;
      // An enhancement has no uses or charges of its own to spend.
      const spender = result.actions.find((action) => action.cost.kind === "use");
      if (spender) return { error: `${spender.name} spends a use, and an enhancement has none: pick another cost.` };
      out = { data: result.actions.length ? { ...data, actions: result.actions } : data };
      break;
    }
    case "background": {
      const result = data.feature ? checked(source.featureActions, String(data.feature)) : { actions: [] };
      if ("error" in result) return result;
      const noUses = usesProblem(result.actions, Boolean(data.featureUses), String(data.feature ?? "the feature"));
      if (noUses) return { error: noUses };
      out = { data: result.actions.length ? { ...data, featureActions: result.actions } : data };
      break;
    }
    case "race": {
      const seen = new Set<string>();
      const traitActions: Array<{ trait: string; actions: FeatureAction[] }> = [];
      for (const entry of rowsOf(source.traitActions).slice(0, 12)) {
        const trait = String(entry.trait ?? "").trim().slice(0, 80);
        if (!trait || seen.has(textKey(trait))) continue;
        const result = checked(entry.actions, trait);
        if ("error" in result) return result;
        const withUses = rowsOf(data.traitUses).some((held) => textKey(String(held.trait ?? "")) === textKey(trait));
        const noUses = usesProblem(result.actions, withUses, trait);
        if (noUses) return { error: noUses };
        if (result.actions.length) {
          seen.add(textKey(trait));
          traitActions.push({ trait, actions: result.actions });
        }
      }
      out = { data: traitActions.length ? { ...data, traitActions } : data };
      break;
    }
    case "class":
    case "archetype":
      out = levelsWithActions(source, data);
      break;
    case "option_pool": {
      const sent = rowsOf(source.options);
      const options: Raw[] = [];
      for (const option of rowsOf(data.options)) {
        const from = sent.find((entry) => (entry.id && entry.id === option.id) || textKey(String(entry.name ?? "")) === textKey(String(option.name ?? "")));
        const result = checked(from?.actions, String(option.name ?? "An option"));
        if ("error" in result) return result;
        const noUses = usesProblem(result.actions, Boolean(option.uses), String(option.name ?? "the option"));
        if (noUses) return { error: noUses };
        options.push(result.actions.length ? { ...option, actions: result.actions } : option);
      }
      out = { data: { ...data, options } };
      break;
    }
    default:
      return { data };
  }
  if ("error" in out) return out;
  const names = new Map<string, string>();
  for (const action of entryActions(kind, out.data)) {
    if (names.has(textKey(action.name))) return { error: `Two actions are named "${action.name}": each needs a name of its own.` };
    names.set(textKey(action.name), action.name);
  }
  const clash = actionNameClash(entryActions(kind, out.data));
  return clash ? { error: clash } : out;
}

// Each named feature of an entry with the actions it carries, as the
// workshop names it (an option pool's option by its own name): what a
// bestiary creature may take (src/lib/bestiary/feature-kit.ts).
export function entryFeatureActions(kind: HomebrewKind, name: string, data: Raw): Array<{ feature: string; actions: FeatureAction[] }> {
  const take = (feature: unknown, actions: unknown) => {
    const list = Array.isArray(actions) ? (actions as FeatureAction[]) : [];
    return typeof feature === "string" && feature.trim() && list.length ? [{ feature: feature.trim(), actions: list }] : [];
  };
  switch (kind) {
    case "feat":
    case "item":
    case "enhancement":
      return take(name, data.actions);
    case "background":
      return take(data.feature, data.featureActions);
    case "race":
      return rowsOf(data.traitActions).flatMap((entry) => take(entry.trait, entry.actions));
    case "class":
    case "archetype":
      return Object.values((data.levels ?? {}) as Raw).flatMap((rows) => rowsOf(rows).flatMap((row) => take(row.n, row.actions)));
    case "option_pool":
      return rowsOf(data.options).flatMap((option) => take(option.name, option.actions));
    default:
      return [];
  }
}
