// Two pieces of one table's work behind play, run at the same time where the
// model server has two slots free of turns (prompt-snapshot.ts helperRoom).
// The end of an act took four minutes of one call after another, three and a
// half of them with two slots of the server standing idle (full epic run
// 2027-01-01, #46). Each piece's calls keep to a slot of their own: two sent to
// one slot would wait for each other all the same.
import { AsyncLocalStorage } from "node:async_hooks";

export type Side = "first" | "second";

const side = new AsyncLocalStorage<Side>();

// Which of two pieces the work in hand belongs to; null for work on its own.
export const sideOfWork = (): Side | null => side.getStore() ?? null;

// Neither may throw: each says and keeps what went wrong with it.
export async function sideBySide(first: () => Promise<void>, second: () => Promise<void>): Promise<void> {
  await Promise.all([side.run("first", first), side.run("second", second)]);
}
