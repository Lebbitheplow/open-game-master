// Which druids at the table may take a form now, and the call for one whose
// player asked for it (form-told-logic.ts): the rim turn.ts asks.

import { contentName } from "@/lib/content/names";
import type { Campaign } from "@/lib/db/campaigns";
import { listSheets } from "@/lib/db/sheets";
import { formAsked, formTold } from "@/lib/dm/form-told-logic";
import type { TurnCall } from "@/lib/dm/intent-logic";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { BEAST_FORMS, wildShapeCapsFor, wildShapeForms } from "@/lib/srd/beast-forms";
import { classLevelFor, classListFor } from "@/lib/srd/multiclass";
import { subclassNamed } from "@/lib/srd/subclass-name";

const NAMES = BEAST_FORMS.map((form) => form.name);

const usesLeft = (sheet: CharacterSheet): number => {
  const pool = sheet.resources?.wild_shape;
  return pool ? pool.max - pool.used : 0;
};

// A druid on their own two feet, whom no call this turn has changed, or tried
// to: a use the engine refused was answered, and the model has its reason.
function unshaped(campaign: Campaign, calls: readonly TurnCall[]): CharacterSheet[] {
  return listSheets(campaign.id).filter(
    (sheet) =>
      sheet.currentHp > 0 &&
      !sheet.wildShape &&
      Boolean(sheet.resources?.wild_shape) &&
      !calls.some((call) => call.name === "use_resource" && textKey(String(call.args.resource ?? "")).replace(/[\s_]+/g, "") === "wildshape" && call.args.characterId === sheet.id),
  );
}

function openTo(sheet: CharacterSheet): string[] {
  const circle = classListFor(sheet).find((entry) => entry.id.toLowerCase() === "druid")?.subclass ?? sheet.subclass ?? "";
  return wildShapeForms(wildShapeCapsFor(classLevelFor(sheet, "druid") || sheet.level, subclassNamed(circle, "Circle of the Moon"))).map((form) => form.name);
}

// The Wild Shapes the players declared outright and no call has made.
export function formsAsked(campaign: Campaign, calls: readonly TurnCall[], linesOf: (id: string) => readonly string[]): Array<{ characterId: string; form: string }> {
  const language = campaign.gameSettings.tableLanguage;
  const feature = [...new Set(["Wild Shape", contentName("classFeatures", "Wild Shape", localeOfTableLanguage(language))])];
  return unshaped(campaign, calls).flatMap((sheet) => {
    const form = usesLeft(sheet) > 0 ? formAsked(linesOf(sheet.id), { feature, forms: NAMES, open: new Set(openTo(sheet)), language }) : null;
    return form ? [{ characterId: sheet.id, form }] : [];
  });
}

export function formUnmade(campaign: Campaign, calls: readonly TurnCall[], narration: string) {
  if (campaign.gameSettings.tableLanguage !== "english") {
    return null;
  }
  const druids = unshaped(campaign, calls);
  const told = formTold(narration, druids, NAMES);
  return told ? { ...told, left: usesLeft(druids.find((sheet) => sheet.id === told.id) as CharacterSheet) } : null;
}
