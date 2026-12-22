import type { Campaign } from "@/lib/db/campaigns";
import { tableAuthors, tableEnhancement, listHomebrew, type HomebrewEntry } from "@/lib/db/homebrew";
import { getSheetById } from "@/lib/db/sheets";
import { patchSheetAudited, type AuditActor } from "@/lib/dm/audited-patch";
import { ENHANCE_LIMITS, enhanceProblem, readEnhancement, type EnhancementDef } from "@/lib/homebrew/enhancement-data";
import { findNamed, textKey } from "@/lib/language/text-logic";
import type { ToolError } from "@/lib/dm/tool-errors";
import type { CharacterSheet, EquipmentItem } from "@/lib/schemas/sheet";

// Laying an enhancement (src/lib/homebrew/enhancement-data.ts) on an item a
// character carries, or on the character, and taking one off. Downtime does
// it when the work is done (src/lib/dm/lifestyle.ts); the GM does it from
// the sheet (POST /api/campaigns/[id]/sheet/enhancements). Only the one row
// changes: an item keeps its name, and the enhancement rides it by entry.

export type Enhancement = { entry: HomebrewEntry; def: EnhancementDef };

export function tableEnhancementNamed(campaignId: string, idOrName: string): Enhancement | null {
  const entry = tableEnhancement(campaignId, idOrName);
  return entry ? { entry, def: readEnhancement(entry.data) } : null;
}

// Every enhancement the table's authors wrote, for the pickers.
export function tableEnhancements(campaignId: string): Enhancement[] {
  return tableAuthors(campaignId).flatMap((author) => listHomebrew(author, "enhancement").map((entry) => ({ entry, def: readEnhancement(entry.data) })));
}

const isBody = (def: EnhancementDef) => def.appliesTo.includes("body");

// The body enhancements a sheet bears: its features named after the table's
// body enhancements.
export function bodyMarks(campaignId: string, sheet: Pick<CharacterSheet, "features">): string[] {
  const marks = new Set(tableEnhancements(campaignId).filter((held) => isBody(held.def)).map((held) => textKey(held.entry.name)));
  return sheet.features.filter((feature) => marks.has(textKey(feature.name))).map((feature) => feature.name);
}

// The row of `itemName` a sheet carries, by its place when one was given.
export function rowFor(sheet: CharacterSheet, item: { index?: number; name?: string }): { row: EquipmentItem; index: number } | null {
  if (typeof item.index === "number" && sheet.equipment[item.index]) {
    return { row: sheet.equipment[item.index], index: item.index };
  }
  const row = item.name ? findNamed(sheet.equipment, item.name, (entry) => [entry.name] as [string]) : null;
  return row ? { row, index: sheet.equipment.indexOf(row) } : null;
}

// Why it cannot be laid there, checked before anything is paid.
// The carried items an item-borne enhancement fits, by name, each once.
export function fittingItems(sheet: CharacterSheet, held: Enhancement): string[] {
  if (isBody(held.def)) return [];
  const names = sheet.equipment.filter((row) => !enhanceProblem(held.entry.name, held.def, row)).map((row) => row.name);
  return names.filter((entry, index) => names.findIndex((other) => textKey(other) === textKey(entry)) === index);
}

export function layProblem(campaignId: string, sheet: CharacterSheet, held: Enhancement, item: { index?: number; name?: string }): ToolError | null {
  const name = held.entry.name;
  if (isBody(held.def)) {
    const marks = bodyMarks(campaignId, sheet);
    if (marks.some((mark) => textKey(mark) === textKey(name))) {
      return { error: `${sheet.name} already bears ${name}.`, refused: "rules" };
    }
    if (marks.length >= ENHANCE_LIMITS.bodyMax) {
      return { error: `${sheet.name} bears ${ENHANCE_LIMITS.bodyMax} already (${marks.join(", ")}), the most one body holds.`, refused: "limit" };
    }
    return null;
  }
  const found = rowFor(sheet, item);
  if (!found) {
    const fits = fittingItems(sheet, held);
    return { error: `${name} goes on an item ${sheet.name} carries; name it in subject (${fits.length ? `it fits ${fits.slice(0, 12).join(", ")}` : "nothing they carry fits it"}).`, retry: true };
  }
  const problem = enhanceProblem(name, held.def, found.row);
  return problem ? { error: problem, refused: "rules" } : null;
}

