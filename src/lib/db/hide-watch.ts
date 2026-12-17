// A creature that is hidden (the condition: the Hide action, set_condition,
// a foe that came in unseen) is off the players' board, and one that stops
// being hidden (spotted, attacking from hiding, the condition cleared) is on
// it again. The rows are written here, below the board, so the rule
// registers itself (src/lib/dm/board-secrets.ts) and the board follows
// whichever route wrote the condition, as flight-watch.ts does for a fall.
//
// Synchronous, unlike a fall: the board must not draw a creature for a
// moment after it hid, nor name it in the events that follow.

let listener: ((enemyId: string, hidden: boolean) => void) | null = null;

export function onHiding(next: (enemyId: string, hidden: boolean) => void) {
  listener = next;
}

const HIDDEN = "hidden";

function holds(conditions: readonly string[] | undefined): boolean {
  return (conditions ?? []).some((entry) => entry.trim().toLowerCase() === HIDDEN);
}

export function noteHiding(enemyId: string, before: readonly string[] | undefined, after: readonly string[] | undefined) {
  const was = holds(before);
  const now = holds(after);
  if (!listener || was === now) {
    return;
  }
  // A script that closed its database the moment it finished must not take
  // the process down: the condition is written either way.
  try {
    listener(enemyId, now);
  } catch {
    // Nothing to undo.
  }
}
