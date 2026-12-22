import type { Campaign } from "@/lib/db/campaigns";
import { getCampaignById } from "@/lib/db/campaigns";
import { tableRowEntry } from "@/lib/db/homebrew";
import { getSheetById } from "@/lib/db/sheets";
import { patchSheetAudited } from "@/lib/dm/audited-patch";
import { tableNote } from "@/lib/dm/between-io";
import { itemGrowthOf } from "@/lib/homebrew/gear";
import { formAt, grow, growthFrom, type GrowthHappening, type ItemGrowth } from "@/lib/homebrew/item-growth";
import type { EquipmentItem } from "@/lib/schemas/sheet";
import type { Striker } from "@/lib/dm/acting-party";
import { textKey } from "@/lib/language/text-logic";

// The server half of a growing item (src/lib/homebrew/item-growth.ts): the
// engine events that feed its counter, counted here and nowhere else, with
// no model call. A slaying (enemy-damage.ts, as a creature dies, credited to
// the weapon or item that struck where the path knows it), a charge
// spent (item-charges.ts writeCharges, feature-action-cast.ts), a long rest
// (rest-benefits.ts), a level gained (level-up-followers.ts), and the GM's
// award (POST /api/campaigns/[id]/sheet/item-growth).
//
// A stage reached is written once: the row's count and stage, its new name
// when the stage gives one (its slug keeps it to its entry), a line on the
// table for everyone, and the sheet's update, which the sheet animates.

type Growing = { index: number; row: EquipmentItem; entryId: string; growth: ItemGrowth; attunes: boolean };

function growingRows(campaignId: string, equipment: EquipmentItem[]): Growing[] {
  const out: Growing[] = [];
  equipment.forEach((row, index) => {
    if (row.identified === false) return;
    const entry = tableRowEntry(campaignId, row);
    const growth = entry ? itemGrowthOf(entry.data) : null;
    if (entry && growth) out.push({ index, row, entryId: entry.id, growth, attunes: entry.data.requiresAttunement === true });
  });
  return out;
}

// A slaying and a rest feed an item only while it works for its holder:
// wielded or worn, and attuned when it asks for that. A level feeds what
// they carry, a charge the item it came from.
function feeds(held: Growing, happening: GrowthHappening): boolean {
  if (happening.on === "slay" || happening.on === "rest") {
    return held.row.equipped === true && (!held.attunes || held.row.attuned === true);
  }
  return true;
}

export type GrowthResult = { item: string; count: number; stage: number; reached?: string };

// A kill is the item's that struck it when the engine path knows which
// (acting-party.ts Striker): that weapon alone, or none when no item struck
// (an unarmed strike, a class feature's action). Where nothing is known,
// every growing item the killer wields counts it.
function struckBy(held: Growing, sheetId: string, struck: Striker | null | undefined): boolean {
  if (!struck || struck.sheetId !== sheetId) return true;
  return struck.item !== null && textKey(held.row.name) === textKey(struck.item);
}

// Feed every growing item this character holds with one happening, or only
// the row at `onlyIndex` (a charge spent from it). `award` is the GM's,
// added whatever the item's feeds say. `struck` names what dealt a slaying.
// Returns what grew.
export function feedItemGrowth(
  campaignOrId: Campaign | string,
  sheetId: string | null | undefined,
  happening: GrowthHappening | { on: "award"; amount: number },
  options: { onlyIndex?: number; struck?: Striker | null } = {},
): GrowthResult[] {
  const sheet = sheetId ? getSheetById(sheetId) : null;
  if (!sheet || sheet.deathSaves?.dead) return [];
  const campaign = typeof campaignOrId === "string" ? getCampaignById(campaignOrId) : campaignOrId;
  if (!campaign || sheet.campaignId !== campaign.id) return [];
  const growing = growingRows(campaign.id, sheet.equipment)
    .filter((held) => options.onlyIndex === undefined || held.index === options.onlyIndex)
    .filter((held) => happening.on !== "slay" || struckBy(held, sheet.id, options.struck));
  if (!growing.length) return [];
  const equipment = [...sheet.equipment];
  const results: GrowthResult[] = [];
  const lines: string[] = [];
  for (const held of growing) {
    const added = happening.on === "award" ? happening.amount : feeds(held, happening) ? growthFrom(held.growth, happening) : 0;
    if (!added) continue;
    const before = held.row.growth?.count ?? 0;
    const grown = grow(held.growth, before, added);
    if (grown.count === before) continue;
    const announced = held.row.growth?.stage ?? 0;
    const reachedNow = grown.to > announced;
    const form = formAt(held.growth, grown.to);
    const renamed = reachedNow && form.name && form.name !== held.row.name ? form.name : null;
    equipment[held.index] = {
      ...held.row,
      growth: { count: grown.count, stage: grown.to },
      // A new form keeps its entry by id once it no longer goes by the
      // entry's name.
      ...(renamed ? { name: renamed, slug: `homebrew:${held.entryId}` } : {}),
    };
    const result: GrowthResult = { item: renamed ?? held.row.name, count: grown.count, stage: grown.to };
    if (reachedNow) {
      const stage = held.growth.stages[grown.to - 1];
      result.reached = renamed ?? held.row.name;
      lines.push(
        renamed
          ? `${sheet.name}'s ${held.row.name} grows (${grown.count} ${held.growth.counter}): it becomes ${renamed}.`
          : `${sheet.name}'s ${held.row.name} grows (${grown.count} ${held.growth.counter}): stage ${grown.to} of ${held.growth.stages.length}${stage?.desc ? `. ${stage.desc.split(/(?<=[.!?])\s/)[0]}` : "."}`,
      );
    }
    results.push(result);
  }
  if (!results.length) return [];
  patchSheetAudited(campaign.id, sheet.id, { equipment }, {
    kind: "item_growth",
    reason: happening.on === "award" ? "the GM's award" : `growth from ${happening.on}`,
    delta: { items: results },
  });
  for (const line of lines) tableNote(campaign, line, "cue-bell");
  return results;
}