// Lays it, with its audit line. Checked first by layProblem.
export function layEnhancement(
  campaign: Campaign,
  sheetId: string,
  held: Enhancement,
  item: { index?: number; name?: string },
  record: { reason: string; actor?: AuditActor },
): { ok: true; line: string } | ToolError {
  const sheet = getSheetById(sheetId);
  if (!sheet) return { error: "That character is not at this table.", retry: true };
  const problem = layProblem(campaign.id, sheet, held, item);
  if (problem) return problem;
  const name = held.entry.name;
  if (isBody(held.def)) {
    patchSheetAudited(campaign.id, sheet.id, { features: [...sheet.features, { name, source: "story" }] }, {
      kind: "enhance_item",
      reason: record.reason,
      delta: { enhancement: name, on: "body" },
      ...(record.actor ? { actor: record.actor } : {}),
    });
    return { ok: true, line: `${sheet.name} now bears ${name} (${held.def.noun}).` };
  }
  const { row, index } = rowFor(sheet, item)!;
  const laid = { ...row, enhancements: [...(row.enhancements ?? []), { id: held.entry.id, name }] };
  // One of a stack takes it (one dagger of three): the rest stay as they were.
  const equipment = row.qty > 1
    ? sheet.equipment.flatMap((entry, at) => (at === index ? [{ ...entry, qty: entry.qty - 1 }, { ...laid, qty: 1 }] : [entry]))
    : sheet.equipment.map((entry, at) => (at === index ? laid : entry));
  patchSheetAudited(campaign.id, sheet.id, { equipment }, {
    kind: "enhance_item",
    reason: record.reason,
    delta: { enhancement: name, on: row.name },
    ...(record.actor ? { actor: record.actor } : {}),
  });
  return { ok: true, line: `${sheet.name}'s ${row.name} now bears ${name} (${held.def.noun}).` };
}

// Takes one off: from the row it is on, or from the body.
export function liftEnhancement(
  campaign: Campaign,
  sheetId: string,
  enhancementName: string,
  item: { index?: number; name?: string },
  record: { reason: string; actor?: AuditActor },
): { ok: true; line: string } | ToolError {
  const sheet = getSheetById(sheetId);
  if (!sheet) return { error: "That character is not at this table.", retry: true };
  const key = textKey(enhancementName);
  const found = item.index !== undefined || item.name ? rowFor(sheet, item) : null;
  if (found) {
    const held = found.row.enhancements ?? [];
    if (!held.some((entry) => textKey(entry.name) === key)) {
      return { error: `${found.row.name} bears no ${enhancementName}.`, retry: true };
    }
    const kept = held.filter((entry) => textKey(entry.name) !== key);
    const equipment = sheet.equipment.map((entry, at) => {
      if (at !== found.index) return entry;
      const next: EquipmentItem = { ...entry };
      if (kept.length) next.enhancements = kept;
      else delete next.enhancements;
      return next;
    });
    patchSheetAudited(campaign.id, sheet.id, { equipment }, { kind: "enhance_item", reason: record.reason, delta: { removed: enhancementName, from: found.row.name }, ...(record.actor ? { actor: record.actor } : {}) });
    return { ok: true, line: `${enhancementName} is taken off ${sheet.name}'s ${found.row.name}.` };
  }
  if (!bodyMarks(campaign.id, sheet).some((mark) => textKey(mark) === key)) {
    return { error: `${sheet.name} bears no ${enhancementName}.`, retry: true };
  }
  patchSheetAudited(campaign.id, sheet.id, { features: sheet.features.filter((feature) => textKey(feature.name) !== key) }, { kind: "enhance_item", reason: record.reason, delta: { removed: enhancementName, from: "body" }, ...(record.actor ? { actor: record.actor } : {}) });
  return { ok: true, line: `${enhancementName} fades from ${sheet.name}.` };
}
