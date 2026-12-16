import { applyItemRecipe, type T } from "@/lib/workshop/adjust-item-logic";
import { applySpellRecipe } from "@/lib/workshop/adjust-spell-logic";
import { normalizeEntryRecipe, withoutAdjust, type AdjustKind, type EntryRecipe, type ItemRecipe, type SpellRecipe } from "@/lib/workshop/adjust-recipe-logic";
import { mergeEdits } from "@/lib/workshop/merge-logic";

// Adjust for the Homebrew shelf's items and spells, the way the bestiary's
// works: the picks are kept on the entry (`adjust`) beside the entry as it
// was before any of them (`adjustBase`), so they can be changed or taken off
// later and are never laid over their own result, and whatever the author
// changed by hand stays theirs. Pure.

type Data = Record<string, unknown>;
const plain = (recipe: EntryRecipe) => Object.keys(recipe).length === 0;

export function recipeOf(kind: AdjustKind, data: Data): EntryRecipe {
  return data.adjustBase ? normalizeEntryRecipe(kind, data.adjust) : {};
}

// The entry as it was before its adjustments, or as it stands when it has
// none.
export function baseOf(data: Data): Data {
  return data.adjustBase && typeof data.adjustBase === "object" ? (data.adjustBase as Data) : withoutAdjust(data);
}

function lay(kind: AdjustKind, base: Data, recipe: EntryRecipe, t: T): Data {
  return kind === "item" ? applyItemRecipe(base, recipe as ItemRecipe, t) : applySpellRecipe(base, recipe as SpellRecipe);
}

export function adjustEntry(kind: AdjustKind, data: Data, recipe: EntryRecipe, t: T): Data {
  const base = withoutAdjust(baseOf(data));
  const before = lay(kind, base, recipeOf(kind, data), t);
  const after = lay(kind, base, recipe, t);
  const copiedFrom = data.copiedFrom;
  const mine = withoutAdjust(data);
  const merged = mergeEdits({ ...before, copiedFrom }, { ...after, copiedFrom }, mine) as Data;
  return plain(recipe) ? merged : { ...merged, adjust: recipe, adjustBase: base };
}
