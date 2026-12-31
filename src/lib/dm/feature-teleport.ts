// A teleport a class feature's spend paid for, waiting for move_token.
//
// use_resource and an authored spend (src/lib/dm/resource-tools.ts,
// src/lib/dm/authored-spend-effects.ts) write one when the feature moves its
// user, or a creature they touch, without walking. move_token's teleport
// takes it back when it names the feature as its spell and the spender as
// casterCharacterId (src/lib/dm/token-rules.ts payForTeleport): the move costs
// no spell slot, and goes no farther than the feature allows. Without it the
// model had no way to make the move: a feature is no spell to cast, and a
// forced move is refused on the character's own turn.
//
// Held in memory, per sheet, for a few minutes, as a scroll's cast is
// (src/lib/srd/item-cast-credit.ts): long enough for the DM's reply to make
// the move it just paid for. A restart forgets them; the move is then
// refused as an unpaid teleport, and nothing was moved for free.
//
// A credit remembers who it may move (issue 1773). A feature that moves its
// user moves the spender's own token and no other. One that moves "a willing
// creature" moves a creature other than the spender: the one the spend named,
// or with none named any that src/lib/dm/willing-move.ts lets through, within
// the reach and the sight the feature asks. Before this the credit held only
// its feet, and move_token took it for whatever token the call named: an
// enemy went 30 feet on Telekinetic Movement.

import { textKey } from "@/lib/language/text-logic";

const WINDOW_MS = 5 * 60 * 1000;

export type CreditMoves =
  | { who: "spender" }
  | { who: "other"; only?: string; withinFt?: number; sight?: boolean };

export type FeatureCredit = { key: string; feet: number; at: number; moves: CreditMoves };

const SPENDER: CreditMoves = { who: "spender" };

const credits = new Map<string, FeatureCredit[]>();

function live(sheetId: string, now: number): FeatureCredit[] {
  const kept = (credits.get(sheetId) ?? []).filter((credit) => now - credit.at <= WINDOW_MS);
  if (kept.length) {
    credits.set(sheetId, kept);
  } else {
    credits.delete(sheetId);
  }
  return kept;
}

const sameMoves = (a: CreditMoves, b: CreditMoves) => a.who === b.who && (a.who === "other" ? a.only : undefined) === (b.who === "other" ? b.only : undefined);

// This character just spent `feature`, which teleports up to `feet`: their
// own token, unless `moves` says whose.
export function creditFeatureTeleport(sheetId: string, feature: string, feet: number, moves: CreditMoves = SPENDER, now = Date.now()): void {
  const key = textKey(feature);
  credits.set(sheetId, [...live(sheetId, now).filter((credit) => credit.key !== key || !sameMoves(credit.moves, moves)), { key, feet, at: now, moves }]);
}

// Every waiting teleport this feature paid for.
export function featureCredits(sheetId: string, feature: string, now = Date.now()): FeatureCredit[] {
  const key = textKey(feature);
  return live(sheetId, now).filter((credit) => credit.key === key);
}

// The waiting teleport that moves this token: the spender's own for their
// token, else the one that named the creature, else one that named none.
// `anyPiece`: a piece nobody is asked about (the table's own npc or prop, or
// any token under a person's hand at the console) goes on whichever waits,
// the farthest-reaching one. Who a credit may move is asked apart
// (willing-move.ts paidMoveRefusal).
function creditFor(sheetId: string, feature: string, movedRef: string, anyPiece: boolean, now: number): FeatureCredit | null {
  const waiting = featureCredits(sheetId, feature, now);
  const others = waiting.filter((credit) => credit.moves.who === "other");
  const fits =
    movedRef === sheetId
      ? waiting.find((credit) => credit.moves.who === "spender")
      : (others.find((credit) => credit.moves.who === "other" && credit.moves.only === movedRef) ?? others.find((credit) => credit.moves.who === "other" && !credit.moves.only));
  if (fits || !anyPiece) {
    return fits ?? null;
  }
  return waiting.reduce<FeatureCredit | null>((most, credit) => (!most || credit.feet > most.feet ? credit : most), null);
}

// The range of the waiting teleport this feature paid for this token, or null.
export function featureTeleportFeet(sheetId: string, feature: string, movedRef = sheetId, anyPiece = false, now = Date.now()): number | null {
  return creditFor(sheetId, feature, movedRef, anyPiece, now)?.feet ?? null;
}

// Takes the waiting teleport: true when the feature paid for this move.
export function takeFeatureTeleport(sheetId: string, feature: string, movedRef = sheetId, anyPiece = false, now = Date.now()): boolean {
  const taken = creditFor(sheetId, feature, movedRef, anyPiece, now);
  if (!taken) {
    return false;
  }
  const kept = live(sheetId, now);
  kept.splice(kept.indexOf(taken), 1);
  return true;
}
