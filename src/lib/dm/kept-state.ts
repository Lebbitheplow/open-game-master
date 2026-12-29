// The state each table's narrator last read whole, for its next prompts to
// stand on (kept-state-logic.ts says why). Only for a narrator that is read
// ahead (turn-ahead.ts); no other prompt is built on it.
//
// These are the GM's own words, not digests as turn-ahead.ts keeps: held in
// memory alone, never written down, and dropped with the rest once a table
// ends, goes back to its lobby or is deleted (turn-ahead.ts forgetTurnsAhead),
// or is taken back to an earlier chapter (rollback.ts), whose undone turns it
// would otherwise go on telling.
import type { KeptState } from "@/lib/dm/kept-state-logic";

declare global {
  var __odmKeptStates: Map<string, KeptState> | undefined;
  var __odmStatesBuiltAhead: Map<string, KeptState> | undefined;
}

function kept() {
  return (globalThis.__odmKeptStates ??= new Map<string, KeptState>());
}

// The state a read-ahead was built on, until it is sent: one that is built and
// not sent (a turn began meanwhile) was read by nobody.
function builtAhead() {
  return (globalThis.__odmStatesBuiltAhead ??= new Map<string, KeptState>());
}

export function keptStateOf(campaignId: string): KeptState | null {
  return kept().get(campaignId) ?? null;
}

// A turn's prompt went out on this state.
export function keepState(campaignId: string, state: KeptState | null): void {
  builtAhead().delete(campaignId);
  if (state) {
    kept().set(campaignId, state);
  } else {
    kept().delete(campaignId);
  }
}

export function noteStateBuiltAhead(campaignId: string, state: KeptState | null): void {
  if (state) {
    builtAhead().set(campaignId, state);
  } else {
    builtAhead().delete(campaignId);
  }
}

// The read-ahead built last is going out (turn-warmup.ts). Whether its state
// was written afresh: the narrator then reads it, and the transcript behind
// it, from the end of the rules on.
export function keepStateBuiltAhead(campaignId: string): boolean {
  const state = builtAhead().get(campaignId);
  if (!state) {
    return false;
  }
  const afresh = keptStateOf(campaignId) !== state;
  keepState(campaignId, state);
  return afresh;
}

export function forgetKeptState(campaignId: string): void {
  kept().delete(campaignId);
  builtAhead().delete(campaignId);
}
