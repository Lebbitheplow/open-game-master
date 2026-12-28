// How the table is told that something on a creature has ended.
//
// Every ending used to be worded as an adjective: "Kara is no longer
// poisoned" reads, but a condition that carries its spell's own name did not:
// "Ilvane Merrow is no longer mage armor", "Tobin Brackenhelm is no longer
// spiritual weapon" (arc run 2026-12-26, #83). A condition named for the
// spell that laid it ends as the spell does: "Mage Armor ends on Ilvane
// Merrow."
//
// Pure: no database.
import { textKey } from "@/lib/language/text-logic";
import { instancesOf, type ConditionMeta } from "@/lib/dm/condition-logic";

// The spell a condition is named for, in the casing its casting recorded, or
// null for a condition with a word of its own ("blessed" from Bless).
export function spellNamedBy(name: string, meta: ConditionMeta | undefined): string | null {
  const wanted = textKey(name);
  const own = instancesOf(meta).find((instance) => instance.spell && textKey(instance.spell) === wanted);
  return own?.spell ?? null;
}

// The line for a condition whose time ran out. `meta` is the condition's
// record as it stood before it ended.
export function conditionEndLine(holder: string, name: string, meta: ConditionMeta | undefined): string {
  const spell = spellNamedBy(name, meta);
  return spell ? `${spell} ends on ${holder} (its time ran out).` : `${holder} is no longer ${name} (the effect ran its course).`;
}
