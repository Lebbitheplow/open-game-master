// Which heroes an enemy's side has found, the rules (issue 1501, step 2).
// The storyteller keeps the whole board, so nothing is hidden from it;
// instead an enemy's attack on a hero its side has not found is refused
// (src/lib/dm/enemy-found.ts), and the turns the engine plays for an enemy
// never pick one.
//
// A hero is not found while they hold the hidden condition: the Hide action
// lays it only when their Stealth meets the sharpest passive Perception among
// the enemies (src/lib/dm/combat-actions.ts), so it is already an answer for
// the whole side and no record of who beat whom is kept. A hero who is only
// unseen (in the dark, in a fog cloud, invisible) is found: their place is
// known, and the attack on them rolls at disadvantage as it always has.
//
// Pure: no database and no dice, so scripts/test-enemy-found-logic.mjs loads
// it directly.
import { isConditionNamed } from "@/lib/srd/feature-names";
import type { ToolError } from "@/lib/dm/tool-errors";

export function isHiding(conditions: readonly string[]): boolean {
  return conditions.some((entry) => isConditionNamed(entry, "hidden"));
}

// Where a hero stands with one side:
//   found    not hidden, so they are aimed at like anyone;
//   sighted  hidden, but a creature of that side has a clear view of them
//            now, so the hiding is over ("You can't hide from a creature
//            that can see you clearly", SRD 5.1, Hiding);
//   unfound  hidden, and nobody on that side sees them clearly.
// `seenClearlyBy`: the name of a creature of the side that sees them clearly
// by the reading that refuses a Hide (src/lib/dm/hide-traits.ts), or null.
// `plainSight`: they hide even in plain sight (the grifter's Vanish), so a
// clear view does not find them.
export type Finding = { state: "found" } | { state: "sighted"; by: string } | { state: "unfound" };

export function findingOf(input: { conditions: readonly string[]; seenClearlyBy: string | null; plainSight?: boolean }): Finding {
  if (!isHiding(input.conditions)) {
    return { state: "found" };
  }
  return input.seenClearlyBy && !input.plainSight ? { state: "sighted", by: input.seenClearlyBy } : { state: "unfound" };
}

// What the call's result says when the creature's own clear view ended the
// hiding: the storyteller reads why the attack went ahead on a hero the
// state called hidden a moment ago.
export function sightedNote(target: string, by: string): string {
  return `${by} has a clear view of ${target}: ${target} is no longer hidden.`;
}

// The same for the table, on a turn the server plays: without the watcher's
// name, which may be a creature the players have not been shown.
export function sightedLine(target: string): string {
  return `${target} is in plain view and no longer hidden.`;
}

// At most this many found creatures are listed in the refusal: enough to
// aim again, and a party of eight does not turn one retry into a paragraph.
export const FOUND_LISTED = 6;

// The refusal of an attack, a spell or an ability aimed at a hero the
// creature's side has not found. A retry, not the game saying no to the
// table: the enemy is the storyteller's to play, so the call is aimed again
// and nothing of it is narrated. `stop: "target"` sends a turn the server
// plays on to its next target (src/lib/dm/turn-lines-logic.ts).
// `found`: who on the other side the creature's side has found, to aim at
// instead. `board`: the fight has a board, so a creature can move for a
// clear view; with none, a search or the hero's own attack ends the hiding.
export function unfoundRefusal(input: {
  attacker: string;
  target: string;
  found: ReadonlyArray<{ id: string; name: string }>;
  board: boolean;
}): ToolError & { stop: "target" } {
  const { attacker, target } = input;
  const until = input.board ? `until one of them has a clear view of ${target} or finds ${target} by searching, or ${target} attacks` : `until one of them finds ${target} by searching or ${target} attacks`;
  const listed = input.found.slice(0, FOUND_LISTED).map((entry) => `${entry.name} (${entry.id})`);
  const instead = listed.length
    ? `${attacker} aims at one they have found (${listed.join(", ")})${input.board ? ", moves for a clear view" : ""} or looks for ${target} (take_action search).`
    : `They have found no one else: ${attacker} ${input.board ? "moves for a clear view or " : ""}looks for ${target} (take_action search).`;
  return {
    error: `${attacker}'s side has not found ${target}: ${target} is hidden, ${until}. ${instead} Nothing was spent.`,
    retry: true,
    stop: "target",
  };
}

// ---- an enemy's Search (enemy-search.ts) ----

// The Stealth the hero hid with, kept on the condition the Hide action laid.
export function stealthHeld(meta: Readonly<Record<string, { stealth?: number }>> | undefined): number | null {
  const held = Object.entries(meta ?? {}).find(([name]) => isConditionNamed(name, "hidden"))?.[1].stealth;
  return typeof held === "number" ? held : null;
}

export type Searched = { name: string; stealth: number; found: boolean };

const names = (list: readonly string[]) => (list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);

// What the call's result says, for the GM alone.
export function searchReport(searcher: string, total: number, searched: readonly Searched[]): string {
  const said = (entry: Searched) => `${entry.name} (Stealth ${entry.stealth})`;
  const found = searched.filter((entry) => entry.found);
  const kept = searched.filter((entry) => !entry.found);
  const parts = [`${searcher} searches, Perception ${total}.`];
  if (found.length) {
    parts.push(`It finds ${names(found.map(said))}, no longer hidden: its side may aim there now.`);
  }
  if (kept.length) {
    parts.push(`${names(kept.map(said))} ${kept.length === 1 ? "stays" : "stay"} hidden.`);
  }
  return parts.join(" ");
}

// The same for the table, on a turn the server plays: no numbers.
export function searchLine(searcher: string, found: readonly string[]): string {
  return found.length ? `${searcher} searches and finds ${names(found)}.` : `${searcher} searches and finds no one.`;
}

export function searchRefusal(searcher: string): ToolError {
  return { error: `Nobody is hidden from ${searcher}'s side: there is no one to search for. Nothing was spent.`, refused: "rules" };
}
