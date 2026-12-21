import { textKey } from "@/lib/language/text-logic";
import { checkFeatureActions, type FeatureAction } from "@/lib/srd/feature-actions";
import { bundledSpellFacts } from "@/lib/srd/spell-facts";
import type { HomebrewKind } from "@/lib/schemas/homebrew";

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

function checked(raw: unknown, where: string): { actions: FeatureAction[] } | { error: string } {
  const result = checkFeatureActions(raw);
  if ("error" in result) return { error: `${where}: ${result.error}` };
  return { actions: result.ok };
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
      out.push(result.actions.length ? { ...row, actions: result.actions } : row);
    }
    levels[level] = out;
  }
  return { data: { ...data, levels } };
}

// Every action an entry's data holds, for the name check and the readers.
export function entryActions(kind: HomebrewKind, data: Raw): FeatureAction[] {
  switch (kind) {
    case "feat":
    case "item":
      return (data.actions as FeatureAction[] | undefined) ?? [];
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
      out = { data: result.actions.length ? { ...data, actions: result.actions } : data };
      break;
    }
    case "background": {
      const result = data.feature ? checked(source.featureActions, String(data.feature)) : { actions: [] };
      if ("error" in result) return result;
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
