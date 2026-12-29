// A hero's own move that the GM has not answered yet, on their own turn.
//
// Arc run 2026-12-26: a player's Fire Bolt card landed while the GM's turn
// was telling the table whose turn it was. The card was owed the next reply,
// the player pressed End turn while that reply was reading it, the server
// took the End turn, and both attacks came back "not her turn": a whole
// round lost. End turn asked about enemies still owed, a d20 still with the
// player and a watcher's stop, and never about the move the player had just
// made.
//
// So End turn waits while the hero whose turn it is has a line of their own
// since the GM last narrated that still stands: a card neither resolved nor
// given back, or a typed move. Table talk, a reaction (its card answers
// somebody else's turn) and words only said in character keep nothing open,
// as the GM's own end_turn reads them (player-word.ts sentMeanwhile).
//
// Pure, no "@/" imports: the route asks it of the stored messages and the
// End turn buttons ask it of the ones on screen, so both wait on the same
// line.

type Line = {
  authorType: string;
  characterId?: string | null;
  content: string;
  intent?: { card?: string } | null;
  cardResolvedAt?: string;
  cardReturned?: string;
};

const OOC_PREFIX = "(ooc)";
// A line said aloud opens on a quotation mark of any table language
// (ooc-question.ts saidAloud).
const SAID_ALOUD = /^\s*["“”„«»‹「『]/u;

// The newest of the hero's own lines the GM has yet to answer, or null.
// `messages` oldest first, as every history here is kept.
export function ownLineWaiting<T extends Line>(messages: readonly T[], characterId: string): T | null {
  let from = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const line = messages[index];
    if (line.authorType === "dm" && !line.content.startsWith(OOC_PREFIX)) {
      from = index + 1;
      break;
    }
  }
  for (let index = messages.length - 1; index >= from; index -= 1) {
    const line = messages[index];
    if (
      line.authorType === "player" &&
      line.characterId === characterId &&
      !line.content.startsWith(OOC_PREFIX) &&
      line.intent?.card !== "reaction" &&
      !line.cardResolvedAt &&
      !line.cardReturned &&
      (Boolean(line.intent?.card) || !SAID_ALOUD.test(line.content))
    ) {
      return line;
    }
  }
  return null;
}

// The refusal the End turn route gives, in the engine's English (the route
// carries it into the reader's language at its boundary).
export function endTurnAnsweringLine(name: string): string {
  return `The GM is still answering ${name}'s last move: end the turn once that is told.`;
}
