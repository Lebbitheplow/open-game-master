// The blow that ends a fight also takes its board down, and the two reach a
// screen together: the board was gone before the fallen enemy's effect had
// drawn a frame. So a fight's board stays up until the effects it still owes
// have played, and only then gives way to what comes next (no board, or the
// scene the party returns to).
import type { PlayerMapView } from "@/lib/battlemap/view-types";

// How long the board stays once the last effect is done: long enough to read
// it, short enough that nobody waits for it.
export const FAREWELL_LINGER_MS = 600;
// The most a board is kept for effects nobody is playing (the chat is open on
// a phone, so no board is drawn to play them).
export const FAREWELL_LIMIT_MS = 6_000;

// What replaces the board once it may go; null when no board does.
export type HeldBoard = { next: PlayerMapView | null };

type Boards = { battleMap: PlayerMapView | null; heldBoard: HeldBoard | null };

// The board as it is left standing: nobody's turn and nowhere to walk, so
// nothing can be played on a fight the server has already closed.
function farewellView(view: PlayerMapView): PlayerMapView {
  return { ...view, turn: null, currentTurnName: "", reachable: [], reachableCost: [], budgetLeft: 0, pets: undefined, undoMove: undefined, edges: {} };
}

// The board a screen shows when the server's next one arrives.
export function boardArrives(
  state: Boards & { fx: readonly unknown[] },
  view: PlayerMapView | null,
): Boards {
  const showing = state.battleMap;
  const ends = showing?.board === "fight" && view?.board !== "fight" && view?.mapId !== showing.mapId;
  if (!showing || !ends || (!state.heldBoard && !state.fx.length)) {
    return { battleMap: view, heldBoard: null };
  }
  return state.heldBoard
    ? { battleMap: showing, heldBoard: { next: view } }
    : { battleMap: farewellView(showing), heldBoard: { next: view } };
}

// How much longer a held board stays, asked each time an effect finishes.
export function farewellWait(fxLeft: number): number {
  return fxLeft > 0 ? FAREWELL_LIMIT_MS : FAREWELL_LINGER_MS;
}
