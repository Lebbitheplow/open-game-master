// A player's character played by another player for a while (issue 997): the
// player who cannot come tonight is stood in for, so the table plays on with
// the whole party instead of skipping a turn every round.
//
// The sheet's playedBy names whoever holds it (null: its own player). It moves
// the play and nothing else: the turn in a fight, the answer to a spotlight,
// the dice the GM asks for, the words said as the character. The sheet stays
// its owner's: edits, a new level, the shops and the notes are never the
// borrower's (src/lib/dm/sheet-view.ts still reads the owner).
//
// Who hands a character over: the person running the game where a person
// holds the GM seat, otherwise the party lead. The owner may always take
// their own character back.
//
// Pure by design: no I/O, so the screens, the routes and
// scripts/test-lent-character.mjs read one rule.
import { isDmSeat, type CampaignSeats } from "./dm/viewer";

export type Lendable = { userId: string; isCompanion: boolean; playedBy?: string | null };

// The other player who holds this character now, or null. An ally the
// GM plays is never lent (a player commands one instead,
// src/lib/dm/companion-command.ts), and a character is never lent to its
// own player.
export function borrowerOf(sheet: Lendable): string | null {
  return !sheet.isCompanion && sheet.playedBy && sheet.playedBy !== sheet.userId ? sheet.playedBy : null;
}

// Whoever plays the character now: the borrower while there is one, else
// its own player.
export function playerIdOf(sheet: Lendable): string {
  return borrowerOf(sheet) ?? sheet.userId;
}

// Whether this person plays the character for its player.
export function borrows(sheet: Lendable, userId: string): boolean {
  return Boolean(userId) && borrowerOf(sheet) === userId;
}

// Whether this person's own character is in somebody else's hands.
export function lentOut(sheet: Lendable, userId: string): boolean {
  return sheet.userId === userId && borrowerOf(sheet) !== null;
}

type Seats = Pick<CampaignSeats, "leadUserId" | "dmMode" | "humanDmUserId" | "assistantDmUserId">;

// Whether this member decides who stands in for whom. A steering seat (the
// AI narrates, a person holds the GM seat) counts as the table having a GM:
// that person runs the table and plays no character of their own.
export function decidesLending(seats: Seats, userId: string): boolean {
  const gmSeated = seats.dmMode !== "ai" && Boolean(seats.humanDmUserId || seats.assistantDmUserId);
  return gmSeated ? isDmSeat(seats, userId) : userId === seats.leadUserId;
}

// The players a character could be handed to: every other player at the
// table with a character of their own. A GM seat holds no party slot and
// already plays whoever it must from the console.
export function borrowerCandidates<T extends Lendable>(sheet: Lendable, sheets: readonly T[], seats: Seats): string[] {
  const players = new Set<string>();
  for (const entry of sheets) {
    if (!entry.isCompanion && entry.userId !== sheet.userId && !isDmSeat(seats, entry.userId)) {
      players.add(entry.userId);
    }
  }
  return [...players];
}

// Why a change of hands is refused, as a catalog key and its values so the
// route answers in the asker's language, or null. `next` is the player asked
// for, null to give the character back.
export type LendRefusal = { key: string; vars?: Record<string, string>; status: number };

export function lendRefusal(input: {
  sheet: Lendable & { name: string };
  sheets: readonly Lendable[];
  seats: Seats;
  askedBy: string;
  next: string | null;
}): LendRefusal | null {
  const { sheet, sheets, seats, askedBy, next } = input;
  if (sheet.isCompanion) {
    return { key: "That is an ally the GM plays, not a player's character.", status: 404 };
  }
  const decides = decidesLending(seats, askedBy);
  const gmSeated = seats.dmMode !== "ai" && Boolean(seats.humanDmUserId || seats.assistantDmUserId);
  const deciderOnly = gmSeated ? "Only the Game Master can do that." : "Only the party lead can do that.";
  if (next === null) {
    // Taking your own character back needs nobody's leave.
    return decides || sheet.userId === askedBy ? null : { key: deciderOnly, status: 403 };
  }
  if (!decides) {
    return { key: deciderOnly, status: 403 };
  }
  if (next === sheet.userId) {
    return { key: "{name} is their own character: give them back instead.", vars: { name: sheet.name }, status: 400 };
  }
  if (!borrowerCandidates(sheet, sheets, seats).includes(next)) {
    return { key: "Only another player at the table with a character of their own can play them.", status: 400 };
  }
  return null;
}
