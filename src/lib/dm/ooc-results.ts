// The last results on record and taking one of them back, for an
// out-of-character answer (ooc-results-logic.ts): a hero's by the undo the
// party lead has in the event log (src/lib/sheet-undo.ts), a creature's from
// what its turn kept of it (src/lib/db/turn-rows.ts).
import type { Campaign } from "@/lib/db/campaigns";
import { getBattleMap, listTokens } from "@/lib/db/battle-maps";
import { getDatabase } from "@/lib/db/core";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getAuditEntry, getAuditPreImage, listLaterEntriesTouching, listRecentAuditChanges, type SheetAuditEntry } from "@/lib/db/sheet-audit";
import { getSheetById } from "@/lib/db/sheets";
import { keepRow, listKeptRows, readRow, writeRow, type Row } from "@/lib/db/turn-rows";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { forgetTurnHits } from "@/lib/dm/last-hit";
import { changeWords } from "@/lib/dm/ooc-results-logic";
import { quietTick } from "@/lib/sheet-audit-logic";
import { revertAuditEntry } from "@/lib/sheet-undo";

export type LastResult = { mark: string; line: string } & (
  | { kind: "sheet"; entryId: string }
  | { kind: "creature"; enemyId: string; turnId: string; before: Row; after: Row }
);

const SHEET_RESULTS = 8;
const CREATURE_TURNS = 2;
// What a blow or a spell does to a creature. Its place in the order, its name
// and its numbers are no result.
const RESULT_COLUMNS = ["current_hp", "status", "conditions_json", "condition_meta_json", "concentration", "concentration_rounds"];

const changed = (one: Row, other: Row) => RESULT_COLUMNS.filter((column) => JSON.stringify(one[column] ?? null) !== JSON.stringify(other[column] ?? null));

function creatureLine(before: Row, after: Row): string {
  const lost = Number(before.current_hp) - Number(after.current_hp);
  const conditions = (row: Row) => String(row.conditions_json ?? "[]");
  const said = [
    lost > 0 ? `took ${lost} damage` : lost < 0 ? `regained ${-lost} hit points` : "",
    before.status !== after.status ? `now ${String(after.status)}` : "",
    conditions(before) !== conditions(after) ? "its conditions changed" : "",
  ].filter(Boolean);
  return `${String(after.display_name)}: ${said.join(", ") || "concentration changed"} (all that turn did to it)`;
}

// Only creatures the whole table sees: the answer goes to every seat.
function hiddenCreatures(encounterId: string): Set<string> {
  const map = getDatabase().prepare(`SELECT id FROM battle_maps WHERE encounter_id = ?`).get(encounterId) as { id: string } | undefined;
  return new Set(map && getBattleMap(map.id) ? listTokens(map.id).filter((token) => token.hidden).map((token) => token.refId) : []);
}

function creatureResults(campaignId: string): Array<Omit<Extract<LastResult, { kind: "creature" }>, "mark">> {
  const fight = getActiveEncounter(campaignId);
  if (!fight) {
    return [];
  }
  const turns = getDatabase()
    .prepare(
      `SELECT turn_id FROM turn_rows WHERE campaign_id = ? AND tbl = 'encounter_enemies' AND reverted_at IS NULL AND sealed = 1
       GROUP BY turn_id ORDER BY MAX(rowid) DESC LIMIT ?`,
    )
    .all(campaignId, CREATURE_TURNS) as Array<{ turn_id: string }>;
  const hidden = hiddenCreatures(fight.id);
  return turns.flatMap(({ turn_id: turnId }) =>
    listKeptRows(turnId).flatMap(({ table, rowId, before, after }) => {
      const now = table === "encounter_enemies" ? readRow(table, rowId) : null;
      // Changed again since, by a later blow: putting it back would undo that
      // one too. Its newest result is the one listed.
      if (!before || !after || !now || now.encounter_id !== fight.id || hidden.has(rowId) || !changed(before, after).length || changed(after, now).length) {
        return [];
      }
      return [{ kind: "creature" as const, enemyId: rowId, turnId, before, after, line: creatureLine(before, after) }];
    }),
  );
}

function sheetLine(entry: SheetAuditEntry): string | null {
  const image = getAuditPreImage(entry.id);
  const words = image ? changeWords(image.before as unknown as Record<string, unknown>, image.patch) : "";
  const name = getSheetById(entry.characterId)?.name;
  return words && name ? `${name}: ${entry.reason.trim().slice(0, 120) || entry.kind.replace(/_/g, " ")} (${words})` : null;
}

export function lastResults(campaignId: string): LastResult[] {
  const sheets = listRecentAuditChanges(campaignId, SHEET_RESULTS * 2)
    .filter((entry) => entry.undoable && entry.kind !== "undo" && !quietTick(entry))
    .reverse()
    .flatMap((entry) => {
      const line = sheetLine(entry);
      return line ? [{ kind: "sheet" as const, entryId: entry.id, line }] : [];
    })
    .slice(0, SHEET_RESULTS);
  return [...creatureResults(campaignId), ...sheets].map((result, index) => ({ ...result, mark: `R${index + 1}` }));
}

// Takes the marked results back, newest first, and says what came of each.
// One a later change stands on is refused, unless that one goes back too: put
// back alone, it would undo the later one as well. Run inside the answer's own
// turn, so the event log offers the correction itself back.
export function takeBackResults(campaign: Campaign, results: readonly LastResult[], marks: readonly string[]): { done: string[]; refused: string[] } {
  const asked = marks.flatMap((mark) => results.find((result) => result.mark === mark) ?? []);
  const done: string[] = [];
  const refused = marks.filter((mark) => !results.some((result) => result.mark === mark)).map((mark) => `${mark} is not on the list`);
  const going = new Set(asked.flatMap((result) => (result.kind === "sheet" ? [result.entryId] : [])));
  const ordered = [...asked].sort((a, b) => results.indexOf(a) - results.indexOf(b));
  let creatures = false;
  for (const result of ordered) {
    if (result.kind === "creature") {
      const now = readRow("encounter_enemies", result.enemyId);
      if (!now || changed(result.after, now).length) {
        refused.push(`${result.line}: it has changed since`);
        continue;
      }
      keepRow("encounter_enemies", result.enemyId);
      writeRow("encounter_enemies", result.enemyId, Object.fromEntries(changed(result.before, result.after).map((column) => [column, result.before[column] ?? null])));
      creatures = true;
      done.push(result.line);
      continue;
    }
    const entry = getAuditEntry(result.entryId);
    const later = entry
      ? listLaterEntriesTouching(campaign.id, entry.characterId, entry.seq).find((other) => other.kind !== "undo" && !going.has(other.id) && other.patchKeys.some((key) => entry.patchKeys.includes(key)))
      : undefined;
    const outcome = !entry
      ? { ok: false as const, error: "it is no longer on record" }
      : later
        ? { ok: false as const, error: `a later change stands on it (${later.reason.trim() || later.kind})` }
        : revertAuditEntry(campaign, entry, undefined, "dm");
    if (outcome.ok) {
      done.push(result.line);
      if (entry?.turnId && entry.patchKeys.includes("currentHp")) {
        // A blow taken back can no longer be answered by a reaction.
        forgetTurnHits(campaign.id, entry.turnId);
      }
    } else {
      refused.push(`${result.line}: ${outcome.error}`);
    }
  }
  if (creatures) {
    publishEncounter(campaign.id);
  }
  return { done, refused };
}
