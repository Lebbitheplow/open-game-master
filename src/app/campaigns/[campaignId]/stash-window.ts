import { useEffect, useSyncExternalStore } from "react";

// Whether this screen has the party stash open (PartyStash.tsx). The reveal
// of a new thing in the pack (LootMoment, Moments.tsx) reads it: it covers
// the table for every find and gift, and something a player is taking out of
// the stash by hand is neither. The window says "Moved." itself.
let open = 0;
const readers = new Set<() => void>();

function shift(by: 1 | -1) {
  open += by;
  for (const read of readers) read();
}

export function useStashWindowOpened(): void {
  useEffect(() => {
    shift(1);
    return () => shift(-1);
  }, []);
}

const subscribe = (read: () => void) => {
  readers.add(read);
  return () => void readers.delete(read);
};

export function useStashOpen(): boolean {
  return useSyncExternalStore(subscribe, () => open > 0, () => false);
}
