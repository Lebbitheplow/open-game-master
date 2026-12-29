// The features that roll a saving throw again once it has failed: Indomitable
// ("you can reroll a saving throw that you fail"), Diamond Soul ("whenever
// you make a saving throw and fail, you can spend 1 ki point to reroll it")
// and an authored spend that does the same (Fanatical Focus). They answer the
// roll, whoever's turn it was failed on and whatever the failure laid on them,
// so the Hand's cards and the check a card is posted through
// (src/lib/dm/intent-check.ts) do not hold them to the holder's own turn, as
// use_resource does not (feature-spends.ts ANSWERS_A_FAILED_SAVE). Pure.
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { heldAuthored } from "@/lib/srd/authored-effects";

export const DIAMOND_SOUL = "diamond soul";

export function rerollsFailedSave(sheet: CharacterSheet, resourceId: string | undefined, variant?: string): boolean {
  const named = textKey(resourceId ?? "");
  return (
    named === "indomitable" ||
    (named === "ki" && textKey(variant ?? "") === DIAMOND_SOUL) ||
    heldAuthored(sheet).some((held) => (held.entry.spends ?? []).some((spend) => spend.does.kind === "reroll_save" && textKey(spend.name) === named))
  );
}

// The sheet as the reroll is judged by: only the dead and the fallen cannot,
// since a hold the failure itself laid stops their turn and not the reroll
// that may lift it.
export function standingForReroll<T extends Pick<CharacterSheet, "conditions" | "conditionMeta">>(sheet: T): T {
  return { ...sheet, conditions: [], conditionMeta: {} };
}
