// A summoned creature that is no longer there, named in a call.
//
// A steed at 0 hit points disappears with its sheet (summon-store.ts
// summonAfterDamage), and the same turn goes on: its foe's second blow named
// it and was answered "Unknown targetCharacterId, use one of: Vigil", from
// the list the turn began with; the GM then dismissed it, and that was
// refused as unknown too (arc run 2026-12-28). Its going is kept in the event
// stream (sheet_deleted), which a rewind takes back with everything else, so
// that is what is asked.
import { getDatabase, parseJson } from "@/lib/db/core";
import { getSheetById } from "@/lib/db/sheets";
import { unknownSheetRef } from "@/lib/dm/rolls";
import { noneNamed, type ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The last goings looked through: one named by its id or name is from this
// scene, not from chapters ago.
const LOOKED_THROUGH = 12;

export function goneSummon(campaignId: string, ref: string): { name: string } | null {
  const rows = getDatabase()
    .prepare(`SELECT payload_json FROM campaign_events WHERE campaign_id = ? AND type = 'sheet_deleted' ORDER BY seq DESC LIMIT ?`)
    .all(campaignId, LOOKED_THROUGH) as Array<{ payload_json: string }>;
  const wanted = ref.trim();
  for (const row of rows) {
    const { sheetId, summon } = parseJson<{ sheetId?: string; summon?: string }>(row.payload_json, {});
    if (summon && wanted && (sheetId === wanted || textKey(summon) === textKey(wanted))) {
      return { name: summon };
    }
  }
  return null;
}

// The refusal of a character nobody at the table is: one summoned and gone
// is said to be gone, and only those still here are offered.
export function noSuchTarget(campaignId: string, field: string, ref: string, sheets: readonly CharacterSheet[]): ToolError {
  const here = sheets.filter((sheet) => getSheetById(sheet.id));
  const gone = goneSummon(campaignId, ref);
  return gone
    ? noneNamed(`Nothing is left to target: a summoned creature disappears at 0 hit points or when its spell ends, and that is where ${gone.name} went. ${field} was`, ref, here.map((sheet) => `${sheet.name} (${sheet.id})`))
    : unknownSheetRef(field, ref, here);
}
