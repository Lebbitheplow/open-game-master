import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { rollExpression } from "@/lib/dice";
import { recordRoll } from "@/lib/dm/roll-record";
import { inlineDice, textPrint, withInlineTotals } from "@/lib/dm/inline-dice-logic";
import { namedUsed, ownDieParts } from "@/lib/roll-parts";
import type { WorldLoreEntry } from "@/lib/dm/world-lore-logic";

// [[1d6]] written into a lore entry, rolled at the table (inline-dice-logic.ts).
// The first time an entry is shown with a roll in it (to the storyteller,
// or to the GM reading it), the engine rolls each die and the totals are
// kept here with the wording they were rolled for, and each roll goes on
// record like any other the GM makes, seen by the GM alone. Every later
// reading shows the same numbers, so the storyteller and the GM never
// disagree about how many goblins there were. An edit to the text rolls
// afresh; the GM can reroll one die on purpose.

type Row = { text_print: string; totals_json: string };

function kept(campaignId: string, subject: string, text: string): Record<number, number> | null {
  const row = getDatabase()
    .prepare(`SELECT text_print, totals_json FROM inline_rolls WHERE campaign_id = ? AND subject = ?`)
    .get(campaignId, subject) as Row | undefined;
  return row && row.text_print === textPrint(text) ? parseJson<Record<number, number>>(row.totals_json, {}) : null;
}

function keep(campaignId: string, subject: string, text: string, totals: Record<number, number>) {
  getDatabase()
    .prepare(
      `INSERT INTO inline_rolls (campaign_id, subject, text_print, totals_json, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(campaign_id, subject) DO UPDATE SET text_print = excluded.text_print, totals_json = excluded.totals_json, updated_at = excluded.updated_at`,
    )
    .run(campaignId, subject, textPrint(text), JSON.stringify(totals), nowIso());
}

function rollOnRecord(campaignId: string, label: string, expression: string): number {
  const outcome = rollExpression(expression);
  // Rolled for the GM's own text, at no GM turn: on the record, theirs to
  // see, as a roll on one of their tables is.
  recordRoll({
    campaignId,
    requestedBy: "dm",
    kind: "custom",
    parts: ownDieParts(namedUsed(label)),
    result: outcome,
    visibility: "dm",
    landing: null,
  });
  return outcome.total;
}

// The totals for a text, rolling and keeping any it has not got yet.
export function inlineTotals(campaignId: string, subject: string, label: string, text: string): Record<number, number> {
  const dice = inlineDice(text);
  if (!dice.length) return {};
  const totals = kept(campaignId, subject, text) ?? {};
  let changed = false;
  for (const die of dice) {
    if (totals[die.index] === undefined) {
      totals[die.index] = rollOnRecord(campaignId, label, die.expression);
      changed = true;
    }
  }
  if (changed) keep(campaignId, subject, text, totals);
  return totals;
}

// The totals already kept for a text, rolling none: what the GM's list shows
// before anyone has read the entry at the table.
export function keptInlineTotals(campaignId: string, subject: string, text: string): Record<number, number> {
  return inlineDice(text).length ? (kept(campaignId, subject, text) ?? {}) : {};
}

// One die rolled again on purpose by the GM, kept for every later reading.
export function rerollInline(campaignId: string, subject: string, label: string, text: string, index: number): number | null {
  const die = inlineDice(text).find((candidate) => candidate.index === index);
  if (!die) return null;
  const totals = kept(campaignId, subject, text) ?? {};
  totals[index] = rollOnRecord(campaignId, label, die.expression);
  keep(campaignId, subject, text, totals);
  return totals[index];
}

export const loreSubject = (entryId: string) => `lore:${entryId}`;

// A lore entry as the storyteller reads it: its dice rolled and kept, the
// numbers in their places, never an expression the model would roll itself.
export function loreAsRolled(campaignId: string, entry: WorldLoreEntry): WorldLoreEntry {
  if (!inlineDice(entry.body).length) return entry;
  const totals = inlineTotals(campaignId, loreSubject(entry.id), entry.title, entry.body);
  return { ...entry, body: withInlineTotals(entry.body, totals) };
}
