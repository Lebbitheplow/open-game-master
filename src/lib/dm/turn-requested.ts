// The tables a GM turn has been asked for and not yet begun (loop.ts
// requestDmTurn). Kept apart from the loop so the engine's low layers can
// ask whether a reply is owed without importing the turn itself
// (encounter-tools.ts: End turn waits for the reply that answers the hero's
// own move). Lives on globalThis like the DM queue, so dev-mode HMR cannot
// fork the set.

declare global {
  var __odmTurnRequested: Set<string> | undefined;
}

export function requestedTurns(): Set<string> {
  return (globalThis.__odmTurnRequested ??= new Set<string>());
}

export function turnRequested(campaignId: string): boolean {
  return requestedTurns().has(campaignId);
}
