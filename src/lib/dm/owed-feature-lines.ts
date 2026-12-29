// What a character's features leave undone that the storyteller should know,
// one GAME STATE line each (src/lib/dm/prompt.ts describeSheet), beside the
// standing companions not yet made (standing-summons.ts):
//
//   - Infuse Item: an artificer with no item infused anywhere, who knows an
//     infusion an item they carry can take. Infusions are laid at the end of
//     a long rest; only the spent counter showed that none were, so a party
//     went without its +1 weapon from 2nd level on.
//   - A suit to transform (Black Flag's Mystic Metal): what reads the
//     transformed suit (Juggernaut) stays off until the hour's focus is
//     spent on one, and nothing said so.
//   - A player's class-feature picks still owed (invocations, maneuvers, a
//     fighting style): made on their own sheet, and until then the character
//     does not have them. The storyteller narrated a warlock's invocations
//     the sheet never held, or never knew why they were missing.
//
// Reads the table (listSheets, the shared pack) for the infusions; otherwise pure.

import { getParty } from "@/lib/db/party";
import { listSheets } from "@/lib/db/sheets";
import { isMagical, isSuit } from "@/lib/dm/transmute-armor";
import { listPriceCp } from "@/lib/dm/trade-value";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet, EquipmentItem } from "@/lib/schemas/sheet";
import { heldAuthored } from "@/lib/srd/authored-effects";
import { INFUSE_COUNTER, infusionPicks } from "@/lib/srd/infusion-picks";
import { owedChoiceGroups } from "@/lib/srd/owed-choices";
import { LANGUAGES_TO_CHOOSE } from "@/lib/srd/owed-languages";
import type { SubclassExtras } from "@/lib/srd/subclass-tables";

const INFUSE_ITEM = "Infuse Item";

function infuseLine(sheet: CharacterSheet): string | null {
  if (!sheet.resources?.[INFUSE_COUNTER] || !infusionPicks(sheet, listPriceCp).length) {
    return null;
  }
  const own = (row: Pick<EquipmentItem, "infusion">) => row.infusion?.by === sheet.id;
  const laid = listSheets(sheet.campaignId).some((holder) => holder.equipment.some(own)) || getParty(sheet.campaignId).inventory.some(own);
  return laid
    ? null
    : `  ${INFUSE_ITEM}: ${sheet.name} has no item infused. Infusions are laid at the end of a long rest, out of a fight, with use_resource "${INFUSE_ITEM}" (variant: the infusion, item: the item); at the next long rest ask the player which to lay.`;
}

function transmuteLines(sheet: CharacterSheet): string[] {
  const items = sheet.equipment ?? [];
  const suits = items.filter((item) => isSuit(item) && !isMagical(item));
  if (!suits.length) {
    return [];
  }
  const features = heldAuthored(sheet).flatMap((held) =>
    (held.entry.spends ?? []).flatMap((spend) => (spend.does.kind === "transmute_armor" ? [spend.does.feature] : [])),
  );
  return [...new Set(features)]
    .filter((feature) => !items.some((item) => textKey(item.transmuted ?? "") === textKey(feature)))
    .map(
      (feature) =>
        `  ${feature}: none of ${sheet.name}'s armor is transformed yet, so what reads the transformed suit is off. It takes an hour of focus out of a fight, with use_resource "${feature}" (variant: the suit, ${suits.map((item) => item.name).join(" or ")}); at the next calm hour ask the player.`,
    );
}

function owedPicksLine(sheet: CharacterSheet, extras: SubclassExtras | undefined): string | null {
  // A companion's picks are the engine's (src/lib/dm/companion-level.ts);
  // a summoned creature makes none.
  if (sheet.isCompanion || sheet.summon || !sheet.features || !sheet.proficiencies) {
    return null;
  }
  // A language the species leaves open is no class feature's, and an older
  // sheet may carry one for good: the sheet lists it, the storyteller need not.
  const owed = owedChoiceGroups(sheet, { extras, campaignId: sheet.campaignId }).onSheet.filter((line) => !line.startsWith(`${LANGUAGES_TO_CHOOSE}:`));
  return owed.length ? `  Picks owed (not held until the player makes them on their sheet; remind them once): ${owed.join("; ")}.` : null;
}

// `compact`: a call packed for a small window (tool-profiles.ts) leaves the
// owed picks out; the sheet lists them, and the room is the tools'.
export function owedFeatureLines(sheet: CharacterSheet, extras?: SubclassExtras, compact = false): string[] {
  return [infuseLine(sheet), ...transmuteLines(sheet), compact ? null : owedPicksLine(sheet, extras)].filter((line): line is string => Boolean(line));
}
