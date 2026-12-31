// The class features' picks a companion makes for itself (companion-build.ts
// makes the rest): a fighter's fighting style, a warlock's invocations and
// pact boon, a Battle Master's maneuvers, a dragon ancestor, a language the
// species leaves open, a workshop subclass's own choice. The level-up
// builder takes these only when a player names them, and a companion has no
// player: a companion fighter went its whole life with no fighting style,
// and a 5th-level companion warlock with no invocation and no pact boon,
// while their sheets listed them as "Earned and not yet made".
//
// Each pick is one the player's own sheet could make (owed-picks-logic.ts
// applyOwedPicks, the same legality and prerequisites), tried in the
// engine's order of preference until one is taken, then the next owed pick
// is looked at again.
//
// Pure: the sheet comes in as a value.

import type { AbilityScores, Proficiencies, SheetFeature } from "@/lib/schemas/sheet";
import { STANDARD_LANGUAGES } from "@/lib/content/mechanics";
import { subclassChoicePickName } from "@/lib/content/subclass-choices";
import { textKey } from "@/lib/language/text-logic";
import type { FeatChoices } from "@/lib/srd/feat-grants";
import { fightingStyleFeatureName, type FightingStyleId } from "@/lib/srd/feature-effects";
import { optionFeatureName, slotTakes } from "@/lib/srd/options";
import { LANGUAGES_TO_CHOOSE } from "@/lib/srd/owed-languages";
import { applyOwedPicks, owedPickSlots, sheetSpellNames, type OwedContext, type OwedPicksRequest, type OwedSheet } from "@/lib/srd/owed-picks-logic";
import { autoSubclassPicks } from "@/lib/srd/subclass-training";

type CompanionSheet = OwedSheet & { abilities: AbilityScores };

export type CompanionPicks = {
  features: SheetFeature[];
  proficiencies: Proficiencies;
  featChoices?: FeatChoices;
  spellcasting?: OwedSheet["spellcasting"];
  made: string[];
};

// Fighting styles, the ones that serve any build first: a ranged fighter
// takes Archery, anyone else Defense.
const STYLE_ORDER: FightingStyleId[] = ["defense", "dueling", "great_weapon_fighting", "protection", "two_weapon_fighting", "archery"];

// Every pick that would settle one owed choice, best first.
function candidates(sheet: CompanionSheet, context: OwedContext): OwedPicksRequest[] {
  const owed = owedPickSlots(sheet, context);
  const out: OwedPicksRequest[] = [];
  for (const slot of owed.options) {
    for (const option of slot.options) {
      if (!slot.chosen.some((chosen) => textKey(chosen) === textKey(option.n)) && slotTakes(slot, option)) {
        out.push({ features: [optionFeatureName(option.k, option.n)] });
      }
    }
  }
  if (owed.styles.count > 0) {
    const ranged = sheet.abilities.dex > sheet.abilities.str;
    const order: FightingStyleId[] = ranged ? ["archery", ...STYLE_ORDER.filter((id) => id !== "archery")] : STYLE_ORDER;
    const offered = owed.styles.choices.map((style) => style.id);
    const ranked = [...order.filter((id) => offered.includes(id)), ...offered.filter((id) => !order.includes(id))];
    out.push(...ranked.map((id) => ({ features: [fightingStyleFeatureName(id)] })));
  }
  for (const slot of owed.choices) {
    out.push(...slot.options.map((option) => ({ features: [subclassChoicePickName(slot.label, option)] })));
  }
  for (const grant of owed.training) {
    if (textKey(grant.name) === textKey(LANGUAGES_TO_CHOOSE)) {
      const languages = STANDARD_LANGUAGES.filter((name) => !sheet.proficiencies.languages.some((held) => textKey(held) === textKey(name))).slice(0, grant.spec.languages);
      if (languages.length) {
        out.push({ featChoices: { [LANGUAGES_TO_CHOOSE]: { languages } } });
      }
      continue;
    }
    const picks = autoSubclassPicks([grant], sheet.proficiencies, {}, sheetSpellNames(sheet));
    if (Object.keys(picks).length) {
      out.push({ featChoices: picks });
    }
  }
  return out;
}

// The sheet with every owed pick made that the rules allow, or null when
// nothing was owed or nothing could be made.
export function companionOwedPicks(start: CompanionSheet, context: OwedContext = {}): CompanionPicks | null {
  let sheet = start;
  const made: string[] = [];
  // Each round settles one pick; a level owes a handful at most.
  for (let round = 0; round < 24; round += 1) {
    let taken = false;
    for (const request of candidates(sheet, context)) {
      const applied = applyOwedPicks(sheet, request, context);
      if (!applied.ok) {
        continue;
      }
      sheet = {
        ...sheet,
        features: applied.features,
        proficiencies: applied.proficiencies ?? sheet.proficiencies,
        featChoices: applied.featChoices ?? sheet.featChoices,
        spellcasting: applied.spellcasting ?? sheet.spellcasting,
      };
      made.push(...applied.made);
      taken = true;
      break;
    }
    if (!taken) {
      break;
    }
  }
  if (!made.length) {
    return null;
  }
  return {
    features: sheet.features,
    proficiencies: sheet.proficiencies,
    ...(sheet.featChoices ? { featChoices: sheet.featChoices } : {}),
    ...(sheet.spellcasting !== start.spellcasting ? { spellcasting: sheet.spellcasting } : {}),
    made,
  };
}
