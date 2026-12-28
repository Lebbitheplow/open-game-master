// The conditions a creature's spell lays beside the chosen one: those the
// spell always adds, and those of the form it took (Imprisonment's chains
// restrain, its slumber is unconsciousness), as cast_at_enemy lays them for a
// character's casting (spell-riders.ts chosenCondition).
import { textKey } from "@/lib/language/text-logic";
import { nameChoice } from "@/lib/srd/feature-names";
import type { SpellCondition } from "@/lib/srd/spell-mech-types";

export function laidBeside(condition: SpellCondition, chosen: string): string[] {
  const form = textKey(nameChoice(chosen) ?? "");
  const added = form ? Object.entries(condition.choices ?? {}).find(([word]) => textKey(word) === form)?.[1] : undefined;
  return [...(condition.also ?? []), ...(added ?? [])];
}
