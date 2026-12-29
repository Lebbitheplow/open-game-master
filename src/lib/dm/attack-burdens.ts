// What a body and its gear cost a weapon attack, read off the sheet alone:
//
//   - SRD 5.1, Weapons, Heavy: "Small creatures have disadvantage on attack
//     rolls with heavy weapons." (Giant Foe lifts it.)
//   - Armor Proficiency: armor worn untrained is disadvantage on any "attack
//     roll that involves Strength or Dexterity".
//   - Exhaustion, level 3: "Disadvantage on attack rolls and saving throws".
//
// The turn's swing, the reaction's and a swing at an object asked the first
// each for itself, two of them of the race alone, so an owlfolk picked Small
// swung a greatsword free of it off its turn; the Hand asked none of them and
// showed odds the roll did not have. Pure.
import { exhaustionRollState } from "@/lib/dm/condition-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { sheetSize } from "@/lib/srd";
import { wearsUntrainedArmor } from "@/lib/srd/armor";
import { liftsSmallHeavyPenalty } from "@/lib/srd/feat-combat";
import { translate } from "@/lib/messages-logic";

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

export function heavyInSmallHands(sheet: Pick<CharacterSheet, "race" | "features" | "feats" | "campaignId">, profile: { heavy?: boolean }): boolean {
  return profile.heavy === true && sheetSize(sheet) === "Small" && !liftsSmallHeavyPenalty(sheet);
}

// The sentences a card says for each, one for each disadvantage. No `swing`: a
// spell attack, which only exhaustion weighs on (untrained armor bars the
// casting itself).
export function attackBurdens(sheet: CharacterSheet, swing: { heavy?: boolean } | undefined, t: T = enT): string[] {
  return [
    ...(swing && heavyInSmallHands(sheet, swing) ? [t("Heavy weapon, Small wielder: disadvantage.")] : []),
    ...(swing && wearsUntrainedArmor(sheet) ? [t("Armor worn without training: disadvantage.")] : []),
    ...(exhaustionRollState(sheet.exhaustion ?? 0, "attack").advantage === "disadvantage" ? [t("Exhaustion: disadvantage.")] : []),
  ];
}
