// What the region map says of where the party stands, in the GM's words
// (issue 1590): whose land it is, which borders are close, and the roads,
// rivers and names drawn nearby. The GM model used to be told none of it, so
// it made a kingdom up each time one was asked for.
//
// Only what is close, and nothing at all from a map with no kingdoms and no
// named lines: a small context window pays for every line of this.

import { featuresNear } from "@/lib/overworld/features";
import type { OverworldLabel, OverworldPath } from "@/lib/overworld/features";
import { kingdomAt, kingdomsNear, type OverworldKingdoms } from "@/lib/overworld/kingdoms";
import type { XY } from "@/lib/overworld/logic";
import { textKey } from "@/lib/language/text-logic";

// How near a border is worth a word, and how near a road is one the party
// could be on.
const BORDER_REACH = 12;
const FEATURE_REACH = 4;
const MOST = 4;

export type RegionHere = {
  map: { width: number; height: number; paths: OverworldPath[]; labels: OverworldLabel[]; kingdoms: OverworldKingdoms };
  at: XY;
  // The places the GM is already told of by name (the routes onward and the
  // places visited), for "Redfort is in Vell".
  places: Array<{ name: string; at: XY }>;
};

export function regionLines({ map, at, places }: RegionHere): string[] {
  const lines: string[] = [];
  if (map.kingdoms.grid) {
    const here = kingdomAt(map.kingdoms, map.width, at);
    const near = kingdomsNear(map.kingdoms, map, at, BORDER_REACH)
      .slice(0, MOST)
      .map(({ kingdom, bearing, tiles }) => `${kingdom.name} (${bearing}${tiles <= 2 ? ", at the border" : ""})`);
    lines.push(
      `Kingdom here: ${here ? here.name : "none, unclaimed land"}.${near.length ? ` Nearest others: ${near.join(", ")}.` : ""}`,
    );
    const abroad = new Map<string, string>();
    for (const place of places) {
      const kingdom = kingdomAt(map.kingdoms, map.width, place.at);
      if (kingdom && kingdom.id !== here?.id) {
        abroad.set(textKey(place.name), `${place.name} in ${kingdom.name}`);
      }
    }
    if (abroad.size) {
      lines.push(`Across a border: ${[...abroad.values()].slice(0, MOST).join(", ")}.`);
    }
  }
  const drawn = featuresNear(map.paths, map.labels, at, FEATURE_REACH)
    .slice(0, MOST)
    .map((feature) => (feature.kind === "label" ? feature.name : `${feature.name} (${feature.kind})`));
  if (drawn.length) {
    lines.push(`Close by on the region map: ${drawn.join(", ")}.`);
  }
  return lines;
}

// Added to move_party's answer when the walk crossed a border, so the
// arrival is told in the right kingdom the same turn. "" when it did not.
export function borderCrossedNote(
  map: { width: number; kingdoms: OverworldKingdoms },
  from: XY | null,
  to: XY | null,
): string {
  if (!map.kingdoms.grid || !to) {
    return "";
  }
  const left = kingdomAt(map.kingdoms, map.width, from);
  const entered = kingdomAt(map.kingdoms, map.width, to);
  if (left?.id === entered?.id) {
    return "";
  }
  if (!entered) {
    return left ? ` The party has left ${left.name} for land no kingdom holds.` : "";
  }
  return ` This place is in ${entered.name}${left ? `; the party has left ${left.name}` : ""}.`;
}
