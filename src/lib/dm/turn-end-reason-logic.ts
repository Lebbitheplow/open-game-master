// When a hero's turn ends, as one rule a player can read.
//
// A hero's turn ends in one of three ways and no other: their player presses
// End turn; their player says so in their own words ("I end my turn"); or
// every part of the turn is used (the action, the bonus action and all of
// the movement the board counts, src/lib/dm/turn-spent.ts). The GM's own
// end_turn and a narration's "it is now X's turn" end nothing by themselves
// (PR 1292). A hero who cannot act (down, stunned) has no turn to end: it
// passes, with its death save or its line.
//
// The first way posts "Kara ends their turn." The other two posted nothing
// of their own, so a turn that ended with movement left read as the server
// taking it (arc run 2026-12-26, F48). Each now says which it was.
//
// Pure, no "@/" imports.

export type TurnEndReason = "word" | "spent";

// The opening of the pass line for a turn that ended with no End turn.
export function turnEndLine(name: string, why: TurnEndReason): string {
  return why === "spent"
    ? `${name}'s turn ends: their action, bonus action and movement are all used.`
    : `${name}'s turn ends at their player's word.`;
}

// The rule itself, for the End turn controls' hint.
export const TURN_END_RULE =
  "Your turn ends when you press End turn or say so, or by itself once your action, bonus action and movement are all used.";
