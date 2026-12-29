// Who a buff worded for the party lands on when nobody is named. Pass without
// Trace covers "each creature you choose within 30 feet of you (including
// you)" (SRD 5.1); named with no one, or with its caster alone, cast_buff laid
// it on the caster alone and the party walked on in plain hearing (arc run
// 2026-12-28, #49). Bless, Aid, Water Breathing and the rest that take several
// creatures landed on the caster alone the same way. The player's card says who
// when it named them; else the good default is the party beside the caster.
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { withinFeet } from "@/lib/dm/authored-saves";
import { cardAimOf } from "@/lib/dm/card-aim";
import { fightingParty } from "@/lib/dm/party-budget";
import { sceneSheets } from "@/lib/dm/party-split";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The ids the call leaves out, or none to leave it as it is. `reaches` says
// whether the spell's own range takes in one creature.
export function unnamedRecipients(
  campaign: Campaign,
  caster: CharacterSheet,
  spell: string,
  named: readonly string[],
  buff: { target: string; withinFeet?: number },
  reaches: (sheet: CharacterSheet) => boolean,
): string[] {
  if (buff.target !== "allies") {
    return [];
  }
  const others = named.filter((id) => id !== caster.id);
  const card = cardAimOf(campaign.id, caster.id, spell)?.allyIds ?? [];
  if (!named.length && card.length) {
    return card;
  }
  // One creature named among several is the table's choice; the caster alone is
  // a choice only where the words do not say "each creature within".
  if (others.length || (named.length && !buff.withinFeet)) {
    return [];
  }
  const encounter = getActiveEncounter(campaign.id);
  const beside = sceneSheets(campaign.id, fightingParty(campaign)).filter(
    (sheet) => sheet.id === caster.id || ((!encounter || !buff.withinFeet || withinFeet(encounter.id, caster.id, sheet.id, buff.withinFeet)) && reaches(sheet)),
  );
  return [caster.id, ...beside.map((sheet) => sheet.id).filter((id) => id !== caster.id)];
}
