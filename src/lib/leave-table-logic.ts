// A player leaving a running table for good (issue 997): by themselves, or
// removed by whoever decides there. The rules only; what leaving writes is
// src/lib/dm/leave-table.ts.
//
// Who decides is who decides a stand-in (src/lib/lent-character-logic.ts):
// the person running the game where a person holds the GM seat, otherwise
// the party lead. Anybody may leave by themselves.
//
// Two seats cannot go yet. The player who started the table owns it: they
// are the lead when nobody else is, the one who can always take the lead
// back and fill an empty GM seat, the source of the table's own content,
// and deleting their account deletes the table. Until a table can be handed
// to a new owner they neither leave nor are removed. And the person in the
// GM's seat hands it on first, to someone else or to the AI, so a table is
// never left with nobody able to run it.
//
// Pure by design: no I/O, so the routes, the screens and
// scripts/test-leave-table.mjs read one rule.
import { isDmSeat, isPrimaryDm, type CampaignSeats } from "./dm/viewer";
import { decidesLending } from "./lent-character-logic";

// What the Gone list says under a character whose player left.
export const LEFT_TABLE_HOW = "Their player left the table";

type Seats = Pick<CampaignSeats, "ownerUserId" | "leadUserId" | "dmMode" | "humanDmUserId" | "assistantDmUserId">;

// A refusal as a catalog key and its values, so the route answers in the
// asker's language.
export type LeaveRefusal = { key: string; vars?: Record<string, string>; status: number };

// Whether this member decides who is removed and who may come back.
export function decidesRemoval(seats: Seats, userId: string): boolean {
  return decidesLending(seats, userId);
}

function deciderOnly(seats: Seats): string {
  const gmSeated = seats.dmMode !== "ai" && Boolean(seats.humanDmUserId || seats.assistantDmUserId);
  return gmSeated ? "Only the Game Master can do that." : "Only the party lead can do that.";
}

// Why `askedBy` may not take `target` off the table, or null. The two are
// the same person for a player leaving by themselves.
export function leaveRefusal(input: { seats: Seats; askedBy: string; target: string; targetIsMember: boolean }): LeaveRefusal | null {
  const { seats, askedBy, target, targetIsMember } = input;
  const self = askedBy === target;
  if (!targetIsMember) {
    return { key: "That player is not at this table.", status: 404 };
  }
  if (!self && !decidesRemoval(seats, askedBy)) {
    return { key: deciderOnly(seats), status: 403 };
  }
  if (target === seats.ownerUserId) {
    return {
      key: self
        ? "You started this table, so you cannot leave it yet: handing a table to someone else is not built yet."
        : "The player who started the table cannot be removed from it.",
      status: 400,
    };
  }
  if (isPrimaryDm(seats, target)) {
    return {
      key: self
        ? "You run this table: hand the Game Master's seat to someone else, or to the AI, before you leave."
        : "The Game Master's seat has to be handed on before its holder can be removed.",
      status: 400,
    };
  }
  return null;
}

// Why `askedBy` may not let a removed player use the invite code again.
export function rejoinRefusal(seats: Seats, askedBy: string): LeaveRefusal | null {
  return decidesRemoval(seats, askedBy) ? null : { key: deciderOnly(seats), status: 403 };
}

// The seats a leaver gives up on their way out: the party lead's (it falls
// back to the player who started the table) and a co-GM's. The GM's own
// seat is handed on before leaving (leaveRefusal), so it is cleared here
// only where the AI runs the table and the column is a leftover.
export function seatsGivenUp(seats: Seats, userId: string): { lead: boolean; humanDm: boolean; assistantDm: boolean } {
  return {
    lead: seats.leadUserId === userId && seats.ownerUserId !== userId,
    humanDm: seats.humanDmUserId === userId && !isDmSeat(seats, userId),
    assistantDm: seats.assistantDmUserId === userId,
  };
}

// Total experience needed for each level (index = level - 1), SRD 5.1. A
// copy of src/lib/srd XP_THRESHOLDS so this module stays free of imports
// that reach the content pack; scripts/test-leave-table.mjs holds the two
// equal.
export const RETURN_XP = [
  0, 300, 900, 2_700, 6_500, 14_000, 23_000, 34_000, 48_000, 64_000,
  85_000, 100_000, 120_000, 140_000, 165_000, 195_000, 225_000, 265_000,
  305_000, 355_000,
];

// The experience a returning character is brought up to, or null when they
// already stand at the party's level or above. A player who was away comes
// back at the level a newcomer would be seated at, never lower than they
// left: the experience is raised to that level's threshold, and the player
// takes the levels themselves through the level-up they always use, so
// every choice on the way stays theirs.
export function returnExperience(hero: { level: number; xp: number; dead?: boolean }, partyLevel: number): number | null {
  if (hero.dead) {
    return null;
  }
  const level = Math.max(1, Math.min(20, Math.floor(partyLevel)));
  if (hero.level >= level) {
    return null;
  }
  const needed = RETURN_XP[level - 1];
  return hero.xp >= needed ? null : needed;
}
