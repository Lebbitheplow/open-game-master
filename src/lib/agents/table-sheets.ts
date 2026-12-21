// odm_get_table_sheets (issue 1462): the sheets at a table whole, as the
// party panel and the character sheet dialog show them to every member. The
// campaign snapshot already sends every member every sheet (a player's notes
// only to its owner and the GM seats, src/lib/dm/sheet-view.ts);
// odm_get_campaign summarizes the others' to keep the table state small, so
// a GM agent could not see a character's scores, saves, skills, gear,
// features, spell slots or resources without one. Nothing here reads more
// than the snapshot the route already answered with.
//
// odm_get_character is the library, a player's own characters, and stays so.

import { computeSheetDerived } from "@/lib/srd";
import { boundJson, MAX_RESULT_CHARS } from "@/lib/agents/agent-results";
import type { CharacterSheet } from "@/lib/schemas/sheet";

type Sheet = Record<string, unknown> & { id?: unknown; name?: unknown };

// The numbers the sheet shows beside the scores, by the same function the
// sheet and the rules engine use: modifiers, saves, skills, proficiency
// bonus, initiative, passives and the spell DC. The breakdown of each number
// (`parts`) is the sheet's tooltip and is left out.
function derivedFor(sheet: Sheet, campaignId: string): Record<string, unknown> | null {
  try {
    const derived: Record<string, unknown> = { ...computeSheetDerived({ ...(sheet as unknown as CharacterSheet), campaignId }) };
    delete derived.parts;
    return derived;
  } catch {
    // A sheet the rules cannot read (a hand-made one missing its scores) is
    // still sent as stored.
    return null;
  }
}

export function tableSheetsForAgent(text: string, campaignId: string, sheetId?: string, max = MAX_RESULT_CHARS): string {
  let snapshot: { sheets?: unknown };
  try {
    snapshot = JSON.parse(text) as { sheets?: unknown };
  } catch {
    return text;
  }
  const sheets = (Array.isArray(snapshot.sheets) ? snapshot.sheets : []).filter(
    (sheet): sheet is Sheet => typeof sheet === "object" && sheet !== null,
  );
  const chosen = sheetId ? sheets.filter((sheet) => sheet.id === sheetId) : sheets;
  if (sheetId && !chosen.length) {
    const known = sheets.map((sheet) => `${String(sheet.name ?? "?")} (${String(sheet.id ?? "?")})`).join(", ");
    return JSON.stringify({ error: `No sheet ${sheetId} at this table. Its sheets: ${known || "none"}.` });
  }
  const out = chosen.map((sheet) => {
    // The browser's own bookkeeping for a mis-filed library row is nothing a
    // GM adjudicates with.
    const whole: Sheet = { ...sheet, derived: derivedFor(sheet, campaignId) };
    delete whole.libraryRole;
    return whole;
  });
  return boundJson(
    {
      sheets: out,
      ...(sheetId ? {} : { read: "Pass sheetId for one sheet whole when the table's do not all fit." }),
    } as Parameters<typeof boundJson>[0],
    max,
  );
}
