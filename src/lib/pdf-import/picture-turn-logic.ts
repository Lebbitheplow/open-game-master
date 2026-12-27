import type { Draft, DraftRecord } from "./draft-logic.ts";

// A picture the import took for the wrong thing, put right in the review:
// an illustration that is a map becomes a battle map, and the other way
// round. Both keep what the page was read to know of the picture (its size,
// its squares, the rooms' numbers, the place it was printed by), so turning
// it back loses nothing. Pure.

export type PictureTurn = "map" | "art";

// The other thing a picture could be, or null for a record that is none.
export function otherTurn(record: Pick<DraftRecord, "kind" | "data">): PictureTurn | null {
  if (typeof record.data.picture !== "string" || !Number(record.data.width)) return null;
  return record.kind === "map" ? "art" : record.kind === "art" ? "map" : null;
}

const PAGE = /^(?:Illustration|Map)(?=, page \d+$)/;

export const mapNamed = (name: string): string => (PAGE.test(name) ? name.replace(PAGE, "Map") : /map/i.test(name) ? name : `Map: ${name}`.slice(0, 120));
const artNamed = (name: string): string => (PAGE.test(name) ? name.replace(PAGE, "Illustration") : name.replace(/^Map: /, ""));

// What is said of a map whose squares are not sure.
export function gridChecks(grid: { confidence: number } | null | undefined): string[] {
  if (!grid) return ["No grid was found on this picture; set the map's scale in the map editor."];
  return grid.confidence < 0.4 ? ["The grid size is a guess; check the map's scale in the map editor."] : [];
}

// The record stays the same one, under its own key, so what the GM ticked
// stays ticked.
export function turnPictures(draft: Draft, turns: Record<string, PictureTurn>): void {
  for (const record of draft.records) {
    const turn = turns[record.key];
    if (!turn || otherTurn(record) !== turn) continue;
    record.kind = turn;
    record.name = turn === "map" ? mapNamed(record.name) : artNamed(record.name);
    record.check = turn === "map" ? gridChecks(record.data.grid as { confidence: number } | null) : [];
  }
}
